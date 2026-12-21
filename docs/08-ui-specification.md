# 08 — UI Specification

Desktop-first application optimized for frequent order operations.

## Create and edit drawers

The drawer body scrolls between its title and the Save button. Field groups,
line items and the five product image slots wrap to fit the drawer width.
Product image actions and product deletion remain separate from form submission.

## Sidebar
- Dashboard
- Đơn hàng
- Đơn đã hủy
- Sản phẩm
- Nhập hàng
- Tồn kho
- Vận chuyển COD
- Chi phí phát sinh
- BC ADS
- Mẫu tin nhắn

Message templates opens a blank placeholder only.

## Dashboard
Retain:
- Lợi nhuận thực tế
- Vốn đã bỏ ra
- Thu lại
- Top 10 SP bán chạy
- Đơn hàng theo trạng thái

Add total-expense, revenue-over-time and profit-over-time charts. All have date range filter, default all time. No dedicated inventory chart.

## Kanban
Four columns:
1. Đơn mới — Mới / Đã xác nhận.
2. Vận chuyển — Chờ / Đang vận chuyển.
3. Hoàn hàng — Đang hoàn / Hoàn thành công.
4. Giao thành công — single state.

Drop a card onto a destination column to perform an allowed transition, including on empty space. Only New supports manual ordering inside a column. Dropping a Shipping order into New always appends it at the bottom, regardless of the drop position. Prompt for confirmation that the goods are back at the shop if the order is In Transit. The detail drawer provides the same transitions using buttons.

Card shows recipient name prominently, phone, address, item quantity, amount and stock readiness. Applicable substatuses use a small switch. Clicking opens a detail drawer with customer info, item lines/prices, allocation/shortage, shipping/COD and permitted actions.

Do not show order status history timeline.

## Cancelled orders
Separate table, not Kanban. Search order code, customer name, phone; filter cancellation date. Within 24h show green border/status and enabled Restore. After expiry disable Restore and explain a new order is required.

## Products
Product list/search, create/edit, variant editor, five square image slots, first image representative, soft delete. Deleted product excluded from active selectors but visible historically.

## Purchasing
Receipt list and form. Supplier text, multiple SKU lines, ordered quantity, actual received quantity and unit cost. Confirm once. Editing a confirmed receipt should warn that historical FIFO COGS/profit may recalculate.

## Inventory
Per SKU show physical, reserved, available, shortage, incoming ordered quantity, FIFO lots and allocation/shortage detail. This is an operational screen, not a Dashboard inventory chart.

## Shipping/COD
Manual carrier, tracking, shipping fee, payer and COD. Do not imply SPX integration.

## Expenses and advertising
General expense has only date, amount and description. Advertising fields must be mapped from source workbook before finalizing form.

## Feedback
Use toasts for success/rejection. For shortage errors, identify SKU and required vs allocated quantities. Do not show success before backend confirmation.

## Nhận diện sản phẩm và đơn hàng

- Khi tạo sản phẩm hoặc thêm biến thể, chỉ nhập thông tin sản phẩm, màu, kích thước và giá. Mã sản phẩm và mã SKU do API sinh khi lưu.
- Bộ chọn sản phẩm ở đơn hàng và phiếu nhập hiển thị “Tên sản phẩm - Màu sắc - Kích thước”. Với thuộc tính bỏ trống, hiển thị “Không phân màu” hoặc “Không phân cỡ”. Giá trị lựa chọn vẫn là ID của SKU tương ứng.
- Thẻ đơn, chi tiết đơn, danh sách vận chuyển, đơn hủy và phân bổ kho nhận diện đơn bằng thông tin người nhận. ID và mã đơn vẫn dùng cho liên kết dữ liệu và tìm kiếm nội bộ.
- Nhãn trạng thái nằm ở góc trên bên phải thẻ. Viền màu giúp phân biệt nhanh, còn chữ trên nhãn cho biết chính xác trạng thái và giữ chức năng chuyển trạng thái hiện có.
- Dòng sản phẩm trong chi tiết đơn dùng ảnh đại diện hiện tại của sản phẩm. Có thể phóng to bằng chuột, bàn phím hoặc thao tác chạm. Với sản phẩm chưa có ảnh, hiển thị ký hiệu thay thế.
