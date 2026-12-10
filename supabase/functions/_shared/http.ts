import { PaystackError } from "./paystack.ts";

export function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export function numberEnv(name: string, fallback: number): number {
  const raw = Deno.env.get(name);
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`Environment variable ${name} must be a number`);
  return n;
}

/** Browsers may only call these functions from the public site (SITE_URL). */
export function corsHeaders(): Record<string, string> {
  const site = Deno.env.get("SITE_URL");
  let origin = "*";
  if (site) {
    try {
      origin = new URL(site).origin;
    } catch {
      origin = "*";
    }
  }
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  };
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(), "Content-Type": "application/json" },
  });
}

export function preflight(): Response {
  return new Response("ok", { headers: corsHeaders() });
}

/** Maps errors to safe responses: provider messages for 4xx, generic text otherwise. */
export function errorResponse(e: unknown): Response {
  if (e instanceof PaystackError) {
    if (e.status >= 400 && e.status < 500) return json({ error: e.message }, 400);
    console.error("Paystack error", e.status, e.message);
    return json({ error: "The payment provider is unavailable. Please try again." }, 502);
  }
  console.error(e);
  return json({ error: "Something went wrong" }, 500);
}
