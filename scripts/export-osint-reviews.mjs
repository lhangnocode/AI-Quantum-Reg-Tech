// Chép sự kiện OSINT đã duyệt trên web (Neon, bảng osint_reviews) vào workbook – nguồn dữ liệu chuẩn.
//   npm run osint:export            # ghi vào data/QuantumRegTech_Input_Data_2025_Z.xlsx, đánh dấu exported_at
//   npm run osint:export -- --dry-run
// Chỉ xử lý dòng chưa xuất (exported_at IS NULL). "verified" → thêm dòng OSINT_Events (Include = 1) hoặc cập nhật dòng
// đã xuất trước đó; "rejected" → đặt Include = 0 cho dòng đã xuất trước đó. Không đụng dòng do nhóm nhập tay.
// Sau khi xuất: chạy `npm run data`, kiểm tra diff workbook rồi commit.
import { readFileSync } from "node:fs";
import ExcelJS from "exceljs";
import { Pool } from "@neondatabase/serverless";

const WORKBOOK = process.env.OSINT_EXPORT_WORKBOOK ?? "data/QuantumRegTech_Input_Data_2025_Z.xlsx";
const NOTE_PREFIX = "Duyệt trên web";
const CATEGORY = { tax: "Thuế", environment: "Môi trường", securities: "Chứng khoán", administrative: "Hành chính", other: "Khác" };
const dryRun = process.argv.includes("--dry-run");
const { DATABASE_URL } = process.env;
if (!DATABASE_URL) throw new Error("Thiếu DATABASE_URL trong .env.local.");

function canonicalUrl(value) {
  try {
    const url = new URL(value);
    url.hash = "";
    url.hostname = url.hostname.replace(/^www\./, "").toLowerCase();
    url.pathname = url.pathname.replace(/\/$/, "");
    return url.toString();
  } catch {
    return String(value ?? "").trim().toLowerCase();
  }
}
function readCsv(path) {
  const text = readFileSync(path, "utf8").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') quoted = false; else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(field); rows.push(row); row = []; field = ""; }
    else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [header, ...body] = rows.filter((r) => r.some((v) => v !== ""));
  return body.map((values) => Object.fromEntries(header.map((key, j) => [key, values[j] ?? ""])));
}
const cellText = (cell) => {
  const v = cell.value;
  if (v && typeof v === "object") return String(v.text ?? v.hyperlink ?? v.result ?? "");
  return String(v ?? "");
};

const pool = new Pool({ connectionString: DATABASE_URL });
try {
  const { rows: reviews } = await pool.query(
    `SELECT id, ticker, url, title, source, authority, category, event_date, decision_year, status, level, reviewer_email, updated_at
     FROM osint_reviews WHERE exported_at IS NULL ORDER BY ticker, updated_at`,
  ).catch((error) => {
    if (/relation .*osint_reviews.* does not exist/.test(error.message)) return { rows: [] };
    throw error;
  });
  if (!reviews.length) {
    console.log("Không có sự kiện mới cần xuất.");
    process.exit(0);
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(WORKBOOK);
  const ws = wb.getWorksheet("OSINT_Events");
  const header = ws.getRow(1).values.slice(1).map((v) => String(v ?? "").trim());
  const col = (name) => {
    const index = header.indexOf(name);
    if (index < 0) throw new Error(`OSINT_Events thiếu cột ${name}`);
    return index + 1;
  };
  // Tên ngắn của công ty mẹ (không lấy Entity của dòng cũ – có thể là công ty con).
  const entityByTicker = Object.fromEntries(readCsv("data/du_lieu_154_ma/cong_ty.csv").map((c) => [c.Ticker, c.Ten_ngan || c.Ticker]));
  let last = 1;
  const exported = new Map(); // ticker|url → row number (chỉ dòng do web xuất)
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const ticker = cellText(row.getCell(col("Ticker"))).trim();
    if (!ticker) continue;
    last = r;
    if (cellText(row.getCell(col("Note"))).startsWith(NOTE_PREFIX)) exported.set(`${ticker}|${canonicalUrl(cellText(row.getCell(col("Source_URL"))))}`, r);
  }
  const styleRow = ws.getRow(last);
  const write = (rowNumber, values) => {
    const row = ws.getRow(rowNumber);
    for (const [name, value] of Object.entries(values)) {
      const cell = row.getCell(col(name));
      cell.value = value;
      cell.style = { ...styleRow.getCell(col(name)).style };
    }
    row.commit();
  };

  let added = 0, updated = 0, excluded = 0, skipped = 0;
  for (const review of reviews) {
    const key = `${review.ticker}|${canonicalUrl(review.url)}`;
    const existing = exported.get(key);
    const date = new Date(review.updated_at).toISOString().slice(0, 10);
    const note = `${NOTE_PREFIX} ${date}${review.reviewer_email ? ` bởi ${review.reviewer_email}` : ""} (osint_reviews #${review.id})`;
    if (review.status === "rejected") {
      if (existing) { write(existing, { Include: 0, Effective_Level: { formula: `J${existing}*K${existing}`, result: 0 }, Note: note }); excluded++; } else skipped++;
      continue;
    }
    const r = existing ?? ++last;
    const year = review.decision_year, level = review.level;
    write(r, {
      Ticker: review.ticker, Entity: entityByTicker[review.ticker] ?? review.ticker, Is_Subsidiary: 0, Decision_Year: year,
      Date_Note: review.event_date ?? "", Authority: review.authority ?? "", Violation_Type: CATEGORY[review.category] ?? review.category ?? "",
      Summary: review.title ?? "", Proposed_Level: level, Include: 1,
      Forecast_Year: { formula: `D${r}+1`, result: year + 1 }, Effective_Level: { formula: `J${r}*K${r}`, result: level },
      Source_URL: review.url, Note: note,
    });
    if (existing) updated++; else { added++; exported.set(key, r); }
  }

  console.log(`${dryRun ? "[dry-run] " : ""}Thêm ${added}, cập nhật ${updated}, loại (Include = 0) ${excluded}, bỏ qua ${skipped} (Bỏ nhưng chưa từng xuất).`);
  if (dryRun) process.exit(0);
  await wb.xlsx.writeFile(WORKBOOK);
  await pool.query("UPDATE osint_reviews SET exported_at = now() WHERE id = ANY($1::bigint[])", [reviews.map((r) => r.id)]);
  console.log(`Đã ghi ${WORKBOOK}. Chạy "npm run data" rồi kiểm tra và commit workbook.`);
} finally {
  await pool.end();
}
