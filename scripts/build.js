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
const themed = (name) => {
  const css = fs.readFileSync(p(`web/themes/${name}.css`), 'utf8');
  const font = (css.match(/fonts: (\S+)/) || [])[1];
  return fill(fs.readFileSync(p('web/app.html'), 'utf8')
    .replace('<!--FONTS-->', font ? `<link rel="stylesheet" href="${font}">` : '')
    .replace('/*THEME*/', () => css));
};
// web/theme.txt names the chosen theme; until one is chosen the live page keeps web/legacy.html
const chosen = fs.existsSync(p('web/theme.txt')) ? fs.readFileSync(p('web/theme.txt'), 'utf8').trim() : null;
const html = chosen ? themed(chosen) : fill(fs.readFileSync(p('web/legacy.html'), 'utf8'));
fs.writeFileSync(p('index.html'), html);
if (!chosen) {
  fs.mkdirSync(p('prototypes'), { recursive: true });
  for (const f of fs.readdirSync(p('web/themes'))) fs.writeFileSync(p(`prototypes/${f.replace('.css', '.html')}`), themed(f.replace('.css', '')));
}

// ---------------------------------------------------------------- n8n
if (fs.existsSync(p('scripts/build_n8n.js'))) require('./build_n8n.js')(engineSrc);

console.log(`data: ${path.basename(csvPath)} · ${ins.totalInFile} reviews in file, ${ins.n} in ${ins.weeks}-week window (${ins.window.start} → ${ins.window.end})`);
console.log(`themes: ${ins.themes.map((t) => `${t.rank}.${t.key}(${t.count}/${t.critical})`).join(' ')} · untagged ${ins.untagged}`);
console.log(`fee: ${ins.fee ? ins.fee.key + ' ' + ins.fee.confused + '/' + ins.fee.mentions : 'none'} · pulse ${r.pulse.words} words · index.html ${(html.length / 1024).toFixed(0)} KB`);
