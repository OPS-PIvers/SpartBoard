import React from 'react';
import { RotateCw } from 'lucide-react';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { reportToErrorSink } from '@/utils/logError';
import { attemptChunkReload, isChunkLoadError } from '@/utils/chunkLoadError';
import { LazyChunkFailedTile } from './LazyChunkFailedTile';

interface LazyChunkErrorBoundaryProps {
  children: React.ReactNode;
  fallback?: (state: {
    onRetry: () => void;
    updating: boolean;
  }) => React.ReactNode;
}

interface LazyChunkErrorBoundaryState {
  error: Error | null;
  reloadInFlight: boolean;
}

export class LazyChunkErrorBoundary extends React.Component<
  LazyChunkErrorBoundaryProps,
  LazyChunkErrorBoundaryState
> {
  override state: LazyChunkErrorBoundaryState = {
    error: null,
    reloadInFlight: false,
  };

  static getDerivedStateFromError(
    error: Error
  ): Partial<LazyChunkErrorBoundaryState> {
    return { error };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo) {
    if (isChunkLoadError(error)) {
      const reloaded = attemptChunkReload();
      if (reloaded) {
        console.warn(
          '[LazyChunkErrorBoundary] Chunk load failed — reloading',
          error.message
        );
        this.setState({ reloadInFlight: true });
      } else {
        console.warn(
          '[LazyChunkErrorBoundary] Chunk load failed and reload already attempted this session — showing retry UI',
          error.message
        );
      }
      return;
    }
    reportToErrorSink('widget-stopped-working', error);
    console.error(
      '[LazyChunkErrorBoundary] Widget render error',
      error,
      info.componentStack
    );
  }

  handleRetry = () => {
    if (isChunkLoadError(this.state.error)) {
      window.location.reload();
      return;
    }
    this.setState({ error: null, reloadInFlight: false });
  };

  override render() {
    const { error, reloadInFlight } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback) {
      return this.props.fallback({
        onRetry: this.handleRetry,
        updating: reloadInFlight,
      });
    }

    if (reloadInFlight) {
      return (
        <ScaledEmptyState
          icon={RotateCw}
          title="Updating…"
          iconClassName="text-slate-400 animate-spin"
        />
      );
    }

    return <LazyChunkFailedTile onRetry={this.handleRetry} />;
  }
}
