import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '../../../shared/schema';
import { useAuthStore } from '../../store/authStore';
import { useTaskStore } from '../../store/taskStore';
import { submitTask } from '../../services/submission.service';
import { TaskSubmission } from './TaskSubmission';

// #156: the server counts quiz tries per team; the phone follows its count
vi.mock('../../services/storage.service', () => ({ uploadImage: vi.fn(), uploadVideo: vi.fn() }));
vi.mock('../../services/submission.service', () => ({ submitTask: vi.fn() }));

const quiz = {
  id: 'q', title: 'River', description: 'Which river runs through Berlin?', type: 'QUIZ', points: 60,
  isActive: true, quizType: 'multiple-choice', quizOptions: ['Spree', 'Rhine', 'Elbe', 'Main'],
} as Task;

const noTriesLeft = () =>
  Object.assign(new Error('No tries left for this quiz.'), { code: 'resource-exhausted' });

async function answer(option: string) {
  await userEvent.click(screen.getByRole('radio', { name: new RegExp(option) }));
  await userEvent.click(screen.getByRole('button', { name: 'Check answer' }));
}

describe('Quiz tries from the server', () => {
  beforeEach(() => {
    useAuthStore.setState({
      isAuthenticated: true,
      team: { id: 'team', eventId: 'e', tenantId: 'x', score: 0, completedTaskIds: [] } as never,
      tenant: { id: 'x', name: 'Rally' } as never,
    });
    // A fresh store is a reload, or a teammate's phone
    useTaskStore.setState({ quizProgress: {} });
    vi.mocked(submitTask).mockReset();
  });

  it('says "No tries left" with no Try again when the server has no tries left', async () => {
    vi.mocked(submitTask).mockRejectedValue(noTriesLeft());
    render(<TaskSubmission task={quiz} onSuccess={() => {}} onCancel={() => {}} />);

    await answer('Spree');

    expect(await screen.findByText(/no tries left/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/check your signal/i)).not.toBeInTheDocument();
  });

  it('counts the tries left from the server after a wrong answer', async () => {
    // A teammate already used one try on another phone
    vi.mocked(submitTask).mockResolvedValue({ outcome: 'wrong', pointsAwarded: 0, isFuzzyMatch: false, attemptsLeft: 1, team: null });
    render(<TaskSubmission task={quiz} onSuccess={() => {}} onCancel={() => {}} />);

    await answer('Rhine');

    expect(await screen.findByText('1 attempt left')).toBeInTheDocument();
  });

  it('ends the quiz when the server says no tries are left after a wrong answer', async () => {
    vi.mocked(submitTask).mockResolvedValue({ outcome: 'wrong', pointsAwarded: 0, isFuzzyMatch: false, attemptsLeft: 0, team: null });
    render(<TaskSubmission task={quiz} onSuccess={() => {}} onCancel={() => {}} />);

    await answer('Rhine');

    expect(await screen.findByRole('heading', { name: 'Out of attempts' })).toBeInTheDocument();
  });

  it('after a reload, the first answer that finds no tries left keeps the quiz closed when reopened', async () => {
    vi.mocked(submitTask).mockRejectedValue(noTriesLeft());
    const first = render(<TaskSubmission task={quiz} onSuccess={() => {}} onCancel={() => {}} />);
    await answer('Spree');
    await screen.findByText(/no tries left/i);
    first.unmount();

    render(<TaskSubmission task={quiz} onSuccess={() => {}} onCancel={() => {}} />);

    expect(screen.getByRole('heading', { name: 'Out of attempts' })).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
  });
});
