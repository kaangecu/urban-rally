# Legal text drafts (I4, #101)

**Drafts by Claude, not legal advice.** You or a lawyer sign them off before they go into the app. Placeholders are in `[brackets]`.

| File | What | Goes where after sign-off |
| --- | --- | --- |
| [privacy-policy.md](privacy-policy.md) | Privacy policy for players | `src/components/legal/PrivacyPolicy.tsx` |
| [terms.md](terms.md) | Terms of use for players | `src/components/legal/TermsOfService.tsx` |
| [organiser-dpa.md](organiser-dpa.md) | Data processing agreement template between you and each organising tenant | Sent to organisers, not in the app |

When the signed-off texts go into the app, bump `CONSENT_VERSION` in `shared/legal.ts` in the same PR. Returning players are then asked again, and `joinTeam` refuses the old version. The existing tests that send `'2026-10'` (`functions/test/joinTeam.test.ts`, `src/services/team.service.test.ts`) need the new version too, which needs your OK under AGENTS.md.

The app texts today are German and English side by side. These drafts are English only; the German version is needed before launch in Germany.
