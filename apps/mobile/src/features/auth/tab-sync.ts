/** "Another tab may have changed the session; read it again." The listener gets no value. */
export type TabSync = { subscribe(listener: () => void): () => void };

/** Native has one process: nothing to sync. */
export const tabSync: TabSync | null = null;
