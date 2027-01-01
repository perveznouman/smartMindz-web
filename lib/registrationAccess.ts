import "server-only";
import { createHash } from "node:crypto";

/**
 * The private link (/register?key=…) works even while registration is closed.
 * Only the key's SHA-256 is kept here. To replace the link, put the hash of a
 * new random key below.
 */
const KEY_HASH = "8acd5b83845224156bcbd97abd97f6dda1b3f5765da5346d688eee1e7f266631";

export const hasPrivateAccess = (key: unknown) =>
  typeof key === "string" && createHash("sha256").update(key).digest("hex") === KEY_HASH;
