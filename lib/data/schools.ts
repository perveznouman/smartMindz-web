import schools from "./schools.json";
import { normalizeText } from "./text";

/** Listed schools, in alphabetical order. Edit `schools.json` to add more. */
export const SCHOOLS: string[] = schools;

const byKey = new Map(SCHOOLS.map((school) => [normalizeText(school), school]));

/** The listed spelling of a typed school name, or the name as typed. */
export const listedSchool = (name: string) => byKey.get(normalizeText(name)) ?? name;
