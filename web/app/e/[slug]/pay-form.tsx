"use client";

import { useState } from "react";

type Props = { slug: string; currency: string; suggested: number[] };

export default function PayForm({ slug, currency, suggested }: Props) {
  const [amount, setAmount] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError("Enter the amount you would like to give.");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/create-checkout`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
        },
        body: JSON.stringify({ slug, amount: value, name, email, anonymous, message }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.authorization_url) {
        throw new Error(body.error ?? "We could not start the payment. Please try again.");
      }
      window.location.assign(body.authorization_url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="stack">
      {suggested.length > 0 && (
        <div className="chips" role="group" aria-label="Suggested amounts">
          {suggested.map((n) => (
            <button
              type="button"
              key={n}
              className={`chip ${amount === String(n) ? "chip-on" : ""}`}
              onClick={() => setAmount(String(n))}
            >
              {n}
            </button>
          ))}
        </div>
      )}

      <label className="field">
        <span>Amount ({currency})</span>
        <input
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
          placeholder="0.00"
          required
        />
      </label>

      <label className="field">
        <span>Your name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" />
      </label>

      <label className="field">
        <span>Email (for your receipt)</span>
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          required
        />
      </label>

      <label className="field">
        <span>Message (optional)</span>
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={500} rows={3} />
      </label>

      <label className="check">
        <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />
        <span>Hide my name from the supporters list</span>
      </label>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <button className="button" disabled={busy}>
        {busy ? "Opening secure checkout…" : "Continue to payment"}
      </button>
    </form>
  );
}
