// The `## Case index` table a phase's TEST-CASES.md carries: one row per test case, so the case count
// is read from the approved file instead of estimated. gates.mjs reads it when G3 is approved and
// writes the counts into evidence/gate-approvals.jsonl; project-metrics.mjs reports them.
//
//   ## Case index
//
//   | Case   | Ticket   | Type  | Coverage | Origin | Title                    |
//   | ------ | -------- | ----- | -------- | ------ | ------------------------ |
//   | TC-001 | PROJ-123 | story | new      | ai     | Checkout with saved card |
//
// Type     = the ticket's issue type: epic | story | task | bug
// Coverage = new | extended | covered (already automated; counted, not rebuilt)
// Origin   = ai (drafted by the agent, human-reviewed) | human (written by a person)
// Title is optional; every other column is required on every row.

export const CASE_VALUES = {
  type: ["epic", "story", "task", "bug"],
  coverage: ["new", "extended", "covered"],
  origin: ["ai", "human"],
};
const REQUIRED = ["case", "ticket", "type", "coverage", "origin"];

const cells = (line) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());

/** { cases, errors }. No section, no table or no rows is an error: a count of zero must be stated, not inferred. */
export function parseCaseIndex(text) {
  const lines = String(text).split(/\r?\n/);
  const start = lines.findIndex((l) => /^##[ \t]+Case index[ \t]*$/i.test(l));
  if (start === -1)
    return { cases: [], errors: ["no `## Case index` section"] };
  const body = [];
  for (const l of lines.slice(start + 1)) {
    if (/^#{1,2}[ \t]/.test(l)) break;
    if (l.trim().startsWith("|")) body.push(l);
    else if (body.length) break; // the first table ends at its first non-table line
  }
  if (body.length < 2)
    return { cases: [], errors: ["`## Case index` has no table"] };
  const header = cells(body[0]).map((h) => h.toLowerCase());
  const missing = REQUIRED.filter((c) => !header.includes(c));
  if (missing.length)
    return {
      cases: [],
      errors: [`case index is missing column(s): ${missing.join(", ")}`],
    };
  const col = (row, name) => row[header.indexOf(name)] ?? "";
  const cases = [];
  const errors = [];
  const ids = new Set();
  for (const [i, line] of body.slice(2).entries()) {
    const row = cells(line);
    const at = `case index row ${i + 1}`;
    const c = {
      id: col(row, "case"),
      ticket: col(row, "ticket"),
      type: col(row, "type").toLowerCase(),
      coverage: col(row, "coverage").toLowerCase(),
      origin: col(row, "origin").toLowerCase(),
    };
    if (!c.id) errors.push(`${at}: no case id`);
    else if (ids.has(c.id)) errors.push(`${at}: duplicate case id ${c.id}`);
    ids.add(c.id);
    if (!c.ticket) errors.push(`${at}: no ticket`);
    for (const [field, allowed] of Object.entries(CASE_VALUES))
      if (!allowed.includes(c[field]))
        errors.push(
          `${at}: ${field} "${c[field]}" is not one of ${allowed.join(" | ")}`,
        );
    cases.push(c);
  }
  if (!cases.length && !errors.length)
    errors.push("`## Case index` table has no rows");
  return { cases: errors.length ? [] : cases, errors };
}

/** Totals by every dimension a report needs, from parsed cases. */
export function countCases(cases) {
  const by = (field) =>
    Object.fromEntries(
      CASE_VALUES[field].map((v) => [
        v,
        cases.filter((c) => c[field] === v).length,
      ]),
    );
  return {
    total: cases.length,
    tickets: new Set(cases.map((c) => c.ticket)).size,
    byType: by("type"),
    byCoverage: by("coverage"),
    byOrigin: by("origin"),
  };
}
