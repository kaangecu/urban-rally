# Spec: <feature name>

Copy this file to `docs/specs/<feature>.md`. Keep it to one page.

## Goal

What the player or organiser can do when this ships, in one or two sentences.

## Files

- `src/...`: what changes here
- `src/...`: new file, and why it can't go in an existing one

## Interfaces

Types, function signatures, Firestore paths and fields that are added or changed.

## Acceptance criteria → tests

| Criterion | Test |
|---|---|
|  |  |

One row per criterion. Each test is written first and fails without the change.

## Entry points and lifecycle

For each case that applies, add a criterion above: cold load and reload on each URL this touches; a slow or failed read; logout, then a second team on the same phone; data changing during the event; missing or bad fields. Name who loads each piece of shared state.

## Out of scope

What this change deliberately doesn't do.

## End-to-end check

The steps (or Playwright test) that prove it works on a phone-sized screen, against the emulators.
