# OSINT 154 mã (năm dữ liệu 2021–2025)

**Trạng thái: AI đề xuất mức, CHƯA có người duyệt** (trừ 9 dòng ghi "Nhóm đã duyệt"). Không dùng làm kết luận về doanh nghiệp.

- `OSINT_154_ma.csv`: mức cao nhất của mỗi mã, mỗi năm. Mức 1 = 0,05; mức 2 = 0,10; mức 3 = 0,20.
- `OSINT_154_ma_nguon.csv`: ngày, cơ quan, mức đề xuất và link của từng sự kiện. Nguồn của 9 dòng nhóm đã duyệt nằm trong bộ dữ liệu 31 mã.
- Mã không có dòng nghĩa là chưa phát hiện hoặc chưa xác minh được, không có nghĩa là không vi phạm.
- **Chưa gồm FPT, CTR, STK.** Ba mã này có sự kiện xử phạt mức 2 (FPT 2022, CTR 2025, STK 2025) tìm thấy ở lần rà soát bổ sung ngày 22/12/2026, chưa đưa vào bảng.

Backtest có OSINT: `python scripts/du_lieu_154_ma/backtest_154.py --osint`, kết quả ở `scripts/du_lieu_154_ma/ket_qua/backtest_OSINT_154_ma/`: +68,6%. Nếu tính cả ba mã trên thì là +58,1%.
