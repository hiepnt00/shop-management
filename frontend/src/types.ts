export interface Sku {
  id: string;
  skuCode: string;
  defaultSalePrice?: number;
  color?: string;
  size?: string;
  product?: { name: string; code: string };
  images?: SkuImage[];
}
export interface SkuImage {
  id: string;
  position: number;
  publicUrl: string;
}
export interface Product {
  id: string;
  code: string;
  name: string;
  category?: string;
  productUrl?: string;
  skus: Sku[];
}
export interface OrderLine {
  id?: string;
  skuId: string;
  sku?: Sku;
  quantity: number;
  unitSalePrice: number;
  unitPurchasePrice?: number | null;
  allocatedQuantity?: number;
  shortageQuantity?: number;
  cogs?: number;
}
export interface ReceiptLine {
  id?: string;
  skuId: string;
  sku?: Sku;
  orderedQuantity: number;
  receivedQuantity: number;
  unitCost: number;
}
export interface Receipt {
  id: string;
  receiptCode: string;
  supplierName: string;
  isPaid?: boolean;
  orderedAt: string;
  receivedAt?: string | null;
  note?: string;
  lines: ReceiptLine[];
  status: "DRAFT" | "RECEIVED";
}
export type Status =
  | "NEW"
  | "CONFIRMED"
  | "WAITING"
  | "IN_TRANSIT"
  | "RETURNING"
  | "RETURN_COMPLETED"
  | "DELIVERED"
  | "CANCELLED";
export interface Shipping {
  shippedAt?: string | null;
  carrierName?: string;
  trackingCode?: string;
  shippingFee?: number;
  shippingPayer?: "SHOP" | "CUSTOMER" | null;
  codAmount?: ReportInteger;
  actualReturnShippingFee?: number;
  note?: string;
}
export interface Order {
  id: string;
  orderCode: string;
  salesChannel?: string;
  customerName: string;
  shippingAddress: string;
  phone: string;
  paymentMethod: "COD" | "PREPAID";
  note?: string;
  orderDate: string;
  createdAt: string;
  updatedAt: string;
  items: OrderLine[];
  shipping: Shipping;
  status: Status;
  newColumnSortOrder?: number;
  cancelledAt?: string;
  canRestore?: boolean;
}
export interface Expense {
  id: string;
  expenseDate: string;
  amount: number;
  description?: string;
  sourceType?: string;
}
export interface Stock {
  skuId: string;
  sku: Sku;
  physical: number;
  reserved: number;
  available: number;
  shortage: number;
  incoming: number;
}
export type ReportInteger = number | string;
export interface Series {
  date: string;
  revenue: ReportInteger;
  profit: ReportInteger;
  totalExpenses: ReportInteger;
}
export interface Summary {
  totalExpenses: ReportInteger;
  profit: ReportInteger;
  capitalSpent: ReportInteger | null;
  moneyCollected: ReportInteger | null;
}
export interface User {
  id: string;
  username: string;
  fullName?: string;
}
