"use client";

import { useMemo, useState } from "react";
import { Download, Loader2, MessageCircle, UploadCloud } from "lucide-react";
import { downloadCodes, downloadTemplate, readRegistrationFile } from "@/lib/bulk/sheet";
import {
  BULK_MAX_ROWS,
  type BulkChoice,
  type BulkEntry,
  type BulkInputRow,
  type BulkRow,
} from "@/lib/bulk/types";
import { getPaymentConfig } from "@/lib/data/payment";
import type { SiteContent } from "@/lib/types";
import { toTitleCase } from "@/lib/utils";
import { PaymentPanel } from "./PaymentPanel";

type Reply = { rows: BulkRow[]; joinLink: string; contact: string };

const STATUS: Record<BulkEntry["status"], string> = {
  new: "Ready",
  unpaid: "Registered, payment missing",
  paid: "Already registered and paid",
  changed: "Different class or school",
};

const isDue = (entry: BulkEntry) => entry.status === "new" || entry.status === "unpaid";

export function BulkRegistration({
  content,
  accessKey,
}: {
  content: SiteContent;
  accessKey?: string;
}) {
  const payment = useMemo(() => getPaymentConfig(content), [content]);
  const [input, setInput] = useState<BulkInputRow[]>([]);
  const [preview, setPreview] = useState<Reply | null>(null);
  const [saved, setSaved] = useState<Reply | null>(null);
  const [paid, setPaid] = useState(false);
  const [choices, setChoices] = useState<Record<string, BulkChoice>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(rows: BulkInputRow[], confirm: boolean): Promise<Reply | null> {
    const res = await fetch("/api/register/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rows, confirm, choices: confirm ? choices : {}, key: accessKey }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Something went wrong. Please try again.");
      return null;
    }
    return data;
  }

  async function run(task: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // so the corrected file can be chosen again
    if (!file) return;
    run(async () => {
      setPreview(null);
      setChoices({});
      const rows = await readRegistrationFile(file);
      setInput(rows);
      setPreview(await send(rows, false));
    });
  }

  const reply = saved ?? preview;
  const rows = reply?.rows ?? [];
  const errors = rows.filter((r) => r.error);
  // In the preview, a changed entry is billed if the stored row is still unpaid;
  // that is only known after saving, so it is left out of the preview total.
  const undecided = rows.filter(
    (r) => r.entries.some((e) => e.status === "changed") && !choices[r.row],
  );
  const due = rows.filter((r) => r.entries.some(isDue));
  const dueEntries = due.flatMap((r) => r.entries.filter(isDue));
  const total = payment.amount * dueEntries.length;
  const changedCount = rows.filter((r) => r.entries.some((e) => e.status === "changed")).length;
  const summary = `${due.length} participant${due.length === 1 ? "" : "s"}, ${dueEntries.length} event entr${dueEntries.length === 1 ? "y" : "ies"}`;

  const table = (
    <ul className="mt-4 space-y-2 text-sm">
      {rows.map((r) => (
        <li key={r.row} className="rounded-2xl border border-border p-3">
          <p className="font-semibold text-content">
            {r.name ? toTitleCase(r.name) : r.where}
            <span className="ml-2 text-xs font-normal text-content-muted">
              {r.where} · {[r.classYear, r.school].filter(Boolean).join(", ")}
            </span>
          </p>
          {r.error && <p className="mt-1 text-danger">{r.error}</p>}
          {r.entries.map((entry) => (
            <p key={entry.event} className="mt-1 flex justify-between gap-3">
              <span className="text-content">{entry.event}</span>
              <span className="text-right text-content-muted">
                {saved && entry.code ? (
                  <strong className="tabular-nums text-brand">{entry.code}</strong>
                ) : (
                  STATUS[entry.status]
                )}
              </span>
            </p>
          ))}
          {!saved && r.entries.some((e) => e.status === "changed") && (
            <div className="mt-2 text-content-muted">
              {r.entries
                .filter((e) => e.status === "changed")
                .map((e) => (
                  <p key={e.event}>
                    Registered for {e.event} as{" "}
                    {[e.registered?.classYear, e.registered?.institution].filter(Boolean).join(", ")}
                    {e.locked && " (video uploaded, can't be changed)"}
                  </p>
                ))}
              <div className="mt-2 flex gap-4">
                {(["update", "keep"] as const).map((choice) => (
                  <label key={choice} className="flex items-center gap-1.5">
                    <input
                      type="radio"
                      name={`choice-${r.row}`}
                      disabled={
                        choice === "update" &&
                        r.entries.every((e) => e.status !== "changed" || e.locked)
                      }
                      checked={choices[r.row] === choice}
                      onChange={() => setChoices((c) => ({ ...c, [r.row]: choice }))}
                    />
                    {choice === "update" ? "Update" : "Keep the old one"}
                  </label>
                ))}
              </div>
            </div>
          )}
        </li>
      ))}
    </ul>
  );

  if (saved) {
    const ids = dueEntries.flatMap((e) => (e.id ? [e.id] : []));
    return (
      <div>
        <h2 className="text-2xl font-bold font-display">
          {paid ? "Payment received" : ids.length > 0 ? "Registered. Now pay to confirm" : "Nothing left to pay"}
        </h2>
        <p className="mt-2 text-sm text-content-muted">
          {ids.length > 0 && <>{summary}. </>}
          {paid && "The screenshot is pending verification. Download the codes and keep them safe."}
        </p>

        {!paid && ids.length > 0 && (
          <PaymentPanel
            payment={payment}
            registrationIds={ids}
            total={total}
            breakdown={`${dueEntries.length} × ₹${payment.amount}`}
            onPaid={(codes) => {
              setSaved({
                ...saved,
                rows: saved.rows.map((r) => ({
                  ...r,
                  entries: r.entries.map((e) => ({ ...e, code: (e.id && codes.get(e.id)) || e.code })),
                })),
              });
              setPaid(true);
            }}
          />
        )}

        {paid && (
          <>
            <button
              type="button"
              onClick={() => run(() => downloadCodes(saved.rows, payment.amount))}
              className="btn-primary mt-5 w-full px-6 py-3 text-base"
            >
              <Download className="h-5 w-5" /> Download registration codes
            </button>
            <a href={saved.joinLink} target="_blank" rel="noopener noreferrer" className="btn-outline mt-3 w-full">
              <MessageCircle className="h-5 w-5" /> Join the WhatsApp group
            </a>
          </>
        )}

        {error && <p className="mt-4 text-sm text-danger">{error}</p>}
        {table}
        <p className="mt-4 text-xs text-content-muted">
          Questions? Message us on WhatsApp at {saved.contact}.
        </p>
      </div>
    );
  }

  return (
    <div>
      <p className="text-sm text-content-muted">
        Download the template, fill in one row per participant on the tab for their category, and upload it. Up to {BULK_MAX_ROWS}{" "}
        rows. Nothing is saved until you confirm.
      </p>
      <button type="button" onClick={() => run(downloadTemplate)} className="btn-outline mt-4 w-full">
        <Download className="h-5 w-5" /> Download template
      </button>

      <label htmlFor="bulkFile" className="label-field mt-5 block">
        Filled sheet (.xlsx or .csv)
      </label>
      <input
        id="bulkFile"
        type="file"
        accept=".xlsx,.csv"
        disabled={busy}
        onChange={handleFile}
        className="input-field file:mr-3 file:rounded-full file:border-0 file:bg-brand/10 file:px-4 file:py-1.5 file:text-sm file:font-medium file:text-brand"
      />

      {busy && <Loader2 className="mx-auto mt-4 h-6 w-6 animate-spin text-brand" />}
      {error && (
        <p className="mt-4 rounded-xl bg-danger/10 px-4 py-2.5 text-sm text-danger">{error}</p>
      )}

      {preview && (
        <>
          <p className="mt-5 text-sm font-semibold text-content">
            {summary} to pay: ₹{total}
          </p>
          {changedCount > 0 && (
            <p className="mt-1 text-sm text-content-muted">
              {changedCount} row(s) need Update or Keep. Their fees, if unpaid, are added on the next step.
            </p>
          )}
          {errors.length > 0 && (
            <p className="mt-1 text-sm text-danger">
              {errors.length} row(s) have errors and won&apos;t be registered. Fix them and upload again.
            </p>
          )}
          {table}
          <button
            type="button"
            disabled={busy || undecided.length > 0 || rows.length === errors.length}
            onClick={() =>
              run(async () => {
                setSaved(await send(input, true));
              })
            }
            className="btn-primary mt-5 w-full px-6 py-3 text-base"
          >
            <UploadCloud className="h-5 w-5" /> Confirm and continue
          </button>
        </>
      )}
    </div>
  );
}
