# Báo cáo Kiểm chứng Mục tiêu — UIUX-FINAL-POLISH-01-VERIFY

- **Dự án:** Personal Command Center — Tổng quan công việc
- **Đặc tả tham chiếu:** [UIUX-FINAL-POLISH-01-FINAL.md](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/docs/specs/UIUX-FINAL-POLISH-01-FINAL.md) (`FINAL v1.0`)
- **Báo cáo triển khai tham chiếu:** [UIUX_FINAL_POLISH_01_IMPLEMENTATION_REPORT.md](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/docs/reports/UIUX_FINAL_POLISH_01_IMPLEMENTATION_REPORT.md)
- **Baseline Git:** Nhánh `preview/f06-3-business-api`, `HEAD` = `c490ed1f857adbc2fef420f5f8b5e7aee89ec7ae` (`c490ed1`)
- **Ngày kiểm chứng:** 2026-12-20
- **Nguyên tắc thực thi:** Chỉ đọc mã nguồn production (không sửa mã nguồn ứng dụng, không cài dependency mới, không commit/push/deploy).

---

## 1. Kết luận tổng thể (Verdict)

> **VERDICT: `NOT READY`**

### Lý do xếp loại `NOT READY`
- **`VR-04` (Toast Arbitration) — `FAIL` (1 lỗi thực thi đã tái lập trực tiếp tại runtime):**
  - Dù [DashboardPage.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/DashboardPage.tsx#L533-L552) đã khai báo ưu tiên `error > warning > info/success`, nhưng 6 hàm mutation CRUD trong [useDashboardState.ts](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/state/useDashboardState.ts) (`#L306` `createFolder`, `#L358` `updateFolder`, `#L423` `createTask`, `#L495` `updateTask`, `#L593` `createEvent`, `#L707` `updateEvent`) vẫn gọi `setActionError(null)` vô điều kiện trước khi gọi `setDashboardFeedback(...)`.
  - **Bằng chứng tái lập runtime (Edge Headless CDP):** Khi một lỗi bền vững (`actionError` từ toggle task `503`) đang hiển thị (`tone="error"`, `role="alert"`, tồn tại vượt `3300ms`) và người dùng mở `EventDetailDrawer` bấm `Kết thúc` (`PATCH 200`), lỗi đang hiển thị **bị xóa và ghi đè thành toast `success`** (`afterSuccessWhileErrorActive.errorWasOverwrittenBySuccess = true`) — vi phạm trực tiếp yêu cầu `VR-04` (*"Error is not overwritten by success/info"* / *"never silently discard actionable errors"*).
- **4 cổng còn lại (`VR-01`, `VR-02`, `VR-03`, `VR-05` Chromium/ReducedMotion/StrictMode) đều đạt `PASS`**, bao gồm đo thật **`744×1133`** không bị cắt chiều cao, đo quỹ đạo từng khung hình `requestAnimationFrame` của Drawer, xác minh runtime `prefers-reduced-motion: reduce`, và xác minh runtime `<React.StrictMode>` qua harness tạm không sửa `src/main.tsx`.
- **Tuân thủ quy định STOP:** Không tự ý sửa mã nguồn production trong phiên VERIFY; đề xuất bản vá tối thiểu ở mục **3.4** để Project Owner phê duyệt.

---

## 2. Tổng hợp kết quả `VR-01` – `VR-05`

| Cổng | Nội dung | Kết quả | Tóm tắt bằng chứng |
| :--- | :--- | :---: | :--- |
| **VR-01** | Frontend Business Logic (`dateUtils`, `dashboardSelectors`, `useDashboardState`) | **PASS** | `0` thay đổi công thức KPI, lọc, sắp xếp, timezone `Asia/Ho_Chi_Minh`, biên ngày, payload mutation hay contract API. Ghi nhận đủ 3 thay đổi ngữ nghĩa cục bộ (mục 3.1). |
| **VR-02** | Viewport Evidence (`1133×744`, `744×1133`, `1440×900` thực tế) | **PASS (Chromium CDP)** / WebKit `NOT VERIFIED` | Edge Headless CDP xác minh kích thước thật **`1133×744`**, **`744×1133`** (`innerHeight=1133`, khắc phục giới hạn `744×938` cũ), và **`1440×900`**, `0` overflow cả View & Edit, 100% input `16px`. |
| **VR-03** | Motion Lifecycle (frame-by-frame, rapid interruption, nested scroll lock, `animationName`) | **PASS (Chromium CDP)** | Computed CSS khớp `0.42s`/`0.35s`/`0.32s`/`0.3s`, `backdropFilter: none`; khung hình mở bắt đầu `t=8ms: left=1133` (offscreen phải 100%, đơn điệu về `673`), thoát giữ `body fixed` đến `t=351ms`, rapid interrupt sạch, trả focus đúng trigger. |
| **VR-04** | Toast Arbitration & Focus Trap | **FAIL** | **Đạt:** `0` layout shift, `0` cướp focus, error bền vững `>3300ms`, không stale timer, đóng toast được khi Drawer/Modal đang mở. **Lỗi tái lập:** `errorWasOverwrittenBySuccess = true` do 6 lệnh `setActionError(null)` cũ trong `useDashboardState.ts`. |
| **VR-05** | Runtime Gaps (Reduced Motion, StrictMode, Desktop WebKit) | **PASS (Reduced Motion + StrictMode)** / WebKit `NOT VERIFIED` | CDP `Emulation.setEmulatedMedia(reduce)`: `animationName="none"`, progress `1e-05s`, đóng/mở tức thì sạch. Harness tạm `<React.StrictMode>` (không sửa `src/main.tsx`): `0` lỗi console/page, nested scroll lock & focus restore sạch. Desktop WebKit không cài trên Windows (`NOT VERIFIED`). |

---

## 3. Chi tiết Bằng chứng từng Cổng Kiểm chứng

### 3.1. `VR-01` — Kiểm toán chính xác Diff Logic Nghiệp vụ Frontend (`PASS`)
Kiểm toán từng dòng `git diff` so với `c490ed1`:
1. [src/selectors/dashboardSelectors.ts](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/selectors/dashboardSelectors.ts#L48-L51):
   - Thay đổi duy nhất: `EVENT_STATUS_LABEL.completed` từ `'Kết thúc'` → `'Đã kết thúc'` (khớp `HD-08` phân biệt trạng thái vs hành động).
   - `computeKpiMetrics`, `filterAndSortTasks`, `buildAgendaItems`, `computeFolderProgress`, `validateFolderParentRelation`: **0 dòng thay đổi**.
2. [src/utils/dateUtils.ts](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/utils/dateUtils.ts#L155-L204):
   - Chỉ bổ sung 2 hàm thuần chỉ đọc (`formatDurationVietnamese`, `getCalendarTileParts`), tái sử dụng `parseTimeToMinutes` và `parseIsoDateToUtc`.
   - `APP_TIMEZONE = 'Asia/Ho_Chi_Minh'`, `getTodayIsoInVietnam`, `addDays`, `getWeekStartMonday`, `isEndTimeAfterStartTime`, `isValidIsoDateString`, `isValidTime24h`: **0 dòng thay đổi**.
3. [src/state/useDashboardState.ts](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/state/useDashboardState.ts#L251):
   - Thay đổi duy nhất: gỡ bỏ `useEffect` auto-dismiss cũ (`4500ms` trong bộ lọc / `8000ms` ngoài bộ lọc) để giao quyền quản lý thời lượng `3000ms` cho `ToastNotification` (`NF-04`).
   - **Ghi nhận thay đổi hành vi phụ:** Trước đây thông báo thành công cho mục *ngoài bộ lọc hiện tại* (có nút `Xem công việc` / `Xem sự kiện`) tồn tại `8000ms`, nay tuân thủ thống nhất `3000ms` theo `NF-04`. Toàn bộ payload API, `clientRequestId`, chuyển trạng thái nghiệp vụ và `NO_DELETE` **không thay đổi**.

### 3.2. `VR-02` — Số đo Viewport Thực tế (`1133×744`, `744×1133`, `1440×900`)
Đo trực tiếp qua **Microsoft Edge Headless (Chromium CDP)** dùng `Emulation.setDeviceMetricsOverride` (`consoleErrors: 0`, `pageErrors: 0`):

| Viewport mục tiêu | Thực đo `innerW×innerH` | `clientW×clientH` / `visualViewport` | Page Overflow | Drawer Box (`x, y, w×h, bottom`) | Header (`y, h`, cố định) | Footer (`y, h, bottom`, cố định) | Drawer View Overflow (`scrollW/clientW`) | Edit Mode Overflow (`fieldset` / input `16px`) | Ảnh bằng chứng |
| :--- | :--- | :--- | :---: | :--- | :--- | :--- | :---: | :---: | :--- |
| **1133 × 744** | **`1133 × 744`** (`exact=true`) | `1118×744` / `1118×744` (`offset=0,0`) | `false` (`1118<=1118`) | `x=673, y=0, 460×744, b=744` | `y=0, h=76` (`true`) | `y=671, h=73, b=744` (`true`) | `false` (`444/444`, cuộn `400px`) | `false` (`444/459`, `all16px=true`) | [vr02_view_1133x744.png](file:///C:/Users/InterDuc/.gemini/antigravity/brain/4d68ad1a-85f7-4c84-8351-50480cd05ae6/browser_evidence/targeted_verify/vr02_view_1133x744.png) |
| **744 × 1133** | **`744 × 1133`** (`exact=true`) | `729×1133` / `729×1133` (`offset=0,0`) | `false` (`729<=729`) | `x=284, y=0, 460×1133, b=1133` | `y=0, h=76` (`true`) | `y=1060, h=73, b=1133` (`true`) | `false` (`444/444`, cuộn `400px`) | `false` (`459/459`, `all16px=true`) | [vr02_view_744x1133.png](file:///C:/Users/InterDuc/.gemini/antigravity/brain/4d68ad1a-85f7-4c84-8351-50480cd05ae6/browser_evidence/targeted_verify/vr02_view_744x1133.png), [vr02_edit_744x1133.png](file:///C:/Users/InterDuc/.gemini/antigravity/brain/4d68ad1a-85f7-4c84-8351-50480cd05ae6/browser_evidence/targeted_verify/vr02_edit_744x1133.png) |
| **1440 × 900** | **`1440 × 900`** (`exact=true`) | `1440×900` / `1440×900` (`offset=0,0`) | `false` (`1440<=1440`) | `x=980, y=0, 460×900, b=900` | `y=0, h=76` (`true`) | `y=827, h=73, b=900` (`true`) | `false` (`444/444`, cuộn `400px`) | `false` (`444/459`, `all16px=true`) | [vr02_view_1440x900.png](file:///C:/Users/InterDuc/.gemini/antigravity/brain/4d68ad1a-85f7-4c84-8351-50480cd05ae6/browser_evidence/targeted_verify/vr02_view_1440x900.png) |

*(Ghi chú: Kết quả bị kẹp `744×938` từ Electron webview ở lần kiểm chứng trước đã được thay thế bằng đo kích thước thật **`744×1133`** qua CDP ở trên; riêng Desktop WebKit không có trên máy Windows nên giữ trạng thái `NOT VERIFIED`.)*

### 3.3. `VR-03` — Chuỗi khung hình Motion & Lifecycle (`PASS` trên Chromium CDP)
- **Computed CSS đo trực tiếp:**
  - Drawer Enter: `position: fixed`, `right: 0px`, `animationName: pcc-drawer-slide-in`, `animationDuration: 0.42s`, `animationTimingFunction: cubic-bezier(0.22, 1, 0.36, 1)`, `opacity: 1`.
  - Backdrop Enter: `animationName: pcc-backdrop-fade-in`, `animationDuration: 0.32s`, `backdropFilter: none`.
  - Drawer Exit: `animationName: pcc-drawer-slide-out`, `animationDuration: 0.35s`, `animationTimingFunction: cubic-bezier(0.4, 0, 0.2, 1)`.
  - Backdrop Exit: `animationName: pcc-backdrop-fade-out`, `animationDuration: 0.3s`, `animationTimingFunction: cubic-bezier(0.4, 0, 0.2, 1)`.
- **Quỹ đạo từng khung hình `requestAnimationFrame` (`1133×744`):**
  - Enter: `t=8ms (left=1133, right=1593)` → `t=16ms (1133)` → `t=21ms (1133)` → `t=36ms (1054)` → `t=52ms (982)` → `t=68ms (920)` → ... → `t=535ms (left=673, right=1133, width=460, opacity=1)`. `enterMonotonicDecreasingLeft: true`, `0` khung hình bị căn giữa!
  - Exit: `t=17ms (left=675)` → `t=34ms (684)` → `t=51ms (700)` → `t=66ms (727)` → `t=84ms (769)` → `t=351ms (left=1133, right=1593)`. `bodyLockedDuringExit: true`, sau khi kết thúc `dialogCount: 0`, `bodyPosition: ""`, `focusRestoredToTrigger: true`.
- **Rapid interruption (`open → 110ms → Escape → 90ms → mở Sự kiện 2`):** `dialogCount: 1`, `title: "Sự kiện cả ngày đã lên lịch"`, `stuckExitClass: false`; đóng cuối trả `dialogCount: 0`, `bodyPosition: ""`.
- **Phân tách phát hiện mức mã nguồn vs tái lập phần cứng:** Các nguyên nhân ở mức mã nguồn (`flex justify-end` → `fixed right-0`, `useEffect` → `useLayoutEffect`, `focus()` → `focus({ preventScroll: true })`, lọc `animationName`) đã xác minh sạch trên Chromium; hành vi compositor WebKit trên iPadOS thật chưa thể tái lập trên Windows và vẫn chờ `AC12`.

### 3.4. `VR-04` — Kiểm chứng Trọng tài Toast & Focus Trap (`FAIL` — Cần bản vá tối thiểu)
- **Kết quả đo thực tế:**
  - `errToastImmediate`: `exists=true`, `tone="error"`, `role="alert"`, `kpiDeltaY=0`, `focusInToast=false` → **PASS**.
  - `errToastPersisted` (sau `3300ms`): `stillExistsAfter3300ms=true`, `tone="error"` → **PASS**.
  - **`afterSuccessWhileErrorActive`:** **`errorWasOverwrittenBySuccess = true`** (toast đổi từ `tone="error"` sang `tone="success"` sau khi `updateEvent` thành công) → **FAIL**.
  - `dismissWithDrawerResult`: bấm nút `X` trên toast khi `EventDetailDrawer` đang mở → `dismissedCleanly=true`, `drawerStillOpen=true`, `activeElementInsideDrawer=true` → **PASS**.
  - `dismissWithModalResult`: bấm nút `X` trên toast lỗi khi `QuickEventModal` đang mở → `errVisibleOverModal=true`, `dismissedCleanly=true`, `modalStillOpen=true`, `activeElementInsideModal=true` → **PASS**.
  - `staleTimerCheck`: sau 2 toast liên tiếp cách nhau `1700ms`, tại mốc `3300ms` kể từ toast #1 (`1600ms` kể từ toast #2) `toast2StillVisible=true`, rồi tự đóng sạch sau `3500ms` → **PASS**.
- **Edge case phụ chưa xử lý (non-blocking):** Trong [DashboardPage.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/DashboardPage.tsx#L636), `activeToast` phụ thuộc `isRefreshing` và [ToastNotification.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/ToastNotification.tsx#L103-L119) đặt `useEffect` theo toàn bộ object `[toast]`. Nếu người dùng bấm Làm mới trong lúc toast `success` đang hiện, `useEffect` sẽ khởi động lại đồng hồ `3000ms` dù `toast.id` không đổi.
- **Đề xuất bản vá tối thiểu (CHƯA TRIỂN KHAI theo quy định VERIFY):**
  1. Trong [src/state/useDashboardState.ts](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/state/useDashboardState.ts): xóa 6 lệnh `setActionError(null)` vô điều kiện ở các hàm CRUD (`#L306` `createFolder`, `#L358` `updateFolder`, `#L423` `createTask`, `#L495` `updateTask`, `#L593` `createEvent`, `#L707` `updateEvent`). Chỉ xóa `actionError` khi chính thao tác lỗi được thử lại/thành công (`loadSnapshot`/`handleRefresh` `#L173`/`#L205`, `toggleTaskCompletion` `#L763`) hoặc người dùng chủ động đóng (`dismissActionError` `#L736`). Khi đó chính sách ưu tiên `error > warning > info/success` ở `DashboardPage.tsx` sẽ bảo toàn lỗi bền vững đúng như thiết kế.
  2. Trong [src/components/ToastNotification.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/ToastNotification.tsx#L103-L119): lưu `onDismiss` qua ref và chỉ đặt dependency `[toast?.id, toast?.tone]` cho `useEffect` auto-dismiss để tránh reset bộ đếm `3000ms` khi `isRefreshing` thay đổi.

### 3.5. `VR-05` — Kiểm chứng Reduced Motion, StrictMode & Desktop WebKit
- **Reduced Motion Runtime (`PASS` — Edge CDP `Emulation.setEmulatedMedia`):**
  - `window.matchMedia('(prefers-reduced-motion: reduce)').matches === true`.
  - `.pcc-progress-bar`: `getComputedStyle().transitionDuration === "1e-05s"` (`0.01ms`).
  - Mở `EventDetailDrawer`: `dialogCount=1`, `animationName="none"`, `hasEnterClass=false`, `bodyLocked=true`.
  - Đóng `EventDetailDrawer`: `dialogCountImmediate=0`, `bodyPositionImmediate=""`, `focusRestored=true`.
- **`React.StrictMode` Runtime (`PASS` — Harness tạm qua Vite virtual entry, `0` sửa đổi `src/main.tsx`):**
  - `harnessActive=true`, mở/đóng `EventDetailDrawer` + phát Toast + auto-dismiss + nested `FolderDetailDrawer` (`z-40`) → `TaskDetailDrawer` (`z-50`) → đóng lần lượt trả `bodyPosition=""`, `dialogCount=0`, `focusRestored=true`, **`consoleErrors: []`, `pageErrors: []`**.
- **Desktop WebKit:** **`NOT VERIFIED`** — không có binary WebKit trên môi trường Windows cục bộ.

---

## 4. Ma trận Acceptance Criteria đã Hiệu chỉnh (`AC01` – `AC12`)

| AC | Kết quả hiệu chỉnh | Ghi chú thay đổi so với báo cáo trước |
| :--- | :--- | :--- |
| **AC01** | **PASS (Chromium CDP)** | Đã bổ sung bằng chứng `getComputedStyle` (`0.42s`/`0.35s`/`0.32s`/`0.3s`) và chuỗi khung hình `requestAnimationFrame` (`left: 1133 → 673`). *(WebKit iPad thật chờ `AC12`.)* |
| **AC02** | **PASS (Chromium CDP + StrictMode Harness)** | Nâng từ `StrictMode NOT VERIFIED` lên **PASS** nhờ harness tạm `<React.StrictMode>` không sửa `src/main.tsx`. |
| **AC03** | **FAIL (`VR-04`)** | Hạ từ `PASS` xuống **`FAIL`** do phát hiện lỗi runtime: thành công CRUD xóa/ghi đè `actionError` bền vững (`errorWasOverwrittenBySuccess = true`). |
| **AC04** | **PASS (Chromium); Native iPadOS Picker PENDING** | Giữ nguyên (đã đo toàn bộ input `16px`, `0` overflow). |
| **AC05** | **PASS (Chromium CDP — 3/3 Exact Viewports); Desktop WebKit NOT VERIFIED** | Đã thay thế kết quả `744×938` bằng đo thật **`744×1133`** (`exactMatchRequested=true`, `0` overflow View & Edit). |
| **AC06** | **PASS** | Giữ nguyên (`76px`/`73px`/`48px`, `patch_request_count=1`). |
| **AC07** | **PASS** | Giữ nguyên (đủ 4 tổ hợp Date Card). |
| **AC08** | **PASS** | Giữ nguyên (`pcc-mode-fade`, `no_drawer_reslide=true`). |
| **AC09** | **PASS** | Giữ nguyên (KPI highlight, WCAG AA với điều chỉnh tối thiểu `Emerald 700` & `Amber 700` đã báo cáo). |
| **AC10** | **PARTIAL / PRE-DEVICE** | **Reduced Motion Runtime nâng lên `PASS`** (CDP `Emulation.setEmulatedMedia`); các mục phần cứng iPad (keyboard/picker, Chrome iPadOS top gap) vẫn `NOT VERIFIED` chờ `AC12`. |
| **AC11** | **PASS** | Giữ nguyên (`0` thay đổi `package.json`, `bun.lock`, `api/`, `server/`, `supabase/`, `vercel.json`; `git diff --check` exit `0`; `0` trailing whitespace trên 4 tệp mới). |
| **AC12** | **NOT VERIFIED (PENDING)** | Chờ kiểm thử trực tiếp trên iPad mini 7 Safari & Chrome (ngang & dọc) sau khi vá `VR-04` và được phê duyệt Preview. |

---

## 5. Phủ Quyết định, Sai lệch & Hạng mục Chờ thiết bị thật

- **Phủ quyết định:** 76/77 quyết định đạt ở mức pre-device; **1 quyết định bị ảnh hưởng bởi lỗi `VR-04`**: chính sách không bỏ qua lỗi hành động (`NF` arbitration).
- **Sai lệch sắc độ đã báo cáo (`TY-05`):** `Emerald 700` thay `Emerald 600` trên nút `Kết thúc` (`5.48:1` vs `3.77:1`), `Amber 700` thay `Amber 600` trên nhãn ưu tiên `Cao` (`5.02:1` vs `3.19:1`).
- **Hạng mục còn lại chỉ xác minh được trên iPad mini 7 thật (`AC12`):**
  1. Vị trí khung hình đầu tiên & độ mượt 60fps của Drawer trên Safari & Chrome iPadOS (ngang & dọc).
  2. Native iPadOS date/time picker, bàn phím ảo, độ giữ vị trí footer & không tràn ngang trên WebKit iPadOS thật.
  3. Đối chiếu Chrome iPadOS top gap (`VP-03`) với thanh browser chrome thật.
  4. Xoay ngang/dọc vật lý (`VP-08`) giữ nguyên object/mode/draft/auth.

---

## 6. Trạng thái Git & Cleanup

- **Cleanup:** Đã xóa hoàn toàn 2 script harness tạm (`scratch/run-targeted-cdp-verify.mjs`, `scratch/run-strictmode-verify.mjs`; `SCRATCH_REMAINING = 0`), dừng sạch toàn bộ tiến trình Edge/HTTP/Vite tạm, và bảo toàn đủ 4 ảnh chụp bằng chứng tại `browser_evidence/targeted_verify/`.
- **Git status:** Không sửa bất kỳ tệp production nào trong phiên VERIFY (`16` tệp sửa + `2` component mới trong `src/`, `1` spec trong `docs/specs/`, `2` báo cáo trong `docs/reports/`). `git diff --check` exit `0`, `0` trailing whitespace trên toàn bộ tệp mới. Chưa commit, chưa push, chưa deploy.
