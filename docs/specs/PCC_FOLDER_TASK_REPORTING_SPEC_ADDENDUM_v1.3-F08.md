# Addendum v1.3-F08 — Ngày hoàn thành thực tế, Lịch tuần 4 loại, Modal/Drawer & Hiệu năng tương tác

- **Trạng thái:** `DRAFT — THEO ỦY QUYỀN F08 (Owner), chờ nghiệm thu`. Không sửa tại chỗ `PCC_FOLDER_TASK_REPORTING_SPEC.md` (`FINAL v1.1`), addendum `v1.2-A` và baseline UI `v1.0` (`LOCKED`); chỉ bổ sung/ghi đè có chọn lọc các điều khoản nêu dưới đây.
- **Bảo toàn:** `NO_DELETE`, nhật ký append-only (§4.4), `Asia/Ho_Chi_Minh`, PIN/session/CSRF, thuật toán Leaf-Unit §3.4 cho **KPI/`X/Y`/5A** (không đổi, hồi quy bit-for-bit), `0` dependency mới. Năm nghiệp vụ/tháng báo cáo `R14`/`R15` giữ nguyên định nghĩa.
- **Migration:** chỉ **một** migration cục bộ `0007` (rollback kèm guard), **không** áp lên Supabase thật khi chưa có lệnh Owner.

## R17 — Ngày hạn, ngày hoàn thành thực tế & thời điểm xác nhận (F08-01)

1. **Ba đại lượng tách biệt.** `due_date` (hạn) · `ngày hoàn thành thực tế` (DATE, `Asia/Ho_Chi_Minh`, do Owner chọn) · `thời điểm xác nhận` (timestamptz do **máy chủ** ghi). Task: `completed_at` (date) = thực tế, `completed_at_ts` = xác nhận. Việc con: cột mới `completed_on` (date) = thực tế; `completed_at` (timestamptz) giữ nghĩa xác nhận.
2. **Xác nhận hoàn thành:** `Hôm nay` (mặc định) hoặc `Chọn ngày thực tế`. API nhận `completedOn?` (`YYYY-MM-DD`); thiếu → ngày VN của máy chủ. `completedOn` > ngày VN máy chủ → `400 COMPLETION_DATE_FUTURE` (không dựa vào đồng hồ client). Không có cận dưới (cho phép nhập bù).
3. **Mục tiêu tường minh & retry.** `POST /api/tasks/:id/toggle` nhận thêm `{ completed: boolean, completedOn? }`; nếu `completed` bằng trạng thái hiện tại → `200` trả bản ghi hiện có, **không** đảo trạng thái và **không** ghi nhật ký (idempotent). Thiếu `completed` → hành vi cũ (đảo). Việc con đã có mục tiêu tường minh (T1b).
4. **Cha tự hoàn thành (§3.3 T1/R03):** `completed_at` = **ngày thực tế lớn nhất** của các việc con active đã xong (không phải ngày hệ thống); `completed_at_ts` = thời điểm máy chủ. Việc con xuyên năm → cha mang năm kết quả theo ngày này.
5. **Việc con không bắt buộc hạn:** `task_subtasks.due_date` nullable. Việc con không hạn: không thuộc `due_today`/quá hạn/sắp đến hạn/lịch; hiển thị ở tab `Tất cả` và trong checklist; an toàn cha `R02` giữ nguyên (cha quá hạn mà không có việc con quá hạn → cha +1).
6. **Phân loại hoàn thành** (hàm thuần `classifyCompletionTiming(due, completedOn)`): không có hạn → `Không hạn`; `completedOn < due` → `Sớm`; `=` → `Đúng hạn`; `>` → `Trễ`. Hiển thị ở drawer/danh sách mục đã xong.
7. **Năm kết quả.** `resultYear = businessYearOf(completedOn)` (R14). `business_year` được gán lúc tạo **giữ nguyên** (không phân loại lại tự động). Báo cáo `Năm nghiệp vụ Y` đếm **việc/việc con hoàn thành** có `completedOn ∈ [15/12/(Y−1), 14/12/Y]` (theo ID, snapshot mới nhất); số liệu Sự kiện/lịch sử khác theo `business_year` như `R13`. Báo cáo trả thêm `businessYear` (gán) và `resultYear`.
8. **Xác nhận muộn.** Ngày hoàn thành thực tế quá khứ được ghi vào nhật ký với `effective_date = completedOn`, `occurred_at/completed_at_ts = thời điểm máy chủ`. Báo cáo kỳ quá khứ giữ **cutoff lịch sử** (không đổi số đã chốt). Mục có `completedOn` trước đầu kỳ nhưng xác nhận trong kỳ hiện tại hiện ở nhóm `Xác nhận muộn` (không cộng vào số đếm), mỗi ID chỉ đếm một lần.
9. **Tạo ở năm đã qua:** giữ cảnh báo + xác nhận `UAT-03`/`R14`; không đổi.

## R18 — Lịch tuần: bốn loại hiển thị loại trừ nhau (F08-02)

| Màu | Loại | Ngày đặt |
|---|---|---|
| Xanh dương | Sự kiện (không hủy) | `event.date` |
| Cam | Chưa xong, chưa quá hạn (`due ≥ hôm nay`) | `due_date` |
| Xanh lá | Đã xong | **ngày hoàn thành thực tế** |
| Đỏ | Chưa xong, quá hạn (`due < hôm nay`) | **ngày hạn gốc** |

- Một đơn vị chỉ thuộc **một** loại và **một** ngày; **không** dồn mục quá hạn sang ngày sau. Leaf-Unit khử trùng cha/con giữ nguyên quy tắc `buildDayUnits` (ngày có việc con thì không hiện cha).
- Tab `Quá hạn từ tuần trước (N)` trong `WeeklyAgenda`: các đơn vị đỏ có hạn gốc `<` thứ Hai của tuần đang xem; `N` đếm theo Leaf-Unit; trạng thái rỗng riêng.
- KPI, tiến độ hồ sơ, `X/Y`, 5A, bố cục lịch hiện hành **không đổi**.

## R19 — Modal & Drawer (F08-03)

- Cấu trúc cố định: header/footer `shrink-0`, thân cuộn dọc (`.pcc-scroll-y`); chặn cuộn ngang/overscroll (đã có `UAT-04`), khóa cuộn nền (`useBodyScrollLock`).
- **Mới:** chiều cao theo **visual viewport** (`--pcc-vvh`, cập nhật theo `visualViewport.resize/scroll`) để bàn phím iPad không che nút hành động; ô đang tiêu điểm được cuộn vào vùng nhìn thấy. Áp dụng qua `useBodyScrollLock` + lớp CSS dùng chung cho 3 modal và 3 drawer.
- Nút hủy đỏ + xác nhận tường minh giữ theo `UAT-06`; thêm xác nhận cho nút hủy việc con (`OD-06`) nếu chưa có.

## R20 — Hiệu năng tương tác (F08-04)

- Đo trước khi sửa (React Profiler/số lần render theo tương tác checkbox); chỉ sửa điểm đo được.
- Checkbox pending: spinner xoay, `disabled` cục bộ theo ID; con trỏ chung **không** đổi (không `cursor: wait/progress` toàn cục); không tải lại toàn bộ dataset sau tick (chỉ áp bản ghi chuẩn từ API; việc con trả kèm cha).
- Thất bại: giữ trạng thái cũ + thông báo lỗi (`NF-04/07`); chặn gửi trùng; giảm render thừa bằng `memo` ở hàng danh sách khi props không đổi.

## Tiêu chí nghiệm thu (AC-F08)

`AC-01` ranh giới 14/15-12 và 14/15 hàng tháng · `AC-02` cha/con xuyên năm · `AC-03` ngày thực tế, tương lai bị từ chối, retry idempotent · `AC-04` xác nhận muộn không đếm đôi · `AC-05` bốn loại lịch + tab quá hạn + Leaf-Unit · `AC-06` KPI/5A/báo cáo lịch sử nhất quán · `AC-07` modal/drawer `1133×744` & `744×1133` · `AC-08` spinner/lỗi/không full refetch · `AC-09` hồi quy hiện hữu · `AC-10` dọn dẹp.
