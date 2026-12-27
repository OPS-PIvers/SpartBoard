import React from 'react';
import { rememberPreviousQuizLibrary } from '@/utils/previousQuizLibraryMemory';

interface LibraryCrashCheckState {
  error: unknown;
  crashed: boolean;
  passOn: boolean;
}

export class LibraryCrashCheck extends React.Component<
  { children: React.ReactNode },
  LibraryCrashCheckState
> {
  override state: LibraryCrashCheckState = {
    error: null,
    crashed: false,
    passOn: false,
  };

  static getDerivedStateFromError(
    error: unknown
  ): Partial<LibraryCrashCheckState> {
    return { error, crashed: true };
  }

  override componentDidCatch(): void {
    rememberPreviousQuizLibrary('check');
    this.setState({ passOn: true });
  }

  override render(): React.ReactNode {
    if (this.state.passOn) throw this.state.error;
    return this.state.crashed ? null : this.props.children;
  }
}
