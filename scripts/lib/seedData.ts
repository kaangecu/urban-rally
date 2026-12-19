/**
 * The one playable demo game that `npm run seed:emulator` writes. Pure data,
 * no Firebase, so it can be tested. Quiz answers live in `answers`, keyed by
 * task id, and go to `tasks/{id}/private/answer`, never on the task itself.
 */

import { generateJoinCode } from '../../shared/joinCode';
import type { Event, QuizAnswer, Task, Team, Tenant } from '../../shared/schema';

export const TENANT_ID = 'demo-org';
export const EVENT_ID = 'demo-rally';
/** A second, smaller event in another city, so the smoke E2E can check that a second team sees only its own */
export const SECOND_EVENT_ID = 'harbour-rally';

type TaskSeed = Pick<Task, 'title' | 'description' | 'type' | 'points'> & Partial<Task> & { answer?: QuizAnswer };

const taskSeeds: TaskSeed[] = [
  { type: 'GPS', title: 'Brandenburg Gate', description: 'Get within 50 m of the gate.', points: 10, coordinates: { lat: 52.5163, lng: 13.3777 }, radius: 50 },
  { type: 'GPS', title: 'Museum Island', description: 'Find the Lustgarten fountain.', points: 10, coordinates: { lat: 52.5186, lng: 13.3990 }, radius: 50 },
  { type: 'PHOTO', title: 'Team at the TV tower', description: 'A team photo with the TV tower behind you.', points: 20, coordinates: { lat: 52.5208, lng: 13.4094 }, radius: 100, requiresPhoto: true },
  { type: 'PHOTO', title: 'Street art', description: 'Photograph your favourite mural.', points: 20, requiresPhoto: true },
  { type: 'VIDEO', title: 'Team chant', description: 'Record a 10-second team chant.', points: 30, requiresVideo: true },
  { type: 'VIDEO', title: 'Busker duet', description: 'Film your team singing along with a busker.', points: 30, coordinates: { lat: 52.5219, lng: 13.4132 }, radius: 150, requiresVideo: true },
  { type: 'QUIZ', title: 'River name', description: 'Which river flows through Berlin?', points: 15, quizType: 'text', quizHint: 'Starts with S', requiresText: true, answer: { quizCorrectAnswer: 'Spree' } },
  { type: 'QUIZ', title: 'Wall year', description: 'In which year did the Berlin Wall fall?', points: 15, quizType: 'multiple-choice', quizOptions: ['1961', '1989', '1990', '1991'], requiresText: true, answer: { quizCorrectAnswer: '1989' } },
];

const teamNames = ['Spree Squad', 'Kiez Crew', 'Late Trains', 'Currywurst Club', 'Tempelhof Kites', 'Späti Stars'];

export function buildSeed(now: Date) {
  const hours = (n: number) => new Date(now.getTime() + n * 60 * 60 * 1000);
  const stamps = { tenantId: TENANT_ID, createdAt: now, updatedAt: now };

  const tenant: Omit<Tenant, 'id'> = {
    ...stamps,
    name: 'Demo Student Org',
    slug: TENANT_ID,
    primaryColor: '#e0267a',
    isActive: true,
  };

  const event: Omit<Event, 'id'> = {
    ...stamps,
    name: 'Demo Rally',
    description: 'Seeded by npm run seed:emulator',
    startDate: hours(-1),
    endDate: hours(24 * 7),
    isActive: true,
    maxTeams: 50,
    mapCenter: { lat: 52.52, lng: 13.405 },
    mapZoom: 14,
  };

  const tasks: Task[] = [];
  const answers: Record<string, QuizAnswer> = {};
  taskSeeds.forEach(({ answer, ...seed }, index) => {
    const id = `task-${index + 1}`;
    tasks.push({
      ...stamps,
      id,
      eventId: EVENT_ID,
      requiresPhoto: false,
      requiresVideo: false,
      requiresText: false,
      order: index + 1,
      isActive: true,
      // Players only see unlocked tasks, and the rules need the field (B2)
      unlockAt: event.startDate,
      ...seed,
    });
    if (answer) answers[id] = answer;
  });

  const codes = new Set<string>();
  while (codes.size < teamNames.length + 1) codes.add(generateJoinCode());
  const [secondCode, ...firstCodes] = [...codes];

  const teams: Team[] = firstCodes.map((accessCode, index) => ({
    ...stamps,
    id: `team-${index + 1}`,
    eventId: EVENT_ID,
    accessCode,
    teamName: teamNames[index],
    memberCount: 0,
    score: 0,
    completedTaskIds: [],
    isActive: true,
  }));

  const secondEvent: Event = {
    ...event,
    id: SECOND_EVENT_ID,
    name: 'Harbour Rally',
    mapCenter: { lat: 53.5413, lng: 9.9841 },
  };
  const secondTasks: Task[] = [
    { title: 'Elbphilharmonie', coordinates: { lat: 53.5413, lng: 9.9841 } },
    { title: 'Speicherstadt', coordinates: { lat: 53.5445, lng: 9.9937 } },
  ].map((seed, index) => ({
    ...stamps,
    ...seed,
    id: `harbour-${index + 1}`,
    eventId: SECOND_EVENT_ID,
    type: 'GPS',
    description: 'Get within 50 m.',
    points: 10,
    radius: 50,
    requiresPhoto: false,
    requiresVideo: false,
    requiresText: false,
    order: index + 1,
    isActive: true,
    unlockAt: event.startDate,
  }));
  const secondTeam: Team = { ...teams[0], id: 'harbour-team-1', eventId: SECOND_EVENT_ID, accessCode: secondCode, teamName: 'Harbour Hawks' };

  return { tenant, event, tasks, answers, teams, secondEvent, secondTasks, secondTeam };
}
