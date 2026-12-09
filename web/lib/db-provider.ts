// Worker-only D1 access is registered once at startup (see lib/server-dashboard.ts)
// so modules shared with the browser bundle never import cloudflare:workers.
// Types only: nothing from the Worker runtime is imported here, so the browser
// bundle stays free of cloudflare:workers.
export type WorkerDb = {
  getD1: () => D1Database;
  ensureSchema: (db: D1Database) => Promise<void>;
};

let provider: WorkerDb | null = null;

export function registerWorkerDb(next: WorkerDb) {
  provider = next;
}

export function getWorkerDb(): WorkerDb {
  if (!provider) throw new Error("Worker database is not configured");
  return provider;
}
