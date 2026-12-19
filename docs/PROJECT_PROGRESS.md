# Tài liệu Tiến độ Thống nhất — Personal Command Center

- **Baseline nghiệp vụ hiện hành:** `v0.5.0` (F01–F05 bảo toàn nguyên trạng, Dashboard dùng mock data)
- **Baseline hạ tầng & bảo mật hiện hành:** `F06.1` (`ACCEPTED & CLOSED WITH CONDITIONS`) + `F06.2-A` (`REV01 + Addendum D-F06.2-08 SYNCHRONIZED`) + `F06.2-B` (`ACCEPTED — BACKEND SCOPE`) + **`F06.2-C` VERIFIED ON VERCEL PREVIEW (`dpl_8B5WWwNq1YDQGnnsFw9iCL9mMZBU`) & REAL IPAD MINI 7 (`iPadOS 27.2.1`) — READY FOR OWNER REVIEW & `F06.2-CLOSE`**
- **Trạng thái hiện tại:** Đã triển khai thành công **Vercel Preview** `dpl_8B5WWwNq1YDQGnnsFw9iCL9mMZBU` (`READY`, nhánh `preview/f06-2-auth`, `0` Production deployment, `0` runtime errors) tại `https://personal-command-center-git-preview-f06-2-auth-iterivs-projects.vercel.app` và hoàn tất nghiệm thu thực tế trên **iPad mini 7 (`iPadOS 27.2.1`)** (cả **Safari** ngang/dọc lẫn **Home Screen Web App**). Tổng kết: **17/20 AC PASS đầy đủ** (`AC02`, `AC04`, `AC05`, `AC06`, `AC14`, `AC19`, `AC20` đã xác minh thực tế trên Preview & iPad thật); **3/20 AC `PARTIAL`** ghi trung thực (`AC10` optional PIN rotation trên Preview, `AC15` phần `x-vercel-forwarded-for` Logs — CSRF `403`/`403`/`400` đã PASS, `AC18` rollback trên DB disposable theo `TD-F06.1-02`). **DỪNG** theo Hard Stop chờ Owner xem xét phê duyệt đóng **`F06.2-CLOSE`** (chưa deploy Production, chưa mở Business API, chưa bắt đầu F06.3).

---

## 1. Bảng tiến độ các giai đoạn

| Giai đoạn | Tên giai đoạn | Trạng thái | Baseline / Ghi chú |
|---|---|---|---|
| **F01** | Dashboard Shell & KPI Overview | `ACCEPTED & CLOSED` | Bảo toàn nguyên trạng |
| **F02** | Quick Task Creation & List Controls | `ACCEPTED & CLOSED` | Bảo toàn nguyên trạng |
| **F03** | Task Detail Drawer & Editing | `ACCEPTED & CLOSED` | Bảo toàn nguyên trạng |
| **F04** | Folder Workspace (2-level hierarchy) | `ACCEPTED & CLOSED` | Bảo toàn nguyên trạng (`v0.4.0`) |
| **F05** | Calendar & Events (same-day events) | `ACCEPTED & CLOSED` | Baseline nghiệp vụ `v0.5.0` |
| **F06.0** | Architecture & Readiness Audit | `ACCEPTED & CLOSED WITH ARCHITECTURE CORRECTIONS` | `D-F06-04` đến `D-F06-12` APPROVED |
| **F06.1** | Backend & Database Foundation (`A`, `B`, `C`, `CLOSE`) | `ACCEPTED & CLOSED WITH CONDITIONS` | Phê duyệt `D-F06.1-01–11`; 24/25 AC PASS đầy đủ, AC20 PASS SQL/RLS; xem `docs/reports/F06.1_ACCEPTANCE_REPORT.md` |
| **F06.2-A** | PIN & Session Security Specification (REV01 + D-F06.2-08) | `APPROVED & SYNCHRONIZED` | Đồng bộ quyết định `D-F06.2-01–08` (PIN 6 số, bàn phím số tròn iPad, bỏ ghi nhớ, phiên cố định 24h) tại `docs/specs/F06.2-A_PIN_SESSION_SECURITY_SPEC.md` |
| **F06.2-B** | Security Schema, Auth Backend & Verification | `ACCEPTED (BACKEND SCOPE)` | Owner nghiệm thu phạm vi backend; migrations `0003`/`0004` APPLIED (05 bảng, `0` dòng); `db:verify --expect-f06-2` `52/52 PASS`; live multi-pool concurrency PASS (`observedKdfExecutions = 1`); xem `docs/reports/F06.2-B_IMPLEMENTATION_REPORT.md` |
| **F06.2-C** | Frontend PIN Gate, 24h Policy & Vercel Preview Verification | `VERIFIED ON PREVIEW & REAL IPAD — READY FOR F06.2-CLOSE` | Preview `dpl_8B5WWwNq1YDQGnnsFw9iCL9mMZBU` (`READY`, `0` Production deploy, `0` runtime errors) + iPad mini 7 (`iPadOS 27.2.1`) Safari & Home Screen PASS 12/12; **17/20 AC PASS**, **3/20 `PARTIAL`** (`AC10`, `AC15` IP Logs, `AC18`); xem `docs/reports/F06.2-C_IMPLEMENTATION_REPORT.md` |
| **F06.2-CLOSE** | Acceptance & Closure | `READY FOR OWNER APPROVAL` | Đã có đủ bằng chứng Vercel Preview & iPad mini 7 thật (`AC02`, `AC04`, `AC05`); chờ Owner quyết định đóng F06.2 và xử lý `TD-F06.1-03` |

---

## 2. Quyết định kiến trúc & phê duyệt đã ghi nhận

- **`D-F06-04` – `D-F06-12`:** Kiến trúc mục tiêu Google AI Studio (Dev/Test), Vercel (Production sau), Supabase PostgreSQL (05 bảng), same-origin Express API, strict TLS `rejectUnauthorized: true`, least-privilege `pcc_app_runtime`, không mở CRUD trước F06.2.
- **`D-F06.1-01` – `D-F06.1-11`:** Nghiệm thu & đóng F06.1 (`ACCEPTED & CLOSED WITH CONDITIONS`).
- **`D-F06.2-01` – `D-F06.2-08` (REV01 + Addendum 24h):** Phê duyệt đặc tả `F06.2-A`, nghiệm thu backend `F06.2-B`, chấp thuận triển khai `F06.2-C`, và đồng bộ quyết định `D-F06.2-08` (bàn phím PIN tròn iPad, bỏ `0/6 chữ số`, bỏ tùy chọn ghi nhớ, phiên mặc định cố định **24 giờ** trên backend/DB/cookie/frontend) phục vụ Vercel Preview.

---

## 3. Sổ theo dõi Technical Debt (TD Register — Đồng bộ nguyên văn REV01 §8.2)

| Mã TD | Nội dung | Thời hạn mục tiêu | Trạng thái |
|---|---|---|---|
| **TD-001** | Bundle Size Optimization (`dist/assets/index-Q129DLT5.js` `611.54 kB` / `164.70 kB` gzip sau F06.2-C) — giữ nguyên nội dung, trạng thái và thời hạn trong register đã duyệt | Theo register hiện hành (Production Readiness) | `ACCEPTED — DEFERRED` |
| **TD-F06.1-01** | AC20 chưa kiểm chứng trực tiếp qua HTTP Supabase Data API/PostgREST; SQL/RLS đã đạt. Nếu Data API tắt, kiểm chứng cấu hình và khả năng từ chối trực tiếp hoặc phương án tương đương được Owner duyệt | Trước khi tích hợp dữ liệu nghiệp vụ thật | `OPEN — TRACKED` |
| **TD-F06.1-02** | Rollback scripts F06.1 chưa kiểm chứng thực thi trên môi trường thử nghiệm độc lập | Trước khi phát hành production | `OPEN — TRACKED` |
| **TD-F06.1-03** | Regression viewport dọc iPad mini 7 chưa có bằng chứng *(đã bổ sung bằng chứng cả Playwright dọc `744×1133` lẫn nghiệm thu thực tế trên iPad mini 7 `iPadOS 27.2.1` cho màn hình PIN tròn 24h và Dashboard F01–F05; giữ OPEN chờ Owner duyệt đóng tại `F06.2-CLOSE`)* | Trước nghiệm thu giao diện tích hợp; kiểm tra ở F06.2-C nếu có thể | `OPEN — TRACKED` |

---

## 4. Điểm dừng hiện tại (Hard Stop)

- Đã hoàn tất triển khai **Vercel Preview** (`dpl_8B5WWwNq1YDQGnnsFw9iCL9mMZBU`, `READY`, nhánh `preview/f06-2-auth`, `0` tệp tạm, `0` dependency mới, `0` migration DB mới, F01–F05 và mock data bảo toàn nguyên trạng) và nghiệm thu thực tế trên **iPad mini 7 (`iPadOS 27.2.1`)**: **17/20 AC PASS đầy đủ**, **3/20 AC `PARTIAL`** ghi trung thực (`AC10` optional PIN rotation trên Preview, `AC15` phần `x-vercel-forwarded-for` Logs, `AC18` disposable DB rollback).
- **Chưa** deploy production, **chưa** mở Business CRUD API, **chưa** tích hợp dữ liệu nghiệp vụ thật, **chưa** tự đóng F06.2 và **chưa** bắt đầu F06.3. Đã sẵn sàng chờ Project Owner xem xét phê duyệt đóng giai đoạn ở **`F06.2-CLOSE`**.
