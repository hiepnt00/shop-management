# Ubuntu VPS và phục hồi

Đặt repository và file cấu hình riêng trong thư mục chỉ quản trị viên có quyền đọc. Cài Docker Engine, Compose v2, Nginx và cấp chứng chỉ TLS cho tên miền thật. Đặt CORS_ORIGIN thành origin HTTPS chính xác. Tạo mật khẩu DB, bootstrap và khóa session riêng cho production. Giữ bản sao cấu hình và backup ở vị trí được bảo vệ.

```sh
docker compose -f docker-compose.yml -f docker-compose.prod.yml config --quiet
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
docker compose ps -a
```

Sửa tên miền và đường dẫn chứng chỉ trong docker/nginx/vps.conf.example, dùng làm site cho Nginx trên host. Nếu đổi cổng loopback, sửa cả proxy_pass. Kiểm tra bằng nginx -t trước khi reload. Chỉ công khai 80/443 và SSH theo chính sách quản trị. PostgreSQL và API dùng mạng nội bộ của Compose. Lên lịch gia hạn TLS và kiểm tra đăng nhập qua HTTPS.

## Backup nhất quán

Ví dụ dưới chạy bằng Bash trên Ubuntu, trong thư mục dự án đang chạy. Dừng các writer trong thời gian chụp để dữ liệu và ảnh khớp nhau. Đặt bản backup ngoài Git và chuyển tới nơi lưu an toàn.

```sh
set -eu
umask 077
dest="backups/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$dest"
docker compose stop api
trap 'docker compose start api' EXIT
docker compose exec -T db sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$dest/shop.dump"
docker compose run --no-deps --rm -T api tar -C /app/storage/uploads -czf - . > "$dest/images.tgz"
docker compose start api
trap - EXIT
```

## Diễn tập khôi phục

Dùng project Compose mới với tên riêng, volume trống và port loopback khác. Các lệnh dưới giả sử backup được tạo từ cùng phiên bản phần mềm và biến dest trỏ tới thư mục backup. Không chạy pg_restore vào database đang phục vụ.

```sh
set -eu
export COMPOSE_PROJECT_NAME=shop-restore-drill
export WEB_PORT=8081 CORS_ORIGIN=http://localhost:8081
docker compose up -d --wait db
docker compose exec -T db sh -c 'pg_restore --exit-on-error --single-transaction --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$dest/shop.dump"
docker compose run --no-deps --rm -T api tar -C /app/storage/uploads -xzf - < "$dest/images.tgz"
docker compose up --build -d
curl --fail http://localhost:8081/api/v1/health
```

Đăng nhập bằng tài khoản có trong backup. Kiểm tra số đơn, một lô hàng và một ảnh so với lúc backup. Sau khi kiểm tra, dừng project diễn tập bằng docker compose stop trong cùng shell. Trước mỗi lần nâng cấp production, lấy backup mới và thử migration trên bản khôi phục.


## Bộ kiểm thử tự động

```sh
docker compose -f docker-compose.test.yml run --build --rm verify-api
docker compose -f docker-compose.test.yml run --build --rm verify-web
docker compose -f docker-compose.test.yml stop
```

Database kiểm thử nằm trên tmpfs và mạng riêng. Dùng bộ smoke test catalog trên một project Compose thử nghiệm, sau khi stack đó đã healthy:

```sh
docker compose exec -T -e SHOP_TEST_API_URL=http://localhost:3000/api/v1 api node --test test/catalog-api.mjs
```

Bộ smoke tạo sản phẩm tổng hợp và kiểm tra cả giới hạn ảnh, soft delete và phiên đăng nhập. Khi deploy, service provision cấu hình tài khoản shop_runtime sau migration. Chọn SHOP_RUNTIME_PASSWORD khác mật khẩu quản trị DB, dùng giá trị hex ngẫu nhiên. Tách quyền đọc file cấu hình khỏi quyền truy cập ứng dụng.

Smoke test FIFO qua HTTP (chạy trên stack dữ liệu tổng hợp):

```sh
docker compose exec -T -e SHOP_TEST_API_URL=http://web/api/v1 api node --test test/sales-api.mjs
```

Để chạy smoke test giao diện với Chrome đã cài trên máy, cài dependency bằng npm ci trong e2e/. Chạy lệnh dưới từ thư mục gốc với SHOP_BROWSER_TEST_URL trỏ tới origin local của stack thử nghiệm. Có thể đặt CHROME_PATH nếu Chrome nằm ở vị trí tùy chỉnh.

```sh
SHOP_BROWSER_TEST_URL=http://localhost:18081 node --env-file=.env --test e2e/browser.test.mjs
```

### Kiểm thử kích thước form

Chạy trên stack thử nghiệm có database riêng. Bài test tạo sản phẩm hai biến thể và một đơn thử để mở được cả form chỉnh sửa và vận chuyển. Các bản ghi thử nằm trong database đó sau khi chạy.

```sh
SHOP_BROWSER_TEST_URL=http://localhost:18081 node --env-file=.env --test e2e/responsive.test.mjs
```

Bài test mở form ở 320×568, 667×375, 820×720 và 1440×900, kiểm tra vị trí giữa màn hình, bấm nền để đóng, nút Lưu và xác thực trường bắt buộc. Test cũng tải hai ảnh cho hai biến thể, kiểm tra ảnh đại diện ở danh sách sản phẩm và ảnh đúng biến thể trong đơn, rồi mở ảnh lớn bằng chuột, bàn phím và thao tác chạm mô phỏng.

Chạy `node --env-file=.env --test e2e/theme.test.mjs` với cùng cấu hình
`SHOP_BROWSER_TEST_URL` để kiểm tra bốn theme. Bài test đo tương phản trên các
thành phần đã render, kiểm tra Tab đến bộ chọn ở 320 px và xác nhận lựa chọn
được giữ sau khi tải lại hoặc chuyển qua màn hình đăng nhập. Kịch bản cũng
kiểm tra thu gọn thanh bên, kích thước hộp xác nhận và toast tự đóng sau 5 giây.

Chạy `node --env-file=.env --test e2e/receipt-confirm.test.mjs` trên stack thử
để kiểm tra form một ô số lượng, tổng nhập, xác nhận nhận đủ và hoàn tác nhận
hàng. Kịch bản `e2e/kanban.test.mjs` thử chuyển trạng thái trực tiếp, giữ
thứ tự ưu tiên khi tìm kiếm, canh bộ lọc ngày giao và ngày hoàn với các cột,
tìm đơn đã hủy, cảnh báo thiếu nhiều biến thể, giá nhập FIFO và COD tự tính.
Kịch bản `e2e/lists.test.mjs` kiểm tra tìm theo nhiều trường, chuyển trang
và về trang đầu khi đổi từ khóa.

Khi nâng cấp sang ảnh theo biến thể, migration gắn ảnh cũ cho các SKU đã tồn tại của cùng sản phẩm. Mỗi SKU có bản ghi và thứ tự ảnh riêng, còn tệp cũ được dùng chung tới khi không còn SKU tham chiếu. Sao lưu PostgreSQL và volume ảnh trước khi nâng cấp.
