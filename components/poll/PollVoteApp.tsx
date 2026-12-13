import { Button } from '@/components/common/Button';
import React, { useEffect, useMemo, useReducer, useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { auth, db } from '@/config/firebase';
import { signInAnonymously } from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { type PollSessionDoc } from '@/types';
import { normalizePollCode } from '@/utils/pollCode';
import { bootstrapStudentAuth } from '@/hooks/useStudentAuthBootstrap';
import {
  MAX_POLL_TEXT,
  MAX_POLL_WORDS_TEXT,
  scaleAverage,
} from '@/utils/pollQuestions';
import { lookupPollSessionByCode, type PollVoteEntry } from './pollSession';
import {
  derivePollPhoneView,
  initialPollPhoneState,
  pollPhoneReducer,
} from './pollPhoneState';
import { SectionLabel } from '@/components/common/SectionLabel';

const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="h-screen h-dvh overflow-y-auto bg-slate-100">
    <div className="min-h-full flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-xl bg-white rounded-2xl shadow-xl overflow-hidden">
        {children}
      </div>
    </div>
  </div>
);

/** Up to three words for a word cloud. */
const firstWords = (text: string): string =>
  text.trim().split(/\s+/).slice(0, 3).join(' ');

const TextAnswerForm: React.FC<{
  kind: 'words' | 'text';
  initial: string;
  disabled: boolean;
  onSend: (text: string) => void;
}> = ({ kind, initial, disabled, onSend }) => {
  const [value, setValue] = useState(initial);
  const answer = kind === 'words' ? firstWords(value) : value.trim();
  const send = () => {
    if (answer && answer !== initial) onSend(answer);
  };
  const fieldClass =
    'w-full rounded-xl border border-slate-300 p-3 text-slate-800 font-semibold outline-hidden focus:border-brand-blue-primary focus:ring-2 focus:ring-brand-blue-primary/30 disabled:opacity-60';
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      {kind === 'words' ? (
        <input // no-tour-anchor: student phone page, tours run on the board
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={MAX_POLL_WORDS_TEXT}
          disabled={disabled}
          placeholder="Up to 3 words"
          aria-label="Your answer"
          className={fieldClass}
        />
      ) : (
        <textarea // no-tour-anchor: student phone page, tours run on the board
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={MAX_POLL_TEXT}
          rows={3}
          disabled={disabled}
          placeholder="Type your answer"
          aria-label="Your answer"
          className={`${fieldClass} resize-none`}
        />
      )}
      <Button // no-tour-anchor: student phone page, tours run on the board
        type="button"
        onClick={send}
        disabled={disabled || !answer || answer === initial}
        textCase="sentence"
        size="lg"
        shape="xl"
        fullWidth
      >
        Send
      </Button>
    </form>
  );
};

/**
 * Anonymous, audience-facing poll voting app served at `/poll?code=XXXXX`.
 * The code resolves to a `poll_sessions` doc; the participant signs in
 * anonymously, then follows the teacher's `currentQuestionIndex` in lockstep,
 * writing one `{questionIndex}_{voterId}` vote doc per question. Re-tapping a
 * different option overwrites that question's vote (one per device).
 */
export const PollVoteApp: React.FC = () => {
  const code = useMemo(
    () =>
      normalizePollCode(
        new URLSearchParams(window.location.search).get('code') ?? ''
      ),
    []
  );

  const [state, dispatch] = useReducer(pollPhoneReducer, initialPollPhoneState);
  const [uid, setUid] = useState('');
  const sessionId = state.phase === 'ready' ? state.sessionId : '';
  const voterId = state.phase === 'ready' ? state.voterId : '';
  const sessionOrgId =
    state.phase === 'ready' ? state.session.orgId : undefined;

  // Sign in anonymously, then resolve the join code to its session doc. Both
  // are external-system calls — the correct use of an effect.
  useEffect(() => {
    if (!code) {
      dispatch({ type: 'lookupFailed' });
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const signIn = await bootstrapStudentAuth({ label: 'PollVoteApp' });
        if (cancelled) return;
        if (signIn.failed) {
          dispatch({ type: 'lookupFailed' });
          return;
        }
        setUid(signIn.uid ?? '');
        const found = await lookupPollSessionByCode(code);
        if (cancelled) return;
        if (!found) {
          dispatch({ type: 'lookupFailed' });
          return;
        }
        dispatch({
          type: 'lookupSucceeded',
          sessionId: found.sessionId,
          voterId: found.voterId,
          session: found.data,
        });
      } catch {
        if (!cancelled) dispatch({ type: 'lookupFailed' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [code]);

  // One listener for every question's votes, plus the session doc — the latter
  // drives both the waiting/closed banners and the teacher's question cursor.
  useEffect(() => {
    if (!sessionId) return;
    const unsubVotes = onSnapshot(
      collection(db, 'poll_sessions', sessionId, 'votes'),
      (snap) => {
        dispatch({
          type: 'votesSnapshot',
          votes: snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PollVoteEntry, 'id'>),
          })),
        });
      }
    );
    const unsubSession = onSnapshot(
      doc(db, 'poll_sessions', sessionId),
      (snap) => {
        if (!snap.exists()) return;
        dispatch({
          type: 'sessionSnapshot',
          session: snap.data() as PollSessionDoc,
        });
      }
    );
    return () => {
      unsubVotes();
      unsubSession();
    };
  }, [sessionId]);

  const view = derivePollPhoneView(state);
  const openBallot =
    view.k === 'open' || view.k === 'closed' ? view.ballot : null;
  const answerKey =
    uid &&
    (openBallot?.question.kind === 'words' ||
      openBallot?.question.kind === 'text')
      ? `${openBallot.questionIndex}_${uid}`
      : '';
  const [myAnswer, setMyAnswer] = useState<{
    key: string;
    text: string;
  } | null>(null);

  // This device's own typed answer; nobody else's is readable.
  useEffect(() => {
    if (!sessionId || !answerKey) return;
    return onSnapshot(
      doc(db, 'poll_sessions', sessionId, 'answers', answerKey),
      (snap) => {
        const text: unknown = snap.exists() ? snap.data().text : undefined;
        setMyAnswer(typeof text === 'string' ? { key: answerKey, text } : null);
      },
      () => setMyAnswer(null)
    );
  }, [sessionId, answerKey]);

  const castVote = (index: number, questionIndex: number) =>
    saveAnswer(questionIndex, 'votes', { optionIndex: index });

  // Typed answers live in `answers`, which only the teacher and their author can read.
  const castText = (text: string, questionIndex: number) =>
    saveAnswer(questionIndex, 'answers', { text });

  const saveAnswer = async (
    questionIndex: number,
    target: 'votes' | 'answers',
    answer: { optionIndex: number } | { text: string }
  ) => {
    if (!sessionId || view.k !== 'open' || view.ballot.submitting) return;
    dispatch({ type: 'voteStarted' });
    try {
      // Prefer the uid from the sign-in credential over reading auth.currentUser
      // afterward — robust even if the SDK ever deferred the currentUser update.
      let voterUid = uid || auth.currentUser?.uid;
      if (!voterUid) {
        const credential = await signInAnonymously(auth);
        voterUid = credential.user.uid;
        setUid(voterUid);
      }
      // Votes are keyed by the session's voter id, never the account; typed answers stay owner-only.
      const key = target === 'votes' && voterId ? voterId : voterUid;
      await setDoc(
        doc(db, 'poll_sessions', sessionId, target, `${questionIndex}_${key}`),
        {
          questionIndex,
          ...answer,
          // eslint-disable-next-line react-hooks/purity -- runs in the vote click handler, not render
          votedAt: Date.now(),
          // Typed answers list newest first by the server's clock, which a student can't set.
          ...(target === 'answers' ? { answeredAt: serverTimestamp() } : {}),
          // Typed answers carry the session's district outside Orono.
          ...(target === 'answers' && sessionOrgId
            ? { orgId: sessionOrgId }
            : {}),
        }
      );
      dispatch({ type: 'voteSaved' });
    } catch (err) {
      // Only a rules rejection means the poll closed; other errors leave the options tappable.
      const code = (err as { code?: unknown } | null)?.code;
      dispatch({
        type:
          typeof code === 'string' && code.endsWith('permission-denied')
            ? 'voteRejected'
            : 'voteFailed',
      });
    }
  };

  if (view.k === 'loading') {
    return (
      <div className="min-h-screen bg-slate-900 text-white flex items-center justify-center gap-3 p-4">
        <Loader2 className="w-5 h-5 animate-spin" />
        Finding your poll…
      </div>
    );
  }

  if (view.k === 'unavailable') {
    return (
      <div className="min-h-screen bg-slate-900 text-white flex items-center justify-center p-4 text-center">
        This poll isn&apos;t available right now. Check the code with your
        teacher.
      </div>
    );
  }

  if (view.k === 'waiting') {
    return (
      <Shell>
        <div className="bg-brand-blue-primary text-white px-5 py-4">
          <SectionLabel
            as="p"
            size="xs"
            tone="inherit"
            space="none"
            className="opacity-90"
          >
            Poll {code}
          </SectionLabel>
          <h1 className="text-xl font-black">You&apos;re in!</h1>
        </div>
        <div className="p-8 flex flex-col items-center gap-3 text-center">
          <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
          <p className="text-slate-600 font-semibold">
            Waiting for your teacher to open voting…
          </p>
          <p className="text-slate-500 text-sm">
            Keep this page open — the first question appears automatically.
          </p>
        </div>
      </Shell>
    );
  }

  const {
    questions,
    questionIndex,
    question,
    options,
    tally,
    total,
    votedIndex,
    submitting,
    resultsHidden,
    resultsRevealed,
    correctIndexes,
  } = view.ballot;
  const myText = myAnswer?.key === answerKey ? myAnswer.text : null;
  const textKind =
    question.kind === 'words' || question.kind === 'text'
      ? question.kind
      : null;
  const closed = view.k === 'closed';
  const hasVoted =
    votedIndex !== null &&
    question.kind !== 'words' &&
    question.kind !== 'text';
  const showTally = !resultsHidden && (hasVoted || resultsRevealed);
  const votedCorrect =
    correctIndexes !== null && votedIndex !== null
      ? correctIndexes.includes(votedIndex)
      : null;

  return (
    <Shell>
      <div className="bg-brand-blue-primary text-white px-5 py-4">
        <SectionLabel
          as="p"
          size="xs"
          tone="inherit"
          space="none"
          className="opacity-90"
        >
          {questions.length > 1
            ? `Question ${questionIndex + 1} of ${questions.length}`
            : 'Poll'}
        </SectionLabel>
        <h1 className="text-xl font-black">{question.question}</h1>
      </div>

      <div className="p-5 space-y-3">
        {textKind && myText !== null && (
          <div className="flex items-center justify-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2 text-emerald-700 text-sm font-bold">
            <Check className="w-4 h-4" />
            Your answer is in!
          </div>
        )}

        {textKind && (
          <TextAnswerForm
            key={`${questionIndex}:${myText ?? ''}`}
            kind={textKind}
            initial={myText ?? ''}
            disabled={submitting || closed}
            onSend={(text) => {
              void castText(text, questionIndex);
            }}
          />
        )}

        {hasVoted && (
          <div className="flex items-center justify-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2 text-emerald-700 text-sm font-bold">
            <Check className="w-4 h-4" />
            {closed
              ? 'Your vote is in!'
              : 'Your vote is in! Tap another option to change it.'}
          </div>
        )}

        {votedCorrect !== null && (
          <div
            data-testid="poll-answer-result"
            className={`flex items-center justify-center gap-2 rounded-xl border px-4 py-2 text-sm font-bold ${
              votedCorrect
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            {votedCorrect ? (
              <Check className="w-4 h-4" />
            ) : (
              <X className="w-4 h-4" />
            )}
            {votedCorrect ? 'Correct' : 'Incorrect'}
          </div>
        )}

        {closed && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-2 text-amber-700 text-sm font-medium text-center">
            {view.k === 'closed' && view.reason === 'locked'
              ? 'Voting is closed for this question.'
              : 'Voting is closed.'}
          </div>
        )}

        {question.kind === 'scale' && (
          <div data-testid="poll-scale-ballot" className="space-y-2">
            <div className="grid grid-cols-5 gap-2">
              {options.map((option, index) => {
                const isMine = votedIndex === index;
                return (
                  <button // no-tour-anchor: student phone page, tours run on the board
                    key={option.id}
                    type="button"
                    disabled={submitting || closed}
                    onClick={() => {
                      void castVote(index, questionIndex);
                    }}
                    aria-pressed={isMine}
                    className={`rounded-xl border py-3 flex flex-col items-center transition-all active:scale-[0.98] disabled:opacity-60 ${
                      isMine
                        ? 'border-emerald-400 bg-emerald-50'
                        : 'border-slate-300 bg-white hover:border-brand-blue-primary'
                    }`}
                  >
                    <span className="text-xl font-black text-slate-800">
                      {option.label}
                    </span>
                    {showTally && (
                      <span
                        className="font-mono text-xs text-slate-500"
                        data-testid={`poll-tally-${index}`}
                      >
                        {tally[index] ?? 0}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {(!!question.scaleLow || !!question.scaleHigh) && (
              <div className="flex justify-between gap-4 text-xs font-bold text-slate-500">
                <span>{question.scaleLow}</span>
                <span className="text-right">{question.scaleHigh}</span>
              </div>
            )}
            {showTally && total > 0 && (
              <p
                data-testid="poll-scale-average"
                className="text-center text-sm font-bold text-slate-700"
              >
                Average {(scaleAverage(tally) ?? 0).toFixed(1)}
              </p>
            )}
          </div>
        )}

        {question.kind !== 'scale' &&
          !textKind &&
          options.map((option, index) => {
            const count = tally[index] ?? 0;
            const percent = total === 0 ? 0 : Math.round((count / total) * 100);
            const isMine = votedIndex === index;
            return (
              <button // no-tour-anchor: student phone page, tours run on the board
                key={option.id}
                type="button"
                disabled={submitting || closed}
                onClick={() => {
                  void castVote(index, questionIndex);
                }}
                className={`w-full text-left rounded-xl border p-4 transition-all active:scale-[0.99] disabled:opacity-60 ${
                  isMine
                    ? 'border-emerald-400 bg-emerald-50'
                    : 'border-slate-300 bg-white hover:border-brand-blue-primary'
                }`}
                aria-pressed={isMine}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-bold text-slate-800 flex items-center gap-1.5">
                    {correctIndexes?.includes(index) && (
                      <Check
                        className="w-4 h-4 text-emerald-600 shrink-0"
                        aria-label="Correct answer"
                      />
                    )}
                    {option.label}
                  </span>
                  {showTally && (
                    <span
                      className="font-mono text-sm text-slate-500 whitespace-nowrap"
                      data-testid={`poll-tally-${index}`}
                    >
                      {count} ({percent}%)
                    </span>
                  )}
                </div>
                {showTally && (
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full transition-[width] duration-500 ${
                        isMine ? 'bg-emerald-500' : 'bg-indigo-500'
                      }`}
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                )}
              </button>
            );
          })}

        {submitting && (
          <div className="flex items-center justify-center gap-2 text-slate-500 text-sm">
            <Loader2 className="w-4 h-4 animate-spin" />
            Sending your vote…
          </div>
        )}
      </div>
    </Shell>
  );
};
