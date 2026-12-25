import type { KitRepository, StoredKit } from './apply/ports.ts';
// In-memory stand-ins for the ports, for tests in any package.
import type { Owner, OwnerRepository, SecretStore, SettingsRepository, StoredSecret } from './ports.ts';

export function memoryOwners(): OwnerRepository {
  const owners: Owner[] = [];
  return {
    findFirst: async () => owners[0],
    create: async (owner) => void owners.push(owner),
    list: async () => [...owners],
    setName: async (id, name) => {
      const owner = owners.find((o) => o.id === id);
      if (owner) owner.name = name;
    },
  };
}

export function memorySettings(): SettingsRepository {
  const values = new Map<string, unknown>();
  return {
    get: async (ownerId, key) => values.get(`${ownerId}/${key}`),
    set: async (ownerId, key, value) => void values.set(`${ownerId}/${key}`, value),
  };
}

export function memorySecrets(): SecretStore {
  const values = new Map<string, StoredSecret>();
  return {
    get: async (ownerId, name) => values.get(`${ownerId}/${name}`),
    set: async (ownerId, name, secret) => void values.set(`${ownerId}/${name}`, secret),
    delete: async (ownerId, name) => void values.delete(`${ownerId}/${name}`),
    location: () => 'memory',
  };
}

// ---- Sprint 1 stand-ins ------------------------------------------------------

import type { ProfileRecord, Resume, Target } from '@ffr/records';
import { ModelFailure } from './model/ports.ts';
import type { ModelCallRecord, ModelCallRepository, ModelProvider, ModelRequest } from './model/ports.ts';
import type { FileStore, ProfileRepository, ResumeRepository, TextExtractor } from './resume/ports.ts';
import type { TargetRepository } from './roles/ports.ts';

export function memoryModelCalls(): ModelCallRepository & { records: ModelCallRecord[] } {
  const records: ModelCallRecord[] = [];
  const stored = new Map<string, ModelCallRecord>();
  const id = (ownerId: string, k: { task: string; promptVersion: number; schemaVersion: number; model: string; inputHash: string }) =>
    [ownerId, k.task, k.promptVersion, k.schemaVersion, k.model, k.inputHash].join('|');
  return {
    records,
    find: async (ownerId, key) => stored.get(id(ownerId, key)),
    save: async (ownerId, record) => {
      stored.set(id(ownerId, record), record);
      records.push(record);
    },
  };
}

/**
 * A scripted model. Each call takes the next reply: a value is returned as the
 * model's output, a ModelFailure is thrown. The last reply repeats.
 */
export function scriptedProvider(...replies: unknown[]): ModelProvider & { requests: ModelRequest[] } {
  const requests: ModelRequest[] = [];
  return {
    requests,
    async complete(request) {
      requests.push(request);
      const reply = replies[Math.min(requests.length - 1, replies.length - 1)];
      if (reply instanceof ModelFailure) throw reply;
      return { output: reply, model: request.model, inputTokens: 100, outputTokens: 50 };
    },
  };
}

export function memoryResumes(): ResumeRepository {
  let rows: { ownerId: string; resume: Resume }[] = [];
  const find = (ownerId: string, id: string) => rows.find((r) => r.ownerId === ownerId && r.resume.id === id);
  return {
    create: async (ownerId, resume) => void rows.push({ ownerId, resume }),
    get: async (ownerId, id) => find(ownerId, id)?.resume,
    latest: async (ownerId) => rows.filter((r) => r.ownerId === ownerId).at(-1)?.resume,
    makeCurrent: async (ownerId, id) => {
      const row = find(ownerId, id);
      if (row) rows = [...rows.filter((r) => r !== row), row];
    },
    updateText: async (ownerId, id, text, confirmedAt) => {
      const row = find(ownerId, id);
      if (row) row.resume = { ...row.resume, extractedText: text, textConfirmedAt: confirmedAt };
    },
  };
}

export function memoryProfiles(): ProfileRepository {
  const rows = new Map<string, ProfileRecord>();
  return {
    get: async (ownerId, resumeId) => rows.get(`${ownerId}/${resumeId}`),
    save: async (ownerId, record) => void rows.set(`${ownerId}/${record.resumeId}`, record),
  };
}

export function memoryTargets(): TargetRepository {
  const rows = new Map<string, Target>();
  return {
    get: async (ownerId) => rows.get(ownerId),
    save: async (ownerId, target) => void rows.set(ownerId, target),
  };
}

export function memoryFiles(): FileStore & { saved: string[] } {
  const saved: string[] = [];
  return {
    saved,
    save: async (ownerId, id, fileName) => {
      const path = `memory/${ownerId}/${id}/${fileName}`;
      saved.push(path);
      return path;
    },
  };
}

/** Treats every file as UTF-8 text. */
export const plainTextExtractor: TextExtractor = {
  extract: async (_kind, bytes) => new TextDecoder().decode(bytes),
};

// ---- Sprint 2 stand-ins ------------------------------------------------------

import type { ResumeSnapshot, ResumeVersion } from '@ffr/records';
import type {
  ApplicationRepository,
  CompanyRepository,
  PositionRepository,
  ResumeVersionRepository,
  SnapshotFiles,
  StoredApplication,
  StoredCompany,
  StoredPosition,
} from './tracker/ports.ts';

export function memoryVersions(): ResumeVersionRepository {
  let rows: { ownerId: string; version: ResumeVersion }[] = [];
  return {
    create: async (ownerId, version) => void rows.push({ ownerId, version }),
    update: async (ownerId, version) => {
      const row = rows.find((r) => r.ownerId === ownerId && r.version.id === version.id);
      if (row) row.version = version;
    },
    get: async (ownerId, id) => rows.find((r) => r.ownerId === ownerId && r.version.id === id)?.version,
    list: async (ownerId) => rows.filter((r) => r.ownerId === ownerId).map((r) => r.version).reverse(),
    delete: async (ownerId, id) => void (rows = rows.filter((r) => !(r.ownerId === ownerId && r.version.id === id))),
  };
}

export function memoryCompanies(): CompanyRepository {
  let rows: { ownerId: string; company: StoredCompany }[] = [];
  return {
    list: async (ownerId) => rows.filter((r) => r.ownerId === ownerId).map((r) => r.company),
    findByKey: async (ownerId, key) => rows.find((r) => r.ownerId === ownerId && r.company.key === key)?.company,
    create: async (ownerId, company) => void rows.push({ ownerId, company }),
    delete: async (ownerId, id) => void (rows = rows.filter((r) => !(r.ownerId === ownerId && r.company.id === id))),
  };
}

export function memoryPositions(): PositionRepository {
  let rows: { ownerId: string; position: StoredPosition }[] = [];
  return {
    list: async (ownerId) => rows.filter((r) => r.ownerId === ownerId).map((r) => r.position),
    findByKey: async (ownerId, companyId, key) =>
      rows.find((r) => r.ownerId === ownerId && r.position.companyId === companyId && r.position.key === key)?.position,
    create: async (ownerId, position) => void rows.push({ ownerId, position }),
    setTitleFamily: async (ownerId, id, titleFamily) => {
      const row = rows.find((r) => r.ownerId === ownerId && r.position.id === id);
      if (row) row.position = { ...row.position, titleFamily };
    },
    moveToCompany: async (ownerId, id, companyId) => {
      const row = rows.find((r) => r.ownerId === ownerId && r.position.id === id);
      if (row) row.position = { ...row.position, companyId };
    },
    delete: async (ownerId, id) => void (rows = rows.filter((r) => !(r.ownerId === ownerId && r.position.id === id))),
  };
}

export function memoryApplications(): ApplicationRepository {
  let rows: { ownerId: string; application: StoredApplication; snapshot: ResumeSnapshot }[] = [];
  const find = (ownerId: string, id: string) => rows.find((r) => r.ownerId === ownerId && r.application.id === id);
  const copy = (a: StoredApplication): StoredApplication => ({ ...a, stages: [...a.stages] });
  return {
    create: async (ownerId, application, snapshot, applied) =>
      void rows.push({
        ownerId,
        snapshot,
        application: {
          ...application,
          resume: { versionId: snapshot.versionId, versionName: snapshot.versionName, fileName: snapshot.fileName },
          stages: [applied],
        },
      }),
    update: async (ownerId, application) => {
      const row = find(ownerId, application.id);
      if (!row) return;
      row.application = {
        ...row.application,
        ...application,
        stages: row.application.stages.map((s) => (s.stage === 'applied' ? { ...s, occurredOn: application.appliedOn } : s)),
      };
    },
    get: async (ownerId, id) => {
      const row = find(ownerId, id);
      return row ? copy(row.application) : undefined;
    },
    list: async (ownerId) => rows.filter((r) => r.ownerId === ownerId).map((r) => copy(r.application)),
    delete: async (ownerId, id) => void (rows = rows.filter((r) => !(r.ownerId === ownerId && r.application.id === id))),
    addStage: async (ownerId, applicationId, stage) => void find(ownerId, applicationId)?.application.stages.push(stage),
    removeStage: async (ownerId, applicationId, stageId) => {
      const row = find(ownerId, applicationId);
      if (row) row.application.stages = row.application.stages.filter((s) => s.id !== stageId);
    },
    getSnapshot: async (ownerId, applicationId) => find(ownerId, applicationId)?.snapshot,
    repoint: async (ownerId, from, to) => {
      for (const row of rows) {
        if (row.ownerId === ownerId && row.application.positionId === from) row.application.positionId = to;
      }
    },
  };
}

export function memorySnapshotFiles(): SnapshotFiles & { kept: Set<string> } {
  const kept = new Set<string>();
  return {
    kept,
    copy: async (ownerId, _resumeId, fileName, applicationId) => {
      const path = `memory/${ownerId}/snapshots/${applicationId}/${fileName}`;
      kept.add(path);
      return path;
    },
    remove: async (ownerId, applicationId, fileName) =>
      void kept.delete(`memory/${ownerId}/snapshots/${applicationId}/${fileName}`),
  };
}

// ---- Sprint 3 stand-ins ------------------------------------------------------

import type { Board, CatalogueJob, Listing, ListingRequirements } from '@ffr/records';
import type { BoardRepository, CatalogueRepository, ListingRepository, RequirementsRepository } from './listings/ports.ts';
import type { HttpJson } from './listings/sources.ts';

export function memoryBoards(): BoardRepository {
  let rows: { ownerId: string; board: Board }[] = [];
  return {
    create: async (ownerId, board) => void rows.push({ ownerId, board }),
    get: async (ownerId, id) => rows.find((r) => r.ownerId === ownerId && r.board.id === id)?.board,
    list: async (ownerId) => rows.filter((r) => r.ownerId === ownerId).map((r) => r.board).sort((a, b) => a.company.localeCompare(b.company)),
    markFetched: async (ownerId, id, at) => {
      rows = rows.map((r) => (r.ownerId === ownerId && r.board.id === id ? { ...r, board: { ...r.board, lastFetchedAt: at } } : r));
    },
    markIndexed: async (ownerId, id, at, jobs) => {
      rows = rows.map((r) => (r.ownerId === ownerId && r.board.id === id ? { ...r, board: { ...r.board, indexedAt: at, indexedJobs: jobs } } : r));
    },
    delete: async (ownerId, id) => void (rows = rows.filter((r) => !(r.ownerId === ownerId && r.board.id === id))),
  };
}

export function memoryCatalogue(): CatalogueRepository {
  const rows = new Map<string, CatalogueJob & { seenAt: string }>();
  const prefix = (ownerId: string, boardId: string) => `${ownerId}|${boardId}|`;
  return {
    save: async (ownerId, boardId, jobs, seenAt) => {
      for (const job of jobs) {
        const key = prefix(ownerId, boardId) + job.path;
        const known = rows.get(key);
        rows.set(key, known ? { ...known, title: job.title, location: job.location, seenAt } : { ...job, seenAt });
      }
    },
    list: async (ownerId, boardId) => [...rows].filter(([k]) => k.startsWith(prefix(ownerId, boardId))).map(([, { seenAt: _seen, ...job }]) => job),
    removeUnseen: async (ownerId, boardId, before) => {
      for (const [key, job] of rows) if (key.startsWith(prefix(ownerId, boardId)) && job.seenAt < before) rows.delete(key);
      return [...rows.keys()].filter((k) => k.startsWith(prefix(ownerId, boardId))).length;
    },
  };
}

export function memoryKits(): KitRepository {
  const rows = new Map<string, StoredKit>();
  return {
    get: async (ownerId, listingId) => rows.get(`${ownerId}|${listingId}`),
    save: async (ownerId, kit) => void rows.set(`${ownerId}|${kit.listingId}`, kit),
    list: async (ownerId) => [...rows].filter(([k]) => k.startsWith(`${ownerId}|`)).map(([, v]) => v),
  };
}

export function memoryRequirements(): RequirementsRepository {
  const rows = new Map<string, ListingRequirements>();
  return {
    save: async (ownerId, record) => void rows.set(`${ownerId}|${record.listingId}`, record),
    get: async (ownerId, listingId) => rows.get(`${ownerId}|${listingId}`),
    list: async (ownerId) => [...rows].filter(([k]) => k.startsWith(`${ownerId}|`)).map(([, v]) => v),
  };
}

/** Answers each address from a table; an Error value is thrown. Records what was asked for. */
export function stubHttp(pages: Record<string, unknown>): HttpJson & { requests: string[] } {
  const requests: string[] = [];
  return {
    requests,
    async getJson(url, body, _keep) {
      // A POST is looked up by its address followed by a space and its JSON body.
      const key = body === undefined ? url : `${url} ${JSON.stringify(body)}`;
      requests.push(key);
      const page = pages[key];
      if (page === undefined) throw new Error('Not found (404).');
      if (page instanceof Error) throw page;
      return page;
    },
  };
}

export function memoryListings(): ListingRepository {
  let rows: { ownerId: string; listing: Listing; key: string }[] = [];
  return {
    create: async (ownerId, listing, key) => void rows.push({ ownerId, listing, key }),
    findByKey: async (ownerId, key) => rows.find((r) => r.ownerId === ownerId && r.key === key)?.listing,
    get: async (ownerId, id) => rows.find((r) => r.ownerId === ownerId && r.listing.id === id)?.listing,
    list: async (ownerId) => rows.filter((r) => r.ownerId === ownerId).map((r) => r.listing).reverse(),
    setSearch: async (ownerId, id, search) => {
      for (const r of rows) if (r.ownerId === ownerId && r.listing.id === id) r.listing = { ...r.listing, search };
    },
    delete: async (ownerId, id) => void (rows = rows.filter((r) => !(r.ownerId === ownerId && r.listing.id === id))),
  };
}
