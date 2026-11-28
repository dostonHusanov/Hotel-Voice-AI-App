export type MenuCategory = "Mains" | "Sides & Salads" | "Beverages";

export type OrderStatus = "pending" | "preparing" | "ready" | "delivered";

export const VALID_ORDER_STATUSES: readonly OrderStatus[] = [
  "pending",
  "preparing",
  "ready",
  "delivered",
] as const;

export const ALLOWED_STATUS_TRANSITIONS: Record<
  OrderStatus,
  OrderStatus | null
> = {
  pending: "preparing",
  preparing: "ready",
  ready: "delivered",
  delivered: null,
};

export interface MenuItemRow {
  id: string;
  name: string;
  category: MenuCategory;
  description: string;
  price_cents: number;
  available: boolean;
  sort_order: number;
  created_at?: string;
}

export interface MenuItemDTO {
  id: string;
  name: string;
  category: MenuCategory;
  description: string;
  price_cents: number;
  price: number; // SGD dollars (e.g. 14)
  currency: "SGD";
  available: boolean;
}

export interface OrderItemInput {
  menu_item_id: string;
  quantity: number;
}

export interface CalculatedOrderItemDTO {
  menu_item_id: string;
  name: string;
  quantity: number;
  unit_price_cents: number;
  unit_price: number;
  line_total_cents: number;
  line_total: number;
}

export interface CalculateOrderResponse {
  success: true;
  currency: "SGD";
  items: CalculatedOrderItemDTO[];
  total_cents: number;
  total: number;
  formatted_total: string;
}

export interface CreateOrderRequest {
  room_number: string;
  items: OrderItemInput[];
  special_instructions?: string;
  confirmed: boolean;
  idempotency_key: string;
}

export interface CreateOrderResponse {
  success: true;
  order_id: string;
  room_number: string;
  total: number;
  total_cents: number;
  currency: "SGD";
  status: OrderStatus;
  items: CalculatedOrderItemDTO[];
  special_instructions: string;
  idempotent_replay?: boolean;
}

export interface OrderItemDTO {
  id: string;
  menu_item_id: string;
  item_name: string;
  quantity: number;
  unit_price_cents: number;
  unit_price: number;
  line_total_cents: number;
  line_total: number;
}

export interface OrderDTO {
  id: string;
  room_number: string;
  status: OrderStatus;
  special_instructions: string;
  total_cents: number;
  total: number;
  currency: "SGD";
  confirmed: boolean;
  idempotency_key: string;
  created_at: string;
  updated_at: string;
  items: OrderItemDTO[];
}

export function centsToDollars(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

export function formatSGD(cents: number): string {
  const dollars = cents / 100;
  return Number.isInteger(dollars)
    ? `SGD ${dollars}`
    : `SGD ${dollars.toFixed(2)}`;
}
