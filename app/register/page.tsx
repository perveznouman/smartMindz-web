import type { Metadata } from "next";
import { Section } from "@/components/ui/Section";
import { RegistrationForm } from "@/components/registration/RegistrationForm";
import { getSiteContent } from "@/lib/data";
import { hasPrivateAccess } from "@/lib/registrationAccess";
import { isRegistrationOpen } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Register",
  robots: { index: false, follow: false },
};

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ key?: string }>;
}) {
  const { key } = await searchParams;
  const content = await getSiteContent();
  const privateKey = hasPrivateAccess(key) ? key : undefined;
  return (
    <Section>
      <div className="card mx-auto w-full max-w-lg p-6 sm:p-8">
        {privateKey || isRegistrationOpen(content) ? (
          <RegistrationForm content={content} accessKey={privateKey} />
        ) : (
          <p className="text-center text-content-muted">Registrations are closed.</p>
        )}
      </div>
    </Section>
  );
}
