import { useCallback, useEffect, useRef, useState } from 'react';
import { getIdTokenResult, onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { getFirebaseAuth } from '../services/firebase.service';
import { forgetEmailForLink } from '../services/emailLink';
import { leaveTeam, loadTeam } from '../services/team.service';
import { useAuthStore } from '../store/authStore';

export type AuthStatus = 'loading' | 'join' | 'game';

// recheckTeam: right away, then while the claim still names the team whose record is gone
const RECHECK_DELAYS_MS = [0, 1_000, 2_000, 4_000, 8_000, 15_000];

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

  const userRef = useRef<User | null>(null);

  // Restores the team named in the token's teamId claim, if the store has another one
  const restoreTeam = useCallback(async (user: User, forceRefresh = false) => {
    let claims: Record<string, unknown>;
    try {
      ({ claims } = await getIdTokenResult(user, forceRefresh));
    } catch (error) {
      // A recheck must know the answer, so it handles the failure itself
      if (forceRefresh) throw error;
      // Offline with a token that needs a refresh: keep playing with the stored team
      console.warn('[useAuthSession] Could not read the token; keeping the stored team', error);
      return;
    }
    const claimedTeamId = typeof claims.teamId === 'string' ? claims.teamId : null;
    // No claim means no team the rules would let this user read (an old
    // client's team, a player an organiser moved, a fresh email sign-in)
    if (!claimedTeamId) {
      if (forceRefresh || useAuthStore.getState().team) clear();
      return;
    }
    if (useAuthStore.getState().team?.id !== claimedTeamId) {
      setRestoring(true);
      try {
        const loaded = await loadTeam(claimedTeamId);
        useAuthStore.getState().setTenant(loaded.tenant);
        useAuthStore.getState().setTeam(loaded.team);
      } catch (error) {
        console.error('[useAuthSession] Could not load the team from the claim', error);
        clear();
      } finally {
        setRestoring(false);
      }
    }
  }, [clear]);

  useEffect(() => {
    return onAuthStateChanged(getFirebaseAuth(), (user) => {
      userRef.current = user;
      setSignedIn(!!user);
      if (!user) {
        clear();
        return;
      }
      useAuthStore.setState({ isAuthenticated: true });
      void restoreTeam(user);
    });
  }, [clear, restoreTeam]);

  /**
   * The member record is gone: refresh the token and follow the claim to the
   * team an organiser moved the player to, or go back to join if there is
   * none. moveMember sets the new claim a moment after it deletes the record,
   * so while the claim still names the old team, ask again with a backoff.
   * Offline, the token can't be refreshed: keep the team until it can.
   * The account stays signed in, so joinTeam keeps the same uid.
   */
  const recheckTeam = useCallback(async () => {
    const user = userRef.current;
    const goneTeamId = useAuthStore.getState().team?.id;
    if (!user) return;
    for (const delay of RECHECK_DELAYS_MS) {
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      if (userRef.current !== user) return;
      try {
        await restoreTeam(user, true);
      } catch (error) {
        console.warn('[useAuthSession] Could not refresh the token; keeping the team', error);
        return;
      }
      if (!goneTeamId || useAuthStore.getState().team?.id !== goneTeamId) return;
    }
  }, [restoreTeam]);

  const logout = async () => {
    // An anonymous account can't sign in again, so give its seat back first
    if (logoutLosesTeam()) {
      await leaveTeam().catch((error) => console.error('[useAuthSession] leaveTeam failed', error));
    }
    clear();
    forgetEmailForLink();
    await signOut(getFirebaseAuth());
  };

  let status: AuthStatus = 'loading';
  if (signedIn !== null && !restoring) status = signedIn && team ? 'game' : 'join';

  return { status, logout, recheckTeam };
}
