# STX Mechanic Helper

A phone app (installable web app) for the field mechanic. Inspect equipment with a checklist, red-tag a unit with photos and email it right away, keep the work list current, and send the weekly **Equipment Maintenance Plan** (page 1 of the Equip Plan workbook) as a PDF and Excel file. There's no app store, no login and no server. Everything is stored on the phone.

## First time on the phone
1. Open the link and add it to the home screen. On iPhone: Safari, then Share, then **Add to Home Screen**. On Android: Chrome, then ⋮, then **Install app**.
2. Enter your name, then tap **Load Equipment Plan workbook** and pick the `.xlsm`. By default the app copies only the **EQ List** (units, categories, QB #), so the work list starts empty and has only what the mechanic adds in the field. Choose **Equipment + the yard's work items** to also copy Open Items and Completed Items.
   - **Settings → Remove the yard's work items** deletes everything that came from the workbook in one tap. Those items are removed, not marked completed, so they never appear on a weekly report. Items added in the app are kept. Any single item can also be removed with **Remove from list (not completed)**.
   - Old priority numbers 3 and higher become **Priority 3**. Payroll isn't used.
   - "TBD" in Est. Parts or Est. MH becomes blank, which prints as TBD.
   - Dates or cells it can't read (such as `#REF!`, `07/0726`, or a year like 2016 or 2036) are listed so you can fix them.
3. Settings (⚙): add the equipment manager and supervisors as **email contacts**.

## What it does
**Home:** counts of Priority 1, 2 and 3 items and red tags, plus reminders for an unfinished inspection, last week's list to update, reports not sent yet, and backups.

**Inspect equipment:** search by EQ#, name or category (for example "backhoes"), or tap a category chip. Every unit gets a general walk-around plus checks for its kind of equipment:

| Kind (from Category / EQ#) | Sections |
|---|---|
| Fleet trucks | Engine & fluids, Cab, Truck/DOT, Hi-rail gear |
| Fleet- Jobsite (UTVs, carts, bus) | Engine, UTV |
| Trailers (all) | Trailer |
| Excavators / Backhoes / Wheel loaders | Engine, Cab, machine checks, Hi-rail gear |
| Track loaders | Engine, Cab, Track loader |
| Production and Surfacing | Engine, Cab, Production machine |
| Air compressors | Engine, Compressor |
| Tools- Specialty and Hydraulic | Tool / power unit |
| Attachments (EX0201, LB0101, LT0005…) | Attachment |
| Job shacks (OJ…) | Structure |
| Rented / Leased | Truck checks + rental paperwork |

Each question is **PASS / FAIL / N/A**. "Rest = PASS" fills a section in one tap. Every **FAIL** opens required follow-ups:
- What's wrong (notes) and photos (camera or gallery)
- **Work type:** Repair, Maintenance or Upgrade, each with its own follow-up questions:
  - Repair: cause, parts needed
  - Maintenance: service type, when due, parts needed
  - Upgrade: reason, needs approval, parts needed
- **Can it be used?** Red tag / Down / Use with caution / OK to run. This also sets a default priority.
- **Priority 1 / 2 / 3** and **repair location**
- Optional: work description, est. days, parts $ and man-hours

**Finish** saves the inspection to the unit's history and **adds every failed item to the work list** automatically. Status is filled in from the answers (Order parts, Parts on hand, Waiting on approval, Send to outside shop). If anything is red-tagged or down, the app offers to send a red-tag report with those photos. Each inspection can also be sent as a PDF.

**Red tag / quick report:** pick the unit, condition, short description, notes and photos, then **Create report**. It's added to the work list automatically and becomes a PDF to email.

**Work list:** Open (grouped by Priority 1/2/3), Done this week, and All done. Tap an item to edit any column. The target date fills in from date assigned + est. days. **Complete** requires completion date, actual parts $ and actual man-hours, then the item moves off the open list. Every change is logged on the item.

**Monday update:** from Monday on, items carried over from last week show **REVIEW** and the home screen says "Update last week's list". The review screen lets you update status, days, parts, MH and notes for each item, then tap **Still open ✓** or **Complete**.

**Weekly report:** Monday to Sunday. Pick this week, last week or earlier. It shows **open items** (priority order, red tags first) and **items completed that week**. Output:
- **PDF:** landscape, same columns as the workbook (no Payroll), priority colors, totals.
- **Excel:** `Open Items` sheet with the same headers, completed rows shaded, filters on.
- File names: `Equip Plan 261130.pdf` / `.xlsx` (week start date). A copy of each week's report is kept exactly as sent.

**Sending:** pick who gets it (contacts marked *default* are pre-checked), then **Send with attachments**. The phone's share sheet opens with the files. Pick your email app, and paste the recipients (the app copies them) into To:. **Open email with recipients filled in** is the other way: To, subject and summary are filled in, and you attach the files yourself.

**No signal:** everything is saved as you go. Reports made offline wait under **Sent reports → Waiting to send**, and the home screen reminds you. After the first visit the app opens with no signal.

**Settings:** name, contacts, **Back up now** (a `.json` file with everything including photos; save it to email, Drive or Files), Restore, Export full work history to Excel, re-import the workbook, erase.

> Data lives only in this phone's browser. Back up weekly. On iPhone, the home-screen app and Safari keep separate data, so always open it from the home-screen icon. Moving to a shared database (such as Supabase) later would add sync and true one-tap email.

## Put it on GitHub (free hosting with GitHub Pages)
1. Create the repository `STX_Mechanic` and upload every file in this folder, keeping the folders.
2. Go to **Settings → Pages** and choose **Deploy from a branch → main / (root)**.
3. After about a minute the app is at `https://railboss70.github.io/STX_Mechanic/`.

The repo contains no company data. The equipment list and work items come from the workbook on the phone.

## Making changes
| To change… | Edit |
|---|---|
| Checklist questions / which sections each category gets | `js/checklists.js` |
| Follow-up choices (work type, condition, priority, compound questions) | `FOLLOW` in `js/checklists.js` |
| Screens and behavior | `js/app.js` |
| PDF / Excel layout | `js/reports.js` |
| Workbook import, storage, week dates | `js/db.js` |
| Colors and look | `css/style.css` |

After any change, bump `VERSION` in `sw.js` (so phones load the new version) and `STX_VERSION` in `js/app.js` to match. The version shows at the bottom of Settings.

## Tests
`tests/test_app.py` runs the real app in a phone-sized browser against a made-up sample workbook. It has 24 tests covering import and data cleanup, search, checklists by category, adding and retiring units, inspection validation and the follow-up questions, work items made from fails, autosave, red-tag reports, recipients, completing and reopening items, weekly PDF and Excel contents, past weeks, the Monday review, offline, backup and restore, and contacts.
```bash
pip install pytest playwright pypdf openpyxl
python -m playwright install chromium
pytest tests -q
```

## Files
```
index.html                 app shell
css/style.css              styles (same look as the other STX apps)
js/db.js                   phone storage (IndexedDB), dates, workbook import
js/checklists.js           inspection questions + follow-up choices
js/reports.js              weekly PDF/Excel, inspection PDF, red-tag PDF
js/app.js                  screens and logic
vendor/                    jsPDF, jsPDF-AutoTable, ExcelJS (MIT licenses)
assets/                    STX logo and app icons
sw.js, manifest.webmanifest  offline + home-screen support
tests/                     automated tests
```
