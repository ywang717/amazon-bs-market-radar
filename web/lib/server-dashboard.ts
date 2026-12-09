import { getD1, ensureSchema } from "./d1";
import { registerWorkerDb } from "./db-provider";
import { createD1DashboardStore } from "./dashboard-store";
import { loadLiveDashboard, registerDefaultDashboardStore } from "./live-dashboard-data";

// Worker-side wiring: pages keep importing loadLiveDashboard, but the D1 store
// is provided here so the browser bundle never touches cloudflare:workers.
registerWorkerDb({ getD1, ensureSchema } as never);

registerDefaultDashboardStore(async () => {
  const db = getD1();
  await ensureSchema(db);
  return createD1DashboardStore(db);
});

export * from "./live-dashboard-data";
