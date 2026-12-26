# Backups (H6, #97)

| What | How | Kept |
| --- | --- | --- |
| Firestore, production | Managed backup schedules on the `(default)` database: **daily**, plus **weekly** on Sundays | daily 7 days, weekly 5 weeks |
| Firestore, staging | Daily schedule, for the restore rehearsal | 7 days |
| Storage (photos, videos), production | Bucket **soft delete**, so a deleted file can be restored | 30 days |

Managed backups need no bucket, no export function and no service account: Firestore runs them itself. A daily schedule can keep a backup for at most 7 days, so the weekly one covers older mistakes. A backup is restored into a **new** database, so a restore never overwrites live data by accident.

Backups keep deleted data for up to 5 more weeks. The privacy policy draft (docs/legal, I4) should say so: "Backups are kept for up to 5 weeks and then deleted". Storage soft delete keeps deleted photos and videos for 30 days.

## What only you can do

Production, after H1's console steps:

```sh
gcloud firestore backups schedules create --project urban-rally-prod \
  --database '(default)' --recurrence daily --retention 7d
gcloud firestore backups schedules create --project urban-rally-prod \
  --database '(default)' --recurrence weekly --day-of-week SUN --retention 5w
# Projects made since late 2024 have <project>.firebasestorage.app, older ones <project>.appspot.com
BUCKET=$(gcloud storage buckets list --project urban-rally-prod --format 'value(name)' | grep -E 'firebasestorage\.app|appspot\.com' | head -1)
gcloud storage buckets update "gs://$BUCKET" --soft-delete-duration 30d
```

Staging (run this first: if a command is refused, the limits have changed, so fix this page before production):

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

## A real restore: copy back into `(default)`

Restore the backup into a new database as in steps 1 to 3, then copy the documents you need back into `(default)` with a short Admin SDK script, and delete the restored database. This is the only supported restore for now. Pointing the app at the restored database instead would need a database ID in the client config, `getFirestore(app, id)` in every function and trigger, and a `firestore` entry with rules and indexes for it in `firebase.json`; none of that exists.

The copy script must:

1. **Copy a team's document with its members.** Copy `teams/{id}` (with its `memberCount`) whenever you copy any of `teams/{id}/members/*`, so the count matches the members.
2. **Skip what players deleted themselves.** Skip member docs, `joinAttempts/{uid}` and submissions of every uid listed in the live `deletions/*`.
3. **Skip what the retention run already deleted.** For an event whose live doc has `mediaDeletedAt`, don't copy its submissions' `mediaPath`; with `memberDataDeletedAt`, don't copy its member docs or the submissions' `submittedBy` and `submittedLocation`. (Or copy them and remove `mediaDeletedFor` and `memberDataDeletedFor` from the live event, so the next nightly run deletes them again.)

### Photos and videos

A Firestore restore brings back submissions whose `mediaPath` may point at deleted files. Within the soft-delete window (30 days in production):

```sh
gcloud storage objects list "gs://$BUCKET/submissions/<tenant>/<event>/**" --soft-deleted
gcloud storage restore "gs://$BUCKET/submissions/<tenant>/<event>/**" --all-versions
```

After 30 days the files are gone; the restored submissions keep their score but show no photo.

### Accounts and team claims

Firebase Auth isn't in a Firestore backup. After a copy-back:

- **Claims pointing at missing teams.** A player whose `teamId` claim names a team without a matching `teams/{teamId}/members/{uid}` doc can't join any team ("You are already on another team"). List those uids with the Admin SDK (`listUsers`, then check each claim against the restored data) and clear their claims, or move them with `moveMember`.
- **An event deleted by mistake.** Deleting an event runs the clean-up at once (`retentionOnEventDelete`): it deletes the event's media and member docs and the players' anonymous accounts. Accounts can't be restored, so players join their team again with its code. Don't copy back their old member docs; set each team's `memberCount` to 0 instead, so the teams don't look full.

## Deleted data after a restore

This section depends on #123 (I3), which adds `deleteMyData`, the `deletions/{uid}` log, the nightly retention run and its stamps. Until #123 is on `main`, nothing deletes restored personal data again: skip it by hand as above.

On the copy-back path above:

1. Self-deletions: the copy script skips uids in `deletions/*`. Anything missed is deleted again by the nightly run, which replays `deletions/{uid}` (no personal data) for 45 days, longer than the 5-week backups.
2. Deletions by age: the copy script skips data of events stamped as cleaned up (step 3 of the copy script).
3. Deleted accounts stay deleted (see Accounts and team claims).
