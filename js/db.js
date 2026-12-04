// Storage on the phone (IndexedDB) + date helpers + Equipment Plan workbook import.
// Everything lives in this browser on this phone. Use Settings → Back up to save a copy.

(function () {
  const DB_NAME = "stx-mechanic-helper";
  const STORES = ["equipment", "items", "inspections", "alerts", "reports", "photos", "kv"];
  let dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        STORES.forEach((s) => { if (!db.objectStoreNames.contains(s)) db.createObjectStore(s); });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let out;
      Promise.resolve(fn(s)).then((v) => { out = v; });
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error("Save failed"));
    });
  }
  const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

  const db = {
    get: (store, key) => tx(store, "readonly", (s) => reqP(s.get(key))),
    put: (store, key, val) => tx(store, "readwrite", (s) => { s.put(val, key); }),
    del: (store, key) => tx(store, "readwrite", (s) => { s.delete(key); }),
    all: (store) => tx(store, "readonly", async (s) => {
      const [keys, vals] = await Promise.all([reqP(s.getAllKeys()), reqP(s.getAll())]);
      return keys.map((k, i) => [k, vals[i]]);
    }),
    clear: (store) => tx(store, "readwrite", (s) => { s.clear(); }),
    putMany: (store, entries) => tx(store, "readwrite", (s) => { entries.forEach(([k, v]) => s.put(v, k)); }),
  };

  // ---------- dates (all stored as "YYYY-MM-DD" local) ----------
  const pad = (n) => String(n).padStart(2, "0");
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parseYmd(s) { if (!s) return null; const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
  function today() { return ymd(new Date()); }
  function addDays(s, n) { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }
  function weekStart(s) { const d = parseYmd(s || today()); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow); return ymd(d); } // Monday
  function weekEnd(s) { return addDays(weekStart(s), 6); }
  function mdy(s) { if (!s) return ""; const [y, m, d] = s.split("-"); return Number(m) + "/" + Number(d) + "/" + y.slice(2); }
  function yymmdd(s) { return (s || today()).replace(/-/g, "").slice(2); }
  function uid(prefix) { return (prefix || "") + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  // ---------- workbook import ----------
  function cellVal(v) {
    if (v == null) return null;
    if (typeof v === "object") {
      if (v instanceof Date) return v;
      if ("result" in v) return cellVal(v.result);
      if (v.richText) return v.richText.map((t) => t.text).join("");
      if (v.text != null) return v.text;
      if (v.error) return null;
      return null;
    }
    if (typeof v === "string") { const t = v.trim(); return t === "" || /^#REF!|^#N\/A|^#VALUE!/.test(t) ? null : t; }
    return v;
  }
  function toYmd(v, warn) {
    v = cellVal(v);
    if (v == null) return "";
    if (v instanceof Date) return v.toISOString().slice(0, 10); // Excel dates come in as UTC midnight
    if (typeof v === "number") { const d = new Date(Math.round((v - 25569) * 86400000)); return d.toISOString().slice(0, 10); }
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(String(v));
    if (m) { const y = m[3].length === 2 ? "20" + m[3] : m[3]; return y + "-" + pad(m[1]) + "-" + pad(m[2]); }
    if (warn) warn(String(v));
    return "";
  }
  function numOrText(v) {
    v = cellVal(v);
    if (v == null) return "";
    if (typeof v === "number") return v;
    if (/^tbd$/i.test(String(v).trim())) return ""; // blank prints as TBD
    const n = Number(String(v).replace(/[$,]/g, ""));
    return isNaN(n) ? String(v) : n;
  }
  function eqId(v) { v = cellVal(v); return v == null ? "" : String(v).trim(); }
  function mapPriority(p) { const n = Number(p); if (!n || n < 1) return 3; return n >= 3 ? 3 : n; }

  // Reads the Equipment Plan workbook (Open Items, Completed Items, EQ List).
  async function importWorkbook(arrayBuffer) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(arrayBuffer);
    const warnings = [];
    const sheet = (name) => wb.worksheets.find((w) => w.name.trim().toLowerCase() === name);

    const eqSheet = sheet("eq list");
    if (!eqSheet) throw new Error("This workbook has no \"EQ List\" tab.");
    const equipment = [];
    const seen = new Set();
    eqSheet.eachRow((row, i) => {
      if (i === 1) return;
      const id = eqId(row.getCell(1).value);
      if (!id || seen.has(id)) return;
      seen.add(id);
      equipment.push({
        id,
        desc: String(cellVal(row.getCell(2).value) || "").trim(),
        category: String(cellVal(row.getCell(3).value) || "").trim(),
        qb: cellVal(row.getCell(4).value) == null ? "" : String(cellVal(row.getCell(4).value)),
        active: true,
      });
    });

    function readItems(ws, completedSheet) {
      const out = [];
      if (!ws) return out;
      const hdr = {};
      ws.getRow(1).eachCell((c, col) => { hdr[String(cellVal(c.value) || "").toLowerCase().replace(/[^a-z]/g, "")] = col; });
      const col = (...names) => { for (const n of names) if (hdr[n]) return hdr[n]; return 0; };
      const C = {
        pri: col("priority"), assigned: col("dateassigned"), eq: col("eq"), type: col("rmu"),
        desc: col("eqdescription"), cat: col("category"), maint: col("maintenancedescription"),
        days: col("estdays"), parts: col("estparts"), mh: col("estmh"), status: col("statusdelays", "status"),
        loc: col("repairlocation"), target: col("targetcompletion"), done: col("completed"),
        doneDate: col("completiondate"), actParts: col("actparts"), actMH: col("actmh"), notes: col("notes"),
      };
      ws.eachRow((row, i) => {
        if (i === 1) return;
        const g = (c) => (c ? row.getCell(c).value : null);
        const eq = eqId(g(C.eq));
        const maint = cellVal(g(C.maint));
        if (!eq && !maint) return;
        const tag = (eq || "row " + i) + " (" + ws.name + ")";
        const w = (what) => (bad) => warnings.push(tag + ": " + what + " \"" + bad + "\" couldn't be read and was left blank.");
        const assigned = toYmd(g(C.assigned), w("Date Assigned"));
        const doneVal = cellVal(g(C.done));
        const it = {
          id: uid("w"),
          priority: mapPriority(cellVal(g(C.pri))),
          origPriority: cellVal(g(C.pri)),
          assigned,
          eq,
          type: String(cellVal(g(C.type)) || "R").toUpperCase().slice(0, 1),
          maint: String(maint || "").trim(),
          estDays: numOrText(g(C.days)),
          estParts: numOrText(g(C.parts)),
          estMH: numOrText(g(C.mh)),
          status: String(cellVal(g(C.status)) || "").trim(),
          location: String(cellVal(g(C.loc)) || "").trim(),
          target: toYmd(g(C.target), w("Target Completion")),
          completed: completedSheet || doneVal === true || String(doneVal).toUpperCase() === "TRUE",
          completionDate: toYmd(g(C.doneDate), w("Completion Date")),
          actParts: numOrText(g(C.actParts)),
          actMH: numOrText(g(C.actMH)),
          notes: String(cellVal(g(C.notes)) || "").trim(),
          eqDesc: String(cellVal(g(C.desc)) || "").trim(),
          eqCat: String(cellVal(g(C.cat)) || "").trim(),
          createdAt: assigned || today(),
          imported: true, // came from the yard's workbook (can be removed in Settings)
          log: [{ at: new Date().toISOString(), text: "Imported from Equipment Plan workbook" }],
        };
        const yr = Number((assigned || "").slice(0, 4));
        const thisYr = new Date().getFullYear();
        if (yr && (yr < thisYr - 2 || yr > thisYr + 1)) warnings.push(tag + ": Date Assigned is " + mdy(assigned) + ". Check the year.");
        const cy = Number((it.completionDate || "").slice(0, 4));
        if (cy && cy > thisYr + 1) warnings.push(tag + ": Completion Date is " + mdy(it.completionDate) + ". Check the year.");
        if (it.completed && !it.completionDate && !completedSheet) it.completionDate = today();
        out.push(it);
      });
      return out;
    }
    const open = readItems(sheet("open items"), false);
    const done = readItems(sheet("completed items"), true);
    // Make sure every EQ# on the lists exists in the equipment list
    [...open, ...done].forEach((it) => {
      if (it.eq && !seen.has(it.eq)) {
        seen.add(it.eq);
        equipment.push({ id: it.eq, desc: it.eqDesc, category: it.eqCat, qb: "", active: true });
      }
    });
    return { equipment, items: [...open, ...done], openCount: open.filter((i) => !i.completed).length, doneCount: done.length + open.filter((i) => i.completed).length, warnings };
  }

  window.STX_DB = { db, ymd, parseYmd, today, addDays, weekStart, weekEnd, mdy, yymmdd, uid, importWorkbook };
})();
