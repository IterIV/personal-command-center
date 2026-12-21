# Addendum v1.2-A — Năm nghiệp vụ 15/12–14/12, Tháng báo cáo, Hiển thị việc đến hạn & UAT F07.5

- **Trạng thái:** **`APPROVED`** (Owner, 2026-12-21; `D-UAT-01–06`). Có hiệu lực cho triển khai UAT khi Owner ủy quyền. Không thay thế, không sửa tại chỗ `PCC_FOLDER_TASK_REPORTING_SPEC.md` (`FINAL v1.1`); chỉ bổ sung/ghi đè có chọn lọc các điều khoản nêu dưới đây khi được duyệt.
- **Căn cứ:** `UAT-01`–`UAT-06` (Owner), `OD-01`–`OD-07` (đã chốt 2026-12-21), `docs/reports/F07.5_UAT_FIX_PLAN.md`.
- **Bảo toàn:** `NO_DELETE`, nhật ký vòng đời append-only, `Asia/Ho_Chi_Minh`, `0` migration, `0` dependency mới, PIN/session/CSRF, thuật toán §3.4 (Leaf-Unit) và §3.5.2.B.

## R14 — Năm nghiệp vụ `15/12 – 14/12` (`OD-01`, `OD-02`)

1. **Định nghĩa.** Năm nghiệp vụ `Y` là khoảng đóng `[15/12/(Y−1), 14/12/Y]`, **gắn nhãn theo năm kết thúc `Y`**. Hàm thuần: `businessYearOf(date) = year(date) + (month(date)=12 và day(date)≥15 ? 1 : 0)`; `businessYearRange(Y) = [(Y−1)-12-15, Y-12-14]`.
2. **Ví dụ bắt buộc kiểm thử:** `14/12/2026→2026`; `15/12/2026→2027`; `31/12/2026→2027`; `01/01/2027→2027`; `14/12/2027→2027`; `15/12/2027→2028`; `29/02/2028→2028`.
3. **Phạm vi áp dụng.** Chỉ cho: (a) năm hiện hành mặc định (theo ngày máy chủ `Asia/Ho_Chi_Minh`); (b) gợi ý `business_year` khi tạo từ `due_date` / `event_date`; (c) danh sách năm trong bộ chọn; (d) nhãn báo cáo năm nghiệp vụ. Thay thế mọi cách suy ra bằng `date.slice(0,4)`.
4. **Sửa §3.1:** hàng 1 và quy tắc gán 3, 5, 6 dùng `businessYearOf`. Mặc định hồ sơ chuyên đề, công việc, sự kiện = năm hiện hành theo `businessYearOf(today)`. Thanh nhắc "quá hạn năm `Y−1`" (§3.1.6) dùng cùng định nghĩa.
5. **Dữ liệu đã lưu (`OD-02`).** Giữ nguyên `business_year` đã có; **không** migration, **không** phân loại lại hàng loạt, **không** ghi nhật ký. Owner tự sửa từng mục nếu cần.
6. **`business_year` vẫn là trường lưu độc lập.** Ngày `due_date`/`event_date` ngoài khoảng của năm đã chọn là hợp lệ (§3.1 ví dụ năm 2026 hoàn thành 08/01/2027).
7. **Server** tiếp tục chấp nhận mọi `business_year` hợp lệ (`validation.ts` không đổi).

## R13 (hiệu chỉnh) — Báo cáo Năm

- Thuật toán §3.5.2.B **không đổi** (`business_year = Y`, đếm theo ID, snapshot đến `reportAsOfTs`).
- Bổ sung nhãn khoảng: `Năm nghiệp vụ 2027 (15/12/2026 – 14/12/2027) · Lũy kế tính đến DD/MM/YYYY`; không dùng khoảng này làm bộ lọc ngày.
- `Năm dương lịch` giữ `01/01–31/12`.
- Mặc định `year` của `ReportPanel` = `businessYearOf(today)`.

## R15 — Tháng báo cáo `15 – 14` (`OD-07`)

1. **Định nghĩa.** Tháng báo cáo `M/Y` = `[15 của tháng M−1, 14 của tháng M]`, nhãn theo tháng kết thúc (`M=1` → từ `15/12/(Y−1)`). Hàm thuần: `reportingMonthOf(date)` = tháng kết thúc chứa `date` (`day ≥ 15` → tháng kế tiếp, cuối năm sang tháng 1 năm sau); `reportingMonthRange(Y, M)`.
2. **Ví dụ bắt buộc:** `14/12/2026→12/2026`; `15/12/2026→01/2027`; `14/01/2027→01/2027`; `15/01/2027→02/2027`; `14/02/2028→02/2028`; `15/02/2028→03/2028` (năm nhuận).
3. **Sửa §3.5.2.A / §5.3** với `periodType='month'`: `fromDate/toDate` lấy theo `reportingMonthRange` của kỳ chứa `from` (anchor); `to`, nếu có, phải trùng `toDate` (ngược lại `400`). Cắt qua marker `0006` dùng quy tắc A/C hiện hành; cutoff, `isLegacyRecord`, `historyCoverage` không đổi.
4. **Nhãn:** `Tháng MM/YYYY (15/MM−1 – 14/MM)`; điều hướng `‹ ›` theo tháng báo cáo; mặc định = kỳ chứa `today`; nút "Tháng này" tương ứng.
5. **Không đổi:** `Tuần` (Thứ Hai–Chủ nhật), `Tùy chọn`, `Năm dương lịch`, `WeeklyCalendar` và lịch F05 (ngoài phạm vi, `OD-07`).
6. **Một nguồn tính:** `src/utils/businessCalendar.ts` (hàm thuần, không phụ thuộc DOM/Node) dùng chung cho client và `server/business/reports.ts`; cần kiểm đóng gói Vercel (`TD-F07.4-01`).

## R16 — Tập hiển thị việc đến hạn khác tập tính KPI (`UAT-05`, `OD-03`, `OD-04`)

1. **Tách hai tập.** (A) *Tập tính* — $U_{today}$, $O_{leaf+R02}$, `X/Y`, tiến độ 5A, `computeKpiMetrics`, báo cáo, nhật ký: **không đổi**, vẫn gồm mục đã hoàn thành. (B) *Tập hiển thị* — danh sách trong `TaskPanel`.
2. **Quy tắc hiển thị:** ẩn mục `isDone` (task, việc con, đơn vị `R02`) ở tab `Hôm nay`, `Sắp đến hạn`, và KPI lọc `due_today`, `overdue`, `in_progress`. **Giữ** tab `Tất cả` và KPI `completed_week` hiển thị mục đã xong. Đính chính §6: câu "hiển thị đúng tập $U_{today}$ / $O_{leaf+R02}$" áp dụng cho tập tính, không bắt buộc hiển thị mục `isDone`.
3. **Hành vi sau tick:** mục biến mất **sau** API thành công, kèm toast thành công `3000ms`; không "Hoàn tác" riêng (`OD-04`); mở lại qua `Tất cả` hoặc drawer.
4. Trạng thái rỗng có thông điệp riêng; không hiện số `0` thay cho lỗi tải.
5. **Hồi quy bắt buộc:** các số KPI/`X/Y`/5A/báo cáo bit-for-bit giống trước thay đổi trên cùng dataset.

## §6 bổ sung — Hành vi UI (`UAT-01`, `03`, `04`, `06`)

- **UAT-01 (Checkbox):** checkbox task **và** việc con hiển thị spinner, `disabled` + `aria-busy` khi pending; khóa theo `inFlightTaskIds`/`inFlightSubtaskIds`; trạng thái chỉ đổi sau API thành công (không lạc quan); lỗi → giữ trạng thái cũ + toast `Thử lại` theo `NF-04/NF-07`; gửi trạng thái đích tường minh (§5.2). Vùng chạm `≥ 44×44`, không dịch layout.
- **UAT-03 (Năm đã qua):** khi lưu mới Task/Event/Folder, hoặc khi sửa `business_year` ở drawer (`OD-05`), nếu `business_year < businessYearOf(today)` → hộp xác nhận inline: nêu năm được chọn, nút `Tiếp tục tạo/lưu` và `Đổi sang năm hiện hành` (mặc định chưa thực hiện); xác nhận = override tường minh, giữ nguyên dữ liệu form khi hủy. Năm hiện hành/tương lai không cảnh báo. Không đổi API.
- **UAT-04 (Cuộn ngang drawer):** vỏ drawer/modal không cuộn ngang và không đàn hồi ngang (`overscroll-behavior-x: none`, `touch-action: pan-y` ở vùng nội dung, `min-w-0`, `overflow-x: hidden`); cuộn dọc nội bộ và khóa cuộn nền giữ nguyên. Nghiệm thu trên iPad mini 7 thật (Safari, Home Screen).
- **UAT-06 (Hủy):** `Hủy công việc`, `Hủy sự kiện`, hủy việc con (`OD-06`) dùng nút đỏ `Red 700` + hộp xác nhận inline (tiêu điểm mặc định `Giữ lại`; `Escape`/backdrop = hủy hộp). Nút `Hủy` thoát chế độ sửa và `Khôi phục` giữ nguyên kiểu hiện tại.

## Truy vết

| Mã | Nguồn | Điều khoản bị ảnh hưởng |
|---|---|---|
| R14 | UAT-02, OD-01, OD-02 | §3.1 |
| R13 (hiệu chỉnh) | UAT-02 | §3.5.2.B nhãn, §6 Báo cáo |
| R15 | UAT-02, OD-07 | §3.5.2.A, §5.3, §6 Báo cáo |
| R16 | UAT-05, OD-03, OD-04 | §6 `TaskPanel`/`R11` (phần hiển thị) |
| §6 bổ sung | UAT-01/03/04/06, OD-05, OD-06 | §6 |

**Điểm dừng:** đã duyệt; triển khai cần ủy quyền riêng. Không có thay đổi mã, migration, deploy.
