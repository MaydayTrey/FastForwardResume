import type { Clock, OwnerId, SettingsRepository } from '../ports.ts';

/**
 * RR-44: the code that pairs the browser helper with this installation. The
 * local server refuses requests from anything but its own pages; the helper
 * is let in on its own routes only when it sends this code, which the person
 * copies from the Setup page into the helper once.
 */
const KEY = 'extensionPairing';

export interface PairingDeps {
  settings: SettingsRepository;
  clock: Clock;
  /** The installation's own owner: the code belongs to the installation, not to a person. */
  installation: OwnerId;
  random(): string;
}

const read = async (deps: PairingDeps) => {
  const held = await deps.settings.get(deps.installation, KEY);
  const code = (held as { code?: unknown } | undefined)?.code;
  return typeof code === 'string' && code.length >= 24 ? code : undefined;
};

/** The code, made on first use. */
export async function pairingCode(deps: PairingDeps): Promise<string> {
  const held = await read(deps);
  if (held) return held;
  return newPairingCode(deps);
}

/** A fresh code; the old one stops working at once. */
export async function newPairingCode(deps: PairingDeps): Promise<string> {
  const code = `${deps.random()}${deps.random()}`.replace(/-/g, '');
  await deps.settings.set(deps.installation, KEY, { code }, deps.clock());
  return code;
}

/** True only for the code held. Compared in full, whatever the lengths, so the time taken says nothing. */
export async function pairingMatches(deps: PairingDeps, offered: string | undefined): Promise<boolean> {
  const held = await read(deps);
  if (!held || typeof offered !== 'string') return false;
  let diff = held.length ^ offered.length;
  for (let i = 0; i < held.length; i += 1) diff |= held.charCodeAt(i) ^ (offered.charCodeAt(i) || 0);
  return diff === 0;
}
