import { initializeApp } from 'firebase-admin/app';
import { setGlobalOptions } from 'firebase-functions/v2';
import { enforceAppCheck } from './appCheck';

initializeApp();

// Same region as Firestore (firebase.json)
// enforceAppCheck applies to callables only (H4)
setGlobalOptions({ region: 'europe-west3', maxInstances: 10, enforceAppCheck: enforceAppCheck(process.env) });

export { addEmail } from './addEmail';
export { joinTeam } from './joinTeam';
export { leaveTeam } from './leaveTeam';
export { ping } from './ping';
export { submitTask } from './submitTask';
export { createTeams, moveMember, regenerateTeamCode } from './teams';
