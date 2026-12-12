# OrangeHRM public demo — quirks (v0.58.0 study, 12 Dec 2026)

- Shared demo churns constantly: persona name, counts, Quick Launch
  (0 items v2/v3, 6 on 12 Dec), My Actions, Buzz posts (9 then 0 same
  day) all swing. Assert shape/state, sample filter values live
  (API api/v2/* with authed context works), never exact counts/names.
- Apply Leave flips between form and "No Leave Types with Leave
  Balance" (async balance check) — assert definitive-state set.
- Claim: landing is viewAssignClaim; direct viewMyClaims /
  viewEmployeeClaims routes return empty bodies. Navigate via landing
  + top menu (My Claims tab -> viewClaim works).
- oxd selects: API-backed options replace a loading placeholder;
  poll until real options appear; close via toggle-click (Escape
  does not close); select node can detach during form re-render.
- Employee-name autocomplete: "Searching...." placeholder ~1.5s;
  free text without picking a suggestion does not register as filter.
- Row delete: click `.oxd-checkbox-input` span (input check() is
  intercepted), then Delete Selected + Yes, Delete.
- Add buttons: accessible name carries the bi-plus glyph; non-exact
  name match required. Candidate email input has no name attribute.
- Validation invariants: Add User empty = 5 Required + "Passwords do
  not match"; Add Employee empty = 2 Required; Add Candidate = 3.
- Vacancy filter works when the vacancy has candidates (Payroll
  Administrator -> 7); empty result for candidate-less vacancies is
  correct behaviour, not a defect.
- Buzz Post button enabled with empty composer: known P3 defect,
  defects/DEFECT-buzz-post-button-enabled-empty-composer.md.
- Credentials: printed in the login-page hint (JS-rendered; plain
  HTTP fetch sees only the SPA shell). Inject at runtime via
  scratch/with-demo-env.mjs; never write the password to a file.
