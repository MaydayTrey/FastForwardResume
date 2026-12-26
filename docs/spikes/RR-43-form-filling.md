# RR-43 Spike: assisted form filling

25 December 2026. Compares the approaches in spec section 5.3 on terms of use,
reliability and cost, and chooses one. Covers saving the listing on the page
being viewed.

## What must hold whatever is chosen

- Nothing is submitted until the person submits it (spec; "unattended
  application submission" is a won't-have).
- The app never disguises itself as a browser and never reads LinkedIn or
  Indeed itself.
- The person's saved answers to factual questions are never sent to the model.
- A second form must stay possible later: the core stays one package behind
  the typed contract.

## The approaches

| Approach | Terms of use | Reliability | Cost | Verdict |
|---|---|---|---|---|
| Application kit (built, Sprint 5) | None raised: the person copies and pastes. | Works everywhere. | Manual effort on every form. | Kept as the fallback for every site. |
| Browser extension, filling on the person's click | Runs in the person's own browser and session, on a page they opened, when they press a button. Closest to a browser's own autofill or a password manager. See "Terms" below. | Good on ordinary inputs; custom dropdowns and multi-page forms are the weak point. Breaks only where a form's labels change. | No per-application cost. A small second codebase. | **Chosen**, with the limits below. |
| Scripted browser driven by the app (Playwright and the like) | An automated browser is what "automated means" clauses are written against, and it meets bot defences. Getting past those would mean disguising the app, which the owner has ruled out. | Poor: a separate profile, so the person signs in again; blocked often. | None per application, high upkeep. | Rejected. |
| AI browser agent | Same exposure as a scripted browser. | Handles unfamiliar forms, but can enter wrong data. | A model cost on every application, and slow. | Rejected for now. Would also send the saved factual answers to a model, which the app does not do. |

## Terms

What was found, and what was not:

- Greenhouse's agreement for candidate accounts (My Greenhouse) lists using
  "automated means, including spiders, robots, crawlers" to access the service
  among prohibited conduct. It is written for the candidate account, and it is
  not clear that it governs an employer's public application form.
- No candidate-facing terms addressing autofill were found for Lever, Ashby
  or employer-hosted Workday sites. A secondary source says the same and adds,
  fairly, that the absence of terms is not permission.
- Several autofill extensions are published for these systems and describe
  themselves the same way: fields are filled for the person to review, and
  nothing is submitted.

This is a reading of what was found, not legal advice. The judgement made
here: filling the fields of one form, once, in the person's own browser, on
their click, with their own details, is the person using the form, not a
robot accessing the service. It reads nothing but the form in front of them,
opens no page, repeats nothing and submits nothing. It must be reviewed
before any hosted or published version.

To stay well inside that line the helper is built with these limits:

- It acts only when its button is pressed, on the tab in front. It has no
  standing access to any site (`activeTab`), runs nothing in the background
  and never opens or navigates a page.
- It never presses a button on the page: not Submit, not Next.
- It does not attach the resume file; the person attaches it.
- It does not answer demographic questions (gender, race, veteran or
  disability status), consent or acknowledgement boxes, passwords, dates of
  birth or government numbers. Those are listed as left to the person.
- Workday is not targeted. It needs an account and runs over several pages;
  the kit remains the way there. The helper's button still works on any page,
  but nothing is built for Workday's steps.
- Simplify's site and extension are still never automated.

## Changed by the owner in review (25 December 2026)

The owner asked for two of the limits above to be lifted, and they were:

- The helper attaches the resume. It is the file the person uploaded: the
  one behind the version chosen for the page's listing, or the current
  resume when no listing matches. A version written in the app (a milestone
  or a tailored version) has no file, so it is not attached and the helper
  says so. A field that already holds a file is left alone.
- What the helper cannot fill it asks for in its panel, once, and keeps for
  that person: the answer is placed in the form and filled on later forms
  that ask the same question. This includes voluntary questions about the
  person, which are filled only from an answer they gave and never guessed.

Unchanged: it never presses Submit, Next or any button on the page; an
agreement, signature, password, date of birth or government number is never
asked for, kept or filled; open questions are answered only from the answers
drafted for that listing.

## How it is built

- The matching of a form's questions to the person's details is done by the
  core, by rule, with no model (`apply/formFill.ts`). The helper sends the
  form's field labels (not the page) to the local app and gets back the
  values to place. One place to test, and a hosted form could reuse it.
- The local server has refused requests from any origin but its own pages.
  The helper is let in only on two routes, and only with a pairing code the
  app shows on its Setup page and the person pastes into the helper once.
- The helper is a small unpacked browser extension in `apps/extension`
  (Chrome or Edge, "Load unpacked"). It is not published to a store.

## Saving the listing on the page being viewed

The same button panel has "Save this listing": the page's title, address and
visible text are sent to the local app, which runs them through the existing
paste intake (fields guessed by rule, duplicates matched on the key). Nothing
is fetched by the app. It is the person saving a page they are reading, as
they could by copy and paste. It is not offered a different treatment for
LinkedIn or Indeed: the app itself still never reads those sites.

## Reliability, as far as it could be checked

- The matching rules are unit-tested.
- The page functions were run against a local test form with the kinds of
  field these systems use (plain inputs, textareas, selects, radio groups,
  file input, a custom dropdown).
- It has not been run by the owner on a real employer's form yet. Custom
  dropdowns (the yes/no and location pickers on newer Greenhouse boards) are
  not filled: they are reported as left to the person.

## Sources

- https://my.greenhouse.io/users/agreement
- https://workday.com/en-us/legal/site-terms.html
- https://blog.fastapply.co/does-auto-apply-get-your-account-flagged-or-spam-employers (secondary)
- https://addons.mozilla.org/firefox/addon/applytalon/ and
  https://chromewebstore.google.com/detail/gdlkomalckbnjgmoppolgngbkinadcam (how published autofill extensions describe themselves)
