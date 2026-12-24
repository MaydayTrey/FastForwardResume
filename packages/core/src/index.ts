/**
 * The core. Plain TypeScript with no knowledge of the server, the interface or
 * the database. Modules M1 to M7 live here, each exchanging typed records
 * (defined in @ffr/records).
 */
export * from './ports.ts';
export * from './errors.ts';
export * from './owner.ts';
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
// M3 Role discovery
export * from './roles/ports.ts';
export * from './roles/target.ts';
export { discoverTitlesTask } from './roles/discoverTitlesTask.ts';
