import { describe, expect, it } from 'vitest';
import {
  acknowledgePrivacyNotice,
  CoreError,
  ensureLocalOwner,
  getApiKeyStatus,
  getLaunchCount,
  getPrivacyNotice,
  NOTICE_VERSION,
  readApiKey,
  recordLaunch,
  removeApiKey,
  setApiKey,
} from './index.ts';
import { memoryOwners, memorySecrets, memorySettings } from './testing.ts';

const NOW = new Date('2026-12-24T12:00:00.000Z');
const clock = () => NOW;
const OWNER = 'owner-1';
const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz-WXYZ';

describe('local owner', () => {
  it('is created once and reused', async () => {
    const owners = memoryOwners();
    let ids = 0;
    const first = await ensureLocalOwner(owners, clock, () => `id-${++ids}`);
    const second = await ensureLocalOwner(owners, clock, () => `id-${++ids}`);
    expect(first).toEqual({ id: 'id-1', createdAt: NOW });
    expect(second).toEqual(first);
  });
});

describe('API key (RR-5)', () => {
  it('reports no key at first', async () => {
    expect(await getApiKeyStatus(memorySecrets(), OWNER)).toEqual({
      configured: false,
      source: null,
      hint: null,
      savedAt: null,
      storedIn: 'memory',
    });
  });

  it('stores a key and only ever reports a masked hint', async () => {
    const secrets = memorySecrets();
    const status = await setApiKey(secrets, clock, OWNER, `  ${KEY}\n`);
    expect(status).toEqual({ configured: true, source: 'saved', hint: 'sk-ant-…WXYZ', savedAt: NOW, storedIn: 'memory' });
    expect(JSON.stringify(status)).not.toContain(KEY);
    expect(await readApiKey(secrets, OWNER)).toBe(KEY);
  });

  it('rejects text that is not a key and stores nothing', async () => {
    const secrets = memorySecrets();
    for (const bad of ['', 'hello', 'sk-ant-short', 'sk-proj-abcdefghijklmnopqrstuvwxyz', `${KEY} extra`]) {
      await expect(setApiKey(secrets, clock, OWNER, bad)).rejects.toBeInstanceOf(CoreError);
    }
    expect((await getApiKeyStatus(secrets, OWNER)).configured).toBe(false);
  });

  it('uses an environment key in preference to a saved one', async () => {
    const secrets = memorySecrets();
    await setApiKey(secrets, clock, OWNER, KEY);
    const fromEnvironment = 'sk-ant-api03-environmentKEYenvironmentKEY-ENVV';
    expect(await getApiKeyStatus(secrets, OWNER, fromEnvironment)).toMatchObject({ source: 'environment', hint: 'sk-ant-…ENVV' });
    expect(await readApiKey(secrets, OWNER, fromEnvironment)).toBe(fromEnvironment);
    expect(await readApiKey(secrets, OWNER, '  ')).toBe(KEY);
  });

  it('removes a key', async () => {
    const secrets = memorySecrets();
    await setApiKey(secrets, clock, OWNER, KEY);
    expect((await removeApiKey(secrets, OWNER)).configured).toBe(false);
    expect(await readApiKey(secrets, OWNER)).toBeUndefined();
  });

  it('keeps each owner\'s key separate', async () => {
    const secrets = memorySecrets();
    await setApiKey(secrets, clock, OWNER, KEY);
    expect((await getApiKeyStatus(secrets, 'someone-else')).configured).toBe(false);
  });
});

describe('privacy notice (RR-5)', () => {
  it('lists what is sent to the model provider', async () => {
    const notice = await getPrivacyNotice(memorySettings(), OWNER);
    expect(notice.acknowledgedAt).toBeNull();
    expect(notice.sentToProvider.map((i) => i.what)).toEqual(
      expect.arrayContaining(['Your resume text', 'Job listing text', 'Your API key']),
    );
    expect(notice.staysLocal.length).toBeGreaterThan(0);
  });

  it('records acknowledgement of the current version', async () => {
    const settings = memorySettings();
    const notice = await acknowledgePrivacyNotice(settings, clock, OWNER, NOTICE_VERSION);
    expect(notice.acknowledgedAt).toEqual(NOW);
    expect((await getPrivacyNotice(settings, OWNER)).acknowledgedAt).toEqual(NOW);
  });

  it('refuses acknowledgement of another version', async () => {
    await expect(acknowledgePrivacyNotice(memorySettings(), clock, OWNER, NOTICE_VERSION + 1)).rejects.toThrow(
      CoreError,
    );
  });

  it('treats an acknowledgement of an older version as not given', async () => {
    const settings = memorySettings();
    await settings.set(OWNER, 'privacyNoticeAcknowledgement', { version: NOTICE_VERSION - 1, at: NOW.toISOString() }, NOW);
    expect((await getPrivacyNotice(settings, OWNER)).acknowledgedAt).toBeNull();
  });
});

describe('launch count', () => {
  it('starts at zero and counts each launch', async () => {
    const settings = memorySettings();
    expect(await getLaunchCount(settings, OWNER)).toBe(0);
    await recordLaunch(settings, clock, OWNER);
    expect(await recordLaunch(settings, clock, OWNER)).toBe(2);
  });
});
