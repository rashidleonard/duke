// POST /paystack-webhook   (called by Paystack; verify_jwt is off, the signature is the proof)
//
// Set this function's URL as the webhook URL in the Paystack dashboard.
import { adminClient } from "../_shared/admin.ts";
import { json, requireEnv } from "../_shared/http.ts";
import { verifySignature } from "../_shared/paystack.ts";
import { settleContribution } from "../_shared/settle.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const secret = requireEnv("PAYSTACK_SECRET_KEY");
  const rawBody = await req.text();

  // The signature must be checked against the exact bytes Paystack sent.
  if (!(await verifySignature(rawBody, req.headers.get("x-paystack-signature"), secret))) {
    return json({ error: "Invalid signature" }, 401);
  }

  try {
    const event = JSON.parse(rawBody) as { event?: string; data?: Record<string, unknown> };
    const admin = adminClient();

    if (event.event === "charge.success") {
      const reference = String(event.data?.reference ?? "");
      if (reference) await settleContribution(admin, secret, reference);
    } else if (event.event === "refund.processed") {
      const reference = String(event.data?.transaction_reference ?? event.data?.reference ?? "");
      if (reference) {
        await admin
          .from("contributions")
          .update({ status: "refunded" })
          .eq("provider_reference", reference)
          .eq("status", "paid");
      }
    }
    // Other events are acknowledged and ignored.
    return json({ received: true });
  } catch (e) {
    // A 5xx makes Paystack retry later.
    console.error("Webhook processing failed", e);
    return json({ error: "Processing failed" }, 500);
  }
});
