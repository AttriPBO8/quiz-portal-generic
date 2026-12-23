// Works out the caller's internet address, which the request limits and every log line rely on.
//
// Browsers can send any X-Forwarded-For header they like. Each proxy in front of the app (on AWS,
// CloudFront and Amplify's own layer) ADDS the address it saw to the END of that list. So the
// trustworthy entry is counted from the right: with one trusted proxy it is the last entry, with
// two it is the second-last, and so on. Taking the first entry, as many examples do, lets anyone
// pick their own address and get around the limits.
//
// Settings (environment variables):
//   CLIENT_IP_HEADER      a header that a trusted proxy sets to the caller's address and that
//                         browsers cannot override, e.g. "cloudfront-viewer-address". Off by default.
//   TRUSTED_PROXY_HOPS    how many trusted proxies add to X-Forwarded-For (default 1).
// docs/DEPLOY-AWS.md ("Check the caller's address") shows how to test these on the live site.

type HeaderSource = { get(name: string): string | null };

export function clientIpFrom(
  headers: HeaderSource,
  { header = process.env.CLIENT_IP_HEADER, hops = Number(process.env.TRUSTED_PROXY_HOPS) || 1 } = {},
): string {
  if (header) {
    const v = headers.get(header)?.trim();
    // cloudfront-viewer-address looks like "203.0.113.7:51234" or "[2001:db8::1]:51234".
    if (v) return v.replace(/^\[([^\]]+)\](:\d+)?$/, "$1").replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, "$1");
  }
  const list = (headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (list.length) return list[Math.max(0, list.length - hops)];
  return headers.get("x-real-ip")?.trim() || "unknown";
}
