# App Check (H4, #95)

App Check makes Firebase refuse requests that don't come from the real app, using reCAPTCHA Enterprise on the web. It sits on top of the security rules; it doesn't replace them.

| Where | Staging | Production |
| --- | --- | --- |
| Callables (`joinTeam`, `submitTask`, …) | enforced (`functions/.env.urban-rally-539bd`) | off until a week of metrics (`functions/.env.urban-rally-prod`) |
| Firestore, Storage | console switch, after a week of metrics | same |
| Emulators | never | never |

## What only you can do, per project

1. Google Cloud console > Security > **reCAPTCHA**: create a **website** key, type score-based, with only the app's own domains: `<project>.web.app`, `<project>.firebaseapp.com` and any custom domain. Don't add `localhost` or `web.app`: a domain on the key covers all its subdomains, so any Firebase Hosting site or laptop could then get tokens for this project. Local dev uses a debug token (step 4); PR previews get none (see below).
2. Firebase console > **App Check** > Apps: register the web app with **reCAPTCHA Enterprise** and that site key.
3. Add the site key as GitHub environment variable **`VITE_RECAPTCHA_SITE_KEY`** in the `staging` and `production` environments (H2) and in your local `.env.staging` / `.env.production`.
4. For local `npm run dev` against staging: App Check > Apps > Manage debug tokens, add one, and put it in **`.env.development.local`** as `VITE_APPCHECK_DEBUG_TOKEN`. Vite loads that file only for the dev server, never for `build:staging` or `build:prod`; `.env` is loaded in every mode, so the token doesn't go there. The app reads it only in dev, and a build drops it (`src/services/firebase.service.ts`).
5. Turn enforcement on **one release after** the app that sends tokens. Installed phones keep the old app until the player taps Update, and the old app sends no token, so enforcing in the same release refuses their calls. After a week, look at App Check > **Metrics** for Firestore, Storage and the functions. When almost all requests are verified, press **Enforce** for Firestore and Storage, and set `ENFORCE_APP_CHECK=true` in `functions/.env.urban-rally-prod`. Do this between events, never during one.

Staging's callables enforce App Check from the first deploy after this PR merges. Staging has no players, but a tester's phone with the app installed must tap Update once before its calls work again (whether staging should enforce at all is open in #149). So that they can't go live before the app can send tokens, the deploy job fails while `VITE_RECAPTCHA_SITE_KEY` is missing in an environment whose project enforces it: do steps 1 to 3 for staging first.

**PR previews** (H3) run on `urban-rally-539bd--pr-<n>-….web.app`, which is not on the site key, so they get no App Check token. While staging enforces, a preview shows the app but its callables (join, submit) are refused: test those on staging itself or on the emulators. This trade-off is part of #149.

Not done yet: replay protection (`consumeAppCheckToken` on `joinTeam`, with limited-use tokens in the client). It goes with the per-IP limit question from B1 in the plan doc.

After the first staging deploy, check that enforcement works (the emulator can't): a signed-in call without an App Check token must be refused.

```sh
API_KEY=<staging VITE_FIREBASE_API_KEY>
TOKEN=$(curl -s -X POST -H 'Content-Type: application/json' -d '{"returnSecureToken":true}' \
  "https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=$API_KEY" | jq -r .idToken)
curl -s -X POST -H 'Content-Type: application/json' -H "Authorization: Bearer $TOKEN" -d '{"data":{}}' \
  https://europe-west3-urban-rally-539bd.cloudfunctions.net/ping
```

Enforced: an `UNAUTHENTICATED` error. Not enforced: `{"result":{"uid":"…"}}`. (This leaves one anonymous account on staging.)
