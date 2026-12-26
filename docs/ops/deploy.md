# Deploys (H2, #93)

`.github/workflows/deploy.yml` deploys hosting, Firestore rules and indexes, Storage rules and functions:

| Trigger | Target | Gate |
| --- | --- | --- |
| Push to `main` | staging | the job waits for CI (lint, tests, rules tests, E2E) to pass on that commit; the Google provider only accepts a push to `refs/heads/main` in the `staging` environment |
| Tag `v*` (for example `v1.0.0`) | production | CI passed on the commit, the tag must be on `main`, only admins can create `v*` tags, and your click in the GitHub environment `production` |

One deploy per target runs at a time: a second tag waits until the first one has finished.

Pull requests get no deploy rights. Their rules and functions are tested on the emulators in CI, and their preview (H3) uses a separate account that can only publish hosting.

GitHub gets a short-lived Google token through **Workload Identity Federation**, so no service-account key exists anywhere. Until the variables below are set, the job prints a notice and does nothing.

The old step "you deploy rules from Terminal" is replaced by this workflow.

## What only you can do

Run these once per project, with `PROJECT=urban-rally-539bd` for staging and `PROJECT=urban-rally-prod` for production (after H1's console steps). `gcloud auth login` first.

```sh
PROJECT=urban-rally-539bd
NUMBER=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')
REPO=kaangecu/urban-rally
REPO_ID=1107279816 # gh api repos/kaangecu/urban-rally --jq .id; stays the same if the repo is renamed

gcloud services enable iamcredentials.googleapis.com sts.googleapis.com --project "$PROJECT"

# 1. Pool and GitHub provider. Only this repo can use it, and only from main
#    (staging) or from a v* tag in the "production" environment, which needs
#    your approval (production). Staging also needs a push in the "staging"
#    environment, so a scheduled, comment or workflow_run job on main gets no
#    token. The repo is matched by its numeric id, which a renamed or
#    re-created repo of the same name doesn't have.
gcloud iam workload-identity-pools create github --project "$PROJECT" --location global
if [ "$PROJECT" = urban-rally-prod ]; then
  CONDITION="assertion.repository_id=='$REPO_ID' && assertion.environment=='production' && assertion.ref.startsWith('refs/tags/v')"
else
  CONDITION="assertion.repository_id=='$REPO_ID' && assertion.environment=='staging' && assertion.event_name=='push' && assertion.ref=='refs/heads/main'"
fi
gcloud iam workload-identity-pools providers create-oidc github --project "$PROJECT" --location global \
  --workload-identity-pool github --issuer-uri https://token.actions.githubusercontent.com \
  --attribute-mapping "google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
  --attribute-condition "$CONDITION"

# 2. Deploy service account and its roles. It may act only as the runtime
#    accounts that functions run as, not as every account in the project.
gcloud iam service-accounts create github-deploy --project "$PROJECT" --display-name "GitHub deploy"
SA="github-deploy@$PROJECT.iam.gserviceaccount.com"
for ROLE in roles/firebase.admin roles/cloudfunctions.admin roles/run.admin \
  roles/artifactregistry.admin roles/cloudscheduler.admin roles/serviceusage.serviceUsageConsumer; do
  gcloud projects add-iam-policy-binding "$PROJECT" --member "serviceAccount:$SA" --role "$ROLE" --condition None
done
for RUNTIME in "$NUMBER-compute@developer.gserviceaccount.com" "$PROJECT@appspot.gserviceaccount.com"; do
  # Newer projects may have no App Engine account: skip what doesn't exist
  gcloud iam service-accounts describe "$RUNTIME" --project "$PROJECT" >/dev/null 2>&1 || continue
  gcloud iam service-accounts add-iam-policy-binding "$RUNTIME" --project "$PROJECT" \
    --member "serviceAccount:$SA" --role roles/iam.serviceAccountUser
done

# 3. Let GitHub (this repo, through the provider above) act as that service account
gcloud iam service-accounts add-iam-policy-binding "$SA" --project "$PROJECT" --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/github/attribute.repository_id/$REPO_ID"

# 4. Let functions deploys clean up old container images without --force
#    (otherwise every non-interactive deploy exits red after it succeeded)
npx firebase functions:artifacts:setpolicy --project "$PROJECT" --location europe-west3 --force

echo "WIF_PROVIDER=projects/$NUMBER/locations/global/workloadIdentityPools/github/providers/github"
echo "WIF_SERVICE_ACCOUNT=$SA"
```

Then in GitHub (Settings > Environments, or `gh api`):

1. Create environments **`staging`** and **`production`**.
2. On `production`, add yourself as **required reviewer** and limit deployment to tags `v*`. Limit `staging` to the branch `main`.
3. Apply the tag ruleset, so only repository admins can create, move or delete `v*` tags:
   `gh api --method POST repos/kaangecu/urban-rally/rulesets --input .github/rulesets/release-tags.json`
4. In each environment, add these **variables** (not secrets; none of them is secret): `WIF_PROVIDER`, `WIF_SERVICE_ACCOUNT` (printed above) and the six `VITE_FIREBASE_*` values of that project's web app.
5. In `.github/workflows/deploy.yml`, pin `google-github-actions/auth@v3` to its release commit SHA like the other actions. Until then the job stops at "Every action is pinned to a commit SHA".

The role list is broad enough for a first functions deploy (Cloud Run, Artifact Registry, Cloud Scheduler for the retention job). After the first successful deploy, the IAM recommender in the Cloud console shows which roles can be narrowed.

## Releasing to production

```sh
git tag v1.0.0 && git push origin v1.0.0
```

Then approve the waiting job under Actions.

## PR previews (H3, #94)

`.github/workflows/preview.yml` deploys each pull request's app to a staging hosting channel `pr-<number>` that expires after 7 days, and keeps one comment on the PR with the link.

A pull request's workflow runs the PR's own code (its lockfile, even an edited `preview.yml`). So the build runs in a job with no Google token and no write token, and a second job only downloads the built files and publishes them with a fixed `firebase-tools` version. On top of that, previews get their own provider and service account with **only** `roles/firebasehosting.admin` on staging. The worst a bad PR can do is replace staging's hosting content; staging data, rules and functions stay out of reach, and production is a different project. Set it up once on staging, after the deploy setup above:

```sh
PROJECT=urban-rally-539bd
NUMBER=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')
REPO_ID=1107279816 # gh api repos/kaangecu/urban-rally --jq .id; a renamed or re-created repo can't match it

# A pool of its own: a token from this provider must never match the deploy
# account's binding, which trusts every token of the "github" pool
gcloud iam workload-identity-pools create github-preview --project "$PROJECT" --location global
gcloud iam workload-identity-pools providers create-oidc github --project "$PROJECT" --location global \
  --workload-identity-pool github-preview --issuer-uri https://token.actions.githubusercontent.com \
  --attribute-mapping "google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
  --attribute-condition "assertion.repository_id=='$REPO_ID' && assertion.environment=='preview'"

gcloud iam service-accounts create github-preview --project "$PROJECT" --display-name "GitHub PR previews"
PREVIEW_SA="github-preview@$PROJECT.iam.gserviceaccount.com"
gcloud projects add-iam-policy-binding "$PROJECT" --member "serviceAccount:$PREVIEW_SA" \
  --role roles/firebasehosting.admin --condition None
gcloud iam service-accounts add-iam-policy-binding "$PREVIEW_SA" --project "$PROJECT" --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/github-preview/attribute.repository_id/$REPO_ID"

echo "WIF_PREVIEW_PROVIDER=projects/$NUMBER/locations/global/workloadIdentityPools/github-preview/providers/github"
echo "WIF_PREVIEW_SERVICE_ACCOUNT=$PREVIEW_SA"
```

Pin `google-github-actions/auth@v3` in `preview.yml` to its release commit SHA as well; until then the job stops at "Every action is pinned to a commit SHA".

Then create a GitHub environment **`preview`** (no reviewers, no branch limit) with the variables `WIF_PREVIEW_PROVIDER`, `WIF_PREVIEW_SERVICE_ACCOUNT` and staging's six `VITE_FIREBASE_*` values. Previews have their own pool because a service account's `principalSet` binding trusts every provider in its pool: in the deploy pool, a preview token could otherwise act as the deploy account.

A preview runs against staging's data, rules and functions: a PR that changes rules or functions shows the new app on the old backend until it merges. Anonymous join works on the preview domain. Email-link sign-in needs the domain under Authentication > Settings > Authorised domains; preview domains change per PR, so test email links on staging itself.
