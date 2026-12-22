# OSINT 154 mã (năm dữ liệu 2021–2025)

**Trạng thái: AI đề xuất mức, CHƯA có người duyệt** (trừ 9 dòng ghi "Nhóm đã duyệt"). Không dùng làm kết luận về doanh nghiệp.

- `OSINT_154_ma.csv`: mức cao nhất của mỗi mã, mỗi năm. Mức 1 = 0,05; mức 2 = 0,10; mức 3 = 0,20.
- Chi tiết từng sự kiện (ngày, cơ quan, mức, link) nằm trong workbook `data/QuantumRegTech_Input_Data_2025_Z.xlsx`, sheet `OSINT_Events` (nguồn duy nhất cho web). File `OSINT_154_ma_nguon.csv` cũ đã gộp vào đó.
- Mã không có dòng: chưa phát hiện, chưa xác minh được hoặc chưa đưa vào bảng. Không có nghĩa là không vi phạm.

Backtest có OSINT: `python scripts/du_lieu_154_ma/backtest_154.py --osint`, kết quả ở `scripts/du_lieu_154_ma/ket_qua/backtest_OSINT_154_ma/` (điều kiện đo: xem báo cáo sản phẩm, mục 1.3).
