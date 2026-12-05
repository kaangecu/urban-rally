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
# Projects made since late 2024 have <project>.firebasestorage.app, older ones <project>.appspot.com
BUCKET=$(gcloud storage buckets list --project urban-rally-prod --format 'value(name)' | grep -E 'firebasestorage\.app|appspot\.com' | head -1)
gcloud storage buckets update "gs://$BUCKET" --soft-delete-duration 7d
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

## Deleted data after a restore

A backup holds data that was deleted after it was made: players' data removed by the retention run (I3) or by **Delete my data**. After a restore, or after copying documents back:

1. Nothing to do for self-deletions: `deleteMyData` logs each deleted uid in `deletions/{uid}` (no personal data), and the nightly retention run deletes those players' data again for 45 days, longer than the 30-day backups.
2. Deletions by age: the next nightly run deletes them again too, because the cut-offs count from each event's end date. If the restored `events` documents still carry `mediaDeletedAt` or `memberDataDeletedAt` stamps from before, remove those two fields on events that ended more than 30 or 90 days ago, so the run doesn't skip them.
3. Auth accounts are not part of a Firestore backup, so deleted accounts stay deleted.

