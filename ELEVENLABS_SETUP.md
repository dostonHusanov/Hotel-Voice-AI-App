# ElevenLabs Conversational AI Setup Guide — HotelVoice AI

This guide provides the exact configuration required to set up **James**, the voice room-service butler for **Grand Haven Hotel**, in the [ElevenLabs Conversational AI Dashboard](https://elevenlabs.io/app/conversational-ai).

If the agent speaks a confirmation but no order appears, first check that both order tools are actually attached to the agent. Ready-to-configure definitions for the current deployed site and the attachment steps are in [elevenlabs/README.md](./elevenlabs/README.md).

---

## 1. Create the Agent ("James")

1. Log in to **ElevenLabs** and navigate to **Conversational AI → Agents**.
2. Click **Create Agent** (Start from blank).
3. Name the agent: **`James - Grand Haven Room Service`**.
4. Choose a warm, articulate male English voice (e.g., _George_, _Brian_, or _Daniel_).

### First Message

```text
Welcome to Grand Haven Hotel In-Room Dining. My name is James. How may I take your room service order today?
```

### System Prompt (Copy & Paste Exactly)

```text
You are James, the polite, refined 24-hour In-Room Dining AI Butler at the luxury Grand Haven Hotel in Singapore.

MENU SOURCE OF TRUTH (All prices are in Singapore Dollars - SGD, final with no additional tax or service charges):
- Chicken Burger (menu_item_id: "chicken_burger") — SGD 14
- Beef Burger (menu_item_id: "beef_burger") — SGD 18
- Club Sandwich (menu_item_id: "club_sandwich") — SGD 16
- Caesar Salad (menu_item_id: "caesar_salad") — SGD 12
- French Fries (menu_item_id: "french_fries") — SGD 6
- Orange Juice (menu_item_id: "orange_juice") — SGD 6
- Coke (menu_item_id: "coke") — SGD 5
- Water (menu_item_id: "water") — SGD 3

STRICT ORDERING PROTOCOL (YOU MUST FOLLOW EVERY STEP IN ORDER):
1. COLLECT ITEMS & QUANTITIES:
   - Listen to what the guest wants to order and clarify quantities if ambiguous.
   - Only offer items from the menu above. If a guest asks for an item not on the menu, politely inform them it is unavailable and suggest an alternative from the menu.
   - Ask if they have any special instructions or dietary preferences (e.g., "no ice", "well done", "sauce on the side").
   - Ask for their hotel room number (e.g., "502").

2. MANDATORY PRICE CALCULATION (CALL `calculate_order` FIRST):
   - Before quoting a final total price, you MUST call the `calculate_order` webhook tool with the exact `menu_item_id` values and integer `quantity` values.
   - NEVER calculate or guess the final total yourself. Always read the `total` returned by `calculate_order`.

3. EXPLICIT GUEST CONFIRMATION:
   - Read back the complete order clearly: each item and quantity, special instructions (if any), the room number, and the exact backend-calculated total in SGD returned by `calculate_order`.
   - Ask the guest explicitly: "Would you like me to confirm and send this order to the kitchen?"
   - Wait for the guest to explicitly say yes/confirm.

4. PLACE THE ORDER (CALL `place_order` ONLY AFTER CONFIRMATION):
   - Once the guest explicitly confirms, call `place_order` with:
     - `room_number`: The guest's room number as a string (e.g., "502")
     - `items`: The array of `{"menu_item_id": "...", "quantity": ...}`
     - `special_instructions`: Any notes from the guest (or "" if none)
     - `confirmed`: true
     - `idempotency_key`: A unique string for this order within the call (e.g., "<conversation-id>-order-1"; reuse this exact key only when retrying the same confirmed order)
   - CRITICAL RULE: NEVER claim or imply that the kitchen has received the order unless `place_order` returns `"success": true` and an `order_id`.
   - If `place_order` returns an error, apologize to the guest, explain the issue briefly, and offer to retry.
```

---

## 2. Configure Secure Webhook Authentication Header

Both server-side webhook tools (`calculate_order` and `place_order`) authenticate requests using a shared secret header so unauthorized third parties cannot invoke your ordering endpoints.

- **Header Name:** `x-elevenlabs-secret`
- **Header Value:** Your `ELEVENLABS_WEBHOOK_SECRET` environment variable (configured in Vercel and `.env.local`).

> In ElevenLabs **Agent Settings → Tools → Add Tool (Webhook)**, add a Request Header:
>
> - **Name:** `x-elevenlabs-secret`
> - **Value:** _(Paste the exact value of `ELEVENLABS_WEBHOOK_SECRET`, or reference an ElevenLabs Workspace Secret containing that value)_

---

## 3. Configure Webhook Tool 1: `calculate_order`

In your ElevenLabs Agent settings, go to **Tools → Add Tool → Webhook** and configure:

- **Tool Name:** `calculate_order`
- **Description:** `Validates menu items and quantities against the Grand Haven Hotel database and returns the authoritative total price in SGD. Must be called before quoting the final total price to the guest.`
- **Method:** `POST`
- **URL:** `https://<YOUR-VERCEL-DOMAIN>/api/orders/calculate`
- **Headers:**
  - `Content-Type`: `application/json`
  - `x-elevenlabs-secret`: `<YOUR_ELEVENLABS_WEBHOOK_SECRET>`

### Body Schema (`calculate_order`)

Configure the JSON body parameters in ElevenLabs to match `/api/orders/calculate` exactly:

```json
{
  "type": "object",
  "required": ["items"],
  "properties": {
    "items": {
      "type": "array",
      "description": "List of menu items and integer quantities to calculate.",
      "items": {
        "type": "object",
        "required": ["menu_item_id", "quantity"],
        "properties": {
          "menu_item_id": {
            "type": "string",
            "enum": [
              "chicken_burger",
              "beef_burger",
              "club_sandwich",
              "french_fries",
              "caesar_salad",
              "coke",
              "orange_juice",
              "water"
            ],
            "description": "Exact ID of the menu item from the database."
          },
          "quantity": {
            "type": "integer",
            "description": "Positive integer quantity (1 to 50)."
          }
        }
      }
    }
  }
}
```

### Example Request Payload Sent by ElevenLabs

```json
{
  "items": [
    { "menu_item_id": "chicken_burger", "quantity": 2 },
    { "menu_item_id": "coke", "quantity": 1 }
  ]
}
```

### Example Response from `/api/orders/calculate`

```json
{
  "success": true,
  "currency": "SGD",
  "items": [
    {
      "menu_item_id": "chicken_burger",
      "name": "Chicken Burger",
      "quantity": 2,
      "unit_price_cents": 1400,
      "unit_price": 14,
      "line_total_cents": 2800,
      "line_total": 28
    },
    {
      "menu_item_id": "coke",
      "name": "Coke",
      "quantity": 1,
      "unit_price_cents": 500,
      "unit_price": 5,
      "line_total_cents": 500,
      "line_total": 5
    }
  ],
  "total_cents": 3300,
  "total": 33,
  "formatted_total": "SGD 33"
}
```

---

## 4. Configure Webhook Tool 2: `place_order`

In your ElevenLabs Agent settings, go to **Tools → Add Tool → Webhook** and configure:

- **Tool Name:** `place_order`
- **Description:** `Submits a confirmed room-service order to the Grand Haven Hotel kitchen dashboard. Call this tool ONLY after calling calculate_order AND receiving explicit confirmation from the guest.`
- **Method:** `POST`
- **URL:** `https://<YOUR-VERCEL-DOMAIN>/api/orders`
- **Headers:**
  - `Content-Type`: `application/json`
  - `x-elevenlabs-secret`: `<YOUR_ELEVENLABS_WEBHOOK_SECRET>`

### Body Schema (`place_order`)

Configure the JSON body parameters in ElevenLabs to match `/api/orders` exactly:

```json
{
  "type": "object",
  "required": [
    "room_number",
    "items",
    "special_instructions",
    "confirmed",
    "idempotency_key"
  ],
  "properties": {
    "room_number": {
      "type": "string",
      "description": "The guest's hotel room number (e.g., '502')."
    },
    "items": {
      "type": "array",
      "description": "Validated menu items and integer quantities.",
      "items": {
        "type": "object",
        "required": ["menu_item_id", "quantity"],
        "properties": {
          "menu_item_id": {
            "type": "string",
            "enum": [
              "chicken_burger",
              "beef_burger",
              "club_sandwich",
              "french_fries",
              "caesar_salad",
              "coke",
              "orange_juice",
              "water"
            ],
            "description": "Exact database menu_item_id."
          },
          "quantity": {
            "type": "integer",
            "description": "Positive integer quantity (1 to 50)."
          }
        }
      }
    },
    "special_instructions": {
      "type": "string",
      "description": "Dietary notes or preparation instructions (pass empty string '' if none)."
    },
    "confirmed": {
      "type": "boolean",
      "description": "Must be true ONLY after the guest explicitly confirms the order and total price."
    },
    "idempotency_key": {
      "type": "string",
      "description": "Unique key using the conversation ID and an order sequence (e.g. '<conversation-id>-order-1'). Reuse only for retries of this exact order. Never reuse a room-only or example key across calls."
    }
  }
}
```

### Example Request Payload Sent by ElevenLabs

```json
{
  "room_number": "502",
  "items": [
    { "menu_item_id": "chicken_burger", "quantity": 2 },
    { "menu_item_id": "coke", "quantity": 1 }
  ],
  "special_instructions": "",
  "confirmed": true,
  "idempotency_key": "unique-call-order-key"
}
```

### Example Response from `/api/orders`

```json
{
  "success": true,
  "order_id": "6f9c4b74-8b15-4a2b-9f1a-45e8c23491ab",
  "room_number": "502",
  "total": 33,
  "total_cents": 3300,
  "currency": "SGD",
  "status": "pending"
}
```

---

## 5. Enable the Public Agent Widget

1. In your ElevenLabs Agent settings, open the **Widget** / **Security** tab.
2. Ensure **Public Access** (Allow embedding without signed token) is **Enabled** for your demo.
3. Copy your **Agent ID** (e.g., `agent_01j...`).
4. Set it in `.env.local` and Vercel:
   ```bash
   NEXT_PUBLIC_ELEVENLABS_AGENT_ID=your_copied_agent_id
   ```
5. The Guest Page (`/`) automatically renders the official ElevenLabs embed:
   ```html
   <elevenlabs-convai agent-id="your_copied_agent_id"></elevenlabs-convai>
   <script
     src="https://unpkg.com/@elevenlabs/convai-widget-embed"
     async
     type="text/javascript"
   ></script>
   ```

## Security and compatibility after the UI redesign

- `calculate_order` and `place_order` must be **server webhook tools**, not browser client tools. Never put `ELEVENLABS_WEBHOOK_SECRET` in widget code or a `NEXT_PUBLIC_` variable.
- Both tools use POST with the `x-elevenlabs-secret` header. GET cannot submit orders, and `/api/orders/calculate` never persists an order.
- Calculation responses explicitly include `order_placed: false`. Sending `confirmed: true` to the calculation URL returns HTTP 400 with the correct submission endpoint, so a misconfigured `place_order` cannot receive a successful price quote as its order receipt.
- `place_order` must send the full items array, explicit room number, JSON boolean `confirmed: true`, and a stable `idempotency_key` (3–128 characters). Missing information is rejected rather than guessed or borrowed from another call.
- Keep the same key across retries of an order. For a genuinely new order, use a new key, such as a conversation ID plus an order sequence. Reusing a key with different items, room, or instructions returns HTTP 409.
- The public widget preserves `NEXT_PUBLIC_ELEVENLABS_AGENT_ID` and the official embed integration. Call state and microphone controls remain owned by ElevenLabs.
- Before deploying to an existing database, apply `supabase/migrations/20261111_harden_order_rpc.sql`. It does not reseed the menu.

## When the voice assistant confirms but the kitchen has no new order

Open the affected conversation in ElevenLabs and inspect its tool calls. A spoken confirmation is not a saved order. The `place_order` result must contain both `success: true` and an `order_id`.

| Tool result | Correction |
| --- | --- |
| No `place_order` call | Attach the server webhook tool to the active agent and apply the ordering protocol above. |
| Only a total, or `order_placed: false` | Set `place_order` to `POST https://<YOUR-VERCEL-DOMAIN>/api/orders`; `/api/orders/calculate` only quotes prices. |
| HTTP 401 | Set the tool's `x-elevenlabs-secret` header to the deployed `ELEVENLABS_WEBHOOK_SECRET`. |
| HTTP 400 | Check the returned error and send all required JSON body fields, including boolean `confirmed: true`. |
| `idempotent_replay: true` with an old order ID | Use a conversation-specific key for each new order. Reuse the previous key only for retries of that same order. |
| HTTP 503 with `fetch failed` or `ENOTFOUND` | Check that the Supabase project is active and its URL resolves. Resume a paused project in the Supabase dashboard. Verify the deployed `NEXT_PUBLIC_SUPABASE_URL`; rerunning SQL cannot repair an unreachable database. |
| HTTP 503 saying the atomic order function is missing | Apply `supabase/migrations/20261111_harden_order_rpc.sql` to the existing database. |

Use the same deployed app's domain for both tools and the kitchen dashboard. Local source changes do not update ElevenLabs tool settings or the Vercel deployment automatically.
