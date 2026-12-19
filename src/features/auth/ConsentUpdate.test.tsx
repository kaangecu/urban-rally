import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CONSENT_VERSION } from '../../../shared/legal';

const accept = vi.hoisted(() => vi.fn());
vi.mock('../../services/consent.service', () => ({ acceptConsent: accept }));

const { ConsentUpdate } = await import('./ConsentUpdate');

describe('ConsentUpdate', () => {
  it('asks a returning player again after the version was bumped', () => {
    render(<ConsentUpdate acceptedVersion="2020-01" />);
    expect(screen.getByRole('heading', { name: /updated our terms/i })).toBeInTheDocument();
  });

  it('shows nothing when the player accepted the current texts', () => {
    const { container } = render(<ConsentUpdate acceptedVersion={CONSENT_VERSION} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows nothing while the member record is still loading', () => {
    const { container } = render(<ConsentUpdate acceptedVersion={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('accepts only after the box is ticked', async () => {
    accept.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<ConsentUpdate acceptedVersion="2020-01" />);
    const button = screen.getByRole('button', { name: /accept and continue/i });
    expect(button).toBeDisabled();
    await user.click(screen.getByRole('checkbox'));
    await user.click(button);
    expect(accept).toHaveBeenCalledWith(CONSENT_VERSION);
  });
});
