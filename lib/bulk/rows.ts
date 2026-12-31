import "server-only";
import { festCategories, type FestCategory } from "@/lib/data/festEvents";
import { COUNTRIES, DEFAULT_COUNTRY_CODE } from "@/lib/data/countries";
import { normalizeText } from "@/lib/data/duplicates";
import { listedSchool } from "@/lib/data/schools";
import { registrationSchema, normalizeWhatsapp } from "@/lib/validation/registration";
import type { BulkInputRow } from "./types";

export interface ParsedRow {
  row: number;
  fullName: string;
  classYear: string;
  institution: string;
  whatsapp: string;
  city: string;
  category: FestCategory;
  events: string[];
}

const eventKey = (value: string) => normalizeText(value).replace(/\s*\((online|offline)\)$/, "");

/** Turns a typed spreadsheet row into a registration, or says what is wrong. */
export function parseRow(input: BulkInputRow): ParsedRow | { error: string } {
  const category = festCategories.find(
    (c) => normalizeText(c.name) === normalizeText(input.category),
  );
  if (!category) {
    return { error: input.category ? `Unknown category "${input.category}"` : "Category is missing" };
  }
  const classYear = category.classYears.find(
    (y) => normalizeText(y) === normalizeText(input.classYear),
  );
  if (!classYear) {
    return {
      error: input.classYear
        ? `"${input.classYear}" is not a class in ${category.name}`
        : "Class is missing",
    };
  }

  const wanted = input.events.split(/[,;\n]/).map((e) => e.trim()).filter(Boolean);
  if (wanted.length === 0) return { error: "Events are missing" };
  const events = new Set<string>();
  for (const name of wanted) {
    if (normalizeText(name) === "all") {
      category.events.forEach((e) => events.add(e));
      continue;
    }
    const match =
      category.events.find((e) => normalizeText(e) === normalizeText(name)) ??
      category.events.find((e) => eventKey(e) === eventKey(name));
    if (!match) return { error: `"${name}" is not an event in ${category.name}` };
    events.add(match);
  }

  // Numbers are Indian unless written with "+" and another country code.
  const digits = input.whatsapp.replace(/\D/g, "");
  const country = input.whatsapp.trim().startsWith("+")
    ? COUNTRIES.find((c) => digits.startsWith(c.dial))
    : undefined;
  if (input.whatsapp.trim().startsWith("+") && !country) {
    return { error: "That country code isn't supported" };
  }

  const isOpenCategory = category.id === "category-7";
  const parsed = registrationSchema.safeParse({
    fullName: input.name,
    categoryId: category.id,
    classYear,
    institution: isOpenCategory ? "" : listedSchool(input.school),
    whatsappCountry: country?.code ?? DEFAULT_COUNTRY_CODE,
    whatsapp: input.whatsapp,
    events: [...events],
    city: input.city,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const data = parsed.data;

  return {
    row: input.row,
    fullName: data.fullName,
    classYear,
    institution: data.institution ?? "",
    whatsapp: normalizeWhatsapp(data.whatsapp, data.whatsappCountry),
    city: data.city,
    category,
    events: [...events],
  };
}
