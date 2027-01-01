"use client";

import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { CheckCircle2, Loader2, MessageCircle, PartyPopper } from "lucide-react";
import {
  registrationSchema,
  type RegistrationFormValues,
} from "@/lib/validation/registration";
import QRCode from "qrcode";
import { festCategories, getFestCategory } from "@/lib/data/festEvents";
import { getPaymentConfig } from "@/lib/data/payment";
import { COUNTRIES, DEFAULT_COUNTRY_CODE, getCountry } from "@/lib/data/countries";
import registrationData from "@/lib/data/registration-data.json";
import { toTitleCase } from "@/lib/utils";
import {
  downloadInvoice,
  INVOICE_NOTE,
  INVOICE_STATUS,
  type Invoice,
} from "@/lib/invoice";
import { PaymentPanel } from "./PaymentPanel";
import { SchoolPicker } from "./SchoolPicker";
import type { SiteContent } from "@/lib/types";

type SuccessState = {
  registrations: { id: string | null; code: number | null; event: string }[];
  classYear: string;
  fullName: string;
  eventTitle: string;
  joinLink: string;
  contact: string;
};

type Result = SuccessState["registrations"][number] & {
  status: "new" | "unpaid" | "paid";
  updated?: boolean;
};

/** Shown when some chosen events were already registered. */
type Notice = Omit<SuccessState, "registrations" | "eventTitle"> & {
  registrations: Result[];
};

/** Registered before with a different class or school. */
type Conflicts = {
  values: RegistrationFormValues;
  rows: { event: string; classYear: string | null; institution: string | null }[];
};

const CITY_OPTIONS = registrationData.cities;

export function RegistrationForm({
  content,
  onClose,
  onRegistrationStart,
  onRegistrationComplete,
  accessKey,
}: {
  content: SiteContent;
  onClose?: () => void;
  onRegistrationStart?: () => void;
  onRegistrationComplete?: () => void;
  /** Set on the private link, so the group upload works there too. */
  accessKey?: string;
}) {
  const payment = useMemo(() => getPaymentConfig(content), [content]);
  const [serverError, setServerError] = useState<string | null>(null);
  const [success, setSuccess] = useState<SuccessState | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [conflicts, setConflicts] = useState<Conflicts | null>(null);
  const [resolving, setResolving] = useState(false);
  // Tracks the City dropdown selection; "Other" reveals the free-text input.
  const [cityChoice, setCityChoice] = useState("");
  // "Other" was picked in the school list, so the name is typed.
  const [schoolOther, setSchoolOther] = useState(false);
  const [paymentUploaded, setPaymentUploaded] = useState(false);
  const [joinQrUrl, setJoinQrUrl] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RegistrationFormValues>({
    resolver: zodResolver(registrationSchema),
    defaultValues: {
      fullName: "",
      categoryId: "",
      classYear: "",
      institution: "",
      whatsappCountry: DEFAULT_COUNTRY_CODE,
      whatsapp: "",
      events: [],
      city: "",
    },
  });

  const selectedCategory = watch("categoryId");
  const selectedEvents = watch("events");
  const selectedClassYear = watch("classYear");
  const selectedSchool = watch("institution") ?? "";
  const selectedCountry = watch("whatsappCountry");
  const activeCountry = getCountry(selectedCountry) ?? getCountry(DEFAULT_COUNTRY_CODE)!;

  // The chosen category drives both dependent dropdowns.
  const activeCategory = useMemo(
    () => getFestCategory(selectedCategory),
    [selectedCategory],
  );

  const isOpenCategory = selectedCategory === "category-7";

  // Clear the event + class/year if they no longer belong to the new category.
  // Also clear institution when switching to the open category.
  useEffect(() => {
    if (selectedEvents.some((e) => !activeCategory?.events.includes(e))) {
      setValue("events", []);
    }
    if (
      selectedClassYear &&
      !activeCategory?.classYears.includes(selectedClassYear)
    ) {
      setValue("classYear", "");
    }
    if (isOpenCategory) {
      setValue("institution", "");
      setSchoolOther(false);
    }
  }, [activeCategory, selectedEvents, selectedClassYear, isOpenCategory, setValue]);

  // Generate the WhatsApp group QR once payment is done.
  useEffect(() => {
    if (!success || !paymentUploaded) return;
    QRCode.toDataURL(success.joinLink, { width: 220, margin: 1 })
      .then(setJoinQrUrl)
      .catch(() => setJoinQrUrl(null));
  }, [success, paymentUploaded]);

  /** Move to the payment step with the rows that still need paying. */
  function startPayment(from: Notice) {
    const due = from.registrations.filter((r) => r.status !== "paid");
    setSuccess({ ...from, registrations: due, eventTitle: due.map((r) => r.event).join(", ") });
    setNotice(null);
    onRegistrationStart?.();
  }

  async function onSubmit(values: RegistrationFormValues, correction?: "update" | "keep") {
    setServerError(null);
    if (schoolOther && !values.institution?.trim()) {
      setError("institution", { message: "Please enter your school name" });
      return;
    }
    try {
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...values, correction }),
      });
      const data = await res.json();
      if (data.conflicts) {
        setConflicts({ values, rows: data.conflicts });
        return;
      }
      setConflicts(null);
      if (!res.ok) {
        setServerError(data.error ?? "Something went wrong. Please try again.");
        return;
      }
      const result: Notice = {
        registrations: data.registrations,
        classYear: values.classYear,
        fullName: data.fullName ?? "Friend",
        joinLink: data.joinLink,
        contact: data.contact,
      };
      if (result.registrations.every((r) => r.status === "new")) startPayment(result);
      else setNotice(result);
    } catch {
      setConflicts(null);
      setServerError("Network error. Please check your connection and retry.");
    }
  }

  async function resolveConflicts(correction: "update" | "keep") {
    if (!conflicts) return;
    setResolving(true);
    await onSubmit(conflicts.values, correction);
    setResolving(false);
  }

  const allSelected =
    !!activeCategory && activeCategory.events.every((e) => selectedEvents.includes(e));

  function selectEvents(events: string[]) {
    setValue("events", events, { shouldValidate: true });
  }

  const total = payment.amount * (success?.registrations.length ?? 0);

  /** Codes of earlier, unpaid registrations arrive only with the upload. */
  function handlePaid(codes: Map<string, number>) {
    setSuccess(
      (current) =>
        current && {
          ...current,
          registrations: current.registrations.map((r) => ({
            ...r,
            code: (r.id && codes.get(r.id)) || r.code,
          })),
        },
    );
    setPaymentUploaded(true);
    onRegistrationComplete?.();
  }

  // Registered before with another class or school: correct it, or keep it.
  if (conflicts) {
    const { values } = conflicts;
    const describe = (classYear: string | null, school: string | null | undefined) =>
      [classYear, school].filter(Boolean).join(", ");
    return (
      <div className="text-center">
        <h3 className="text-2xl font-bold font-display">Already registered</h3>
        {conflicts.rows.map((row) => (
          <div key={row.event} className="mt-4 rounded-2xl border border-brand/30 bg-brand/5 p-4 text-left text-sm">
            <p className="text-content">
              <strong>{toTitleCase(values.fullName)}</strong> is already registered for{" "}
              <strong>{row.event}</strong>.
            </p>
            <p className="mt-2 text-content-muted">
              Registered: {describe(row.classYear, row.institution)}
            </p>
            <p className="text-content-muted">
              You entered: {describe(values.classYear, values.institution)}
            </p>
          </div>
        ))}
        <button
          type="button"
          disabled={resolving}
          onClick={() => resolveConflicts("update")}
          className="btn-primary mt-5 w-full px-6 py-3 text-base"
        >
          {resolving && <Loader2 className="h-5 w-5 animate-spin" />}
          Update my registration
        </button>
        <button
          type="button"
          disabled={resolving}
          onClick={() => resolveConflicts("keep")}
          className="btn-outline mt-3 w-full"
        >
          Keep the old one
        </button>
      </div>
    );
  }

  // Some chosen events were already registered.
  if (notice) {
    const name = toTitleCase(notice.fullName);
    const list = (rows: Result[]) => rows.map((r) => r.event).join(", ");
    const paid = notice.registrations.filter((r) => r.status === "paid");
    const unpaid = notice.registrations.filter((r) => r.status === "unpaid");
    const fresh = notice.registrations.filter((r) => r.status === "new");
    const due = unpaid.length + fresh.length;
    const corrected = paid.filter((r) => r.updated);
    return (
      <div className="text-center">
        <h3 className="text-2xl font-bold font-display">Already registered</h3>
        {notice.registrations.some((r) => r.updated) && (
          <p className="mt-3 text-sm text-success">Your class and school details are updated.</p>
        )}
        {paid.length > 0 && (
          <p className="mt-3 text-sm text-content">
            <strong>{name}</strong> has already been registered for <strong>{list(paid)}</strong>.
          </p>
        )}
        {unpaid.length > 0 && (
          <p className="mt-3 text-sm text-content">
            <strong>{name}</strong> has already been registered for <strong>{list(unpaid)}</strong>.
            However, payment details are missing.
          </p>
        )}
        {fresh.length > 0 && (
          <p className="mt-3 text-sm text-content">
            Newly registered: <strong>{list(fresh)}</strong>.
          </p>
        )}
        {corrected.length > 0 && (
          <button
            type="button"
            onClick={() =>
              downloadInvoice({
                fullName: name,
                classYear: notice.classYear,
                amount: payment.amount,
                items: corrected,
                date: new Date().toLocaleDateString("en-IN"),
              })
            }
            className="btn-outline mt-4 w-full text-sm"
          >
            Download corrected invoice
          </button>
        )}
        {due > 0 && (
          <button
            type="button"
            onClick={() => startPayment(notice)}
            className="btn-primary mt-5 w-full px-6 py-3 text-base"
          >
            Pay now ₹{payment.amount * due}
          </button>
        )}
        <p className="mt-4 text-xs text-content-muted">
          Questions? Message us on WhatsApp at{" "}
          <span className="font-medium text-content">{notice.contact}</span>.
        </p>
        {onClose && (
          <button type="button" onClick={onClose} className="btn-ghost mt-3 w-full">
            Close
          </button>
        )}
      </div>
    );
  }

  // Step 2 — payment uploaded: reveal the WhatsApp group link.
  if (success && paymentUploaded) {
    return (
      <div className="text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-success/15">
          <PartyPopper className="h-8 w-8 text-success" />
        </div>
        <h3 className="mt-5 text-2xl font-bold font-display">You&apos;re all set! 🎉</h3>
        <p className="mt-2 text-sm text-content-muted">
          Hi <strong className="text-content">{toTitleCase(success.fullName)}</strong>! Payment received for{" "}
          <strong className="text-content">{success.eventTitle}</strong>.
          Join our WhatsApp group for updates, schedule and event details.
        </p>

        <div className="mt-5 rounded-2xl border border-brand/30 bg-brand/5 p-4 text-left">
          <div className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.jpeg" alt="SmartMindz logo" className="h-8 w-8 rounded-md object-contain" />
            <p className="text-xs font-semibold uppercase tracking-wider text-content-muted">
              Invoice · Class / Year: {success.classYear}
            </p>
          </div>
          <table className="mt-2 w-full text-sm">
            <thead className="text-xs text-content-muted">
              <tr>
                <th className="py-1 text-left font-medium">Reg. code</th>
                <th className="py-1 text-left font-medium">Event</th>
                <th className="py-1 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {success.registrations.map((r) => (
                <tr key={r.event} className="border-t border-brand/20">
                  <td className="py-1.5 font-bold tabular-nums text-brand">{r.code ?? "—"}</td>
                  <td className="py-1.5 pr-2 text-content">{r.event}</td>
                  <td className="py-1.5 text-right tabular-nums">₹{payment.amount}</td>
                </tr>
              ))}
              <tr className="border-t border-brand/20 font-bold">
                <td className="py-1.5" colSpan={2}>Total</td>
                <td className="py-1.5 text-right tabular-nums">₹{total}</td>
              </tr>
            </tbody>
          </table>
          <p className="mt-2 text-xs text-content-muted">{INVOICE_STATUS}</p>
          <p className="mt-2 text-xs font-semibold text-content">{INVOICE_NOTE}</p>
          <button
            type="button"
            onClick={() =>
              downloadInvoice({
                fullName: toTitleCase(success.fullName),
                classYear: success.classYear,
                amount: payment.amount,
                items: success.registrations,
                date: new Date().toLocaleDateString("en-IN"),
              } satisfies Invoice)
            }
            className="btn-outline mt-3 w-full text-sm"
          >
            Download invoice
          </button>
        </div>

        {joinQrUrl && (
          <div className="mt-5 rounded-2xl border border-brand/30 bg-brand/5 p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={joinQrUrl}
              alt="Scan to join the WhatsApp group"
              className="mx-auto h-44 w-44 rounded-xl bg-white p-2"
            />
            <p className="mt-2 text-xs text-content-muted">
              Scan to join from another device
            </p>
          </div>
        )}

        <a
          href={success.joinLink}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-primary mt-4 w-full px-6 py-3 text-base"
        >
          <MessageCircle className="h-5 w-5" />
          Join the WhatsApp group
        </a>

        <p className="mt-4 text-xs text-content-muted">
          Questions? Message us on WhatsApp at{" "}
          <span className="font-medium text-content">{success.contact}</span>.
        </p>

        {onClose && (
          <button type="button" onClick={onClose} className="btn-ghost mt-3 w-full">
            Close
          </button>
        )}
      </div>
    );
  }

  // Step 1 — registered: ask for the payment screenshot before the group link.
  if (success) {
    return (
      <div className="text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-success/15">
          <CheckCircle2 className="h-8 w-8 text-success" />
        </div>
        <h3 className="mt-5 text-2xl font-bold font-display">{toTitleCase(success.fullName)} Registered! 🎉</h3>

        <ul className="mx-auto mt-4 max-w-xs rounded-2xl border border-brand/30 bg-brand/5 px-5 py-3 text-left text-sm">
          {success.registrations.map((r) => (
            <li key={r.event} className="flex items-center justify-between gap-3 py-0.5">
              <span className="text-content">{r.event}</span>
              <span className="font-bold tabular-nums text-brand">{r.code ?? "—"}</span>
            </li>
          ))}
        </ul>

        <p className="mt-4 text-sm text-content-muted">
          One last step for <strong className="text-content">{success.eventTitle}</strong> —
          pay the entry fee and upload your payment screenshot to confirm your spot
          and unlock the WhatsApp group.
        </p>

        <PaymentPanel
          payment={payment}
          registrationIds={success.registrations.flatMap((r) => (r.id ? [r.id] : []))}
          total={total}
          breakdown={`${success.registrations.length} × ₹${payment.amount}`}
          onPaid={handlePaid}
        />

        <p className="mt-4 text-xs text-content-muted">
          Questions? Message us on WhatsApp at{" "}
          <span className="font-medium text-content">{success.contact}</span>.
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6">
        <h3 className="text-2xl font-bold font-display">Register for Republic Fest 2k27</h3>
        <p className="mt-1 text-sm text-content-muted">
          Pick your category, choose your events and you&apos;re in. It takes a minute.
        </p>
      </div>

      <form onSubmit={handleSubmit((values) => onSubmit(values))} className="space-y-4" noValidate>
        <div>
          <label htmlFor="fullName" className="label-field">Full name</label>
          <input id="fullName" type="text" autoComplete="name" className="input-field" placeholder="Your full name" {...register("fullName")} />
          {errors.fullName && <p className="mt-1 text-xs text-danger">{errors.fullName.message}</p>}
        </div>

        <div>
          <label htmlFor="categoryId" className="label-field">Category</label>
          <select id="categoryId" className="input-field" {...register("categoryId")}>
            <option value="">Select category…</option>
            {festCategories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          {errors.categoryId && <p className="mt-1 text-xs text-danger">{errors.categoryId.message}</p>}
        </div>

        <div className="grid gap-4">
          <fieldset>
            <legend className="label-field">Events</legend>
            {!activeCategory ? (
              <p className="input-field text-content-muted">Select a category first</p>
            ) : (
              <div className="input-field space-y-2 !rounded-2xl">
                <label className="flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-current"
                    checked={allSelected}
                    onChange={(e) =>
                      selectEvents(e.target.checked ? [...activeCategory.events] : [])
                    }
                  />
                  All
                </label>
                {activeCategory.events.map((name) => (
                  <label key={name} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-current"
                      checked={selectedEvents.includes(name)}
                      onChange={(e) =>
                        selectEvents(
                          activeCategory.events.filter((x) =>
                            x === name ? e.target.checked : selectedEvents.includes(x),
                          ),
                        )
                      }
                    />
                    {name}
                  </label>
                ))}
              </div>
            )}
            {errors.events && <p className="mt-1 text-xs text-danger">{errors.events.message}</p>}
          </fieldset>

          <div>
            <label htmlFor="classYear" className="label-field">Class / Year</label>
            <select
              id="classYear"
              className="input-field"
              disabled={!activeCategory}
              {...register("classYear")}
            >
              <option value="">
                {!activeCategory ? "Select a category first" : "Select class / year…"}
              </option>
              {activeCategory?.classYears.map((cy) => (
                <option key={cy} value={cy}>{cy}</option>
              ))}
            </select>
            {errors.classYear && <p className="mt-1 text-xs text-danger">{errors.classYear.message}</p>}
          </div>
        </div>

        {!isOpenCategory && (
          <div>
            <label htmlFor="institution" className="label-field">School / Institution</label>
            <SchoolPicker
              value={selectedSchool}
              other={schoolOther}
              onChange={(school, other) => {
                setSchoolOther(other);
                setValue("institution", school, { shouldValidate: !other || !!school });
              }}
            />
            {errors.institution && <p className="mt-1 text-xs text-danger">{errors.institution.message}</p>}
          </div>
        )}

        <div className="grid gap-4">
          <div>
            <label htmlFor="whatsapp" className="label-field">WhatsApp number</label>
            <div className="flex gap-2">
              <select
                aria-label="Country code"
                className="input-field w-auto shrink-0 pr-8"
                {...register("whatsappCountry")}
              >
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.flag} +{c.dial}
                  </option>
                ))}
              </select>
              <input
                id="whatsapp"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                className="input-field flex-1"
                placeholder={`${activeCountry.digits}-digit mobile number`}
                {...register("whatsapp")}
              />
            </div>
            {errors.whatsappCountry && <p className="mt-1 text-xs text-danger">{errors.whatsappCountry.message}</p>}
            {errors.whatsapp && <p className="mt-1 text-xs text-danger">{errors.whatsapp.message}</p>}
          </div>
          <div>
            <label htmlFor="cityChoice" className="label-field">City</label>
            <select
              id="cityChoice"
              className="input-field"
              value={cityChoice}
              onChange={(e) => {
                const val = e.target.value;
                setCityChoice(val);
                // For a preset city the value is the city itself; for "Other"
                // clear it so the revealed text field can capture the entry.
                // Don't validate on "Other" — wait until the user types.
                setValue("city", val === "Other" ? "" : val, {
                  shouldValidate: val !== "Other",
                });
              }}
            >
              <option value="">Select city…</option>
              {CITY_OPTIONS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
              <option value="Other">Other</option>
            </select>
            {cityChoice === "Other" && (
              <input
                type="text"
                autoComplete="address-level2"
                className="input-field mt-2"
                placeholder="Enter your city"
                {...register("city")}
              />
            )}
            {errors.city && <p className="mt-1 text-xs text-danger">{errors.city.message}</p>}
          </div>
        </div>

        {serverError && (
          <p className="rounded-xl bg-danger/10 px-4 py-2.5 text-sm text-danger">{serverError}</p>
        )}

        <button type="submit" disabled={isSubmitting} className="btn-primary w-full px-6 py-3 text-base">
          {isSubmitting ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" /> Submitting…
            </>
          ) : (
            <>
              <CheckCircle2 className="h-5 w-5" /> Submit registration
            </>
          )}
        </button>

        <p className="text-center text-xs text-content-muted">
          By registering you agree to receive event updates on WhatsApp at {content.whatsappContact}.
        </p>

        <p className="text-center text-xs text-content-muted">
          Registering a group?{" "}
          <Link href={accessKey ? `/bulk-registration?key=${accessKey}` : "/bulk-registration"} onClick={onClose} className="font-medium text-brand underline">
            Upload a spreadsheet
          </Link>
        </p>
      </form>
    </div>
  );
}
