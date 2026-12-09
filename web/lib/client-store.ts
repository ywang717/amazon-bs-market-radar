import type { CategoryKey } from "./catalog";
import type { Observation } from "./analytics";
import {
  normalizeObservationRow,
  normalizeProductMetadataRow,
  type CategoryDayRow,
  type DashboardStore,
  type ObservationRow,
  type ProductMetadataRow,
  type RawProductMetadataInput,
  type SnapshotRow,
} from "./dashboard-store";

type RawObservationInput = {
  market_date: string;
  category_key: CategoryKey;
  rank: number;
  asin: string;
  title: string;
  url: string;
  price: unknown;
  rating: unknown;
  reviews: unknown;
  has_discount?: unknown;
  discounts_json?: unknown;
};

export type ClientDashboardData = {
  snapshots: SnapshotRow[];
  categoryDays: CategoryDayRow[];
  observations: RawObservationInput[];
  productMetadata: RawProductMetadataInput[];
};

export async function loadClientDashboardData(base = "/data"): Promise<ClientDashboardData> {
  const names = ["snapshots", "category-days", "observations", "product-metadata"] as const;
  const responses = await Promise.all(names.map((name) => fetch(`${base}/${name}.json`, { cache: "no-cache" })));
  if (responses.some((response) => !response.ok)) throw new Error("dashboard data unavailable");
  const [snapshots, categoryDays, observations, productMetadata] = await Promise.all(responses.map((response) => response.json()));
  return { snapshots, categoryDays, observations, productMetadata } as ClientDashboardData;
}

// Same DashboardStore contract as the D1 implementation, so the dashboard
// helpers (and therefore every page) run unchanged in the browser.
export function createClientDashboardStore(data: ClientDashboardData): DashboardStore {
  const observations: ObservationRow[] = data.observations.map((row) => normalizeObservationRow(row as never));
  const metadata: ProductMetadataRow[] = data.productMetadata.map((row) => normalizeProductMetadataRow(row as never));
  const metadataByAsin = new Map(metadata.map((row) => [row.asin, row]));
  return {
    async listSnapshots() { return data.snapshots; },
    async listCategoryDays() { return data.categoryDays; },
    async listObservations() { return observations; },
    async listCategoryObservations(marketDate, categoryKey) {
      return observations.filter((row) => row.market_date === marketDate && row.category_key === categoryKey);
    },
    async listProductHistory(asin) {
      return observations.filter((row) => row.asin === asin);
    },
    async listProductMetadata() { return metadata; },
    async listProductMetadataByAsins(asins) {
      return asins.flatMap((asin) => metadataByAsin.get(asin) ?? []);
    },
  };
}
