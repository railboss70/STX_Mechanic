// STX Mechanic Helper – screens and logic.
(function () {
  "use strict";
  window.STX_VERSION = "v1.0";
  const { db, today, addDays, weekStart, weekEnd, mdy, yymmdd, uid, parseYmd, importWorkbook } = window.STX_DB;
  const CK = window.STX_CHECK, RP = window.STX_REPORTS;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const view = $("#view");

  // =====================================================================
  // State (everything is also saved in IndexedDB on the phone)
  // =====================================================================
  const S = {
    eq: new Map(), items: new Map(), insp: new Map(), alerts: new Map(), reports: new Map(),
    settings: { mechanic: "", contacts: [], lastBackup: null, setupDone: false },
    draft: null, alertDraft: null,
  };
  async function loadAll() {
    const [eq, items, insp, alerts, reports] = await Promise.all(["equipment", "items", "inspections", "alerts", "reports"].map((s) => db.all(s)));
    eq.forEach(([k, v]) => S.eq.set(k, v));
    items.forEach(([k, v]) => S.items.set(k, v));
    insp.forEach(([k, v]) => S.insp.set(k, v));
    alerts.forEach(([k, v]) => S.alerts.set(k, v));
    reports.forEach(([k, v]) => S.reports.set(k, v));
    S.settings = Object.assign(S.settings, (await db.get("kv", "settings")) || {});
    S.draft = (await db.get("kv", "draft")) || null;
    S.alertDraft = (await db.get("kv", "alertDraft")) || null;
  }
  const save = {
    eq: (e) => { S.eq.set(e.id, e); return db.put("equipment", e.id, e); },
    item: (it) => { it.updatedAt = new Date().toISOString(); S.items.set(it.id, it); return db.put("items", it.id, it); },
    insp: (x) => { S.insp.set(x.id, x); return db.put("inspections", x.id, x); },
    alert: (x) => { S.alerts.set(x.id, x); return db.put("alerts", x.id, x); },
    report: (x) => { S.reports.set(x.id, x); return db.put("reports", x.id, x); },
    settings: () => db.put("kv", "settings", S.settings),
    draft: () => (S.draft ? db.put("kv", "draft", S.draft) : db.del("kv", "draft")),
    alertDraft: () => (S.alertDraft ? db.put("kv", "alertDraft", S.alertDraft) : db.del("kv", "alertDraft")),
  };
  let draftTimer = null;
  function saveDraftSoon() { clearTimeout(draftTimer); draftTimer = setTimeout(() => { save.draft(); save.alertDraft(); }, 300); }

  // =====================================================================
  // Small helpers
  // =====================================================================
  let toastTimer = null;
  function toast(msg, ms) {
    const t = $("#toast"), bb = $("#bottombar"); t.textContent = msg; t.hidden = false;
    t.style.bottom = (bb.hidden || document.body.classList.contains("typing") ? 16 : bb.offsetHeight + 12) + "px"; // never cover the buttons
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), ms || 2600);
  }
  function modal(html, mount) {
    const root = $("#modal-root");
    root.innerHTML = `<div class="modal-back"><div class="modal" role="dialog">${html}</div></div>`;
    const back = root.firstElementChild;
    const close = () => { root.innerHTML = ""; };
    back.addEventListener("click", (e) => { if (e.target === back) close(); });
    if (mount) mount(back.firstElementChild, close);
    return close;
  }
  function confirmBox(msg, okLabel, danger) {
    return new Promise((resolve) => {
      modal(`<h3>${esc(msg)}</h3><div class="row2"><button class="btn btn-secondary" data-a="no">Cancel</button><button class="btn ${danger ? "btn-danger" : "btn-primary"}" data-a="yes">${esc(okLabel || "OK")}</button></div>`,
        (m, close) => m.addEventListener("click", (e) => { const a = e.target.closest("[data-a]"); if (!a) return; close(); resolve(a.dataset.a === "yes"); }));
    });
  }
  const money = (v) => (v === "" || v == null ? "" : typeof v === "number" ? "$" + v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : String(v));
  function numVal(s) { s = String(s ?? "").replace(/[$,\s]/g, ""); if (s === "") return ""; const n = Number(s); return isNaN(n) ? "" : n; }
  const eqOf = (id) => S.eq.get(id) || { id, desc: "", category: "" };
  function enrich(it) { const e = S.eq.get(it.eq); return Object.assign({}, it, { eqDesc: (e && e.desc) || it.eqDesc || "", eqCat: (e && e.category) || it.eqCat || "" }); }
  const openItems = () => [...S.items.values()].filter((i) => !i.completed);
  function sortItems(list) {
    return list.sort((a, b) => (Number(a.priority) - Number(b.priority)) || ((b.severity === "redtag") - (a.severity === "redtag")) || String(a.target || "9").localeCompare(String(b.target || "9")) || String(a.assigned).localeCompare(String(b.assigned)));
  }
  function needsReview(it) { const ws = weekStart(); return !it.completed && (it.createdAt || it.assigned || "") < ws && it.reviewedWeek !== ws; }
  const PRI_SUB = { 1: "Fix before it's used", 2: "Fix at downtime", 3: "When mechanic has time" };
  function priBadge(it) { return `<span class="pri ${it.completed ? "done" : "p" + it.priority}">${it.completed ? "✓" : esc(it.priority)}</span>`; }
  function sevBadge(sev) {
    if (sev === "redtag") return `<span class="badge red">RED TAG</span>`;
    if (sev === "down") return `<span class="badge red">DOWN</span>`;
    if (sev === "caution") return `<span class="badge amber">CAUTION</span>`;
    return "";
  }
  function typeBadge(t) { return `<span class="badge gray">${esc(t || "")}</span>`; }
  function nowTime() { return new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); }
  function logTo(it, text) { (it.log = it.log || []).push({ at: new Date().toISOString(), text }); }
  function categories() { return [...new Set([...S.eq.values()].map((e) => e.category).filter(Boolean))].sort(); }
  function lastInspection(eqId) { return [...S.insp.values()].filter((x) => x.eq === eqId).sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt))[0]; }
  function fileDownload(blob, name) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }

  // =====================================================================
  // Photos (resized to 1600px JPEG and stored on the phone)
  // =====================================================================
  const photoUrls = new Map();
  function resizeImage(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const max = 1600, sc = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.round(img.naturalWidth * sc), h = Math.round(img.naturalHeight * sc);
        const c = document.createElement("canvas"); c.width = w; c.height = h;
        c.getContext("2d").drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? resolve({ blob: b, w, h }) : reject(new Error("Photo failed"))), "image/jpeg", 0.8);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Couldn't read that photo")); };
      img.src = url;
    });
  }
  function pickPhotos(camera) {
    return new Promise((resolve) => {
      const input = camera ? $("#pick-camera") : $("#pick-gallery");
      input.value = "";
      input.onchange = async () => {
        const ids = [];
        for (const f of Array.from(input.files || [])) {
          try {
            const r = await resizeImage(f);
            const id = uid("p");
            await db.put("photos", id, r);
            ids.push(id);
          } catch (e) { toast(e.message); }
        }
        resolve(ids);
      };
      input.click();
    });
  }
  async function photoUrl(id) {
    if (photoUrls.has(id)) return photoUrls.get(id);
    const p = await db.get("photos", id);
    if (!p) return "";
    const u = URL.createObjectURL(p.blob); photoUrls.set(id, u); return u;
  }
  function blobToDataUrl(blob) { return new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); }); }
  async function photoForPdf(id, caption) {
    const p = await db.get("photos", id);
    if (!p) return null;
    return { dataUrl: await blobToDataUrl(p.blob), w: p.w, h: p.h, caption };
  }
  function thumbsHtml(ids, removable, big) {
    return `<div class="thumbs ${big ? "big" : ""}">${(ids || []).map((id) => `<div class="thumb" data-photo="${id}">${removable ? `<button type="button" data-act="rm-photo" data-id="${id}" aria-label="Remove photo">×</button>` : ""}</div>`).join("")}</div>`;
  }
  async function fillThumbs(root) {
    for (const el of $$(".thumb[data-photo]", root)) {
      const u = await photoUrl(el.dataset.photo);
      if (u) el.style.backgroundImage = `url("${u}")`;
    }
  }
  function photoButtons(scope) {
    return `<div class="photo-btns"><button type="button" class="btn btn-secondary" data-act="photo-cam" data-scope="${scope}">📷 Take photo</button><button type="button" class="btn btn-secondary" data-act="photo-lib" data-scope="${scope}">🖼 From gallery</button></div>`;
  }

  // =====================================================================
  // Router
  // =====================================================================
  const routes = [];
  // Listeners added with on() are removed every time a new screen renders.
  let viewListeners = [];
  function on(type, fn) { view.addEventListener(type, fn); viewListeners.push([type, fn]); }
  function route(re, fn) { routes.push([re, fn]); }
  function go(h) { if (location.hash === h) render(); else location.hash = h; }
  function setBar(title, sub, opts) {
    $("#appbar-title").textContent = title;
    $("#appbar-sub").textContent = sub || "";
    $("#nav-back").hidden = !!(opts && opts.home);
    $("#nav-home").hidden = !!(opts && opts.home);
    $("#stepbar").hidden = true;
    document.title = title === "Mechanic Helper" ? "STX Mechanic Helper" : title + " – STX Mechanic Helper";
  }
  function setBottom(html) {
    const b = $("#bottombar");
    b.innerHTML = html || "";
    b.hidden = !html;
  }
  async function render() {
    const h = location.hash.replace(/^#/, "") || "/";
    document.body.dataset.route = "loading";
    $("#modal-root").innerHTML = "";
    view.onclick = null; view.oninput = null; view.onchange = null;
    viewListeners.forEach(([t, f]) => view.removeEventListener(t, f)); viewListeners = [];
    $("#bottombar").onclick = null;
    for (const [re, fn] of routes) {
      const m = re.exec(h);
      if (m) {
        setBottom("");
        await fn(...m.slice(1).map((x) => (x == null ? undefined : decodeURIComponent(x))));
        window.scrollTo(0, routeScroll.get(h) || 0);
        if ((location.hash.replace(/^#/, "") || "/") === h) document.body.dataset.route = h; // screen finished drawing (used by tests)
        return;
      }
    }
    go("#/");
  }
  const routeScroll = new Map();
  let lastHash = location.hash;
  window.addEventListener("hashchange", () => { routeScroll.set(lastHash.replace(/^#/, "") || "/", window.scrollY); lastHash = location.hash; render(); });
  $("#nav-back").addEventListener("click", () => { if (history.length > 1) history.back(); else go("#/"); });
  $("#nav-home").addEventListener("click", () => go("#/"));
  $("#nav-settings").addEventListener("click", () => go("#/settings"));

  // =====================================================================
  // HOME
  // =====================================================================
  route(/^\/$/, () => {
    setBar("Mechanic Helper", S.settings.mechanic ? "STX · " + S.settings.mechanic : "STX Corporation", { home: true });
    if (!S.eq.size && !S.settings.setupDone) return renderWelcome();
    const open = openItems();
    const p = (n) => open.filter((i) => Number(i.priority) === n).length;
    const red = open.filter((i) => i.severity === "redtag").length;
    const review = open.filter(needsReview).length;
    const outbox = [...S.reports.values()].filter((r) => !r.sentAt).length;
    const days = S.settings.lastBackup ? Math.floor((Date.now() - new Date(S.settings.lastBackup)) / 864e5) : null;
    let banners = "";
    if (S.draft) { const e = eqOf(S.draft.eq); banners += `<button class="banner warn" data-go="#/inspect"><div><b>Inspection in progress: ${esc(e.id)}</b>${esc(e.desc)}. Tap to continue.</div><span class="go">›</span></button>`; }
    if (S.alertDraft && S.alertDraft.eq) banners += `<button class="banner err" data-go="#/alert"><div><b>Unfinished report: ${esc(S.alertDraft.eq)}</b>Tap to finish and send.</div><span class="go">›</span></button>`;
    if (review) banners += `<button class="banner purple" data-go="#/review"><div><b>Update last week's list (${review})</b>Review status, days and parts before adding new items.</div><span class="go">›</span></button>`;
    if (outbox) banners += `<button class="banner info" data-go="#/outbox"><div><b>${outbox} report${outbox > 1 ? "s" : ""} not sent yet</b>${navigator.onLine ? "Tap to send." : "Saved. Send when you have signal."}</div><span class="go">›</span></button>`;
    if (S.items.size && (days === null || days >= 7)) banners += `<button class="banner warn" data-go="#/settings"><div><b>Back up your data</b>${days === null ? "No backup yet." : "Last backup " + days + " days ago."} Everything is only on this phone.</div><span class="go">›</span></button>`;
    view.innerHTML = `
      <div class="home-hero compact"><img src="assets/stx-logo.jpg" alt="STX Corporation" class="home-logo"></div>
      ${banners}
      <div class="stats">
        <div class="stat p1" data-go="#/list"><b>${p(1)}</b><span>Priority 1</span></div>
        <div class="stat p2" data-go="#/list"><b>${p(2)}</b><span>Priority 2</span></div>
        <div class="stat p3" data-go="#/list"><b>${p(3)}</b><span>Priority 3</span></div>
        <div class="stat red" data-go="#/list"><b>${red}</b><span>Red tag</span></div>
      </div>
      <div class="tiles">
        <button class="tile primary wide" data-go="#/pick/inspect"><span class="ti">🔧</span><div><b>Inspect equipment</b><br><small>Pick a unit and run the checklist</small></div></button>
        <button class="tile danger wide" data-go="#/pick/alert"><span class="ti">🚩</span><div><b>Red tag / quick report</b><br><small>Photos + notes, email right now</small></div></button>
        <button class="tile" data-go="#/list"><span class="ti">📋</span><b>Work list</b><small>${open.length} open item${open.length === 1 ? "" : "s"}</small></button>
        <button class="tile" data-go="#/weekly"><span class="ti">📄</span><b>Weekly report</b><small>Week of ${mdy(weekStart())}</small></button>
        <button class="tile" data-go="#/equipment"><span class="ti">🚜</span><b>Equipment</b><small>${[...S.eq.values()].filter((e) => e.active !== false).length} units</small></button>
        <button class="tile" data-go="#/outbox"><span class="ti">📤</span><b>Sent reports</b><small>${outbox ? outbox + " waiting" : "History"}</small></button>
      </div>`;
    view.onclick = (e) => { const g = e.target.closest("[data-go]"); if (g) go(g.dataset.go); };
  });

  function renderWelcome() {
    view.innerHTML = `
      <div class="home-hero"><img src="assets/stx-logo.jpg" alt="STX Corporation" class="home-logo"><h1>Mechanic Helper</h1><p>Inspections, red tags, the work list and the weekly Equipment Plan.</p></div>
      <section class="card">
        <h2>Get started</h2>
        <p class="hint">Load the Equipment Plan workbook (.xlsm or .xlsx). The app copies the <b>EQ List</b> onto this phone, so every unit is ready to pick. Bringing in the yard's work items is optional.</p>
        <button class="btn btn-primary btn-big" data-act="import">Load Equipment Plan workbook</button>
        <button class="btn btn-ghost btn-full" data-act="restore">Restore from a backup file</button>
        <button class="btn btn-ghost btn-full" data-act="empty">Start with an empty list</button>
      </section>
      <section class="card"><h2>Your name</h2><label>Mechanic name (goes on reports)<input type="text" id="w-name" value="${esc(S.settings.mechanic)}" autocapitalize="words" placeholder="First and last name"></label></section>`;
    view.oninput = (e) => { if (e.target.id === "w-name") { S.settings.mechanic = e.target.value.trim(); save.settings(); } };
    view.onclick = async (e) => {
      const a = e.target.closest("[data-act]"); if (!a) return;
      if (a.dataset.act === "import") doImport();
      if (a.dataset.act === "restore") doRestore();
      if (a.dataset.act === "empty") { S.settings.setupDone = true; await save.settings(); go("#/equipment"); }
    };
  }

  // =====================================================================
  // IMPORT / BACKUP
  // =====================================================================
  function doImport() {
    const input = $("#pick-workbook"); input.value = "";
    input.onchange = async () => {
      const f = input.files && input.files[0]; if (!f) return;
      toast("Reading workbook…", 10000);
      let res;
      try { res = await importWorkbook(await f.arrayBuffer()); }
      catch (err) { toast(""); $("#toast").hidden = true; return modal(`<h3>Couldn't read that file</h3><p>${esc(err.message)}</p><button class="btn btn-primary btn-big" data-a="x">OK</button>`, (m, c) => m.onclick = (e) => e.target.closest("[data-a]") && c()); }
      $("#toast").hidden = true;
      const own = [...S.items.values()].filter((i) => !isImported(i)).length;
      const yard = [...S.items.values()].filter(isImported).length;
      modal(`<h3>Import ${esc(f.name)}</h3>
        <p class="hint">${res.equipment.length} units · ${res.openCount} open work items · ${res.doneCount} completed work items</p>
        <div class="opts one" data-seg="mode" style="margin-top:8px">
          <button type="button" data-v="eq" class="on">Equipment list only<small>Recommended. Your work list starts empty and only has what you add in the field.</small></button>
          <button type="button" data-v="all">Equipment + the yard's work items<small>Also copies the workbook's open and completed items. They show on your weekly report.</small></button>
        </div>
        <div id="imp-items" hidden>
          ${yard ? `<p class="lastweek warn">The ${yard} work items from your last import are replaced. Items you added in the app are kept${own ? " (" + own + ")" : ""}.</p>` : ""}
          <p class="hint">Old priority numbers 3 and higher become Priority 3.</p>
          ${res.warnings.length ? `<div class="lastweek warn"><b>Check these after import:</b><ul>${res.warnings.slice(0, 12).map((w) => `<li>${esc(w)}</li>`).join("")}</ul>${res.warnings.length > 12 ? "…and " + (res.warnings.length - 12) + " more" : ""}</div>` : ""}
        </div>
        <p class="hint">Equipment is added or updated. Nothing is removed from the equipment list.</p>
        <div class="row2"><button class="btn btn-secondary" data-a="no">Cancel</button><button class="btn btn-primary" data-a="yes">Import</button></div>`,
      (m, close) => {
        let mode = "eq";
        m.addEventListener("click", async (e) => {
          const b = e.target.closest("[data-seg=mode] > button");
          if (b) { mode = b.dataset.v; $$("[data-seg=mode] > button", m).forEach((x) => x.classList.toggle("on", x === b)); $("#imp-items", m).hidden = mode !== "all"; return; }
          const a = e.target.closest("[data-a]"); if (!a) return;
          if (a.dataset.a === "no") return close();
          for (const eq of res.equipment) { const old = S.eq.get(eq.id); await save.eq(Object.assign({}, old || {}, eq, old ? { active: old.active } : {})); }
          let msg = "Imported " + res.equipment.length + " units";
          if (mode === "all") {
            await removeImported();
            const ws = weekStart();
            // Items already on the list are this week's starting point – no Monday review needed right away.
            await db.putMany("items", res.items.map((it) => { it.reviewedWeek = ws; S.items.set(it.id, it); return [it.id, it]; }));
            msg += " and " + res.items.length + " work items";
          }
          S.settings.setupDone = true; await save.settings();
          close(); toast(msg); go("#/");
        });
      });
    };
    input.click();
  }
  // Work items that came from the yard's workbook (not added in the app)
  function isImported(it) { return !!it.imported || ((it.log || [])[0] || {}).text === "Imported from Equipment Plan workbook"; }
  // Deletes them outright – they are NOT marked completed, so they never show on a weekly report.
  async function removeImported() {
    const ids = [...S.items.values()].filter(isImported).map((i) => i.id);
    for (const id of ids) { S.items.delete(id); await db.del("items", id); }
    return ids.length;
  }
  async function doBackup() {
    toast("Building backup…", 10000);
    const photos = {};
    for (const [k, v] of await db.all("photos")) photos[k] = { dataUrl: await blobToDataUrl(v.blob), w: v.w, h: v.h };
    const data = { app: "stx-mechanic-helper", version: 1, exportedAt: new Date().toISOString(), settings: S.settings,
      equipment: [...S.eq.values()], items: [...S.items.values()], inspections: [...S.insp.values()], alerts: [...S.alerts.values()], reports: [...S.reports.values()], photos };
    const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
    const name = "Mechanic Helper backup " + yymmdd(today()) + ".json";
    const file = new File([blob], name, { type: "application/json" });
    S.settings.lastBackup = new Date().toISOString(); await save.settings();
    $("#toast").hidden = true;
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); toast("Backup saved"); return; }
    } catch (e) { if (e.name === "AbortError") return; }
    fileDownload(blob, name); toast("Backup downloaded");
  }
  function doRestore() {
    const input = $("#pick-backup"); input.value = "";
    input.onchange = async () => {
      const f = input.files && input.files[0]; if (!f) return;
      let data;
      try { data = JSON.parse(await f.text()); if (data.app !== "stx-mechanic-helper") throw new Error(); }
      catch (e) { return toast("That isn't a Mechanic Helper backup file"); }
      if (!(await confirmBox("Replace everything on this phone with the backup from " + new Date(data.exportedAt).toLocaleDateString() + "?", "Restore", true))) return;
      for (const s of ["equipment", "items", "inspections", "alerts", "reports", "photos"]) await db.clear(s);
      await db.putMany("equipment", data.equipment.map((x) => [x.id, x]));
      await db.putMany("items", data.items.map((x) => [x.id, x]));
      await db.putMany("inspections", (data.inspections || []).map((x) => [x.id, x]));
      await db.putMany("alerts", (data.alerts || []).map((x) => [x.id, x]));
      await db.putMany("reports", (data.reports || []).map((x) => [x.id, x]));
      for (const [k, p] of Object.entries(data.photos || {})) { const blob = await (await fetch(p.dataUrl)).blob(); await db.put("photos", k, { blob, w: p.w, h: p.h }); }
      S.settings = Object.assign({}, data.settings || {}, { setupDone: true }); await save.settings();
      [S.eq, S.items, S.insp, S.alerts, S.reports].forEach((m) => m.clear());
      await loadAll(); toast("Backup restored"); go("#/");
    };
    input.click();
  }

  // =====================================================================
  // EQUIPMENT LIST / PICKER
  // =====================================================================
  const listState = { q: "", cat: "", retired: false };
  function eqMatches(e, q) {
    if (!q) return true;
    const hay = (e.id + " " + e.desc + " " + e.category + " " + (e.qb || "")).toLowerCase();
    return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
  }
  function renderEquipList(mode) {
    const titles = { browse: "Equipment", inspect: "Pick equipment to inspect", alert: "Pick equipment to report", item: "Pick equipment" };
    setBar(titles[mode], mode === "browse" ? "Search by EQ#, name or category" : "");
    const cats = categories();
    view.innerHTML = `
      <div class="search"><input type="search" id="eq-q" placeholder="Search EQ#, name or category (e.g. backhoes)" value="${esc(listState.q)}" autocomplete="off" enterkeyhint="search">
        <div class="catbar" id="catbar"><button class="${listState.cat ? "" : "on"}" data-cat="">All</button>${cats.map((c) => `<button data-cat="${esc(c)}" class="${listState.cat === c ? "on" : ""}">${esc(c)}</button>`).join("")}</div>
      </div>
      <div id="eq-results"></div>
      ${mode === "browse" ? `<label class="check"><input type="checkbox" id="eq-retired" ${listState.retired ? "checked" : ""}> Show retired / sold units</label>` : ""}`;
    if (mode === "browse") setBottom(`<button class="btn btn-primary btn-big" data-act="add-eq">+ Add equipment</button>`);
    const openBy = {};
    openItems().forEach((i) => { openBy[i.eq] = openBy[i.eq] || { n: 0, red: false }; openBy[i.eq].n++; if (i.severity === "redtag") openBy[i.eq].red = true; });
    const draw = () => {
      const list = [...S.eq.values()].filter((e) => (listState.retired || e.active !== false) && (!listState.cat || e.category === listState.cat) && eqMatches(e, listState.q))
        .sort((a, b) => (a.category || "").localeCompare(b.category || "") || String(a.id).localeCompare(String(b.id)));
      const groups = {};
      list.forEach((e) => (groups[e.category || "Uncategorized"] = groups[e.category || "Uncategorized"] || []).push(e));
      const out = Object.entries(groups).map(([cat, eqs]) => `<div class="grp-title">${esc(cat)}<span>${eqs.length}</span></div><div class="rows">${eqs.map((e) => {
        const ob = openBy[e.id], li = lastInspection(e.id);
        return `<button class="row ${e.active === false ? "retired" : ""}" data-eq="${esc(e.id)}"><div class="main"><div class="t1"><span class="eqid">${esc(e.id)}</span>${ob && ob.red ? `<span class="badge red">RED TAG</span>` : ""}${e.active === false ? `<span class="badge gray">RETIRED</span>` : ""}</div><div class="t2">${esc(e.desc)}</div>${li ? `<div class="t3">Inspected ${mdy(li.date)}</div>` : ""}</div><div class="side">${ob ? `<span class="badge amber">${ob.n} open</span>` : ""}</div></button>`;
      }).join("")}</div>`).join("");
      $("#eq-results").innerHTML = out || `<p class="empty center" style="text-align:center;padding:20px">No equipment matches "${esc(listState.q)}".</p>`;
    };
    draw();
    view.oninput = (e) => { if (e.target.id === "eq-q") { listState.q = e.target.value; draw(); } };
    view.onchange = (e) => { if (e.target.id === "eq-retired") { listState.retired = e.target.checked; draw(); } };
    view.onclick = (e) => {
      const c = e.target.closest("[data-cat]");
      if (c) { listState.cat = c.dataset.cat; $$("#catbar button").forEach((b) => b.classList.toggle("on", b === c)); draw(); return; }
      const r = e.target.closest("[data-eq]"); if (!r) return;
      const id = r.dataset.eq;
      if (mode === "browse") go("#/unit/" + encodeURIComponent(id));
      if (mode === "inspect") startInspection(id);
      if (mode === "alert") startAlert(id);
    };
    $("#bottombar").onclick = (e) => { if (e.target.closest("[data-act=add-eq]")) go("#/unit-edit/new"); };
  }
  route(/^\/equipment$/, () => renderEquipList("browse"));
  route(/^\/pick\/(inspect|alert)$/, (m) => renderEquipList(m));

  // =====================================================================
  // UNIT DETAIL + EDIT
  // =====================================================================
  route(/^\/unit\/(.+)$/, async (id) => {
    const e = S.eq.get(id);
    if (!e) return go("#/equipment");
    setBar(e.id, e.desc);
    const items = [...S.items.values()].filter((i) => i.eq === id);
    const open = sortItems(items.filter((i) => !i.completed));
    const done = items.filter((i) => i.completed).sort((a, b) => String(b.completionDate).localeCompare(String(a.completionDate)));
    const insps = [...S.insp.values()].filter((x) => x.eq === id).sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
    const alerts = [...S.alerts.values()].filter((x) => x.eq === id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    view.innerHTML = `
      <section class="card">
        <div class="unit-head"><div class="main"><div class="eqid big">${esc(e.id)}</div><div class="t2">${esc(e.desc)}</div></div>${open.some((i) => i.severity === "redtag") ? `<span class="badge red">RED TAG</span>` : ""}${e.active === false ? `<span class="badge gray">RETIRED</span>` : ""}</div>
        <dl class="kv"><dt>Category</dt><dd>${esc(e.category || "–")}</dd>${e.qb ? `<dt>QB #</dt><dd>${esc(e.qb)}</dd>` : ""}${e.lastHours ? `<dt>Hours</dt><dd>${esc(e.lastHours)} <small>(${mdy(e.lastReadingDate)})</small></dd>` : ""}${e.lastMiles ? `<dt>Miles</dt><dd>${esc(e.lastMiles)} <small>(${mdy(e.lastReadingDate)})</small></dd>` : ""}${e.notes ? `<dt>Notes</dt><dd>${esc(e.notes)}</dd>` : ""}</dl>
        <div class="actions">
          <button class="btn btn-primary" data-act="inspect">🔧 Inspect</button>
          <button class="btn btn-danger" data-act="alert">🚩 Red tag / report</button>
          <button class="btn btn-secondary" data-act="add-item">+ Work item</button>
          <button class="btn btn-secondary" data-act="edit">Edit unit</button>
        </div>
      </section>
      <div class="grp-title">Open work<span>${open.length}</span></div>
      <div class="rows">${open.map(itemRow).join("") || `<div class="row"><div class="main t2">Nothing open.</div></div>`}</div>
      <div class="grp-title">Inspections<span>${insps.length}</span></div>
      <div class="rows">${insps.map((x) => { const f = Object.values(x.answers || {}).filter((a) => a.v === "F").length; return `<button class="row" data-go="#/inspection/${x.id}"><div class="main"><div class="t1">${mdy(x.date)} ${f ? `<span class="badge red">${f} fail</span>` : `<span class="badge green">All pass</span>`}</div><div class="t2">${esc(x.mechanic || "")}${x.hours ? " · " + esc(x.hours) + " hrs" : ""}${x.miles ? " · " + esc(x.miles) + " mi" : ""}</div></div><div class="side">›</div></button>`; }).join("") || `<div class="row"><div class="main t2">No inspections yet.</div></div>`}</div>
      ${alerts.length ? `<div class="grp-title">Quick reports<span>${alerts.length}</span></div><div class="rows">${alerts.map((a) => `<button class="row" data-go="#/send/${a.reportId}"><div class="main"><div class="t1">${mdy(a.date)} ${sevBadge(a.severity)}</div><div class="t2">${esc(a.title)}</div></div><div class="side">›</div></button>`).join("")}</div>` : ""}
      <div class="grp-title">Completed work<span>${done.length}</span></div>
      <div class="rows">${done.slice(0, 15).map(itemRow).join("") || `<div class="row"><div class="main t2">None yet.</div></div>`}</div>`;
    view.onclick = (ev) => {
      const g = ev.target.closest("[data-go]"); if (g) return go(g.dataset.go);
      const it = ev.target.closest("[data-item]"); if (it) return go("#/item/" + it.dataset.item);
      const a = ev.target.closest("[data-act]"); if (!a) return;
      if (a.dataset.act === "inspect") startInspection(id);
      if (a.dataset.act === "alert") startAlert(id);
      if (a.dataset.act === "add-item") go("#/item/new/" + encodeURIComponent(id));
      if (a.dataset.act === "edit") go("#/unit-edit/" + encodeURIComponent(id));
    };
  });

  route(/^\/unit-edit\/(.+)$/, (id) => {
    const isNew = id === "new";
    const e = isNew ? { id: "", desc: "", category: listState.cat || "", qb: "", active: true, notes: "" } : S.eq.get(id);
    if (!e) return go("#/equipment");
    setBar(isNew ? "Add equipment" : "Edit " + e.id, isNew ? "" : e.desc);
    view.innerHTML = `
      <div id="ue-err"></div>
      <section class="card"><div class="field-stack">
        <label>EQ #<input id="ue-id" type="text" value="${esc(e.id)}" autocapitalize="characters" autocomplete="off" ${isNew ? "" : "readonly"} placeholder="e.g. LB0900"></label>
        <label>Description<input id="ue-desc" type="text" value="${esc(e.desc)}" placeholder="e.g. Case 580SN"></label>
        <label>Category<input id="ue-cat" type="text" list="ue-cats" value="${esc(e.category)}" placeholder="Pick or type a category"><datalist id="ue-cats">${categories().map((c) => `<option value="${esc(c)}">`).join("")}</datalist></label>
        <label>QB Mapping #<input id="ue-qb" type="text" value="${esc(e.qb || "")}" inputmode="decimal"></label>
        <label>Notes<textarea id="ue-notes" rows="2">${esc(e.notes || "")}</textarea></label>
      </div></section>
      ${isNew ? "" : `<section class="card"><h2>Status</h2>${e.active === false ? `<p class="hint">This unit is retired and hidden from the pick lists. Its history is kept.</p><button class="btn btn-secondary btn-full" data-act="restore">Put back in service</button>` : `<p class="hint">Sold, auctioned or returned? Retiring hides it from the pick lists and keeps its history.</p><button class="btn btn-danger btn-full" data-act="retire">Retire / remove from list</button>`}</section>`}`;
    setBottom(`<button class="btn btn-primary btn-big" data-act="save">Save</button>`);
    view.onclick = async (ev) => {
      const a = ev.target.closest("[data-act]"); if (!a) return;
      if (a.dataset.act === "retire") { if (!(await confirmBox("Retire " + e.id + "? It's hidden from the pick lists but its history stays.", "Retire", true))) return; e.active = false; await save.eq(e); toast(e.id + " retired"); history.back(); }
      if (a.dataset.act === "restore") { e.active = true; await save.eq(e); toast(e.id + " back in service"); render(); }
    };
    $("#bottombar").onclick = async (ev) => {
      if (!ev.target.closest("[data-act=save]")) return;
      const nid = $("#ue-id").value.trim().toUpperCase();
      const errs = [];
      if (!nid) errs.push("EQ # is required");
      if (isNew && S.eq.has(nid)) errs.push(nid + " already exists");
      if (!$("#ue-desc").value.trim()) errs.push("Description is required");
      if (errs.length) { $("#ue-err").innerHTML = `<div class="err-box"><b>Fix this first:</b><ul>${errs.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`; window.scrollTo(0, 0); return; }
      Object.assign(e, { id: nid, desc: $("#ue-desc").value.trim(), category: $("#ue-cat").value.trim(), qb: $("#ue-qb").value.trim(), notes: $("#ue-notes").value.trim() });
      await save.eq(e); toast("Saved " + e.id);
      if (isNew) location.replace("#/unit/" + encodeURIComponent(e.id)); else history.back();
    };
  });

  // =====================================================================
  // WORK LIST
  // =====================================================================
  function itemRow(it) {
    const e = eqOf(it.eq);
    const late = !it.completed && it.target && it.target < today();
    return `<button class="row" data-item="${it.id}">${priBadge(it)}<div class="main"><div class="t1"><span class="eqid">${esc(it.eq)}</span> <span style="font-weight:600">${esc(e.desc || it.eqDesc || "")}</span> ${sevBadge(!it.completed && it.severity)} ${needsReview(it) ? `<span class="badge" style="background:var(--purple-bg);color:var(--purple)">REVIEW</span>` : ""}</div><div class="t2">${typeBadge(it.type)} ${esc(it.maint)}</div><div class="t3">${it.completed ? "Completed " + mdy(it.completionDate) + (it.actParts !== "" && it.actParts != null ? " · " + money(it.actParts) : "") : esc(it.status || "No status")}</div></div><div class="side">${it.completed ? "" : it.target ? `<span class="${late ? "late" : ""}">${late ? "Late<br>" : "Due<br>"}${mdy(it.target)}</span>` : ""}</div></button>`;
  }
  const listTab = { t: "open" };
  route(/^\/list$/, () => {
    setBar("Work list", "Week of " + mdy(weekStart()));
    const ws = weekStart(), we = weekEnd();
    const open = sortItems(openItems());
    const doneWk = [...S.items.values()].filter((i) => i.completed && i.completionDate >= ws && i.completionDate <= we).sort((a, b) => b.completionDate.localeCompare(a.completionDate));
    const allDone = [...S.items.values()].filter((i) => i.completed).sort((a, b) => String(b.completionDate).localeCompare(String(a.completionDate)));
    const draw = () => {
      const list = listTab.t === "open" ? open : listTab.t === "week" ? doneWk : allDone;
      const q = (listState.wq || "").toLowerCase();
      const shown = list.filter((i) => !q || (i.eq + " " + (eqOf(i.eq).desc || i.eqDesc) + " " + i.maint + " " + i.status + " " + (eqOf(i.eq).category || "")).toLowerCase().includes(q));
      let html = "";
      if (listTab.t === "open") {
        [1, 2, 3].forEach((p) => {
          const g = shown.filter((i) => Number(i.priority) === p);
          if (g.length) html += `<div class="grp-title">Priority ${p} · ${PRI_SUB[p]}<span>${g.length}</span></div><div class="rows">${g.map(itemRow).join("")}</div>`;
        });
      } else html = shown.length ? `<div class="rows">${shown.slice(0, 200).map(itemRow).join("")}</div>` : "";
      $("#wl").innerHTML = html || `<p class="empty" style="text-align:center;padding:24px">${listTab.t === "open" ? "Nothing open. Nice." : "Nothing here yet."}</p>`;
    };
    view.innerHTML = `
      <div class="tabs" id="wl-tabs"><button data-t="open" class="${listTab.t === "open" ? "on" : ""}">Open <span>${open.length}</span></button><button data-t="week" class="${listTab.t === "week" ? "on" : ""}">Done this wk <span>${doneWk.length}</span></button><button data-t="all" class="${listTab.t === "all" ? "on" : ""}">All done</button></div>
      <input type="search" id="wl-q" placeholder="Filter by EQ#, name, work or status" value="${esc(listState.wq || "")}" style="margin-bottom:6px;border-radius:99px">
      <div id="wl"></div>`;
    draw();
    setBottom(`<div class="row2" style="max-width:616px;margin:0 auto"><button class="btn btn-secondary" data-go="#/weekly">Weekly report</button><button class="btn btn-primary" data-act="add">+ Add work item</button></div>`);
    view.oninput = (e) => { if (e.target.id === "wl-q") { listState.wq = e.target.value; draw(); } };
    view.onclick = (e) => {
      const t = e.target.closest("[data-t]"); if (t) { listTab.t = t.dataset.t; $$("#wl-tabs button").forEach((b) => b.classList.toggle("on", b === t)); draw(); return; }
      const it = e.target.closest("[data-item]"); if (it) go("#/item/" + it.dataset.item);
    };
    $("#bottombar").onclick = (e) => { const g = e.target.closest("[data-go]"); if (g) go(g.dataset.go); if (e.target.closest("[data-act=add]")) go("#/item/new"); };
  });

  // =====================================================================
  // WORK ITEM (add / edit / complete)
  // =====================================================================
  function segHtml(name, opts, val, cls) {
    return `<div class="opts ${cls || ""}" data-seg="${name}">${opts.map((o) => `<button type="button" data-v="${esc(o.v)}" class="${o.cls || ""} ${String(val) === String(o.v) ? "on" : ""}">${esc(o.label)}${o.sub ? `<small>${esc(o.sub)}</small>` : ""}</button>`).join("")}</div>`;
  }
  function bindSegs(root, onPick) {
    on("click", (e) => {
      const b = e.target.closest("[data-seg] > button"); if (!b) return;
      const seg = b.parentElement;
      $$("button", seg).forEach((x) => x.classList.toggle("on", x === b));
      onPick(seg.dataset.seg, b.dataset.v, seg);
    });
  }
  const STATUS_SUGGEST = ["Not started", "Order parts", "Parts ordered", "Waiting on parts", "Parts on hand", "In progress", "Waiting on approval", "Send to outside shop", "At outside shop", "Waiting on equipment to come in", "Ready for pickup"];
  function completeModal(it, after) {
    modal(`<h3>Complete ${esc(it.eq)}</h3><p class="hint">${esc(it.maint)}</p>
      <div class="field-stack">
        <label>Completion date<input type="date" id="c-date" value="${esc(it.completionDate || today())}"></label>
        <div class="grid2"><label>Actual parts $<input type="text" inputmode="decimal" id="c-parts" value="${esc(it.actParts ?? "")}" placeholder="0"></label>
        <label>Actual man-hours<input type="text" inputmode="decimal" id="c-mh" value="${esc(it.actMH ?? "")}" placeholder="0"></label></div>
        <label>Notes<textarea id="c-notes" rows="2" placeholder="What was done (optional)">${esc(it.notes || "")}</textarea></label>
      </div><div id="c-err"></div>
      <div class="row2" style="margin-top:12px"><button class="btn btn-secondary" data-a="no">Cancel</button><button class="btn btn-primary" data-a="yes">Mark complete</button></div>`,
    (m, close) => m.addEventListener("click", async (e) => {
      const a = e.target.closest("[data-a]"); if (!a) return;
      if (a.dataset.a === "no") return close();
      const d = $("#c-date").value, p = numVal($("#c-parts").value), mh = numVal($("#c-mh").value);
      const errs = [];
      if (!d) errs.push("Completion date"); if (p === "") errs.push("Actual parts $ (enter 0 if none)"); if (mh === "") errs.push("Actual man-hours");
      [["#c-date", !d], ["#c-parts", p === ""], ["#c-mh", mh === ""]].forEach(([s, bad]) => $(s).classList.toggle("invalid", bad));
      if (errs.length) { $("#c-err").innerHTML = `<div class="err-box" style="margin-top:10px"><b>Needed to complete:</b><ul>${errs.map((x) => `<li>${x}</li>`).join("")}</ul></div>`; return; }
      Object.assign(it, { completed: true, completionDate: d, actParts: p, actMH: mh, notes: $("#c-notes").value.trim(), reviewedWeek: weekStart() });
      logTo(it, "Completed " + mdy(d) + " · parts " + money(p) + " · " + mh + " MH");
      await save.item(it); close(); toast(it.eq + " completed and moved off the open list"); after && after();
    }));
  }
  route(/^\/item\/new(?:\/(.+))?$/, (eqId) => renderItemForm(null, eqId));
  route(/^\/item\/([^/]+)$/, (id) => (S.items.has(id) ? renderItemForm(S.items.get(id)) : go("#/list")));
  function renderItemForm(existing, eqId) {
    const isNew = !existing;
    const it = existing ? JSON.parse(JSON.stringify(existing)) : { id: uid("w"), priority: "", assigned: today(), eq: eqId || "", type: "", maint: "", estDays: "", estParts: "", estMH: "", status: "Not started", location: "", target: "", completed: false, completionDate: "", actParts: "", actMH: "", notes: "", severity: "", createdAt: today(), log: [] };
    const e = eqOf(it.eq);
    setBar(isNew ? "New work item" : (it.completed ? "Completed · " : "") + it.eq, isNew ? "" : e.desc || it.eqDesc);
    const src = it.source ? (it.source.kind === "inspection" ? S.insp.get(it.source.id) : S.alerts.get(it.source.id)) : null;
    view.innerHTML = `
      <div id="if-err"></div>
      ${it.completed ? `<div class="lastweek" style="background:var(--good-bg);color:var(--good)"><b style="color:var(--good)">Completed ${mdy(it.completionDate)}</b> · parts ${esc(money(it.actParts) || "–")} · ${esc(it.actMH === "" ? "–" : it.actMH)} MH</div>` : ""}
      ${!isNew && needsReview(existing) ? `<div class="lastweek">Carried over from last week. Saving marks it reviewed for this week.</div>` : ""}
      <section class="card"><div class="field-stack">
        <label>Equipment (EQ #)<input id="if-eq" type="text" list="if-eqs" value="${esc(it.eq)}" autocapitalize="characters" autocomplete="off" placeholder="Type EQ# or name"><datalist id="if-eqs">${[...S.eq.values()].filter((x) => x.active !== false).map((x) => `<option value="${esc(x.id)}">${esc(x.desc)} · ${esc(x.category)}</option>`).join("")}</datalist></label>
        <div id="if-eqname" class="hint" style="margin-top:-6px">${esc(e.desc ? e.desc + " · " + e.category : "")}</div>
        <div><div class="fq2">Priority</div>${segHtml("priority", CK.FOLLOW.priority.map((o) => ({ ...o, cls: "pri-" + o.v })), it.priority, "three")}</div>
        <div><div class="fq2">Type</div>${segHtml("type", CK.FOLLOW.type, it.type, "three")}</div>
        <label>Maintenance description<textarea id="if-maint" rows="2" placeholder="What needs to be done">${esc(it.maint)}</textarea></label>
        <div class="grid3"><label>Est. days<input id="if-days" type="text" inputmode="numeric" value="${esc(it.estDays)}"></label><label>Est. parts $<input id="if-parts" type="text" inputmode="decimal" value="${esc(it.estParts)}" placeholder="TBD"></label><label>Est. MH<input id="if-mh" type="text" inputmode="decimal" value="${esc(it.estMH)}" placeholder="TBD"></label></div>
        <label>Status / delays<input id="if-status" type="text" list="if-sts" value="${esc(it.status)}"><datalist id="if-sts">${STATUS_SUGGEST.map((s) => `<option value="${esc(s)}">`).join("")}</datalist></label>
        <div><div class="fq2">Repair location</div>${segHtml("location", CK.FOLLOW.location.map((l) => ({ v: l, label: l })), it.location, "three")}</div>
        <div class="grid2"><label>Date assigned<input id="if-assigned" type="date" value="${esc(it.assigned)}"></label><label>Target completion<input id="if-target" type="date" value="${esc(it.target)}"></label></div>
        <div><div class="fq2">Condition <span class="opt">optional</span></div>${segHtml("severity", CK.FOLLOW.severity.map((o) => ({ ...o, cls: "sev-" + o.v })), it.severity, "")}</div>
        <label>Notes<textarea id="if-notes" rows="3">${esc(it.notes)}</textarea></label>
      </div></section>
      ${it.photos && it.photos.length ? `<section class="card"><h2>Photos</h2>${thumbsHtml(it.photos, false, true)}</section>` : ""}
      ${src ? `<section class="card"><h2>From</h2><button class="btn btn-secondary btn-full" data-go="${it.source.kind === "inspection" ? "#/inspection/" + src.id : "#/send/" + src.reportId}">${it.source.kind === "inspection" ? "Inspection" : "Quick report"} on ${mdy(src.date)}</button></section>` : ""}
      ${!isNew ? `<section class="card"><h2>History</h2><ul class="log">${(it.log || []).slice().reverse().map((l) => `<li>${new Date(l.at).toLocaleDateString()} · ${esc(l.text)}</li>`).join("") || "<li>No changes yet</li>"}</ul>
        <button class="btn btn-ghost btn-full danger-text" data-act="delete">Remove from list (not completed)</button></section>` : ""}`;
    fillThumbs(view);
    setBottom(isNew ? `<button class="btn btn-primary btn-big" data-act="save">Add to work list</button>`
      : it.completed ? `<div class="row2" style="max-width:616px;margin:0 auto"><button class="btn btn-secondary" data-act="reopen">Reopen</button><button class="btn btn-primary" data-act="save">Save</button></div>`
        : `<div class="row2" style="max-width:616px;margin:0 auto"><button class="btn btn-secondary" data-act="complete">✓ Complete</button><button class="btn btn-primary" data-act="save">Save</button></div>`);
    let targetTouched = !!it.target && !isNew;
    bindSegs(view, (name, v) => { it[name] = name === "priority" ? Number(v) : v; });
    view.oninput = (ev) => {
      if (ev.target.id === "if-eq") { const x = S.eq.get(ev.target.value.trim().toUpperCase()) || S.eq.get(ev.target.value.trim()); $("#if-eqname").textContent = x ? x.desc + " · " + x.category : ""; }
      if (ev.target.id === "if-target") targetTouched = true;
      if ((ev.target.id === "if-days" || ev.target.id === "if-assigned") && !targetTouched) {
        const d = numVal($("#if-days").value), a = $("#if-assigned").value;
        $("#if-target").value = d !== "" && a ? addDays(a, Math.round(d)) : "";
      }
    };
    view.onclick = async (ev) => {
      const g = ev.target.closest("[data-go]"); if (g) return go(g.dataset.go);
      if (ev.target.closest("[data-act=delete]")) {
        if (!(await confirmBox("Remove this item? It's deleted, not marked completed, so it won't show on any weekly report.", "Remove", true))) return;
        S.items.delete(it.id); await db.del("items", it.id); toast("Deleted"); history.back();
      }
    };
    function collect() {
      const raw = $("#if-eq").value.trim();
      const eqv = S.eq.has(raw) ? raw : S.eq.has(raw.toUpperCase()) ? raw.toUpperCase() : raw;
      Object.assign(it, { eq: eqv, maint: $("#if-maint").value.trim(), estDays: numVal($("#if-days").value), estParts: numVal($("#if-parts").value), estMH: numVal($("#if-mh").value), status: $("#if-status").value.trim(), assigned: $("#if-assigned").value, target: $("#if-target").value, notes: $("#if-notes").value.trim() });
      const errs = [];
      if (!it.eq || !S.eq.has(it.eq)) errs.push(["#if-eq", "Pick equipment from the list"]);
      if (!it.priority) errs.push(["[data-seg=priority]", "Priority"]);
      if (!it.type) errs.push(["[data-seg=type]", "Type (Repair / Maintenance / Upgrade)"]);
      if (!it.maint) errs.push(["#if-maint", "Maintenance description"]);
      $$(".invalid,.missing-field", view).forEach((x) => x.classList.remove("invalid", "missing-field"));
      if (errs.length) {
        errs.forEach(([s]) => { const el = $(s, view); if (el) el.classList.add(el.tagName === "DIV" ? "missing-field" : "invalid"); });
        $("#if-err").innerHTML = `<div class="err-box"><b>Missing:</b><ul>${errs.map(([, m]) => `<li>${m}</li>`).join("")}</ul></div>`; window.scrollTo(0, 0);
        return false;
      }
      return true;
    }
    function changes() {
      if (isNew) return "Added";
      const names = { priority: "Priority", type: "Type", maint: "Description", estDays: "Est. days", estParts: "Est. parts", estMH: "Est. MH", status: "Status", location: "Location", target: "Target", notes: "Notes", eq: "EQ#", severity: "Condition", assigned: "Assigned" };
      const ch = Object.keys(names).filter((k) => String(existing[k] ?? "") !== String(it[k] ?? "")).map((k) => names[k] + (k === "notes" || k === "maint" ? "" : ": " + (k === "target" || k === "assigned" ? mdy(it[k]) : it[k] === "" ? "–" : it[k])));
      return ch.length ? "Updated " + ch.join(", ") : "";
    }
    $("#bottombar").onclick = async (ev) => {
      const a = ev.target.closest("[data-act]"); if (!a) return;
      if (a.dataset.act === "reopen") { it.completed = false; it.completionDate = ""; logTo(it, "Reopened"); await save.item(it); toast("Reopened"); return render(); }
      if (!collect()) return;
      const c = changes(); if (c) logTo(it, c);
      it.reviewedWeek = weekStart();
      if (a.dataset.act === "complete") { await save.item(it); return completeModal(it, () => history.back()); }
      await save.item(it); toast(isNew ? "Added to work list" : "Saved");
      history.back();
    };
  }

  // =====================================================================
  // MONDAY REVIEW
  // =====================================================================
  route(/^\/review$/, () => {
    setBar("Update last week's list", "Week of " + mdy(weekStart()));
    const list = sortItems(openItems().filter(needsReview));
    if (!list.length) {
      view.innerHTML = `<div class="done-body"><div class="done-check">✓</div><h2>All caught up</h2><p class="done-summary">Every item carried over from last week has been reviewed.</p><button class="btn btn-primary btn-big" data-go="#/">Home</button></div>`;
      view.onclick = (e) => { const g = e.target.closest("[data-go]"); if (g) go(g.dataset.go); };
      return;
    }
    view.innerHTML = `<p class="hint">Before adding new work, update each item that carried over: status, days left, parts and hours. Tap <b>Still open ✓</b> to keep it on this week's list, or <b>Complete</b> to take it off.</p>
      ${list.map((it) => { const e = eqOf(it.eq); return `<section class="card rv-card p${it.priority}" data-rv="${it.id}">
        <div class="rv-head">${priBadge(it)}<div class="main"><div class="t1"><span class="eqid">${esc(it.eq)}</span> ${esc(e.desc || it.eqDesc)} ${sevBadge(it.severity)}</div><div class="t2">${typeBadge(it.type)} ${esc(it.maint)}</div><div class="t3">Assigned ${mdy(it.assigned)}${it.target ? " · target " + mdy(it.target) : ""}</div></div></div>
        <div class="field-stack">
          ${segHtml("priority", CK.FOLLOW.priority.map((o) => ({ v: o.v, label: "P" + o.v, cls: "pri-" + o.v })), it.priority, "three")}
          <label>Status / delays<input type="text" data-f="status" list="rv-sts" value="${esc(it.status)}"></label>
          <div class="grid3"><label>Est. days<input type="text" inputmode="numeric" data-f="estDays" value="${esc(it.estDays)}"></label><label>Est. parts $<input type="text" inputmode="decimal" data-f="estParts" value="${esc(it.estParts)}" placeholder="TBD"></label><label>Est. MH<input type="text" inputmode="decimal" data-f="estMH" value="${esc(it.estMH)}" placeholder="TBD"></label></div>
          <label>Target completion<input type="date" data-f="target" value="${esc(it.target)}"></label>
          <label>Notes<textarea data-f="notes" rows="2">${esc(it.notes)}</textarea></label>
        </div>
        <div class="row2" style="margin-top:10px"><button class="btn btn-secondary" data-act="complete">Complete…</button><button class="btn btn-primary" data-act="ok">Still open ✓</button></div>
      </section>`; }).join("")}
      <datalist id="rv-sts">${STATUS_SUGGEST.map((s) => `<option value="${esc(s)}">`).join("")}</datalist>`;
    setBottom(`<button class="btn btn-secondary btn-big" data-act="all">Mark all reviewed (no changes)</button>`);
    const edits = {};
    bindSegs(view, (name, v, seg) => { const id = seg.closest("[data-rv]").dataset.rv; (edits[id] = edits[id] || {})[name] = Number(v); });
    view.oninput = (e) => { const f = e.target.dataset.f; if (!f) return; const id = e.target.closest("[data-rv]").dataset.rv; (edits[id] = edits[id] || {})[f] = e.target.value; };
    async function apply(id) {
      const it = S.items.get(id), ed = edits[id] || {};
      const ch = [];
      for (const [k, v0] of Object.entries(ed)) {
        const v = ["estDays", "estParts", "estMH"].includes(k) ? numVal(v0) : typeof v0 === "string" ? v0.trim() : v0;
        if (String(it[k] ?? "") !== String(v ?? "")) { it[k] = v; ch.push(k); }
      }
      it.reviewedWeek = weekStart();
      logTo(it, "Weekly review" + (ch.length ? ": updated " + ch.join(", ") : ": no changes"));
      await save.item(it);
    }
    view.onclick = async (e) => {
      const a = e.target.closest("[data-act]"); if (!a) return;
      const card = a.closest("[data-rv]"), id = card.dataset.rv;
      if (a.dataset.act === "ok") { await apply(id); card.classList.add("reviewed"); card.querySelector(".row2").innerHTML = `<div class="badge green" style="grid-column:1/-1;text-align:center;padding:8px">Reviewed ✓</div>`; const left = openItems().filter(needsReview).length; toast(left ? left + " left to review" : "All reviewed!"); if (!left) setTimeout(() => go("#/"), 700); }
      if (a.dataset.act === "complete") { await apply(id); completeModal(S.items.get(id), () => render()); }
    };
    $("#bottombar").onclick = async (e) => {
      if (!e.target.closest("[data-act=all]")) return;
      if (!(await confirmBox("Mark all " + list.length + " items reviewed? Any edits you typed above are saved too.", "Mark reviewed"))) return;
      for (const it of list) await apply(it.id);
      toast("All reviewed"); go("#/");
    };
  });

  // =====================================================================
  // INSPECTION
  // =====================================================================
  function startInspection(eqId) {
    if (S.draft && S.draft.eq !== eqId) {
      return confirmBox("You have an unfinished inspection of " + S.draft.eq + ". Discard it and start " + eqId + "?", "Discard & start", true).then((ok) => { if (ok) { S.draft = null; startInspection(eqId); } });
    }
    if (!S.draft) {
      S.draft = { id: uid("i"), eq: eqId, date: today(), hours: "", miles: "", notes: "", answers: {}, fails: {}, startedAt: new Date().toISOString() };
      save.draft();
    }
    go("#/inspect");
  }
  function newFail(q) { return { type: "", severity: "", priority: "", follow: {}, location: "", notes: "", work: "", estDays: "", estParts: "", estMH: "", photos: [] }; }
  function failHtml(q, f) {
    const followQs = f.type ? CK.FOLLOW[f.type] : [];
    return `<div class="followup need" data-fail="${q.id}">
      <div class="fu-block" data-need="notes"><label>What's wrong? <span class="req">required</span><textarea rows="2" data-ff="notes" placeholder="Describe the problem">${esc(f.notes)}</textarea></label></div>
      <div class="fu-block"><div class="fq2">Photos <span class="opt">optional</span></div>${thumbsHtml(f.photos, true)}${photoButtons("fail:" + q.id)}</div>
      <div class="fu-block" data-need="type"><div class="fq2">Work type <span class="req">required</span></div>${segHtml("type", CK.FOLLOW.type, f.type, "three")}</div>
      <div class="fu-block" data-need="severity"><div class="fq2">Can it be used? <span class="req">required</span></div>${segHtml("severity", CK.FOLLOW.severity.map((o) => ({ ...o, cls: "sev-" + o.v })), f.severity)}</div>
      <div class="fu-block" data-need="priority"><div class="fq2">Priority <span class="req">required</span></div>${segHtml("priority", CK.FOLLOW.priority.map((o) => ({ ...o, cls: "pri-" + o.v })), f.priority, "three")}</div>
      ${followQs.map((fq) => `<div class="fu-block" data-need="f_${fq.id}"><div class="fq2">${esc(fq.q)} <span class="req">required</span></div>${segHtml("f_" + fq.id, fq.opts.map((o) => ({ v: o, label: o })), f.follow[fq.id] || "", "chips")}</div>`).join("")}
      ${f.type ? `<div class="fu-block" data-need="location"><div class="fq2">Where will it be fixed? <span class="req">required</span></div>${segHtml("location", CK.FOLLOW.location.map((l) => ({ v: l, label: l })), f.location, "three")}</div>
      <div class="fu-block"><label>Work to be done (goes on the work list)<input type="text" data-ff="work" value="${esc(f.work)}" placeholder="${esc(q.text)}"></label>
        <div class="grid3"><label>Est. days<input type="text" inputmode="numeric" data-ff="estDays" value="${esc(f.estDays)}"></label><label>Est. parts $<input type="text" inputmode="decimal" data-ff="estParts" value="${esc(f.estParts)}" placeholder="TBD"></label><label>Est. MH<input type="text" inputmode="decimal" data-ff="estMH" value="${esc(f.estMH)}" placeholder="TBD"></label></div></div>` : ""}
    </div>`;
  }
  function qHtml(q) {
    const d = S.draft, v = (d.answers[q.id] || {}).v || "";
    return `<div class="q" data-q="${q.id}" id="q-${q.id}"><div class="q-text">${esc(q.text)}</div>
      <div class="seg" data-ans="${q.id}"><button type="button" data-v="P" class="${v === "P" ? "on" : ""}">PASS</button><button type="button" data-v="F" class="${v === "F" ? "on" : ""}">FAIL</button><button type="button" data-v="NA" class="${v === "NA" ? "on" : ""}">N/A</button></div>
      ${v === "F" ? failHtml(q, d.fails[q.id] || (d.fails[q.id] = newFail(q))) : ""}</div>`;
  }
  function failMissing(q, f) {
    const miss = [];
    if (!f.notes.trim()) miss.push("notes");
    if (!f.type) miss.push("type");
    if (!f.severity) miss.push("severity");
    if (!f.priority) miss.push("priority");
    if (f.type) {
      CK.FOLLOW[f.type].forEach((fq) => { if (!f.follow[fq.id]) miss.push("f_" + fq.id); });
      if (!f.location) miss.push("location");
    }
    return miss;
  }
  route(/^\/inspect$/, () => {
    const d = S.draft;
    if (!d) return go("#/");
    const e = eqOf(d.eq);
    const sections = CK.sectionsFor(e);
    const allQs = sections.flatMap((s) => s.questions);
    setBar("Inspect " + e.id, e.desc);
    $("#stepbar").hidden = false;
    const progress = () => {
      const n = allQs.filter((q) => d.answers[q.id] && d.answers[q.id].v).length;
      $("#stepbar-fill").style.width = (100 * n / allQs.length) + "%";
      $("#appbar-sub").textContent = e.desc + " · " + n + " of " + allQs.length;
      sections.forEach((s) => { const el = $(`[data-sec="${s.key}"] .section-count`); if (el) { const k = s.questions.filter((q) => d.answers[q.id] && d.answers[q.id].v).length; el.textContent = k + "/" + s.questions.length; el.classList.toggle("done", k === s.questions.length); } });
    };
    const li = lastInspection(d.eq);
    view.innerHTML = `
      <div id="in-err"></div>
      <section class="card">
        <div class="unit-head"><div class="main"><div class="eqid big">${esc(e.id)}</div><div class="t2">${esc(e.desc)} · ${esc(e.category)}</div></div></div>
        ${li ? `<p class="hint" style="margin-top:8px">Last inspected ${mdy(li.date)}${li.hours ? " at " + esc(li.hours) + " hrs" : ""}${li.miles ? " / " + esc(li.miles) + " mi" : ""}.</p>` : ""}
        ${openItems().filter((i) => i.eq === d.eq).length ? `<div class="lastweek warn" style="margin-top:8px"><b>Already on the work list:</b><ul>${openItems().filter((i) => i.eq === d.eq).map((i) => `<li>P${i.priority} ${esc(i.maint)}</li>`).join("")}</ul></div>` : ""}
        <div class="grid3" style="margin-top:8px"><label>Date<input type="date" id="in-date" value="${esc(d.date)}"></label><label>Hours<input type="text" inputmode="decimal" id="in-hours" value="${esc(d.hours)}" placeholder="${esc(e.lastHours || "")}"></label><label>Miles<input type="text" inputmode="numeric" id="in-miles" value="${esc(d.miles)}" placeholder="${esc(e.lastMiles || "")}"></label></div>
      </section>
      ${sections.map((s) => `<section class="card" data-sec="${s.key}"><h2>${esc(s.title)} <span class="section-count"></span><button type="button" class="allpass" data-allpass="${s.key}">Rest = PASS</button></h2>${s.questions.map(qHtml).join("")}</section>`).join("")}
      <section class="card"><h2>Other notes <span class="opt">optional</span></h2><textarea id="in-notes" rows="3" placeholder="Anything else about this unit">${esc(d.notes)}</textarea></section>
      <button class="btn btn-ghost btn-full danger-text" data-act="discard">Discard this inspection</button>`;
    setBottom(`<button class="btn btn-primary btn-big" data-act="finish">Finish inspection</button>`);
    progress(); fillThumbs(view);

    const redraw = (qid) => {
      const q = allQs.find((x) => x.id === qid); const old = $("#q-" + qid);
      const wasMissing = old.classList.contains("missing");
      old.outerHTML = qHtml(q);
      const n = $("#q-" + qid);
      if (wasMissing && S.draft.answers[qid] && S.draft.answers[qid].v !== "F") n.classList.remove("missing");
      fillThumbs(n); progress();
    };
    view.onclick = async (ev) => {
      const ans = ev.target.closest("[data-ans] > button");
      if (ans) {
        const qid = ans.parentElement.dataset.ans;
        d.answers[qid] = { v: ans.dataset.v };
        saveDraftSoon(); redraw(qid);
        if (ans.dataset.v === "F") { const ta = $(`#q-${qid} textarea`); if (ta) setTimeout(() => ta.focus(), 50); }
        return;
      }
      const ap = ev.target.closest("[data-allpass]");
      if (ap) { const s = sections.find((x) => x.key === ap.dataset.allpass); s.questions.forEach((q) => { if (!d.answers[q.id] || !d.answers[q.id].v) { d.answers[q.id] = { v: "P" }; redraw(q.id); } }); saveDraftSoon(); return; }
      const segB = ev.target.closest("[data-fail] [data-seg] > button");
      if (segB) {
        const qid = segB.closest("[data-fail]").dataset.fail, f = d.fails[qid], name = segB.parentElement.dataset.seg, v = segB.dataset.v;
        if (name.startsWith("f_")) f.follow[name.slice(2)] = v;
        else if (name === "priority") f.priority = Number(v);
        else f[name] = v;
        if (name === "severity" && !f.priority) f.priority = v === "redtag" || v === "down" ? 1 : v === "caution" ? 2 : 3;
        if (name === "type") { const keep = {}; (CK.FOLLOW[v] || []).forEach((fq) => { if (f.follow[fq.id] && fq.opts.includes(f.follow[fq.id])) keep[fq.id] = f.follow[fq.id]; }); f.follow = keep; }
        saveDraftSoon();
        const block = segB.closest("[data-need]");
        if (block) block.classList.remove("fu-missing");
        if (name === "type" || name === "severity") redraw(qid); else $$("button", segB.parentElement).forEach((b) => b.classList.toggle("on", b === segB));
        return;
      }
      const pb = ev.target.closest("[data-act=photo-cam],[data-act=photo-lib]");
      if (pb) {
        const qid = pb.dataset.scope.split(":")[1];
        const ids = await pickPhotos(pb.dataset.act === "photo-cam");
        if (ids.length) { d.fails[qid].photos.push(...ids); save.draft(); redraw(qid); }
        return;
      }
      const rm = ev.target.closest("[data-act=rm-photo]");
      if (rm) { const qid = rm.closest("[data-fail]").dataset.fail; d.fails[qid].photos = d.fails[qid].photos.filter((p) => p !== rm.dataset.id); db.del("photos", rm.dataset.id); save.draft(); redraw(qid); return; }
      if (ev.target.closest("[data-act=discard]")) {
        if (!(await confirmBox("Discard this inspection? Answers and photos will be lost.", "Discard", true))) return;
        for (const f of Object.values(d.fails)) for (const p of f.photos) db.del("photos", p);
        S.draft = null; await save.draft(); go("#/");
      }
    };
    view.oninput = (ev) => {
      const t = ev.target;
      if (t.dataset.ff) { const qid = t.closest("[data-fail]").dataset.fail; d.fails[qid][t.dataset.ff] = t.value; const b = t.closest("[data-need]"); if (b && t.value.trim()) b.classList.remove("fu-missing"); }
      if (t.id === "in-date") d.date = t.value;
      if (t.id === "in-hours") d.hours = t.value.trim();
      if (t.id === "in-miles") d.miles = t.value.trim();
      if (t.id === "in-notes") d.notes = t.value;
      saveDraftSoon();
    };
    $("#bottombar").onclick = async (ev) => {
      if (!ev.target.closest("[data-act=finish]")) return;
      const errs = [];
      $$(".missing", view).forEach((x) => x.classList.remove("missing"));
      $$(".fu-missing", view).forEach((x) => x.classList.remove("fu-missing"));
      if (!d.date) errs.push(["in-date", "Inspection date"]);
      allQs.forEach((q) => {
        const a = d.answers[q.id];
        if (!a || !a.v) { errs.push(["q-" + q.id, "Not answered: " + q.text]); $("#q-" + q.id).classList.add("missing"); return; }
        if (a.v === "F") {
          const miss = failMissing(q, d.fails[q.id] || newFail(q));
          if (miss.length) { errs.push(["q-" + q.id, "Finish the follow-up for: " + q.text]); $("#q-" + q.id).classList.add("missing"); miss.forEach((m) => { const b = $(`#q-${q.id} [data-need="${m}"]`); if (b) b.classList.add("fu-missing"); }); }
        }
      });
      if (errs.length) {
        $("#in-err").innerHTML = `<div class="err-box"><b>${errs.length} thing${errs.length > 1 ? "s" : ""} left before you can finish:</b><ul>${errs.slice(0, 8).map(([id, m]) => `<li><a href="#" data-jump="${id}">${esc(m)}</a></li>`).join("")}</ul>${errs.length > 8 ? "…and " + (errs.length - 8) + " more" : ""}</div>`;
        $("#in-err").onclick = (e2) => { const j = e2.target.closest("[data-jump]"); if (j) { e2.preventDefault(); $("#" + j.dataset.jump).scrollIntoView({ behavior: "smooth", block: "center" }); } };
        $("#" + errs[0][0]).scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      go("#/inspect/review");
    };
  });

  function statusFor(f) {
    if (f.follow.approval === "Yes") return "Waiting on approval";
    if (f.location === "Outsourced") return "Send to outside shop";
    if (f.follow.parts === "Need to order") return "Order parts";
    if (f.follow.parts === "On hand") return "Parts on hand";
    return "Not started";
  }
  function failNotes(f) {
    const bits = Object.entries(f.follow).filter(([k, v]) => v && k !== "parts").map(([k, v]) => ({ cause: "Cause", service: "Service", due: "Due", reason: "Reason", approval: "Approval needed" }[k] + ": " + v));
    if (f.follow.parts) bits.push("Parts: " + f.follow.parts);
    return [f.notes.trim(), bits.join(" · ")].filter(Boolean).join(" | ");
  }
  route(/^\/inspect\/review$/, () => {
    const d = S.draft; if (!d) return go("#/");
    const e = eqOf(d.eq);
    const sections = CK.sectionsFor(e), allQs = sections.flatMap((s) => s.questions);
    const fails = allQs.filter((q) => d.answers[q.id] && d.answers[q.id].v === "F");
    const cnt = (v) => allQs.filter((q) => d.answers[q.id] && d.answers[q.id].v === v).length;
    setBar("Review inspection", e.id + " · " + e.desc);
    view.innerHTML = `
      <section class="card"><div class="review-counts"><span class="chip good">PASS ${cnt("P")}</span><span class="chip need">FAIL ${cnt("F")}</span><span class="chip" style="background:#e9edf2;color:#5b6676">N/A ${cnt("NA")}</span></div>
        <p class="review-meta">${esc(e.id)} · ${mdy(d.date)}${d.hours ? " · " + esc(d.hours) + " hrs" : ""}${d.miles ? " · " + esc(d.miles) + " mi" : ""}</p></section>
      <section class="card"><h2>${fails.length ? "These go on the work list (" + fails.length + ")" : "No problems found"}</h2>
        ${fails.length ? `<ul class="sum-list">${fails.map((q) => { const f = d.fails[q.id]; return `<li><span class="pri p${f.priority}">${f.priority}</span><div><b>${esc(f.work || q.text)}</b>${CK.TYPE_LABEL[f.type]} · ${esc(CK.SEVERITY_LABEL[f.severity])} · ${esc(f.location)}<br><span class="hint">${esc(failNotes(f))}</span></div></li>`; }).join("")}</ul>` : `<p class="hint">Everything passed. The inspection is saved to the unit's history.</p>`}
      </section>`;
    setBottom(`<button class="btn btn-primary btn-big" data-act="save">Save inspection${fails.length ? " & add " + fails.length + " item" + (fails.length > 1 ? "s" : "") : ""}</button>`);
    $("#bottombar").onclick = async (ev) => {
      if (!ev.target.closest("[data-act=save]")) return;
      ev.target.disabled = true;
      const ins = { ...d, mechanic: S.settings.mechanic, createdAt: new Date().toISOString(), itemIds: [], sectionKeys: sections.map((s) => s.key) };
      // snapshot of the questions so old inspections still read right if checklists change
      ins.questions = Object.fromEntries(allQs.map((q) => [q.id, q.text]));
      ins.sectionTitles = sections.map((s) => ({ title: s.title, ids: s.questions.map((q) => q.id) }));
      for (const q of fails) {
        const f = d.fails[q.id];
        const it = { id: uid("w"), priority: f.priority, assigned: d.date, eq: d.eq, type: f.type, maint: (f.work || q.text).trim(), estDays: numVal(f.estDays), estParts: numVal(f.estParts), estMH: numVal(f.estMH),
          status: statusFor(f), location: f.location, target: numVal(f.estDays) !== "" ? addDays(d.date, Math.round(numVal(f.estDays))) : "", completed: false, completionDate: "", actParts: "", actMH: "",
          notes: failNotes(f), severity: f.severity, photos: f.photos.slice(), source: { kind: "inspection", id: ins.id, qid: q.id }, createdAt: today(), reviewedWeek: weekStart(), log: [] };
        logTo(it, "Added from inspection on " + mdy(d.date));
        await save.item(it); ins.itemIds.push(it.id);
      }
      if (d.hours || d.miles) { const eq = S.eq.get(d.eq); if (eq) { if (d.hours) eq.lastHours = d.hours; if (d.miles) eq.lastMiles = d.miles; eq.lastReadingDate = d.date; await save.eq(eq); } }
      await save.insp(ins);
      S.draft = null; await save.draft();
      location.replace("#/inspection/" + ins.id + "?done=1");
    };
  });

  function inspectionSections(ins) {
    if (ins.sectionTitles) return ins.sectionTitles.map((s) => ({ title: s.title, rows: s.ids.map((id) => ({ id, text: ins.questions[id], v: (ins.answers[id] || {}).v, fail: ins.fails[id] })) }));
    return CK.sectionsFor(eqOf(ins.eq)).map((s) => ({ title: s.title, rows: s.questions.map((q) => ({ id: q.id, text: q.text, v: (ins.answers[q.id] || {}).v, fail: ins.fails[q.id] })) }));
  }
  route(/^\/inspection\/([^?]+)(\?done=1)?$/, (id, done) => {
    const ins = S.insp.get(id); if (!ins) return go("#/");
    const e = eqOf(ins.eq);
    const secs = inspectionSections(ins);
    const fails = secs.flatMap((s) => s.rows).filter((r) => r.v === "F");
    const bad = fails.find((r) => r.fail && (r.fail.severity === "redtag" || r.fail.severity === "down"));
    setBar(done ? "Inspection saved" : "Inspection " + mdy(ins.date), e.id + " · " + e.desc);
    view.innerHTML = `
      ${done ? `<div class="done-body" style="padding:14px 6px 6px"><div class="done-check">✓</div><h2>Inspection saved</h2><p class="done-summary">${fails.length ? fails.length + " item" + (fails.length > 1 ? "s were" : " was") + " added to the work list." : "All passed."}</p></div>` : ""}
      ${bad ? `<section class="card" style="border-left:5px solid var(--need)"><h2 style="color:var(--need)">${bad.fail.severity === "redtag" ? "Red tagged" : "Down"}: let them know now?</h2><p class="hint">Send the equipment manager and supervisors a quick report with the photos from this inspection.</p><button class="btn btn-danger btn-big" data-act="alert">🚩 Send red-tag report</button></section>` : ""}
      <section class="card"><h2>Inspection report</h2><p class="hint">PDF with every answer, the problems found and photos.</p><button class="btn btn-primary btn-big" data-act="send">Send / share inspection PDF</button></section>
      ${secs.map((s) => `<section class="card"><h2>${esc(s.title)}</h2><ul class="sum-list">${s.rows.map((r) => `<li><span class="badge ${r.v === "P" ? "green" : r.v === "F" ? "red" : "gray"}" style="min-width:42px;text-align:center">${r.v === "P" ? "PASS" : r.v === "F" ? "FAIL" : "N/A"}</span><div>${esc(r.text)}${r.fail ? `<br><span class="hint">${esc(CK.SEVERITY_LABEL[r.fail.severity] || "")} · ${esc(failNotes(r.fail))}</span>${thumbsHtml(r.fail.photos)}` : ""}</div></li>`).join("")}</ul></section>`).join("")}
      ${ins.notes ? `<section class="card"><h2>Notes</h2><p>${esc(ins.notes)}</p></section>` : ""}`;
    fillThumbs(view);
    if (done) setBottom(`<button class="btn btn-secondary btn-big" data-act="home">Done</button>`);
    $("#bottombar").onclick = (ev) => { if (ev.target.closest("[data-act=home]")) location.replace("#/"); };
    view.onclick = async (ev) => {
      const a = ev.target.closest("[data-act]"); if (!a) return;
      if (a.dataset.act === "send") {
        let r = [...S.reports.values()].find((x) => x.kind === "inspection" && x.refId === ins.id);
        if (!r) { r = { id: uid("r"), kind: "inspection", refId: ins.id, title: "Inspection " + ins.eq + " – " + (e.desc || ""), createdAt: new Date().toISOString(), sentAt: null }; await save.report(r); }
        go("#/send/" + r.id);
      }
      if (a.dataset.act === "alert") {
        const reds = fails.filter((r) => r.fail && (r.fail.severity === "redtag" || r.fail.severity === "down"));
        const f0 = reds[0].fail;
        S.alertDraft = { id: uid("a"), eq: ins.eq, date: today(), severity: reds.some((r) => r.fail.severity === "redtag") ? "redtag" : "down",
          title: reds.map((r) => r.fail.work || r.text).join("; "), notes: reds.map((r) => (r.fail.work || r.text) + ": " + failNotes(r.fail)).join("\n"),
          type: f0.type, priority: 1, location: f0.location, photos: reds.flatMap((r) => r.fail.photos), hours: ins.hours, miles: ins.miles, fromInspection: ins.id, linkedItems: ins.itemIds };
        await save.alertDraft(); go("#/alert");
      }
    };
  });

  // =====================================================================
  // RED TAG / QUICK REPORT
  // =====================================================================
  function startAlert(eqId) {
    if (S.alertDraft && S.alertDraft.eq && S.alertDraft.eq !== eqId) {
      return confirmBox("Discard the unfinished report for " + S.alertDraft.eq + "?", "Discard", true).then((ok) => { if (ok) { S.alertDraft = null; startAlert(eqId); } });
    }
    if (!S.alertDraft) S.alertDraft = { id: uid("a"), eq: eqId, date: today(), severity: "", title: "", notes: "", type: "R", priority: "", location: "", photos: [], hours: "", miles: "" };
    save.alertDraft(); go("#/alert");
  }
  route(/^\/alert$/, () => {
    const a = S.alertDraft; if (!a) return go("#/pick/alert");
    const e = eqOf(a.eq);
    setBar("Quick report", e.id + " · " + e.desc);
    view.innerHTML = `
      <div id="al-err"></div>
      <section class="card"><div class="unit-head"><div class="main"><div class="eqid big">${esc(e.id)}</div><div class="t2">${esc(e.desc)} · ${esc(e.category)}</div></div></div></section>
      <section class="card" data-need="severity"><h2>Condition <span class="req">required</span></h2>${segHtml("severity", CK.FOLLOW.severity.map((o) => ({ ...o, cls: "sev-" + o.v })), a.severity)}</section>
      <section class="card"><h2>Problem</h2><div class="field-stack">
        <label>Short description <span class="req" style="align-self:flex-start">required</span><input type="text" id="al-title" value="${esc(a.title)}" placeholder="e.g. Hydraulic hose blown on boom"></label>
        <label>Notes<textarea id="al-notes" rows="4" placeholder="What you found, what it needs, anything they should know">${esc(a.notes)}</textarea></label>
        <div class="grid2"><label>Hours<input type="text" inputmode="decimal" id="al-hours" value="${esc(a.hours)}"></label><label>Miles<input type="text" inputmode="numeric" id="al-miles" value="${esc(a.miles)}"></label></div>
      </div></section>
      <section class="card"><h2>Photos <span class="opt">${a.photos.length} added</span></h2>${thumbsHtml(a.photos, true, true)}${photoButtons("alert")}</section>
      <section class="card"><h2>Work list</h2><p class="hint">This report is added to the work list automatically.</p>
        <div class="field-stack"><div data-need="type"><div class="fq2">Work type</div>${segHtml("type", CK.FOLLOW.type, a.type, "three")}</div>
        <div data-need="priority"><div class="fq2">Priority <span class="req">required</span></div>${segHtml("priority", CK.FOLLOW.priority.map((o) => ({ ...o, cls: "pri-" + o.v })), a.priority, "three")}</div>
        <div><div class="fq2">Repair location <span class="opt">optional</span></div>${segHtml("location", CK.FOLLOW.location.map((l) => ({ v: l, label: l })), a.location, "three")}</div></div>
      </section>
      <button class="btn btn-ghost btn-full danger-text" data-act="discard">Discard this report</button>`;
    fillThumbs(view);
    setBottom(`<button class="btn btn-danger btn-big" data-act="create" style="background:var(--need);color:#fff">Create report & choose who gets it</button>`);
    bindSegs(view, (name, v, seg) => {
      a[name] = name === "priority" ? Number(v) : v;
      if (name === "severity" && !a.priority) { a.priority = v === "redtag" || v === "down" ? 1 : v === "caution" ? 2 : 3; $$("[data-seg=priority] button", view).forEach((b) => b.classList.toggle("on", Number(b.dataset.v) === a.priority)); }
      seg.closest("[data-need]") && seg.closest("[data-need]").classList.remove("missing-field");
      saveDraftSoon();
    });
    view.oninput = (ev) => {
      const map = { "al-title": "title", "al-notes": "notes", "al-hours": "hours", "al-miles": "miles" };
      if (map[ev.target.id]) { a[map[ev.target.id]] = ev.target.value; saveDraftSoon(); }
    };
    on("click", async (ev) => {
      const pb = ev.target.closest("[data-act=photo-cam],[data-act=photo-lib]");
      if (pb) { const ids = await pickPhotos(pb.dataset.act === "photo-cam"); if (ids.length) { a.photos.push(...ids); await save.alertDraft(); render(); } return; }
      const rm = ev.target.closest("[data-act=rm-photo]");
      if (rm) { if (!a.fromInspection) db.del("photos", rm.dataset.id); a.photos = a.photos.filter((p) => p !== rm.dataset.id); await save.alertDraft(); render(); return; }
      if (ev.target.closest("[data-act=discard]")) {
        if (!(await confirmBox("Discard this report?", "Discard", true))) return;
        if (!a.fromInspection) a.photos.forEach((p) => db.del("photos", p));
        S.alertDraft = null; await save.alertDraft(); go("#/");
      }
    });
    $("#bottombar").onclick = async (ev) => {
      if (!ev.target.closest("[data-act=create]")) return;
      const errs = [];
      if (!a.severity) errs.push(["severity", "Condition"]);
      if (!a.title.trim()) errs.push(["al-title", "Short description"]);
      if (!a.type) errs.push(["type", "Work type"]);
      if (!a.priority) errs.push(["priority", "Priority"]);
      $$(".invalid,.missing-field", view).forEach((x) => x.classList.remove("invalid", "missing-field"));
      if (errs.length) {
        errs.forEach(([k]) => { const el = $("#" + k) || $(`[data-need="${k}"]`, view); if (el) el.classList.add(el.tagName === "INPUT" ? "invalid" : "missing-field"); });
        $("#al-err").innerHTML = `<div class="err-box"><b>Missing:</b><ul>${errs.map(([, m]) => `<li>${m}</li>`).join("")}</ul></div>`; window.scrollTo(0, 0); return;
      }
      ev.target.disabled = true;
      const rec = { ...a, title: a.title.trim(), notes: a.notes.trim(), mechanic: S.settings.mechanic, time: nowTime(), createdAt: new Date().toISOString() };
      // Add to the work list automatically (unless it came from an inspection that already added the items)
      if (a.linkedItems && a.linkedItems.length) {
        for (const iid of a.linkedItems) { const it = S.items.get(iid); if (it && (it.severity === "redtag" || it.severity === "down")) { if (a.severity === "redtag") it.severity = "redtag"; it.priority = 1; logTo(it, "Red-tag report sent"); await save.item(it); } }
        rec.itemId = a.linkedItems[0];
      } else {
        const it = { id: uid("w"), priority: a.priority, assigned: a.date, eq: a.eq, type: a.type, maint: rec.title, estDays: "", estParts: "", estMH: "", status: "Not started",
          location: a.location, target: "", completed: false, completionDate: "", actParts: "", actMH: "", notes: rec.notes, severity: a.severity, photos: a.photos.slice(), source: { kind: "alert", id: rec.id }, createdAt: today(), reviewedWeek: weekStart(), log: [] };
        logTo(it, "Added from quick report (" + CK.SEVERITY_LABEL[a.severity] + ")");
        await save.item(it); rec.itemId = it.id;
      }
      if (a.hours || a.miles) { const eq = S.eq.get(a.eq); if (eq) { if (a.hours) eq.lastHours = a.hours; if (a.miles) eq.lastMiles = a.miles; eq.lastReadingDate = a.date; await save.eq(eq); } }
      const r = { id: uid("r"), kind: "alert", refId: rec.id, title: (a.severity === "redtag" ? "RED TAG " : "Equipment report ") + a.eq + " – " + rec.title, createdAt: rec.createdAt, sentAt: null, urgent: a.severity === "redtag" || a.severity === "down" };
      rec.reportId = r.id;
      await save.alert(rec); await save.report(r);
      S.alertDraft = null; await save.alertDraft();
      location.replace("#/send/" + r.id);
    };
  });

  // =====================================================================
  // WEEKLY REPORT
  // =====================================================================
  function weekData(ws) {
    const we = weekEnd(ws);
    const all = [...S.items.values()];
    // Open that week = added by week's end and not completed by then. A completion date in the future is a typo, so it counts as done.
    const open = sortItems(all.filter((i) => (i.createdAt || i.assigned || "") <= we && (!i.completed || ((i.completionDate || "") > we && (i.completionDate || "") <= today())))).map((i) => { const x = enrich(i); if (x.completed) { x.completed = false; x.completionDate = ""; x.actParts = ""; x.actMH = ""; } return x; });
    const done = all.filter((i) => i.completed && i.completionDate >= ws && i.completionDate <= we).sort((a, b) => a.completionDate.localeCompare(b.completionDate)).map(enrich);
    return { weekStart: ws, weekEnd: we, mechanic: S.settings.mechanic, open, done };
  }
  route(/^\/weekly(?:\/(\d{4}-\d{2}-\d{2}))?$/, (wsParam) => {
    const ws = weekStart(wsParam || today()), cur = weekStart();
    const data = weekData(ws);
    const review = openItems().filter(needsReview).length;
    const past = [...S.reports.values()].filter((r) => r.kind === "weekly").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    setBar("Weekly report", "Equipment Maintenance Plan");
    const p = (n) => data.open.filter((i) => Number(i.priority) === n).length;
    view.innerHTML = `
      <section class="card"><div class="week-pick">
        <button class="btn btn-secondary" data-wk="${addDays(ws, -7)}" aria-label="Previous week">‹</button>
        <div class="wk">${ws === cur ? "This week" : ws === addDays(cur, -7) ? "Last week" : "Week of " + mdy(ws)}<small>Mon ${mdy(ws)} – Sun ${mdy(weekEnd(ws))}</small></div>
        <button class="btn btn-secondary" data-wk="${addDays(ws, 7)}" ${ws >= cur ? "disabled style='opacity:.35'" : ""} aria-label="Next week">›</button>
      </div></section>
      ${review && ws >= addDays(cur, -7) ? `<button class="banner purple" data-go="#/review"><div><b>${review} item${review > 1 ? "s" : ""} not updated yet this week</b>Update last week's list first so the report is current.</div><span class="go">›</span></button>` : ""}
      <section class="card"><h2>What's in it</h2>
        <div class="review-counts"><span class="chip" style="background:var(--tint);color:var(--navy)">OPEN ${data.open.length}</span><span class="chip need">P1 ${p(1)}</span><span class="chip repair">P2 ${p(2)}</span><span class="chip" style="background:#dfe9f8;color:#2f5496">P3 ${p(3)}</span><span class="chip good">COMPLETED ${data.done.length}</span></div>
        <p class="hint">Laid out like page 1 of the Equipment Plan: open items by priority, then everything completed this week.</p>
        <div class="field-stack" style="gap:2px"><label class="check"><input type="checkbox" id="wk-pdf" checked> PDF</label><label class="check"><input type="checkbox" id="wk-xlsx" checked> Excel (.xlsx)</label></div>
      </section>
      <div class="grp-title">Open<span>${data.open.length}</span></div><div class="rows">${data.open.slice(0, 50).map(itemRow).join("") || `<div class="row"><div class="main t2">No open items.</div></div>`}</div>
      <div class="grp-title">Completed this week<span>${data.done.length}</span></div><div class="rows">${data.done.map(itemRow).join("") || `<div class="row"><div class="main t2">Nothing completed this week.</div></div>`}</div>
      ${past.length ? `<div class="grp-title">Past weekly reports<span>${past.length}</span></div><div class="rows">${past.slice(0, 20).map((r) => `<button class="row" data-go="#/send/${r.id}"><div class="main"><div class="t1">Week of ${mdy(r.weekStart)} ${r.sentAt ? `<span class="badge green">SENT</span>` : `<span class="badge amber">NOT SENT</span>`}</div><div class="t2">Created ${new Date(r.createdAt).toLocaleString("en-US", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" })}${r.sentAt ? " · sent " + new Date(r.sentAt).toLocaleDateString() : ""}</div></div><div class="side">›</div></button>`).join("")}</div>` : ""}`;
    setBottom(`<button class="btn btn-primary btn-big" data-act="make">Create weekly report</button>`);
    view.onclick = (e) => {
      const w = e.target.closest("[data-wk]"); if (w && !w.disabled) return location.replace("#/weekly/" + w.dataset.wk);
      const g = e.target.closest("[data-go]"); if (g) return go(g.dataset.go);
      const it = e.target.closest("[data-item]"); if (it) go("#/item/" + it.dataset.item);
    };
    $("#bottombar").onclick = async (e) => {
      if (!e.target.closest("[data-act=make]")) return;
      const fmt = { pdf: $("#wk-pdf").checked, xlsx: $("#wk-xlsx").checked };
      if (!fmt.pdf && !fmt.xlsx) return toast("Pick PDF, Excel or both");
      // Replace an unsent report for the same week instead of piling them up
      const old = past.find((r) => r.weekStart === ws && !r.sentAt);
      const r = { id: old ? old.id : uid("r"), kind: "weekly", weekStart: ws, title: "Equipment Plan – week of " + mdy(ws), createdAt: new Date().toISOString(), sentAt: null, snapshot: weekData(ws), formats: fmt };
      await save.report(r);
      go("#/send/" + r.id);
    };
  });

  // =====================================================================
  // SEND (any report) + OUTBOX
  // =====================================================================
  const fileCache = new Map();
  async function buildFiles(r) {
    const key = r.id + "|" + r.createdAt + "|" + JSON.stringify(r.formats || {});
    if (fileCache.has(key)) return fileCache.get(key);
    let files = [];
    if (r.kind === "weekly") {
      if (!r.formats || r.formats.pdf) files.push({ ...RP.weeklyPdf(r.snapshot), ext: "pdf" });
      if (!r.formats || r.formats.xlsx) files.push({ ...(await RP.weeklyXlsx(r.snapshot)), ext: "xlsx" });
    } else if (r.kind === "alert") {
      const a = S.alerts.get(r.refId); const e = eqOf(a.eq);
      const photos = (await Promise.all(a.photos.map((p) => photoForPdf(p)))).filter(Boolean);
      files.push({ ...RP.alertPdf({ ...a, eqDesc: e.desc, eqCat: e.category, photos, status: (S.items.get(a.itemId) || {}).status }), ext: "pdf" });
    } else if (r.kind === "inspection") {
      const ins = S.insp.get(r.refId); const e = eqOf(ins.eq);
      const secs = inspectionSections(ins);
      const photos = [];
      for (const row of secs.flatMap((s) => s.rows)) if (row.fail) for (const p of row.fail.photos || []) { const x = await photoForPdf(p, row.text); if (x) photos.push(x); }
      files.push({ ...RP.inspectionPdf({ ...ins, eqDesc: e.desc, eqCat: e.category, sections: secs, photos }), ext: "pdf" });
    }
    fileCache.set(key, files);
    return files;
  }
  function emailBody(r) {
    const lines = [];
    if (r.kind === "weekly") {
      const s = r.snapshot, p = (n) => s.open.filter((i) => Number(i.priority) === n).length;
      lines.push("Equipment Maintenance Plan for the week of " + mdy(s.weekStart) + " – " + mdy(s.weekEnd) + ".", "",
        "Open: " + s.open.length + " (P1: " + p(1) + ", P2: " + p(2) + ", P3: " + p(3) + ")", "Completed this week: " + s.done.length, "");
      const p1 = s.open.filter((i) => Number(i.priority) === 1);
      if (p1.length) { lines.push("Priority 1:"); p1.forEach((i) => lines.push("- " + i.eq + " " + i.eqDesc + ": " + i.maint + (i.status ? " (" + i.status + ")" : ""))); lines.push(""); }
      if (s.done.length) { lines.push("Completed:"); s.done.forEach((i) => lines.push("- " + i.eq + " " + i.eqDesc + ": " + i.maint)); lines.push(""); }
    } else if (r.kind === "alert") {
      const a = S.alerts.get(r.refId), e = eqOf(a.eq);
      lines.push(CK.SEVERITY_LABEL[a.severity].toUpperCase(), "", a.eq + " – " + e.desc + " (" + e.category + ")", a.title, "", a.notes, "", "Priority " + a.priority + " · " + CK.TYPE_LABEL[a.type] + (a.location ? " · " + a.location : ""), mdy(a.date) + " " + (a.time || ""), "");
    } else {
      const ins = S.insp.get(r.refId), e = eqOf(ins.eq);
      const fails = inspectionSections(ins).flatMap((s) => s.rows).filter((x) => x.v === "F");
      lines.push("Inspection of " + ins.eq + " – " + e.desc + " on " + mdy(ins.date) + ".", fails.length ? fails.length + " problem(s) found:" : "No problems found.");
      fails.forEach((f) => lines.push("- " + (f.fail.work || f.text) + " (" + CK.SEVERITY_LABEL[f.fail.severity] + ", P" + f.fail.priority + ")"));
      lines.push("");
    }
    lines.push((S.settings.mechanic || "Mechanic") + " – STX");
    return lines.join("\n");
  }
  route(/^\/send\/(.+)$/, async (id) => {
    const r = S.reports.get(id); if (!r) return go("#/outbox");
    setBar(r.kind === "weekly" ? "Send weekly report" : r.kind === "alert" ? "Send report" : "Send inspection", r.title);
    view.innerHTML = `<p class="hint center">Building files…</p>`;
    let files;
    try { files = await buildFiles(r); } catch (err) { console.error(err); view.innerHTML = `<div class="err-box">Couldn't build the report: ${esc(err.message)}</div>`; return; }
    if (location.hash !== "#/send/" + id) return;
    const contacts = S.settings.contacts || [];
    const chosen = new Set(r.recipients || contacts.filter((c) => c.def).map((c) => c.id));
    const subject = r.kind === "alert" && r.urgent ? r.title : r.title;
    view.innerHTML = `
      ${r.sentAt ? `<div class="lastweek" style="background:var(--good-bg);color:var(--good)"><b style="color:var(--good)">Sent ${new Date(r.sentAt).toLocaleString()}</b>${r.sentTo ? " to " + esc(r.sentTo) : ""}. You can send it again.</div>` : ""}
      ${!navigator.onLine ? `<div class="lastweek warn"><b>No signal right now.</b> The report is saved. You can still send it now (your email app sends it when signal comes back), or send it later from <b>Sent reports</b>.</div>` : ""}
      <section class="card"><h2>Files</h2><div class="filelist">${files.map((f, i) => `<div class="file"><span class="ic ${f.ext}">${f.ext.toUpperCase()}</span><div class="main">${esc(f.filename)}</div><button class="tiny-btn" data-open="${i}">Open</button></div>`).join("")}</div></section>
      <section class="card"><h2>Send to</h2>
        <div id="contacts">${contacts.length ? contacts.map((c) => `<label class="contact"><input type="checkbox" data-c="${c.id}" ${chosen.has(c.id) ? "checked" : ""}><div class="main"><b>${esc(c.name)}</b><small>${esc(c.role ? c.role + " · " : "")}${esc(c.email)}</small></div></label>`).join("") : `<p class="empty">No contacts yet. Add the equipment manager and supervisors.</p>`}</div>
        <button class="btn btn-ghost btn-full" data-act="add-contact">+ Add contact</button>
      </section>
      <p class="hint center">Tap Send. Your phone's share sheet opens: pick your email app. The recipients' addresses are copied, so paste them in the To: line.</p>`;
    setBottom(`<button class="btn ${r.urgent ? "btn-danger" : "btn-primary"} btn-big" data-act="share" ${r.urgent ? 'style="background:var(--need);color:#fff"' : ""}>Send with attachment${files.length > 1 ? "s" : ""}</button><button class="btn btn-ghost btn-full" data-act="mailto" style="max-width:616px;margin:4px auto 0;display:flex">Open email with recipients filled in (attach files yourself)</button>`);
    const picked = () => contacts.filter((c) => $(`[data-c="${c.id}"]`) && $(`[data-c="${c.id}"]`).checked);
    view.onchange = async () => { r.recipients = picked().map((c) => c.id); await save.report(r); };
    view.onclick = async (e) => {
      const o = e.target.closest("[data-open]");
      if (o) { const f = files[Number(o.dataset.open)]; const file = new File([f.blob], f.filename, { type: f.blob.type }); if (f.ext === "pdf") window.open(URL.createObjectURL(file), "_blank"); else fileDownload(f.blob, f.filename); return; }
      if (e.target.closest("[data-act=add-contact]")) contactModal(null, () => render());
    };
    async function markSent(how) {
      r.sentAt = new Date().toISOString(); r.sentTo = picked().map((c) => c.name).join(", "); r.sentHow = how; await save.report(r);
    }
    $("#bottombar").onclick = async (e) => {
      const a = e.target.closest("[data-act]"); if (!a) return;
      const to = picked().map((c) => c.email);
      if (!to.length && contacts.length) { toast("Pick at least one person"); return; }
      if (a.dataset.act === "mailto") {
        const url = "mailto:" + to.map(encodeURIComponent).join(",") + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(emailBody(r) + "\n\n(Attach: " + files.map((f) => f.filename).join(", ") + ")");
        files.forEach((f) => fileDownload(f.blob, f.filename));
        location.href = url; await markSent("mailto"); return;
      }
      const fileObjs = files.map((f) => new File([f.blob], f.filename, { type: f.blob.type }));
      if (to.length && navigator.clipboard) navigator.clipboard.writeText(to.join(", ")).catch(() => {});
      let shared = false;
      if (navigator.canShare && navigator.canShare({ files: fileObjs })) {
        try { await navigator.share({ files: fileObjs, title: subject, text: emailBody(r) }); shared = true; }
        catch (err) { if (err.name === "AbortError") return toast("Not sent"); }
      }
      if (!shared) {
        files.forEach((f) => fileDownload(f.blob, f.filename));
        location.href = "mailto:" + to.map(encodeURIComponent).join(",") + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(emailBody(r));
        toast("Files downloaded. Attach them to the email.", 4000);
      } else if (to.length) toast("Emails copied. Paste them in To:", 4000);
      await markSent(shared ? "share" : "download");
      setTimeout(() => { if (location.hash === "#/send/" + id) render(); }, 400);
    };
  });
  function contactModal(c, after) {
    const isNew = !c; c = c || { id: uid("c"), name: "", email: "", role: "", def: true };
    modal(`<h3>${isNew ? "Add contact" : "Edit contact"}</h3><div class="field-stack">
      <label>Name<input type="text" id="ct-name" value="${esc(c.name)}" autocapitalize="words"></label>
      <label>Email<input type="email" id="ct-email" value="${esc(c.email)}" inputmode="email" autocapitalize="off" style="font-size:16px;border:1px solid var(--line);border-radius:10px;padding:11px 12px;min-height:48px"></label>
      <label>Role<input type="text" id="ct-role" list="ct-roles" value="${esc(c.role)}" placeholder="e.g. Equipment Manager"><datalist id="ct-roles"><option value="Equipment Manager"><option value="Supervisor"><option value="Superintendent"><option value="Office"></datalist></label>
      <label class="check"><input type="checkbox" id="ct-def" ${c.def ? "checked" : ""}> Checked by default on new reports</label></div><div id="ct-err"></div>
      <div class="row2" style="margin-top:12px">${isNew ? `<button class="btn btn-secondary" data-a="no">Cancel</button>` : `<button class="btn btn-danger" data-a="del">Delete</button>`}<button class="btn btn-primary" data-a="yes">Save</button></div>`,
    (m, close) => m.addEventListener("click", async (e) => {
      const a = e.target.closest("[data-a]"); if (!a) return;
      if (a.dataset.a === "no") return close();
      if (a.dataset.a === "del") { S.settings.contacts = S.settings.contacts.filter((x) => x.id !== c.id); await save.settings(); close(); return after && after(); }
      const name = $("#ct-name").value.trim(), email = $("#ct-email").value.trim();
      if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { $("#ct-err").innerHTML = `<div class="err-box" style="margin-top:10px">Enter a name and a valid email.</div>`; return; }
      Object.assign(c, { name, email, role: $("#ct-role").value.trim(), def: $("#ct-def").checked });
      S.settings.contacts = S.settings.contacts || [];
      if (isNew) S.settings.contacts.push(c);
      await save.settings(); close(); after && after();
    }));
  }
  route(/^\/outbox$/, () => {
    setBar("Sent reports", "Weekly, red-tag and inspection reports");
    const all = [...S.reports.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const pend = all.filter((r) => !r.sentAt), sent = all.filter((r) => r.sentAt);
    const row = (r) => `<button class="row" data-go="#/send/${r.id}"><span class="pri ${r.kind === "alert" ? (r.urgent ? "p1" : "p2") : "p3"}" style="font-size:13px">${r.kind === "weekly" ? "WK" : r.kind === "alert" ? "!" : "IN"}</span><div class="main"><div class="t1" style="font-weight:600">${esc(r.title)}</div><div class="t2">${new Date(r.createdAt).toLocaleString("en-US", { month: "numeric", day: "numeric", year: "2-digit", hour: "numeric", minute: "2-digit" })}${r.sentAt ? " · sent to " + esc(r.sentTo || "") : ""}</div></div><div class="side">${r.sentAt ? `<span class="badge green">SENT</span>` : `<span class="badge amber">NOT SENT</span>`}</div></button>`;
    view.innerHTML = `${pend.length ? `<div class="grp-title">Waiting to send<span>${pend.length}</span></div><div class="rows">${pend.map(row).join("")}</div>` : ""}
      <div class="grp-title">Sent<span>${sent.length}</span></div><div class="rows">${sent.slice(0, 60).map(row).join("") || `<div class="row"><div class="main t2">Nothing sent yet.</div></div>`}</div>`;
    view.onclick = (e) => { const g = e.target.closest("[data-go]"); if (g) go(g.dataset.go); };
  });

  // =====================================================================
  // SETTINGS
  // =====================================================================
  route(/^\/settings$/, async () => {
    setBar("Settings", "");
    let usage = "";
    try { const est = await navigator.storage.estimate(); usage = (est.usage / 1048576).toFixed(1) + " MB used"; } catch (e) { /* ignore */ }
    const persisted = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : false;
    const contacts = S.settings.contacts || [];
    const yardCount = [...S.items.values()].filter(isImported).length;
    view.innerHTML = `
      <section class="card"><h2>Mechanic</h2><label>Your name (on every report)<input type="text" id="st-name" value="${esc(S.settings.mechanic)}" autocapitalize="words" placeholder="First and last name"></label></section>
      <section class="card"><h2>Email contacts</h2><p class="hint">Equipment manager and supervisors. Pick who gets each report when you send it.</p>
        ${contacts.map((c) => `<div class="contact" data-edit="${c.id}"><div class="main"><b>${esc(c.name)} ${c.def ? `<span class="badge">DEFAULT</span>` : ""}</b><small>${esc(c.role ? c.role + " · " : "")}${esc(c.email)}</small></div><button class="edit">Edit</button></div>`).join("") || `<p class="empty">No contacts yet.</p>`}
        <button class="btn btn-secondary btn-full" data-act="add-contact">+ Add contact</button></section>
      <section class="card"><h2>Back up</h2><p class="hint">Everything is stored only on this phone. If the phone is lost or the browser data is cleared, it's gone. Back up weekly and save the file to email, Drive or Files.</p>
        <p class="hint">${S.settings.lastBackup ? "Last backup: " + new Date(S.settings.lastBackup).toLocaleString() : "<b>No backup yet.</b>"}${usage ? " · " + usage : ""}${persisted ? " · protected storage on" : ""}</p>
        <button class="btn btn-primary btn-full" data-act="backup">Back up now</button>
        <button class="btn btn-secondary btn-full" data-act="restore">Restore from backup</button>
        <button class="btn btn-secondary btn-full" data-act="export">Export full work history to Excel</button></section>
      <section class="card"><h2>Equipment Plan workbook</h2><p class="hint">Update the equipment list from the .xlsm. You choose whether to bring in the yard's work items too.</p><button class="btn btn-secondary btn-full" data-act="import">Load Equipment Plan workbook</button>
        ${yardCount ? `<p class="hint" style="margin-top:12px"><b>${yardCount} work items</b> on this phone came from the yard's workbook. Remove them to keep only what you add in the field. They're deleted, not marked completed, so they won't show on any weekly report.</p><button class="btn btn-danger btn-full" data-act="rm-imported">Remove the yard's work items (${yardCount})</button>` : ""}</section>
      <section class="card about"><h2>Install on the phone</h2><p><b>iPhone:</b> open in Safari, tap Share, then <b>Add to Home Screen</b>.</p><p><b>Android:</b> open in Chrome, tap ⋮, then <b>Add to Home screen</b> / <b>Install app</b>.</p><p>After the first visit it works with no signal.</p></section>
      <section class="card"><h2>Danger zone</h2><button class="btn btn-danger btn-full" data-act="erase">Erase everything on this phone</button></section>
      <p class="hint center">STX Mechanic Helper · ${esc(window.STX_VERSION || "")}</p>`;
    view.oninput = (e) => { if (e.target.id === "st-name") { S.settings.mechanic = e.target.value.trim(); save.settings(); } };
    view.onclick = async (e) => {
      const ed = e.target.closest("[data-edit]"); if (ed) return contactModal(contacts.find((c) => c.id === ed.dataset.edit), () => render());
      const a = e.target.closest("[data-act]"); if (!a) return;
      const act = a.dataset.act;
      if (act === "add-contact") contactModal(null, () => render());
      if (act === "backup") { await doBackup(); render(); }
      if (act === "restore") doRestore();
      if (act === "import") doImport();
      if (act === "rm-imported") {
        if (!(await confirmBox("Remove all " + yardCount + " work items that came from the yard's workbook? Items you added in the app stay.", "Remove them", true))) return;
        const n = await removeImported(); toast("Removed " + n + " yard work items"); render();
      }
      if (act === "export") {
        const all = [...S.items.values()].map(enrich);
        const f = await RP.weeklyXlsx({ weekStart: "2000-01-01", weekEnd: today(), mechanic: S.settings.mechanic, open: sortItems(all.filter((i) => !i.completed)), done: all.filter((i) => i.completed).sort((x, y) => String(y.completionDate).localeCompare(String(x.completionDate))), title: "STX Equipment Plan – full history as of " + mdy(today()) });
        const name = "Equip Plan history " + yymmdd(today()) + ".xlsx";
        const file = new File([f.blob], name, { type: f.blob.type });
        try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; } } catch (err) { if (err.name === "AbortError") return; }
        fileDownload(f.blob, name);
      }
      if (act === "erase") {
        if (!(await confirmBox("Erase ALL equipment, work items, inspections, reports and photos from this phone?", "Erase everything", true))) return;
        for (const s of ["equipment", "items", "inspections", "alerts", "reports", "photos", "kv"]) await db.clear(s);
        location.hash = "#/"; location.reload();
      }
    };
  });

  // =====================================================================
  // Boot
  // =====================================================================
  function onlineState() {
    $("#offline-pill").hidden = navigator.onLine;
  }
  window.addEventListener("online", () => {
    onlineState();
    const n = [...S.reports.values()].filter((r) => !r.sentAt).length;
    if (n) toast("Back online. " + n + " report" + (n > 1 ? "s" : "") + " waiting to send.", 4000);
    if (location.hash.startsWith("#/send/") || location.hash === "#/" || location.hash === "") render();
  });
  window.addEventListener("offline", onlineState);
  // hide the bottom bar while typing so fields aren't covered
  // Only when the on-screen keyboard is actually up (the visible area shrinks), not on a computer.
  let fullH = window.visualViewport ? window.visualViewport.height : 0;
  function kbCheck() {
    const vv = window.visualViewport; if (!vv) return;
    fullH = Math.max(fullH, vv.height);
    const el = document.activeElement;
    const typing = !!el && el.matches("input:not([type=checkbox]):not([type=date]),textarea") && !!el.closest("#view") && vv.height < fullH - 120;
    document.body.classList.toggle("typing", typing);
  }
  if (window.visualViewport) window.visualViewport.addEventListener("resize", kbCheck);
  document.addEventListener("focusin", () => setTimeout(kbCheck, 300));
  document.addEventListener("focusout", () => setTimeout(kbCheck, 50));
  window.addEventListener("orientationchange", () => { fullH = 0; setTimeout(kbCheck, 400); });

  (async function boot() {
    try { await loadAll(); }
    catch (e) { view.innerHTML = `<div class="err-box">This browser can't store data (private mode?). ${esc(e.message)}</div>`; return; }
    onlineState();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    render();
    if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
  })();
  window.STX_APP = { S, render, buildFiles }; // for tests
})();
