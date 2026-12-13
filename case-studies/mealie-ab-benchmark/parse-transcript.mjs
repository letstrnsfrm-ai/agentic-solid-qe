#!/usr/bin/env node
/**
 * Antigravity transcript telemetry parser & A/B comparator.
 *
 * Parses one or more Antigravity `transcript.jsonl` files and extracts exact native
 * token telemetry (`input_tokens`, `cache_read_tokens`, `output_tokens`), turns,
 * tool call counts, payload bytes, and wall-clock duration.
 *
 * Usage:
 *   node parse-transcript.mjs --transcript /path/to/transcript.jsonl --out results/arm-a-telemetry.json
 *   node parse-transcript.mjs --compare results/arm-a-telemetry.json results/arm-b-telemetry.json
 */

import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const args = { transcripts: [] };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--transcript' || k === '-t') args.transcripts.push(path.resolve(argv[++i]));
    else if (k === '--out' || k === '-o') args.out = path.resolve(argv[++i]);
    else if (k === '--compare') {
      args.compare = [path.resolve(argv[++i]), path.resolve(argv[++i])];
    } else if (k === '--help' || k === '-h') {
      console.log(
        'Usage:\n  node parse-transcript.mjs --transcript <transcript.jsonl> [--transcript <more.jsonl>] [--out <out.json>]\n  node parse-transcript.mjs --compare <armA.json> <armB.json>'
      );
      process.exit(0);
    }
  }
  return args;
}

function estimateTokens(chars) {
  return Math.ceil(chars / 4);
}

function extractTextLength(val) {
  if (val == null) return 0;
  if (typeof val === 'string') return val.length;
  return JSON.stringify(val).length;
}

function parseTranscriptFiles(files) {
  let plannerTurns = 0;
  let totalToolCalls = 0;
  const toolCallsByName = {};
  const modelsSeen = new Set();

  let promptChars = 0;
  let thinkingChars = 0;
  let toolInputChars = 0;
  let toolOutputChars = 0;

  let nativeInputTokens = 0;
  let nativeCacheReadTokens = 0;
  let nativeOutputTokens = 0;
  let hasNativeUsage = false;

  let firstTs = null;
  let lastTs = null;

  for (const file of files) {
    if (!fs.existsSync(file)) {
      console.error(`[parse-transcript] File not found: ${file}`);
      process.exit(1);
    }
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
    for (const line of lines) {
      let rec;
      try {
        rec = JSON.parse(line);
      } catch {
        continue;
      }

      const tsRaw = rec.created_at || rec.timestamp || rec.createdAt || rec.time || rec.ts;
      if (tsRaw) {
        const ms = typeof tsRaw === 'number' ? tsRaw : Date.parse(tsRaw);
        if (!Number.isNaN(ms)) {
          if (firstTs === null || ms < firstTs) firstTs = ms;
          if (lastTs === null || ms > lastTs) lastTs = ms;
        }
      }

      if (rec.model) modelsSeen.add(rec.model);

      // Antigravity native token fields on PLANNER_RESPONSE records
      const inTok = Number(rec.input_tokens ?? rec.usage?.input_tokens ?? rec.usage?.inputTokens ?? 0);
      const cacheTok = Number(rec.cache_read_tokens ?? rec.usage?.cache_read_tokens ?? 0);
      const outTok = Number(rec.output_tokens ?? rec.usage?.output_tokens ?? rec.usage?.outputTokens ?? 0);
      if (inTok > 0 || cacheTok > 0 || outTok > 0) {
        hasNativeUsage = true;
        nativeInputTokens += inTok;
        nativeCacheReadTokens += cacheTok;
        nativeOutputTokens += outTok;
      }

      const type = String(rec.type || '').toUpperCase();
      if (type === 'PLANNER_RESPONSE') {
        plannerTurns++;
        thinkingChars += extractTextLength(rec.thinking) + extractTextLength(rec.content);
      } else if (type === 'SYSTEM_MESSAGE' || type === 'USER_INPUT') {
        promptChars += extractTextLength(rec.content);
      } else if (type === 'GENERIC') {
        toolOutputChars += extractTextLength(rec.content);
      }

      const toolCalls = Array.isArray(rec.tool_calls)
        ? rec.tool_calls
        : Array.isArray(rec.toolCalls)
          ? rec.toolCalls
          : [];

      for (const tc of toolCalls) {
        const name = tc.name || tc.toolName || tc.tool_name || tc.function?.name || 'unknown';
        totalToolCalls++;
        toolCallsByName[name] = (toolCallsByName[name] || 0) + 1;
        toolInputChars += extractTextLength(tc.args ?? tc.arguments ?? tc.input ?? tc.function?.arguments);
      }
    }
  }

  const totalChars = promptChars + thinkingChars + toolInputChars + toolOutputChars;
  const wallClockSeconds =
    firstTs !== null && lastTs !== null && lastTs >= firstTs
      ? Math.round((lastTs - firstTs) / 1000)
      : null;

  return {
    parsedAt: new Date().toISOString(),
    models: [...modelsSeen],
    sourceFiles: files,
    turns: { planner: plannerTurns },
    toolCalls: { total: totalToolCalls, byName: toolCallsByName },
    chars: {
      prompt: promptChars,
      thinkingAndText: thinkingChars,
      toolInput: toolInputChars,
      toolOutput: toolOutputChars,
      total: totalChars
    },
    estimatedTokens: {
      method: 'chars/4',
      toolOutput: estimateTokens(toolOutputChars),
      total: estimateTokens(totalChars)
    },
    nativeUsage: hasNativeUsage
      ? {
          uncachedInputTokens: nativeInputTokens,
          cacheReadTokens: nativeCacheReadTokens,
          totalInputTokens: nativeInputTokens + nativeCacheReadTokens,
          outputTokens: nativeOutputTokens,
          totalTokens: nativeInputTokens + nativeCacheReadTokens + nativeOutputTokens,
          billableNonCacheTokens: nativeInputTokens + nativeOutputTokens
        }
      : null,
    wallClockSeconds
  };
}

function pctDelta(a, b) {
  if (!b) return 'n/a';
  const pct = ((a - b) / b) * 100;
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(1)}%`;
}

function compareReports(fileA, fileB) {
  const a = JSON.parse(fs.readFileSync(fileA, 'utf8'));
  const b = JSON.parse(fs.readFileSync(fileB, 'utf8'));

  const totA = a.nativeUsage?.totalTokens ?? a.estimatedTokens.total;
  const totB = b.nativeUsage?.totalTokens ?? b.estimatedTokens.total;
  const uncachedA = a.nativeUsage?.billableNonCacheTokens ?? a.estimatedTokens.total;
  const uncachedB = b.nativeUsage?.billableNonCacheTokens ?? b.estimatedTokens.total;
  const outA = a.nativeUsage?.outputTokens ?? 0;
  const outB = b.nativeUsage?.outputTokens ?? 0;

  console.log('| Metric | Arm A (`agentic-solid-qe`) | Arm B (Steel-man Vanilla) | Delta (A vs B) |');
  console.log('| :--- | ---: | ---: | ---: |');
  console.log(`| Total Tokens (incl. cache reads) | ${totA.toLocaleString()} | ${totB.toLocaleString()} | ${pctDelta(totA, totB)} |`);
  console.log(`| Non-Cached Tokens (uncached in + out) | ${uncachedA.toLocaleString()} | ${uncachedB.toLocaleString()} | ${pctDelta(uncachedA, uncachedB)} |`);
  console.log(`| Output Tokens | ${outA.toLocaleString()} | ${outB.toLocaleString()} | ${pctDelta(outA, outB)} |`);
  console.log(`| Tool Output Chars | ${a.chars.toolOutput.toLocaleString()} | ${b.chars.toolOutput.toLocaleString()} | ${pctDelta(a.chars.toolOutput, b.chars.toolOutput)} |`);
  console.log(`| Total Tool Calls | ${a.toolCalls.total} | ${b.toolCalls.total} | ${pctDelta(a.toolCalls.total, b.toolCalls.total)} |`);
  console.log(`| Planner Turns | ${a.turns.planner} | ${b.turns.planner} | ${pctDelta(a.turns.planner, b.turns.planner)} |`);
  if (a.wallClockSeconds !== null && b.wallClockSeconds !== null) {
    console.log(`| Wall-Clock Time (s) | ${a.wallClockSeconds} | ${b.wallClockSeconds} | ${pctDelta(a.wallClockSeconds, b.wallClockSeconds)} |`);
  }
}

const args = parseArgs(process.argv);
if (args.compare) {
  compareReports(args.compare[0], args.compare[1]);
  process.exit(0);
}

if (!args.transcripts.length) {
  console.error('[parse-transcript] Provide --transcript <file.jsonl> or --compare <a.json> <b.json>.');
  process.exit(1);
}

const summary = parseTranscriptFiles(args.transcripts);
if (args.out) {
  fs.mkdirSync(path.dirname(args.out), { recursive: true });
  fs.writeFileSync(args.out, JSON.stringify(summary, null, 2) + '\n', 'utf8');
}
console.log(JSON.stringify(summary, null, 2));
