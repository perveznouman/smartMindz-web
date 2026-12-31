/** Shapes shared by the bulk registration page and its API route. */

export const BULK_MAX_ROWS = 100;

/** One spreadsheet row, as typed. The server interprets and validates it. */
export interface BulkInputRow {
  /** Unique within the upload. */
  row: number;
  /** Where it is in the file, e.g. "Category 4, row 2", so errors can point at it. */
  where: string;
  name: string;
  category: string;
  classYear: string;
  school: string;
  whatsapp: string;
  city: string;
  /** The event columns, joined with commas. */
  events: string;
}

export type BulkChoice = "update" | "keep";

export interface BulkEntry {
  event: string;
  status: "new" | "unpaid" | "paid" | "changed";
  /** Set once saved, for rows that still need paying. */
  id?: string;
  /** Only for rows created by this upload, or revealed after payment. */
  code?: number;
  /** For "changed": what is stored now. */
  registered?: { classYear: string | null; institution: string | null };
  /** A video is uploaded, so class and school can no longer be changed. */
  locked?: boolean;
}

export interface BulkRow {
  row: number;
  where: string;
  name: string;
  classYear: string;
  school: string;
  whatsapp: string;
  /** Set when the row can't be registered; `entries` is then empty. */
  error?: string;
  entries: BulkEntry[];
}
