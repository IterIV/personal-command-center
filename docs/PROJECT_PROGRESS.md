# Tài liệu Tiến độ Thống nhất — Personal Command Center

- **Baseline nghiệp vụ hiện hành:** `v0.5.0` (F01–F05 bảo toàn nguyên trạng, Dashboard dùng mock data)
- **Baseline hạ tầng & bảo mật hiện hành:** `F06.1` (`ACCEPTED & CLOSED WITH CONDITIONS`) + **`F06.2` (`ACCEPTED & CLOSED WITH CONDITIONS` — `D-F06.2-01–10`)**
- **Trạng thái hiện tại:** Đã nghiệm thu & đóng chốt giai đoạn **F06.2 — PIN & Session Security** (`ACCEPTED & CLOSED WITH CONDITIONS`) sau khi hoàn tất triển khai **Vercel Preview** `dpl_8B5WWwNq1YDQGnnsFw9iCL9mMZBU` (`READY`, nhánh `preview/f06-2-auth`, `0` Production deployment, `0` runtime errors) tại `https://personal-command-center-git-preview-f06-2-auth-iterivs-projects.vercel.app` và hoàn tất nghiệm thu 12/12 mục trên **iPad mini 7 (`iPadOS 27.2.1`)** (Safari & Home Screen Web App). Tổng kết: **17/20 AC PASS đầy đủ**, **3/20 AC `PARTIAL`** theo dõi có kiểm soát (`TD-F06.2-01`, `TD-F06.2-02`, `TD-F06.1-02`); đã đóng **`TD-F06.1-03`** theo `D-F06.2-10`. Xem `docs/reports/F06.2_ACCEPTANCE_REPORT.md`. **DỪNG** theo Hard Stop — chưa deploy Production, chưa mở Business CRUD API, chưa bắt đầu **F06.3**.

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
| **F06.2-C** | Frontend PIN Gate, 24h Policy & Vercel Preview Verification | `ACCEPTED` | Preview `dpl_8B5WWwNq1YDQGnnsFw9iCL9mMZBU` (`READY`, `0` Production deploy, `0` runtime errors) + iPad mini 7 (`iPadOS 27.2.1`) Safari & Home Screen PASS 12/12; **17/20 AC PASS**, **3/20 `PARTIAL`**; xem `docs/reports/F06.2-C_IMPLEMENTATION_REPORT.md` |
| **F06.2-CLOSE** | Acceptance & Closure (`F06.2`) | `ACCEPTED & CLOSED WITH CONDITIONS` | Phê duyệt `D-F06.2-09–10`: đóng chốt F06.2 có điều kiện (`TD-F06.2-01`, `TD-F06.2-02`, `TD-F06.1-02`) và đóng `TD-F06.1-03`; xem `docs/reports/F06.2_ACCEPTANCE_REPORT.md` |

---

## 2. Quyết định kiến trúc & phê duyệt đã ghi nhận

- **`D-F06-04` – `D-F06-12`:** Kiến trúc mục tiêu Google AI Studio (Dev/Test), Vercel (Production sau), Supabase PostgreSQL (05 bảng), same-origin Express API, strict TLS `rejectUnauthorized: true`, least-privilege `pcc_app_runtime`, không mở CRUD trước F06.2.
- **`D-F06.1-01` – `D-F06.1-11`:** Nghiệm thu & đóng F06.1 (`ACCEPTED & CLOSED WITH CONDITIONS`).
- **`D-F06.2-01` – `D-F06.2-08` (REV01 + Addendum 24h):** Phê duyệt đặc tả `F06.2-A`, nghiệm thu backend `F06.2-B`, chấp thuận triển khai `F06.2-C`, và đồng bộ quyết định `D-F06.2-08` (bàn phím PIN tròn iPad, bỏ `0/6 chữ số`, bỏ tùy chọn ghi nhớ, phiên mặc định cố định **24 giờ** trên backend/DB/cookie/frontend) phục vụ Vercel Preview.
- **`D-F06.2-09` – `D-F06.2-10` (`F06.2-CLOSE`):** Nghiệm thu & đóng giai đoạn **F06.2** với trạng thái `ACCEPTED & CLOSED WITH CONDITIONS` (17/20 AC PASS, ghi nhận theo dõi `TD-F06.2-01` & `TD-F06.2-02`) và phê duyệt đóng `TD-F06.1-03` (`CLOSED`) sau khi nghiệm thu đạt trên iPad mini 7 (`iPadOS 27.2.1`).

---

## 3. Sổ theo dõi Technical Debt (TD Register — Đồng bộ nguyên văn REV01 §8.2)

| Mã TD | Nội dung | Thời hạn mục tiêu | Trạng thái |
|---|---|---|---|
| **TD-001** | Bundle Size Optimization (`dist/assets/index-Q129DLT5.js` `611.54 kB` / `164.70 kB` gzip sau F06.2-C) — giữ nguyên nội dung, trạng thái và thời hạn trong register đã duyệt | Theo register hiện hành (Production Readiness) | `ACCEPTED — DEFERRED` |
| **TD-F06.1-01** | AC20 chưa kiểm chứng trực tiếp qua HTTP Supabase Data API/PostgREST; SQL/RLS đã đạt. Nếu Data API tắt, kiểm chứng cấu hình và khả năng từ chối trực tiếp hoặc phương án tương đương được Owner duyệt | Trước khi tích hợp dữ liệu nghiệp vụ thật | `OPEN — TRACKED` |
| **TD-F06.1-02** | Rollback scripts F06.1 (`0002_down` → `0001_down`) và F06.2 (`0004_down` → `0003_down`) chưa kiểm chứng thực thi trên môi trường thử nghiệm độc lập (`F06.2-AC18`) | Trước khi phát hành production | `OPEN — TRACKED` |
| **TD-F06.1-03** | Regression viewport dọc iPad mini 7 — đã hoàn tất bằng chứng cả Playwright dọc `744×1133` lẫn nghiệm thu thực tế trên **iPad mini 7 (`iPadOS 27.2.1`)** cho màn hình PIN tròn 24h và Dashboard F01–F05; đóng theo `D-F06.2-10` | Đã hoàn tất tại `F06.2-CLOSE` | **`CLOSED`** |
| **TD-F06.2-01** | Diễn tập quy trình PIN Rotation trên Vercel (`APP_PIN_HASH` mới → Redeploy → xác nhận cookie cũ `401` & vô hiệu deployment cũ) — hoàn thiện phần còn lại của `F06.2-AC10` | Trước khi phát hành production | `OPEN — TRACKED` |
| **TD-F06.2-02** | Xác minh `x-vercel-forwarded-for` rate-limit anti-spoof trực tiếp trên Vercel Function Logs — hoàn thiện phần còn lại của `F06.2-AC15` (CSRF `403`/`403`/`400` đã PASS live) | Trước khi phát hành production | `OPEN — TRACKED` |

---

## 4. Điểm dừng hiện tại (Hard Stop)

- Đã nghiệm thu & đóng chốt **F06.2 — PIN & Session Security** (`ACCEPTED & CLOSED WITH CONDITIONS`, `docs/reports/F06.2_ACCEPTANCE_REPORT.md`) trên nền **Vercel Preview** `dpl_8B5WWwNq1YDQGnnsFw9iCL9mMZBU` (`READY`, nhánh `preview/f06-2-auth`) và **iPad mini 7 (`iPadOS 27.2.1`)** (`0` tệp tạm, `0` dependency mới, `0` thay đổi mã nguồn/DB trong bước đóng chốt, F01–F05 và mock data bảo toàn nguyên trạng).
- **Chưa** deploy production, **chưa** mở Business CRUD API, **chưa** tích hợp dữ liệu nghiệp vụ thật, và **chưa** bắt đầu **F06.3**. Chờ Project Owner phê duyệt phạm vi & đặc tả **F06.3 — Business CRUD API & Data Integration** (lưu ý kiểm chứng `TD-F06.1-01` trước khi nối dữ liệu nghiệp vụ thật).
