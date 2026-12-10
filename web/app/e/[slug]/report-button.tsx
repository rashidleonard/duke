"use client";

import { useState } from "react";
import { createClient } from "@supabase/supabase-js";

export default function ReportButton({ eventId }: { eventId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 3) return;
    setState("sending");

    const client = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      { auth: { persistSession: false } },
    );
    const { error } = await client.from("reports").insert({ event_id: eventId, reason: reason.trim() });
    setState(error ? "error" : "sent");
  }

  if (state === "sent") {
    return <p className="muted small center">Thank you. We will review this event.</p>;
  }

  if (!open) {
    return (
      <p className="center">
        <button type="button" className="link small" onClick={() => setOpen(true)}>
          Report this event
        </button>
      </p>
    );
  }

  return (
    <form onSubmit={send} className="card stack">
      <label className="field">
        <span>What is wrong with this event?</span>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={1000} required />
      </label>
      {state === "error" && <p className="error">We could not send your report. Please try again.</p>}
      <div className="row">
        <button className="button" disabled={state === "sending"}>
          Send report
        </button>
        <button type="button" className="link" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
