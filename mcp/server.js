#!/usr/bin/env node
// MCP server: the two internal tools the brief asks for.
//
//   notes_append_entry   append one weekly entry to the product notes doc (append-only)
//   gmail_create_draft   create an email DRAFT; there is deliberately no send tool
//
// Run it:            node mcp/server.js            (stdio transport)
// Use it from:       scripts/run.js (asks for approval first), or any MCP host such as
//                    Claude Desktop, whose own tool-approval prompt is then the gate.
// Where it writes:   outputs/notes/product_pulse_notes.md (+ .jsonl) and outputs/drafts/*.eml
//                    (override with PULSE_OUTPUT_DIR). In the n8n version the same two
//                    actions write to a real Google Doc and a real Gmail draft.
const fs = require('fs');
const path = require('path');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');

const OUT = process.env.PULSE_OUTPUT_DIR || path.join(__dirname, '..', 'outputs');
const server = new McpServer({ name: 'review-pulse-tools', version: '1.0.0' });

server.registerTool('notes_append_entry', {
  title: 'Append to product notes doc',
  description: 'Append one weekly pulse entry to the team product notes doc. Append-only; never edits earlier entries.',
  inputSchema: {
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    top_themes: z.array(z.string()).min(1).max(5),
    weekly_pulse: z.string().min(1),
    identified_fee_issue: z.string().min(1),
    explanation_bullets: z.array(z.string()).max(6),
    source_links: z.array(z.string().url()).max(4),
  },
}, async (entry) => {
  const dir = path.join(OUT, 'notes');
  fs.mkdirSync(dir, { recursive: true });
  const md = path.join(dir, 'product_pulse_notes.md');
  if (!fs.existsSync(md)) fs.writeFileSync(md, '# Groww — Product Pulse Notes\n\nAppend-only. One entry per approved weekly run.\n');
  const at = new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  const block = ['', '---', '', `## Entry — ${entry.date}`, `*Appended ${at} by \`notes_append_entry\` after approval*`, '',
    '**Top themes**', ...entry.top_themes.map((t) => `- ${t}`), '',
    `**Identified fee issue:** ${entry.identified_fee_issue}`, '',
    '**Fee explanation**', ...entry.explanation_bullets.map((b) => `- ${b}`), '',
    '**Source links**', ...entry.source_links.map((u) => `- ${u}`), '',
    '**Weekly pulse**', '', entry.weekly_pulse.replace(/^# /gm, '#### ').replace(/^## /gm, '##### '), ''].join('\n');
  fs.appendFileSync(md, block);
  fs.appendFileSync(path.join(dir, 'product_pulse_notes.jsonl'), JSON.stringify({ ...entry, appended_at: at }) + '\n');
  const result = { status: 'appended', doc: path.relative(process.cwd(), md), heading: `Entry — ${entry.date}` };
  return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
});

server.registerTool('gmail_create_draft', {
  title: 'Create email draft',
  description: 'Create an email draft for the weekly pulse. Saves it as an unsent draft; this server has no way to send.',
  inputSchema: { to: z.string().email(), subject: z.string().min(1), body: z.string().min(1) },
}, async ({ to, subject, body }) => {
  const dir = path.join(OUT, 'drafts');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${new Date().toISOString().slice(0, 10)}-weekly-pulse.eml`);
  const eml = ['X-Unsent: 1', `To: ${to}`, `Subject: ${subject}`, 'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: 8bit', '', body.replace(/\r?\n/g, '\r\n'), ''].join('\r\n');
  fs.writeFileSync(file, eml);
  const result = { status: 'draft_created', sent: false, draft: path.relative(process.cwd(), file), to, subject };
  return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
});

server.connect(new StdioServerTransport());
