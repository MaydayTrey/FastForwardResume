import type { Arrangement, EmploymentType, ExperienceLevel, Target } from '@ffr/records';

/**
 * Rule-based reading of a listing's level, type and place (RR-10). Sources are
 * inconsistent or silent on these, so the title and wording decide. Each
 * function answers null or 'unknown' rather than guess.
 */

const words = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9+#]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

// Words that say how senior or what kind of job, not what the work is.
const TITLE_NOISE = new Set([
  'intern', 'internship', 'co', 'op', 'coop', 'junior', 'jr', 'senior', 'sr', 'entry', 'level', 'associate', 'graduate', 'new', 'grad',
  'i', 'ii', 'iii', 'iv', '1', '2', '3', 'summer', 'fall', 'spring', 'winter', 'remote', 'the', 'a', 'of', 'and', 'for', 'in', 'early', 'career',
]);
const significant = (title: string) => words(title).filter((w) => !TITLE_NOISE.has(w) && !/^20\d\d$/.test(w));
const stem = (word: string) => (word.length > 4 && word.endsWith('s') ? word.slice(0, -1) : word);

/** True when the listing title contains every meaningful word of one of the wanted titles. */
export function titleMatches(listingTitle: string, wanted: string[]): boolean {
  const have = new Set(significant(listingTitle).map(stem));
  return wanted.some((title) => {
    const need = significant(title).map(stem);
    return need.length > 0 && need.every((w) => have.has(w));
  });
}

export function classifyType(title: string, stated = ''): EmploymentType | null {
  const t = ` ${words(`${title} ${stated}`).join(' ')} `;
  if (/ (intern|interns|internship|co op|coop|apprentice|apprenticeship) /.test(t)) return 'internship';
  if (/ part time /.test(t)) return 'part_time';
  if (/ (full time|fulltime|permanent) /.test(` ${words(stated).join(' ')} `)) return 'full_time';
  return null;
}

export function classifyLevel(title: string, text = '', stated = ''): ExperienceLevel | null {
  const t = ` ${words(`${title} ${stated}`).join(' ')} `;
  if (/ (senior|sr|staff|principal|lead|director|manager|head|vp|president|architect|expert|executive) /.test(t)) return 'senior';
  if (/ (intern|interns|internship|co op|coop|apprentice|new grad|new graduate|graduate|entry level|entry|early career|trainee) /.test(t)) return 'entry';
  if (/ (junior|jr|associate|i|1) /.test(t)) return 'junior';
  if (/ (mid level|mid|ii|2|iii|3) /.test(t)) return 'mid';
  // Otherwise go by the least experience the text asks for.
  const years = [...text.slice(0, 12000).matchAll(/(\d{1,2})\s*(?:\+|\s*(?:-|–|to)\s*\d{1,2})?\s*(?:years?|yrs?)/gi)].map((m) => Number(m[1])).filter((n) => n <= 25);
  if (years.length === 0) return /\b(no (prior )?experience (is )?(required|necessary|needed)|recent graduates?)\b/i.test(text) ? 'entry' : null;
  const least = Math.min(...years);
  return least < 1 ? 'entry' : least <= 2 ? 'junior' : least <= 5 ? 'mid' : 'senior';
}

const STATES =
  'AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC';
const STATE_NAMES =
  'alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|san francisco|seattle|chicago|boston|austin|denver|atlanta|los angeles';
const US = new RegExp(`\\b(united states|usa|u\\.s\\.a?\\.?|north america|${STATE_NAMES})\\b|\\bUS\\b|,\\s*(${STATES})\\b`, 'i');
const NOWHERE = /^(remote|anywhere|worldwide|global|distributed|flexible|multiple locations|various|n\/a|[\s,;/()-])*$/i;

/** Whether a free-text location is in the USA. 'unknown' covers empty and "Remote" with no country. */
export function usStatus(location: string): 'yes' | 'no' | 'unknown' {
  if (US.test(location)) return 'yes';
  return NOWHERE.test(location) ? 'unknown' : 'no';
}

export interface Classified {
  title: string;
  level: ExperienceLevel | null;
  employmentType: EmploymentType | null;
  arrangement: Arrangement | null;
  us: 'yes' | 'no' | 'unknown';
}

const LEVELS_ACCEPTED: Record<ExperienceLevel, ExperienceLevel[]> = {
  // Entry and junior listings overlap in practice, so each target sees both.
  entry: ['entry', 'junior'],
  junior: ['entry', 'junior'],
  mid: ['mid'],
  senior: ['senior'],
};

/**
 * RR-10: does a listing fit the target's titles, level, employment type and
 * arrangement? What a listing does not say is not held against it, except
 * that an internship or part-time target needs the listing to say so.
 *
 * `firstJobsToo` is the user's choice, off unless asked for: for an internship
 * target, also keep a full-time job that is plainly entry-level or junior. An
 * internship search means internships; this widens it on purpose. A full-time
 * job that does not state its level is still left out.
 */
export function fitsTarget(listing: Classified, target: Pick<Target, 'level' | 'employmentType' | 'arrangements'>, titles: string[], firstJobsToo = false): boolean {
  if (listing.us === 'no') return false;
  if (!titleMatches(listing.title, titles)) return false;
  if (listing.level !== null && !LEVELS_ACCEPTED[target.level].includes(listing.level)) return false;
  const firstJob = firstJobsToo && target.employmentType === 'internship' && listing.employmentType === 'full_time' && (listing.level === 'entry' || listing.level === 'junior');
  if (target.employmentType === 'full_time' ? listing.employmentType !== null && listing.employmentType !== 'full_time' : listing.employmentType !== target.employmentType && !firstJob) return false;
  if (listing.arrangement !== null && !target.arrangements.includes(listing.arrangement)) return false;
  return true;
}
