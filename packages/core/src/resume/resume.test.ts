import { describe, expect, it } from 'vitest';
import type { Profile } from '@ffr/records';
import { memoryFiles, memoryModelCalls, memoryProfiles, memoryResumes, plainTextExtractor, scriptedProvider } from '../testing.ts';
import type { ModelDeps } from '../model/runModelTask.ts';
import {
  confirmResumeText,
  detectKind,
  extractProfile,
  getCurrentResume,
  getProfile,
  normaliseText,
  saveProfile,
  uploadResume,
} from './resume.ts';
import type { ResumeDeps } from './resume.ts';

const OWNER = 'owner-1';
const NOW = new Date('2026-12-24T12:00:00.000Z');
const bytes = (s: string) => new TextEncoder().encode(s);
const RESUME_TEXT = 'Ada Lovelace\nada@example.com\n\nEducation\nBSc Mathematics, University of London, 2027';

export const PROFILE: Profile = {
  contact: { name: 'Ada Lovelace', email: 'ada@example.com', phone: '', location: '', links: [] },
  summary: '',
  education: [{ institution: 'University of London', credential: 'BSc', field: 'Mathematics', startDate: '', endDate: '2027', details: [] }],
  experience: [],
  projects: [{ name: 'Analytical Engine notes', description: 'Annotated translation.', technologies: [], highlights: [] }],
  skills: [{ name: 'Python', category: 'Languages' }],
  certifications: [],
};

function setup() {
  let ids = 0;
  const files = memoryFiles();
  const deps: ResumeDeps = {
    resumes: memoryResumes(),
    profiles: memoryProfiles(),
    extractor: plainTextExtractor,
    files,
    clock: () => NOW,
    newId: () => `00000000-0000-4000-8000-00000000000${++ids}`,
  };
  const provider = scriptedProvider(PROFILE);
  const model: ModelDeps = {
    provider,
    calls: memoryModelCalls(),
    consent: async () => true,
    apiKey: async () => 'test-key',
    clock: () => NOW,
    newId: () => `call-${++ids}`,
    model: 'model-a',
  };
  return { deps, files, provider, model };
}

describe('file type detection', () => {
  it('recognises PDF by content, DOCX by content and name, text by name', () => {
    expect(detectKind('cv.pdf', bytes('%PDF-1.7 ...'))).toBe('pdf');
    expect(detectKind('renamed.txt', bytes('%PDF-1.7 ...'))).toBe('pdf');
    expect(detectKind('cv.docx', new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0]))).toBe('docx');
    expect(detectKind('cv.txt', bytes('plain'))).toBe('text');
  });

  it('rejects other files', () => {
    expect(detectKind('archive.zip', new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBeUndefined();
    expect(detectKind('cv.doc', bytes('old word'))).toBeUndefined();
    expect(detectKind('photo.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeUndefined();
    expect(detectKind('binary.txt', new Uint8Array([65, 0, 66]))).toBeUndefined();
  });
});

describe('normaliseText', () => {
  it('tidies whitespace without changing words', () => {
    expect(normaliseText('  A\tB\u00a0C  \r\n\r\n\r\n\r\nD ')).toBe('A B C\n\nD');
  });
});

describe('resume upload (RR-2)', () => {
  it('extracts the text, keeps the original and leaves the text unconfirmed', async () => {
    const { deps, files } = setup();
    const resume = await uploadResume(deps, OWNER, { fileName: 'ada.txt', bytes: bytes(RESUME_TEXT) });
    expect(resume).toMatchObject({ fileName: 'ada.txt', kind: 'text', extractedText: RESUME_TEXT, textConfirmedAt: null });
    expect(files.saved).toEqual([`memory/${OWNER}/${resume.id}/ada.txt`]);
    expect(await getCurrentResume(deps, OWNER)).toEqual(resume);
    expect(await getCurrentResume(deps, 'someone-else')).toBeUndefined();
  });

  it('refuses unsupported, oversized and empty files, storing nothing', async () => {
    const { deps, files } = setup();
    await expect(uploadResume(deps, OWNER, { fileName: 'cv.doc', bytes: bytes('x'.repeat(100)) })).rejects.toMatchObject({ code: 'unsupported_file' });
    await expect(uploadResume(deps, OWNER, { fileName: 'cv.txt', bytes: new Uint8Array(5 * 1024 * 1024 + 1).fill(65) })).rejects.toMatchObject({ code: 'file_too_large' });
    await expect(uploadResume(deps, OWNER, { fileName: 'cv.txt', bytes: bytes('   \n ') })).rejects.toMatchObject({ code: 'no_text_found' });
    expect(files.saved).toEqual([]);
    expect(await getCurrentResume(deps, OWNER)).toBeUndefined();
  });

  it('reports a file that cannot be read', async () => {
    const { deps } = setup();
    const broken = { ...deps, extractor: { extract: async () => { throw new Error('corrupt'); } } };
    await expect(uploadResume(broken, OWNER, { fileName: 'cv.pdf', bytes: bytes('%PDF-broken') })).rejects.toMatchObject({ code: 'unsupported_file' });
  });

  it('lets the user correct and confirm the text', async () => {
    const { deps } = setup();
    const resume = await uploadResume(deps, OWNER, { fileName: 'ada.txt', bytes: bytes(RESUME_TEXT) });
    const confirmed = await confirmResumeText(deps, OWNER, resume.id, `${RESUME_TEXT}\nSkills: Python`);
    expect(confirmed.textConfirmedAt).toBe(NOW.toISOString());
    expect(confirmed.extractedText).toContain('Skills: Python');
    await expect(confirmResumeText(deps, 'someone-else', resume.id, RESUME_TEXT)).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('structured profile (RR-3)', () => {
  it('needs confirmed text first', async () => {
    const { deps, model, provider } = setup();
    const resume = await uploadResume(deps, OWNER, { fileName: 'ada.txt', bytes: bytes(RESUME_TEXT) });
    await expect(extractProfile(deps, model, OWNER, resume.id)).rejects.toMatchObject({ code: 'text_not_confirmed' });
    expect(provider.requests).toHaveLength(0);
  });

  it('separates education, experience, projects and skills, sending only the resume text', async () => {
    const { deps, model, provider } = setup();
    const resume = await uploadResume(deps, OWNER, { fileName: 'ada.txt', bytes: bytes(RESUME_TEXT) });
    await confirmResumeText(deps, OWNER, resume.id, RESUME_TEXT);
    const record = await extractProfile(deps, model, OWNER, resume.id);

    expect(record).toMatchObject({ resumeId: resume.id, origin: 'extracted', data: PROFILE });
    expect(Object.keys(record.data)).toEqual(expect.arrayContaining(['education', 'experience', 'projects', 'skills']));
    expect(provider.requests[0]!.prompt).toContain(RESUME_TEXT);
    expect(provider.requests[0]!.prompt).not.toContain('ada.txt');
    expect(await getProfile(deps, OWNER, resume.id)).toEqual(record);
  });

  it('reads an unchanged resume only once (extract once)', async () => {
    const { deps, model, provider } = setup();
    const resume = await uploadResume(deps, OWNER, { fileName: 'ada.txt', bytes: bytes(RESUME_TEXT) });
    await confirmResumeText(deps, OWNER, resume.id, RESUME_TEXT);
    await extractProfile(deps, model, OWNER, resume.id);
    await extractProfile(deps, model, OWNER, resume.id);
    expect(provider.requests).toHaveLength(1);
  });

  it('saves corrections and rejects a profile that breaks the limits', async () => {
    const { deps, model } = setup();
    const resume = await uploadResume(deps, OWNER, { fileName: 'ada.txt', bytes: bytes(RESUME_TEXT) });
    await confirmResumeText(deps, OWNER, resume.id, RESUME_TEXT);
    await extractProfile(deps, model, OWNER, resume.id);

    const edited = { ...PROFILE, skills: [...PROFILE.skills, { name: 'SQL', category: 'Languages' }] };
    const saved = await saveProfile(deps, OWNER, resume.id, edited);
    expect(saved).toMatchObject({ origin: 'edited', data: edited });
    expect((await getProfile(deps, OWNER, resume.id))?.data.skills).toHaveLength(2);

    await expect(saveProfile(deps, OWNER, resume.id, { ...PROFILE, summary: 'x'.repeat(2000) })).rejects.toThrow();
    await expect(saveProfile(deps, 'someone-else', resume.id, PROFILE)).rejects.toMatchObject({ code: 'not_found' });
  });
});
