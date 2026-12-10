import { supabase, supabaseConfig } from "./supabase";

export type Supporter = {
  name: string;
  amount: number;
  message: string | null;
  paid_at: string;
};

export type EventSummary = {
  id: string;
  slug: string;
  title: string;
  type: string;
  story: string | null;
  cover_url: string | null;
  goal_amount: number | null;
  currency: string;
  suggested_amounts: number[];
  event_date: string | null;
  ends_at: string | null;
  status: "active" | "closed";
  organiser_name: string;
  raised: number;
  contributor_count: number;
  recent: Supporter[];
};

export type ContributionStatus = {
  status: "pending" | "paid" | "failed" | "refunded";
  amount: number;
  currency: string;
  event_slug: string;
  event_title: string;
};

/** The public view of an event, or null if it does not exist or is not live. */
export async function getEventSummary(slug: string): Promise<EventSummary | null> {
  const { data, error } = await supabase().rpc("public_event_summary", { p_slug: slug });
  if (error) throw new Error(error.message);
  return (data as EventSummary | null) ?? null;
}

export async function getContributionStatus(reference: string): Promise<ContributionStatus | null> {
  const { data, error } = await supabase().rpc("get_contribution_status", { p_reference: reference });
  if (error) throw new Error(error.message);
  return (data as ContributionStatus | null) ?? null;
}

/** Asks the backend to confirm a payment with Paystack, in case the webhook is a moment late. */
export async function confirmContribution(reference: string): Promise<void> {
  const { url, key } = supabaseConfig();
  try {
    await fetch(`${url}/functions/v1/verify-contribution?reference=${encodeURIComponent(reference)}`, {
      headers: { apikey: key },
      cache: "no-store",
    });
  } catch {
    // The status lookup that follows still shows what the webhook has recorded.
  }
}

export function isEnded(event: Pick<EventSummary, "status" | "ends_at">): boolean {
  return event.status !== "active" || (event.ends_at !== null && new Date(event.ends_at) <= new Date());
}
