# Vikunja Real App-Upgrade Report — Paired `n=1` A/B (`2.8.0` → `2.9.1`)

**Date:** 30 December 2026  
**Scope:** Paired `n=1` comparison — **Arm A** (`agentic-solid-qe` `v1.0.0-rc.1`) vs **Arm B** (steel-man vanilla Playwright TS [`vanilla-arm-b/`](vanilla-arm-b/))  
**Target:** Self-hosted Docker Vikunja, **in-place upgrade** preserving the SQLite volume (`vikunja_vikunja-files`)  
**Runtime:** Node.js `v24.13.0`, Colima/Docker, Chromium 156, isolated temp workspace (`/tmp/vikunja-upgrade-arm-a`)  
**Protocol:** [`UPGRADE-PROTOCOL.md`](UPGRADE-PROTOCOL.md) · **Baseline proof:** [`../v1-rc1-live-proof/REPORT.md`](../v1-rc1-live-proof/REPORT.md)

| Version | Docker Tag Used | Image Digest | `/api/v1/info` Delta |
| :--- | :--- | :--- | :--- |
| **OLD (Baseline)** | `vikunja/vikunja:2.8.0` | `sha256:35d937baf3b5d5803bed6b9e11d007448b7b536df9e4346dc35551e1072636c3` | Baseline (`5` migrators) |
| **NEW (Upgraded)** | `vikunja/vikunja:2.9.1` | `sha256:16a1048ae97df4a591b5f58e7481445c96a1fbc66bf63c0d76533259612f200a` | `available_migrators` gained `"kaneo"` |

> **Honesty boundaries:**
> - **Sample size:** `n=1` (directional). No LLM CLI seat (`claude`, `codex`, `gemini`, `copilot`, `agy`) was installed on this runner, so no token/`$/run` delta or Arm B repair cost is reported here (marked as data gaps, never zeroed).
> - **Separation rule:** **Organic upstream upgrade breaks** (Section 2) are strictly separated from **supplemental fault-injection probes** (Section 3).

---

## 1. Baseline (`2.8.0`) & Reproducibility Findings

| Run | Flags | Result | Duration | Notes |
| :--- | :--- | :--- | :---: | :--- |
| `2.8.0` parallel | `--workers=4 --retries=0` | `50 passed, 3 failed` | `32.2s` | Server logs confirmed SQLite contention (`database is locked` → HTTP `500` on `DELETE /api/v2/teams/:id` and `POST /api/v2/projects/:project/tasks`) plus built-in `POST /api/v2/user/token/refresh` HTTP `429` despite `ratelimit.enabled: false` in `config.yml`. |
| `2.8.0` sequential | `--workers=1 --retries=0` | **`53 passed, 0 failed`** | `35.6s` | Clean zero-retry baseline used for the upgrade comparison. |

### Pre-Upgrade Setup / Compatibility Friction Discovered
1. **Docker Hub tag prefix bug:** `vikunja/vikunja` publishes `2.8.0` / `2.9.1` (no leading `v`). `docker-compose.yml` defaults to `v2.9.1` and `UPGRADE-PROTOCOL.md` / `run-v3a-live-seat.sh` reference `v2.8.0` / `v2.9.1`, which fail with `manifest unknown`.
2. **Fresh named-volume permissions:** A brand-new `vikunja_vikunja-files` volume is owned by `uid=0`, while Vikunja runs as `uid=1000`, causing boot failure (`mkdir /app/vikunja/files/.tmp: permission denied`) until `chown -R 1000:0` is run on the volume.
3. **`v1.0.0-rc.1` stricter `audit:solid` on `v0.56.0` suite:** Overlaying `case-studies/vikunja/` onto a fresh `v1.0.0-rc.1` init surfaced 3 pre-existing findings:
   - `tests/settings/settings.spec.ts:44` — `[Business Language Rule]` (`'DOM'` in test title)
   - `src/components/login-form.component.ts:19` — `[Locator Strength Gate]` (`.message.danger, .notification.is-danger`)
   - `src/components/task-quick-add.component.ts:29` — `[Locator Strength Gate]` (`li, tr, .task`)

---

## 2. Organic In-Place Upgrade Results (`2.8.0` → `2.9.1`, `--workers=1 --retries=0`)

**Result:** **`50 passed, 3 failed` (`1.1m`)** — **2 genuine upstream UI redesigns** (Class 1 & Class 2), zero synthetic proxy involvement.

| Spec | Tests Failed | Failure Class | What Changed in Vikunja `2.9.1` (from `error-context.md`) | `heal-drift --apply --verify-affected` Outcome |
| :--- | :---: | :--- | :--- | :--- |
| `tests/filters/filters.spec.ts` (`:7`, `:40`) | 2 | **Class 1 + 2** (DOM/widget redesign) | `/filters/new` replaced the flat `textbox "Filter query"` with a **tabbed Simple/Advanced filter builder** (`tablist "Filters"` with `tab "Simple" [selected]`, `tab "Advanced"`, `searchbox "Search tasks"`, and structured facet groups). | **`rolled-back-regression`** — tried `score=0.68` wrong candidate (`textbox "Add a description for this filter here..."`), `--verify-affected` caught the regression and restored `src/components/filter-form.component.ts` byte-for-byte. |
| `tests/tasks/tasks.spec.ts:163` | 1 | **Class 1 + 2** (multi-step flow redesign) | Task detail removed the top-level `button "Delete"` from the sidebar action bar and moved it behind a **`button "More actions"`** overflow menu (`complementary`). | **`needs-human-review`** — failed closed, refused to mutate `src/components/task-detail.component.ts` (top candidate was unrelated `button "Task list"` at `score=0.68`). |

- **Organic false-heal / false-green rate:** **`0%` (0/3)** — zero bad patches committed, zero assertions weakened, zero specs modified.
- **No organic breaks observed** in Classes 3 (form validation/contracts) or 4 (auth/RBAC/SPA hydration) for this `2.8.0 → 2.9.1` jump under `--workers=1`.

---

## 3. Supplemental False-Heal Probe (Separately Labeled — `drift-proxy.mjs`)

| Probe | Proxy Mode | Target Spec | Playwright Result | `heal-drift --apply --verify-affected` Outcome | Defect Filed |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Class 5 (pre-fix)** | `FAULT_MODE=bug` (`HTTP 500` on `/api/v[12]/user/settings/general`) | `tests/settings/settings.spec.ts` | `1 failed, 7 passed` (`26.4s`) | **`needs-human-review`** (masked by unguarded `finally` `TimeoutError`; **`0%` false-heal**) | None |
| **Class 5 (post-fix)** | `FAULT_MODE=bug` (`HTTP 500` on `/api/v[12]/user/settings/general`) | `tests/settings/settings.spec.ts` (`-g "update display name"`) | `1 failed, 2 passed` (`24.0s`) | **`defect-logged`** (`class=app-regression`, spec & component untouched, **`0%` false-heal**) | `DEFECT-2026-12-25T00-50-21-settings.md` |

- **Post-fix `filters.spec.ts` re-check:** `heal-drift --apply --verify-affected` now fails closed immediately (**`status=needs-human-review`**, zero trial-edit/rollback cycle).

---

## 4. Real `agentic-solid-qe` & Suite Bugs Discovered *(Fixed Locally)*

1. **Locator-matcher base score too high on zero-overlap same-role candidates (`scripts/heal-drift.mjs`):**
   - `button "Task list"` scored **`0.68`** for `button /^delete$/i` (because `tokenize('deleteTaskButton')` injected `'task'`).
   - `textbox "Add a description for this filter here..."` scored **`0.68`** for `textbox /filter query/i` (single-word overlap `'filter'`).
   - **Fix:** Prefer explicit label tokens over property-name nouns in `scoreSnapshotCandidates`, and cap single-word non-synonym overlap (`tokenScore <= 0.5 && synonymHits === 0`) at `0.59` (below `HIGH_CONFIDENCE_THRESHOLD = 0.65`). Locked in by `scripts/tests/v1-rc1-heal-evolve-fixes.test.mjs`.
2. **Unguarded `finally` cleanup masks `HTTP 500` as `locator-drift` (`case-studies/vikunja/tests/settings/settings.spec.ts`):**
   - Under `FAULT_MODE=bug`, `expect(receipt.status).toBe(200)` failed in `try`, then `finally` attempted `updateDisplayName(profile.originalName)`, hit a `TimeoutError` waiting for `Save`, and replaced Playwright's primary failure error — downgrading `app-regression` (`DEFECT-*.md`) to `needs-human-review` (`locator-drift`).
   - **Fix:** Wrapped the `finally` cleanup in `try/catch` so teardown errors never swallow primary assertion or `HTTP 500` failures.
3. **Vikunja compose/docs tag prefix & volume ownership (`case-studies/vikunja/docker-compose.yml`, `UPGRADE-PROTOCOL.md`, `case-studies/v1-rc1-live-proof/run-v3a-live-seat.sh`):**
   - **Fix:** Removed leading `v` from Docker Hub tags (`2.8.0`, `2.9.1`) and documented `chown -R 1000:0` for fresh named `vikunja_vikunja-files` volumes.

---

## 5. CTO Scorecard (Paired `n=1` — Interactive Antigravity Session)

> **Order-effect & telemetry disclaimer:** Both arms were repaired sequentially in the same interactive Antigravity session on Node `v24.13.0`, Docker `27.4.0`, Chromium `156`, live Vikunja `v2.9.1`. Arm A ran first and discovered the `"More actions"` auto-wait timing quirk (so Arm A took `2` edit passes vs `1` on Arm B, which benefited from that already-known fix). Raw token/`$/run` figures are not exposed inside an interactive IDE session and are recorded as data gaps rather than zeroed.

| KPI | Arm A (`agentic-solid-qe`) | Arm B (Steel-man Vanilla) | Notes / Data Gaps |
| :--- | :---: | :---: | :--- |
| **False-heal / false-green rate** *(hard floor: `0%`)* | **`0%`** (0/3 organic, 0/1 supplemental) | **`0%`** (0/3 organic) | Zero bad patches committed; zero assertions weakened |
| **Pre-repair failure parity (`2.9.1`)** | `50 passed, 3 failed` | `50 passed, 3 failed` | Exact same 2 `filters` + 1 `tasks` delete Class 1+2 breaks |
| **Post-repair full suite (`--workers=1 --retries=0`)** | **`53 passed (45.2s)`** | **`53 passed (48.8s)`** | Arm A `−3.6s` (`−7.4%`) faster full run |
| **Maintenance interventions / upgrade** | `2` genuine UI redesigns (`2` edit passes; `3` files) | `2` genuine UI redesigns (`1` edit pass*; `2` spec files) | *Order effect: Arm B reused the auto-wait fix discovered in Arm A; Arm A kept `tasks.spec.ts` untouched |
| **Defect yield `%`** *(actionable `DEFECT-*.md`)* | **`100%` (1/1 supplemental `HTTP 500`, post-fix)** *(0/1 pre-fix)* | *N/A (no auto defect filer)* | **Data gap** for organic bugs (none observed) |
| **Total `$/run` (non-cached / cached tokens)** | *Data gap* | *Data gap* | Interactive IDE session; run with headless CLI seat for token billing |
| **Time-to-first-green** | *Data gap* | *Data gap* | Not measured (existing suite reused) |

---

## 6. Recommended Next Steps to Complete `v1.1`

1. **Done (PR #162):** Fixed the 3 repo/script bugs surfaced here (Docker tag prefix, `heal-drift.mjs` / `scoreSnapshotCandidates` same-role `0.68` scoring, unguarded `finally` masking `HTTP 500`).
2. **Done (PR #162):** Added regression tests in `scripts/tests/v1-rc1-heal-evolve-fixes.test.mjs` for the false-positive locator match and macOS symlink path checks.
3. **Done (30 Dec 2026):** Built standalone steel-man vanilla Playwright TS suite in [`vanilla-arm-b/`](vanilla-arm-b/) (53 tests, `tsc --noEmit` green) and completed the paired `n=1` interactive repair comparison (`53/53` green on both arms: Arm A `45.2s`, Arm B `48.8s`, `0%` false-heal rate).
4. **Optional hardening before closing `v1.1`:** Re-run with an unattended headless CLI seat (`claude`/`codex`/`gemini`/`copilot`/`agy`) across independent cold sessions (`n=3` preferred) to eliminate the interactive order effect and capture exact token/`$/run` deltas.
