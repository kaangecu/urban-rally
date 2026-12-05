# Data processing agreement template (draft)

Between **[Organisation]** ("Controller") and **[Urban Rally operator]** ("Processor"), under Art. 28 GDPR.

## 1. Subject and duration
The Processor runs the Urban Rally app for the Controller's events. The agreement runs as long as the Controller has an Urban Rally account, plus the retention periods in section 4.

## 2. Data and data subjects
- **Data subjects:** players of the Controller's events; the Controller's staff accounts.
- **Data:** display names, emails (optional), consent records, team membership, submitted photos and videos, positions at submission time, quiz answers, scores, technical identifiers; staff emails and roles.
- **Purpose:** running city games: joining, task submission, scoring, review, leaderboard.

## 3. Instructions
The Processor processes data only on documented instructions from the Controller. The app's settings and the organiser dashboard count as instructions.

## 4. Deletion
Photos and videos are deleted automatically 30 days after an event ends; member data 90 days after. Players can delete their own data in the app at any time. When the agreement ends, the Processor, at the Controller's choice, returns the remaining data (an export of teams, results and media) or deletes it within [30] days, unless the law requires keeping it (Art. 28(3)(g)).

## 5. Confidentiality and security (Art. 32)
Staff with access are bound to confidentiality. Technical and organisational measures, set out in full in Annex 1 (TOMs) [to be written]. [Before signing: confirm that App Check is enforced in production (H4) and that the restore rehearsal is done (H6).]
- Data stored in the EU (Frankfurt, europe-west3), encrypted in transit and at rest
- Security rules: players see only their own team; staff see only their own organisation
- No service-account keys; deployments through short-lived credentials (Workload Identity Federation)
- App Check against automated abuse; access codes rate-limited
- Daily backups with 30-day retention; restore tested
- Error monitoring strips names and emails

## 6. Sub-processors
The Controller approves these sub-processors. The Processor binds each of them to the same data protection duties as this agreement (Art. 28(4)). The Processor informs the Controller of changes [30] days in advance; the Controller may object.

| Sub-processor | Service | Location |
| --- | --- | --- |
| Google Ireland Ltd. | Firebase hosting, database, storage, functions, authentication, App Check | EU (Frankfurt); authentication partly USA (DPF, SCCs) |
| Functional Software, Inc. (Sentry) | Error reports without names or emails | EU (Frankfurt) |
| [Map tile provider] | Map images (IP addresses) | [ ] |

## 7. Support
The Processor helps the Controller answer data subject requests, report breaches (within [48] hours of discovery) and run data protection impact assessments where needed.

## 8. Audits
The Controller may ask for information needed to show compliance, once a year or after an incident.

[Signatures, date]
