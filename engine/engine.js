/* Review Pulse engine — one file, three hosts.
 *
 * The same code runs in the web app (inlined by scripts/build.js), in the n8n Code nodes
 * (inlined by scripts/build_n8n.js) and in Node (CLI, MCP server, tests).
 *
 *   analyze(csvText, {weeks})  -> Step 1: themes (max 5), top 3, 3 real quotes, fee confusion
 *   buildPulse(insights)       -> Step 2: weekly pulse, <= 250 words
 *   buildExplainer(insights)   -> Step 3: <= 6 bullets, 2 official links, "Last checked"
 *   buildActions(...)          -> the two approval-gated tool calls (notes entry + email draft)
 *
 * Everything is rule-based and deterministic: the same CSV always gives the same pulse, and
 * every theme assignment can be explained by the words that matched. Fee facts are copied
 * from Groww's official pages (see FEES) and are never generated.
 */
var ReviewPulse = (function () {
  'use strict';

  var LAST_CHECKED = '2026-12-05';
  var WORD_LIMIT = 250;

  // ---------------------------------------------------------------- themes (max 5)
  // weight 3 = unambiguous phrase, 2 = strong hint, 1 = weak hint
  var THEMES = [
    { key: 'reliability', label: 'App performance & order execution',
      short: 'lag and freezes in market hours; poor order fills',
      action: 'Stability sprint on charts and F&O order screens; alert on order latency at market open.',
      patterns: [
        ['\\blag\\w*', 3], ['freez\\w*|hang(s|ing)?\\b|stuck', 3], ['crash\\w*', 3], ['glitch\\w*|\\bbugs?\\b|buggy', 3],
        ['not (working|loading|opening)|doesn\'?t work|stops? working|not respond\\w*|unresponsive', 2],
        ['\\bslow\\w*|too long to load|loading', 2], ['server|down time|downtime|outage', 2], ['404|error', 2],
        ['slippage|executed (at|near)|execution', 3], ['stop-?loss|target', 1], ['chart\\w*|indicator\\w*', 1],
        ['delay(ed)? (in )?(price|chart|order)|prices? (not|don\'?t) (update|refresh)', 2], ['\\bupdate[sd]?\\b', 1],
        ['wrong (data|information|balance|value)|incorrect\\w*|negative balance|mismatch', 2], ['mis-?click', 2]
      ] },
    { key: 'payments', label: 'Withdrawals, payments & fund transfers',
      short: 'withdrawals, refunds and US-stock transfers stuck for days',
      action: 'Show a live ETA tracker for withdrawals, refunds and transfers; auto-escalate any that miss it.',
      patterns: [
        ['withdr[ae]w\\w*', 3], ['redeem\\w*|redemption', 3], ['refund\\w*', 3], ['\\bcredit(ed)?\\b', 2],
        ['add(ed|ing)? (money|funds?)|deposit\\w*', 3], ['transfer\\w*', 2], ['autopay|mandate', 3],
        ['\\bupi\\b', 2], ['us stocks?|usd|dollars?|inr to', 2], ['blocked (amount|funds|money)', 3],
        ['bank (account|statement)|partner bank', 1], ['wallet|balance', 1], ['payment\\w*', 2], ['payout|settle\\w*', 2]
      ] },
    { key: 'support', label: 'Customer support & account access',
      short: 'scripted replies; account and KYC issues open for weeks',
      action: 'One owner and an in-app status for every money or account ticket; a human after two bot replies.',
      patterns: [
        ['customer (care|support|service)', 2], ['support (team|service|executive|staff)', 2], ['help ?(cent(er|re)|desk)', 2],
        ['\\btickets?\\b|token number|complaint\\w*', 2], ['unresolved|not resolved|no resolution|no response|not responding', 3],
        ['follow[- ]?ups?', 2], ['\\bkyc\\b|re-?kyc|verification|verify', 2], ['account (activation|opening|setup|closed|blocked|deactivat\\w*)', 3],
        ['log ?in|logged out|otp|password|biometric', 2], ['call(s|ed)? (not|never) (answered|picked)|disconnect\\w*', 2], ['\\bsupport\\b', 1]
      ] },
    { key: 'charges', label: 'Charges & fee transparency',
      short: 'deductions users discover only after the trade',
      action: 'Show an itemised "you will receive" amount before a sell is confirmed.',
      patterns: [
        ['\\bdp charges?\\b', 4], ['contract note', 3], ['brokerage|brockarage|brokrage', 3], ['\\bcharges?\\b|charged', 2],
        ['\\bfees?\\b', 2], ['\\bstt\\b|stamp duty|duties|\\btax(es)?\\b|\\bgst\\b', 2], ['deduct\\w*', 2], ['hidden', 2],
        ['exit load|expense ratio', 3], ['\\bamc\\b|maintenance charge', 2], ['interest|mtf', 1]
      ] },
    { key: 'experience', label: 'Ease of use & feature requests',
      short: 'praise for a simple app, plus small feature asks',
      action: 'Ship the most-asked small wins: custom-date P&L, notes on price alerts, a home button.',
      patterns: [
        ['easy|simple|user[- ]friendly|smooth|clean|intuitive|convenient', 2], ['\\bui\\b|\\bux\\b|interface|design', 2],
        ['good|great|nice|best|excellent|awesome|amazing|love|superb|helpful|perfect', 1],
        ['feature|please (add|include|introduce|provide|consider)|kindly add|option to|request|suggest\\w*|would be (great|nice|helpful)', 2],
        ['beginner\\w*|learn\\w*', 1], ['font|dark mode|widget|home button|paper trading|alert\\w*|watch ?list|calend[ae]r', 2]
      ] }
  ];
  // Tie-break order: a concrete product problem beats "support" (angry reviews mention support
  // on the way to the real issue), and anything beats general praise.
  var TIE_ORDER = ['charges', 'payments', 'reliability', 'support', 'experience'];

  // ---------------------------------------------------------------- fees
  var CONFUSION = /not (clearly )?(shown|showing|show|displayed|visible|explained|clear|mentioned|informed)|neglects to show|hidden|unnecessary|irrelevant|without (my |prior |any )?(consent|notice|informing)|deducted all|cut (literally )?|eat (my|the) |profit[^.]{0,40}(less|gone|deduct)|wallet negative|confus\w*|surpris\w*|unexpected\w*|didn'?t know|don'?t know|no idea|without (any )?(reason|information|notice)|can(not|'t) explain|small text|check (the )?contract note|deluding|less than (the amount|what|expected)|lower than|only around|deducted|cut from|why (is|are|was|were|did|do)|what (is|are) (this|these)|should (be able to )?(see|show)|before confirming|no answer|transparen\w*|extra charge/i;

  var SOURCES = {
    pricing: { title: 'Groww — Brokerage Charges & Pricing', url: 'https://groww.in/pricing' },
    dpHelp: { title: 'Groww Help — What are DP charges (depository participant charges)?',
              url: 'https://groww.in/help/stocks,-f&o,-ipo-&-mtf/sx-margin/what-are-dp-charges-depository-participant-charges-1' },
    feesHelp: { title: "Groww Help — Where can I see the fees I've been charged?",
                url: 'https://groww.in/help/payments-&-withdrawals/payments-charges/where-can-i-see-the-fees-i-ve-been-charged--43' },
    mfCharges: { title: 'Groww Help — What are the charges for mutual fund investments?',
                 url: 'https://groww.in/help/mutual-funds/searchable/what-are-the-charges-for-mutual-fund-investments--93' },
    mfRedeem: { title: 'Groww Help — Are there any charges for withdrawing/redeeming?',
                url: 'https://groww.in/help/mutual-funds/order/are-there-any-charges-for-withdrawing-redeeming' }
  };

  var FEES = [
    { key: 'trade_charges', label: 'Brokerage, DP & other charges on stock trades', pulseLine: 'brokerage, DP charge, taxes and GST come out of the trade, so they feel hidden',
      problem: 'brokerage, the DP charge, statutory charges and GST come out of the trade amount, so a profitable sell can credit less than expected, and users call these charges hidden',
      patterns: ['brokerage|brockarage|brokrage|brokarage|bokarage|broker charge', '\\bdp charges?\\b', 'contract note', 'depository', '\\bstt\\b|stamp duty|duties|charges by government|\\bgst\\b',
                 'hidden (charges?|costs?|fees?)', '(charges?|deduct\\w*)[^.]{0,60}(trade|trading|order|intraday|delivery|delevery|f&o|share|stock)',
                 '\\bsell\\w*\\b[^.]{0,120}\\b(charges?|deduct\\w*|brokerage|fees?|tax\\w*)',
                 '\\b(charges?|deduct\\w*|deductions|brokerage)\\b[^.]{0,120}\\bsell\\w*',
                 '(bought|buy)[^.]{0,80}(sold|sell)[^.]{0,120}(received|credited|got)'],
      title: 'What gets deducted when you buy or sell shares on Groww',
      bullets: [
        'When you sell shares from your demat account, a DP (depository participant) charge applies per sell transaction. Buy orders and intraday sells have ₹0 DP charge.',
        'For a sale value of ₹100 or more, the DP charge is ₹20: ₹3.50 to the depository + ₹16.50 to Groww (₹19.75 for women investors, whose depository part is ₹3.25). Below ₹100, Groww waives its ₹16.50.',
        'Brokerage is separate: ₹20 or 0.1% of the order value per executed order, whichever is lower, with a minimum of ₹5.',
        'Statutory charges also apply: STT, stamp duty (on buys), exchange transaction charges and SEBI turnover charges.',
        'GST at 18% is added on brokerage, DP charges, exchange transaction charges and SEBI turnover charges.',
        'The exact charges for a trade appear in Stock F&O Balance → All Transactions after the bill posts at end of day, and in the contract note emailed that evening.'
      ],
      links: ['pricing', 'dpHelp'], alsoChecked: ['feesHelp'] },
    { key: 'mf_charges', label: 'Mutual fund exit load & other fund charges', pulseLine: 'investors are unsure whether Groww or the fund took the deduction',
      problem: 'users see less than expected on redemption and are unsure whether Groww or the fund charged it',
      patterns: ['exit load', 'expense ratio|\\bter\\b', '(mutual fund|\\bmf\\b|\\bsip\\b|redeem\\w*|redemption)[^.]{0,100}(charges?|deduct\\w*|fees?|less)'],
      title: 'Charges on mutual fund investments and redemptions',
      bullets: [
        'Groww does not charge a fee to invest in mutual funds.',
        'Groww does not charge a fee to withdraw or redeem a mutual fund.',
        'The fund house (AMC) may charge an exit load if units are redeemed before a period set by that fund.',
        'The fund house may also charge an expense ratio, and stamp duty and taxes may apply. These vary by fund.',
        "Exit load rules differ between funds, so they are listed on each fund's own page and documents.",
        'Any exit load is charged by the fund, not by Groww.'
      ],
      links: ['mfCharges', 'mfRedeem'], alsoChecked: [] },
    { key: 'mtf_interest', label: 'MTF / margin interest',
      problem: 'users are unsure how margin interest is charged',
      patterns: ['\\bmtf\\b|margin interest|interest charge'], title: null, bullets: null, links: [] },
    { key: 'account_charges', label: 'Account opening, AMC & DDPI charges',
      problem: 'users are unsure about account-level charges',
      patterns: ['account (opening|maintenance) charge|\\bamc charge|\\bddpi\\b'], title: null, bullets: null, links: [] }
  ];

  // ---------------------------------------------------------------- helpers
  var COMPILED = THEMES.map(function (t) {
    return { key: t.key, pats: t.patterns.map(function (p) { return [new RegExp(p[0], 'gi'), p[1]]; }) };
  });
  var BY_KEY = {};
  THEMES.forEach(function (t) { BY_KEY[t.key] = t; });
  var PII = [/[\w.+-]+@[\w-]+\.[\w.]+/g, /(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{9}(?!\d)/g,
             /\b[A-Z]{5}\d{4}[A-Z]\b/g, /\b\d{4}\s?\d{4}\s?\d{4}\b/g];

  function hits(re, s) { var m = s.match(re); return m ? m.length : 0; }
  function scrub(t) { return PII.reduce(function (s, p) { return s.replace(p, '[redacted]'); }, t); }
  function words(s) { return (s.match(/[\w₹%★'’.,/&+-]+/g) || []).length; }
  function wordCount(md) { return words(md.replace(/[#>*_`|-]/g, ' ')); }
  function lc(s) { return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
  function round1(x) { return Math.round(x * 10) / 10; }
  function stars(x) { return x == null ? 'n/a' : x.toFixed(1) + '★'; }
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtDate(iso) { var p = iso.split('-').map(Number); return p[2] + ' ' + MON[p[1] - 1] + ' ' + p[0]; }
  function fmtRange(a, b) {
    var pa = a.split('-').map(Number), pb = b.split('-').map(Number);
    return pa[0] === pb[0] ? pa[2] + ' ' + MON[pa[1] - 1] + ' – ' + fmtDate(b) : fmtDate(a) + ' – ' + fmtDate(b);
  }
  function addDays(iso, n) { var d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

  function parseCSV(text) {
    var rows = [], row = [], f = '', q = false, i, c;
    text = String(text).replace(/^﻿/, '');
    for (i = 0; i < text.length; i++) {
      c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { f += '"'; i++; }
        else if (c === '"') q = false;
        else f += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(f); rows.push(row); row = []; f = '';
      } else f += c;
    }
    if (f.length || row.length) { row.push(f); rows.push(row); }
    var head = (rows.shift() || []).map(function (h) { return h.trim().toLowerCase(); });
    return { head: head, rows: rows.filter(function (r) { return r.length > 1 || (r[0] || '').trim(); }) };
  }

  var ALIASES = {
    text: ['text', 'content', 'review', 'review_text', 'body', 'comment'],
    date: ['date', 'at', 'review_date', 'created_at', 'time'],
    rating: ['rating', 'score', 'stars', 'star_rating'],
    id: ['review_id', 'reviewid', 'id'],
    helpful: ['helpful_count', 'thumbsupcount', 'thumbs_up', 'likes', 'helpful']
  };

  function toISODate(v) {
    v = String(v || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
    var d = new Date(v);
    return isNaN(d) ? null : d.toISOString().slice(0, 10);
  }

  /** Parse any reasonable reviews CSV into clean review objects (newest first, de-duplicated). */
  function loadReviews(csvText) {
    var p = parseCSV(csvText);
    function col(name) {
      for (var i = 0; i < ALIASES[name].length; i++) {
        var j = p.head.indexOf(ALIASES[name][i]);
        if (j >= 0) return j;
      }
      return -1;
    }
    var ti = col('text'), di = col('date'), ri = col('rating'), ii = col('id'), hi = col('helpful');
    if (ti < 0) throw new Error('The CSV needs a review text column (text, content or review).');
    var seen = {}, out = [];
    p.rows.forEach(function (r, n) {
      var text = String(r[ti] || '').replace(/\s+/g, ' ').trim();
      if (!text) return;
      var id = ii >= 0 && r[ii] ? String(r[ii]).trim() : 'row' + (n + 2);
      var key = id + '|' + text.toLowerCase();
      if (seen[id] || seen[key]) return;
      seen[id] = seen[key] = 1;
      var rating = ri >= 0 ? parseInt(r[ri], 10) : NaN;
      out.push({ id: id, date: di >= 0 ? toISODate(r[di]) : null,
                 rating: rating >= 1 && rating <= 5 ? rating : null,
                 helpful: hi >= 0 ? (parseInt(r[hi], 10) || 0) : 0, text: scrub(text) });
    });
    if (!out.length) throw new Error('No reviews with text were found in the CSV.');
    out.sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); });
    return out;
  }

  // Praise words ("good", "easy") only count as praise on 4–5★ reviews: on a 1★ review
  // "not good" or "easy to use but…" is not praise, and the real issue lies elsewhere.
  var PRAISE = /^(easy\||good\|)/;
  function scoreReview(text, rating) {
    var s = {};
    COMPILED.forEach(function (t) {
      var v = 0;
      t.pats.forEach(function (p) {
        if (rating && rating <= 3 && PRAISE.test(p[0].source)) return;
        v += p[1] * hits(p[0], text);
      });
      if (v) s[t.key] = v;
    });
    return s;
  }

  function assign(r) {
    var s = scoreReview(r.text, r.rating), best = null;
    TIE_ORDER.forEach(function (k) { if ((s[k] || 0) > (best ? s[best] : 0)) best = k; });
    return { key: best, scores: s };
  }

  // ---------------------------------------------------------------- Step 1
  function analyze(csvText, opts) {
    opts = opts || {};
    var weeks = Number(opts.weeks || 12);
    var all = typeof csvText === 'string' ? loadReviews(csvText) : csvText;
    var dated = all.filter(function (r) { return r.date; });
    var end = dated.length ? dated[0].date : null;
    var start = end ? addDays(end, -7 * weeks + 1) : null;
    var reviews = end ? all.filter(function (r) { return !r.date || (r.date >= start && r.date <= end); }) : all;
    var n = reviews.length;
    var rated = reviews.filter(function (r) { return r.rating; });
    var avg = rated.length ? round1(rated.reduce(function (a, r) { return a + r.rating; }, 0) / rated.length) : null;

    var buckets = {}, untagged = [];
    reviews.forEach(function (r) {
      var a = assign(r);
      r.theme = a.key;
      if (a.key) (buckets[a.key] = buckets[a.key] || []).push(r); else untagged.push(r);
    });
    var tagged = n - untagged.length;
    var themes = THEMES.filter(function (t) { return buckets[t.key]; }).map(function (t) {
      var rs = buckets[t.key], rr = rs.filter(function (r) { return r.rating; });
      return {
        key: t.key, label: t.label, short: t.short, count: rs.length,
        share: tagged ? Math.round(100 * rs.length / tagged) : 0,
        critical: rs.filter(function (r) { return r.rating && r.rating <= 3; }).length,
        avgRating: rr.length ? round1(rr.reduce(function (a, r) { return a + r.rating; }, 0) / rr.length) : null,
        reviews: rs
      };
    });
    // Rank by number of 1–3★ reviews: the pulse is about what to fix, so a theme of happy
    // feature wishes should not outrank one full of people whose money is stuck.
    themes.sort(function (a, b) { return b.critical - a.critical || b.count - a.count; });
    themes.forEach(function (t, i) { t.rank = i + 1; t.top = i < 3; });
    var top = themes.slice(0, 3);

    var used = {};
    var quotes = top.map(function (t) {
      var q = bestQuote(t.reviews, COMPILED.filter(function (c) { return c.key === t.key; })[0].pats, used, 22);
      if (q) { used[q.id] = 1; q.theme = t.label; q.themeKey = t.key; }
      return q;
    }).filter(Boolean);

    var fees = detectFees(reviews);
    var fee = fees.filter(function (f) { return f.bullets; })[0];
    if (fee && fee.confused === 0) fee = null;
    var feeQuotes = [];
    if (fee) {
      var pool = reviews.filter(function (r) { return fee.ids.indexOf(r.id) >= 0; });
      var fpats = fee.regexes.map(function (re) { return [new RegExp(re.source, 'gi'), 3]; }).concat([[new RegExp(CONFUSION.source, 'gi'), 2]]);
      var fused = {};
      for (var k = 0; k < 3; k++) {
        var fq = bestQuote(pool, fpats, Object.assign({}, used, fused), 34);
        if (!fq) break;
        fused[fq.id] = 1; feeQuotes.push(fq);
      }
    }

    return {
      product: 'Groww', source: 'Google Play reviews', weeks: weeks,
      window: { start: n ? reviews.reduce(function (m, r) { return r.date && r.date < m ? r.date : m; }, end || '9999') : null, end: end },
      totalInFile: all.length, n: n, avgRating: avg, tagged: tagged, untagged: untagged.length,
      ratingMix: [1, 2, 3, 4, 5].map(function (s) { return rated.filter(function (r) { return r.rating === s; }).length; }),
      themes: themes.map(strip), topThemes: top.map(strip), quotes: quotes,
      fees: fees.map(function (f) { return { key: f.key, label: f.label, mentions: f.mentions, confused: f.confused, explainable: !!f.bullets }; }),
      fee: fee ? { key: fee.key, label: fee.label, problem: fee.problem, pulseLine: fee.pulseLine, mentions: fee.mentions, confused: fee.confused, quotes: feeQuotes } : null,
      reviews: reviews
    };
  }

  function strip(t) {
    return { key: t.key, label: t.label, short: t.short, count: t.count, share: t.share, critical: t.critical,
             avgRating: t.avgRating, rank: t.rank, top: t.top };
  }

  function bestQuote(rs, pats, used, maxWords) {
    maxWords = maxWords || 30;
    // 1–2★ reviews first (clear complaints), then 3★, then anything; most-upvoted first within each.
    var tier = function (r) { return !r.rating ? 3 : r.rating <= 2 ? 0 : r.rating === 3 ? 1 : 2; };
    var pool = rs.filter(function (r) { return !used[r.id]; });
    pool = pool.slice().sort(function (a, b) { return tier(a) - tier(b) || b.helpful - a.helpful || b.text.length - a.text.length; });
    var PRAISE_RE = /\b(good|great|nice|easy|simple|smooth|low|best|love|excellent)\b/i;
    function w(s) { return pats.reduce(function (a, p) { return a + p[1] * hits(p[0], s); }, 0); }
    for (var i = 0; i < pool.length && i < 400; i++) {
      var r = pool[i];
      if (/\[redacted\]/.test(r.text)) continue;
      var sents = r.text.split(/(?<=[.!?])\s+/).map(function (s) { return s.trim(); }).filter(Boolean);
      // try single sentences, then pairs, best-matching first
      var cands = sents.slice();
      for (var j = 0; j + 1 < sents.length; j++) cands.push(sents[j] + ' ' + sents[j + 1]);
      cands.sort(function (a, b) { return w(b) - w(a) || words(b) - words(a); });
      for (var k = 0; k < cands.length; k++) {
        var c = cands[k], nw = words(c);
        if (nw >= 8 && nw <= maxWords && w(c) > 0 && (/[.!?…"')]$/.test(c) || c === r.text && r.text.length < 480) &&
            !(r.rating && r.rating <= 3 && PRAISE_RE.test(c))) {
          return { text: c, partial: c.length < r.text.length, id: r.id, rating: r.rating, date: r.date, helpful: r.helpful };
        }
      }
    }
    return null;
  }

  function detectFees(reviews) {
    var out = FEES.map(function (f) {
      return { key: f.key, label: f.label, problem: f.problem, pulseLine: f.pulseLine, title: f.title, bullets: f.bullets, links: f.links,
               regexes: f.patterns.map(function (p) { return new RegExp(p, 'i'); }), mentions: 0, confused: 0, ids: [] };
    });
    reviews.forEach(function (r) {
      var cue = CONFUSION.test(r.text);
      out.forEach(function (f) {
        if (f.regexes.some(function (re) { return re.test(r.text); })) {
          f.mentions++;
          if (cue) { f.confused++; f.ids.push(r.id); }
        }
      });
    });
    out.sort(function (a, b) { return b.confused - a.confused || b.mentions - a.mentions; });
    return out;
  }

  // ---------------------------------------------------------------- Step 2
  function buildPulse(ins, opts) {
    opts = opts || {};
    var runDate = opts.runDate || ins.window.end;
    var top = ins.topThemes, fee = ins.fee;
    var quoteWords = 30;
    for (var attempt = 0; attempt < 6; attempt++) {
      var L = ['# Groww Weekly Product Pulse — week ending ' + fmtDate(runDate),
               '*' + ins.n.toLocaleString('en-IN') + ' Play Store reviews · ' + fmtRange(ins.window.start, ins.window.end) +
               ' · avg ' + stars(ins.avgRating) + '*', '', '## Top themes'];
      top.forEach(function (t, i) {
        L.push((i + 1) + '. **' + t.label + '** — ' + t.count.toLocaleString('en-IN') + ' reviews, avg ' + stars(t.avgRating) + '. ' +
               t.short.charAt(0).toUpperCase() + t.short.slice(1) + '.');
      });
      L.push('', '## What users say');
      ins.quotes.forEach(function (q) { L.push('> "' + trimQuote(q.text, quoteWords) + '" — ' + q.rating + '★'); });
      L.push('', '## Key observation');
      var crit = top.reduce(function (a, t) { return a + t.critical; }, 0);
      var low = ins.ratingMix[0] + ins.ratingMix[1] + ins.ratingMix[2];
      var obs = crit.toLocaleString('en-IN') + ' of the ' + low.toLocaleString('en-IN') + ' reviews rated 1–3★ sit in these three themes.';
      if (fee) obs += ' Most-misread fee: ' + lc(fee.label) + ' (' + fee.confused + ' reviews) — ' + fee.pulseLine + '.';
      L.push(obs, '', '## Action ideas');
      // two theme actions (skipping the charges theme when the fee action already covers it) + the fee action
      var acts = top.filter(function (t) { return !(fee && t.key === 'charges'); }).slice(0, 2).map(function (t) { return BY_KEY[t.key].action; });
      acts.push(fee ? 'Show the ' + (fee.key === 'mf_charges' ? 'fund-charges' : 'trade-charges') + ' explainer on the order screen and in Help; give support the same snippet.' : BY_KEY[top[2].key].action);
      acts.forEach(function (a, i) { L.push((i + 1) + '. ' + a); });
      var md = L.join('\n');
      if (wordCount(md) <= WORD_LIMIT) return { markdown: md, words: wordCount(md), limit: WORD_LIMIT };
      quoteWords -= 4;
    }
    throw new Error('Pulse could not be fitted in ' + WORD_LIMIT + ' words.');
  }

  function trimQuote(t, max) {
    var w = t.split(/\s+/);
    return w.length <= max ? t : w.slice(0, max).join(' ').replace(/[,;:]$/, '') + ' …';
  }

  // ---------------------------------------------------------------- Step 3
  function buildExplainer(ins) {
    if (!ins.fee) return null;
    var f = FEES.filter(function (x) { return x.key === ins.fee.key; })[0];
    var links = f.links.map(function (k) { return SOURCES[k]; });
    var md = ['### ' + f.title, ''].concat(f.bullets.map(function (b) { return '- ' + b; }),
      ['', '**Sources:** ' + links.map(function (l) { return '[' + l.title + '](' + l.url + ')'; }).join(' · '), '',
       '*Last checked: ' + fmtDate(LAST_CHECKED) + ' · Facts only, not investment advice.*']).join('\n');
    return { key: f.key, title: f.title, bullets: f.bullets.slice(), links: links, lastChecked: LAST_CHECKED, markdown: md };
  }

  // ---------------------------------------------------------------- approval-gated actions
  function plain(md) {
    return md.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1: $2').replace(/^#+\s*/gm, '').replace(/\*\*/g, '')
             .replace(/^> /gm, '  ').replace(/^\*(.+)\*$/gm, '$1');
  }

  function buildActions(ins, pulse, explainer, opts) {
    opts = opts || {};
    var date = opts.runDate || ins.window.end;
    var entry = {
      date: date,
      top_themes: ins.topThemes.map(function (t) { return t.label + ' (' + t.count + ' reviews, avg ' + stars(t.avgRating) + ')'; }),
      weekly_pulse: pulse.markdown,
      identified_fee_issue: ins.fee ? ins.fee.label + ': ' + ins.fee.confused + ' of ' + ins.n + ' reviews describe it as unclear or unexpected — ' + ins.fee.problem + '.' : 'No recurring fee confusion this window.',
      explanation_bullets: explainer ? explainer.bullets : [],
      source_links: explainer ? explainer.links.map(function (l) { return l.url; }) : []
    };
    var subject = 'Weekly Product Pulse + Customer Clarification — Groww — ' + fmtDate(date);
    var body = 'Hi team,\n\nThis week\'s product pulse is below, followed by a reusable support snippet for the charge users keep misreading. Draft only — please review before sending.\n\n' +
      '━━━━━━━━ WEEKLY PRODUCT PULSE ━━━━━━━━\n\n' + plain(pulse.markdown) + '\n\n' +
      '━━━━━━━━ SUPPORT SNIPPET (copy-paste ready) ━━━━━━━━\n\n' + (explainer ? plain(explainer.markdown) : 'No fee snippet this week.') +
      '\n\n— Review Pulse workflow · facts only, no investment advice';
    return [
      { tool: 'notes_append_entry', why: 'Append this week\'s entry to the product notes doc', args: entry },
      { tool: 'gmail_create_draft', why: 'Create an email draft (never sent)', args: { to: opts.to || 'product-team@example.com', subject: subject, body: body } }
    ];
  }

  function run(csvText, opts) {
    var ins = analyze(csvText, opts);
    var pulse = buildPulse(ins, opts);
    var explainer = buildExplainer(ins);
    return { insights: ins, pulse: pulse, explainer: explainer, actions: buildActions(ins, pulse, explainer, opts) };
  }

  return { analyze: analyze, buildPulse: buildPulse, buildExplainer: buildExplainer, buildActions: buildActions,
           run: run, loadReviews: loadReviews, wordCount: wordCount, plain: plain, fmtDate: fmtDate, fmtRange: fmtRange, stars: stars,
           THEMES: THEMES, FEES: FEES, SOURCES: SOURCES, LAST_CHECKED: LAST_CHECKED, WORD_LIMIT: WORD_LIMIT };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = ReviewPulse;
