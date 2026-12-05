import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Team, Tenant } from '../../../shared/schema';

const join = vi.hoisted(() => vi.fn());

vi.mock('../../services/team.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/team.service')>()),
  joinTeamWithCode: join,
}));
vi.mock('../../services/tenant.service', () => ({ applyTenantTheme: vi.fn() }));

const { TeamCodeLogin } = await import('./TeamCodeLogin');
const { useAuthStore } = await import('../../store/authStore');

const team = { id: 'team-1', tenantId: 'org', accessCode: 'ABCD2345' } as Team;
const tenant = { id: 'org', name: 'Org', isActive: true } as Tenant;

/** A callable error as the Firebase SDK throws it. */
const callableError = (code: string, details?: unknown) =>
  Object.assign(new Error(code), { code: `functions/${code}`, details });

async function fillAndSubmit() {
  const user = userEvent.setup();
  render(<TeamCodeLogin />);
  await user.type(await screen.findByLabelText(/team access code/i), 'abcd2345');
  await user.click(screen.getByRole('button', { name: /continue/i }));
  await user.type(await screen.findByLabelText(/display name/i), 'Ada');
  await user.click(screen.getByRole('button', { name: /continue/i }));
  await screen.findByLabelText(/email/i);
  await user.click(screen.getByRole('button', { name: /continue/i }));
  const [terms, privacy] = await screen.findAllByRole('checkbox');
  await user.click(terms);
  await user.click(privacy);
  await user.click(screen.getByRole('button', { name: /start adventure/i }));
}

describe('TeamCodeLogin', () => {
  beforeEach(() => {
    join.mockReset();
    useAuthStore.setState({ team: null, tenant: null, error: null, isLoading: false });
  });

  it('joins through the function and stores the team', async () => {
    join.mockResolvedValue({ team, tenant });

    await fillAndSubmit();

    await vi.waitFor(() => expect(useAuthStore.getState().team).toEqual(team));
    expect(join).toHaveBeenCalledWith({
      code: 'ABCD2345',
      displayName: 'Ada',
      email: '',
      consentVersion: expect.any(String),
    });
  });

  it('shows a wrong-code message', async () => {
    join.mockRejectedValue(callableError('not-found'));
    await fillAndSubmit();
    expect(await screen.findByText(/no team has this code/i)).toBeTruthy();
  });

  it('shows a rate-limited message', async () => {
    join.mockRejectedValue(callableError('resource-exhausted'));
    await fillAndSubmit();
    expect(await screen.findByText(/too many wrong codes/i)).toBeTruthy();
  });

  it('shows a full-team message from the refusal reason', async () => {
    join.mockRejectedValue(callableError('failed-precondition', { reason: 'team-full' }));
    await fillAndSubmit();
    expect(await screen.findByText(/team is full/i)).toBeTruthy();
  });

  it('shows a network error message', async () => {
    join.mockRejectedValue(callableError('unavailable'));
    await fillAndSubmit();
    expect(await screen.findByText(/no connection/i)).toBeTruthy();
    expect(useAuthStore.getState().team).toBeNull();
  });
});
