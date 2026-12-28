import React, { useState, useEffect, useRef } from 'react';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { Button } from '../../components/ui/Button';
import type { Task } from '../../../shared/schema';
import { CameraCapture } from './CameraCapture';
import { VideoCapture } from './VideoCapture';
import { QuizInput } from './QuizInput';
import { submitTask, type SubmitOutcome } from '../../services/submission.service';
import { calculateDistance, isTooFar } from '../../utils/geo.utils';
import { Alert } from '../../components/ui/Alert';
import { useAuthStore } from '../../store/authStore';
import { useTaskStore } from '../../store/taskStore';
import { submissionFailed } from '../../utils/messages';
import { formatPoints } from '../../utils/format';
import { MapPin, CheckCircle, AlertCircle } from 'lucide-react';

interface TaskSubmissionProps {
  task: Task;
  /** The submission was saved, even if the player has left: the points earned, or null if the team had already done it */
  onSent?: (points: number | null) => void;
  /** Closes this capture once it is done; never called after the player left */
  onSuccess: () => void;
  /** A photo or video upload failed after the player left the screen */
  onSendFailed?: () => void;
  onCancel: () => void;
}

const NO_MISSES: (string | number)[] = [];

type SubmissionState = 'idle' | 'capture' | 'uploading' | 'success' | 'error' | 'failed';

// The phone gets this long to find a position before the check-in says so
const LOCATION_TIMEOUT_MS = 20_000;
const LOCATION_ERRORS = {
  denied: { title: 'Turn on location to check in', text: 'Allow location for this site in your browser settings, then open the task again.' },
  unavailable: { title: "Couldn't find your location", text: 'Move under open sky, then open the task again.' },
  unsupported: { title: "This browser can't share your location", text: 'Open the game in your phone\'s browser to check in.' },
};

export const TaskSubmission: React.FC<TaskSubmissionProps> = ({ task, onSent, onSuccess, onSendFailed, onCancel }) => {
  const { team, tenant, setTeam } = useAuthStore();
  // The detail's primary button already confirmed, so capture opens at once
  const [state, setState] = useState<SubmissionState>('capture');
  const [error, setError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [userLocation, setUserLocation] = useState<GeolocationPosition | null>(null);
  const [distanceFromTask, setDistanceFromTask] = useState<number | null>(null);
  // A check-in needs a position, so without one it stops before the camera opens
  const [locationError, setLocationError] = useState<keyof typeof LOCATION_ERRORS | null>(() =>
    task.type === 'GPS' && !navigator.geolocation ? 'unsupported' : null
  );
  // Check-ins wait for the location check before the camera opens, so a late fix can't pull the player out mid-shot
  const [locationChecked, setLocationChecked] = useState(() => task.type !== 'GPS' || !navigator.geolocation);
  
  // The captured file stays in memory so Try again resends it without a new photo
  const [lastFile, setLastFile] = useState<{ kind: 'photo' | 'video'; file: File } | null>(null);
  // Set when the player leaves during an upload, by Keep playing or any unmount; the upload carries on without them
  const leftRef = useRef(false);
  useEffect(() => {
    leftRef.current = false;
    return () => {
      leftRef.current = true;
    };
  }, []);
  const finish = (points: number | null) => {
    onSent?.(points);
    if (!leftRef.current) onSuccess();
  };
  // A quiz can award less than the task's points (later attempt, forgiven typo)
  const [awardedPoints, setAwardedPoints] = useState<number | null>(null);
  const setUploadingTaskId = useTaskStore((s) => s.setUploadingTaskId);

  // Quiz attempt tracking (Phase 1); stored per task so a reopen can't reset it
  const maxQuizAttempts = 3;
  const quizProgress = useTaskStore((s) => s.quizProgress[task.id]);
  const recordQuizMiss = useTaskStore((s) => s.recordQuizMiss);
  const setQuizAttempts = useTaskStore((s) => s.setQuizAttempts);
  const quizAttempts = quizProgress?.attempts ?? 0;
  const wrongAnswers = quizProgress?.wrong ?? NO_MISSES;
  const quizFailed = task.type === 'QUIZ' && (state === 'failed' || quizAttempts >= maxQuizAttempts);

  console.log('🎯 TaskSubmission rendered', { 
    taskType: task.type, 
    taskId: task.id, 
    state,
    team: team?.id,
    tenant: tenant?.id
  });

  // Get user location on mount
  useEffect(() => {
    // Tasks with a place send the position along (submitTask stores it); only check-ins need it
    if ((task.type === 'GPS' || task.coordinates) && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setUserLocation(position);
          
          if (task.coordinates) {
            const distance = calculateDistance(
              { lat: position.coords.latitude, lng: position.coords.longitude },
              task.coordinates
            );
            // Same rule as the detail, so a check-in it allows isn't refused here
            if (task.type === 'GPS' && isTooFar(distance, position.coords.accuracy ?? 0, task.radius || 50)) {
              setDistanceFromTask(Math.round(distance));
              // Only leave capture; never interrupt an upload or a result
              setState((current) => (current === 'capture' ? 'idle' : current));
            }
          }
          setLocationChecked(true);
        },
        (err) => {
          console.error('Error getting location:', err);
          if (task.type === 'GPS') {
            setLocationError(err.code === 1 ? 'denied' : 'unavailable');
            setState((current) => (current === 'capture' ? 'idle' : current));
          }
          setLocationChecked(true);
        },
        { enableHighAccuracy: true, timeout: LOCATION_TIMEOUT_MS }
      );
    }
  }, [task]);

  const location = userLocation
    ? { lat: userLocation.coords.latitude, lng: userLocation.coords.longitude, accuracy: userLocation.coords.accuracy }
    : undefined;

  /** The server scored the task: show the result and put the new score in the store */
  const showResult = (result: SubmitOutcome) => {
    if (result.team) setTeam(result.team);
    setState('success');
    if (result.outcome === 'already-done') {
      setError('Your team already did this task.');
      setTimeout(() => finish(null), 2000);
      return;
    }
    setAwardedPoints(result.pointsAwarded);
    setTimeout(() => finish(result.pointsAwarded), 1500);
  };

  // A double tap on "Use photo" hands over two files before the screen changes; only the first is sent
  const sendingRef = useRef(false);
  const handleMediaCapture = async (kind: 'photo' | 'video', file: File) => {
    if (!team || !tenant) {
      setError('Missing authentication data');
      return;
    }
    if (sendingRef.current) return;
    sendingRef.current = true;

    setLastFile({ kind, file });
    setUploadProgress(0);
    setState('uploading');
    setError(null);
    setUploadingTaskId(task.id);

    try {
      // Uploads the file, then submitTask checks it and scores the task
      showResult(await submitTask({ task, team, file, location, onProgress: setUploadProgress }));
    } catch (err) {
      console.error(`Error submitting ${kind}:`, err);
      // The server's message says what to do; anything else is a retry
      const message = err instanceof Error ? err.message : '';
      setError(message && !message.startsWith('Could not send') && !message.startsWith('Upload failed') ? message : submissionFailed(kind));
      setState('error');
      if (leftRef.current) onSendFailed?.();
    } finally {
      sendingRef.current = false;
      setUploadingTaskId(null);
    }
  };
  const handlePhotoCapture = (file: File) => handleMediaCapture('photo', file);
  const handleVideoCapture = (file: File) => handleMediaCapture('video', file);

  const handleQuizSubmit = async (answer: string | number) => {
    if (!team || !tenant) {
      setError('Missing authentication data');
      return;
    }

    if (quizAttempts >= maxQuizAttempts) {
      setError(`❌ Maximum attempts (${maxQuizAttempts}) reached for this quiz.`);
      setState('failed');
      return;
    }

    setState('uploading');
    setError(null);

    try {
      // The server checks the answer (submitTask) and decides the points
      const result = await submitTask({ task, team, answer: String(answer), location });

      if (result.outcome === 'wrong') {
        // The server counts tries per team, across phones and reloads
        const used = result.attemptsLeft !== undefined ? maxQuizAttempts - result.attemptsLeft : quizAttempts + 1;
        recordQuizMiss(task.id, answer, used);
        setState(used < maxQuizAttempts ? 'capture' : 'failed');
        return;
      }

      showResult(result);
      if (result.outcome === 'completed') {
        setError(
          result.isFuzzyMatch
            ? 'Correct! A small typo was forgiven.'
            : 'Correct!'
        );
      }
    } catch (err) {
      console.error('Error submitting quiz:', err);
      // The team used its tries, maybe on another phone or before a reload: the quiz is over
      if ((err as { code?: string }).code === 'resource-exhausted') {
        setQuizAttempts(task.id, maxQuizAttempts);
        setState('failed');
        return;
      }
      const message = err instanceof Error ? err.message : '';
      setError(message && !message.startsWith('Could not send') ? message : submissionFailed('answer'));
      setState('error');
    }
  };

  const startCapture = () => {
    console.log('🚀 startCapture called, task type:', task.type);
    
    // Check GPS proximity if required
    if (task.type === 'GPS' && distanceFromTask !== null) {
      console.log('❌ GPS check failed, distance:', distanceFromTask);
      setError(`You are ${Math.round(distanceFromTask)}m away from the task location. Get closer to submit.`);
      return;
    }

    console.log('✅ Setting state to capture');
    setState('capture');
  };

  const renderQuiz = () => (
    <QuizInput
      // A new attempt starts with a clean form, so a wrong choice is never left selected
      key={quizAttempts}
      question={task.description}
      type={task.quizType || 'text'}
      options={task.quizOptions}
      hint={task.quizHint}
      onSubmit={handleQuizSubmit}
      onCancel={onCancel}
      attemptsLeft={maxQuizAttempts - quizAttempts}
      wrongAnswers={wrongAnswers}
      failed={quizFailed}
    />
  );

  if (quizFailed) {
    return renderQuiz();
  }

  // Render capture interfaces
  if (state === 'capture') {
    console.log('📸 Rendering capture interface for type:', task.type);
    
    if (task.type === 'PHOTO') {
      console.log('📸 Rendering CameraCapture');
      return <CameraCapture brief={task.title} onCapture={handlePhotoCapture} onCancel={onCancel} />;
    }
    
    if (task.type === 'VIDEO') {
      console.log('🎥 Rendering VideoCapture');
      return <VideoCapture onCapture={handleVideoCapture} onCancel={onCancel} />;
    }
    
    if (task.type === 'QUIZ' && task.description) {
      return renderQuiz();
    }

    if (!locationChecked) {
      return (
        <div className="fixed inset-0 z-[110] grid place-items-center bg-scrim text-text">
          <div className="flex flex-col gap-3 px-6 py-4 rounded-card bg-surface-raised border border-line">
            <p role="status">Checking your location…</p>
            <Button variant="secondary" block onClick={onCancel}>
              Cancel
            </Button>
          </div>
        </div>
      );
    }

    if (task.type === 'GPS' || task.type === 'GPS_LOCATION') {
      console.log('📍 Rendering CameraCapture for GPS');
      return <CameraCapture brief={task.title} onCapture={handlePhotoCapture} onCancel={onCancel} />;
    }
    
    console.log('⚠️ No matching task type, returning null');
  }

  // Render submission UI in a glassmorphic modal
  return (
    <div 
      className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-[110]"
      onClick={onCancel}
    >
      <div 
        className="relative overflow-hidden rounded-2xl border border-white/10 bg-white/5 backdrop-blur-xl max-w-lg w-full mx-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'rgba(17, 24, 39, 0.95)'
        }}
      >
        {/* Glassmorphic Glow Effects */}
        <div className="absolute -top-24 -left-24 h-64 w-64 rounded-full bg-cyan-500/30 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -right-24 h-64 w-64 rounded-full bg-pink-500/30 blur-3xl pointer-events-none" />
        
        <div className="relative z-10 p-4 sm:p-6">
      {/* GPS Distance Warning */}
      {task.type === 'GPS' && distanceFromTask !== null && (
        <div className="mb-4 p-4 rounded-xl border border-yellow-500/30 bg-yellow-950/30 backdrop-blur-sm flex items-start gap-3">
          <div className="absolute inset-0 opacity-10 bg-[linear-gradient(45deg,rgba(234,179,8,0.2)_1px,transparent_1px)] bg-[length:10px_10px] rounded-xl" />
          <MapPin className="relative w-5 h-5 text-yellow-400 mt-0.5 flex-shrink-0" />
          <div className="relative">
            <p className="text-sm font-bold text-yellow-300 uppercase tracking-wider">Too far from location</p>
            <p className="text-sm text-yellow-200 mt-1">
              You are {Math.round(distanceFromTask)}m away. You need to be within {task.radius || 50}m of the task location.
            </p>
          </div>
        </div>
      )}

      {state === 'idle' && locationError && (
        <div className="mb-4">
          <Alert variant="warning" title={LOCATION_ERRORS[locationError].title} text={LOCATION_ERRORS[locationError].text} />
        </div>
      )}

      {/* Error Message */}
      {state === 'error' && error && (
        <div role="alert" className="mb-4 p-4 rounded-xl border border-red-500/30 bg-red-950/30 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-400 mt-0.5 flex-shrink-0" aria-hidden="true" />
          <div>
            <p className="font-bold text-red-300">
              {lastFile ? 'Not sent yet. Keep this screen open and try again.' : 'Not sent'}
            </p>
            <p className="text-sm text-red-200 mt-1">{error}</p>
          </div>
        </div>
      )}

      {/* Success Message */}
      {state === 'success' && (
        <div className="p-6 sm:p-8 text-center">
          <div className="relative inline-block">
            <div className="absolute inset-0 bg-green-500/30 blur-3xl rounded-full" />
            <CheckCircle className="relative w-16 h-16 sm:w-20 sm:h-20 text-green-400 mx-auto mb-4" />
          </div>
          {/* The quiz verdict, or that a teammate was first */}
          <h3 className="text-xl sm:text-2xl font-bold text-white mb-2">{error ?? 'Task Completed!'}</h3>
          {/* No points pill when a teammate was first */}
          {awardedPoints !== null && (
            <div className="inline-block bg-gradient-to-r from-green-500 to-emerald-600 px-6 py-3 rounded-full shadow-[0_0_20px_-3px_rgba(34,197,94,0.6)]">
              <p className="text-white font-bold text-lg">{formatPoints(awardedPoints, { signed: true })}</p>
            </div>
          )}
        </div>
      )}

      {/* Uploading State: the player can leave and the upload carries on */}
      {state === 'uploading' && (
        <div className="flex flex-col gap-4 p-2 text-white">
          <ProgressBar
            label={`Sending your ${lastFile?.kind ?? 'answer'}`}
            value={Math.round(uploadProgress)}
            max={100}
            valueText={`${Math.round(uploadProgress)}%`}
          />
          {lastFile && (
            <Button
              variant="secondary"
              block
              onClick={onCancel}
            >
              Keep playing
            </Button>
          )}
        </div>
      )}

      {/* Too far, or no position for a check-in */}
      {state === 'idle' && (
        <button
          onClick={onCancel}
          className="w-full py-4 px-6 border border-white/20 text-gray-300 
                   hover:bg-white/10 hover:text-white rounded-lg backdrop-blur-sm 
                   transition-all font-semibold touch-manipulation"
          style={{ minHeight: '48px' }}
        >
          Close
        </button>
      )}

      {/* Error State - Retry Button */}
      {state === 'error' && (
        <div className="space-y-4 mt-4">
          <button
            onClick={() => {
              const last = lastFile;
              if (!last) return startCapture();
              if (last.kind === 'photo') handlePhotoCapture(last.file);
              else handleVideoCapture(last.file);
            }}
            className="group relative w-full overflow-hidden rounded-lg font-bold py-4 sm:py-5 px-6 touch-manipulation"
            style={{ minHeight: '56px' }}
          >
            {/* Gradient Background Layers */}
            <div className="absolute inset-0 bg-gradient-to-r from-pink-600 to-purple-600 
                          group-hover:from-pink-500 group-hover:to-purple-500 
                          transition-all duration-300" />
            <div className="absolute inset-0 bg-gradient-to-r from-pink-600 to-purple-600 
                          blur-xl opacity-50 group-hover:opacity-70 
                          transition-opacity duration-300" />
            
            {/* Button Content */}
            <span className="relative z-10 text-white uppercase tracking-wider text-base sm:text-lg">
              Try again
            </span>
          </button>

          <button
            onClick={onCancel}
            className="w-full py-4 px-6 border border-white/20 text-gray-300 
                     hover:bg-white/10 hover:text-white rounded-lg backdrop-blur-sm 
                     transition-all font-semibold touch-manipulation"
            style={{ minHeight: '48px' }}
          >
            Cancel
          </button>
        </div>
      )}
        </div>
      </div>
    </div>
  );
};
