import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { AppRoutes } from './AppRoutes';
import { useAuthStore } from './store/authStore';
import { useTeamSync } from './hooks/useTeamSync';
import { useEmailLinkSignIn } from './hooks/useEmailLinkSignIn';
import { ConsentUpdate } from './features/auth/ConsentUpdate';
import { needsConsent } from '../shared/legal';
import { useConsentVersion } from './hooks/useConsentVersion';
import { sendEmailLink } from './services/emailLink';
import { ANONYMOUS_LOGOUT_WARNING, logoutLosesTeam, useAuthSession } from './hooks/useAuthSession';
import { useEventTasks } from './hooks/useEventTasks';
import { useEventStore } from './store/eventStore';
import { TaskDetail } from './features/tasks/TaskDetail';
import { TaskNotice } from './features/tasks/TaskNotice';
import { AppHeader } from './components/navigation/AppHeader';
import { BottomNav } from './components/navigation/BottomNav';
import { OfflineBanner } from './components/ui/OfflineBanner';
import { applyTheme } from './utils/theme';

function App() {
  const { team, tenant } = useAuthStore();
  const { status, logout, recheckTeam } = useAuthSession();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  
  // Real-time sync team data with Firestore
  useTeamSync();
  useEmailLinkSignIn();
  // Only once the session has settled on the claimed team, so a stale stored
  // team can't start a second restore while the first one runs
  const consentVersion = useConsentVersion(status === 'game' ? team?.id : undefined, recheckTeam);

  // Minimal email offer until Screens v2 #38 designs the real one
  const saveProgress = async () => {
    const email = window.prompt('Get a sign-in link by email, so you can come back on any phone:');
    if (!email?.trim()) return;
    try {
      await sendEmailLink(email);
      window.alert(`Sent. Open the link in the email to ${email.trim()} on this phone to save your progress. After that, a new link brings you back on any phone.`);
    } catch (error) {
      const code = (error as { code?: string }).code;
      window.alert(
        code === 'auth/invalid-email'
          ? 'That email address does not look right.'
          : 'Could not send the link. Please try again.'
      );
    }
  };

  // The event's tasks, read once for every screen (a reload on /map needs them too)
  useEventTasks();

  // The team's event (map area, start time, name), read once
  const event = useEventStore((state) => state.event);
  const loadEvent = useEventStore((state) => state.loadEvent);
  useEffect(() => {
    if (team?.eventId) void loadEvent(team.eventId);
  }, [team?.eventId, loadEvent]);

  useEffect(() => {
    // Apply tenant theme if already logged in
    if (tenant) {
      // Apply theme using the new utility
      applyTheme(tenant);
      document.title = `${tenant.name} - UrbanRally`;
    }
  }, [tenant]);

  // Wait for Firebase to restore the session before choosing a screen
  if (status === 'loading') return null;

  // Login screen (including /join/:code) when signed out
  if (status === 'join' || !team) {
    return <AppRoutes />;
  }

  // Updated terms block the game: shown in its place, so no nav, sheet or
  // notice can cover the dialog or take its taps
  if (consentVersion !== null && needsConsent(consentVersion)) {
    return (
      <div className="min-h-screen bg-bg text-text">
        <ConsentUpdate acceptedVersion={consentVersion} />
      </div>
    );
  }

  // Authenticated - show main app
  return (
    <div className="min-h-screen relative bg-bg bg-glow-header text-text">

      <AppHeader
        teamName={team.teamName || team.accessCode}
        eventName={event?.name || tenant?.name || 'UrbanRally'}
        score={team.score}
        onSaveProgress={saveProgress}
        onLogout={() => {
          // Without a saved email an anonymous player can't come back, so ask first
          if (logoutLosesTeam() && !window.confirm(ANONYMOUS_LOGOUT_WARNING)) return;
          void logout();
        }}
      />

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 py-6 pb-32">
        <OfflineBanner />
        <AppRoutes />
      </main>

      {/* Bottom Navigation */}
      <BottomNav
        viewMode={pathname.startsWith('/map') ? 'map' : 'list'}
        onViewModeChange={(mode) => navigate(mode === 'map' ? '/map' : '/tasks')}
      />

      {/* Task Detail Modal - Renders at document level with high z-index */}
      <TaskDetail />
      <TaskNotice />
    </div>
  );
}

export default App;
