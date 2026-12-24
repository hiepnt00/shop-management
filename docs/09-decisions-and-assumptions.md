# 09 — Decisions and Assumptions

## Explicitly approved
- React/Vite/TypeScript; no Next.js.
- TailwindCSS/shadcn; Redux Toolkit; TanStack Query.
- NestJS; PostgreSQL/Prisma.
- Docker Compose; Ubuntu VPS/Nginx; Git monorepo.
- No Redis in V1.
- Independent SKU per color/size.
- Up to five images per SKU. The first saved image is representative, and orders use the selected SKU's current image.
- Soft-delete product, even while referenced by open transactions.
- Multi-line receipt with one supplier. The app confirms the full entered quantity. An operator can undo a mistaken confirmation and reconcile stock, then edit or confirm again.
- FIFO COGS; shortage allowed with temporary zero cost.
- Shipping-column orders allocated first; New orders follow manual persisted order.
- Partial allocation allowed; Waiting may be short; In Transit/Delivered require full allocation.
- Four Kanban columns and approved state transitions.
- Orders editable in every state with full recalculation.
- Cancellation separate table; restore within 24h, at bottom of New.
- No order status/action history; current state only.
- Return in progress holds stock; completion releases/returns stock and creates separate shipping expense.
- Returned goods assumed resellable.
- One shipping record per order, created atomically.
- Manual carrier, tracking, outbound fee and payer. COD is derived from order totals and the customer-paid fee. No SPX API or separate reconciliation.
- Collection is recorded at delivery. Prepaid orders only collect the outbound fee when the customer pays it.
- Dashboard indicators retained; charts added; profit formula/date rules as documented.
- Advertising manual and independent.
- Message templates placeholder.
- One login account from env; no role UI.

## Technical proposals (not new business features)
UUIDs, modular monolith, REST `/api/v1`, integer VND, row locks/transactions, local persistent image storage behind abstraction, structured errors, Prisma migrations, phased delivery and test layers.

## Workbook mapping
The source workbook contains Dashboard, Don hang, Chi tiet don, San pham,
Nhap hang, Van chuyen COD, Chi phi khac, BC ADS and Mẫu tin nhắn. The mapping
and decisions about which formulas govern V1 are in 10-workbook-mapping.md.

## Quyết định xác nhận khi triển khai

- Đơn đã giao chuyển sang Đang hoàn ngừng ghi nhận doanh thu và COGS. Phân bổ hàng vẫn được giữ đến khi hoàn thành.
- Điều chỉnh thao tác hoàn nhầm cần xác nhận trạng thái hàng thực tế. Đảo hoàn thành chỉ gỡ khoản phí tự động của lần hoàn đó. Trả về trạng thái đã giao trước đó giữ ngày giao đã ghi.
- Đơn đánh dấu Giao thành công nhầm có thể về Chờ vận chuyển sau khi xác nhận hàng đã về shop. Đơn vào cuối hàng chờ phân bổ, bỏ thời điểm giao đã ghi và tính lại doanh thu, chi phí cùng tồn kho.
- Top 10 chỉ tính số lượng ở đơn Giao thành công, lọc theo ngày giao.
- Vốn đã bỏ ra cộng phí giao hàng do shop trả, theo ngày giao thành công khi có lọc ngày. Thu lại lấy tổng COD tự tính của đơn Giao thành công.
- Đã đối chiếu các sheet và công thức trong workbook. Xem 10-workbook-mapping.md cho các cột BC ADS, công thức và ánh xạ vào V1.
- Khoảng lọc ngày gồm cả ngày cuối theo Asia/Ho_Chi_Minh. Thời điểm hết hạn khôi phục bằng cancelledAt + 24 giờ vẫn cho phép khôi phục.
