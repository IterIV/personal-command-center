# Báo cáo Triển khai Vercel Preview — UIUX-FINAL-POLISH-01-PREVIEW

- **Dự án:** Personal Command Center — Tổng quan công việc
- **Đặc tả tham chiếu:** [UIUX-FINAL-POLISH-01-FINAL.md](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/docs/specs/UIUX-FINAL-POLISH-01-FINAL.md) (`FINAL v1.0`)
- **Báo cáo tái kiểm chứng:** [UIUX_FINAL_POLISH_01_REVERIFY_01_REPORT.md](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/docs/reports/UIUX_FINAL_POLISH_01_REVERIFY_01_REPORT.md)
- **Tài liệu tiến độ đã đồng bộ:** [PROJECT_PROGRESS.md](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/docs/PROJECT_PROGRESS.md)
- **Ngày triển khai:** 2026-12-20
- **Phạm vi phê duyệt:** Đồng bộ tài liệu nghiệm thu (`D01–D04`), local commit đúng phạm vi, push duy nhất nhánh `preview/f06-3-business-api` (được Project Owner phê duyệt theo **Phương án A**), triển khai & smoke-test Vercel Preview cho **`AC12`**. Không triển khai Production, không migration, không dependency mới.

---

## 1. Kết luận tổng thể (Verdict)

> **VERDICT: `READY FOR PHYSICAL IPADOS TEST (AC12 PENDING)`**

- Bản triển khai Vercel Branch Preview **`dpl_7zMCabfptTYXyHdmnyKhuD8LCV8N`** khớp chính xác commit **`11c891b`** đã đạt **`READY`** trên alias nhánh `https://personal-command-center-git-preview-f06-a151d1-iterivs-projects.vercel.app`.
- **`0` Production deployment** (`target: null`, `project.live: false`, `hiddenProductionEnvCount: 0`).
- **`AC12`** tiếp tục ở trạng thái **`PENDING / NOT VERIFIED`** — chỉ được đánh dấu `PASS` sau khi Project Owner trực tiếp kiểm thử trên **iPad mini 7 (Safari & Chrome, ngang & dọc)**.

---

## 2. Thông tin Commit & Triển khai Vercel Preview

| Thuộc tính | Giá trị xác minh |
| :--- | :--- |
| **Git Branch** | `preview/f06-3-business-api` |
| **Baseline trước commit** | `c490ed1f857adbc2fef420f5f8b5e7aee89ec7ae` (`c490ed1`) |
| **Commit SHA đã triển khai** | `11c891b7474e37594a18de9eb09a9b107d1d243e` (`11c891b`) |
| **Commit Message** | `feat(uiux): finalize UIUX-FINAL-POLISH-01, toast arbitration fix, and pre-device docs` |
| **Phạm vi Commit** | Chính xác **24 tệp** (`16` sửa + `2` mới trong `src/`; `6` tài liệu trong `docs/`). `0` thay đổi trên `package.json`, `bun.lock`, `api/`, `server/`, `supabase/`, `vercel.json`, `src/main.tsx`. |
| **Vercel Project / Team** | `personal-command-center` (`prj_JAzxq2c1yLEMU2wD7TxieUIkFOt7`) / `team_GZhU3LhqwLxHDhAFxbnMUeWo` |
| **Deployment ID** | `dpl_7zMCabfptTYXyHdmnyKhuD8LCV8N` |
| **Deployment Status** | **`READY`** (build `~6.8s`, region `iad1`, `aliasError: null`) |
| **Environment / Target** | **Preview only** (`target: null`, `project.live: false`, `0` Production deployment) |
| **Branch Preview URL (chính)** | https://personal-command-center-git-preview-f06-a151d1-iterivs-projects.vercel.app |
| **Immutable Deployment URL** | https://personal-command-center-bwzn8ky7u-iterivs-projects.vercel.app |
| **Inspector URL** | https://vercel.com/iterivs-projects/personal-command-center/7zMCabfptTYXyHdmnyKhuD8LCV8N |

---

## 3. Xác minh Môi trường, Cơ sở dữ liệu & Bảo mật (Không lộ secret)

- **Biến môi trường Preview (`target: ["preview"]`, toàn bộ `type: "sensitive"`, `visibility: "secret"`, `hiddenProductionEnvCount: 0`):**
  - `DATABASE_URL` (server-only, kết nối PostgreSQL Supabase qua role least-privilege `pcc_app_runtime`, Data API/PostgREST đã tắt theo `TD-F06.1-01 CLOSED`).
  - `DATABASE_CA_CERT` (server-only, strict TLS `rejectUnauthorized: true`).
  - `APP_PIN_HASH` (server-only, scrypt PIN hash).
  - `APP_TRUSTED_ORIGIN` (`EL5198OxgPgZaqBp`, gắn riêng `gitBranch: "preview/f06-3-business-api"`, khớp chính xác Branch Preview HTTPS origin).
- **Bảo toàn cơ chế bảo vệ:** Không tắt xác thực PIN, không tắt CSRF, không mở `DELETE` (`NO_DELETE` giữ nguyên), không lộ secret vào HTML/JS client bundle (`secretHits: []`).

---

## 4. Kết quả Smoke-Test Trực tiếp trên Preview URL

Thực thi read-only / không ghi dữ liệu người dùng thật / không gửi PIN sai (tránh tăng bộ đếm `auth_rate_limits` của Owner) trực tiếp tới `https://personal-command-center-git-preview-f06-a151d1-iterivs-projects.vercel.app`:

| Hạng mục kiểm thử Live Preview | Kết quả | Bằng chứng thực đo |
| :--- | :---: | :--- |
| Tải ứng dụng (`GET /`) & xác minh bundle mới | **PASS** | `HTTP 200`, `text/html; charset=utf-8`; phục vụ `index-Y4JIHvI6.js` (`417,981` bytes, chứa `pcc-toast-layer` & `Thử lại`) + `index-CFgXppzc.css` |
| Quét rò rỉ secret trong bundle client | **PASS** | `secretHits: []` (`0` khóa `DATABASE_URL`, `DATABASE_CA_CERT`, `APP_PIN_HASH`, chuỗi kết nối DB, chứng chỉ TLS hay hash PIN) |
| `GET /api/auth/status` (public allowlist) | **PASS** | `HTTP 200`, `{ ok: true, authenticated: false, configured: true }`, `Cache-Control: no-store` |
| Bảo vệ API chưa đăng nhập (`GET /api/dashboard`) | **PASS** | `HTTP 401`, `{ ok: false, error: "Authentication required." }` |
| Bảo vệ xác thực trên phương thức `DELETE` chưa đăng nhập (`DELETE /api/tasks/:id`) | **PASS (Auth Guard)** | `HTTP 401` — chứng minh tầng xác thực chặn yêu cầu chưa có phiên (không độc lập chứng minh `NO_DELETE`; ràng buộc `NO_DELETE` được xác minh qua mã nguồn `server/business/routes.ts` không định nghĩa tuyến `DELETE`, `REVOKE DELETE` trên `pcc_app_runtime`, và bộ regression có xác thực `npm run business:test` → `AC03_NO_DELETE_AND_STRICT_ALLOWLIST` PASS trên commit `11c891b`) |
| CSRF — `Origin` không tin cậy (`https://evil.example`) | **PASS** | `HTTP 403`, `{ ok: false, error: "Cross-site request rejected." }` |
| CSRF — thiếu header `X-Requested-With` | **PASS** | `HTTP 403`, `{ ok: false, error: "Cross-site request rejected." }` |
| Chính sách phiên cố định **24h** (từ chối trường `rememberMe: true` trên `POST /api/auth/login`) | **PASS** | `HTTP 400` theo strict allowlist (bị từ chối trước tầng KDF/rate-limit) |
| Xác minh `APP_TRUSTED_ORIGIN` khớp Branch Preview URL (`POST /api/auth/logout` idempotent) | **PASS** | `HTTP 200`, `{ ok: true, authenticated: false }`, `Set-Cookie` có `HttpOnly` |
| Live Browser Smoke (Edge Headless CDP `1133×744` tải màn hình PIN) | **PASS** | `consoleErrors: []`, `pageErrors: []`, `hasPinGate: true`, `digitButtonCount: 10`, `hasRememberMeToggle: false` (khớp chính sách cố định 24h), `horizontalOverflow: false` (`1133/1133`) |
| Đăng nhập PIN thật + tải Dashboard & luồng nghiệp vụ có phiên thật trên Preview | **OWNER STEP (`AC12`)** | Mã PIN gốc chỉ Project Owner nắm giữ và bị cấm thay đổi dữ liệu người dùng thật; phiên 24h, Dashboard và luồng CRUD đã xác minh `PASS` cục bộ (`auth:test`, `business:test`, CDP runtime) và cần Owner mở trực tiếp bằng PIN trên iPad mini 7 tại checklist mục 5. |

- **Ảnh bằng chứng Live Preview PIN Gate:** [preview_live_pin_gate_1133x744.png](file:///C:/Users/InterDuc/.gemini/antigravity/brain/4d68ad1a-85f7-4c84-8351-50480cd05ae6/browser_evidence/preview_smoke/preview_live_pin_gate_1133x744.png)

---

## 5. Checklist Nghiệm thu Thiết bị Thật — `AC12` (iPad mini 7)

Mở trực tiếp Preview URL trên **iPad mini 7**:
`https://personal-command-center-git-preview-f06-a151d1-iterivs-projects.vercel.app`

Thực hiện lần lượt trên cả **Safari (iPadOS)** và **Chrome (iPadOS)** ở cả **2 hướng xoay: Ngang (`1133×744`) & Dọc (`744×1133`)**:

### A. Xác thực PIN, Phiên 24h & Tải Dashboard
- [ ] Màn hình PIN tròn 6 chữ số hiển thị gọn, không tràn ngang, không có tùy chọn "Ghi nhớ đăng nhập".
- [ ] Nhập PIN thật mở khóa thành công, tải đầy đủ KPI, Danh sách công việc, Tiến độ hồ sơ và Lịch tuần/Agenda.
- [ ] Tải lại trang giữ nguyên phiên đăng nhập 24h; nút Làm mới (Header) đồng bộ sạch không lỗi.

### B. Motion & Khung hình đầu tiên (`MD-01..08`, `AC01`, `AC02`, `VP-05`)
- [ ] Mở `EventDetailDrawer`, `TaskDetailDrawer`, `FolderDetailDrawer`: khung hình đầu tiên xuất phát từ mép phải (không giật/nháy ở giữa màn hình), trượt mượt `420ms` vào / `350ms` ra, backdrop phẳng `bg-slate-900/35` fade `320/300ms` (không blur).
- [ ] Mở/đóng nhanh liên tiếp, chuyển giữa các Drawer và mở lồng `FolderDetailDrawer` → `TaskDetailDrawer`: nền không bị cuộn lệch, đóng hết trả cuộn nền sạch.
- [ ] Kiểm tra khi bật **Reduce Motion** trên iPadOS (`Settings → Accessibility → Motion → Reduce Motion`): Drawer/Toast/Progress Bar đóng mở tức thì, không kẹt.

### C. Thông báo Toast (`NF-01..08`, `AC03`)
- [ ] Toast hiển thị trên-giữa màn hình (cách đỉnh `16px + safe-area`), không đẩy lệch Dashboard/KPI.
- [ ] Toast thành công tự biến mất sau ~`3 giây`; bấm Làm mới trong lúc toast đang mở không làm kéo dài lại thời gian tự tắt.
- [ ] Nếu phát sinh lỗi (ví dụ ngắt mạng tạm rồi bấm checkbox công việc): toast lỗi bền vững không tự tắt, bấm `X` đóng được ngay cả khi đang mở Drawer/Modal, bấm `Thử lại` thử lại đúng thao tác lỗi.

### D. Date/Time Input Card, Native Picker & Không tràn ngang (`DT-01..10`, `AC04`, `AC05`, `VP-06`, `VP-07`)
- [ ] Trong `EventDetailDrawer` (Chỉnh sửa) và `QuickEventModal`: thứ tự `Cả ngày → Ngày → Bắt đầu → Kết thúc → Thời lượng`; bật `Cả ngày` thu gọn mượt (`220ms`) ẩn khung giờ & thời lượng.
- [ ] Mở **native iPadOS date/time picker** và bàn phím ảo: **không tự động zoom trang** (input `16px`), **không tràn ngang**, vẫn chạm tới ô đang nhập và Footer luôn ổn định.
- [ ] Kiểm tra tương tự ô ngày trong `TaskDetailDrawer` / `FolderDetailDrawer` / `QuickTaskModal` / `QuickFolderModal`.

### E. Date Card, Header/Footer chuẩn hóa, Typography & Xoay màn hình (`DC`, `FT`, `HD`, `TY`, `VP-03`, `VP-08`)
- [ ] `EventDetailDrawer` (Xem chi tiết): tiêu đề & badge trạng thái (`Đã lên lịch` / `Đã kết thúc`) cùng hàng không đè nhau; Calendar Tile xanh bên trái + giờ `24px` + thời lượng suy diễn (ẩn khi cả ngày) + nhãn `Đã khóa thời gian` với sự kiện đã kết thúc.
- [ ] Footer 2 nút bằng chiều rộng (`Kết thúc` xanh lá đậm / `Mở lại` viền xanh dương bên trái, `Chỉnh sửa` bên phải; `Hủy` / `Lưu thay đổi` ở chế độ sửa), vùng chạm rộng dễ bấm, không có nút Xóa (`NO_DELETE`).
- [ ] Chuyển Xem ↔ Sửa chỉ fade nhẹ `180ms` (Drawer không trượt lại từ phải); chạm vùng tối khi có dữ liệu chưa lưu hiện hộp thoại xác nhận inline.
- [ ] Ghi nhận quan sát thực tế khoảng hở đỉnh trên **Chrome iPadOS** (`VP-03`) so với thanh trình duyệt.
- [ ] Xoay ngang ↔ dọc vật lý khi đang mở Drawer ở chế độ Sửa có bản nháp (`VP-08`): giữ nguyên đối tượng, chế độ, bản nháp và phiên đăng nhập.

---

## 6. Trạng thái Git & Cleanup

- **Cleanup:** Đã xóa `scratch/run-preview-smoke.mjs` (`SCRATCH_REMAINING=0`), `STRAY_EDGE=0`; bảo toàn ảnh bằng chứng tại `browser_evidence/preview_smoke/preview_live_pin_gate_1133x744.png` cùng các ảnh xác minh trước đó.
- **Git status:** Nhánh `preview/f06-3-business-api` đồng bộ với `origin/preview/f06-3-business-api` tại commit **`11c891b`**; báo cáo này (`docs/reports/UIUX_FINAL_POLISH_01_PREVIEW_REPORT.md`) là tệp untracked duy nhất sau khi hoàn tất smoke-test.
- **Điểm dừng (STOP):** Dừng chờ Project Owner nghiệm thu trực tiếp `AC12` trên iPad mini 7. Không triển khai Production, không thêm tính năng, không tuyên bố `AC12 PASS`.
