# Environments (H1, #92)

| | Staging | Production |
| --- | --- | --- |
| Firebase project | `urban-rally-539bd` (today's project, answer 9) | `urban-rally-prod` (new) |
| `.firebaserc` alias | `staging` | `prod` |
| Build | `npm run build:staging` (`--mode staging`) | `npm run build:prod` (`--mode production`) |
| Web config from | `.env.staging` locally, GitHub environment `staging` in CI | `.env.production` locally, GitHub environment `production` in CI |
| Real players | never | yes |

`src/config/environment.ts` maps each mode to its project. A staging or production deploy build (`DEPLOY=true`, set by `build:prod` and the deploy workflows) with the other project's config, or with a value missing, fails at build time. The plain `npm run build` in CI has no Firebase config and skips the check. `VITE_USE_EMULATOR=true npm run dev` always uses `demo-urban-rally`.

The web config (`VITE_FIREBASE_*`) is public: it ships in the app's JavaScript. It is still kept out of git so the two projects can't be mixed up by a commit. Access is protected by the security rules, App Check (H4) and the API key's website restriction, not by hiding the config.

## What only you can do (console)

1. **Create the production project** in the [Firebase console](https://console.firebase.google.com/): ID `urban-rally-prod`. If that ID is taken, pick another and change `PROJECTS.production` in `src/config/environment.ts` and `prod` in `.firebaserc`.
2. Upgrade it to the **Blaze** plan (functions need it) and set the default **location to `europe-west3`** (Frankfurt). The location can't be changed later.
3. Turn on **Authentication**: Anonymous and Email link sign-in. Add the production domain under Authorised domains.
4. Create **Firestore** (production mode) and **Storage** in `europe-west3`.
5. Add a **web app** and copy its config into `.env.production` locally (`VITE_FIREBASE_*`, as in `.env.example`) and into the GitHub environment `production` as variables (H2).
6. Restrict the **browser API key** (Google Cloud console > APIs & Services > Credentials) to the production domain(s).
7. **Budget alerts** on both projects (Google Cloud console > Billing > Budgets & alerts): a monthly budget of [your amount] with emails at 50, 90 and 100 %.
8. Don't create service-account keys. Deploys use Workload Identity Federation (H2).
