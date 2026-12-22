import { describe, expect, it } from "vitest";
import { canonicalUrl, eventDecisionYear } from "@/lib/osint-url";
import { savedLevelsByYear, type SavedOsintReview } from "@/store/osint-reviews";

const review = (over: Partial<SavedOsintReview>): SavedOsintReview => ({
  ticker: "PAN", url: "https://vietnamnet.vn/a", title: "", source: "", category: null, authority: null, amountText: null, quote: null,
  eventDate: "2026-11-27", decisionYear: 2026, status: "verified", level: 2, reviewerEmail: null, updatedAt: "", exportedAt: null, ...over,
});

describe("OSINT đã duyệt trên web", () => {
  it("năm dữ liệu lấy từ ngày sự kiện, rồi ngày đăng", () => {
    expect(eventDecisionYear("2026-11-27", "2025-01-01")).toBe(2026);
    expect(eventDecisionYear(undefined, "2025-03-04")).toBe(2025);
    expect(eventDecisionYear(undefined, "")).toBeNull();
  });

  it("so trùng URL bỏ www, hash và dấu / cuối", () => {
    expect(canonicalUrl("https://www.Vietnamnet.vn/a/#x")).toBe(canonicalUrl("https://vietnamnet.vn/a"));
  });

  it("mức đã lưu = mức cao nhất theo năm dữ liệu, không cộng dồn, bỏ qua sự kiện bị Bỏ", () => {
    const levels = savedLevelsByYear([
      review({ level: 1, url: "https://x.vn/1" }),
      review({ level: 2, url: "https://x.vn/2" }),
      review({ status: "rejected", level: null, url: "https://x.vn/3" }),
      review({ decisionYear: 2025, level: 3, url: "https://x.vn/4" }),
    ]);
    expect(levels).toEqual({ "2026:PAN": 2, "2025:PAN": 3 });
  });
});
