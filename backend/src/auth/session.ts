import { createHmac, randomBytes } from "node:crypto";
import type { Request } from "express";

export const sessionCookie = "shop_session";
export const sessionLifetime = 12 * 60 * 60 * 1000;

export function sessionKey() {
  const secret = process.env.AUTH_SESSION_SECRET;
  if (
    !secret ||
    Buffer.byteLength(secret) < 32 ||
    secret === "replace_with_a_long_random_secret"
  ) {
    throw new Error(
      "Configure a unique AUTH_SESSION_SECRET of at least 32 bytes.",
    );
  }
  return secret;
}

export function issueToken() {
  return randomBytes(32).toString("hex");
}

export function digest(token: string) {
  return createHmac("sha256", sessionKey()).update(token).digest("hex");
}

export function cookieToken(req: Request) {
  return req.headers.cookie
    ?.split(";")
    .map((v) => v.trim())
    .find((v) => /^shop_session=[a-f0-9]{64}$/.test(v))
    ?.slice(sessionCookie.length + 1);
}

export function permitsWrite(req: Request) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return true;
  const allowed =
    process.env.CORS_ORIGIN ||
    process.env.FRONTEND_URL ||
    "http://localhost:5173";
  return (
    req.get("X-Requested-With") === "XMLHttpRequest" &&
    (!req.headers.origin || req.headers.origin === allowed)
  );
}
