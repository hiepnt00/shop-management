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
- Multi-line receipt, one supplier text, one-time confirmation, editable after receipt, no edit history.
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
- Manual shipping/COD; no SPX API.
- COD received at Delivered; prepaid COD zero; no separate reconciliation.
- Dashboard indicators retained; charts added; profit formula/date rules as documented.
- Advertising manual and independent.
- Message templates placeholder.
- One login account from env; no role UI.

## Technical proposals (not new business features)
UUIDs, modular monolith, REST `/api/v1`, integer VND, row locks/transactions, local persistent image storage behind abstraction, structured errors, Prisma migrations, phased delivery and test layers.

## Workbook verification required
The workbook contains Dashboard, Don hang, Chi tiet don, San pham, Nhap hang, Van chuyen COD, Chi phi khac, BC ADS and Mẫu tin nhắn.
Before finalizing forms/import mapping, inspect actual workbook columns for:
- Dashboard `Vốn đã bỏ ra` and `Thu lại` formulas.
- Order/customer fields and item fields.
- Shipping/COD manual fields.
- All BC ADS fields.
Do not invent missing columns. Some Google Sheets formulas may not translate to XLSX; do not conclude they are wrong based only on Excel compatibility wrappers. Implement approved business rules in backend services rather than copying formulas verbatim.

## Quyết định xác nhận khi triển khai

- Đơn đã giao chuyển sang Đang hoàn ngừng ghi nhận doanh thu và COGS. Phân bổ hàng vẫn được giữ đến khi hoàn thành.
- Top 10 chỉ tính số lượng ở đơn Giao thành công, lọc theo ngày giao.
- Chênh phí vận chuyển trong Vốn đã bỏ ra dùng ngày giao thành công khi có khoảng ngày. Thu lại lấy tổng COD của đơn Giao thành công theo công thức nguồn.
- Đã đối chiếu các sheet và công thức trong workbook. Xem 10-workbook-mapping.md cho các cột BC ADS, công thức và ánh xạ vào V1.
- Khoảng lọc ngày gồm cả ngày cuối theo Asia/Ho_Chi_Minh. Thời điểm hết hạn khôi phục bằng cancelledAt + 24 giờ vẫn cho phép khôi phục.
