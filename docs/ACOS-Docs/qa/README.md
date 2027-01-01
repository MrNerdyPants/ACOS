# QA pack: ACOS 1.0.3

Everything QA needs to test the Abacus Cricket Overlay Service (ACOS) 1.0.3 (build `feb2e5a`): 1.0.2 (build `1bcdd59`, team managers) plus the fix for QA defect 1, so each role sees only its own tabs. Take the latest pull of the repository first.

| Step | File | What it is |
|---|---|---|
| 1 | [ACOS-QA-Test-Plan.pdf](ACOS-QA-Test-Plan.pdf) | Read first: scope, setting up the QA copy, accounts, entry and exit criteria, defect severity, schedule |
| 2 | [../product/ACOS-Release-Notes-v1.0.3.pdf](../product/ACOS-Release-Notes-v1.0.3.pdf) | What's fixed in 1.0.3, what was added in 1.0.2 and 1.0.1, everything in the release, and the known limitations (not defects) |
| 3 | [../requirements/ACOS-BRD.pdf](../requirements/ACOS-BRD.pdf) | Business Requirements Document v1.4: what ACOS must do. Test cases point to its IDs (FR-xx, NFR-xx) |
| 4 | [../requirements/ACOS-Use-Cases.pdf](../requirements/ACOS-Use-Cases.pdf) | Use Case Document v1.4: how each task should flow, step by step. Test cases point to its IDs (UC-xx) |
| 5 | [test-data/ACOS-QA-start-backup.json](test-data/ACOS-QA-start-backup.json) | Restore before every test cycle: 8 teams with 13-player squads, the 15 fixtures, no scores |
| 6 | [ACOS-QA-Test-Cases.xlsx](ACOS-QA-Test-Cases.xlsx) | The test cases, three ball-by-ball match scripts with expected results, traceability, known limitations, defect log and summary |
| 7 | [test-data/ACOS-QA-groups-done-backup.json](test-data/ACOS-QA-groups-done-backup.json) | Only for the knockout test (TC-42): every group match already decided |
| 8 | [ACOS-QA-Answers.md](ACOS-QA-Answers.md) | Answers to QA's questions from the first review, and where each one is now written down |

The BRD and Use Case Document also describe the ACOS 1.1 AI add-ons. They are marked **Planned** and aren't built: don't test them.

Every expected score, result and points-table row in the match scripts was produced by ACOS itself, so a difference is a real finding.

The password tests (TC-60 to TC-66, TC-70 and TC-71) change the test accounts' passwords, and the team manager tests (TC-74 to TC-86) change team squads. Run them at the end of a cycle; the test plan says how to put a role back.
