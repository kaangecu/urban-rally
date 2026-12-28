import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { QuizInput } from './QuizInput';

describe('QuizInput number answers (#168)', () => {
  it.each(['1.000', '368 m', '3,5'])('sends %j as typed, for the server to read', async (typed) => {
    const onSubmit = vi.fn();
    render(<QuizInput question="How tall?" type="number" onSubmit={onSubmit} onCancel={() => {}} />);
    await userEvent.type(screen.getByRole('textbox', { name: 'How tall?' }), typed);
    await userEvent.click(screen.getByRole('button', { name: 'Check answer' }));
    expect(onSubmit).toHaveBeenCalledWith(typed);
  });

  it('needs a digit before it can be checked', async () => {
    render(<QuizInput question="How tall?" type="number" onSubmit={() => {}} onCancel={() => {}} />);
    await userEvent.type(screen.getByRole('textbox', { name: 'How tall?' }), 'tall');
    expect(screen.getByRole('button', { name: 'Check answer' })).toBeDisabled();
  });
});

describe('QuizInput answer length (#168)', () => {
  it('stops text answers at the 200 characters the server takes', () => {
    render(<QuizInput question="Name the tower" type="text" onSubmit={() => {}} onCancel={() => {}} />);
    expect(screen.getByRole('textbox', { name: 'Name the tower' })).toHaveAttribute('maxLength', '200');
  });
});
