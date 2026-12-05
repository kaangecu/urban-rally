# Deploys (H2, #93)

`.github/workflows/deploy.yml` deploys hosting, Firestore rules and indexes, Storage rules and functions:

| Trigger | Target | Gate |
| --- | --- | --- |
| Pull request from this repo | staging, `--dry-run` only | none |
| Push to `main` | staging | the `main` ruleset (green CI) |
| Tag `v*` (for example `v1.0.0`) | production | your click in the GitHub environment `production` |

GitHub gets a short-lived Google token through **Workload Identity Federation**, so no service-account key exists anywhere. Until the variables below are set, the job prints a notice and does nothing.

The old step "you deploy rules from Terminal" is replaced by this workflow.

## What only you can do

Run these once per project, with `PROJECT=urban-rally-539bd` for staging and `PROJECT=urban-rally-prod` for production (after H1's console steps). `gcloud auth login` first.

```sh
PROJECT=urban-rally-539bd
NUMBER=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')
REPO=kaangecu/urban-rally

gcloud services enable iamcredentials.googleapis.com sts.googleapis.com --project "$PROJECT"

# 1. Pool and GitHub provider. Only this repo can use it; production only
#    from jobs in the "production" environment, which needs your approval.
gcloud iam workload-identity-pools create github --project "$PROJECT" --location global
CONDITION="assertion.repository=='$REPO'"
[ "$PROJECT" = urban-rally-prod ] && CONDITION="$CONDITION && assertion.environment=='production'"
gcloud iam workload-identity-pools providers create-oidc github --project "$PROJECT" --location global \
  --workload-identity-pool github --issuer-uri https://token.actions.githubusercontent.com \
  --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository" \
  --attribute-condition "$CONDITION"

# 2. Deploy service account and its roles
gcloud iam service-accounts create github-deploy --project "$PROJECT" --display-name "GitHub deploy"
SA="github-deploy@$PROJECT.iam.gserviceaccount.com"
for ROLE in roles/firebase.admin roles/cloudfunctions.admin roles/run.admin roles/iam.serviceAccountUser \
  roles/artifactregistry.admin roles/cloudscheduler.admin roles/serviceusage.serviceUsageConsumer; do
  gcloud projects add-iam-policy-binding "$PROJECT" --member "serviceAccount:$SA" --role "$ROLE" --condition None
done

# 3. Let GitHub (this repo only) act as that service account
gcloud iam service-accounts add-iam-policy-binding "$SA" --project "$PROJECT" --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/$REPO"

echo "WIF_PROVIDER=projects/$NUMBER/locations/global/workloadIdentityPools/github/providers/github"
echo "WIF_SERVICE_ACCOUNT=$SA"
```

Then in GitHub (Settings > Environments, or `gh api`):

1. Create environments **`staging`** and **`production`**.
2. On `production`, add yourself as **required reviewer** and limit deployment to tags `v*`. Leave `staging` without branch limits, so pull requests can run the dry run.
3. In each environment, add these **variables** (not secrets; none of them is secret): `WIF_PROVIDER`, `WIF_SERVICE_ACCOUNT` (printed above) and the six `VITE_FIREBASE_*` values of that project's web app.
4. In `.github/workflows/deploy.yml`, pin `google-github-actions/auth@v3` to its release commit SHA like the other actions.

The role list is broad enough for a first functions deploy (Cloud Run, Artifact Registry, Cloud Scheduler for the retention job). After the first successful deploy, the IAM recommender in the Cloud console shows which roles can be narrowed.

## Releasing to production

```sh
git tag v1.0.0 && git push origin v1.0.0
```

Then approve the waiting job under Actions.

## PR previews (H3, #94)

`.github/workflows/preview.yml` deploys each pull request's app to a staging hosting channel `pr-<number>` that expires after 7 days, and keeps one comment on the PR with the link. It uses the same `staging` environment variables, so it starts working with the setup above.

A preview runs against staging's data, rules and functions: a PR that changes rules or functions shows the new app on the old backend until it merges. Anonymous join works on the preview domain. Email-link sign-in needs the domain under Authentication > Settings > Authorised domains; preview domains change per PR, so test email links on staging itself.
