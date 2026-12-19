import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { leaderboardEntry } from './leaderboard';
import { isDocId, requireAnyStaff, requireStaff } from './staff';

const ACTIONS = ['pause', 'resume', 'end', 'freeze', 'unfreeze'] as const;
type Action = (typeof ACTIONS)[number];

/**
 * F6 (#88): the live event buttons. Pause and end make submitTask refuse;
 * ending sets endDate to now, so every client sees the same end. Freeze
 * stops leaderboard entries moving while team scores still count; unfreeze
 * rebuilds the entries from the teams.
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
    case 'end':
      await eventRef.update({ endDate: now, isPaused: false, updatedAt: now });
      break;
    case 'freeze':
      await eventRef.update({ leaderboardFrozen: true, updatedAt: now });
      break;
    case 'unfreeze': {
      // Clear the flag first: from then on every score writes its entry.
      // Each chunk is rebuilt in a transaction, so a score that lands during
      // the rebuild makes it re-read that team instead of writing an old
      // score. Teams that never completed a task get no entry, as with
      // submitTask.
      await eventRef.update({ leaderboardFrozen: false, updatedAt: now });
      const teams = await db.collection('teams').where('eventId', '==', eventId).where('tenantId', '==', event.tenantId).select().get();
      // Chunks of 400 leave room under Firestore's 500-write limit
      for (let start = 0; start < teams.size; start += 400) {
        const refs = teams.docs.slice(start, start + 400).map((team) => team.ref);
        await db.runTransaction(async (tx) => {
          for (const team of await tx.getAll(...refs)) {
            const entryRef = db.doc(`leaderboard/${eventId}/entries/${team.id}`);
            const data = team.data() ?? {};
            if ((data.completedTaskIds ?? []).length > 0) tx.set(entryRef, leaderboardEntry(data, now));
            else tx.delete(entryRef);
          }
        });
      }
      break;
    }
  }
  return { ok: true };
});
