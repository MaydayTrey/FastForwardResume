/**
 * The core. Plain TypeScript with no knowledge of the server, the interface or
 * the database. Modules M1 to M7 live here, each exchanging typed records
 * (defined in @ffr/records).
 */
export * from './ports.ts';
export * from './errors.ts';
export * from './owner.ts';
export * from './people.ts';
export * from './apiKey.ts';
export * from './privacyNotice.ts';
export * from './launches.ts';
// The typed model-call layer (RR-49)
export * from './model/ports.ts';
export * from './model/runModelTask.ts';
// M2 Resume review
export * from './resume/ports.ts';
export * from './resume/resume.ts';
export { extractProfileTask } from './resume/extractProfileTask.ts';
export * from './resume/parserView.ts';
// M3 Role discovery
export * from './roles/ports.ts';
export * from './roles/target.ts';
export * from './roles/summary.ts';
export { discoverTitlesTask } from './roles/discoverTitlesTask.ts';
// M7 Apply and track
export * from './tracker/ports.ts';
export * from './tracker/versions.ts';
export * from './tracker/applications.ts';
export * from './tracker/csv.ts';
export { companyKey, positionKey, titleFamily } from './tracker/naming.ts';
export { addDays, daysBetween, localDate } from './tracker/dates.ts';
export * from './tracker/outcomes.ts';
// M1 Listing intake
export * from './listings/ports.ts';
export * from './listings/intake.ts';
export { guessListing, htmlToText, parseBatch, parseCsv } from './listings/parse.ts';
export * from './listings/classify.ts';
export * from './listings/sources.ts';
export * from './listings/collect.ts';
export * from './listings/sourceKeys.ts';
export * from './listings/catalogue.ts';
export * from './listings/requirements.ts';
export { extractRequirementsTask } from './listings/extractRequirementsTask.ts';

export * from './variants/plan.ts';
export * from './variants/roadmap.ts';
export * from './resume/tailor.ts';
export * from './listings/freshness.ts';
export * from './listings/searches.ts';
export * from './listings/hiredProbe.ts';
export * from './analysis/hiredBaseline.ts';
export { proposeAlternativesTask, proposeVariantsTask } from './variants/tasks.ts';
export { buildCompanyView, getCompanyView, getVersionRates, listCompanyEntries, versionRates, MIN_APPLICATIONS } from './analysis/companyView.ts';
export type { CompanyDeps, CompanyView } from './analysis/companyView.ts';

export * from './analysis/gaps.ts';
export * from './analysis/knockouts.ts';
export { consensusTask, hiringManagerTask, matchBenchmarkTask, proposeAdditionsTask, recruiterTask, rivalTask } from './analysis/tasks.ts';

export * from './apply/ports.ts';
export * from './apply/kit.ts';
export { listingForPage, planFormFill } from './apply/formFill.ts';
export { listFormAnswers, questionKey, saveFormAnswers } from './apply/formAnswers.ts';
export { newPairingCode, pairingCode, pairingMatches } from './apply/pairing.ts';
export type { PairingDeps } from './apply/pairing.ts';
export { draftAnswersTask } from './apply/draftAnswersTask.ts';
