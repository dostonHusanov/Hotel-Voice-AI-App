import { NextResponse } from "next/server";
import { verifyAdminAuth, verifyWebhookSecret } from "@/lib/auth";
import {
  createConfirmedOrder,
  DatabaseSetupError,
  listOrders,
  ValidationError,
} from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  const auth = verifyAdminAuth(request);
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

  try {
    const statusFilter = searchParams.get("status");
    const orders = await listOrders(statusFilter);

    return NextResponse.json(
      {
        success: true,
        orders,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof ValidationError) {
      return NextResponse.json(
        { success: false, error: error.message },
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
      error instanceof Error ? error.message : "Failed to load orders.";
    return NextResponse.json(
      {
        success: false,
        error: message,
      },
      { status: 500 },
    );
  }
}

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
      // Fallback to URL query params if POST body was empty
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

  try {
    const created = await createConfirmedOrder(body);

    return NextResponse.json(
      {
        success: true,
        order_id: created.order_id,
        room_number: created.room_number,
        total: created.total,
        total_cents: created.total_cents,
        currency: created.currency,
        status: created.status,
        items: created.items,
        special_instructions: created.special_instructions,
        idempotent_replay: created.idempotent_replay,
      },
      { status: created.idempotent_replay ? 200 : 201 },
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
      error instanceof Error ? error.message : "Failed to create order.";
    return NextResponse.json(
      {
        success: false,
        error: message,
      },
      { status: 500 },
    );
  }
}
