# Project metrics

Every project on the harness produces the same project report with one command:

```bash
npm run metrics:project -- --from 2026-12-04 --to 2027-01-04
```

It writes `evidence/project-metrics.json` (schema version 1) and prints a summary. Export that file
to the team's reporting tool. Dates are UTC calendar days and `--to` is inclusive. With no dates, the
report covers everything recorded.

| Report section       | What it measures                                                    | Fed by                                              | When it is recorded                    |
| -------------------- | ------------------------------------------------------------------- | --------------------------------------------------- | -------------------------------------- |
| `testCases`          | Approved test cases: total, AI-drafted, by ticket type, by coverage | The `## Case index` in each phase's `TEST-CASES.md` | Automatically when a human approves G3 |
| `automationCoverage` | Active requirements with a passing test (M5)                        | `npm run evidence:build` after a run                | After test execution                   |
| `bugs`               | Product bugs reported, by severity, priority and source             | `npm run evidence:bug -- --id <key> --severity <s>` | When a bug is filed                    |
| `time`               | Lead time G0 to G5, minutes per stage, re-approvals                 | Every gate approval                                 | Automatically on each approval         |
| `harness`            | M1 to M5 as computed by `evidence.mjs`                              | `evidence/metrics.json`                             | After `evidence:build`                 |

A section with no input is `"status": "unavailable"` with a `reason`. Unavailable is never zero.

## Test case count: the case index

`TEST-CASES.md` lists every case in one table under a `## Case index` heading. G3 refuses to record
an approval when the table is missing or a row is invalid, so the count is always read from what a
human signed, before BUILD starts.

```markdown
## Case index

| Case   | Ticket   | Type  | Coverage | Origin | Title                    |
| ------ | -------- | ----- | -------- | ------ | ------------------------ |
| TC-001 | PROJ-123 | story | new      | ai     | Checkout with saved card |
| TC-002 | PROJ-123 | story | covered  | ai     | Checkout as guest        |
| TC-003 | PROJ-140 | bug   | extended | human  | Refund rounding          |
```

| Column   | Values                 | Meaning                                             |
| -------- | ---------------------- | --------------------------------------------------- |
| Case     | unique id              | One row per case                                    |
| Ticket   | tracker key            | The requirement the case is tagged to               |
| Type     | epic, story, task, bug | The ticket's issue type                             |
| Coverage | new, extended, covered | `covered` = already automated; counted, not rebuilt |
| Origin   | ai, human              | `ai` = drafted by the agent and reviewed by a human |

If G3 is approved again after an edit, the report uses the latest approval for that phase.

## Bugs

```bash
npm run evidence:bug -- --id PROJ-482 --severity high --priority P2 --source bug-hunter --requirement CHECKOUT-001
```

Severity is `critical`, `high`, `medium` or `low`, and the optional priority is `P1` to `P4`: the same scales as the bug-report-generator skill (see `docs/qa-skills.md`). `--source` defaults to `bug-hunter`; use
`exploratory`, `automation` or another name for other origins. One tracker key is one bug: recording
the same `--id` twice is refused.

## Time

`scripts/gates.mjs` appends every approval to `evidence/gate-approvals.jsonl`, including
re-approvals and exemptions. `APPROVALS.json` keeps only the latest approval per gate, so the history
file is what makes rework visible. Times are elapsed time between final approvals and include
waiting. `approvedBy` is the OS user name of the person at the terminal.

## Files

| File                            | Tracked | Written by                |
| ------------------------------- | ------- | ------------------------- |
| `evidence/gate-approvals.jsonl` | yes     | `scripts/gates.mjs`       |
| `evidence/bug-log.jsonl`        | yes     | `record-evidence.mjs bug` |
| `evidence/metrics.json`         | no      | `evidence.mjs`            |
| `evidence/project-metrics.json` | no      | `project-metrics.mjs`     |
