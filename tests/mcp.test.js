// The approval gate: reject runs nothing; approve calls both MCP tools over stdio.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const run = (args, input, dir) => execFileSync(process.execPath, [path.join(__dirname, '../scripts/run.js'), ...args],
  { input, env: { ...process.env, PULSE_OUTPUT_DIR: dir }, encoding: 'utf8' });

test('reject: no tool is called, decision is logged', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-'));
  run([], 'n\n', dir);
  assert.ok(!fs.existsSync(path.join(dir, 'notes')) && !fs.existsSync(path.join(dir, 'drafts')));
  assert.match(fs.readFileSync(path.join(dir, 'approvals.jsonl'), 'utf8'), /"decision":"rejected"/);
});

test('approve: notes entry appended and an unsent draft created via MCP', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-'));
  run(['--to', 'pm@example.com'], 'y\n', dir);
  const notes = fs.readFileSync(path.join(dir, 'notes', 'product_pulse_notes.md'), 'utf8');
  assert.match(notes, /## Entry — \d{4}-\d{2}-\d{2}/);
  const [eml] = fs.readdirSync(path.join(dir, 'drafts'));
  const draft = fs.readFileSync(path.join(dir, 'drafts', eml), 'utf8');
  assert.match(draft, /^X-Unsent: 1/);
  assert.match(draft, /To: pm@example\.com/);
  assert.match(fs.readFileSync(path.join(dir, 'approvals.jsonl'), 'utf8'), /"decision":"approved"/);
});
