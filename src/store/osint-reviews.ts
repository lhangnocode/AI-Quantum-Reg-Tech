"use client";

import { create } from "zustand";
import { canonicalUrl } from "@/lib/osint-url";
import type { OsintFinding } from "@/store/osint-scans";

/** Sự kiện OSINT đã duyệt và lưu trong cơ sở dữ liệu (GET/POST/DELETE /api/osint/reviews). */
export type SavedOsintReview = {
  ticker: string; url: string; title: string; source: string; category: string | null; authority: string | null;
  amountText: string | null; quote: string | null; eventDate: string | null; decisionYear: number;
  status: "verified" | "rejected"; level: number | null; reviewerEmail: string | null; updatedAt: string; exportedAt: string | null;
};

type State = {
  reviews: SavedOsintReview[];
  status: "idle" | "loading" | "ready" | "error";
  error: string;
  load: (force?: boolean) => Promise<void>;
  save: (finding: OsintFinding, status: "verified" | "rejected", level?: number) => Promise<string | null>;
  remove: (ticker: string, url: string) => Promise<string | null>;
};

const key = (ticker: string, url: string) => `${ticker}|${canonicalUrl(url)}`;

export const useOsintReviews = create<State>()((set, get) => ({
  reviews: [],
  status: "idle",
  error: "",
  async load(force = false) {
    if (!force && (get().status === "loading" || get().status === "ready")) return;
    set({ status: "loading", error: "" });
    try {
      const response = await fetch("/api/osint/reviews", { cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error ?? "Không đọc được sự kiện đã duyệt.");
      set({ reviews: payload.reviews ?? [], status: "ready" });
    } catch (error) {
      set({ status: "error", error: error instanceof Error ? error.message : "Không đọc được sự kiện đã duyệt." });
    }
  },
  /** Lưu quyết định; trả thông báo lỗi (null nếu thành công). */
  async save(finding, status, level) {
    try {
      const response = await fetch("/api/osint/reviews", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ticker: finding.ticker, url: finding.url, title: finding.title, source: finding.source, category: finding.searchCategory,
          authority: finding.agentClaim?.authority, amountText: finding.agentClaim?.amountText, quote: finding.agentClaim?.quote ?? finding.aiProposal?.evidenceQuote,
          eventDate: finding.eventDate, publishedAt: finding.publishedAt, status, level,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) return payload.error ?? "Không lưu được quyết định duyệt.";
      const saved = payload.review as SavedOsintReview;
      set((s) => ({ reviews: [saved, ...s.reviews.filter((r) => key(r.ticker, r.url) !== key(saved.ticker, saved.url))] }));
      return null;
    } catch {
      return "Không kết nối được máy chủ để lưu quyết định duyệt.";
    }
  },
  async remove(ticker, url) {
    try {
      const response = await fetch(`/api/osint/reviews?${new URLSearchParams({ ticker, url })}`, { method: "DELETE" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) return payload.error ?? "Không xoá được quyết định duyệt.";
      set((s) => ({ reviews: s.reviews.filter((r) => key(r.ticker, r.url) !== key(ticker, url)) }));
      return null;
    } catch {
      return "Không kết nối được máy chủ để xoá quyết định duyệt.";
    }
  },
}));

/** Mức cao nhất đã chấp nhận và lưu, theo `${năm dữ liệu}:${mã}`. */
export function savedLevelsByYear(reviews: SavedOsintReview[]): Record<string, number> {
  const levels: Record<string, number> = {};
  for (const r of reviews) {
    if (r.status !== "verified" || !r.level) continue;
    const k = `${r.decisionYear}:${r.ticker}`;
    levels[k] = Math.max(levels[k] ?? 0, r.level);
  }
  return levels;
}

export { key as reviewKey };
