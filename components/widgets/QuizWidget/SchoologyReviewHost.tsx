import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import { useIsActiveBoardReadOnly } from '@/context/dashboardCanvasStore';
import { SCHOOLOGY_REVIEW_EVENT } from '@/utils/schoologyReviewProtocol';
import {
  claimSchoologyReview,
  requestSchoologyReview,
  schoologyReviewPending,
  subscribeSchoologyReview,
} from '@/utils/schoologyInbox';
import {
  canConnectSchoology,
  connectExtension,
  extensionSignedIn,
  pingExtension,
} from '@/components/tours/web/extensionClient';

export const SCHOOLOGY_REVIEW_WAIT_MS = 6000;

const CONNECT_OFFERED_KEY = 'spart:schoologyConnectOffered';

const connectDismissed = () => {
  try {
    return localStorage.getItem(CONNECT_OFFERED_KEY) === '1';
  } catch {
    return false;
  }
};

const dismissConnect = () => {
  try {
    localStorage.setItem(CONNECT_OFFERED_KEY, '1');
  } catch {
    // Without storage the offer comes back next time.
  }
};

export const SchoologyReviewHost: React.FC = () => {
  const pending = useSyncExternalStore(
    subscribeSchoologyReview,
    schoologyReviewPending
  );
  const { activeDashboard, addWidget, addToast } = useDashboard();
  const { canAccessWidget } = useAuth();
  const readOnly = useIsActiveBoardReadOnly();
  const boardId = activeDashboard?.id ?? null;
  const hasQuiz = !!activeDashboard?.widgets.some((w) => w.type === 'quiz');
  const canAddQuiz = canAccessWidget('quiz');
  const added = useRef(false);
  const connectChecked = useRef(false);

  useEffect(() => {
    const onRequest = (event: Event) => {
      event.preventDefault();
      requestSchoologyReview();
    };
    window.addEventListener(SCHOOLOGY_REVIEW_EVENT, onRequest);
    return () => window.removeEventListener(SCHOOLOGY_REVIEW_EVENT, onRequest);
  }, []);

  useEffect(() => {
    if (connectChecked.current || connectDismissed()) return;
    connectChecked.current = true;
    void (async () => {
      if (!canConnectSchoology(await pingExtension())) return;
      if ((await extensionSignedIn()) !== false) return;
      dismissConnect();
      const connect = () => {
        void connectExtension().then((ok) => {
          if (ok) {
            addToast(
              'Connected. Reload your Schoology page to see Send to SpartBoard.',
              'success'
            );
            return;
          }
          addToast("Couldn't connect the extension.", 'error', {
            label: 'Try again',
            onClick: connect,
          });
        });
      };
      addToast(
        'Connect the SpartBoard extension so Send to SpartBoard shows in Schoology.',
        'info',
        {
          label: 'Connect',
          onClick: connect,
          secondary: { label: 'Not now', onClick: () => undefined },
        }
      );
    })();
  }, [addToast]);

  useEffect(() => {
    if (!pending) {
      added.current = false;
      return;
    }
    if (!boardId) return;
    const timer = window.setTimeout(
      () => {
        if (!schoologyReviewPending()) return;
        if (added.current) {
          claimSchoologyReview();
          return;
        }
        if (readOnly) {
          claimSchoologyReview();
          addToast(
            'Switch to one of your own boards to review quizzes from Schoology.',
            'info'
          );
          return;
        }
        if (!canAddQuiz) {
          claimSchoologyReview();
          addToast('The Quiz widget is not available on your account.', 'info');
          return;
        }
        added.current = true;
        addWidget('quiz');
      },
      hasQuiz ? SCHOOLOGY_REVIEW_WAIT_MS : 0
    );
    return () => window.clearTimeout(timer);
  }, [pending, boardId, hasQuiz, readOnly, canAddQuiz, addWidget, addToast]);

  return null;
};
