import { defineInt } from 'firebase-functions/params';

/**
 * Warm instances of joinTeam and submitTask, against cold starts in the
 * rush when an event starts. 0 (the default) costs nothing; set it in
 * functions/.env.<projectId> or at deploy time for an event day, then back
 * to 0, because each warm instance is billed while it idles.
 */
export const rushMinInstances = defineInt('RUSH_MIN_INSTANCES', { default: 0 });
