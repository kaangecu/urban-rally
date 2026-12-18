import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task, Team } from '../../shared/schema';

const sdk = vi.hoisted(() => ({
  callable: vi.fn(),
  uploadImage: vi.fn(),
  uploadVideo: vi.fn(),
  getTeamById: vi.fn(),
}));

vi.mock('firebase/functions', () => ({ httpsCallable: (_functions: unknown, name: string) => (name === 'submitTask' ? sdk.callable : undefined) }));
vi.mock('./firebase.service', () => ({ getFirebaseFunctions: () => ({}), getFirebaseFirestore: () => ({}) }));
vi.mock('./storage.service', () => ({ uploadImage: sdk.uploadImage, uploadVideo: sdk.uploadVideo }));
vi.mock('./team.service', () => ({ getTeamById: sdk.getTeamById }));

const { submitTask } = await import('./submission.service');

const now = new Date();
const team = {
  id: 'team-1', tenantId: 'org', eventId: 'event-1', accessCode: 'ABCD2345',
  memberCount: 1, score: 0, completedTaskIds: [], isActive: true, createdAt: now, updatedAt: now,
} as Team;
const task = (type: Task['type']) => ({ id: `task-${type}`, type, points: 20 }) as Task;
const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
const location = { lat: 52.52, lng: 13.405, accuracy: 10 };
const refreshed = { ...team, score: 20, completedTaskIds: ['task-PHOTO'] };

// Review of #115: files the storage rule would refuse, and a failed score re-read
describe('submitTask before and after the call', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sdk.uploadImage.mockResolvedValue('https://storage/photo');
    sdk.uploadVideo.mockResolvedValue('https://storage/video');
    sdk.callable.mockResolvedValue({ data: { outcome: 'completed', pointsAwarded: 20, isFuzzyMatch: false } });
    sdk.getTeamById.mockResolvedValue(refreshed);
  });

  it('refuses a video over 50 MB before uploading', async () => {
    const big = new File(['x'], 'clip.mp4', { type: 'video/mp4' });
    Object.defineProperty(big, 'size', { value: 51 * 1024 * 1024 });

    await expect(submitTask({ task: task('VIDEO'), team, file: big })).rejects.toThrow('This video is too long. Record a shorter one (under 50 MB).');
    expect(sdk.uploadVideo).not.toHaveBeenCalled();
    expect(sdk.callable).not.toHaveBeenCalled();
  });

  it('refuses a file of the wrong kind before uploading', async () => {
    const clip = new File(['x'], 'clip.mp4', { type: 'video/mp4' });

    await expect(submitTask({ task: task('PHOTO'), team, file: clip })).rejects.toThrow('This task needs a photo.');
    expect(sdk.uploadImage).not.toHaveBeenCalled();
  });

  it('still reports the score when the team re-read fails', async () => {
    sdk.getTeamById.mockRejectedValue(new Error('unavailable'));

    const result = await submitTask({ task: task('PHOTO'), team, file, location });

    expect(result).toMatchObject({ outcome: 'completed', pointsAwarded: 20, team: null });
  });
});
