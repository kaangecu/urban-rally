import { useEffect, useRef, useState } from 'react';
import { getIdTokenResult, onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { clearFirestoreCache, getFirebaseAuth } from '../services/firebase.service';
import { forgetEmailForLink } from '../services/emailLink';
import { leaveTeam, loadTeam } from '../services/team.service';
import { useAuthStore } from '../store/authStore';

export type AuthStatus = 'loading' | 'join' | 'game';

export const ANONYMOUS_LOGOUT_WARNING =
  "You haven't saved an email, so you can't come back to this team after logging out. Log out anyway?";

/** True when logging out loses the team for good (no email saved). */
export function logoutLosesTeam(): boolean {
  return getFirebaseAuth().currentUser?.isAnonymous ?? false;
}

/**
 * Firebase Auth decides whether the player is logged in, and the teamId
 * claim set by joinTeam decides which team they play for. The store only
 * caches team data, so an expired session drops back to the join screen and
 * a second device or a cleared browser finds its team again.
 */
export function useAuthSession() {
  const team = useAuthStore((state) => state.team);
  const clear = useAuthStore((state) => state.logout);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [restoring, setRestoring] = useState(false);
  // Counts auth changes and logouts, so a team read that lands after the
  // session it was for has ended (logout, another sign-in) is dropped
  const session = useRef(0);

  useEffect(() => {
    // Restores the team named in the token's teamId claim, if the store has another one
    const restoreTeam = async (user: User) => {
      const mine = session.current;
      const current = () => session.current === mine;
      let claims: Record<string, unknown>;
      try {
        ({ claims } = await getIdTokenResult(user));
        if (!current()) return;
      } catch (error) {
        if (!current()) return;
        // Offline with a token that needs a refresh: keep playing with the stored team
        console.warn('[useAuthSession] Could not read the token; keeping the stored team', error);
        return;
      }
      const claimedTeamId = typeof claims.teamId === 'string' ? claims.teamId : null;
      // No claim means no team the rules would let this user read (an old
      // client's team, a player an organiser moved, a fresh email sign-in)
      if (!claimedTeamId) {
        if (useAuthStore.getState().team) clear();
        return;
      }
      if ( useAuthStore.getState().team?.id !== claimedTeamId) {
        setRestoring(true);
        try {
          const loaded = await loadTeam(claimedTeamId);
          if (!current()) return;
          // Another team's tasks, event and map must not show under this one
          if (useAuthStore.getState().team) clear();
          useAuthStore.getState().setTenant(loaded.tenant);
          useAuthStore.getState().setTeam(loaded.team);
        } catch (error) {
          if (!current()) return;
          console.error('[useAuthSession] Could not load the team from the claim', error);
          clear();
        } finally {
          if (current()) setRestoring(false);
        }
      }
    };

    return onAuthStateChanged(getFirebaseAuth(), (user) => {
      session.current += 1;
      setRestoring(false);
      setSignedIn(!!user);
      if (!user) {
        clear();
        return;
      }
      useAuthStore.setState({ isAuthenticated: true });
      void restoreTeam(user);
    });
  }, [clear]);

  const logout = async () => {
    // An anonymous account can't sign in again, so give its seat back first
    if (logoutLosesTeam()) {
      await leaveTeam().catch((error) => console.error('[useAuthSession] leaveTeam failed', error));
    }
    session.current += 1;
    clear();
    forgetEmailForLink();
    await signOut(getFirebaseAuth());
    // The cache still holds this team's documents, its join code too
    try {
      await clearFirestoreCache();
    } catch (error) {
      console.error('[useAuthSession] Could not clear the Firestore cache', error);
    }
  };

  let status: AuthStatus = 'loading';
  if (signedIn !== null && !restoring) status = signedIn && team ? 'game' : 'join';

  return { status, logout };
}
