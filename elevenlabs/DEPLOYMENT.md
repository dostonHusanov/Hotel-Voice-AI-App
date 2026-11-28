# Ordering recovery — 28 November 2026

The live agent's recent `calculate_order` and `place_order` calls returned HTTP 503 because the application could not reach Supabase. The configured database hostname did not resolve, and both the old and new websites' menu and calculation endpoints failed. The user resumed the Supabase project; the APIs recovered after restoration finished.

Both existing ElevenLabs webhook tools now use `https://hotel-voice-ai-app.vercel.app`: `calculate_order` calls `/api/orders/calculate`, and `place_order` calls `/api/orders`. Read-back checks confirmed that only the URLs changed and that the active agent resolves both updated tool definitions. The templates in this directory match the live URLs.

Verified against the new production website after recovery:

- Menu: HTTP 200 with all eight available items.
- Price calculation: HTTP 200, one Coke quoted at S$5, with `order_placed: false`.
- Authenticated kitchen feed: HTTP 200 with readable orders.
- Local backend suite: all 18 tests passed.

No live order was submitted during these checks. Refresh the guest page and begin a new conversation after recovery. A database connection failure requires checking Supabase's project status and URL before considering schema changes.

## Order-tool repair — 11 November 2026

The HotelVoice AI agent mentioned order tools in its prompt but had neither attached. Only `end_call` and `language_detection` were available, so a spoken confirmation did not create a kitchen order.

The repair was applied directly to ElevenLabs:

| Resource | ID or endpoint |
| --- | --- |
| Agent | `agent_4201m72fw7mnffy94b2vpxyt8htn` |
| Main branch | `agtbrch_7001m72fw8tnfrnbbc8tbyg48mzt` |
| Published version | `agtvrsn_9001m74ykwrte6dthem39jgebk1d` |
| `calculate_order` tool | `tool_0501m74ykrf1fpm83ptwx24qk2dz` |
| Calculation endpoint | `POST https://hotel-voice-ai-gold.vercel.app/api/orders/calculate` |
| `place_order` tool | `tool_7101m74ykssef27b7z7sbqgj9zb5` |
| Submission endpoint | `POST https://hotel-voice-ai-gold.vercel.app/api/orders` |

Both tools authenticate with `x-elevenlabs-secret`, supplied through an ElevenLabs workspace secret matching the deployed application. No credential values are recorded here. The prompt now requires a successful `place_order` response with an order ID before announcing submission and uses conversation-specific idempotency keys. The original prompt was retained with [order-protocol.txt](./order-protocol.txt) appended.

Read-back verification confirmed both webhook definitions, the new published version, and 100% traffic on Main. The original voice, speech settings, language model, conversation settings, and built-in tools were preserved.

## Live integration verification

With the user's explicit approval, a text-mode conversation with the live agent ordered one Coke for room `TEST-VOICE-1111`, labelled `AUTOMATED INTEGRATION TEST - DO NOT PREPARE OR DELIVER`.

1. The real `calculate_order` webhook returned S$5.
2. The agent asked for confirmation before submitting.
3. After explicit confirmation, the real `place_order` webhook succeeded.
4. Order `248c2c37-df84-4c8d-b147-a26684d4e9ed` appeared in the deployed kitchen's authenticated `/api/orders` feed with status `pending`, one Coke, total 500 cents, and the correct notes.
5. Its idempotency key was `conv_3801m74ysrb4ehnamk0y59atmxmd-order-1`.
6. Only that test order and its associated items were deleted afterward. A fresh kitchen-feed read confirmed removal and preservation of the existing order.

This verified the live agent-to-webhook-to-database-to-kitchen-feed path. Physical microphone/audio behavior was not part of this test. Start a new guest conversation to use the updated agent configuration; previously unsaved spoken orders are not recreated automatically.

The repair required no Vercel redeployment. The additional local calculation-endpoint safeguard remains a separate, undeployed code change; its backend tests and TypeScript check passed earlier.
