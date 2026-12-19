# Selfwage — Payroll for one

**Give yourself a real paycheck.** Selfwage splits every client payment the moment it lands — tax reserve, business costs, cushion, and what is actually yours — then tells you how many paychecks ahead you are. Built for solo businesses with lumpy income.

![Selfwage Today dashboard](docs/screenshots/03-today.png)

> Entry for the **AWS Amplify Your Ideas** hackathon · Category: **#commercial-potential** · Deployed on **AWS Amplify** (Basic plan, $0/month) · MIT licensed.

---

## The problem

A solo designer, developer or consultant sees $3,800 land in their account and feels rich. It isn't theirs. A quarter of it belongs to the tax office, a slice pays software and the desk, a slice should soften the next slow month, and the rest is the salary they have been putting off paying themselves. Most tools tell you what you earned *after* the fact; banks show one misleading balance.

Selfwage answers one question the moment money arrives: **how much can I safely pay myself — and for how long?**

## How it works

Every payment runs through the same four-step waterfall, in order:

| Bucket | Rule on a payment of `A` | Example: `$1,000` at 25 / 12 / 8 |
| --- | --- | --- |
| Tax reserve | `A × taxRate` | `$250.00` |
| Business costs | `A × costsRate` | `$120.00` |
| Cushion | `min(A × cushionRate, target − cushion balance)` | `$80.00` |
| **Yours** | whatever remains (including capped cushion overflow) | `$550.00` |

- The split is computed **at the moment a payment is recorded**, and the rates are stored on the payment. Changing your tax rate later never rewrites history.
- “Cushion” stops filling at your target; once it is full, that share flows through to **Yours**.
- Logged expenses are paid from the **costs** bucket; a shortfall is shown honestly and refilled by the costs share of new payments.
- **Payday runway:** with your target paycheck and payday rhythm (weekly / biweekly / monthly), Selfwage computes the date you are *paid through* — e.g. “Paid through Jan 25, 2027 · 2 paychecks ahead”.
- **Tax calendar:** statutory filing dates for your tax system, generated from published rules and moved to the next business day when a date falls on a weekend or holiday. Export them to any calendar as `.ics`. UK dates that fall on a weekend carry HMRC's own early-payment note instead of being moved.
- **Tax payment loop:** record what you paid to the tax office, and the deadline is marked done while your tax reserve goes down.

### Supported tax systems

| System | What is generated | Rate preset starts at |
| --- | --- | --- |
| United States | Form 1040-ES quarterly estimates + Form 1040 | 25% (15.3% SE tax + federal income estimate) |
| United Kingdom | Self Assessment (31 Jan) + payments on account (31 Jul) | 28% |
| South Korea | 종합소득세 (31 May), 부가가치세 확정신고 (25 Jan / 25 Jul), 중간예납 (30 Nov) | 22% |
| Canada | CRA quarterly instalments + T1 return | 25% |
| Australia | PAYG quarterly instalments + annual return | 30% |
| Custom | none — add your own dates | 20% |

All percentages are editable, labelled as starting points, and the Deadlines page cites its sources. Selfwage is a planning aid, **not tax advice**.

## Features

- **Today** — safe-to-pay-yourself figure, “paid through” date, four bucket cards, an interactive split preview, a “needs attention” list (overdue invoices, filing dates, shortfalls, unfunded paychecks) and recent activity.
- **Invoices** — create, edit, send, mark paid, duplicate, delete drafts; print / save as PDF (print stylesheet renders only the invoice); paid stamp; overdue detection; live “when paid, this is how it splits” preview; validation with inline errors.
- **Money** — ledger of payments, expenses, owner's draws and tax payments; 6-month chart (income vs. the part that became yours); CSV export.
- **Deadlines** — next deadline countdown, grouped timeline, past-due and completed sections, custom deadlines, tax payment recording, `.ics` export.
- **Settings** — business profile, currency (11 currencies incl. zero-decimal KRW/JPY), split rules with a live “Yours %” summary, payday settings, JSON backup / import with validation, sample studio, clear/reset.
- **Local-first & private** — zero network calls, zero accounts, zero trackers. State is one JSON document in `localStorage`; corrupted storage is backed up and recovered from.
- **Responsive & accessible** — desktop sidebar → mobile bottom tab bar; keyboard-friendly modals with focus trap and Escape; labelled controls; reduced-motion support; print styles.

| Invoices | Deadlines |
| --- | --- |
| ![Invoices](docs/screenshots/05-invoices.png) | ![Deadlines](docs/screenshots/11-calendar.png) |

## Try it locally

There is **no build step and no dependencies**. Serve the `public/` folder with anything:

```bash
cd public
python3 -m http.server 8080
# open http://localhost:8080
```

(Any static server works: `npx serve public`, `caddy file-server`, etc. Opening `index.html` via `file://` will not work because ES modules need HTTP.)

Click **Explore the sample studio** to look around with a fictional designer's data (Mira Chen Design), or **Set up my business** to start with your own numbers.

### Tests

The repository ships a Playwright end-to-end suite (178 checks) that drives the real app in headless Chromium: engine maths, onboarding, empty states, every modal, invoice lifecycle, payday runway, tax calendar for all jurisdictions, `.ics`/CSV/JSON exports, mobile layout, print styles, accessibility smoke and **zero console errors**.

```bash
pip install playwright && playwright install chromium
python3 tests/e2e.py
```

## Architecture

Everything is plain HTML, CSS and ES modules — no framework, no bundler, no runtime dependencies.

```
amplify.jsonc                 # AWS Amplify (Gen 3) config: static output → public/
LICENSE                       # MIT (OSI-approved open source license)
migrations/
  20261219000000_selfwage_init.sql   # optional Amplify backend schema (Postgres + RLS)
public/
  index.html                  # app shell (sidebar, mobile tab bar, view mount)
  styles.css                  # design tokens + components + responsive + print styles
  manifest.webmanifest, favicon.svg, icon-192.png, icon-512.png
  js/
    app.js                    # hash router + bootstrap
    store.js                  # state, localStorage persistence, actions
    engine.js                 # pure maths: waterfall, balances, paydays, CSV, ICS, import
    taxrules.js               # jurisdiction presets + deadline rules (pure, cited)
    deadlines.js              # merges statutory + custom deadlines and done state
    format.js                 # money / date helpers (no timezone drift)
    icons.js                  # inline SVG icons
    ui.js                     # DOM helper, toasts, modal dialogs, downloads
    actions.js                # modal flows: pay yourself, mark paid, expense, tax, ...
    sample.js                 # evergreen sample studio data
    views/                    # today, invoices (list/detail/composer), money, calendar, settings, welcome
tests/
  e2e.py                      # Playwright end-to-end + engine tests
docs/screenshots/             # README images
```

Design decisions worth knowing:

- **Pure engine.** `engine.js` and `taxrules.js` are side-effect free, so every calculation (rounding, cushion cap, payday dates, business-day shifting) is unit-tested in the browser during the E2E run.
- **Dates as `YYYY-MM-DD` local calendar dates.** No UTC drift; `daysBetween` uses UTC arithmetic internally.
- **Money rounding per currency.** Two-decimal or zero-decimal (KRW/JPY), with the owner's share absorbing any rounding remainder so a split always sums exactly to the payment.
- **Snapshot rates on each payment.** `split: { tax, costs, cushion, owner, rates }` is stored per payment.
- **Hash routing** (`#/today`, `#/invoices`, `#/invoices/new`, `#/invoices/:id`, `#/money`, `#/calendar`, `#/settings`) so static hosting needs no rewrite rules.
- **DOM built with `textContent`, never raw HTML for user data** — only static icon markup uses `innerHTML`.

## Deploy to AWS Amplify

Selfwage deploys as a static site on the new **AWS Amplify (Gen 3)** Basic plan.

Prerequisites (one-time):

1. A builder profile at [builder.aws.com](https://builder.aws.com) and an AWS account (Free Tier terms apply; a credit card may be requested at sign-up, but an AWS account does not auto-convert to paid).
2. Latest **AWS CLI v2** (includes `aws amplifygen3` and `aws agent-toolkit`) and **Node.js 24+** (required by the CLI).
3. Sign in: `aws login` (opens the browser), then confirm with `aws sts get-caller-identity`.
4. Install the Amplify skill for your coding agent, as the hackathon requires:

```bash
aws agent-toolkit add-skill --skill-name aws-amplify
```

Deploy (agent or by hand):

```bash
# preview  → https://preview-xxxx--selfwage.amplify.app
aws amplifygen3 deploy --app selfwage --yes

# production → https://selfwage.amplify.app (or the URL printed)
aws amplifygen3 deploy --env production --app selfwage --yes
```

`amplify.jsonc` tells Amplify there is nothing to install or build and that the site is in `public/`:

```jsonc
{
  "name": "selfwage",
  "deploy": {
    "install": "echo \"selfwage: static site, no dependencies to install\"",
    "build": "echo \"selfwage: static site, nothing to build\"",
    "output_directory": "public"
  },
  "env": { "preview": {}, "production": {} }
}
```

If the build commands ever misbehave on the build service, upload the already-static folder directly:

```bash
aws amplifygen3 deploy --prebuilt public --app selfwage --env production
```

### What it costs

**$0/month** on the Amplify **Basic** plan. Basic includes 1M CDN requests, 100 GB data transfer, 5 vCPU-hours of build/server compute and 400 GB-hours of memory per month, with **no overage billing**: reaching an allowance pauses things instead of charging you. Selfwage is a static site, so it uses none of the backend allowance (Basic also includes one backend with 100 BCU-hours and up to 1 GB-month of database storage per branch if you add one later). Access logs shipped to CloudWatch and upgrading to Pro ($20/month) are the things that could cost money — leave both off.

### Optional: sign-in + sync on the Amplify backend

The new Amplify backend is PostgreSQL 17 + Better Auth + a PostgREST-compatible Data API with row-level security. `migrations/20261219000000_selfwage_init.sql` defines the full schema (`profiles`, `invoices`, `ledger_entries`, `deadline_marks`, `custom_deadlines`), each table private to its owner with `owner_id = (select auth.uid())` RLS policies. To turn it on:

```bash
aws amplifygen3 local backend add      # adds a "backend" block + migrations/ support
aws amplifygen3 local run              # optional: run backend + app locally (Docker/Finch)
aws amplifygen3 deploy                 # applies the migration in preview first
aws amplifygen3 deploy --env production
```

The static build does not include a backend block, so nothing above runs unless you add it. Wire the shipped UI to the data API with the official client SDK, `@aws-amplifygen3/backend-client-js` (see the Amplify docs: “Deploy with AI coding agents” and “Data API”).

## Privacy

No accounts, no bank connections, no analytics, no third-party requests. All data stays in your browser under the `localStorage` key `selfwage.v1`. Use **Settings → Data & backup** to export a JSON backup (and import it on another browser) or a CSV ledger.

## Limitations

- Selfwage does not file taxes, move money or connect to banks. Percentages and filing dates are planning aids — confirm them with your tax authority or accountant.
- Data is per-browser; there is no sync until you turn on the optional Amplify backend.
- Lunar holidays (Seollal, Chuseok) are not embedded in the Korean calendar rules; none of the four core deadlines falls on them.

## License

[MIT](LICENSE) © 2026 Jeonghwan Park
