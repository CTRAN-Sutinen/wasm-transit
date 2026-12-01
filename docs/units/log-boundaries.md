# Moving a log's boundary

A log's boundary moves: kinds split into two logs, two logs merge, or a
kind moves to a new log, by a seal and a start entry, and another move
undoes it. The design and its rules are built and described in
`docs/FORMATS.md` ("The logs" and "Moving a log's boundary"), and the
operator's steps in `DEPLOYMENTS-SERVER.md` ("Look after the bucket").
A page's write through a move is pinned in a browser
(`web/e2e/log-move.spec.mjs`). What is left is the rehearsal.

## Scope

**A rehearsal on a copy of a C-TRAN-sized store.** A kind moved and
moved back with `store move`, `store verify` clean after each move, the
pause measured, and the apps show the same stops, requests, and plans.
The pause it measures goes in `DEPLOYMENTS-SERVER.md`.

## Done when

- The rehearsal is recorded as a dogfood session, with the pause it
  measured.
