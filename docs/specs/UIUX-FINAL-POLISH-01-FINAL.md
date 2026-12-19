# UIUX-FINAL-POLISH-01 — FINAL v1.0

Status: DESIGN FREEZE / IMPLEMENTATION AUTHORIZED; acceptance pending. Owner approved 77 decisions. Reference baseline c490ed1 (full SHA c490ed1f857adbc2fef420f5f8b5e7aee89ec7ae), branch preview/f06-3-business-api. Verify actual HEAD and working tree before changes. No commit, push, deployment or migration authorized.

## 1. Scope and constraints
Personal Command Center, React 19, Tailwind v4, Vite 8, TypeScript, Lucide React, Plus Jakarta Sans; native CSS motion and existing React state. iPad-first. Preserve existing business rules, API, DB, RLS, auth, session, NO_DELETE, dashboard 62/38 layout, KPI formulas/order, timezone Asia/Ho_Chi_Minh, two-level hồ sơ. No new dependencies, blur, bounce, spring, custom date picker, broad refactor or unrelated cleanup. Existing error handling, focus trap/restoration, scroll lock, unsaved confirmation, mutation guards and overlay stacking must survive. Use existing tokens and components where possible. Inspect actual source and governing specs; stop on material conflict rather than silently changing approved rules.

## 2. Approved decision register (77)
### MD — Motion and backdrop (8)
- MD-01 Drawer enter 420ms; easing cubic-bezier(.22,1,.36,1).
- MD-02 Drawer exit 350ms.
- MD-03 Backdrop enter 320ms, exit 300ms; retain flat slate-900/35.
- MD-04 Exit easing cubic-bezier(.4,0,.2,1).
- MD-05 Fix wrong initial drawer position independently of duration.
- MD-06 Apply to TaskDetailDrawer, EventDetailDrawer, FolderDetailDrawer.
- MD-07 Retain dialog 180/150ms, press scale .97/120ms, color 150ms, status 180ms, progress 350ms; additional explicitly approved NF/DT/HD effects below.
- MD-08 Zero new dependencies.
Implementation: right anchored from first painted frame; translateX(100%) to 0 and reverse, no intermediate centered frame; panel opacity unchanged. Synchronize CSS tokens, useAnimatedPresence, event filtering, fallback, unmount, focus and scroll lock; rapid interruption must continue without jump or stale callback. Preserve nested/suspended overlay behavior and reduced motion. Diagnose actual root cause with evidence.

### NF — Notification (8)
- NF-01 Replace inline success banner with floating toast; no dashboard layout shift.
- NF-02 Top center, 16px plus applicable safe area.
- NF-03 White background, semantic icon, subtle border/shadow; width content-based max 420px, radius 12–16px, padding 12–16px, icon 20–24px.
- NF-04 Success/info 3s, warning 5s, error persistent until dismissed or resolved.
- NF-05 Enter 240ms fade + down 12px; exit 180ms fade + up 8px.
- NF-06 Shared global toast layer; reuse existing state where feasible; no dependency.
- NF-07 At most one visible toast.
- NF-08 No layout shift, focus stealing or obstruction of workflow.
Preserve field/form errors; no duplicate announcements, no success before confirmed mutation. Layer above relevant backdrop; respect modal accessibility/focus boundaries, aria-live, reduced motion, 44px dismiss target. Timer cleanup and rapid replacement must be safe. Arbitration of simultaneous notifications is not explicitly approved: propose a minimal policy and report it; never silently discard actionable errors. If policy requires a business decision, stop and ask.

### DT — Date/time input (10)
- DT-01 iPadOS-style grouped card: Slate 50/200, radius 12px, horizontal padding 16px, rows min 52px, targets min 44px, icon 18–20px, labels 14px medium, values 14–16px (actual form input 16px per TY-03).
- DT-02 All-day toggle first, then date, start, end, duration.
- DT-03 Hide time fields and duration in all-day mode; hidden controls not focusable or exposed as active fields.
- DT-04 Derived duration only; no persisted field.
- DT-05 Retain native date/time pickers, DD/MM/YYYY and HH:mm display, minute precision, existing timezone. Native picker UI locale is OS-controlled; verify rather than promise forced format.
- DT-06 Toggle 180ms, expand/collapse 220ms, reduced motion; header/footer stable.
- DT-07 Apply to EventDetailDrawer Edit and QuickEventModal.
- DT-08 Diagnose and fix root cause of WebKit horizontal overflow, not merely overflow-x:hidden.
- DT-09 Preserve validation, draft, all-day semantics and ended-event time lock; restore draft times only consistent with existing logic.
- DT-10 Survey other task/folder date inputs; fix confirmed equivalent overflow only, no redesign.

### FT — Unified footer (10)
- FT-01 Fixed-in-layout footer for three DetailDrawers and three QuickModals.
- FT-02 Equal widths for two-action layouts.
- FT-03 Buttons 48px, gap 8px, base footer 72px plus applicable safe area; horizontal padding 16px, vertical 12px, radius 10–12px, icon 18px.
- FT-04 View: existing status action left, edit right.
- FT-05 Edit/create: Hủy left, Lưu thay đổi/Tạo mới right.
- FT-06 Existing ended-event reverse action label Mở lại, not Đã lên lịch.
- FT-07 Blue 600 primary; Emerald 600 completion; blue outline reopen; neutral outline cancel/edit; red destructive reserved only, no delete.
- FT-08 Stable geometry during disabled/loading; retain mutation and dirty-state rules.
- FT-09 Press .97/120ms and color 150ms unchanged.
- FT-10 No new/removed business actions, no delete, no broad refactor. Single-action and other existing layouts preserve action count.
Use consistent white or Slate 50 footer token and Slate 200 top border. Content scrolls independently; no duplicate action buttons.

### DC — Date/time view card (8)
- DC-01 Calendar Tile left, Schedule Information right; Slate 50 background, Slate 200 border, radius 12px, padding 16px, gap 16px, tile 80–84px, nominal card height 112–120px (allow content growth).
- DC-02 Day 32px bold, time 24px semibold; month 11px, weekday 12px, full date 14px, duration 13px.
- DC-03 Blue 600 tile header, Blue 50 body.
- DC-04 Derived duration; omit duration for all-day.
- DC-05 Tile color stable for ended events; retain status badge.
- DC-06 Retain Đã khóa thời gian when applicable.
- DC-07 No separate card animation.
- DC-08 EventDetailDrawer View only.
Keep title/status same row with wrapping, then card, location, related folder, notes, created date. No clipping of long titles or time ranges; tabular numbers.

### HD — Header and UX writing (10)
- HD-01 Standardize headers of three DetailDrawers and three QuickModals.
- HD-02 Stable eyebrow SỰ KIỆN/CÔNG VIỆC/HỒ SƠ.
- HD-03 Main title Chi tiết/Chỉnh sửa/Tạo + object name.
- HD-04 Base header 76px, title 20px semibold, eyebrow 11px semibold uppercase, gap 4px, horizontal padding 16px.
- HD-05 Close target 44x44px, icon 20px, stable position.
- HD-06 Header/footer fixed in flex layout; content flex:1, min-height:0, overflow-y:auto.
- HD-07 View/Edit fade 180ms, no drawer re-slide; prioritize immediate focus/interaction if effect conflicts.
- HD-08 Distinguish state from action; labels Đã lên lịch, Đã kết thúc, Kết thúc, Mở lại, Hoàn thành, Chỉnh sửa, Lưu thay đổi, Tạo mới, Đang lưu..., Đang tạo..., Hủy, Chưa cập nhật, Chưa có ghi chú. Preserve Hồ sơ lớn/Hồ sơ con, no Dự án.
- HD-09 Preserve focus management, unsaved confirmation, business rules.
- HD-10 No additional actions or libraries.
White header, Slate 200 bottom border, applicable safe area; no separate fixed positioning if flex layout works.

### TY — Typography and visual hierarchy (11)
- TY-01 Plus Jakarta Sans retained, no font addition.
- TY-02 Scale (px/weight/line-height): KPI 32/700/1.2; object title 24/600/1.3; schedule time 24/600/1.2; header 20/600/1.4; section 16/600/1.5; input 16/400–500/1.5; action 15/600/1.4; body 14/400–500/1.5; label 14/500/1.4; metadata 13/400/1.5; badge 12/500–600/1.4; eyebrow 11/600/1.4. Explicit component-specific exceptions (e.g. calendar day 32px) retained.
- TY-03 Form input 16px.
- TY-04 Text hierarchy Slate 900/700/600/500; avoid Slate 400 or lighter for essential text.
- TY-05 WCAG AA contrast: normal text >=4.5:1; qualifying large text >=3:1; necessary non-text control indicators >=3:1. Measure actual combinations; adjust shades minimally if needed, report deviations from nominal palette.
- TY-06 Highlight Cần hoàn thành hôm nay (light blue) and Quá hạn (light red) when count >0; neutral background at zero.
- TY-07 Preserve dashboard layout, KPI order and formulas.
- TY-08 Improve task title, deadline, metadata and priority readability; preserve density, no mandatory extra lines.
- TY-09 Spacing scale 4/8/12/16/24/32px; targeted changes only.
- TY-10 tabular-nums for relevant numeric data.
- TY-11 No broad redesign, business or dependency changes.

### VP — Viewport and compatibility (12)
- VP-01 Reference CSS viewports 1133x744, 744x1133, 1440x900.
- VP-02 No fixed application dimensions tied to device resolution.
- VP-03 Investigate Chrome top gap before fixing; distinguish browser UI from app viewport.
- VP-04 Retain existing dvh/safe area unless defect confirmed.
- VP-05 Fix initial drawer frame at root cause.
- VP-06 No unintended horizontal overflow on Dashboard, drawers, modals.
- VP-07 Focused input reachable with keyboard/native picker; footer reachable, draft retained; use VisualViewport JS only if evidence requires.
- VP-08 Preserve object, mode, draft, auth and reasonable scroll position on rotation; no forced reload/close.
- VP-09 Preserve zoom and browser accessibility.
- VP-10 Physical iPad mini 7 Safari and Chrome, both orientations.
- VP-11 Reduced motion, rapid interruption, lifecycle regression.
- VP-12 No final acceptance before physical device review.
Measure innerHeight, documentElement.clientHeight, visualViewport dimensions/offsets, actual bounding rects, dvh and safe-area behavior where relevant. Do not infer browser chrome defect from desktop emulation.

## 3. Execution and verification gates
A. Preflight: read AGENTS.md, PROGRESS if present, relevant specs/reports (including F06.3-A_BUSINESS_API_DATA_INTEGRATION_SPEC.md, MOTION_FINAL_VERIFICATION_REPORT.md, UIUX_MOTION_FIX_01_REPORT.md). Record HEAD, branch, status, baseline tests, relevant source and existing notification/motion behavior. Locate actual paths. Preserve unrelated work. If baseline mismatch materially affects scope, stop. Record root-cause evidence for initial frame and overflow; if physical-only reproduction unavailable, mark unverified and distinguish hypothesis from confirmed cause.
B. Implement approved changes in one bounded cycle. Prefer shared CSS tokens/patterns and minimal component changes. No backend/API/schema/auth/config changes. Preserve package.json and bun.lock. No production StrictMode config change for testing. No secrets in logs/screenshots/reports. No commit/push/deploy.
C. Verify: existing lint, lint:server, build, auth:test, business:test via repository package runner; git diff --check; inspect untracked files and dependency/backend/config diff. Compare bundle with prior reported CSS 54.02kB/gzip9.95, JS409.78/gzip105.16 (reported baseline, not independently measured). Record actual commands/results, no invented PASS.

## 4. Acceptance matrix
| AC | Requirement | Evidence |
|---|---|---|
| AC01 | MD timing/easing/backdrop and first frame correct | computed CSS, frame sequence/video, lifecycle tests |
| AC02 | Rapid open/close/reopen, nested overlays, focus/scroll restoration, timer cleanup | runtime tests, StrictMode harness if feasible |
| AC03 | Toast timing, top-center, no dashboard displacement, one visible, errors preserved, no focus steal | bounding rect before/after, success/error/replacement tests |
| AC04 | Event timed/all-day inputs, minute precision, invalid ranges, draft, lock, native controls | browser tests and physical picker review |
| AC05 | No horizontal overflow, long content, both modes | scrollWidth/clientWidth and control bounding rects at 3 viewports; desktop WebKit if available |
| AC06 | All six headers/footers, geometry, action order, disabled/loading/error/double submit | measurements and screenshots, mutation request count |
| AC07 | Date card all four state/time combinations, long title/time, lock | screenshots and runtime assertions |
| AC08 | View/edit fade, unsaved confirmation, no drawer remount | lifecycle/focus evidence |
| AC09 | Typography, contrast, KPI zero/nonzero, unchanged formulas/order | computed styles, contrast ratios, regression |
| AC10 | Reduced motion, zoom, keyboard/picker, rotation, Chrome gap | browser evidence plus physical iPad checks |
| AC11 | No dependencies/backend/API/auth/NO_DELETE regressions | diff and existing tests |
| AC12 | Physical Safari/Chrome both orientations; real device motion and input review | owner review after separately authorized Preview |

Browser runtime: Chromium and WebKit if available, all 3 reference viewports; capture screenshots and frame evidence; zero unexpected console errors. Verify header/footer remain stationary while content scrolls. Check native keyboard/picker and real iPad motion only on actual device; emulation cannot establish physical PASS. Reduced-motion and StrictMode runtime tests if tooling permits, otherwise NOT VERIFIED with reason. Keep evidence, remove only safe temporary scripts/logs/build artifacts created by task if not needed; stop temporary servers. No deletion of baseline files or unrelated caches.

## 5. Report and stop
Save docs/reports/UIUX_FINAL_POLISH_01_IMPLEMENTATION_REPORT.md (or existing canonical report directory if different; disclose). Save this approved spec under docs/specs/UIUX-FINAL-POLISH-01-FINAL.md. Report decision coverage MD/NF/DT/FT/DC/HD/TY/VP, AC01–12 PASS/FAIL/NOT VERIFIED, root causes vs hypotheses, changed files, commands and results, evidence paths, bundle comparison, scope deviations, blockers/debt, cleanup, HEAD/status and no commit/push/deploy. Verdict READY FOR PREVIEW REVIEW only if implementation and available pre-preview gates pass with physical-only checks explicitly pending; otherwise NOT READY. Owner approval required for commit/push/Preview and later physical acceptance. Never declare final acceptance from emulation.
