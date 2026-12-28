import '@testing-library/jest-dom/vitest';
import { act, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { useAuthStore } from './store/authStore';
import { applyTenantTheme } from './services/tenant.service';
import App from './App';

// App-level test of #171 item 1: the next team's join screen and tab title
// must not show the last team's organisation
vi.mock('./services/task.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./services/task.service')>()),
  getTasksByEvent: vi.fn(async () => []),
}));
vi.mock('./services/event.service', () => ({ getEventById: vi.fn().mockResolvedValue(null) }));
vi.mock('./services/firebase.service', () => ({
  getFirebaseFirestore: vi.fn(() => ({})),
  getFirebaseAuth: vi.fn(() => ({ currentUser: null })),
}));
vi.mock('./hooks/useAuthSession', () => ({
  useAuthSession: () => ({ status: useAuthStore((state) => (state.team ? 'game' : 'join')), logout: vi.fn() }),
}));
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  doc: vi.fn(() => ({})),
  onSnapshot: vi.fn(() => () => {}),
}));

describe('App after logout', () => {
  it("drops the last organisation's title, theme and logo", () => {
    const tenant = { id: 'x', name: 'ESN Berlin', themeStyle: 'daylight', logoUrl: 'https://example.org/logo.png' } as never;
    applyTenantTheme(tenant);
    useAuthStore.setState({
      isAuthenticated: true,
      team: { id: 't', eventId: 'e', tenantId: 'x', score: 0, completedTaskIds: [] } as never,
      tenant,
    });
    render(
      <MemoryRouter initialEntries={['/tasks']}>
        <App />
      </MemoryRouter>,
    );
    expect(document.title).toBe('ESN Berlin - UrbanRally');
    expect(document.documentElement.dataset.theme).toBe('daylight');

    act(() => useAuthStore.getState().logout());

    expect(document.title).toBe('UrbanRally');
    expect(document.documentElement.dataset.theme).toBe('night');
    expect(document.documentElement).not.toHaveAttribute('data-tenant-logo');
  });
});
