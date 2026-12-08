import React, { ButtonHTMLAttributes } from 'react';
import { pieceMarker } from '@/utils/pieceMarker';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'success'
  | 'danger'
  | 'ghost-danger'
  | 'ghost'
  | 'hero'
  | 'dark'
  | 'outline'
  | 'quiet'
  | 'danger-solid';
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg' | 'icon';
export type ButtonShape = 'default' | 'pill' | 'square' | 'xl';
export type ButtonTextCase = 'caps' | 'sentence';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  shape?: ButtonShape;
  /** `sentence` drops the all-caps label for dialog footers and forms. */
  textCase?: ButtonTextCase;
  fullWidth?: boolean;
  isLoading?: boolean;
  icon?: React.ReactNode;
  ref?: React.Ref<HTMLButtonElement>;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  shape = 'default',
  textCase = 'caps',
  fullWidth = false,
  isLoading = false,
  className = '',
  children,
  icon,
  disabled,
  ref,
  ...props
}) => {
  const baseStyles =
    'transition duration-160 ease-out enabled:active:scale-[0.97] flex items-center justify-center focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary focus-visible:ring-offset-2 focus-visible:ring-offset-white disabled:opacity-50 disabled:cursor-not-allowed';

  const variantStyles: Record<ButtonVariant, string> = {
    primary:
      'bg-brand-blue-primary text-white shadow-xs hover:bg-brand-blue-light',
    secondary: 'bg-slate-200 text-slate-600 hover:bg-slate-300',
    success: 'bg-emerald-600 text-white shadow-xs hover:bg-emerald-700',
    danger: 'bg-red-50 text-red-600 hover:bg-red-100',
    'ghost-danger': 'text-red-500 hover:bg-red-50 hover:text-red-600',
    ghost:
      'text-slate-600 hover:text-brand-blue-primary hover:bg-brand-blue-lighter',
    hero: 'bg-brand-blue-primary text-white shadow-lg shadow-brand-blue-primary/30 hover:bg-brand-blue-dark hover:-translate-y-1',
    dark: 'bg-brand-gray-dark text-white shadow-xs hover:bg-brand-gray-darkest',
    outline:
      'border border-slate-200 bg-white text-slate-700 shadow-xs hover:bg-slate-50 hover:border-slate-300',
    quiet: 'text-slate-600 hover:bg-slate-100 hover:text-slate-800',
    'danger-solid':
      'bg-brand-red-primary text-white shadow-xs hover:bg-brand-red-dark',
  };

  const sizeStyles: Record<ButtonSize, string> = {
    xs: 'gap-1 px-2.5 py-1',
    sm: 'gap-2 px-3 py-1.5',
    md: 'gap-2 px-4 py-2',
    lg: 'gap-2 px-6 py-4',
    icon: 'p-2',
  };

  const textStyles: Record<ButtonTextCase, Record<ButtonSize, string>> = {
    caps: {
      xs: 'text-xxs font-black uppercase tracking-widest',
      sm: 'text-xxs font-black uppercase tracking-widest',
      md: 'text-xxs font-black uppercase tracking-widest',
      lg: 'text-xs font-black uppercase tracking-widest',
      icon: '',
    },
    sentence: {
      xs: 'text-xs font-bold',
      sm: 'text-xs font-bold',
      md: 'text-sm font-bold',
      lg: 'text-base font-bold',
      icon: '',
    },
  };

  const shapeStyles: Record<ButtonShape, string> = {
    default: 'rounded-lg',
    pill: 'rounded-full',
    square: 'rounded-none',
    xl: 'rounded-xl',
  };

  const computedClass = `${baseStyles} ${variantStyles[variant]} ${sizeStyles[size]} ${textStyles[textCase][size]} ${shapeStyles[shape]} ${fullWidth ? 'w-full' : ''} ${className}`;

  return (
    <button
      ref={ref}
      {...pieceMarker(
        'Button',
        {
          variant,
          size,
          shape,
          textCase,
          fullWidth,
          isLoading,
          disabled,
          children: typeof children === 'string' ? children : undefined,
        },
        'children'
      )}
      type="button"
      className={computedClass}
      disabled={(disabled ?? false) || isLoading}
      {...props}
    >
      {isLoading ? (
        <svg
          className="animate-spin h-4 w-4 text-current"
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
          ></circle>
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
          ></path>
        </svg>
      ) : (
        <>
          {icon}
          {children}
        </>
      )}
    </button>
  );
};
