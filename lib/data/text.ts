/** For comparing typed text: ignores capitals and extra spaces. */
export const normalizeText = (value: string | null | undefined) =>
  (value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
