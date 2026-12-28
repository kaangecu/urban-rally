/**
 * Checks a quiz answer against its private answer (tasks/{id}/private/answer).
 * Pure, with no Firebase or React import: submitTask runs it on the server.
 *
 * - text: accents, case, punctuation and extra spaces are ignored, and a few
 *   typos are forgiven for 95% of the points (none for answers of 4 letters
 *   or fewer, 1 up to 8 letters, 2 above). ß matches ss, and ä, ö, ü match
 *   both a, o, u and ae, oe, ue. Numeric answers are compared as numbers, and
 *   the numbers inside a text answer ("Apollo 11") must match exactly.
 * - number: the first number in the answer ("368 m", "3,5") within the tolerance.
 * - multiple-choice: the exact choice (case and spaces aside), never fuzzy.
 */

import type { QuizAnswer, Task } from './schema';

export type QuizQuestion = Pick<Task, 'quizType'> & QuizAnswer;

export interface QuizCheck {
  isCorrect: boolean;
  isFuzzyMatch: boolean;
  pointsMultiplier: number;
}

export const FUZZY_POINTS_MULTIPLIER = 0.95;
/** Longest answer submitTask takes; the quiz field stops there too. */
export const MAX_QUIZ_ANSWER_LENGTH = 200;

const CORRECT: QuizCheck = { isCorrect: true, isFuzzyMatch: false, pointsMultiplier: 1 };
const WRONG: QuizCheck = { isCorrect: false, isFuzzyMatch: false, pointsMultiplier: 0 };
// A separator followed by exactly three digits groups thousands (1.000 and 1,000
// are 1000); any other separator is the decimal point (3,5 and 1.50). After
// grouping, the other separator is the decimal point (1,000.5 and 1.000,5).
const NUMBER = /-?\d{1,3}(?:([.,])\d{3}(?!\d))(?:\1\d{3}(?!\d))*(?:(?!\1)[.,]\d+)?|-?\d+(?:[.,]\d+)?/;

const NUMBERS = new RegExp(NUMBER.source, 'g');
const UMLAUTS: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue' };

export function normalizeAnswer(value: string): string {
  return value
    .toLowerCase()
    .replaceAll('ß', 'ss')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function parseNumber(value: string | number): number | undefined {
  if (typeof value === 'number') return value;
  const match = NUMBER.exec(value);
  if (!match) return undefined;
  const digits = match[1] ? match[0].replaceAll(match[1], '') : match[0];
  return Number(digits.replace(',', '.'));
}

/**
 * The numbers in a text answer, and the answer with each number replaced by
 * 0, so words can be matched fuzzily and numbers exactly. A minus right after
 * a letter or digit is a hyphen ("Apollo-11"), not a sign.
 */
function splitNumbers(value: string): { words: string; numbers: number[] } {
  const numbers: number[] = [];
  const words = value.replace(NUMBERS, (match, _separator, offset: number) => {
    const hyphen = match.startsWith('-') && /[\p{L}\p{N}]/u.test(value[offset - 1] ?? '');
    numbers.push(parseNumber(hyphen ? match.slice(1) : match)!);
    return hyphen ? '- 0 ' : ' 0 ';
  });
  return { words, numbers };
}

/** The spellings a text answer can be matched as: umlauts as plain vowels and as ae, oe, ue. */
function spellings(value: string): string[] {
  const plain = normalizeAnswer(value);
  const umlauts = normalizeAnswer(value.normalize('NFC').toLowerCase().replace(/[äöü]/g, (c) => UMLAUTS[c]));
  return plain === umlauts ? [plain] : [plain, umlauts];
}

function isNumeric(value: string | number): boolean {
  return typeof value === 'number' || new RegExp(`^\\s*(?:${NUMBER.source})\\s*$`).test(value);
}

/** Optimal string alignment distance: edits, where swapping two neighbours is one edit. */
function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

function allowedTypos(correct: string): number {
  if (correct.length <= 4) return 0;
  return correct.length <= 8 ? 1 : 2;
}

function checkNumber(answer: string, correct: string | number, tolerance = 0): QuizCheck {
  const given = parseNumber(answer);
  const expected = parseNumber(correct);
  if (given === undefined || expected === undefined) return WRONG;
  // Allow for rounding: 1.0 - 1.1 is 0.10000000000000009, not 0.1
  const slack = 1e-9 * Math.max(1, Math.abs(expected));
  return Math.abs(given - expected) <= tolerance + slack ? CORRECT : WRONG;
}

export function checkQuizAnswer(answer: string, question: QuizQuestion): QuizCheck {
  const { quizType = 'text', quizCorrectAnswer, quizTolerance } = question;

  if (quizType === 'number') return checkNumber(answer, quizCorrectAnswer, quizTolerance);

  if (quizType === 'multiple-choice') {
    const choice = (value: string) => value.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
    return choice(answer) && choice(answer) === choice(String(quizCorrectAnswer)) ? CORRECT : WRONG;
  }
  if (isNumeric(quizCorrectAnswer)) return checkNumber(answer, quizCorrectAnswer, quizTolerance);

  const given = splitNumbers(answer);
  const expected = splitNumbers(String(quizCorrectAnswer));
  if (!normalizeAnswer(answer)) return WRONG;
  if (given.numbers.join() !== expected.numbers.join()) return WRONG;

  const givenSpellings = spellings(given.words);
  const expectedSpellings = spellings(expected.words);
  if (givenSpellings.some((g) => expectedSpellings.includes(g))) return CORRECT;

  const close = givenSpellings.some((g) =>
    expectedSpellings.some((e) => editDistance(g, e) <= allowedTypos(e)),
  );
  return close ? { isCorrect: true, isFuzzyMatch: true, pointsMultiplier: FUZZY_POINTS_MULTIPLIER } : WRONG;
}
