import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { notify, store } from "../store";
const errorLabels: Record<string, string> = {
  AUTH_INVALID_CREDENTIALS: "Tên đăng nhập hoặc mật khẩu chưa đúng.",
  AUTH_REQUIRED: "Phiên đăng nhập đã hết hạn.",
  VALIDATION_ERROR: "Dữ liệu chưa hợp lệ. Kiểm tra thông tin đã nhập.",
  RESOURCE_NOT_FOUND: "Không tìm thấy bản ghi.",
  PRODUCT_DELETED: "Sản phẩm đã bị xóa khỏi danh mục.",
  ORDER_TRANSITION_INVALID: "Không thể chuyển đơn sang trạng thái này.",
  RESTORE_WINDOW_EXPIRED: "Đã hết thời hạn khôi phục 24 giờ.",
  RECEIPT_ALREADY_CONFIRMED: "Phiếu nhập đã được xác nhận.",
  CONCURRENT_INVENTORY_UPDATE:
    "Dữ liệu kho đã thay đổi. Tải lại trang trước khi thử lại.",
  IMAGE_LIMIT_EXCEEDED: "Mỗi biến thể có tối đa 5 ảnh.",
  IMAGE_UPLOAD_UNAVAILABLE:
    "Ảnh tạm không còn sẵn sàng. Bấm Lưu lại để tải lại ảnh.",
  IMAGE_STAGING_LIMIT_EXCEEDED:
    "Đang có quá nhiều ảnh tạm. Hãy thử lại sau khi hệ thống dọn bớt ảnh tạm.",
  IMAGE_STORAGE_INSUFFICIENT:
    "Ổ lưu ảnh sắp hết dung lượng. Cần giải phóng dung lượng trước khi tải thêm ảnh.",
  IMAGE_GALLERY_CHANGED:
    "Ảnh của biến thể đã thay đổi. Mở lại sản phẩm để tải thư viện mới nhất.",
  UPLOAD_TOO_LARGE: "Dung lượng ảnh vượt giới hạn.",
  RATE_LIMIT_EXCEEDED: "Bạn đã thử nhiều lần. Vui lòng thử lại sau.",
  CONFLICT: "Thông tin bị trùng hoặc đã được thay đổi.",
};
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const multipart = body instanceof FormData;
  const response = await fetch("/api/v1" + path, {
    method,
    credentials: "same-origin",
    headers: {
      ...(method === "GET" ? {} : { "X-Requested-With": "XMLHttpRequest" }),
      ...(body !== undefined && !multipart
        ? { "Content-Type": "application/json" }
        : {}),
    },
    body:
      body === undefined ? undefined : multipart ? body : JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const details = payload?.details;
    const message = Array.isArray(payload?.message)
      ? payload.message.join(", ")
      : payload?.message;
    if (response.status === 401 && !path.startsWith("/auth/"))
      window.dispatchEvent(new Event("session-expired"));
    throw new ApiError(
      response.status,
      details?.required !== undefined
        ? `SKU ${details.skuId} cần ${details.required}, đã phân bổ ${details.allocated}.`
        : errorLabels[payload?.code] ||
          message ||
          `Lỗi máy chủ (${response.status})`,
      payload?.code,
    );
  }
  return payload?.data ?? payload;
}
export function useRead<T>(path: string, refreshOnMount = false) {
  return useQuery({
    queryKey: [path],
    queryFn: () => api<T>(path),
    retry: false,
    refetchOnMount: refreshOnMount ? "always" : undefined,
  });
}
interface Page<T> {
  items: T[];
  total: number;
}
export function useList<T>(path: string, catalog = false) {
  return useQuery({
    queryKey: ["list", path],
    queryFn: async () => {
      const result: T[] = [];
      const limit = catalog ? 100 : 500;
      for (let page = 1; ; page++) {
        const separator = path.includes("?") ? "&" : "?";
        const payload = await api<T[] | Page<T>>(
          `${path}${separator}page=${page}&${catalog ? "pageSize" : "limit"}=${limit}`,
        );
        if (Array.isArray(payload)) {
          result.push(...payload);
          if (payload.length < limit) return result;
        } else {
          result.push(...payload.items);
          if (result.length >= payload.total || payload.items.length === 0)
            return result;
        }
      }
    },
    retry: false,
  });
}
export function useWrite(onDone?: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      path,
      method = "POST",
      body,
      prepareBody,
    }: {
      path: string;
      method?: string;
      body?: unknown;
      prepareBody?: () => Promise<unknown>;
    }) =>
      prepareBody
        ? prepareBody().then((prepared) => api(path, method, prepared))
        : api(path, method, body),
    onSuccess: async () => {
      await client.invalidateQueries();
      store.dispatch(notify({ text: "Đã lưu thay đổi.", error: false }));
      onDone?.();
    },
    onError: (error: Error) => {
      store.dispatch(notify({ text: error.message, error: true }));
    },
  });
}
