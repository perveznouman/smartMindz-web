import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/server";
import { supabaseBucket } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "application/pdf",
];

/**
 * POST /api/register/payment  (multipart/form-data)
 *
 * Fields: `file` (the payment screenshot) and one `registrationId` per event
 * (from the /api/register response). Uploads the file to Supabase Storage under the
 * `payments/` prefix and links its public URL to those registration rows. Rows that already have a
 * screenshot are never overwritten. Returns the codes of the rows it linked.
 */
export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid upload." }, { status: 400 });
  }

  const file = form.get("file");
  const registrationIds = form
    .getAll("registrationId")
    .filter((id): id is string => typeof id === "string" && id !== "");

  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Please choose your payment screenshot." },
      { status: 400 },
    );
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: "That file is too large (max 5 MB)." },
      { status: 400 },
    );
  }
  if (file.type && !ALLOWED_TYPES.includes(file.type)) {
    return NextResponse.json(
      { error: "Upload an image (JPG, PNG, WEBP) or PDF." },
      { status: 400 },
    );
  }

  const supabase = getServiceClient();
  if (!supabase) {
    // Local dev without a service key — accept but don't persist, so the
    // flow can still be demonstrated end-to-end.
    console.warn("SUPABASE_SERVICE_ROLE_KEY not set — payment screenshot not stored.");
    return NextResponse.json({ ok: true, persisted: false, url: null });
  }

  // A bulk upload can carry hundreds of ids, too many for one query URL.
  const batches: string[][] = [];
  for (let i = 0; i < registrationIds.length; i += 100) {
    batches.push(registrationIds.slice(i, i + 100));
  }

  if (batches.length > 0) {
    let unpaid = 0;
    for (const batch of batches) {
      const { data, error } = await supabase
        .from("registrations")
        .select("id")
        .in("id", batch)
        .is("payment_url", null);
      if (error) {
        console.error("Payment lookup failed:", error.message);
        return uploadFailed();
      }
      unpaid += data.length;
    }
    if (unpaid === 0) {
      return NextResponse.json(
        { error: "A payment screenshot was already received for this registration." },
        { status: 409 },
      );
    }
  }

  const ext =
    (file.name.split(".").pop() ?? "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") ||
    "jpg";
  const idPart = registrationIds[0] ?? "unlinked";
  const path = `payments/${idPart}-${Date.now()}.${ext}`;

  const bytes = new Uint8Array(await file.arrayBuffer());
  const { error: uploadError } = await supabase.storage
    .from(supabaseBucket)
    .upload(path, bytes, {
      contentType: file.type || "application/octet-stream",
      upsert: false,
    });
  if (uploadError) {
    console.error("Payment upload failed:", uploadError.message);
    return NextResponse.json(
      { error: "We couldn't upload your screenshot. Please try again." },
      { status: 500 },
    );
  }

  const { data: pub } = supabase.storage.from(supabaseBucket).getPublicUrl(path);
  const url = pub?.publicUrl ?? null;

  const registrations: { id: string; code: number }[] = [];
  for (const batch of batches) {
    const { data: linked, error: updateError } = await supabase
      .from("registrations")
      .update({ payment_url: url })
      .in("id", batch)
      .is("payment_url", null)
      .select("id, registration_code");
    if (updateError) {
      console.error("Linking payment to registration failed:", updateError.message);
      return uploadFailed();
    }
    registrations.push(...linked.map((row) => ({ id: row.id, code: row.registration_code })));
  }

  return NextResponse.json({ ok: true, persisted: true, url, registrations });
}

function uploadFailed() {
  return NextResponse.json(
    { error: "We couldn't upload your screenshot. Please try again." },
    { status: 500 },
  );
}
