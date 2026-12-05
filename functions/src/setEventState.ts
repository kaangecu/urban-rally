import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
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
      const teams = await db.collection('teams').where('eventId', '==', eventId).where('tenantId', '==', event.tenantId).get();
      // Batches of 400 leave room under Firestore's 500-write limit
      for (let start = 0; start < teams.size; start += 400) {
        const batch = db.batch();
        for (const team of teams.docs.slice(start, start + 400)) {
          batch.set(db.doc(`leaderboard/${eventId}/entries/${team.id}`), {
            teamName: team.get('teamName') ?? '',
            score: team.get('score') ?? 0,
            tasksCompleted: (team.get('completedTaskIds') ?? []).length,
            lastUpdated: team.get('updatedAt') ?? now,
          });
        }
        await batch.commit();
      }
      await eventRef.update({ leaderboardFrozen: false, updatedAt: now });
      break;
    }
  }
  return { ok: true };
});
