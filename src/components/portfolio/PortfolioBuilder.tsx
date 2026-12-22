"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Calculator, Leaf, ShieldCheck, TrendingUp } from "lucide-react";
import { OsintScanner } from "@/components/company/OsintScanner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatNumber, formatPct } from "@/lib/format";
import type { FinancialEngineRecord } from "@/lib/financial-engine";
import { usePortfolioStore } from "@/store/portfolio";
import { useIncrementalList } from "@/lib/use-list-window";
import { SearchableSelect } from "@/components/common/SearchableSelect";
import { useOsintScans } from "@/store/osint-scans";
import { savedLevelsByYear, useOsintReviews } from "@/store/osint-reviews";
import { PortfolioGrowth } from "@/components/charts/lazy";
import { PortfolioOptimizer } from "./PortfolioOptimizer";

type CompanyInfo = { name: string; industryGroup: string; dataset?: string };
const FNB_DATASET = "31 mã F&B";

const formatMoney = (amount: number) => new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(amount);
/** R_fin,total sau khi tính mức OSINT người dùng vừa chấp nhận: mức cao nhất (workbook, chấp nhận) → bảng Params. */
function withAcceptedOsint(record: FinancialEngineRecord, accepted: number, penaltyTable: Record<string, number>): FinancialEngineRecord {
  const level = Math.max(record.calculated.osint.penaltyLevel, accepted);
  if (level === record.calculated.osint.penaltyLevel) return record;
  const penalty = penaltyTable[String(level)] ?? record.calculated.osint.penalty;
  return {
    ...record,
    calculated: {
      ...record.calculated,
      altman: { ...record.calculated.altman, rFinTotal: record.calculated.altman.rFinBase + penalty },
      osint: { ...record.calculated.osint, penaltyLevel: level, penalty },
    },
  };
}

export function PortfolioBuilder({ records, companies, penaltyTable, osintPeriod }: { records: FinancialEngineRecord[]; companies: Record<string, CompanyInfo>; penaltyTable: Record<string, number>; osintPeriod: { fromDate: string; toDate: string } }) {
  const years = useMemo(() => [...new Set(records.map((r) => r.dataYear))].sort((a, b) => a - b), [records]);
  const dataYear = years[years.length - 1];
  // Mức OSINT người dùng chấp nhận trong phiên, theo `${năm}:${mã}`.
  const [acceptedLevels, setAcceptedLevels] = useState<Record<string, number>>({});
  // Chọn lại mã vừa quét khi quay về trang (lượt quét chạy nền trong store osint-scans).
  // Mức OSINT đã chấp nhận = max(chỉ trong phiên, đã lưu DB cho đúng năm dữ liệu của sự kiện).
  const savedReviews = useOsintReviews((s) => s.reviews);
  const savedLevels = useMemo(() => savedLevelsByYear(savedReviews), [savedReviews]);
  useEffect(() => { void useOsintReviews.getState().load(); }, []);
  const levelFor = useCallback((year: number, ticker: string) => Math.max(acceptedLevels[`${year}:${ticker}`] ?? 0, savedLevels[`${year}:${ticker}`] ?? 0), [acceptedLevels, savedLevels]);
  const [osintTicker, setOsintTicker] = useState(() => useOsintScans.getState().lastTicker);
  const sortedRecords = useMemo(() => records
    .filter((r) => r.dataYear === dataYear)
    .map((r) => withAcceptedOsint(r, levelFor(dataYear, r.ticker), penaltyTable))
    .sort((a, b) => a.ticker.localeCompare(b.ticker)), [records, dataYear, levelFor, penaltyTable]);
  const selectedTickers = usePortfolioStore((state) => state.selectedTickers);
  const setSelectedTickers = usePortfolioStore((state) => state.setSelectedTickers);
  const selectionInitialized = useRef(false);
  useEffect(() => {
    if (!selectionInitialized.current && sortedRecords.length) {
      // Mặc định chọn nhóm F&B trọng tâm (31 mã), không chọn cả 154 mã.
      if (!selectedTickers.length) setSelectedTickers(sortedRecords.filter((record) => companies[record.ticker]?.dataset === FNB_DATASET).map((record) => record.ticker));
      selectionInitialized.current = true;
    }
  }, [selectedTickers, setSelectedTickers, sortedRecords, companies]);
  const [groupFilter, setGroupFilter] = useState("all");
  const [query, setQuery] = useState("");
  const groups = useMemo(() => [...new Set(sortedRecords.map((record) => companies[record.ticker]?.industryGroup ?? "Khác"))].sort((a, b) => a.localeCompare(b, "vi")), [sortedRecords, companies]);
  const visibleRecords = useMemo(() => sortedRecords.filter((record) => {
    const info = companies[record.ticker];
    return (groupFilter === "all" || info?.industryGroup === groupFilter)
      && `${record.ticker} ${info?.name ?? ""}`.toLowerCase().includes(query.trim().toLowerCase());
  }), [sortedRecords, companies, groupFilter, query]);
  const [capital, setCapital] = useState(2_000_000_000);
  const [appliedOptimizer, setAppliedOptimizer] = useState<{ dataYear: number; tickers: string[]; weights: Record<string, number>; method: "markowitz" | "qubo"; quboMode?: "equal" | "hybrid" } | null>(null);
  const selectedRecords = useMemo(() => sortedRecords.filter((record) => selectedTickers.includes(record.ticker)), [sortedRecords, selectedTickers]);
  const optimizerStillMatches = appliedOptimizer?.dataYear === dataYear
    && appliedOptimizer.tickers.length === selectedRecords.length
    && selectedRecords.every((record) => appliedOptimizer.tickers.includes(record.ticker));
  const weights = useMemo(() => optimizerStillMatches && appliedOptimizer ? new Map(Object.entries(appliedOptimizer.weights)) : new Map<string, number>(), [optimizerStillMatches, appliedOptimizer]);
  // Chỉ đưa các mã có tỷ trọng dương vào biểu đồ khi đã áp dụng QUBO/hybrid (tránh tải/tính cả mã tỷ trọng 0).
  const activeRecords = useMemo(() => optimizerStillMatches && weights.size
    ? selectedRecords.filter((record) => (weights.get(record.ticker) ?? 0) > 1e-9)
    : selectedRecords, [optimizerStillMatches, selectedRecords, weights]);
  const growthWeights = useMemo(() => {
    const currentTotal = activeRecords.reduce((sum, record) => sum + (weights.get(record.ticker) ?? 0), 0);
    if (currentTotal > 0) return Object.fromEntries(activeRecords.map((record) => [record.ticker, (weights.get(record.ticker) ?? 0) / currentTotal]));
    const equalWeight = activeRecords.length ? 1 / activeRecords.length : 0;
    return Object.fromEntries(activeRecords.map((record) => [record.ticker, equalWeight]));
  }, [activeRecords, weights]);
  const cap = 0.4;
  // Danh sách dài (154 mã): chỉ render một phần, tải thêm khi cuộn tới hoặc khi bấm "Hiển thị thêm".
  const { visible: pickVisible, hasMore: pickHasMore, remaining: pickRemaining, observeEnd: observePickEnd } = useIncrementalList(visibleRecords, 30, `${dataYear}|${groupFilter}|${query}`);
  const allocationRows = useMemo(() => [...(activeRecords.length ? activeRecords : selectedRecords)]
    .sort((a, b) => (weights.get(b.ticker) ?? 0) - (weights.get(a.ticker) ?? 0)), [activeRecords, selectedRecords, weights]);
  const allocationList = useIncrementalList(allocationRows, 15, `${dataYear}|${allocationRows.length}`);

  const expected = selectedRecords.reduce((sum, record) => sum + (weights.get(record.ticker) ?? 0) * record.calculated.returns.capmExpected, 0);
  const esgTotal = selectedRecords.reduce((sum, record) => sum + (weights.get(record.ticker) ?? 0) * record.calculated.esg.total, 0);
  const riskTotal = selectedRecords.reduce((sum, record) => sum + (weights.get(record.ticker) ?? 0) * record.calculated.altman.rFinTotal, 0);
  const allocations = useMemo(() => {
    const amounts = selectedRecords.map((record) => Math.round(capital * (weights.get(record.ticker) ?? 0)));
    if (amounts.length) amounts[amounts.length - 1] += capital - amounts.reduce((sum, amount) => sum + amount, 0);
    return new Map(selectedRecords.map((record, index) => [record.ticker, amounts[index]]));
  }, [capital, selectedRecords, weights]);

  function toggleTicker(ticker: string) {
    setAppliedOptimizer(null);
    setSelectedTickers(selectedTickers.includes(ticker)
      ? selectedTickers.filter((item) => item !== ticker)
      : [...selectedTickers, ticker]);
  }

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 pb-10">
      <header className="space-y-2">
        <p className="text-sm text-muted-foreground">Phân bổ vốn theo lựa chọn của anh</p>
        <h2 className="text-2xl font-semibold tracking-tight">Tạo danh mục đầu tư</h2>
        <p className="max-w-3xl text-sm text-muted-foreground">Chọn cổ phiếu và số vốn để nhận đề xuất phân bổ danh mục.</p>
      </header>

      <div className="grid gap-5 xl:grid-cols-[1.05fr_0.95fr]">
        <div className="space-y-5">
          <Card>
            <CardHeader><CardTitle>Chọn cổ phiếu</CardTitle><CardDescription>{selectedRecords.length} mã đã chọn trong tổng số {sortedRecords.length} mã có dữ liệu năm {dataYear}</CardDescription></CardHeader>
            <div className="flex flex-wrap gap-2 px-6 pb-3">
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm mã hoặc tên" aria-label="Tìm mã trong danh mục" className="h-8 min-w-40 flex-1 rounded-md border bg-background px-2 text-xs" />
              <SearchableSelect value={groupFilter} onChange={setGroupFilter} label="Lọc theo nhóm ngành" className="w-56" searchPlaceholder="Gõ tên ngành…"
                options={[{ value: "all", label: "Tất cả nhóm ngành" }, ...groups.map((group) => ({ value: group, label: group }))]} />
            </div>
            <CardContent className="grid max-h-[28rem] gap-2 overflow-y-auto sm:grid-cols-2">
              {pickVisible.map((record) => {
                const selected = selectedTickers.includes(record.ticker);
                const info = companies[record.ticker];
                return <label key={record.ticker} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition ${selected ? "border-primary/50 bg-primary/[0.035]" : "hover:bg-muted/40"}`}>
                  <input type="checkbox" checked={selected} onChange={() => toggleTicker(record.ticker)} className="mt-1 size-4 accent-primary" />
                  <span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2"><span className="font-semibold">{record.ticker}</span><span className="font-mono text-xs text-muted-foreground">{formatPct(record.calculated.returns.capmExpected)}</span></span>
                    <span className="block truncate text-xs text-muted-foreground">{info?.name ?? record.ticker} · {info?.industryGroup ?? "—"}</span>
                  </span>
                </label>;
              })}
              {pickHasMore && <div ref={observePickEnd} className="col-span-full py-2 text-center text-xs text-muted-foreground">Đang tải thêm {pickRemaining} mã…</div>}
            </CardContent>
            <div className="flex flex-wrap gap-2 px-6 pb-5">
              <Button size="sm" variant="outline" onClick={() => { setAppliedOptimizer(null); setSelectedTickers([...new Set([...selectedTickers, ...visibleRecords.map((r) => r.ticker)])]); }}>Chọn {visibleRecords.length} mã đang hiển thị</Button>
              <Button size="sm" variant="ghost" onClick={() => { setAppliedOptimizer(null); setSelectedTickers([]); }}>Bỏ chọn tất cả</Button>
            </div>
          </Card>

          <Card>
            <CardHeader><CardTitle>Quy mô vốn</CardTitle><CardDescription>Điều chỉnh số vốn áp dụng cho tỷ trọng đang chọn.</CardDescription></CardHeader>
            <CardContent className="space-y-4">
              <label className="flex max-w-md items-center gap-3 text-sm"><span className="shrink-0 text-muted-foreground">Tổng vốn (VNĐ)</span><input type="number" min={1_000_000} step={10_000_000} value={capital} onChange={(event) => setCapital(Math.max(1_000_000, Number(event.target.value) || 1_000_000))} className="h-9 w-full rounded-md border bg-background px-3 font-mono" /></label>
              <div className="flex flex-wrap gap-2 border-t pt-4 text-xs text-muted-foreground">
                <Badge variant="outline">Trần mỗi mã: {formatPct(cap, 0)}</Badge>
                <Badge variant="outline">Tổng tỷ trọng: 100%</Badge>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Calculator className="size-5 text-primary" /> Phân bổ đề xuất {optimizerStillMatches && <Badge variant="outline" className={appliedOptimizer?.method === "qubo" ? "border-quantum/40 bg-quantum/10 text-quantum" : undefined}>{appliedOptimizer?.method === "qubo" ? (appliedOptimizer?.quboMode === "hybrid" ? "QUBO · Hybrid" : "QUBO · Mô phỏng") : "Markowitz + ESG"}</Badge>}</CardTitle><CardDescription>{optimizerStillMatches ? "Tỷ trọng từ lần cập nhật đề xuất gần nhất." : "Chưa có đề xuất cho lựa chọn hiện tại."}</CardDescription></CardHeader>
            <CardContent>
              {selectedRecords.length < 3 ? <p className="py-10 text-center text-sm text-muted-foreground">Chọn ít nhất ba mã để tạo danh mục.</p> : !optimizerStillMatches ? (
                <p className="py-10 text-center text-sm text-muted-foreground">Bấm “Cập nhật đề xuất” trong phần Tối ưu danh mục để xem phân bổ.</p>
              ) : <div className="space-y-4">
                {allocationList.visible.map((record) => {
                  const weight = weights.get(record.ticker) ?? 0;
                  const allocation = allocations.get(record.ticker) ?? 0;
                  return <div key={record.ticker} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3 text-sm"><span className="font-semibold">{record.ticker}<span className="ml-2 font-normal text-muted-foreground">{companies[record.ticker]?.name}</span></span><span className="font-mono font-semibold tabular-nums">{formatPct(weight, 2)}</span></div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${weight * 100}%` }} /></div>
                    <p className="text-right text-xs text-muted-foreground">{formatMoney(allocation)} VNĐ</p>
                  </div>;
                })}
                {allocationList.hasMore && <Button size="sm" variant="ghost" className="w-full" onClick={allocationList.showMore}>Hiển thị thêm {Math.min(15, allocationList.remaining)} mã (còn {allocationList.remaining})</Button>}
                <div className="flex justify-between border-t pt-3 text-sm font-semibold"><span>Tổng phân bổ</span><span>{formatMoney(capital)} VNĐ · 100%</span></div>
              </div>}
            </CardContent>
          </Card>

          {optimizerStillMatches && <div className="grid gap-3 sm:grid-cols-2">
            <Metric label="CAPM danh mục" value={formatPct(expected)} icon={TrendingUp} />
            <Metric label="Điểm ESG danh mục" value={formatNumber(esgTotal, 3)} icon={Leaf} />
            <Metric label="Rủi ro tài chính bình quân" value={formatPct(riskTotal)} icon={ShieldCheck} />
          </div>}
        </div>
      </div>

      <PortfolioOptimizer
        dataYear={dataYear}
        tickers={selectedRecords.map((record) => record.ticker)}
        acceptedOsintLevels={Object.fromEntries(selectedRecords.map((record) => [record.ticker, levelFor(dataYear, record.ticker)]))}
        onApply={(nextWeights, optimizerMethod, quboMode) => {
          setAppliedOptimizer({ dataYear, tickers: selectedRecords.map((record) => record.ticker), weights: nextWeights, method: optimizerMethod, quboMode });
        }}
      />

      {/* Như "Phân bổ đề xuất": chỉ vẽ đường tăng trưởng sau khi bấm "Cập nhật đề xuất" cho lựa chọn hiện tại. */}
      {optimizerStillMatches ? <PortfolioGrowth
        tickers={(activeRecords.length ? activeRecords : selectedRecords).map((record) => record.ticker)}
        weights={growthWeights}
        capital={capital}
        usesEqualWeights={!optimizerStillMatches}
        optimizerLabel={appliedOptimizer?.method === "qubo" ? (appliedOptimizer?.quboMode === "hybrid" ? "QUBO hybrid (mô phỏng)" : "QUBO (mô phỏng)") : "Markowitz + ESG"}
      /> : <Card>
        <CardHeader><CardTitle>Đường tăng trưởng danh mục</CardTitle><CardDescription>Mô phỏng buy-and-hold của danh mục so với VN-Index.</CardDescription></CardHeader>
        <CardContent><p className="py-8 text-center text-sm text-muted-foreground">Bấm “Cập nhật đề xuất” trong phần Tối ưu danh mục để xem đường tăng trưởng.</p></CardContent>
      </Card>}

      <Card>
        <CardHeader>
          <CardTitle>Theo dõi sự kiện xử phạt</CardTitle>
          <CardDescription>Chọn khoảng thời gian quét đến hôm nay. Chỉ sự kiện bạn chấp nhận mới cập nhật mức rủi ro trong phiên.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {selectedRecords.length === 0 ? <p className="text-sm text-muted-foreground">Chọn cổ phiếu trước khi quét OSINT.</p> : <>
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
              <span className="text-muted-foreground">Mã cần quét OSINT</span>
              <SearchableSelect value={osintTicker} onChange={setOsintTicker} label="Mã cần quét OSINT" placeholder="Chọn mã…" className="w-72" searchPlaceholder="Gõ mã hoặc tên…"
                options={selectedRecords.map((record) => {
                  const accepted = levelFor(dataYear, record.ticker);
                  return { value: record.ticker, label: `${record.ticker} · mức ${record.calculated.osint.penaltyLevel}${accepted > 0 ? " (đã chấp nhận)" : ""}`, hint: companies[record.ticker]?.name };
                })} />
            </div>
            {(() => {
              const record = records.find((r) => r.dataYear === dataYear && r.ticker === osintTicker && selectedTickers.includes(r.ticker));
              if (!record) return <p className="text-xs text-muted-foreground">Chọn một mã để quét. Mỗi lượt quét là một job Firecrawl Agent (tốn credit, thường vài phút).</p>;
              return <OsintScanner
                key={`${osintPeriod.fromDate}:${osintPeriod.toDate}:${record.ticker}`}
                ticker={record.ticker}
                dataYear={dataYear}
                fromDate={osintPeriod.fromDate}
                toDate={osintPeriod.toDate}
                rfinBase={record.calculated.altman.rFinBase}
                workbookLevel={record.calculated.osint.penaltyLevel}
                penaltyTable={penaltyTable}
                existingUrls={record.calculated.osint.events.map((event) => event.sourceUrl ?? "").filter(Boolean)}
                onAcceptedLevel={(ticker, level) => {
                  setAppliedOptimizer(null);
                  setAcceptedLevels((current) => ({ ...current, [`${dataYear}:${ticker}`]: level }));
                }}
              />;
            })()}
          </>}
        </CardContent>
      </Card>
    </div>
  );
}

function Metric({ label, value, icon: Icon }: { label: string; value: string; icon: typeof TrendingUp }) {
  return <Card size="sm"><CardContent className="flex items-center gap-3 pt-3"><span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon className="size-4" /></span><span><span className="block text-xs text-muted-foreground">{label}</span><span className="font-semibold tabular-nums">{value}</span></span></CardContent></Card>;
}
