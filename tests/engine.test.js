// node --test tests/   — the brief's limits, checked in code
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const E = require('../engine/engine.js');

const csvPath = fs.existsSync(path.join(__dirname, '../data/groww_reviews.csv'))
  ? path.join(__dirname, '../data/groww_reviews.csv') : path.join(__dirname, '../data/_dev_sample.csv');
const csv = fs.readFileSync(csvPath, 'utf8');
const r = E.run(csv, { weeks: 12 });
const ins = r.insights;
const raw = E.loadReviews(csv);

test('window is 8–12 weeks and every review lands in at most one theme', () => {
  const days = (new Date(ins.window.end) - new Date(ins.window.start)) / 864e5;
  assert.ok(days <= 84 && days >= 49, `window ${days} days`);
  assert.strictEqual(ins.themes.reduce((a, t) => a + t.count, 0) + ins.untagged, ins.n);
});

test('max 5 themes, top 3 identified', () => {
  assert.ok(ins.themes.length <= 5);
  assert.strictEqual(ins.topThemes.length, 3);
  assert.deepStrictEqual(ins.topThemes.map((t) => t.key), ins.themes.slice(0, 3).map((t) => t.key));
});

test('3 real quotes, verbatim, from 3 different reviews', () => {
  assert.strictEqual(ins.quotes.length, 3);
  assert.strictEqual(new Set(ins.quotes.map((q) => q.id)).size, 3);
  ins.quotes.forEach((q) => {
    const src = raw.find((x) => x.id === q.id);
    assert.ok(src && src.text.includes(q.text), q.text);
  });
});

test('fee issue comes from the reviews, with evidence', () => {
  assert.ok(ins.fee, 'a fee confusion is found');
  assert.ok(ins.fee.confused >= 3);
  assert.ok(ins.fee.quotes.length >= 1);
  ins.fee.quotes.forEach((q) => assert.ok(raw.find((x) => x.id === q.id).text.includes(q.text)));
});

test('pulse: <= 250 words, all four sections, 3 action ideas', () => {
  assert.ok(r.pulse.words <= 250, `${r.pulse.words} words`);
  ['## Top themes', '## What users say', '## Key observation', '## Action ideas'].forEach((h) => assert.ok(r.pulse.markdown.includes(h), h));
  assert.strictEqual((r.pulse.markdown.split('## Action ideas')[1].match(/^\d\. /gm) || []).length, 3);
});

test('explainer: <= 6 bullets, 2 official links, last checked, neutral', () => {
  assert.ok(r.explainer.bullets.length <= 6);
  assert.strictEqual(r.explainer.links.length, 2);
  r.explainer.links.forEach((l) => assert.match(l.url, /^https:\/\/groww\.in\//));
  assert.match(r.explainer.markdown, /Last checked: /);
  assert.doesNotMatch(r.explainer.markdown, /\b(should|recommend|best|better|cheapest)\b/i);
});

test('notes payload has exactly the brief\'s fields; email subject matches', () => {
  assert.deepStrictEqual(Object.keys(r.actions[0].args).sort(),
    ['date', 'explanation_bullets', 'identified_fee_issue', 'source_links', 'top_themes', 'weekly_pulse']);
  assert.match(r.actions[1].args.subject, /^Weekly Product Pulse \+ Customer Clarification — /);
  assert.match(r.actions[1].args.body, /WEEKLY PRODUCT PULSE[\s\S]*SUPPORT SNIPPET/);
});

test('PII is masked and odd CSVs are handled', () => {
  const [x] = E.loadReviews('content,score,at\n"call 9876543210, mail a.b@gmail.com, PAN ABCDE1234F",1,2026-11-20\n');
  assert.doesNotMatch(x.text, /9876543210|gmail|ABCDE1234F/);
  assert.strictEqual(x.rating, 1);
  assert.throws(() => E.loadReviews('id,stars\n1,5\n'), /text column/);
});

test('same CSV, same pulse (deterministic)', () => {
  assert.strictEqual(E.run(csv, { weeks: 12 }).pulse.markdown, r.pulse.markdown);
});
