/**
 * CSS stylesheet for the 3-tab Release-Readiness & Triage-First `reports/system-map.html`
 * (`scripts/lib/system-map-styles.mjs`).
 */
export const SYSTEM_MAP_CSS = `
  :root {
    --bg: #f8fafc; --surface: #ffffff; --surface-soft: #f1f5f9;
    --border: #e2e8f0; --border-strong: #cbd5e1;
    --text: #0f172a; --muted: #64748b;
    --accent: #0284c7; --accent-soft: #e0f2fe;
    --green: #15803d; --green-soft: #dcfce7;
    --amber: #b45309; --amber-soft: #fef3c7;
    --red: #b91c1c; --red-soft: #fee2e2;
    --purple: #6d28d9; --purple-soft: #ede9fe;
    --shadow: 0 1px 3px rgba(15,23,42,0.06), 0 1px 2px rgba(15,23,42,0.04);
    --radius: 12px;
  }
  [data-theme="dark"] {
    --bg: #0b1120; --surface: #111827; --surface-soft: #1e293b;
    --border: #1f2937; --border-strong: #334155;
    --text: #f1f5f9; --muted: #94a3b8;
    --accent: #38bdf8; --accent-soft: rgba(56,189,248,0.14);
    --green: #4ade80; --green-soft: rgba(74,222,128,0.14);
    --amber: #fbbf24; --amber-soft: rgba(251,191,36,0.14);
    --red: #f87171; --red-soft: rgba(248,113,113,0.14);
    --purple: #c084fc; --purple-soft: rgba(192,132,252,0.14);
    --shadow: 0 1px 3px rgba(0,0,0,0.4);
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif; background: var(--bg); color: var(--text); line-height: 1.5; }
  header { position: sticky; top: 0; z-index: 20; background: var(--surface); border-bottom: 1px solid var(--border); padding: 12px 24px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; }
  h1 { margin: 0; font-size: 17px; font-weight: 700; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .subtitle { font-size: 12.5px; color: var(--muted); margin-top: 2px; }
  .header-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .top-nav { display: inline-flex; background: var(--surface-soft); border: 1px solid var(--border); border-radius: 10px; padding: 3px; gap: 2px; }
  .top-tab { border: none; background: transparent; color: var(--muted); padding: 6px 14px; border-radius: 7px; font-size: 12.5px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
  .top-tab.active { background: var(--surface); color: var(--text); box-shadow: var(--shadow); }
  .icon-btn { background: var(--surface); border: 1px solid var(--border); color: var(--text); padding: 6px 11px; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer; }
  .icon-btn:hover { border-color: var(--accent); color: var(--accent); }
  main { padding: 20px 24px 56px; max-width: 1360px; margin: 0 auto; }
  .panel { display: none; }
  .panel.active { display: block; }
  .verdict { border-radius: var(--radius); padding: 13px 18px; margin-bottom: 16px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; border: 1px solid var(--border); }
  .verdict.ready { background: var(--green-soft); border-color: rgba(21,128,61,0.3); }
  .verdict.review { background: var(--amber-soft); border-color: rgba(180,83,9,0.3); }
  .verdict.blocked { background: var(--red-soft); border-color: rgba(185,28,28,0.35); }
  .kpis { display: grid; grid-template-columns: repeat(4, minmax(170px, 1fr)); gap: 12px; margin-bottom: 18px; }
  @media (max-width: 900px) { .kpis { grid-template-columns: repeat(2, 1fr); } }
  @media (max-width: 520px) { .kpis { grid-template-columns: 1fr; } }
  .kpi { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 14px 16px; box-shadow: var(--shadow); display: flex; flex-direction: column; justify-content: space-between; }
  .kpi.clickable { cursor: pointer; transition: border-color 0.15s, transform 0.12s; }
  .kpi.clickable:hover { border-color: var(--accent); transform: translateY(-1px); }
  .kpi .val-row { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
  .kpi .val { font-size: 26px; font-weight: 700; letter-spacing: -0.02em; }
  .kpi .lbl { font-size: 12.5px; font-weight: 600; margin-top: 2px; }
  .kpi .sub { font-size: 11.5px; color: var(--muted); margin-top: 4px; }
  .pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 600; background: var(--accent-soft); color: var(--accent); white-space: nowrap; }
  .pill.green { background: var(--green-soft); color: var(--green); }
  .pill.amber { background: var(--amber-soft); color: var(--amber); }
  .pill.red { background: var(--red-soft); color: var(--red); }
  .pill.purple { background: var(--purple-soft); color: var(--purple); }
  .pill.neutral { background: var(--surface-soft); color: var(--muted); }
  .toolbar { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; margin-bottom: 12px; }
  .search-input { flex: 1; min-width: 220px; max-width: 380px; background: var(--surface); border: 1px solid var(--border); color: var(--text); padding: 7px 12px; border-radius: 9px; font-size: 13px; }
  .search-input:focus { outline: none; border-color: var(--accent); }
  .filter-group { display: flex; gap: 6px; flex-wrap: wrap; }
  .filter-chip { background: var(--surface); border: 1px solid var(--border); color: var(--muted); padding: 5px 11px; border-radius: 999px; font-size: 12px; font-weight: 600; cursor: pointer; }
  .filter-chip.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); }
  .card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 16px; margin-bottom: 14px; box-shadow: var(--shadow); }
  .matrix-wrap { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: var(--shadow); overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--border); vertical-align: middle; }
  th { color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; background: var(--surface-soft); }
  .matrix-row { cursor: pointer; transition: background 0.12s; }
  .matrix-row:hover { background: var(--surface-soft); }
  .num-cell { text-align: center; font-variant-numeric: tabular-nums; font-weight: 600; }
  .num-zero { color: var(--muted); font-weight: 400; }
  .drawer-backdrop { position: fixed; inset: 0; background: rgba(15,23,42,0.45); z-index: 40; display: none; }
  .drawer-backdrop.open { display: block; }
  .drawer { position: fixed; top: 0; right: 0; width: min(640px, 94vw); height: 100vh; background: var(--surface); border-left: 1px solid var(--border); z-index: 50; transform: translateX(100%); transition: transform 0.2s ease; display: flex; flex-direction: column; box-shadow: -8px 0 28px rgba(15,23,42,0.18); }
  .drawer.open { transform: translateX(0); }
  .drawer-hdr { padding: 16px 20px; border-bottom: 1px solid var(--border); display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
  .drawer-body { padding: 16px 20px 32px; overflow-y: auto; flex: 1; }
  .layer-group { margin-bottom: 16px; }
  .layer-hdr { font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); font-weight: 700; margin: 0 0 8px; display: flex; justify-content: space-between; align-items: center; }
  .scenario-item { background: var(--surface-soft); border: 1px solid var(--border); border-radius: 9px; margin-bottom: 7px; overflow: hidden; }
  .scenario-row { padding: 9px 12px; display: flex; justify-content: space-between; align-items: center; gap: 10px; cursor: pointer; font-size: 13px; }
  .scenario-title { display: flex; align-items: center; gap: 8px; font-weight: 500; }
  .status-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
  .status-dot.passed { background: var(--green); }
  .status-dot.failed { background: var(--red); }
  .status-dot.automated { background: var(--accent); }
  .status-dot.explored { background: var(--amber); }
  .journey-steps { display: none; border-top: 1px dashed var(--border-strong); padding: 9px 14px 11px 28px; background: var(--surface); font-size: 12px; }
  .scenario-item.open .journey-steps { display: block; }
  .journey-steps ol { margin: 4px 0 0; padding-left: 18px; }
  .journey-steps li { padding: 2px 0; }
  .triage-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 14px; }
  @media (max-width: 900px) { .triage-grid { grid-template-columns: 1fr; } }
  .tabs { display: flex; gap: 6px; margin-bottom: 14px; flex-wrap: wrap; }
  .tab-btn { background: var(--surface); border: 1px solid var(--border); color: var(--muted); padding: 6px 13px; border-radius: 999px; cursor: pointer; font-size: 12.5px; font-weight: 600; }
  .tab-btn.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); }
  .view { display: none; }
  .view.active { display: block; }
  .flow-grid { display: grid; grid-template-columns: 280px 1fr; gap: 14px; }
  @media (max-width: 900px) { .flow-grid { grid-template-columns: 1fr; } }
  .flow-item { padding: 10px 12px; border: 1px solid var(--border); border-radius: 9px; margin-bottom: 8px; cursor: pointer; background: var(--surface); }
  .flow-item.active { border-color: var(--accent); background: var(--accent-soft); }
  .seq-step { border: 1px solid var(--border); border-radius: 10px; padding: 12px; margin-bottom: 10px; background: var(--surface-soft); }
  .seq-row { display: grid; grid-template-columns: 1.2fr 1fr 1.3fr 1fr; gap: 10px; align-items: start; margin-top: 8px; }
  @media (max-width: 900px) { .seq-row { grid-template-columns: 1fr; } }
  .lane { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 9px 11px; font-size: 12px; }
  .lane h4 { margin: 0 0 5px; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); }
  .api-badge { display: inline-block; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; padding: 2px 6px; border-radius: 5px; background: var(--purple-soft); color: var(--purple); margin-bottom: 4px; }
  .schema { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: var(--muted); word-break: break-word; }
  .arch-swimlane { border: 1px solid var(--border); border-radius: var(--radius); padding: 14px; margin-bottom: 12px; background: var(--surface); }
  .arch-cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin-top: 10px; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; background: var(--surface-soft); padding: 1px 5px; border-radius: 4px; }
  .live-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--green); display: inline-block; animation: pulse 1.8s infinite; }
  @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
  @media print { header .header-controls, .toolbar { display: none !important; } .drawer, .drawer-backdrop { display: none !important; } }
`;
