# F08 — Business Logic & UI/UX Refinement: Báo cáo triển khai

- **Phạm vi được ủy quyền:** triển khai cục bộ + kiểm thử biệt lập. Không migration Supabase thật, không deploy, không commit/push.
- **Cây làm việc:** `C:\Users\InterDuc\antigravity\Personal-Command-Center-—-Tổng-quan-công-việc` (nhánh `preview/f07`, HEAD `bfe3f10`). Bản `G:\Dashboard Job` là bản cũ (trạng thái F07.2, thiếu `F07.5_IMPLEMENTATION_REPORT.md`); Owner chọn làm trên bản antigravity. Không có `AGENTS.md` ở đâu cả; dùng `CLAUDE.md` + `PROJECT_PROGRESS.md`.
- **Spec:** `docs/specs/PCC_FOLDER_TASK_REPORTING_SPEC_ADDENDUM_v1.3-F08.md` (DRAFT, chờ Owner duyệt) — R17 (ngày hoàn thành), R18 (lịch tuần), R19 (modal/drawer), R20 (hiệu năng).

## 1. Verdict

**`READY FOR OWNER ACCEPTANCE`** — tất cả kiểm thử tự động đã chạy đều PASS; chưa kiểm trên iPad thật và chưa áp migration `0007` lên Supabase (xem mục 6).

## 2. AC / bằng chứng

| AC | Nội dung | Kết quả | Bằng chứng |
|---|---|---|---|
| F08-01 | Tách hạn / ngày hoàn thành thực tế / thời điểm xác nhận; chọn Hôm nay hoặc ngày thực tế; chặn ngày tương lai | **PASS** | `f08:db-test` (`AC03_*`), `f08:test` (`R17_2_*`) |
| F08-01 | Năm kết quả theo ngày hoàn thành thực tế, giữ năm gán ban đầu; biên 14/15-12, 14/15 hằng tháng | **PASS** | `AC01_BUSINESS_YEAR_14_15_DEC_*`, `R14_R15_DATE_BOUNDARIES_14_15`; `REP-04_R13_BUSINESS_YEAR_DB` |
| F08-01 | Việc con không bắt buộc hạn; cha tự hoàn thành lấy ngày muộn nhất của việc con; xuyên năm | **PASS** | `AC02_SUBTASK_OPTIONAL_DEADLINE`, `AC02_CROSS_YEAR_PARENT_USES_LATEST_SUBTASK_DATE` |
| F08-01 | Phân loại sớm/đúng/trễ/không hạn | **PASS** (UI) | `R17_6_COMPLETION_TIMING_CLASSIFICATION` |
| F08-01 | Xác nhận muộn không đếm đôi; nhật ký bất biến; cutoff lịch sử | **PASS** | `AC04_LATE_CONFIRMATION_NO_DOUBLE_COUNT_HISTORICAL_CUTOFF` |
| F08-01 | Retry idempotent (`completed` tường minh) | **PASS** | `AC03_MANUAL_DATE_FUTURE_REJECTED_RETRY_IDEMPOTENT` |
| F08-02 | 4 nhóm lịch loại trừ nhau, không dồn quá hạn, Leaf-Unit, tab "Quá hạn từ tuần trước (N)" | **PASS** | `R18_*` trong `f08:test`; quan sát UI (tab, số đếm khớp) |
| F08-02 | KPI / tiến độ không đổi | **PASS** | `R11_KPI_PARITY_*`, `test-f07-3-selectors` |
| F08-03 | Modal/Drawer: header/footer cố định, thân cuộn dọc, không cuộn ngang, khóa nền, viewport động | **PASS** (Chromium emulation) | 1133×744 và 744×1133: drawer `h` = viewport, `0` overflow ngang, thân cuộn, `body overflow:hidden`, `--pcc-vvh` cập nhật, `0` nút `<40px` trong drawer, tab backlog cao 44px |
| F08-03 | Nút hủy đỏ + xác nhận tường minh | **PASS** (đã có từ UAT-06; xem trong drawer) | quan sát UI |
| F08-04 | Spinner cục bộ, vô hiệu hóa, không refetch, không con trỏ chờ toàn cục | **PASS** | Đo trên PC: spinner xuất hiện ~59 ms, đúng `1` request `POST …/toggle`, `0` longtask, `cursor` thân trang `auto` |
| F08-04 | Lỗi → khôi phục trạng thái | **NOT RUN** (UI) | logic đã có từ F07.5 (không optimistic, chỉ áp kết quả sau thành công); chưa mô phỏng lỗi mạng |
| Migration `0007` | Áp mới + rollback có chặn | **PASS** | `MIG0007_*` (PG 17.12 biệt lập) |
| Bàn phím iPad ảo / `visualViewport` thật | | **NOT RUN** | không thể giả lập trong Chromium; cần iPad thật |

## 3. Chẩn đoán F08-04 (trước khi sửa)

Trên PC (Chromium, 49 checkbox, 44 mục): bấm → khung hình đầu 55 ms; xác nhận → spinner 59 ms; không longtask; một request toggle, không refetch snapshot. Không tái hiện được "lag" ở tầng render; độ trễ cảm nhận còn lại là độ trễ mạng tới API thật. Việc sửa duy nhất: bỏ `cursor-wait` của checkbox (`TaskRow.tsx`) → `cursor-default`. Không thêm `React.memo` (không có bằng chứng cần thiết).

## 4. Thay đổi chính

- **DB:** `202612220007_f08_completion_date_and_optional_subtask_due.sql` (+ rollback có chặn): `task_subtasks.completed_on`, `due_date` NULL, CHECK `completed_at <= ngày VN của completed_at_ts`.
- **Server:** `toggle` nhận `{completed?, completedOn?}` (`COMPLETION_DATE_FUTURE`), `updateTask/Subtask` nhận `completedOn`; cha tự hoàn thành dùng ngày muộn nhất; nhật ký `effective_date` = ngày thực tế; báo cáo tính năm kết quả theo ngày thực tế + danh sách `lateConfirmedResults`.
- **Client:** `CompletionDateDialog`, `completionTiming`, lịch 4 nhóm + `WeeklyAgenda` tab backlog, `TaskChecklist`/`TaskDetailDrawer`/`ReportPanel` cập nhật, `useBodyScrollLock` theo dõi `visualViewport`, class `pcc-vv-backdrop`/`pcc-vv-panel`.
- **Test:** thêm `test-f08-unit.ts` (`npm run f08:test`), `test-f08-isolated.ts` (`npm run f08:db-test`); cập nhật test F07.3/F07.4 theo ngữ nghĩa mới (R10 → hạn việc con tùy chọn; R13 → năm theo ngày hoàn thành thực tế), thêm `0007` vào danh sách migration test F07.2/3/4.

## 5. Hồi quy (thực chạy)

PASS: `lint`, `lint:server`, `build`, `business:test`, `auth:test`, `calendar:test`, `f08:test`, `f08:db-test`, `test-f07-3-selectors`, `test-f07-4-reports-unit`, `test-f07-1-migration`, `test-f07-2/3/4-isolated` (PG 17.12), `git diff --check` (chỉ cảnh báo LF/CRLF), quét bundle `dist` (không có chuỗi bí mật). Phiên bản PG: 17.12 (đúng Supabase), đóng gói tạm ngoài repo.

## 6. Rủi ro / nợ / chưa kiểm

- `TD-F08-01`: phân loại sớm/đúng/trễ chỉ tính ở UI từ hạn hiện tại; nhật ký/báo cáo không lưu hạn nên báo cáo không hiển thị phân loại.
- `TD-F08-02`: migration `0007` **chưa** áp lên Supabase thật; phải áp trước khi deploy mã F08 (mã server chọn `completed_on`).
- Dữ liệu cũ giữ nguyên, không tự phân lại năm; hàng cũ dùng ngày VN của `completed_at` làm `completed_on`.
- Spec addendum v1.3-F08 còn `DRAFT`.
- Chưa kiểm: iPad thật, bàn phím ảo, nhánh lỗi mạng của checkbox trên UI, Preview Vercel.
- Bản `G:\Dashboard Job` lỗi thời; `docs/PROJECT_PROGRESS.md`, `F07.5_UAT_FIX_REPORT.md` đã sửa chưa commit từ trước phiên này; `.vercel/` không commit.

## 7. Dọn dẹp

Đã dừng server dev (cổng 3100) và PostgreSQL tạm (cổng 55432, `pg_ctl stop`); xóa gói PG tải tạm, thư mục dữ liệu, tệp mật khẩu, log và script/JSON tạm trong scratchpad; đóng tab trình duyệt, trả viewport về desktop; các DB `pcc_f08_*`, `pcc_ui` nằm trong cụm đã xóa. `.env` không được đọc. `dist/` là sản phẩm build, giữ nguyên.

## 8. Cổng tiếp theo

Owner: duyệt addendum, thử trên iPad thật, quyết định thời điểm áp `0007` và commit. Không tự chuyển bước.
