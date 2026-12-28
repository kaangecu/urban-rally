import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CameraCapture } from './CameraCapture';
import { VideoCapture } from './VideoCapture';

// Every stream handed out, so a test can check that none is left running
let streams: Array<{ stop: ReturnType<typeof vi.fn> }> = [];
const newStream = () => {
  const stop = vi.fn();
  streams.push({ stop });
  return { getTracks: () => [{ stop }] } as unknown as MediaStream;
};
const running = () => streams.filter((s) => s.stop.mock.calls.length === 0).length;
const getUserMedia = vi.fn(async () => newStream());

beforeEach(() => {
  streams = [];
  getUserMedia.mockReset().mockImplementation(async () => newStream());
  vi.stubGlobal('navigator', {
    ...navigator,
    permissions: { query: vi.fn(async () => ({ state: 'granted' })) },
    mediaDevices: { getUserMedia },
  });
  vi.stubGlobal('MediaRecorder', class { static isTypeSupported() { return true; } });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const enable = async () => {
  fireEvent.click(screen.getByRole('button', { name: /enable camera/i }));
  await act(async () => {});
};
const cancel = () => fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[0]);

describe('VideoCapture camera and mic streams', () => {
  it('asks for the camera and mic once when opened', async () => {
    render(<VideoCapture onCapture={() => {}} onCancel={() => {}} />);
    await enable();
    expect(getUserMedia).toHaveBeenCalledOnce();
  });

  it('stops every stream on unmount', async () => {
    const { unmount } = render(<VideoCapture onCapture={() => {}} onCancel={() => {}} />);
    await enable();
    unmount();
    expect(streams.length).toBeGreaterThan(0);
    expect(running()).toBe(0);
  });

  it('stops every stream on cancel', async () => {
    render(<VideoCapture onCapture={() => {}} onCancel={() => {}} />);
    await enable();
    cancel();
    expect(streams.length).toBeGreaterThan(0);
    expect(running()).toBe(0);
  });

  it('stops a stream that arrives after cancel', async () => {
    let resolve: (stream: MediaStream) => void = () => {};
    getUserMedia.mockImplementation(() => new Promise<MediaStream>((r) => { resolve = r; }));
    render(<VideoCapture onCapture={() => {}} onCancel={() => {}} />);
    await enable();
    cancel();
    await act(async () => resolve(newStream()));
    expect(running()).toBe(0);
  });
});

describe('CameraCapture retry after OverconstrainedError', () => {
  it('leaves no camera running when cancelled before the retry', async () => {
    vi.useFakeTimers();
    getUserMedia.mockImplementationOnce(async () => {
      throw Object.assign(new Error('overconstrained'), { name: 'OverconstrainedError' });
    });
    const onCancel = vi.fn();
    render(<CameraCapture onCapture={() => {}} onCancel={onCancel} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(getUserMedia).toHaveBeenCalledOnce();

    cancel();
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });

    expect(onCancel).toHaveBeenCalled();
    expect(running()).toBe(0);
  });
});
