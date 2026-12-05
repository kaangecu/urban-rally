"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.addEmail = void 0;
const auth_1 = require("firebase-admin/auth");
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
// Loose check; the sign-in link proves the address works.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/**
 * Puts an email on the caller's anonymous account (same uid, unverified)
 * and on their member doc. The client then sends a sign-in link to it:
 * opening that link on any device signs in to this uid, so the teamId claim
 * and the team's score come along (B4, login decision 2).
 */
exports.addEmail = (0, https_1.onCall)(async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Sign in first.');
    }
    const { uid, token } = request.auth;
    const teamId = token.teamId;
    if (typeof teamId !== 'string') {
        throw new https_1.HttpsError('permission-denied', 'Join a team first.');
    }
    const raw = request.data?.email;
    const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    if (!EMAIL.test(email) || email.length > 254) {
        throw new https_1.HttpsError('invalid-argument', 'Enter a valid email address.');
    }
    const auth = (0, auth_1.getAuth)();
    const user = await auth.getUser(uid);
    if (user.emailVerified && user.email !== email) {
        throw new https_1.HttpsError('failed-precondition', 'This account already has an email.');
    }
    try {
        await auth.updateUser(uid, { email, emailVerified: user.email === email && user.emailVerified });
    }
    catch (error) {
        if (error.code === 'auth/email-already-exists') {
            throw new https_1.HttpsError('already-exists', 'Another player already uses this email.');
        }
        throw error;
    }
    await (0, firestore_1.getFirestore)().doc(`teams/${teamId}/members/${uid}`).set({ email, updatedAt: new Date() }, { merge: true });
    return { email };
});
