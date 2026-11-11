"use client";
import { useState } from "react";
import { readWatchlist, writeWatchlist, WATCHLIST_STORAGE_KEY } from "@/lib/watchlist";

function storedWatchlist() {
  try {
    return readWatchlist(localStorage.getItem(WATCHLIST_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function WatchlistButton({ asin }: { asin: string }) {
  const [saved, setSaved] = useState(() => typeof window !== "undefined" && storedWatchlist().includes(asin));
  const toggle = () => {
    const list = storedWatchlist();
    const next = saved ? list.filter((value) => value !== asin) : [...list, asin];
    writeWatchlist(next);
    setSaved(!saved);
  };
  return <button type="button" onClick={toggle} aria-pressed={saved}>{saved ? "已关注" : "关注产品"}</button>;
}
