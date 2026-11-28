-- Apply to existing installations before deploying the secured API.
-- Does not reseed menu items or alter existing orders.
BEGIN;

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


COMMIT;
