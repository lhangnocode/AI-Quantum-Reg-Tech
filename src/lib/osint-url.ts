/** Chuẩn hoá URL nguồn OSINT để so trùng (bỏ www, #hash, dấu / cuối). Dùng chung cho trình duyệt và server. */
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

/** Năm dữ liệu t của sự kiện (sự kiện năm t → P_OSINT năm t, dự báo t+1). Không có ngày → null. */
export function eventDecisionYear(...dates: Array<string | undefined | null>): number | null {
  for (const value of dates) {
    const match = value ? /^(\d{4})/.exec(value.trim()) : null;
    if (match) return Number(match[1]);
  }
  return null;
}
