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

describe('checkQuizAnswer: numbers inside text answers (#157)', () => {
  const text = (quizCorrectAnswer: string) => ({ quizType: 'text' as const, quizCorrectAnswer });

  it.each([
    ['Apollo 12', 'Apollo 11'],
    ['im Jahr 1988', 'im Jahr 1989'],
    ['4 Türme', '3 Türme'],
    ['11 Uhr', '12 Uhr'],
  ])('%j for %j is wrong: a different number is not a typo', (answer, correct) => {
    expect(checkQuizAnswer(answer, text(correct))).toEqual({ isCorrect: false, isFuzzyMatch: false, pointsMultiplier: 0 });
  });

  it('still forgives a typo in the words when the number matches', () => {
    expect(checkQuizAnswer('Apolo 11', text('Apollo 11'))).toEqual({ isCorrect: true, isFuzzyMatch: true, pointsMultiplier: 0.95 });
  });
});

describe('checkQuizAnswer: German spellings without ß or umlauts (#158)', () => {
  const text = (quizCorrectAnswer: string) => ({ quizType: 'text' as const, quizCorrectAnswer });

  it.each([
    ['Strasse', 'Straße'],
    ['Schloss', 'Schloß'],
    ['Baer', 'Bär'],
    ['Mueller', 'Müller'],
  ])('%j and %j score full points both ways round', (plain, german) => {
    expect(checkQuizAnswer(plain, text(german))).toEqual({ isCorrect: true, isFuzzyMatch: false, pointsMultiplier: 1 });
    expect(checkQuizAnswer(german, text(plain))).toEqual({ isCorrect: true, isFuzzyMatch: false, pointsMultiplier: 1 });
  });

  it('keeps the plain-vowel spelling as it was', () => {
    expect(checkQuizAnswer('Bar', text('Bär'))).toEqual({ isCorrect: true, isFuzzyMatch: false, pointsMultiplier: 1 });
    expect(checkQuizAnswer('Bär', text('Bar'))).toEqual({ isCorrect: true, isFuzzyMatch: false, pointsMultiplier: 1 });
  });
});

describe('checkQuizAnswer: sign and decimal point (#168)', () => {
  it.each([
    ['18', '-18'],
    ['10 5', '10.5'],
    ['18 Grad', '-18 Grad'],
  ])('text %j for %j is wrong', (answer, quizCorrectAnswer) => {
    expect(checkQuizAnswer(answer, { quizType: 'text', quizCorrectAnswer }).isCorrect).toBe(false);
  });

  it.each([
    ['C', ['C', 'C++', 'Java'], 'C++'],
    ['1', ['1', '-1'], '-1'],
    ['1.5', ['1.5', '1,5'], '1,5'],
  ])('multiple choice %j for %j is wrong', (answer, quizOptions, quizCorrectAnswer) => {
    expect(checkQuizAnswer(answer, { quizType: 'multiple-choice', quizOptions, quizCorrectAnswer }).isCorrect).toBe(false);
  });

  it('accepts the exact choice that has punctuation', () => {
    const question = { quizType: 'multiple-choice' as const, quizOptions: ['C', 'C++'], quizCorrectAnswer: 'C++' };
    expect(checkQuizAnswer('C++', question).isCorrect).toBe(true);
  });
});

describe('checkQuizAnswer: tolerance edges (#168)', () => {
  it.each([
    ['1.0', true],
    ['1.2', true],
    ['0.99', false],
    ['1.21', false],
  ])('%j for 1.1 with tolerance 0.1: correct %s', (answer, isCorrect) => {
    expect(checkQuizAnswer(answer, { quizType: 'number', quizCorrectAnswer: 1.1, quizTolerance: 0.1 }).isCorrect).toBe(isCorrect);
  });
});
