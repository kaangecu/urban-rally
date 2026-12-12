import { useEffect, useState } from 'react';
import { useAuthStore } from './store/authStore';
import { useTeamSync } from './hooks/useTeamSync';
import { ANONYMOUS_LOGOUT_WARNING, logoutLosesTeam, useAuthSession } from './hooks/useAuthSession';
import { useEmailLinkSignIn } from './hooks/useEmailLinkSignIn';
import { sendEmailLink } from './services/emailLink';
import { TeamCodeLogin } from './features/auth/TeamCodeLogin';
import { ConsentUpdate } from './features/auth/ConsentUpdate';
import { useConsentVersion } from './hooks/useConsentVersion';
import { TaskList } from './features/tasks/TaskList';
import { TaskDetail } from './features/tasks/TaskDetail';
import { GameMap } from './features/map/GameMap';
import { BottomNav } from './components/navigation/BottomNav';
import { applyTheme, isCyberpunkTheme } from './utils/theme';

function App() {
  const { team, tenant } = useAuthStore();
  const { status, logout, recheckTeam } = useAuthSession();
  useEmailLinkSignIn();
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
  
  // Real-time sync team data with Firestore
  useTeamSync();
  const consentVersion = useConsentVersion(status === 'join' ? undefined : team?.id, recheckTeam);
  
  // Check if current tenant uses cyberpunk theme
  const useCyberpunk = tenant ? isCyberpunkTheme(tenant) : false;

  useEffect(() => {
    // Apply tenant theme if already logged in
    if (tenant) {
      // Apply theme using the new utility
      applyTheme(tenant);
      document.title = `${tenant.name} - UrbanRally`;
    }
  }, [tenant]);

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

  // Wait for Firebase to restore the session before choosing a screen
  if (status === 'loading') return null;

  if (status === 'join' || !team) {
    return <TeamCodeLogin />;
  }

  // Authenticated - show main app
  return (
    <div className={`min-h-screen relative ${
      useCyberpunk 
        ? 'bg-[#050505] bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-gray-900 via-[#050505] to-[#000000]' 
        : 'bg-gray-100'
    }`}>
      <ConsentUpdate acceptedVersion={consentVersion} />

      {/* Header */}
      <header className={`${useCyberpunk ? 'glass-header' : 'bg-white'} shadow-sm sticky top-0 z-10`}>
        <div className="max-w-7xl mx-auto px-4 py-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h1 className={`text-xl font-bold ${useCyberpunk ? 'text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.3)]' : 'text-gray-900'}`}>
                {tenant?.name || 'UrbanRally'}
              </h1>
              <p className={`text-sm ${useCyberpunk ? 'text-gray-400' : 'text-gray-600'}`}>
                Team: {team.teamName || team.accessCode}
              </p>
            </div>
            <div className="flex items-center gap-4">
              <div className="text-right">
                <p className={`text-2xl font-bold ${useCyberpunk ? 'bg-gradient-to-r from-pink-500 to-cyan-500 bg-clip-text text-transparent' : ''}`} 
                   style={!useCyberpunk ? { color: 'var(--color-primary, #1a56db)' } : undefined}>
                  {team.score} pts
                </p>
                <p className={`text-xs ${useCyberpunk ? 'text-gray-500' : 'text-gray-500'}`}>
                  {team.completedTaskIds.length} tasks completed
                </p>
              </div>
              <button
                onClick={saveProgress}
                className={`px-3 py-2 text-sm font-medium rounded-lg transition-colors ${
                  useCyberpunk
                    ? 'glass-card-subtle neon-border text-white'
                    : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                }`}
              >
                Save progress
              </button>
              <button
                onClick={() => {
                  if (logoutLosesTeam() && !window.confirm(ANONYMOUS_LOGOUT_WARNING)) return;
                  void logout();
                }}
                className={`px-3 py-2 text-sm font-medium rounded-lg transition-colors ${
                  useCyberpunk
                    ? 'glass-card-subtle neon-border text-white'
                    : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                }`}
                title="Logout"
              >
                🚪 Logout
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 py-6 pb-32">
        {viewMode === 'list' ? (
          <TaskList />
        ) : (
          <div className="h-[calc(100vh-200px)] -mx-4 -my-6">
            <GameMap />
          </div>
        )}
      </main>

      {/* Bottom Navigation */}
      <BottomNav
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        teamScore={team.score}
        completedTasks={team.completedTaskIds.length}
      />

      {/* Task Detail Modal - Renders at document level with high z-index */}
      <TaskDetail />
    </div>
  );
}

export default App;
