"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Loader2, UploadCloud } from "lucide-react";
import QRCode from "qrcode";
import { buildUpiLink, type PaymentConfig } from "@/lib/data/payment";

/**
 * Copy with a legacy fallback. `navigator.clipboard` is unavailable on insecure
 * origins and is blocked outright by several in-app browsers — including
 * WhatsApp's, which is where most of our registration links get opened — so the
 * modern API alone silently does nothing for a large share of registrants.
 */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fall through to the execCommand path below.
  }
  try {
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.top = "0";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    const copied = document.execCommand("copy");
    document.body.removeChild(field);
    return copied;
  } catch {
    return false;
  }
}

/** UPI payment details and screenshot upload for one or many registrations. */
export function PaymentPanel({
  payment,
  registrationIds,
  total,
  breakdown,
  onPaid,
}: {
  payment: PaymentConfig;
  registrationIds: string[];
  total: number;
  /** How the total is made up, e.g. "2 × ₹100". */
  breakdown: string;
  /** Called with the codes of the rows the screenshot was linked to. */
  onPaid: (codes: Map<string, number>) => void;
}) {
  const [paymentFile, setPaymentFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedUpiId, setCopiedUpiId] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const upiIdRef = useRef<HTMLElement>(null);

  useEffect(() => {
    QRCode.toDataURL(buildUpiLink(payment), { width: 220, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(null));
  }, [payment]);

  async function handleCopyUpiId() {
    if (await copyText(payment.upiId)) {
      setCopyFailed(false);
      setCopiedUpiId(true);
      setTimeout(() => setCopiedUpiId(false), 2000);
      return;
    }
    // Both clipboard paths refused. Select the ID so the OS "Copy" menu is one
    // long-press away, and say so — a button that silently does nothing on the
    // payment step is how we lose the registration.
    setCopyFailed(true);
    const node = upiIdRef.current;
    if (node) {
      const range = document.createRange();
      range.selectNodeContents(node);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  }

  async function handlePaymentUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!paymentFile) {
      setUploadError("Please choose your payment screenshot.");
      return;
    }
    setUploadError(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", paymentFile);
      for (const id of registrationIds) fd.append("registrationId", id);
      const res = await fetch("/api/register/payment", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        setUploadError(data.error ?? "Upload failed. Please try again.");
        return;
      }
      onPaid(
        new Map<string, number>(
          (data.registrations ?? []).map((r: { id: string; code: number }) => [r.id, r.code]),
        ),
      );
    } catch {
      setUploadError("Network error. Please try again.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <>
      <div className="mt-5 rounded-2xl border border-brand/30 bg-brand/5 p-4 text-center">
        <p className="text-sm text-content-muted">
          Amount to pay
          <span className="ml-2 text-lg font-bold text-brand">₹{total}</span>
          <span className="ml-1 text-xs text-content-muted">
            ({breakdown})
          </span>
        </p>

        {qrDataUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={qrDataUrl}
            alt={`Scan with a UPI app to pay ${payment.upiId}`}
            className="mx-auto mt-3 h-44 w-44 rounded-xl bg-white p-2"
          />
        )}

        {/* The QR intentionally carries no amount (see buildUpiLink), so the
            payer types it — say so, right next to the QR. */}
        <p className="mt-2 text-xs text-content-muted">
          On a computer? Scan this with any UPI app, then enter{" "}
          <strong className="text-content">₹{total}</strong>.
        </p>

        <div className="mt-3 rounded-xl border border-brand/30 bg-surface p-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-content-muted">
            Paying from your phone? Send to this UPI ID
          </p>
          {/* Stacked, not a flex row — side by side the button squeezes the
              ID and it wraps mid-word ("perveznouman@okic / ici"). */}
          <div className="mt-1.5 flex flex-col items-center gap-2">
            <code
              ref={upiIdRef}
              className="select-all break-all text-sm font-semibold text-content"
            >
              {payment.upiId}
            </code>
            <button
              type="button"
              onClick={handleCopyUpiId}
              className="btn-outline inline-flex shrink-0 items-center gap-1 px-2.5 py-1 text-xs"
            >
              {copiedUpiId ? (
                <>
                  <Check className="h-3.5 w-3.5" /> Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" /> Copy
                </>
              )}
            </button>
          </div>
          {copyFailed && (
            <p className="mt-2 text-xs text-content-muted">
              Your browser blocked copying — the ID above is selected, so
              long-press it and choose <strong>Copy</strong>.
            </p>
          )}
        </div>

        <p className="mt-2 text-xs text-content-muted">
          Open Google Pay, PhonePe, Paytm or your bank app → choose{" "}
          <strong>Pay to UPI ID</strong> → paste the ID above and send{" "}
          <strong>₹{total}</strong>.
        </p>
      </div>

      <form onSubmit={handlePaymentUpload} className="mt-5 text-left">
        <label htmlFor="payment" className="label-field">Payment screenshot</label>
        <input
          id="payment"
          type="file"
          accept="image/*,application/pdf"
          className="input-field file:mr-3 file:rounded-full file:border-0 file:bg-brand/10 file:px-4 file:py-1.5 file:text-sm file:font-medium file:text-brand"
          onChange={(e) => {
            setPaymentFile(e.target.files?.[0] ?? null);
            setUploadError(null);
          }}
        />
        {uploadError && <p className="mt-1 text-xs text-danger">{uploadError}</p>}

        <button
          type="submit"
          disabled={uploading}
          className="btn-primary mt-4 w-full px-6 py-3 text-base"
        >
          {uploading ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" /> Uploading…
            </>
          ) : (
            <>
              <UploadCloud className="h-5 w-5" /> Upload &amp; continue
            </>
          )}
        </button>
      </form>
    </>
  );
}
