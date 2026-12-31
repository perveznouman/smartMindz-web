import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * A registration is a duplicate when WhatsApp number, name, event, class and
 * school all match, ignoring capitals and extra spaces. The same rule is
 * enforced by the `registrations_no_duplicates` index in content/seed.sql.
 */
export const normalizeText = (value: string | null | undefined) =>
  (value ?? "").replace(/\s+/g, " ").trim().toLowerCase();

export interface ExistingRegistration {
  id: string;
  registration_code: number;
  full_name: string;
  class_year: string | null;
  institution: string | null;
  event_name: string;
  payment_url: string | null;
  video_drive_file_id: string | null;
}

export const EXISTING_COLUMNS =
  "id, registration_code, full_name, class_year, institution, event_name, payment_url, video_drive_file_id";

type Candidate = {
  fullName: string;
  classYear: string;
  institution: string | undefined;
  events: string[];
};

/**
 * Sorts the requested events into: already registered exactly (`same`),
 * registered with a different class or school (`changed`), and new (`fresh`).
 * `existing` holds the rows stored for this WhatsApp number.
 */
export function sortDuplicates(existing: ExistingRegistration[], input: Candidate) {
  const sameName = existing.filter(
    (row) => normalizeText(row.full_name) === normalizeText(input.fullName),
  );

  const same: ExistingRegistration[] = [];
  const changed: ExistingRegistration[] = [];
  const fresh: string[] = [];
  for (const event of input.events) {
    // A paid row wins, so nobody is asked to pay twice.
    const rows = sameName
      .filter((row) => row.event_name === event)
      .sort((a, b) => Number(!!b.payment_url) - Number(!!a.payment_url));
    const exact = rows.find(
      (row) =>
        normalizeText(row.class_year) === normalizeText(input.classYear) &&
        normalizeText(row.institution) === normalizeText(input.institution),
    );
    if (exact) same.push(exact);
    else if (rows.length > 0) changed.push(rows[0]);
    else fresh.push(event);
  }
  return { same, changed, fresh };
}

export async function findDuplicates(
  supabase: SupabaseClient,
  input: Candidate & { whatsapp: string },
) {
  const { data, error } = await supabase
    .from("registrations")
    .select(EXISTING_COLUMNS)
    .eq("whatsapp", input.whatsapp)
    .in("event_name", input.events);
  if (error) throw new Error(error.message);
  return sortDuplicates(data as ExistingRegistration[], input);
}
