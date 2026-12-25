# 08 — UI Specification

Desktop-first application optimized for frequent order operations.

The top-right theme selector shows a color swatch and label for green, dark, blue and amber/brown. The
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

Entry forms validate with Zod before sending a request. Invalid fields show
Vietnamese messages alongside their inputs and the first invalid field receives
focus. Required fields follow the underlying transaction. Optional text and
dates can be left empty, and a numeric zero is distinct from an empty input.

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
On desktop, use the header button to switch between the full sidebar and an
icon-only rail. The browser remembers the setting. On phones, the header
opens the full menu as an overlay.

## Dashboard
Retain:
- Lợi nhuận thực tế
- Vốn đã bỏ ra
- Thu lại
- Top 10 SP bán chạy
- Đơn hàng theo trạng thái

Add total-expense, revenue-over-time and profit-over-time charts. All have date range filter, default all time. No dedicated inventory chart.
The time axis reflects the time between data points, and shaded chart areas
start at the zero line. The order-status chart counts current states for orders
placed in the selected dates.

## Kanban
Four columns:
1. Đơn mới — Mới / Đã xác nhận.
2. Vận chuyển — Chờ / Đang vận chuyển.
3. Giao thành công — single state.
4. Hoàn hàng — Đang hoàn / Hoàn thành công.

Drop a card onto a destination column to perform an allowed transition, including on empty space. A cross-column drop into Đơn mới uses Mới, and a drop into Vận chuyển uses Chờ vận chuyển. Only New supports manual ordering inside a column. An order entering New always appends at the bottom. Giao thành công can move to Vận chuyển or Hoàn hàng. The drop or the status button in the detail modal sends the transition immediately with the required API checks. Completing a return opens the fee form.

While dragging over a valid destination, an empty dashed placeholder reserves
the dragged card's height at its actual destination. Cards below the placeholder
move down. Returning an order to New shows the placeholder at the bottom even
when hovering over the column heading.

The page title shares a row with Tạo đơn hàng. The keyword search spans the
first two columns above the cards. Each date filter sits directly above its
column, aligned with its edges. On narrow screens the filters scroll with the
columns. The delivery range starts at the latest 14 calendar
days. The return range starts with all dates and filters by completion date or
the latest update for an active return. New and Shipping use all dates.
Searching does not change the full New queue.

Card shows icons for recipient, phone, address, quantity and amount. Tạo lúc
and Cập nhật use explicitly labeled timestamps separate from Ngày đặt. A
strong colored border and the upper-right indicator distinguish each status.
Clicking the card opens the detail modal with Giá nhập FIFO beside Giá bán.
Either return status can move to its valid destination with one action.

Do not show order status history timeline.

## Cancelled orders
The separate table searches by keyword across all cancellation dates and shows
the cancellation time for each row. Within 24 hours the Restore
button is enabled. After expiry it is disabled and explains that a new order
is required.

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
The first column links to details by supplier name. The list shows date, total
quantity, total purchase cost, and receipt status. Draft totals reflect ordered
quantity and received totals reflect the quantity received. The form uses one
quantity and unit cost per SKU line. Confirming receives that quantity in full.
The confirmation dialog for changing back to Chưa nhận explains that the
receipt's stock is removed and FIFO is recalculated.

## Inventory
Per SKU show physical, reserved, available, shortage, incoming ordered quantity, FIFO lots and allocation/shortage detail. This is an operational screen, not a Dashboard inventory chart.

## Shipping/COD
Opening a row in Vận chuyển COD opens its own edit-ready modal. It shows the
recipient, order status, payment method and product lines with thumbnails. The
operator can save the shipping fields directly from this modal.
The user enters carrier, tracking, one outbound fee and its payer. The COD
output updates as the fee or payer changes and is displayed as text. It adds the
customer-paid fee to the merchandise amount still due.

## Expenses and advertising
General expense has only date, amount and description. Advertising fields must be mapped from source workbook before finalizing form.

## Feedback
Use a shared themed confirmation dialog for operations such as returning a
receipt to Draft, deleting an expense or hiding a
product. The dialog sizes to its content and adapts to the available viewport.
Operation toasts enter from the top center and slide out upwards after five
seconds or when dismissed. A shortage toast lists every variant by product
name, color, size and missing quantity.

List action columns fit their controls. Short labels and action colors
distinguish editing, confirming and deleting.
Products, purchases, inventory, shipping, cancelled orders and cost lists use
server-side keyword search and responsive paging. Each list starts at 20 rows
per page and offers 10, 20, 50 or 100. A new keyword or page size returns to
page one. Paging controls share a row where space permits and wrap on phones.
FIFO lots and allocations in inventory detail page separately.

## Nhận diện sản phẩm và đơn hàng

- Khi tạo sản phẩm hoặc thêm biến thể, chỉ nhập thông tin sản phẩm, màu, kích thước và giá. Mã sản phẩm và mã SKU do API sinh khi lưu.
- Bộ chọn sản phẩm ở đơn hàng và phiếu nhập hiển thị “Tên sản phẩm - Màu sắc - Kích thước”. Với thuộc tính bỏ trống, hiển thị “Không phân màu” hoặc “Không phân cỡ”. Giá trị lựa chọn vẫn là ID của SKU tương ứng.
- Thẻ đơn, chi tiết đơn, danh sách vận chuyển, đơn hủy và phân bổ kho nhận diện đơn bằng thông tin người nhận. ID và mã đơn vẫn dùng cho liên kết dữ liệu và tìm kiếm nội bộ.
- Nhãn trạng thái nằm ở góc trên bên phải thẻ. Viền màu giúp phân biệt nhanh, còn chữ trên nhãn cho biết chính xác trạng thái và giữ chức năng chuyển trạng thái hiện có.
- Nút sao chép trên thẻ và ở đầu modal chi tiết ghi đúng định dạng `tên người nhận, số điện thoại, địa chỉ` vào bộ nhớ sao chép khi bấm.
- Dòng sản phẩm trong chi tiết đơn dùng ảnh đại diện hiện tại của sản phẩm. Có thể phóng to bằng chuột, bàn phím hoặc thao tác chạm. Với sản phẩm chưa có ảnh, hiển thị ký hiệu thay thế.
