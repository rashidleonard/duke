import type { AdminClient } from "./admin.ts";
import { paystack, PaystackError } from "./paystack.ts";

export type SettleOutcome =
  | "paid"
  | "pending"
  | "failed"
  | "refunded"
  | "unknown"
  | "mismatch";

type VerifyData = { status: string; reference: string; amount: number; currency: string };

/**
 * Confirms a contribution with Paystack and records the result.
 *
 * Never trusts the webhook payload or the browser redirect: the status and the
 * amount always come from Paystack's verify endpoint, and the amount must match
 * what we asked for. Safe to call many times for the same reference.
 */
export async function settleContribution(
  admin: AdminClient,
  secret: string,
  reference: string,
): Promise<SettleOutcome> {
  const { data: c, error } = await admin
    .from("contributions")
    .select("id, status, amount, currency")
    .eq("provider_reference", reference)
    .maybeSingle();
  if (error) throw error;
  if (!c) return "unknown";
  if (c.status === "paid" || c.status === "refunded") return c.status;

  let tx: VerifyData;
  try {
    tx = await paystack<VerifyData>(
      secret,
      `/transaction/verify/${encodeURIComponent(reference)}`,
    );
  } catch (e) {
    // The customer has not reached checkout yet: Paystack does not know the reference.
    if (e instanceof PaystackError && e.status === 404) return "pending";
    throw e;
  }

  if (tx.status === "success") {
    if (Number(tx.amount) !== Number(c.amount) || tx.currency !== c.currency) {
      console.error("Amount mismatch", { reference, expected: c.amount, got: tx.amount });
      return "mismatch";
    }
    const { error: updateError } = await admin
      .from("contributions")
      .update({ status: "paid", paid_at: new Date().toISOString() })
      .eq("id", c.id)
      .in("status", ["pending", "failed"]);
    if (updateError) throw updateError;
    return "paid";
  }

  if (tx.status === "failed") {
    const { error: updateError } = await admin
      .from("contributions")
      .update({ status: "failed" })
      .eq("id", c.id)
      .eq("status", "pending");
    if (updateError) throw updateError;
    return "failed";
  }

  // ongoing, pending, abandoned, ...: the customer may still complete the payment.
  return "pending";
}
