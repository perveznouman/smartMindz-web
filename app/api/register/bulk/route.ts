import { NextResponse } from "next/server";
import { z } from "zod";
import { getServiceClient } from "@/lib/supabase/server";
import { getSiteContent } from "@/lib/data";
import {
  EXISTING_COLUMNS,
  normalizeText,
  sortDuplicates,
  type ExistingRegistration,
} from "@/lib/data/duplicates";
import { parseRow, type ParsedRow } from "@/lib/bulk/rows";
import { BULK_MAX_ROWS, type BulkRow } from "@/lib/bulk/types";
import { getJoinLink, sendConfirmation } from "@/lib/notify/whatsapp";
import { isRegistrationOpen } from "@/lib/utils";
import { hasPrivateAccess } from "@/lib/registrationAccess";

export const dynamic = "force-dynamic";

const text = z.string().trim().max(300);
const bodySchema = z.object({
  rows: z
    .array(
      z.object({
        row: z.number().int(),
        where: text,
        name: text,
        category: text,
        classYear: text,
        school: text,
        whatsapp: text,
        city: text,
        events: text,
      }),
    )
    .min(1)
    .max(BULK_MAX_ROWS),
  /** False previews the file; true saves it. */
  confirm: z.boolean(),
  /** Per row number, for rows stored with a different class or school. */
  choices: z.record(z.enum(["update", "keep"])).default({}),
  /** From the private link; allows saving while registration is closed. */
  key: z.string().max(200).optional(),
});

/**
 * POST /api/register/bulk
 * The same rules as /api/register, applied to every row of a spreadsheet.
 * Rows with errors are never saved; the rest share one payment upload.
 */
export async function POST(request: Request) {
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(`Send between 1 and ${BULK_MAX_ROWS} rows.`, 400);
  const { rows, confirm, choices, key } = body.data;

  const content = await getSiteContent();
  if (!hasPrivateAccess(key) && !isRegistrationOpen(content)) return fail("Registrations are closed.", 403);
  const supabase = getServiceClient();
  if (!supabase) return fail("Bulk registration isn't available right now.", 503);

  // Interpret each row, and catch the same entry appearing twice in the file.
  const seen = new Map<string, string>();
  const parsed = rows.map((input) => {
    const result = parseRow(input);
    if ("error" in result) return { input, error: result.error };
    for (const event of result.events) {
      const key = [result.whatsapp, normalizeText(result.fullName), event].join("|");
      const first = seen.get(key);
      if (first !== undefined) return { input, error: `Same participant and event as ${first}` };
      seen.set(key, input.where);
    }
    return { input, data: result };
  });

  // Everything already stored for these numbers, in pages of 1000.
  const numbers = [...new Set(parsed.flatMap((p) => (p.data ? [p.data.whatsapp] : [])))];
  const stored: (ExistingRegistration & { whatsapp: string })[] = [];
  for (let from = 0; numbers.length > 0; from += 1000) {
    const { data, error } = await supabase
      .from("registrations")
      .select(`${EXISTING_COLUMNS}, whatsapp`)
      .in("whatsapp", numbers)
      .order("registration_code")
      .range(from, from + 999);
    if (error) {
      console.error("Bulk duplicate check failed:", error.message);
      return saveFailed();
    }
    stored.push(...(data as unknown as (ExistingRegistration & { whatsapp: string })[]));
    if (data.length < 1000) break;
  }

  const inserts: { data: ParsedRow; event: string }[] = [];
  const updates: { data: ParsedRow; ids: string[] }[] = [];
  const results: BulkRow[] = parsed.map(({ input, data, error }) => {
    const base = {
      row: input.row,
      where: input.where,
      name: data?.fullName ?? input.name,
      classYear: data?.classYear ?? input.classYear,
      school: data?.institution ?? input.school,
      whatsapp: data?.whatsapp ?? input.whatsapp,
    };
    if (!data) return { ...base, error, entries: [] };

    const { same, changed, fresh } = sortDuplicates(
      stored.filter((row) => row.whatsapp === data.whatsapp),
      data,
    );
    const choice = choices[String(input.row)];
    const entries: BulkRow["entries"] = [];
    const addExisting = (row: ExistingRegistration) =>
      entries.push(
        row.payment_url
          ? { event: row.event_name, status: "paid" }
          : { event: row.event_name, status: "unpaid", id: confirm ? row.id : undefined },
      );

    same.forEach(addExisting);
    for (const row of changed) {
      const locked = !!row.video_drive_file_id;
      if (confirm && (choice === "keep" || (choice === "update" && !locked))) addExisting(row);
      else {
        entries.push({
          event: row.event_name,
          status: "changed",
          registered: { classYear: row.class_year, institution: row.institution },
          locked,
        });
      }
    }
    const toUpdate = changed.filter((row) => !row.video_drive_file_id);
    if (choice === "update" && toUpdate.length > 0) {
      updates.push({ data, ids: toUpdate.map((row) => row.id) });
    }
    for (const event of fresh) {
      inserts.push({ data, event });
      entries.push({ event, status: "new" });
    }
    return { ...base, entries };
  });

  const reply = () =>
    NextResponse.json({
      rows: results,
      joinLink: getJoinLink(content),
      contact: content.whatsappContact,
    });
  if (!confirm) return reply();

  if (results.some((r) => r.entries.some((e) => e.status === "changed"))) {
    return fail("Choose Update or Keep for every changed row.", 409);
  }

  // New rows go first and in one statement: all of them are saved or none.
  if (inserts.length > 0) {
    const { data: inserted, error } = await supabase
      .from("registrations")
      .insert(
        inserts.map(({ data, event }) => ({
          full_name: data.fullName,
          category_name: data.category.name,
          class_year: data.classYear,
          institution: data.institution || null,
          whatsapp: data.whatsapp,
          event_name: event,
          city: data.city,
        })),
      )
      .select("id, registration_code, full_name, whatsapp, event_name");
    if (error || !inserted) {
      console.error("Bulk insert failed:", error?.message);
      if (error?.code === "23505") {
        return fail("Some of these were just registered. Check the sheet again.", 409);
      }
      return saveFailed();
    }
    const keyOf = (name: string, whatsapp: string, event: string) =>
      [whatsapp, normalizeText(name), event].join("|");
    const byKey = new Map(
      inserted.map((row) => [keyOf(row.full_name, row.whatsapp, row.event_name), row]),
    );
    for (const result of results) {
      for (const entry of result.entries) {
        if (entry.status !== "new") continue;
        const row = byKey.get(keyOf(result.name, result.whatsapp, entry.event));
        entry.id = row?.id;
        entry.code = row?.registration_code;
      }
    }
  }

  for (const { data, ids } of updates) {
    const { error } = await supabase
      .from("registrations")
      .update({
        class_year: data.classYear,
        institution: data.institution || null,
        category_name: data.category.name,
      })
      .in("id", ids)
      .is("video_drive_file_id", null);
    if (error) {
      console.error("Bulk update failed:", error.message);
      return saveFailed();
    }
  }

  await Promise.all(
    inserts.map(({ data, event }) =>
      sendConfirmation({ fullName: data.fullName, whatsapp: data.whatsapp, eventTitle: event }),
    ),
  );
  return reply();
}

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

function saveFailed() {
  return fail("We couldn't save the registrations. Please try again.", 500);
}
