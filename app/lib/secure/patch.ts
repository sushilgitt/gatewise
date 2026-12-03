/*
 * Pure theme-file rewrites for secure mode. Every edit sits between Gatewise
 * markers, so installing twice changes nothing and uninstalling restores the
 * original file byte for byte.
 */
import { ITEM_BEGIN, ITEM_END, MARK_BEGIN, MARK_END, SNIPPET_PREFIX, itemGuard, layoutWrap } from "./templates";

const CONTENT_FOR_LAYOUT = /\{\{-?\s*content_for_layout\s*-?\}\}/g;

// Tag-delimited for loops. Loops inside {% liquid %} blocks have no delimiters
// and aren't touched (findWarnings reports them).
const FOR_LOOP = /\{%-?\s*for\s+(\w+)\s+in\s+([\w.[\]'"-]+?)(\s[^%]*?)?-?%\}/g;

export type LoopKind = "product" | "search" | "link";

export function loopKind(expr: string): LoopKind | null {
  if (/(^|\.)links$/.test(expr)) return "link";
  if (/^search\.results$|^predictive_search\.resources\.(products|pages|articles)$/.test(expr)) return "search";
  if (/(^|\.)products$/.test(expr)) return "product";
  return null;
}

export function isLayout(filename: string) {
  return filename.startsWith("layout/") && filename.endsWith(".liquid") && filename !== "layout/password.liquid";
}

export function isScannable(filename: string) {
  return (
    /^(sections|snippets|blocks)\//.test(filename) && filename.endsWith(".liquid") && !filename.startsWith(SNIPPET_PREFIX)
  );
}

export function injectLayout(content: string) {
  if (content.includes(MARK_BEGIN)) return { content, found: true };
  let found = false;
  const next = content.replace(CONTENT_FOR_LAYOUT, (m) => {
    found = true;
    return layoutWrap(m);
  });
  return { content: next, found };
}

export function injectLoops(content: string) {
  let count = 0;
  const next = content.replace(FOR_LOOP, (tag: string, variable: string, expr: string, _rest, offset: number) => {
    const kind = loopKind(expr);
    if (!kind) return tag;
    // Already guarded (re-install).
    if (content.startsWith(ITEM_BEGIN, offset + tag.length)) return tag;
    count++;
    return tag + itemGuard(variable, kind);
  });
  return { content: next, count };
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const LAYOUT_BLOCK = new RegExp(
  escape(MARK_BEGIN) +
    "[\\s\\S]*?" +
    escape("{%- if gatewise_gate == blank -%}") +
    "([\\s\\S]*?)" +
    escape("{%- else -%}") +
    "[\\s\\S]*?" +
    escape(MARK_END),
  "g",
);
const ITEM_BLOCK = new RegExp(escape(ITEM_BEGIN) + "[\\s\\S]*?" + escape(ITEM_END), "g");

/** Removes everything Gatewise added, restoring the original markup. */
export function stripAll(content: string) {
  return content.replace(LAYOUT_BLOCK, "$1").replace(ITEM_BLOCK, "");
}

const LIQUID_TAG_LOOP = /\{%-?\s*liquid\b[\s\S]*?\bfor\s+\w+\s+in\s+[\w.]*(products|links|results)\b[\s\S]*?%\}/;

/** Things worth telling the merchant before or after installing. */
export function findWarnings(files: { filename: string; content: string }[]) {
  const warnings: string[] = [];
  if (!files.some((f) => isLayout(f.filename) && /content_for_layout/.test(f.content))) {
    warnings.push("No layout file outputs content_for_layout, so pages can't be gated on the server.");
  }
  for (const f of files) {
    if (f.filename.startsWith(SNIPPET_PREFIX)) continue;
    if (/locksmith|lockrules/i.test(f.content)) {
      warnings.push(`${f.filename} contains code from another access app. Remove it so two apps don't gate the same content.`);
    }
    if (isScannable(f.filename) && LIQUID_TAG_LOOP.test(f.content)) {
      warnings.push(
        `${f.filename} loops over products or links inside a {% liquid %} tag, which secure mode can't filter. Hidden items there are only hidden in the browser.`,
      );
    }
  }
  return warnings;
}
