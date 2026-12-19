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

describe('buildSeed second event (smoke E2E, #138)', () => {
  const seed = buildSeed(new Date('2026-12-01T10:00:00Z'));

  it('has a second event in another city with its own tasks and one team', () => {
    expect(seed.secondEvent.id).not.toBe(seed.teams[0].eventId);
    expect(seed.secondEvent.mapCenter).not.toEqual(seed.event.mapCenter);
    expect(seed.secondTasks.length).toBeGreaterThan(0);
    for (const task of seed.secondTasks) {
      expect(task.eventId).toBe(seed.secondEvent.id);
      expect(task.coordinates).toBeDefined();
      expect(seed.tasks.map((first) => first.id)).not.toContain(task.id);
    }
    expect(seed.secondTeam.eventId).toBe(seed.secondEvent.id);
  });

  it('gives the second team a code no other team has', () => {
    expect(seed.teams.map((team) => team.accessCode)).not.toContain(seed.secondTeam.accessCode);
  });
});
