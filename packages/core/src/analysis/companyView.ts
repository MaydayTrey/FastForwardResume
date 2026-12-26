import type { Application, CompanyEntry, Listing, PatternReport, ProvenResume, VersionRates } from '@ffr/records';
import type { ListingRepository, RequirementsRepository } from '../listings/ports.ts';
import { buildPatternReport } from '../listings/requirements.ts';
import type { OwnerId, SettingsRepository } from '../ports.ts';
import type { TargetRepository } from '../roles/ports.ts';
import { listApplications } from '../tracker/applications.ts';
import { companyKey } from '../tracker/naming.ts';
import { inSearch } from '../listings/searches.ts';
import { furthestStage } from '../tracker/outcomes.ts';
import { wilson } from '../variants/roadmap.ts';
import { gatheredCompanies } from './hiredBaseline.ts';

/**
 * Sprint 11: one company, and one role there. Everything here is worked out
 * on this computer from listings already read and applications already
 * logged; nothing is sent anywhere.
 */
type ReadDeps = Parameters<typeof listApplications>[0];
export interface CompanyDeps {
  listings: ListingRepository;
  requirements: RequirementsRepository;
  targets: TargetRepository;
  settings: SettingsRepository;
  tracker: ReadDeps;
}

/** RR-31: below this many applications a version's rate is not compared. */
export const MIN_APPLICATIONS = 5;
const WAITING = new Set(['applied', 'follow_up']);
const responded = (a: Pick<Application, 'stages'>) => furthestStage(a) !== 'applied';

/** RR-31: how often each resume version drew a response (an assessment, interview or offer), with the range its count supports. */
export function versionRates(applications: Application[]): VersionRates {
  const byVersion = new Map<string, { versionName: string; applications: number; responses: number; waiting: number }>();
  // Most recent first, so a renamed version shows the name it was last sent under.
  for (const a of applications) {
    const entry = byVersion.get(a.resume.versionId) ?? { versionName: a.resume.versionName, applications: 0, responses: 0, waiting: 0 };
    entry.applications += 1;
    if (responded(a)) entry.responses += 1;
    else if (WAITING.has(a.status)) entry.waiting += 1;
    byVersion.set(a.resume.versionId, entry);
  }
  const versions = [...byVersion].map(([versionId, v]) => ({ versionId, ...v, rate: v.responses / v.applications, ...wilson(v.responses, v.applications), enough: v.applications >= MIN_APPLICATIONS }));
  // Versions with enough to compare first, best rate first; then the rest by how much they were used.
  versions.sort((a, b) => Number(b.enough) - Number(a.enough) || (a.enough ? b.rate - a.rate : 0) || b.applications - a.applications || a.versionName.localeCompare(b.versionName));
  return { minApplications: MIN_APPLICATIONS, applications: applications.length, versions: versions.slice(0, 500) };
}

export async function getVersionRates(deps: Pick<CompanyDeps, 'tracker'>, ownerId: OwnerId): Promise<VersionRates> {
  return versionRates(await listApplications(deps.tracker, ownerId));
}

/** Every company the user holds listings for or has applied to, most listings first. */
export async function listCompanyEntries(deps: CompanyDeps, ownerId: OwnerId): Promise<CompanyEntry[]> {
  const [listings, records, applications, gathered, target] = await Promise.all([deps.listings.list(ownerId), deps.requirements.list(ownerId), listApplications(deps.tracker, ownerId), gatheredCompanies(deps, ownerId), deps.targets.get(ownerId)]);
  const search = target?.title ?? '';
  const read = new Set(records.map((r) => r.listingId));
  const entries = new Map<string, CompanyEntry & { spellings: Map<string, number> }>();
  const entry = (name: string) => {
    const key = companyKey(name);
    if (key === '') return undefined;
    const e = entries.get(key) ?? { key: key.slice(0, 160), name: name.trim().slice(0, 160), listings: 0, read: 0, current: 0, applications: 0, gathered: gathered.has(key), people: gathered.get(key) ?? 0, spellings: new Map<string, number>() };
    entries.set(key, e);
    return e;
  };
  for (const l of listings) {
    const e = entry(l.company);
    if (!e) continue;
    e.listings += 1;
    if (read.has(l.id)) e.read += 1;
    if (inSearch(l, search)) e.current += 1;
    e.spellings.set(l.company.trim(), (e.spellings.get(l.company.trim()) ?? 0) + 1);
  }
  for (const a of applications) { const e = entry(a.company.name); if (e) e.applications += 1; }
  return [...entries.values()]
    .map(({ spellings, ...e }) => ({ ...e, name: ([...spellings].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? e.name).slice(0, 160) }))
    // Companies with listings for the current target role first, then those applied to.
    .sort((a, b) => b.current - a.current || b.applications - a.applications || b.listings - a.listings || a.name.localeCompare(b.name))
    .slice(0, 2000);
}

export interface CompanyView {
  company: { key: string; name: string };
  /** The role the page is narrowed to; empty for the whole company. */
  role: string;
  /** Job titles among this company's listings, most listings first. */
  roles: { title: string; listings: number }[];
  /** RR-46: what the company asks for across every listing of it held. */
  asks: PatternReport;
  /** RR-47: what the chosen role's listings ask for; null when no role is chosen. */
  roleAsks: PatternReport | null;
  /** RR-47: the user's applications there (to the role, when one is chosen). */
  applications: { total: number; responded: number; uses: { applicationId: string; position: string; appliedOn: string; versionName: string; furthest: string; status: string }[] };
  /** Resume versions that drew a response there. Empty when none did. */
  worked: Pick<ProvenResume, 'versionId' | 'versionName' | 'applications' | 'furthest' | 'reached'>[];
}

const sameRole = (title: string, role: string) => role === '' || title.toLowerCase().includes(role.toLowerCase());

export function buildCompanyView(input: { company: string; role: string; listings: Listing[]; records: Parameters<typeof buildPatternReport>[1]; applications: Application[] }): CompanyView {
  const key = companyKey(input.company);
  const role = input.role.trim().slice(0, 160);
  const here = input.listings.filter((l) => key !== '' && companyKey(l.company) === key);
  const titles = new Map<string, number>();
  for (const l of here) titles.set(l.title.trim(), (titles.get(l.title.trim()) ?? 0) + 1);
  const spellings = new Map<string, number>();
  for (const l of here) spellings.set(l.company.trim(), (spellings.get(l.company.trim()) ?? 0) + 1);
  const applied = input.applications.filter((a) => key !== '' && companyKey(a.company.name) === key && sameRole(a.position.title, role));
  const name = [...spellings].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? applied[0]?.company.name ?? input.company.trim();
  const ids = new Set(here.map((l) => l.id));
  const records = input.records.filter((r) => ids.has(r.listingId));
  const RANK = ['applied', 'assessment', 'interview', 'offer'];
  const byVersion = new Map<string, CompanyView['worked'][number]>();
  for (const a of applied.filter(responded)) {
    const furthest = furthestStage(a);
    const e = byVersion.get(a.resume.versionId) ?? { versionId: a.resume.versionId, versionName: a.resume.versionName, applications: 0, furthest: 'applied' as const, reached: { assessment: 0, interview: 0, offer: 0 } };
    e.applications += 1;
    if (RANK.indexOf(furthest) > RANK.indexOf(e.furthest)) e.furthest = furthest;
    for (const stage of ['assessment', 'interview', 'offer'] as const) if (a.stages.some((s) => s.stage === stage)) e.reached[stage] += 1;
    byVersion.set(a.resume.versionId, e);
  }
  return {
    company: { key: key.slice(0, 160), name: name.slice(0, 160) },
    role,
    roles: [...titles].map(([title, listings]) => ({ title: title.slice(0, 200), listings })).sort((a, b) => b.listings - a.listings || a.title.localeCompare(b.title)).slice(0, 200),
    asks: buildPatternReport(here, records, ''),
    roleAsks: role === '' ? null : buildPatternReport(here, records, role),
    applications: {
      total: applied.length,
      responded: applied.filter(responded).length,
      uses: applied.slice(0, 200).map((a) => ({ applicationId: a.id, position: a.position.title, appliedOn: a.appliedOn, versionName: a.resume.versionName, furthest: furthestStage(a), status: a.status })),
    },
    worked: [...byVersion.values()].sort((a, b) => RANK.indexOf(b.furthest) - RANK.indexOf(a.furthest) || b.applications - a.applications || a.versionName.localeCompare(b.versionName)),
  };
}

/** One company's page. Every listing of the company counts, whatever search it was collected for. */
export async function getCompanyView(deps: CompanyDeps, ownerId: OwnerId, company: string, role: string): Promise<CompanyView> {
  const [listings, records, applications] = await Promise.all([deps.listings.list(ownerId), deps.requirements.list(ownerId), listApplications(deps.tracker, ownerId)]);
  return buildCompanyView({ company, role, listings, records, applications });
}
