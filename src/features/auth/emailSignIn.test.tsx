import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// #165: the join screen offers a sign-in link to players who saved an email
const send = vi.hoisted(() => vi.fn());
vi.mock('../../services/emailLink', () => ({ sendEmailLink: vi.fn(), sendSignInLink: send }));
vi.mock('../../services/team.service', () => ({ joinTeamWithCode: vi.fn() }));
vi.mock('../../services/tenant.service', () => ({ applyTenantTheme: vi.fn() }));

const { TeamCodeLogin } = await import('./TeamCodeLogin');

async function askForLink(email: string) {
  const user = userEvent.setup();
  render(<TeamCodeLogin />);
  await user.click(screen.getByRole('button', { name: /get a sign-in link/i }));
  await user.type(screen.getByLabelText(/email you saved/i), email);
  await user.click(screen.getByRole('button', { name: /email me a link/i }));
}

describe('email sign-in on the join screen', () => {
  beforeEach(() => {
    send.mockReset().mockResolvedValue(undefined);
  });

  it('sends a sign-in link and says what to do next', async () => {
    await askForLink('ada@example.com');

    expect(send).toHaveBeenCalledWith('ada@example.com');
    expect(await screen.findByText(/open the link in the email to ada@example.com on this phone/i)).toBeInTheDocument();
  });

  it('checks the address before sending', async () => {
    await askForLink('ada@');

    expect(send).not.toHaveBeenCalled();
    expect(screen.getByText(/that email address does not look right/i)).toBeInTheDocument();
  });

  it('says when the link could not be sent', async () => {
    send.mockRejectedValue(new Error('offline'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await askForLink('ada@example.com');

    expect(await screen.findByText(/could not send the link/i)).toBeInTheDocument();
  });
});
