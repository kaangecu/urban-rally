import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { Task } from '../../../shared/schema';
import { useAuthStore } from '../../store/authStore';
import { submitTask } from '../../services/submission.service';
import { TaskSubmission } from './TaskSubmission';

// #168 item 6: "Use photo" hands over its photo once per tap, after an async toBlob, so two taps land twice
const photo = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
vi.mock('./CameraCapture', () => ({
  CameraCapture: ({ onCapture }: { onCapture: (file: File) => void }) => (
    <button type="button" onClick={() => { onCapture(photo); onCapture(photo); }}>Use photo twice</button>
  ),
}));
vi.mock('../../services/storage.service', () => ({ uploadImage: vi.fn(), uploadVideo: vi.fn() }));
vi.mock('../../services/submission.service', () => ({ submitTask: vi.fn(() => new Promise(() => {})) }));

it('sends a double-tapped photo once', async () => {
  useAuthStore.setState({
    isAuthenticated: true,
    team: { id: 'team', eventId: 'e', tenantId: 'x', score: 0, completedTaskIds: [] } as never,
    tenant: { id: 'x', name: 'Rally' } as never,
  });
  const task = { id: 'gate', title: 'Gate', description: '', type: 'PHOTO', points: 80, isActive: true } as Task;
  render(<TaskSubmission task={task} onSuccess={() => {}} onCancel={() => {}} />);

  await userEvent.click(screen.getByRole('button', { name: 'Use photo twice' }));

  expect(submitTask).toHaveBeenCalledTimes(1);
});
