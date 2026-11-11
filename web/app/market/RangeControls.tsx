"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
export function RangeControls({ dates, start, end }: { dates: string[]; start: string; end: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const invalidOrder = Boolean(start && end && start > end);
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params.toString());
    next.set(key, value);
    if (key === "range_end") next.set("date", value);
    router.push(`${pathname}?${next.toString()}`, { scroll: false });
  };
  return <div className="rangeDateControls">
    <label>开始日期<select aria-invalid={invalidOrder} value={start} onChange={(event) => set("range_start", event.target.value)}>{dates.map((date) => <option key={date}>{date}</option>)}</select></label>
    <label>结束日期<select aria-invalid={invalidOrder} value={end} onChange={(event) => set("range_end", event.target.value)}>{dates.map((date) => <option key={date}>{date}</option>)}</select></label>
    {invalidOrder && <p className="rangeDateError" role="alert" aria-live="polite">开始日期不能晚于结束日期</p>}
  </div>;
}
