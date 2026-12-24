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

/**
 * Technology employers on Workday.
 *
 * Built on 24 and 25 December 2026. For each company the app's own plain
 * client read the robots file of its Workday address, which names the careers
 * sites there, then asked the main site for its jobs once. A company is listed
 * only if that answered with at least 20 open jobs. Addresses were recalled or
 * found on the company's careers page; none was taken from a search engine.
 * Companies whose Workday address could not be confirmed are left out, and so
 * are large employers that are not technology companies.
 */
const WORKDAY_TECH: StarterListData = {
  id: 'workday-tech',
  name: 'Technology employers on Workday',
  note: 'Each site was confirmed on 24 or 25 December 2026. Workday is searched by job title, slowly, so a first run over this list takes about 15 minutes for each title.',
  readable: [
    { company: 'Adobe', source: 'workday', token: 'adobe.wd5.external_experienced', inFortune500: false },
    { company: 'Analog Devices', source: 'workday', token: 'analogdevices.wd1.External', inFortune500: false },
    { company: 'Applied Materials', source: 'workday', token: 'amat.wd1.External', inFortune500: false },
    { company: 'AT&T', source: 'workday', token: 'att.wd1.ATTGeneral', inFortune500: false },
    { company: 'athenahealth', source: 'workday', token: 'athenahealth.wd1.External', inFortune500: false },
    { company: 'Avnet', source: 'workday', token: 'avnet.wd1.External', inFortune500: false },
    { company: 'Blackbaud', source: 'workday', token: 'blackbaud.wd1.ExternalCareers', inFortune500: false },
    { company: 'Booz Allen Hamilton', source: 'workday', token: 'bah.wd1.BAH_Jobs', inFortune500: false },
    { company: 'Broadcom', source: 'workday', token: 'broadcom.wd1.External_Career', inFortune500: false },
    { company: 'Broadridge Financial Solutions', source: 'workday', token: 'broadridge.wd5.Careers', inFortune500: false },
    { company: 'Cadence Design Systems', source: 'workday', token: 'cadence.wd1.External_Careers', inFortune500: false },
    { company: 'CDW', source: 'workday', token: 'cdw.wd5.Careers', inFortune500: false },
    { company: 'Ciena', source: 'workday', token: 'ciena.wd5.Careers', inFortune500: false },
    { company: 'Cisco', source: 'workday', token: 'cisco.wd5.Cisco_Careers', inFortune500: false },
    { company: 'Concentrix', source: 'workday', token: 'cnx.wd1.external_global', inFortune500: false },
    { company: 'CrowdStrike', source: 'workday', token: 'crowdstrike.wd5.crowdstrikecareers', inFortune500: false },
    { company: 'DXC Technology', source: 'workday', token: 'dxctechnology.wd1.DXCJobs', inFortune500: false },
    { company: 'Entegris', source: 'workday', token: 'entegris.wd1.EntegrisCareers', inFortune500: false },
    { company: 'Etsy', source: 'workday', token: 'etsy.wd5.Etsy_Careers', inFortune500: false },
    { company: 'Expedia Group', source: 'workday', token: 'expedia.wd108.search', inFortune500: false },
    { company: 'F5', source: 'workday', token: 'ffive.wd5.f5jobs', inFortune500: false },
    { company: 'FICO', source: 'workday', token: 'fico.wd1.External', inFortune500: false },
    { company: 'Fidelity National Information Services', source: 'workday', token: 'fis.wd5.SearchJobs', inFortune500: false },
    { company: 'Fiserv', source: 'workday', token: 'fiserv.wd5.EXT', inFortune500: false },
    { company: 'Gartner', source: 'workday', token: 'gartner.wd5.EXT', inFortune500: false },
    { company: 'General Dynamics Information Technology', source: 'workday', token: 'gdit.wd5.External_Career_Site', inFortune500: false },
    { company: 'Genesys', source: 'workday', token: 'genesys.wd1.Genesys', inFortune500: false },
    { company: 'Global Payments', source: 'workday', token: 'tsys.wd1.TSYS', inFortune500: false },
    { company: 'GlobalFoundries', source: 'workday', token: 'globalfoundries.wd1.External', inFortune500: false },
    { company: 'Hewlett Packard Enterprise', source: 'workday', token: 'hpe.wd5.Jobsathpe', inFortune500: false },
    { company: 'HP', source: 'workday', token: 'hp.wd5.ExternalCareerSite', inFortune500: false },
    { company: 'Intel', source: 'workday', token: 'intel.wd1.External', inFortune500: false },
    { company: 'Jabil', source: 'workday', token: 'jabil.wd5.Jabil_Careers', inFortune500: false },
    { company: 'KLA', source: 'workday', token: 'kla.wd1.Search', inFortune500: false },
    { company: 'Lattice Semiconductor', source: 'workday', token: 'latticesemi.wd5.latticesemiconductorscareers', inFortune500: false },
    { company: 'Leidos', source: 'workday', token: 'leidos.wd5.External', inFortune500: false },
    { company: 'Logitech', source: 'workday', token: 'logitech.wd5.Logitech', inFortune500: false },
    { company: 'Lumentum', source: 'workday', token: 'lumentum.wd5.LITE', inFortune500: false },
    { company: 'Manhattan Associates', source: 'workday', token: 'manh.wd5.External', inFortune500: false },
    { company: 'Marvell Technology', source: 'workday', token: 'marvell.wd1.MarvellCareers', inFortune500: false },
    { company: 'Mastercard', source: 'workday', token: 'mastercard.wd1.CorporateCareers', inFortune500: false },
    { company: 'Microchip Technology', source: 'workday', token: 'microchiphr.wd5.External', inFortune500: false },
    { company: 'Micron Technology', source: 'workday', token: 'micron.wd1.External', inFortune500: false },
    { company: 'Motorola Solutions', source: 'workday', token: 'motorolasolutions.wd5.Careers', inFortune500: false },
    { company: 'NCR Voyix', source: 'workday', token: 'ncr.wd1.ext_us', inFortune500: false },
    { company: 'Nvidia', source: 'workday', token: 'nvidia.wd5.NVIDIAExternalCareerSite', inFortune500: false },
    { company: 'Palo Alto Networks', source: 'workday', token: 'paloaltonetworks.wd5.panwexternalcareers', inFortune500: false },
    { company: 'PayPal', source: 'workday', token: 'paypal.wd1.jobs', inFortune500: false },
    { company: 'Pitney Bowes', source: 'workday', token: 'pitneybowes.wd1.PBCareers', inFortune500: false },
    { company: 'Proofpoint', source: 'workday', token: 'proofpoint.wd5.ProofpointCareers', inFortune500: false },
    { company: 'PTC', source: 'workday', token: 'ptc.wd1.PTC', inFortune500: false },
    { company: 'Rackspace', source: 'workday', token: 'rackspace.wd1.External', inFortune500: false },
    { company: 'Red Hat', source: 'workday', token: 'redhat.wd5.Jobs', inFortune500: false },
    { company: 'S&P Global', source: 'workday', token: 'spgi.wd5.SPGI_Careers', inFortune500: false },
    { company: 'Sabre', source: 'workday', token: 'sabre.wd1.SabreJobs', inFortune500: false },
    { company: 'SailPoint', source: 'workday', token: 'sailpoint.wd1.SailPoint', inFortune500: false },
    { company: 'Salesforce', source: 'workday', token: 'salesforce.wd12.External_Career_Site', inFortune500: false },
    { company: 'Samsung Electronics America', source: 'workday', token: 'sec.wd3.Samsung_Careers', inFortune500: false },
    { company: 'Silicon Labs', source: 'workday', token: 'silabs.wd1.SiliconLabsCareers', inFortune500: false },
    { company: 'Snap', source: 'workday', token: 'snapchat.wd1.snap', inFortune500: false },
    { company: 'Sonos', source: 'workday', token: 'sonos.wd1.Sonos', inFortune500: false },
    { company: 'Sony', source: 'workday', token: 'sonyglobal.wd1.SonyGlobalCareers', inFortune500: false },
    { company: 'SS&C Technologies', source: 'workday', token: 'ssctech.wd1.SSCTechnologies', inFortune500: false },
    { company: 'Thomson Reuters', source: 'workday', token: 'thomsonreuters.wd5.External_Career_Site', inFortune500: false },
    { company: 'TransUnion', source: 'workday', token: 'transunion.wd5.TransUnion', inFortune500: false },
    { company: 'Trellix', source: 'workday', token: 'trellix.wd1.EnterpriseCareers', inFortune500: false },
    { company: 'Trimble', source: 'workday', token: 'trimble.wd1.TrimbleCareers', inFortune500: false },
    { company: 'Unisys', source: 'workday', token: 'unisys.wd5.External', inFortune500: false },
    { company: 'Viavi Solutions', source: 'workday', token: 'viavisolutions.wd1.careers', inFortune500: false },
    { company: 'Wex', source: 'workday', token: 'wexinc.wd5.WEXInc', inFortune500: false },
    { company: 'Workday', source: 'workday', token: 'workday.wd5.Workday', inFortune500: false },
    { company: 'Yahoo', source: 'workday', token: 'ouryahoo.wd5.careers', inFortune500: false },
    { company: 'Zebra Technologies', source: 'workday', token: 'zebra.wd501.Zebra_careers', inFortune500: false },
    { company: 'Zillow', source: 'workday', token: 'zillow.wd5.Zillow_Group_External', inFortune500: false },
  ],
  pasteOnly: [],
};

export const STARTER_LISTS: StarterListData[] = [LARGE_EMPLOYERS, WORKDAY_TECH];
