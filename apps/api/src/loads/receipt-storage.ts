import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { isLocalDev, LOCAL_STORAGE_REQUIRES_LOCAL_DEV } from "../config/env.js";

/**
 * Where the receipt photos live. Private: nothing here makes a public URL. Keys come from the API,
 * never from a request. The real provider is `[A CONFIRMAR]`.
 */
export abstract class ReceiptStorage {
  abstract put(key: string, photo: Buffer): Promise<void>;
  /** `null` when there is no photo under the key. */
  abstract get(key: string): Promise<Buffer | null>;
  /** Deleting a key with no photo is not an error (retention retries are idempotent). */
  abstract delete(key: string): Promise<void>;
}

/** A folder of the local machine, for development and tests only. */
export class LocalReceiptStorage extends ReceiptStorage {
  private readonly root: string;

  constructor(directory: string, env: { nodeEnv: unknown; databaseUrl: string }) {
    super();
    if (!isLocalDev(env.nodeEnv, env.databaseUrl)) {
      throw new Error(LOCAL_STORAGE_REQUIRES_LOCAL_DEV);
    }
    this.root = resolve(directory);
  }

  async put(key: string, photo: Buffer): Promise<void> {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    await writeFile(join(this.root, key), photo, { flag: "wx", mode: 0o600 });
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return await readFile(join(this.root, key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(join(this.root, key), { force: true });
  }
}
