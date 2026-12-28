import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task, Team } from '../../shared/schema';

// #156: the server's quiz try count and its "no tries left" reach the screen
const sdk = vi.hoisted(() => ({ callable: vi.fn(), getTeamById: vi.fn() }));

vi.mock('firebase/functions', () => ({ httpsCallable: () => sdk.callable }));
vi.mock('./firebase.service', () => ({ getFirebaseFunctions: () => ({}), getFirebaseFirestore: () => ({}) }));
vi.mock('./storage.service', () => ({ uploadImage: vi.fn(), uploadVideo: vi.fn() }));
vi.mock('./team.service', () => ({ getTeamById: sdk.getTeamById }));

const { submitTask } = await import('./submission.service');

const team = { id: 'team-1', tenantId: 'org', eventId: 'event-1', score: 0, completedTaskIds: [] } as unknown as Team;
const quiz = { id: 'quiz-1', type: 'QUIZ', points: 20 } as Task;

describe('submitTask quiz tries', () => {
  beforeEach(() => vi.clearAllMocks());

  it('passes on the tries the server says are left after a wrong answer', async () => {
    sdk.callable.mockResolvedValue({ data: { outcome: 'wrong', pointsAwarded: 0, isFuzzyMatch: false, attemptsLeft: 1 } });

    const result = await submitTask({ task: quiz, team, answer: 'Rhine' });

    expect(result.attemptsLeft).toBe(1);
  });

  it("shows the server's \"No tries left\" with its code, not a signal problem", async () => {
    sdk.callable.mockRejectedValue(
      Object.assign(new Error('No tries left for this quiz.'), { code: 'functions/resource-exhausted' }),
    );

    const error = await submitTask({ task: quiz, team, answer: 'Spree' }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('No tries left for this quiz.');
    expect((error as { code?: string }).code).toBe('resource-exhausted');
  });
});
