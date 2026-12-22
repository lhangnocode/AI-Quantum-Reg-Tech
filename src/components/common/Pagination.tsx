"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Thanh phân trang gọn: "1–20 / 154 mã" + Trước / Trang x/y / Sau. Ẩn khi chỉ có một trang. */
export function Pagination({ page, pageCount, setPage, start, end, total, unit = "mã" }: {
  page: number; pageCount: number; setPage: (page: number) => void; start: number; end: number; total: number; unit?: string;
}) {
  if (pageCount <= 1) return null;
  return (
    <nav aria-label="Phân trang" className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-muted-foreground">
      <span>{start + 1}–{end} / {total} {unit}</span>
      <div className="flex items-center gap-1">
        <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Trang trước"><ChevronLeft /> Trước</Button>
        <span className="px-2 tabular-nums" aria-live="polite">Trang {page}/{pageCount}</span>
        <Button size="sm" variant="outline" disabled={page >= pageCount} onClick={() => setPage(page + 1)} aria-label="Trang sau">Sau <ChevronRight /></Button>
      </div>
    </nav>
  );
}
