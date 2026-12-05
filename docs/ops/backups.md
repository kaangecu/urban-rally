# Backups (H6, #97)

| What | How | Kept |
| --- | --- | --- |
| Firestore, production | Managed **daily backup schedule** on the `(default)` database | 30 days |
| Firestore, staging | Same schedule, for the restore rehearsal | 7 days |
| Storage (photos, videos) | Bucket **soft delete**, so a deleted file can be restored | 7 days |

Managed backups need no bucket, no export function and no service account: Firestore runs them itself. A backup is restored into a **new** database, so a restore never overwrites live data by accident.

Backups keep deleted data for up to 30 more days. The privacy policy draft (docs/legal, I4) should say so: "Backups are kept for 30 days and then deleted".

## What only you can do

Production, after H1's console steps:

```sh
gcloud firestore backups schedules create --project urban-rally-prod \
  --database '(default)' --recurrence daily --retention 30d
gcloud storage buckets update gs://urban-rally-prod.appspot.com --soft-delete-duration 7d
```

Staging:

```sh
gcloud firestore backups schedules create --project urban-rally-539bd \
  --database '(default)' --recurrence daily --retention 7d
```

Check with `gcloud firestore backups schedules list --project <project> --database '(default)'`.

## Restore rehearsal (once, on staging)

Do this after the first staging backup exists (a day after the schedule). Write the times into the H6 PR.

1. `gcloud firestore backups list --project urban-rally-539bd --format 'value(name,snapshotTime)'` and pick the latest.
2. Restore into a scratch database:
   ```sh
   gcloud firestore databases restore --project urban-rally-539bd \
     --source-backup <name from step 1> --destination-database restore-test
   ```
3. Wait until `gcloud firestore operations list --project urban-rally-539bd --database restore-test` shows it done. Note how long it took.
4. In the Firebase console, switch the Firestore view to `restore-test` and spot-check a team, its members and a submission against `(default)`.
5. Delete the scratch database: `gcloud firestore databases delete --project urban-rally-539bd --database restore-test`.

A real restore uses the same steps into a new database, then you either point the app at it (one config change and a deploy) or copy the documents you need back with a short Admin SDK script.
