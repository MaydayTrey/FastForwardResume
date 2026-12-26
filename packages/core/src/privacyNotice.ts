import { z } from 'zod';
import { CoreError } from './errors.ts';
import type { Clock, OwnerId, SettingsRepository } from './ports.ts';

/**
 * The notice the user reads before setting an API key (spec 4.6, RR-5).
 * Raise NOTICE_VERSION whenever what leaves the machine changes; the user is
 * then asked to read it again.
 */
export const NOTICE_VERSION = 16;

export interface NoticeItem {
  what: string;
  detail: string;
}

export interface PrivacyNotice {
  version: number;
  provider: string;
  sentToProvider: NoticeItem[];
  otherOutbound: NoticeItem[];
  staysLocal: string[];
  currentBuild: string;
  acknowledgedAt: Date | null;
}

const NOTICE: Omit<PrivacyNotice, 'acknowledgedAt'> = {
  version: NOTICE_VERSION,
  provider: 'Anthropic (the Claude API)',
  sentToProvider: [
    {
      what: 'Your resume text',
      detail:
        'The text you confirm on the Resume page, including any name and contact details in it, so it can be read into a structured profile and analysed. Sent when you choose "Build profile from resume".',
    },
    {
      what: 'Job listing text',
      detail:
        'The title and text of listings you add or that are collected for you, so their requirements can be extracted. Sent when you choose "Read listings" on the Patterns page. Nothing about you is sent with them.',
    },
    {
      what: 'Your profile, to draft application answers',
      detail:
        'When you choose "Draft answers" for a listing, that listing\'s title, company and text are sent together with your profile: education, work history, projects, skills and certifications. Your name, email, phone, address and links are left out, and so are the work-authorisation and pay answers you enter for forms.',
    },
    {
      what: 'Your resume, to analyse it against listings',
      detail:
        'When you choose "Run analysis" on the Gaps page: your confirmed resume text with the email address and phone number removed, your target, how competitive you set the employer to be, the names of the requirements gathered from listings, and, to propose additions, your profile without contact details and the hours and options of your plan.',
    },
    {
      what: 'Your resume with planned additions, to build a roadmap',
      detail:
        'On the Roadmap page: your target, the proposed additions and your plan\'s hours, to combine them into variants or, when you ask, to suggest alternatives to one addition. Then, for each variant, your confirmed resume text with the email address and phone number removed and the planned lines placed in it, for the two readers.',
    },
    {
      what: 'What the readers held against your resume, and your answers',
      detail:
        'The two readers\' points against your resume are sent back with the resume text to be sorted into what you can fix, and with the requests for additions and variants. Any answer you give under "Fix first", your own words or an invented example, is placed in the resume text the readers are sent on the Roadmap page.',
    },
    {
      what: 'Your resume and one listing, to tailor the resume',
      detail:
        'When you choose "Tailor my resume to this listing" on a listing\'s application page: that listing\'s title, company and text, and your confirmed resume text with the email address and phone number removed. Listings from Adzuna are never sent.',
    },
    {
      what: 'Your target and plan settings',
      detail:
        'The job title, level and employment type you choose are sent when you choose "Find alternate titles" or "Describe this role". Later builds also send your work arrangement and the timeframe and options you set for a roadmap.',
    },
    {
      what: 'Your API key',
      detail: 'Sent only to the provider, to authorise each request. Usage is billed to your own account.',
    },
  ],
  otherOutbound: [
    {
      what: 'Listing searches',
      detail:
        'When you choose "Collect listings", the app reads the public job boards of the companies you added (Greenhouse, Lever and Ashby) and, if your target accepts remote work, searches Himalayas for your job titles with your level and employment type. Those services see the request and your internet address, as any website does. Your resume and your name are not sent.',
    },
    {
      what: 'Workday careers sites',
      detail:
        'For each company you add by its Workday careers address, the app searches that company\'s site for your job titles and opens the jobs that fit. Workday does not publish this as a service for programs and its terms discourage automated reading, so the app asks slowly and a site may refuse.',
    },
    {
      what: 'USAJOBS and Adzuna, if you save a key for them',
      detail:
        'Your job titles and employment type are sent with your key. USAJOBS also requires the email address its key was issued to, which is sent with every request to USAJOBS and nowhere else. Adzuna listings show only the opening of the description and are never sent to the model.',
    },
    {
      what: 'Simplify’s public lists',
      detail:
        'For an internship or entry-level target, the app downloads Simplify’s public lists of jobs from GitHub and, for entries that fit, fetches the description from the employer’s own job site. Nothing about you or your search is sent: the whole list is downloaded and matched on this computer. The lists carry no licence; they are read for personal use.',
    },
    {
      what: 'Bright Data, if you save a key for it',
      detail:
        'Your job titles and location are sent to Bright Data with your key, and it gathers matching public postings from LinkedIn, which does not license this; its terms make you responsible for how the data is used. Each posting returned is charged to your account; Indeed is searched the same way if you tick it. Posting text goes to the model when you choose "Read listings".',
    },
    {
      what: 'Bright Data, if you ask who holds the job at one company',
      detail:
        'On the Companies page, your job titles and one company\'s name are sent to Bright Data, which returns up to 25 public LinkedIn profiles, each charged to you. They are reduced to counts here and discarded; the counts are kept under that company\'s name, with nothing about any person. With a listing there in focus, the rival comparison sends those counts to the model.',
    },
    {
      what: 'Bright Data, if you ask what people who hold the job had',
      detail:
        'Your job titles and the company names in your listings are sent to Bright Data, which returns up to 25 public LinkedIn profiles, each charged to your account. They are reduced to counts on this computer and discarded: no name, link or profile is stored. If you then run the rival comparison, those counts are sent to the model.',
    },
  ],
  staysLocal: [
    'Your original resume files',
    'Your application tracker: companies, positions, stages and outcomes',
    'The snapshots of resumes you sent',
    'Everything else in the local database',
  ],
  currentBuild:
    'This build sends these, each only when you press its button: your resume text; your target; the text of job listings; your profile without contact details, to draft answers and propose additions; your plan\'s hours and options; and searches to the job sources above. The provider keeps requests for a limited period under its own policy; answers are stored locally and not asked for twice.',
};

const ACK_KEY = 'privacyNoticeAcknowledgement';
const AckSchema = z.object({ version: z.number().int(), at: z.iso.datetime() });

export async function getPrivacyNotice(settings: SettingsRepository, ownerId: OwnerId): Promise<PrivacyNotice> {
  const ack = AckSchema.safeParse(await settings.get(ownerId, ACK_KEY));
  const current = ack.success && ack.data.version === NOTICE_VERSION;
  return { ...NOTICE, acknowledgedAt: current ? new Date(ack.data.at) : null };
}

export async function acknowledgePrivacyNotice(
  settings: SettingsRepository,
  clock: Clock,
  ownerId: OwnerId,
  version: number,
): Promise<PrivacyNotice> {
  if (version !== NOTICE_VERSION) {
    throw new CoreError('stale_notice_version', 'The notice has changed. Reload and read the current version.');
  }
  const now = clock();
  await settings.set(ownerId, ACK_KEY, { version, at: now.toISOString() }, now);
  return getPrivacyNotice(settings, ownerId);
}
