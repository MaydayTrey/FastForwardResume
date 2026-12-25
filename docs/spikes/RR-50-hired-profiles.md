# RR-50 spike: evidence from people recently hired

25 December 2026. Desk research only: Bright Data's documentation and pricing pages, and public reporting on the case law. No account was changed, no paid request was made, and nothing below has been proven with a real query. Items marked "not verified" need one.

## The idea

For the user's target role, find people recently hired into that job, and work out what they typically had on the day they were hired. Use that in place of, or beside, the invented "typical applicant" on the Gaps page.

Two rules set by the owner:

- Everything personal is discarded. Only counts across the group are kept.
- A profile is cut off at the date the person started the job. Anything they gained afterwards is not evidence of what got them hired.

## Recommendation

**Build it (RR-51), on one condition: the owner's Bright Data account must be given access to Business Search.** That is a different Bright Data product from the one the app uses for postings, it is in beta, and it asks for a business email. One real query settles access, how complete the dates are, and the price.

If access is refused, fall back to Bright Data's Filter Dataset API, which is self-serve with no minimum, after checking which fields it can filter. If neither works, drop RR-51 and keep the invented applicant.

## Findings

### 1. The product the app uses today cannot do this

The LinkedIn profile scraper (Web Scraper API) finds profiles only by profile link or by first and last name. It has no search by company, title or start date.

Its records are also no longer useful for work history. Bright Data's documentation says that since 13 November 2025 LinkedIn has restricted public access to position, experience and education, that fill rates fell from 50 to 64 percent to about 2 percent, and marks all three fields "usually empty".

Source: https://docs.brightdata.com/products/scrapers/linkedin/send-first-request.md

### 2. Business Search does what is needed, in one request

`POST https://api.brightdata.com/search/people` searches an index of LinkedIn profiles that Bright Data refreshes monthly.

| Need | What the documentation offers |
|---|---|
| People in a role at a company | Filters on `current_title` and `current_company_name` (or company id or domain) |
| Recently hired | A range on `current_start_date`, or on `current_tenure_months` |
| Cut-off at the hire date | Each position has `positions_start_date` and `positions_end_date`; education has start and end years |
| What they had | Past titles and companies, education (school, degree, level, field), skills, certification names, languages |

Sources: https://docs.brightdata.com/products/business-search/people-search.md, https://docs.brightdata.com/products/business-search/select-fields.md, https://docs.brightdata.com/api-reference/business-search/search-people

Limits that shape the design:

- **Skills and certifications carry no dates.** They cannot be cut off at the hire date. They can only be reported as "listed now", and must be labelled so.
- **Courses, projects, volunteer work and honours are not in this product.**
- **The index is monthly**, so the newest hires lag, and a profile is only as current as its owner keeps it.
- **At most 1,000 results a search**, 100 a page. The match count is a lower bound.
- **Not verified:** how well the dated fields are filled, given the restriction in finding 1. The documentation gives no figures.

### 3. Cost is negligible

| Route | List price | 30 profiles |
|---|---|---|
| Business Search | $2 per 1,000 searches; a search is a block of up to 100 results | under one cent |
| Filter Dataset API | $2.50 per 1,000 records | about 8 cents |
| Marketplace purchase | up to $0.0025 a record, $250 minimum | not suitable |

A search that matches nothing is still billed, and a partial block counts as a whole one. Source: https://docs.brightdata.com/products/business-search/pricing.md

Even so, the app's existing rule holds: a cap per run, answers reused, and no call added without the owner's say.

### 4. Access is the real risk

- Business Search is in beta: "sign up with a business email to gain early access". An account not on the allowlist gets a 403.
- Whether the owner's present key works there is not verified.
- The research found a suggestion that Bright Data does not approve personal or side projects for some products. This was not confirmed in the English text.

### 5. Terms and privacy

- **Bright Data** collects public data only, with no login, and its policy forbids using personal data against privacy law. Standard profiles carry no email or phone number.
- **LinkedIn's User Agreement** forbids members to scrape. The app never touches LinkedIn; it buys from Bright Data, as it does for postings. LinkedIn does pursue scrapers: Proxycurl closed in July 2025 after LinkedIn's suit. No case was found against a buyer of such data.
- **Courts** have so far sided with Bright Data on logged-off collection of public data (Meta v. Bright Data, January 2024; X v. Bright Data, May 2024, with later amended claims whose status is not verified).
- **US privacy law.** California's law applies to businesses above set thresholds and excludes information a person made public. One person's local use appears to fall outside it. This is a reading, not legal advice, and other states were not researched.
- **A hosted version changes all of this** and would need a fresh review. This would be a fourth personal-local-use exception, after Workday, LinkedIn postings and the Simplify lists.

### 6. Alternatives

| Source | Company and title search | Self-serve | Rough price |
|---|---|---|---|
| People Data Labs | Yes; start-date search not verified | Yes, 100 free records a month | about $0.28 a record |
| Coresignal | Not confirmed | Yes, trial | about $0.39 a record |
| LinkedIn's own API | No self-serve member search | Approval needed | n/a |
| Proxycurl | Closed July 2025 | n/a | n/a |

People Data Labs is the fallback worth a second look: its data is licensed, which would also suit a hosted version.

## How RR-51 would work

1. For the target role, one search per run: the target title and chosen titles, at the companies in the user's listings (or one company, when a single listing is in focus), started in the last 12 to 18 months. Capped, and reused for a month, since the index is monthly.
2. Each record is reduced in memory, at once, to facts about the person on their start date:
   - positions held before that date (title family, how many, total months, whether any were internships);
   - education finished, or under way, by that date (level and field);
   - skills and certifications, flagged as undated.
3. Only the tallies are stored: "of 34 people hired, 71 percent had a prior internship; median 2 earlier roles; 62 percent list SQL". No name, link, photo, employer history of one person, or raw record is written to disk, the cache or a log.
4. A group smaller than a set size (10, a working figure) is not shown, so no one can be picked out.
5. The Gaps page shows the tallies as "people hired into this role", with the sample size, beside the invented applicant. Nothing identifying is sent to the model; if the model is used at all it receives the tallies.
6. The privacy notice gains a line and its version is raised.

## What this does not give

- **Not their resume.** A profile shows what someone had, not how they worded it or what they sent.
- **Survivors only.** It shows people who were hired, not the many with the same background who were not, so it cannot say what made the difference.
- **Self-reported and uneven.** People leave things off profiles, and add skills later.

## Before building

One real query by the owner, to answer:

1. Does the key reach Business Search, or is early access needed?
2. For a known company and title, how many records come back, and how many have dated positions?
3. What was actually charged?

## Addendum, 25 December 2026: what a real probe found

The owner pointed out that Bright Data sells a filter over its LinkedIn
profiles dataset (dataset `gd_l1viktl72bvl7bjuj0`, the Filter API), which
needs no separate access. This replaces Business Search in the
recommendation above. The whole dataset is priced at $175,218 and is never
bought; only a filtered, capped request is sent.

**Guard.** The owner's fear was an accidental huge request. Every request is
capped at 25 records, sent both in the address and in the body, and
`httpJson.ts` refuses, before sending, any dataset request without that cap
or with fewer than two conditions. A snapshot reported as larger than the
cap is not downloaded.

**The probe.** One request (US, one named employer), 25 records, reduced to
counts and discarded. The owner's account showed no charge; the listed rate
is $2.50 per 1,000 records, so 25 would be about 6 cents. Three earlier
filters matched nothing and were free.

- 42 fields. There is no skills field.
- `position` (the headline title) was empty in all 25, so a title cannot be
  matched there. Titles live in `experience[].title` (in 38 of 77 entries;
  some companies group several roles under `positions`).
- `experience` was filled in 16 of 25. Only 8 of 77 entries carried a
  `start_date` ("Mon YYYY"); `end_date` is a month or "Present".
- `education` was filled in 21 of 25, with `start_year` and `end_year`.
- Certifications (6 of 25), projects (4), volunteering (4), awards (6),
  courses (1) and languages (6) carry no dates.

**What follows for RR-51.**

- The cut-off uses the start date where there is one and otherwise the
  order the profile lists jobs in (newest first): everything listed after
  the target job is earlier.
- Undated sections cannot be cut off, so they are reported separately as
  "listed today, possibly gained after starting" and never as what the
  person had when hired.
- With dates this sparse, figures that rest on dates are shown only when at
  least three people gave them, and nothing at all is shown for fewer than
  ten usable profiles.
- 25 profiles is a small sample. Raising the cap is the owner's decision.
- Unverified: filtering on `experience.title` (a nested field) has not been
  sent. If Bright Data rejects it, the run fails before anything is bought.

## Addendum: Indeed and Glassdoor through Bright Data

From Bright Data's scraper catalogue, read 25 December 2026.

- **Indeed jobs** (`gd_l4dx9j9sscpvs7no2`): searched by keyword, with
  `country`, `domain`, `keyword_search` and `location` required and
  `date_posted` of "Last 24 hours" or "Last 7 days". $1.50 per 1,000
  records. There is no way to name postings already held, so later runs ask
  for the last week only. The catalogue shows no example request for the
  search, so its form is inferred from the LinkedIn one. Built as RR-53.
  Indeed's terms forbid collection and use with AI models: a personal local
  use exception, the owner's decision.
- **Glassdoor**: job listings (`gd_lpfbbndm1xnopbrcr0`), company overviews
  (`gd_l7j0bx501ockwldaqf`) and reviews (`gd_l7j1po0921hbu0ri1z`), $1.50
  per 1,000. A job record already carries the company's ratings and what
  reviewers in the same job say for and against. Pay fields would be left
  out at the owner's instruction. Not built; recorded as RR-54.
