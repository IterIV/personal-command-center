# Personal Command Center — UI/UX Design Baseline v1.0

- **Trạng thái:** **`LOCKED`** (theo phê duyệt `CL-01–CL-08` & `FA-01–FA-08` của Project Owner; checkpoint `UIUX-FINAL-POLISH-01`: **`ACCEPTED & CLOSED`**; **Feature Freeze: ACTIVE**)
- **Nguồn đặc tả thẩm quyền (Authoritative Checkpoint Source):** [UIUX-FINAL-POLISH-01-FINAL.md](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/docs/specs/UIUX-FINAL-POLISH-01-FINAL.md) (`FINAL v1.0`, 77 quyết định `MD/NF/DT/FT/DC/HD/TY/VP`)
- **Phiên bản mã nguồn tham chiếu đã nghiệm thu:** Commit `11c891b7474e37594a18de9eb09a9b107d1d243e` (`11c891b`) trên nhánh `preview/f06-3-business-api` (Vercel Preview `dpl_7zMCabfptTYXyHdmnyKhuD8LCV8N`)
- **Phạm vi tài liệu:** Trích xuất chuẩn thiết kế và quy ước kỹ thuật UI/UX tái sử dụng đã được phê duyệt và nghiệm thu. Không bổ sung quyết định thiết kế mới ngoài phạm vi `FINAL v1.0` và các phê duyệt `D01–D04` / `FA-01–FA-08`.

---

## 1. Kiến trúc Công nghệ & Ràng buộc Bắt buộc

- **Frontend Stack (bảo toàn nguyên trạng):** React 19, Tailwind CSS v4 (CSS-first configuration tại [src/index.css](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/index.css)), Lucide React, Vite 8 + TypeScript, Native Browser APIs.
- **Zero New Dependencies (`MD-08`):** Không bổ sung thư viện animation hay UI component bên ngoài (Framer Motion, GSAP, React Spring, Radix UI, Vaul, Headless UI, AutoAnimate, custom date picker).
- **Bảo toàn kiến trúc & nghiệp vụ:** Giữ nguyên bố cục Dashboard 62/38, công thức & thứ tự KPI, múi giờ `Asia/Ho_Chi_Minh`, cấu trúc hồ sơ 2 cấp (`Hồ sơ lớn` / `Hồ sơ con`), hợp đồng Business API, bảo mật PIN/CSRF/phiên cố định 24h và ràng buộc **`NO_DELETE`** (`BLK-02: DEFERRED — Pending Business Architecture Decision`).

---

## 2. Typography & Tương phản WCAG AA (`TY-01` – `TY-11`)

- **Font chữ:** `Plus Jakarta Sans` (fallback `-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`), không bổ sung bộ font mới.
- **Thang Typography chuẩn (`px` / weight / line-height):**

| Vai trò hiển thị | Kích thước | Weight | Line-height | Ghi chú |
| :--- | :---: | :---: | :---: | :--- |
| KPI value | `32px` | `700` | `1.2` | `tabular-nums` |
| Calendar Tile Day (`EventDetailDrawer`) | `32px` | `700` | `1.0–1.1` | Ngoại lệ thành phần `DC-02`, `tabular-nums` |
| Object title (Detail View) | `24px` | `600` | `1.3` | Cho phép xuống dòng |
| Schedule time (`EventDetailDrawer`) | `24px` | `600` | `1.2` | `tabular-nums` |
| Drawer / Modal header title | `20px` | `600` | `1.4` | — |
| Section heading | `16px` | `600` | `1.5` | — |
| Form input (`input`, `select`, `textarea`) | `16px` | `400–500` | `1.5` | Bắt buộc ≥ `16px` chống auto-zoom iPadOS (`TY-03`) |
| Action button | `15px` | `600` | `1.4` | — |
| Body text | `14px` | `400–500` | `1.5` | — |
| Form label | `14px` | `500` | `1.4` | — |
| Metadata / Duration | `13px` | `400` | `1.5` | `tabular-nums` cho ngày/giờ/số |
| Badge / Weekday | `12px` | `500–600` | `1.4` | Không co giãn chồng lấn |
| Eyebrow / Calendar Tile Month | `11px` | `600` | `1.4` | Uppercase |

- **Phân cấp màu chữ (`TY-04`):** `Slate 900` → `Slate 700` → `Slate 600` → `Slate 500`; không dùng `Slate 400` hoặc nhạt hơn cho văn bản thiết yếu.
- **Chuẩn tương phản WCAG AA (`TY-05`):** Văn bản thường ≥ `4.5:1`; văn bản lớn đạt chuẩn ≥ `3:1`; chỉ báo điều khiển thiết yếu ≥ `3:1`.
- **Điều chỉnh sắc độ WCAG AA tối thiểu đã được phê duyệt (`D01–D04` / `FA-01–FA-08`):**
  - Nút solid `Kết thúc` (chữ trắng `15px`): sử dụng **`Emerald 700` (`#047857`, `5.48:1`)** thay vì `Emerald 600` (`#059669`, `3.77:1`).
  - Nhãn mức ưu tiên `Cao` trên `TaskRow`: sử dụng **`Amber 700` (`#B45309`, `5.02:1`)** thay vì `Amber 600` (`3.19:1`).

---

## 3. Ngữ nghĩa Màu sắc, KPI Highlight & Thang Khoảng cách

- **Ngữ nghĩa hành động (`FT-07`):**
  - Chính (`Lưu thay đổi`, `Tạo mới`): `Blue 600` (`#2563EB`) solid.
  - Hoàn thành / Kết thúc (`Kết thúc`, `Hoàn thành`): `Emerald 700` (`#047857`) solid (WCAG AA approved).
  - Mở lại sự kiện đã kết thúc (`Mở lại`): viền `Blue` outline.
  - Hủy / Chỉnh sửa (`Hủy`, `Chỉnh sửa`): viền trung tính (`Slate` outline).
  - Màu đỏ hủy diệt: chỉ dành riêng tương lai; **không có nút Xóa** (`NO_DELETE`).
- **KPI Card Highlight (`TY-06`):**
  - `Cần hoàn thành hôm nay`: nền xanh dương nhạt khi `count > 0`, nền trắng trung tính khi `count === 0`.
  - `Quá hạn`: nền đỏ nhạt khi `count > 0`, nền trắng trung tính khi `count === 0`.
  - Giữ nguyên công thức và thứ tự 4 thẻ KPI (`TY-07`).
- **Thang khoảng cách (`TY-09`):** `4px` / `8px` / `12px` / `16px` / `24px` / `32px`.

---

## 4. Motion Tokens & Vòng đời Animated Presence (`MD-01` – `MD-08`)

Định nghĩa tập trung bằng CSS variables tại `:root` trong [src/index.css](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/index.css):

| Token / Thành phần | Enter | Exit / Duration | Easing / Hiệu ứng |
| :--- | :---: | :---: | :--- |
| DetailDrawer (`--pcc-motion-drawer-*`) | `420ms` | `350ms` | `translate3d(100%,0,0) ↔ 0`, bám mép phải từ khung hình đầu; ease-out `cubic-bezier(0.22, 1, 0.36, 1)` / exit `cubic-bezier(0.4, 0, 0.2, 1)`; không đổi opacity panel |
| Backdrop (`--pcc-motion-backdrop-*`) | `320ms` | `300ms` | Fade phẳng `bg-slate-900/35`; **không Backdrop Blur**, không bounce/spring |
| Confirmation Dialog (`--pcc-motion-dialog-*`) | `180ms` | `150ms` | Fade + `scale(0.96 ↔ 1)` |
| Toast (`--pcc-motion-toast-*`) | `240ms` | `180ms` | Enter fade + down `12px`; exit fade + up `8px` |
| Toggle / Mode Fade / Status (`--pcc-motion-toggle`, `mode-fade`, `status`) | `180ms` | — | Chuyển View ↔ Edit chỉ fade nội dung, không re-slide Drawer |
| Expand/Collapse (`--pcc-motion-collapse`) | `220ms` | `220ms` | `grid-template-rows: 1fr ↔ 0fr` + opacity |
| Progress Bar (`--pcc-motion-progress`) | `350ms` | — | `width` ease-out + màu `180ms` |
| Press / Color (`--pcc-motion-press`, `color`) | `120ms` | `150ms` | `scale(0.97)` khi `:active:not(:disabled)` |

- **Vòng đời Presence ([useAnimatedPresence.ts](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/utils/useAnimatedPresence.ts)):**
  - Máy trạng thái thuần giao diện: `UNMOUNTED → ENTERING → OPEN → EXITING → UNMOUNTED`.
  - Đồng bộ trạng thái tiền sơn bằng `useLayoutEffect`, lọc chính xác `event.target === event.currentTarget` và `animationName`, có fallback timer `+80ms`, chống stale callback qua `tokenRef`, an toàn với rapid open/close và `React.StrictMode`.
  - **`prefers-reduced-motion: reduce`:** CSS đặt toàn bộ token về `0ms`, `animation: none !important`, `transition-duration: 0.01ms !important`, vô hiệu `scale(0.97)`; hook bỏ qua pha chuyển động và mở/đóng tức thì an toàn.

---

## 5. Hình học Header / Footer & UX Writing (`HD-01` – `HD-10`, `FT-01` – `FT-10`)

Áp dụng thống nhất cho **03 DetailDrawer** (`EventDetailDrawer`, `TaskDetailDrawer`, `FolderDetailDrawer`) và **03 QuickModal** (`QuickEventModal`, `QuickTaskModal`, `QuickFolderModal`):

- **Header cố định trong flex layout:** Chiều cao cơ sở `76px`, padding ngang `16px`, nền trắng, viền dưới `Slate 200`; eyebrow cố định `11px` uppercase (`SỰ KIỆN` / `CÔNG VIỆC` / `HỒ SƠ`), khoảng cách `4px`, tiêu đề `20px` semibold (`Chi tiết ...` / `Chỉnh sửa ...` / `Tạo ...`); nút đóng `44×44px` với icon `20px` vị trí cố định.
- **Footer cố định trong flex layout:** Chiều cao cơ sở `72px` (+ safe-area khi áp dụng), padding `12px 16px`, nền trắng/`Slate 50`, viền trên `Slate 200`; bố cục 2 nút chia đều chiều rộng (`flex-1`), chiều cao nút `48px`, khoảng cách `8px`, bo góc `10–12px`, icon `18px`, không trùng lặp nút hành động trong phần thân.
  - **Chế độ Xem:** Hành động trạng thái bên trái (`Kết thúc` / `Mở lại` / `Hoàn thành`), `Chỉnh sửa` bên phải.
  - **Chế độ Sửa / Tạo mới:** `Hủy` bên trái, `Lưu thay đổi` / `Tạo mới` (trạng thái đang gửi: `Đang lưu...` / `Đang tạo...`) bên phải, hình học ổn định khi disabled/loading.
- **Quy ước ngôn ngữ (`HD-08`):** Phân biệt rõ trạng thái và hành động (`Đã lên lịch`, `Đã kết thúc`, `Kết thúc`, `Mở lại`, `Hoàn thành`, `Chỉnh sửa`, `Lưu thay đổi`, `Tạo mới`, `Đang lưu...`, `Đang tạo...`, `Hủy`, `Chưa cập nhật`, `Chưa có ghi chú`). Bảo toàn `Hồ sơ lớn` / `Hồ sơ con`, không dùng `Dự án`.

---

## 6. Vùng chạm & Trường nhập liệu (`TY-03`, `DT-01` – `DT-10`)

- **Vùng chạm tối thiểu:** Mọi nút tương tác, checkbox, nút đóng toast/drawer/modal đạt tối thiểu `44×44px`; nút chính Footer đạt chiều cao `48px`.
- **Chống tràn ngang & chống auto-zoom WebKit/iPadOS:**
  - Toàn bộ ô nhập liệu dùng `font-size: 16px`.
  - Ô ngày/giờ native dùng lớp `.pcc-native-dt-input` (`display: block; min-width: 0; min-inline-size: 0; max-width: 100%; box-sizing: border-box; font-size: 16px`) trên cả Event, Task và Folder; giữ nguyên picker native của hệ điều hành.

---

## 7. Notification Feedback & Chính sách Trọng tài Toast (`NF-01` – `NF-08`)

- **Lớp Toast toàn cục ([ToastNotification.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/ToastNotification.tsx)):**
  - Vị trí `fixed top-0 inset-x-0 z-[70]` căn giữa trên cùng (`padding-top: calc(1rem + env(safe-area-inset-top))`), nổi trên mọi Drawer/Modal/Backdrop, **không dịch chuyển layout Dashboard** và **không cướp focus**.
  - Giao diện: nền trắng, viền semantic tinh tế, bo góc `14px`, chiều rộng theo nội dung tối đa `min(420px, calc(100vw - 2rem))`, padding `12px 16px`, icon `20px`, nút đóng `44×44px`, `role="alert"` + `aria-live="assertive"` cho lỗi và `role="status"` + `aria-live="polite"` cho thông báo thường.
  - Thời lượng tự đóng: `success` / `info` `3000ms` (thống nhất kể cả mục ngoài bộ lọc), `warning` `5000ms`, `error` bền vững (`null`).
- **Chính sách trọng tài & vòng đời timer đã được phê duyệt (`D01–D04` / `FIX-01` / `FA-01–FA-08`):**
  1. **1 slot hiển thị (`NF-07`):** Ưu tiên `error` (bền vững) > `warning` (`5s`) > `info`/`success` (`3s`).
  2. **Định danh & nguồn lỗi ([useDashboardState.ts](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/state/useDashboardState.ts)):** Mỗi thông báo có `id` đơn điệu tạo trong callback (`error:<seq>`, `success:<seq>`), không mutate ref trong pha render. Mỗi `actionError` gắn nguồn thao tác (`refresh` hoặc `{ kind: 'toggle_task'; taskId }`).
  3. **Quy tắc giải tỏa lỗi:** Lỗi chỉ bị xóa khi người dùng bấm đóng tường minh (`dismissActionError`) hoặc **chính thao tác lỗi tương ứng xác nhận thành công** (`resolveActionError`). Thao tác CRUD, Refresh hay toggle công việc khác không được xóa hoặc ghi đè lỗi đang hoạt động.
  4. **Ngữ nghĩa `Thử lại` & xung đột `error/error`:** Nút `Thử lại` gọi đúng thao tác lỗi đang hiển thị (`retryActionError`) và vô hiệu hóa đúng khi thao tác đó đang in-flight (`isRetryingActionError`). Khi có hai lỗi đồng thời, áp dụng *latest error wins* (giữ đúng 1 toast) và nút `Thử lại` bám theo lỗi đang hiển thị.
  5. **Chống hồi sinh toast cũ:** Khi phát sinh lỗi mới, xóa `dashboardFeedbackRecord` cũ; khi đang có lỗi hoạt động, `reportDashboardFeedback` triệt tiêu toast thành công thay vì xếp hàng bật trễ sau khi đóng lỗi (dữ liệu và UI vẫn cập nhật đầy đủ).
  6. **Ổn định timer:** `ToastNotification` lưu `{ id, onDismiss }` mới nhất trong `useLayoutEffect` (`latestToastRef`) và khóa `useEffect` auto-dismiss chặt vào `[toastId, toastTone]` — không reset bộ đếm khi Refresh/re-render và không kích hoạt callback cũ.
  7. **Bảo toàn lỗi form inline:** Lỗi kiểm tra dữ liệu và lỗi API của các form CRUD tiếp tục hiển thị inline trong Drawer/Modal.

---

## 8. Kiến trúc Drawer & Modal

- **Vị trí & Bố cục:** 03 DetailDrawer neo phải bằng `fixed top-0 right-0 bottom-0` (không phụ thuộc căn flex gây lệch khung hình đầu); cấu trúc 3 tầng `Header Fixed` / `Content (flex-1 min-h-0 overflow-y-auto)` / `Footer Fixed`.
- **Khóa cuộn & Focus:**
  - `useBodyScrollLock` khóa/mở cuộn nền trong `useLayoutEffect` (pre-paint) theo bộ đếm lồng nhau, chỉ nhả khóa sau khi exit animation kết thúc.
  - Focus trap trong Drawer/Modal, gọi `focus({ preventScroll: true })`, trả focus về nút kích hoạt sau khi unmount; cho phép bấm nút đóng/thử lại trên Toast `z-[70]` mà không phá vỡ focus trap của Drawer/Modal.
  - Xếp tầng overlay: `FolderDetailDrawer (z-40)` → `TaskDetailDrawer / EventDetailDrawer (z-50)` → `Unsaved Confirmation Dialog` → `ToastNotification (z-[70])`.
  - Đóng vùng tối khi có dữ liệu chưa lưu hiển thị xác nhận inline; khóa toàn bộ control/tab và chống double-submit trong lúc mutation đang chạy.

---

## 9. Trình bày Ngày & Giờ (`DC-01` – `DC-08`, `DT-01` – `DT-10`)

- **Chế độ Xem — Date/Time View Card (`EventDetailDrawer` View only):**
  - Thẻ nền `Slate 50`, viền `Slate 200`, bo góc `12px`, padding `16px`, gap `16px`: **Calendar Tile** bên trái (`80–84px`, đầu `Blue 600` tháng `11px`, thân `Blue 50` ngày `32px` bold + thứ `12px`, giữ màu ổn định kể cả sự kiện đã kết thúc) và **Schedule Info** bên phải (giờ `24px` semibold `tabular-nums`, ngày đầy đủ `14px`, thời lượng suy diễn `13px` — ẩn với sự kiện cả ngày, nhãn `Đã khóa thời gian` khi áp dụng).
  - Thứ tự nội dung trong `EventDetailDrawer` View: Tiêu đề + Badge trạng thái cùng hàng (xuống dòng an toàn) → Date/Time View Card → Địa điểm → Hồ sơ liên quan → Ghi chú → Ngày tạo.
- **Chế độ Sửa / Tạo — Grouped Input Card ([EventDateTimeInputCard.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/EventDateTimeInputCard.tsx)):**
  - Áp dụng cho `EventDetailDrawer` Edit và `QuickEventModal`; thẻ gom nhóm `Slate 50` / viền `Slate 200`, bo góc `12px`, padding ngang `16px`, mỗi hàng tối thiểu `52px`.
  - Thứ tự cố định: `Cả ngày → Ngày → Bắt đầu → Kết thúc → Thời lượng` (thời lượng chỉ suy diễn, không lưu DB).
  - Khi bật `Cả ngày`, vùng giờ & thời lượng thu gọn mượt `220ms` và vô hiệu hóa/ẩn khỏi thứ tự Tab (`tabIndex={-1}`, `disabled`); giữ nguyên quy tắc khóa thời gian của sự kiện đã kết thúc.

---

## 10. Viewport Đáp ứng & Khả năng Tiếp cận (`VP-01` – `VP-12`)

- **Viewport CSS tham chiếu:** `1133×744` (iPad mini 7 ngang), `744×1133` (iPad mini 7 dọc), `1440×900` (desktop); không khóa cứng kích thước ứng dụng theo độ phân giải thiết bị.
- **An toàn hiển thị:** Sử dụng `env(safe-area-inset-*)` và `dvh`, đảm bảo `0` horizontal overflow trên Dashboard, 03 DetailDrawer và 03 QuickModal ở cả View & Edit.
- **Khả năng tiếp cận & Xoay màn hình:** Bảo toàn zoom trình duyệt, hỗ trợ `prefers-reduced-motion`, `aria-live`, keyboard/focus navigation; xoay ngang/dọc vật lý giữ nguyên đối tượng đang mở, chế độ Xem/Sửa, bản nháp đang nhập và phiên đăng nhập.
