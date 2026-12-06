# DEFECT: Recruitment Vacancy dropdown offers only "No Records Found" while candidates exist

- **Timestamp:** 2026-12-05T10:00:00Z (first observed 28 Nov 2026; re-confirmed 5 Dec 2026)
- **Persona:** Admin (`UserBuilder.adminUser()`)
- **URL:** https://opensource-demo.orangehrmlive.com/web/index.php/recruitment/viewCandidates
- **Severity:** High (P1 — a core filter is unusable whenever it reproduces)

## 1. Summary
The Vacancy filter dropdown on the Candidates page offers only
"No Records Found" as its option, even though the candidate list holds
real candidates whose rows name real vacancies. With no usable option the
filter cannot be used at all. The defect is intermittent: the dropdown
flips between empty and populated as the shared demo dataset is replaced.

## 2. Reproduction Steps
1. Navigate to Recruitment → Candidates as Admin.
2. Open the Vacancy dropdown.
3. Observe the only option is "No Records Found".

## 3. Expected vs. Actual Behaviour
- **Expected:** the dropdown lists the vacancies that exist on the demo
  (e.g. Junior Account Assistant, Payroll Administrator, Sales
  Representative, Senior QA Lead, Senior Support Specialist, Software
  Engineer, test — all seen at probe-3 on 5 Dec).
- **Actual:** intermittently the dropdown offers only "No Records Found",
  while the candidate list itself is populated (60 candidates at probe-3;
  search-by-candidate-name passed in full run 2 while the vacancy filter
  had to skip).

## 4. Evidence & Diagnostics
- v1 case study (28 Nov 2026): reproduced; vacancy filter test skipped.
- 5 Dec follow-up evaluation: reproduced; scaffolded as P1.
- 5 Dec probe-1 (~10:00 GMT): dropdown only "No Records Found".
- 5 Dec probe-3 (~10:15 GMT): 7 real options — did NOT reproduce.
- 5 Dec full runs (10:53–11:26 GMT): vacancy filter test PASSED run 1,
  SKIPPED runs 2 and 3 (no usable options at runtime).
- The covering test uses a runtime guard: it reads the live options and
  skips when none are usable, so the suite stays honest about the state.
- Hypothesis `hyp-recruitment-defect-or-feature-recruitment-vacancy-dropdown-offers-only-n`
  resolved CONFIRM via the Day-2 contradiction loop on 5 Dec 2026.
- The sibling Status dropdown shows the same pattern (only
  "No Records Found" while 60 candidates exist, first row's Status cell
  empty) — recorded as an observation, not a separate defect file, until
  it is probed the same way across runs.
