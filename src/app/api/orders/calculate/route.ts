import { NextResponse } from "next/server";
import { verifyWebhookSecret } from "@/lib/auth";
import {
  calculateOrderFromDatabase,
  DatabaseSetupError,
  extractItemsFromBody,
  unwrapWebhookBody,
  ValidationError,
} from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = verifyWebhookSecret(request);
  if (!auth.authorized) {
    return NextResponse.json(
      {
        success: false,
        setup_required: Boolean(auth.setupRequired),
        error: auth.error,
      },
      { status: auth.status },
    );
  }

  let body: unknown;
  try {
    const rawText = await request.text();
    if (rawText && rawText.trim().length > 0) {
      body = JSON.parse(rawText);
    } else {
      const { searchParams } = new URL(request.url);
      const queryObj: Record<string, unknown> = {};
      searchParams.forEach((v, k) => {
        queryObj[k] = v;
      });
      body = queryObj;
    }
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: "Invalid JSON request body.",
      },
      { status: 400 },
    );
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json(
      {
        success: false,
        error:
          "Request body must be a JSON object containing an 'items' array.",
      },
      { status: 400 },
    );
  }

  try {
    const parameters = unwrapWebhookBody(body);
    // A misconfigured place_order tool must not mistake a successful quote
    // for a saved order. Submission belongs exclusively to POST /api/orders.
    if (parameters.confirmed === true || parameters.confirmed === "true") {
      return NextResponse.json(
        {
          success: false,
          order_placed: false,
          error:
            "No order was placed. This endpoint only calculates prices. Call place_order using POST /api/orders with the confirmed order, including items, room_number, confirmed: true, and the same idempotency_key.",
        },
        { status: 400 },
      );
    }
    const items = extractItemsFromBody(parameters);
    const calculation = await calculateOrderFromDatabase(items);

    return NextResponse.json(
      {
        ...calculation,
        order_placed: false,
        next_action:
          "Ask the guest to confirm this total, then call place_order using POST /api/orders. This price quote has not been sent to the kitchen.",
      },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof ValidationError) {
      return NextResponse.json(
        {
          success: false,
          error: error.message,
        },
        { status: error.statusCode },
      );
    }

    if (error instanceof DatabaseSetupError) {
      return NextResponse.json(
        {
          success: false,
          setup_required: true,
          error: error.message,
        },
        { status: 503 },
      );
    }

    const message =
      error instanceof Error ? error.message : "Failed to calculate order.";
    return NextResponse.json(
      {
        success: false,
        error: message,
      },
      { status: 500 },
    );
  }
}
