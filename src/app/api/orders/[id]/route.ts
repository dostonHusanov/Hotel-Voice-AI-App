import { NextResponse } from "next/server";
import { isSameOrigin, verifyAdminAuth } from "@/lib/auth";
import {
  DatabaseSetupError,
  updateOrderStatus,
  ValidationError,
} from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!isSameOrigin(request))
    return NextResponse.json(
      { success: false, error: "Invalid request origin." },
      { status: 403 },
    );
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

  const { id } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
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
        error: "Request body must be a JSON object with a 'status' field.",
      },
      { status: 400 },
    );
  }

  try {
    const { status } = body as Record<string, unknown>;
    const updatedOrder = await updateOrderStatus(id, status);

    return NextResponse.json({
      success: true,
      order: updatedOrder,
    });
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
      error instanceof Error ? error.message : "Failed to update order status.";
    return NextResponse.json(
      {
        success: false,
        error: message,
      },
      { status: 500 },
    );
  }
}
