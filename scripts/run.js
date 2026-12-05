#!/usr/bin/env node
// Approval-gated run from the terminal:
//   node scripts/run.js [--csv data/groww_reviews.csv] [--weeks 12] [--to you@example.com] [--yes]
// 1. runs the engine and prints the insights, pulse and explainer
// 2. shows the two MCP tool calls it wants to make
// 3. asks "Approve? [y/N]" — only "y" connects to the MCP server and calls the tools
// Every decision is appended to outputs/approvals.jsonl.
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const E = require('../engine/engine.js');

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const ROOT = path.join(__dirname, '..');
const csvPath = arg('csv', fs.existsSync(path.join(ROOT, 'data/groww_reviews.csv')) ? path.join(ROOT, 'data/groww_reviews.csv') : path.join(ROOT, 'data/_dev_sample.csv'));
const r = E.run(fs.readFileSync(csvPath, 'utf8'), { weeks: Number(arg('weeks', 12)), to: arg('to', 'product-team@example.com') });
const ins = r.insights;
const OUT = process.env.PULSE_OUTPUT_DIR || path.join(ROOT, 'outputs');

console.log(`\nSTEP 1 · ${ins.n} reviews, ${ins.window.start} → ${ins.window.end}, avg ${E.stars(ins.avgRating)}`);
ins.themes.forEach((t) => console.log(`  ${t.top ? '★' : ' '} ${t.label.padEnd(42)} ${String(t.count).padStart(4)} reviews  ${String(t.critical).padStart(4)} rated 1–3★`));
console.log(`  Fee confusion: ${ins.fee ? `${ins.fee.label} (${ins.fee.confused} reviews)` : 'none'}`);
console.log(`\nSTEP 2 · Weekly pulse (${r.pulse.words}/250 words)\n\n${r.pulse.markdown}`);
console.log(`\nSTEP 3 · Fee explainer\n\n${r.explainer ? r.explainer.markdown : '(none)'}`);
console.log('\nSTEP 4 · Planned MCP tool calls — nothing has run yet');
r.actions.forEach((a) => console.log(`  • ${a.tool}: ${a.why}`));

const log = (rec) => { fs.mkdirSync(OUT, { recursive: true }); fs.appendFileSync(path.join(OUT, 'approvals.jsonl'), JSON.stringify(rec) + '\n'); };

async function callTools() {
  const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
  const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
  const client = new Client({ name: 'review-pulse-cli', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(ROOT, 'mcp/server.js')],
    env: { ...process.env, PULSE_OUTPUT_DIR: OUT }, cwd: ROOT }));
  const out = [];
  for (const a of r.actions) {
    const res = await client.callTool({ name: a.tool, arguments: a.args });
    out.push({ tool: a.tool, isError: !!res.isError, result: res.structuredContent || res.content });
  }
  await client.close();
  return out;
}

(async () => {
  let ok = process.argv.includes('--yes');
  if (!ok) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    ok = await new Promise((res) => rl.question('\nApprove both actions? [y/N] ', (a) => { rl.close(); res(/^y(es)?$/i.test(a.trim())); }));
  }
  const at = new Date().toISOString();
  if (!ok) { log({ at, decision: 'rejected', tools: [] }); console.log('Rejected. No tool was called.'); return; }
  const results = await callTools();
  log({ at, decision: 'approved', tools: results });
  results.forEach((x) => console.log(`  ✓ ${x.tool}: ${JSON.stringify(x.result)}`));
})().catch((e) => { console.error(e); process.exit(1); });
