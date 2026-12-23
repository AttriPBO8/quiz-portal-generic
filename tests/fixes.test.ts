import { test } from "node:test";
import assert from "node:assert/strict";
import { clientIpFrom } from "../src/lib/client-ip";
import { maskName, redact } from "../src/lib/log";
import { startingPassword, verifyPassword } from "../src/lib/passwords";

const h = (o: Record<string, string>) => ({ get: (k: string) => o[k.toLowerCase()] ?? null });

test("caller address is counted from the right of X-Forwarded-For, so a browser cannot choose it", () => {
  // The browser sent a fake first entry; the proxy appended the real address.
  const headers = h({ "x-forwarded-for": "1.2.3.4, 203.0.113.7" });
  assert.equal(clientIpFrom(headers, { header: undefined, hops: 1 }), "203.0.113.7");
  assert.equal(clientIpFrom(h({ "x-forwarded-for": "1.2.3.4, 203.0.113.7, 10.0.0.1" }), { header: undefined, hops: 2 }), "203.0.113.7");
  assert.equal(clientIpFrom(h({ "x-forwarded-for": "203.0.113.7" }), { header: undefined, hops: 3 }), "203.0.113.7", "never runs off the start");
  assert.equal(clientIpFrom(h({}), { header: undefined, hops: 1 }), "unknown");
});

test("a trusted proxy header wins when configured, with the port removed", () => {
  const headers = h({ "cloudfront-viewer-address": "203.0.113.7:51234", "x-forwarded-for": "1.2.3.4" });
  assert.equal(clientIpFrom(headers, { header: "cloudfront-viewer-address", hops: 1 }), "203.0.113.7");
  assert.equal(clientIpFrom(h({ "cloudfront-viewer-address": "[2001:db8::1]:443" }), { header: "cloudfront-viewer-address", hops: 1 }), "2001:db8::1");
  assert.equal(clientIpFrom(headers, { header: undefined, hops: 1 }), "1.2.3.4", "ignored unless configured");
});

test("personal log entries mask names and count answers", () => {
  assert.equal(maskName("Priya  Sharma"), "P*** S***");
  const out = redact({ data: { name: "Priya Sharma", answers: [1, 2, -1], phone: "9876543210" } }, 0, true);
  assert.deepEqual(out, { data: { name: "P*** S***", answers: "[3 answers]", phone: "******3210" } });
  assert.deepEqual(redact({ name: "Maths quiz" }), { name: "Maths quiz" }, "other tables keep names");
  assert.deepEqual(redact({ label: "Priya Sharma (pr***@example.com)" }, 0, true), { label: "P*** S*** (pr***@example.com)" });
});

test("every starting password is different, hashed, and expires", async () => {
  const a = await startingPassword();
  const b = await startingPassword();
  assert.notEqual(a.plain, b.plain);
  assert.match(a.plain, /^[A-Za-z0-9]{10}$/);
  assert.ok(await verifyPassword(a.plain, a.data.passwordHash));
  assert.equal(a.data.passwordChangedAt, null);
  const days = (a.data.startingPasswordExpiresAt.getTime() - Date.now()) / 86_400_000;
  assert.ok(days > 6.9 && days <= 7, `expires in about 7 days, got ${days}`);
});
