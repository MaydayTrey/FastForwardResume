# FastForwardResume

A local application that tells a job seeker (most often someone seeking a first job) what to add to their resume to land a specific role, how long it will take, and which path gives the best return, based on active US listings. It also helps them find and apply to listings, and records which resume worked for which company and position.

Status: spec agreed at v0.6. No application code yet. Next step is Sprint 0.

## Where the spec is

- `docs/spec/spec.html` is the source of truth. Search it for a story ID (e.g. `RR-10`) or section heading; do not read it top to bottom.
- `docs/spec/FastForwardResume-Spec.pdf` is the rendered copy for people. Do not read the PDF: each page loads as an image and is very expensive in context.
- After editing `spec.html`, re-render with headless Edge: `msedge --headless --disable-gpu --no-pdf-header-footer --print-to-pdf=<pdf> file:///<html>`.

## Working agreements

- Agree scope before writing code. Propose, then build.
- Keep context small. Load large skills (such as the Claude API reference) only when writing the code that needs them. Sprint 0 has no model calls.
- Scrum with MoSCoW. Work the stories of the current sprint only; each story has acceptance criteria in the spec.
- Commit and push only when asked.

## Decisions

- Local first: nothing hosted, no accounts. The local app is the first form; a hosted web app or browser extension must stay possible without rewriting the core.
- Region USA. Target includes experience level, full-time / part-time / internship, and remote / hybrid / on-site.
- Tracker and outcomes repository are built before the roadmap features.
- Adjustable resume fields are toggles: Skills, Education (certification, bachelor's, master's, with a named college), Projects, Work experience. Work experience is off by default.
- Investment is a timeframe (months or years) times hours per week. Variants: six by default, three to ten.
- Planned resume additions stay marked as planned until recorded complete.
- Won't have in this release: shared multi-user resume repository; unattended application submission; applications for people who do not exist; collecting listings from sites that prohibit it; emulating a named ATS; non-US regions.
- Listings come from employer ATS feeds, licensed APIs, pasted text and batch import.
- Still open: app form (default: browser tab on localhost) and cost ceiling (default: estimate before long runs, $5 cap per roadmap run).

## Stack

- TypeScript throughout.
- React with Vite, served in a browser tab on localhost.
- Small local Node HTTP server.
- PGlite (embedded Postgres) through Drizzle.
- Claude API with structured outputs, schemas in Zod.
- A Sankey chart library for the tracker.

## Architecture rules

- One core, several shells. Modules M1 to M7 live in a plain TypeScript core package that does not import the server or the interface.
- The interface reaches the core only through a typed API contract.
- Storage sits behind a repository layer; the core never writes SQL directly.
- Every table has an owner identifier from day one.
- Modules exchange typed records, never prose.

## Model-call rules

- Every call declares a schema and is validated against it; invalid output is retried, never passed on.
- Extract once: a resume or listing is read once and stored as a structured record.
- Calls are stateless and receive only the fields they need.
- Results are stored and keyed by their inputs. Prompts and schemas are versioned.
- Free-text fields have length limits.

## Modules

M1 Listing intake, M2 Resume review, M3 Role discovery, M4 Listing search, M5 Analysis, M6 Variants, M7 Apply and track.

## Sprint 0 (13 points)

- **RR-0** Spike: evaluate US listing sources. Written comparison of terms of use, coverage of entry-level and internship roles, and limits; a recommended set chosen.
- **RR-1** One command starts the app and opens it in the browser at a localhost address; data persists locally between runs.
- **RR-5** API key stored locally only; a notice lists what is sent to the model provider.
- **RR-48** Project skeleton: core package separate from server and interface; typed API contract; repository layer; owner identifier on every table.

Sprint 1 follows with RR-2, RR-3, RR-4, RR-6, RR-7 and RR-49 (resume upload, profile, target, title discovery, typed model-call layer).
