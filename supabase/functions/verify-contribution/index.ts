// GET /verify-contribution?reference=..   (public)
//
// Called by the "thank you" page after Paystack redirects the contributor back, so the
// page can show the result even if the webhook is a few seconds late.
import { adminClient } from "../_shared/admin.ts";
import { errorResponse, json, preflight, requireEnv } from "../_shared/http.ts";
import { settleContribution } from "../_shared/settle.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return preflight();

  try {
    const reference = new URL(req.url).searchParams.get("reference") ?? "";
    if (!/^[A-Za-z0-9._=-]{6,100}$/.test(reference)) {
      return json({ error: "Invalid reference" }, 400);
    }
    const outcome = await settleContribution(adminClient(), requireEnv("PAYSTACK_SECRET_KEY"), reference);
    return json({ status: outcome });
  } catch (e) {
    return errorResponse(e);
  }
});
