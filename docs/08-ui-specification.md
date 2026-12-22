# 08 — UI Specification

Desktop-first application optimized for frequent order operations.

The top-right theme selector offers green, dark, blue and amber/brown. The
same palette applies to login and all workspace views. The browser retains
the selection across reloads and sign-in. Order status colors remain
distinct in each palette.

## Create and edit modals

Modals center in the viewport with a small backdrop margin on narrow phones. The content
scrolls between the title and Save button. The close button, Escape, or clicking
the backdrop closes the active modal. Field groups, line items and the five
image slots wrap to fit the available width.
Variant image changes are submitted with the product form. Product deletion
has its own action.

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

Drop a card onto a destination column to perform an allowed transition, including on empty space. Only New supports manual ordering inside a column. Dropping a Shipping order into New always appends it at the bottom, regardless of the drop position. Prompt for confirmation that the goods are back at the shop if the order is In Transit. The detail modal provides the same transitions using buttons.

While dragging over a valid destination, an empty dashed placeholder reserves
the dragged card's height at its actual destination. Cards below the placeholder
move down. Returning an order to New shows the placeholder at the bottom even
when hovering over the column heading.

Card shows recipient name prominently, phone, address, item quantity, amount and stock readiness. A strong colored border and the upper-right status label distinguish each status. Applicable substatuses use a small switch. Clicking opens a detail modal with customer info, item lines/prices, the SKU image, allocation/shortage, shipping/COD and permitted actions.

Do not show order status history timeline.

## Cancelled orders
Separate table, not Kanban. Search order code, customer name, phone; filter cancellation date. Within 24h show green border/status and enabled Restore. After expiry disable Restore and explain a new order is required.

## Products
Product list/search, create/edit, variant editor and soft delete. Each variant form
contains five image slots and a multi-file picker. New and existing variants
support image selection, preview, replacement, reorder and removal before
submitting. Drop files into a variant's gallery to add them in selection order
and drag thumbnails within that gallery to reorder them. Images occupy the
first available slots without gaps, and the first image represents the SKU.
The Save button applies product, variant and photo changes together.
The product list shows the first image of the first listed variant. Hovering
over any product thumbnail shows a larger preview. Clicking or tapping the
thumbnail opens an image-only modal with its own close button and backdrop.
Deleted products remain visible in historical records and are excluded from new
selections.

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
