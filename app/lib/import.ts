/*
 * Bulk customer import, the pure half: CSV parsing and row validation.
 * app/lib/import.server.ts turns the rows into Shopify customers.
 */
import { EMAIL } from "./gates";

export const MAX_IMPORT_ROWS = 5000;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

export type ImportRow = { email: string; tags: string[]; firstName?: string; lastName?: string };

export interface ParsedImport {
  rows: ImportRow[];
  /** Emails (or "(blank)") that were skipped as invalid. */
  invalid: string[];
  duplicates: number;
  truncated: boolean;
  error: string | null;
}

/** Minimal RFC 4180: quoted fields, doubled quotes, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  // Excel adds a byte order mark.
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const clean = (tag: string) => tag.trim().slice(0, 255);

/**
 * Header row required, columns in any order: email (required), tags,
 * first_name, last_name. Tags in a cell are separated by commas, semicolons or
 * pipes. `extraTags` are added to every row. Shopify's own customer export
 * (Email, Tags, First Name, Last Name) works as is.
 */
export function parseCustomerCsv(text: string, extraTags: string[] = []): ParsedImport {
  const [header, ...lines] = parseCsv(text);
  const cols = (header ?? []).map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, "_"));
  const at = (names: string[]) => cols.findIndex((c) => names.includes(c));
  const iEmail = at(["email", "email_address", "e_mail"]);
  const iTags = at(["tags", "tag"]);
  const iFirst = at(["first_name", "firstname", "first"]);
  const iLast = at(["last_name", "lastname", "last"]);
  const empty = { rows: [], invalid: [], duplicates: 0, truncated: false };
  if (iEmail < 0) return { ...empty, error: "The first row must be a header with an email column." };

  const seen = new Set<string>();
  const rows: ImportRow[] = [];
  const invalid: string[] = [];
  let duplicates = 0;
  const extra = extraTags.map(clean).filter(Boolean);
  for (const line of lines) {
    const email = (line[iEmail] ?? "").trim().toLowerCase();
    if (!EMAIL.test(email)) {
      invalid.push(email || "(blank)");
      continue;
    }
    if (seen.has(email)) {
      duplicates++;
      continue;
    }
    seen.add(email);
    const own = iTags >= 0 ? (line[iTags] ?? "").split(/[,;|]/) : [];
    const tags: string[] = [];
    for (const t of [...own.map(clean), ...extra]) {
      if (t && !tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t);
    }
    const first = iFirst >= 0 ? (line[iFirst] ?? "").trim() : "";
    const last = iLast >= 0 ? (line[iLast] ?? "").trim() : "";
    rows.push({ email, tags, ...(first ? { firstName: first } : {}), ...(last ? { lastName: last } : {}) });
  }
  if (rows.length === 0 && invalid.length === 0) return { ...empty, error: "The file has no customer rows." };
  return {
    rows: rows.slice(0, MAX_IMPORT_ROWS),
    invalid,
    duplicates,
    truncated: rows.length > MAX_IMPORT_ROWS,
    error: null,
  };
}
