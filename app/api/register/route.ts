import { NextResponse } from "next/server";
import { registrationSchema, normalizeWhatsapp } from "@/lib/validation/registration";
import { getServiceClient } from "@/lib/supabase/server";
import { getSiteContent } from "@/lib/data";
import { getFestCategory } from "@/lib/data/festEvents";
import { findDuplicates, type ExistingRegistration } from "@/lib/data/duplicates";
import { getJoinLink, sendConfirmation } from "@/lib/notify/whatsapp";

export const dynamic = "force-dynamic";

/**
 * POST /api/register
 * Validates the submission (same zod schema as the client), persists it to
 * Supabase via the service-role client, fires the (pluggable) WhatsApp
 * confirmation, and returns the group/join link for the success screen.
 *
 * Duplicates are never saved twice. If only the class or school differs, it
 * replies 409 with `conflicts` until the request says `correction: "update"`
 * or `"keep"`.
 */
export async function POST(request: Request) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = registrationSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", fields: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const data = parsed.data;
  const content = await getSiteContent();

  // Only accept events that are really listed for the chosen category.
  const category = getFestCategory(data.categoryId);
  const events = [...new Set(data.events)];
  if (!category || !events.every((e) => category.events.includes(e))) {
    return NextResponse.json({ error: "Please select a valid category and event." }, { status: 400 });
  }
  const eventTitle = events.join(", ");
  const correction = (json as { correction?: unknown }).correction;

  const whatsapp = normalizeWhatsapp(data.whatsapp, data.whatsappCountry);
  const supabase = getServiceClient();

  // `status` tells the form what to do: "new" and "unpaid" rows go on to the
  // payment step; "paid" rows only get a message.
  type Result = {
    id: string | null;
    code: number | null;
    event: string;
    status: "new" | "unpaid" | "paid";
    updated?: boolean;
  };
  let persisted = false;
  let registrations: Result[] = events.map((event) => ({
    id: null,
    code: null,
    event,
    status: "new",
  }));

  if (supabase) {
    let found: Awaited<ReturnType<typeof findDuplicates>>;
    try {
      found = await findDuplicates(supabase, {
        whatsapp,
        fullName: data.fullName,
        classYear: data.classYear,
        institution: data.institution,
        events,
      });
    } catch (error) {
      console.error("Duplicate check failed:", error);
      return saveFailed();
    }
    const { same, changed, fresh } = found;

    if (changed.length > 0 && correction !== "update" && correction !== "keep") {
      return NextResponse.json(
        {
          conflicts: changed.map((row) => ({
            event: row.event_name,
            classYear: row.class_year,
            institution: row.institution,
          })),
        },
        { status: 409 },
      );
    }

    if (changed.length > 0 && correction === "update") {
      const locked = NextResponse.json(
        {
          error: `A video is already uploaded for this registration. Message us on WhatsApp at ${content.whatsappContact} to change it.`,
        },
        { status: 403 },
      );
      if (changed.some((row) => row.video_drive_file_id)) return locked;
      const { error } = await supabase
        .from("registrations")
        .update({
          class_year: data.classYear,
          institution: data.institution || null,
          category_name: category.name,
        })
        .in("id", changed.map((row) => row.id))
        .is("video_drive_file_id", null);
      if (error) {
        console.error("Registration update failed:", error.message);
        return saveFailed();
      }
    }

    // The registration code of an existing row is not revealed here: anyone who
    // knows a name and number could otherwise read it. It comes back after the
    // payment upload, or for the corrected invoice after an update.
    const existing = (row: ExistingRegistration, updated: boolean): Result =>
      row.payment_url
        ? {
            id: null,
            code: updated ? row.registration_code : null,
            event: row.event_name,
            status: "paid",
            updated,
          }
        : { id: row.id, code: null, event: row.event_name, status: "unpaid", updated };

    registrations = [
      ...same.map((row) => existing(row, false)),
      ...changed.map((row) => existing(row, correction === "update")),
    ];

    if (fresh.length > 0) {
      // One row per event, each with its own registration_code (assigned by the
      // DB), so event lists and video upload keep working per event. A single
      // insert statement means all rows are saved or none are.
      const { data: inserted, error } = await supabase
        .from("registrations")
        .insert(
          fresh.map((event) => ({
            full_name: data.fullName,
            category_name: category.name,
            class_year: data.classYear,
            institution: data.institution || null,
            whatsapp,
            event_name: event,
            city: data.city,
          })),
        )
        .select("id, registration_code, event_name");
      if (error || !inserted) {
        console.error("Registration insert failed:", error?.message);
        // 23505 = the unique index caught a double submit; submitting again
        // shows the "already registered" message.
        if (error?.code === "23505") {
          return NextResponse.json(
            { error: "This registration was just received. Submit again to see it." },
            { status: 409 },
          );
        }
        return saveFailed();
      }
      registrations.push(
        ...inserted.map((row): Result => ({
          id: row.id,
          code: row.registration_code,
          event: row.event_name,
          status: "new",
        })),
      );
      await sendConfirmation({ fullName: data.fullName, whatsapp, eventTitle: fresh.join(", ") });
    }
    persisted = true;
  } else {
    // No service key configured (e.g. local dev). Don't block the demo flow.
    console.warn("SUPABASE_SERVICE_ROLE_KEY not set — registration not persisted.");
  }

  return NextResponse.json({
    ok: true,
    persisted,
    registrations,
    fullName: data.fullName,
    eventTitle,
    joinLink: getJoinLink(content),
    contact: content.whatsappContact,
  });
}

function saveFailed() {
  return NextResponse.json(
    { error: "We couldn't save your registration. Please try again." },
    { status: 500 },
  );
}
