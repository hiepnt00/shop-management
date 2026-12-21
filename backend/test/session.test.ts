import assert from "node:assert/strict";
import { test } from "node:test";
import type { Request } from "express";
import {
  cookieToken,
  issueToken,
  permitsWrite,
  digest,
} from "../src/auth/session.ts";

test("session cookies contain only fixed length random tokens", () => {
  const token = issueToken();
  assert.notEqual(token, issueToken());
  const read = (cookie: string) =>
    cookieToken({ headers: { cookie } } as Request);
  assert.equal(read("other=example; shop_session=" + token), token);
  assert.equal(read("shop_session=broken"), undefined);
  assert.equal(read("shop_session=" + token + "0"), undefined);
});

test("writes require the CSRF header and reject foreign origins", () => {
  const check = (header?: string, origin?: string) =>
    permitsWrite({
      method: "POST",
      headers: { origin },
      get: () => header,
    } as unknown as Request);
  assert.equal(check(), false);
  assert.equal(check("XMLHttpRequest", "https://foreign.invalid"), false);
  assert.equal(
    check(
      "XMLHttpRequest",
      process.env.CORS_ORIGIN ||
        process.env.FRONTEND_URL ||
        "http://localhost:5173",
    ),
    true,
  );
});

test("session identifiers are keyed digests", (t) => {
  const prior = process.env.AUTH_SESSION_SECRET;
  t.after(() => {
    if (prior === undefined) delete process.env.AUTH_SESSION_SECRET;
    else process.env.AUTH_SESSION_SECRET = prior;
  });
  const token = issueToken();
  process.env.AUTH_SESSION_SECRET = issueToken();
  const identifier = digest(token);
  assert.notEqual(identifier, token);
  assert.equal(digest(token), identifier);
  process.env.AUTH_SESSION_SECRET = issueToken();
  assert.notEqual(digest(token), identifier);
});
