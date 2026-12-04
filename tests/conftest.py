import datetime as dt
import http.server
import socketserver
import threading
from pathlib import Path

import openpyxl
import pytest

APP = Path(__file__).resolve().parent.parent
OUT = Path(__file__).resolve().parent / "out"
FIX = Path(__file__).resolve().parent / "fixtures"


class Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(APP), **k)

    def log_message(self, *a):
        pass


@pytest.fixture(scope="session")
def server():
    httpd = socketserver.TCPServer(("127.0.0.1", 0), Quiet)
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    yield f"http://127.0.0.1:{httpd.server_address[1]}/"
    httpd.shutdown()


@pytest.fixture(scope="session")
def workbook(tmp_path_factory):
    """A small made-up Equipment Plan workbook with the same three tabs and columns as the real one."""
    p = tmp_path_factory.mktemp("wb") / "Equip_Plan_Sample.xlsx"
    wb = openpyxl.Workbook()
    hdr = ["Priority #", "Date Assigned", "EQ#", "R/M/U", "Payroll", "EQ Description", "Category", "Maintenance Description",
           "Est. Days", "Est. Parts", "Est. MH", "Status / Delays", "Repair Location", "Target Completion", "Completed",
           "Completion Date", "Act Parts", "Act MH", "Notes"]
    ws = wb.active
    ws.title = "Open Items"
    ws.append(hdr)
    d = dt.datetime
    ws.append([1, d(2026, 11, 30), "FH0400", "R", "Yes", "Peterbilt 567", "Fleet- Haul Trucks", "Aftertreatment codes", 3, "TBD", 3, "Going to MHC", "Outsourced", d(2026, 12, 3), False, None, None, None, "WIF sensor fixed"])
    ws.append([2, d(2026, 11, 22), "SC0100", "R", "Yes", "Kershaw 26-3", "Production and Surfacing", "Rewire controls", 21, 3800, 4, "Waiting on coils", "In-house", d(2026, 12, 13), False, None, None, None, ""])
    ws.append([7, d(2026, 12, 1), "LB0100", "R", "Yes", "Case 580SN", "Backhoes", "Replace door shock", 8, "TBD", 3, "Order parts", "Field Repair", d(2026, 12, 9), False, None, None, None, ""])
    ws.append([3, d(2016, 12, 1), "FS0800", "R", "Yes", "RAM 1500", "Fleet", "Body damage", 15, "TBD", "TBD", "Body shop", "Outsourced", d(2016, 12, 16), False, None, None, None, ""])
    ws.append([10, d(2026, 11, 21), "FC1700", "R", "Yes", "RAM 4500", "Fleet", "Heater core", 5, 3600, 8, "Dealer", "In-house", d(2026, 11, 26), True, d(2026, 11, 23), 1100, 6, ""])
    c = wb.create_sheet("Completed Items")
    c.append(hdr[:11] + ["Status"] + hdr[12:])
    c.append([10, d(2026, 7, 27), "LR0400", "R", "Yes", "John Deere 544G", "Loader- Rubber", "Boom pins", 7, 1100, 6, "Parts", "Outsourced", d(2026, 8, 3), True, d(2026, 8, 6), 1800, 12, ""])
    c.append([11, d(2026, 6, 18), "TD0200", "R", "Yes", "Fontaine Flatbed", "Trailer- Flatbed", "Deck boards", 20, 3800, 10, "", "In-house", d(2026, 7, 8), True, "07/0726", "#REF!", 26, ""])
    e = wb.create_sheet("EQ List")
    e.append(["EQ #", "Description", "Category", "QB Mapping #"])
    for row in [("FH0400", "Peterbilt 567", "Fleet- Haul Trucks", "500.656"), ("SC0100", "Kershaw 26-3", "Production and Surfacing", "500.546"),
                ("LB0100", "Case 580SN", "Backhoes", "500.515"), ("LB0101", "BH- Forks", "Backhoes", "500.814"),
                ("LB0300", "Case 580SN", "Backhoes", "500.549"), ("FS0800", "RAM 1500", "Fleet", "500.698"),
                ("FC1700", "RAM 4500", "Fleet", "500.613"), ("LR0400", "John Deere 544G", "Loader- Rubber", "500.524"),
                ("TD0200", "Fontaine Flatbed", "Trailer- Flatbed", "500.608"), ("EX0400", "John Deere 60G", "Excavators", 500.576),
                ("TC1000", "Delta 16' - 7292", "Trailer- Cargo", 500.639), ("OP0100", "Stanley Power Unit", "Tools- Specialty and Hydraulic", "500.567"),
                ("RE0300", "Rental pickup", "Rented / Leased", "500.702"), ("AR0300", "Ingersoll 185 HR", "Air Compressors", "500.538")]:
        e.append(list(row))
    wb.save(p)
    return p


@pytest.fixture(scope="session")
def browser_inst():
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch()
        yield b
        b.close()


@pytest.fixture
def page(browser_inst, server):
    ctx = browser_inst.new_context(viewport={"width": 390, "height": 844}, accept_downloads=True)
    pg = ctx.new_page()
    pg.errors = []
    pg.on("pageerror", lambda e: pg.errors.append(str(e)))
    pg.on("console", lambda m: m.type == "error" and pg.errors.append(m.text))
    pg.base = server
    yield pg
    ctx.close()
