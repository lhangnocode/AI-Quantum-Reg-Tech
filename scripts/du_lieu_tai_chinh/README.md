# Lấy dữ liệu tài chính tự động: 54 mã F&B + IDP

Chạy từ thư mục gốc repo: `cd scripts/du_lieu_tai_chinh` rồi dùng các lệnh bên dưới.

Script này thay cho việc nhập tay sheet `GOC_ZSCORE`, `GOC_RREAL` và việc tải giá từ Vietstock.
Kết quả chạy ngày 10/12/2026 đã nằm sẵn trong `ket_qua/`.

## Chạy

```bash
python3 lay_du_lieu_tai_chinh.py            # khoảng 4 phút, không cần cài gói nào (Python 3.9+)
pip install openpyxl
python3 doi_chieu.py QuantumRegTech_Input_Data_2025_Z.xlsx   # so với file nhóm
```

Các tùy chọn: `--ma VNM,SAB` (chỉ chạy vài mã), `--tu-nam`, `--den-nam`, `--dung-cache` (dùng lại phản hồi đã lưu trong `ket_qua/raw/`, không gọi API).

## File kết quả

| File | Nội dung | Gắn vào repo |
|---|---|---|
| `danh_sach_ma.csv` | 55 mã: sàn, ngành, thanh khoản 2025, **Tang** (1 = GTGD ≥ 1 tỷ/phiên và < 5% phiên không khớp; có 30 mã) | Nhãn "Thanh khoản thấp" trên web; chỉ mã tầng 1 được đưa vào tối ưu |
| `GOC_ZSCORE.csv` | Đúng 16 cột của sheet GOC_ZSCORE, đơn vị tỷ đồng, giá theo nghìn đồng. **Rf, MRP để trống**, lấy từ sheet Params như hiện nay | Thay sheet GOC_ZSCORE trong `build-financial-engine-data.mjs` |
| `GOC_RREAL.csv` | Đúng 5 cột của sheet GOC_RREAL | Thay sheet GOC_RREAL |
| `market_prices_monthly.csv` | Cùng định dạng `data/market_prices_monthly.csv` (giá điều chỉnh cuối tháng + VNINDEX), 55 mã | Thay file cũ 9 mã. Tháng hiện tại bị bỏ vì chưa kết thúc |
| `market_prices_weekly.csv` | Giá điều chỉnh phiên cuối mỗi tuần + VNINDEX, 55 mã (tuần vắt qua năm mới được tách để giữ phiên 31/12) | Đầu vào hiệp phương sai: lợi suất tuần 24 tháng + Ledoit-Wolf (PR #11) |
| `chi_tiet_zscore.csv` | X1–X5, Z (Altman 1968), vùng (ngưỡng mặc định 1,81/2,99), kỳ BCTC, ngày giá, nguồn số cổ phiếu, kết quả kiểm tra | Để đối chiếu với kết quả tính của repo |
| `canh_bao.csv` | Thiếu năm, kỳ BCTC lệch, số cổ phiếu ước tính, beta thiếu dữ liệu | Người duyệt xem trước khi dùng |
| `raw/` | Phản hồi gốc của API kèm URL (khoảng 63 MB, không đưa lên repo; chạy lại script để tạo) | Truy vết nguồn |

## Cách tính

- **BCTC:** BCTC năm từ `financial_statements`. Ánh xạ mã số TT200 sang itemCode: 100→11000, 270→12700, 300→13000, 310→13100, 400→14000, 421→14200, 10→21001, 50→23800, 23→22510. Mọi dòng đều đạt đẳng thức 270 = 300 + 400 (sai số tối đa 0,1%).
- **Gia_dong_cua:** giá đóng cửa **thực** (không điều chỉnh) của phiên cuối cùng tính đến ngày kết thúc kỳ BCTC.
- **KL_cp:** số cổ phiếu lưu hành (`ratios`, itemCode 51004) tại quý gần nhất trước ngày kết thúc kỳ. API chỉ có dữ liệu này từ 31/12/2022, nên năm 2021 dùng **vốn góp / 10.000, chưa trừ cổ phiếu quỹ**. Các dòng này đều có cảnh báo.
- **Beta:** lợi suất **tuần** theo giá điều chỉnh, **24 tháng** tính đến ngày kết thúc kỳ của Data_Year, so với **chỉ số của sàn** mã đang niêm yết tại thời điểm đó (HOSE → VNINDEX, HNX → HNX-Index, UPCoM → UPCoM-Index; MCH dùng UPCoM đến 2024, HOSE từ 2025). Cần tối thiểu 52 tuần. Đây là cách tái lập được beta trong file nhóm. Dòng Data_Year Y (dự báo Y+1) dùng beta năm Y.
- **Vốn hóa (X4)** = giá đóng cửa thực ngày cuối năm Data_Year × số cổ phiếu lưu hành năm đó; giống cách nhóm làm.
- **GOC_RREAL:** giá điều chỉnh ở phiên cuối năm Y và cuối năm Y+1.

## Đối chiếu với file nhập tay

`doi_chieu.py` so từng ô của file nhóm với `ket_qua/` và ghi `ket_qua/doi_chieu.csv` (file này không đưa lên repo).
Ngưỡng: số BCTC lệch ≤ 0,05% hoặc ≤ 0,02 tỷ; giá và số cổ phiếu phải khớp tuyệt đối; beta lệch ≤ 0,10; lợi suất thực tế lệch ≤ 0,5 điểm %.

## Lưu ý

- Đây là API nội bộ của trang dstock.vndirect.com.vn, không có tài liệu chính thức. Phải kiểm tra điều khoản sử dụng. Trên web nên ghi nguồn là "Dữ liệu thị trường VNDirect".
- **Không gọi API khi chấm thi.** Chạy script trước, rồi commit `ket_qua/` (hoặc lưu vào database) để web không phụ thuộc vào API.
- CBS không có BCTC 2024–2025; TT6 chỉ có giá từ 2024. Hai mã này nên hiện nhãn "Thiếu dữ liệu".
- Z âm (HNG lỗ lũy kế) và Z rất lớn (CTP, ILA gần như không có nợ) là số thật, không phải lỗi.
