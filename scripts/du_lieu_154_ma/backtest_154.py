#!/usr/bin/env python3
"""Backtest walk-forward (γ, δ chỉ chọn từ các kỳ trước ngày mua) trên 154 mã — cùng mô hình, cùng lịch với scripts/du_lieu_31_ma.

Quy tắc TẠM (nhóm chưa chốt):
  - ESG: phân vị trong cùng nhóm ngành. Trọng số E/S/G theo ngành ICB của từng mã, lấy từ trọng số cấp
    "dimension" của S&P Global CSA 2026 (Weights Overview, portal.s1.spglobal.com/survey/documents/CSA_Weights.pdf),
    ánh xạ ICB → ngành S&P ở TRONG_SO_NGANH. Đặt TRONG_SO_THEO_NGANH = False để quay lại 0,40/0,35/0,25.
  - Ngưỡng tối thiểu: mã có dưới NGUONG_ESG chỉ số ESG đạt kiểm tra (OK) trong năm báo cáo thì không xếp hạng ESG
    → không vào danh mục kỳ đó.
  - Altman Z″ (1995) cho ngành ICB không sản xuất (bất động sản, điện, nước, dầu khí, vận tải, bán lẻ, công nghệ…);
    Z gốc cho sản xuất. Rf, MRP giữ như cũ.
  - Mỗi mã tối đa 40% (như 31 mã). Chạy 2 phương án: không giới hạn ngành, và mỗi nhóm ngành tối đa 30%.
Ghi kết quả vào scripts/du_lieu_154_ma/ket_qua/.
Chạy: python backtest_154.py            (không có OSINT, ghi ket_qua/)
      python backtest_154.py --osint    (R_fin + P_OSINT của năm dữ liệu t, ghi ket_qua/backtest_OSINT_154_ma/)
"""
from __future__ import annotations

import csv
import itertools
import sys
from pathlib import Path

import numpy as np
from scipy.optimize import minimize

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "du_lieu_31_ma"))
sys.path.insert(0, str(HERE))
import backtest as bt  # noqa: E402
from xuat_du_lieu_154 import NHOM_FNB, nap_ma_moi  # noqa: E402

OUT = HERE / "ket_qua"
LUOI = [round(0.1 * i, 1) for i in range(11)]
NAM = [2022, 2023, 2024, 2025, 2026]
TRAN_NGANH = 0.30
Z2_SAFE, Z2_DISTRESS = 2.6, 1.1
# Ngành ICB không sản xuất → dùng Z″. Nhóm "Xây dựng & Vật liệu" (ICB gộp nhà thầu và sản xuất vật liệu) giữ Z gốc.
ICB_KHONG_SX = {"Dịch vụ Đầu tư Bất Động Sản", "Điện lực", "Ga, nước & dịch vụ công cộng gia dụng",
                "Dụng cụ, dịch vụ & Phân phối Dầu", "Sản xuất dầu khí", "Khai thác mỏ", "Giao thông công nghiệp",
                "Bán lẻ", "Phần mềm & Dịch vụ máy tính", "Viễn thông cố định", "Du lịch & Giải trí",
                "Dụng cụ & dịch vụ y tế"}

NGUONG_ESG = 8
TRONG_SO_THEO_NGANH = True
# ICB (cong_ty.csv, cột Nganh) → (mã ngành S&P CSA 2026, E, S, G&Economic) theo trang tương ứng của CSA_Weights.pdf.
TRONG_SO_NGANH = {
    "Sản xuất thực phẩm": ("FOA", 37, 31, 32), "Đồ uống": ("BVG", 36, 34, 30), "Bán lẻ": ("RTS", 30, 34, 36),
    "Hàng gia dụng": ("DHP", 30, 34, 36), "Ôtô & phụ tùng ôtô": ("ATX", 39, 28, 33),
    "Dịch vụ Đầu tư Bất Động Sản": ("REM", 37, 34, 29), "Phần mềm & Dịch vụ máy tính": ("TSV", 27, 36, 37),
    "Viễn thông cố định": ("TLS", 25, 39, 36), "Dược phẩm & công nghệ sinh học": ("DRG", 18, 43, 39),
    "Dụng cụ & dịch vụ y tế": ("HEA", 15, 43, 42), "Hàng hóa cá nhân": ("TEX", 37, 33, 30),
    "Công nghiệp tổng hợp": ("IDD", 35, 31, 34), "Hóa chất": ("CHM", 38, 33, 29),
    "Du lịch & Giải trí": ("AIR", 33, 37, 30),  # chỉ gồm VJC, HVN (hàng không)
    "Dụng cụ điện & Điện tử": ("ELQ", 35, 30, 35), "Giao thông công nghiệp": ("TRA", 29, 42, 29),
    "Khai thác mỏ": ("MNX", 37, 32, 31), "Kim loại công nghiệp": ("STL", 37, 33, 30),
    "Xây dựng & Vật liệu": ("CON", 33, 33, 34), "Dụng cụ, dịch vụ & Phân phối Dầu": ("OIE", 35, 31, 34),
    "Ga, nước & dịch vụ công cộng gia dụng": ("GAS+MUW", 42.5, 33, 24.5),  # trung bình GAS (38/36/26) và MUW (47/30/23)
    "Sản xuất dầu khí": ("OGR", 40, 24, 36), "Điện lực": ("ELC", 45, 32, 23),
}
import csv as _csv  # noqa: E402
NGANH = {r["Ticker"]: r["Nganh"] for r in _csv.DictReader(open(HERE.parents[1] / "data/du_lieu_154_ma/cong_ty.csv", encoding="utf-8-sig"))}

ds_moi, _ = nap_ma_moi()
NHOM = {ma: NHOM_FNB for ma in bt.TANG1} | {r["Ticker"]: r["Nhom"] for r in ds_moi}
ICB = {r["Ticker"]: r["Nganh_ICB"] for r in ds_moi}  # 31 mã F&B: sản xuất thực phẩm → Z gốc
bt.TANG1 = list(bt.TANG1) + [r["Ticker"] for r in ds_moi]  # mot_ky duyệt danh sách này
_diem_esg_goc = bt.diem_esg


def trong_so(ma):
    if not TRONG_SO_THEO_NGANH:
        return 0.40, 0.35, 0.25
    _, e, s, g = TRONG_SO_NGANH[NGANH[ma]]
    return e / 100, s / 100, g / 100


def diem_nhom(gia_tri, doanh_thu):
    """Như bt.diem_esg (phân vị từng chỉ tiêu, trụ cột = trung bình) nhưng trọng số E/S/G theo ngành của từng mã."""
    for ma, v in gia_tri.items():
        if "E_01" in v and doanh_thu.get(ma):
            v["E_02"] = v["E_01"] / doanh_thu[ma]
    ds = list(gia_tri)
    tru = {ma: {"E": [], "S": [], "G": []} for ma in ds}
    for ct, (loai, cuc) in bt.ESG_LOAI.items():
        peer = {ma: gia_tri[ma].get(ct, 0) for ma in ds} if loai == "Bool" else \
            {ma: gia_tri[ma][ct] for ma in ds if ct in gia_tri[ma]}
        vals = list(peer.values())
        for ma, x in peer.items():
            worse = sum(1 for p in vals if (p > x if cuc == "-" else p < x))
            tie = sum(1 for p in vals if p == x)
            tru[ma][ct[0]].append((worse + 0.5 * tie) / len(vals))
    tb = lambda a: sum(a) / len(a) if a else 0.0
    kq = {}
    for ma, t in tru.items():
        we, ws, wg = trong_so(ma)
        kq[ma] = we * tb(t["E"]) + ws * tb(t["S"]) + wg * tb(t["G"])
    return kq


def diem_esg_theo_nganh(gia_tri, doanh_thu):
    kq = {}
    for n in set(NHOM[m] for m in gia_tri):
        nh = [m for m in gia_tri if NHOM[m] == n]
        kq.update(diem_nhom({m: gia_tri[m] for m in nh}, {m: doanh_thu.get(m) for m in nh}))
    return kq


_esg_nam_goc = bt.esg_nam
DUOI_NGUONG = {}


def esg_nam_co_nguong(y):
    """Bỏ mã có dưới NGUONG_ESG ô OK trong năm y (đếm trước khi tính E_02) → mot_ky coi như không có ESG → loại."""
    kq = _esg_nam_goc(y)
    DUOI_NGUONG[y] = sorted(m for m, v in kq.items() if len(v) < NGUONG_ESG and m in NGANH)
    return {m: v for m, v in kq.items() if len(v) >= NGUONG_ESG}


bt.diem_esg = diem_esg_theo_nganh
bt.esg_nam = esg_nam_co_nguong


def toi_uu(mu, S, lam, ma, tran_nganh):
    n = len(mu)
    cons = [{"type": "eq", "fun": lambda w: w.sum() - 1, "jac": lambda w: np.ones(n)}]
    if tran_nganh:
        for g in set(NHOM[m] for m in ma):
            mask = np.array([NHOM[m] == g for m in ma], dtype=float)
            if mask.sum() * bt.W_MAX > tran_nganh:
                cons.append({"type": "ineq", "fun": lambda w, k=mask: tran_nganh - k @ w, "jac": lambda w, k=mask: -k})
    res = minimize(lambda w: -(w @ mu - 0.5 * lam * w @ S @ w), np.full(n, 1 / n), jac=lambda w: -(mu - lam * S @ w),
                   method="SLSQP", bounds=[(0, bt.W_MAX)] * n, constraints=cons, options={"ftol": 1e-12, "maxiter": 2000})
    if not res.success:
        raise RuntimeError(res.message)
    w = np.clip(res.x, 0, None)
    return w / w.sum()


def danh_gia(c, g, d, tran):
    w = toi_uu(c["mu"] + g * c["e"] - d * c["r"], c["S"], c["lam"], c["ma"], tran)
    v = c["duong"] @ w
    return dict(w=w, ky=float(w @ c["thuc"]) - bt.PHI_GIAO_DICH, thang=v[1:] / v[:-1] - 1, rf_thang=c["rf"] / 12)


def sharpe(ds):
    x = np.concatenate([k["thang"] - k["rf_thang"] for k in ds])
    return float(x.mean() / x.std(ddof=1) * np.sqrt(12)) if len(x) > 2 and x.std() > 0 else -9


def chay(ctx, tran, nhan):
    kq = {(n, g, d): danh_gia(ctx[n], g, d, tran) for n in NAM for g, d in itertools.product(LUOI, LUOI)}
    kq.update({(n, 0.3, 0.25): danh_gia(ctx[n], 0.3, 0.25, tran) for n in NAM})
    dong = []
    print(f"\n=== {nhan} ===")
    for n in NAM[1:]:
        hoc = [m for m in NAM if ctx[m]["ket_thuc"] <= ctx[n]["D"]]
        g, d = max(itertools.product(LUOI, LUOI), key=lambda p: (sharpe([kq[(m, *p)] for m in hoc]), -p[0] - p[1]))
        c = ctx[n]
        v0 = bt.gia_truoc(bt.CHI_SO["VNINDEX"], c["D"]); v1 = bt.gia_truoc(bt.CHI_SO["VNINDEX"], c["ket_thuc"])
        w = kq[(n, g, d)]["w"]
        top = sorted(zip(c["ma"], w), key=lambda t: -t[1])
        nganh = {}
        for m, x in zip(c["ma"], w):
            nganh[NHOM[m]] = nganh.get(NHOM[m], 0) + x
        dong.append(dict(phuong_an=nhan, nam_mua=n, so_ma=len(c["ma"]), hoc_tu=f"{hoc[0]}–{hoc[-1]}", gamma=g, delta=d,
                         mo_hinh=kq[(n, g, d)]["ky"], co_dinh_030_025=kq[(n, 0.3, 0.25)]["ky"],
                         khong_esg=kq[(n, 0.0, 0.0)]["ky"], deu_nhau=float(c["thuc"].mean()) - bt.PHI_GIAO_DICH,
                         vnindex=v1["close"] / v0["close"] - 1,
                         danh_muc=", ".join(f"{m} {x:.0%}" for m, x in top if x > 0.01),
                         theo_nganh=", ".join(f"{k} {v:.0%}" for k, v in sorted(nganh.items(), key=lambda t: -t[1]) if v > 0.01)))
        x = dong[-1]
        print(f"{n}: {x['so_ma']} mã | học {x['hoc_tu']} → γ={g}, δ={d} | mô hình {x['mo_hinh']:+.1%} | cố định {x['co_dinh_030_025']:+.1%} "
              f"| không ESG {x['khong_esg']:+.1%} | đều {x['deu_nhau']:+.1%} | VNI {x['vnindex']:+.1%}\n      {x['danh_muc']}\n      ngành: {x['theo_nganh']}")
    for key in ("mo_hinh", "co_dinh_030_025", "khong_esg", "deu_nhau", "vnindex"):
        het = np.prod([1 + x[key] for x in dong]) - 1
        du = np.prod([1 + x[key] for x in dong if x["nam_mua"] <= 2025]) - 1
        print(f"{key:16s} lũy kế 5/2023–4/2026: {du:+.1%} | đến nay: {het:+.1%}")
    for ten, chon in (("mo_hinh", lambda x: (x["gamma"], x["delta"])), ("co_dinh_030_025", lambda x: (0.3, 0.25)),
                      ("khong_esg", lambda x: (0.0, 0.0))):
        print(f"{ten:16s} Sharpe tháng {sharpe([kq[(x['nam_mua'], *chon(x))] for x in dong]):.2f}")
    do_nhay = [[g] + [round(sharpe([kq[(n, g, d)] for n in NAM]), 2) for d in LUOI] for g in LUOI]
    return dong, do_nhay


def ap_z2(c):
    """Thay Z gốc bằng Altman Z″ (1995, doanh nghiệp không sản xuất) cho mã thuộc ngành ICB không sản xuất:
    Z″ = 6,56·X1 + 3,26·X2 + 6,72·X3 + 1,05·X4, X4 = vốn chủ sở hữu (sổ sách) / tổng nợ;
    an toàn > 2,6; kiệt quệ < 1,1; R_fin nội suy tuyến tính giữa hai ngưỡng như Z gốc."""
    so = 0
    for i, d in enumerate(c["dong"]):
        if ICB.get(d["ma"]) not in ICB_KHONG_SX:
            d["mo_hinh_z"] = "Z"; continue
        g, _ = bt.tai_chinh(d["ma"], c["D"])
        ta, tn = g["Tong_TS"], g["Tong_No"]
        z = (6.56 * (g["TS_ngan_han"] - g["No_ngan_han"]) / ta + 3.26 * g["LN_chua_PP"] / ta
             + 6.72 * (g["LNTT"] + abs(g["Chi_phi_lai_vay"])) / ta + 1.05 * g["Von_chu_so_huu"] / tn)
        r = bt.R_MIN if z >= Z2_SAFE else bt.R_MAX if z <= Z2_DISTRESS else \
            bt.R_MAX - (bt.R_MAX - bt.R_MIN) * (z - Z2_DISTRESS) / (Z2_SAFE - Z2_DISTRESS)
        d.update(z=z, rfin=r, mo_hinh_z="Z″"); c["r"][i] = r; so += 1
    return so


def ap_osint(c, nam_du_lieu):
    """R_fin,total = R_fin + P_OSINT (mức cao nhất trong năm dữ liệu t). Mã không có dòng = 0 (chưa phát hiện/chưa rà soát)."""
    p = {r["Ticker"]: float(r["P_OSINT"]) for r in _csv.DictReader(
        open(HERE.parents[1] / "data/du_lieu_154_ma/OSINT_154_ma.csv", encoding="utf-8-sig")) if int(r["Year"]) == nam_du_lieu}
    co = 0
    for i, m in enumerate(c["ma"]):
        if m in p:
            c["r"][i] += p[m]; co += 1
    return co


def main():
    global OUT
    osint = "--osint" in sys.argv
    if osint:
        OUT = OUT / "backtest_OSINT_154_ma"
    OUT.mkdir(exist_ok=True)
    ctx = {n: bt.mot_ky(n, chi_chuan_bi=True) for n in NAM}
    for y, ds in sorted(DUOI_NGUONG.items()):
        print(f"Năm ESG {y}: {len(ds)} mã dưới {NGUONG_ESG} chỉ số → không xếp hạng: {', '.join(ds)}")
    for n in NAM:
        print(f"{n}: Z″ cho {ap_z2(ctx[n])} mã không sản xuất")
    if osint:
        for n in NAM:
            print(f"{n}: cộng P_OSINT năm {n - 1} cho {ap_osint(ctx[n], n - 1)} mã")
    for n in NAM:
        print(f"{n}: {len(ctx[n]['ma'])} mã đủ dữ liệu; cảnh báo {len(ctx[n]['canh_bao'])}")
    tat_ca = []
    for tran, nhan, f in ((None, "không giới hạn ngành", "khong_tran"), (TRAN_NGANH, "mỗi ngành tối đa 30%", "tran_30")):
        dong, do_nhay = chay(ctx, tran, nhan)
        tat_ca += dong
        with open(OUT / f"do_nhay_{f}.csv", "w", newline="", encoding="utf-8-sig") as fh:
            w = csv.writer(fh); w.writerow(["gamma\\delta"] + LUOI); w.writerows(do_nhay)
    with open(OUT / "backtest_154_ma.csv", "w", newline="", encoding="utf-8-sig") as fh:
        w = csv.DictWriter(fh, fieldnames=list(tat_ca[0])); w.writeheader(); w.writerows(tat_ca)


if __name__ == "__main__":
    main()
