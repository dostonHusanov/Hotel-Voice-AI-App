# Attach the missing room-service tools

The supplied export for `agent_4201m72fw7mnffy94b2vpxyt8htn` has an empty `conversation_config.agent.prompt.tool_ids` array. Its resolved `tools` list contains only `end_call` and `language_detection`. The prompt mentions `calculate_order` and `place_order`, but neither tool is attached. The `order_confirmed` data-collection field does not call the order API.

**Repaired on 11 November 2026:** both webhook tools are now attached to the live Main branch. A confirmed test order was verified in the deployed kitchen feed and then removed. See [the deployment record](./DEPLOYMENT.md).

## Configure in ElevenLabs

1. Open the **HotelVoice AI** agent and its **Tools** settings.
2. Add the two webhook tools using the definitions in [calculate_order.json](./calculate_order.json) and [place_order.json](./place_order.json). Use each file as the tool configuration, or copy its fields into the webhook form. The URLs point to `https://hotel-voice-ai-app.vercel.app`. If the app's domain changes, update both live tools as well as these templates; deploying a new website does not change the agent's webhook URLs.
3. For each tool, set the `x-elevenlabs-secret` request header to a workspace secret whose value matches the deployed `ELEVENLABS_WEBHOOK_SECRET`. The JSON uses a `secret_id` placeholder: replace it with the actual ElevenLabs workspace secret ID, **not the secret value**. Keep the real value out of these repository files.
4. Ensure both tools are attached to this agent, not merely saved in the workspace tool library. Retain the existing built-in tools.
5. Append [order-protocol.txt](./order-protocol.txt) to the agent's existing system prompt. It supplies the current conversation ID for unique retry keys and requires a saved order ID before announcing success.
6. Save the agent and, if version publishing is enabled, publish the version serving the guest widget. Start a new conversation after saving.

Both tools must use POST, JSON request bodies, immediate execution, and the full response. The calculation endpoint only provides prices. Only `POST /api/orders` creates kitchen tickets.

## API application

Each JSON file is a **tool configuration**, not a complete agent export. To create it with the ElevenLabs API, replace the secret ID placeholder, then wrap the definition as `{"tool_config": <definition>}` and POST to `/v1/convai/tools`. Append the returned tool IDs to the current agent's `conversation_config.agent.prompt.tool_ids` using PATCH `/v1/convai/agents/{agent_id}`. Preserve other tool IDs and settings. Never replace the existing agent with these small tool objects.

These JSON files remain reusable templates with a secret-ID placeholder. The live configuration has been applied separately through the ElevenLabs API. An ElevenLabs API key or signed-in dashboard access is needed for future changes; a Vercel redeployment does not attach tools to an ElevenLabs agent. The deployed app already has both API routes.

## Verify the repair

Place a new demo order through the guest page and explicitly confirm it. In the ElevenLabs conversation's tool results, verify:

- `calculate_order` returns the database total.
- `place_order` returns `success: true`, an `order_id`, and `status: "pending"` for the new order.
- The same order ID appears in the kitchen dashboard on its next refresh (normally within three seconds).

The earlier spoken confirmation did not save an order; attaching tools will not retroactively create it.

References: [Webhook tools](https://elevenlabs.io/docs/eleven-agents/customization/tools/webhook-tools), [Create tool](https://elevenlabs.io/docs/eleven-agents/api-reference/tools/create), [Update agent](https://elevenlabs.io/docs/eleven-agents/api-reference/agents/update), and [system conversation ID](https://elevenlabs.io/docs/eleven-agents/customization/personalization/dynamic-variables).
