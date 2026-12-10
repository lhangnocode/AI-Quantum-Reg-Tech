#!/usr/bin/env python3
"""Lấy dữ liệu tài chính và giá cho các mã F&B từ API dữ liệu của VNDirect.

Chỉ dùng thư viện chuẩn của Python 3.9+, không cần cài thêm gói nào.

    python3 lay_du_lieu_tai_chinh.py                 # 54 mã + IDP, BCTC 2021-2025
    python3 lay_du_lieu_tai_chinh.py --ma VNM,SAB    # chỉ chạy vài mã
    python3 lay_du_lieu_tai_chinh.py --dung-cache    # dùng lại dữ liệu đã tải trong ket_qua/raw

Kết quả nằm trong thư mục ket_qua/:
    danh_sach_ma.csv             mã, sàn, ngành, thanh khoản, tầng 1/2
    GOC_ZSCORE.csv               đúng 16 cột như sheet GOC_ZSCORE (đơn vị tỷ đồng; giá nghìn đồng);
                                 cột Rf, MRP để trống vì lấy từ sheet Params
    GOC_RREAL.csv                đúng 5 cột như sheet GOC_RREAL (giá điều chỉnh)
    market_prices_monthly.csv    cùng định dạng data/market_prices_monthly.csv của repo
    market_prices_weekly.csv     giá điều chỉnh phiên cuối mỗi tuần + VNINDEX (dùng cho hiệp phương sai)
    chi_tiet_zscore.csv          X1–X5, Z, vùng, kỳ BCTC, nguồn số cổ phiếu, kiểm tra
    canh_bao.csv                 mọi điểm cần người xem lại
    raw/                         phản hồi gốc của API, để truy vết nguồn và chạy lại khi API không vào được

Lưu ý: đây là API nội bộ phía sau trang dstock.vndirect.com.vn, không có tài liệu
chính thức và có thể thay đổi. Cần kiểm tra điều khoản sử dụng trước khi dùng chính thức.
"""
from __future__ import annotations

import argparse
import csv
import json
import statistics
import sys
import time
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

API = "https://api-finfo.vndirect.com.vn/v4/"
HEADERS = {
    "User-Agent": "Mozilla/5.0",
    "Origin": "https://dstock.vndirect.com.vn",
    "Referer": "https://dstock.vndirect.com.vn/",
}

# 54 mã ICB 3530/3570 có GTGD bình quân 2025 >= 0,1 tỷ/phiên và < 20% phiên không khớp,
# cộng IDP (thuộc 9 mã vòng bán kết). Tầng được tính lại từ dữ liệu giá mỗi lần chạy.
UNIVERSE = {
    "MSN": "Sản xuất thực phẩm", "VNM": "Sản xuất thực phẩm", "DBC": "Sản xuất thực phẩm",
    "HAG": "Sản xuất thực phẩm", "BAF": "Sản xuất thực phẩm", "VHC": "Sản xuất thực phẩm",
    "ANV": "Sản xuất thực phẩm", "SAB": "Đồ uống", "MCH": "Sản xuất thực phẩm",
    "PAN": "Sản xuất thực phẩm", "SBT": "Sản xuất thực phẩm", "HNG": "Sản xuất thực phẩm",
    "KDC": "Sản xuất thực phẩm", "NAF": "Đồ uống", "QNS": "Sản xuất thực phẩm",
    "IDI": "Sản xuất thực phẩm", "MML": "Sản xuất thực phẩm", "HSL": "Sản xuất thực phẩm",
    "LSS": "Sản xuất thực phẩm", "FMC": "Sản xuất thực phẩm", "HNM": "Sản xuất thực phẩm",
    "CTP": "Sản xuất thực phẩm", "VLC": "Sản xuất thực phẩm", "MPC": "Sản xuất thực phẩm",
    "TSC": "Sản xuất thực phẩm", "CMX": "Sản xuất thực phẩm", "SLS": "Sản xuất thực phẩm",
    "ANT": "Sản xuất thực phẩm", "AFX": "Sản xuất thực phẩm", "MCM": "Sản xuất thực phẩm",
    "SMB": "Đồ uống", "KHS": "Sản xuất thực phẩm", "TFC": "Sản xuất thực phẩm",
    "ABT": "Sản xuất thực phẩm", "ACL": "Sản xuất thực phẩm", "CBS": "Sản xuất thực phẩm",
    "MLS": "Sản xuất thực phẩm", "VCF": "Đồ uống", "VSF": "Sản xuất thực phẩm",
    "APF": "Sản xuất thực phẩm", "SEA": "Sản xuất thực phẩm", "CAT": "Sản xuất thực phẩm",
    "NSC": "Sản xuất thực phẩm", "SGC": "Sản xuất thực phẩm", "TT6": "Sản xuất thực phẩm",
    "ILA": "Sản xuất thực phẩm", "LAF": "Sản xuất thực phẩm", "SAF": "Sản xuất thực phẩm",
    "PSL": "Sản xuất thực phẩm", "BHN": "Đồ uống", "SKV": "Đồ uống",
    "AGX": "Sản xuất thực phẩm", "SKH": "Đồ uống", "IFS": "Sản xuất thực phẩm",
    "IDP": "Sản xuất thực phẩm",
}

# Mã số Thông tư 200 -> itemCode của VNDirect (đã đối chiếu với BCTC VNM 2019 bản PDF).
ITEMS = {
    "TS_ngan_han": 11000,      # 100
    "Tong_TS": 12700,          # 270
    "Tong_No": 13000,          # 300
    "No_ngan_han": 13100,      # 310
    "Von_chu_so_huu": 14000,   # 400 (chỉ dùng để kiểm tra 270 = 300 + 400)
    "LN_chua_PP": 14200,       # 421
    "Doanh_thu": 21001,        # 10 (doanh thu thuần)
    "LNTT": 23800,             # 50
    "Chi_phi_lai_vay": 22510,  # 23
    "Von_gop": 14110,          # 411 (dự phòng khi API không có số cổ phiếu lưu hành)
}
REQUIRED = ["TS_ngan_han", "Tong_TS", "Tong_No", "No_ngan_han", "LN_chua_PP", "Doanh_thu", "LNTT"]

# Ngưỡng Altman (1968) mặc định; repo đọc ngưỡng thật từ sheet Params.
Z_DISTRESS, Z_SAFE = 1.81, 2.99
TANG1_GTGD_TY, TANG1_PHIEN_0 = 1.0, 0.05
# Beta: lợi suất TUẦN, 24 tháng tính đến ngày kết thúc kỳ của Data_Year, so với CHỈ SỐ CỦA SÀN
# mà mã đang niêm yết tại ngày đó (HOSE -> VNINDEX, HNX -> HNX-Index, UPCoM -> UPCoM-Index).
# Cách này tái lập được beta nhóm đã dùng (QNS, IDP khớp tới ±0,07; đã thử ngày/tuần/tháng x 12–60 tháng).
INDEX_BY_FLOOR = {"HOSE": "VNINDEX", "HNX": "HNX", "UPCOM": "UPCOM"}
BETA_THANG, BETA_TOI_THIEU_TUAN = 24, 52


def fetch(path: str, cache: Path, use_cache: bool) -> list[dict]:
    if use_cache and cache.exists():
        return json.loads(cache.read_text(encoding="utf-8"))
    last_error = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(API + path, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = json.load(resp).get("data", [])
            cache.parent.mkdir(parents=True, exist_ok=True)
            cache.write_text(json.dumps({"url": API + path, "data": data}, ensure_ascii=False), encoding="utf-8")
            time.sleep(0.3)
            return data
        except Exception as exc:  # mạng chập chờn: thử lại
            last_error = exc
            time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"Không gọi được {path}: {last_error}")


def load(path: str, cache: Path, use_cache: bool) -> list[dict]:
    data = fetch(path, cache, use_cache)
    return data["data"] if isinstance(data, dict) else data


def q(**kw: str) -> str:
    return "~".join(f"{k}:{v}" for k, v in kw.items())


def month_ends(rows: list[dict]) -> dict[str, dict]:
    """Phiên cuối cùng của mỗi tháng -> bản ghi giá."""
    out: dict[str, dict] = {}
    for r in sorted(rows, key=lambda r: r["date"]):
        out[r["date"][:7]] = r
    return out


def week_ends(rows: list[dict]) -> dict[tuple, dict]:
    """Phiên cuối cùng của mỗi tuần -> bản ghi giá. Tuần vắt qua năm mới được tách đôi
    để luôn giữ phiên cuối năm (31/12) làm mốc."""
    out: dict[tuple, dict] = {}
    for r in sorted(rows, key=lambda r: r["date"]):
        d = date.fromisoformat(r["date"])
        out[(d.year, *d.isocalendar()[:2])] = r
    return out


def last_on_or_before(rows: list[dict], day: str) -> dict | None:
    best = None
    for r in rows:
        if r["date"] <= day and (best is None or r["date"] > best["date"]):
            best = r
    return best


def beta(prices: list[dict], index_close: dict[str, float], end: str) -> tuple[float | None, int]:
    """Beta tuần: phiên cuối mỗi tuần ISO có cả giá cổ phiếu và VNINDEX, trong BETA_THANG tháng đến `end`."""
    e = date.fromisoformat(end)
    start = (e.replace(day=28) if (e.month, e.day) == (2, 29) else e).replace(year=e.year - BETA_THANG // 12).isoformat()
    weeks: dict[tuple, dict] = {}
    for r in prices:
        if start <= r["date"] <= end and r["date"] in index_close and r["adClose"]:
            weeks[date.fromisoformat(r["date"]).isocalendar()[:2]] = r
    pts = [weeks[w] for w in sorted(weeks)]
    rs = [b["adClose"] / a["adClose"] - 1 for a, b in zip(pts, pts[1:])]
    rm = [index_close[b["date"]] / index_close[a["date"]] - 1 for a, b in zip(pts, pts[1:])]
    if len(rs) < BETA_TOI_THIEU_TUAN:
        return None, len(rs)
    ms, mm = statistics.fmean(rs), statistics.fmean(rm)
    cov = sum((a - ms) * (b - mm) for a, b in zip(rs, rm))
    var = sum((b - mm) ** 2 for b in rm)
    return cov / var, len(rs)


def zone(z: float) -> str:
    return "distress" if z < Z_DISTRESS else "safe" if z > Z_SAFE else "grey"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--ma", help="Danh sách mã, cách nhau bởi dấu phẩy (mặc định: toàn bộ UNIVERSE)")
    ap.add_argument("--tu-nam", type=int, default=2021)
    ap.add_argument("--den-nam", type=int, default=2025)
    ap.add_argument("--gia-tu", default="2018-01-01", help="Ngày bắt đầu lấy giá")
    ap.add_argument("--out", default=str(Path(__file__).resolve().parent / "ket_qua"))
    ap.add_argument("--dung-cache", action="store_true", help="Dùng phản hồi đã lưu trong raw/ thay vì gọi API")
    args = ap.parse_args()

    tickers = [t.strip().upper() for t in args.ma.split(",")] if args.ma else list(UNIVERSE)
    out = Path(args.out)
    raw = out / "raw"
    today = date.today().isoformat()
    warnings: list[dict] = []

    def warn(ma: str, nam, muc: str, chi_tiet: str) -> None:
        warnings.append({"Ticker": ma, "Data_Year": nam, "Muc": muc, "Chi_tiet": chi_tiet})

    indexes: dict[str, dict[str, float]] = {}
    for code in INDEX_BY_FLOOR.values():
        rows = load(f"vnmarket_prices?sort=date&size=9999&q={q(code=code, date=f'gte:{args.gia_tu}')}",
                    raw / f"{code}_prices.json", args.dung_cache)
        rows.sort(key=lambda r: r["date"])  # API trả giá mới nhất trước
        indexes[code] = {r["date"]: r["close"] for r in rows}
        if code == "VNINDEX":
            index_rows = rows

    universe_rows, z_rows, detail_rows, rreal_rows = [], [], [], []
    monthly: dict[str, dict[str, float]] = {}
    weekly: dict[tuple, dict[str, float]] = {}

    for n, ma in enumerate(tickers, 1):
        print(f"[{n}/{len(tickers)}] {ma}", flush=True)
        try:
            info = load(f"stocks?q={q(code=ma)}", raw / f"{ma}_stock.json", args.dung_cache)
            prices = load(f"stock_prices?sort=date&size=9999&q={q(code=ma, date=f'gte:{args.gia_tu}')}",
                          raw / f"{ma}_prices.json", args.dung_cache)
            fs = load(f"financial_statements?size=10000&q={q(code=ma, reportType='ANNUAL', modelType='1,2', fiscalDate=f'gte:{args.tu_nam}-01-01')}",
                      raw / f"{ma}_bctc.json", args.dung_cache)
            shares = load(f"ratios?sort=reportDate&size=200&q={q(code=ma, itemCode='51004')}",
                          raw / f"{ma}_shares.json", args.dung_cache)
        except RuntimeError as exc:
            warn(ma, "", "loi_api", str(exc))
            continue

        prices.sort(key=lambda r: r["date"])  # API trả giá mới nhất trước
        floor = info[0].get("floor", "") if info else ""
        # Thanh khoản năm den_nam (năm cuối cùng của dữ liệu).
        yr = [r for r in prices if r["date"][:4] == str(args.den_nam)]
        gtgd = statistics.mean(r["close"] * 1000 * (r["nmVolume"] or 0) for r in yr) / 1e9 if yr else 0.0
        phien0 = sum(1 for r in yr if not r["nmVolume"]) / len(yr) if yr else 1.0
        tang = 1 if gtgd >= TANG1_GTGD_TY and phien0 < TANG1_PHIEN_0 else 2
        stock_m = month_ends(prices)
        universe_rows.append({
            "Ticker": ma, "San": floor, "Nganh": UNIVERSE.get(ma, ""), "Tang": tang,
            f"GTGD_binh_quan_{args.den_nam}_ty": round(gtgd, 3), f"Ty_le_phien_khong_GD_{args.den_nam}": round(phien0, 3),
            "So_thang_gia": len(stock_m), "Gia_tu": prices[0]["date"] if prices else "",
        })
        for m, r in stock_m.items():
            monthly.setdefault(m, {})[ma] = r["adClose"]
        for wk, r in week_ends(prices).items():
            weekly.setdefault(wk, {})[ma] = r["adClose"]

        # Gom BCTC theo kỳ.
        by_period: dict[str, dict[int, float]] = {}
        for r in fs:
            by_period.setdefault(r["fiscalDate"], {})[int(r["itemCode"])] = r["numericValue"]
        periods = sorted(p for p in by_period if args.tu_nam <= int(p[:4]) <= args.den_nam)
        years_seen: dict[int, str] = {}
        for p in periods:
            y = int(p[:4])
            if y in years_seen:  # hai kỳ trong cùng năm (đổi niên độ): giữ kỳ muộn hơn, cảnh báo
                warn(ma, y, "hai_ky_trong_nam", f"Có kỳ {years_seen[y]} và {p}; dùng {p}. Có thể là kỳ chuyển đổi "
                     "niên độ: kiểm tra số tháng của kỳ trên BCTC gốc trước khi so sánh doanh thu, lợi nhuận")
            years_seen[y] = p
        for y in range(args.tu_nam, args.den_nam + 1):
            if y not in years_seen:
                warn(ma, y, "thieu_bctc", "API không có BCTC năm này")

        share_hist = sorted((r["reportDate"], r["value"]) for r in shares if r.get("value"))

        for y, p in sorted(years_seen.items()):
            v = by_period[p]
            raw_vals = {k: v.get(code) for k, code in ITEMS.items()}
            missing = [k for k in REQUIRED if raw_vals[k] is None]
            if missing:
                warn(ma, y, "thieu_chi_tieu", ", ".join(missing))
                continue
            ty = {k: (val / 1e9 if val is not None else None) for k, val in raw_vals.items()}
            if ty["Chi_phi_lai_vay"] is None:
                ty["Chi_phi_lai_vay"] = 0.0
                warn(ma, y, "thieu_lai_vay", "Không có mã 23; tạm coi bằng 0")
            ty["Chi_phi_lai_vay"] = abs(ty["Chi_phi_lai_vay"])

            checks = []
            if not p.endswith("-12-31"):
                checks.append(f"ky_{p}")
                warn(ma, y, "ky_khong_phai_31_12", f"Kỳ BCTC kết thúc {p}")
            if ty["Von_chu_so_huu"] is not None and ty["Tong_TS"]:
                lech = abs(ty["Tong_TS"] - ty["Tong_No"] - ty["Von_chu_so_huu"]) / ty["Tong_TS"]
                if lech > 0.001:
                    checks.append("270!=300+400")
                    warn(ma, y, "dang_thuc_can_doi", f"Lệch {lech:.2%}")

            px = last_on_or_before(prices, p)
            if px is None:
                warn(ma, y, "thieu_gia", f"Không có giá đến {p}")
                continue
            if (date.fromisoformat(p) - date.fromisoformat(px["date"])).days > 10:
                checks.append("gia_cu")
                warn(ma, y, "gia_cu", f"Phiên gần nhất trước {p} là {px['date']}")

            sh = [val for d, val in share_hist if d <= p]
            if sh:
                kl, nguon_kl = sh[-1], "API ratios 51004"
            elif share_hist and share_hist[0][0][:4] == str(y):
                kl, nguon_kl = share_hist[0][1], f"API ratios 51004 ({share_hist[0][0]})"
            elif raw_vals["Von_gop"]:
                kl, nguon_kl = raw_vals["Von_gop"] / 10_000, "Vốn góp / 10.000 (chưa trừ cổ phiếu quỹ)"
                warn(ma, y, "so_cp_uoc_tinh", nguon_kl)
            else:
                warn(ma, y, "thieu_so_cp", "Không có số cổ phiếu lưu hành")
                continue

            cap_ty = px["close"] * kl / 1e6  # nghìn đồng x cổ phiếu -> tỷ đồng
            ta = ty["Tong_TS"]
            x = {
                "X1": (ty["TS_ngan_han"] - ty["No_ngan_han"]) / ta,
                "X2": ty["LN_chua_PP"] / ta,
                "X3": (ty["LNTT"] + ty["Chi_phi_lai_vay"]) / ta,
                "X4": cap_ty / ty["Tong_No"] if ty["Tong_No"] else None,
                "X5": ty["Doanh_thu"] / ta,
            }
            z = None if x["X4"] is None else 1.2 * x["X1"] + 1.4 * x["X2"] + 3.3 * x["X3"] + 0.6 * x["X4"] + x["X5"]
            idx_code = INDEX_BY_FLOOR.get(px.get("floor") or floor, "VNINDEX")
            b, b_obs = beta(prices, indexes[idx_code], p)
            if b is None:
                warn(ma, y, "beta_thieu_du_lieu", f"Chỉ có {b_obs} tuần lợi suất")

            z_rows.append({
                "Data_Year": y, "Forecast_Year": y + 1, "Ticker": ma,
                **{k: round(ty[k], 2) for k in ["TS_ngan_han", "Tong_TS", "No_ngan_han", "Tong_No", "LN_chua_PP",
                                               "Doanh_thu", "LNTT", "Chi_phi_lai_vay"]},
                "Gia_dong_cua": px["close"], "KL_cp": int(kl), "Beta": None if b is None else round(b, 2),
                "Rf": "", "MRP": "",
            })
            detail_rows.append({
                "Data_Year": y, "Ticker": ma, "Tang": tang, "Ky_BCTC": p, "Ngay_gia": px["date"],
                "Von_hoa_ty": round(cap_ty, 2), "Nguon_KL_cp": nguon_kl,
                **{k: (None if val is None else round(val, 4)) for k, val in x.items()},
                "Z_Score": None if z is None else round(z, 3), "Vung": None if z is None else zone(z),
                "Beta_chi_so": idx_code, "Beta_so_tuan": b_obs, "Kiem_tra": ";".join(checks) or "OK",
            })

            # Lợi suất thực tế năm dự báo: giá điều chỉnh cuối năm y -> cuối năm y+1.
            end_next = last_on_or_before(prices, f"{y + 1}-12-31")
            if end_next and end_next["date"][:4] == str(y + 1) and f"{y + 1}-12-31" <= today:
                rreal_rows.append({"Data_Year": y, "Forecast_Year": y + 1, "Ticker": ma,
                                   "Gia_adj_dau": px["adClose"], "Gia_adj_cuoi": end_next["adClose"]})

    for m, r in month_ends(index_rows).items():
        monthly.setdefault(m, {})["VNINDEX"] = r["close"]

    out.mkdir(parents=True, exist_ok=True)

    def write(name: str, rows: list[dict], fields: list[str] | None = None) -> None:
        fields = fields or (list(rows[0]) if rows else [])
        with open(out / name, "w", newline="", encoding="utf-8-sig") as f:
            w = csv.DictWriter(f, fieldnames=fields)
            w.writeheader()
            w.writerows(rows)

    write("danh_sach_ma.csv", universe_rows)
    write("GOC_ZSCORE.csv", z_rows, ["Data_Year", "Forecast_Year", "Ticker", "TS_ngan_han", "Tong_TS", "No_ngan_han",
                                     "Tong_No", "LN_chua_PP", "Doanh_thu", "LNTT", "Chi_phi_lai_vay", "Gia_dong_cua",
                                     "KL_cp", "Beta", "Rf", "MRP"])
    write("GOC_RREAL.csv", rreal_rows, ["Data_Year", "Forecast_Year", "Ticker", "Gia_adj_dau", "Gia_adj_cuoi"])
    write("chi_tiet_zscore.csv", detail_rows)
    write("canh_bao.csv", warnings, ["Ticker", "Data_Year", "Muc", "Chi_tiet"])

    # Giá tháng: khóa là ngày phiên cuối tháng của VNINDEX, giống file của repo.
    idx_dates = {m: r["date"] for m, r in month_ends(index_rows).items()}
    cols = [t for t in tickers if any(t in monthly.get(m, {}) for m in idx_dates)] + ["VNINDEX"]
    with open(out / "market_prices_monthly.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["date", *cols])
        for m in sorted(idx_dates):
            if m >= today[:7]:  # bỏ tháng hiện tại vì chưa kết thúc
                continue
            w.writerow([idx_dates[m], *[monthly.get(m, {}).get(c, "") for c in cols]])

    # Giá tuần: khóa là phiên cuối tuần của VNINDEX; bỏ tuần hiện tại vì chưa kết thúc.
    t = date.today()
    this_week = (t.year, *t.isocalendar()[:2])
    idx_weeks = {wk: r for wk, r in week_ends(index_rows).items() if wk < this_week}
    with open(out / "market_prices_weekly.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["date", *cols])
        for wk in sorted(idx_weeks):
            vals = weekly.get(wk, {})
            w.writerow([idx_weeks[wk]["date"], *[vals.get(c, "") for c in cols[:-1]], idx_weeks[wk]["close"]])

    t1 = sum(1 for r in universe_rows if r["Tang"] == 1)
    print(f"\nXong: {len(universe_rows)} mã (tầng 1: {t1}), {len(z_rows)} dòng GOC_ZSCORE, "
          f"{len(rreal_rows)} dòng GOC_RREAL, {len(warnings)} cảnh báo -> {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
