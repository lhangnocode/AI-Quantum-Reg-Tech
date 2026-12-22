"use client";

import { useRouter } from "next/navigation";
import { SearchableSelect } from "@/components/common/SearchableSelect";

/** Chọn doanh nghiệp theo nhóm ngành, có ô gõ tìm theo mã/tên/ngành (154 mã). */
export function TickerPicker({ current, basePath, companies, label = "Chọn doanh nghiệp" }: {
  current: string;
  basePath: "/company" | "/report";
  companies: { ticker: string; name: string; industryGroup?: string }[];
  label?: string;
}) {
  const router = useRouter();
  const options = [...companies]
    .sort((a, b) => (a.industryGroup ?? "Khác").localeCompare(b.industryGroup ?? "Khác", "vi") || a.ticker.localeCompare(b.ticker))
    .map((c) => ({ value: c.ticker, label: `${c.ticker} – ${c.name}`, group: c.industryGroup ?? "Khác" }));
  return (
    <div className="flex items-center gap-2 text-xs font-medium">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <SearchableSelect
        value={current}
        onChange={(ticker) => router.push(`${basePath}/${ticker}`)}
        options={options}
        label={label}
        searchPlaceholder="Gõ mã, tên hoặc ngành…"
        className="w-[min(420px,70vw)]"
      />
    </div>
  );
}
