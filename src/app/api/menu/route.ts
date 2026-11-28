import { NextResponse } from "next/server";
import { DatabaseSetupError, getMenuItems } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const includeUnavailable =
      new URL(request.url).searchParams.get("include_unavailable") === "true";
    const items = await getMenuItems(!includeUnavailable);
    return NextResponse.json({
      success: true,
      hotel: "Grand Haven Hotel",
      currency: "SGD",
      tax_note:
        "All listed prices are final in SGD with no additional tax or service charges.",
      items,
    });
  } catch (error) {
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
      error instanceof Error ? error.message : "Failed to load menu.";
    return NextResponse.json(
      {
        success: false,
        error: message,
      },
      { status: 500 },
    );
  }
}
