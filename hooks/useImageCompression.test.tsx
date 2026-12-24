import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { AuthContext } from '@/context/AuthContextValue';
import { useImageCompression } from './useImageCompression';

const compress = vi.hoisted(() => vi.fn());

vi.mock('@/utils/imageCompression', () => ({
  compressImageForUpload: compress,
}));

const wrapperFor = (on: boolean) =>
  function Wrapper({ children }: { children: React.ReactNode }) {
    const value = {
      canAccessFeature: (id: string) => on && id === 'image-upload-compression',
    } as unknown as React.ContextType<typeof AuthContext>;
    return (
      <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
    );
  };

const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });

describe('useImageCompression', () => {
  it('passes the file through while the feature is off', async () => {
    const { result } = renderHook(() => useImageCompression(), {
      wrapper: wrapperFor(false),
    });
    expect(await result.current(file)).toBe(file);
    expect(compress).not.toHaveBeenCalled();
  });

  it('compresses once the feature is on', async () => {
    const { result } = renderHook(() => useImageCompression(), {
      wrapper: wrapperFor(true),
    });
    await result.current(file, { maxDimension: 10 });
    expect(compress).toHaveBeenCalledWith(file, { maxDimension: 10 });
  });
});
