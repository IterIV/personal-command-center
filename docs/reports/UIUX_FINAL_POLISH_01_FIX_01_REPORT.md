# Báo cáo Khắc phục & Kiểm chứng — UIUX-FINAL-POLISH-01-FIX-01

- **Dự án:** Personal Command Center — Tổng quan công việc
- **Đặc tả tham chiếu:** [UIUX-FINAL-POLISH-01-FINAL.md](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/docs/specs/UIUX-FINAL-POLISH-01-FINAL.md) (`FINAL v1.0`)
- **Báo cáo blocker tham chiếu:** [UIUX_FINAL_POLISH_01_TARGETED_VERIFICATION_REPORT.md](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/docs/reports/UIUX_FINAL_POLISH_01_TARGETED_VERIFICATION_REPORT.md) (mục 3.4, 4, 6)
- **Baseline Git:** Nhánh `preview/f06-3-business-api`, `HEAD` = `c490ed1` (`c490ed1f857adbc2fef420f5f8b5e7aee89ec7ae`)
- **Ngày hoàn tất:** 2026-12-20
- **Phạm vi:** Bản vá tối thiểu phía Frontend cho `VR-04` / `AC03` và vòng đời timer của `ToastNotification`. Không cài dependency mới, không sửa backend/API/database/auth/`src/main.tsx`, chưa commit/push/deploy.

---

## 1. Kết luận tổng thể (Verdict)

> **VERDICT: `READY FOR PREVIEW AUTHORIZATION`**

- Blocker **`VR-04` / `AC03`** và khiếm khuyết reset timer khi làm mới trên `ToastNotification` đã được khắc phục tối thiểu và kiểm chứng runtime `PASS` trên cả bản build production (`dist/`) lẫn harness `<React.StrictMode>` (Edge Headless CDP, `0` lỗi console/page).
- Các hạng mục đặc thù **Desktop WebKit** và **thiết bị thật iPad mini 7 (Safari & Chrome, ngang/dọc — `AC12`)** chưa thể thực thi trên máy Windows và tiếp tục giữ trạng thái **`NOT VERIFIED`** chờ kiểm thử thực tế sau khi được phê duyệt Preview.

---

## 2. Nguyên nhân gốc (Root Cause Audit)

Kiểm toán toàn bộ 10 điểm gọi `setActionError(null)` trong [useDashboardState.ts](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/state/useDashboardState.ts), nút `Thử lại` trong [DashboardPage.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/DashboardPage.tsx) và timer trong [ToastNotification.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/ToastNotification.tsx):

1. **Xóa lỗi vô điều kiện trên 06 CRUD mutation (`createFolder`, `updateFolder`, `createTask`, `updateTask`, `createEvent`, `updateEvent`):** Gọi `setActionError(null)` trước `setDashboardFeedback(...)`, khiến mọi thao tác CRUD thành công không liên quan lập tức xóa và ghi đè lỗi hành động đang hiển thị.
2. **Xóa lỗi lạc quan trước khi xác nhận thành công và không đối chiếu nguồn lỗi trên `loadSnapshot` & `toggleTaskCompletion`:**
   - `loadSnapshot('refresh')` gọi `setActionError(null)` ngay lúc bắt đầu request (dòng 173 cũ) và xóa vô điều kiện khi thành công (dòng 205 cũ) — xóa nhầm cả lỗi `toggleTaskCompletion(taskId)` không liên quan.
   - `toggleTaskCompletion(taskId)` gọi `setActionError(null)` ngay lúc bắt đầu request (dòng 763 cũ) — vừa xóa sớm trước khi máy chủ xác nhận, vừa xóa nhầm lỗi của công việc khác hoặc lỗi `refresh`.
3. **Ngữ nghĩa nút `Thử lại` chưa khớp nguồn lỗi:** `DashboardPage.tsx` trước đây luôn gắn `onAction: handleDashboardRefresh` và `actionDisabled: isRefreshing` cho mọi `actionError`, nên bấm `Thử lại` trên lỗi toggle công việc không thử lại `toggleTaskCompletion(taskId)` và không tự giải quyết lỗi đó.
4. **Hồi sinh toast cũ & thứ tự ưu tiên đồng thời:** Nếu `dashboardFeedback` vẫn được lưu/giữ khi `actionError` xuất hiện hoặc đang hoạt động, khi người dùng đóng/giải quyết lỗi thì thông báo thành công cũ bị trễ có nguy cơ bật ngược trở lại.
5. **Timer tự đóng bị reset & ref tăng chuỗi trong pha render:**
   - `DashboardPage.tsx` trước đây tăng `toastSeqRef` trực tiếp trong thân render và đưa `isRefreshing` vào dependency của `useMemo` tạo `activeToast`.
   - `ToastNotification.tsx` đặt `useEffect` auto-dismiss theo toàn bộ object `[toast]`, nên mỗi lần `isRefreshing` thay đổi (hoặc render sinh object mới cùng `id`), bộ đếm `3000ms` bị hủy và đếm lại từ đầu.

---

## 3. Chính sách Trọng tài & Bản vá Tối thiểu (03 tệp)

### Chính sách trọng tài thông báo (Notification Arbitration Policy)
- **Thứ tự ưu tiên (1 slot hiển thị — `NF-07`):** `error` (bền vững) > `warning` (`5000ms`) > `info`/`success` (`3000ms`).
- **Bảo toàn lỗi hành động:** Mỗi `actionError` lưu kèm định danh đơn điệu (`error:<seq>`) và nguồn lỗi (`{ kind: 'refresh' }` hoặc `{ kind: 'toggle_task'; taskId }`). Lỗi chỉ bị xóa khi:
  1. Người dùng chủ động đóng (`dismissActionError`), hoặc
  2. Chính thao tác tương ứng xác nhận thành công (`loadSnapshot` giải quyết `kind === 'refresh'`; `toggleTaskCompletion(taskId)` giải quyết `kind === 'toggle_task' && source.taskId === taskId`).
- **Ngăn ghi đè & ngăn hồi sinh toast cũ:** Khi phát sinh lỗi mới (`reportActionError`), xóa `dashboardFeedbackRecord` cũ; khi đang có lỗi hoạt động (`actionErrorRecordRef.current !== null`), `reportDashboardFeedback` không ghi đè lỗi và không xếp hàng thông báo thành công trễ.

### Thay đổi tối thiểu theo tệp
1. [src/state/useDashboardState.ts](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/state/useDashboardState.ts):
   - Định danh `ActionErrorRecord` (`id`, `message`, `source: 'refresh' | { kind: 'toggle_task'; taskId }`) và `DashboardFeedbackRecord` (`id`, `feedback`) bằng `notificationSeqRef` đơn điệu trong callback (không mutate ref trong render).
   - Bổ sung 3 helper thuần vòng đời: `reportActionError`, `resolveActionError`, `reportDashboardFeedback`.
   - Gỡ bỏ toàn bộ 08 điểm `setActionError(null)` sai vị trí (`loadSnapshot` start, `toggleTaskCompletion` start, và 06 CRUD success); thay `loadSnapshot` success bằng `resolveActionError((s) => s.kind === 'refresh')` và bổ sung `resolveActionError((s) => s.kind === 'toggle_task' && s.taskId === taskId)` sau khi `toggleTaskCompletionApi` xác nhận `ok: true`.
   - Xuất `actionErrorId`, `dashboardFeedbackId`, `retryActionError` (gọi đúng `loadSnapshot` hoặc `toggleTaskCompletion(taskId)` theo `source`) và `isRetryingActionError` (khóa nút `Thử lại` đúng theo `isRefreshing` hoặc `togglingTaskIds.has(taskId)`).
2. [src/components/DashboardPage.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/DashboardPage.tsx):
   - Gỡ bỏ `toastSeqRef` / `lastToastSourceRef` mutate trong render; dùng trực tiếp `actionErrorId` và `dashboardFeedbackId` ổn định từ `useDashboardState`.
   - Nối `onAction: retryActionError` và `actionDisabled: isRetryingActionError` cho toast lỗi (tách `isRefreshing` khỏi `activeToast` khi đang hiển thị toast thành công).
3. [src/components/ToastNotification.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/ToastNotification.tsx):
   - Lưu `{ id, onDismiss }` mới nhất qua `latestToastRef` trong `useLayoutEffect`.
   - Khóa `useEffect` auto-dismiss chặt vào `[toastId, toastTone]` và kiểm tra khớp `latest.id === toastId` trước khi gọi `latest.onDismiss()`, loại bỏ hoàn toàn reset timer khi re-render/refresh và loại trừ callback cũ.

---

## 4. Kết quả Kiểm thử Tự động & Build

| Lệnh kiểm thử | Kết quả | Chi tiết thực đo |
| :--- | :---: | :--- |
| `npm run lint` (`tsc --noEmit`) | **PASS** | `exit 0`, `0` lỗi TypeScript |
| `npm run lint:server` | **PASS** | `exit 0`, `0` lỗi TypeScript server |
| `npm run build` (`vite build`) | **PASS** | `exit 0` (`1.18s`); CSS `58.76 kB` (`10.86 kB` gzip), JS `416.99 kB` (`107.68 kB` gzip) |
| `npm run auth:test` | **PASS** | `exit 0` (`ALL_SECURITY_TESTS_PASSED`, burst 8 req: 1 admitted 401 / 7 blocked 429) |
| `npm run business:test` | **PASS** | `exit 0` (`ALL_BUSINESS_API_TESTS_PASSED`, `AC02`–`AC10`, `NO_DELETE` nguyên vẹn) |
| `git diff --check` | **PASS** | `exit 0`, `0` lỗi whitespace |

---

## 5. Bằng chứng Kiểm chứng Runtime (Edge Headless CDP — `dist/` & `<React.StrictMode>`)

Thực thi trực tiếp trên bản build production (`PROD_DIST`) và harness tạm `<React.StrictMode>` qua Vite virtual entry (`STRICT_MODE`, không sửa `src/main.tsx`), viewport `1133×744`, `consoleErrors: []`, `pageErrors: []`:

| Kịch bản kiểm chứng | `PROD_DIST` | `STRICT_MODE` (`strictModeActive=true`) | Số liệu đo thực tế |
| :--- | :---: | :---: | :--- |
| Lỗi bền vững vượt `3300ms` & không làm dịch chuyển layout / không cướp focus | **PASS** | **PASS** | `kpiDeltaY=0`, `focusInToast=false`, `role="alert"`, `stillErrorAfter3400ms=true` |
| Lỗi bền vững sống sót qua CRUD không liên quan (`PATCH /api/events/:id` `200`) | **PASS** | **PASS** | `stillErrorAfterUnrelatedCrud=true` (sự kiện cập nhật `Đã kết thúc`, lỗi giữ nguyên) |
| Lỗi toggle Task A sống sót qua Refresh (`GET /api/dashboard` `200`) & toggle Task B (`200`) | **PASS** | **PASS** | `refreshHappened=true`, `stillErrorAfterUnrelatedRefresh=true`, `stillErrorAfterUnrelatedToggleB=true` |
| `Thử lại` trên lỗi toggle Task A gọi đúng `POST /api/tasks/task-a/toggle`, giữ nguyên & disable khi in-flight, xóa sạch khi `200` | **PASS** | **PASS** | `retryACalledToggleA=true`, `visibleAndDisabledInFlight=true`, `noStaleSuccessResurrected=true` |
| Lỗi Refresh sống sót qua toggle Task B (`200`) và được giải quyết khi bấm `Thử lại` (`GET /api/dashboard` `200`) | **PASS** | **PASS** | `stillErrorAfterToggleB=true`, `retryRefCalledDashboard=true`, `visibleAndDisabledInFlight=true`, `clearedAfterSuccess=true` |
| Đóng tường minh (`X`) hoạt động trong `EventDetailDrawer` và `QuickEventModal`, giữ nguyên focus trap & scroll lock | **PASS** | **PASS** | `drawerOpen=true`, `modalOpen=true`, `bodyLocked=true`; đóng Drawer trả `bodyPosition=""` & `focusOnTrigger=true` |
| Toast thành công tự tắt ~`3000ms` không bị reset timer khi Refresh chạy giữa chừng | **PASS** | **PASS** | Refresh ở `1204ms` / `1215ms`; còn hiện ở `2300ms`; unmount tại **`3180ms`** (`PROD_DIST`) / **`3200ms`** (`STRICT_MODE`) (`3000ms` + `180ms` exit) |
| Toast mới không kế thừa timer cũ (`Toast #1` tại `t=0`, `Toast #2` tại `t=1700ms`) | **PASS** | **PASS** | `Toast #2` vẫn hiện ở mốc `3300ms` tính từ `Toast #1`, tự đóng sau **`3101ms`** / **`3151ms`** kể từ khi kích hoạt `Toast #2` |
| Thao tác đồng thời bảo toàn ưu tiên lỗi (Case A: `PATCH 420ms` + `toggle fail 100ms`; Case B: `success` đang chạy + `toggle fail 300ms`) | **PASS** | **PASS** | Case A: lỗi giữ nguyên sau `PATCH 200`, đóng `X` không hồi sinh toast cũ; Case B: lỗi thay thế success & sống vượt mốc `3300ms` (timer success cũ bị hủy) |
| Nested `FolderDetailDrawer` → `TaskDetailDrawer` giữ scroll lock và trả focus | **PASS** | **PASS** | `dialogCount: 2 → 1 → 0`, `bodyLocked: true → true → ""`, `focusRestoredToFolder=true` |

- **Ảnh chụp bằng chứng runtime lưu giữ:** [fix01_error_survives_crud_1133x744.png](file:///C:/Users/InterDuc/.gemini/antigravity/brain/4d68ad1a-85f7-4c84-8351-50480cd05ae6/browser_evidence/fix01_verify/fix01_error_survives_crud_1133x744.png) (toast lỗi bền vững `z-[70]` nổi phía trên `EventDetailDrawer` đã chuyển sang trạng thái `Đã kết thúc`).

### Cập nhật trạng thái `VR-04` / `AC03`
- **`VR-04` (Toast Arbitration & Timer Lifecycle):** `FAIL` → **`PASS` (Chromium CDP — `PROD_DIST` + `<React.StrictMode>`)**.
- **`AC03`:** `FAIL` → **`PASS` (Chromium CDP — `PROD_DIST` + `<React.StrictMode>`)**.

---

## 6. Rủi ro còn lại & Hạng mục `NOT VERIFIED`

1. **Desktop WebKit (`NOT VERIFIED`):** Không có binary WebKit trên môi trường Windows cục bộ.
2. **Thiết bị thật iPad mini 7 — Safari & Chrome, ngang & dọc (`AC12` — `NOT VERIFIED`):** Chưa thay thế kiểm thử phần cứng bằng giả lập Chromium; chờ kiểm thử trực tiếp sau khi được Project Owner phê duyệt triển khai Vercel Preview.
3. **Hành vi triệt tiêu feedback thành công khi có lỗi đang hoạt động:** Theo chính sách tối giản 1 slot (`NF-07`), nếu người dùng thực hiện thành công CRUD trong lúc đang có `actionError` chưa đóng, dữ liệu vẫn được lưu và UI cập nhật bình thường nhưng toast thành công không xếp hàng bật trễ sau khi đóng lỗi (tránh toast lỗi thời gây nhiễu). Trường hợp tạo mục nằm ngoài bộ lọc hiện tại trong lúc đang còn `actionError` sẽ không hiện nút tắt `Xem công việc`/`Xem sự kiện` cho tới khi thao tác tiếp theo không còn lỗi nền.

---

## 7. Trạng thái Git & Cleanup

- **Cleanup:** Đã xóa script tạm `scratch/run-fix01-cdp-verify.mjs` (`SCRATCH_REMAINING=0`), đã dọn thư mục profile Edge tạm, xác nhận `0` tiến trình `msedge` tạm còn chạy, bảo toàn ảnh chụp bằng chứng tại `browser_evidence/fix01_verify/`.
- **Kiểm tra vùng cấm:** `git diff --name-only -- package.json bun.lock api server supabase vercel.json src/main.tsx` trả về rỗng (`0` thay đổi).
- **Trạng thái Git hiện tại:** Nhánh `preview/f06-3-business-api`, `HEAD` = `c490ed1`, toàn bộ thay đổi ở trạng thái uncommitted (`16` tệp sửa + `2` component mới trong `src/`, `1` đặc tả trong `docs/specs/`, `3` báo cáo trong `docs/reports/`). Không commit, không push, không deploy.
