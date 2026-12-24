# RR-0 Spike: US listing sources

Date: 24 December 2026. Story: RR-0 (Sprint 0). Feeds: RR-10 (fetch listings).

## Summary

- **Chosen set for the first release, in priority order:** (1) pasted and imported listings, (2) employer ATS feeds from Greenhouse, Lever and Ashby, (3) USAJOBS, (4) Himalayas and Jobicy, (5) Adzuna for discovery only.
- **Held back:** SmartRecruiters, Workable, Recruitee (usable, lower priority or one open question each).
- **Ruled out:** LinkedIn, Indeed, Glassdoor, Handshake, ZipRecruiter, Google Jobs scraping, JSearch-style resellers, Workday's undocumented endpoints, and the SimplifyJobs lists as a data source.
- **Not available today:** The Muse API (endpoint returns 404), CareerOneStop (closed to new registrations), Findwork (docs behind login), Jooble (key by application, terms not published).
- **Main finding:** no single permitted source gives broad US entry-level coverage with full description text. ATS feeds give the best data but only per employer. Cross-employer search with full text exists only for remote roles (Himalayas, Jobicy) and federal roles (USAJOBS). Adzuna covers on-site and hybrid roles across employers but returns a snippet, and its terms require a licence to use full descriptions.

## How this was checked

Terms and docs were read from the provider's own pages on 24 December 2026. Keyless endpoints were called once or twice each with a plain GET and no key. No account was created. Anything not confirmed from a primary source is marked **unverified**. The live-test column below says which endpoints were actually called.

## Comparison table

"Level" means a field for seniority or experience. "Type" means employment type (full-time, part-time, internship). "Arr." means a remote / hybrid / on-site field.

### Employer ATS feeds (one employer per request)

| Source | Access | Level | Type | Arr. | Full description | Stated limits | Live-tested |
|---|---|---|---|---|---|---|---|
| Greenhouse Job Board API | Keyless GET, JSON | No | No | No (free-text location only) | Yes (`content=true`) | "Requests may be rate limited"; no number | Yes |
| Lever Postings API | Keyless GET, JSON | No (see note) | Yes (`commitment`, employer-defined) | Yes (`workplaceType`) | Yes (HTML and plain) | None stated for GET; robots.txt `Crawl-delay: 1` | Yes |
| Ashby job posting API | Keyless GET, JSON | No | Yes (`employmentType`, includes `Intern`) | Yes (`workplaceType`) | Yes (HTML and plain) | None stated | Yes |
| SmartRecruiters Posting API | Keyless GET worked in test | Yes (`experienceLevel`) | Yes (`typeOfEmployment`) | Yes (`location.remote`, `hybrid`) | Yes, but needs one extra call per posting | 10 requests/s, 8 concurrent | Yes |
| Workable public endpoint | Keyless GET, JSON | Yes (`experience`, often empty) | Yes (`employment_type`) | Yes (`workplace_type`, `telecommuting`) | Yes (`details=true`) | None stated for the public endpoint | Yes |
| Recruitee Careers Site API | Keyless GET, JSON | Yes (`experience_code`) | Yes (`employment_type_code`) | Yes (`remote`, `hybrid`, `on_site`) | Yes (`description`, `requirements`) | None found | Yes |
| Workday (`/wday/cxs/...`) | Undocumented POST | n/a | n/a | n/a | n/a | n/a | No |

### Aggregators and government

| Source | Access | Level | Type | Arr. | Full description | Stated limits | Live-tested |
|---|---|---|---|---|---|---|---|
| USAJOBS Search API | Free key by application; key and email sent in headers | Partly (`HiringPath=student;graduates`, pay grade) | Yes (`PositionScheduleTypeCode`) | Query filter only (`RemoteIndicator`) | Yes (summary, duties, requirements, qualifications fields) | 500 rows/page, 10,000 rows/query | No (key needed) |
| Adzuna API | Free `app_id` + `app_key` on registration | No field found (unverified) | Partly (`full_time`, `permanent`; `contract_time` in results) | No | **No, snippet only** | Shown in account only (unverified) | No (key needed) |
| Himalayas Remote Jobs API | Keyless; free key raises limits | Yes (`seniority`, includes `Entry-level`) | Yes (`employment_type`, includes `Intern`) | Remote only | Yes | With key: 60/min, 10,000/day. Without: "lower limits", no number | Yes |
| Jobicy Jobs API | Keyless | Yes (`level`: `entry-level`, `junior`) | Yes (`type`: `internship`, `part-time`) | Remote only | Yes | 30 requests/s per IP; advised at most one pass per hour | Yes |
| Remotive public API | Keyless | No | Yes (`job_type`) | Remote only | Yes | Advised max 4 fetches/day; over 2/min blocked; 24 h delay | Yes |
| Remote OK API | Keyless | No | No | Remote only | Yes | None stated | Yes |
| Arbeitnow API | Keyless | No | Yes (`job_types`) | `remote` flag | Yes | Response header `X-RateLimit-Limit: 50` (window not stated) | Yes |
| The Muse API | Endpoint returns 404 | n/a | n/a | n/a | n/a | n/a | Yes (failed) |
| Jooble API | Key by request form | Unverified | Unverified | Unverified | Unverified | Unverified | No |
| CareerOneStop API | **Closed to new registrations** | n/a | n/a | n/a | n/a | n/a | No |
| Findwork API | Docs behind login | Unverified | Unverified | Unverified | Unverified | Unverified | No |
| JSearch (OpenWeb Ninja / RapidAPI) | Paid key | n/a | n/a | n/a | n/a | Pricing unverified | No |

## Notes by source

### Employer ATS feeds

The limitation shared by all of them: **there is no cross-employer search**. Each request needs that employer's board token or slug (for example `stripe`, `palantir`, `ramp`), and returns that employer's whole board. Filtering by title, level and location happens on our side. See "Building the company list" below.

None of the vendors publishes terms written for third parties who read these feeds. Each describes the feed as a way for the employer to build its own careers site. None of the pages read prohibits reading the feed. This is a gap, not a permission, and is listed under risks.

**Greenhouse.** `GET https://boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true`. The docs say "Requests may be rate limited for security and traffic reasons" and that only the application POST "requires Basic Auth" ([docs](https://docs.greenhouse.io/job-board.html)). `robots.txt` on the API host disallows only `/embed/` ([robots](https://boards-api.greenhouse.io/robots.txt)). Tested on the `stripe` board: 724 jobs in one unpaginated 5.7 MB response. Fields: `title`, `location.name` (free text), `departments`, `offices`, `first_published`, `updated_at`, `absolute_url`, `content` (HTML with escaped entities). There is no level, employment-type or remote field, so internships and entry-level roles must be detected from the title and description.

**Lever.** `GET https://api.lever.co/v0/postings/{site}?mode=json`, with `skip` and `limit`. The README says "This API is designed to help you create a job site" and "all job postings in the `published` state are publicly viewable. These jobs may be scraped by third parties." ([README](https://github.com/lever/postings-api)). The only stated rate limit is for application POSTs (2 per second). `robots.txt` asks for `Crawl-delay: 1` ([robots](https://api.lever.co/robots.txt)). Tested on `palantir`: 315 postings, 246 with `country: "US"`. Fields: `categories.commitment` (values seen: Full-time, Fixed-Term, Internship), `categories.location`, `workplaceType` (on-site, remote, hybrid, unspecified), `country`, `createdAt`, `descriptionPlain`, `hostedUrl`, `applyUrl`. The README lists a `level` filter, but no level field appeared in the test response. `commitment` values are set by each employer, so matching must be tolerant.

**Ashby.** `GET https://api.ashbyhq.com/posting-api/job-board/{name}?includeCompensation=true`. The docs say "If you host your own careers page, you can use this data to populate it" and state no limits or terms ([docs](https://developers.ashbyhq.com/docs/public-job-posting-api)). Tested on `ramp`: 178 jobs, 8 internships. Fields: `employmentType` (FullTime, PartTime, Intern, Contract, Temporary), `workplaceType`, `isRemote`, structured `address`, `publishedAt`, `descriptionPlain`, `jobUrl`, `applyUrl`, optional compensation. The best-structured of the three for our filters.

**SmartRecruiters.** `GET https://api.smartrecruiters.com/v1/companies/{id}/postings` with `q`, `country`, `limit`, `offset` ([endpoints](https://developers.smartrecruiters.com/docs/endpoints)). Tested on `BoschGroup` with `country=us`: 266 postings, no key. The list has `experienceLevel`, `typeOfEmployment`, structured location with `remote` and `hybrid`, and `releasedDate`. The description (`jobAd.sections`) and `applyUrl` come only from a second call per posting. Documented limits are 10 requests/s and 8 concurrent ([rate limiting](https://developers.smartrecruiters.com/docs/rate-limiting)). Two things make this a hold: the docs say the Posting API "supports both API Key and OAuth 2.0" and do not say anonymous access is intended ([posting API](https://developers.smartrecruiters.com/docs/posting-api)), and the API host's `robots.txt` is `Disallow: /` for all agents except LinkedInBot ([robots](https://api.smartrecruiters.com/robots.txt)). Whether a documented API call counts as crawling under that file is **unverified**; ask SmartRecruiters before using it.

**Workable.** Documented public endpoint `GET https://www.workable.com/api/accounts/{subdomain}?details=true` ([docs](https://workable.readme.io/reference/jobs-1)). Tested on `huggingface`: 7 jobs. Fields: `employment_type`, `experience`, `education`, `workplace_type`, `telecommuting`, country/city/state, `published_on`, `description`, `url`, `application_url`. Published rate limits cover token access only ([rate limits](https://workable.readme.io/reference/rate-limits)); the limit for the public endpoint is **unverified**. Smaller employers; fine as a later adapter.

**Recruitee.** `GET https://{company}.recruitee.com/api/offers/`, documented with no authentication ([docs](https://docs.recruitee.com/reference/offers)). Tested on `bunq`: 20 offers with `experience_code`, `employment_type_code`, `remote` / `hybrid` / `on_site`, `description`, `requirements`, `careers_url`, `careers_apply_url`. Rate limits and terms not found (**unverified**). Its customer base looks mostly European (my impression, **unverified**), so low value for a US product.

**Workday.** The `cxs` endpoints behind `*.myworkdayjobs.com` are undocumented. Workday's site terms prohibit using "data mining, robots or similar data gathering or extraction methods designed to scrape" and developing "applications that interact with our Sites without our prior written consent", and say Workday APIs need "a separate agreement" ([site terms](https://www.workday.com/en-us/legal/site-terms.html)). Whether those terms cover employer-hosted career sites is **unverified**, but an undocumented endpoint with those terms does not fit the product rule. Rule out for collection. This matters: in the SimplifyJobs internship data, Workday links are the largest single group (1,632 of 5,145 active listings), so many large-employer internships are reachable only by the user pasting the listing.

### Aggregators and government

**USAJOBS.** The cleanest terms of any source. "Public Data may be copied, stored, reformatted, adapted, analyzed, published, redistributed, and used for lawful commercial or noncommercial purposes. Prior OPM approval is not required." OPM "encourages" naming USAJOBS as the source, linking to the official announcement and showing the retrieval date; you may not imply government endorsement ([terms](https://developer.usajobs.gov/guides/terms-of-service)). A key is required and is requested by application; requests carry `Authorization-Key` and a `User-Agent` set to the registered email ([authentication](https://developer.usajobs.gov/guides/authentication)). Limits: "Maximum of 10,000 rows per query", "Maximum of 500 rows per page" ([rate limiting](https://developer.usajobs.gov/guides/rate-limiting)). Filters include `Keyword`, `PositionTitle`, `HiringPath` (`student`, `graduates`), `PayGradeLow/High`, `PositionScheduleTypeCode`, `RemoteIndicator`, `DatePosted`; results carry `QualificationSummary`, `JobSummary`, `MajorDuties`, `Requirements`, `Education`, `PositionURI`, `ApplyURI`, start and close dates ([search reference](https://developer.usajobs.gov/api-reference/get-api-search)). Coverage is federal jobs only, but the student and recent-graduate paths are exactly our audience. How long key approval takes is **unverified**.

**Adzuna.** The only candidate that offers cross-employer title search over US on-site and hybrid roles. Terms ([terms of service](https://developer.adzuna.com/docs/terms_of_service)):
- Permitted without a licence: "Personal job search", publishing Adzuna listings, and personal or academic research.
- "The free tier is intended for evaluating the API." Limits "are shown in your account" (numbers **unverified**).
- "You need a commercial licence if you show listings behind a login or paywall, use full job descriptions, publish figures derived from our listings ... or use our data for commercial analysis".
- Each displayed advert must be labelled "Adzuna", linked to Adzuna; "Listings you show as live must be refreshed regularly, and closed jobs removed."
- On termination, data acquired from Adzuna must be removed.

The search docs say "we currently only provide a snipped of the job description in the response" ([search docs](https://developer.adzuna.com/docs/search)). So Adzuna can find listings and link out, but cannot feed requirement mining. The parameters `part_time`, `contract` and `max_days_old` are listed only in the interactive docs, which I did not open (**unverified**). Upstream provenance of Adzuna's own listings is **unverified**.

**Himalayas.** Remote jobs only. `GET https://himalayas.app/jobs/api/search` with `q`, `country`, `seniority`, `employment_type` ([API docs](https://himalayas.app/api)). Terms clause 113: "You may use the API in personal and commercial integrations ... You do not need to ask us first", on conditions: every Apply action "must use the applicationLink supplied by the API"; identify Himalayas as the source with a visible link; do not pass jobs on to third parties; "Cache job data where you can, stay within your request limits, and remove jobs once they expire" ([terms](https://himalayas.app/terms)). Tested: `country=US&seniority=Entry-level` reported 4,689 jobs; adding `employment_type=Intern` reported 780; 20 per page; full HTML description, `pubDate`, `expiryDate`, `locationRestrictions`.

**Jobicy.** Remote jobs only. Not on the original candidate list; found during testing. `GET https://jobicy.com/api/jobs` with `geo=usa`, `level`, `type`, `industry`, cursor paging ([docs](https://jobicy.com/jobs-rss-feed)). The docs allow commercial use and storing and processing the data, provided Jobicy is credited and listings are not presented as your own; 30 requests/s per IP; advised no more than one pass per hour; the feed covers a seven-day window with a three-hour delay. The free feed's `url` is the Jobicy page, not the employer's. Tested: `geo=usa&level=entry-level,junior` returned internships and junior roles with full descriptions. Level labels are noisy (one "Legal Intern" was tagged Senior in an unfiltered call).

**Remotive.** Remote only. Terms in the API response and README: link back and name Remotive as the source; do not submit the jobs to third-party sites; "Displaying our jobs in order to collect signups/email addresses to show a listing constitutes a breach"; fetch at most about four times a day; more than two requests per minute is blocked; jobs are delayed 24 hours ([README](https://github.com/remotive-com/remote-jobs-api)). Tested: the public feed returned only 12 jobs, none an internship. Too thin to be worth an adapter.

**Remote OK.** Remote only. Terms in the response: link back to the Remote OK URL with a followed link and name Remote OK as the source, or access is suspended ([API](https://remoteok.com/api)). Tested: 100 jobs, no level or type field, mostly experienced roles. Skip.

**Arbeitnow.** Free, keyless, sourced from ATS feeds, but its own page describes it as "the latest jobs in Europe" ([blog](https://www.arbeitnow.com/blog/job-board-api)). Tested: first page of 300 was London, Paris, Berlin and similar. Commercial use needs a paid arrangement. Not useful for the US.

**The Muse.** `https://www.themuse.com/api/public/jobs` returned 404 in two tests, and `themuse.com/developers/api/v2` redirects to the About page. No official retirement notice found, so "retired" is **unverified**; treat as unavailable. It had a level filter that included Internship and Entry Level, so recheck before Sprint 2.

**Jooble.** A key is issued through a request form that asks for a website; the page describes the API as for "webmasters of an internet portal or search engine" ([API page](https://jooble.org/api/about)). API terms, limits and response fields are not published (**unverified**). Jooble's site terms prohibit bots on the site itself ([terms](https://jooble.org/info/terms)). Upstream provenance **unverified**. Skip.

**CareerOneStop.** "Currently, we are not accepting new API registrations." ([Web API page](https://www.careeronestop.org/Developers/WebAPI/web-api.aspx)). Unavailable. Recheck later: it is US Department of Labor open data and would fit well.

**Findwork.** The developer page redirects to a login ([page](https://findwork.dev/developers/)). Everything about it is **unverified**. Skip.

**JSearch and similar resellers.** The vendor describes JSearch as "Real-Time Job Postings and Salary Data from LinkedIn, Indeed, Glassdoor, ZipRecruiter, and All Public Job Sites via Google for Jobs" ([vendor page](https://www.openwebninja.com/api/jsearch)). The data is taken from sites that prohibit collection (see below). Using it would break the product rule at one remove. Rule out.

### Ruled out

| Source | Why | Evidence |
|---|---|---|
| LinkedIn | Terms and robots.txt prohibit automated access | robots.txt: "The use of robots or other automated means to access LinkedIn without the express permission of LinkedIn is strictly prohibited" ([robots](https://www.linkedin.com/robots.txt)); User Agreement bars software "to scrape or copy the Services" ([agreement](https://www.linkedin.com/legal/user-agreement)) |
| Indeed | Terms prohibit automated access; no job-search API on offer | Terms bar "any automated system (bots, scrapers, spiders, AI or Agentic AI) to access, data-mine, or submit content to the Site ... without Indeed's express written permission" ([terms](https://www.indeed.com/legal)). Indeed's current developer docs cover employer-side APIs only ([docs](https://docs.indeed.com/support/faq)). The old Publisher job-search API being closed is reported only by third parties: **unverified** |
| Glassdoor | Terms prohibit scraping (current text **unverified**: the terms page returned 403 to my requests) | The 2020 terms barred scraping "without our express written permission" (search result only, [archived terms](https://www.glassdoor.com/about/terms-2020-04-06.htm)). No public jobs API found (**unverified**) |
| Handshake | Terms prohibit bulk collection; listings sit behind an account | Terms do "not permit third parties to bulk collect student data, employer data, job descriptions" and bar "crawling, scraping, or caching" ([terms](https://joinhandshake.com/tos/)) |
| ZipRecruiter | Terms prohibit scraping (**unverified**: the terms page returned 403; known only from secondary sources) | [terms page](https://www.ziprecruiter.com/terms). No public search API found (**unverified**) |
| Google Jobs scraping | Google's terms and robots.txt | Terms bar "using automated means to access content from any of our services in violation of the machine-readable instructions" ([terms](https://policies.google.com/terms)); robots.txt has `Disallow: /search` ([robots](https://www.google.com/robots.txt)) |

A listing from any of these can still enter the app when the user pastes its text. That is the user's own copy, not collection by us.

### Community lists on GitHub (SimplifyJobs)

`SimplifyJobs/Summer2027-Internships` and `SimplifyJobs/New-Grad-Positions` are updated daily and are the best single index of US tech internships and new-grad roles. The internship repo keeps a machine-readable `listings.json` (tested: 18,467 entries, 5,145 active) with company, title, locations, dates and the employer's ATS URL.

**Licence:** the GitHub API reports `license: null` for both repos and neither has a LICENSE file ([internships](https://github.com/SimplifyJobs/Summer2027-Internships), [new grad](https://github.com/SimplifyJobs/New-Grad-Positions)). Without a licence, default copyright applies: we have no grant to copy, bundle or redistribute the list. The README invites people to "share any other cool projects you make using the repo", which is friendly but is not a licence.

**Position:** do not ship or automatically ingest the list. Two uses are consistent with the rule: (a) the user pastes a link they found there, and the app fetches that one job from the employer's ATS feed; (b) we ask Simplify for written permission to read `listings.json`, which would give a ready company list and internship index. Coverage is tech roles only (software, data, product, quant, hardware) per the [contributing guide](https://github.com/SimplifyJobs/Summer2027-Internships/blob/dev/CONTRIBUTING.md).

## Building the company list for ATS feeds

Options, in the order I would use them:

1. **User adds a company.** The user pastes a careers-page or job URL; the app recognises the host (`boards.greenhouse.io/{token}`, `jobs.lever.co/{site}`, `jobs.ashbyhq.com/{name}`) and stores the token. No terms issue.
2. **Hand-curated seed list** shipped with the app: a few hundred US employers known to hire interns and new graduates, each token confirmed by one successful call. Slow to build but clean.
3. **Tokens learned from other sources.** Himalayas and Jobicy results name the hiring company; the app can test whether that name resolves to a board. Hit rate **unverified**.
4. **Simplify's `listings.json`**, only with permission (see above).

Guessing tokens in bulk or harvesting them from search engines is not recommended.

## Recommendation

Chosen set for the first release, in priority order.

1. **Pasted and imported listings.** Always permitted, covers every site including the ones ruled out, and needs no network access. This is the fallback that keeps the product useful where feeds cannot reach (Workday employers, Handshake, LinkedIn).
2. **Greenhouse, Lever and Ashby feeds.** Full description text, direct apply links, posted dates, no key, and the employer is the publisher. This is the main input for requirement mining. Entry-level coverage: Ashby and Lever expose internship as an employment type; Greenhouse needs title and description matching. Coverage skews to technology companies and startups and depends on the company list.
3. **USAJOBS.** Explicit open licence that allows storage and commercial use, full text, and filters for students and recent graduates. Adds federal internships and entry-level roles across all occupations, which balances the tech skew of item 2. Needs a free key that the user requests.
4. **Himalayas, then Jobicy.** The only keyless cross-employer search with full text and real level and type filters. Remote roles only. Both require attribution; Himalayas also requires that Apply uses its link.
5. **Adzuna, discovery only.** Adds on-site and hybrid roles across employers by title and location. Show title, company, location and the Adzuna link with attribution; do not use its text for requirement mining. If a result's employer resolves to an ATS feed we support, fetch the full text from that feed instead. Needs a free key the user registers. This is the weakest fit of the five and can slip to a later sprint without blocking RR-10.

Later, if needed: Workable and Recruitee adapters (small effort, same shape as item 2); SmartRecruiters once the robots.txt question is answered.

### What RR-10 should build first

1. **A source-adapter interface in the core** that returns one normalised listing record: source id, source name, source listing id, listing URL, apply URL, fetch date, title, company, location text plus parsed country / state / city, arrangement, employment type, level, description (plain text), posted date, and the attribution the source requires. Arrangement, type and level each allow "unknown".
2. **The Greenhouse, Lever and Ashby adapters**, driven by a small seed list plus "add a company by URL". Fetch each board at most once a day, one request per second per host, and cache the response.
3. **A rule-based classifier** for level and employment type from title and description (for example "intern", "co-op", "new grad", "entry level", "0-2 years"), because Greenhouse has neither field and the others are inconsistent. No model call is needed for this.
4. **US filter and de-duplication** by employer and title, since the same job can arrive from an ATS feed and an aggregator. Prefer the ATS copy.
5. **Then USAJOBS and Himalayas adapters.** USAJOBS uses a key stored the same way as the model key in RR-5. Per-source settings hold the attribution text and whether full text may be used for analysis (false for Adzuna).

### Hosted or commercial version: where terms change

- **Adzuna:** showing listings behind a login or paywall needs a commercial licence ([terms](https://developer.adzuna.com/docs/terms_of_service)). A hosted app with accounts would trigger this.
- **Himalayas, Jobicy:** commercial use allowed on the same attribution and link conditions.
- **Remotive:** gating listings behind sign-up is a stated breach. Not in the set anyway.
- **USAJOBS:** no change; commercial use is allowed.
- **ATS feeds:** no published terms either way. One user reading a few boards a day from their own machine is close to ordinary browsing. A hosted service polling thousands of boards is a different scale and should get written confirmation from each vendor first.

## Risks and open questions

- **No explicit third-party terms for ATS feeds.** The docs address employers. Nothing read prohibits our use, but nothing grants it. Mitigation: low request rates, an honest User-Agent, a per-source off switch, and asking the vendors before any hosted release.
- **Company list quality decides coverage.** Without a good seed list the ATS adapters return little. Decide whether to ask Simplify for permission.
- **Non-tech and on-site entry-level roles are thin.** Retail, healthcare, trades and most large-employer internships (Workday, iCIMS, Oracle) are reachable only through Adzuna snippets or pasted text. Requirement mining for those titles will rely on what the user pastes.
- **Level detection is heuristic** for Greenhouse and noisy elsewhere. Expect misses; show the user why a listing was classed as entry-level.
- **Keys add setup friction.** USAJOBS and Adzuna each need the user to register. The app should work with no keys at all.
- **Free tiers can change.** The Muse and CareerOneStop both became unavailable; Adzuna's free tier is described as for evaluation. Each adapter must fail without breaking a search.
- **Open questions for the product owner:** (1) Is Adzuna worth including given snippet-only data and the attribution label? (2) Should we write to Simplify, SmartRecruiters and the three ATS vendors for permission now? (3) Is a remote-heavy result set from Himalayas and Jobicy acceptable for a first release?

## Unverified items

- Adzuna: free-tier rate limits; `part_time`, `contract`, `max_days_old` parameters; absence of a level field; where Adzuna's own listings come from.
- USAJOBS: key approval time. API not live-tested.
- Himalayas: the numeric rate limit without a key.
- SmartRecruiters: whether anonymous use of the Posting API is intended, given its robots.txt; the full list of `experienceLevel` values.
- Workable and Recruitee: rate limits for the public endpoints; Recruitee's share of US employers.
- Workday: whether Workday's site terms apply to employer career sites; the `cxs` endpoints were not tested.
- The Muse: whether the API is permanently retired.
- Jooble, Findwork: API terms, limits, fields and data provenance.
- JSearch: pricing and free-tier limits.
- Indeed: status and closure date of the Publisher job-search API.
- Glassdoor and ZipRecruiter: current wording of their terms (pages returned 403) and absence of a public jobs API.
- Greenhouse, Lever, Ashby: no website or API terms addressing third-party readers were found; absence is not confirmed.
- Hit rate of resolving aggregator company names to ATS board tokens.

## Sources

ATS vendors
- Greenhouse Job Board API: https://docs.greenhouse.io/job-board.html ; https://boards-api.greenhouse.io/robots.txt
- Lever Postings API: https://github.com/lever/postings-api ; https://api.lever.co/robots.txt
- Ashby job posting API: https://developers.ashbyhq.com/docs/public-job-posting-api
- SmartRecruiters: https://developers.smartrecruiters.com/docs/posting-api ; https://developers.smartrecruiters.com/docs/endpoints ; https://developers.smartrecruiters.com/docs/rate-limiting ; https://api.smartrecruiters.com/robots.txt
- Workable: https://workable.readme.io/reference/jobs-1 ; https://workable.readme.io/reference/rate-limits
- Recruitee: https://docs.recruitee.com/reference/intro-to-careers-site-api ; https://docs.recruitee.com/reference/offers
- Workday site terms: https://www.workday.com/en-us/legal/site-terms.html

Aggregators and government
- USAJOBS: https://developer.usajobs.gov/guides/terms-of-service ; https://developer.usajobs.gov/guides/rate-limiting ; https://developer.usajobs.gov/guides/authentication ; https://developer.usajobs.gov/api-reference/get-api-search
- Adzuna: https://developer.adzuna.com/docs/terms_of_service ; https://developer.adzuna.com/docs/search ; https://developer.adzuna.com/overview
- Himalayas: https://himalayas.app/api ; https://himalayas.app/terms
- Jobicy: https://jobicy.com/jobs-rss-feed
- Remotive: https://github.com/remotive-com/remote-jobs-api ; https://remotive.com/api/remote-jobs
- Remote OK: https://remoteok.com/api
- Arbeitnow: https://www.arbeitnow.com/blog/job-board-api ; https://www.arbeitnow.com/api/job-board-api
- The Muse (now 404 / redirect): https://www.themuse.com/api/public/jobs ; https://www.themuse.com/developers/api/v2
- Jooble: https://jooble.org/api/about ; https://jooble.org/info/terms
- CareerOneStop: https://www.careeronestop.org/Developers/WebAPI/web-api.aspx
- Findwork: https://findwork.dev/developers/
- JSearch: https://www.openwebninja.com/api/jsearch

Ruled-out sites
- LinkedIn: https://www.linkedin.com/robots.txt ; https://www.linkedin.com/legal/user-agreement
- Indeed: https://www.indeed.com/legal ; https://docs.indeed.com/support/faq
- Glassdoor: https://www.glassdoor.com/about/terms.htm (403) ; https://www.glassdoor.com/about/terms-2020-04-06.htm
- Handshake: https://joinhandshake.com/tos/
- ZipRecruiter: https://www.ziprecruiter.com/terms (403)
- Google: https://policies.google.com/terms ; https://www.google.com/robots.txt

Community lists
- https://github.com/SimplifyJobs/Summer2027-Internships (and `CONTRIBUTING.md`, `.github/scripts/listings.json`)
- https://github.com/SimplifyJobs/New-Grad-Positions

Boards used for live tests (one or two GETs each, no key): Greenhouse `stripe`; Lever `palantir`; Ashby `ramp`; SmartRecruiters `BoschGroup`; Workable `huggingface`; Recruitee `bunq`; Himalayas browse and search; Jobicy; Remotive; Remote OK; Arbeitnow; The Muse (404).
