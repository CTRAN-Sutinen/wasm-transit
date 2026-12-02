# Answer graphs as data

A page's questions are data that the browser and caps-run both run
(`docs/architecture/generated-uis.md`, "The answers"). The declaration,
the parity gate over all six UIs, and the shared host code are built.
What is left is the gate's run.

## Still open

1. **`just check` passes.** `just test` passes. `just e2e` fails a few
   tests on each full run, a different few each time (in the runs on
   2026-12-02: `disruptions-log`, `ui-stops`'s first test and its site
   survey, `published-picks`, `deploy-builds`, `a11y`'s ride-now phone
   views, and some `answers-parity` cases). The suite's seven workers
   hold the machine's load near 14 on 14 cores, and these tests time
   out under it. Each passes alone with one worker. Make the full run
   pass: find what each test waits on under load, and fix the wait or
   the test's own server, never a timeout alone. `disruptions-log`
   also fails without load when other specs run beside it: its stop
   display shows "Cancelled" where it expects the detour, so another
   spec's write reaches its server.

## Done when

- `just check` passes on one full run.
