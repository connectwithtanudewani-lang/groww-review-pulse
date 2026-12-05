# Groww Voice

**Milestone 5.** An AI workflow that reads Groww's Play Store reviews, writes a weekly product pulse for the product team and a fee explainer for support, and logs both to internal tools only after a person approves.

**Live prototype:** https://connectwithtanudewani-lang.github.io/groww-review-pulse/
· **n8n workflow:** [`n8n/`](n8n/) · **MCP server:** [`mcp/server.js`](mcp/server.js)

Product: **Groww**, the same product as Milestones 1–4 (the facts-only mutual fund assistant for PPFAS schemes).

![Groww Voice home screen](screenshots/app_home.png)

---

## What it does

```mermaid
flowchart LR
  A["Groww Play Store reviews<br/>last 12 weeks · CSV"] --> B["1 · Review intelligence<br/>≤5 themes · top 3<br/>3 real quotes · fee confusion"]
  B --> C["2 · Weekly pulse<br/>≤250 words"]
  B --> D["3 · Fee explainer<br/>≤6 bullets · 2 official links"]
  C --> E{"Human approval"}
  D --> E
  E -- Approve --> F["notes_append_entry<br/>Notes / Google Doc"]
  F --> G["gmail_create_draft<br/>never sent"]
  E -- Reject --> H["Nothing written"]
```

| Brief asks for | What this does | Code |
|---|---|---|
| Reviews CSV, last 8–12 weeks | **10,802** public Groww reviews, 12 Sep – 4 Dec 2026, collected by a GitHub Action every Monday. Reviewer names are never stored; phone numbers, emails and PAN are masked. | [`scripts/fetch_reviews.py`](scripts/fetch_reviews.py) |
| Cluster into max 5 themes, identify top 3 | Each review goes to the one theme its words match best. Themes are ranked by how many **1–3★** reviews they hold, because the pulse is about what to fix. | `analyze()` in [`engine/engine.js`](engine/engine.js) |
| 3 real user quotes | One verbatim sentence per top theme, from the most-upvoted low-rated review. Tests check every quote against the CSV. | `bestQuote()` |
| 1 recurring fee confusion | A review counts when it names a charge **and** says it was hidden, unclear or unexpected. | `detectFees()` |
| Weekly pulse ≤250 words | Top themes, quotes, key observation, 3 action ideas. Shortens itself if it runs over. | `buildPulse()` |
| Fee explainer | ≤6 neutral bullets, 2 official Groww links, "Last checked". Facts copied from Groww's pages, never generated. | `buildExplainer()` |
| MCP with approval gating | Two tools, `notes_append_entry` and `gmail_create_draft`. Nothing runs until a person approves. There is no send tool. | [`mcp/server.js`](mcp/server.js), [`scripts/run.js`](scripts/run.js), [`n8n/`](n8n/) |

One engine file runs everywhere: in the web app, in the n8n Code node, in the CLI and in the tests. So every version gives the same pulse for the same CSV.

---

## Fee issue identified from the reviews

**Brokerage, DP & other charges on stock trades.** 165 reviews mention these charges, and 33 of them say the charges were hidden, unclear or unexpected:

> "I understand that taxes and other charges may apply, but the deductions were very disappointing and were not clear enough to me." (1★)

> "Whenever I sell stocks, the per-order charges and other deductions are not clearly displayed." (3★)

> "Hidden charges on cancelled/unexecuted orders eat up most of your F&O profit." (1★)

What's going on: brokerage, the DP charge, statutory charges and GST all come out of the trade amount. A sell that looks profitable can credit less than users expect, so they call the charges hidden.

| Charge | Reviews mentioning it | …saying it was hidden or unclear |
|---|---:|---:|
| **Brokerage, DP & other charges on stock trades** | **165** | **33** |
| MTF / margin interest | 20 | 4 |
| Mutual fund exit load & other fund charges | 11 | 4 |
| Account opening, AMC & DDPI charges | 7 | 3 |

The brief's example, exit load, comes up in only 11 of 10,802 reviews, so the workflow explains the charge users actually trip on. If fund charges ever lead, it switches to the exit-load explainer on its own (both are written and sourced).

**Top 3 themes** (5 Dec 2026 run): App performance & order execution (401 reviews, 278 rated 1–3★) · Charges & fee transparency (273 / 185) · Customer support & account access (213 / 169).

---

## Where the MCP approval happens

| Where | The gate |
|---|---|
| **Web prototype**, step 4 | Both tool calls are shown with their exact JSON payloads. **Approve and run** stays disabled until you type your name. **Reject** writes nothing. Each run can be decided once, and every decision is listed under **Approval log**. Approved entries appear under **Notes doc** and **Email drafts**. |
| **CLI + MCP server** | `npm run pulse` prints the insights, pulse and explainer, lists the two tool calls, then asks `Approve both actions? [y/N]`. Only `y` connects to the MCP server over stdio and calls `notes_append_entry` and `gmail_create_draft`. |
| **n8n** (real Google Doc + Gmail) | **Ask for approval** emails you both planned actions with a full preview and pauses the run. Only **Approve & run** reaches the Google Docs and Gmail-draft nodes. |
| **Any MCP host** (e.g. Claude Desktop) | Add `node mcp/server.js` as a server. The host's own tool-approval prompt is the gate. |

---

## Real n8n run (5 Dec 2026)

The n8n workflow ran end to end on n8n Cloud with a real Google account. It paused for approval by email, and only after **Approve** did it append the entry to a Google Doc and create a Gmail draft. The draft was never sent.

| Waiting for approval | Run succeeded after approval |
|---|---|
| ![n8n paused at the approval step](screenshots/n8n_waiting_for_approval.png) | ![n8n execution succeeded](screenshots/n8n_execution_success.png) |

| Entry appended to the Google Doc | Gmail draft created, not sent |
|---|---|
| ![Google Doc entry](screenshots/n8n_google_doc_entry.png) | ![Gmail draft](screenshots/n8n_gmail_draft.png) |

---

## How to run

**Prototype:** open the live link. No sign-in, no install. Or open `index.html` locally.

**CLI + MCP server** (Node 18+):

```bash
git clone https://github.com/connectwithtanudewani-lang/groww-review-pulse && cd groww-review-pulse
npm install
npm run pulse          # insights → pulse → explainer → approve? → MCP tools
npm test               # checks every limit in the brief, plus the approval gate
npm run build          # rebuild outputs/, index.html and the n8n workflow from the CSV
```

**Refresh the reviews:** `pip install google-play-scraper && python scripts/fetch_reviews.py --weeks 12`. The GitHub Action does this every Monday.

**n8n:** see [`n8n/README.md`](n8n/README.md). It takes about 5 minutes to import and connect.

---

## Deliverables

| Deliverable | Where |
|---|---|
| Working prototype | https://connectwithtanudewani-lang.github.io/groww-review-pulse/ |
| Weekly product pulse | [`outputs/weekly_pulse.md`](outputs/weekly_pulse.md) |
| Fee explainer | [`outputs/fee_explainer.md`](outputs/fee_explainer.md) |
| Notes/Doc snippet with the appended entry | [`outputs/notes_entry.json`](outputs/notes_entry.json) · [`screenshots/app_notes_doc.png`](screenshots/app_notes_doc.png) · Google Doc: [`screenshots/n8n_google_doc_entry.png`](screenshots/n8n_google_doc_entry.png) |
| Email draft | [`outputs/email_draft.txt`](outputs/email_draft.txt) · [`screenshots/app_email_draft.png`](screenshots/app_email_draft.png) · Gmail: [`screenshots/n8n_gmail_draft.png`](screenshots/n8n_gmail_draft.png) |
| Reviews CSV | [`data/groww_reviews.csv`](data/groww_reviews.csv) (10,802 reviews, no reviewer names) |
| Theme and fee analysis | [`outputs/review_insights.json`](outputs/review_insights.json) |
| Source list | [Sources](#sources) below |

## Sources

All checked on 5 Dec 2026.

| # | Source | Used for |
|---|---|---|
| 1 | [Groww — Brokerage Charges & Pricing](https://groww.in/pricing) | Explainer link 1: brokerage, DP charge, statutory charges, GST |
| 2 | [Groww Help — What are DP charges?](https://groww.in/help/stocks,-f&o,-ipo-&-mtf/sx-margin/what-are-dp-charges-depository-participant-charges-1) | Explainer link 2: DP charge split, waiver below ₹100 |
| 3 | [Groww Help — Where can I see the fees I've been charged?](https://groww.in/help/payments-&-withdrawals/payments-charges/where-can-i-see-the-fees-i-ve-been-charged--43) | Where exact charges appear (All Transactions, contract note) |
| 4 | [Groww Help — Charges for mutual fund investments](https://groww.in/help/mutual-funds/searchable/what-are-the-charges-for-mutual-fund-investments--93) | Exit-load explainer (used if fund charges lead) |
| 5 | [Groww Help — Charges for withdrawing/redeeming](https://groww.in/help/mutual-funds/order/are-there-any-charges-for-withdrawing-redeeming) | Exit-load explainer (used if fund charges lead) |
| 6 | [Groww on Google Play](https://play.google.com/store/apps/details?id=com.nextbillion.groww) | The reviews (India store, English, newest first) |

## Limits

- Themes come from weighted keyword rules, not an LLM. That makes them repeatable and explainable, but 2,722 very short or non-English reviews ("ok", "👍", Hinglish) match no theme and are reported separately.
- Most reviews are short praise (78% are 5★), so the ranking uses 1–3★ volume. Ranking by raw volume would put "Ease of use" first every week.
- Charge amounts are a snapshot from Groww's pages on the "Last checked" date. Update `FEES` in `engine/engine.js` if pricing changes.
- In the web prototype, the Notes doc and drafts are kept in your browser. The n8n version writes to a real Google Doc and Gmail.

Facts only, no investment advice. Not affiliated with Groww.
