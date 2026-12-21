# Shop Management V1

Ứng dụng quản lý shop đơn tài khoản. React/Vite gọi API NestJS qua Nginx cùng origin. PostgreSQL lưu giao dịch và phân bổ FIFO. Ảnh sản phẩm nằm trong volume riêng.

## Chạy local bằng Docker Compose

Cần Docker Engine với Linux containers và Docker Compose v2. Để tạo cấu hình lần đầu khi máy có Node.js:

```sh
node scripts/init-env.mjs
docker compose up --build -d
docker compose ps -a
```

Nếu không có Node trên máy, sao chép `.env.example` thành `.env` và thay tất cả giá trị mẫu. Dùng mật khẩu PostgreSQL ngẫu nhiên dạng hex để dùng trong URL kết nối. Giữ kín file này. Script tạo cấu hình từ chối ghi đè file đã có.

Mở [ứng dụng local](http://localhost:8080), dùng `INITIAL_ADMIN_USERNAME` và `INITIAL_ADMIN_PASSWORD` trong `.env`. Kiểm tra [API health](http://localhost:8080/api/v1/health). Khi lần đầu kết nối DB rỗng, API băm mật khẩu và tạo tài khoản. Cập nhật biến môi trường sau đó không đặt lại mật khẩu tài khoản đã tồn tại.

Compose đợi PostgreSQL sẵn sàng, chạy service `migrate` bằng Prisma, sau đó mới chạy API và web. Service `migrate` thoát với mã 0 là bình thường. Khi đổi `WEB_PORT`, cập nhật cả port của `CORS_ORIGIN`. Dừng bằng `docker compose stop`. Dữ liệu nằm ở volume `pgdata` và `uploads`.

## Cấu trúc

- `frontend/` — React, TailwindCSS, shadcn/ui, Redux Toolkit và TanStack Query.
- `backend/src/auth`, `common`, `products` — xác thực, xử lý lỗi, catalog và lưu ảnh.
- `backend/src/domain` — đơn, vận chuyển, nhập kho và đối soát phân bổ.
- `backend/src/reporting` — chi phí, BC ADS và dashboard.
- `backend/test` — test nghiệp vụ, xác thực và tích hợp.
- `database/prisma` — schema và migration PostgreSQL.
- `docker/` — Dockerfile và cấu hình Nginx. `scripts/` — tiện ích khởi tạo.
- `docs/` — đặc tả, [đối chiếu workbook](docs/10-workbook-mapping.md) và [vận hành](docs/11-operations.md).

## Kiểm tra

Trong mỗi thư mục `backend/` và `frontend/`, dùng Node 22 và `npm ci`. Với backend chạy `npm run generate` trước. Các lệnh chung là `npm run format`, `npm run lint`, `npm run typecheck`, `npm test` và `npm run build`. Xem tài liệu vận hành để chạy trên database riêng trước khi triển khai.

Smoke test qua Chrome nằm ở `e2e/`. Xem các lệnh chạy smoke test UI, catalog, FIFO qua HTTP và diễn tập backup/restore trong [hướng dẫn vận hành](docs/11-operations.md).
