# Monitoring (H5, #96)

| What | Where | Alert |
| --- | --- | --- |
| App errors | Sentry, EU region, environment `staging` or `production`, release = git commit | Sentry issue alerts (email) |
| Function errors | Cloud Logging (functions log JSON with a severity) | Cloud Monitoring policy below: more than 10 errors in 5 minutes |
| Cost | Billing budgets on both projects (see environments.md) | 50, 90, 100 % emails |

Error reports never carry a player's email, name, IP address or join code: `src/services/monitoring.ts` removes them before sending.

## What only you can do

1. Create a Sentry account in the **EU region** (sentry.io, data stored in Frankfurt), a project of type React, and copy its **DSN**.
2. Add `VITE_SENTRY_DSN` as a variable to both GitHub environments (H2). Deploys set `VITE_RELEASE` to the commit.
3. In Sentry: Alerts > create an issue alert "a new issue is created" and "more than 20 events in 5 minutes", emailing you.
4. Add Sentry to the privacy policy's processor list (docs/legal, I4) and sign Sentry's DPA in its settings.
5. Function error alert, once per project:

```sh
PROJECT=urban-rally-539bd
gcloud logging metrics create function-errors --project "$PROJECT" \
  --description "Errors logged by Cloud Functions" \
  --log-filter 'severity>=ERROR AND (resource.type="cloud_run_revision" OR resource.type="cloud_function")'

gcloud beta monitoring channels create --project "$PROJECT" --type email \
  --display-name "Kaan email" --channel-labels email_address=YOUR_EMAIL
CHANNEL=$(gcloud beta monitoring channels list --project "$PROJECT" --format 'value(name)' --limit 1)

cat > /tmp/policy.json <<JSON
{
  "displayName": "Function errors during an event",
  "combiner": "OR",
  "conditions": [{
    "displayName": "More than 10 function errors in 5 minutes",
    "conditionThreshold": {
      "filter": "metric.type=\"logging.googleapis.com/user/function-errors\"",
      "aggregations": [{ "alignmentPeriod": "300s", "perSeriesAligner": "ALIGN_SUM", "crossSeriesReducer": "REDUCE_SUM" }],
      "comparison": "COMPARISON_GT",
      "thresholdValue": 10,
      "duration": "0s"
    }
  }],
  "notificationChannels": ["$CHANNEL"]
}
JSON
gcloud alpha monitoring policies create --project "$PROJECT" --policy-from-file /tmp/policy.json
```

Ten errors in five minutes is a starting point for a 50-team event; the rehearsal (I5) shows the normal rate.
