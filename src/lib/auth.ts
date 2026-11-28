import crypto from "crypto";

export interface AuthCheckResult {
  authorized: boolean;
  setupRequired?: boolean;
  status: number;
  error?: string;
}

export const ADMIN_COOKIE = "hv_admin_auth";
export const SESSION_SECONDS = 60 * 60 * 12;

function safeCompare(a: string, b: string): boolean {
  const left = crypto.createHash("sha256").update(a).digest();
  const right = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(left, right);
}

function configured(value: string | undefined): value is string {
  return Boolean(value?.trim() && !value.trim().startsWith("your_"));
}

export function verifyWebhookSecret(request: Request): AuthCheckResult {
  const secret = process.env.ELEVENLABS_WEBHOOK_SECRET?.trim();
  if (!configured(secret)) {
    return {
      authorized: false,
      status: 503,
      setupRequired: true,
      error:
        "Voice ordering is temporarily unavailable. Please contact reception.",
    };
  }
  const provided = request.headers.get("x-elevenlabs-secret") || "";
  return safeCompare(provided, secret)
    ? { authorized: true, status: 200 }
    : {
        authorized: false,
        status: 401,
        error: "Webhook authentication required.",
      };
}

function signSession(payload: string): string {
  return crypto
    .createHmac("sha256", process.env.ADMIN_PASSWORD!.trim())
    .update(`hotelvoice-session:${payload}`)
    .digest("base64url");
}

export function createAdminSession(): string {
  const payload = `${Math.floor(Date.now() / 1000) + SESSION_SECONDS}.${crypto.randomBytes(24).toString("base64url")}`;
  return `${payload}.${signSession(payload)}`;
}

function validSession(token: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 3 || !/^\d+$/.test(parts[0])) return false;
  const expires = Number(parts[0]);
  const now = Math.floor(Date.now() / 1000);
  return (
    expires > now &&
    expires <= now + SESSION_SECONDS &&
    safeCompare(parts[2], signSession(`${parts[0]}.${parts[1]}`))
  );
}

export function verifyAdminAuth(request: Request): AuthCheckResult {
  const password = process.env.ADMIN_PASSWORD?.trim();
  if (!configured(password)) {
    return {
      authorized: false,
      status: 503,
      setupRequired: true,
      error:
        "Staff access is not configured. Please contact your hotel administrator.",
    };
  }
  const provided =
    request.headers.get("x-admin-password")?.trim() ||
    request.headers
      .get("authorization")
      ?.match(/^Bearer\s+(.+)$/i)?.[1]
      .trim();
  const cookie =
    request.headers
      .get("cookie")
      ?.split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${ADMIN_COOKIE}=`))
      ?.slice(ADMIN_COOKIE.length + 1) || "";
  const authorized = provided
    ? safeCompare(provided, password)
    : validSession(cookie);
  return authorized
    ? { authorized: true, status: 200 }
    : {
        authorized: false,
        status: 401,
        error: "Please sign in with your staff password.",
      };
}

export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}
