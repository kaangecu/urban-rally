import { describe, expect, it } from 'vitest';
import { checkQuizAnswer, normalizeAnswer } from './quizValidation';

describe('normalizeAnswer', () => {
  it.each([
    ['  Berlin  ', 'berlin'],
    ['MÜNCHEN', 'munchen'],
    ['Café  au   lait', 'cafe au lait'],
    ['Brandenburger Tor!', 'brandenburger tor'],
    ['Erasmus-Student-Network', 'erasmus student network'],
  ])('%j becomes %j', (input, expected) => {
    expect(normalizeAnswer(input)).toBe(expected);
  });
});

describe('checkQuizAnswer: text', () => {
  const text = (quizCorrectAnswer: string) => ({ quizType: 'text' as const, quizCorrectAnswer });

  it.each([
    // [answer, correct, isCorrect, isFuzzyMatch]
    ['Berlin', 'Berlin', true, false],
    ['berlin', 'Berlin', true, false],
    ['  BERLIN ', 'Berlin', true, false],
    ['Munchen', 'München', true, false],
    ['Spree.', 'Spree', true, false],
    // Typos within the limit (the old fuzzy matcher rejected these)
    ['Berln', 'Berlin', true, true],
    ['Beriln', 'Berlin', true, true],
    ['Brlin', 'Berlin', true, true],
    ['Washinton', 'Washington', true, true],
    ['Tokio', 'Tokyo', true, true],
    ['Moskow', 'Moscow', true, true],
    ['Bejing', 'Beijing', true, true],
    ['Erasmus Student Netwrok', 'Erasmus Student Network', true, true],
    // Too far off
    ['Paris', 'Berlin', false, false],
    ['xyz', 'Berlin', false, false],
    ['', 'Berlin', false, false],
    ['Bern', 'Berlin', false, false],
    // Short answers must be exact
    ['Ulm', 'Uln', false, false],
    ['H20', 'H2O', false, false],
  ] as const)('%j for %j: correct %s, fuzzy %s', (answer, correct, isCorrect, isFuzzyMatch) => {
    const result = checkQuizAnswer(answer, text(correct));
    expect(result.isCorrect).toBe(isCorrect);
    expect(result.isFuzzyMatch).toBe(isFuzzyMatch);
  });

  it('gives full points for an exact match, 95% for a typo, none when wrong', () => {
    expect(checkQuizAnswer('Berlin', text('Berlin')).pointsMultiplier).toBe(1);
    expect(checkQuizAnswer('Berln', text('Berlin')).pointsMultiplier).toBe(0.95);
    expect(checkQuizAnswer('Paris', text('Berlin')).pointsMultiplier).toBe(0);
  });

  it('compares a numeric answer as a number, never fuzzily', () => {
    expect(checkQuizAnswer('1776', text('1776')).isCorrect).toBe(true);
    expect(checkQuizAnswer('1777', text('1776')).isCorrect).toBe(false);
    expect(checkQuizAnswer('422', text('42')).isCorrect).toBe(false);
  });
});

describe('checkQuizAnswer: number', () => {
  it.each([
    // [answer, correct, tolerance, isCorrect]
    ['1989', 1989, undefined, true],
    ['1990', 1989, undefined, false],
    ['42', '42', undefined, true],
    ['422', 42, undefined, false],
    ['368 m', 368, undefined, true],
    ['about 368m', 368, undefined, true],
    ['3,5', 3.5, undefined, true],
    ['3.5 km', 3.5, undefined, true],
    ['370', 368, 5, true],
    ['374', 368, 5, false],
    ['-4', -4, undefined, true],
    ['no idea', 368, undefined, false],
    ['', 368, undefined, false],
  ] as const)('%j for %j (tolerance %s): correct %s', (answer, quizCorrectAnswer, quizTolerance, isCorrect) => {
    const result = checkQuizAnswer(answer, { quizType: 'number', quizCorrectAnswer, quizTolerance });
    expect(result.isCorrect).toBe(isCorrect);
    expect(result.isFuzzyMatch).toBe(false);
    expect(result.pointsMultiplier).toBe(isCorrect ? 1 : 0);
  });
});

describe('checkQuizAnswer: multiple choice', () => {
  const question = {
    quizType: 'multiple-choice' as const,
    quizOptions: ['1961', '1989', '1990', '1991'],
    quizCorrectAnswer: '1989',
  };

  it('accepts the right choice', () => {
    expect(checkQuizAnswer('1989', question)).toEqual({ isCorrect: true, isFuzzyMatch: false, pointsMultiplier: 1 });
  });

  it('rejects a wrong choice, even a close one', () => {
    expect(checkQuizAnswer('1990', question).isCorrect).toBe(false);
    expect(checkQuizAnswer('1961', question).isCorrect).toBe(false);
  });

  it('never matches a text choice fuzzily', () => {
    const cities = { quizType: 'multiple-choice' as const, quizOptions: ['Berlin', 'Bern'], quizCorrectAnswer: 'Berlin' };
    expect(checkQuizAnswer('berlin', cities).isCorrect).toBe(true);
    expect(checkQuizAnswer('Berln', cities).isCorrect).toBe(false);
  });
});

describe('checkQuizAnswer: thousands separators', () => {
  it.each([
    // [answer, correct, isCorrect]
    ['1.000', 1000, true],
    ['1,000', 1000, true],
    ['1.500 m', 1500, true],
    ['12.345.678', 12345678, true],
    ['1,5', 1.5, true],
    ['1.50', 1.5, true],
    ['1.000', 1, false],
  ] as const)('%j for %j: correct %s', (answer, quizCorrectAnswer, isCorrect) => {
    expect(checkQuizAnswer(answer, { quizType: 'number', quizCorrectAnswer }).isCorrect).toBe(isCorrect);
  });
});

describe('checkQuizAnswer: grouping and decimals together (C2 review)', () => {
  it.each([
    // [answer, correct, isCorrect]
    ['1,000.5', 1000.5, true],
    ['1.000,5', 1000.5, true],
    ['1,000.5', 1000, false],
    ['1.000,5', 1000, false],
  ] as const)('%j for %j: correct %s', (answer, quizCorrectAnswer, isCorrect) => {
    expect(checkQuizAnswer(answer, { quizType: 'number', quizCorrectAnswer }).isCorrect).toBe(isCorrect);
  });
});
