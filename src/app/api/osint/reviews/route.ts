import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { deleteOsintReview, listOsintReviews, upsertOsintReview } from "@/lib/osint-reviews-db";
import { canonicalUrl, eventDecisionYear } from "@/lib/osint-url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TICKER_RE = /^[A-Z0-9.-]{1,12}$/;
const text = (value: unknown, max = 2000) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);

/** Quyết định duyệt sự kiện OSINT (Chấp nhận mức 1–3 / Bỏ) lưu trong Neon, bảng `osint_reviews`. */
export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Cần đăng nhập." }, { status: 401 });
  const ticker = new URL(request.url).searchParams.get("ticker")?.toUpperCase();
  if (ticker && !TICKER_RE.test(ticker)) return NextResponse.json({ error: "Mã không hợp lệ." }, { status: 422 });
  try {
    return NextResponse.json({ reviews: await listOsintReviews(ticker) });
  } catch (error) {
    console.error("osint reviews: list failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Không đọc được sự kiện đã duyệt từ cơ sở dữ liệu." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Cần đăng nhập." }, { status: 401 });
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const ticker = typeof body.ticker === "string" ? body.ticker.toUpperCase() : "";
  const url = text(body.url, 2000);
  const status = body.status === "verified" || body.status === "rejected" ? body.status : null;
  const level = status === "verified" && [1, 2, 3].includes(Number(body.level)) ? Number(body.level) : null;
  if (!TICKER_RE.test(ticker) || !url || !/^https?:\/\//i.test(url) || !status || (status === "verified" && level === null)) {
    return NextResponse.json({ error: "Thiếu mã, nguồn, trạng thái hoặc mức (1–3)." }, { status: 422 });
  }
  const eventDate = text(body.eventDate, 40);
  const decisionYear = eventDecisionYear(eventDate, text(body.publishedAt, 40)) ?? new Date().getFullYear();
  try {
    const review = await upsertOsintReview({
      ticker, url, canonicalUrl: canonicalUrl(url), title: text(body.title, 500) ?? "", source: text(body.source, 200) ?? "",
      category: text(body.category, 40), authority: text(body.authority, 300), amountText: text(body.amountText, 300),
      quote: text(body.quote, 2000), eventDate: eventDate ?? text(body.publishedAt, 40), decisionYear, status, level,
    }, { id: session.user.id, email: session.user.email });
    return NextResponse.json({ review });
  } catch (error) {
    console.error("osint reviews: save failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Không lưu được vào cơ sở dữ liệu." }, { status: 503 });
  }
}

export async function DELETE(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Cần đăng nhập." }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const ticker = params.get("ticker")?.toUpperCase() ?? "";
  const url = params.get("url") ?? "";
  if (!TICKER_RE.test(ticker) || !url) return NextResponse.json({ error: "Thiếu mã hoặc nguồn." }, { status: 422 });
  try {
    await deleteOsintReview(ticker, canonicalUrl(url));
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("osint reviews: delete failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Không xoá được trong cơ sở dữ liệu." }, { status: 503 });
  }
}
