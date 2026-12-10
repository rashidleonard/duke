// POST /create-checkout   (public: contributors have no account)
// Body: { slug, amount, name?, email, anonymous?, message? }   amount is in major units (GHS 50)
//
// Records a pending contribution, asks Paystack for a checkout page that splits the
// payment between the organiser and the platform fee, and returns the checkout URL.
import { adminClient } from "../_shared/admin.ts";
import { errorResponse, json, numberEnv, preflight, requireEnv } from "../_shared/http.ts";
import { makeReference, paystack, platformFee, toMinorUnits } from "../_shared/paystack.ts";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return preflight();
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const body = await req.json().catch(() => null);
    const slug = String(body?.slug ?? "").trim();
    const email = String(body?.email ?? "").trim().toLowerCase();
    const name = String(body?.name ?? "").trim().slice(0, 80);
    const message = String(body?.message ?? "").trim().slice(0, 500);
    const anonymous = body?.anonymous === true;

    if (!slug) return json({ error: "Missing event" }, 400);
    if (!EMAIL.test(email) || email.length > 200) {
      return json({ error: "Enter a valid email address for your receipt" }, 400);
    }

    let amountMinor: number;
    try {
      amountMinor = toMinorUnits(Number(body?.amount));
    } catch (e) {
      return json({ error: (e as Error).message }, 400);
    }
    const min = numberEnv("MIN_CONTRIBUTION_MINOR", 100);
    const max = numberEnv("MAX_CONTRIBUTION_MINOR", 100_000_000);
    if (amountMinor < min || amountMinor > max) {
      return json({ error: "That amount is outside the allowed range" }, 400);
    }

    const admin = adminClient();
    const { data: event, error: eventError } = await admin
      .from("events")
      .select("id, slug, status, currency, ends_at, payout_accounts(provider_subaccount_code)")
      .eq("slug", slug)
      .maybeSingle();
    if (eventError) throw eventError;
    if (!event || event.status !== "active") {
      return json({ error: "This event is not accepting contributions" }, 409);
    }
    if (event.ends_at && new Date(event.ends_at).getTime() <= Date.now()) {
      return json({ error: "This event has ended" }, 409);
    }

    const payout = Array.isArray(event.payout_accounts)
      ? event.payout_accounts[0]
      : event.payout_accounts;
    if (!payout?.provider_subaccount_code) {
      return json({ error: "This event cannot receive payments yet" }, 409);
    }

    const secret = requireEnv("PAYSTACK_SECRET_KEY");
    const siteUrl = requireEnv("SITE_URL").replace(/\/+$/, "");
    const fee = platformFee(amountMinor, numberEnv("PLATFORM_FEE_PERCENT", 2));
    const reference = makeReference();

    // Record first, so the webhook can always find the contribution.
    const { data: contribution, error: insertError } = await admin
      .from("contributions")
      .insert({
        event_id: event.id,
        contributor_name: name || null,
        contributor_email: email,
        is_anonymous: anonymous,
        amount: amountMinor,
        currency: event.currency,
        platform_fee: fee,
        message: message || null,
        provider: "paystack",
        provider_reference: reference,
        status: "pending",
      })
      .select("id")
      .single();
    if (insertError) throw insertError;

    try {
      const checkout = await paystack<{ authorization_url: string; reference: string }>(
        secret,
        "/transaction/initialize",
        {
          method: "POST",
          body: {
            email,
            amount: amountMinor,
            currency: event.currency,
            reference,
            callback_url: `${siteUrl}/e/${encodeURIComponent(event.slug)}/thanks`,
            metadata: { event_id: event.id, contribution_id: contribution.id, slug: event.slug },
            subaccount: payout.provider_subaccount_code,
            // Flat amount that goes to the platform; the organiser receives the rest.
            transaction_charge: fee,
            // "subaccount": the organiser bears Paystack's processing fee, so the platform
            // keeps its whole fee. Set FEE_BEARER=account for the platform to bear it.
            bearer: Deno.env.get("FEE_BEARER") === "account" ? "account" : "subaccount",
          },
        },
      );
      return json({ authorization_url: checkout.authorization_url, reference });
    } catch (e) {
      await admin.from("contributions").update({ status: "failed" }).eq("id", contribution.id);
      throw e;
    }
  } catch (e) {
    return errorResponse(e);
  }
});
