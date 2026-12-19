# Báo cáo Kiểm chứng Độc lập — MOTION-FINAL-VERIFY

- **Dự án:** Personal Command Center — Tổng quan công việc
- **Nhánh làm việc:** `preview/f06-3-business-api` (working tree trên nền commit `366699f`, chưa commit / chưa push / chưa deploy)
- **Ngày kiểm chứng:** 2026-12-20
- **Phạm vi kiểm chứng:** Triển khai Native Motion Foundation (Baseline) + các điều kiện nghiệm thu UI/UX theo yêu cầu `TASK: MOTION-FINAL-VERIFY`
- **Phương thức thực hiện:** Kiểm chứng độc lập, không sửa mã nguồn ứng dụng, không cài dependency mới, không commit/push/deploy.

---

## 1. Kết luận tổng thể (Verdict)

> **VERDICT: `NOT READY`**

### Lý do xếp loại `NOT READY`
1. **Blocker UI/UX tại `EventDetailDrawer` (Hạng mục kiểm chứng #5 — 4/5 tiêu chí FAIL):**
   - Mã nguồn hiện tại của [EventDetailDrawer.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/EventDetailDrawer.tsx#L855-L1008) **chưa triển khai** bố cục thiết kế lại theo đặc tả nêu trong mục #5:
     - Tên sự kiện và badge trạng thái đang **xếp dọc 2 hàng**, không cùng hàng.
     - Chưa có **Date & Time Card** riêng (`Ngày diễn ra` và `Thời gian` đang là 2 dòng key-value trong danh sách metadata chung).
     - **Bị lặp trạng thái** 2 lần trong View mode (1 badge phía trên tiêu đề + 1 cụm nút chọn trạng thái `Trạng thái sự kiện` ngay phía dưới).
     - **Footer View mode** chỉ có duy nhất 1 nút trung tính `Chỉnh sửa`, **thiếu nút `Kết thúc` và nút `Xóa`**, chưa có phân cấp màu sắc theo trình tự `Kết thúc → Chỉnh sửa → Xóa`.
   - **Xung đột kiến trúc cần Project Owner quyết định:** Theo đặc tả [F06.3-A_BUSINESS_API_DATA_INTEGRATION_SPEC.md](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/docs/specs/F06.3-A_BUSINESS_API_DATA_INTEGRATION_SPEC.md) và test tự động `AC03_NO_DELETE_AND_STRICT_ALLOWLIST`, role database `pcc_app_runtime` và Business API hiện **cố ý không cấp quyền `DELETE` và có `0` endpoint xóa**. Nếu yêu cầu nút `Xóa` ở footer `EventDetailDrawer`, cần quyết định kiến trúc mới (bỏ nút `Xóa`, hoặc phê duyệt phạm vi soft-delete/hard-delete + migration + API mới).
2. **Thiếu tài liệu đặc tả Motion/UI trong kho mã nguồn (`docs/specs/`):**
   - Trong `docs/specs/` hiện chỉ có `F06.2-A` và `F06.3-A`, **không có tệp đặc tả `MOT-01..MOT-15` hay đặc tả UI/UX `EventDetailDrawer`** được lưu trong repo. Bảng đối chiếu `MOT-01..MOT-15` bên dưới được ánh xạ minh bạch từ **Addendum Native Motion Implementation Constraints** và danh sách kiểm chứng #1–#10.
3. **Các hạng mục chưa thể xác minh ở runtime/thiết bị thật (`NOT VERIFIED`):**
   - `prefers-reduced-motion` runtime emulation (`webview_browser` không hỗ trợ `page.emulateMedia()`).
   - `React.StrictMode` runtime double-invocation ([main.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/main.tsx#L1-L5) chưa bọc `<StrictMode>`).
   - **Kiểm thử trên iPadOS vật lý thật** (chưa thực hiện; đợt này chỉ chạy giả lập trên webview browser desktop).

### Ghi nhận phân tách cho phần Native Motion Baseline
- Nếu xét **riêng lớp Native Motion Baseline** (tách khỏi hạng mục thiết kế lại `EventDetailDrawer` #5): toàn bộ cơ chế CSS-first motion, hook `useAnimatedPresence`, bảo toàn scroll lock/focus/stacking, 3 kích thước màn hình (`1133×744`, `744×1133`, `1440×900`), 3 `QuickModal`, và ràng buộc Zero New Dependencies đều **đạt kiểm chứng tĩnh + test tự động + runtime browser emulation (`0` lỗi console, `0` regression)**.

---

## 2. Phân loại lớp kiểm chứng đã thực thi

| Lớp kiểm chứng | Trạng thái thực thi | Phạm vi thực tế đã chạy | Giới hạn minh bạch |
| :--- | :--- | :--- | :--- |
| **Static Review (Đọc mã & git diff)** | Đã thực thi | 9 tệp thay đổi trong `src/`, `src/main.tsx`, `package.json`, `bun.lock`, `server/`, `supabase/`, `docs/specs/` | Không thay thế hành vi trình duyệt thực tế |
| **Automated Test & Build** | Đã thực thi | `npm run lint`, `npm run lint:server`, `npm run build`, `npm run auth:test`, `npm run business:test`, quét regex pattern cấm | Không có unit test riêng cho DOM animation |
| **Browser Runtime Test (Emulation)** | Đã thực thi | Bản build `dist/` phục vụ cục bộ tại `http://127.0.0.1:4179` (mock API dữ liệu dài), kiểm tra trên 3 viewport `1133×744`, `744×1133`, `1440×900` qua `webview_browser` (host-verified) | `webview_browser` không hỗ trợ `page.evaluate()` (`getComputedStyle`/`scrollWidth`) và `page.emulateMedia()` (`prefers-reduced-motion`); đo kích thước/tràn khung bằng `boundingBox()`, inline `style`/`class` và scroll delta |
| **Physical iPadOS Test (Thiết bị thật)** | **CHƯA THỰC THI** | Không có phiên test trên iPadOS Safari vật lý | **Không tuyên bố PASS** cho cảm giác mượt 60fps, rubber-band scroll lock hay safe-area trên iPadOS thật |

---

## 3. Bảng đối chiếu Acceptance Criteria (`MOT-01` – `MOT-15` & UI/UX)

> **Lưu ý về mã `MOT-01`..`MOT-15`:** Kho mã nguồn hiện không lưu tệp spec đánh số `MOT-01`..`MOT-15` trong `docs/specs/`. Các mã dưới đây được đối chiếu theo đúng nhóm yêu cầu trong **Addendum Native Motion Implementation Constraints** và 10 hạng mục của `MOTION-FINAL-VERIFY`.

### 3.1. Nhóm Motion Foundation & Lifecycle (`MOT-01` – `MOT-15`)

| Mã AC | Nội dung tiêu chí | Kết quả | Lớp xác minh | Bằng chứng trực tiếp |
| :--- | :--- | :--- | :--- | :--- |
| **MOT-01** | Motion Foundation CSS-first bằng Tailwind v4, CSS variables, keyframes chỉ dùng `transform`/`opacity` | **PASS** | Static Review + Build | [index.css](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/index.css#L7-L161): định nghĩa 10 token `--pcc-motion-*`, 6 keyframes chỉ tác động `transform`/`opacity`; `vite build` tạo CSS `51.33 kB` (`9.62 kB` gzip). |
| **MOT-02** | Baseline Drawer slide-in `250ms`, slide-out `200ms`, backdrop fade `200ms`, giữ backdrop phẳng `bg-slate-900/35` (không `backdrop-blur`) | **PASS** | Static Review + Browser Runtime | [index.css](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/index.css#L9-L11), `#L108-L124`; quét toàn `src/`: `0` kết quả `backdrop-blur`; Runtime Check 1 xác nhận `backdropBlurClassPresent: false`, xuất hiện `pcc-drawer-enter`, `pcc-backdrop-enter`, `pcc-drawer-exit`. |
| **MOT-03** | Button press feedback `scale(0.97)` `120ms` & Status transition `180ms` | **PASS** | Static Review + Build | [index.css](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/index.css#L14-L15), `#L136-L160`: `.pcc-press` (`120ms`, `scale(0.97)`), `.pcc-status-btn` (`180ms` + `120ms` press), `.pcc-status-badge` (`180ms`). |
| **MOT-04** | Confirmation Dialog: fade + scale, `180ms` enter / `150ms` exit | **PASS** | Static Review + Browser Runtime | [index.css](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/index.css#L12-L13), `#L85-L105`, `#L126-L134`; Runtime Check 4 (`EventDetailDrawer`) & Check 5 (`QuickTaskModal`) ghi nhận `pcc-dialog-enter` → settled `""` → `pcc-dialog-exit` → unmount sau `300ms`. |
| **MOT-05** | Hook dùng chung quản lý 4 trạng thái `UNMOUNTED`/`ENTERING`/`OPEN`/`EXITING`, thuần UI lifecycle (không business logic/API) | **PASS** | Static Review + Browser Runtime | [useAnimatedPresence.ts](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/utils/useAnimatedPresence.ts#L4-L155): chỉ dùng React primitives + `matchMedia` + `setTimeout`, không import API/domain types. |
| **MOT-06** | Không unmount trước khi Exit Animation xong; lọc `animationend` đúng target + fallback timer an toàn | **PASS** | Static Review + Browser Runtime | [useAnimatedPresence.ts](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/utils/useAnimatedPresence.ts#L19), `#L107-L148`: `FALLBACK_BUFFER_MS = 80`, `event.target !== event.currentTarget`. Runtime Check 1: ngay khi bấm đóng, drawer vẫn mount với class `pcc-drawer-exit`, chỉ unmount (`dialogCount: 0`) sau khi kết thúc (`<=350ms`). *(Nợ kỹ thuật nhỏ: chưa lọc `event.animationName`.)* |
| **MOT-07** | Xử lý rapid open/close, animation interruption và stale callback | **PASS** | Static Review + Browser Runtime | [useAnimatedPresence.ts](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/utils/useAnimatedPresence.ts#L55-L86), `#L112-L122`: `tokenRef` tăng đơn điệu chặn timer cũ, `lastNotifiedExitTokenRef` đảm bảo `onExited` chỉ gọi 1 lần. Runtime Check 2: nhấn `Escape` trong lúc đang mở Task 1 (`pcc-drawer-exit`) rồi bấm ngay Task 2 → mở sạch Task 2 (`dialogCount: 1`, `stuckExitClass: false`), đóng cuối trả `bodyStyle: ""`. |
| **MOT-08** | An toàn cleanup timer/callback dưới React StrictMode | **PASS (Static) / NOT VERIFIED (Runtime)** | Static Review | [useAnimatedPresence.ts](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/utils/useAnimatedPresence.ts#L125-L127): `clearTimeout(timerId)` đầy đủ khi effect cleanup; `stateRef` & `tokenRef` không rò rỉ. Tuy nhiên [main.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/main.tsx#L1-L5) không bọc `<React.StrictMode>` nên chưa kiểm chứng runtime double-mount. |
| **MOT-09** | Hỗ trợ `prefers-reduced-motion` (CSS + lifecycle khi animation bị vô hiệu) | **PASS (Static) / NOT VERIFIED (Runtime)** | Static Review | [index.css](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/index.css#L163-L194) đặt toàn bộ `--pcc-motion-*: 0ms`, `animation: none !important`, `transform: none !important`. [useAnimatedPresence.ts](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/utils/useAnimatedPresence.ts#L21-L29), `#L46`, `#L72`, `#L79-L81`, `#L95-L105` bỏ qua `ENTERING`/`EXITING` và gọi `notifyExitedOnce`. Runtime `NOT VERIFIED` do `webview_browser` không hỗ trợ `emulateMedia`. *(Lưu ý: progress bar `duration-[180ms]` không kế thừa token reduced-motion.)* |
| **MOT-10** | Duy trì Focus Trap, Focus Restoration và Body Scroll Lock xuyên suốt Exit Animation | **PASS** | Static Review + Browser Runtime | [DashboardPage.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/DashboardPage.tsx) giữ `isAnyOverlayOpen` theo `*.isMounted` và chỉ trả focus trong `onExited`. Runtime Check 1 trên cả 3 viewport xác nhận: ngay lúc `pcc-drawer-exit`, `bodyStyle` vẫn khóa `position: fixed; overflow: hidden; touch-action: none;`; sau `350ms` mới giải phóng `bodyStyle: ""` và focus trả đúng về nút trigger (`button "Xem chi tiết công việc: ..."`). |
| **MOT-11** | Nested Drawer/Dialog, `FolderDetailDrawer` suspended state, Z-index & modal stacking | **PASS** | Static Review + Browser Runtime | Runtime Check 3: mở `FolderDetailDrawer` (`z-40`, `bodyPosition: fixed`) → bấm Task mở `TaskDetailDrawer` (`z-50`, `dialogCount: 2`, cả 2 backdrop xếp đúng `z-40` dưới / `z-50` trên) → đóng Task sau `350ms` giữ nguyên Folder `z-40` (`folderCloseDisabled: false`, `bodyPosition: fixed`) → đóng Folder sau `350ms` trả `dialogCount: 0`, `bodyStyle: ""`. QuickModal xếp lớp `z-[60]` (Check 5). |
| **MOT-12** | Unsaved changes protection & phạm vi mở rộng tại 03 `QuickModal` không gây regression | **PASS** | Static Review + Browser Runtime | Runtime Check 4 (`EventDetailDrawer`) & Check 5 (`QuickTaskModal`): click backdrop khi rỗng đóng ngay không hiện dialog; khi có dữ liệu hiện `alertdialog` với `pcc-dialog-enter`; bấm `Tiếp tục` chạy `pcc-dialog-exit`, bảo toàn nội dung và trả focus về input; bấm `Bỏ thay đổi` đóng sạch và giải phóng scroll lock. Static audit 3 tệp `QuickTaskModal.tsx`, `QuickEventModal.tsx`, `QuickFolderModal.tsx` dùng chung cùng mẫu. |
| **MOT-13** | Kiến trúc Header Fixed / Content Scrollable / Footer Fixed, không horizontal overflow, không layout shift, vùng chạm `>= 44×44px` trên `1133×744`, `744×1133`, `1440×900` | **PASS** | Static Review + Browser Runtime | Runtime Check 1 trên cả 3 viewport với nội dung dài (`contentSpanHeight: 2195.75px`): cuộn mượt (`deltaY`: `971px` / `776px` / `893px`), Header (`y=0, h=73`, `unchangedAfterScroll: true`), Footer (`h=69`, `bottom === viewportHeight`, `unchangedAfterScroll: true`), `horizontalOverflow: false` ở cả trang lẫn drawer. Vùng chạm: nút đóng `44×44`, 3 nút trạng thái `119.3×44`, nút `Chỉnh sửa` `116.9×44`. |
| **MOT-14** | Zero New Dependencies; không sửa `package.json`, lockfile, `server/`, `supabase/`; không dùng `transition-all` trong phạm vi mới | **PASS** | Static Review + Automated Test | `git status -s` xác nhận chỉ 9 tệp dưới `src/` thay đổi; `package.json`, `bun.lock`, `server/`, `supabase/` nguyên vẹn (`0` diff). `lint=0`, `lint:server=0`, `build=0`, `auth:test=0`, `business:test=0`. `0` hit `transition-all` trong 9 tệp thay đổi (`4` hit có sẵn trước đó ở `FolderProgressItem.tsx` và `PinGateScreen.tsx`). |
| **MOT-15** | Nghiệm thu trải nghiệm Motion & Scroll Lock trên thiết bị **iPadOS vật lý** | **NOT VERIFIED** | Physical iPadOS | Chưa thực hiện trên iPadOS thực tế; chỉ mới kiểm chứng qua browser emulation desktop. Không tuyên bố PASS. |

### 3.2. Nhóm UI/UX `EventDetailDrawer` (Hạng mục kiểm chứng #5)

| Mã AC | Nội dung tiêu chí (Hạng mục #5) | Kết quả | Lớp xác minh | Bằng chứng trực tiếp |
| :--- | :--- | :--- | :--- | :--- |
| **UI-EVT-01** | Tên sự kiện và badge trạng thái nằm **cùng hàng** | **FAIL** | Static Review + Browser Runtime | [EventDetailDrawer.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/EventDetailDrawer.tsx#L855-L871): badge nằm trong `<div className="flex ...">` riêng phía trên `<h3>`. Runtime Check 4 đo thực tế: badge `y=89, h=28`, tiêu đề `<h3>` `y=127, h=24.75` (xếp dọc 2 hàng). |
| **UI-EVT-02** | Có **Date & Time Card** riêng biệt | **FAIL** | Static Review + Browser Runtime | [EventDetailDrawer.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/EventDetailDrawer.tsx#L916-L941): `Ngày diễn ra` và `Thời gian` là 2 dòng key-value phẳng nằm chung danh sách metadata `border-t`. Runtime Check 4 xác nhận `separateDateTimeCard: false`. |
| **UI-EVT-03** | **Không lặp trạng thái** | **FAIL** | Static Review + Browser Runtime | [EventDetailDrawer.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/EventDetailDrawer.tsx#L857-L914): trạng thái hiển thị 2 lần — một ở badge trên tiêu đề (`#L857-L861`) và một trong khối `Trạng thái sự kiện` gồm 2 nút `Đã lên lịch` / `Kết thúc` (`#L873-L914`). Runtime Check 4 xác nhận `statusDuplicated: true`. |
| **UI-EVT-04** | Footer theo thứ tự **`Kết thúc → Chỉnh sửa → Xóa`**, đúng màu sắc & phân cấp nút | **FAIL** | Static Review + Browser Runtime | [EventDetailDrawer.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/EventDetailDrawer.tsx#L998-L1008): Footer View mode chỉ có 1 nút trung tính `Chỉnh sửa` (`116.875×44px`). `footerHasKetThuc: false`, `footerHasXoa: false`. *(Ghi nhận xung đột kiến trúc `NO_DELETE` của `F06.3-A`.)* |
| **UI-EVT-05** | Không regression nghiệp vụ hiện có của sự kiện (`F06.4`) | **PASS** | Static Review + Automated + Browser Runtime | Giữ nguyên vòng đời 2 trạng thái (`scheduled`/`completed`), khóa chỉnh sửa thời gian khi đã kết thúc, liên kết `folder_id`, chỉnh sửa & bảo vệ unsaved changes; `npm run business:test` (`AC07_EVENTS_CONTRACT_AND_DATE_MAPPING`) PASS. |

---

## 4. Bằng chứng trực tiếp

### 4.1. Kết quả kiểm thử tự động & build (chạy độc lập trong phiên kiểm chứng)
- `npm run lint` (`tsc --noEmit`): **exit 0**
- `npm run lint:server` (`tsc -p tsconfig.server.json --noEmit`): **exit 0**
- `npm run build` (`vite build`, Vite 8.4.4): **exit 0** (`dist/index.html` `1.34 kB`, `dist/assets/index-Cx6HTPG2.css` `51.33 kB` / gzip `9.62 kB`, `dist/assets/index-BZgxiOro.js` `409.10 kB` / gzip `105.05 kB`)
- `npm run auth:test`: **exit 0** (`ALL_SECURITY_TESTS_PASSED`, KDF avg `407ms`, concurrency burst `1` admitted / `7` blocked `429`)
- `npm run business:test`: **exit 0** (`ALL_BUSINESS_API_TESTS_PASSED` — 9/9 suite `AC02`–`AC10`)

### 4.2. Bằng chứng phạm vi Git & Zero New Dependencies
```text
 M src/components/DashboardPage.tsx
 M src/components/EventDetailDrawer.tsx
 M src/components/FolderDetailDrawer.tsx
 M src/components/QuickEventModal.tsx
 M src/components/QuickFolderModal.tsx
 M src/components/QuickTaskModal.tsx
 M src/components/TaskDetailDrawer.tsx
 M src/index.css
?? src/utils/useAnimatedPresence.ts
```
- `package.json`, `bun.lock`, `server/`, `supabase/`: **0 thay đổi**.

### 4.3. Bằng chứng Browser Runtime Emulation (Host-verified `http://127.0.0.1:4179`)
- Host xác nhận (`BROWSER_HOST_FACTS`): `visited_origins: http://127.0.0.1:4179`, `blocked_origins: none`, ảnh chụp bước cuối lưu tại [final_step_26.png](file:///C:/Users/InterDuc/.gemini/antigravity/brain/4d68ad1a-85f7-4c84-8351-50480cd05ae6/browser_evidence/f18af05c-4287-4ef5-a4eb-ffcd507d31a6/final_step_26.png).
- Console/Page errors trên HUD: **`0` lỗi** xuyên suốt tất cả các bước kiểm thử.
- Tổng hợp số đo 3 kích thước màn hình (Task Detail Drawer nội dung dài `2195.75px`):

| Viewport | Page H-Overflow | Drawer Box (`w×h`) | Header (`y, h`, cố định khi cuộn) | Scroll Delta Y | Footer (`y, h, bottom`, cố định khi cuộn) | Drawer H-Overflow | Min Touch Target | Exit → Unmount & Focus Restore |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1133 × 744** | `false` (`1118 <= 1133`) | `460 × 744` | `y=0, h=73` (`true`) | `971px` | `y=675, h=69, b=744` (`true`) | `false` (`1098 <= 1133`) | `44 × 44px` | `pcc-drawer-exit` giữ scroll lock → `0` dialog sau `350ms`, trả focus đúng trigger |
| **744 × 1133** | `false` (`729 <= 744`) | `460 × 1133` | `y=0, h=73` (`true`) | `776px` | `y=1064, h=69, b=1133` (`true`) | `false` (`709 <= 744`) | `44 × 44px` | `pcc-drawer-exit` giữ scroll lock → `0` dialog sau `350ms`, trả focus đúng trigger |
| **1440 × 900** | `false` (`1440 <= 1440`) | `460 × 900` | `y=0, h=73` (`true`) | `893px` | `y=831, h=69, b=900` (`true`) | `false` (`1405 <= 1440`) | `44 × 44px` | `pcc-drawer-exit` giữ scroll lock → `0` dialog sau `350ms`, trả focus đúng trigger |

---

## 5. Sai lệch đặc tả (Spec Deviations)

1. **Progress Bar duration `180ms` so với đề xuất `350ms` (Hạng mục #7 — không tự sửa):**
   - [FolderDetailDrawer.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/FolderDetailDrawer.tsx#L693) (thanh tiến độ chính) và [FolderDetailDrawer.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/FolderDetailDrawer.tsx#L852) (thanh tiến độ hồ sơ con) đang dùng `transition-[width,background-color] duration-[180ms]`, ngắn hơn mức đề xuất `350ms`.
   - Không phát sinh lỗi runtime nên giữ nguyên theo yêu cầu mục #7; đồng thời ghi nhận 2 thanh này hardcode `duration-[180ms]` thay vì dùng CSS variable `--pcc-motion-*` nên chưa tự tắt thời lượng dưới `@media (prefers-reduced-motion: reduce)`.
2. **Bố cục `EventDetailDrawer` chưa khớp đặc tả UI/UX mục #5:**
   - Đã liệt kê chi tiết tại bảng **3.2** (`UI-EVT-01` đến `UI-EVT-04`).
3. **Thiếu tài liệu đặc tả Motion/UI trong `docs/specs/`:**
   - Không có bản đặc tả chính thức lưu trong repo cho `MOT-01..MOT-15` và thiết kế mới của `EventDetailDrawer`.

---

## 6. Regression

- **Regression phát hiện trong lớp Motion Baseline & 3 `QuickModal`:** **Không phát hiện (`0` regression)** qua kiểm tra tĩnh, bộ test tự động (`auth:test`, `business:test`) và browser runtime checks (Check 1–5, Check 7).
- **Regression nghiệp vụ `F06.4`:** **Không phát hiện.**

---

## 7. Blocker

| ID | Mức độ | Mô tả Blocker | Hướng xử lý đề xuất cho Project Owner |
| :--- | :--- | :--- | :--- |
| **BLK-01** | **High** | `EventDetailDrawer` **FAIL 4/5 tiêu chí UI/UX** của mục #5 (badge & tiêu đề không cùng hàng, thiếu Date & Time Card, lặp trạng thái, footer thiếu `Kết thúc` và `Xóa`). | Xác nhận: (A) Triển khai bổ sung UI/UX `EventDetailDrawer` trước khi nghiệm thu tổng thể, hoặc (B) Nghiệm thu tách riêng Motion Baseline trước và đưa UI/UX `EventDetailDrawer` sang task kế tiếp. |
| **BLK-02** | **High (Architecture)** | Yêu cầu nút **`Xóa`** ở footer `EventDetailDrawer` mâu thuẫn với ràng buộc `NO_DELETE` của `F06.3-A` (`pcc_app_runtime` không có quyền `DELETE`, Business API không có endpoint xóa). | Project Owner quyết định rõ: bỏ nút `Xóa` khỏi footer (chỉ còn `Kết thúc → Chỉnh sửa`), hay phê duyệt phạm vi kiến trúc mới cho thao tác xóa (soft-delete/hard-delete + DB migration + API + test bảo mật). |
| **BLK-03** | **Medium (Gate)** | Chưa thực thi kiểm chứng trên **iPadOS Safari vật lý** (`MOT-15`: `NOT VERIFIED`). | Sau khi chốt `BLK-01`/`BLK-02` và deploy Preview, tiến hành test thiết bị thật trước khi cho phép chuyển trạng thái sẵn sàng Production. |

---

## 8. Technical Debt (Không chặn nghiệm thu)

1. **`useAnimatedPresence.ts` chưa lọc `event.animationName`:** [useAnimatedPresence.ts](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/utils/useAnimatedPresence.ts#L130-L148) đã lọc `event.target === event.currentTarget` (chặn event nổi bọt từ phần tử con), nhưng nếu sau này panel có thêm keyframe song song khác trên cùng node thì nên lọc thêm `event.animationName`.
2. **Guard backdrop ngoài tại 03 `QuickModal`:** [QuickTaskModal.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/QuickTaskModal.tsx#L280) (và tương tự ở `QuickEventModal.tsx`, `QuickFolderModal.tsx`) kiểm tra `!showUnsavedConfirm` thay vì `!confirmPresence.isMounted`; trong cửa sổ `150ms` khi dialog xác nhận đang exit, click vào backdrop ngoài có thể kích hoạt lại `requestClose()`.
3. **Hardcode `duration-[180ms]` trên progress bar:** [FolderDetailDrawer.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/FolderDetailDrawer.tsx#L693) và `#L852` chưa gắn biến `--pcc-motion-*` cho `prefers-reduced-motion`.
4. **Cập nhật cache ref trong thân render tại `DashboardPage.tsx`:** `lastTaskRef` / `lastEventRef` / `lastFolderProgressRef` được gán trực tiếp trong render để giữ dữ liệu hiển thị lúc exit (hiện idempotent, không lỗi, nhưng không tuân thủ tuyệt đối khuyến nghị React 19 concurrent purity).
5. **Pre-existing `transition-all` ngoài phạm vi Motion:** Tồn tại sẵn 4 vị trí cũ ở [FolderProgressItem.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/FolderProgressItem.tsx#L78) và [PinGateScreen.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/components/PinGateScreen.tsx#L430) (`#L513`, `#L536`) — không thuộc diff Motion hiện tại.
6. **`<React.StrictMode>` chưa được bật trong [main.tsx](file:///C:/Users/InterDuc/antigravity/Personal-Command-Center-%E2%80%94-T%E1%BB%95ng-quan-c%C3%B4ng-vi%E1%BB%87c/src/main.tsx#L5):** Nên cân nhắc bật ở môi trường dev trong một tác vụ riêng để tự động phát hiện lỗi side-effect lifecycle khi phát triển.

---

## 9. Cleanup & Bảo toàn bằng chứng

- **Đã tắt tiến trình nền tạm thời:** Đã dừng hoàn toàn server kiểm chứng cục bộ `http://127.0.0.1:4179` (`task-439`).
- **Đã xóa tệp tạm trong scratch:** Đã xóa `verify-motion-server.ts`, `verify-motion-server.mjs`, `smoke-preview.mjs` (thư mục `scratch/` trống).
- **Trạng thái workspace sạch:** Không có tệp tạm hoặc artifact phát sinh ngoài báo cáo này (`docs/reports/MOTION_FINAL_VERIFICATION_REPORT.md`) và 9 tệp nguồn Motion sẵn có.
- **Bằng chứng được bảo toàn:**
  - Ảnh chụp màn hình host-verified của phiên browser runtime tại [final_step_26.png](file:///C:/Users/InterDuc/.gemini/antigravity/brain/4d68ad1a-85f7-4c84-8351-50480cd05ae6/browser_evidence/f18af05c-4287-4ef5-a4eb-ffcd507d31a6/final_step_26.png).
  - Log đầy đủ của `lint`, `lint:server`, `build`, `auth:test`, `business:test` và phiên browser runtime trong hệ thống log cuộc hội thoại.
- **Git & Deploy:** Không commit, không push, không deploy. Dừng chờ Project Owner nghiệm thu và chốt phương án xử lý `BLK-01` / `BLK-02`.
