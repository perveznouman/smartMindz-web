import { NextResponse } from "next/server";
import { registrationSchema, normalizeWhatsapp } from "@/lib/validation/registration";
import { getServiceClient } from "@/lib/supabase/server";
import { getSiteContent } from "@/lib/data";
import { getFestCategory } from "@/lib/data/festEvents";
import { getJoinLink, sendConfirmation } from "@/lib/notify/whatsapp";

export const dynamic = "force-dynamic";

/**
 * POST /api/register
 * Validates the submission (same zod schema as the client), persists it to
 * Supabase via the service-role client, fires the (pluggable) WhatsApp
 * confirmation, and returns the group/join link for the success screen.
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

  const whatsapp = normalizeWhatsapp(data.whatsapp, data.whatsappCountry);
  const supabase = getServiceClient();

  let persisted = false;
  let registrations: { id: string | null; code: number | null; event: string }[] =
    events.map((event) => ({ id: null, code: null, event }));
  if (supabase) {
    // One row per event, each with its own registration_code (assigned by the
    // DB), so event lists and video upload keep working per event. A single
    // insert statement means all rows are saved or none are.
    const { data: inserted, error } = await supabase
      .from("registrations")
      .insert(
        events.map((event) => ({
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
      return NextResponse.json(
        { error: "We couldn't save your registration. Please try again." },
        { status: 500 },
      );
    }
    persisted = true;
    registrations = inserted.map((row) => ({
      id: row.id,
      code: row.registration_code,
      event: row.event_name,
    }));
  } else {
    // No service key configured (e.g. local dev). Don't block the demo flow.
    console.warn("SUPABASE_SERVICE_ROLE_KEY not set — registration not persisted.");
  }

  await sendConfirmation({ fullName: data.fullName, whatsapp, eventTitle });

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
