// Paystack helpers. Nothing in this file uses Deno-specific APIs, so it can be
// unit-tested with Node (see tests/paystack.test.ts).

export const PAYSTACK_API = "https://api.paystack.co";

type PaystackResponse<T> = { status: boolean; message: string; data: T };

export class PaystackError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "PaystackError";
    this.status = status;
  }
}

/** Calls the Paystack API and returns `data`. Throws PaystackError on any failure. */
export async function paystack<T>(
  secret: string,
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const res = await fetch(`${PAYSTACK_API}${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

  let json: PaystackResponse<T> | null = null;
  try {
    json = await res.json();
  } catch {
    // handled below
  }

  if (!res.ok || !json || json.status !== true) {
    throw new PaystackError(
      json?.message ?? `Paystack request failed (${res.status})`,
      res.status,
    );
  }
  return json.data;
}

/** Converts a major-unit amount (GHS 12.50) to minor units (1250). At most 2 decimals. */
export function toMinorUnits(major: number): number {
  if (!Number.isFinite(major) || major <= 0) {
    throw new RangeError("Amount must be a positive number");
  }
  const minor = Math.round(major * 100);
  if (Math.abs(major * 100 - minor) > 1e-6) {
    throw new RangeError("Amount can have at most 2 decimal places");
  }
  return minor;
}

/** Platform fee in minor units: a percentage of the payment, rounded to the nearest unit. */
export function platformFee(amountMinor: number, percent: number): number {
  if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
    throw new RangeError("Amount must be a positive whole number of minor units");
  }
  if (!(percent >= 0 && percent <= 50)) {
    throw new RangeError("Fee percentage must be between 0 and 50");
  }
  return Math.round((amountMinor * percent) / 100);
}

/** Unique payment reference. Paystack allows only letters, digits, "-", "." and "=". */
export function makeReference(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return "duke-" + toHex(bytes);
}

/** Checks the `x-paystack-signature` header: HMAC-SHA512 of the raw body with the secret key. */
export async function verifySignature(
  rawBody: string,
  signature: string | null,
  secret: string,
): Promise<boolean> {
  if (!signature) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(rawBody)));
  return timingSafeEqual(toHex(mac), signature.trim().toLowerCase());
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
