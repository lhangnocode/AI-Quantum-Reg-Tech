import Link from "next/link";
import { AlertTriangle, CheckCircle2, Sparkles, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatNumber } from "@/lib/format";
import { severityZone, ZONE_CLASS } from "@/lib/risk";
import type { OsintEvent } from "@/lib/types";
import { cn } from "@/lib/utils";
import { DashboardCard } from "./DashboardCard";
import type { CompanyOverview } from "@/lib/overview";

function status(events: OsintEvent[]) {
  if (events.length === 0) return { label: "Tuân thủ", icon: CheckCircle2, cls: ZONE_CLASS.safe };
  const worst = Math.max(...events.map((e) => e.severity)) as OsintEvent["severity"];
  return severityZone(worst) === "distress"
    ? { label: "Vi phạm", icon: XCircle, cls: ZONE_CLASS.distress }
    : { label: "Cảnh báo", icon: AlertTriangle, cls: ZONE_CLASS.grey };
}

const MAX_ROWS = 10;

/**
 * Doanh nghiệp có sự kiện xử phạt / phản ánh trong 36 tháng gần nhất (lịch sử đã được nhóm rà soát cho 154 mã),
 * xếp theo mức cao nhất rồi số sự kiện. P_OSINT chỉ tính sự kiện của năm dữ liệu đang xem (xem hồ sơ từng mã).
 */
export function OsintCard({ items }: { items: CompanyOverview[] }) {
  const withEvents = items
    .filter((i) => i.allEvents.length > 0)
    .sort((a, b) => Math.max(...b.allEvents.map((e) => e.severity)) - Math.max(...a.allEvents.map((e) => e.severity)) || b.allEvents.length - a.allEvents.length || a.company.ticker.localeCompare(b.company.ticker));
  const shown = withEvents.slice(0, MAX_ROWS);
  const flagged = items.filter((i) => i.events.length > 0);

  return (
    <DashboardCard
      title="Giám sát tuân thủ AI-OSINT"
      description={`Sự kiện pháp lý / môi trường trong 36 tháng · ${withEvents.length} mã có sự kiện, ${items.length - withEvents.length} mã chưa ghi nhận`}
      action={
        <span className="flex items-center gap-1.5 text-[10px] font-medium text-muted-foreground">
          <span className="size-1.5 rounded-full bg-risk-grey" /> Sự kiện hiện có
        </span>
      }
    >
      <div className="flex flex-1 flex-col gap-1">
        <div className="grid grid-cols-[4rem_1fr_auto] gap-2 border-b px-3 pb-2 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
          <span>Mã</span>
          <span>Phát hiện gần nhất</span>
          <span className="text-right">Mức cao nhất</span>
        </div>
        {shown.length === 0 && <p className="px-3 py-6 text-center text-xs text-muted-foreground">Không ghi nhận sự kiện trong 36 tháng.</p>}
        {shown.map(({ company, allEvents }) => {
          const s = status(allEvents);
          const Icon = s.icon;
          const latest = [...allEvents].sort((a, b) => b.date.localeCompare(a.date))[0];
          return (
            <Link
              key={company.ticker}
              href={`/company/${company.ticker}`}
              className="grid grid-cols-[4rem_1fr_auto] items-center gap-2 rounded-lg px-3 py-2.5 text-xs transition-colors hover:bg-muted/60"
            >
              <span className="font-semibold">{company.ticker}</span>
              <span className="truncate text-muted-foreground" title={allEvents.map((e) => `${e.date} · ${e.title}`).join("\n")}>
                {latest.date} · {latest.title}{allEvents.length > 1 ? ` (+${allEvents.length - 1})` : ""}
              </span>
              <Badge variant="secondary" className={cn("h-auto px-2 py-0.5 text-[10px] font-semibold", s.cls.soft, s.cls.text)}>
                <Icon /> {s.label}
              </Badge>
            </Link>
          );
        })}
        {withEvents.length > MAX_ROWS && (
          <Link href="/stocks" className="px-3 pt-1 text-[11px] font-medium text-primary hover:underline">
            Và {withEvents.length - MAX_ROWS} mã khác – xem tại Danh sách mã
          </Link>
        )}
      </div>

      {flagged.length > 0 && (
        <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-primary/15 bg-primary/5 p-3">
          <Sparkles className="mt-0.5 size-3.5 shrink-0 text-primary" />
          <ul className="space-y-0.5 text-[11px] leading-relaxed text-muted-foreground">
            {flagged.map(({ company, events, posint, rfinTotal }) => (
              <li key={company.ticker}>
                <span className="font-semibold text-primary">{company.ticker}:</span>{" "}
                {events.length} sự kiện tính vào kỳ hiện tại (POSINT +{formatNumber(posint)}) · RFin,Total ={" "}
                <span className="font-mono font-semibold text-foreground">{formatNumber(rfinTotal)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </DashboardCard>
  );
}
