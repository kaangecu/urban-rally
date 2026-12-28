import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseFirestore, getFirebaseFunctions } from './firebase.service';
import { uploadImage, uploadVideo } from './storage.service';
import { getTeamById } from './team.service';
import { calculateDistance } from '../utils/geo.utils';
import type { GeoLocation, Task, TaskSubmission, Team } from '../../shared/schema';
import { submissionConverter } from '../../shared/converters';

/**
 * Verify if user is within GPS radius of task location
 */
export function verifyGPSLocation(
  userLocation: GeoLocation,
  taskLocation: GeoLocation,
  radiusInMeters: number
): { isValid: boolean; distance: number } {
  const distance = calculateDistance(userLocation, taskLocation);

  return {
    isValid: distance <= radiusInMeters,
    distance: Math.round(distance),
  };
}

export interface SubmittedLocation {
  lat: number;
  lng: number;
  accuracy: number;
}

export interface SubmitInput {
  task: Task;
  team: Team;
  /** Photo or video; uploaded to the team's path before submitTask checks it */
  file?: File;
  answer?: string;
  location?: SubmittedLocation;
  onProgress?: (progress: number) => void;
}

export interface SubmitOutcome {
  outcome: 'completed' | 'already-done' | 'wrong';
  pointsAwarded: number;
  isFuzzyMatch: boolean;
  /** The team re-read after a completed task, so the header shows the new score */
  team: Team | null;
}

// storage.rules: videos under 50 MB
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

// Server messages for these codes are written for players (functions/src/submitTask.ts)
const SHOWN_CODES = ['invalid-argument', 'failed-precondition', 'not-found', 'permission-denied', 'unauthenticated'];

/**
 * Uploads the photo or video, if any, then asks submitTask to score the
 * task. The client never writes submissions or scores itself.
 */
export async function submitTask({ task, team, file, answer, location, onProgress }: SubmitInput): Promise<SubmitOutcome> {
  // A finished task's file is already in Storage, which is write-once
  if (file && !team.completedTaskIds.includes(task.id)) {
    // Same path as storage.rules and submitTask
    const path = `submissions/${team.tenantId}/${team.eventId}/${team.id}/${task.id}`;
    const isVideo = task.type === 'VIDEO';
    // The storage rule's limits, checked first, so each refusal gets its own
    // message. Photos are compressed below 5 MB (uploadImage checks), and an
    // image sent for a video task passes the rule and submitTask names it.
    if (isVideo && file.size >= MAX_VIDEO_BYTES) {
      throw new Error('This video is too long. Record a shorter one (under 50 MB).');
    }
    // An empty type is left to the compressor, which makes a JPEG
    if (!isVideo && file.type && (!file.type.startsWith('image/') || file.type.startsWith('image/svg'))) {
      throw new Error('This task needs a photo.');
    }
    const upload = isVideo ? uploadVideo : uploadImage;
    try {
      await upload(file, path, onProgress);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === 'storage/file-too-large') {
        throw new Error('This photo is too big (over 5 MB). Take a new one.');
      }
      // Refused with nothing there and the checks above passed: the team login
      // (its claims) is missing or out of date
      if (code === 'storage/upload-refused') {
        throw new Error('Your file could not be uploaded. Reopen the app and try again.');
      }
      // Denied because an earlier attempt already uploaded it: submitTask checks the file
      if (code !== 'storage/unauthorized') {
        console.error('Upload failed:', error);
        throw new Error('Upload failed. Check your connection and try again.');
      }
    }
  }

  const call = httpsCallable<object, Omit<SubmitOutcome, 'team'>>(getFirebaseFunctions(), 'submitTask');
  let result: Omit<SubmitOutcome, 'team'>;
  try {
    result = (await call({ taskId: task.id, ...(answer !== undefined && { answer }), ...(location && { location }) })).data;
  } catch (error) {
    const code = String((error as { code?: string }).code ?? '').replace('functions/', '');
    if (SHOWN_CODES.includes(code)) throw new Error((error as Error).message);
    console.error('submitTask failed:', error);
    throw new Error('Could not send. Try again.');
  }

  // The task is scored either way; if this read fails, useTeamSync brings the new score
  const fresh = result.outcome === 'wrong' ? null : await getTeamById(team.id).catch(() => null);
  return { ...result, team: fresh };
}

/**
 * Get all submissions for a team
 */
export async function getSubmissionsByTeam(
  teamId: string,
  tenantId: string
): Promise<TaskSubmission[]> {
  try {
    const db = getFirebaseFirestore();
    const submissionsRef = collection(db, 'submissions');

    const q = query(
      submissionsRef,
      where('teamId', '==', teamId),
      where('tenantId', '==', tenantId)
    );

    const snapshot = await getDocs(q);

    return snapshot.docs.map((doc) => submissionConverter.fromFirestore(doc.id, doc.data()));
  } catch (error) {
    console.error('Error fetching team submissions:', error);
    throw new Error('Failed to fetch submissions');
  }
}

/**
 * Get all submissions for a specific task
 */
export async function getSubmissionsByTask(
  taskId: string,
  tenantId: string
): Promise<TaskSubmission[]> {
  try {
    const db = getFirebaseFirestore();
    const submissionsRef = collection(db, 'submissions');

    const q = query(
      submissionsRef,
      where('taskId', '==', taskId),
      where('tenantId', '==', tenantId)
    );

    const snapshot = await getDocs(q);

    return snapshot.docs.map((doc) => submissionConverter.fromFirestore(doc.id, doc.data()));
  } catch (error) {
    console.error('Error fetching task submissions:', error);
    throw new Error('Failed to fetch submissions');
  }
}

/**
 * Get a single submission by ID
 */
export async function getSubmissionById(
  submissionId: string
): Promise<TaskSubmission | null> {
  try {
    const db = getFirebaseFirestore();
    const submissionRef = doc(db, 'submissions', submissionId);
    const submissionDoc = await getDoc(submissionRef);

    if (!submissionDoc.exists()) {
      return null;
    }

    return submissionConverter.fromFirestore(submissionDoc.id, submissionDoc.data());
  } catch (error) {
    console.error('Error fetching submission:', error);
    throw new Error('Failed to fetch submission');
  }
}
