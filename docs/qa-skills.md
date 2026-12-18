# QA skills in GSD

The team's QA document skills ([ambigin/test-document-skills](https://github.com/ambigin/test-document-skills))
draft test documents from a ticket, an endpoint or a bug note. They are wired into GSD itself:
`npm run harness:sync` writes them into `.planning/config.json` under `agent_skills`, so GSD's
planner, executor and debugger load them when they run. GSD skips a skill that is not installed,
with a warning, so nothing breaks before a team installs them.

Install them with Project scope, so they land in `.claude/skills/<name>`, the path the GSD config
points at (see that repository's README). Put a filled `PROJECT_CONTEXT.md` at the repository root;
the skills read it, and it holds the product background the discuss stage (G0) needs too.

## What harness:sync sets in GSD

`.planning/config.json` is GSD's file, and the team may add any setting to it. The harness owns only
the keys below and puts them back on every sync; conformance (I8) reports a file that overrides them.

| Key                                                                 | Value                                     | Why                                                   |
| ------------------------------------------------------------------- | ----------------------------------------- | ----------------------------------------------------- |
| `mode`, `workflow.auto_advance`, `workflow.skip_discuss`            | `interactive`, `false`, `false`           | G0–G5 are human approvals; GSD must stop at them      |
| `workflow.research`, `plan_check`, `verifier`, `nyquist_validation` | `true`                                    | Research, plan check and verification run every phase |
| `workflow.ui_phase`, `workflow.ai_integration_phase`                | `false`                                   | A QA lane builds tests, not product UI or AI systems  |
| `workflow.use_worktrees`                                            | `false`                                   | G4 hashes the diff in the tree the approver looked at |
| `workflow.test_command`                                             | `npm test` / `npx playwright test`        | No `--pass-with-no-tests`: zero tests fails the gate  |
| `agent_skills`                                                      | framework skills by role, QA skills below | Each GSD agent loads the skills for its job           |

## Where each QA skill runs

| Skill                             | GSD agent, gate | What to do with the output                                                                                                    |
| --------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `test-case-generator`             | planner, G3     | Put the cases in `TEST-CASES.md` and list each in the `## Case index` with `Origin` = `ai`. Keep the `TC-<TICKET>-<NNN>` ids. |
| `api-test-case-generator`         | planner, G3     | Same. Its `API-TC-<CAT>-<NNN>` ids work as the `Case` column; set `Ticket` to the story key.                                  |
| `security-test-case-generator`    | planner, G3     | Same, for tickets that touch auth, access, input or data handling. Run only against your own staging or test environment.     |
| `performance-test-case-generator` | planner, G3     | Same, when the plan includes load work. Load runs sit outside the Cypress and Playwright suites; note them in the plan.       |
| `usability-test-case-generator`   | planner, G2     | Research tasks, not automated cases: attach them to the plan and keep them out of the case index.                             |
| `test-data-generator`             | executor, G4    | Turn its valid, invalid and boundary rows into fixtures or data builders. Never commit real personal data.                    |
| `bug-report-generator`            | debugger, any   | File the report in the tracker, then `npm run evidence:bug -- --id <key> --severity <s> --priority <p>`.                      |

## Shared conventions

- **Case ids:** `TC-<TICKET>-<NNN>`, for example `TC-PROJ-123-001`.
- **Coverage per ticket:** at least one positive, one negative and one edge case, and one case per
  acceptance criterion; a security case when the ticket touches auth, access, input validation or
  data handling; a UX case when it changes layout.
- **Bugs:** severity `critical`, `high`, `medium`, `low`; priority `P1` (blocks release) to `P4`
  (backlog). `evidence:bug` takes the same values as the bug report.
- **Assumptions:** the skills mark guesses `(assumed — verify)`. Resolve every one before approving
  G3; an open assumption is a discuss-stage question, not a test case.

The skills' `.xlsx` files in `./outputs/` are drafts. The approved record is `TEST-CASES.md` and its
case index: that is what G3 hashes and what `npm run metrics:project` counts.
