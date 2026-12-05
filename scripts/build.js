// node scripts/build.js
// 1. runs the engine on data/groww_reviews.csv and writes every deliverable to outputs/
// 2. builds index.html (the web app: engine + reviews inlined, one file, GitHub Pages)
// 3. builds the n8n workflow JSON with the same engine inside its Code nodes
const fs = require('fs');
const path = require('path');
const E = require('../engine/engine.js');

const ROOT = path.join(__dirname, '..');
const REPO = 'connectwithtanudewani-lang/groww-review-pulse';
const p = (...a) => path.join(ROOT, ...a);
const csvPath = fs.existsSync(p('data/groww_reviews.csv')) ? p('data/groww_reviews.csv') : p('data/_dev_sample.csv');
const csv = fs.readFileSync(csvPath, 'utf8');

// ---------------------------------------------------------------- outputs
const r = E.run(csv, { weeks: 12 });
const ins = r.insights;
const out = p('outputs');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'weekly_pulse.md'), r.pulse.markdown + '\n');
fs.writeFileSync(path.join(out, 'fee_explainer.md'), (r.explainer ? r.explainer.markdown : 'No fee confusion this window.') + '\n');
const insightsOut = Object.assign({}, ins);
delete insightsOut.reviews;
fs.writeFileSync(path.join(out, 'review_insights.json'), JSON.stringify(insightsOut, null, 2) + '\n');
fs.writeFileSync(path.join(out, 'notes_entry.json'), JSON.stringify(r.actions[0].args, null, 2) + '\n');
const mail = r.actions[1].args;
fs.writeFileSync(path.join(out, 'email_draft.txt'), 'To: ' + mail.to + '\nSubject: ' + mail.subject + '\n\n' + mail.body + '\n');

// ---------------------------------------------------------------- web app
const safe = (s) => s.replace(/<\/(script)/gi, '<\\/$1');
const engineSrc = fs.readFileSync(p('engine/engine.js'), 'utf8');
const dataJson = safe(JSON.stringify({ csv, file: path.basename(csvPath), builtAt: new Date().toISOString().slice(0, 10) }));
const fill = (tpl) => tpl.replace('/*ENGINE*/', () => safe(engineSrc)).replace('/*DATA*/', () => dataJson).replace(/__REPO__/g, REPO);
const coreJs = fs.readFileSync(p('web/core.js'), 'utf8'), coreCss = fs.readFileSync(p('web/core.css'), 'utf8');
const layout = (name) => fill(fs.readFileSync(p(`web/layouts/${name}.html`), 'utf8')
  .replace('/*CORECSS*/', () => coreCss).replace('/*CORE*/', () => safe(coreJs)));
// web/layout.txt names the chosen layout; until one is chosen the live page keeps web/legacy.html
const chosen = fs.existsSync(p('web/layout.txt')) ? fs.readFileSync(p('web/layout.txt'), 'utf8').trim() : null;
const html = chosen ? layout(chosen) : fill(fs.readFileSync(p('web/legacy.html'), 'utf8'));
fs.writeFileSync(p('index.html'), html);
if (!chosen) {
  fs.rmSync(p('prototypes'), { recursive: true, force: true }); fs.mkdirSync(p('prototypes'));
  for (const f of fs.readdirSync(p('web/layouts'))) fs.writeFileSync(p(`prototypes/${f}`), layout(f.replace('.html', '')));
}

// ---------------------------------------------------------------- n8n
if (fs.existsSync(p('scripts/build_n8n.js'))) require('./build_n8n.js')(engineSrc);

console.log(`data: ${path.basename(csvPath)} · ${ins.totalInFile} reviews in file, ${ins.n} in ${ins.weeks}-week window (${ins.window.start} → ${ins.window.end})`);
console.log(`themes: ${ins.themes.map((t) => `${t.rank}.${t.key}(${t.count}/${t.critical})`).join(' ')} · untagged ${ins.untagged}`);
console.log(`fee: ${ins.fee ? ins.fee.key + ' ' + ins.fee.confused + '/' + ins.fee.mentions : 'none'} · pulse ${r.pulse.words} words · index.html ${(html.length / 1024).toFixed(0)} KB`);
