"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/**
 * Lượt quét OSINT chạy nền: job do backend giữ (POST trả scan_id), trình duyệt hỏi trạng thái bằng vòng poll
 * ở cấp module – không gắn với vòng đời component. Người dùng chuyển trang rồi quay lại vẫn thấy tiến độ/kết quả.
 * Lưu vào sessionStorage để tải lại trang vẫn tiếp tục poll (job trên backend lưu trong RAM, mất khi backend khởi động lại).
 */

export type OsintStatus = "Needs review" | "Verified" | "Rejected" | "Already in assessment";
export type OsintFinding = {
  ticker: string; title: string; source: string; url: string; sourceProvider?: string; searchCategory?: string; readerProvider?: string;
  status: OsintStatus; reviewed?: boolean; penaltyLevel?: number; acceptedLevel?: number; excerpt?: string; publishedAt?: string; eventDate?: string;
  alreadyInAssessment?: boolean;
  agentClaim?: { quote: string; authority: string; amountText: string; quoteVerified: boolean };
  aiProposal?: { related: boolean; eventType: string; severity: number | null; confidence: number; evidenceQuote: string; rationale: string };
};
export type OsintScanPayload = {
  mode?: string;
  from_date?: string;
  to_date?: string;
  warnings?: string[];
  findings?: OsintFinding[];
  workflow?: string[];
  providers?: string[];
  duration_ms?: number;
  graph?: { available?: boolean; matched_tickers?: string[] };
  search?: { runs?: Array<{ status?: string }>; credits_used?: number; pages_read?: number; agent_quotes_verified?: number; prompts?: Record<string, string> };
  ai?: { mode?: string; provider?: string; model?: string; proposal_count?: number; validated_quote_count?: number; warning?: string };
};

export type OsintScanEntry = {
  ticker: string;
  status: "running" | "done" | "error";
  scanId?: string;
  startedAt: number;
  period: { fromDate: string; toDate: string };
  lookbackMonths: number;
  existingUrls: string[];
  findings: OsintFinding[];
  meta: OsintScanPayload;
  message: string;
};

type State = {
  scans: Record<string, OsintScanEntry>;
  /** Mã quét gần nhất – để trang Danh mục chọn lại khi người dùng quay về. */
  lastTicker: string;
  patch: (ticker: string, update: Partial<OsintScanEntry>) => void;
  put: (entry: OsintScanEntry) => void;
};

export const useOsintScans = create<State>()(persist((set) => ({
  scans: {},
  lastTicker: "",
  patch: (ticker, update) => set((s) => s.scans[ticker] ? { scans: { ...s.scans, [ticker]: { ...s.scans[ticker], ...update } } } : s),
  put: (entry) => set((s) => ({ scans: { ...s.scans, [entry.ticker]: entry }, lastTicker: entry.ticker })),
}), {
  name: "osint-scans",
  storage: createJSONStorage(() => sessionStorage),
  skipHydration: true,
  partialize: (s) => ({ scans: s.scans, lastTicker: s.lastTicker }),
}));

const POLL_MS = 3000;
const MAX_WAIT_MS = 10 * 60 * 1000; // Firecrawl Agent thường mất vài phút; dừng chờ ở phía trình duyệt sau 10 phút.
const polling = new Set<string>();
let hydrated = false;

/** Nạp lại từ sessionStorage (một lần, sau khi mount để tránh lệch hydrate) và tiếp tục poll các lượt đang chạy. */
export async function hydrateOsintScans() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  await useOsintScans.persist.rehydrate();
  for (const entry of Object.values(useOsintScans.getState().scans)) {
    if (entry.status === "running") void poll(entry.ticker);
  }
}

/** Bắt đầu lượt quét mới cho mã; ghi đè kết quả cũ của mã đó. */
export async function startOsintScan(ticker: string, period: { fromDate: string; toDate: string }, lookbackMonths: number, existingUrls: string[]) {
  const { put, patch } = useOsintScans.getState();
  put({ ticker, status: "running", startedAt: Date.now(), period, lookbackMonths, existingUrls, findings: [], meta: {}, message: "" });
  try {
    const response = await fetch("/api/osint/scan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tickers: [ticker], from_date: period.fromDate, to_date: period.toDate }) });
    const started = await response.json();
    if (!response.ok) throw new Error(started.error ?? "OSINT scan thất bại");
    if (!started.scan_id) return finish(ticker, started);
    patch(ticker, { scanId: started.scan_id });
    await poll(ticker);
  } catch (error) {
    patch(ticker, { status: "error", message: error instanceof Error ? error.message : "Không thể chạy OSINT scan." });
  }
}

async function poll(ticker: string) {
  if (polling.has(ticker)) return;
  polling.add(ticker);
  try {
    for (;;) {
      const entry = useOsintScans.getState().scans[ticker];
      if (!entry || entry.status !== "running" || !entry.scanId) return;
      if (Date.now() - entry.startedAt > MAX_WAIT_MS) throw new Error("Lượt quét chạy quá 10 phút; dừng chờ. Kiểm tra log backend.");
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      const response = await fetch(`/api/osint/scan/${entry.scanId}`, { cache: "no-store" });
      const job = await response.json();
      // Người dùng có thể đã bắt đầu lượt khác cho cùng mã trong lúc chờ.
      if (useOsintScans.getState().scans[ticker]?.scanId !== entry.scanId) return;
      if (response.status === 404) throw new Error("Không còn thấy lượt quét trên máy chủ (có thể backend đã khởi động lại). Hãy quét lại.");
      if (!response.ok) throw new Error(job.error ?? "Không đọc được trạng thái lượt quét.");
      if (job.status === "completed") return finish(ticker, job.result ?? {});
      if (job.status === "failed") throw new Error(job.error ?? "OSINT scan thất bại.");
    }
  } catch (error) {
    useOsintScans.getState().patch(ticker, { status: "error", message: error instanceof Error ? error.message : "Không thể chạy OSINT scan." });
  } finally {
    polling.delete(ticker);
  }
}

function finish(ticker: string, payload: OsintScanPayload) {
  const entry = useOsintScans.getState().scans[ticker];
  if (!entry) return;
  const existing = new Set(entry.existingUrls.map(canonicalUrl));
  const findings = (payload.findings ?? []).map((f) => existing.has(canonicalUrl(f.url)) && f.status === "Needs review"
    ? { ...f, status: "Already in assessment" as const, alreadyInAssessment: true }
    : f);
  const warnings = payload.warnings?.length ? ` ${payload.warnings.join(" ")}` : "";
  useOsintScans.getState().patch(ticker, {
    status: "done",
    findings,
    meta: payload,
    message: payload.mode === "live"
      ? `Đã quét xong. Mở nguồn để xem chi tiết và xác nhận sự kiện.${warnings}`
      : `Hiện chưa kết nối được dịch vụ quét OSINT.${warnings}`,
  });
}

export function canonicalUrl(value: string): string {
  try {
    const url = new URL(value);
    url.hash = "";
    url.hostname = url.hostname.replace(/^www\./, "").toLowerCase();
    url.pathname = url.pathname.replace(/\/$/, "");
    return url.toString();
  } catch {
    return value.trim().toLowerCase();
  }
}
