// The video activity card Claude shows after a video tool: each question at its time, plus a box to ask for changes.
import React, { useState } from 'react';
import { Check, ExternalLink, Play, Video } from 'lucide-react';
import {
  MAX_ASK,
  videoQuestionMessage,
  videoTime,
  wholeVideoMessage,
} from './messages';
import type { CardActions } from './cardActions';
import type { VideoQuestionView, VideoView } from './types';

const TYPE_WORDS: Record<string, string> = {
  multiple_choice: 'Multiple choice',
  choose_all: 'Choose all',
  fill_in_blank: 'Fill in the blank',
  short_answer: 'Short answer',
};

const keyOf = (q: VideoQuestionView): string[] => {
  if (q.type === 'choose_all') return q.correct_answers ?? [];
  if (q.type === 'multiple_choice' || q.type === 'fill_in_blank')
    return q.correct_answer ? [q.correct_answer] : [];
  return [];
};

const QuestionRow: React.FC<{ q: VideoQuestionView }> = ({ q }) => {
  const key = keyOf(q);
  const others =
    q.type === 'multiple_choice' || q.type === 'choose_all'
      ? (q.incorrect_answers ?? [])
      : [];
  const alternates =
    q.type === 'fill_in_blank' ? (q.accepted_alternates ?? []) : [];
  return (
    <li className="flex gap-3 px-3 py-2 text-sm">
      <span className="w-14 shrink-0 text-right font-mono text-xs font-bold text-slate-500">
        {videoTime(q.timestamp_seconds)}
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-start gap-2">
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-bold uppercase tracking-wide text-slate-400">
              {q.n}. {TYPE_WORDS[q.type] ?? 'Question'}
            </span>
            <span className="whitespace-pre-wrap font-semibold text-slate-800">
              {q.text}
            </span>
          </span>
          {q.changed && (
            <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
              Updated
            </span>
          )}
        </div>
        {key.length > 0 && (
          <ul aria-label="Answer key" className="space-y-0.5">
            {key.map((answer, i) => (
              <li
                key={`k-${i}`}
                className="flex items-start gap-1.5 text-emerald-800"
              >
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                <span>
                  <span className="sr-only">Answer key: </span>
                  {answer}
                </span>
              </li>
            ))}
          </ul>
        )}
        {others.length > 0 && (
          <ul aria-label="Other choices" className="space-y-0.5">
            {others.map((answer, i) => (
              <li key={`o-${i}`} className="pl-5 text-slate-600">
                {answer}
              </li>
            ))}
          </ul>
        )}
        {alternates.length > 0 && (
          <p className="pl-5 text-xs text-slate-500">
            Also accepted: {alternates.join(', ')}
          </p>
        )}
        {q.type === 'short_answer' && (
          <p className="text-xs text-slate-500">Marked by the teacher</p>
        )}
      </div>
    </li>
  );
};

export const VideoCard: React.FC<{
  view: VideoView;
  actions: CardActions;
  openUrl: string;
  superseded: boolean;
}> = ({ view, actions, openUrl, superseded }) => {
  const [target, setTarget] = useState('all');
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');

  const total = view.questions.length;
  const ordered = [...view.questions].sort(
    (a, b) => a.timestamp_seconds - b.timestamp_seconds
  );

  const send = () => {
    const ask = text.trim();
    if (!ask) return;
    const chosen = view.questions[Number(target)];
    setStatus('Sending…');
    void actions
      .ask(
        chosen
          ? videoQuestionMessage(view, chosen, ask)
          : wholeVideoMessage(view, ask)
      )
      .then((ok) => {
        setStatus(ok ? 'Sent to Claude.' : 'Not sent.');
        if (ok) setText('');
      });
  };

  return (
    <div className="bg-white font-sans">
      <div className="flex items-center gap-2 bg-slate-900 px-3 py-2 text-white">
        <Video className="h-4 w-4 shrink-0 text-slate-300" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-sm font-bold">
          {view.title}
        </span>
        <span className="shrink-0 text-xs text-slate-300">
          {total} {total === 1 ? 'question' : 'questions'}
        </span>
        {/* no-tour-anchor: inside Claude */}
        <button
          type="button"
          className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-200 transition-colors hover:bg-white/10"
          onClick={() => actions.open(view.youtube_url)}
        >
          <Play className="h-3.5 w-3.5" aria-hidden />
          Open video
        </button>
        {/* no-tour-anchor: inside Claude */}
        <button
          type="button"
          className="rounded-lg p-1.5 text-slate-200 transition-colors hover:bg-white/10"
          onClick={() => actions.open(openUrl)}
          title="Open SpartBoard"
        >
          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          <span className="sr-only">Open SpartBoard</span>
        </button>
      </div>
      {superseded && (
        <p className="border-b border-slate-200 bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-700">
          A newer version is below.
        </p>
      )}
      <div className="space-y-3 p-4">
        {view.shared_with_plc && (
          <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
            This activity is shared with a PLC, so it is edited in SpartBoard.
          </p>
        )}
        <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {ordered.map((q) => (
            <QuestionRow key={q.id} q={q} />
          ))}
        </ol>
        {!view.shared_with_plc && (
          <div className="flex flex-wrap gap-2">
            {/* no-tour-anchor: inside Claude */}
            <select
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              aria-label="What to change"
              disabled={superseded}
              className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs font-bold text-slate-700"
            >
              <option value="all">Whole activity</option>
              {view.questions.map((q, i) => (
                <option key={q.id} value={String(i)}>
                  {q.n}. {videoTime(q.timestamp_seconds)}
                </option>
              ))}
            </select>
            {/* no-tour-anchor: inside Claude */}
            <textarea
              value={text}
              maxLength={MAX_ASK}
              rows={2}
              disabled={superseded}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder="For example: move this question to 1:30"
              aria-label="What should change"
              className="min-w-0 flex-1 resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-brand-blue-primary focus:outline-none focus:ring-2 focus:ring-brand-blue-primary/20"
            />
            {/* no-tour-anchor: inside Claude */}
            <button
              type="button"
              onClick={send}
              disabled={superseded || !text.trim()}
              className="rounded-lg bg-brand-blue-dark px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-brand-blue-primary disabled:opacity-40"
            >
              Send
            </button>
          </div>
        )}
        {status && (
          <p role="status" className="text-xs text-slate-500">
            {status}
          </p>
        )}
      </div>
    </div>
  );
};
