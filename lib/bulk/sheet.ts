/**
 * Browser-side spreadsheet handling for bulk registration. ExcelJS is loaded
 * only when needed, to keep it out of the main bundle.
 */
import { festCategories } from "@/lib/data/festEvents";
import { SCHOOLS } from "@/lib/data/schools";
import { BULK_MAX_ROWS, type BulkInputRow, type BulkRow } from "./types";

type Field = Exclude<keyof BulkInputRow, "row" | "where" | "events">;

/** `category` is only a column in CSV files; in the template each tab is one. */
const COLUMNS: { field: Field; header: string; width: number }[] = [
  { field: "name", header: "Name", width: 26 },
  { field: "category", header: "Category", width: 14 },
  { field: "classYear", header: "Class / Year", width: 16 },
  { field: "school", header: "School", width: 30 },
  { field: "whatsapp", header: "WhatsApp number", width: 20 },
  { field: "city", header: "City", width: 18 },
];
const TEMPLATE_COLUMNS = COLUMNS.filter((c) => c.field !== "category");

const eventHeaders = (count: number) => Array.from({ length: count }, (_, i) => `Event ${i + 1}`);
const MAX_EVENTS = Math.max(...festCategories.map((c) => c.events.length));

const headerKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

async function newWorkbook() {
  const { default: ExcelJS } = await import("exceljs");
  return new ExcelJS.Workbook();
}

/** Minimal CSV reader: quoted fields, doubled quotes and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  const input = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char !== '"') value += char;
      else if (input[i + 1] === '"') value += input[++i];
      else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(value);
      value = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i++;
      rows.push([...row, value]);
      row = [];
      value = "";
    } else value += char;
  }
  if (value !== "" || row.length > 0) rows.push([...row, value]);
  return rows;
}

interface Table {
  /** Set when the tab decides the category. */
  category?: string;
  cells: string[][];
}

async function readTables(file: File): Promise<Table[]> {
  if (/\.csv$/i.test(file.name)) return [{ cells: parseCsv(await file.text()) }];
  if (!/\.xlsx$/i.test(file.name)) {
    throw new Error("Choose an .xlsx or .csv file. From Numbers, use File › Export To › Excel.");
  }
  const workbook = await newWorkbook();
  try {
    await workbook.xlsx.load(await file.arrayBuffer());
  } catch {
    throw new Error("We couldn't read that file. Save it as .xlsx and try again.");
  }
  const tables = workbook.worksheets.flatMap((sheet) => {
    // Numbers may export a tab as "Category 1 - Table 1".
    const category = festCategories.find((c) =>
      new RegExp(`^${c.name}(?!\\d)`, "i").test(sheet.name),
    )?.name;
    if (!category) return [];
    const cells: string[][] = [];
    sheet.eachRow({ includeEmpty: true }, (row, number) => {
      const values: string[] = [];
      for (let column = 1; column <= sheet.columnCount; column++) {
        values.push(row.getCell(column).text ?? "");
      }
      cells[number - 1] = values;
    });
    return [{ category, cells }];
  });
  if (tables.length === 0) throw new Error("No category tabs found. Please use the template.");
  return tables;
}

export async function readRegistrationFile(file: File): Promise<BulkInputRow[]> {
  const rows: BulkInputRow[] = [];
  for (const { category, cells } of await readTables(file)) {
    // Numbers can add the table's title above the headings.
    const top = Array.from({ length: Math.min(cells.length, 3) }, (_, i) => cells[i] ?? []);
    const headerAt = Math.max(0, top.findIndex((r) => r.map(headerKey).includes("name")));
    const headers = (cells[headerAt] ?? []).map(headerKey);
    const columnOf = (header: string) => headers.indexOf(headerKey(header));

    const index = (category ? TEMPLATE_COLUMNS : COLUMNS).map(({ field, header }) => {
      const at = columnOf(header);
      if (at < 0) {
        throw new Error(`Column "${header}" is missing. Please download the template again.`);
      }
      return [field, at] as const;
    });
    const eventColumns = eventHeaders(MAX_EVENTS).map(columnOf).filter((at) => at >= 0);
    if (eventColumns.length === 0) {
      throw new Error('Column "Event 1" is missing. Please download the template again.');
    }

    for (let i = headerAt + 1; i < cells.length; i++) {
      const cell = (at: number) => (cells[i]?.[at] ?? "").trim();
      const typed = Object.fromEntries(index.map(([field, at]) => [field, cell(at)]));
      const events = eventColumns.map(cell).filter(Boolean).join(", ");
      if (!events && !Object.values(typed).some(Boolean)) continue;
      rows.push({
        ...(typed as Record<Field, string>),
        ...(category ? { category } : {}),
        events,
        row: rows.length + 1,
        where: category ? `${category}, row ${i + 1}` : `Row ${i + 1}`,
      });
    }
  }
  if (rows.length === 0) throw new Error("The sheet has no participants.");
  if (rows.length > BULK_MAX_ROWS) {
    throw new Error(`Upload at most ${BULK_MAX_ROWS} rows at a time (this file has ${rows.length}).`);
  }
  return rows;
}

async function save(workbook: Awaited<ReturnType<typeof newWorkbook>>, filename: string) {
  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * One tab per category, so every dropdown is a fixed list. Dropdowns that depend
 * on another cell don't work in Apple Numbers.
 */
export async function downloadTemplate() {
  const workbook = await newWorkbook();

  const help = workbook.addWorksheet("How to fill");
  help.columns = [{ width: 16 }, { width: 46 }, { width: 80 }];
  help.addRows([
    ["Use the tab for the participant's category. One row per participant."],
    ["WhatsApp number: the participant's or the coordinator's. Outside India, start with + and the country code."],
    ["School: copy the name from the Schools tab, or type it if not listed. Leave empty for Open Category."],
    ['Events: one per Event column, or choose "All" in Event 1.'],
    ["Using Numbers? Before uploading, choose File > Export To > Excel."],
    [],
    ["Category", "Classes", "Events"],
    ...festCategories.map((c) => [c.name, c.classYears.join(", "), c.events.join(", ")]),
  ]);
  help.getRow(7).font = { bold: true };

  for (const category of festCategories) {
    const sheet = workbook.addWorksheet(category.name, {
      views: [{ state: "frozen", ySplit: 1 }],
    });
    const events = eventHeaders(category.events.length);
    sheet.columns = [
      ...TEMPLATE_COLUMNS.map(({ header, width }) => ({ header, width })),
      ...events.map((header) => ({ header, width: 32 })),
    ];
    sheet.getRow(1).font = { bold: true };
    sheet.getColumn(4).numFmt = "@"; // keep phone numbers as text

    const dropdown = (row: number, column: number, values: string[]) => {
      sheet.getCell(row, column).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`"${values.join(",")}"`],
        showErrorMessage: true,
        error: "Pick from the list.",
      };
    };
    const line = { style: "thin" as const, color: { argb: "FFBFBFBF" } };
    for (let row = 2; row <= BULK_MAX_ROWS + 1; row++) {
      // Numbers drops rows that have no value or styling.
      for (let column = 1; column <= sheet.columnCount; column++) {
        sheet.getCell(row, column).border = { top: line, left: line, bottom: line, right: line };
      }
      dropdown(row, 2, category.classYears);
      events.forEach((_, i) =>
        dropdown(row, TEMPLATE_COLUMNS.length + 1 + i, ["All", ...category.events]),
      );
    }
  }

  // Too long for a dropdown inside the file, so the names are listed to copy.
  const schools = workbook.addWorksheet("Schools");
  schools.columns = [{ header: "School", width: 64 }];
  schools.addRows(SCHOOLS.map((school) => [school]));
  schools.getRow(1).font = { bold: true };

  await save(workbook, "SmartMindz-bulk-registration.xlsx");
}

/** The sheet a coordinator keeps: every participant, event and code. */
export async function downloadCodes(rows: BulkRow[], amount: number) {
  const workbook = await newWorkbook();
  const sheet = workbook.addWorksheet("Registration codes");
  sheet.columns = [
    { header: "Name", width: 26 },
    { header: "Class / Year", width: 16 },
    { header: "School", width: 30 },
    { header: "WhatsApp number", width: 20 },
    { header: "Event", width: 34 },
    { header: "Reg. code", width: 12 },
    { header: "Fee (₹)", width: 10 },
    { header: "Status", width: 48 },
  ];
  sheet.getRow(1).font = { bold: true };
  for (const row of rows) {
    for (const entry of row.entries) {
      const paidEarlier = entry.status === "paid";
      sheet.addRow([
        row.name,
        row.classYear,
        row.school,
        row.whatsapp,
        entry.event,
        entry.code ?? "",
        paidEarlier ? "" : amount,
        paidEarlier ? "Already registered and paid" : "Screenshot received, pending verification",
      ]);
    }
  }
  await save(workbook, "SmartMindz-registration-codes.xlsx");
}
