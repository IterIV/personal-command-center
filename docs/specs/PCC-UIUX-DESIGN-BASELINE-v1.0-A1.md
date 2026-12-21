# Addendum v1.0-A1 — Baseline UI/UX (cộng thêm, không đổi điều khoản đã LOCKED)

- **Trạng thái:** **`APPROVED`** (Owner, 2026-12-21; `D-UAT-01–06`). `PCC UI/UX Design Baseline v1.0` giữ `LOCKED`; `Feature Freeze: ACTIVE` chỉ được mở có điều kiện cho đúng các mục dưới đây (`UAT-01/04/06`, F07.5).
- **Ràng buộc:** `Plus Jakarta Sans`, input `≥ 16px`, vùng chạm `≥ 44×44`, nút Footer `48px`, Native CSS Motion `420/350ms`, không backdrop blur, `0` dependency mới, `0` overflow ở `1133×744` và `744×1133`.

## A1-01 Token hành động hủy (`UAT-06`)
- Nền `Red 700 #B91C1C`, chữ trắng (tương phản ≈ 6.5:1, đạt WCAG AA); hover `Red 800 #991B1B`; focus ring theo baseline; `min-h 44px` (Footer `48px`).
- Chỉ dùng cho hành động hủy dữ liệu (hủy công việc, sự kiện, việc con). **Không** dùng cho `Hủy` thoát chế độ sửa (giữ kiểu trung tính).
- Hộp xác nhận inline theo mẫu `EventDetailDrawer` hiện có: tiêu điểm mặc định `Giữ lại`; nút xác nhận dùng token đỏ; khóa khi đang lưu.

## A1-02 Spinner trạng thái pending (`UAT-01`)
- Biểu tượng `Loader2` hiện có, xoay bằng CSS (`animation: spin`), thay thế biểu tượng checkbox khi pending; kèm `aria-busy="true"`, `disabled`; tôn trọng `prefers-reduced-motion` (không xoay, hiện chấm/đồng hồ tĩnh).
- Kích thước ô không đổi, không dịch layout.

## A1-03 Chặn cuộn ngang drawer/modal (`UAT-04`)
- Vùng nội dung cuộn: `overflow-x: hidden`, `overscroll-behavior-x: none`, `touch-action: pan-y`; phần tử con `min-w-0`; không phần tử nào vượt `100%` chiều ngang (kiểm `input` datetime native).
- Giữ `useBodyScrollLock` và `overscroll-contain` dọc hiện có.
- Nghiệm thu: iPad mini 7 thật, Safari và Home Screen, hai hướng.

## A1-04 Hộp xác nhận năm nghiệp vụ đã qua (`UAT-03`)
- Cùng mẫu hộp xác nhận inline (A1-01) nhưng nút chính trung tính/`Blue 600` (không đỏ): `Tiếp tục tạo/lưu`; nút phụ `Đổi sang năm hiện hành`.

**Điểm dừng:** đã duyệt; triển khai cần ủy quyền riêng. Không đổi mã.
