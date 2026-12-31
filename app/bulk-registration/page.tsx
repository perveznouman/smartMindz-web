import type { Metadata } from "next";
import { Section, SectionHeader } from "@/components/ui/Section";
import { BulkRegistration } from "@/components/registration/BulkRegistration";
import { getSiteContent } from "@/lib/data";
import { isRegistrationOpen } from "@/lib/utils";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Bulk registration",
  description: "Register many participants at once from a spreadsheet.",
};

export default async function BulkRegistrationPage() {
  const content = await getSiteContent();
  return (
    <Section>
      <SectionHeader
        eyebrow="Republic Fest 2k27"
        title="Bulk registration"
        subtitle="Register a whole class or school from one spreadsheet."
      />
      <div className="card mx-auto w-full max-w-lg p-6 sm:p-8">
        {isRegistrationOpen(content) ? (
          <BulkRegistration content={content} />
        ) : (
          <p className="text-center text-content-muted">Registrations are closed.</p>
        )}
      </div>
    </Section>
  );
}
