# App Check (H4, #95)

App Check makes Firebase refuse requests that don't come from the real app, using reCAPTCHA Enterprise on the web. It sits on top of the security rules; it doesn't replace them.

| Where | Staging | Production |
| --- | --- | --- |
| Callables (`joinTeam`, `submitTask`, …) | enforced (`functions/.env.urban-rally-539bd`) | off until a week of metrics (`functions/.env.urban-rally-prod`) |
| Firestore, Storage | console switch, after a week of metrics | same |
| Emulators | never | never |

## What only you can do, per project

1. Google Cloud console > Security > **reCAPTCHA**: create a **website** key, type score-based, with the app's domains (for staging also `localhost` and `*.web.app` for previews).
2. Firebase console > **App Check** > Apps: register the web app with **reCAPTCHA Enterprise** and that site key.
3. Add the site key as GitHub environment variable **`VITE_RECAPTCHA_SITE_KEY`** (H2) and in your local `.env.staging` / `.env.production`.
4. For local `npm run dev` against staging: App Check > Apps > Manage debug tokens, add one, and put it in `.env` as `VITE_APPCHECK_DEBUG_TOKEN`. Never use a debug token in a deployed build (the app only reads it in dev).
5. After a week, look at App Check > **Metrics** for Firestore and Storage. When almost all requests are verified, press **Enforce** for each, and set `ENFORCE_APP_CHECK=true` in `functions/.env.urban-rally-prod`.

Staging's callables enforce App Check from the first deploy after this PR merges. So that they can't go live before the app can send tokens, the deploy job fails while `VITE_RECAPTCHA_SITE_KEY` is missing in an environment whose project enforces it: do steps 1 to 3 for staging first.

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
