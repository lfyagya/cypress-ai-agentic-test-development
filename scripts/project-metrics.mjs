#!/usr/bin/env node
// One project report for a reporting window, from the ledgers the harness already keeps:
//
//   node scripts/project-metrics.mjs [--from 2026-12-04] [--to 2027-01-04] [--project <name>] [--out <file>]
//
//   test cases           evidence/gate-approvals.jsonl  G3 case index, latest approval per phase (gates.mjs)
//   automation coverage  evidence/metrics.json          M5 of the latest run (npm run evidence:build)
//   bugs                 evidence/bug-log.jsonl         record-evidence.mjs bug
//   time                 evidence/gate-approvals.jsonl  every approval, re-approvals included
//   harness              evidence/metrics.json          M1-M5 as computed
//
// Writes evidence/project-metrics.json (schemaVersion 1), the file a team exports to its reporting
// tool. Dates are UTC calendar days; --to is inclusive. Like evidence.mjs, a section with no input
// is `unavailable` with a reason, never zero.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { countCases } from "./lib/case-index.mjs";
import { parseArgs, readJson, readJsonLines } from "./lib/cli.mjs";
import { PRIORITIES, SEVERITIES } from "./record-evidence.mjs";

const GATES = ["G0", "G1", "G2", "G3", "G4", "G5"];
const DAY = 864e5;

const unavailable = (reason) => ({ status: "unavailable", reason });
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const minutes = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 6e4);

function day(value, name) {
  if (value === undefined || value === null) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value)) || isNaN(Date.parse(value)))
    throw new Error(`--${name} must be a date, YYYY-MM-DD`);
  return Date.parse(`${value}T00:00:00Z`);
}

function testCases(approvals) {
  const latest = new Map();
  for (const r of approvals)
    if (r.gates?.includes("G3") && Array.isArray(r.cases))
      if (!latest.has(r.phase) || r.approvedAt > latest.get(r.phase).approvedAt)
        latest.set(r.phase, r);
  if (!latest.size)
    return unavailable(
      "No G3 approval with a case index in the window (gates.mjs approve G3 <TEST-CASES.md>)",
    );
  const rows = [...latest.values()];
  const counts = countCases(rows.flatMap((r) => r.cases));
  return {
    status: "available",
    ...counts,
    aiGenerated: counts.byOrigin.ai,
    phases: rows.map((r) => ({
      phase: r.phase,
      approvedAt: r.approvedAt,
      ...countCases(r.cases),
    })),
  };
}

function time(approvals) {
  const byPhase = new Map();
  for (const r of approvals.filter((r) => Array.isArray(r.gates)))
    byPhase.set(r.phase, [...(byPhase.get(r.phase) ?? []), r]);
  if (!byPhase.size)
    return unavailable("No gate approvals in the window (gates.mjs approve)");
  const stageMinutes = Object.fromEntries(
    GATES.slice(1).map((g, i) => [`${GATES[i]}->${g}`, []]),
  );
  const phases = [...byPhase].map(([phase, rows]) => {
    rows.sort((a, b) => a.approvedAt.localeCompare(b.approvedAt));
    const first = {};
    const last = {};
    let approvals = 0;
    for (const r of rows)
      for (const g of r.gates) {
        approvals += 1;
        first[g] ??= r.approvedAt;
        last[g] = r.approvedAt;
      }
    const stages = {};
    for (const key of Object.keys(stageMinutes)) {
      const [a, b] = key.split("->");
      if (last[a] && last[b]) {
        stages[key] = minutes(last[a], last[b]);
        stageMinutes[key].push(stages[key]);
      }
    }
    return {
      phase,
      leadTimeMinutes: first.G0 && last.G5 ? minutes(first.G0, last.G5) : null,
      stageMinutes: stages,
      reapprovals: approvals - Object.keys(last).length,
    };
  });
  const leads = phases.map((p) => p.leadTimeMinutes).filter((m) => m !== null);
  return {
    status: "available",
    phasesStarted: phases.length,
    phasesCompleted: leads.length,
    medianLeadTimeMinutes: median(leads),
    medianStageMinutes: Object.fromEntries(
      Object.entries(stageMinutes).map(([k, v]) => [k, median(v)]),
    ),
    reapprovals: phases.reduce((n, p) => n + p.reapprovals, 0),
    note: "Elapsed time between final gate approvals, waiting time included",
    phases,
  };
}

function bugs(rows) {
  if (!rows.length)
    return unavailable(
      "No bugs recorded in the window (record-evidence.mjs bug)",
    );
  const count = (field, keys) =>
    Object.fromEntries(
      (keys ?? [...new Set(rows.map((r) => r[field]))]).map((k) => [
        k,
        rows.filter((r) => r[field] === k).length,
      ]),
    );
  return {
    status: "available",
    total: rows.length,
    bySeverity: count("severity", SEVERITIES),
    byPriority: count("priority", PRIORITIES),
    bySource: count("source"),
  };
}

function coverage(metrics) {
  if (!metrics)
    return unavailable("No evidence/metrics.json: run npm run evidence:build");
  const m5 = metrics.metrics?.M5;
  if (!m5) return unavailable("evidence/metrics.json has no M5");
  return {
    ...m5,
    asOf: metrics.generatedAt ?? null,
    runId: metrics.runId ?? null,
    note: "Snapshot of the latest run, not limited to the window",
  };
}

/** Pure: the whole report from already-read inputs. */
export function computeProjectMetrics({
  project,
  approvals = [],
  bugRows = [],
  metrics = null,
  engineVersion = null,
  from = null,
  to = null,
  now = new Date().toISOString(),
}) {
  const start = day(from, "from");
  const last = day(to, "to");
  const end = last === null ? null : last + DAY;
  if (start !== null && end !== null && end <= start)
    throw new Error("--to must not be before --from");
  const inWindow = (ts) => {
    const t = Date.parse(ts);
    return (
      !isNaN(t) && (start === null || t >= start) && (end === null || t < end)
    );
  };
  const approved = approvals.filter((r) => inWindow(r.approvedAt));
  return {
    schemaVersion: 1,
    project,
    engineVersion,
    generatedAt: now,
    window: { from: from ?? null, to: to ?? null, timezone: "UTC" },
    testCases: testCases(approved),
    automationCoverage: coverage(metrics),
    bugs: bugs(bugRows.filter((r) => inWindow(r.timestamp))),
    time: time(approved),
    harness: metrics?.metrics ?? unavailable("No evidence/metrics.json"),
  };
}

function projectName(root) {
  for (const [file, pick] of [
    ["harness.config.json", (j) => j.project?.name],
    ["package.json", (j) => j.name],
  ]) {
    const f = path.join(root, file);
    if (fs.existsSync(f)) {
      const name = pick(readJson(f));
      if (name) return name;
    }
  }
  return path.basename(root);
}

const optional = (f) => (fs.existsSync(f) ? readJson(f) : null);

const pct = (s) =>
  s.status === "available" && s.value !== null && s.value !== undefined
    ? `${Math.round(s.value * 100)}% (${s.numerator}/${s.denominator})`
    : `unavailable: ${s.reason}`;

export function summary(r) {
  const tc = r.testCases;
  const t = r.time;
  const hours = (m) => (m === null ? "n/a" : `${(m / 60).toFixed(1)} h`);
  return [
    `${r.project} · ${r.window.from ?? "start"} to ${r.window.to ?? "now"} (UTC)`,
    tc.status === "available"
      ? `Test cases (G3): ${tc.total} across ${tc.tickets} ticket(s), ${tc.aiGenerated} AI-drafted · ` +
        Object.entries(tc.byType)
          .map(([k, v]) => `${k} ${v}`)
          .join(", ")
      : `Test cases (G3): unavailable: ${tc.reason}`,
    `Automation coverage (M5): ${pct(r.automationCoverage)}`,
    r.bugs.status === "available"
      ? `Bugs: ${r.bugs.total} · ${Object.entries(r.bugs.bySeverity)
          .map(([k, v]) => `${k} ${v}`)
          .join(", ")}`
      : `Bugs: unavailable: ${r.bugs.reason}`,
    t.status === "available"
      ? `Time: ${t.phasesCompleted} phase(s) through G5, median lead time ${hours(t.medianLeadTimeMinutes)}, ${t.reapprovals} re-approval(s)`
      : `Time: unavailable: ${t.reason}`,
  ];
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const root = path.resolve(args.root ?? ".");
    const ev = (f) => path.join(root, "evidence", f);
    const report = computeProjectMetrics({
      project:
        typeof args.project === "string" ? args.project : projectName(root),
      approvals: readJsonLines(ev("gate-approvals.jsonl")),
      bugRows: readJsonLines(ev("bug-log.jsonl")),
      metrics: optional(ev("metrics.json")),
      engineVersion:
        optional(path.join(root, "harness", "engine-version.json"))?.version ??
        null,
      from: args.from,
      to: args.to,
    });
    const out = path.resolve(
      root,
      typeof args.out === "string" ? args.out : "evidence/project-metrics.json",
    );
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    for (const line of summary(report)) console.log(`[metrics] ${line}`);
    console.log(`[metrics] wrote ${path.relative(root, out)}`);
  } catch (error) {
    console.error(`[metrics] ${error.message}`);
    process.exit(1);
  }
}
