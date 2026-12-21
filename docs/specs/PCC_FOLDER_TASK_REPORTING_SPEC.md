# Đặc tả Kỹ thuật — Quản lý Hồ sơ, Công việc 2 cấp & Báo cáo Định kỳ

- **Mã tài liệu:** `PCC-FOLDER-TASK-REPORTING-SPEC`
- **Phiên bản:** **FINAL v1.1 — Bản chính thức hợp nhất** (thay thế toàn bộ các bản trước; D-HTR-01–10 và R01–13 giữ nguyên, tích hợp chuẩn hóa lịch sử, rollback, cutover và tiêu chí triển khai).
- **Hiệu lực thực thi:** Project Owner sử dụng bản này để giao F07.1-A. Các phê duyệt áp dụng DB từ xa và deploy vẫn theo §8; tài liệu không tự cấp quyền thực thi.
- **Ngày hoàn thiện:** `2026-12-20`
- **Hệ thống:** Personal Command Center — Tổng quan công việc (Single-Owner Personal Dashboard)
- **Baseline kế thừa:**
  - Nghiệp vụ & Hạ tầng: `F01`–`F05`, `F06.1` (Schema & `pcc_app_runtime`), `F06.2` (PIN 06 chữ số + phiên cố định 24 giờ + CSRF), `F06.3` (`ACCEPTED & CLOSED`, Business CRUD API), `F06.4` (Event status/folder — migration `0005`), bản tinh chỉnh Preview `f6478d3`.
  - Giao diện: `docs/specs/PCC-UIUX-DESIGN-BASELINE-v1.0.md` (`LOCKED`, giữ nguyên các chuẩn thiết kế và chỉ mở rộng đúng phạm vi đặc tả này).
  - Tiến độ dự án: `docs/PROJECT_PROGRESS.md`.
  - Ràng buộc bất biến: Single Owner, `NO_DELETE` (`BLK-02 DEFERRED`), `Zero New Dependencies`, múi giờ chuẩn `Asia/Ho_Chi_Minh`, tối ưu duy nhất cho **iPad mini 7 ngang (`1133×744`) và dọc (`744×1133`)**.

---

## 1. Mục tiêu, Phạm vi & Ranh giới

### 1.1. Mục tiêu
Nâng cấp Personal Command Center thành hệ thống quản lý hồ sơ, công việc 2 cấp và báo cáo định kỳ bảo toàn lịch sử xuyên suốt nhiều năm cho cá nhân Project Owner:
- **Quản lý hồ sơ (`HS-01` – `HS-06`):** Phân biệt hồ sơ thường xuyên và hồ sơ chuyên đề; theo dõi xuyên suốt nhiều năm và lọc theo năm nghiệp vụ; liên kết công việc & sự kiện với hồ sơ; tổng hợp kết quả theo tuần, tháng, năm và khoảng thời gian tùy chọn; kết thúc hồ sơ chuyên đề có kiểm soát chặt nhưng bảo toàn lịch sử đã ghi nhận (giới hạn dữ liệu cũ theo §3.5); tổng hợp kết quả hồ sơ con tại hồ sơ lớn.
- **Quản lý công việc (`CV-01` – `CV-06`):** Hỗ trợ công việc lớn và công việc con tối đa 02 cấp; mỗi công việc con bắt buộc có thời hạn hoàn thành riêng (`R10`); xác nhận hoàn thành công việc con bằng checklist tường minh và ghi nhận thời điểm hoàn thành thực tế; tự động tính tỷ lệ hoàn thành công việc lớn; theo dõi công việc con hôm nay, quá hạn và sắp đến hạn trên Dashboard nhất quán, chống đếm trùng KPI và bảo vệ cảnh báo quá hạn công việc lớn; tổng hợp kết quả công việc con phục vụ báo cáo định kỳ.
- **Bảo toàn lịch sử báo cáo nhiều năm (`D-HTR-10`, `R07`):** Bổ sung duy nhất bảng append-only `public.work_lifecycle_events` (đưa tổng số bảng cơ sở dữ liệu lên đúng **07 bảng**) để lưu nhật ký vòng đời tối thiểu và tái hiện trung thực kết quả kỳ báo cáo quá khứ.

### 1.2. Phạm vi Ngoài Đặc tả (Out of Scope)
- Không bổ sung phân quyền đa người dùng / chia sẻ nhóm (Single Owner tuyệt đối).
- Không bổ sung trọng số tiến độ (weighted progress) giữa các công việc lớn hoặc công việc con.
- Không bổ sung AI soạn văn bản báo cáo.
- Không bổ sung quản lý tệp đính kèm / lưu trữ tệp nhị phân.
- Không hỗ trợ quá 02 cấp hồ sơ và không hỗ trợ quá 02 cấp công việc.
- Không bổ sung xóa cứng (`DELETE` endpoint / `REVOKE DELETE` trên `pcc_app_runtime` giữ nguyên theo `NO_DELETE` & `BLK-02 DEFERRED`).
- Không bổ sung dependency runtime/UI mới (giữ nguyên React 19, Tailwind CSS v4, Lucide React, Vite 8, Express, `pg`).

### 1.3. Ranh giới Thực thi (Boundaries)
- **Luôn thực hiện (Always):** Bảo toàn PIN 06 chữ số, phiên cố định 24 giờ, CSRF same-origin, RLS role-scoped trên `pcc_app_runtime`, múi giờ `Asia/Ho_Chi_Minh`, `PCC UI/UX Design Baseline v1.0`; chạy đầy đủ `npm run lint`, `npm run lint:server`, `npm run build`, `npm run auth:test`, `npm run business:test`, `db:verify` và kiểm thử trên viewport iPad mini 7 ngang (`1133×744`) & dọc (`744×1133`).
- **Phê duyệt bắt buộc trước khi thực thi (Ask First):** Nghiệm thu bản `FINAL v1.1` này trước khi mở khóa `F07.1`; phê duyệt riêng cổng `F07.1-B` trước khi áp dụng migration `0006` lên Supabase thật; phê duyệt trước mỗi đợt triển khai Vercel Preview / Production.
- **Tuyệt đối cấm (Never):** `UPDATE` hoặc `DELETE` bản ghi trong `public.work_lifecycle_events`; tạo lịch sử hoặc thời điểm hoàn thành giả cho dữ liệu trước migration `0006` (`R05`, `R07`); dùng tiến độ hiện tại suy diễn kết quả kỳ quá khứ (`R06`); mở lại Supabase Data API; nới lỏng RLS/`pcc_app_runtime`.

---

## 2. Bản đồ Năng lực (Capability Map)

| Mã mô-đun | Tên mô-đun | Phạm vi yêu cầu | Phụ thuộc |
| :--- | :--- | :--- | :--- |
| `folder-lifecycle` | Vòng đời Hồ sơ, Sự kiện Hủy & Năm nghiệp vụ | `HS-01`–`HS-03`, `HS-05`, `HS-06`, `D-HTR-01`, `D-HTR-02`, `R01`, `R09`, `R12` | Baseline `F06.1`–`F06.3` |
| `task-hierarchy` | Công việc 2 cấp, Checklist tường minh & Leaf-Unit KPI | `CV-01`–`CV-05`, `D-HTR-03`–`D-HTR-07`, `R02`–`R05`, `R08`–`R12` | `folder-lifecycle` |
| `lifecycle-reporting` | Nhật ký Vòng đời `work_lifecycle_events` & Báo cáo Định kỳ | `HS-04`, `HS-06`, `CV-06`, `D-HTR-10`, `R05`–`R07`, `R13` | `folder-lifecycle`, `task-hierarchy` |
| `ui-ipad-integration` | Mở rộng UI Dashboard, Drawer & Chế độ Báo cáo | Toàn bộ UI/UX iPad mini 7 (`D-HTR-08`) | `folder-lifecycle`, `task-hierarchy`, `lifecycle-reporting` |

**Thứ tự xây dựng:** `folder-lifecycle` → `task-hierarchy` → `lifecycle-reporting` → `ui-ipad-integration`.

---

## 3. Đặc tả Nghiệp vụ Chi tiết

### 3.1. Phân tách Tường minh 04 Trục Thời gian (`R01`, `R05`, `R06`, `R13`)

| Trục thời gian | Trường dữ liệu | Định nghĩa & Phạm vi sử dụng | Quy tắc chống nhầm lẫn |
| :--- | :--- | :--- | :--- |
| **1. Năm nghiệp vụ** *(Business Year)* | `tasks.business_year` (`NOT NULL`), `events.business_year` (`NOT NULL`), `folders.business_year` (`NULL` cho thường xuyên & chuyên đề liên năm) | Năm công tác mà đầu việc/sự kiện được tính kết quả (ví dụ: việc tổng kết năm 2026 hoàn thành ngày `08/01/2027` vẫn có `business_year = 2026`). | Xác định ở **cấp công việc và sự kiện**, không chỉ cấp hồ sơ (`R01`). Hồ sơ thường xuyên luôn `business_year = NULL` để tồn tại xuyên suốt nhiều năm. |
| **2. Thời hạn hoàn thành** *(Due Date)* | `tasks.due_date` (`date NULL`), `task_subtasks.due_date` (`date NOT NULL` — `R10`), `folders.due_date` (`date NULL`) | Mốc kế hoạch để tính `Hôm nay`, `Quá hạn`, `Sắp đến hạn` và hiển thị trên `WeeklyCalendar`. | Không dùng `due_date` thay cho thời điểm hoàn thành trong kết quả báo cáo. Công việc lớn có hạn riêng độc lập với hạn công việc con (`R02`). |
| **3. Thời điểm thực hiện / hoàn thành thực tế** *(Actual Execution Time)* | `work_lifecycle_events.occurred_at` (`timestamptz`) + `effective_date` (`date`), `task_subtasks.completed_at` (`timestamptz NULL`), `tasks.completed_at` (`date NULL`) + `tasks.completed_at_ts` (`timestamptz NULL`), `events.event_date` (`date`), `folders.completed_at` (`timestamptz NULL`) | Mốc thực tế theo múi giờ `Asia/Ho_Chi_Minh` khi xác nhận hoàn thành hoặc sự kiện diễn ra. | Là nguồn dữ liệu cho báo cáo khung ngày (`Tuần`/`Tháng`/`Tùy chọn`/`Năm dương lịch`). Với dữ liệu cũ trước migration `0006` chỉ có `tasks.completed_at` (`date`), **giữ `completed_at_ts = NULL`**, không tạo giờ giả (`R05`). |
| **4. Kỳ báo cáo** *(Reporting Period)* | `filterKind = 'date_range'` (`[fromDate, toDate]`) **hoặc** `filterKind = 'business_year'` (`businessYear = Y`, `fromDate = null`, `toDate = null`) | Khung tổng hợp báo cáo (`Tuần`, `Tháng`, `Năm`, `Tùy chọn`). | Báo cáo **Năm nghiệp vụ** hoạt động **độc lập với giới hạn ngày `01/01..31/12`** của năm dương lịch (`R13`). Luôn tách 03 lớp số liệu (`R06`). |

#### Quy tắc gán `business_year` & Lọc Dashboard (`HS-02`, `D-HTR-01`, `R01`)
1. **Hồ sơ thường xuyên (`folder_type = 'recurring'`):** Bắt buộc `business_year IS NULL` (ràng buộc `CHECK` ở PostgreSQL). Tồn tại xuyên suốt mọi năm nghiệp vụ.
2. **Hồ sơ chuyên đề (`folder_type = 'thematic'`):** Cho phép chọn năm nghiệp vụ cụ thể (`YYYY`, mặc định năm hiện tại theo `Asia/Ho_Chi_Minh`) hoặc **`Liên năm` (`NULL`)** (`D-HTR-01`).
3. **Công việc lớn (`tasks`):** `business_year` là **bắt buộc (`NOT NULL`)** (`R01`). Gợi ý mặc định khi tạo mới: `folder.business_year` (nếu gắn chuyên đề có năm) → năm của `due_date` → năm đang lọc trên Dashboard (hoặc năm hiện tại `+07`). Owner luôn sửa được trực tiếp.
4. **Công việc con (`task_subtasks`):** Kế thừa `business_year` và `folder_id` từ công việc lớn sở hữu (`task_id`).
5. **Sự kiện (`events`):** `business_year` là **bắt buộc (`NOT NULL`)** (`R01`). Gợi ý mặc định: `folder.business_year` (nếu gắn chuyên đề có năm) → năm của `event_date`. Owner luôn sửa được trực tiếp.
6. **Lọc Dashboard theo Năm nghiệp vụ `Y`:**
   - Hồ sơ thường xuyên luôn hiển thị; số liệu tiến độ, công việc và sự kiện bên trong lọc theo `tasks.business_year = Y` và `events.business_year = Y`.
   - Hồ sơ chuyên đề hiển thị nếu `folder.business_year = Y`, hoặc `folder.business_year IS NULL` (liên năm), hoặc có ít nhất 01 công việc/sự kiện thuộc năm `Y` nằm trong phạm vi hồ sơ.
   - Khi đang chọn năm hiện tại `Y`, nếu tồn tại công việc/công việc con chưa xong và quá hạn thuộc năm `Y - 1`, hiển thị thanh nhắc nhẹ gọn kèm nút chuyển nhanh sang năm `Y - 1` hoặc `Tất cả`.

---

### 3.2. Vòng đời Hồ sơ & Sự kiện không diễn ra (`HS-01` – `HS-06`, `D-HTR-01`, `D-HTR-02`, `D-HTR-05`, `R09`)

#### Phân loại & Cấu trúc 2 cấp (`HS-01`, `HS-03`)
- Bảo toàn tối đa **02 cấp**: `Hồ sơ lớn` (`parent_id IS NULL`) và `Hồ sơ con` (`parent_id` trỏ tới `Hồ sơ lớn`, bất biến sau khi tạo).
- Phân loại `folder_type`:
  - **`recurring` (Hồ sơ thường xuyên):** `business_year IS NULL`, luôn `status = 'active'`.
  - **`thematic` (Hồ sơ chuyên đề):** `business_year = YYYY` hoặc `NULL`, hỗ trợ vòng đời `active` ↔ `completed`.
- Ràng buộc phân cấp:
  - Dưới **Hồ sơ lớn thường xuyên**: cho phép tạo hồ sơ con `recurring` hoặc `thematic`.
  - Dưới **Hồ sơ lớn chuyên đề**: hồ sơ con bắt buộc là `thematic`.
  - Không cho đổi `folder_type` của hồ sơ lớn từ `recurring` sang `thematic` nếu đang có hồ sơ con `recurring`; không cho đổi `thematic` → `recurring` khi `status = 'completed'`.

#### Vòng đời Sự kiện — Bổ sung trạng thái Hủy cho Sự kiện không diễn ra (`R09`)
- `public.events.status`: **`'scheduled' | 'completed' | 'cancelled'`** kèm `cancelled_at timestamptz NULL`:
  - `scheduled` (*Đã lên lịch*, `cancelled_at IS NULL`): chặn đóng hồ sơ chuyên đề.
  - `completed` (*Đã kết thúc*, `cancelled_at IS NULL`, khóa chỉnh ngày/giờ): không chặn đóng hồ sơ chuyên đề.
  - `cancelled` (*Đã hủy / Không diễn ra*, `cancelled_at IS NOT NULL`, khóa chỉnh ngày/giờ): không chặn đóng hồ sơ chuyên đề, loại khỏi số sự kiện đã diễn ra trong báo cáo, bảo toàn lịch sử.
- **Khôi phục sự kiện (`completed` hoặc `cancelled` → `scheduled`):** Đặt `status = 'scheduled'`, `cancelled_at = NULL`; chặn cứng **`409 FOLDER_COMPLETED`** nếu sự kiện gắn hồ sơ chuyên đề đang `status = 'completed'` (yêu cầu mở lại hồ sơ trước).

#### Quy tắc Kết thúc Hồ sơ Chuyên đề — Chặn cứng & Không khóa vĩnh viễn (`HS-05`, `D-HTR-02`, `R09`)
- Chỉ áp dụng cho `folder_type = 'thematic'` và `status = 'active'`.
- **04 điều kiện tiên quyết bắt buộc (= `0`, kiểm tra nguyên tử kèm khóa `FOR UPDATE` và trigger tầng DB):**
  1. `openChildThematicFoldersCount === 0`: không còn hồ sơ con chuyên đề `status = 'active'`.
  2. `openTasksCount === 0`: không còn công việc lớn `status IN ('not_started', 'in_progress')`.
  3. `openActiveSubtasksCount === 0`: không còn công việc con `status = 'open'` thuộc **công việc lớn chưa bị hủy (`parent.status <> 'cancelled'`)** (`R09`: công việc con của cha `cancelled` không chặn đóng hồ sơ).
  4. `scheduledEventsCount === 0`: không còn sự kiện `status = 'scheduled'` (mọi sự kiện phải đã `completed` hoặc `cancelled`).
- Khi vi phạm: trả **`409 CONFLICT` (`FOLDER_HAS_OPEN_ITEMS`)** kèm đủ 04 bộ đếm chi tiết; không có cơ chế bỏ qua.
- Khi thỏa mãn: cập nhật `status = 'completed'`, `completed_at = now()`, ghi `work_lifecycle_events` (`completed`), bảo toàn lịch sử đã ghi nhận (giới hạn dữ liệu cũ theo §3.5) và khóa gắn mới công việc/sự kiện/hồ sơ con.
- **Mở lại hồ sơ (`completed` → `active`):** Đặt `completed_at = NULL`, ghi `work_lifecycle_events` (`reopened`). Nếu là hồ sơ con của hồ sơ lớn chuyên đề đang `completed`, chặn cứng **`409 PARENT_FOLDER_COMPLETED`** (phải mở lại hồ sơ lớn trước).

- Phạm vi kiểm tra khi đóng hồ sơ lớn gồm chính hồ sơ và mọi hồ sơ con; không lọc theo năm nghiệp vụ. Hồ sơ đã kết thúc chỉ đọc dữ liệu nghiệp vụ trong phạm vi trực tiếp và bên dưới; muốn thêm, sửa, chuyển đi, mở lại, khôi phục, đổi tên/phân loại hoặc hủy mục thuộc phạm vi đó cần mở lại hồ sơ liên quan và mọi tổ tiên đã đóng trước. Không cho chuyển hồ sơ con thành recurring dưới cha thematic kể cả qua PATCH. Quy tắc này áp dụng cả API và DB guard; các request không đổi dữ liệu có thể trả no-op.

#### Công thức Tiến độ Hồ sơ (`HS-06`, `D-HTR-05` — Phương án `5A`)
Trong phạm vi lọc (`business_year` đang chọn hoặc toàn bộ):
- Tập công việc lớn hiệu lực của hồ sơ $F$: hợp không trùng lặp (`deduplicated`) các công việc gắn trực tiếp với $F$ và mọi hồ sơ con của $F$ (nếu $F$ là hồ sơ lớn) có `status <> 'cancelled'`.
- **Tỷ lệ hoàn thành hồ sơ (`5A`, không trọng số):**
  $$\text{folderProgress}(F) = \begin{cases} 0 & \text{nếu } N_{\text{task}}(F) = 0 \\ \text{round}\!\left(\dfrac{N_{\text{task\_done}}(F)}{N_{\text{task}}(F)} \times 100\right) & \text{nếu } N_{\text{task}}(F) > 0 \end{cases}$$
- Hiển thị song song chỉ số phụ tách biệt (không trộn mẫu số): `N_task_done / N_task công việc`, `N_subtask_done / N_subtask_active việc con` (của các công việc lớn hiệu lực), `N_event_completed / N_event_active sự kiện` (loại `cancelled`).

---

### 3.3. Vòng đời Công việc 2 cấp, Checklist Tường minh, `previous_status` & Khôi phục (`CV-01` – `CV-04`, `D-HTR-03`, `D-HTR-04`, `R03`, `R04`, `R08`, `R09`, `R10`)

#### Cấu trúc 2 cấp & Thời hạn bắt buộc trên Công việc con (`R10`)
- **Cấp 1 — Công việc lớn (`public.tasks`):** `status IN ('not_started', 'in_progress', 'done', 'cancelled')`, `previous_status IN ('not_started', 'in_progress')` *(giữ nguyên ràng buộc schema `0001`)*, `due_date date NULL`, `business_year smallint NOT NULL`, `completed_at date NULL`, `completed_at_ts timestamptz NULL`, `cancelled_at timestamptz NULL`.
- **Cấp 2 — Công việc con (`public.task_subtasks`):** Gắn cứng 1 công việc lớn (`task_id` bất biến), tối đa 02 cấp:
  - `title` (`NOT NULL`, `<= 300` ký tự), **`due_date date NOT NULL`** *(bắt buộc — `R10`)*, `status IN ('open', 'done', 'cancelled')`, `completed_at timestamptz NULL`, `cancelled_at timestamptz NULL`, `position integer NOT NULL DEFAULT 0`, `notes text NOT NULL DEFAULT ''` (`<= 2000` ký tự).

#### Đối chiếu & Chuẩn hóa `previous_status` với Schema Thực tế (`0001` & `server/business/repository.ts`)
Trong lược đồ hiện hành (`202612160001_f06_1_business_schema.sql`), cột `public.tasks.previous_status` bị ràng buộc cứng bởi `tasks_previous_status_check CHECK (previous_status IN ('not_started', 'in_progress'))`. Do đó logic cập nhật `previous_status` trong `server/business/repository.ts` phải tuân thủ chính xác ma trận sau (tuyệt đối không gán `'cancelled'` hay `'done'` vào `previous_status`):

| Chuyển đổi `OLD.status → NEW.status` | Giá trị `NEW.previous_status` | Giá trị `completed_at` / `completed_at_ts` / `cancelled_at` |
| :--- | :--- | :--- |
| `not_started` / `in_progress` → `not_started` / `in_progress` | `NEW.status` | `NULL` / `NULL` / `NULL` |
| `not_started` / `in_progress` → `done` | `OLD.status` | `serverToday` / `now()` / `NULL` |
| `not_started` / `in_progress` → `cancelled` | `OLD.status` | `NULL` / `NULL` / `now()` |
| `done` → `not_started` / `in_progress` *(Mở lại)* | `NEW.status` | `NULL` / `NULL` / `NULL` |
| `done` → `cancelled` *(Hủy việc đã xong)* | Giữ nguyên `OLD.previous_status` | `NULL` / `NULL` / `now()` |
| `cancelled` → khôi phục *(xem T8 bên dưới)* | Nếu ra `not_started`/`in_progress`: `NEW.status`; nếu tự ra `done` (do 100% việc con hợp lệ đã `done`): giữ `OLD.previous_status` | Theo trạng thái sau khôi phục; `cancelled_at = NULL` |
| `cancelled` → `done` *(chuyển thủ công trực tiếp)* | **CHẶN CỨNG (`409 TASK_CANCELLED`)** — phải thực hiện khôi phục trước | Không đổi |

#### Bảng Chân trị Đồng bộ Trạng thái Công việc lớn & Công việc con (`D-HTR-04`, `R03`, `R04`, `R08`, `R09`)
Gọi $S_{\text{active}}(T) = \{ s \in \text{subtasks}(T) \mid s.\text{status} \neq \text{'cancelled'} \}$ và $S_{\text{done}}(T) = \{ s \in S_{\text{active}}(T) \mid s.\text{status} = \text{'done'} \}$:

| Kịch bản | Điều kiện đầu vào | Hành vi nguyên tử (Trong cùng DB Transaction + ghi `work_lifecycle_events`) |
| :--- | :--- | :--- |
| **T1 — Xác nhận hoàn thành việc con (`status: 'done'`)** | `T.status IN ('not_started', 'in_progress')`, `s.status = 'open'` | Đặt `s.status = 'done'`, `s.completed_at = now()`; ghi log `subtask/completed`.<br>• Nếu $\|S_{\text{active}}(T)\| > 0 \land \|S_{\text{done}}(T)\| = \|S_{\text{active}}(T)\|$ → **tự động chuyển** `T.status = 'done'`, `T.previous_status = OLD.T.status`, `T.completed_at = serverToday`, `T.completed_at_ts = now()`; ghi thêm log `task/completed` (`D-HTR-04`).<br>• Nếu $0 < \|S_{\text{done}}(T)\| < \|S_{\text{active}}(T)\|$ và `T.status = 'not_started'` → tự chuyển `T.status = 'in_progress'`, `T.previous_status = 'in_progress'`. |
| **T1b — Retry / Double-Submit cùng trạng thái đích** | Request `PATCH /api/subtasks/:id` chỉ gửi `status` trùng đúng `s.status` hiện hành (không sửa trường khác) | **Idempotent no-op:** Trả `200 OK` với `{ subtask, parentTask }` hiện hành, **không đảo ngược trạng thái**, không ghi trùng log (an toàn kể cả khi lần gửi đầu vừa khiến `T` tự chuyển sang `done`!). |
| **T2 — Bỏ hoàn thành việc con (`status: 'open'`)** | `T.status IN ('not_started', 'in_progress')`, `s.status = 'done'` | Đặt `s.status = 'open'`, `s.completed_at = NULL`; ghi log `subtask/reopened`. Tiến độ `T` tự tính lại. |
| **T3 — Thêm/sửa/đổi trạng thái việc con khi cha `done` (`R04`)** | `T.status = 'done'` *(trừ T1b idempotent no-op)* | **CHẶN CỨNG (`409 PARENT_TASK_COMPLETED`)** ở cả API lẫn DB trigger. Owner phải mở lại `T` trước (`T6`). |
| **T4 — Hủy một việc con (`status: 'cancelled'`)** | `T.status IN ('not_started', 'in_progress')`, `s.status IN ('open', 'done')` | Đặt `s.status = 'cancelled'`, `s.completed_at = NULL`, `s.cancelled_at = now()`; ghi log `subtask/cancelled`.<br>• **Nếu $\|S_{\text{active}}(T)\| = 0$ (toàn bộ việc con bị hủy — `R03`)**: **KHÔNG** tự chuyển `T` sang `done`; giữ nguyên `T.status`, tiến độ = `0%`.<br>• Nếu $\|S_{\text{active}}(T)\| > 0 \land \|S_{\text{done}}(T)\| = \|S_{\text{active}}(T)\|$: tự động hoàn thành `T` (`D-HTR-04`), ghi log `task/completed`. |
| **T4b — Khôi phục việc con bị hủy (`cancelled` → `open`)** | `s.status = 'cancelled'` | • Chặn **`409 PARENT_TASK_COMPLETED`** nếu `T.status = 'done'` (`R04`); chặn **`409 PARENT_TASK_CANCELLED`** nếu `T.status = 'cancelled'` (`R09`).<br>• Khi `T.status IN ('not_started', 'in_progress')`: đặt `s.status = 'open'`, `s.cancelled_at = NULL`, `s.completed_at = NULL`; ghi log `subtask/restored`. Mẫu số $\|S_{\text{active}}(T)\|$ tăng `1`, tiến độ `T` tự tính lại ngay; không tự chuyển `T` sang `done`. |
| **T5 — Chuyển thủ công `T.status = 'done'` khi còn việc con `open` (`R08`)** | `T` có $\ge 1$ subtask `open` | **CHẶN CỨNG (`409 TASK_HAS_OPEN_SUBTASKS`)** ở cả API lẫn DB trigger. Không có cờ hoàn thành gộp; việc con được xác nhận riêng và việc lớn tự hoàn thành theo checklist. |
| **T6 — Mở lại công việc lớn (`done` → `in_progress`)** | `T.status = 'done'` | Chặn `409 FOLDER_COMPLETED` nếu hồ sơ gắn kết đã `completed` (`R09`). Chuyển `T.status = 'in_progress'`, `T.previous_status = 'in_progress'`, `T.completed_at = NULL`, `T.completed_at_ts = NULL`; ghi log `task/reopened`. Giữ nguyên trạng thái các việc con (`R04`). |
| **T7 — Hủy công việc lớn (`cancelled` — `R09`)** | `T.status IN ('not_started', 'in_progress', 'done')` | Cập nhật `previous_status` theo ma trận mục `3.3`; đặt `T.status = 'cancelled'`, `T.completed_at = NULL`, `T.completed_at_ts = NULL`, `T.cancelled_at = now()`; ghi log `task/cancelled`. **Giữ nguyên trạng thái gốc của các việc con** trong DB để bảo toàn khôi phục; khóa thao tác trên con (`409 PARENT_TASK_CANCELLED`) và loại trừ con của cha `cancelled` khỏi KPI, lịch tuần, báo cáo và kiểm tra đóng hồ sơ. |
| **T8 — Khôi phục công việc lớn (`cancelled` → hoạt động — `R09`)** | `T.status = 'cancelled'` | Chặn `409 FOLDER_COMPLETED` nếu hồ sơ gắn kết đã `completed`. Đặt `T.cancelled_at = NULL` và xác định trạng thái khôi phục nhất quán:<br>• $\|S_{\text{active}}(T)\| = 0$ hoặc $\|S_{\text{done}}(T)\| = 0$ → khôi phục về `T.previous_status` (`not_started` / `in_progress`), ghi log `task/restored`.<br>• $0 < \|S_{\text{done}}(T)\| < \|S_{\text{active}}(T)\|$ → khôi phục về `'in_progress'`, `T.previous_status = 'in_progress'`, ghi log `task/restored`.<br>• $\|S_{\text{done}}(T)\| = \|S_{\text{active}}(T)\| > 0$ → khôi phục về `'done'`, `T.completed_at = serverToday`, `T.completed_at_ts = now()`, ghi log `task/restored` + `task/completed`. |

**Bổ sung bất biến thao tác:** Không cho chuyển việc con trực tiếp từ cancelled sang done: phải khôi phục open rồi tick. Khi T8 đủ điều kiện tự hoàn thành, thực hiện hai bước khôi phục sang trạng thái hoạt động rồi hoàn thành trong cùng transaction; chỉ commit trạng thái cuối. Điều này không nới guard cấm nhảy cancelled → done. Khi mở lại cha đã 100% checklist, giữ trạng thái đang xử lý theo T6 cho phép sửa/thêm; chỉ tự hoàn thành lại sau thao tác thực sự làm thay đổi checklist và đạt điều kiện T1/T4, hoặc Owner chủ động chốt khi không còn con mở. Chặn việc tạo task/folder/event ở trạng thái kết thúc không hợp lệ (API mặc định trạng thái mở); mọi chuyển trạng thái được kiểm tra theo ma trận. Các thao tác tạo và retry phải kiểm tra clientRequestId/payload trước các guard trạng thái có thể đã thay đổi do chính lần gửi đầu.

#### Công thức Tính Tiến độ Công việc lớn (`CV-04`, `R03`)
- `T.status = 'cancelled'` → không tính tiến độ (`N/A`).
- $|S_{\text{active}}(T)| = 0$ → `100%` nếu `T.status = 'done'`, ngược lại `0%`.
- $|S_{\text{active}}(T)| > 0$ → $\text{progress}(T) = \text{round}\!\left(\dfrac{|S_{\text{done}}(T)|}{|S_{\text{active}}(T)|} \times 100\right)$.

---

### 3.4. Leaf-Unit Rule Thống nhất — Chống đếm trùng KPI, Bảo vệ `R02` & Ổn định `X/Y` (`CV-05`, `D-HTR-07`, `R02`, `R10`, `R11`)

Áp dụng trên tập dữ liệu đã lọc theo `business_year` và đã loại trừ mọi `tasks.status = 'cancelled'`, `task_subtasks.status = 'cancelled'`, và toàn bộ `task_subtasks` có cha `cancelled`.

1. **Tập Đơn vị Ngày $U(T, D)$ (dùng chung cho KPI 1, phụ đề `X/Y`, Tab `Hôm nay` & `WeeklyCalendar`/`WeeklyAgenda` ngày `D` — `R11`):**
   - Với mọi công việc lớn hiệu lực $T$ (`T.status <> 'cancelled'`), gọi $S_{\text{active}}(T) = \{ s \in \text{subtasks}(T) \mid s.\text{status} \neq \text{'cancelled'} \}$ (**bao gồm cả `open` lẫn `done`**).
   - Gọi $U_D(T) = \{ s \in S_{\text{active}}(T) \mid s.\text{due\_date} = D \}$.
   - Nếu $|U_D(T)| > 0$ → đơn vị ngày $D$ của $T$ là **$U_D(T)$**.
   - Nếu $|U_D(T)| = 0$ và `T.due_date === D` → đơn vị ngày $D$ của $T$ là **$\{T\}$**.
   - Với $D = \text{today}$, đặt $U_{\text{today}} = \bigcup_T U_{\text{today}}(T)$:
     - `totalDueToday` ($Y$) = $|U_{\text{today}}|$ *(bất biến khi chỉ tick/bỏ tick checklist; có thể đổi khi thêm, hủy, khôi phục, sửa hạn hoặc đổi phạm vi lọc)*.
     - `completedDueToday` ($X$) = $|\{ u \in U_{\text{today}} \mid u \text{ đã done} \}|$.
     - **KPI 1 (`dueToday`)** = $Y - X$ = đúng số dòng khi lọc KPI 1; Tab `Hôm nay` = đúng $Y$ dòng.
   - `WeeklyCalendar[D].taskCount` = $|U_D|$ = đúng số dòng công việc/việc con trong `WeeklyAgenda[D]`.

2. **Tập Đơn vị `Quá hạn` (KPI 3) & `Sắp đến hạn` với `Parent Overdue Safeguard` (`R02`, `R11`):**
   Chỉ xét các công việc lớn chưa hoàn thành ($T.\text{status} \in \{\text{'not\_started'}, \text{'in\_progress'}\}$):
   - **Bucket `overdue` (`d < today`):**
     - $M_{\text{overdue}}(T) = \{ s \in S_{\text{active}}(T) \mid s.\text{status} = \text{'open'} \land s.\text{due\_date} < \text{today} \}$.
     - Nếu $|M_{\text{overdue}}(T)| > 0$: đóng góp là $M_{\text{overdue}}(T)$ (không cộng trùng $T$; đồng thời giữ badge đỏ `Quá hạn công việc lớn · DD/MM` trên $T$ nếu `T.due_date < today`).
     - **Nếu $|M_{\text{overdue}}(T)| = 0$ và `T.due_date !== null && T.due_date < today` (`R02`):** đóng góp là **$\{T\}$ (`+1`)** kèm nhãn nổi bật `Quá hạn mốc công việc lớn` — bảo toàn 100% cảnh báo quá hạn của công việc lớn kể cả khi mọi việc con chưa đến hạn!
   - **Bucket `upcoming` (`today < d <= addDays(today, 7)`):**
     - $M_{\text{upcoming}}(T) = \{ s \in S_{\text{active}}(T) \mid s.\text{status} = \text{'open'} \land \text{today} < s.\text{due\_date} \le \text{today} + 7 \}$.
     - Nếu $|M_{\text{upcoming}}(T)| > 0$ → đóng góp $M_{\text{upcoming}}(T)$; ngược lại nếu `T.due_date` khớp `upcoming` → đóng góp $\{T\}$.
   - Cảnh báo mềm `Amber 700` khi `parentTask.due_date !== null && subtask.due_date > parentTask.due_date`.

3. **KPI 2 & KPI 4:**
   - **KPI 2 (`Đang xử lý`):** Số công việc lớn `status = 'in_progress'` = đúng số dòng khi lọc KPI 2.
   - **KPI 4 (`Xong trong tuần`):** Số công việc lớn `status = 'done'` có ngày hoàn thành thực tế trong tuần hiện tại (`T2..CN`) = đúng số dòng khi lọc KPI 4 (hiển thị phụ `+ K việc con tuần này`).

---

### 3.5. Nhật ký vòng đời & báo cáo định kỳ (D-HTR-10, R05–R07, R13)

#### 3.5.1. Một nguồn lịch sử duy nhất

Dùng đúng 01 bảng mới `public.work_lifecycle_events` (07 bảng tổng cộng). Không bổ sung audit UI, hệ thống phiên bản tài liệu, lịch sử từng phím gõ hoặc bảng thứ 08. Bảng nguồn là trạng thái hiện hành; bảng nhật ký lưu snapshot đủ dữ liệu báo cáo, không sửa lại dữ liệu lịch sử.

- Ngay trong migration 0006, sau backfill năm nghiệp vụ và trước khi mở ghi nghiệp vụ, ghi đúng một marker `history_started` và một snapshot `baseline` cho mỗi hồ sơ, công việc, sự kiện hiện hữu. Marker xác định `historyStartAt` kể cả DB trống. Tất cả snapshot baseline dùng cùng mốc quan sát của migration, có `is_legacy = true`; giữ ngày hoàn thành cũ có thật, không suy diễn giờ, thời điểm chuyển trạng thái hoặc phân loại tại quá khứ. Đây là ảnh chụp dữ liệu quan sát được, không phải sự kiện hoàn thành giả.
- Sau migration: ghi `created`, `completed`, `reopened`, `cancelled`, `restored`, `reclassified` hoặc `snapshot_updated` khi đổi trạng thái hoặc nội dung ảnh hưởng báo cáo. Không lưu bản ghi cho thao tác no-op. Mọi dòng và thay đổi nghiệp vụ nằm trong cùng transaction. Thực thi trong một hàm repository chung để không bỏ sót ghi nhật ký; kiểm thử từng đường ghi. Không cho deployment cũ hoặc tác vụ ghi trực tiếp không qua contract.
- Snapshot đầy đủ sau thao tác gồm trạng thái hiệu lực (`next_status`), tên đối tượng, mã/tên cha, mã/tên hồ sơ trực tiếp và hồ sơ lớn, loại hồ sơ trực tiếp, năm nghiệp vụ, ngày/giờ hoàn thành nếu biết, ngày sự kiện, mốc xác nhận hoàn thành sự kiện nếu biết, trạng thái cha đối với việc con và mốc tạo đối tượng. Không đẩy PIN/token/nội dung ngoài phạm vi báo cáo vào nhật ký.
- Nếu đổi tên/phân loại hồ sơ, đổi tên/hồ sơ/năm/trạng thái hủy–khôi phục của cha, hoặc các thay đổi khác ảnh hưởng snapshot của đối tượng phụ thuộc, cập nhật snapshot tất cả đối tượng bị ảnh hưởng trong cùng transaction (vẫn giữ các trạng thái và mốc hoàn thành vốn có). Ví dụ chuyển công việc sang hồ sơ B phải ghi snapshot mới cho cả việc con; không sửa snapshot cũ.
- `id bigint GENERATED ALWAYS AS IDENTITY` là số thứ tự nhật ký nội bộ, không dùng UUID ngẫu nhiên để phân xử thứ tự. Mốc `occurred_at` do server xác định sau khi có khóa nghiệp vụ, dùng chung cho các dòng của cùng thao tác; truy vấn thứ tự theo `occurred_at, id`. Cùng timestamp vẫn có thứ tự duy nhất; bước restore trước bước completed. Ghi khóa/nhật ký theo §4.4, không giả định thứ tự ID là thứ tự commit toàn cục của các đối tượng không liên quan.
- `previous_status` và `next_status` phản ánh chuyển đổi thật, với snapshot, next_status là trạng thái hiện tại, không giả lập lần đổi trạng thái. Mốc hoàn thành thật của task/subtask không bị thay bởi đổi tên, phân loại hoặc hủy/khôi phục cha. Mốc xác nhận của sự kiện mới được ghi lúc chuyển completed, giữ khi chỉnh thông tin khác bằng snapshot gần nhất của sự kiện, đặt NULL khi trở lại scheduled/cancelled. Không thêm cột xác nhận mới vào bảng events nếu có thể lấy từ snapshot đã khóa. Các thao tác trạng thái gửi đích rõ ràng và không ghi trùng khi retry cùng trạng thái.

#### 3.5.2. Thuật toán kết quả báo cáo

**A. Theo ngày thực tế: Tuần / Tháng / Năm dương lịch / Tùy chọn**
- Kỳ ngày bao gồm fromDate và toDate; chuyển thành khoảng nửa mở [fromDate 00:00, ngày sau toDate 00:00) theo Asia/Ho_Chi_Minh. `cutoffAt = min(periodEndTs, reportAsOfTs)`; reportAsOfTs lấy một lần phía DB/server cho snapshot đọc nhất quán. Dữ liệu chính là trạng thái tại cutoff, không lọc trạng thái theo ngày hiện tại.
- Đối với kỳ có cutoff sau marker: chọn snapshot mới nhất của từng (entity_type, entity_id) ghi trước cutoff theo (occurred_at DESC, id DESC). Không lọc năm, tên hồ sơ hoặc trạng thái trước bước chọn snapshot (tránh giữ bản ghi cũ đã bị phân loại lại/hủy). Kết quả task/subtask chỉ đếm snapshot trạng thái done, mốc hoàn thành thuộc kỳ; subtask có cha cancelled tại cutoff không đếm. Dùng ngày hoàn thành snapshot với dữ liệu chỉ có DATE, không chế timestamp. Bản ghi sự kiện nhóm theo eventDate và trạng thái completed/scheduled/cancelled tại cutoff. Marker và hồ sơ không tính như đầu việc.
- Nếu mở lại trong cùng kỳ và chưa chốt lại, không đếm. Nếu hoàn thành nhiều lần trong cùng kỳ, chọn một kết quả cuối cùng. Nếu chốt kỳ 1 rồi mở lại/chốt kỳ 2, mỗi kỳ có một kết quả (kỳ 2 ghi `isRecompletion`); kỳ gộp đếm một đối tượng một lần, không cộng cơ học các kỳ con. Khi kết thúc kỳ, các thao tác trạng thái/đổi hồ sơ về sau không thay đổi kết quả đã ghi nhận tại cutoff.
- Sự kiện có ngày diễn ra của kỳ A nhưng xác nhận completed sau cutoff A: không sửa ngầm kết quả chốt A. Kỳ xác nhận B liệt kê riêng **Sự kiện xác nhận muộn**, ghi ngày diễn ra và mốc xác nhận, loại khỏi số sự kiện đã diễn ra theo lịch kỳ B. Chỉ liệt kê nếu tại cutoff B vẫn completed, ngày xác nhận thuộc B và ngày diễn ra trước fromDate B. Kỳ gộp nếu chứa cả ngày diễn ra lẫn ngày xác nhận thì đếm một lần trong completedEventsCount, không lặp ở danh sách muộn. Không cho nhập lùi timestamp xác nhận. Với task/subtask, ngày tick server là ngày hoàn thành được ghi nhận. Với ngày kết thúc bằng đúng mốc marker, dùng quy tắc legacy C (marker chưa thuộc khoảng nửa mở).
- Lọc hồ sơ và phân loại dùng snapshot tại cutoff; cây hai cấp tổng hợp trực tiếp + con theo ID, không cộng lại các dòng đã tính; chỉ trình bày nhóm không gắn hồ sơ một lần. Nếu cùng một ID từng có tên khác trong các snapshot của một kỳ, tên nhóm lấy từ snapshot hồ sơ tại cutoff; không truy vấn tên hiện tại cho kỳ cũ.

**B. Theo năm nghiệp vụ**
- `filterKind = 'business_year'`, `fromDate = toDate = null`. Chọn snapshot hiện hành (tới reportAsOfTs) của từng đối tượng trước, sau đó lọc business_year = Y. Công việc con kế thừa năm cha; loại khỏi kết quả hiện hành nếu cha cancelled. Đếm một lần theo ID. Bao gồm công việc năm Y hoàn thành vào năm khác; sự kiện cùng năm nghiệp vụ theo trạng thái hiện hành.
- Đây là **lũy kế năm nghiệp vụ tính đến ngày xem**, có thể thay đổi nếu năm công tác chuyển phân loại hoặc tiếp tục hoàn thành trong tương lai. Không gọi đây là ảnh chụp khóa cuối năm dương lịch. UI ghi rõ mốc asOfDate.

**C. Kỳ trước marker 0006 và giới hạn**
- Chọn snapshot baseline duy nhất theo ID làm nguồn duy nhất cho dữ liệu cũ có thật. Đối với kỳ hoàn toàn trước marker, chỉ có thể xác nhận ngày hoàn thành được lưu tại thời điểm baseline, không chứng minh trạng thái hay phân loại đúng vào cuối kỳ đó; không khôi phục chính xác tình trạng sự kiện scheduled/cancelled thời quá khứ chưa ghi. Giữ kết quả legacy hoàn thành quan sát được ở baseline kể cả sau khi bản ghi nguồn bị mở lại, hủy hoặc chuyển hồ sơ. Không đọc bảng hiện hành làm fallback.
- Với kỳ cắt qua marker, dùng quy tắc A; baseline có thể đóng góp kết quả dựa trên ngày hoàn thành cũ còn hiệu lực tại cutoff, gắn cờ `isLegacyRecord`. Khi có snapshot mới, trạng thái/năm phân loại lấy từ snapshot đó nhưng chỉ gắn cờ legacy cho lần hoàn thành vốn chỉ có DATE hoặc mốc xác nhận sự kiện không biết. Khử trùng theo ID trước đếm; không tạo thêm lần hoàn thành giả từ baseline.
- Không cho truy vấn lịch sử kỳ có cutoff trước marker tự suy luận tiến độ hoặc số sự kiện lên lịch/hủy thời quá khứ: các tổng chưa xác định trả null và UI hiện “Chưa có lịch sử”, không đưa 0 thay cho giá trị chưa biết. Luôn trả `historyCoverage`: historyStartAt, historyStartDate, includesLegacyBaseline, legacyNotice. UI chú thích khi kỳ trước/cắt qua marker hoặc có kết quả legacy: **“Dữ liệu trước ngày bắt đầu nhật ký là ảnh chụp thông tin còn lưu tại thời điểm nâng cấp; lịch sử trạng thái, phân loại và giờ hoàn thành có thể chưa đầy đủ.”**

**D. Ba khối tách biệt (R06)**
1. `periodResults`: kết quả kỳ theo A/B/C, không chứa % tiến độ hiện tại. Sự kiện xác nhận muộn là mục phụ của khối này, không gộp KPI.
2. `activeWorkSnapshot`: đang thực hiện và quá hạn hiện hành; với date_range không biến phạm vi ngày thực tế thành bộ lọc due_date. Với business_year áp dụng đúng Y và phạm vi hồ sơ đang chọn. Nhãn “Tính đến DD/MM/YYYY”.
3. `currentFolderProgress`: tiến độ 5A theo phạm vi hiện hành như khối 2, không suy diễn tiến độ quá khứ. Nhãn “Tiến độ hiện tại · DD/MM/YYYY”.
- Đọc nhất quán cả 03 khối trong một transaction read-only snapshot. Validate ngày, mode, năm, múi giờ và phạm vi hồ sơ; tuần bắt đầu thứ Hai; khoảng tùy chọn tối đa 1827 ngày; trả 400 khi tham số mâu thuẫn hoặc không hợp lệ. Không trả tổng 0 để che lỗi tải dữ liệu.

---

## 4. Thiết kế Dữ liệu, Migration `0006`, Triggers, Locking & Cutover (`07` bảng)

### 4.1. Danh mục 07 Bảng sau Migration `0006`
1. `public.folders` *(mở rộng)*
2. `public.tasks` *(mở rộng)*
3. `public.events` *(mở rộng)*
4. `public.app_sessions` *(giữ nguyên `F06.2`)*
5. `public.auth_rate_limits` *(giữ nguyên `F06.2`)*
6. `public.task_subtasks` *(mới — `D-HTR-03`, `R10`)*
7. `public.work_lifecycle_events` *(mới — `D-HTR-10`, `R07`, append-only)*

### 4.2. Hợp đồng DDL cho Migration `0006` (`YYYYMMDD0006_pcc_folder_task_hierarchy_schema.sql`)

```sql
-- Khung DDL chính thức FINAL v1.1; không chạy trực tiếp. F07.1-A đối chiếu
-- catalog/migration 0001–0005 trước khi hoàn thiện tên constraints/triggers/grants.

-- 1. Mở rộng public.folders (HS-01, HS-02, HS-05, D-HTR-01, D-HTR-02, R01)
ALTER TABLE public.folders
  ADD COLUMN folder_type text NOT NULL DEFAULT 'recurring',
  ADD COLUMN business_year smallint NULL,
  ADD COLUMN status text NOT NULL DEFAULT 'active',
  ADD COLUMN completed_at timestamptz NULL;

ALTER TABLE public.folders
  ADD CONSTRAINT folders_type_check
    CHECK (folder_type IN ('recurring', 'thematic')),
  ADD CONSTRAINT folders_business_year_check
    CHECK (business_year IS NULL OR (business_year >= 2000 AND business_year <= 2100)),
  ADD CONSTRAINT folders_recurring_year_null_check
    CHECK (folder_type <> 'recurring' OR business_year IS NULL),
  ADD CONSTRAINT folders_status_check
    CHECK (status IN ('active', 'completed')),
  ADD CONSTRAINT folders_status_completed_at_check
    CHECK (
      (status = 'completed' AND folder_type = 'thematic' AND completed_at IS NOT NULL)
      OR (status = 'active' AND completed_at IS NULL)
    );

CREATE INDEX idx_folders_type_status ON public.folders (folder_type, status);
CREATE INDEX idx_folders_business_year ON public.folders (business_year);

-- 2. Mở rộng public.tasks (R01, R05, R09, D-HTR-06; giữ nguyên previous_status IN ('not_started','in_progress'))
ALTER TABLE public.tasks
  ADD COLUMN business_year smallint NOT NULL
    DEFAULT EXTRACT(YEAR FROM (now() AT TIME ZONE 'Asia/Ho_Chi_Minh'))::smallint,
  ADD COLUMN completed_at_ts timestamptz NULL,
  ADD COLUMN cancelled_at timestamptz NULL;

-- Backfill an toàn business_year; TUYỆT ĐỐI KHÔNG tạo completed_at_ts giả (R05)
UPDATE public.tasks
   SET business_year = COALESCE(
         EXTRACT(YEAR FROM due_date)::smallint,
         EXTRACT(YEAR FROM (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh'))::smallint
       );

ALTER TABLE public.tasks
  DROP CONSTRAINT tasks_status_check,
  DROP CONSTRAINT tasks_status_completed_at_check;

ALTER TABLE public.tasks
  ADD CONSTRAINT tasks_business_year_check
    CHECK (business_year >= 2000 AND business_year <= 2100),
  ADD CONSTRAINT tasks_status_check
    CHECK (status IN ('not_started', 'in_progress', 'done', 'cancelled')),
  ADD CONSTRAINT tasks_status_timestamps_check
    CHECK (
      (status = 'done' AND completed_at IS NOT NULL AND cancelled_at IS NULL
       AND (completed_at_ts IS NULL OR (completed_at_ts AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = completed_at))
      OR (status = 'cancelled' AND completed_at IS NULL AND completed_at_ts IS NULL AND cancelled_at IS NOT NULL)
      OR (status IN ('not_started', 'in_progress') AND completed_at IS NULL AND completed_at_ts IS NULL AND cancelled_at IS NULL)
    );

CREATE INDEX idx_tasks_business_year ON public.tasks (business_year);
CREATE INDEX idx_tasks_status_due_date ON public.tasks (status, due_date);

-- 3. Mở rộng public.events (R01, R09: thêm 'cancelled' & cancelled_at)
ALTER TABLE public.events
  ADD COLUMN business_year smallint NOT NULL
    DEFAULT EXTRACT(YEAR FROM (now() AT TIME ZONE 'Asia/Ho_Chi_Minh'))::smallint,
  ADD COLUMN cancelled_at timestamptz NULL;

UPDATE public.events
   SET business_year = EXTRACT(YEAR FROM event_date)::smallint;

ALTER TABLE public.events
  DROP CONSTRAINT events_status_check;

ALTER TABLE public.events
  ADD CONSTRAINT events_business_year_check
    CHECK (business_year >= 2000 AND business_year <= 2100),
  ADD CONSTRAINT events_status_check
    CHECK (status IN ('scheduled', 'completed', 'cancelled')),
  ADD CONSTRAINT events_status_cancelled_at_check
    CHECK (
      (status = 'cancelled' AND cancelled_at IS NOT NULL)
      OR (status IN ('scheduled', 'completed') AND cancelled_at IS NULL)
    );

CREATE INDEX idx_events_business_year ON public.events (business_year);

-- Kiểm tra dữ liệu và constraints hiện hữu; không tự sửa năm ngoài phạm vi
-- 2000–2100 hoặc tên rỗng. Nếu phát hiện blocker dữ liệu, báo Owner.

-- 4. Bảng mới public.task_subtasks (D-HTR-03, D-HTR-06, R10: due_date NOT NULL)
CREATE TABLE public.task_subtasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE RESTRICT,
  title text NOT NULL,
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'open',
  completed_at timestamptz NULL,
  cancelled_at timestamptz NULL,
  position integer NOT NULL DEFAULT 0,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  client_request_id uuid NOT NULL UNIQUE,
  CONSTRAINT task_subtasks_title_not_blank_check
    CHECK (char_length(btrim(title)) > 0 AND char_length(title) <= 300),
  CONSTRAINT task_subtasks_notes_length_check
    CHECK (char_length(notes) <= 2000),
  CONSTRAINT task_subtasks_position_check
    CHECK (position >= 0),
  CONSTRAINT task_subtasks_status_check
    CHECK (status IN ('open', 'done', 'cancelled')),
  CONSTRAINT task_subtasks_status_timestamps_check
    CHECK (
      (status = 'open' AND completed_at IS NULL AND cancelled_at IS NULL)
      OR (status = 'done' AND completed_at IS NOT NULL AND cancelled_at IS NULL)
      OR (status = 'cancelled' AND completed_at IS NULL AND cancelled_at IS NOT NULL)
    )
);

CREATE INDEX idx_task_subtasks_task_id_position
  ON public.task_subtasks (task_id, position, created_at);
CREATE INDEX idx_task_subtasks_status_due_date
  ON public.task_subtasks (status, due_date);
CREATE INDEX idx_task_subtasks_completed_at
  ON public.task_subtasks (completed_at)
  WHERE status = 'done';

-- 5. Nhật ký vòng đời nội bộ; ID tăng đơn điệu dùng để phân xử khi timestamp trùng.
CREATE TABLE public.work_lifecycle_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  parent_entity_id uuid NULL,
  event_type text NOT NULL,
  occurred_at timestamptz NOT NULL,
  entity_created_at timestamptz NULL,
  is_legacy boolean NOT NULL DEFAULT false,
  effective_date date NULL, -- Ngày hoàn thành task/subtask hoặc ngày diễn ra sự kiện
  completed_at_ts timestamptz NULL, -- NULL nếu thông tin thực tế chỉ có DATE
  event_completed_at timestamptz NULL, -- Mốc xác nhận sự kiện, NULL nếu legacy chưa biết
  business_year smallint NULL,
  title_snapshot text NOT NULL,
  parent_title_snapshot text NULL,
  parent_status_snapshot text NULL,
  folder_id_snapshot uuid NULL,
  folder_name_snapshot text NULL,
  root_folder_id_snapshot uuid NULL,
  root_folder_name_snapshot text NULL,
  folder_type_snapshot text NULL,
  previous_status text NULL,
  next_status text NULL,
  CONSTRAINT wle_entity_type_check
    CHECK (entity_type IN ('system','folder','task','subtask','event')),
  CONSTRAINT wle_event_type_check
    CHECK (event_type IN ('history_started','baseline','created','completed',
                          'reopened','cancelled','restored','reclassified','snapshot_updated')),
  CONSTRAINT wle_marker_check
    CHECK ((entity_type = 'system') = (event_type = 'history_started')),
  CONSTRAINT wle_baseline_check
    CHECK (is_legacy = (event_type = 'baseline')),
  CONSTRAINT wle_title_check CHECK (char_length(btrim(title_snapshot)) > 0),
  CONSTRAINT wle_business_year_check
    CHECK (business_year IS NULL OR business_year BETWEEN 2000 AND 2100),
  CONSTRAINT wle_folder_type_check
    CHECK (folder_type_snapshot IS NULL OR folder_type_snapshot IN ('recurring','thematic')),
  CONSTRAINT wle_item_snapshot_check
    CHECK (entity_type IN ('system','folder') OR business_year IS NOT NULL),
  CONSTRAINT wle_status_check CHECK (
    (entity_type = 'system' AND next_status IS NULL) OR
    (entity_type = 'folder' AND next_status IS NOT NULL AND next_status IN ('active','completed')) OR
    (entity_type = 'task' AND next_status IS NOT NULL AND next_status IN ('not_started','in_progress','done','cancelled')) OR
    (entity_type = 'subtask' AND next_status IS NOT NULL AND next_status IN ('open','done','cancelled')) OR
    (entity_type = 'event' AND next_status IS NOT NULL AND next_status IN ('scheduled','completed','cancelled'))
  )
);

CREATE UNIQUE INDEX idx_wle_history_marker
  ON public.work_lifecycle_events (event_type) WHERE event_type = 'history_started';
CREATE UNIQUE INDEX idx_wle_baseline_entity
  ON public.work_lifecycle_events (entity_type, entity_id) WHERE event_type = 'baseline';
CREATE INDEX idx_wle_entity_occurred
  ON public.work_lifecycle_events (entity_type, entity_id, occurred_at DESC, id DESC);
CREATE INDEX idx_wle_occurred_at ON public.work_lifecycle_events (occurred_at);

-- Sau backfill, migration ghi marker và snapshot baseline đúng §3.5.1.
-- SQL INSERT ... SELECT phải căn cứ tên cột thực tế của 0001–0005.
-- Không ghi completed_at_ts giả. Không sao chép thông tin Auth vào lịch sử.
-- RLS, grants, constraints bổ sung, guard và rollback phải được triển khai
-- và xác minh trong F07.1-A theo §4.3–4.5; đoạn này không phải migration chạy độc lập.
```

### 4.3. Danh mục Triggers cần xác minh & Ma trận Quyền Bảo mật (`R12`, `D-HTR-10`)

| Trigger & Bảng | Hàm PL/pgSQL (`SET search_path = public, pg_catalog`) | Bất biến thực thi ở PostgreSQL |
| :--- | :--- | :--- |
| `trg_folders_hierarchy_rules` (`BEFORE INSERT OR UPDATE` trên `folders`) | `enforce_folder_hierarchy_rules()` | (1) 2 cấp & `parent_id` bất biến; (2) Chặn tạo con dưới cha `completed`; (3) Chặn tạo con `recurring` dưới cha `thematic`; (4) Chặn đổi cha `recurring → thematic` khi còn con `recurring`; (5) Chặn mở lại con khi cha `completed`; (6) Khi `active → completed`: xác minh `0` con chuyên đề `active`, `0` task `not_started`/`in_progress`, `0` subtask `open` thuộc task `status <> 'cancelled'`, `0` event `scheduled` (`D-HTR-02` + `R09`). |
| `trg_tasks_lifecycle_guards` (`BEFORE INSERT OR UPDATE` trên `tasks`) | `enforce_task_lifecycle_guards()` | (1) Chặn gắn mới / chuyển `folder_id` vào hồ sơ `completed`; (2) Chặn mở lại/khôi phục từ `done`/`cancelled` sang `not_started`/`in_progress` khi hồ sơ đang `completed` (`R09`); (3) Chặn chuyển `status → 'done'` nếu còn $\ge 1$ `task_subtasks` có `status = 'open'` (`R08`); (4) Chặn nhảy thẳng `cancelled → done` khi không đi qua luồng khôi phục hợp lệ. |
| `trg_events_lifecycle_guards` (`BEFORE INSERT OR UPDATE` trên `events`) | `enforce_event_lifecycle_guards()` | (1) Khóa sửa `event_date`/`is_all_day`/`start_time`/`end_time` khi `OLD.status IN ('completed', 'cancelled')`; (2) Chặn gắn mới / chuyển `folder_id` vào hồ sơ `completed`; (3) Chặn khôi phục `completed`/`cancelled → scheduled` khi hồ sơ đang `completed` (`R09`). |
| `trg_task_subtasks_immutable_and_updated_at` (`BEFORE UPDATE` trên `task_subtasks`) | `enforce_immutable_identity_and_touch_updated_at()` | Bảo vệ `id`, `created_at` bất biến, tự cập nhật `updated_at`. |
| `trg_task_subtasks_parent_guards` (`BEFORE INSERT OR UPDATE` trên `task_subtasks`) | `enforce_task_subtask_parent_guards()` | (1) Chặn đổi `task_id`; (2) Chặn `INSERT` hoặc thay đổi thực chất trên dòng con khi công việc lớn có `status IN ('done', 'cancelled')` (`R04`, `R09`). |
| `trg_wle_append_only` (`BEFORE UPDATE OR DELETE` trên `work_lifecycle_events`) | `enforce_work_lifecycle_events_append_only()` | Chặn tuyệt đối `UPDATE` và `DELETE` trên bảng lịch sử (`ERRCODE = '23514'`). |

**Các guard bổ sung:** Áp dụng phạm vi hồ sơ/tổ tiên đã đóng ở §3.2 cho toàn bộ thao tác ghi, khóa đúng tập hàng ở §4.4; trigger không được chỉ đọc trạng thái rồi cho ghi mà không bảo vệ cạnh tranh. Ma trận trạng thái và timestamp phải được áp dụng ở API và các guard DB tương ứng. Tái sử dụng trigger baseline khi phù hợp, không tạo trigger trùng; 06 trigger là nhóm chức năng F07, không phải cam kết tổng số trigger toàn schema. Không cấp EXECUTE trực tiếp cho các role công khai; kiểm chứng RLS & grants thực tế kể cả identity sequence, quyền schema và quyền kế thừa. Nhật ký chỉ do repository tin cậy ghi (migration ghi baseline); runtime chỉ được append snapshot nghiệp vụ, không cho các request client cung cấp nội dung nhật ký hoặc marker. Việc append-only bảo vệ khỏi thay đổi của runtime, không phải bảo đảm chống giả mạo bởi DB administrator hoặc runtime credential bị lộ.

**Ma trận Quyền & RLS trên `pcc_app_runtime` (07 bảng — `0` quyền và `0` policy cho `PUBLIC`, `anon`, `authenticated`):**

| Bảng | RLS | Quyền `pcc_app_runtime` | Ghi chú |
| :--- | :---: | :--- | :--- |
| `public.folders` | Bật | `SELECT, INSERT, UPDATE` | Bảo toàn `NO_DELETE` |
| `public.tasks` | Bật | `SELECT, INSERT, UPDATE` | Bảo toàn `NO_DELETE` |
| `public.events` | Bật | `SELECT, INSERT, UPDATE` | Bảo toàn `NO_DELETE` |
| `public.task_subtasks` | Bật | `SELECT, INSERT, UPDATE` | Bảo toàn `NO_DELETE` |
| `public.work_lifecycle_events` | Bật | **`SELECT, INSERT` ONLY** | **KHÔNG `UPDATE`, KHÔNG `DELETE`, KHÔNG `TRUNCATE`** |
| `public.app_sessions` | Bật | `SELECT, INSERT, UPDATE` *(giữ nguyên `0004`)* | Không đổi `F06.2` |
| `public.auth_rate_limits` | Bật | `SELECT, INSERT, UPDATE` *(giữ nguyên `0004`)* | Không đổi `F06.2` |

### 4.4. Transaction và tính nhất quán

Áp dụng cho mọi ghi nghiệp vụ qua API, kể cả ghi tạo/sửa/tick/đóng/mở/chuyển hồ sơ, ghi lan truyền snapshot. Cho ứng dụng cá nhân nhỏ, chọn cơ chế đơn giản: một transaction lock cấp ứng dụng trong PostgreSQL (transaction-scoped advisory lock với một khóa cố định được tài liệu hóa) cho tất cả luồng ghi nghiệp vụ F07; không áp khóa này lên Auth/rate-limit hoặc đọc báo cáo. Mục đích giảm rủi ro race và deadlock trong các thao tác chéo bảng, không dùng khóa in-memory. Đặt timeout hữu hạn, rollback toàn bộ khi lỗi và báo lỗi retry phù hợp. Mọi đường ghi qua repository lấy khóa chung trước khi phát sinh khóa hàng. Trigger guard không được lấy khóa chung muộn sau khi một hàng đã bị khóa rồi tạo chu trình chờ; nếu cần dùng khóa chung tại DB, thiết kế vị trí lấy khóa trước statement ghi và kiểm thử. Kiểm chứng riêng các guard tầng DB bằng runtime; không coi test qua API là bằng chứng cho guard trực tiếp. Không tuyên bố chống deadlock tuyệt đối với truy vấn ngoài contract.

Trình tự của repository:
1. BEGIN; xác thực phiên hợp lệ trong transaction ghi theo baseline; lấy transaction lock chung trước khóa hàng nghiệp vụ.
2. Đọc/khóa tất cả hàng hồ sơ liên quan (nguồn, đích, tổ tiên, các con của hồ sơ đóng) theo ID tăng dần; khóa task theo ID tăng dần; khóa subtask/event theo ID tăng dần. Kiểm tra lại quan hệ nếu đã đọc trước khi khóa; nếu không khớp trả 409 CONCURRENT_MODIFICATION hoặc retry có giới hạn. Khóa FOR UPDATE đối tượng ghi/đóng; FOR SHARE đối tượng chỉ kiểm tra.
3. Kiểm tra idempotency, trạng thái hồ sơ và task, ràng buộc nghiệp vụ; ghi thay đổi, tính lại cha, ghi snapshot đối tượng và phụ thuộc trong cùng transaction. Lấy mốc thao tác sau khi đã khóa. Không gọi dịch vụ bên ngoài trong transaction nghiệp vụ.
4. COMMIT; khi lỗi rollback cả nghiệp vụ lẫn lịch sử. Đọc dashboard/report dùng snapshot nhất quán.
5. Kiểm chứng đa kết nối tình huống đóng hồ sơ đối đầu với tạo/chuyển/khôi phục, tick cuối cùng đồng thời, reclassify cha đối đầu với tick, retry sau timeout và lỗi chèn log. Không bỏ sót khóa/trigger để vượt guard. Dùng hành vi đã kiểm chứng làm căn cứ, không suy diễn từ tên trigger.

### 4.5. Rollback và chuyển đổi môi trường

**Pre-flight 0006_down:** Chỉ dùng trên DB dùng riêng/DB thử nghiệm được xác nhận; không chạy rollback phá hủy trên DB có nghiệp vụ thật. Script chạy trong transaction độc quyền đủ để kiểm tra và loại trừ thay đổi đồng thời, hủy trước mọi DROP nếu:
- Có subtask; có lịch sử ngoài marker và baseline; có task/event mới hoặc cập nhật sau baseline; có hồ sơ mới hoặc cập nhật sau baseline. So sánh timestamp/ID và snapshot cần thiết, không chỉ đếm dòng.
- Có hồ sơ thematic/completed hoặc business_year khác NULL; có task/event cancelled hoặc completed_at_ts khác NULL; có business_year khác quy tắc backfill gốc; dữ liệu/trạng thái không thể biểu diễn bằng baseline 0005.
- Không chứng minh được baseline và môi trường an toàn. Marker và baseline do migration tạo, tự chúng không là dữ liệu phát sinh sau migration, vì thế DB thử nghiệm sạch với dữ liệu cũ vẫn kiểm được trường hợp down hợp lệ. Không xóa nhật ký từng phần; sau khi guard PASS mới gỡ trigger và các đối tượng 0006, khôi phục các constraints, trigger functions, privileges 0005; kiểm thử checksum/row count và toàn bộ tính chất dữ liệu cũ.
- DB dùng thật sau khi chuyển đổi, ưu tiên sửa tiến (forward fix). Chỉ khôi phục backup với phê duyệt riêng và xác định mất dữ liệu sau thời điểm backup; không rollback deployment cũ trên schema mới.

**Cutover trước migration, không chờ đến lúc có dữ liệu mới:**
- F07.1-A kiểm thử DB disposable/local. F07.1-C chỉ áp dụng lên Supabase staging/Preview biệt lập đã được Owner xác nhận không dùng chung DB hoạt động cũ. Nếu chỉ có một Supabase đang phục vụ Owner, giữ F07.1-C ở trạng thái DEFERRED TO CUTOVER; dùng database biệt lập cho F07.2–F07.4. Không áp 0006 sớm lên DB dùng thật làm gián đoạn baseline hoặc tạo khoảng trống lịch sử.
- Với DB đang hoạt động: chuẩn bị build F07 đầy đủ đã PASS trên DB biệt lập, kế hoạch bảo trì, backup có kiểm chứng phạm vi/quy trình khôi phục, danh sách deployment/URL/pool sử dụng DB. Owner phê duyệt riêng migration và deploy.
- Trước khi chạy 0006: tắt traffic nghiệp vụ và ngừng ghi từ tất cả deployment cũ; bảo đảm request đang chạy hoàn thành hoặc dừng an toàn. Xoay credential runtime, cập nhật chỉ deployment F07 tương ứng; chấm dứt/thu hồi kết nối cũ đã xác thực kể cả pool theo cơ chế được môi trường hỗ trợ, kiểm chứng cũ không đọc hoặc ghi được. Không coi đổi mật khẩu, đổi PIN, đổi alias hoặc logout là đủ nếu kết nối cũ còn hiệu lực. Nếu không chứng minh được cách cô lập thì STOP.
- Dùng credential migration độc lập (không cấp lên Vercel), chạy 0006 nguyên tử, kiểm chứng baseline, 07 bảng, grants, RLS, guards và marker. Gắn credential mới cho F07, thu hồi phiên cũ theo chính sách, kiểm thử schema/HTTPS/API smoke; chỉ mở traffic sau PASS. Không lưu secret hoặc backup dữ liệu thật trong repo/báo cáo.
- Nếu một bước thất bại: giữ maintenance, không tự rollback/xoay thêm/deploy ngoài ủy quyền; báo trạng thái dữ liệu và phương án forward fix hoặc khôi phục.

---

## 5. Thiết kế API Contract (Kế thừa `F06.3-A`)

Toàn bộ API nghiệp vụ sau `enforceSameOriginCsrf` + `requireAuth` (PIN 06 số, phiên cố định 24 giờ), không có `DELETE`, xác thực lại phiên trong transaction ghi, idempotency bằng `clientRequestId` (UUID) cho mọi `POST` tạo mới. Không tự retry toggle mù; dùng trạng thái đích. POST tạo mới replay cùng ID/cùng payload đã chuẩn hóa phải trả tài nguyên đã tạo kể cả nếu cha/hồ sơ đã đổi trạng thái; khác payload trả 409. Nhật ký chỉ ghi thay đổi thực chất đã thành công.

### 5.1. DTO & Route Hiện có (Mở rộng)
- **`FolderDto`:** bổ sung `folderType: 'recurring' | 'thematic'`, `businessYear: number | null`, `status: 'active' | 'completed'`, `completedAt: string | null`.
- **`TaskDto`:** `status: 'not_started' | 'in_progress' | 'done' | 'cancelled'`, `previousStatus: 'not_started' | 'in_progress'`, bổ sung `businessYear: number`, `completedAtTs: string | null`, `cancelledAt: string | null`.
- **`CalendarEventDto`:** `status: 'scheduled' | 'completed' | 'cancelled'`, bổ sung `businessYear: number`, `cancelledAt: string | null`.
- **`TaskSubtaskDto` (mới):** `{ id, taskId, title, dueDate: string /* NOT NULL — R10 */, status: 'open' | 'done' | 'cancelled', completedAt, cancelledAt, position, notes, createdAt, updatedAt }`.
- **`GET /api/dashboard`:** Snapshot `REPEATABLE READ` gồm `{ folders, tasks, subtasks, events, serverToday }`.
- **`POST /api/folders`, `PATCH /api/folders/:id`:** Bổ sung `folderType`, `businessYear` (`recurring => businessYear === null`). Ghi `reclassified` nếu đổi `folderType`/`businessYear`.
- **`POST /api/folders/:id/complete`:** Khóa `FOR UPDATE`, chặn cứng **`409 FOLDER_HAS_OPEN_ITEMS`** kèm `{ openChildThematicFoldersCount, openTasksCount, openActiveSubtasksCount, scheduledEventsCount }`. Ghi `work_lifecycle_events` (`completed`).
- **`POST /api/folders/:id/reopen`:** Chặn `409 PARENT_FOLDER_COMPLETED` nếu cha chuyên đề đang `completed`. Ghi `work_lifecycle_events` (`reopened`).
- **`POST /api/tasks`, `PATCH /api/tasks/:id`, `POST /api/tasks/:id/toggle` (legacy; UI F07 dùng PATCH trạng thái đích, không retry toggle):**
  - Bổ sung `businessYear` (`R01`), hỗ trợ `status: 'cancelled'` và khôi phục theo bảng `T7`/`T8` (`R09`).
  - **Không có `completeOpenSubtasks` (`R08`):** chuyển `status → 'done'` hoặc `toggle` khi còn subtask `open` trả **`409 TASK_HAS_OPEN_SUBTASKS`**; `toggle` trên task `cancelled` trả **`409 TASK_CANCELLED`**.
  - `POST /api/tasks/:id/restore`: khôi phục công việc lớn từ `cancelled` theo bảng `T8` (chặn `409 FOLDER_COMPLETED` nếu hồ sơ đã đóng).
  - Ghi `work_lifecycle_events` cho `completed`, `reopened`, `cancelled`, `restored`, `reclassified`.
- **`POST /api/events`, `PATCH /api/events/:id`:** Bổ sung `businessYear` (`R01`), hỗ trợ `status: 'cancelled'` và khôi phục về `scheduled` (chặn `409 FOLDER_COMPLETED` nếu hồ sơ đã đóng — `R09`). Ghi `work_lifecycle_events`.

### 5.2. Nhóm Route Công việc con — Trạng thái Đích Tường minh (Không dùng Endpoint Toggle Mù)
| Method & Path | Payload & Quy tắc Idempotent |
| :--- | :--- |
| **`POST /api/tasks/:taskId/subtasks`** | `{ title, dueDate, notes?, position?, clientRequestId }` — `dueDate` (`YYYY-MM-DD`) **bắt buộc (`R10`)**. Khóa `FOR UPDATE` `parentTask`: chặn `404`, **`409 PARENT_TASK_COMPLETED`** (`R04`), **`409 PARENT_TASK_CANCELLED`** (`R09`). Idempotent qua `clientRequestId`. Trả `201/200 { ok: true, data: { subtask, parentTask } }`. |
| **`PATCH /api/subtasks/:id`** | `{ title?, dueDate?, status?, position?, notes? }` — `status` (khi truyền) là **trạng thái đích tường minh** (`'open' \| 'done' \| 'cancelled'`). Validate `dueDate` không được `null`/rỗng (`R10`).<br>• **Chống retry/double-submit đảo ngược:** Nếu chỉ truyền `status` và `existing.status === payload.status` → trả **`200 OK` no-op** ngay (kể cả khi `parentTask` vừa tự chuyển `done` ở lần gửi đầu).<br>• Ngược lại: chặn `409 PARENT_TASK_COMPLETED` (`R04`) / `409 PARENT_TASK_CANCELLED` (`R09`); thực hiện `T1`/`T2`/`T4`/`T4b`, tự đồng bộ `parentTask` (`D-HTR-04`/`R03`), ghi `work_lifecycle_events` trong cùng transaction, trả `200 { ok: true, data: { subtask, parentTask } }`. |

### 5.3. Route Báo cáo Định kỳ (`GET /api/reports/summary`)
- **Query:** `periodType=week|month|year|custom`, `from`, `to`, `businessYear`, `yearMode=business|calendar`, `folderId`, `folderType=all|recurring|thematic`, `includeCompletedFolders=true|false`.
- **Phản hồi chuẩn (`R06`, `R07`, `R13`):**
  ```ts
  export interface PeriodicReportDto {
    period:
      | {
          filterKind: 'date_range';
          periodType: 'week' | 'month' | 'year' | 'custom';
          yearMode: 'calendar' | null;
          businessYear: null;
          fromDate: string;
          toDate: string;
          isPastPeriod: boolean;
          label: string;
        }
      | {
          filterKind: 'business_year';
          periodType: 'year';
          yearMode: 'business';
          businessYear: number;
          fromDate: null;
          toDate: null;
          isPastPeriod: boolean;
          label: string;
        };
    asOfDate: string;
    reportAsOfTs: string;
    cutoffAt: string; // mốc đọc lịch sử; với năm nghiệp vụ là reportAsOfTs
    historyCoverage: {
      historyStartAt: string;   // Timestamp marker history_started, server
      historyStartDate: string; // YYYY-MM-DD, Asia/Ho_Chi_Minh
      includesLegacyBaseline: boolean;
      legacyNotice: string | null;
    };
    // Lớp 1: Kết quả hoàn thành / diễn ra TRONG KỲ từ work_lifecycle_events (+ snapshot legacy khử trùng)
    periodResults: {
      summary: {
        completedTasksCount: number;
        completedSubtasksCount: number;
        completedEventsCount: number;
        scheduledEventsInPeriodCount: number | null; // null nếu legacy không đủ bằng chứng
        cancelledEventsInPeriodCount: number | null; // null nếu legacy không đủ bằng chứng
        lateConfirmedEventsCount: number | null; // null nếu không đủ lịch sử; không cộng completedEventsCount
      };
      byFolder: FolderPeriodResultNodeDto[]; // Cây 2 cấp theo snapshot root_folder / folder tại mốc cutoff
      unassigned: FolderPeriodResultBucketDto;
      details: {
        completedTasks: ReportCompletedTaskDto[];       // có isRecompletion, isLegacyRecord, completedAt, completedAtTs
        completedSubtasks: ReportCompletedSubtaskDto[]; // có parentTitleSnapshot, isRecompletion
        events: ReportEventItemDto[];
        lateConfirmedEvents: ReportEventItemDto[]; // ngày diễn ra + mốc xác nhận
      };
    };
    // Lớp 2: Đang thực hiện & quá hạn TÍNH ĐẾN asOfDate (tách hẳn Lớp 1)
    activeWorkSnapshot: {
      asOfDate: string;
      inProgressTasksCount: number;
      openOverdueLeafCount: number;
      inProgressTasks: ReportActiveTaskDto[];
      overdueLeafItems: ReportOverdueLeafDto[];
    };
    // Lớp 3: Tiến độ hiện tại theo Hồ sơ 5A TÍNH ĐẾN asOfDate (tách hẳn Lớp 1)
    currentFolderProgress: {
      asOfDate: string;
      nodes: FolderCurrentProgressNodeDto[];
    };
  }
  ```

---

## 6. Thiết kế UI/UX & Tương thích `PCC UI/UX Design Baseline v1.0` (iPad mini 7)

Tuân thủ tuyệt đối `PCC UI/UX Design Baseline v1.0` (`Plus Jakarta Sans`, input `>= 16px`, vùng chạm `>= 44×44px`, nút Footer `48px`, WCAG AA `Emerald 700` / `Amber 700`, Native CSS Motion `420/350ms` & `350ms` progress bar, không backdrop blur, `0` dependency mới, `0` horizontal overflow ở **`1133×744`** và **`744×1133`**):

- **`DashboardHeader` (`D-HTR-08`, `HS-02`):** Segmented switch **`Tổng quan | Báo cáo`** (`min-h-[44px]`) và bộ chọn **Năm nghiệp vụ** (`Năm 2026 ▾` / `Tất cả`, `min-h-[44px]`); 1 hàng gọn trên `1133px`, 2 hàng cân đối trên `744px`.
- **`TaskPanel` & `TaskRow` (`CV-04`, `CV-05`, `R02`, `R08`, `R11`):**
  - Công việc lớn có công việc con hiển thị `X/Y việc con · P%` + thanh tiến độ mỏng; khi còn việc con `open`, không cho tick chốt nhanh dòng cha mà mở `TaskDetailDrawer` để xác nhận từng việc con (`R08`); nếu hạn cha quá hạn luôn giữ badge đỏ `Quá hạn DD/MM` (`R02`).
  - Tại `Hôm nay`, `Sắp đến hạn` và lọc KPI 1 / KPI 3: hiển thị đúng tập đơn vị $U_{\text{today}}$ / $O_{\text{leaf+R02}}$ (`R11`). Checkbox công việc con gửi `PATCH /api/subtasks/:id` với trạng thái đích tường minh (`status: isCurrentlyDone ? 'open' : 'done'`), khóa theo `inFlightSubtaskIds` khi đang lưu.
- **`FolderProgressPanel` & `FolderDetailDrawer` (`HS-01`, `HS-05`, `HS-06`, `D-HTR-02`, `D-HTR-05`):**
  - Phân biệt gọn `Thường xuyên` / `Chuyên đề` / `Đã kết thúc`; hiển thị tiến độ `5A` (`X/Y công việc · P%`) kèm chỉ số phụ `M/N việc con` và sự kiện.
  - Footer `FolderDetailDrawer` chuyên đề `active`: **`Kết thúc hồ sơ`** (`Emerald 700`) + **`Chỉnh sửa`**; khi còn mục mở hiển thị bảng kê inline các mục cần xử lý trước (`D-HTR-02`).
- **`EventDetailDrawer` (`R01`, `R09`):** Giữ bố cục 2 cột đã triển khai ở `f6478d3`: ô ngày hiển thị năm, DD/MM, thứ; thời gian chữ lớn đậm, trạng thái/quan trọng theo dữ liệu, tên sự kiện và thời lượng; các label nhỏ có icon nằm trên thông tin, không hiện ngày tạo. Bổ sung `Năm nghiệp vụ` trong chế độ Sửa và thao tác **`Hủy sự kiện`** (xác nhận inline, chuyển `cancelled` cho sự kiện không diễn ra) / **`Khôi phục`**.
- **`WeeklyCalendar` và form sự kiện:** Ngày được chọn giữ kiểu hiện tại; ngày hôm nay chỉ in đậm con số kèm gạch chân nhẹ khoảng 3px, không chiếm vùng số lượng sự kiện/công việc; hai trạng thái kết hợp không đổi layout. Sự kiện mới có giờ mặc định thời lượng 60 phút; thay đổi giờ bắt đầu tự cộng 60 phút để gợi ý giờ kết thúc, cho sửa giờ kết thúc và kiểm tra giới hạn một ngày theo baseline; không tự đổi sang sự kiện qua ngày.
- **`TaskDetailDrawer` (`CV-01`–`CV-04`, `R03`–`R05`, `R08`, `R10`):**
  - Vô hiệu nút `Hoàn thành` công việc lớn khi còn việc con `open` (`R08`).
  - Form `+ Thêm công việc con`: bắt buộc cả tiêu đề (`16px`) và hạn `.pcc-native-dt-input` (`R10`, gợi ý sẵn hạn cha hoặc `today`).
  - Hiển thị các việc con đã hủy trong nhóm thu gọn `"Đã hủy (K)"` kèm nút **`Khôi phục`** (`T4b`).
  - Khi `task.status === 'done'` (`R04`): khóa form thêm & thao tác con, hiện thông báo kèm nút **`Mở lại công việc`**.
  - Hiển thị thời điểm hoàn thành tuân thủ `R05`: `DD/MM/YYYY · HH:mm` nếu `completed_at_ts !== null`; chỉ `DD/MM/YYYY` cho dữ liệu cũ (`completed_at_ts === null`).
- **Chế độ `Báo cáo` (`D-HTR-08`, `R06`, `R07`, `R13`):**
  - Thanh lọc `Tuần | Tháng | Năm | Tùy chọn`; khi chọn `Năm` mặc định **`Năm nghiệp vụ YYYY (không giới hạn ngày dương lịch)`** (`R13`), có nút chuyển `Năm dương lịch`.
  - Gắn nhãn “Kết quả tại cuối kỳ” cho kỳ lịch sử; năm nghiệp vụ ghi “Lũy kế tính đến DD/MM/YYYY”. Sự kiện xác nhận muộn hiển thị nhóm phụ có ngày diễn ra và ngày xác nhận, không gộp tổng.
  - Hiển thị rõ **03 khối tách biệt (`R06`)**: (1) **Kết quả hoàn thành trong kỳ** (kèm chú thích `legacyNotice` nếu có dữ liệu trước `0006` — `R07`), (2) **Đang thực hiện & Quá hạn (`Tính đến DD/MM/YYYY`)**, (3) **Tiến độ hiện tại theo Hồ sơ (`Tính đến DD/MM/YYYY`)**.

---

## 7. Tiêu chí Nghiệm thu (Acceptance Criteria — Đầy đủ `HS`, `CV`, `R01` – `R13`)

| Mã AC | Liên kết | Điều kiện đạt cụ thể & kiểm chứng được |
| :--- | :---: | :--- |
| **AC-HS-01** | `HS-01` | Phân biệt `recurring` và `thematic`; DB chặn con `recurring` dưới cha `thematic` và chặn `business_year` khác `NULL` trên `recurring`. |
| **AC-HS-02** | `HS-02`, `D-HTR-01` | Chuyên đề hỗ trợ năm `YYYY` hoặc `Liên năm` (`NULL`); lọc năm `Y` chính xác và hiện nhắc nhẹ việc tồn năm `Y - 1`. |
| **AC-HS-03** | `HS-03` | Công việc & sự kiện liên kết đúng hồ sơ lớn/con; chặn gán mới vào hồ sơ chuyên đề `completed` ở cả API và DB trigger. |
| **AC-HS-04** | `HS-04` | Báo cáo trả đúng số liệu cho 4 chế độ `Tuần`, `Tháng`, `Năm`, `Tùy chọn` theo `Asia/Ho_Chi_Minh`. |
| **AC-HS-05** | `HS-05`, `D-HTR-02` | Chặn cứng (`409 FOLDER_HAS_OPEN_ITEMS` + DB trigger) khi kết thúc hồ sơ chuyên đề còn mục mở; chỉ chốt khi cả 04 bộ đếm = `0`, bảo toàn lịch sử đã ghi nhận (giới hạn dữ liệu cũ theo §3.5) và hỗ trợ `Mở lại`. |
| **AC-HS-06** | `HS-06`, `D-HTR-05` | Hồ sơ lớn tổng hợp không trùng lặp hồ sơ con; `%` theo `5A`, kèm chỉ số phụ riêng `M/N việc con` và sự kiện. |
| **AC-CV-01** | `CV-01`, `D-HTR-03` | `public.task_subtasks` lưu tối đa 02 cấp; `task_id` bất biến. |
| **AC-CV-02** | `CV-02`, `R10` | Mỗi công việc con bắt buộc có `due_date` riêng (`NOT NULL` ở DB, API và UI). |
| **AC-CV-03** | `CV-03`, `D-HTR-06` | Checklist gửi trạng thái đích tường minh (`PATCH /api/subtasks/:id { status }`), idempotent khi retry/double-submit (không đảo ngược ngoài ý muốn), ghi `completed_at` (`timestamptz`) phía server. |
| **AC-CV-04** | `CV-04`, `D-HTR-04` | `%` công việc lớn tự tính đúng (không trọng số, loại `cancelled`); tự hoàn thành công việc lớn khi toàn bộ việc con hợp lệ ($\ge 1$) đã `done`. |
| **AC-CV-05** | `CV-05`, `D-HTR-07` | Công việc con `Hôm nay`, `Quá hạn`, `Sắp đến hạn` hiển thị trên Dashboard và `WeeklyCalendar`/`WeeklyAgenda`, xác nhận trực tiếp được và mở đúng `TaskDetailDrawer`. |
| **AC-CV-06** | `CV-06` | Báo cáo định kỳ tổng hợp đúng số lượng và chi tiết công việc con hoàn thành trong kỳ (kèm tên công việc lớn, hồ sơ, thời điểm). |
| **AC-R01** | `R01` | Hồ sơ thường xuyên luôn `business_year = NULL` xuyên suốt nhiều năm; công việc và sự kiện mang `business_year` riêng và lọc chính xác theo năm nghiệp vụ. |
| **AC-R02** | `R02` | Công việc lớn quá hạn có mọi việc con chưa đến hạn **vẫn đóng góp `+1` vào KPI `Quá hạn`** và hiện cảnh báo quá hạn mốc công việc lớn; khi đã có con quá hạn không đếm trùng nhưng giữ badge quá hạn trên cha. |
| **AC-R03** | `R03` | Khi toàn bộ việc con bị `cancelled` ($\|S_{\text{active}}\| = 0$), công việc lớn **không** tự chuyển sang `done` (giữ trạng thái gốc, tiến độ `0%`). |
| **AC-R04** | `R04` | Thêm/sửa/đổi trạng thái việc con trên công việc lớn đã `done` bị chặn cứng (`409 PARENT_TASK_COMPLETED` + DB trigger; ngoại trừ retry idempotent cùng trạng thái đích `T1b`); UI yêu cầu mở lại công việc lớn trước. |
| **AC-R05** | R05 | Baseline thật tại marker, giữ nguyên DATE cũ và completed_at_ts = NULL; không gán giờ hay sự kiện hoàn thành giả; báo cáo cũ giữ ngày đã biết sau lần mở lại/đổi hồ sơ đầu tiên; hiện giới hạn legacy. |
| **AC-R06** | `R06` | Báo cáo tách biệt 03 khối (`periodResults`, `activeWorkSnapshot`, `currentFolderProgress` kèm `asOfDate`); không dùng tiến độ hiện tại suy diễn kỳ quá khứ. |
| **AC-R07** | R07, D-HTR-10 | Một bảng nhật ký thứ 07, marker và baseline, snapshot đủ, thứ tự xác định bằng identity ID, ghi nguyên tử cùng nghiệp vụ; kiểm chứng báo cáo cutoff, reclassification/đổi tên lan truyền, cha hủy/khôi phục, late confirmation, không đếm trùng. UPDATE/DELETE/TRUNCATE của runtime bị chặn. |
| **AC-R08** | `R08` | Không tồn tại `completeOpenSubtasks`; chuyển thủ công công việc lớn sang `done` khi còn việc con `open` bị chặn cứng (`409 TASK_HAS_OPEN_SUBTASKS` + DB trigger). |
| **AC-R09** | `R09` | Ma trận `previous_status` khớp 100% `tasks_previous_status_check` (`'not_started' \| 'in_progress'`); khôi phục việc con bị hủy hoạt động đúng (`T4b`); việc con của cha `cancelled` không chặn đóng hồ sơ; sự kiện hỗ trợ `cancelled`; khôi phục mục mở bị chặn khi hồ sơ đã `completed`; không có tình huống khóa vĩnh viễn hồ sơ. |
| **AC-R10** | `R10` | `task_subtasks.due_date NOT NULL` được thực thi đồng bộ ở DB, API (`400 VALIDATION_ERROR`) và UI. |
| **AC-R11** | R11 | KPI/lọc/X-Y/lịch dùng cùng tập đơn vị. X + dueToday = Y = count(tab today); Y bất biến khi chỉ tick/bỏ tick, cho phép đổi khi thêm/hủy/khôi phục/sửa hạn/phạm vi; KPI overdue khớp danh sách, số chấm ngày khớp agenda. |
| **AC-R12** | R12 | Transaction lock và thứ tự khóa nhất quán, test đa kết nối các kịch bản tranh chấp; guard thực tế khớp db:verify --expect-f07; rollback có marker/baseline hợp lệ trên DB thử, abort khi có dữ liệu F07 phát sinh; cutover chặn cả kết nối cũ đang mở trước khi áp schema lên DB dùng thật. |
| **AC-R13** | `R13` | Báo cáo `year/business` trả `filterKind: 'business_year'`, `fromDate: null`, `toDate: null`, bao gồm đúng các bản ghi `business_year = Y` kể cả khi hoàn thành/diễn ra ngoài khung `Y-01-01..Y-12-31`. |
| **AC-SEC-01** | `F06.1`–`F06.3` | `pcc_app_runtime` chỉ có `SELECT, INSERT, UPDATE` trên 04 bảng nghiệp vụ và **`SELECT, INSERT` ONLY** trên `work_lifecycle_events` (`NO_DELETE`); `0` policy cho `anon`/`authenticated`; mọi route mới qua PIN 24h + CSRF. |
| **AC-UI-01** | `D-HTR-08`, iPad mini 7 | Chế độ `Tổng quan \| Báo cáo` và toàn bộ Drawer/Modal đạt `0` horizontal overflow ở `1133×744` & `744×1133`, vùng chạm `>= 44×44px`, input `>= 16px`, `0` console errors. |

---

### 7.1. Bộ ca kiểm thử bắt buộc bổ sung (không tạo giai đoạn mới)

| Ca | Kiểm chứng | Giai đoạn |
| --- | --- | --- |
| DB-01 | Tái tạo 0001–0006 trên DB rỗng và DB fixture có dữ liệu cũ; 07 bảng, marker đúng một dòng; snapshots baseline không bịa giờ, identity order xác định cùng timestamp, RLS/grants/trigger/NO_DELETE. | F07.1-A |
| DB-02 | Down hoàn nguyên được DB thử có marker/baseline chưa phát sinh ghi và dữ liệu cũ bảo toàn; abort trước DROP khi có log mới, subtask, năm nghiệp vụ khác backfill hoặc dữ liệu mới không tương thích. | F07.1-A |
| DB-03 | Runtime không UPDATE/DELETE/TRUNCATE/DDL lịch sử; anon/authenticated không có truy cập nghiệp vụ; test guard trực tiếp bằng role runtime. | F07.1-A |
| APP-01 | Đóng hồ sơ đồng thời tạo/chuyển/khôi phục mục, tick cuối đồng thời, retry cùng đích no-op, lỗi ghi nhật ký rollback cả nghiệp vụ. | F07.2–F07.3 |
| REP-01 | Task cũ hoàn thành trước 0006, sau đó mở lại hoặc đổi hồ sơ: kỳ trước marker giữ ngày/tên quan sát được và cờ legacy; không đếm trùng. | F07.4 |
| REP-02 | Tạo sự kiện scheduled không chuyển trạng thái; lọc đúng; sự kiện xác nhận muộn xuất mục phụ ở kỳ xác nhận; kỳ gộp không đếm hai lần. | F07.4 |
| REP-03 | Cha đổi năm/hồ sơ/tên, cha hủy/khôi phục, con đã done: kỳ cũ đúng snapshot, kỳ mới và năm nghiệp vụ đúng trạng thái/nhóm hiện hành. | F07.4 |
| REP-04 | Hai lần trạng thái trong cùng timestamp, mở lại/chốt trong/cross kỳ, ranh giới 00:00 VN, legacy date-only, năm 2026 hoàn thành 2027, kỳ gộp; 03 khối không trộn nhau. | F07.4 |
| OPS-01 | Môi trường đúng, backup/quy trình phục hồi, chặn cả DB connection cũ, smoke HTTPS/PIN 24h/CSRF/API sau migration và deploy; iPad mini 7 thật theo scope. | F07.5 |

Không đánh dấu PASS cho ca chưa chạy. Phân biệt kiểm tra metadata, DB thật, fixture local, HTTP và iPad thật.

---

## 8. Kế hoạch Triển khai (`F07.1` – `F07.5` sau `F06.3` — `D-HTR-09`)

### 8.1. Cổng F07.1 — Schema và migration

1. **F07.1-A — Tạo và kiểm thử biệt lập (phạm vi được giao sau nghiệm thu tài liệu):**
   - Đọc AGENTS, PROJECT_PROGRESS, spec này, migrations 0001–0005 và verify-schema hiện hành. Đối chiếu schema, constraints, UUID, status/previous_status, quyền, trigger; không giả định tên DDL trùng khớp.
   - Tạo migration 0006 và 0006_down ở thư mục đúng quy ước, bổ sung `db:verify --expect-f07`. Chạy DB-01–03, kiểm tra dữ liệu fixture pre-0006 và bảo mật bằng role thực; thử concurrency thuộc phạm vi schema. Giữ repo/app baseline không tích hợp business API hoặc UI mới ở F07.1-A.
   - Chạy regression phù hợp (lint, lint:server, build, auth:test, business:test nếu baseline có). Lưu `docs/reports/F07.1-A_IMPLEMENTATION_REPORT.md`, cập nhật `docs/PROJECT_PROGRESS.md`; báo lệnh, môi trường, commit/dirty status, AC PASS/FAIL/NOT RUN, giới hạn, phương án phục hồi. Cleanup tệp test tạm; giữ test tái lập.
   - STOP F07.1-B, không ghi remote, không deploy, không bắt đầu F07.2. 
2. **F07.1-B — Owner review:** review SQL, bằng chứng local/isolated, phân loại môi trường, backup và điểm dừng. Chỉ phê duyệt F07.1-C nếu Supabase staging/Preview biệt lập đã xác nhận. Nếu chỉ có DB đang dùng, ghi F07.1-C DEFERRED TO CUTOVER, Owner có thể mở F07.2 trên DB biệt lập mà không cần migration remote.
3. **F07.1-C — Áp dụng staging biệt lập (nếu có và được ủy quyền):** migration/verify qua DATABASE_MIGRATION_URL, không mở traffic bản cũ, kiểm chứng marker và baseline, 07 bảng, quyền, dữ liệu. Báo riêng và chờ phê duyệt bước kế tiếp. Nếu deferred, hoàn tất kiểm thử local/isolated trước F07.2; phần live phải được kiểm chứng tại cutover F07.5.

### 8.2. Lộ trình cuốn chiếu F07.1–F07.5

| Giai đoạn | Phạm vi | Điều kiện bàn giao |
| --- | --- | --- |
| F07.1 | Schema 0006/rollback, guard, RLS, marker/baseline, verify; C áp staging biệt lập nếu được duyệt hoặc deferred. | DB-01–03 PASS trên môi trường thử; Owner duyệt. |
| F07.2 | Backend + UI hồ sơ thường xuyên/chuyên đề, năm nghiệp vụ, đóng/mở hồ sơ, sự kiện hủy/khôi phục; journal contract, khóa transaction, ghi created/snapshot/update và trạng thái. | HS thuộc phạm vi, APP-01 phần hồ sơ/sự kiện, regression và Playwright cả hai viewport; Owner duyệt. |
| F07.3 | Backend + UI task 2 cấp, checklist trạng thái đích, hạn riêng, tiến độ 5A, hủy/khôi phục, Leaf-Unit, snapshot lan truyền. | CV và R tương ứng, APP-01 phần task, regression và Playwright; Owner duyệt. |
| F07.4 | API báo cáo, UI Tổng quan/Báo cáo, 4 chế độ kỳ, năm nghiệp vụ/dương lịch, lịch sử và 3 khối dữ liệu. | REP-01–04 PASS, kiểm thử iPad viewport, regression toàn bộ nền và F07; Owner duyệt sẵn sàng Preview. |
| F07.5 | Xác nhận môi trường, kiểm tra cutover §4.5. Nếu DB remote đang dùng chưa migration: chỉ chạy khi Owner phê duyệt; build F07 sẵn sàng trước, đóng traffic cũ, áp migration rồi deploy Preview đã duyệt; verify HTTPS và thiết bị thật. Nếu Preview biệt lập đã migration, vẫn ngăn deployment cũ trỏ cùng DB. | OPS-01, lint/lint:server/build/auth:test/business:test/db:verify và hai viewport PASS; Owner kiểm tra iPad mini 7 Safari/Home Screen; bàn giao F07. Không tự deploy Production. |

Mỗi mốc có báo cáo duy nhất và cập nhật tiến độ, ghi các test/debt chưa chạy. Không tự mở mốc kế tiếp, không push/commit/deploy/migrate remote ngoài ủy quyền. Không đổi PIN/session/secret ngoài quy trình Owner phê duyệt. Giữ TD-F06 hiện hữu, theo dõi phần cần thiết trước Production; Production là lệnh phê duyệt riêng sau F07.5 và không phải phần tự động của đặc tả.

---

## 9. Bảng Truy vết Toàn bộ Quyết định (`D-HTR-01` – `D-HTR-10`) & Hiệu chỉnh (`R01` – `R13`)

| Mã | Nội dung đã khóa trong `FINAL v1.1` | Mục đặc tả | AC |
| :---: | :--- | :--- | :--- |
| `D-HTR-01` | Hồ sơ chuyên đề theo năm (`YYYY`) hoặc liên năm (`NULL`) | `3.1`, `3.2`, `4.2` | `AC-HS-02` |
| `D-HTR-02` | Chặn cứng kết thúc hồ sơ chuyên đề khi còn mục mở (`409` + DB trigger) | `3.2`, `4.3`, `4.4`, `5.1` | `AC-HS-05`, `AC-R12` |
| `D-HTR-03` | Bảng riêng `public.task_subtasks`, giới hạn 02 cấp | `3.3`, `4.2`, `5.2` | `AC-CV-01` |
| `D-HTR-04` | Tự động hoàn thành công việc lớn khi toàn bộ việc con hợp lệ ($\ge 1$) đã `done` | `3.3`, `5.2` | `AC-CV-04`, `AC-R03`, `AC-R08` |
| `D-HTR-05` | Phương án `5A`: `%` hồ sơ theo công việc lớn `done / tổng`, kèm chỉ số phụ việc con | `3.2`, `6` | `AC-HS-06` |
| `D-HTR-06` | `timestamptz` cho thời điểm hoàn thành, giữ `tasks.completed_at date` tương thích cũ | `3.1`, `4.2`, `5.1` | `AC-CV-03`, `AC-R05` |
| `D-HTR-07` | Leaf-Unit Rule chống đếm trùng KPI | `3.4`, `6` | `AC-CV-05`, `AC-R02`, `AC-R11` |
| `D-HTR-08` | Chuyển đổi `Tổng quan \| Báo cáo` trên `DashboardHeader` | `6`, `8` | `AC-UI-01` |
| `D-HTR-09` | Hoàn thành `F06.3` và `F07.1`–`F07.5` trên Preview trước Production | `8` | Kế hoạch `F07.1`–`F07.5` |
| **`D-HTR-10`** | **Phương án `7B`:** Bổ sung duy nhất bảng append-only `public.work_lifecycle_events` (tổng 07 bảng) bảo toàn lịch sử báo cáo nhiều năm | `3.5`, `4.1`–`4.5`, `5.3`, `8` | **`AC-R07`**, `AC-SEC-01` |
| `R01` | Hồ sơ thường xuyên xuyên suốt (`business_year IS NULL`); `business_year` bắt buộc ở `tasks` & `events` | `3.1`, `4.2`, `5.1` | `AC-R01` |
| `R02` | Công việc lớn có hạn riêng; `Parent Overdue Safeguard` không làm mất cảnh báo quá hạn công việc lớn | `3.4`, `6` | `AC-R02` |
| `R03` | Toàn bộ việc con bị `cancelled` ($\|S_{\text{active}}\| = 0$) không tự động đánh dấu công việc lớn hoàn thành | `3.3` (T4) | `AC-R03` |
| `R04` | Bổ sung/chỉnh việc con trên công việc lớn `done` phải mở lại công việc lớn trước (API + DB trigger + UI) | `3.3` (T3/T6), `4.3`, `5.2`, `6` | `AC-R04` |
| `R05` | Snapshot baseline quan sát thật; không tạo sự kiện hoàn thành hay `completed_at_ts` giả; công bố giới hạn lịch sử | `3.1`, `3.5`, `4.2`, `6` | `AC-R05` |
| `R06` | Báo cáo tách 03 lớp (`periodResults`, `activeWorkSnapshot`, `currentFolderProgress`), không suy diễn kỳ quá khứ | `3.5`, `5.3`, `6` | `AC-R06` |
| `R07` | Marker/baseline và snapshot đầy đủ, cutoff và thứ tự xác định, khử trùng, sự kiện xác nhận muộn | `3.5`, `4.2`, `4.3`, `5.3` | `AC-R07` |
| `R08` | Loại bỏ `completeOpenSubtasks`; việc con xác nhận riêng, việc lớn tự hoàn thành theo checklist | `3.3` (T5), `4.3`, `5.1`, `6` | `AC-R08` |
| `R09` | Chuẩn hóa `previous_status` khớp schema `0001`, quy tắc khôi phục việc con `T4b`, việc con của cha bị hủy, thêm `events.status = 'cancelled'` — chống khóa vĩnh viễn hồ sơ | `3.2`, `3.3` (T4b/T7/T8), `4.2`, `4.3`, `5.1` | `AC-R09` |
| `R10` | `task_subtasks.due_date NOT NULL` đồng bộ DB, API và UI | `3.3`, `4.2`, `5.2`, `6` | `AC-R10` |
| `R11` | Thống nhất tập đơn vị $U_D(T)$ trên `S_active` (gồm `open` & `done`) cho KPI, lọc và `X/Y` ổn định | `3.4`, `6` | `AC-R11` |
| `R12` | Khóa transaction và thứ tự khóa nhất quán, guard DB, rollback bảo vệ baseline và dữ liệu phát sinh; cô lập deployment/kết nối cũ trước migration | `4.3`, `4.4`, `4.5`, `8.1` | `AC-R12` |
| `R13` | Báo cáo Năm nghiệp vụ (`filterKind: 'business_year'`, `fromDate: null`, `toDate: null`) độc lập ngày năm dương lịch | `3.1`, `3.5`, `5.3`, `6` | `AC-R13` |

---

> **Điểm dừng:** FINAL v1.1 là tài liệu triển khai thống nhất thay thế các bản trước. Owner sử dụng tài liệu này để giao F07.1-A; dừng ở F07.1-B. Không có thay đổi mã nguồn, migration đã áp dụng hoặc kết quả test thực tế nào được tuyên bố chỉ từ tài liệu này. Không tự áp migration remote, không deploy và không bắt đầu F07.2–F07.5 nếu chưa có ủy quyền tương ứng.
