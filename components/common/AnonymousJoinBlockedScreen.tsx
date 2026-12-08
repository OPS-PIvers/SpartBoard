import { Button } from '@/components/common/Button';
import React from 'react';
import { AlertCircle, ArrowRight } from 'lucide-react';
import { ANONYMOUS_JOIN_BLOCKED_MESSAGE } from '@/utils/anonymousJoin';

/** Shown to a PIN joiner on a session closed to no-sign-in joins; offers student sign-in instead. */
export const AnonymousJoinBlockedScreen: React.FC<{ nextTarget: string }> = ({
  nextTarget,
}) => (
  <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-4 p-6">
    <AlertCircle className="w-10 h-10 text-amber-500" />
    <p className="text-slate-700 text-sm text-center max-w-sm">
      {ANONYMOUS_JOIN_BLOCKED_MESSAGE}
    </p>
    <Button // no-tour-anchor: student join screen, tours run on the board
      type="button"
      onClick={() =>
        window.location.assign(
          `/student/login?next=${encodeURIComponent(nextTarget)}`
        )
      }
      textCase="sentence"
      size="lg"
      shape="xl"
    >
      Sign in <ArrowRight className="w-4 h-4" />
    </Button>
  </div>
);
