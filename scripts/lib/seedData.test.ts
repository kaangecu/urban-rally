import { describe, expect, it } from 'vitest';
import { buildSeed } from './seedData';

describe('buildSeed', () => {
  const seed = buildSeed(new Date('2026-12-01T10:00:00Z'));

  it('has 8 tasks, 2 of each v1 type', () => {
    const types = seed.tasks.map((task) => task.type).sort();
    expect(types).toEqual(['GPS', 'GPS', 'PHOTO', 'PHOTO', 'QUIZ', 'QUIZ', 'VIDEO', 'VIDEO']);
  });

  it('keeps quiz answers off the task documents', () => {
    for (const task of seed.tasks) {
      expect(task).not.toHaveProperty('quizCorrectAnswer');
      expect(task).not.toHaveProperty('acceptedAnswers');
    }
  });

  it('has a private answer for every quiz task and no other', () => {
    const quizIds = seed.tasks.filter((task) => task.type === 'QUIZ').map((task) => task.id);
    expect(Object.keys(seed.answers).sort()).toEqual(quizIds.sort());
    for (const answer of Object.values(seed.answers)) {
      expect(answer.quizCorrectAnswer).toBeDefined();
    }
  });

  it('makes 6 teams with distinct codes', () => {
    expect(new Set(seed.teams.map((team) => team.accessCode)).size).toBe(6);
  });
});
