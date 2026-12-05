// Builds n8n/groww_review_pulse.workflow.json with engine/engine.js inlined in its Code nodes,
// so n8n, the web app and the CLI all produce the same pulse. Called by scripts/build.js.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const CSV_URL = 'https://raw.githubusercontent.com/connectwithtanudewani-lang/groww-review-pulse/main/data/groww_reviews.csv';
const id = (s) => { const h = crypto.createHash('sha1').update('grp/' + s).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };

module.exports = function build(engineSrc) {
  const nodes = [];
  const add = (name, type, typeVersion, position, parameters, extra = {}) => { nodes.push({ parameters, id: id(name), name, type, typeVersion, position, ...extra }); };
  const note = (name, position, width, height, content, color) => add(name, 'n8n-nodes-base.stickyNote', 1, position, { content, width, height, ...(color ? { color } : {}) });

  const analyse = `${engineSrc}
// ---- n8n: run Steps 1-3 on the CSV fetched by the previous node
const cfg = $('Config').first().json;
const csv = $input.first().json.data;
const r = ReviewPulse.run(csv, { weeks: Number(cfg.weeks || 12), to: cfg.emailTo });
const ins = r.insights;
return [{ json: {
  n_reviews: ins.n, window: ins.window, avg_rating: ins.avgRating,
  themes: ins.themes, top_themes: ins.topThemes, quotes: ins.quotes, fee_signals: ins.fees, fee: ins.fee,
  pulse_draft: r.pulse.markdown, pulse_words: r.pulse.words, explainer: r.explainer,
  llm_prompt: 'You edit an internal weekly product note. Rewrite the NOTE to be sharper and easier to scan. Rules: keep the exact markdown headings and their order; keep every line starting with ">" EXACTLY as it is (real user quotes); do not add, change or compute any number, date or rating; no links; no investment advice; at most 230 words. Return only the rewritten note.\\n\\nNOTE:\\n' + r.pulse.markdown
} }];`;

  const guard = `${engineSrc}
// ---- n8n: keep the LLM rewrite only if it passes every check; then package the two actions
const d = $('Review intelligence + pulse + explainer').first().json;
const cfg = $('Config').first().json;
const llm = $input.first().json;
let cand = String(llm.text ?? llm.response ?? llm.output ?? '').replace(/^\`\`\`\\w*\\n|\\n\`\`\`$/g, '').trim();
const nums = (t) => new Set((t.match(/\\d[\\d,]*(?:\\.\\d+)?/g) || []).map((x) => x.replace(/,/g, '')));
const why = [];
if (!cand) why.push(llm.error ? 'LLM not connected or failed' : 'no LLM output');
else {
  if (ReviewPulse.wordCount(cand) > 250) why.push('over 250 words');
  if (/https?:/i.test(cand)) why.push('added a link');
  if (!['## Top themes', '## What users say', '## Key observation', '## Action ideas'].every((h) => cand.includes(h))) why.push('dropped a section');
  if (!d.quotes.every((q) => cand.includes(q.text.split(' ').slice(0, 8).join(' ')))) why.push('changed a quote');
  const extra = [...nums(cand)].filter((x) => !nums(d.pulse_draft).has(x));
  if (extra.length) why.push('new numbers: ' + extra.join(', '));
}
const pulse = { markdown: why.length ? d.pulse_draft : cand, words: ReviewPulse.wordCount(why.length ? d.pulse_draft : cand) };
const ins = { n: d.n_reviews, window: d.window, topThemes: d.top_themes, fee: d.fee };
const [notes, mail] = ReviewPulse.buildActions(ins, pulse, d.explainer, { to: cfg.emailTo, runDate: $now.toISODate() });
const e = notes.args;
const doc_text = ['', '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'ENTRY — ' + e.date + '   (appended by n8n after approval)', '',
  'date: ' + e.date, '', 'top_themes:', ...e.top_themes.map((t) => '• ' + t), '',
  'identified_fee_issue: ' + e.identified_fee_issue, '', 'explanation_bullets:', ...e.explanation_bullets.map((b) => '• ' + b), '',
  'source_links:', ...e.source_links.map((u) => '• ' + u), '', 'weekly_pulse:', ReviewPulse.plain(e.weekly_pulse), ''].join('\\n');
const approval = 'Two actions are waiting for your approval. Nothing has been written yet.\\n\\n' +
  '1) notes_append_entry → append to ' + cfg.notesDocUrl + '\\n   Entry ' + e.date + ': top themes, weekly pulse, fee issue, ' + e.explanation_bullets.length + ' bullets, ' + e.source_links.length + ' links.\\n\\n' +
  '2) gmail_create_draft → draft to ' + mail.args.to + ' (never sent)\\n   Subject: ' + mail.args.subject + '\\n\\n' +
  'Pulse written by: ' + (why.length ? 'rules (' + why.join('; ') + ')' : 'LLM, passed all checks') + ' · ' + pulse.words + '/250 words\\n' +
  'Fee issue found in reviews: ' + e.identified_fee_issue + '\\n\\n════ PREVIEW ════\\n\\n' + mail.args.body;
return [{ json: { notes_entry: e, email: mail.args, doc_text, approval_message: approval, pulse_mode: why.length ? 'rules' : 'llm', llm_rejected_because: why } }];`;

  note('About', [-680, -300], 540, 420,
    '## Groww Review Pulse · Milestone 5\nGroww Play Store reviews → **weekly product pulse** + **fee explainer** → **you approve** → append to a Google Doc + create a Gmail draft.\n\n' +
    '**Set up (5 min)**\n1. **Config**: paste your Google Doc URL and emails.\n2. Connect credentials: **Ask for approval** + **Create Gmail draft** (Gmail OAuth2), **Append to notes doc** (Google Docs OAuth2), optional **Groq Chat Model**.\n3. **Execute workflow** → approve from your inbox.\n\n' +
    'No Groq key? Deactivate **Polish pulse (LLM)**; the rules-based pulse is used.\n\nSame engine as the web app: github.com/connectwithtanudewani-lang/groww-review-pulse', '7');
  note('Steps 1-3', [120, -120], 560, 220, '### Steps 1–3 · insights → pulse → explainer\nReviews CSV (last 12 weeks, refreshed weekly) → max 5 themes, top 3, 3 verbatim quotes, the most-misread fee → ≤250-word pulse → ≤6-bullet explainer with 2 official Groww links and *Last checked*.');
  note('Guardrail', [720, -120], 520, 220, '### Optional AI polish + guardrail\nThe LLM may rewrite the pulse. Its text is kept only if headings and quotes survive, no number is added, no links, ≤250 words. Fee facts never pass through the LLM.');
  note('Gate', [1300, -120], 760, 220, '### Approval gate → MCP actions\n**Ask for approval** emails both planned actions with a full preview and **pauses the run**. Only **Approve & run** reaches the Google Doc and Gmail nodes. **Reject** writes nothing.', '4');

  add('Run now', 'n8n-nodes-base.manualTrigger', 1, [-600, 220], {});
  add('Every Monday 9 AM', 'n8n-nodes-base.scheduleTrigger', 1.2, [-600, 420], { rule: { interval: [{ field: 'weeks', triggerAtDay: [1], triggerAtHour: 9 }] } });
  const a = (name, value, type = 'string') => ({ id: id('cfg-' + name), name, value, type });
  add('Config', 'n8n-nodes-base.set', 3.4, [-360, 320], { assignments: { assignments: [
    a('csvUrl', CSV_URL), a('weeks', 12, 'number'),
    a('notesDocUrl', 'https://docs.google.com/document/d/PASTE_YOUR_DOC_ID/edit'),
    a('approverEmail', 'you@example.com'), a('emailTo', 'product-team@example.com')] }, options: {} });
  add('Fetch reviews CSV', 'n8n-nodes-base.httpRequest', 4.2, [-120, 320], { url: '={{ $json.csvUrl }}',
    options: { response: { response: { responseFormat: 'text', outputPropertyName: 'data' } } } });
  add('Review intelligence + pulse + explainer', 'n8n-nodes-base.code', 2, [160, 320], { jsCode: analyse });
  add('Polish pulse (LLM)', '@n8n/n8n-nodes-langchain.chainLlm', 1.7, [500, 320], { promptType: 'define', text: '={{ $json.llm_prompt }}' }, { onError: 'continueRegularOutput' });
  add('Groq Chat Model', '@n8n/n8n-nodes-langchain.lmChatGroq', 1, [520, 540], { model: 'llama-3.3-70b-versatile', options: { temperature: 0.2 } });
  add('Guardrail + package actions', 'n8n-nodes-base.code', 2, [860, 320], { jsCode: guard });
  add('Ask for approval', 'n8n-nodes-base.gmail', 2.1, [1160, 320], {
    operation: 'sendAndWait', sendTo: "={{ $('Config').first().json.approverEmail }}",
    subject: '=Approve: Groww weekly pulse + fee explainer ({{ $now.toISODate() }})', message: '={{ $json.approval_message }}',
    approvalOptions: { values: { approvalType: 'double', approveLabel: 'Approve & run', disapproveLabel: 'Reject' } },
    options: { limitWaitTime: { values: { limitType: 'afterTimeInterval', resumeAmount: 3, resumeUnit: 'days' } } } }, { webhookId: id('ask-webhook') });
  add('Approved?', 'n8n-nodes-base.if', 2.2, [1400, 320], { conditions: {
    options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
    conditions: [{ id: id('cond'), leftValue: '={{ $json.data.approved }}', rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
    combinator: 'and' }, options: {} });
  add('MCP · Append to notes doc', 'n8n-nodes-base.googleDocs', 2, [1660, 200], { operation: 'update',
    documentURL: "={{ $('Config').first().json.notesDocUrl }}",
    actionsUi: { actionFields: [{ action: 'insert', text: "={{ $('Guardrail + package actions').first().json.doc_text }}" }] } });
  add('MCP · Create Gmail draft', 'n8n-nodes-base.gmail', 2.1, [1900, 200], { resource: 'draft',
    subject: "={{ $('Guardrail + package actions').first().json.email.subject }}", emailType: 'text',
    message: "={{ $('Guardrail + package actions').first().json.email.body }}",
    options: { sendTo: "={{ $('Guardrail + package actions').first().json.email.to }}" } });
  add('Done', 'n8n-nodes-base.set', 3.4, [2140, 200], { assignments: { assignments: [
    { id: id('d1'), name: 'status', value: 'approved: entry appended to Google Doc, Gmail draft created (not sent)', type: 'string' },
    { id: id('d2'), name: 'gmail_draft_id', value: '={{ $json.id }}', type: 'string' },
    { id: id('d3'), name: 'pulse_written_by', value: "={{ $('Guardrail + package actions').first().json.pulse_mode }}", type: 'string' }] }, options: {} });
  add('Rejected: nothing written', 'n8n-nodes-base.noOp', 1, [1660, 440], {});

  const conns = {};
  const link = (from, to, kind = 'main', out = 0) => {
    const c = (conns[from] = conns[from] || {}); const l = (c[kind] = c[kind] || []);
    while (l.length <= out) l.push([]); l[out].push({ node: to, type: kind, index: 0 });
  };
  link('Run now', 'Config'); link('Every Monday 9 AM', 'Config'); link('Config', 'Fetch reviews CSV');
  link('Fetch reviews CSV', 'Review intelligence + pulse + explainer'); link('Review intelligence + pulse + explainer', 'Polish pulse (LLM)');
  link('Groq Chat Model', 'Polish pulse (LLM)', 'ai_languageModel'); link('Polish pulse (LLM)', 'Guardrail + package actions');
  link('Guardrail + package actions', 'Ask for approval'); link('Ask for approval', 'Approved?');
  link('Approved?', 'MCP · Append to notes doc', 'main', 0); link('Approved?', 'Rejected: nothing written', 'main', 1);
  link('MCP · Append to notes doc', 'MCP · Create Gmail draft'); link('MCP · Create Gmail draft', 'Done');

  const wf = { name: 'Groww Review Pulse — weekly pulse + fee explainer (approval-gated)', nodes, connections: conns,
    pinData: {}, settings: { executionOrder: 'v1' }, meta: { templateCredsSetupCompleted: false }, tags: [] };
  fs.mkdirSync(path.join(ROOT, 'n8n'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'n8n', 'groww_review_pulse.workflow.json'), JSON.stringify(wf, null, 2) + '\n');
};
