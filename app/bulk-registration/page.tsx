import type { Metadata } from "next";
import { Section, SectionHeader } from "@/components/ui/Section";
import { BulkRegistration } from "@/components/registration/BulkRegistration";
import { getSiteContent } from "@/lib/data";
import { hasPrivateAccess } from "@/lib/registrationAccess";
import { isRegistrationOpen } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Bulk registration",
  description: "Register many participants at once from a spreadsheet.",
};

export default async function BulkRegistrationPage({
  searchParams,
}: {
  searchParams: Promise<{ key?: string }>;
}) {
  const { key } = await searchParams;
  const privateKey = hasPrivateAccess(key) ? key : undefined;
  const content = await getSiteContent();
  return (
    <Section>
      <SectionHeader
        eyebrow="Republic Fest 2k27"
        title="Bulk registration"
        subtitle="Register a whole class or school from one spreadsheet."
      />
      <div className="card mx-auto w-full max-w-lg p-6 sm:p-8">
        {privateKey || isRegistrationOpen(content) ? (
          <BulkRegistration content={content} accessKey={privateKey} />
        ) : (
          <p className="text-center text-content-muted">Registrations are closed.</p>
        )}
      </div>
    </Section>
  );
}
