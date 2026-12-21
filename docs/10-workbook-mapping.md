# Đối chiếu workbook

Đối chiếu cấu trúc và công thức từ bản XLSX do chủ shop cung cấp. Không nhập dữ liệu khách hàng của workbook vào hệ thống.

| Sheet | Dữ liệu nhập hoặc sử dụng | Quy tắc V1 |
|---|---|---|
| Don hang | Mã đơn, ngày đặt, kênh bán, khách, điện thoại, địa chỉ, trạng thái, hình thức thanh toán, ghi chú | Số lượng, tiền hàng, sẵn hàng và lợi nhuận tính phía server |
| Chi tiet don | SKU, biến thể, số lượng và giá bán thực tế sau điều chỉnh | Mỗi dòng lưu một giá bán hiệu lực. Giá vốn tính lại từ lô FIFO |
| San pham | Mã, tên, ảnh, link, danh mục, size, màu, giá bán mặc định | Mỗi tổ hợp màu/size là một SKU |
| Nhap hang | SKU, giá nhập, số lượng, ngày, thanh toán, ghi chú | Một phiếu có một NCC, số đặt và số thực nhận từng dòng |
| Van chuyen COD | Đơn vị, mã vận đơn, ngày gửi/giao, bên trả phí, phí thực tế, phí khách trả, COD, ghi chú | Một bản ghi cho mỗi đơn. Không đối soát COD riêng |
| Chi phi khac | Ngày, số tiền, diễn giải | Giữ đúng ba trường chi phí thủ công của V1 |
| BC ADS | Dòng 8, cột A–L là ngày, tên chiến dịch, tên quảng cáo/mẫu, chi phí, số tin nhắn, tin tiềm năng, đơn chốt, số bộ, doanh thu, giá vốn/bộ, đóng gói/đơn, chi phí khác | Tên chiến dịch là văn bản. Không liên kết đơn hàng hay nền tảng quảng cáo |
| Mẫu tin nhắn | Nội dung mẫu | Chỉ có mục điều hướng ở V1 |

BC ADS cột M–Q lần lượt là chi phí/tin, chi phí/đơn, đơn chốt/tin, doanh thu/chi phí và doanh thu − số bộ × giá vốn/bộ − đơn chốt × đóng gói/đơn − chi phí quảng cáo − chi phí khác. Chia cho 0 trả 0. Phần chi tiền quảng cáo dùng trong dashboard lấy từ cột D.

**Vốn đã bỏ ra** (Dashboard A6) cộng tiền quảng cáo, giá trị nhập đã thanh toán, chi phí khác và chênh giữa phí vận chuyển thực tế với phí khách trả. Áp dụng trên toàn bộ bản ghi thay vì phạm vi dòng cố định của sheet. Tiền nhập tính theo thực nhận trên phiếu đã xác nhận. Theo xác nhận của chủ shop, khi lọc thời gian, chênh phí vận chuyển dùng ngày giao thành công.

**Thu lại** (Dashboard C6) cộng COD dự kiến ở cột L của Don hang cho các đơn Giao thành công. Doanh thu, COGS và lợi nhuận theo quy tắc trong docs/01. Khi chuyển từ Giao thành công sang Đang hoàn, bỏ doanh thu và COGS ghi nhận của đơn. Hàng vẫn được giữ tới khi hoàn thành.

**Top 10** trong workbook dùng truy vấn Google Sheets với các tên trạng thái cũ, gồm cả đơn đang xử lý. Chủ shop đã chọn cho V1 chỉ cộng số lượng ở đơn Giao thành công, lọc theo ngày giao và tổng hợp theo sản phẩm.

