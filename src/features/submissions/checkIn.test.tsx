import '@testing-library/jest-dom/vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '../../../shared/schema';
import { useAuthStore } from '../../store/authStore';
import { useTaskStore } from '../../store/taskStore';
import { submitTask } from '../../services/submission.service';
import { TaskDetail } from '../tasks/TaskDetail';
import { TaskSubmission } from './TaskSubmission';

vi.mock('./CameraCapture', () => ({ CameraCapture: () => <p>Camera open</p> }));
vi.mock('../../services/storage.service', () => ({ uploadImage: vi.fn(), uploadVideo: vi.fn() }));
vi.mock('../../services/submission.service', () => ({ submitTask: vi.fn() }));

const gate = { lat: 52.5163, lng: 13.3777 };
const checkIn = { id: 'g', title: 'Gate', description: '', type: 'GPS', points: 10, isActive: true, coordinates: gate, radius: 50 } as Task;
/** A fix this many metres north of the gate */
const fixAt = (metres: number, accuracy: number) =>
  ({ coords: { latitude: gate.lat + metres / 111_195, longitude: gate.lng, accuracy } }) as GeolocationPosition;
const failure = (code: number) => ({ code, message: 'nope', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }) as GeolocationPositionError;

let report: PositionCallback = () => {};
let fail: PositionErrorCallback = () => {};
const getCurrentPosition = vi.fn((ok: PositionCallback, err?: PositionErrorCallback | null) => {
  report = ok;
  fail = err ?? (() => {});
});
let watched: GeolocationPosition | null = null;

beforeEach(() => {
  watched = null;
  getCurrentPosition.mockClear();
  vi.stubGlobal('navigator', {
    ...navigator,
    geolocation: {
      getCurrentPosition,
      watchPosition: vi.fn((ok: PositionCallback) => {
        if (watched) ok(watched);
        return 1;
      }),
      clearWatch: vi.fn(),
    },
  });
  useAuthStore.setState({
    isAuthenticated: true,
    team: { id: 't', eventId: 'e', tenantId: 'x', score: 0, completedTaskIds: [] } as never,
    tenant: { id: 'x', name: 'Rally' } as never,
  });
  useTaskStore.setState({ selectedTask: null });
  vi.mocked(submitTask).mockReset();
});
afterEach(() => vi.unstubAllGlobals());

// #161: the detail and the capture use one rule, GPS accuracy included
describe('Check-in distance', () => {
  it('opens the camera at 70 m with ±30 m accuracy and a 50 m radius', () => {
    render(<TaskSubmission task={checkIn} onSuccess={() => {}} onCancel={() => {}} />);
    act(() => report(fixAt(70, 30)));
    expect(screen.getByText('Camera open')).toBeInTheDocument();
    expect(screen.queryByText(/too far/i)).not.toBeInTheDocument();
  });

  it('lets the detail check in at the same position', () => {
    watched = fixAt(70, 30);
    useTaskStore.setState({ selectedTask: checkIn });
    render(<TaskDetail />);
    expect(screen.getByRole('button', { name: 'Check in' })).toBeEnabled();
  });

  it('blocks the capture beyond the radius plus the accuracy', () => {
    render(<TaskSubmission task={checkIn} onSuccess={() => {}} onCancel={() => {}} />);
    act(() => report(fixAt(90, 30)));
    expect(screen.queryByText('Camera open')).not.toBeInTheDocument();
    expect(screen.getByText(/too far/i)).toBeInTheDocument();
  });

  it('blocks the detail at the same position', () => {
    watched = fixAt(90, 30);
    useTaskStore.setState({ selectedTask: checkIn });
    render(<TaskDetail />);
    expect(screen.getByRole('button', { name: 'Check in' })).toBeDisabled();
  });
});

// #160: with location denied, the player hears why before taking any photo
describe('Check-in without a position', () => {
  it('shows the location error instead of the camera, and uploads nothing', () => {
    render(<TaskSubmission task={checkIn} onSuccess={() => {}} onCancel={() => {}} />);
    act(() => fail(failure(1)));
    expect(screen.getByText('Turn on location to check in')).toBeInTheDocument();
    expect(screen.queryByText('Camera open')).not.toBeInTheDocument();
    expect(submitTask).not.toHaveBeenCalled();
  });
});

// #171 item 5: "Checking your location…" can't hang for ever
describe('Checking your location', () => {
  it('asks the phone for a position with a time limit', () => {
    render(<TaskSubmission task={checkIn} onSuccess={() => {}} onCancel={() => {}} />);
    expect(getCurrentPosition.mock.calls[0][2]).toMatchObject({ timeout: expect.any(Number) });
  });

  it('says so when no position comes in time, with a way back', async () => {
    const onCancel = vi.fn();
    render(<TaskSubmission task={checkIn} onSuccess={() => {}} onCancel={onCancel} />);
    act(() => fail(failure(3)));
    expect(screen.queryByText('Checking your location…')).not.toBeInTheDocument();
    expect(screen.getByText("Couldn't find your location")).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onCancel).toHaveBeenCalled();
  });

  it('can be cancelled while it waits', async () => {
    const onCancel = vi.fn();
    render(<TaskSubmission task={checkIn} onSuccess={() => {}} onCancel={onCancel} />);
    expect(screen.getByText('Checking your location…')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
  });
});
