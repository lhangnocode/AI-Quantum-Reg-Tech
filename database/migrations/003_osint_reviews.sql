-- Sự kiện OSINT người dùng đã duyệt trên web (Chấp nhận mức 1–3 hoặc Bỏ). Lưu bền vững thay vì chỉ trong phiên.
-- Workbook vẫn là nguồn chuẩn: `npm run osint:export` chép các dòng "verified" chưa xuất vào sheet OSINT_Events.
-- API /api/osint/reviews cũng tự tạo bảng này nếu chưa có (idempotent).

CREATE TABLE IF NOT EXISTS osint_reviews (
    id             BIGSERIAL PRIMARY KEY,
    ticker         TEXT NOT NULL,
    url            TEXT NOT NULL,
    canonical_url  TEXT NOT NULL,
    title          TEXT NOT NULL DEFAULT '',
    source         TEXT NOT NULL DEFAULT '',
    category       TEXT,
    authority      TEXT,
    amount_text    TEXT,
    quote          TEXT,
    event_date     TEXT,
    decision_year  INTEGER NOT NULL,
    status         TEXT NOT NULL CHECK (status IN ('verified', 'rejected')),
    level          INTEGER CHECK (level BETWEEN 1 AND 3),
    reviewer_id    TEXT,
    reviewer_email TEXT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    exported_at    TIMESTAMPTZ,
    CONSTRAINT osint_reviews_level_ck CHECK ((status = 'verified') = (level IS NOT NULL)),
    UNIQUE (ticker, canonical_url)
);
CREATE INDEX IF NOT EXISTS osint_reviews_ticker_idx ON osint_reviews (ticker);
