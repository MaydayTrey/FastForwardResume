# FastForwardResume

A local application that tells a job seeker (most often someone seeking a first job) what to add to their resume to land a specific role, how long it will take, and which path gives the best return, based on active US listings. It also helps them find and apply to listings, and records which resume worked for which company and position.

Status: spec at v0.7. Sprints 0 to 7 are accepted and merged to `main` (Sprint 6, RR-15, RR-16 and RR-20: know the gaps, with the competitiveness dial, the archetype rival and the readers' joint verdict added in review, was accepted on 24 December 2026). Sprint 7 (RR-21, RR-22, RR-23: the roadmap) was accepted on 24 December 2026 after a real run and merged to `main`: milestone M4, the first full release. Sprint 8 (RR-24, RR-45, RR-25, RR-13, RR-18: finish the loop, chosen by the owner from the spec's "Later" list) is built on branch `sprint-8` and awaits the owner's review; tailoring has not yet been run against the real model. The owner made the first real model calls and the first real Bright Data search on 24 December 2026. `docs/PROGRESS.txt` has the running history.

## Where the spec is

- `docs/spec/spec.html` is the source of truth. Search it for a story ID (e.g. `RR-10`) or section heading; do not read it top to bottom.
- `docs/spec/FastForwardResume-Spec.pdf` is the rendered copy for people. Do not read the PDF: each page loads as an image and is very expensive in context.
- After editing `spec.html`, re-render with headless Edge: `msedge --headless --disable-gpu --no-pdf-header-footer --print-to-pdf=<pdf> file:///<html>`.

## Working agreements

- Agree scope before writing code. Propose, then build.
- Keep context small. Load large skills (such as the Claude API reference) only when writing the code that needs them. Sprint 0 has no model calls.
- Scrum with MoSCoW. Work the stories of the current sprint only; each story has acceptance criteria in the spec.
- Commit and push at the end of each sprint, on a branch named `sprint-N` (the owner asked for this on 24 December 2026). Otherwise commit and push only when asked.
- Never commit a key. `scripts/check-secrets.mjs` runs as a pre-commit hook (`.githooks`) and in the test suite; keep it passing and never bypass the hook.
- Keep `docs/PROGRESS.txt` current (the owner asked for this on 24 December 2026). It is a plain running log of updates and of how concepts and plans have changed. Add to it whenever a plan or decision changes and at the end of every sprint; never rewrite history in it.
- At the end of each sprint: check every story against its acceptance criteria and the definition of done (spec section 8), demo the running app to the owner, and wait for their review before starting the next sprint.

## Decisions

- Local first: nothing hosted, no accounts. The local app is the first form; a hosted web app or browser extension must stay possible without rewriting the core.
- Region USA. Target includes experience level, full-time / part-time / internship, and remote / hybrid / on-site.
- Tracker and outcomes repository are built before the roadmap features.
- Adjustable resume fields are toggles: Skills, Education (certification, bachelor's, master's, with a named college), Projects, Work experience. Work experience is off by default.
- Investment is a timeframe (months or years) times hours per week. Variants: six by default, three to ten.
- Planned resume additions stay marked as planned until recorded complete.
- Tracker (Sprint 2): contract paths are fixed and identifiers travel in the request body. Automatic ghosting is derived on read from the last dated stage and the `ghostAfterDays` setting, never stored. A resume snapshot is written once per application and never updated. Companies are matched on a normalised name (`tracker/naming.ts`).
- Won't have in this release: shared multi-user resume repository; unattended application submission; applications for people who do not exist; collecting listings from sites that prohibit it (two exceptions: Workday and LinkedIn through Bright Data, below); emulating a named ATS; non-US regions.
- Listings come from employer ATS feeds, licensed APIs, pasted text and batch import.
- Listing sources (RR-0, `docs/spikes/RR-0-listing-sources.md`): pasted and imported listings; Greenhouse, Lever and Ashby feeds; USAJOBS; Himalayas and Jobicy; Adzuna for discovery only.
- Outcomes (Sprint 3): an application's tree path is the progress stages it reached (assessment, interview, offer, each once) then its current standing; computed on read in `tracker/outcomes.ts`. Follow-ups are due after `followUpAfterDays`, which must be less than `ghostAfterDays`. Listing intake uses no model yet: fields are guessed by rule and checked by the user; duplicates are matched on a key (`listings/intake.ts`).
- Listings (Sprint 4): sources built are Greenhouse, Lever, Ashby and Workday (companies the user adds by URL), Himalayas, and USAJOBS, Adzuna and LinkedIn through Bright Data (each with the user's key); Jobicy is not built. Core adapters are pure (`listings/sources.ts`); the shell's `httpJson.ts` is the only file that fetches feeds (allow-listed hosts, one request a second, slower for Workday, one-day disk cache in `data/cache`). Level, type and US location are classified by rule (`listings/classify.ts`). A starter list of large US tech employers lives in `listings/starterCompanies.ts`; add an entry only after confirming the board answers and names that company. Workday, USAJOBS and Adzuna were added on 24 December 2026 at the owner's request. Workday careers sites are read for personal local use only, an exception the owner made to the no-prohibited-sites rule; it must be replaced by a licensed API before any hosted version, and the app must never disguise itself as a browser to get past a refusal. USAJOBS and Adzuna need the user's own keys (`listings/sourceKeys.ts`); the keys are added to requests only in `httpJson.ts` and never enter the core's collection code, the cache or an error message. Adzuna listings are snippets and are never sent to the model. Collection runs in the background (`startCollection`, `getCollectionProgress`, `stopCollection`; state is in memory in `handlers.ts`). It must not ask a source for what it already has: search answers are reused for a day unless the user asks for a refresh, a Workday job page is kept for 60 days, and a job already held is never opened again. Starter lists live in `STARTER_LISTS`. Bright Data (added 24 December 2026 at the owner's request, a second personal-local-use exception) supplies LinkedIn postings with the user's own key: one capped search per run for all titles (`LINKEDIN_LIMIT` per title), started, polled and downloaded through `httpJson.ts`, which adds the key; a search is never repeated within a day unless refreshed, and postings already held are named so they are not paid for again. Every posting returned is charged to the user, so do not raise the cap or add calls without the owner's say. Since the first real run (24 December 2026) LinkedIn is the main source: a run reads quick boards, then search sites, then Workday, and every company in the user's list is searched (the list is the one control; `removeBoards` removes a starter list or all); `linkedinLimit` is 50, 100 or 250. A run reports what it is doing in words through `onProgress` (`say` in `collect.ts`). Every source is searched for every title of the target (the target title and all chosen titles); do not cap the titles searched. An internship target keeps internships only; keeping plainly entry-level full-time listings as well is the user's per-run choice (`entryLevelToo`, off by default), as the owner decided on 24 December 2026. Simplify's public GitHub lists of internships and new-graduate jobs (added 24 December 2026 at the owner's request; unlicensed, personal local use only, review before hosting) are downloaded whole and matched locally for internship and entry-level targets; descriptions are fetched from the employer's Greenhouse, Lever, Ashby or Workday feed where there is one, and other entries are kept as links only. The internship repository is named for its season (`SIMPLIFY_REPOS`) and must be updated each year. Simplify's site and extension are never automated. Indeed through Bright Data is not built: its search inputs are undocumented. The app itself must never read LinkedIn or Indeed directly. The catalogue (`listings/catalogue.ts`, table `catalogue_jobs`, routes `startCatalogue`, `getCatalogueProgress`, `stopCatalogue`) is an opt-in background run that reads every open job's name, place and date at each Workday company; a catalogued company (`indexedAt` set) is matched locally for any title and is not searched by title again. Requirements are read once per listing by `listings.extractRequirements` and aggregated on read (`listings/requirements.ts`).
- Find and apply (Sprint 5): the application kit (`apply/kit.ts`, table `application_kits`, one per listing, removed with it) gathers copy-ready details from the current resume's profile, the user's standing answers to factual form questions (`applicantDetails` in settings; never sent to the model), drafted answers to five fixed open questions (`KIT_QUESTIONS`), and the resume version to attach. `apply.draftAnswers` sends one listing and the profile without contact details; it must use only facts in the profile. The user opens the employer's form in their own browser and submits it themselves; the app fills in and submits nothing. `confirmApplied` logs the application through `logApplication` and links it to the kit; a deleted application frees the listing to be logged again. The parser view (`resume/parserView.ts`) and the investment plan (`variants/plan.ts`, settings key `investmentPlan`) use no model; the plan is settings only until the roadmap (Sprint 7).
- Know the gaps (Sprint 6): the analysis (`analysis/gaps.ts`, tasks in `analysis/tasks.ts`, routes `getGapAnalysis` and `runAnalysisStep`) compares the confirmed resume with the benchmark, which is the pattern report over every listing read (up to 40 requirements and 15 knockouts). Steps, one model call each, run in turn by the Gaps page: `match` (exact, near or missing per requirement; knockouts met, unmet or unknown, never guessed), `recruiter` and `hiring_manager` (advance or reject with reasons), `additions`. The resume text is sent with email and phone replaced (`withoutContact`); additions also send the profile without contact details and the plan. Code, not the model, decides: only fields switched on in the plan are kept, an addition must answer a real benchmark requirement, listing counts come from the pattern report, and `fitsBudget` comes from the plan's hours. The latest analysis is kept in settings under `gapAnalysis`; a changed resume makes it stale and the next run starts afresh. Lenses are labelled as models of a reader; no named ATS is emulated. A step between the readers and the additions, `consensus` (added at the owner's request on 24 December 2026), has the two readers confer and write one joint verdict from both readings and the resume; it needs both readings at the same setting, and readers who agreed cannot jointly decide the opposite. Another step, `rival` (added at the owner's request on 24 December 2026, outside the spec's stories), invents the typical applicant advanced at the chosen competition (`POOLS`) and compares the resume with them in five areas; the rival is labelled invented, carries no name or real employer, and may name only additions that were really proposed. The two readers take a `competition` setting (few: under 25 applicants; typical: 25 to 100; high: more than 100, reject by default; `BARS` in `analysis/tasks.ts`; the advance rates are working figures) that moves only the bar for advancing; it is sent with the run, kept on the analysis and on each reading. Knockouts are sorted by topic and answered from the saved applicant details on read (`analysis/knockouts.ts`, by rule, no model); the page lists only those a resume contradicts or could state, and sets the standard terms aside as fine print.
- Roadmap (Sprint 7): `variants/roadmap.ts` (task in `variants/tasks.ts`, routes `getRoadmap`, `runRoadmapStep`, `chooseVariant`, kept in settings under `roadmap`). Variants are built only from the additions of the current gap analysis that the plan's switches and hours allow; `variants.propose` combines them and writes each addition's resume line without being sent the resume. Code drops unknown ids, sets over the hours and repeated sets, and makes up the number by rule (`byRule`). The owner chose on 24 December 2026 to score each variant against every listing by rule, not by model (`scoreListings`; one fixed `PASS_MARK` of a half, a working figure, deliberately not tied to the Gaps dial; standard conditions such as a driving licence are left out and general traits count half, `isStandardCondition` and `isGeneralTrait` in `analysis/knockouts.ts`, which also keep both from driving the additions), and to have the recruiter and hiring manager read every variant (`read` step, the Sprint 6 reader tasks unchanged, planned lines placed in their resume sections by `variantResumeText`). A run estimated above `ROADMAP_CAP_USD` ($5) is refused. A changed resume, additions or plan makes the roadmap stale. `chooseVariant` lays the additions end to end from today (`layOut`); planned lines stay marked planned and the real resume is never altered.
- Finish the loop (Sprint 8): `completeMilestone` (RR-24) writes the user's own wording of a done milestone into a new resume version through `placeLines` and `createVersionFromText`, building on the version the last milestone made; the uploaded resume is never changed. `roadmapMarkdown` (RR-25) exports a variant or plan with every line marked done or planned; it is made locally. `resume/tailor.ts` (RR-45, routes `tailorResume`, `saveTailoredVersion`) may only reorder and re-emphasise; `unverifiedIn` lists by rule every number and name not in the original, and nothing is saved until the user saves it; Adzuna listings and short excerpts are refused. `listings/freshness.ts` (RR-13) flags old listings and finds the same job held twice by company, title and place; removal is always the user's click and a listing with a kit is never removed. The Gaps page compares the lenses side by side (RR-18, interface only). Added in review at the owner's request (24 December 2026, outside the spec's stories): the roadmap keeps a `pool` of additions; `previewVariant` and `listingMatches` score any combination and name the listings behind a score by rule at no cost; `saveCustomVariant` keeps the user's own combination (kept through a rebuild, `custom`); `proposeAlternatives` (`variants.alternatives`, one request) adds other ways to answer what one addition answers, filtered by code to the plan's fields and hours. The hours slider, order and filters on the Roadmap page are interface only and never exceed the plan's hours. A single listing can be put in focus (`scopeOf`, `getFocus`, `saveFocus` in `analysis/gaps.ts`, settings key `focusListing`): the benchmark, readers, additions and roadmap scores then come from that listing alone, the analysis records `focusListingId`, and a changed focus makes the analysis and roadmap stale.
- The tracker's outcome flow is a node tree following `docs/spec/reference/outcome-flow-reference.webp` (spec 4.7, RR-29, Sprint 3).
- Still open: app form (default: browser tab on localhost) and cost ceiling (default: estimate before long runs, $5 cap per roadmap run).

## Stack

- TypeScript throughout.
- React with Vite, served in a browser tab on localhost.
- Small local Node HTTP server.
- PGlite (embedded Postgres) through Drizzle.
- Claude API with structured outputs, schemas in Zod.
- The outcome tree is hand-drawn SVG (`apps/web/src/pages/OutcomeTree.tsx`), not a chart library: the spec wants a tree with selectable nodes, not a merged Sankey.

## Commands

- `npm start`: install on first run, build the interface, start the server, open the browser at http://localhost:4310.
- `npm test`: all tests (Vitest). `npm run typecheck`: all workspaces.
- `npm run dev:server` and `npm run dev:web`: server with reload, and Vite on its own port proxying `/api`.
- `npm run db:generate`: write a migration after changing `packages/storage/src/schema.ts`.
- Environment: `ANTHROPIC_API_KEY` (optional; overrides the key saved in the app; may live in a git-ignored `.env`), `FFR_MODEL`, `FFR_PORT`, `FFR_DATA_DIR` (default `./data`, not in git), `FFR_NO_OPEN=1` to skip opening the browser.

## Layout

- `packages/records`: the typed records modules exchange (Zod schemas). Imports only `zod`.
- `packages/core`: the core. Imports only `@ffr/records` and `zod`. Defines the ports that storage and shells implement. `model/` is the typed model-call layer; `resume/` is M2; `roles/` is M3; `tracker/` is M7 (resume versions, applications, stages, companies, outcomes, follow-ups); `listings/` is M1 and M5 (paste, saved file, batch import, source adapters, collection, requirement extraction, pattern report); `apply/` is the application kit (M7); `variants/` is M6 (the investment plan and the roadmap); `analysis/` is M5 (resume against the benchmark, reader lenses, additions).
- `packages/contract`: the typed API contract and client. Imports only `@ffr/records` and `zod`.
- `packages/storage`: the repository layer (Drizzle, PGlite, migrations). The only package that touches the database.
- `apps/server`: the local shell. Maps contract routes to the core; keeps the API key in `data/secrets.json`, uploaded resumes in `data/uploads`, and the copy of each resume sent in `data/uploads/<owner>/sent`. `anthropicProvider.ts` is the only file that calls the Claude API; `httpJson.ts` is the only file that calls listing sources. Tests never touch the network.
- `apps/web`: the React interface. Imports `@ffr/contract` only.
- Node runs the TypeScript directly, so use `.ts` in relative imports and erasable syntax only (no enums or parameter properties).
- `packages/core/src/architecture.test.ts` and the schema test in storage enforce the rules below.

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
- All calls go through `runModelTask` in `packages/core/src/model`. A task is a `ModelTask` object (name, versions, input and output schema, prompt); see `resume/extractProfileTask.ts`. Raise `promptVersion` or `schemaVersion` when either changes.
- Default model `claude-opus-5-6` (override with `FFR_MODEL`), requested with refusal fallbacks. Tests stub the provider; never call the real API from tests.
- When what leaves the machine changes, update `privacyNotice.ts` and raise `NOTICE_VERSION`.

## Modules

M1 Listing intake, M2 Resume review, M3 Role discovery, M4 Listing search, M5 Analysis, M6 Variants, M7 Apply and track.

## Sprint 0 (13 points)

- **RR-0** Spike: evaluate US listing sources. Written comparison of terms of use, coverage of entry-level and internship roles, and limits; a recommended set chosen.
- **RR-1** One command starts the app and opens it in the browser at a localhost address; data persists locally between runs.
- **RR-5** API key stored locally only; a notice lists what is sent to the model provider.
- **RR-48** Project skeleton: core package separate from server and interface; typed API contract; repository layer; owner identifier on every table.

Sprint 1 follows with RR-2, RR-3, RR-4, RR-6, RR-7 and RR-49 (resume upload, profile, target, title discovery, typed model-call layer).
