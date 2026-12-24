import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy Policy · Ace Taskboard",
  description: "How Ace Taskboard and its email organizer (ACE Sorter) handle your data.",
};

const UPDATED = "October 18, 2026";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-lg">{title}</h2>
      <div className="mt-2 space-y-3 leading-relaxed text-soft">{children}</div>
    </section>
  );
}

export default function PrivacyPage() {
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-4 py-10 sm:px-6">
      <Link href="/" className="text-sm font-semibold text-soft underline-offset-4 hover:underline">
        ← Ace Taskboard
      </Link>
      <h1 className="mt-4 text-3xl">Privacy Policy</h1>
      <p className="mt-1 text-sm text-muted">Last updated: {UPDATED}</p>

      <p className="mt-6 leading-relaxed text-soft">
        Ace Taskboard is a personal task board for one student. Its optional email organizer, <strong>ACE Sorter</strong>,
        reads university emails and keeps the board&apos;s tasks up to date. It is not a commercial service and has no
        other users.
      </p>

      <Section title="What data ACE Sorter accesses">
        <p>
          With your permission, ACE Sorter uses the Gmail API with <strong>read-only</strong> access
          (<code>gmail.readonly</code>). It only requests messages from Universidad Latina de Panamá addresses and the
          related Moodle calendar notifications. It cannot send, delete or change any email.
        </p>
      </Section>

      <Section title="How the data is used">
        <p>
          The sender, subject, date and body of those emails are read to find assignments, due dates, submissions and
          cancellations, which are then saved as tasks on the board. A short record of each processed email (its id,
          date, category and subject) is kept so the same email is never processed twice.
        </p>
        <p>
          Emails that don&apos;t match a known Moodle format may be sent to ChatGPT, through the account owner&apos;s own
          ChatGPT session, only to decide whether they describe a task. Nothing else is shared.
        </p>
      </Section>

      <Section title="Where the data is stored">
        <p>
          ACE Sorter runs on the account owner&apos;s own computer. The Gmail sign-in token is stored there, readable
          only by that user. Tasks are stored either in a local file on that computer or in the board&apos;s private
          Supabase database.
        </p>
      </Section>

      <Section title="Sharing">
        <p>
          Data from Gmail is never sold, never used for advertising, and never shared with anyone except as described
          above. No person other than the account owner reads it.
        </p>
        <p>
          ACE Sorter&apos;s use and transfer of information received from Google APIs adheres to the{" "}
          <a
            className="font-semibold text-ink underline underline-offset-4"
            href="https://developers.google.com/terms/api-services-user-data-policy"
            target="_blank"
            rel="noreferrer"
          >
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements.
        </p>
      </Section>

      <Section title="Removing access and deleting data">
        <p>
          Access can be revoked at any time at{" "}
          <a
            className="font-semibold text-ink underline underline-offset-4"
            href="https://myaccount.google.com/permissions"
            target="_blank"
            rel="noreferrer"
          >
            myaccount.google.com/permissions
          </a>
          . Deleting the local sign-in token and the stored tasks removes all data ACE Sorter has kept.
        </p>
      </Section>

      <Section title="Contact">
        <p>Questions about this policy can be sent to the support email shown on the Google sign-in screen for ACE Sorter.</p>
      </Section>
    </main>
  );
}
