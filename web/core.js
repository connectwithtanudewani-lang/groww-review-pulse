// Earshot UI core: state, approval gate and HTML renderers shared by every layout.
// A layout marks containers with data-slot="<name>"; EAR.render() fills them.
(function () {
  'use strict';
  var E = ReviewPulse;
  var KEY = 'earshot.v1';
  var S = { weeks: 12, csv: DATASET.csv, csvName: null, source: 'Google Play', result: null, runId: null, decided: {}, to: 'product-team@example.com', who: '' };
  var store = (function () { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch (e) { return null; } })() || { notes: [], drafts: [], log: [] };
  var listeners = [];

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function nf(n) { return Number(n).toLocaleString('en-IN'); }
  function stars(n) { return '<span class="e-stars" aria-label="' + n + ' stars">' + '★'.repeat(n) + '<span>' + '★'.repeat(5 - n) + '</span></span>'; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) {} }
  function md(src) {
    var out = [], list = null;
    function inl(s) { return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|\s)\*(.+?)\*(?=\s|$|[.,])/g, '$1<em>$2</em>').replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>'); }
    function close() { if (list) { out.push('</' + list + '>'); list = null; } }
    src.split('\n').forEach(function (l) {
      var m;
      if ((m = l.match(/^(#{1,3}) (.*)/))) { close(); out.push('<h' + (m[1].length + 2) + '>' + inl(m[2]) + '</h' + (m[1].length + 2) + '>'); }
      else if ((m = l.match(/^\d+\. (.*)/))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push('<li>' + inl(m[1]) + '</li>'); }
      else if ((m = l.match(/^- (.*)/))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push('<li>' + inl(m[1]) + '</li>'); }
      else if ((m = l.match(/^> (.*)/))) { close(); out.push('<blockquote>' + inl(m[1]) + '</blockquote>'); }
      else if (l.trim()) { close(); out.push('<p>' + inl(l) + '</p>'); }
      else close();
    });
    close(); return out.join('');
  }
  function toast(m) {
    var t = document.getElementById('e-toast');
    if (!t) { t = document.createElement('div'); t.id = 'e-toast'; t.className = 'e-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = m; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(function () { t.classList.remove('on'); }, 2400);
  }
  function copy(t) { (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast('Copied'); }, function () { toast('Copy failed'); }); }
  function download(name, text, type) { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' })); a.download = name; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 500); }

  function analyse() {
    S.result = E.run(S.csv, { weeks: S.weeks });
    S.runId = 'run-' + Date.now().toString(36);
    render();
  }
  function R() { return S.result; }
  function I() { return S.result.insights; }
  function decision() { return S.decided[S.runId]; }
  function actions() { return E.buildActions(I(), R().pulse, R().explainer, { to: S.to }); }

  // ------------------------------------------------------------ renderers
  var H = {};
  H.window = function () { return E.fmtRange(I().window.start, I().window.end); };
  H.n = function () { return nf(I().n); };
  H.avg = function () { return I().avgRating.toFixed(1); };
  H.feeN = function () { return I().fee ? I().fee.confused : 0; };
  H.feeLabel = function () { return I().fee ? esc(I().fee.label) : 'None this window'; };
  H.words = function () { return R().pulse.words; };
  H.source = function () { return esc(S.csvName || S.source); };
  H.weeksN = function () { return S.weeks; };
  H.topTheme = function () { return esc(I().topThemes[0].label); };
  H.issueDate = function () { return E.fmtDate(I().window.end); };

  H.weeks = function () {
    return '<div class="e-weeks" role="group" aria-label="Time window">' + [8, 10, 12].map(function (w) {
      return '<button data-e-week="' + w + '" aria-pressed="' + (S.weeks === w) + '">' + w + ' wks</button>';
    }).join('') + '</div>';
  };
  H.upload = function () {
    return '<label class="e-upload"><input type="file" accept=".csv,text/csv" data-e-file hidden>' +
      '<span>' + (S.csvName ? 'Using ' + esc(S.csvName) + ' · replace' : 'Upload your own CSV') + '</span></label>' +
      (S.csvName ? ' <button class="e-link" data-e-reset>Back to Play Store data</button>' : '');
  };
  H.mix = function () {
    var m = I().ratingMix, mx = Math.sqrt(Math.max.apply(null, m));
    return '<div class="e-mix">' + m.map(function (v, i) {
      return '<div class="e-mix-c' + (i < 3 ? ' lo' : '') + '"><i style="height:' + Math.max(6, 100 * Math.sqrt(v) / mx) + '%"></i><span>' + (i + 1) + '★</span><small>' + nf(v) + '</small></div>';
    }).join('') + '</div>';
  };
  H.themes = function () {
    var ins = I(), mx = Math.max.apply(null, ins.themes.map(function (t) { return t.critical; })) || 1;
    return '<ol class="e-themes">' + ins.themes.map(function (t) {
      var ex = ins.reviews.filter(function (x) { return x.theme === t.key; }).slice().sort(function (a, b) { return (b.rating <= 3) - (a.rating <= 3) || b.helpful - a.helpful; }).slice(0, 3);
      return '<li class="e-theme' + (t.top ? ' is-top' : '') + '"><div class="e-theme-h"><span class="e-rank">' + t.rank + '</span><span class="e-tname">' + esc(t.label) + '</span>' +
        (t.top ? '<span class="e-top">Top 3</span>' : '') + '<span class="e-tnum"><b>' + nf(t.critical) + '</b> unhappy · ' + nf(t.count) + ' total</span></div>' +
        '<div class="e-meter"><i style="width:' + Math.max(1.5, 100 * t.critical / mx) + '%"></i></div>' +
        '<p class="e-tshort">' + esc(t.short) + ' · avg ' + t.avgRating.toFixed(1) + '★</p>' +
        '<details class="e-more"><summary>Read 3 reviews</summary>' + ex.map(function (x) {
          return '<p class="e-ex">' + esc(x.text.length > 220 ? x.text.slice(0, 220) + '…' : x.text) + ' <small>' + x.rating + '★ · ' + E.fmtDate(x.date) + '</small></p>';
        }).join('') + '</details></li>';
    }).join('') + '</ol>' + (ins.untagged ? '<p class="e-foot">' + nf(ins.untagged) + ' one-word or non-English reviews (“ok”, “👍”) match no theme. “Unhappy” = rated 1–3★.</p>' : '');
  };
  H.quotes = function () {
    return I().quotes.map(function (q) {
      return '<figure class="e-quote"><blockquote>' + esc(q.text) + '</blockquote><figcaption>' + stars(q.rating) + ' <span>' + esc(q.theme) + ' · ' + E.fmtDate(q.date) + (q.helpful ? ' · ' + q.helpful + ' found helpful' : '') + '</span></figcaption></figure>';
    }).join('');
  };
  H.quote1 = function () { var q = I().quotes[0]; return '<figure class="e-quote"><blockquote>' + esc(q.text) + '</blockquote><figcaption>' + stars(q.rating) + ' <span>' + esc(q.theme) + '</span></figcaption></figure>'; };
  H.fees = function () {
    var ins = I(), f0 = ins.fee;
    var h = '<table class="e-table"><thead><tr><th>Charge</th><th class="r">Mentioned</th><th class="r">Called hidden / unclear</th></tr></thead><tbody>' +
      ins.fees.map(function (f) { var sel = f0 && f.key === f0.key; return '<tr' + (sel ? ' class="is-sel"' : '') + '><td>' + esc(f.label) + (sel ? ' <span class="e-sel">Picked</span>' : '') + '</td><td class="r">' + f.mentions + '</td><td class="r">' + f.confused + '</td></tr>'; }).join('') + '</tbody></table>';
    if (f0) {
      h += '<p class="e-why">' + esc(f0.problem.charAt(0).toUpperCase() + f0.problem.slice(1)) + '.</p>' + f0.quotes.slice(0, 2).map(function (q) {
        return '<figure class="e-quote sm"><blockquote>' + esc(q.text) + '</blockquote><figcaption>' + stars(q.rating) + ' <span>' + E.fmtDate(q.date) + '</span></figcaption></figure>';
      }).join('');
    }
    return h;
  };
  H.pulse = function () { return '<div class="e-doc">' + md(R().pulse.markdown) + '</div>'; };
  H.explainer = function () {
    var x = R().explainer;
    if (!x) return '<p>No charge was called confusing in this window.</p>';
    return '<div class="e-doc">' + md(x.markdown) + '</div><div class="e-checks">' + ['≤ 6 bullets', 'Neutral, facts only', '2 official links', 'Last checked ' + E.fmtDate(x.lastChecked)].map(function (s) { return '<span>✓ ' + esc(s) + '</span>'; }).join('') + '</div>';
  };
  H.pulseTools = function () { return '<div class="e-tools"><button class="e-btn sm" data-e-copy="pulse">Copy</button><button class="e-btn sm" data-e-dl="pulse">Download .md</button></div>'; };
  H.explainerTools = function () { return '<div class="e-tools"><button class="e-btn sm" data-e-copy="explainer">Copy</button><button class="e-btn sm" data-e-dl="explainer">Download .md</button></div>'; };
  H.gate = function () {
    var d = decision(), acts = actions();
    var head = !d ? '<div class="e-gate-h"><span class="e-dot wait"></span><div><b>Waiting for your approval</b><p>Approve runs both tools in order. Reject writes nothing.</p></div></div>'
      : d.decision === 'approved' ? '<div class="e-gate-h"><span class="e-dot ok"></span><div><b>Approved by ' + esc(d.by) + '</b><p>Both tools ran at ' + new Date(d.at).toLocaleTimeString() + '.</p></div></div>'
      : '<div class="e-gate-h"><span class="e-dot no"></span><div><b>Rejected by ' + esc(d.by) + '</b><p>No tool was called. Change the window or re-run to start again.</p></div></div>';
    var calls = acts.map(function (a, i) {
      var st = !d ? '<span class="e-st">Queued</span>' : d.decision === 'approved' ? '<span class="e-st ok">Done</span>' : '<span class="e-st no">Skipped</span>';
      var res = d && d.decision === 'approved' ? '<p class="e-res">' + (i === 0 ? 'Entry appended. <button class="e-link" data-e-show="notes">Open notes doc →</button>' : 'Draft saved, <b>not sent</b>. <button class="e-link" data-e-show="drafts">Open drafts →</button>') + '</p>' : '';
      var sum = i === 0 ? Object.keys(a.args).join(' · ') : 'To ' + esc(a.args.to) + ' · “' + esc(a.args.subject) + '”';
      return '<div class="e-call"><div class="e-call-h"><code>' + a.tool + '</code>' + st + '</div><p class="e-call-w">' + esc(a.why) + '</p><p class="e-call-s">' + sum + '</p>' + res +
        '<details class="e-more"><summary>Exact payload</summary><pre>' + esc(JSON.stringify(a.args, null, 2)) + '</pre></details></div>';
    }).join('');
    var form = d ? '' : '<div class="e-form"><label>Your name<input type="text" data-e-who value="' + esc(S.who) + '" placeholder="Recorded with the decision" autocomplete="name"></label>' +
      '<label>Send draft to<input type="email" data-e-to value="' + esc(S.to) + '"></label>' +
      '<div class="e-form-b"><button class="e-btn primary" data-e-approve' + (S.who.trim() ? '' : ' disabled') + '>Approve &amp; run</button><button class="e-btn ghost" data-e-reject>Reject</button></div></div>';
    return '<div class="e-gate' + (d ? ' is-' + d.decision : '') + '">' + head + calls + form + '</div>';
  };
  H.checklist = function () {
    var r = R(), ins = I(), d = decision();
    var items = [['Reviews CSV, 8–12 weeks', true], ['Max 5 themes', ins.themes.length <= 5], ['Top 3 themes', ins.topThemes.length === 3], ['3 real quotes', ins.quotes.length === 3],
      ['1 fee confusion', !!ins.fee], ['Pulse ≤ 250 words', r.pulse.words <= 250], ['Explainer ≤ 6 bullets, 2 links, last checked', !!(r.explainer && r.explainer.bullets.length <= 6 && r.explainer.links.length === 2)],
      ['Approval before actions', !!d], ['Appended to notes', !!(d && d.decision === 'approved')], ['Email drafted, not sent', !!(d && d.decision === 'approved')]];
    return '<ul class="e-check">' + items.map(function (i) { return '<li class="' + (i[1] ? 'ok' : '') + '"><i></i>' + esc(i[0]) + '</li>'; }).join('') + '</ul>';
  };
  H.checkCount = function () { var m = H.checklist().match(/class="ok"/g); return (m ? m.length : 0) + '/10'; };
  H.notes = function () {
    if (!store.notes.length) return '<div class="e-empty"><b>Nothing logged yet</b>Approve this week’s run and its entry is appended here.</div>';
    return store.notes.map(function (n, i) {
      return '<article class="e-entry"><h4>Entry ' + (i + 1) + ' · ' + E.fmtDate(n.date) + '</h4><p class="e-meta">Appended ' + new Date(n.appended_at).toLocaleString() + ' · approved by ' + esc(n.approved_by) + '</p>' +
        '<dl><dt>date</dt><dd>' + esc(n.date) + '</dd><dt>top_themes</dt><dd>' + n.top_themes.map(esc).join('<br>') + '</dd><dt>identified_fee_issue</dt><dd>' + esc(n.identified_fee_issue) + '</dd>' +
        '<dt>explanation_bullets</dt><dd><ul>' + n.explanation_bullets.map(function (b) { return '<li>' + esc(b) + '</li>'; }).join('') + '</ul></dd>' +
        '<dt>source_links</dt><dd>' + n.source_links.map(function (u) { return '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(u.replace('https://', '')) + '</a>'; }).join('<br>') + '</dd>' +
        '<dt>weekly_pulse</dt><dd><div class="e-doc">' + md(n.weekly_pulse) + '</div></dd></dl><button class="e-btn sm" data-e-json="' + i + '">Copy as JSON</button></article>';
    }).reverse().join('');
  };
  H.notesCount = function () { return store.notes.length; };
  H.drafts = function () {
    if (!store.drafts.length) return '<div class="e-empty"><b>No drafts yet</b>Approve a run to create one. Drafts are never sent.</div>';
    return store.drafts.map(function (d, i) {
      return '<article class="e-mail"><div class="e-mail-h"><span>To</span><b>' + esc(d.to) + '</b><span>Subject</span><b>' + esc(d.subject) + '</b><span>Status</span><span><span class="e-st">Draft · not sent</span> ' + new Date(d.created_at).toLocaleString() + '</span></div>' +
        '<div class="e-mail-b">' + esc(d.body) + '</div><div class="e-tools"><button class="e-btn sm" data-e-mcopy="' + i + '">Copy body</button><button class="e-btn sm" data-e-eml="' + i + '">Download .eml</button></div></article>';
    }).reverse().join('');
  };
  H.draftsCount = function () { return store.drafts.length; };
  H.log = function () {
    if (!store.log.length) return '<div class="e-empty"><b>No decisions yet</b>Every approve or reject is recorded here.</div>';
    return '<div class="e-scroll"><table class="e-table"><thead><tr><th>When</th><th>Decision</th><th>By</th><th>Tool calls</th></tr></thead><tbody>' + store.log.slice().reverse().map(function (l) {
      return '<tr><td>' + new Date(l.at).toLocaleString() + '</td><td><span class="e-st ' + (l.decision === 'approved' ? 'ok' : 'no') + '">' + l.decision + '</span></td><td>' + esc(l.by) + '</td><td>' + (l.results.length ? l.results.map(esc).join('<br>') : 'none') + '</td></tr>';
    }).join('') + '</tbody></table></div><button class="e-link" data-e-clear>Clear this browser’s notes, drafts and log</button>';
  };
  H.logCount = function () { return store.log.length; };

  function render() {
    if (!S.result) return;
    document.querySelectorAll('[data-slot]').forEach(function (el) { var f = H[el.dataset.slot]; if (f) el.innerHTML = f(); });
    listeners.forEach(function (fn) { fn(); });
  }

  function decide(kind) {
    if (decision()) return;
    var who = S.who.trim() || 'anonymous', acts = actions(), at = new Date().toISOString(), results = [];
    if (kind === 'approved') {
      store.notes.push(Object.assign({ run: S.runId, appended_at: at, approved_by: who }, acts[0].args)); results.push('notes_append_entry → appended');
      store.drafts.push(Object.assign({ run: S.runId, created_at: at }, acts[1].args)); results.push('gmail_create_draft → draft, not sent');
    }
    store.log.push({ at: at, run: S.runId, decision: kind, by: who, results: results }); save();
    S.decided[S.runId] = { decision: kind, by: who, at: at };
    render(); toast(kind === 'approved' ? 'Approved · entry appended, draft created' : 'Rejected · nothing written');
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-e-week],[data-e-approve],[data-e-reject],[data-e-copy],[data-e-dl],[data-e-json],[data-e-mcopy],[data-e-eml],[data-e-clear],[data-e-reset],[data-e-show]');
    if (!t) return;
    var ds = t.dataset;
    if (ds.eWeek) { S.weeks = Number(ds.eWeek); analyse(); }
    else if ('eApprove' in ds && !t.disabled) decide('approved');
    else if ('eReject' in ds) decide('rejected');
    else if (ds.eCopy) copy(ds.eCopy === 'pulse' ? R().pulse.markdown : R().explainer.markdown);
    else if (ds.eDl) download(ds.eDl === 'pulse' ? 'weekly_pulse.md' : 'fee_explainer.md', ds.eDl === 'pulse' ? R().pulse.markdown : R().explainer.markdown, 'text/markdown');
    else if (ds.eJson) { var n = store.notes[ds.eJson]; copy(JSON.stringify({ date: n.date, top_themes: n.top_themes, weekly_pulse: n.weekly_pulse, identified_fee_issue: n.identified_fee_issue, explanation_bullets: n.explanation_bullets, source_links: n.source_links }, null, 2)); }
    else if (ds.eMcopy) copy(store.drafts[ds.eMcopy].body);
    else if (ds.eEml) { var d = store.drafts[ds.eEml]; download('weekly-pulse-draft.eml', 'X-Unsent: 1\r\nTo: ' + d.to + '\r\nSubject: ' + d.subject + '\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n' + d.body.replace(/\n/g, '\r\n'), 'message/rfc822'); }
    else if ('eClear' in ds) { store = { notes: [], drafts: [], log: [] }; save(); render(); toast('Cleared'); }
    else if ('eReset' in ds) { S.csv = DATASET.csv; S.csvName = null; analyse(); }
    else if (ds.eShow && EAR.show) EAR.show(ds.eShow);
  });
  document.addEventListener('input', function (e) {
    if (e.target.matches('[data-e-who]')) { S.who = e.target.value; document.querySelectorAll('[data-e-approve]').forEach(function (b) { b.disabled = !S.who.trim(); }); }
    if (e.target.matches('[data-e-to]')) S.to = e.target.value;
  });
  document.addEventListener('change', function (e) {
    if (!e.target.matches('[data-e-file]')) return;
    var f = e.target.files[0]; if (!f) return;
    var rd = new FileReader();
    rd.onload = function () { try { E.loadReviews(rd.result); S.csv = rd.result; S.csvName = f.name; analyse(); toast('Loaded ' + f.name); } catch (err) { toast(err.message); } };
    rd.readAsText(f);
  });

  window.EAR = { analyse: analyse, render: render, html: H, state: S, onRender: function (fn) { listeners.push(fn); }, toast: toast, show: null };
})();
