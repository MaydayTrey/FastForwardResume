import type { CollectionProgress, Handlers, IndexProgress } from '@ffr/contract';
import {
  CoreError,
  answerObjection,
  useVersionResume,
  deleteVersion,
  getRoleSummary,
  writeRoleSummary,
  applicationsCsv,
  importApplications,
  addPerson,
  listPeople,
  renamePerson,
  switchPerson,
  getGapAnalysisStatus,
  getRoadmapStatus,
  previewVariant,
  listingMatches,
  getFocus,
  saveFocus,
  saveCustomVariant,
  removeCustomVariant,
  proposeAlternatives,
  completeMilestone,
  exportRoadmap,
  exportForMentor,
  tailorResume,
  saveTailoredVersion,
  getListingFreshness,
  assignUnsortedListings,
  removeSearchListings,
  moveListings,
  saveListingMaxAge,
  tidyListings,
  runRoadmapStep,
  chooseVariant,
  runAnalysisStep,
  chooseKitResume,
  confirmApplied,
  draftKitAnswers,
  getApplicantDetails,
  getInvestmentPlan,
  getKit,
  getParserView,
  listKitStates,
  saveApplicantDetails,
  saveInvestmentPlan,
  saveKitAnswers,
  acknowledgePrivacyNotice,
  addBoard,
  addListing,
  addStarterCompanies,
  buildCatalogue,
  getSourceKeyStatus,
  removeSourceKey,
  setAdzunaKey,
  setBrightDataKey,
  probeFields,
  runProbe,
  getHiredBaseline,
  runHiredBaseline,
  newPairingCode,
  pairingCode,
  planFillForPage,
  resumeFileForPage,
  saveFormAnswers,
  listFormAnswers,
  saveViewedPage,
  getCompanyPeople,
  runCompanyPeople,
  getCompanyView,
  getVersionRates,
  listCompanyEntries,
  setUsajobsKey,
  getStarterLists,
  collectListings,
  extractRequirements,
  getExtractionStatus,
  getListingRequirements,
  getPatternReport,
  listBoards,
  removeBoard,
  removeBoards,
  addStage,
  deleteListing,
  draftListingFromFile,
  draftListingFromText,
  findProvenResumes,
  getFollowUps,
  getOutcomeTree,
  importListings,
  listListings,
  chooseTitles,
  createVersion,
  deleteApplication,
  getSnapshot,
  getTrackerSettings,
  listApplications,
  listCompanies,
  listVersions,
  logApplication,
  mergeCompanies,
  removeStage,
  saveTrackerSettings,
  updateApplication,
  updateVersion,
  confirmResumeText,
  discoverTitles,
  extractProfile,
  getApiKeyStatus,
  getCurrentResume,
  getLaunchCount,
  getPrivacyNotice,
  getProfile,
  getTarget,
  readApiKey,
  removeApiKey,
  saveProfile,
  saveTarget,
  setApiKey,
  uploadResume,
} from '@ffr/core';
import type {
  PairingDeps,
  ResumeFileReader,
  AnalysisDeps,
  KitDeps,
  KitRepository,
  ApiKeyStatus,
  ApplicationRepository,
  Clock,
  BoardRepository,
  CatalogueRepository,
  CollectDeps,
  CompanyRepository,
  HttpJson,
  ListingDeps,
  RequirementsDeps,
  RequirementsRepository,
  ListingRepository,
  PositionRepository,
  ResumeVersionRepository,
  SnapshotFiles,
  TrackerDeps,
  VersionDeps,
  FileStore,
  ModelCallRepository,
  ModelDeps,
  ModelProvider,
  Owner,
  PrivacyNotice,
  ProfileRepository,
  ResumeDeps,
  ResumeRepository,
  OwnerRepository,
  SecretStore,
  SettingsRepository,
  TargetDeps,
  TargetRepository,
  TextExtractor,
} from '@ffr/core';

export interface RequestContext {
  owner: Owner;
}

export interface Dependencies {
  /** Needed to keep more than one person; without it the installation has one. */
  owners?: OwnerRepository;
  /** RR-44: the pairing code for the browser helper. Without it the helper cannot be paired. */
  pairing?: PairingDeps;
  settings: SettingsRepository;
  secrets: SecretStore;
  resumes: ResumeRepository;
  profiles: ProfileRepository;
  targets: TargetRepository;
  versions: ResumeVersionRepository;
  companies: CompanyRepository;
  positions: PositionRepository;
  applications: ApplicationRepository;
  listings: ListingRepository;
  boards: BoardRepository;
  catalogue: CatalogueRepository;
  requirements: RequirementsRepository;
  kits: KitRepository;
  /** Reads public job feeds. */
  http: HttpJson;
  modelCalls: ModelCallRepository;
  provider: ModelProvider;
  extractor: TextExtractor;
  files: FileStore & SnapshotFiles & Partial<ResumeFileReader>;
  clock: Clock;
  newId(): string;
  /** The value of ANTHROPIC_API_KEY, if set. Overrides a saved key. */
  environmentKey: () => string | undefined;
  model: string;
  appVersion: string;
  dataDirectory: string;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

const keyStatus = (s: ApiKeyStatus) => ({ ...s, savedAt: iso(s.savedAt) });
const notice = (n: PrivacyNotice) => ({ ...n, acknowledgedAt: iso(n.acknowledgedAt) });

/** Maps each contract route onto the core. No logic lives here. */
export function createHandlers(deps: Dependencies): Handlers<RequestContext> {
  const { settings, secrets, clock, environmentKey } = deps;
  const resumeDeps: ResumeDeps = {
    resumes: deps.resumes,
    profiles: deps.profiles,
    extractor: deps.extractor,
    files: deps.files,
    clock,
    newId: deps.newId,
  };
  const targetDeps: TargetDeps = { targets: deps.targets, clock };
  const versionDeps: VersionDeps = { versions: deps.versions, resumes: deps.resumes, clock, newId: deps.newId };
  const trackerDeps: TrackerDeps = {
    versions: deps.versions,
    companies: deps.companies,
    positions: deps.positions,
    applications: deps.applications,
    snapshotFiles: deps.files,
    settings,
    clock,
    newId: deps.newId,
  };
  const listingDeps: ListingDeps = { listings: deps.listings, targets: deps.targets, extractor: deps.extractor, clock, newId: deps.newId };
  // One collection at a time for each owner, kept in memory: a restart ends it, and what it had stored stays.
  const collections = new Map<string, { progress: CollectionProgress; stop: boolean }>();
  const IDLE: CollectionProgress = { state: 'idle', startedAt: null, done: 0, total: 0, current: '', added: 0, sources: [], report: null, error: '' };
  const catalogues = new Map<string, { progress: IndexProgress; stop: boolean }>();
  const NO_CATALOGUE: IndexProgress = { state: 'idle', startedAt: null, done: 0, total: 0, current: '', jobs: 0, failed: [], stopped: false, error: '' };
  const collectDeps: CollectDeps = { listings: deps.listings, boards: deps.boards, catalogue: deps.catalogue, targets: deps.targets, http: deps.http, settings, secrets, clock, newId: deps.newId };
  const requirementsDeps: RequirementsDeps = { listings: deps.listings, requirements: deps.requirements, targets: deps.targets };
  const kitDeps: KitDeps = {
    kits: deps.kits,
    listings: deps.listings,
    resumes: deps.resumes,
    profiles: deps.profiles,
    versions: deps.versions,
    applications: deps.applications,
    targets: deps.targets,
    settings,
    clock,
  };
  const freshnessDeps = { listings: deps.listings, targets: deps.targets, settings, clock, keptListingIds: async (ownerId: string) => (await deps.kits.list(ownerId)).map((k) => k.listingId) };
  const hiredDeps = { listings: deps.listings, targets: deps.targets, settings, http: deps.http, clock, hasBrightDataKey: async (ownerId: string) => (await getSourceKeyStatus(secrets, ownerId)).brightdata.configured };
  const companyDeps = { listings: deps.listings, requirements: deps.requirements, targets: deps.targets, settings, tracker: trackerDeps };
  const analysisDeps: AnalysisDeps = { resumes: deps.resumes, profiles: deps.profiles, targets: deps.targets, listings: deps.listings, requirements: deps.requirements, settings, clock };
  const fileOf = (input: { fileName: string; contentBase64: string }) => ({
    fileName: input.fileName,
    bytes: new Uint8Array(Buffer.from(input.contentBase64, 'base64')),
  });
  const modelDeps: ModelDeps = {
    provider: deps.provider,
    calls: deps.modelCalls,
    consent: async (ownerId) => (await getPrivacyNotice(settings, ownerId)).acknowledgedAt !== null,
    apiKey: (ownerId) => readApiKey(secrets, ownerId, environmentKey()),
    clock,
    newId: deps.newId,
    model: deps.model,
  };

  const peopleDeps = () => {
    if (!deps.owners) throw new CoreError('invalid_settings', 'This installation keeps one person only.');
    return { owners: deps.owners, settings, clock, newId: deps.newId };
  };

  return {
    listPeople: async (_input, { owner }) => ({ people: deps.owners ? await listPeople(peopleDeps()) : [{ id: owner.id, name: owner.name?.trim() || 'Person 1', current: true }] }),
    addPerson: async ({ name }) => ({ people: await addPerson(peopleDeps(), name) }),
    switchPerson: async ({ id }) => ({ people: await switchPerson(peopleDeps(), id) }),
    renamePerson: async ({ id, name }) => ({ people: await renamePerson(peopleDeps(), id, name) }),
    getStatus: async (_input, { owner }) => ({
      appVersion: deps.appVersion,
      dataCreatedAt: owner.createdAt.toISOString(),
      dataDirectory: deps.dataDirectory,
      launchCount: await getLaunchCount(settings, owner.id),
      model: deps.model,
    }),
    getPrivacyNotice: async (_input, { owner }) => notice(await getPrivacyNotice(settings, owner.id)),
    acknowledgePrivacyNotice: async ({ version }, { owner }) =>
      notice(await acknowledgePrivacyNotice(settings, clock, owner.id, version)),
    getApiKeyStatus: async (_input, { owner }) => keyStatus(await getApiKeyStatus(secrets, owner.id, environmentKey())),
    setApiKey: async ({ apiKey }, { owner }) =>
      keyStatus(await setApiKey(secrets, clock, owner.id, apiKey, environmentKey())),
    removeApiKey: async (_input, { owner }) => keyStatus(await removeApiKey(secrets, owner.id, environmentKey())),

    uploadResume: ({ fileName, contentBase64 }, { owner }) =>
      uploadResume(resumeDeps, owner.id, { fileName, bytes: new Uint8Array(Buffer.from(contentBase64, 'base64')) }),
    getResume: async (_input, { owner }) => ({ resume: (await getCurrentResume(resumeDeps, owner.id)) ?? null }),
    confirmResumeText: ({ resumeId, text }, { owner }) => confirmResumeText(resumeDeps, owner.id, resumeId, text),
    getProfile: async (_input, { owner }) => {
      const resume = await getCurrentResume(resumeDeps, owner.id);
      return { profile: resume ? ((await getProfile(resumeDeps, owner.id, resume.id)) ?? null) : null };
    },
    extractProfile: ({ resumeId }, { owner }) => extractProfile(resumeDeps, modelDeps, owner.id, resumeId),
    saveProfile: ({ resumeId, data }, { owner }) => saveProfile(resumeDeps, owner.id, resumeId, data),

    getTarget: async (_input, { owner }) => ({ target: (await getTarget(targetDeps, owner.id)) ?? null }),
    saveTarget: (input, { owner }) => saveTarget(targetDeps, owner.id, input),
    discoverTitles: (_input, { owner }) => discoverTitles(targetDeps, modelDeps, owner.id),
    getRoleSummary: async (_input, { owner }) => ({ summary: await getRoleSummary({ targets: deps.targets, settings }, owner.id) }),
    writeRoleSummary: async (_input, { owner }) => ({ summary: await writeRoleSummary({ targets: deps.targets, settings, clock }, modelDeps, owner.id) }),
    chooseTitles: ({ titles }, { owner }) => chooseTitles(targetDeps, owner.id, titles),

    listResumeVersions: async (_input, { owner }) => ({ versions: await listVersions(versionDeps, owner.id) }),
    createResumeVersion: (input, { owner }) => createVersion(versionDeps, owner.id, input),
    useResumeVersion: ({ versionId }, { owner }) => useVersionResume(versionDeps, owner.id, versionId),
    deleteResumeVersion: async ({ versionId }, { owner }) => {
      await deleteVersion(versionDeps, owner.id, versionId);
      return { deleted: true as const };
    },
    updateResumeVersion: (input, { owner }) => updateVersion(versionDeps, owner.id, input),
    listApplications: async (_input, { owner }) => ({ applications: await listApplications(trackerDeps, owner.id) }),
    logApplication: (input, { owner }) => logApplication(trackerDeps, owner.id, input),
    exportApplications: async (_input, { owner }) => {
      const applications = await listApplications(trackerDeps, owner.id);
      return { csv: applicationsCsv(applications), fileName: `applications-${clock().toISOString().slice(0, 10)}.csv`, count: applications.length };
    },
    importApplications: ({ csv, resumeVersionId }, { owner }) => importApplications(trackerDeps, owner.id, csv, resumeVersionId),
    updateApplication: (input, { owner }) => updateApplication(trackerDeps, owner.id, input),
    deleteApplication: async ({ applicationId }, { owner }) => {
      await deleteApplication(trackerDeps, owner.id, applicationId);
      return { deleted: true as const };
    },
    addStage: (input, { owner }) => addStage(trackerDeps, owner.id, input),
    removeStage: (input, { owner }) => removeStage(trackerDeps, owner.id, input),
    getResumeSnapshot: ({ applicationId }, { owner }) => getSnapshot(trackerDeps, owner.id, applicationId),
    listCompanies: async (_input, { owner }) => ({ companies: await listCompanies(trackerDeps, owner.id) }),
    mergeCompanies: async (input, { owner }) => ({ companies: await mergeCompanies(trackerDeps, owner.id, input) }),
    getTrackerSettings: (_input, { owner }) => getTrackerSettings(trackerDeps, owner.id),
    saveTrackerSettings: (input, { owner }) => saveTrackerSettings(trackerDeps, owner.id, input),

    getOutcomeTree: (filter, { owner }) => getOutcomeTree(trackerDeps, owner.id, filter),
    findProvenResumes: ({ query }, { owner }) => findProvenResumes(trackerDeps, owner.id, query),
    getFollowUps: (_input, { owner }) => getFollowUps(trackerDeps, owner.id),

    listListings: async (_input, { owner }) => ({ listings: await listListings(listingDeps, owner.id), kits: await listKitStates(kitDeps, owner.id) }),
    draftListingFromText: async ({ text }) => draftListingFromText(text),
    draftListingFromFile: (input) => draftListingFromFile(listingDeps, fileOf(input)),
    addListing: (input, { owner }) => addListing(listingDeps, owner.id, input),
    importListings: (input, { owner }) => importListings(listingDeps, owner.id, fileOf(input)),
    deleteListing: async ({ listingId }, { owner }) => {
      await deleteListing(listingDeps, owner.id, listingId);
      return { deleted: true as const };
    },

    listBoards: async (_input, { owner }) => ({ boards: await listBoards(collectDeps, owner.id) }),
    addBoard: ({ url }, { owner }) => addBoard(collectDeps, owner.id, url),
    removeBoard: async ({ boardId }, { owner }) => {
      await removeBoard(collectDeps, owner.id, boardId);
      return { deleted: true as const };
    },
    listCompanyInsights: async (_input, { owner }) => ({ companies: await listCompanyEntries(companyDeps, owner.id), role: (await deps.targets.get(owner.id))?.title ?? '' }),
    getCompanyInsight: async ({ company, role }, { owner }) => ({ ...(await getCompanyView(companyDeps, owner.id, company, role)), people: await getCompanyPeople(hiredDeps, owner.id, company) }),
    // One capped request to Bright Data, only on the user's click.
    gatherCompanyPeople: async ({ company, role }, { owner }) => {
      const people = await runCompanyPeople(hiredDeps, owner.id, company);
      return { ...(await getCompanyView(companyDeps, owner.id, company, role)), people };
    },
    getVersionRates: (_input, { owner }) => getVersionRates(companyDeps, owner.id),
    getHiredBaseline: (_input, { owner }) => getHiredBaseline(hiredDeps, owner.id),
    runHiredBaseline: (_input, { owner }) => runHiredBaseline(hiredDeps, owner.id),
    probeHiredFields: async () => ({ fields: await probeFields(deps.http) }),
    probeHired: ({ conditions }) => runProbe(deps.http, conditions),
    getSourceKeys: (_input, { owner }) => getSourceKeyStatus(secrets, owner.id),
    setUsajobsKey: (input, { owner }) => setUsajobsKey(secrets, clock, owner.id, input),
    setAdzunaKey: (input, { owner }) => setAdzunaKey(secrets, clock, owner.id, input),
    setBrightDataKey: (input, { owner }) => setBrightDataKey(secrets, clock, owner.id, input),
    removeSourceKey: ({ source }, { owner }) => removeSourceKey(secrets, owner.id, source),
    getStarterLists: async (_input, { owner }) => ({ lists: await getStarterLists(collectDeps, owner.id) }),
    removeBoards: ({ listId }, { owner }) => removeBoards(collectDeps, owner.id, listId),
    addStarterCompanies: ({ listId }, { owner }) => addStarterCompanies(collectDeps, owner.id, listId),
    collectListings: (input, { owner }) => collectListings(collectDeps, owner.id, input),
    startCatalogue: async (_input, { owner }) => {
      const running = catalogues.get(owner.id);
      if (running?.progress.state === 'running') return running.progress;
      const job: { progress: IndexProgress; stop: boolean } = { progress: { ...NO_CATALOGUE, state: 'running', startedAt: clock().toISOString() }, stop: false };
      catalogues.set(owner.id, job);
      // Carries on after this request has answered; the page asks for progress.
      void buildCatalogue(collectDeps, owner.id, {
        shouldStop: () => job.stop,
        onProgress: (p) => {
          job.progress = { ...job.progress, ...p };
        },
      }).then(
        (result) => {
          job.progress = { ...job.progress, ...result, state: 'done' };
        },
        (err: unknown) => {
          job.progress = { ...job.progress, state: 'failed', current: '', error: (err instanceof Error ? err.message : 'Cataloguing failed.').slice(0, 300) };
        },
      );
      return job.progress;
    },
    getCatalogueProgress: async (_input, { owner }) => catalogues.get(owner.id)?.progress ?? NO_CATALOGUE,
    stopCatalogue: async (_input, { owner }) => {
      const job = catalogues.get(owner.id);
      if (job) job.stop = true;
      return job?.progress ?? NO_CATALOGUE;
    },
    startCollection: async (input, { owner }) => {
      const running = collections.get(owner.id);
      if (running?.progress.state === 'running') return running.progress;
      const job: { progress: CollectionProgress; stop: boolean } = {
        progress: { state: 'running', startedAt: clock().toISOString(), done: 0, total: 0, current: '', added: 0, sources: [], report: null, error: '' },
        stop: false,
      };
      collections.set(owner.id, job);
      // The run carries on after this request has answered; the page asks for progress.
      void collectListings(collectDeps, owner.id, {
        ...input,
        shouldStop: () => job.stop,
        onProgress: (p) => {
          job.progress = { ...job.progress, done: p.done, total: p.total, current: p.current, added: p.added, sources: p.sources };
        },
      }).then(
        (report) => {
          job.progress = { ...job.progress, state: 'done', current: '', done: report.sources.length, added: report.added, sources: report.sources, report };
        },
        (err: unknown) => {
          job.progress = { ...job.progress, state: 'failed', current: '', error: (err instanceof Error ? err.message : 'The collection failed.').slice(0, 300) };
        },
      );
      return job.progress;
    },
    getCollectionProgress: async (_input, { owner }) => collections.get(owner.id)?.progress ?? IDLE,
    stopCollection: async (_input, { owner }) => {
      const job = collections.get(owner.id);
      if (job) job.stop = true;
      return job?.progress ?? IDLE;
    },

    getExtractionStatus: (_input, { owner }) => getExtractionStatus(requirementsDeps, modelDeps, owner.id),
    extractRequirements: (input, { owner }) => extractRequirements(requirementsDeps, modelDeps, owner.id, input),
    getListingRequirements: async ({ listingId }, { owner }) => ({
      requirements: (await getListingRequirements(requirementsDeps, owner.id, listingId)) ?? null,
    }),
    getPatternReport: ({ title }, { owner }) => getPatternReport(requirementsDeps, owner.id, title),

    getGapAnalysis: (_input, { owner }) => getGapAnalysisStatus(analysisDeps, modelDeps, owner.id),
    answerObjection: async (input, { owner }) => ({ analysis: await answerObjection(analysisDeps, owner.id, input) }),
    runAnalysisStep: ({ step, competition, rival, rivalCompany }, { owner }) => runAnalysisStep(analysisDeps, modelDeps, owner.id, step, competition, rival, rivalCompany),

    getParserView: ({ resumeId }, { owner }) => getParserView(resumeDeps, owner.id, resumeId),
    getRoadmap: (_input, { owner }) => getRoadmapStatus(analysisDeps, modelDeps, owner.id),
    runRoadmapStep: (input, { owner }) => runRoadmapStep(analysisDeps, modelDeps, owner.id, input),
    chooseVariant: ({ variantId }, { owner }) => chooseVariant(analysisDeps, owner.id, variantId),
    getFocus: (_input, { owner }) => getFocus(analysisDeps, owner.id),
    saveFocus: ({ listingId }, { owner }) => saveFocus(analysisDeps, owner.id, listingId),
    listingMatches: ({ additionIds }, { owner }) => listingMatches(analysisDeps, owner.id, additionIds),
    previewVariant: ({ additionIds }, { owner }) => previewVariant(analysisDeps, owner.id, additionIds),
    saveCustomVariant: (input, { owner }) => saveCustomVariant(analysisDeps, owner.id, input),
    removeCustomVariant: ({ variantId }, { owner }) => removeCustomVariant(analysisDeps, owner.id, variantId),
    proposeAlternatives: ({ additionId }, { owner }) => proposeAlternatives(analysisDeps, modelDeps, owner.id, additionId),
    completeMilestone: (input, { owner }) => completeMilestone({ ...analysisDeps, versions: deps.versions, newId: deps.newId }, owner.id, input),
    exportForMentor: (_input, { owner }) => exportForMentor(analysisDeps, owner.id),
    exportRoadmap: ({ variantId }, { owner }) => exportRoadmap(analysisDeps, owner.id, variantId),
    tailorResume: ({ listingId }, { owner }) => tailorResume({ ...versionDeps, listings: deps.listings }, modelDeps, owner.id, listingId),
    saveTailoredVersion: (input, { owner }) => saveTailoredVersion({ ...versionDeps, listings: deps.listings }, owner.id, input),
    assignUnsortedListings: ({ to }, { owner }) => assignUnsortedListings(freshnessDeps, owner.id, to),
    moveListings: (input, { owner }) => moveListings(freshnessDeps, owner.id, input),
    removeSearchListings: ({ search }, { owner }) => removeSearchListings(freshnessDeps, owner.id, search),
    getListingFreshness: (_input, { owner }) => getListingFreshness(freshnessDeps, owner.id),
    saveListingMaxAge: ({ maxAgeDays }, { owner }) => saveListingMaxAge(freshnessDeps, owner.id, maxAgeDays),
    tidyListings: (input, { owner }) => tidyListings(freshnessDeps, owner.id, input),
    getInvestmentPlan: (_input, { owner }) => getInvestmentPlan(kitDeps, owner.id),
    saveInvestmentPlan: (input, { owner }) => saveInvestmentPlan(kitDeps, owner.id, input),

    getHelperPairing: async ({ renew }) => {
      if (!deps.pairing) throw new CoreError('invalid_settings', 'The browser helper is not available in this setup.');
      return { code: renew ? await newPairingCode(deps.pairing) : await pairingCode(deps.pairing) };
    },
    // Local and by rule: the form's labels in, the values to place out. No model, nothing sent on.
    planFormFill: (input, { owner }) => planFillForPage(kitDeps, owner.id, input),
    saveViewedListing: async (input, { owner }) => {
      const { listing, duplicate } = await saveViewedPage(listingDeps, owner.id, input);
      return { saved: listing !== null, duplicate, title: listing?.title ?? '', company: listing?.company ?? '' };
    },
    getResumeForPage: async ({ url }, { owner }) => {
      const read = deps.files.read?.bind(deps.files) ?? (async () => undefined);
      const { file, what, why } = await resumeFileForPage({ ...kitDeps, resumeFiles: { read } }, owner.id, url);
      const mime = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', text: 'text/plain' };
      return { fileName: file?.fileName ?? '', mime: file ? mime[file.kind] : '', base64: file ? Buffer.from(file.bytes).toString('base64') : '', what, why };
    },
    saveFormAnswers: async ({ answers }, { owner }) => ({ answers: await saveFormAnswers(kitDeps, owner.id, answers) }),
    listFormAnswers: async (_input, { owner }) => ({ answers: await listFormAnswers(kitDeps, owner.id) }),
    getApplicantDetails: (_input, { owner }) => getApplicantDetails(kitDeps, owner.id),
    saveApplicantDetails: (input, { owner }) => saveApplicantDetails(kitDeps, owner.id, input),
    getKit: ({ listingId }, { owner }) => getKit(kitDeps, owner.id, listingId),
    draftKitAnswers: ({ listingId }, { owner }) => draftKitAnswers(kitDeps, modelDeps, owner.id, listingId),
    saveKitAnswers: (input, { owner }) => saveKitAnswers(kitDeps, owner.id, input),
    chooseKitResume: (input, { owner }) => chooseKitResume(kitDeps, owner.id, input),
    confirmApplied: (input, { owner }) => confirmApplied(kitDeps, trackerDeps, owner.id, input),
  };
}
