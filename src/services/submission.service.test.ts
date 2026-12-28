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

describe('submitTask', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sdk.uploadImage.mockResolvedValue('https://storage/photo');
    sdk.uploadVideo.mockResolvedValue('https://storage/video');
    sdk.callable.mockResolvedValue({ data: { outcome: 'completed', pointsAwarded: 20, isFuzzyMatch: false } });
    sdk.getTeamById.mockResolvedValue(refreshed);
  });

  it('uploads the photo to the team path, then calls submitTask, then reads the new score', async () => {
    const result = await submitTask({ task: task('PHOTO'), team, file, location });

    expect(sdk.uploadImage).toHaveBeenCalledWith(file, 'submissions/org/event-1/team-1/task-PHOTO', undefined);
    expect(sdk.callable).toHaveBeenCalledWith({ taskId: 'task-PHOTO', location });
    expect(sdk.uploadImage.mock.invocationCallOrder[0]).toBeLessThan(sdk.callable.mock.invocationCallOrder[0]);
    expect(result).toEqual({ outcome: 'completed', pointsAwarded: 20, isFuzzyMatch: false, team: refreshed });
  });

  it('uploads a video with the video uploader', async () => {
    const onProgress = vi.fn();
    await submitTask({ task: task('VIDEO'), team, file, onProgress });

    expect(sdk.uploadVideo).toHaveBeenCalledWith(file, 'submissions/org/event-1/team-1/task-VIDEO', onProgress);
    expect(sdk.uploadImage).not.toHaveBeenCalled();
  });

  it('sends a quiz answer without an upload', async () => {
    await submitTask({ task: task('QUIZ'), team, answer: 'Spree' });

    expect(sdk.uploadImage).not.toHaveBeenCalled();
    expect(sdk.callable).toHaveBeenCalledWith({ taskId: 'task-QUIZ', answer: 'Spree' });
  });

  it('does not re-read the team after a wrong answer', async () => {
    sdk.callable.mockResolvedValue({ data: { outcome: 'wrong', pointsAwarded: 0, isFuzzyMatch: false } });

    const result = await submitTask({ task: task('QUIZ'), team, answer: 'Rhine' });

    expect(result).toEqual({ outcome: 'wrong', pointsAwarded: 0, isFuzzyMatch: false, team: null });
    expect(sdk.getTeamById).not.toHaveBeenCalled();
  });

  it('stops before submitTask when the upload fails', async () => {
    sdk.uploadImage.mockRejectedValue(new Error('network'));

    await expect(submitTask({ task: task('PHOTO'), team, file })).rejects.toThrow('Upload failed');
    expect(sdk.callable).not.toHaveBeenCalled();
  });

  it("shows the function's message when it refuses the submit", async () => {
    sdk.callable.mockRejectedValue(
      Object.assign(new Error('This task is not open right now.'), { code: 'functions/failed-precondition' }),
    );

    await expect(submitTask({ task: task('GPS'), team, location })).rejects.toThrow('This task is not open right now.');
    expect(sdk.getTeamById).not.toHaveBeenCalled();
  });

  it('shows a retry message when the function fails unexpectedly', async () => {
    sdk.callable.mockRejectedValue(Object.assign(new Error('INTERNAL'), { code: 'functions/internal' }));

    await expect(submitTask({ task: task('GPS'), team, location })).rejects.toThrow('Could not send. Try again.');
  });

  it('does not upload again for a task the team already finished', async () => {
    await submitTask({ task: task('PHOTO'), team: { ...team, completedTaskIds: ['task-PHOTO'] }, file });

    expect(sdk.uploadImage).not.toHaveBeenCalled();
    expect(sdk.callable).toHaveBeenCalledWith({ taskId: 'task-PHOTO' });
  });

  it('carries on when the file is already uploaded (a retry after a failed send)', async () => {
    sdk.uploadImage.mockRejectedValue(Object.assign(new Error('denied'), { code: 'storage/unauthorized' }));

    const result = await submitTask({ task: task('PHOTO'), team, file });

    expect(sdk.callable).toHaveBeenCalledWith({ taskId: 'task-PHOTO' });
    expect(result.outcome).toBe('completed');
  });
});

// #154: a refused upload to a path with no file is an error, not "already uploaded"
describe('submitTask with a refused upload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows the player a message and does not call submitTask', async () => {
    sdk.uploadImage.mockRejectedValue(Object.assign(new Error('refused'), { code: 'storage/upload-refused' }));

    await expect(submitTask({ task: task('PHOTO'), team, file })).rejects.toThrow('could not be uploaded');
    expect(sdk.callable).not.toHaveBeenCalled();
  });
});

// #169: each refusal reason gets its own player message
describe('submitTask upload messages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('says the photo is too big when it is still over 5 MB', async () => {
    sdk.uploadImage.mockRejectedValue(Object.assign(new Error('big'), { code: 'storage/file-too-large' }));

    await expect(submitTask({ task: task('PHOTO'), team, file })).rejects.toThrow('This photo is too big');
    expect(sdk.callable).not.toHaveBeenCalled();
  });

  it('asks for a photo when the file is not one, without uploading', async () => {
    const svg = new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' });

    await expect(submitTask({ task: task('PHOTO'), team, file: svg })).rejects.toThrow('This task needs a photo.');
    expect(sdk.uploadImage).not.toHaveBeenCalled();
  });

  it('tells the player to reopen the app when the team login is refused', async () => {
    sdk.uploadImage.mockRejectedValue(Object.assign(new Error('refused'), { code: 'storage/upload-refused' }));

    await expect(submitTask({ task: task('PHOTO'), team, file })).rejects.toThrow('Reopen the app and try again.');
  });
});
