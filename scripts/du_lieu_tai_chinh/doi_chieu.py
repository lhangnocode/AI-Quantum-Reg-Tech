#!/usr/bin/env python3
"""Đối chiếu dữ liệu nhóm nhập tay (file .xlsx) với dữ liệu lấy từ API (ket_qua/).

    pip install openpyxl
    python3 doi_chieu.py duong_dan/QuantumRegTech_Input_Data_2025_Z.xlsx

Ghi ket_qua/doi_chieu.csv: mỗi ô lệch một dòng, kèm mức lệch.
- Số BCTC (tỷ đồng): coi là khớp nếu lệch <= 0,05% hoặc <= 0,02 tỷ (sai số làm tròn).
- Giá đóng cửa, số cổ phiếu: phải khớp tuyệt đối.
- Beta: lệch tới 0,10 coi là chấp nhận được (khác cửa sổ, khác cách tính).
- GOC_RREAL: so lợi suất (cuối/đầu - 1), vì giá điều chỉnh thay đổi mỗi lần chia cổ tức.
"""
import csv
import sys
from pathlib import Path

import openpyxl

OUT = Path(__file__).resolve().parent / "ket_qua"
BCTC = ["TS_ngan_han", "Tong_TS", "No_ngan_han", "Tong_No", "LN_chua_PP", "Doanh_thu", "LNTT", "Chi_phi_lai_vay"]


def sheet_rows(wb, name):
    rows = [r for r in wb[name].iter_rows(values_only=True) if r[0] is not None]
    head = [str(h).strip() for h in rows[0]]
    return [dict(zip(head, r)) for r in rows[1:]]


def api_rows(name):
    with open(OUT / name, encoding="utf-8-sig") as f:
        return {(int(r["Data_Year"]), r["Ticker"]): r for r in csv.DictReader(f)}


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    wb = openpyxl.load_workbook(sys.argv[1], data_only=True, read_only=True)
    api_z, api_r = api_rows("GOC_ZSCORE.csv"), api_rows("GOC_RREAL.csv")
    diffs, total = [], 0

    for r in sheet_rows(wb, "GOC_ZSCORE"):
        key = (int(r["Data_Year"]), r["Ticker"])
        a = api_z.get(key)
        if a is None:
            diffs.append([*key, "(cả dòng)", "", "", "", "API không có dòng này"])
            continue
        for col in BCTC + ["Gia_dong_cua", "KL_cp", "Beta"]:
            if r.get(col) is None or a.get(col) in ("", None):
                continue
            total += 1
            x, y = float(r[col]), float(a[col])
            d = y - x
            if col in BCTC:
                ok = abs(d) <= 0.02 or (y and abs(d / y) <= 0.0005)
            elif col == "Beta":
                ok = abs(d) <= 0.10
            else:
                ok = abs(d) < 1e-9
            if not ok:
                rel = f"{d / y:+.2%}" if y else ""
                diffs.append([*key, col, x, y, rel, ""])

    for r in sheet_rows(wb, "GOC_RREAL"):
        key = (int(r["Data_Year"]), r["Ticker"])
        a = api_r.get(key)
        if a is None:
            continue
        total += 1
        x = float(r["Gia_adj_cuoi"]) / float(r["Gia_adj_dau"]) - 1
        y = float(a["Gia_adj_cuoi"]) / float(a["Gia_adj_dau"]) - 1
        if abs(x - y) > 0.005:
            diffs.append([*key, "Loi_suat_thuc_te", round(x, 4), round(y, 4), f"{y - x:+.2%} điểm", ""])

    with open(OUT / "doi_chieu.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["Data_Year", "Ticker", "Cot", "File_nhom", "API", "Lech", "Ghi_chu"])
        w.writerows(sorted(diffs, key=lambda d: (d[1], d[0])))
    print(f"So {total} ô, lệch {len(diffs)} ô -> {OUT / 'doi_chieu.csv'}")


if __name__ == "__main__":
    main()
