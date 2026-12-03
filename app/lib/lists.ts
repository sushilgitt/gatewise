// Input list types and parsing, shared by the admin UI and the server.
import { parsePasscode } from "./gates";

export type ListKind = "passcode" | "email";
export type ListEntry = { v: string; r?: string };

export const MAX_LIST_ENTRIES = 50_000;

/**
 * Parses pasted text or a CSV export: one entry per line, first column only.
 * Passcodes may carry a redirect ("CODE -> /pages/x" or a second CSV column).
 */
export function parseEntries(kind: ListKind, raw: string): ListEntry[] {
  const seen = new Set<string>();
  const entries: ListEntry[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const cols = line.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, ""));
    if (!cols[0]) continue;
    let { code, redirect } = parsePasscode(cols[0]);
    if (kind === "passcode" && !redirect && cols[1]?.startsWith("/")) redirect = cols[1];
    code = kind === "email" ? code.toLowerCase() : code;
    // Skip a header row from spreadsheet exports.
    if (entries.length === 0 && /^(email|e-mail|code|passcode)s?$/i.test(code)) continue;
    if (kind === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(code)) continue;
    const key = code.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push(kind === "passcode" && redirect && /^\/(?![/\\])/.test(redirect) ? { v: code, r: redirect } : { v: code });
  }
  return entries.slice(0, MAX_LIST_ENTRIES);
}
