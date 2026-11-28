import { NextResponse } from "next/server";
import {
  ADMIN_COOKIE,
  createAdminSession,
  isSameOrigin,
  SESSION_SECONDS,
  verifyAdminAuth,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isSameOrigin(request))
    return NextResponse.json(
      { success: false, error: "Invalid request origin." },
      { status: 403 },
    );
  let password = "";
  try {
    const body = (await request.json()) as { password?: string };
    password = typeof body.password === "string" ? body.password.trim() : "";
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid JSON body." },
      { status: 400 },
    );
  }

  const syntheticRequest = new Request(request.url, {
    headers: {
      "x-admin-password": password,
    },
  });

  const auth = verifyAdminAuth(syntheticRequest);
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

  const response = NextResponse.json({
    success: true,
  });

  response.cookies.set(ADMIN_COOKIE, createAdminSession(), {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_SECONDS,
  });

  return response;
}

export async function GET(request: Request) {
  const auth = verifyAdminAuth(request);
  return NextResponse.json(
    { success: auth.authorized, error: auth.error },
    { status: auth.status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function DELETE(request: Request) {
  if (!isSameOrigin(request))
    return NextResponse.json(
      { success: false, error: "Invalid request origin." },
      { status: 403 },
    );
  const response = NextResponse.json({ success: true });
  response.cookies.set(ADMIN_COOKIE, "", {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return response;
}
