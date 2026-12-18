import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sw = vi.hoisted(() => ({ updateServiceWorker: vi.fn(), options: undefined as unknown, setNeedRefresh: undefined as unknown }));

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: (options: unknown) => {
    sw.options = options;
    const needRefresh = useState(false);
    const offlineReady = useState(false);
    sw.setNeedRefresh = needRefresh[1];
    return { needRefresh, offlineReady, updateServiceWorker: sw.updateServiceWorker };
  },
}));

const { useUpdatePrompt } = await import('./useUpdatePrompt');

describe('useUpdatePrompt', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows nothing until a new version is waiting', () => {
    const { result } = renderHook(() => useUpdatePrompt());
    expect(result.current.updateReady).toBe(false);
    expect(sw.updateServiceWorker).not.toHaveBeenCalled();
  });

  it('reports an update when the new service worker is waiting', () => {
    const { result } = renderHook(() => useUpdatePrompt());
    act(() => (sw.setNeedRefresh as (value: boolean) => void)(true));
    expect(result.current.updateReady).toBe(true);
  });

  it('only activates the new version when the player taps update', async () => {
    const { result } = renderHook(() => useUpdatePrompt());
    act(() => (sw.setNeedRefresh as (value: boolean) => void)(true));
    expect(sw.updateServiceWorker).not.toHaveBeenCalled();

    await act(() => result.current.update());

    expect(sw.updateServiceWorker).toHaveBeenCalledWith(true);
  });

  it('can be dismissed to keep playing on the old version', () => {
    const { result } = renderHook(() => useUpdatePrompt());
    act(() => (sw.setNeedRefresh as (value: boolean) => void)(true));
    act(() => result.current.dismiss());
    expect(result.current.updateReady).toBe(false);
  });
});
