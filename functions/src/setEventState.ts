import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { leaderboardEntry } from './leaderboard';
import { isDocId, requireAnyStaff, requireStaff } from './staff';

const ACTIONS = ['pause', 'resume', 'end', 'freeze', 'unfreeze'] as const;
type Action = (typeof ACTIONS)[number];

/**
 * F6 (#88): the live event buttons. Pause and end make submitTask refuse;
 * ending sets endDate to now, so every client sees the same end. Freeze
 * stops leaderboard entries moving while team scores still count; unfreeze
 * rebuilds the entries from the teams. End keeps an end time that has
 * already passed and is refused before the start.
 */
export const setEventState = onCall<unknown, Promise<{ ok: true }>>(async (request) => {
  requireAnyStaff(request);
  const { eventId, action } = (request.data ?? {}) as { eventId?: unknown; action?: unknown };
  if (!isDocId(eventId)) throw new HttpsError('invalid-argument', 'Unknown event.');
  if (!ACTIONS.includes(action as Action)) throw new HttpsError('invalid-argument', 'Unknown action.');

  const db = getFirestore();
  const eventRef = db.doc(`events/${eventId}`);
  const event = (await eventRef.get()).data();
  if (!event) throw new HttpsError('not-found', 'Unknown event.');
  requireStaff(request, event.tenantId);

  const now = new Date();
  switch (action as Action) {
    case 'pause':
    case 'resume':
      await eventRef.update({ isPaused: action === 'pause', updatedAt: now });
      break;
    case 'end': {
      const startDate = toDate(event.startDate);
      const endDate = toDate(event.endDate);
      if (startDate && startDate > now) throw new HttpsError('failed-precondition', 'The event has not started yet.');
      // Already over: keep the real end time, which the results show
      if (endDate && endDate <= now) break;
      await eventRef.update({ endDate: now, isPaused: false, updatedAt: now });
      break;
    }
    case 'freeze':
      await eventRef.update({ leaderboardFrozen: true, updatedAt: now });
      break;
    case 'unfreeze':
      // Clear the flag first: from then on every score writes its entry
      await eventRef.update({ leaderboardFrozen: false, updatedAt: now });
      await rebuildLeaderboard(db, eventId, event.tenantId, now);
      break;
  }
  return { ok: true };
});

const toDate = (value: unknown) => (value instanceof Timestamp ? value.toDate() : (value as Date | undefined));

/**
 * Rebuilds the leaderboard entries from the teams after an unfreeze. Each
 * chunk is a transaction, so a score that lands during the rebuild makes it
 * re-read that team instead of writing an old score, and each chunk re-reads
 * the freeze flag, so a freeze pressed mid-rebuild stops it. An entry whose
 * score and task count already match keeps its lastUpdated, the tie-break
 * when two teams have the same score. Teams that never completed a task get
 * no entry, as with submitTask.
 */
export async function rebuildLeaderboard(db: Firestore, eventId: string, tenantId: string, now: Date) {
  const eventRef = db.doc(`events/${eventId}`);
  const teams = await db.collection('teams').where('eventId', '==', eventId).where('tenantId', '==', tenantId).select().get();
  // 400 teams and their entries per chunk leave room under Firestore's 500-write limit
  for (let start = 0; start < teams.size; start += 400) {
    const teamRefs = teams.docs.slice(start, start + 400).map((team) => team.ref);
    const entryRefs = teamRefs.map((ref) => db.doc(`leaderboard/${eventId}/entries/${ref.id}`));
    const stopped = await db.runTransaction(async (tx) => {
      const [eventSnap, ...docs] = await tx.getAll(eventRef, ...teamRefs, ...entryRefs);
      if (eventSnap.get('leaderboardFrozen') === true) return true;
      teamRefs.forEach((_, i) => {
        const team = docs[i].data() ?? {};
        const current = docs[teamRefs.length + i];
        if ((team.completedTaskIds ?? []).length === 0) {
          if (current.exists) tx.delete(entryRefs[i]);
          return;
        }
        const next = leaderboardEntry(team, now);
        const unchanged = current.exists && current.get('score') === next.score && current.get('tasksCompleted') === next.tasksCompleted && current.get('teamName') === next.teamName;
        if (!unchanged) tx.set(entryRefs[i], next);
      });
      return false;
    });
    if (stopped) return;
  }
}
