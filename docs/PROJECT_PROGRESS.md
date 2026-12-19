# Tài liệu Tiến độ Thống nhất — Personal Command Center

- **Baseline nghiệp vụ hiện hành:** `v0.5.0` (F01–F05 bảo toàn nguyên trạng, Dashboard dùng mock data)
- **Baseline hạ tầng & bảo mật hiện hành:** `F06.1` (`ACCEPTED & CLOSED WITH CONDITIONS`) + `F06.2-A` (`REV01 + Addendum D-F06.2-08 SYNCHRONIZED`) + `F06.2-B` (`ACCEPTED — BACKEND SCOPE`) + **`F06.2-C` VERCEL PREVIEW DEPLOYED (`dpl_8B5WWwNq1YDQGnnsFw9iCL9mMZBU`) & PUBLIC/CSRF CHECKS PASSED — AWAITING REAL-PIN LOGIN (`AC02`/`AC04`) & REAL IPAD ACCEPTANCE (`AC05`)**
- **Trạng thái hiện tại:** Đã đẩy GitHub Private repo `IterIV/personal-command-center` (`main` + `preview/f06-2-auth`), cấu hình project Vercel `personal-command-center` (`prj_JAzxq2c1yLEMU2wD7TxieUIkFOt7`, Hobby, Vite, Node `22.x`, tắt Deployment Protection cho Preview, Ignored Build Step chặn Production), nạp đủ 04 biến Sensitive phạm vi Preview (`DATABASE_URL`, `DATABASE_CA_CERT`, `APP_PIN_HASH`, `APP_TRUSTED_ORIGIN`) và triển khai thành công Preview `dpl_8B5WWwNq1YDQGnnsFw9iCL9mMZBU` (`READY`, `0` Production deployment, `0` runtime errors) tại `https://personal-command-center-git-preview-f06-2-auth-iterivs-projects.vercel.app`. Đã kiểm chứng thực tế trên Vercel Preview đạt **`AC14`**, **`AC19`**, giao diện PIN Gate HTTPS, và **CSRF `AC15` + khóa `rememberMe` (`AC06`)** (`403` / `403` / `400`). **DỪNG** chờ Owner kiểm chứng đăng nhập PIN thật (`AC02` Vercel Logs, `AC04` `Set-Cookie` HTTPS, `AC15` `x-vercel-forwarded-for`, tùy chọn `AC10`) và hoàn tất nghiệm thu **iPad mini 7 thật** (`AC05`).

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
| **F06.2-C** | Frontend PIN Gate, 24h Policy & Vercel Preview Verification | `VERCEL PREVIEW DEPLOYED — AWAITING REAL-PIN LOGIN & IPAD TEST` | Preview `dpl_8B5WWwNq1YDQGnnsFw9iCL9mMZBU` (`READY`, `preview/f06-2-auth`, `0` Production deploy, `0` runtime errors); đã kiểm chứng LIVE `AC14`, `AC19`, PIN Gate UI, và CSRF `AC15`/`AC06` (`403`/`403`/`400`); còn chờ `AC02`/`AC04`/`AC10`/`AC15 (IP)` & `AC05` iPad mini 7 thật; xem `docs/reports/F06.2-C_IMPLEMENTATION_REPORT.md` |
| **F06.2-CLOSE** | Acceptance & Closure | `NOT STARTED — BLOCKED ON VERCEL PREVIEW & AC05` | Chờ Owner deploy Vercel Preview, kiểm chứng Vercel ACs và hoàn tất nghiệm thu iPad mini 7 thật (`AC05`) |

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
| **TD-F06.1-03** | Regression viewport dọc iPad mini 7 chưa có bằng chứng *(đã bổ sung bằng chứng Playwright dọc `744×1133` đạt cho cả màn hình PIN tròn 24h và Dashboard F01–F05; giữ OPEN chờ Owner duyệt đóng khi nghiệm thu thực tế)* | Trước nghiệm thu giao diện tích hợp; kiểm tra ở F06.2-C nếu có thể | `OPEN — TRACKED` |

---

## 4. Điểm dừng hiện tại (Hard Stop)

- Đã triển khai **Vercel Preview** (`dpl_8B5WWwNq1YDQGnnsFw9iCL9mMZBU`, `READY`, nhánh `preview/f06-2-auth`, `0` tệp tạm, `0` dependency mới, `0` migration DB mới, F01–F05 và mock data bảo toàn nguyên trạng) và xác minh LIVE đạt `AC14`, `AC19`, PIN Gate HTTPS UI, và CSRF `AC15`/`AC06` (`403`/`403`/`400`).
- **Chưa** deploy production, **chưa** mở Business CRUD API, **chưa** tích hợp dữ liệu nghiệp vụ thật, **chưa** đóng F06.2 và **chưa** bắt đầu F06.3. Chờ Project Owner thực hiện kiểm chứng đăng nhập PIN thật trên Preview (`AC02` Vercel Logs, `AC04` `Set-Cookie` HTTPS, `AC15` `x-vercel-forwarded-for`, tùy chọn `AC10`) và hoàn tất checklist nghiệm thu trên **iPad mini 7 thật** (`F06.2-AC05`).
