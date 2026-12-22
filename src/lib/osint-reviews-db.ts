// Chỉ dùng phía server (route handler) – truy cập Neon qua pool của Auth.js.
import { authPool } from "@/auth";

/** Một sự kiện OSINT người dùng đã duyệt trên web (bảng `osint_reviews`, migration 003). */
export type OsintReview = {
  ticker: string;
  url: string;
  title: string;
  source: string;
  category: string | null;
  authority: string | null;
  amountText: string | null;
  quote: string | null;
  eventDate: string | null;
  decisionYear: number;
  status: "verified" | "rejected";
  level: number | null;
  reviewerEmail: string | null;
  updatedAt: string;
  exportedAt: string | null;
};

let ready: Promise<unknown> | null = null;
/** Tạo bảng nếu chưa chạy migration 003 (idempotent, một lần mỗi tiến trình). */
function ensureTable() {
  ready ??= authPool.query(`
    CREATE TABLE IF NOT EXISTS osint_reviews (
      id BIGSERIAL PRIMARY KEY, ticker TEXT NOT NULL, url TEXT NOT NULL, canonical_url TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '', category TEXT, authority TEXT, amount_text TEXT,
      quote TEXT, event_date TEXT, decision_year INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('verified', 'rejected')), level INTEGER CHECK (level BETWEEN 1 AND 3),
      reviewer_id TEXT, reviewer_email TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), exported_at TIMESTAMPTZ,
      CONSTRAINT osint_reviews_level_ck CHECK ((status = 'verified') = (level IS NOT NULL)),
      UNIQUE (ticker, canonical_url)
    )`).catch((error) => { ready = null; throw error; });
  return ready;
}

const COLUMNS = `ticker, url, title, source, category, authority, amount_text AS "amountText", quote, event_date AS "eventDate",
  decision_year AS "decisionYear", status, level, reviewer_email AS "reviewerEmail", updated_at AS "updatedAt", exported_at AS "exportedAt"`;

export async function listOsintReviews(ticker?: string): Promise<OsintReview[]> {
  await ensureTable();
  const result = ticker
    ? await authPool.query(`SELECT ${COLUMNS} FROM osint_reviews WHERE ticker = $1 ORDER BY updated_at DESC`, [ticker])
    : await authPool.query(`SELECT ${COLUMNS} FROM osint_reviews ORDER BY ticker, updated_at DESC`);
  return result.rows;
}

export async function upsertOsintReview(review: Omit<OsintReview, "updatedAt" | "exportedAt" | "reviewerEmail"> & { canonicalUrl: string }, reviewer: { id?: string; email?: string | null }) {
  await ensureTable();
  const result = await authPool.query(
    `INSERT INTO osint_reviews (ticker, url, canonical_url, title, source, category, authority, amount_text, quote, event_date,
       decision_year, status, level, reviewer_id, reviewer_email)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
     ON CONFLICT (ticker, canonical_url) DO UPDATE SET
       url = EXCLUDED.url, title = EXCLUDED.title, source = EXCLUDED.source, category = EXCLUDED.category,
       authority = EXCLUDED.authority, amount_text = EXCLUDED.amount_text, quote = EXCLUDED.quote, event_date = EXCLUDED.event_date,
       decision_year = EXCLUDED.decision_year, status = EXCLUDED.status, level = EXCLUDED.level,
       reviewer_id = EXCLUDED.reviewer_id, reviewer_email = EXCLUDED.reviewer_email, updated_at = now(),
       -- Đổi quyết định sau khi đã xuất → cần xuất lại để nhóm cập nhật workbook.
       exported_at = CASE WHEN osint_reviews.status = EXCLUDED.status AND osint_reviews.level IS NOT DISTINCT FROM EXCLUDED.level
                          THEN osint_reviews.exported_at END
     RETURNING ${COLUMNS}`,
    [review.ticker, review.url, review.canonicalUrl, review.title, review.source, review.category, review.authority, review.amountText,
      review.quote, review.eventDate, review.decisionYear, review.status, review.level, reviewer.id ?? null, reviewer.email ?? null],
  );
  return result.rows[0] as OsintReview;
}

export async function deleteOsintReview(ticker: string, canonical: string) {
  await ensureTable();
  await authPool.query("DELETE FROM osint_reviews WHERE ticker = $1 AND canonical_url = $2", [ticker, canonical]);
}
