import Link from "next/link";
import { confirmContribution, getContributionStatus } from "@/lib/events";
import { formatMoney } from "@/lib/money";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

const REFERENCE = /^[A-Za-z0-9._=-]{6,100}$/;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

export default async function Thanks({ params, searchParams }: Props) {
  const { slug } = await params;
  const query = await searchParams;
  const reference = first(query.reference) || first(query.trxref);

  const valid = REFERENCE.test(reference);
  if (valid) await confirmContribution(reference);
  const result = valid ? await getContributionStatus(reference) : null;

  return (
    <section className="card hero stack">
      {result?.status === "paid" ? (
        <>
          <h1>Thank you!</h1>
          <p>
            Your contribution of <strong>{formatMoney(result.amount, result.currency)}</strong> to{" "}
            <strong>{result.event_title}</strong> has been received. A receipt is on its way to your email.
          </p>
        </>
      ) : result?.status === "failed" ? (
        <>
          <h1>Payment not completed</h1>
          <p className="muted">The payment did not go through and you have not been charged. You can try again.</p>
        </>
      ) : (
        <>
          <h1>We are confirming your payment</h1>
          <p className="muted">
            This can take a few moments. Refresh this page in a minute, or check your email for a receipt.
          </p>
        </>
      )}
      <p>
        <Link href={`/e/${slug}`} className="button button-inline">
          Back to the event
        </Link>
      </p>
    </section>
  );
}
