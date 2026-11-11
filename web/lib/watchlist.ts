export const WATCHLIST_STORAGE_KEY = "amazon-bs-watchlist";

export function readWatchlist(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? [...new Set(parsed.filter((value): value is string => typeof value === "string"))] : [];
  } catch {
    return [];
  }
}

export function writeWatchlist(list: string[]) {
  try {
    localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify([...new Set(list)]));
  } catch {
    // Browser storage can be disabled or unavailable in private browsing.
  }
}
