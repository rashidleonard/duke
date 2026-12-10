import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getEventSummary, isEnded } from "@/lib/events";
import { formatMoney } from "@/lib/money";
import PayForm from "./pay-form";
import ReportButton from "./report-button";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const event = await getEventSummary(slug);
  if (!event) return { title: "Event not found | Duke" };

  const description = event.story
    ? event.story.slice(0, 160)
    : `Contribute to ${event.title}, organised by ${event.organiser_name}.`;

  return {
    title: `${event.title} | Duke`,
    description,
    openGraph: {
      title: event.title,
      description,
      type: "website",
      images: event.cover_url ? [{ url: event.cover_url }] : [],
    },
  };
}

export default async function EventPage({ params }: Props) {
  const { slug } = await params;
  const event = await getEventSummary(slug);
  if (!event) notFound();

  const ended = isEnded(event);
  const progress = event.goal_amount
    ? Math.min(100, Math.round((event.raised / event.goal_amount) * 100))
    : null;

  return (
    <article className="stack">
      {event.cover_url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="cover" src={event.cover_url} alt="" />
      )}

      <section className="card stack">
        <div>
          <p className="eyebrow">{event.type}</p>
          <h1>{event.title}</h1>
          <p className="muted">Organised by {event.organiser_name}</p>
        </div>

        <div>
          <p className="raised">
            <strong>{formatMoney(event.raised, event.currency)}</strong>
            {event.goal_amount && (
              <span className="muted"> raised of {formatMoney(event.goal_amount, event.currency)}</span>
            )}
          </p>
          {progress !== null && (
            <div
              className="progress"
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="progress-bar" style={{ width: `${progress}%` }} />
            </div>
          )}
          <p className="muted small">
            {event.contributor_count === 1 ? "1 contribution" : `${event.contributor_count} contributions`}
            {event.ends_at && !ended && ` · ends ${new Date(event.ends_at).toLocaleDateString("en-GB", { dateStyle: "medium" })}`}
          </p>
        </div>

        {event.story && <p className="story">{event.story}</p>}
      </section>

      {ended ? (
        <section className="card notice">
          <h2>This event is no longer accepting contributions</h2>
          <p className="muted">Thank you to everyone who contributed.</p>
        </section>
      ) : (
        <section className="card stack">
          <h2>Contribute</h2>
          <PayForm slug={event.slug} currency={event.currency} suggested={event.suggested_amounts} />
        </section>
      )}

      {event.recent.length > 0 && (
        <section className="card stack">
          <h2>Recent supporters</h2>
          <ul className="supporters">
            {event.recent.map((s, i) => (
              <li key={`${s.paid_at}-${i}`}>
                <div className="supporter-head">
                  <span>{s.name}</span>
                  <strong>{formatMoney(s.amount, event.currency)}</strong>
                </div>
                {s.message && <p className="muted small">{s.message}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <ReportButton eventId={event.id} />
    </article>
  );
}
