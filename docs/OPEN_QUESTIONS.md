# Open Questions and Implementation Notes

These are implementation questions, not permission to invent business behavior.

## 1. Workbook field mapping
Inspect the actual `Quản lý đơn hàng.xlsx` and map all columns for orders, order items, products, purchase receipts, shipping/COD, advertising and dashboard. Do not infer BC ADS fields from its name.

## 2. Dashboard `Vốn đã bỏ ra` and `Thu lại`
These existing indicators must remain. Extract exact formulas from the original Google Sheets workbook if possible. If XLSX export does not preserve formulas, ask the user rather than inventing definitions.

## 3. Parent product soft deletion
Recommended technical default: soft-delete all child SKUs atomically when parent product is deleted, while retaining all historical references. Confirm in implementation review if this affects active receipt/order editing.

## 4. Return-completed order edits
Represent returned stock separately from active sale allocation so editing a Return Completed order cannot consume or return the same units twice. Add explicit integration tests.

## 5. Historical receipt replay
Define deterministic replay order for received timestamps, order priority, delivered recognition, active reservations and shortages. If two plausible replay policies produce different financial results, ask the user.

## 6. Exact transition matrix
Enumerate every permitted forward/reverse transition from approved rules. Do not add unrestricted transitions.

## 7. Time handling
Use `Asia/Ho_Chi_Minh` for business display/date filtering unless deployment review identifies a reason to configure differently. Define inclusive/exclusive date boundaries. Restore boundary proposal: `now <= cancelledAt + 24 hours`.

## 8. Image limits
Choose max upload size, accepted formats and image processing policy as technical settings. Do not materially degrade quality without approval.

## Trạng thái đối chiếu V1

1–2. Workbook đã được đối chiếu. Cột và công thức được ghi trong 10-workbook-mapping.md, các quyết định ngày ghi nhận trong 09-decisions-and-assumptions.md.
3. SKU kế thừa trạng thái xóa mềm của sản phẩm. Các dòng lịch sử vẫn truy vấn theo ID.
4–5. Hoàn thành công ngừng tạo nhu cầu hàng. Điều chỉnh hoàn nhầm quay lại luồng phân bổ với xác nhận của người dùng. Quy tắc FIFO khi sửa hoặc hoàn tác phiếu đã nhận được mô tả trong 05-critical-workflows.md. Test PostgreSQL bao gồm việc giữ nguyên thông tin giao hàng, ưu tiên tồn kho khi sửa hoàn và tính lại khoản phí hoàn.
6. Danh sách chuyển trạng thái nằm trong OrderPriority/transition logic ở backend/src/domain/allocation.ts và được kiểm thử ở backend/test/domain.test.ts.
7. Ngày kinh doanh theo UTC+7, biên cuối 24 giờ được phép khôi phục.
8. Mặc định tối đa 8 MiB mỗi ảnh, JPEG/PNG/WebP một khung hình, tối đa 20 triệu pixel. API kiểm tra nội dung giải mã và lưu ảnh bằng khóa duy nhất.
