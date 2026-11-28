-- =============================================================================
-- HotelVoice AI — Grand Haven Hotel
-- Supabase PostgreSQL Schema, Constraints, Indexes, Atomic RPC & Seed Data
-- =============================================================================

-- Enable UUID generation extension
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. MENU ITEMS TABLE (Source of Truth for Pricing & Availability)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.menu_items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('Mains', 'Sides & Salads', 'Beverages')),
  description TEXT NOT NULL DEFAULT '',
  price_cents INTEGER NOT NULL CHECK (price_cents > 0),
  available BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_menu_items_available_sort
  ON public.menu_items (available, sort_order);

-- -----------------------------------------------------------------------------
-- 2. ORDERS TABLE
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_number TEXT NOT NULL CHECK (char_length(btrim(room_number)) BETWEEN 1 AND 16),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'preparing', 'ready', 'delivered')),
  special_instructions TEXT NOT NULL DEFAULT '',
  total_cents INTEGER NOT NULL CHECK (total_cents > 0),
  confirmed BOOLEAN NOT NULL DEFAULT TRUE CHECK (confirmed = TRUE),
  idempotency_key TEXT NOT NULL UNIQUE CHECK (char_length(btrim(idempotency_key)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_status_created_at
  ON public.orders (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_created_at_desc
  ON public.orders (created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_idempotency_key
  ON public.orders (idempotency_key);

-- -----------------------------------------------------------------------------
-- 3. ORDER ITEMS TABLE
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  menu_item_id TEXT NOT NULL REFERENCES public.menu_items(id) ON DELETE RESTRICT,
  item_name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 50),
  unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents > 0),
  line_total_cents INTEGER NOT NULL CHECK (line_total_cents = quantity * unit_price_cents),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id
  ON public.order_items (order_id);

-- -----------------------------------------------------------------------------
-- 4. STATUS TRANSITION & TIMESTAMP TRIGGER
-- Enforces strict progression: pending -> preparing -> ready -> delivered
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_order_status_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    IF NOT (
      (OLD.status = 'pending' AND NEW.status = 'preparing') OR
      (OLD.status = 'preparing' AND NEW.status = 'ready') OR
      (OLD.status = 'ready' AND NEW.status = 'delivered')
    ) THEN
      RAISE EXCEPTION 'Invalid order status transition from "%" to "%". Allowed sequence: pending -> preparing -> ready -> delivered.',
        OLD.status, NEW.status
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_order_status_transition ON public.orders;

CREATE TRIGGER trg_enforce_order_status_transition
  BEFORE UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_order_status_transition();

-- -----------------------------------------------------------------------------
-- 5. ATOMIC ORDER CREATION RPC
-- Inserts order + order_items in a single database transaction with
-- idempotency and backend-enforced pricing from menu_items.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_order_atomic(
  p_room_number TEXT,
  p_special_instructions TEXT,
  p_confirmed BOOLEAN,
  p_idempotency_key TEXT,
  p_items JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing_order public.orders%ROWTYPE;
  v_new_order public.orders%ROWTYPE;
  v_item JSONB;
  v_menu_item public.menu_items%ROWTYPE;
  v_quantity INTEGER;
  v_line_total INTEGER;
  v_total_cents INTEGER := 0;
BEGIN
  IF p_confirmed IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Order must be explicitly confirmed by the guest.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_room_number IS NULL OR char_length(btrim(p_room_number)) = 0 THEN
    RAISE EXCEPTION 'Room number is required.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_idempotency_key IS NULL OR char_length(btrim(p_idempotency_key)) = 0 THEN
    RAISE EXCEPTION 'Idempotency key is required.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one menu item is required.'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Check idempotency key first
  SELECT * INTO v_existing_order
  FROM public.orders
  WHERE idempotency_key = btrim(p_idempotency_key)
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'order_id', v_existing_order.id,
      'room_number', v_existing_order.room_number,
      'total_cents', v_existing_order.total_cents,
      'status', v_existing_order.status,
      'created_at', v_existing_order.created_at,
      'idempotent_replay', TRUE
    );
  END IF;

  -- First pass: validate items against menu_items and calculate total_cents
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_quantity := (v_item->>'quantity')::INTEGER;
    IF v_quantity IS NULL OR v_quantity <= 0 OR v_quantity > 50 THEN
      RAISE EXCEPTION 'Invalid quantity (%) for item "%". Quantity must be between 1 and 50.',
        v_item->>'quantity', v_item->>'menu_item_id'
        USING ERRCODE = 'check_violation';
    END IF;

    SELECT * INTO v_menu_item
    FROM public.menu_items
    WHERE id = (v_item->>'menu_item_id') AND available = TRUE
    FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Menu item "%" is invalid or currently unavailable.',
        v_item->>'menu_item_id'
        USING ERRCODE = 'check_violation';
    END IF;

    v_line_total := v_menu_item.price_cents * v_quantity;
    v_total_cents := v_total_cents + v_line_total;
  END LOOP;

  -- Insert order row
  INSERT INTO public.orders (
    room_number,
    status,
    special_instructions,
    total_cents,
    confirmed,
    idempotency_key
  ) VALUES (
    btrim(p_room_number),
    'pending',
    COALESCE(btrim(p_special_instructions), ''),
    v_total_cents,
    TRUE,
    btrim(p_idempotency_key)
  )
  RETURNING * INTO v_new_order;

  -- Second pass: insert order_items rows
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_quantity := (v_item->>'quantity')::INTEGER;
    SELECT * INTO v_menu_item
    FROM public.menu_items
    WHERE id = (v_item->>'menu_item_id') AND available = TRUE;

    v_line_total := v_menu_item.price_cents * v_quantity;

    INSERT INTO public.order_items (
      order_id,
      menu_item_id,
      item_name,
      quantity,
      unit_price_cents,
      line_total_cents
    ) VALUES (
      v_new_order.id,
      v_menu_item.id,
      v_menu_item.name,
      v_quantity,
      v_menu_item.price_cents,
      v_line_total
    );
  END LOOP;

  RETURN jsonb_build_object(
    'order_id', v_new_order.id,
    'room_number', v_new_order.room_number,
    'total_cents', v_new_order.total_cents,
    'status', v_new_order.status,
    'created_at', v_new_order.created_at,
    'idempotent_replay', FALSE
  );
EXCEPTION
  WHEN unique_violation THEN
    -- Handle concurrent race on idempotency_key
    SELECT * INTO v_existing_order
    FROM public.orders
    WHERE idempotency_key = btrim(p_idempotency_key)
    LIMIT 1;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'order_id', v_existing_order.id,
        'room_number', v_existing_order.room_number,
        'total_cents', v_existing_order.total_cents,
        'status', v_existing_order.status,
        'created_at', v_existing_order.created_at,
        'idempotent_replay', TRUE
      );
    END IF;
    RAISE;
END;
$$;

-- This SECURITY DEFINER function bypasses RLS. Only the authenticated server
-- may execute it; granting PUBLIC access would expose order replay data.
REVOKE ALL ON FUNCTION public.create_order_atomic(TEXT, TEXT, BOOLEAN, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_atomic(TEXT, TEXT, BOOLEAN, TEXT, JSONB) TO service_role;

-- -----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY (RLS)
-- Protect guest data; server routes access via SUPABASE_SERVICE_ROLE_KEY.
-- -----------------------------------------------------------------------------
ALTER TABLE public.menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read access to menu_items" ON public.menu_items;
CREATE POLICY "Allow public read access to menu_items"
  ON public.menu_items
  FOR SELECT
  USING (true);

-- -----------------------------------------------------------------------------
-- 7. SEED DATA — Grand Haven Hotel In-Room Dining Menu
-- Prices stored in integer cents (SGD). Final prices, no extra tax/service fee.
-- -----------------------------------------------------------------------------
INSERT INTO public.menu_items (id, name, category, description, price_cents, available, sort_order)
VALUES
  (
    'chicken_burger',
    'Chicken Burger',
    'Mains',
    'Crispy free-range chicken breast, truffle herb aioli, aged cheddar, and brioche bun.',
    1400,
    TRUE,
    1
  ),
  (
    'beef_burger',
    'Beef Burger',
    'Mains',
    'Prime Wagyu beef patty, caramelized shallots, smoked gruyère, and house signature sauce.',
    1800,
    TRUE,
    2
  ),
  (
    'club_sandwich',
    'Club Sandwich',
    'Mains',
    'Triple-decker toasted sourdough with roasted turkey, smoked streaky bacon, egg, and avocado.',
    1600,
    TRUE,
    3
  ),
  (
    'caesar_salad',
    'Caesar Salad',
    'Sides & Salads',
    'Crisp baby romaine hearts, 24-month Parmigiano-Reggiano, garlic herb croutons, and classic dressing.',
    1200,
    TRUE,
    4
  ),
  (
    'french_fries',
    'French Fries',
    'Sides & Salads',
    'Hand-cut golden russet potatoes tossed with sea salt and rosemary.',
    600,
    TRUE,
    5
  ),
  (
    'orange_juice',
    'Orange Juice',
    'Beverages',
    'Freshly cold-pressed Valencia oranges, served chilled.',
    600,
    TRUE,
    6
  ),
  (
    'coke',
    'Coke',
    'Beverages',
    'Classic Coca-Cola served chilled with lemon and ice.',
    500,
    TRUE,
    7
  ),
  (
    'water',
    'Water',
    'Beverages',
    'Still artisanal mineral water (500ml).',
    300,
    TRUE,
    8
  )
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  category = EXCLUDED.category,
  description = EXCLUDED.description,
  price_cents = EXCLUDED.price_cents,
  available = EXCLUDED.available,
  sort_order = EXCLUDED.sort_order;

