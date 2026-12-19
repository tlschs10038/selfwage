#!/usr/bin/env python3
"""
Selfwage — local end-to-end test suite (Playwright, Python).

Runs the static app with Python's http.server, drives it in headless Chromium
and checks:
  1. the pure calculation engine (rounding, waterfall, paydays, deadlines)
  2. every main user flow (onboarding, invoices, payments, expenses, payday,
     deadlines, settings, backup/restore, reset)
  3. mobile layout, print styles, persistence and corrupted-storage recovery
  4. zero browser console errors or warnings throughout

Usage:
    python3 tests/e2e.py            # from the app/ folder
Environment:
    CHROMIUM_PATH   optional path to a Chromium/headless_shell binary
    LD_LIBRARY_PATH may need a sysroot on minimal Linux boxes
"""

import json
import os
import subprocess
import sys
import time

from playwright.sync_api import sync_playwright

APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUBLIC_DIR = os.path.join(APP_DIR, "public")
PORT = 4319
URL = f"http://127.0.0.1:{PORT}/index.html"

PASSED = []
FAILED = []


def check(name, condition, detail=""):
    if condition:
        PASSED.append(name)
        print(f"  ok   {name}")
    else:
        FAILED.append((name, detail))
        print(f"  FAIL {name} {detail}")


def find_chromium():
    env = os.environ.get("CHROMIUM_PATH")
    if env and os.path.exists(env):
        return env
    candidates = [
        os.path.expanduser("~/.cache/ms-playwright/chromium_headless_shell-1148/chrome-linux/headless_shell"),
        os.path.expanduser("~/.cache/ms-playwright/chromium-1148/chrome-linux/chrome"),
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
        "/usr/bin/google-chrome",
    ]
    for c in candidates:
        if os.path.exists(c):
            return c
    return None


class Session:
    def __init__(self, page):
        self.page = page
        self.errors = []
        page.on("console", self._on_console)
        page.on("pageerror", lambda e: self.errors.append(f"pageerror: {e}"))

    def _on_console(self, msg):
        if msg.type in ("error", "warning"):
            self.errors.append(f"console.{msg.type}: {msg.text}")

    def take_errors(self):
        errs = list(self.errors)
        self.errors.clear()
        return errs

    def goto(self, hash_="#/today"):
        self.page.goto(f"{URL}{hash_}", wait_until="networkidle")
        self.page.wait_for_timeout(120)

    def reload(self):
        self.page.reload(wait_until="networkidle")
        self.page.wait_for_timeout(120)

    def clear_storage(self):
        self.page.evaluate("() => { try { localStorage.clear(); } catch (e) {} }")

    def text(self, selector):
        return self.page.locator(selector).first.inner_text().strip()

    def count(self, selector):
        return self.page.locator(selector).count()

    def click_button(self, name, exact=False):
        self.page.get_by_role("button", name=name, exact=exact).first.click()
        self.page.wait_for_timeout(160)

    def toast_text(self):
        self.page.wait_for_timeout(120)
        loc = self.page.locator(".toast").last
        return loc.inner_text() if loc.count() else ""


def engine_tests(s: Session):
    print("\n[1] Engine unit tests (in browser)")
    s.page.goto(URL, wait_until="networkidle")
    res = s.page.evaluate(
        """
        async () => {
          const eng = await import('./js/engine.js');
          const tax = await import('./js/taxrules.js');
          const fmt = await import('./js/format.js');
          const out = {};

          // --- waterfall ---
          const profile = { currency: 'USD', taxRate: 25, costsRate: 12, cushionRate: 8, cushionTarget: 6000 };
          let sp = eng.splitPayment({ amount: 1000, profile, cushionBalance: 0, currency: 'USD' });
          out.split1 = [sp.tax, sp.costs, sp.cushion, sp.owner, sp.cushionCapped];
          sp = eng.splitPayment({ amount: 1000, profile, cushionBalance: 5950, currency: 'USD' });
          out.splitCap = [sp.tax, sp.costs, sp.cushion, sp.owner, sp.cushionCapped];
          out.sumOk = Math.abs(sp.tax + sp.costs + sp.cushion + sp.owner - 1000) < 1e-9;

          // odd rounding: 1 cent and thirds
          sp = eng.splitPayment({ amount: 0.05, profile: { currency: 'USD', taxRate: 33, costsRate: 33, cushionRate: 33, cushionTarget: 100 }, cushionBalance: 0, currency: 'USD' });
          out.odd = [sp.tax, sp.costs, sp.cushion, sp.owner];
          out.oddSum = Math.round((sp.tax + sp.costs + sp.cushion + sp.owner) * 100) / 100;

          // zero-decimal currency
          sp = eng.splitPayment({ amount: 100000, profile: { currency: 'KRW', taxRate: 22, costsRate: 12, cushionRate: 8, cushionTarget: 5000000 }, cushionBalance: 0, currency: 'KRW' });
          out.krw = [sp.tax, sp.costs, sp.cushion, sp.owner];

          // rates over 100 get normalised
          const nr = eng.normalizeRates({ taxRate: 60, costsRate: 60, cushionRate: 60 });
          out.norm = Math.round((nr.tax + nr.costs + nr.cushion + nr.owner) * 100) / 100;

          // --- balances ---
          const state = { profile: { currency: 'USD' }, ledger: [
            { type: 'payment', amount: 1000, split: { tax: 250, costs: 120, cushion: 80, owner: 550 } },
            { type: 'expense', amount: 200 },
            { type: 'draw', amount: 300 },
            { type: 'tax_payment', amount: 50 },
          ] };
          const b = eng.computeBalances(state);
          out.bal = [b.tax, b.costs, b.cushion, b.owner, b.totals.income, b.totals.expenses, b.totals.draws, b.totals.taxPaid];

          // --- paydays ---
          out.next1 = eng.nextPaydayOnOrAfter('2026-12-25', 'monthly', '2026-12-19');
          out.next2 = eng.nextPaydayOnOrAfter('2026-12-25', 'monthly', '2026-12-26');
          out.next3 = eng.nextPaydayOnOrAfter('2026-01-31', 'monthly', '2026-02-01'); // clamps to Feb 28
          out.next4 = eng.nextPaydayOnOrAfter('2026-12-25', 'biweekly', '2026-12-26');
          const rw1 = eng.paydayRunway({ ownerBalance: 5295, payAmount: 2600, anchorISO: '2026-12-25', frequency: 'monthly', todayISO: '2026-12-19' });
          out.rw1 = [rw1.next, rw1.fundedCount, rw1.fundedThrough];
          const rw2 = eng.paydayRunway({ ownerBalance: 500, payAmount: 2600, anchorISO: '2026-12-25', frequency: 'monthly', todayISO: '2026-12-19' });
          out.rw2 = [rw2.fundedCount, rw2.fundedThrough, Math.round(rw2.shortfall * 100) / 100];
          const rw3 = eng.paydayRunway({ ownerBalance: 2600, payAmount: 2600, anchorISO: '2026-12-25', frequency: 'monthly', todayISO: '2026-12-19' });
          out.rw3 = [rw3.fundedCount, rw3.fundedThrough];

          // --- invoices ---
          out.subtotal = eng.invoiceSubtotal({ items: [{ qty: 3, rate: 800 }, { qty: 1, rate: 59.995 }] }, 'USD');
          out.status = [
            eng.invoiceViewStatus({ status: 'draft', dueDate: '2020-01-01' }, '2026-12-19'),
            eng.invoiceViewStatus({ status: 'sent', dueDate: '2020-01-01' }, '2026-12-19'),
            eng.invoiceViewStatus({ status: 'sent', dueDate: '2030-01-01' }, '2026-12-19'),
            eng.invoiceViewStatus({ status: 'paid', dueDate: '2020-01-01' }, '2026-12-19'),
          ];
          out.nextNum = eng.nextInvoiceNumber({ invoices: [{ number: 'INV-2026-018' }, { number: 'INV-2026-007' }] }, 2026);

          // --- deadlines: US ---
          const us = tax.generateDeadlines('US', '2026-12-01', '2028-03-01');
          out.us = us.map(d => d.key + '@' + d.date);
          const uk = tax.generateDeadlines('UK', '2026-12-01', '2028-03-01');
          out.uk = uk.map(d => d.key + '@' + d.date);
          const kr = tax.generateDeadlines('KR', '2026-12-01', '2028-03-01');
          out.kr = kr.map(d => d.key + '@' + d.date);
          const ca = tax.generateDeadlines('CA', '2026-12-01', '2027-06-01');
          out.ca = ca.map(d => d.key + '@' + d.date);
          const au = tax.generateDeadlines('AU', '2026-12-01', '2028-03-01');
          out.au = au.map(d => d.key + '@' + d.date);
          out.customCount = tax.generateDeadlines('CUSTOM', '2026-01-01', '2030-01-01').length;

          // --- ICS ---
          const ics = eng.buildICS(us.slice(0, 2), 'Test');
          out.ics = [ics.startsWith('BEGIN:VCALENDAR'), ics.includes('DTSTART;VALUE=DATE:20270415'), (ics.match(/BEGIN:VEVENT/g) || []).length];

          // --- CSV ---
          const csv = eng.ledgerToCSV({ ledger: [
            { date: '2026-12-03', type: 'payment', memo: 'Acme, "big" job', amount: 3800, split: { tax: 950, costs: 456, cushion: 304, owner: 2090 } },
            { date: '2026-12-04', type: 'expense', memo: 'Font', amount: 180, category: 'Software' },
          ] });
          out.csv = csv.split('\\r\\n');

          // --- format helpers ---
          out.money = [fmt.formatMoney(1234.5, 'USD'), fmt.formatMoney(120000, 'KRW'), fmt.roundMoney(59.995, 'USD'), fmt.parseNumber('1,250.50'), fmt.isValidISODate('2026-02-30'), fmt.isValidISODate('2026-12-19')];
          out.dates = [fmt.daysBetween('2026-12-19', '2027-01-15'), fmt.addMonthsISO('2026-01-31', 1), fmt.addDaysISO('2026-12-31', 1)];

          // --- import validation ---
          out.importBad = eng.validateImportedState({ version: 99 }).ok;
          const okState = eng.emptyState('2026-12-19');
          out.importGood = eng.validateImportedState(JSON.parse(JSON.stringify(okState))).ok;
          out.importNotObj = eng.validateImportedState('nope').ok;

          return out;
        }
        """
    )

    check("split 1000 -> 250/120/80/550", res["split1"] == [250, 120, 80, 550, False], str(res["split1"]))
    check("cushion caps at target and overflow goes to owner", res["splitCap"] == [250, 120, 50, 580, True], str(res["splitCap"]))
    check("split sums exactly to the payment", res["sumOk"] is True, str(res["sumOk"]))
    check("odd cents never lose a cent", res["oddSum"] == 0.05, str(res["odd"]) + str(res["oddSum"]))
    check("KRW has no decimals", res["krw"] == [22000, 12000, 8000, 58000], str(res["krw"]))
    check("rates over 100% are normalised to 100%", res["norm"] == 100, str(res["norm"]))
    check("balances: tax 200, costs -80, cushion 80, owner 250", res["bal"][:4] == [200, -80, 80, 250], str(res["bal"]))
    check("balances totals", res["bal"][4:] == [1000, 200, 300, 50], str(res["bal"][4:]))
    check("monthly payday on or after anchor", res["next1"] == "2026-12-25", str(res["next1"]))
    check("monthly payday steps to next month", res["next2"] == "2027-01-25", str(res["next2"]))
    check("month-end anchor clamps (Jan 31 -> Feb 28)", res["next3"] == "2026-02-28", str(res["next3"]))
    check("biweekly payday steps 14 days", res["next4"] == "2027-01-08", str(res["next4"]))
    check("runway: 5295 / 2600 -> paid through Jan 25 (2 ahead)", res["rw1"] == ["2026-12-25", 2, "2027-01-25"], str(res["rw1"]))
    check("runway: shortfall when under target", res["rw2"] == [0, None, 2100], str(res["rw2"]))
    check("runway: exact target funds one paycheck", res["rw3"] == [1, "2026-12-25"], str(res["rw3"]))
    check("invoice subtotal rounds each line", abs(res["subtotal"] - 2459.99) < 1e-9 or abs(res["subtotal"] - 2460.0) < 1e-9, str(res["subtotal"]))
    check("invoice statuses: draft/overdue/sent/paid", res["status"] == ["draft", "overdue", "sent", "paid"], str(res["status"]))
    check("next invoice number increments max", res["nextNum"] == "INV-2026-019", str(res["nextNum"]))

    us = dict(k.split("@") for k in res["us"])
    check("US 2027 Q1 Apr 15", us.get("US-es1-2027") == "2027-04-15", str(us.get("US-es1-2027")))
    check("US 2027 Q2 Jun 15", us.get("US-es2-2027") == "2027-06-15", str(us.get("US-es2-2027")))
    check("US 2027 Q3 Sep 15", us.get("US-es3-2027") == "2027-09-15", str(us.get("US-es3-2027")))
    check("US 2027 Q4 slips to Jan 18 2028 (Sat + MLK)", us.get("US-es4-2027") == "2028-01-18", str(us.get("US-es4-2027")))
    check("US 2026 Q4 Jan 15 2027", us.get("US-es4-2026") == "2027-01-15", str(us.get("US-es4-2026")))
    check("US annual return Apr 15 2027 for 2026", us.get("US-return-2026") == "2027-04-15", str(us.get("US-return-2026")))

    uk = dict(k.split("@") for k in res["uk"])
    check("UK Self Assessment 31 Jan 2027", uk.get("UK-sa-2026") == "2027-01-31", str(uk.get("UK-sa-2026")))
    check("UK second payment on account 31 Jul 2027", uk.get("UK-poa2-2026") == "2027-07-31", str(uk.get("UK-poa2-2026")))

    kr = dict(k.split("@") for k in res["kr"])
    check("KR VAT 2nd half 25 Jan 2027", kr.get("KR-vat2-2027") == "2027-01-25", str(kr.get("KR-vat2-2027")))
    check("KR income tax 31 May 2027", kr.get("KR-income-2027") == "2027-05-31", str(kr.get("KR-income-2027")))
    check("KR VAT 1st half 25 Jul (Sun) -> 26 Jul 2027", kr.get("KR-vat1-2027") == "2027-07-26", str(kr.get("KR-vat1-2027")))
    check("KR mid-year prepayment 30 Nov 2027", kr.get("KR-prepay-2027") == "2027-11-30", str(kr.get("KR-prepay-2027")))

    ca = dict(k.split("@") for k in res["ca"])
    check("CA instalment 15 Mar 2027", ca.get("CA-inst1-2027") == "2027-03-15", str(ca.get("CA-inst1-2027")))
    check("CA T1 return 30 Apr 2027", ca.get("CA-t1-2027") == "2027-04-30", str(ca.get("CA-t1-2027")))

    au = dict(k.split("@") for k in res["au"])
    check("AU PAYG 28 Oct 2027", au.get("AU-q1-2027") == "2027-10-28", str(au.get("AU-q1-2027")))
    check("AU return 31 Oct (Sun) -> 1 Nov 2027", au.get("AU-return-2027") == "2027-11-01", str(au.get("AU-return-2027")))
    check("CUSTOM jurisdiction has no generated dates", res["customCount"] == 0, str(res["customCount"]))

    check("ICS export structure", res["ics"] == [True, True, 2], str(res["ics"]))
    check("CSV header + quoted memo + expense row", res["csv"][0].startswith("date,type,description") and '"Acme, ""big"" job"' in res["csv"][1] and res["csv"][2].startswith("2026-12-04,expense,Font [Software]"), str(res["csv"]))
    check("formatMoney USD/KRW + rounding + parse", res["money"][0] == "$1,234.50" and res["money"][1] == "₩120,000" and res["money"][2] == 60.0 and res["money"][3] == 1250.5 and res["money"][4] is False and res["money"][5] is True, str(res["money"]))
    check("date math", res["dates"] == [27, "2026-02-28", "2027-01-01"], str(res["dates"]))
    check("import validation rejects bad, accepts good", res["importBad"] is False and res["importGood"] is True and res["importNotObj"] is False, str(res["importBad"]) + str(res["importGood"]))
    check("engine tests: no console errors", s.take_errors() == [], "")


def onboarding_flow(browser):
    print("\n[2] Onboarding + empty states")
    ctx = browser.new_context(viewport={"width": 1440, "height": 960}, accept_downloads=True)
    page = ctx.new_page()
    s = Session(page)
    page.goto(URL, wait_until="networkidle")
    s.clear_storage()
    s.reload()

    check("welcome shows hero title", s.text("h1") == "Give yourself a real paycheck.")
    check("welcome has setup + sample buttons", s.count("button:has-text('Set up my business')") == 1 and s.count("button:has-text('Explore the sample studio')") == 1)

    s.click_button("Set up my business")
    check("setup modal opens", s.count(".modal") == 1 and s.text(".modal-title") == "Set up your business")

    # submit empty -> validation
    s.click_button("Start using Selfwage")
    check("setup validates empty name", s.count(".modal .form-error:not([hidden])") == 1 and "Add your name" in s.text(".modal .form-error"))

    # fill: Korean jurisdiction auto-applies KRW + 22/12/8
    page.fill("#ob-owner", "Jiwoo Han")
    page.fill("#ob-biz", "Han Studio")
    page.select_option("#ob-jur", "KR")
    page.wait_for_timeout(100)
    vals = page.evaluate("() => [document.querySelector('#ob-currency').value, document.querySelector('#ob-tax').value, document.querySelector('#ob-costs').value, document.querySelector('#ob-cushion').value, document.querySelector('#ob-yours') ? '' : '']")
    check("KR preset applies KRW + 22/12/8", vals[:4] == ["KRW", "22", "12", "8"], str(vals))
    check("ob-yours shows 58%", "58%" in s.text(".ob-yours"), s.text(".ob-yours"))
    page.fill("#ob-pay", "2500000")
    page.fill("#ob-target", "3000000")
    s.click_button("Start using Selfwage")
    page.wait_for_timeout(300)

    check("onboarding lands on Today", "#/today" in page.url and s.text(".page-title") == "Today")
    check("empty hero shows ₩0", s.text(".hero-amount") == "₩0", s.text(".hero-amount"))
    check("empty hero explains unfunded paycheck", "fact" not in s.text(".hero-status") and ("isn’t funded yet" in s.text(".hero-status") or "Set a target" in s.text(".hero-status")), s.text(".hero-status"))
    check("brand-new banner shown", s.count(".empty-banner") == 1)
    check("pay yourself disabled at zero", page.locator(".hero .btn-primary").is_disabled())

    # click-through from the empty banner lands on the composer
    page.click("a.btn:has-text('Create an invoice')")
    page.wait_for_timeout(250)
    check("empty banner CTA opens composer", "#/invoices/new" in page.url and s.text(".page-title") == "New invoice", page.url)
    # Invoices empty state
    s.goto("#/invoices")
    check("empty invoices page", s.text(".empty-title") == "No invoices yet", s.text(".empty-title") if s.count(".empty-title") else "none")
    # Money empty state
    s.goto("#/money")
    check("empty money page", s.text(".empty-title") == "No money has moved yet")
    # Calendar for KR
    s.goto("#/calendar")
    dl_titles = s.text(".dl-hero-title")
    kr_dates = page.locator(".dl-item .dl-title").all_inner_texts()
    check("KR calendar generated", s.count(".dl-item") >= 4 and any("종합소득세" in t for t in kr_dates), dl_titles[:60])
    check("KR hero deadline visible", "종합소득세" in dl_titles or "부가가치세" in dl_titles, dl_titles[:80])
    # Settings shows KRW + KR
    s.goto("#/settings")
    check("settings currencies reflect KRW/KR", page.locator("#set-currency").input_value() == "KRW" and page.locator("#set-jur").input_value() == "KR", "")

    # Corrupted storage recovery
    page.evaluate("() => localStorage.setItem('selfwage.v1', '{not json')")
    s.reload()
    check("corrupted storage -> welcome + repair copy kept", s.count("h1:has-text('Give yourself a real paycheck.')") == 1 and page.evaluate("() => !!localStorage.getItem('selfwage.v1.corrupt')"))
    # error toast
    check("corrupted storage toast shown", s.count(".toast--error") >= 1)

    errs = s.take_errors()
    check("onboarding: no console errors", errs == [], str(errs))
    ctx.close()


def sample_flows(browser):
    print("\n[3] Sample studio — Today, split preview, pay yourself")
    ctx = browser.new_context(viewport={"width": 1440, "height": 960}, accept_downloads=True)
    page = ctx.new_page()
    s = Session(page)
    page.goto(URL, wait_until="networkidle")
    s.clear_storage()
    s.reload()
    s.click_button("Explore the sample studio")
    page.wait_for_timeout(300)

    check("sample: land on Today", "#/today" in page.url)
    check("sample hero = $5,295.00", s.text(".hero-amount") == "$5,295.00", s.text(".hero-amount"))
    check("sample status paid through Jan 25, 2027", "Paid through Jan 25, 2027" in s.text(".hero-status") and "2 paychecks ahead" in s.text(".hero-status"), s.text(".hero-status"))
    vals = page.locator(".bucket-value").all_inner_texts()
    check("bucket values", vals == ["$3,225.00", "$1,088.01", "$1,032.00", "$5,295.00"], str(vals))
    check("sample pill", s.count(".pill--sample") == 1)
    att = page.locator(".attention-title").all_inner_texts()
    check("attention lists overdue invoice + tax deadline", any("overdue" in t.lower() for t in att) and any("estimated tax" in t.lower() for t in att), str(att))

    # split preview
    page.fill("#split-amount", "2000")
    page.wait_for_timeout(150)
    rows = page.locator(".playground .split-row-value").all_inner_texts()
    joined = " | ".join(rows)
    check("playground splits 2000 -> 500/240/160/1100", "500.00" in rows[0] and "240.00" in rows[1] and "160.00" in rows[2] and "1,100.00" in rows[3], joined)
    page.click(".quick-amounts .chip-btn >> nth=2")
    check("quick amount 2,500 works", page.locator("#split-amount").input_value() == "2500")

    # pay yourself
    s.click_button("Pay yourself")
    check("pay modal opens", s.count(".modal") == 1 and s.text(".modal-title") == "Pay yourself")
    default_amt = page.locator("#pay-amount").input_value()
    check("default paycheck = 2,600", default_amt == "2600", default_amt)
    check("preview shows paid through Dec 25 after paycheck", "Dec 25, 2026" in s.text(".modal .preview-box"), s.text(".modal .preview-box").replace("\n", " "))
    page.fill("#pay-amount", "99999")
    page.wait_for_timeout(120)
    page.locator(".modal-footer .btn-primary").click()
    page.wait_for_timeout(150)
    check("cannot pay more than yours", s.count(".modal .form-error:not([hidden])") == 1, "")
    check("modal stays open on validation error", s.count(".modal") == 1)
    page.fill("#pay-amount", "2600")
    page.wait_for_timeout(100)
    page.locator(".modal-footer .btn-primary").click()
    page.wait_for_timeout(400)
    check("after paycheck hero = $2,695.00", s.text(".hero-amount") == "$2,695.00", s.text(".hero-amount"))
    check("after paycheck: 1 paycheck ahead (Dec 25)", "Paid through Dec 25, 2026" in s.text(".hero-status") and "1 paycheck ahead" in s.text(".hero-status"), s.text(".hero-status"))
    check("draw appears in recent activity", "Owner paycheck" in s.text(".list-card .ledger-row:first-child"), s.text(".list-card .ledger-row:first-child")[:120])

    # persistence across reload
    s.reload()
    check("persisted after reload", s.text(".hero-amount") == "$2,695.00", s.text(".hero-amount"))

    # money page consistency
    s.goto("#/money")
    stats = page.locator(".stat-value").all_inner_texts()
    check("money stats after paycheck", stats[0] == "$12,900.00" and stats[2] == "$4,400.00" and stats[3] == "$0.00", str(stats))
    check("money chart has bars", s.count(".chart-bar") == 6 and s.count(".chart-bar:not(.chart-bar--zero)") >= 2, str(s.count(".chart-bar:not(.chart-bar--zero)")))

    # CSV download
    with page.expect_download() as dl:
        s.click_button("Export CSV")
    d = dl.value
    path = d.path()
    content = open(path, encoding="utf-8").read() if path else ""
    check("CSV export downloads with content", d.suggested_filename.startswith("selfwage-ledger-") and "date,type,description" in content and "owner_draw" in content, d.suggested_filename)

    errs = s.take_errors()
    check("today flows: no console errors", errs == [], str(errs))
    ctx.close()


def invoice_flows(browser):
    print("\n[4] Invoice flows — list, composer, validation, pay, duplicate, delete")
    ctx = browser.new_context(viewport={"width": 1440, "height": 960}, accept_downloads=True)
    page = ctx.new_page()
    s = Session(page)
    page.goto(URL, wait_until="networkidle")
    s.clear_storage()
    s.reload()
    s.click_button("Explore the sample studio")
    page.wait_for_timeout(300)

    s.goto("#/invoices")
    check("invoice list shows 7 rows", s.count(".invoice-row--link") == 7, str(s.count(".invoice-row--link")))
    stat = page.locator(".stat-value").all_inner_texts()
    check("invoice stats", stat == ["$5,800.00", "$1,600.00", "$12,900.00", "1"], str(stat))
    first_row = s.text(".invoice-row--link")
    check("overdue invoice sorted first", "INV-2026-017" in first_row and "Overdue" in first_row, first_row[:80])

    # filter tabs
    page.locator(".segmented-btn:has-text('Overdue')").click()
    check("overdue filter shows 1", s.count(".invoice-row--link") == 1)
    page.locator(".segmented-btn:has-text('Paid')").click()
    check("paid filter shows 4", s.count(".invoice-row--link") == 4)
    page.locator(".segmented-btn:has-text('All')").click()
    check("all filter shows 7", s.count(".invoice-row--link") == 7)

    # detail: draft -> mark sent
    s.goto("#/invoices/inv_sample_18")
    check("detail shows draft invoice", "INV-2026-018" in s.text("h1") and "Draft" in s.text("h1"))
    check("draft has mark-as-sent action", s.count("button:has-text('Mark as sent')") == 1)
    s.click_button("Mark as sent")
    check("draft turned into Sent", "Sent" in s.text("h1"))

    # edit
    page.click("a:has-text('Edit')")
    page.wait_for_timeout(250)
    check("edit composer prefilled", page.locator("#inv-client").input_value() == "Field Notes Co." and page.locator(".item-desc").first.input_value() == "Editorial layout system", "")
    page.fill("#inv-client", "Field Notes Co. (edited)")
    page.locator(".modal, .form-actions").first.wait_for(state="visible")
    page.click(".form-actions .btn-ghost")
    page.wait_for_timeout(300)
    check("edit saved and returns to detail", "Field Notes Co. (edited)" in page.locator(".invoice-doc").inner_text(), page.locator(".invoice-doc").inner_text()[:80].replace("\n", " "))

    # duplicate -> delete
    s.click_button("Duplicate")
    page.wait_for_timeout(300)
    check("duplicate creates a new draft", "#/invoices/" in page.url and "Draft" in s.text("h1") and "INV-2026-019" in s.text("h1"), s.text("h1"))
    s.click_button("Delete")
    check("delete asks for confirmation", s.count(".modal") == 1 and "Delete this invoice?" in s.text(".modal-title"))
    page.locator(".modal-footer .btn-danger").click()
    page.wait_for_timeout(400)
    check("after delete back on list with 7 invoices", "#/invoices" in page.url and s.count(".invoice-row--link") == 7, page.url)

    # new invoice: validation first
    page.click("a.btn:has-text('New invoice')")
    page.wait_for_timeout(250)
    check("composer opens with next number", page.locator("#inv-number").input_value() == "INV-2026-019", page.locator("#inv-number").input_value())
    page.locator(".form-actions .btn-primary").click()
    page.wait_for_timeout(200)
    check("composer shows validation summary", s.count(".form-error--summary:not([hidden])") == 1 and "Client name is required" in s.text(".form-error--summary"), s.text(".form-error--summary"))
    check("client field marked invalid", page.locator("#inv-client").get_attribute("aria-invalid") == "true")

    page.fill("#inv-client", "Acme Robotics")
    page.fill("#inv-email", "billing@acme.example")
    page.locator(".item-desc").first.fill("Landing page redesign")
    page.locator(".item-qty").first.fill("2")
    page.locator(".item-rate").first.fill("1200")
    page.wait_for_timeout(150)
    check("line amount updates", page.locator(".item-amount").first.inner_text() == "$2,400.00", page.locator(".item-amount").first.inner_text())
    check("composer total updates", s.text(".composer-total-value") == "$2,400.00", s.text(".composer-total-value"))
    # add second row and remove it
    page.click("button:has-text('Add line item')")
    check("second line added", s.count(".items-body .item-row") == 2, str(s.count(".items-body .item-row")))
    page.locator(".item-remove").nth(1).click()
    check("second line removed", s.count(".items-body .item-row") == 1)

    page.locator(".form-actions .btn-primary").click()
    page.wait_for_timeout(400)
    check("save & send lands on detail as Sent", "#/invoices/" in page.url and "Sent" in s.text("h1") and "INV-2026-019" in s.text("h1"), s.text("h1"))
    check("invoice doc total is $2,400.00", "$2,400.00" in s.text(".doc-total"), s.text(".doc-total"))
    check("when-paid preview panel visible", "When this invoice is paid" in s.text(".split-panel"), "")
    check("preview split 25% tax = 600", "$600.00" in s.text(".split-panel"), s.text(".split-panel")[:200])

    # mark as paid
    s.click_button("Mark as paid")
    check("mark-paid modal shows amount", s.count(".modal") == 1 and "$2,400.00" in s.text(".paid-amount-banner"), s.text(".paid-amount-banner"))
    check("mark-paid preview shows Yours $1,320.00", "$1,320.00" in s.text(".modal .preview-box"), s.text(".modal .preview-box")[:300].replace("\n", " "))
    page.locator(".modal-footer .btn-primary").click()
    page.wait_for_timeout(500)
    check("paid status on detail with stamp", "Paid" in s.text("h1") and s.count(".paid-stamp") == 1)
    check("payment split recorded on invoice", "How this payment was split" in s.text(".split-panel"), "")
    check("paid invoice cannot be deleted (no Delete button)", s.count("button:has-text('Delete')") == 0)
    check("paid invoice has no Edit link", s.count("a:has-text('Edit')") == 0)
    doc_text = page.locator(".invoice-doc").inner_text()
    check("doc shows paid stamp date", "PAID" in doc_text.upper())

    # back to today: buckets reflect payment
    s.goto("#/today")
    vals = page.locator(".bucket-value").all_inner_texts()
    # tax 3225+600=3825, costs 1088.01+288=1376.01, cushion 1032+192=1224, owner 5295+1320=6615
    check("buckets after new payment", vals == ["$3,825.00", "$1,376.01", "$1,224.00", "$6,615.00"], str(vals))
    check("today hero updated to $6,615.00", s.text(".hero-amount") == "$6,615.00", s.text(".hero-amount"))
    check("attention overdue count drops to 1 invoice", "1 invoice overdue" in " ".join(page.locator(".attention-title").all_inner_texts()), str(page.locator(".attention-title").all_inner_texts()))

    # print styles
    s.goto("#/invoices/inv_sample_18")
    page.emulate_media(media="print")
    disp_sidebar = page.evaluate("() => getComputedStyle(document.querySelector('.sidebar')).display")
    disp_doc = page.evaluate("() => getComputedStyle(document.querySelector('.invoice-doc')).display")
    page.emulate_media(media="screen")
    check("print media hides chrome and keeps invoice", disp_sidebar == "none" and disp_doc != "none", f"{disp_sidebar}/{disp_doc}")

    errs = s.take_errors()
    check("invoice flows: no console errors", errs == [], str(errs))
    ctx.close()


def money_calendar_settings_flows(browser):
    print("\n[5] Money, deadlines and settings flows")
    ctx = browser.new_context(viewport={"width": 1440, "height": 960}, accept_downloads=True)
    page = ctx.new_page()
    s = Session(page)
    page.goto(URL, wait_until="networkidle")
    s.clear_storage()
    s.reload()
    s.click_button("Explore the sample studio")
    page.wait_for_timeout(300)

    # ---- record payment (no invoice)
    s.goto("#/money")
    s.click_button("Record payment")
    check("income modal opens", s.text(".modal-title") == "Record a payment")
    page.fill("#ri-amount", "1000")
    page.fill("#ri-memo", "Consulting call")
    page.wait_for_timeout(120)
    check("income preview split 250/120/80/550", "550.00" in s.text(".modal .preview-box") and "250.00" in s.text(".modal .preview-box"), s.text(".modal .preview-box")[:200].replace("\n", " "))
    page.locator(".modal-footer .btn-primary").click()
    page.wait_for_timeout(400)
    check("income recorded in ledger", "Consulting call" in s.text(".ledger-row:first-child"), s.text(".ledger-row:first-child")[:120])

    # ---- record expense
    s.click_button("Record expense")
    page.fill("#re-memo", "Domain renewal")
    page.fill("#re-amount", "2000")  # more than the costs bucket -> shortfall warning
    page.wait_for_timeout(120)
    check("expense preview warns on shortfall", s.count(".modal .preview-note--warn") == 1, "")
    page.fill("#re-amount", "45")
    page.wait_for_timeout(100)
    page.select_option("#re-cat", "Software")
    page.locator(".modal-footer .btn-primary").click()
    page.wait_for_timeout(400)
    check("expense recorded", "Domain renewal" in s.text(".ledger-row:first-child") and "Software" in s.text(".ledger-row:first-child"), s.text(".ledger-row:first-child")[:140])
    page.locator(".segmented-btn:has-text('Expenses')").click()
    check("expense filter shows 4", s.count(".ledger-row") == 4, str(s.count(".ledger-row")))
    page.locator(".segmented-btn:has-text('Paychecks')").click()
    check("paycheck filter shows 1", s.count(".ledger-row") == 1, str(s.count(".ledger-row")))
    page.locator(".segmented-btn:has-text('All')").click()

    # ---- deadlines
    s.goto("#/calendar")
    hero_title = s.text(".dl-hero-title")
    check("US next deadline is Q4 estimated tax", "Q4 estimated tax" in hero_title and "2026" in hero_title, hero_title)
    check("no pre-setup deadlines shown as overdue", s.count(".dl-item.is-overdue") == 0, str(s.count(".dl-item.is-overdue")))
    check("hero shows 27 days to go", s.text(".dl-hero-num") == "27" and "days to go" in s.text(".dl-hero-unit").lower(), s.text(".dl-hero-num") + " " + s.text(".dl-hero-unit"))
    check("tax reserve pill shown", "$3,475.00" in s.text(".dl-hero-foot"), s.text(".dl-hero-foot")[:100])

    # record tax payment
    s.click_button("Record tax payment")
    check("tax modal default amount = reserve", page.locator("#tp-amount").input_value() == "3475", page.locator("#tp-amount").input_value())
    page.fill("#tp-amount", "1000")
    page.wait_for_timeout(100)
    check("tax modal preview after payment = 2,475", "2,475.00" in s.text(".modal .preview-box"), s.text(".modal .preview-box")[:120].replace("\n", " "))
    page.locator(".modal-footer .btn-primary").click()
    page.wait_for_timeout(400)
    check("tax payment marks deadline done", s.count(".dl-list--done .dl-item") == 1 and "Done" in s.text(".dl-list--done .dl-item"), s.text(".dl-list--done .dl-item")[:120].replace("\n", " "))
    check("next hero is now the April filing", "Federal tax return" in s.text(".dl-hero-title"), s.text(".dl-hero-title"))

    # undo
    page.locator(".dl-list--done .dl-item button:has-text('Undo')").click()
    page.wait_for_timeout(300)
    check("undo restores the deadline", s.count(".dl-list--done .dl-item") == 0 and "Q4 estimated tax" in s.text(".dl-hero-title"), s.text(".dl-hero-title"))

    # add custom deadline
    s.click_button("Add deadline")
    page.fill("#ad-title", "Business licence renewal")
    page.fill("#ad-date", "2027-01-05")
    page.fill("#ad-note", "City hall portal")
    page.locator(".modal-footer .btn-primary").click()
    page.wait_for_timeout(350)
    titles = page.locator(".dl-title").all_inner_texts()
    check("custom deadline added to timeline", "Business licence renewal" in titles and any("custom" in t.lower() for t in page.locator(".dl-chip").all_inner_texts()), str(titles[:4]))
    check("custom deadline is now the next one", "Business licence renewal" in s.text(".dl-hero-title"), s.text(".dl-hero-title"))

    # ICS download
    with page.expect_download() as dl:
        s.click_button("Download .ics")
    d = dl.value
    raw = open(d.path(), encoding="utf-8").read() if d.path() else ""
    check("ICS downloads with events", d.suggested_filename.endswith(".ics") and "BEGIN:VCALENDAR" in raw and "Business licence renewal" in raw and raw.count("BEGIN:VEVENT") >= 5, d.suggested_filename)

    # delete the custom deadline
    page.locator(".dl-hero").wait_for()
    # find the custom item's delete button (last item in the first group is not guaranteed; use aria-label)
    page.click("button[aria-label='Delete Business licence renewal']")
    page.wait_for_timeout(200)
    page.locator(".modal-footer .btn-danger").click()
    page.wait_for_timeout(350)
    check("custom deadline deleted", "Business licence renewal" not in " ".join(page.locator(".dl-title").all_inner_texts()), "")

    # ---- settings: split rules validation
    s.goto("#/settings")
    page.fill("#set-tax", "70")
    page.fill("#set-costs", "30")
    page.fill("#set-cushion", "20")
    page.wait_for_timeout(120)
    check("split summary flags >100%", s.count(".pct-summary-warn") == 1 and s.text(".pct-summary-value") == "-20%", s.text(".pct-summary").replace("\n", " "))
    page.locator("button:has-text('Save split rules')").click()
    check("saving invalid split shows error", s.count(".form-error:not([hidden])") >= 1 and "cannot add up" in page.locator(".form-error:not([hidden])").last.inner_text(), "")
    page.fill("#set-tax", "30")
    page.fill("#set-costs", "10")
    page.fill("#set-cushion", "10")
    page.wait_for_timeout(100)
    check("split summary shows yours 50%", s.text(".pct-summary-value") == "50%", s.text(".pct-summary-value"))
    page.locator("button:has-text('Save split rules')").click()
    page.wait_for_timeout(300)
    check("split rules saved toast", "Split rules saved" in s.toast_text(), s.toast_text())

    # jurisdiction change: suggestion box
    page.select_option("#set-jur", "UK")
    page.wait_for_timeout(120)
    check("UK suggestion box appears", s.count(".suggest-box:not([hidden])") == 1 and "GBP" in s.text(".suggest-box"), s.text(".suggest-box"))
    page.click(".suggest-box button")
    page.wait_for_timeout(120)
    check("suggestions applied to form fields", page.locator("#set-tax").input_value() == "28" and page.locator("#set-currency").input_value() == "GBP", "")
    page.locator("button:has-text('Save profile')").click()
    page.wait_for_timeout(350)
    s.goto("#/calendar")
    cal_text = page.locator(".page-sub").inner_text()
    t2 = page.locator(".dl-title").all_inner_texts()
    check("calendar switched to HMRC dates", "United Kingdom" in cal_text and any("Self Assessment" in t for t in t2), str(t2[:3]))

    # ---- backup export / import / reset
    s.goto("#/settings")
    with page.expect_download() as dl:
        s.click_button("Export backup (.json)")
    d = dl.value
    backup_text = open(d.path(), encoding="utf-8").read() if d.path() else ""
    backup = json.loads(backup_text) if backup_text else {}
    check("backup JSON contains state", backup.get("version") == 1 and backup.get("profile", {}).get("jurisdiction") == "UK" and len(backup.get("invoices", [])) == 7, str(backup.get("profile", {}).get("jurisdiction")))

    # reset everything
    page.click("button:has-text('Reset everything')")
    page.wait_for_timeout(200)
    check("reset asks for confirmation", s.count(".modal") == 1 and "Reset everything?" in s.text(".modal-title"))
    page.locator(".modal-footer .btn-danger").click()
    page.wait_for_timeout(350)
    check("reset returns to welcome", s.count("h1:has-text('Give yourself a real paycheck.')") == 1, s.text("h1"))

    # import backup via hidden file input (set_input_files on the hidden input)
    s.click_button("Explore the sample studio")  # to leave onboarding quickly
    page.wait_for_timeout(250)
    s.goto("#/settings")
    # write backup to temp file and upload
    tmp = os.path.join(APP_DIR, "tests", "_tmp_backup.json")
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(backup_text)
    page.set_input_files("#import-file", tmp)
    page.wait_for_timeout(250)
    check("import asks before replacing", s.count(".modal") == 1 and "Replace your data" in s.text(".modal-title"), s.text(".modal-title") if s.count(".modal") else "no modal")
    page.locator(".modal-footer .btn-primary").click()
    page.wait_for_timeout(400)
    check("import restores UK state and lands on Today", "#/today" in page.url, page.url)
    s.goto("#/calendar")
    check("imported state shows HMRC calendar", "United Kingdom" in page.locator(".page-sub").inner_text(), "")
    os.remove(tmp)

    errs = s.take_errors()
    check("money/calendar/settings flows: no console errors", errs == [], str(errs))
    ctx.close()


def mobile_and_a11y_checks(browser):
    print("\n[6] Mobile layout, keyboard, accessibility smoke")
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    s = Session(page)
    page.goto(URL, wait_until="networkidle")
    s.clear_storage()
    s.reload()
    check("mobile: welcome renders + no horizontal scroll", s.count("h1:has-text('Give yourself a real paycheck.')") == 1 and page.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1"), str(page.evaluate("() => [document.documentElement.scrollWidth, window.innerWidth]")))

    s.click_button("Explore the sample studio")
    page.wait_for_timeout(350)
    check("mobile: tabbar visible with 5 tabs", page.locator(".tabbar").is_visible() and s.count(".tab-link") == 5)
    for hash_ in ["#/today", "#/invoices", "#/money", "#/calendar", "#/settings"]:
        s.goto(hash_)
        overflow = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
        check(f"mobile: no horizontal overflow on {hash_}", overflow <= 1, str(overflow))
    # tab navigation
    s.goto("#/today")
    page.locator(".tab-link[data-nav='invoices']").click()
    page.wait_for_timeout(300)
    check("mobile: tab navigates to invoices", "#/invoices" in page.url and s.text(".page-title") == "Invoices")
    # invoice detail on mobile
    page.locator(".invoice-row--link").first.click()
    page.wait_for_timeout(300)
    check("mobile: invoice detail renders doc", s.count(".invoice-doc") == 1)
    overflow = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
    check("mobile: invoice detail no overflow", overflow <= 1, str(overflow))

    # modal open/close with Escape + focus return
    s.goto("#/today")
    trigger = page.locator(".hero .btn-primary")
    trigger.click()
    page.wait_for_timeout(250)
    check("mobile: pay modal opens", s.count(".modal") == 1)
    focused_in_modal = page.evaluate("() => !!document.activeElement.closest('.modal')")
    check("focus moves into the modal", focused_in_modal)
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    check("Escape closes the modal", s.count(".modal") == 0)
    check("focus returns to the trigger", page.evaluate("() => document.activeElement === document.querySelector('.hero .btn-primary')"))

    # a11y smoke on main screens: buttons/links have accessible names
    for hash_ in ["#/today", "#/invoices", "#/money", "#/calendar", "#/settings"]:
        s.goto(hash_)
        unnamed = page.evaluate(
            """() => Array.from(document.querySelectorAll('button, a[href]')).filter(el => {
                 if (el.offsetParent === null) return false;
                 const name = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || '').trim();
                 return !name;
               }).length"""
        )
        check(f"a11y: every control has a name on {hash_}", unnamed == 0, str(unnamed))
        # inputs should have labels (explicit id->label or aria-label)
        unlabeled = page.evaluate(
            """() => Array.from(document.querySelectorAll('input:not([type=hidden]):not([type=file]), select, textarea')).filter(el => {
                 if (el.offsetParent === null) return false;
                 return !(el.labels && el.labels.length) && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby');
               }).length"""
        )
        check(f"a11y: every field is labelled on {hash_}", unlabeled == 0, str(unlabeled))

    errs = s.take_errors()
    check("mobile/a11y: no console errors", errs == [], str(errs))
    ctx.close()


def main():
    chromium = find_chromium()
    if not chromium:
        print("No Chromium binary found. Set CHROMIUM_PATH.")
        sys.exit(2)
    port = PORT
    server = subprocess.Popen(
        [sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1"],
        cwd=PUBLIC_DIR,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    time.sleep(0.8)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=chromium, args=["--no-sandbox"])
            try:
                # Section 1 uses its own page
                ctx = browser.new_context(viewport={"width": 1280, "height": 900})
                s = Session(ctx.new_page())
                engine_tests(s)
                ctx.close()
                onboarding_flow(browser)
                sample_flows(browser)
                invoice_flows(browser)
                money_calendar_settings_flows(browser)
                mobile_and_a11y_checks(browser)
            finally:
                browser.close()
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except Exception:
            server.kill()

    print("\n" + "=" * 60)
    print(f"PASSED {len(PASSED)} · FAILED {len(FAILED)}")
    if FAILED:
        for name, detail in FAILED:
            print(f"  FAIL {name}: {detail}")
        sys.exit(1)


if __name__ == "__main__":
    main()
