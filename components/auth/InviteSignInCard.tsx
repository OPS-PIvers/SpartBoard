import React from 'react';
import { LogIn, type LucideIcon } from 'lucide-react';
import { useAuth } from '@/context/useAuth';
import { Button } from '@/components/common/Button';
import { Spinner } from '@/components/common/Spinner';
import { AuthShell } from './InviteShell';

export const InviteSignInCard: React.FC<{
  Icon: LucideIcon;
  title: React.ReactNode;
  message: string;
  logLabel: string;
}> = ({ Icon, title, message, logLabel }) => {
  const { signInWithGoogle } = useAuth();
  const [signingIn, setSigningIn] = React.useState(false);

  const handleSignIn = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (error) {
      console.error(logLabel, error);
      setSigningIn(false);
    }
  };

  return (
    <AuthShell>
      <div className="flex flex-col items-center text-center">
        <div className="w-14 h-14 rounded-2xl bg-brand-blue-primary/10 flex items-center justify-center mb-5">
          <Icon className="w-7 h-7 text-brand-blue-primary" />
        </div>
        <h1 className="text-2xl font-bold text-slate-800 tracking-tight mb-3">
          {title}
        </h1>
        <p className="text-slate-600 mb-7 text-sm sm:text-base leading-relaxed">
          {message}
        </p>
        <Button /* no-tour-anchor: sign-in and setup screen, never on the board */
          onClick={handleSignIn}
          disabled={signingIn}
          type="button"
          textCase="sentence"
          size="lg"
          shape="xl"
          fullWidth
          className="group relative overflow-hidden"
        >
          {signingIn ? (
            <Spinner size="md" className="relative z-10" />
          ) : (
            <span className="flex items-center gap-3 relative z-10">
              <LogIn className="w-5 h-5 transition-transform group-hover:-translate-x-1" />
              Sign in with Google
            </span>
          )}
        </Button>
      </div>
    </AuthShell>
  );
};
