import type { QuizAnswer, Task } from './schema';

export type QuizQuestion = Pick<Task, 'quizType'> & QuizAnswer;

export interface QuizCheck {
  isCorrect: boolean;
  isFuzzyMatch: boolean;
  pointsMultiplier: number;
}

export function normalizeAnswer(_value: string): string {
  throw new Error('not implemented');
}

export function checkQuizAnswer(_answer: string, _question: QuizQuestion): QuizCheck {
  throw new Error('not implemented');
}
