/* Small values the Worker keeps between runs: OAuth tokens, cDot ID's alarm
   state and the providers' notices. */

export interface StateStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

export function d1State(db: D1Database, now: () => number): StateStore {
  return {
    async get(key) {
      const row = await db.prepare("SELECT value FROM state WHERE key = ?").bind(key).first<{ value: string }>();
      return row?.value ?? null;
    },
    async put(key, value) {
      await db
        .prepare(
          "INSERT INTO state (key, value, updated_at) VALUES (?, ?, ?) " +
            "ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        )
        .bind(key, value, now())
        .run();
    },
  };
}
