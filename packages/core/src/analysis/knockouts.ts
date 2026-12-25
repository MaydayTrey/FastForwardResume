import type { ApplicantDetails, GapAnalysis, KnockoutCheck, KnockoutTopic } from '@ffr/records';

/**
 * Most knockout conditions are standard terms of employment (a background
 * check, a driving licence, no sponsorship) that no resume answers. They are
 * sorted by topic so the interface can set them aside as fine print, and the
 * ones the user has already answered for application forms are answered from
 * those saved details. All by rule, on this computer: nothing here is sent anywhere.
 */

const TOPICS: [KnockoutTopic, RegExp][] = [
  ['authorization', /sponsor|visa|authori[sz]|citizen|clearance|eligib|work permit|green card|u\.?s\.? person|e-?verify/i],
  ['screening', /background|drug|screen|criminal|credit check|fingerprint|reference check|physical exam|vaccin/i],
  ['driving', /vehicle|driv|licen[sc]e|motor|insurance|transportation|\bcar\b/i],
  ['physical', /\blift|pounds|\blbs?\b|standing|physical|climb|carry|ladder/i],
  ['dates', /graduat|availab|start date|enrol|semester|shift|schedule|hours per|weekend|class of/i],
  ['location', /on-?site|in[- ]office|in[- ]person|relocat|travel|hybrid|remote|resid|commut|attendance|local\b|located/i],
];

export function knockoutTopic(name: string): KnockoutTopic {
  return TOPICS.find(([, pattern]) => pattern.test(name))?.[0] ?? 'other';
}

/**
 * A standard condition of employment (a driving licence, a background check,
 * permission to work), whatever kind the listing's reader filed it under.
 * Nobody plans to "add" these to a resume, so they are kept out of the
 * additions and out of the roadmap's scoring.
 */
export function isStandardCondition(name: string): boolean {
  return ['authorization', 'screening', 'driving', 'physical', 'location'].includes(knockoutTopic(name));
}

const TRAITS = /communicat|problem[- ]solv|interpersonal|team ?work|team player|multi-?task|organi[sz]ation|organi[sz]ed|adaptab|time management|attention to detail|detail[- ]oriented|work ethic|willing|continuous learning|critical thinking|collaborat|relationship|self[- ]starter|motivat|initiative|flexib|attitude|curios|analytical skills|dependab|reliab|professionalism/i;

/**
 * A general quality nearly every listing asks for and every applicant claims
 * ("communication", "teamwork"). Real, but not something to build a plan
 * around: an addition must answer something concrete as well.
 */
export function isGeneralTrait(kind: string, name: string): boolean {
  return kind === 'skill' && TRAITS.test(name) && !/technical communication/i.test(name);
}

/** Topics a resume could reasonably state, so an unanswered one is worth showing. */
export const RESUME_CAN_ANSWER: KnockoutTopic[] = ['dates', 'other'];

function fromDetails(name: string, topic: KnockoutTopic, details: ApplicantDetails): Pick<KnockoutCheck, 'status' | 'note'> | undefined {
  const answer = (value: '' | 'yes' | 'no', good: 'yes' | 'no', met: string, unmet: string) =>
    value === '' ? undefined : value === good ? { status: 'met' as const, note: met } : { status: 'unmet' as const, note: unmet };
  if (topic === 'authorization') {
    if (/sponsor|visa/i.test(name)) return answer(details.needsSponsorship, 'no', 'You said you do not need sponsorship.', 'You said you need sponsorship; these listings do not offer it.');
    // Citizenship and clearances are stricter than permission to work, so they are not answered from it.
    if (/authori[sz]|eligib|work permit/i.test(name) && !/citizen|clearance/i.test(name)) {
      return answer(details.authorizedToWork, 'yes', 'You said you are authorised to work in the US.', 'You said you are not authorised to work in the US.');
    }
  }
  if (topic === 'location' && /relocat/i.test(name)) {
    return answer(details.willingToRelocate, 'yes', 'You said you are willing to relocate.', 'You said you are not willing to relocate.');
  }
  return undefined;
}

export function sortKnockout(check: KnockoutCheck, details: ApplicantDetails): KnockoutCheck {
  const topic = knockoutTopic(check.name);
  const answered = fromDetails(check.name, topic, details);
  return answered ? { ...check, topic, ...answered, fromDetails: true } : { ...check, topic, fromDetails: false };
}

/** The analysis as shown: knockouts sorted by topic and answered from saved details. The stored analysis is not changed. */
export function presentAnalysis(analysis: GapAnalysis, details: ApplicantDetails): GapAnalysis {
  if (!analysis.match) return analysis;
  return { ...analysis, match: { ...analysis.match, knockouts: analysis.match.knockouts.map((k) => sortKnockout(k, details)) } };
}
