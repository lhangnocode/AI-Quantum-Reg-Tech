# Kỹ thuật sử dụng trong QuantumRegTech

Tóm tắt ngắn các kỹ thuật chính, mỗi kỹ thuật kèm vị trí trong code. Stack và quy ước chi tiết xem `TECH_STACK.md`, trạng thái thật của từng tính năng xem `DEMO_STATUS.md`.

## 1. AI / Agent

| Kỹ thuật | Dùng để làm gì | Ở đâu |
|---|---|---|
| **LangGraph** (`StateGraph`) | Điều phối agent thành các bước có kiểm soát, có giới hạn, dễ test. Có 2 graph: OSINT `discover → graph_enrichment → extract → classify → validate` và trích xuất PDF `llm_extract → validate_evidence` | `backend/app/agents/osint_graph.py`, `document_graph.py` |
| **Firecrawl Agent API** | Nguồn duy nhất để tìm sự kiện xử phạt trên web: mỗi mã chạy 1 job với prompt một câu theo khoảng ngày (6 hoặc 12 tháng) | `osint_graph.py` (`discover`) |
| **Groq / Gemini** (qua `langchain-groq`, `langchain-google-genai`) | LLM chỉ dùng để phân loại, trích xuất và giải thích có trích dẫn, **không tính số**. Provider lỗi thì giữ dữ liệu baseline và báo đúng nguyên nhân | `agents/chatbot.py`, `document_graph.py` |
| **RAG lexical (BM25)** | Trợ lý AI tìm câu trả lời trong JSON/CSV của hệ thống, tăng trọng số khi khớp mã và năm. Không dùng embedding, không gọi mạng, câu trả lời phải trích id nguồn | `backend/app/services/rag_index.py` |
| **Kiểm tra bằng chứng** | Đầu ra AI chỉ là đề xuất: quote phải khớp nguồn (với PDF thì khớp cả trang), sau đó vẫn cần người duyệt | `validate` / `validate_evidence` |
| **Human-in-the-loop** | Người dùng chấp nhận sự kiện OSINT và chọn mức 1–3 hoặc bỏ. Quyết định lưu ở Neon (`osint_reviews`), sau đó `npm run osint:export` ghi vào workbook | `src/app/api/osint/reviews`, `scripts/export-osint-reviews.mjs` |
| **Job bất đồng bộ + polling** | Quét OSINT mất vài phút: POST trả `scan_id`, client hỏi trạng thái định kỳ. Store zustand lưu vào sessionStorage nên rời trang rồi quay lại vẫn thấy kết quả | `backend/app/services/osint_jobs.py`, `src/store/osint-scans.ts` |
| **Neo4j (chỉ đọc)** | Làm giàu quan hệ công ty mẹ/con. Chỉ chạy truy vấn allow-list có tham số, không chạy Cypher do model sinh | `backend/app/services/neo4j.py` |

## 2. Tài chính tất định (code tính, không dùng LLM)

- **Altman Z (1968)** cho doanh nghiệp sản xuất, **Z″ (1995)** cho ngành không sản xuất, **Z′** cho doanh nghiệp chưa niêm yết (Cổng 2). Kết quả phân vùng Safe / Grey / Distress → R_fin,Base.
- **CAPM**: Ri = Rf + β × MRP.
- **P_OSINT**: lấy mức phạt cao nhất của sự kiện năm t, không cộng dồn. R_fin,total = R_fin,Base + P_OSINT.
- **ESG percentile**: xếp phân vị từng chỉ tiêu trong cùng nhóm ngành, trụ cột = trung bình, tổng ESG theo trọng số E/S/G của ngành (S&P Global CSA 2026).
- **Point-in-time**: dữ liệu lấy theo ngày ra quyết định (1/5 mỗi năm và 27/12/2026), tránh dùng thông tin của tương lai.
- **Đối chiếu**: script build tính lại từ ô số gốc và so với `kiem_tra.csv` / workbook, lệch quá sai số thì build dừng. Code: `scripts/build-financial-engine-data.mjs`.

## 3. Tối ưu danh mục & Lượng tử (mô phỏng / Vòng 2)

| Kỹ thuật | Mô tả | Ở đâu |
|---|---|---|
| **Markowitz + ESG (SLSQP)** | Tối đa lợi suất CAPM + γ·ESG − δ·R_fin − rủi ro. Ma trận hiệp phương sai dùng co rút **Ledoit–Wolf**. Trần 40% mỗi mã | `backend/app/services/portfolio_optimizer.py` |
| **QUBO** | Chọn đúng K mã với tỷ trọng đều 1/K: E(x) = xᵀQx + phạt A(Σx − K)² | `backend/app/services/qubo_solver.py` |
| **Bộ giải QUBO** | Vét cạn (N ≤ 16), simulated annealing, **QAOA mô phỏng vector trạng thái trên CPU** (N ≤ 14; mixer XY + trạng thái Dicke để giữ đúng K mã) | `qubo_solver.py` |
| **QUBO hybrid** | QUBO chọn K mã, sau đó SLSQP phân bổ tỷ trọng liên tục trên đúng K mã đó | `portfolio_optimizer.py` |

Chưa chạy trên phần cứng lượng tử, không tuyên bố quantum advantage. Chi tiết: `QUBO.md`.

## 4. Cổng 2 – xử lý PDF riêng tư

- **pdf.js** đọc lớp chữ của PDF, **Tesseract.js (mô hình tiếng Việt)** OCR PDF scan. Cả hai chạy **trong trình duyệt**, tài nguyên tự host trong `public/vendor` (không dùng CDN), nên PDF gốc không rời máy người dùng.
- **Parser quy tắc** trích 9 chỉ tiêu BCTC. Số đọc hỏng thì để `null` kèm cảnh báo, không đoán. Code: `src/lib/ocr/`.
- Chỉ gửi text đã trích tới LLM khi người dùng tick đồng ý riêng.

## 5. Dữ liệu & hạ tầng

| Kỹ thuật | Mô tả |
|---|---|
| **Excel/CSV → JSON** | `npm run data` (ExcelJS) đọc 154 mã trong CSV và workbook 2025_Z, sinh `data/generated/*.json` dùng chung cho web và backend |
| **Giá thị trường** | VNDirect, dự phòng **Simplize** khi bị chặn IP; adapter SSI FastConnect đã có nhưng chưa có credential. Snapshot lưu Postgres (`market_data`) |
| **Neon Postgres** | Đăng nhập (Auth.js + Neon adapter), dữ liệu thị trường, sự kiện OSINT đã duyệt |
| **Next.js 16 + React 19** | App Router, route `/api/*` làm proxy cùng origin tới FastAPI, cache fetch 300 s, lazy-load biểu đồ |
| **UI** | shadcn/ui trên Base UI, Tailwind design token, **ECharts**, zustand, ô chọn gõ để tìm, phân trang / lazy list |
| **FastAPI + Pydantic** | Backend `/api/v1`, hợp đồng dữ liệu ở `backend/app/domain/contracts.py` |
| **Triển khai** | Web trên **Vercel**, backend Docker trên **Render** (build Node chạy `npm run data` trong image) |
| **Kiểm thử** | Vitest (đối chiếu số liệu với workbook), pytest (agent dùng provider giả lập, không gọi mạng), Playwright (e2e, quay demo) |
| **Spec Kit** | Đặc tả tính năng trong `specs/`, nguyên tắc dự án trong `.specify/memory/constitution.md` |
