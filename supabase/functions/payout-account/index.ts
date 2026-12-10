// POST /payout-account
// Body: { bank_code, bank_name?, account_number, account_type: "bank" | "mobile_money" }
//
// Verifies the account with Paystack, creates (or updates) the organiser's Paystack
// subaccount, and stores the subaccount code plus the last four digits. The full
// account number is never saved by Duke.
import { adminClient, userFromRequest } from "../_shared/admin.ts";
import { errorResponse, json, numberEnv, preflight, requireEnv } from "../_shared/http.ts";
import { paystack } from "../_shared/paystack.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return preflight();
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const admin = adminClient();
    const user = await userFromRequest(req, admin);
    if (!user) return json({ error: "Not signed in" }, 401);

    const body = await req.json().catch(() => null);
    const bankCode = String(body?.bank_code ?? "").trim();
    const bankName = String(body?.bank_name ?? "").trim().slice(0, 100) || null;
    const accountNumber = String(body?.account_number ?? "").trim();
    const accountType = String(body?.account_type ?? "");

    if (!bankCode) return json({ error: "Choose a bank or mobile money network" }, 400);
    if (!/^\d{6,20}$/.test(accountNumber)) return json({ error: "Enter a valid account number" }, 400);
    if (accountType !== "bank" && accountType !== "mobile_money") {
      return json({ error: "Invalid account type" }, 400);
    }

    const secret = requireEnv("PAYSTACK_SECRET_KEY");

    // 1. Confirm the account exists and get the holder's name.
    const resolved = await paystack<{ account_name: string }>(
      secret,
      `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`,
    );
    const businessName = resolved.account_name.slice(0, 100);

    // 2. Create the subaccount, or update the one this user already has.
    const { data: existing, error: findError } = await admin
      .from("payout_accounts")
      .select("provider_subaccount_code")
      .eq("user_id", user.id)
      .eq("provider", "paystack")
      .maybeSingle();
    if (findError) throw findError;

    let subaccountCode: string;
    let currency = "GHS";

    if (existing) {
      subaccountCode = existing.provider_subaccount_code;
      await paystack(secret, `/subaccount/${encodeURIComponent(subaccountCode)}`, {
        method: "PUT",
        body: {
          business_name: businessName,
          settlement_bank: bankCode,
          account_number: accountNumber,
        },
      });
    } else {
      const created = await paystack<{ subaccount_code: string; currency?: string }>(
        secret,
        "/subaccount",
        {
          method: "POST",
          body: {
            business_name: businessName,
            settlement_bank: bankCode,
            account_number: accountNumber,
            // Required by Paystack. Every checkout also sends a flat transaction_charge,
            // which takes precedence over this percentage.
            percentage_charge: numberEnv("PLATFORM_FEE_PERCENT", 2),
          },
        },
      );
      subaccountCode = created.subaccount_code;
      currency = created.currency ?? currency;
    }

    // 3. Save what we need for display and for checkout.
    const { data: saved, error: saveError } = await admin
      .from("payout_accounts")
      .upsert(
        {
          user_id: user.id,
          provider: "paystack",
          provider_subaccount_code: subaccountCode,
          account_type: accountType,
          bank_code: bankCode,
          bank_name: bankName,
          account_name: resolved.account_name,
          account_last4: accountNumber.slice(-4),
          currency,
        },
        { onConflict: "user_id,provider" },
      )
      .select("id, account_type, bank_name, account_name, account_last4, currency")
      .single();
    if (saveError) throw saveError;

    return json({ payout_account: saved });
  } catch (e) {
    return errorResponse(e);
  }
});
