import type { BoardSource } from '@ffr/records';

/**
 * The starter list of employers: large US technology companies.
 *
 * How it was built (24 December 2026): about 100 large US technology
 * companies were tried on Greenhouse, Lever and Ashby, one request a second.
 * A company is in `readable` only if its board answered and the board's own
 * text named that company; three boards that answered under a similar name
 * but belonged to someone else were discarded. Everyone else is in
 * `pasteOnly` with a careers-page address that responded when checked, or
 * with no address where none could be confirmed.
 *
 * Workday entries were added the same day: each site was found on the
 * company's own careers page or recalled, then confirmed with one search
 * request. About 25 more companies' Workday sites answered "slow down" (429)
 * to every request, however slowly asked, and are left in `pasteOnly`.
 *
 * Fortune 500 membership was judged from reported revenue against the 2026
 * list's cutoff of 7.5 billion dollars, not read from Fortune's own list, so
 * treat `inFortune500` as a best estimate. Six readable employers below the
 * cutoff are kept because few Fortune 500 technology companies publish jobs
 * on a board this app can read.
 */
export interface StarterEntry {
  company: string;
  source: BoardSource;
  token: string;
  inFortune500: boolean;
}

export interface StarterListData {
  id: string;
  name: string;
  note: string;
  readable: StarterEntry[];
  pasteOnly: { company: string; careersUrl: string }[];
}

const LARGE_EMPLOYERS: StarterListData = {
  id: 'large-tech',
  name: 'Large US technology employers (Fortune 500 and just below)',
  note: 'Checked on 24 December 2026. Fortune 500 membership is estimated from reported revenue, not taken from the published list.',
  readable: [
    { company: 'Nvidia', source: 'workday', token: 'nvidia.wd5.NVIDIAExternalCareerSite', inFortune500: true },
    { company: 'Intel', source: 'workday', token: 'intel.wd1.External', inFortune500: true },
    { company: 'Salesforce', source: 'workday', token: 'salesforce.wd12.External_Career_Site', inFortune500: true },
    { company: 'HP', source: 'workday', token: 'hp.wd5.ExternalCareerSite', inFortune500: true },
    { company: 'Hewlett Packard Enterprise', source: 'workday', token: 'hpe.wd5.Jobsathpe', inFortune500: true },
    { company: 'Broadcom', source: 'workday', token: 'broadcom.wd1.External_Career', inFortune500: true },
    { company: 'PayPal', source: 'workday', token: 'paypal.wd1.jobs', inFortune500: true },
    { company: 'Applied Materials', source: 'workday', token: 'amat.wd1.External', inFortune500: true },
    { company: 'Motorola Solutions', source: 'workday', token: 'motorolasolutions.wd5.Careers', inFortune500: true },
    { company: 'Expedia Group', source: 'workday', token: 'expedia.wd108.search', inFortune500: true },
    { company: 'Leidos', source: 'workday', token: 'leidos.wd5.External', inFortune500: true },
    { company: 'Avnet', source: 'workday', token: 'avnet.wd1.External', inFortune500: true },
    { company: 'Fidelity National Information Services', source: 'workday', token: 'fis.wd5.SearchJobs', inFortune500: true },
    { company: 'Palo Alto Networks', source: 'workday', token: 'paloaltonetworks.wd5.panwexternalcareers', inFortune500: true },
    { company: 'Concentrix', source: 'workday', token: 'cnx.wd1.external_global', inFortune500: true },
    { company: 'NCR Voyix', source: 'workday', token: 'ncr.wd1.ext_us', inFortune500: false },
    { company: 'Zebra Technologies', source: 'workday', token: 'zebra.wd501.Zebra_careers', inFortune500: false },
    { company: 'Airbnb', source: 'greenhouse', token: 'airbnb', inFortune500: true },
    { company: 'Block', source: 'greenhouse', token: 'block', inFortune500: true },
    { company: 'Insight Enterprises', source: 'greenhouse', token: 'insight', inFortune500: true },
    { company: 'DoorDash', source: 'greenhouse', token: 'doordashusa', inFortune500: true },
    { company: 'Carvana', source: 'greenhouse', token: 'carvana', inFortune500: true },
    { company: 'Coinbase', source: 'greenhouse', token: 'coinbase', inFortune500: false },
    { company: 'Lyft', source: 'greenhouse', token: 'lyft', inFortune500: false },
    { company: 'Robinhood', source: 'greenhouse', token: 'robinhood', inFortune500: false },
    { company: 'Toast', source: 'greenhouse', token: 'toast', inFortune500: false },
    { company: 'GoDaddy', source: 'greenhouse', token: 'godaddy', inFortune500: false },
    { company: 'Snowflake', source: 'ashby', token: 'snowflake', inFortune500: false },
  ],
  pasteOnly: [
    { company: 'Adobe', careersUrl: 'https://careers.adobe.com/us/en' },
    { company: 'Advanced Micro Devices', careersUrl: 'https://www.amd.com/en/corporate/careers.html' },
    { company: 'Alphabet (Google)', careersUrl: 'https://www.google.com/about/careers/applications/' },
    { company: 'Amazon', careersUrl: 'https://www.amazon.jobs/' },
    { company: 'Amphenol', careersUrl: 'https://www.amphenol.com/careers' },
    { company: 'Analog Devices', careersUrl: 'https://www.analog.com/en/careers.html' },
    { company: 'Apple', careersUrl: 'https://www.apple.com/careers/us/' },
    { company: 'Arista Networks', careersUrl: 'https://www.arista.com/en/careers' },
    { company: 'Arrow Electronics', careersUrl: 'https://careers.arrow.com/us/en' },
    { company: 'Automatic Data Processing', careersUrl: 'https://jobs.adp.com/' },
    { company: 'Booking Holdings', careersUrl: 'https://www.bookingholdings.com/careers/careers/' },
    { company: 'Booz Allen Hamilton', careersUrl: 'https://www.boozallen.com/careers.html' },
    { company: 'CDW', careersUrl: 'https://www.cdwjobs.com/' },
    { company: 'Chewy', careersUrl: 'https://careers.chewy.com/us/en' },
    { company: 'Cisco Systems', careersUrl: 'https://careers.cisco.com/global/en' },
    { company: 'Cognizant', careersUrl: 'https://careers.cognizant.com/' },
    { company: 'Corning', careersUrl: 'https://www.corning.com/worldwide/en/careers.html' },
    { company: 'Dell Technologies', careersUrl: 'https://enterpriseplatform.dell.com/hcmUI/CandidateExperience/en/sites/careers' },
    { company: 'DXC Technology', careersUrl: 'https://careers.dxc.com/' },
    { company: 'eBay', careersUrl: 'https://jobs.ebayinc.com/' },
    { company: 'Equinix', careersUrl: 'https://careers.equinix.com/' },
    { company: 'Fiserv', careersUrl: 'https://careers.fiserv.com/us/en' },
    { company: 'Global Payments', careersUrl: 'https://jobs.globalpayments.com/' },
    { company: 'IBM', careersUrl: 'https://www.ibm.com/careers' },
    { company: 'Intuit', careersUrl: 'https://www.intuit.com/careers/' },
    { company: 'Jabil', careersUrl: 'https://careers.jabil.com/' },
    { company: 'KLA', careersUrl: 'https://www.kla.com/careers' },
    { company: 'Kyndryl', careersUrl: 'https://www.kyndryl.com/us/en/careers' },
    { company: 'Lam Research', careersUrl: 'https://careers.lamresearch.com/careers' },
    { company: 'Marvell Technology', careersUrl: '' },
    { company: 'Meta Platforms', careersUrl: 'https://www.metacareers.com/' },
    { company: 'Micron Technology', careersUrl: 'https://careers.micron.com/careers' },
    { company: 'Microsoft', careersUrl: 'https://careers.microsoft.com/v2/global/en/home.html' },
    { company: 'Netflix', careersUrl: 'https://jobs.netflix.com/' },
    { company: 'Oracle', careersUrl: 'https://www.oracle.com/careers/' },
    { company: 'Qualcomm', careersUrl: 'https://www.qualcomm.com/company/careers' },
    { company: 'Sanmina', careersUrl: 'https://www.sanmina.com/careers/' },
    { company: 'Science Applications International', careersUrl: 'https://jobs.saic.com/' },
    { company: 'Seagate Technology', careersUrl: 'https://www.seagate.com/careers/' },
    { company: 'ServiceNow', careersUrl: 'https://careers.servicenow.com/' },
    { company: 'Super Micro Computer', careersUrl: '' },
    { company: 'TD Synnex', careersUrl: '' },
    { company: 'Texas Instruments', careersUrl: 'https://careers.ti.com/en/sites/CX' },
    { company: 'Uber Technologies', careersUrl: 'https://www.uber.com/us/en/careers/' },
    { company: 'Vertiv', careersUrl: 'https://www.vertiv.com/en-us/about/careers/' },
    { company: 'Wayfair', careersUrl: 'https://www.aboutwayfair.com/careers' },
    { company: 'Western Digital', careersUrl: 'https://www.westerndigital.com/careers' },
    { company: 'Workday', careersUrl: 'https://www.workday.com/en-us/company/careers/overview.html' },
  ],
};

export const STARTER_LISTS: StarterListData[] = [LARGE_EMPLOYERS];
