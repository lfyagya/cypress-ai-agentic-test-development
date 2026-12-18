#!/usr/bin/env node
// Self-check for the project report. Run: node scripts/test-project-metrics.mjs
import assert from "node:assert/strict";
import { parseCaseIndex } from "./lib/case-index.mjs";
import { computeProjectMetrics, summary } from "./project-metrics.mjs";

const cases = (...rows) =>
  rows.map(([id, ticket, type, coverage, origin]) => ({
    id,
    ticket,
    type,
    coverage,
    origin,
  }));
const approvals = [
  // phase 01: full run, G3 re-approved once with one more case
  { phase: "p/01", gates: ["G0"], approvedAt: "2026-12-05T09:00:00Z" },
  { phase: "p/01", gates: ["G1"], approvedAt: "2026-12-05T10:00:00Z" },
  { phase: "p/01", gates: ["G2"], approvedAt: "2026-12-05T11:00:00Z" },
  {
    phase: "p/01",
    gates: ["G3"],
    approvedAt: "2026-12-05T12:00:00Z",
    cases: cases(["TC-1", "A-1", "story", "new", "ai"]),
  },
  {
    phase: "p/01",
    gates: ["G3"],
    approvedAt: "2026-12-05T13:00:00Z",
    cases: cases(
      ["TC-1", "A-1", "story", "new", "ai"],
      ["TC-2", "A-2", "bug", "extended", "human"],
    ),
  },
  { phase: "p/01", gates: ["G4"], approvedAt: "2026-12-06T09:00:00Z" },
  { phase: "p/01", gates: ["G5"], approvedAt: "2026-12-06T13:00:00Z" },
  // phase 02: tier S records G0-G2 at once, stops before G5
  {
    phase: "p/02",
    gates: ["G0", "G1", "G2"],
    approvedAt: "2026-12-10T09:00:00Z",
  },
  {
    phase: "p/02",
    gates: ["G3"],
    approvedAt: "2026-12-10T10:00:00Z",
    cases: cases(["TC-9", "A-3", "task", "covered", "ai"]),
  },
  // outside the window
  {
    phase: "p/00",
    gates: ["G3"],
    approvedAt: "2026-11-01T10:00:00Z",
    cases: cases(["TC-0", "A-0", "epic", "new", "ai"]),
  },
  { phase: "p/03", exempt: "hotfix", approvedAt: "2026-12-11T10:00:00Z" },
];
const bugRows = [
  {
    bugId: "A-7",
    severity: "high",
    priority: "P2",
    source: "bug-hunter",
    timestamp: "2026-12-07T00:00:00Z",
  },
  {
    bugId: "A-8",
    severity: "medium",
    source: "exploratory",
    timestamp: "2027-01-04T23:59:00Z",
  },
  {
    bugId: "A-9",
    severity: "critical",
    source: "bug-hunter",
    timestamp: "2027-01-05T00:00:00Z",
  },
];
const metrics = {
  generatedAt: "2026-12-12T00:00:00Z",
  runId: "run-1",
  metrics: {
    M5: {
      name: "requirement-to-test coverage",
      value: 0.75,
      numerator: 3,
      denominator: 4,
      status: "available",
    },
  },
};

const r = computeProjectMetrics({
  project: "demo",
  approvals,
  bugRows,
  metrics,
  from: "2026-12-04",
  to: "2027-01-04",
  now: "t",
});

// Test cases: latest G3 per phase in the window, never the superseded one or the out-of-window one.
assert.equal(r.testCases.total, 3);
assert.equal(r.testCases.aiGenerated, 2);
assert.equal(r.testCases.tickets, 3);
assert.deepEqual(r.testCases.byType, { epic: 0, story: 1, task: 1, bug: 1 });
assert.deepEqual(r.testCases.byCoverage, { new: 1, extended: 1, covered: 1 });
assert.equal(r.testCases.phases.length, 2);

// Coverage is the latest M5 snapshot.
assert.equal(r.automationCoverage.value, 0.75);
assert.equal(r.automationCoverage.asOf, "2026-12-12T00:00:00Z");

// Bugs: --to is inclusive to the end of that UTC day.
assert.equal(r.bugs.total, 2);
assert.deepEqual(r.bugs.bySeverity, {
  critical: 0,
  high: 1,
  medium: 1,
  low: 0,
});
assert.deepEqual(r.bugs.byPriority, { P1: 0, P2: 1, P3: 0, P4: 0 });
assert.deepEqual(r.bugs.bySource, { "bug-hunter": 1, exploratory: 1 });

// Time: final approvals per gate; the G3 re-approval is counted as rework.
const p1 = r.time.phases.find((p) => p.phase === "p/01");
assert.equal(p1.leadTimeMinutes, 28 * 60);
assert.equal(p1.stageMinutes["G2->G3"], 120, "measured to the final G3");
assert.equal(p1.reapprovals, 1);
assert.equal(r.time.phasesStarted, 2, "an exemption is not a started phase");
assert.equal(r.time.phasesCompleted, 1);
assert.equal(r.time.medianLeadTimeMinutes, 28 * 60);
assert.equal(
  r.time.medianStageMinutes["G0->G1"],
  30,
  "tier S counts as 0 minutes",
);

// Unavailable is never zero.
const empty = computeProjectMetrics({ project: "empty" });
for (const k of ["testCases", "automationCoverage", "bugs", "time", "harness"])
  assert.equal(empty[k].status, "unavailable", `${k} with no input`);
assert.match(summary(empty).join("\n"), /Test cases \(G3\): unavailable/);
assert.throws(
  () => computeProjectMetrics({ project: "x", from: "12/04/2026" }),
  /YYYY-MM-DD/,
);
assert.throws(
  () =>
    computeProjectMetrics({
      project: "x",
      from: "2027-01-04",
      to: "2026-12-04",
    }),
  /before/,
);

// The case index parser the G3 gate uses.
const ok = parseCaseIndex(
  "## Case index\n\n| Case | Ticket | Type | Coverage | Origin | Title |\n|---|---|---|---|---|---|\n| TC-1 | A-1 | Story | New | AI | Login |\n\n## Next\n| x |\n",
);
assert.deepEqual(ok.errors, []);
assert.equal(ok.cases.length, 1, "the table ends at its first non-table line");
assert.equal(ok.cases[0].type, "story", "values are case-insensitive");
assert.match(
  parseCaseIndex("## Case index\n| Case | Ticket |\n|---|---|\n| TC-1 | A |\n")
    .errors[0],
  /missing column/,
);
assert.match(
  parseCaseIndex(
    "## Case index\n| Case | Ticket | Type | Coverage | Origin |\n|---|---|---|---|---|\n| TC-1 | A | story | new | ai |\n| TC-1 | B | story | new | ai |\n",
  ).errors[0],
  /duplicate case id TC-1/,
);
assert.match(
  parseCaseIndex(
    "## Case index\n| Case | Ticket | Type | Coverage | Origin |\n|---|---|---|---|---|\n",
  ).errors[0],
  /no rows/,
);

console.log(
  "[project-metrics:test] cases, coverage, bugs, time and window verified",
);
