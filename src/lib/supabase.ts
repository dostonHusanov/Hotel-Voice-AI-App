import { createClient, SupabaseClient } from "@supabase/supabase-js";
import {
  ALLOWED_STATUS_TRANSITIONS,
  CalculatedOrderItemDTO,
  CalculateOrderResponse,
  centsToDollars,
  CreateOrderResponse,
  formatSGD,
  MenuItemDTO,
  MenuItemRow,
  OrderDTO,
  OrderItemDTO,
  OrderItemInput,
  OrderStatus,
  VALID_ORDER_STATUSES,
} from "./types";

export class DatabaseSetupError extends Error {
  public readonly setupRequired = true;
  public readonly statusCode = 503;

  constructor(message: string) {
    super(message);
    this.name = "DatabaseSetupError";
  }
}

export class ValidationError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "ValidationError";
    this.statusCode = statusCode;
  }
}

const WORD_NUMBERS: Record<string, number> = {
  zero: 0,
  one: 1,
  a: 1,
  an: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

const MENU_ALIAS_MAP: Record<string, string> = {
  chicken_burger: "chicken_burger",
  chicken_burgers: "chicken_burger",
  chickenburger: "chicken_burger",
  chicken: "chicken_burger",

  beef_burger: "beef_burger",
  beef_burgers: "beef_burger",
  beefburger: "beef_burger",
  wagyu_burger: "beef_burger",
  wagyu_beef_burger: "beef_burger",
  beef: "beef_burger",

  club_sandwich: "club_sandwich",
  club_sandwiches: "club_sandwich",
  clubsandwich: "club_sandwich",
  sandwich: "club_sandwich",
  club: "club_sandwich",

  french_fries: "french_fries",
  french_fry: "french_fries",
  frenchfries: "french_fries",
  fries: "french_fries",
  chips: "french_fries",

  caesar_salad: "caesar_salad",
  caesar_salads: "caesar_salad",
  caesarsalad: "caesar_salad",
  ceasar_salad: "caesar_salad",
  salad: "caesar_salad",
  caesar: "caesar_salad",

  coke: "coke",
  cokes: "coke",
  coca_cola: "coke",
  cocacola: "coke",
  cola: "coke",

  orange_juice: "orange_juice",
  orange_juices: "orange_juice",
  orangejuice: "orange_juice",
  fresh_orange_juice: "orange_juice",
  oj: "orange_juice",
  juice: "orange_juice",

  water: "water",
  waters: "water",
  mineral_water: "water",
  still_water: "water",
  bottled_water: "water",
};

export function normalizeMenuItemId(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  return MENU_ALIAS_MAP[cleaned] || cleaned;
}

function isUnconfiguredValue(val: string | undefined): boolean {
  if (!val || val.trim() === "") return true;
  const trimmed = val.trim();
  return (
    trimmed.includes("your-project-ref.supabase.co") ||
    trimmed === "your_supabase_service_role_key_here" ||
    trimmed === "your_supabase_url_here"
  );
}

export function getServerSupabaseClient(): SupabaseClient {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (isUnconfiguredValue(supabaseUrl) || isUnconfiguredValue(serviceRoleKey)) {
    throw new DatabaseSetupError(
      "Database setup incomplete: Please configure NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your environment variables and run supabase/schema.sql.",
    );
  }

  return createClient(supabaseUrl!, serviceRoleKey!, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function handleSupabaseError(error: {
  code?: string;
  message?: string;
  details?: string;
}): never {
  const msg = error.message || "Unknown database error";
  if (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    (msg.includes("relation") && msg.includes("does not exist")) ||
    msg.includes("Could not find the table") ||
    msg.includes("fetch failed") ||
    msg.includes("ENOTFOUND")
  ) {
    throw new DatabaseSetupError(
      `Database setup incomplete or unreachable (${msg}). Run supabase/schema.sql in your Supabase SQL Editor and verify NEXT_PUBLIC_SUPABASE_URL.`,
    );
  }
  throw new Error(msg);
}

/**
 * Fetches all menu items from the database.
 */
export async function getMenuItems(
  onlyAvailable = true,
): Promise<MenuItemDTO[]> {
  const supabase = getServerSupabaseClient();

  let query = supabase
    .from("menu_items")
    .select(
      "id, name, category, description, price_cents, available, sort_order",
    )
    .order("sort_order", { ascending: true });

  if (onlyAvailable) {
    query = query.eq("available", true);
  }

  const { data, error } = await query;

  if (error) {
    handleSupabaseError(error);
  }

  return ((data ?? []) as MenuItemRow[]).map((row) => ({
    id: row.id,
    name: row.name,
    category: row.category,
    description: row.description,
    price_cents: row.price_cents,
    price: centsToDollars(row.price_cents),
    currency: "SGD",
    available: row.available,
  }));
}

function parseQuantityValue(rawQty: unknown): number {
  if (typeof rawQty === "number") return rawQty;
  if (typeof rawQty === "string") {
    const lower = rawQty.trim().toLowerCase();
    if (lower in WORD_NUMBERS) {
      return WORD_NUMBERS[lower];
    }
    if (lower !== "" && !Number.isNaN(Number(lower))) {
      return Number(lower);
    }
  }
  return Number.NaN;
}

function parseStringItemEntry(entry: string): {
  menu_item_id: string;
  quantity: number;
} {
  const trimmed = entry.trim();
  const leadingMatch = trimmed.match(
    /^(-?\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|a|an)\s*(?:x|×|\*)?\s+(.+)$/i,
  );
  if (leadingMatch) {
    return {
      quantity: parseQuantityValue(leadingMatch[1]),
      menu_item_id: leadingMatch[2].trim(),
    };
  }
  const trailingMatch = trimmed.match(
    /^(.+?)\s*(?:x|×|:)\s*(-?\d+(?:\.\d+)?)$/i,
  );
  if (trailingMatch) {
    return {
      menu_item_id: trailingMatch[1].trim(),
      quantity: parseQuantityValue(trailingMatch[2]),
    };
  }
  return {
    menu_item_id: trimmed,
    quantity: 1,
  };
}

/**
 * Validates raw items input
 */
export function validateOrderItemsInput(itemsInput: unknown): OrderItemInput[] {
  let items: unknown = itemsInput;

  if (typeof items === "string") {
    const trimmed = items.trim();
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      try {
        items = JSON.parse(trimmed);
      } catch {
        items = trimmed
          .split(/,|;|\band\b/i)
          .map((s) => s.trim())
          .filter(Boolean);
      }
    } else if (trimmed.length > 0) {
      items = trimmed
        .split(/,|;|\band\b/i)
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }

  if (items && typeof items === "object" && !Array.isArray(items)) {
    const obj = items as Record<string, unknown>;
    const hasExplicitItemKey =
      obj.menu_item_id !== undefined ||
      obj.id !== undefined ||
      obj.item_id !== undefined ||
      obj.menu_item !== undefined ||
      obj.item !== undefined ||
      obj.name !== undefined;

    if (hasExplicitItemKey) {
      items = [obj];
    } else {
      items = Object.entries(obj).map(([k, v]) => ({
        menu_item_id: k,
        quantity: v,
      }));
    }
  }

  if (!Array.isArray(items) || items.length === 0) {
    throw new ValidationError("Order must contain a non-empty 'items' array.");
  }

  if (items.length > 25) {
    throw new ValidationError(
      "Too many line items in a single order (maximum 25).",
    );
  }

  const aggregated = new Map<string, number>();

  for (let i = 0; i < items.length; i++) {
    let raw = items[i];
    if (typeof raw === "string") {
      raw = parseStringItemEntry(raw);
    }

    if (!raw || typeof raw !== "object") {
      throw new ValidationError(
        `Item at index ${i} must be an object with menu_item_id and quantity.`,
      );
    }

    const obj = raw as Record<string, unknown>;
    const rawId =
      obj.menu_item_id ??
      obj.id ??
      obj.item_id ??
      obj.menu_item ??
      obj.item ??
      obj.name ??
      obj.product ??
      obj.dish;

    const rawQty =
      obj.quantity !== undefined
        ? obj.quantity
        : obj.qty !== undefined
          ? obj.qty
          : obj.count !== undefined
            ? obj.count
            : obj.amount !== undefined
              ? obj.amount
              : 1;

    if (typeof rawId !== "string" || rawId.trim() === "") {
      throw new ValidationError(
        `Item at index ${i} is missing a valid 'menu_item_id' string.`,
      );
    }

    const normalizedId = normalizeMenuItemId(rawId);
    const parsedQty = parseQuantityValue(rawQty);

    if (
      typeof parsedQty !== "number" ||
      !Number.isInteger(parsedQty) ||
      parsedQty <= 0 ||
      parsedQty > 50
    ) {
      throw new ValidationError(
        `Invalid quantity for item '${normalizedId}'. Quantity must be a whole number between 1 and 50.`,
      );
    }

    const nextQty = (aggregated.get(normalizedId) ?? 0) + parsedQty;
    if (nextQty > 50) {
      throw new ValidationError(
        `Total quantity for item '${normalizedId}' exceeds the maximum limit of 50.`,
      );
    }
    aggregated.set(normalizedId, nextQty);
  }

  return Array.from(aggregated.entries()).map(([menu_item_id, quantity]) => ({
    menu_item_id,
    quantity,
  }));
}

/**
 * Validates items against the database menu_items table and computes pricing in integer cents.
 */
export async function calculateOrderFromDatabase(
  rawItems: unknown,
): Promise<CalculateOrderResponse> {
  const normalizedItems = validateOrderItemsInput(rawItems);
  const supabase = getServerSupabaseClient();

  const itemIds = normalizedItems.map((i) => i.menu_item_id);

  const { data, error } = await supabase
    .from("menu_items")
    .select(
      "id, name, category, description, price_cents, available, sort_order",
    )
    .in("id", itemIds);

  if (error) {
    handleSupabaseError(error);
  }

  const menuMap = new Map<string, MenuItemRow>();
  for (const row of (data ?? []) as MenuItemRow[]) {
    menuMap.set(row.id, row);
  }

  const calculatedItems: CalculatedOrderItemDTO[] = [];
  let totalCents = 0;

  for (const reqItem of normalizedItems) {
    const dbItem = menuMap.get(reqItem.menu_item_id);
    if (!dbItem) {
      throw new ValidationError(
        `Invalid menu_item_id '${reqItem.menu_item_id}'. Item does not exist on the Grand Haven Hotel menu.`,
      );
    }

    if (!dbItem.available) {
      throw new ValidationError(
        `Menu item '${dbItem.name}' (${dbItem.id}) is currently unavailable.`,
      );
    }

    if (!Number.isInteger(dbItem.price_cents) || dbItem.price_cents <= 0) {
      throw new Error(
        `Invalid database price configuration for item '${dbItem.id}'.`,
      );
    }

    const lineTotalCents = dbItem.price_cents * reqItem.quantity;
    totalCents += lineTotalCents;

    calculatedItems.push({
      menu_item_id: dbItem.id,
      name: dbItem.name,
      quantity: reqItem.quantity,
      unit_price_cents: dbItem.price_cents,
      unit_price: centsToDollars(dbItem.price_cents),
      line_total_cents: lineTotalCents,
      line_total: centsToDollars(lineTotalCents),
    });
  }

  return {
    success: true,
    currency: "SGD",
    items: calculatedItems,
    total_cents: totalCents,
    total: centsToDollars(totalCents),
    formatted_total: formatSGD(totalCents),
  };
}

/**
 * Validates room number format (supports "502", 502, "Room 502", "one two three" -> "123")
 */
export function validateRoomNumber(roomNumberInput: unknown): string {
  if (roomNumberInput === null || roomNumberInput === undefined) {
    throw new ValidationError("Room number is required.");
  }

  let rawString =
    typeof roomNumberInput === "number"
      ? String(roomNumberInput)
      : typeof roomNumberInput === "string"
        ? roomNumberInput
        : "";

  rawString = rawString
    .trim()
    .replace(/^(?:room|suite|rm|number|#)\s*/i, "")
    .trim();

  const tokens = rawString.split(/\s+/);
  if (
    tokens.length > 0 &&
    tokens.every((t) => t.toLowerCase() in WORD_NUMBERS)
  ) {
    rawString = tokens
      .map((t) => String(WORD_NUMBERS[t.toLowerCase()]))
      .join("");
  }

  const cleaned = rawString.trim();

  if (cleaned.length < 1 || cleaned.length > 16) {
    throw new ValidationError(
      "Room number must be between 1 and 16 characters.",
    );
  }

  return cleaned;
}

export function unwrapWebhookBody(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ValidationError("Request body must be a JSON object.");
  }
  const obj = payload as Record<string, unknown>;
  if (
    obj.parameters &&
    typeof obj.parameters === "object" &&
    !Array.isArray(obj.parameters)
  ) {
    return obj.parameters as Record<string, unknown>;
  }
  if (obj.body && typeof obj.body === "object" && !Array.isArray(obj.body)) {
    return obj.body as Record<string, unknown>;
  }
  if (obj.data && typeof obj.data === "object" && !Array.isArray(obj.data)) {
    return obj.data as Record<string, unknown>;
  }
  return obj;
}

export function extractItemsFromBody(rawPayload: unknown): unknown {
  const body = unwrapWebhookBody(rawPayload);
  if (body.items !== undefined) return body.items;
  if (body.order_items !== undefined) return body.order_items;
  if (body.menu_items !== undefined) return body.menu_items;
  if (body.order !== undefined) return body.order;
  if (body.dishes !== undefined) return body.dishes;
  if (body.products !== undefined) return body.products;
  if (
    body.menu_item_id !== undefined ||
    body.item !== undefined ||
    body.menu_item !== undefined ||
    body.name !== undefined
  ) {
    return [
      {
        menu_item_id:
          body.menu_item_id ?? body.item ?? body.menu_item ?? body.name,
        quantity: body.quantity ?? body.qty ?? body.count ?? 1,
      },
    ];
  }
  return undefined;
}

/**
 * Atomically creates a confirmed order with idempotency protection.
 */
export async function createConfirmedOrder(
  rawPayload: unknown,
): Promise<CreateOrderResponse> {
  const body = unwrapWebhookBody(rawPayload);

  if (body.confirmed !== true) {
    throw new ValidationError(
      "Order rejected: 'confirmed' must be explicitly set to true after guest confirmation.",
    );
  }
  const roomNumber = validateRoomNumber(
    body.room_number ?? body.roomNumber ?? body.room ?? body.suite,
  );
  const normalizedItems = validateOrderItemsInput(extractItemsFromBody(body));

  const rawSpecial =
    body.special_instructions ??
    body.specialInstructions ??
    body.notes ??
    body.instructions ??
    body.comment ??
    "";
  if (typeof rawSpecial !== "string" || rawSpecial.trim().length > 500) {
    throw new ValidationError(
      "Special instructions must be text of at most 500 characters.",
    );
  }
  const specialInstructions = rawSpecial.trim();
  const rawIdemp = body.idempotency_key ?? body.idempotencyKey;
  if (
    typeof rawIdemp !== "string" ||
    rawIdemp.trim().length < 3 ||
    rawIdemp.trim().length > 128
  ) {
    throw new ValidationError(
      "A stable idempotency_key of 3 to 128 characters is required. Reuse it only when retrying this order.",
    );
  }
  const idempotencyKey = rawIdemp.trim();
  const supabase = getServerSupabaseClient();
  const checkReplay = (order: CreateOrderResponse) => {
    const signature = (items: OrderItemInput[]) =>
      items
        .map((i) => `${i.menu_item_id}:${i.quantity}`)
        .sort()
        .join(",");
    if (
      order.room_number !== roomNumber ||
      order.special_instructions !== specialInstructions ||
      signature(order.items) !== signature(normalizedItems)
    ) {
      throw new ValidationError(
        "This idempotency key is already used for a different order.",
        409,
      );
    }
    return order;
  };
  const existing = await findOrderByIdempotencyKey(supabase, idempotencyKey);
  if (existing) return checkReplay(existing);
  const calculation = await calculateOrderFromDatabase(normalizedItems);

  // 2. Try atomic PostgreSQL RPC function (defined in supabase/schema.sql)
  const rpcPayload = calculation.items.map((item) => ({
    menu_item_id: item.menu_item_id,
    quantity: item.quantity,
  }));

  const { data: rpcData, error: rpcError } = await supabase.rpc(
    "create_order_atomic",
    {
      p_room_number: roomNumber,
      p_special_instructions: specialInstructions,
      p_confirmed: true,
      p_idempotency_key: idempotencyKey,
      p_items: rpcPayload,
    },
  );

  if (rpcError) {
    if (rpcError.code === "23514") throw new ValidationError(rpcError.message);
    if (rpcError.code === "PGRST202" || rpcError.code === "42883") {
      throw new DatabaseSetupError(
        "Order submission is unavailable. Apply supabase/schema.sql to enable atomic order creation.",
      );
    }
    handleSupabaseError(rpcError);
  }
  // Read the committed snapshot, including on concurrent idempotent replays.
  // Never return a pre-transaction quote with a different persisted total.
  const stored = await findOrderByIdempotencyKey(supabase, idempotencyKey);
  if (!stored || !rpcData)
    throw new Error(
      "The saved order could not be verified. Retry with the same idempotency key.",
    );
  checkReplay(stored);
  return { ...stored, idempotent_replay: Boolean(rpcData.idempotent_replay) };
}

async function findOrderByIdempotencyKey(
  supabase: SupabaseClient,
  idempotencyKey: string,
): Promise<CreateOrderResponse | null> {
  const { data: existingOrder, error } = await supabase
    .from("orders")
    .select(
      "id, room_number, status, special_instructions, total_cents, order_items(menu_item_id, item_name, quantity, unit_price_cents, line_total_cents)",
    )
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();

  if (error) {
    handleSupabaseError(error);
  }

  if (!existingOrder) {
    return null;
  }

  const rawItems = Array.isArray(existingOrder.order_items)
    ? existingOrder.order_items
    : [];

  const items: CalculatedOrderItemDTO[] = rawItems.map(
    (item: {
      menu_item_id: string;
      item_name: string;
      quantity: number;
      unit_price_cents: number;
      line_total_cents: number;
    }) => ({
      menu_item_id: item.menu_item_id,
      name: item.item_name,
      quantity: item.quantity,
      unit_price_cents: item.unit_price_cents,
      unit_price: centsToDollars(item.unit_price_cents),
      line_total_cents: item.line_total_cents,
      line_total: centsToDollars(item.line_total_cents),
    }),
  );

  return {
    success: true,
    order_id: existingOrder.id,
    room_number: existingOrder.room_number,
    total: centsToDollars(existingOrder.total_cents),
    total_cents: existingOrder.total_cents,
    currency: "SGD",
    status: existingOrder.status as OrderStatus,
    items,
    special_instructions: existingOrder.special_instructions ?? "",
    idempotent_replay: true,
  };
}

/**
 * Lists all orders with their items, sorted newest first.
 */
export async function listOrders(
  statusFilter?: string | null,
): Promise<OrderDTO[]> {
  const supabase = getServerSupabaseClient();

  if (
    statusFilter &&
    !VALID_ORDER_STATUSES.includes(statusFilter as OrderStatus)
  ) {
    throw new ValidationError("Invalid order status filter.");
  }
  const columns =
    "id, room_number, status, special_instructions, total_cents, confirmed, idempotency_key, created_at, updated_at, order_items(id, menu_item_id, item_name, quantity, unit_price_cents, line_total_cents)";
  const data: Record<string, unknown>[] = [];
  // Fetch every active ticket so historical deliveries cannot hide waiting guests.
  if (statusFilter !== "delivered") {
    for (let offset = 0; ; offset += 500) {
      let query = supabase
        .from("orders")
        .select(columns)
        .neq("status", "delivered")
        .order("created_at", { ascending: false })
        .order("id")
        .range(offset, offset + 499);
      if (statusFilter) query = query.eq("status", statusFilter);
      const result = await query;
      if (result.error) handleSupabaseError(result.error);
      data.push(...(result.data ?? []));
      if ((result.data?.length ?? 0) < 500) break;
    }
  }
  if (!statusFilter || statusFilter === "delivered") {
    const result = await supabase
      .from("orders")
      .select(columns)
      .eq("status", "delivered")
      .order("created_at", { ascending: false })
      .limit(200);
    if (result.error) handleSupabaseError(result.error);
    data.push(...(result.data ?? []));
  }

  return (data ?? []).map((row: Record<string, unknown>) => {
    const rawItems = Array.isArray(row.order_items) ? row.order_items : [];
    const items: OrderItemDTO[] = rawItems.map(
      (item: Record<string, unknown>) => ({
        id: String(item.id),
        menu_item_id: String(item.menu_item_id),
        item_name: String(item.item_name),
        quantity: Number(item.quantity),
        unit_price_cents: Number(item.unit_price_cents),
        unit_price: centsToDollars(Number(item.unit_price_cents)),
        line_total_cents: Number(item.line_total_cents),
        line_total: centsToDollars(Number(item.line_total_cents)),
      }),
    );

    const totalCents = Number(row.total_cents);

    return {
      id: String(row.id),
      room_number: String(row.room_number),
      status: row.status as OrderStatus,
      special_instructions: String(row.special_instructions ?? ""),
      total_cents: totalCents,
      total: centsToDollars(totalCents),
      currency: "SGD",
      confirmed: Boolean(row.confirmed),
      idempotency_key: String(row.idempotency_key),
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
      items,
    };
  });
}

/**
 * Updates an order's status, strictly enforcing:
 * pending -> preparing -> ready -> delivered
 */
export async function updateOrderStatus(
  orderId: string,
  nextStatusInput: unknown,
): Promise<OrderDTO> {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      orderId,
    )
  ) {
    throw new ValidationError("A valid order ID is required.");
  }

  if (
    typeof nextStatusInput !== "string" ||
    !VALID_ORDER_STATUSES.includes(nextStatusInput as OrderStatus)
  ) {
    throw new ValidationError(
      `Invalid status '${String(nextStatusInput)}'. Valid statuses are: ${VALID_ORDER_STATUSES.join(", ")}.`,
    );
  }

  const nextStatus = nextStatusInput as OrderStatus;
  const supabase = getServerSupabaseClient();

  const { data: currentOrder, error: fetchError } = await supabase
    .from("orders")
    .select("id, status")
    .eq("id", orderId)
    .maybeSingle();

  if (fetchError) {
    handleSupabaseError(fetchError);
  }

  if (!currentOrder) {
    throw new ValidationError(`Order '${orderId}' not found.`, 404);
  }

  const currentStatus = currentOrder.status as OrderStatus;
  const allowedNext = ALLOWED_STATUS_TRANSITIONS[currentStatus];

  if (allowedNext !== nextStatus) {
    throw new ValidationError(
      `Invalid status transition from '${currentStatus}' to '${nextStatus}'. Allowed progression is: pending -> preparing -> ready -> delivered.`,
    );
  }

  const { data: updated, error: updateError } = await supabase
    .from("orders")
    .update({
      status: nextStatus,
      updated_at: new Date().toISOString(),
    })
    .eq("id", orderId)
    .eq("status", currentStatus)
    .select(
      "id, room_number, status, special_instructions, total_cents, confirmed, idempotency_key, created_at, updated_at, order_items(id, menu_item_id, item_name, quantity, unit_price_cents, line_total_cents)",
    )
    .maybeSingle();

  if (updateError) {
    if (updateError.code === "23514") {
      throw new ValidationError(updateError.message);
    }
    handleSupabaseError(updateError);
  }

  if (!updated)
    throw new ValidationError(
      "This order changed on another screen. Refresh and try again.",
      409,
    );

  const rawItems = Array.isArray(updated.order_items)
    ? updated.order_items
    : [];
  const items: OrderItemDTO[] = rawItems.map(
    (item: Record<string, unknown>) => ({
      id: String(item.id),
      menu_item_id: String(item.menu_item_id),
      item_name: String(item.item_name),
      quantity: Number(item.quantity),
      unit_price_cents: Number(item.unit_price_cents),
      unit_price: centsToDollars(Number(item.unit_price_cents)),
      line_total_cents: Number(item.line_total_cents),
      line_total: centsToDollars(Number(item.line_total_cents)),
    }),
  );

  const totalCents = Number(updated.total_cents);

  return {
    id: String(updated.id),
    room_number: String(updated.room_number),
    status: updated.status as OrderStatus,
    special_instructions: String(rowValueString(updated.special_instructions)),
    total_cents: totalCents,
    total: centsToDollars(totalCents),
    currency: "SGD",
    confirmed: Boolean(updated.confirmed),
    idempotency_key: String(updated.idempotency_key),
    created_at: String(updated.created_at),
    updated_at: String(updated.updated_at),
    items,
  };
}

function rowValueString(val: unknown): string {
  return typeof val === "string" ? val : "";
}
