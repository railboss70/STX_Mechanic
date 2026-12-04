"""End-to-end tests: the real app in a phone-sized browser.

    pip install pytest playwright pypdf openpyxl
    python -m playwright install chromium
    pytest tests -q
"""
import base64
import datetime as dt
import io
import json
from pathlib import Path

import openpyxl
from pypdf import PdfReader

FIX = Path(__file__).resolve().parent / "fixtures"
PHOTO1 = str(FIX / "photo1.jpg")
PHOTO2 = str(FIX / "photo2.jpg")

DUMP = """async (id) => { const r = window.STX_APP.S.reports.get(id); const fs = await window.STX_APP.buildFiles(r);
  const out=[]; for (const f of fs){ const b=new Uint8Array(await f.blob.arrayBuffer()); let s='';
  for(let i=0;i<b.length;i+=32768) s+=String.fromCharCode.apply(null,b.subarray(i,i+32768)); out.push([f.filename, btoa(s)]);} return out; }"""


# ---------------------------------------------------------------- helpers
def ready(page, prefix):
    """Wait until the app has finished drawing a screen whose route starts with prefix."""
    page.wait_for_function("p => { const r = document.body.dataset.route || ''; return p === '/' ? r === '/' : r.startsWith(p); }", arg=prefix)


def nav(page, h):
    page.goto(page.base + "#" + h)
    ready(page, h)


def start(page, workbook, name="Billy Smith", items=True):
    page.goto(page.base)
    page.wait_for_selector("#w-name")
    page.fill("#w-name", name)
    with page.expect_file_chooser() as fc:
        page.click("[data-act=import]")
    fc.value.set_files(str(workbook))
    page.wait_for_selector(".modal [data-a=yes]")
    if items:
        page.click(".modal [data-seg=mode] [data-v=all]")
    page.click(".modal [data-a=yes]")
    page.wait_for_selector(".tiles")
    ready(page, "/")


def files_for_current_send(page):
    ready(page, "/send/")
    rid = page.url.split("/send/")[1]
    return {fn: base64.b64decode(b) for fn, b in page.evaluate(DUMP, rid)}


def pdf_text(data):
    return "\n".join(p.extract_text() for p in PdfReader(io.BytesIO(data)).pages)


def open_inspection(page, eq):
    nav(page, "/pick/inspect")
    page.fill("#eq-q", eq)
    page.click(f"[data-eq='{eq}']")
    ready(page, "/inspect")


def all_pass(page):
    for b in page.query_selector_all("[data-allpass]"):
        b.click()


def fill_fail(page, qid, notes="Leaking", type_="R", sev="down", follow=None, loc="In-house"):
    q = f"#q-{qid}"
    page.click(f"{q} [data-ans] [data-v=F]")
    page.fill(f"{q} textarea[data-ff=notes]", notes)
    page.click(f"{q} [data-seg=type] [data-v={type_}]")
    page.click(f"{q} [data-seg=severity] [data-v={sev}]")
    for k, v in (follow or {}).items():
        page.click(f"{q} [data-seg=f_{k}] button:text-is('{v}')")
    page.click(f"{q} [data-seg=location] button:text-is('{loc}')")


# ---------------------------------------------------------------- tests
def test_import_workbook(page, workbook):
    start(page, workbook)
    S = page.evaluate("() => ({eq: STX_APP.S.eq.size, items: [...STX_APP.S.items.values()]})")
    assert S["eq"] == 14
    items = S["items"]
    assert len(items) == 7
    open_ = [i for i in items if not i["completed"]]
    assert len(open_) == 4
    by = {i["eq"]: i for i in items}
    assert by["LB0100"]["priority"] == 3            # old priority 7 -> 3
    assert by["FH0400"]["estParts"] == ""           # "TBD" -> blank (prints TBD)
    assert by["FC1700"]["completed"] is True        # checked on Open Items
    assert by["TD0200"]["actParts"] == ""           # #REF! cleaned
    assert page.locator(".stat.p1 b").inner_text() == "1"
    assert not page.errors


def test_import_equipment_only_is_default(page, workbook):
    start(page, workbook, items=False)
    assert page.evaluate("() => STX_APP.S.eq.size") == 14
    assert page.evaluate("() => STX_APP.S.items.size") == 0
    assert page.locator(".stat.p1 b").inner_text() == "0"


def test_remove_yard_items_keeps_own_and_not_completed(page, workbook):
    start(page, workbook)
    nav(page, "/item/new/EX0400")
    page.click("[data-seg=priority] [data-v='1']")
    page.click("[data-seg=type] [data-v=R]")
    page.fill("#if-maint", "Field item")
    page.click("#bottombar [data-act=save]")
    page.wait_for_timeout(400)
    nav(page, "/settings")
    page.click("[data-act=rm-imported]")
    page.click(".modal [data-a=yes]")
    page.wait_for_timeout(400)
    items = page.evaluate("() => [...STX_APP.S.items.values()]")
    assert [i["maint"] for i in items] == ["Field item"]
    assert page.locator("[data-act=rm-imported]").count() == 0
    nav(page, "/weekly")
    page.click("#bottombar [data-act=make]")
    ready(page, "/send/")
    files = files_for_current_send(page)
    t = pdf_text(next(v for k, v in files.items() if k.endswith(".pdf")))
    assert "OPEN ITEMS (1)" in t and "COMPLETED THIS WEEK (0)" in t and "Aftertreatment" not in t


def test_reimport_with_items_keeps_own_items(page, workbook):
    start(page, workbook)
    nav(page, "/item/new/EX0400")
    page.click("[data-seg=priority] [data-v='2']")
    page.click("[data-seg=type] [data-v=M]")
    page.fill("#if-maint", "Mine")
    page.click("#bottombar [data-act=save]")
    page.wait_for_timeout(400)
    nav(page, "/settings")
    with page.expect_file_chooser() as fc:
        page.click("[data-act=import]")
    fc.value.set_files(str(workbook))
    page.click(".modal [data-seg=mode] [data-v=all]")
    page.click(".modal [data-a=yes]")
    ready(page, "/")
    assert page.evaluate("() => STX_APP.S.items.size") == 8   # 7 from the workbook (not doubled) + mine


def test_import_warnings_shown(page, workbook):
    page.goto(page.base)
    with page.expect_file_chooser() as fc:
        page.click("[data-act=import]")
    fc.value.set_files(str(workbook))
    page.wait_for_selector(".modal")
    page.click(".modal [data-seg=mode] [data-v=all]")
    t = page.locator(".modal").inner_text()
    assert "FS0800" in t and "Check the year" in t
    assert "07/0726" in t


def test_search_by_category_and_id(page, workbook):
    start(page, workbook)
    nav(page, "/equipment")
    page.fill("#eq-q", "backhoes")
    ids = page.eval_on_selector_all("[data-eq]", "els => els.map(e => e.dataset.eq)")
    assert set(ids) == {"LB0100", "LB0101", "LB0300"}
    page.fill("#eq-q", "fh04")
    assert page.eval_on_selector_all("[data-eq]", "els => els.map(e => e.dataset.eq)") == ["FH0400"]
    page.fill("#eq-q", "")
    page.click("#catbar button:text-is('Air Compressors')")
    assert page.eval_on_selector_all("[data-eq]", "els => els.map(e => e.dataset.eq)") == ["AR0300"]


def test_checklists_by_category(page, workbook):
    start(page, workbook)
    secs = page.evaluate("""() => Object.fromEntries(['LB0300','LB0101','FH0400','TC1000','OP0100','SC0100','AR0300','RE0300','EX0400']
        .map(id => [id, STX_CHECK.sectionsFor(STX_APP.S.eq.get(id)).map(s => s.key)]))""")
    assert secs["LB0300"] == ["general", "engine", "cab", "backhoe", "hirail"]
    assert secs["LB0101"] == ["general", "attachment"]
    assert "truck" in secs["FH0400"]
    assert secs["TC1000"] == ["general", "trailer"]
    assert secs["OP0100"] == ["general", "tool"]
    assert "production" in secs["SC0100"]
    assert "compressor" in secs["AR0300"]
    assert "rented" in secs["RE0300"]
    assert "excavator" in secs["EX0400"]


def test_add_retire_equipment(page, workbook):
    start(page, workbook)
    nav(page, "/unit-edit/new")
    page.fill("#ue-id", "lb0900")
    page.fill("#ue-desc", "Case 590SN")
    page.fill("#ue-cat", "Backhoes")
    page.click("#bottombar [data-act=save]")
    ready(page, "/unit/LB0900")
    page.click("[data-act=edit]")
    page.click("[data-act=retire]")
    page.click(".modal [data-a=yes]")
    ready(page, "/unit/LB0900")
    nav(page, "/pick/inspect")
    page.fill("#eq-q", "LB0900")
    assert page.locator("[data-eq]").count() == 0
    assert page.evaluate("() => STX_APP.S.eq.get('LB0900').active") is False


def test_add_duplicate_equipment_blocked(page, workbook):
    start(page, workbook)
    nav(page, "/unit-edit/new")
    page.fill("#ue-id", "FH0400")
    page.fill("#ue-desc", "dup")
    page.click("#bottombar [data-act=save]")
    assert "already exists" in page.locator("#ue-err").inner_text()


def test_inspection_requires_every_answer(page, workbook):
    start(page, workbook)
    open_inspection(page, "LB0300")
    page.click("#bottombar [data-act=finish]")
    assert "left before you can finish" in page.locator("#in-err").inner_text()
    assert page.locator(".q.missing").count() > 10


def test_fail_follow_ups_required_and_compound(page, workbook):
    start(page, workbook)
    open_inspection(page, "LB0300")
    all_pass(page)
    page.click("#q-bh_hoses [data-ans] [data-v=F]")
    page.click("#bottombar [data-act=finish]")
    assert page.locator("#q-bh_hoses [data-need=notes].fu-missing").count() == 1
    # Repair asks cause + parts; Maintenance asks service + due + parts; Upgrade asks reason + approval + parts
    page.click("#q-bh_hoses [data-seg=type] [data-v=R]")
    assert page.locator("#q-bh_hoses [data-seg=f_cause]").count() == 1
    page.click("#q-bh_hoses [data-seg=type] [data-v=M]")
    assert page.locator("#q-bh_hoses [data-seg=f_service]").count() == 1
    assert page.locator("#q-bh_hoses [data-seg=f_due]").count() == 1
    page.click("#q-bh_hoses [data-seg=type] [data-v=U]")
    assert page.locator("#q-bh_hoses [data-seg=f_approval]").count() == 1
    # severity sets a default priority
    page.click("#q-bh_hoses [data-seg=severity] [data-v=redtag]")
    assert page.locator("#q-bh_hoses [data-seg=priority] .on").get_attribute("data-v") == "1"


def test_inspection_creates_work_items_and_pdf(page, workbook):
    start(page, workbook)
    open_inspection(page, "LB0300")
    page.fill("#in-hours", "4120")
    all_pass(page)
    fill_fail(page, "bh_hoses", "Boom hose rubbed through", "R", "redtag", {"cause": "Normal wear", "parts": "Need to order"}, "Field Repair")
    page.fill("#q-bh_hoses [data-ff=estDays]", "3")
    page.fill("#q-bh_hoses [data-ff=estParts]", "250")
    with page.expect_file_chooser() as fc:
        page.click("#q-bh_hoses [data-act=photo-lib]")
    fc.value.set_files([PHOTO1, PHOTO2])
    page.wait_for_selector("#q-bh_hoses .thumb >> nth=1")
    fill_fail(page, "bh_grease", "Pins dry", "M", "ok", {"service": "Grease / lube", "due": "This week", "parts": "No parts needed"})
    page.click("#bottombar [data-act=finish]")
    ready(page, "/inspect/review")
    assert "these go on the work list (2)" in page.inner_text("main").lower()
    page.click("#bottombar [data-act=save]")
    ready(page, "/inspection/")
    items = page.evaluate("() => [...STX_APP.S.items.values()].filter(i => i.eq === 'LB0300')")
    assert len(items) == 2
    hose = next(i for i in items if i["severity"] == "redtag")
    assert hose["priority"] == 1 and hose["type"] == "R" and hose["status"] == "Order parts"
    assert hose["location"] == "Field Repair" and hose["estParts"] == 250 and len(hose["photos"]) == 2
    assert hose["target"] == (dt.date.today() + dt.timedelta(days=3)).isoformat()
    grease = next(i for i in items if i["type"] == "M")
    assert grease["priority"] == 3
    assert page.evaluate("() => STX_APP.S.eq.get('LB0300').lastHours") == "4120"
    assert page.evaluate("() => STX_APP.S.draft") is None
    # inspection PDF
    page.click("[data-act=send]")
    files = files_for_current_send(page)
    (name, data), = files.items()
    assert name.startswith("Inspection LB0300 ")
    t = pdf_text(data)
    assert "PROBLEMS FOUND (2)" in t and "Boom hose rubbed through" in t and "PHOTOS (2)" in t and "4120" in t
    assert not page.errors


def test_inspection_autosaves_and_resumes(page, workbook):
    start(page, workbook)
    open_inspection(page, "LB0300")
    page.click("#q-gen_id [data-v=P]")
    page.click("#q-gen_damage [data-v=F]")
    page.fill("#q-gen_damage textarea", "Dent in hood")
    page.wait_for_timeout(500)
    page.reload()
    ready(page, "/inspect")      # reopening the app goes straight back to the inspection
    nav(page, "/")
    assert "Inspection in progress: LB0300" in page.inner_text("main")
    page.click(".banner.warn >> nth=0")
    ready(page, "/inspect")
    assert page.locator("#q-gen_id .on").get_attribute("data-v") == "P"
    assert page.input_value("#q-gen_damage textarea") == "Dent in hood"


def test_red_tag_quick_report(page, workbook):
    start(page, workbook)
    page.click("[data-go='#/pick/alert']")
    page.fill("#eq-q", "FH0400")
    page.click("[data-eq=FH0400]")
    page.click("#bottombar [data-act=create]")
    assert "Condition" in page.locator("#al-err").inner_text()
    page.click("[data-seg=severity] [data-v=redtag]")
    page.fill("#al-title", "Air leak at RR brake chamber")
    page.fill("#al-notes", "Tagged out at the yard.")
    with page.expect_file_chooser() as fc:
        page.click("[data-act=photo-cam]")
    fc.value.set_files(PHOTO1)
    page.wait_for_selector(".thumb")
    page.click("#bottombar [data-act=create]")
    ready(page, "/send/")
    files = files_for_current_send(page)
    (name, data), = files.items()
    assert name.startswith("RED TAG FH0400 ")
    t = pdf_text(data)
    assert "RED TAG" in t and "Air leak at RR brake chamber" in t and "Billy Smith" in t and "PHOTOS (1)" in t
    it = page.evaluate("() => [...STX_APP.S.items.values()].find(i => i.maint === 'Air leak at RR brake chamber')")
    assert it and it["priority"] == 1 and it["severity"] == "redtag" and not it["completed"]
    assert page.evaluate("() => STX_APP.S.alertDraft") is None


def test_send_needs_recipient_and_marks_sent(page, workbook):
    start(page, workbook)
    page.click("[data-go='#/pick/alert']")
    page.fill("#eq-q", "SC0100")
    page.click("[data-eq=SC0100]")
    page.click("[data-seg=severity] [data-v=caution]")
    page.fill("#al-title", "Coil wiring loose")
    page.click("#bottombar [data-act=create]")
    page.wait_for_selector(".filelist")
    page.click("[data-act=add-contact]")
    page.fill("#ct-name", "Bob Manager")
    page.fill("#ct-email", "bob@example.com")
    page.fill("#ct-role", "Equipment Manager")
    page.click(".modal [data-a=yes]")
    page.wait_for_selector("[data-c]")
    assert page.is_checked("[data-c]")
    page.uncheck("[data-c]")
    page.click("#bottombar [data-act=share]")
    assert "Pick at least one" in page.inner_text("#toast")
    page.check("[data-c]")
    # headless Chromium has no share sheet -> falls back to download + mailto
    with page.expect_download():
        page.click("#bottombar [data-act=share]")
    page.wait_for_timeout(300)
    r = page.evaluate("() => [...STX_APP.S.reports.values()][0]")
    assert r["sentAt"] and r["sentTo"] == "Bob Manager"


def test_add_complete_and_reopen_item(page, workbook):
    start(page, workbook)
    nav(page, "/item/new/EX0400")
    page.click("#bottombar [data-act=save]")
    assert "Priority" in page.inner_text("#if-err")
    page.click("[data-seg=priority] [data-v='2']")
    page.click("[data-seg=type] [data-v=M]")
    page.fill("#if-maint", "Replace tracks")
    page.fill("#if-days", "4")
    assert page.input_value("#if-target") == (dt.date.today() + dt.timedelta(days=4)).isoformat()
    page.click("[data-seg=location] button:text-is('Field Repair')")
    page.click("#bottombar [data-act=save]")
    page.wait_for_timeout(400)
    it = page.evaluate("() => [...STX_APP.S.items.values()].find(i => i.maint === 'Replace tracks')")
    assert it["priority"] == 2 and it["location"] == "Field Repair"
    page.goto(page.base + "#/item/" + it["id"])
    page.click("#bottombar [data-act=complete]")
    page.click(".modal [data-a=yes]")
    assert "Actual parts" in page.inner_text("#c-err")
    page.fill("#c-parts", "3674")
    page.fill("#c-mh", "4")
    page.click(".modal [data-a=yes]")
    page.wait_for_timeout(400)
    it = page.evaluate(f"() => STX_APP.S.items.get('{it['id']}')")
    assert it["completed"] and it["actParts"] == 3674 and it["completionDate"] == dt.date.today().isoformat()
    nav(page, "/list")
    assert "Replace tracks" not in page.inner_text("#wl")
    page.click("[data-t=week]")
    assert "Replace tracks" in page.inner_text("#wl")


def test_weekly_report_pdf_and_excel(page, workbook):
    start(page, workbook)
    nav(page, "/weekly")
    page.click("#bottombar [data-act=make]")
    ready(page, "/send/")
    files = files_for_current_send(page)
    ws = dt.date.today() - dt.timedelta(days=dt.date.today().weekday())
    pdf_name = f"Equip Plan {ws:%y%m%d}.pdf"
    assert set(files) == {pdf_name, f"Equip Plan {ws:%y%m%d}.xlsx"}
    t = pdf_text(files[pdf_name])
    assert "Equipment Maintenance Plan" in t and "OPEN ITEMS (4)" in t and "Billy Smith" in t
    flat = " ".join(t.split())
    assert "Payroll" not in flat and "Repair Location" in flat
    assert "Aftertreatment codes" in t and "Rewire controls" in t
    wb = openpyxl.load_workbook(io.BytesIO(files[f"Equip Plan {ws:%y%m%d}.xlsx"]))
    sh = wb["Open Items"]
    headers = [c.value for c in sh[2]]
    assert headers[0] == "Priority #" and "Payroll" not in headers and "Repair Location" in headers
    rows = [r for r in sh.iter_rows(min_row=3, values_only=True)]
    assert rows[0][2] == "FH0400" and rows[0][0] == 1   # priority 1 first


def test_weekly_includes_completed_this_week_only(page, workbook):
    start(page, workbook)
    page.evaluate("""async () => { const it = [...STX_APP.S.items.values()].find(i => i.eq === 'SC0100');
        it.completed = true; it.completionDate = new Date().toISOString().slice(0,10); it.actParts = 10; it.actMH = 1;
        STX_APP.S.items.set(it.id, it); }""")
    nav(page, "/weekly")
    page.click("#bottombar [data-act=make]")
    ready(page, "/send/")
    files = files_for_current_send(page)
    t = pdf_text(next(v for k, v in files.items() if k.endswith(".pdf")))
    assert "OPEN ITEMS (3)" in t and "COMPLETED THIS WEEK (1)" in t
    assert "Boom pins" not in t  # completed back in August


def test_past_week_report_and_snapshot(page, workbook):
    start(page, workbook)
    nav(page, "/weekly")
    page.click("[aria-label='Previous week']")
    ready(page, "/weekly/")
    assert "Last week" in page.inner_text(".wk")
    page.click("#bottombar [data-act=make]")
    ready(page, "/send/")
    r = page.evaluate("() => [...STX_APP.S.reports.values()][0]")
    ws = dt.date.today() - dt.timedelta(days=dt.date.today().weekday() + 7)
    assert r["weekStart"] == ws.isoformat()
    assert all(i["assigned"] <= (ws + dt.timedelta(days=6)).isoformat() for i in r["snapshot"]["open"])


def test_monday_review(page, workbook, browser_inst, server):
    start(page, workbook)
    # Jump to next Monday: everything imported this week now needs a review
    today = dt.date.today()
    nxt = today + dt.timedelta(days=7 - today.weekday())
    page.clock.install(time=dt.datetime(nxt.year, nxt.month, nxt.day, 7, 0))
    page.reload()
    ready(page, "/")
    assert "Update last week's list (4)" in page.inner_text(".banner.purple")
    page.click(".banner.purple")
    ready(page, "/review")
    cards = page.locator("[data-rv]")
    assert cards.count() == 4
    first = cards.nth(0)
    first.locator("[data-f=status]").fill("Parts arriving Wed")
    first.locator("[data-act=ok]").click()
    page.wait_for_timeout(300)
    rid = first.get_attribute("data-rv")
    it = page.evaluate(f"() => STX_APP.S.items.get('{rid}')")
    assert it["status"] == "Parts arriving Wed" and it["reviewedWeek"] == nxt.isoformat()
    assert "Weekly review" in it["log"][-1]["text"]
    page.click("#bottombar [data-act=all]")
    page.click(".modal [data-a=yes]")
    ready(page, "/")
    assert page.locator(".banner.purple").count() == 0


def test_offline_shows_pending(page, workbook):
    start(page, workbook)
    page.context.set_offline(True)
    nav(page, "/weekly")
    page.click("#bottombar [data-act=make]")
    ready(page, "/send/")
    assert "No signal right now" in page.inner_text("main")
    nav(page, "/")
    assert "1 report not sent yet" in page.inner_text("main")
    assert page.is_visible("#offline-pill")
    page.context.set_offline(False)


def test_backup_and_restore(page, workbook, tmp_path):
    start(page, workbook)
    nav(page, "/settings")
    with page.expect_download() as dl:
        page.click("[data-act=backup]")
    p = tmp_path / "backup.json"
    dl.value.save_as(p)
    data = json.loads(p.read_text())
    assert data["app"] == "stx-mechanic-helper" and len(data["items"]) == 7
    page.evaluate("async () => { for (const s of ['equipment','items']) { const db = await new Promise(r => { const q = indexedDB.open('stx-mechanic-helper'); q.onsuccess = () => r(q.result); }); await new Promise(r => { const t = db.transaction(s,'readwrite'); t.objectStore(s).clear(); t.oncomplete = r; }); } }")
    page.reload()
    ready(page, "/settings")
    assert page.evaluate("() => STX_APP.S.items.size") == 0
    with page.expect_file_chooser() as fc:
        page.click("[data-act=restore]")
    fc.value.set_files(str(p))
    page.click(".modal [data-a=yes]")
    ready(page, "/")
    assert page.evaluate("() => STX_APP.S.items.size") == 7


def test_contacts_in_settings(page, workbook):
    start(page, workbook)
    nav(page, "/settings")
    page.click("[data-act=add-contact]")
    page.fill("#ct-name", "Sup One")
    page.fill("#ct-email", "not-an-email")
    page.click(".modal [data-a=yes]")
    assert "valid email" in page.inner_text("#ct-err")
    page.fill("#ct-email", "sup@example.com")
    page.uncheck("#ct-def")
    page.click(".modal [data-a=yes]")
    page.wait_for_selector("[data-edit]")
    c = page.evaluate("() => STX_APP.S.settings.contacts[0]")
    assert c["email"] == "sup@example.com" and c["def"] is False


def test_no_console_errors_across_screens(page, workbook):
    start(page, workbook)
    for h in ["#/", "#/equipment", "#/pick/inspect", "#/pick/alert", "#/list", "#/weekly", "#/outbox", "#/settings", "#/review", "#/unit/FH0400", "#/item/new"]:
        page.goto(page.base + h)
        page.wait_for_timeout(150)
    assert not page.errors
