// GET /banks                                   -> list of Ghana banks and mobile money networks
// GET /banks?bank_code=..&account_number=..    -> the account holder's name, for the organiser to confirm
//
// Requires a signed-in user: the function checks the bearer token itself.
import { adminClient, userFromRequest } from "../_shared/admin.ts";
import { errorResponse, json, preflight, requireEnv } from "../_shared/http.ts";
import { paystack } from "../_shared/paystack.ts";

type Bank = { name: string; code: string; type: string; currency: string; active?: boolean };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return preflight();

  try {
    const admin = adminClient();
    const user = await userFromRequest(req, admin);
    if (!user) return json({ error: "Not signed in" }, 401);

    const secret = requireEnv("PAYSTACK_SECRET_KEY");
    const url = new URL(req.url);
    const accountNumber = url.searchParams.get("account_number");
    const bankCode = url.searchParams.get("bank_code");

    if (accountNumber && bankCode) {
      if (!/^\d{6,20}$/.test(accountNumber)) {
        return json({ error: "Enter a valid account number" }, 400);
      }
      const resolved = await paystack<{ account_name: string }>(
        secret,
        `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`,
      );
      return json({ account_name: resolved.account_name });
    }

    const banks = await paystack<Bank[]>(secret, "/bank?country=ghana&perPage=100");
    return json({
      banks: banks
        .filter((b) => b.active !== false)
        .map(({ name, code, type }) => ({ name, code, type })),
    });
  } catch (e) {
    return errorResponse(e);
  }
});
