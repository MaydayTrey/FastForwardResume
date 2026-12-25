/**
 * What the core needs from the outside world. Shells and the storage package
 * provide these; the core never touches SQL, files or the network itself.
 */

export type OwnerId = string;

export interface Owner {
  id: OwnerId;
  createdAt: Date;
  /** The person's name as the user typed it; empty for the first one until it is named (RR-52). */
  name?: string;
}

export interface OwnerRepository {
  /** The earliest-created owner, if any exists. */
  findFirst(): Promise<Owner | undefined>;
  create(owner: Owner): Promise<void>;
  /** Every owner, earliest first. */
  list(): Promise<Owner[]>;
  setName(id: OwnerId, name: string): Promise<void>;
}

export interface SettingsRepository {
  get(ownerId: OwnerId, key: string): Promise<unknown | undefined>;
  set(ownerId: OwnerId, key: string, value: unknown, at: Date): Promise<void>;
}

export interface StoredSecret {
  value: string;
  savedAt: Date;
}

/** Secrets are kept apart from the database so exports and migrations never carry them. */
export interface SecretStore {
  get(ownerId: OwnerId, name: string): Promise<StoredSecret | undefined>;
  set(ownerId: OwnerId, name: string, secret: StoredSecret): Promise<void>;
  delete(ownerId: OwnerId, name: string): Promise<void>;
  /** Where secrets are kept, for display to the user. */
  location(): string;
}

export type Clock = () => Date;
