import { initializeApp } from 'firebase-admin/app';
import { setGlobalOptions } from 'firebase-functions/v2';

initializeApp();

// Same region as Firestore (firebase.json)
setGlobalOptions({ region: 'europe-west3', maxInstances: 10 });

export { addEmail } from './addEmail';
export { acceptConsent } from './acceptConsent';
export { joinTeam } from './joinTeam';
export { leaveTeam } from './leaveTeam';
export { ping } from './ping';
export { setEventState } from './setEventState';
export { deleteMyData, retention, retentionOnEventDelete } from './retention';
export { reviewSubmission } from './reviewSubmission';
export { submitTask } from './submitTask';
export { createTeams, moveMember, regenerateTeamCode } from './teams';
