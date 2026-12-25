import { APP_NAME } from '@/config/constants';
import { AlertCircle } from 'lucide-react';

export const AuthShell: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <div className="relative h-screen w-screen flex items-center justify-center bg-slate-50 overflow-hidden font-sans">
    <div className="absolute inset-0 bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] bg-size-[16px_16px] opacity-50" />
    <div className="absolute top-1/4 -left-1/4 w-[500px] h-[500px] rounded-full blur-[100px] bg-brand-blue-primary/20" />
    <div className="absolute -bottom-1/4 -right-1/4 w-[500px] h-[500px] bg-brand-red-primary/10 rounded-full blur-[100px]" />
    <div className="relative z-10 bg-white/90 backdrop-blur-xl p-8 sm:p-10 rounded-3xl shadow-[0_8px_30px_rgb(0,0,0,0.04)] border border-slate-100/60 ring-1 ring-slate-900/5 max-w-md w-full mx-4">
      {children}
    </div>
  </div>
);

export const ErrorCard: React.FC<{
  title: string;
  message: string;
  action?: React.ReactNode;
}> = ({ title, message, action }) => (
  <AuthShell>
    <div className="flex flex-col items-center text-center">
      <div className="w-14 h-14 rounded-2xl bg-brand-red-primary/10 flex items-center justify-center mb-5">
        <AlertCircle className="w-7 h-7 text-brand-red-primary" />
      </div>
      <h1 className="text-2xl font-bold text-slate-800 tracking-tight mb-3">
        {title}
      </h1>
      <p className="text-slate-600 mb-6 text-sm sm:text-base leading-relaxed">
        {message}
      </p>
      {action}
      <a
        href="/"
        className="mt-4 text-sm text-brand-blue-primary hover:text-brand-blue-dark font-medium"
      >
        Return to {APP_NAME}
      </a>
    </div>
  </AuthShell>
);
