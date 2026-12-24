/** How company and position names are matched and grouped (RR-36). Pure functions. */

const LEGAL_SUFFIXES = new Set([
  'inc', 'incorporated', 'llc', 'ltd', 'limited', 'corp', 'corporation', 'co', 'company', 'plc', 'gmbh', 'lp', 'llp', 'pbc',
]);

const words = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['\u2019.]/g, '')
    .replace(/[^a-z0-9+#]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

/**
 * The name two spellings of one company share: "Google", "Google LLC" and
 * "google, inc." all give "google".
 */
export function companyKey(name: string): string {
  const all = words(name);
  let parts = [...all];
  if (parts.length > 1 && parts[0] === 'the') parts = parts.slice(1);
  while (parts.length > 1 && LEGAL_SUFFIXES.has(parts.at(-1)!)) parts = parts.slice(0, -1);
  return (parts.length > 0 ? parts : all).join(' ');
}

export function positionKey(p: { title: string; level: string; employmentType: string; arrangement: string }): string {
  return [words(p.title).join(' '), p.level, p.employmentType, p.arrangement].join('|');
}

const LEVEL_WORDS =
  /\b(internship|intern|co-?op|junior|jr|senior|sr|entry[- ]level|new grad(uate)?|graduate|trainee|apprentice|associate|lead|staff|principal|remote|hybrid|on-?site|part[- ]time|full[- ]time|spring|summer|fall|autumn|winter|20\d\d|i{1,3}|iv|v|[1-5])\b\.?/gi;

/**
 * The family a title belongs to, found by dropping level, season and
 * arrangement words: "Junior Data Analyst II (Remote)" gives "Data Analyst".
 */
export function titleFamily(title: string): string {
  const head = title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/\s[-\u2013\u2014|]\s|,|:/)[0] ?? title;
  const family = head.replace(LEVEL_WORDS, ' ').replace(/[^\p{L}\p{N}+#&/. ]+/gu, ' ').replace(/\s+/g, ' ').trim();
  return family.length >= 2 ? family : title.trim();
}
