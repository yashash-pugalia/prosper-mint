import { timingSafeEqual } from "node:crypto";

export function verifyCronRequest(request: Request): Response | null {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return new Response("CRON_SECRET is not configured", { status: 500 });
  }
  const expected = Buffer.from(`Bearer ${secret}`);
  const provided = Buffer.from(request.headers.get("authorization") ?? "");
  if (
    expected.length !== provided.length ||
    !timingSafeEqual(expected, provided)
  ) {
    return new Response("Unauthorized", { status: 401 });
  }
  return null;
}
