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

export const STARTER_LIST: {
  name: string;
  note: string;
  readable: StarterEntry[];
  pasteOnly: { company: string; careersUrl: string }[];
} = {
  name: 'Large US technology employers (Fortune 500 and just below)',
  note: 'Checked on 24 December 2026. Fortune 500 membership is estimated from reported revenue, not taken from the published list.',
  readable: [
    { company: 'HP', source: 'greenhouse', token: 'hp', inFortune500: true },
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
    { company: 'Applied Materials', careersUrl: 'https://careers.appliedmaterials.com/careers' },
    { company: 'Arista Networks', careersUrl: 'https://www.arista.com/en/careers' },
    { company: 'Arrow Electronics', careersUrl: 'https://careers.arrow.com/us/en' },
    { company: 'Automatic Data Processing', careersUrl: 'https://jobs.adp.com/' },
    { company: 'Avnet', careersUrl: 'https://www.avnet.com/americas/about-avnet/careers/' },
    { company: 'Booking Holdings', careersUrl: 'https://www.bookingholdings.com/careers/careers/' },
    { company: 'Booz Allen Hamilton', careersUrl: 'https://www.boozallen.com/careers.html' },
    { company: 'Broadcom', careersUrl: 'https://www.broadcom.com/company/careers' },
    { company: 'CDW', careersUrl: 'https://www.cdwjobs.com/' },
    { company: 'Chewy', careersUrl: 'https://careers.chewy.com/us/en' },
    { company: 'Cisco Systems', careersUrl: 'https://careers.cisco.com/global/en' },
    { company: 'Cognizant', careersUrl: 'https://careers.cognizant.com/' },
    { company: 'Concentrix', careersUrl: 'https://jobs.concentrix.com/' },
    { company: 'Corning', careersUrl: 'https://www.corning.com/worldwide/en/careers.html' },
    { company: 'Dell Technologies', careersUrl: 'https://enterpriseplatform.dell.com/hcmUI/CandidateExperience/en/sites/careers' },
    { company: 'DXC Technology', careersUrl: 'https://careers.dxc.com/' },
    { company: 'eBay', careersUrl: 'https://jobs.ebayinc.com/' },
    { company: 'Equinix', careersUrl: 'https://careers.equinix.com/' },
    { company: 'Expedia Group', careersUrl: 'https://careers.expediagroup.com/' },
    { company: 'Fidelity National Information Services', careersUrl: 'https://careers.fisglobal.com/us/en' },
    { company: 'Fiserv', careersUrl: 'https://careers.fiserv.com/us/en' },
    { company: 'Global Payments', careersUrl: 'https://jobs.globalpayments.com/' },
    { company: 'Hewlett Packard Enterprise', careersUrl: 'https://careers.hpe.com/us/en' },
    { company: 'IBM', careersUrl: 'https://www.ibm.com/careers' },
    { company: 'Intel', careersUrl: 'https://intel.wd1.myworkdayjobs.com/External/page/6042070b79e01001f04fa9b468070000' },
    { company: 'Intuit', careersUrl: 'https://www.intuit.com/careers/' },
    { company: 'Jabil', careersUrl: 'https://careers.jabil.com/' },
    { company: 'KLA', careersUrl: 'https://www.kla.com/careers' },
    { company: 'Kyndryl', careersUrl: 'https://www.kyndryl.com/us/en/careers' },
    { company: 'Lam Research', careersUrl: 'https://careers.lamresearch.com/careers' },
    { company: 'Leidos', careersUrl: 'https://careers.leidos.com/' },
    { company: 'Marvell Technology', careersUrl: '' },
    { company: 'Meta Platforms', careersUrl: 'https://www.metacareers.com/' },
    { company: 'Micron Technology', careersUrl: 'https://careers.micron.com/careers' },
    { company: 'Microsoft', careersUrl: 'https://careers.microsoft.com/v2/global/en/home.html' },
    { company: 'Motorola Solutions', careersUrl: 'https://www.motorolasolutions.com/en_us/about/careers.html' },
    { company: 'Netflix', careersUrl: 'https://jobs.netflix.com/' },
    { company: 'Nvidia', careersUrl: 'https://www.nvidia.com/en-us/about-nvidia/careers/' },
    { company: 'Oracle', careersUrl: 'https://www.oracle.com/careers/' },
    { company: 'Palo Alto Networks', careersUrl: 'https://jobs.paloaltonetworks.com/en' },
    { company: 'PayPal', careersUrl: 'https://careers.pypl.com/' },
    { company: 'Qualcomm', careersUrl: 'https://www.qualcomm.com/company/careers' },
    { company: 'Salesforce', careersUrl: 'https://www.salesforce.com/company/careers/' },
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
