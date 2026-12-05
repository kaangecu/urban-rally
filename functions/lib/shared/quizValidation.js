"use strict";
/**
 * Checks a quiz answer against its private answer (tasks/{id}/private/answer).
 * Pure, with no Firebase or React import: submitTask runs it on the server.
 *
 * - text: accents, case, punctuation and extra spaces are ignored, and a few
 *   typos are forgiven for 95% of the points (none for answers of 4 letters
 *   or fewer, 1 up to 8 letters, 2 above). Numeric answers are compared as numbers.
 * - number: the first number in the answer ("368 m", "3,5") within the tolerance.
 * - multiple-choice: the exact choice, never fuzzy.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.FUZZY_POINTS_MULTIPLIER = void 0;
exports.normalizeAnswer = normalizeAnswer;
exports.checkQuizAnswer = checkQuizAnswer;
exports.FUZZY_POINTS_MULTIPLIER = 0.95;
const CORRECT = { isCorrect: true, isFuzzyMatch: false, pointsMultiplier: 1 };
const WRONG = { isCorrect: false, isFuzzyMatch: false, pointsMultiplier: 0 };
const NUMBER = /-?\d+(?:[.,]\d+)?/;
function normalizeAnswer(value) {
    return value
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}
function parseNumber(value) {
    if (typeof value === 'number')
        return value;
    const match = NUMBER.exec(value);
    return match ? Number(match[0].replace(',', '.')) : undefined;
}
function isNumeric(value) {
    return typeof value === 'number' || new RegExp(`^\\s*${NUMBER.source}\\s*$`).test(value);
}
/** Optimal string alignment distance: edits, where swapping two neighbours is one edit. */
function editDistance(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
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
function allowedTypos(correct) {
    if (correct.length <= 4)
        return 0;
    return correct.length <= 8 ? 1 : 2;
}
function checkNumber(answer, correct, tolerance = 0) {
    const given = parseNumber(answer);
    const expected = parseNumber(correct);
    if (given === undefined || expected === undefined)
        return WRONG;
    return Math.abs(given - expected) <= tolerance ? CORRECT : WRONG;
}
function checkQuizAnswer(answer, question) {
    const { quizType = 'text', quizCorrectAnswer, quizTolerance } = question;
    if (quizType === 'number')
        return checkNumber(answer, quizCorrectAnswer, quizTolerance);
    const given = normalizeAnswer(answer);
    const expected = normalizeAnswer(String(quizCorrectAnswer));
    if (!given)
        return WRONG;
    if (given === expected)
        return CORRECT;
    if (quizType === 'multiple-choice')
        return WRONG;
    if (isNumeric(quizCorrectAnswer))
        return checkNumber(answer, quizCorrectAnswer, quizTolerance);
    return editDistance(given, expected) <= allowedTypos(expected)
        ? { isCorrect: true, isFuzzyMatch: true, pointsMultiplier: exports.FUZZY_POINTS_MULTIPLIER }
        : WRONG;
}
