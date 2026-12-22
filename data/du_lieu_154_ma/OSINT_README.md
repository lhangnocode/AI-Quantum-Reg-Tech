# OSINT 154 mã (năm dữ liệu 2021–2025)

**Trạng thái: AI đề xuất mức, CHƯA có người duyệt** (trừ 9 dòng ghi "Nhóm đã duyệt"). Không dùng làm kết luận về doanh nghiệp.

- `OSINT_ma_nam.csv`: mức cao nhất của mỗi mã, mỗi năm. Mức 1 = 0,05; mức 2 = 0,10; mức 3 = 0,20.
- `OSINT_nguon.csv`: ngày, cơ quan, mức đề xuất và link của từng sự kiện. Nguồn của 9 dòng nhóm đã duyệt nằm trong bộ dữ liệu 31 mã.
- Mã không có dòng nghĩa là chưa phát hiện hoặc chưa xác minh được, không có nghĩa là không vi phạm.
- 22/12/2026: bổ sung FPT 2022, CTR 2025, STK 2025 (cùng mức 2).

Backtest có OSINT: `python scripts/du_lieu_154_ma/backtest_154.py --osint`, kết quả ở `scripts/du_lieu_154_ma/ket_qua/co_osint_du_ma/` (+58,1%). Bản chưa tính FPT, CTR, STK (+68,6%, số chính trong báo cáo): `ket_qua/co_osint/`.
Kết quả chính trong báo cáo là bản không có OSINT.
