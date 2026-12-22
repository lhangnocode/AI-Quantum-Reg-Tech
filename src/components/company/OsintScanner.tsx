"use client";

import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Play } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatNumber } from "@/lib/format";
import { formatOsintPeriod, getOsintPeriod } from "@/lib/osint-period";
import { canonicalUrl } from "@/lib/osint-url";
import { reviewKey, useOsintReviews, type SavedOsintReview } from "@/store/osint-reviews";
import { hydrateOsintScans, startOsintScan, useOsintScans, type OsintFinding, type OsintStatus } from "@/store/osint-scans";

type Status = OsintStatus;
type Finding = OsintFinding;

const CATEGORY: Record<string, string> = { tax: "Thuế", environment: "Môi trường", securities: "Chứng khoán", administrative: "Hành chính", other: "Khác" };
const LEVELS = [1, 2, 3] as const;
/** Chỉ cho quét 6 hoặc 12 tháng gần nhất (backend cũng chặn khoảng > 12 tháng). */
const LOOKBACK_OPTIONS = [6, 12] as const;
const DEFAULT_LOOKBACK = 12;
const EMPTY: Finding[] = [];

/** Mức người duyệt đã chấp nhận cao nhất (0 nếu không có). */
export function acceptedLevel(findings: { status: string; acceptedLevel?: number }[]) {
  return findings.reduce((max, f) => (f.status === "Verified" ? Math.max(max, f.acceptedLevel ?? 0) : max), 0);
}

/**
 * Quét OSINT trong khoảng ngày đã chọn bằng Firecrawl Agent. Sự kiện mới chỉ là ứng viên: người dùng mở
 * nguồn, chọn mức 1–3 rồi chấp nhận. P_OSINT = bảng Params theo mức cao nhất (sự kiện đã duyệt trong bộ dữ liệu
 * và sự kiện vừa chấp nhận), không cộng dồn. Quyết định duyệt được lưu vào cơ sở dữ liệu (`/api/osint/reviews`) và áp cho
 * năm dữ liệu của sự kiện; `npm run osint:export` chép các sự kiện đã chấp nhận vào workbook.
 * Lượt quét chạy nền (store `osint-scans`): rời trang rồi quay lại vẫn thấy tiến độ và kết quả.
 */
export function OsintScanner({ ticker, toDate, dataYear, rfinBase, workbookLevel, penaltyTable, existingUrls = [], onAcceptedLevel }: {
  ticker: string;
  /** Không dùng để quét (khung quét 6/12 tháng tính tới toDate); giữ để tương thích. */
  fromDate?: string;
  toDate: string;
  /** Năm dữ liệu t đang xem: sự kiện đã lưu chỉ tính khi năm sự kiện = t. Mặc định năm của toDate. */
  dataYear?: number;
  rfinBase: number;
  /** Mức cao nhất của sự kiện đã duyệt trong workbook cho năm này. */
  workbookLevel: number;
  /** Params: mức → P_OSINT. */
  penaltyTable: Record<string, number>;
  existingUrls?: string[];
  onAcceptedLevel?: (ticker: string, level: number) => void;
}) {
  const entry = useOsintScans((s) => s.scans[ticker]);
  const patch = useOsintScans((s) => s.patch);
  // Lượt quét cũ trong phiên có thể dùng khung dài hơn – chỉ giữ lại nếu vẫn là 6/12 tháng.
  const savedLookback = LOOKBACK_OPTIONS.find((months) => months === entry?.lookbackMonths);
  const [lookbackMonths, setLookbackMonths] = useState<number>(savedLookback ?? DEFAULT_LOOKBACK);
  const [period, setPeriod] = useState(() => (savedLookback && entry ? entry.period : getOsintPeriod(new Date(toDate), DEFAULT_LOOKBACK)));
  const [now, setNow] = useState(() => Date.now());
  const busy = entry?.status === "running";
  const findings = entry?.findings ?? EMPTY;
  const meta = entry?.meta ?? {};
  const message = entry?.message ?? "";
  const elapsed = busy ? Math.max(0, Math.round((now - entry.startedAt) / 1000)) : 0;

  const allReviews = useOsintReviews((s) => s.reviews);
  const reviewsError = useOsintReviews((s) => s.status === "error" ? s.error : "");
  const saveReview = useOsintReviews((s) => s.save);
  const removeReview = useOsintReviews((s) => s.remove);
  const [saveMessage, setSaveMessage] = useState("");
  const year = dataYear ?? Number(toDate.slice(0, 4));
  const savedByUrl = new Map(allReviews.filter((r) => r.ticker === ticker).map((r) => [reviewKey(r.ticker, r.url), r]));
  // Quyết định đã lưu trong DB là nguồn đúng; kết quả quét trong phiên chỉ là ứng viên.
  const shown = findings.map((f) => {
    const saved = savedByUrl.get(reviewKey(ticker, f.url));
    return saved ? { ...f, status: (saved.status === "verified" ? "Verified" : "Rejected") as Status, acceptedLevel: saved.level ?? undefined, saved } : { ...f, saved: undefined };
  });
  const shownUrls = new Set(shown.map((f) => reviewKey(ticker, f.url)));
  const savedOnly = [...savedByUrl.values()].filter((r) => !shownUrls.has(reviewKey(r.ticker, r.url)));
  const savedLevel = [...savedByUrl.values()].reduce((max, r) => (r.status === "verified" && r.decisionYear === year ? Math.max(max, r.level ?? 0) : max), 0);
  /** Mức chấp nhận chỉ trong phiên (lưu DB thất bại). */
  const sessionLevel = acceptedLevel(shown.filter((f) => !f.saved));

  useEffect(() => { void hydrateOsintScans(); void useOsintReviews.getState().load(); }, []);
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [busy]);

  // Đồng bộ mức đã chấp nhận lên trang cha (cả khi quay lại trang với kết quả cũ trong store).
  const onAcceptedRef = useRef(onAcceptedLevel);
  useEffect(() => { onAcceptedRef.current = onAcceptedLevel; });
  const hasEntry = Boolean(entry);
  useEffect(() => {
    if (hasEntry) onAcceptedRef.current?.(ticker, sessionLevel);
  }, [ticker, hasEntry, sessionLevel]);

  function scan() {
    void startOsintScan(ticker, period, lookbackMonths, existingUrls);
  }

  async function review(index: number, status: Status, level?: number) {
    const finding = findings[index];
    // Cập nhật trong phiên trước để giao diện phản hồi ngay; sau đó ghi DB.
    patch(ticker, { findings: findings.map((f, i) => (i === index ? { ...f, status, acceptedLevel: status === "Verified" ? level : undefined } : f)) });
    setSaveMessage("Đang lưu…");
    const error = status === "Needs review"
      ? await removeReview(ticker, finding.url)
      : await saveReview(finding, status === "Verified" ? "verified" : "rejected", level);
    setSaveMessage(error ? `${error} Quyết định chỉ áp dụng trong phiên này.` : status === "Needs review" ? "Đã xoá quyết định đã lưu." : "Đã lưu vào cơ sở dữ liệu.");
  }

  async function undoSaved(review: SavedOsintReview) {
    setSaveMessage("Đang lưu…");
    const error = await removeReview(review.ticker, review.url);
    setSaveMessage(error ?? "Đã xoá quyết định đã lưu.");
  }

  const accepted = Math.max(sessionLevel, savedLevel);
  const level = Math.max(workbookLevel, accepted);
  const posintBefore = penaltyTable[String(workbookLevel)] ?? 0;
  const posintAfter = penaltyTable[String(level)] ?? 0;
  const live = shown.filter((f) => f.sourceProvider !== "workbook");
  const reviewed = shown.filter((f) => f.sourceProvider === "workbook");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/20 p-3">
        <div className="space-y-0.5">
          <p className="text-sm font-medium">{ticker} <span className="font-normal text-muted-foreground">· {formatOsintPeriod(period.fromDate, period.toDate)}</span></p>
          <p className="text-xs text-muted-foreground">{busy ? `Đang tìm sự kiện${elapsed ? ` · ${elapsed} giây` : ""}` : "Tìm quyết định xử phạt, truy thu và kết luận vi phạm."}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={String(lookbackMonths)} onValueChange={(value) => {
            const months = Number(value);
            if (!LOOKBACK_OPTIONS.includes(months as typeof LOOKBACK_OPTIONS[number])) return;
            setLookbackMonths(months);
            setPeriod(getOsintPeriod(new Date(), months));
          }}>
            <SelectTrigger aria-label="Khoảng thời gian quét OSINT" className="w-36" disabled={busy}><SelectValue /></SelectTrigger>
            <SelectContent>
              {LOOKBACK_OPTIONS.map((months) => <SelectItem key={months} value={String(months)}>{months} tháng gần nhất</SelectItem>)}
            </SelectContent>
          </Select>
          <Button size="sm" onClick={scan} disabled={busy}>
            {busy ? <LoaderCircle className="animate-spin" /> : <Play />} {busy ? "Đang quét" : "Quét sự kiện"}
          </Button>
        </div>
      </div>
      {message && <p role="status" className="rounded-lg bg-muted px-3 py-2 text-xs">{message}</p>}
      {meta.workflow?.length ? <p className="text-xs text-muted-foreground">{live.length} sự kiện tìm thấy{meta.duration_ms != null ? ` · ${formatNumber(meta.duration_ms / 1000, 1)} giây` : ""}</p> : null}

      {(saveMessage || reviewsError) && <p role="status" className="text-xs text-muted-foreground">{saveMessage || `${reviewsError} Chỉ hiện quyết định trong phiên.`}</p>}

      {live.map((finding) => {
        const index = shown.indexOf(finding);
        return <div key={`${finding.url}-${index}`} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{finding.title}</p>
            <p className="mt-1 text-xs text-muted-foreground">{finding.source}{finding.searchCategory ? ` · ${CATEGORY[finding.searchCategory] ?? finding.searchCategory}` : ""}{finding.publishedAt ? ` · ${finding.publishedAt}` : ""} · {finding.status === "Verified" ? `Đã chấp nhận mức ${finding.acceptedLevel}${finding.saved ? " · đã lưu" : ""}` : finding.status === "Rejected" ? `Đã bỏ${finding.saved ? " · đã lưu" : ""}` : finding.alreadyInAssessment ? "Đã có trong bộ dữ liệu" : "Chờ người dùng xác nhận"}</p>
            {finding.agentClaim && <div className="mt-2 rounded-md border border-dashed p-2 text-xs">
              <p className="font-medium">Firecrawl Agent ghi nhận{finding.agentClaim.authority ? ` · ${finding.agentClaim.authority}` : ""}{finding.agentClaim.amountText ? ` · ${finding.agentClaim.amountText} (theo nguồn)` : ""} · {finding.readerProvider ? (finding.agentClaim.quoteVerified ? "quote có trong trang nguồn" : "quote KHÔNG tìm thấy trong trang nguồn") : "chưa đối chiếu trang nguồn – mở nguồn để kiểm tra"}</p>
              {finding.agentClaim.quote && <blockquote className="mt-1 border-l-2 pl-2 italic">“{finding.agentClaim.quote}”</blockquote>}
            </div>}
            {finding.aiProposal && <div className="mt-2 rounded-md bg-muted/60 p-2 text-xs">
              <p className="font-medium">Gợi ý AI · {finding.aiProposal.related ? `liên quan · mức ${finding.aiProposal.severity ?? "chưa đủ bằng chứng"}` : "có thể không liên quan"} · độ tin cậy AI tự đánh giá {formatNumber(finding.aiProposal.confidence * 100, 0)}%</p>
              {finding.aiProposal.evidenceQuote && <blockquote className="mt-1 border-l-2 pl-2 italic">“{finding.aiProposal.evidenceQuote}”</blockquote>}
            </div>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a href={finding.url} target="_blank" rel="noreferrer" className="text-xs text-primary underline">Mở nguồn</a>
            {finding.status === "Needs review" && <>
              {LEVELS.map((value) => <Button key={value} size="sm" variant="outline" onClick={() => review(index, "Verified", value)} title={`P_OSINT +${formatNumber(penaltyTable[String(value)] ?? 0)}`}>Chấp nhận mức {value}</Button>)}
              <Button size="sm" variant="ghost" onClick={() => review(index, "Rejected")}>Bỏ</Button>
            </>}
            {(finding.status === "Verified" || finding.status === "Rejected") && <Button size="sm" variant="ghost" onClick={() => review(index, "Needs review")}>Hoàn tác</Button>}
          </div>
        </div>;
      })}

      {savedOnly.length > 0 && <div className="space-y-2 border-t pt-3">
        <p className="text-xs font-semibold">Sự kiện đã duyệt trên web (lưu trong cơ sở dữ liệu)</p>
        {savedOnly.map((r) => <div key={canonicalUrl(r.url)} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3 text-xs">
          <span className="min-w-0 flex-1">
            <span className="font-medium">{r.title || r.url}</span> · {r.source}{r.eventDate ? ` · ${r.eventDate}` : ""} · năm dữ liệu {r.decisionYear}
            {" · "}{r.status === "verified" ? `Đã chấp nhận mức ${r.level}` : "Đã bỏ"}{r.reviewerEmail ? ` · ${r.reviewerEmail}` : ""}
            {r.exportedAt ? " · đã xuất vào workbook" : ""}
          </span>
          <span className="flex items-center gap-2">
            <a href={r.url} target="_blank" rel="noreferrer" className="text-primary underline">Mở nguồn</a>
            <Button size="sm" variant="ghost" onClick={() => undoSaved(r)}>Hoàn tác</Button>
          </span>
        </div>)}
      </div>}

      {reviewed.length > 0 && <div className="space-y-2 border-t pt-3">
        <p className="text-xs font-semibold">Sự kiện đã ghi nhận</p>
        {reviewed.map((finding, index) => <div key={`wb-${index}`} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-dashed p-3 text-xs">
          <span className="min-w-0 flex-1">{finding.title} · {finding.source}{finding.eventDate ? ` · ${finding.eventDate}` : ""} · mức {finding.penaltyLevel}</span>
          {finding.url && <a href={finding.url} target="_blank" rel="noreferrer" className="text-primary underline">Mở nguồn</a>}
        </div>)}
      </div>}

      {(findings.length > 0 || workbookLevel > 0 || savedLevel > 0) && <Alert className="rounded-xl"><AlertDescription>
        Mức rủi ro OSINT: {level || 0} · POSINT {formatNumber(posintBefore)}{accepted ? ` → ${formatNumber(posintAfter)}` : ""} · RFin tổng {formatNumber(rfinBase + (accepted ? posintAfter : posintBefore))}.
      </AlertDescription></Alert>}
    </div>
  );
}

