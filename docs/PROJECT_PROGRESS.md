# Tài liệu Tiến độ Thống nhất — Personal Command Center

- **Baseline nghiệp vụ hiện hành:** `v0.5.0` (F01–F05 bảo toàn nguyên trạng UI, đã nối dữ liệu thật Supabase qua Business API tại `F06.3`)
- **Baseline UI/UX hiện hành:** **`PCC UI/UX Design Baseline v1.0`** (**`LOCKED`** — `CL-01–CL-08` & `FA-01–FA-08`, Accepted Source Revision `11c891b`, **Feature Freeze: ACTIVE**; xem [PCC-UIUX-DESIGN-BASELINE-v1.0.md](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/docs/specs/PCC-UIUX-DESIGN-BASELINE-v1.0.md))
- **Baseline hạ tầng, bảo mật & dữ liệu hiện hành:** `F06.1` (`ACCEPTED & CLOSED WITH CONDITIONS`) + `F06.2` (`ACCEPTED & CLOSED WITH CONDITIONS` — `D-F06.2-01–10`) + **`F06.3` (`ACCEPTED & CLOSED` — `D-F06.3-01–03`, `15/15 AC PASS`)**
- **Trạng thái hiện tại:** **`UIUX-FINAL-POLISH-01`** chính thức **`ACCEPTED & CLOSED`** (Project Owner phê duyệt **`CL-01–CL-08`** & **`FA-01–FA-08`**: `CC01–CC10 ACCEPTED`, `77/77` quyết định thiết kế, `12/12` AC PASS trong phạm vi đã kiểm chứng, `AC12` đạt **32/32 PASS** trên iPad mini 7 Safari & Chrome ngang/dọc, `11/11` vấn đề UI/UX gốc đã giải quyết; **`PCC UI/UX Design Baseline v1.0` `LOCKED`**; **Feature Freeze ACTIVE**; Accepted Source Revision `11c891b`, Preview `dpl_7zMCabfptTYXyHdmnyKhuD8LCV8N` không đổi; Desktop WebKit `NOT VERIFIED`; `NO_DELETE` & `BLK-02 DEFERRED`; `0` Production deploy).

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
| **F06.3-A** | Business CRUD API & Data Integration Specification | `APPROVED (D-F06.3-01)` | Đã phê duyệt `REV01` tại `docs/specs/F06.3-A_BUSINESS_API_DATA_INTEGRATION_SPEC.md` (`0` migration mới, `0` dependency mới, không `DELETE`, idempotency `clientRequestId`, gắn gate `TD-F06.1-01`) |
| **F06.3-B** | Backend Business CRUD API & Verification | `ACCEPTED (BACKEND SCOPE — D-F06.3-02)` | Đã triển khai `server/business/{types,validation,repository,routes}.ts`, gắn `server/app.ts`; xác minh 5/5 PASS (`lint`, `lint:server`, `auth:test`, `business:test`, `build`); `TD-F06.1-01` đã đóng; xem `docs/reports/F06.3-B_IMPLEMENTATION_REPORT.md` |
| **F06.3-C** | Frontend Data Integration, Vercel Preview & iPad Verification | `ACCEPTED` | Nối toàn bộ Frontend vào Business API thật (`5/5 PASS`, `BUNDLE_CLEAN_NO_SECRETS`, `0` web storage, `0` mock data); Vercel Preview `preview/f06-3-business-api` (`7239d16`, `0` Production deploy) đạt `10/10 LIVE PASS` + iPad mini 7 (`iPadOS 27.2.1`) đạt **6/6 kịch bản**; xem `docs/reports/F06.3-C_IMPLEMENTATION_REPORT.md` |
| **F06.3-CLOSE** | Acceptance & Closure (`F06.3`) | **`ACCEPTED & CLOSED`** | Phê duyệt **`D-F06.3-03`**: đóng chốt `F06.3` (**15/15 AC PASS**), đóng `TD-F06.1-01` (`CLOSED`), tạm dừng trước Production để Owner test & góp ý nghiệp vụ/UX/UI; xem `docs/reports/F06.3_ACCEPTANCE_REPORT.md` |
| **F06.4** | UX/UI Polish, Read-Only Drawers & Event Status/Folder Integration | `ACCEPTED (PRE-POLISH)` | Hoàn tất 7 góp ý Owner: khóa cuộn nền iPadOS (`useBodyScrollLock`), xác nhận inline khi đóng modal có dữ liệu, khóa toàn bộ control/tab khi đang lưu, drawer chỉ đọc cho Task & Event, bỏ Mã sự kiện, trạng thái Sự kiện (`Đã lên lịch`/`Kết thúc` + khóa thời gian khi `Kết thúc`) + gắn `folder_id` (migration `0005` APPLIED), nút đổi trạng thái nhanh trong Chi tiết công việc; `5/5 PASS` cục bộ |
| **UIUX-MOTION-FIX-01** | Native Motion Foundation, EventDetailDrawer Refinement & 350ms Progress Bar | `READY FOR DEVICE REVIEW` (`c490ed1`) | Triển khai Native CSS Motion (0 dependency), chuẩn hóa EventDetailDrawer & thanh tiến độ `350ms`, giữ nguyên `NO_DELETE` (`BLK-02` DEFERRED); Preview `dpl_4awQoMs3cA9jGLVDrCvx5BYzohqE` (`READY`) |
| **UIUX-FINAL-POLISH-01** | Final UI/UX Polish (77 Decisions), Toast Arbitration (`FIX-01`), Preview & iPad mini 7 `AC12` | **`ACCEPTED & CLOSED`** (Source `11c891b`) | Phê duyệt **`CL-01–CL-08`** & **`FA-01–FA-08`**: `CC01–CC10 ACCEPTED`, `77/77` quyết định, `12/12` AC PASS trong phạm vi đã kiểm chứng, `AC12` **32/32 PASS** (Owner nghiệm thu iPad mini 7 Safari/Chrome ngang & dọc, Preview `dpl_7zMCabfptTYXyHdmnyKhuD8LCV8N`), `11/11` vấn đề UI/UX đã giải quyết; **`PCC UI/UX Design Baseline v1.0` `LOCKED`**; Feature Freeze ACTIVE; Desktop WebKit `NOT VERIFIED`; `NO_DELETE` & `BLK-02 DEFERRED`; xem `docs/reports/UIUX_FINAL_POLISH_01_CLOSURE_REPORT.md` |

---

## 2. Quyết định kiến trúc & phê duyệt đã ghi nhận

- **`D-F06-04` – `D-F06-12`:** Kiến trúc mục tiêu Google AI Studio (Dev/Test), Vercel (Production sau), Supabase PostgreSQL (05 bảng), same-origin Express API, strict TLS `rejectUnauthorized: true`, least-privilege `pcc_app_runtime`, không mở CRUD trước F06.2.
- **`D-F06.1-01` – `D-F06.1-11`:** Nghiệm thu & đóng F06.1 (`ACCEPTED & CLOSED WITH CONDITIONS`).
- **`D-F06.2-01` – `D-F06.2-08` (REV01 + Addendum 24h):** Phê duyệt đặc tả `F06.2-A`, nghiệm thu backend `F06.2-B`, chấp thuận triển khai `F06.2-C`, và đồng bộ quyết định `D-F06.2-08` (bàn phím PIN tròn iPad, bỏ `0/6 chữ số`, bỏ tùy chọn ghi nhớ, phiên mặc định cố định **24 giờ** trên backend/DB/cookie/frontend) phục vụ Vercel Preview.
- **`D-F06.2-09` – `D-F06.2-10` (`F06.2-CLOSE`):** Nghiệm thu & đóng giai đoạn **F06.2** với trạng thái `ACCEPTED & CLOSED WITH CONDITIONS` (17/20 AC PASS, ghi nhận theo dõi `TD-F06.2-01` & `TD-F06.2-02`) và phê duyệt đóng `TD-F06.1-03` (`CLOSED`) sau khi nghiệm thu đạt trên iPad mini 7 (`iPadOS 27.2.1`).
- **`D-F06.3-01` (`F06.3-A`):** Phê duyệt đặc tả `F06.3-A` (`REV01`), ủy quyền triển khai `F06.3-B` (Backend Business API + bộ test) trước, và chọn phương án tắt Data API trong Supabase Dashboard để đóng `TD-F06.1-01`.
- **`D-F06.3-02` (`F06.3-B` → `F06.3-C`):** Owner xác nhận đã tắt Supabase Data API (đóng `TD-F06.1-01` → `CLOSED`), nghiệm thu `F06.3-B` (`ACCEPTED`, 5/5 PASS) và ủy quyền triển khai `F06.3-C` (Frontend nối dữ liệu thật).
- **`D-F06.3-03` (`F06.3-CLOSE`):** Nghiệm thu & chính thức đóng giai đoạn **F06.3** với trạng thái **`ACCEPTED & CLOSED` (`15/15 AC PASS`)** sau khi vượt qua `10/10 LIVE HTTPS` trên Vercel Preview và `6/6` kịch bản trên iPad mini 7; tạm dừng trước Production để Owner trải nghiệm thực tế và góp ý cải tiến nghiệp vụ & UX/UI.
- **`UIUX-FINAL-POLISH-01` (77 Quyết định `MD/NF/DT/FT/DC/HD/TY/VP` + `D01–D04` Pre-Device Acceptance + `FA-01–FA-08` Final Owner Acceptance):**
  - **Chính sách trọng tài thông báo đã phê duyệt (`NF-04`, `NF-07`):** 1 slot hiển thị theo ưu tiên `error` (bền vững) > `warning` (`5000ms`) > `info`/`success` (`3000ms`); lỗi hành động (`refresh` / `toggle_task(taskId)`) chỉ bị xóa khi người dùng đóng tường minh hoặc chính thao tác tương ứng xác nhận thành công; xung đột cùng mức `error/error` áp dụng *latest error wins* với nút `Thử lại` bám đúng nguồn lỗi đang hiển thị; feedback thành công phát sinh khi đang có lỗi hoạt động bị triệt tiêu thay vì xếp hàng (không hồi sinh toast cũ); toast thành công ngoài bộ lọc thống nhất `3000ms`; vòng đời timer khóa chặt theo `[toastId, toastTone]` và `latestToastRef` (không reset khi Refresh/re-render).
  - **Sai lệch sắc độ WCAG AA tối thiểu đã phê duyệt (`TY-05`, tỷ lệ tương phản ≥ 4.5:1):** Nút solid `Kết thúc` dùng `Emerald 700 (#047857, 5.48:1)` thay `Emerald 600 (3.77:1)`; nhãn ưu tiên `Cao` trên `TaskRow` dùng `Amber 700 (#B45309, 5.02:1)` thay `Amber 600 (3.19:1)`.
  - **Đóng chốt chính thức `CL-01–CL-08` & `FA-01–FA-08` (Project Owner Final Closure — Accepted Source Revision `11c891b`, Preview `dpl_7zMCabfptTYXyHdmnyKhuD8LCV8N`):**
    - `CL-01–CL-08`: **APPROVED**; `FA-01–FA-08`: **APPROVED**; `CC01–CC10`: **ACCEPTED**.
    - Thiết kế & Nghiệm thu: `77/77` quyết định thiết kế, `12/12` AC **PASS** trong phạm vi đã kiểm chứng, `AC12` **32/32 PASS** (0 FAIL, 0 PENDING) trên iPad mini 7 thật (Safari & Chrome, ngang & dọc), kèm 3 kiểm tra bổ sung (Backdrop Synchronization, Rapid Interruption, Nested Drawer & Scroll Lock) và Reduce Motion thiết bị thật đều **PASS** (nguồn bằng chứng: nghiệm thu trực tiếp của Project Owner).
    - `11/11` vấn đề UI/UX gốc đã được giải quyết; **`PCC UI/UX Design Baseline v1.0`** (`docs/specs/PCC-UIUX-DESIGN-BASELINE-v1.0.md`) chính thức **`LOCKED`**; **Feature Freeze: ACTIVE**.
    - Ràng buộc bảo toàn: `0` dependency mới, `0` thay đổi backend/API/DB/auth/migration, `NO_DELETE` không đổi (xác minh bằng kiểm toán mã nguồn `server/business/routes.ts`, quyền SQL `REVOKE DELETE` trên `pcc_app_runtime` và bộ test có xác thực `npm run business:test` → `AC03_NO_DELETE_AND_STRICT_ALLOWLIST`), `BLK-02` tiếp tục **`DEFERRED`**.
    - Hạng mục chưa kiểm thử & nợ kỹ thuật được chấp nhận giữ nguyên: **Desktop WebKit (`NOT VERIFIED`)** và toàn bộ Technical Debt Register hiện hành.
    - Trạng thái checkpoint: **`ACCEPTED & CLOSED`**.

---

## 3. Sổ theo dõi Technical Debt (TD Register — Đồng bộ nguyên văn REV01 §8.2)

| Mã TD | Nội dung | Thời hạn mục tiêu | Trạng thái |
|---|---|---|---|
| **TD-001** | Bundle Size Optimization (`dist/assets/index-Ck1ldSol.js` `416.99 kB` / `107.68 kB` gzip, CSS `58.76 kB` / `10.86 kB` gzip sau `UIUX-FINAL-POLISH-01` + `FIX-01`) — giữ nguyên nội dung, trạng thái và thời hạn trong register đã duyệt | Theo register hiện hành (Production Readiness) | `ACCEPTED — DEFERRED` |
| **TD-F06.1-01** | AC20 tầng HTTP Supabase Data API/PostgREST — Owner đã xác nhận tắt hoàn toàn **Data API** trong **Supabase Dashboard → Project Settings → Data API** theo phương án đã duyệt ở `D-F06.3-01` (PCC chỉ dùng kết nối PostgreSQL server-side qua `pcc_app_runtime`, SQL/RLS đạt trên toàn bộ 05 bảng) | Đã hoàn tất trước `F06.3-C` | **`CLOSED`** |
| **TD-F06.1-02** | Rollback scripts F06.1 (`0002_down` → `0001_down`) và F06.2 (`0004_down` → `0003_down`) chưa kiểm chứng thực thi trên môi trường thử nghiệm độc lập (`F06.2-AC18`) | Trước khi phát hành production | `OPEN — TRACKED` |
| **TD-F06.1-03** | Regression viewport dọc iPad mini 7 — đã hoàn tất bằng chứng cả Playwright dọc `744×1133` lẫn nghiệm thu thực tế trên **iPad mini 7 (`iPadOS 27.2.1`)** cho màn hình PIN tròn 24h và Dashboard F01–F05; đóng theo `D-F06.2-10` | Đã hoàn tất tại `F06.2-CLOSE` | **`CLOSED`** |
| **TD-F06.2-01** | Diễn tập quy trình PIN Rotation trên Vercel (`APP_PIN_HASH` mới → Redeploy → xác nhận cookie cũ `401` & vô hiệu deployment cũ) — hoàn thiện phần còn lại của `F06.2-AC10` | Trước khi phát hành production | `OPEN — TRACKED` |
| **TD-F06.2-02** | Xác minh `x-vercel-forwarded-for` rate-limit anti-spoof trực tiếp trên Vercel Function Logs — hoàn thiện phần còn lại của `F06.2-AC15` (CSRF `403`/`403`/`400` đã PASS live) | Trước khi phát hành production | `OPEN — TRACKED` |

---

## 4. Điểm dừng hiện tại (Hard Stop)

- **`UIUX-FINAL-POLISH-01`** chính thức **`ACCEPTED & CLOSED`** (phê duyệt `CL-01–CL-08` & `FA-01–FA-08`; Accepted Source Revision `11c891b`, Vercel Preview `dpl_7zMCabfptTYXyHdmnyKhuD8LCV8N` giữ nguyên; `AC12` **32/32 PASS**; **`PCC UI/UX Design Baseline v1.0` `LOCKED`**; **Feature Freeze ACTIVE**; `NO_DELETE` & `BLK-02 DEFERRED`; Desktop WebKit `NOT VERIFIED`; Technical Debt Register giữ nguyên).
- **TẠM DỪNG CHỜ CHỈ THỊ TIẾP THEO CỦA PROJECT OWNER** (`0` Production deploy, không push/tag/deploy/migration, không triển khai checkpoint tiếp theo khi chưa có phê duyệt mới).
