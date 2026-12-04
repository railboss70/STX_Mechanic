// Report builders: weekly Equipment Plan (PDF + Excel), inspection PDF, red-tag / one-off alert PDF.
(function () {
  const { mdy, yymmdd } = window.STX_DB;
  const NAVY = [31, 56, 100], TINT = [220, 230, 241], INK = [27, 36, 48], GRAY = [110, 118, 130], LINE = [190, 200, 212];
  const RED = [198, 40, 40], AMBER = [199, 119, 0], GREEN = [30, 142, 62], BLUE = [47, 84, 150];
  const PRI_FILL = { 1: [253, 220, 218], 2: [255, 236, 204], 3: [222, 234, 250] };
  const PRI_TEXT = { 1: RED, 2: AMBER, 3: BLUE };
  const SEV_COLOR = { redtag: RED, down: RED, caution: AMBER, ok: GREEN };

  const WINANSI_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
  function safe(str) {
    return String(str ?? "")
      .replace(/[​-‍️]/g, "")
      .replace(/[\r\t]/g, " ")
      .replace(/[^\n\x20-\x7E\xA0-\xFF]/gu, (ch) => (WINANSI_EXTRA.includes(ch) ? ch : "?"))
      .replace(/\?{2,}/g, "?");
  }
  const money = (v) => (v === "" || v == null ? "" : typeof v === "number" ? "$" + v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : String(v));
  const num = (v) => (v === "" || v == null ? "" : String(v));
  const tbd = (v, fmt) => (v === "" || v == null ? "TBD" : fmt ? fmt(v) : String(v));
  function sumMoney(list, key) { return list.reduce((a, it) => a + (typeof it[key] === "number" ? it[key] : 0), 0); }
  function nowStamp() { return new Date().toLocaleString("en-US", { month: "numeric", day: "numeric", year: "2-digit", hour: "numeric", minute: "2-digit" }); }
  function fileSafe(s) { return String(s).replace(/[^A-Za-z0-9 ._-]+/g, " ").replace(/\s+/g, " ").trim(); }

  function newDoc(orientation) {
    const { jsPDF } = window.jspdf;
    return new jsPDF({ unit: "pt", format: "letter", orientation });
  }
  function header(doc, title, sub, right) {
    const W = doc.internal.pageSize.getWidth(), M = 24;
    try { doc.addImage(window.STX_LOGO, "JPEG", M, 16, 104, 34); } catch (e) { /* logo optional */ }
    doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.setTextColor(...NAVY);
    doc.text(safe(title), M + 116, 31);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...GRAY);
    doc.text(safe(sub), M + 116, 45);
    if (right) { doc.setFontSize(8); doc.text(safe(right), W - M, 24, { align: "right" }); }
    doc.setDrawColor(...NAVY); doc.setLineWidth(1.5); doc.line(M, 56, W - M, 56); doc.setLineWidth(0.5);
    return 66;
  }
  function footer(doc, left) {
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i);
      const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
      doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(...GRAY);
      doc.text(safe(left), 24, H - 14);
      doc.text("Page " + i + " of " + n, W - 24, H - 14, { align: "right" });
    }
  }
  function chips(doc, y, list) {
    let x = 24;
    list.forEach(([label, value, col]) => {
      doc.setFont("helvetica", "bold"); doc.setFontSize(8.5);
      const t = label + "  " + value;
      const w = doc.getTextWidth(t) + 16;
      doc.setFillColor(...(col ? col.map((c) => Math.round(c + (255 - c) * 0.86)) : TINT));
      doc.roundedRect(x, y, w, 17, 8, 8, "F");
      doc.setTextColor(...(col || NAVY)); doc.text(t, x + 8, y + 11.5);
      x += w + 6;
    });
    return y + 25;
  }
  function sectionBar(doc, y, title) {
    const W = doc.internal.pageSize.getWidth();
    doc.setFillColor(...NAVY); doc.rect(24, y, W - 48, 16, "F");
    doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(255, 255, 255);
    doc.text(safe(title), 30, y + 11);
    return y + 16;
  }

  // ---------- weekly plan ----------
  // data: { weekStart, weekEnd, mechanic, open: [items], done: [items] } – items already have eqDesc/eqCat filled
  const COLS = [
    ["Pri", 20], ["Date Assigned", 34], ["EQ#", 36], ["R/M/U", 22], ["EQ Description", 56], ["Category", 52],
    ["Maintenance Description", 96], ["Est. Days", 24], ["Est. Parts", 34], ["Est. MH", 24], ["Status / Delays", 66],
    ["Repair Location", 40], ["Target Completion", 42], ["Done", 22], ["Completion Date", 42], ["Act Parts", 34], ["Act MH", 24], ["Notes", 0],
  ];
  function rowFor(it) {
    const st = (it.severity === "redtag" && !it.completed ? "RED TAG – " : "") + (it.status || "");
    return [it.priority, mdy(it.assigned), it.eq, it.type, it.eqDesc, it.eqCat, it.maint, num(it.estDays), tbd(it.estParts, money), tbd(it.estMH),
      st, it.location, mdy(it.target), it.completed ? "Yes" : "", mdy(it.completionDate), money(it.actParts), num(it.actMH), it.notes].map(safe);
  }
  function weeklyPdf(data) {
    const doc = newDoc("landscape");
    const W = doc.internal.pageSize.getWidth();
    const title = "Equipment Maintenance Plan";
    const sub = "Week of " + mdy(data.weekStart) + " – " + mdy(data.weekEnd) + (data.mechanic ? "   ·   Mechanic: " + data.mechanic : "");
    let y = header(doc, title, sub, "Created " + nowStamp());
    const p = (n) => data.open.filter((i) => Number(i.priority) === n).length;
    const red = data.open.filter((i) => i.severity === "redtag").length;
    const c = [["Open", data.open.length], ["Priority 1", p(1), RED], ["Priority 2", p(2), AMBER], ["Priority 3", p(3), BLUE], ["Completed this week", data.done.length, GREEN]];
    if (red) c.splice(1, 0, ["Red tagged", red, RED]);
    c.push(["Est. parts open", money(sumMoney(data.open, "estParts")) || "$0"]);
    c.push(["Act. parts this week", money(sumMoney(data.done, "actParts")) || "$0"]);
    y = chips(doc, y, c);

    const fixed = COLS.reduce((a, [, w]) => a + w, 0);
    const colStyles = {};
    COLS.forEach(([, w], i) => { colStyles[i] = { cellWidth: w || (W - 48 - fixed) }; });
    [0, 3, 7, 9, 13, 16].forEach((i) => (colStyles[i].halign = "center"));
    [8, 15].forEach((i) => (colStyles[i].halign = "right"));
    colStyles[2].fontStyle = "bold";

    const table = (startY, rows, isDone) => {
      doc.autoTable({
        startY, head: [COLS.map(([h]) => h)], body: rows.map(rowFor), margin: { left: 24, right: 24, top: 30, bottom: 28 },
        theme: "grid", columnStyles: colStyles, rowPageBreak: "avoid",
        styles: { font: "helvetica", fontSize: 6.6, cellPadding: 2.2, textColor: INK, lineColor: LINE, lineWidth: 0.4, valign: "middle", overflow: "linebreak" },
        headStyles: { fillColor: NAVY, textColor: 255, fontStyle: "bold", fontSize: 6.4, halign: "center", valign: "middle" },
        alternateRowStyles: { fillColor: [246, 248, 251] },
        didParseCell: (h) => {
          if (h.section !== "body") return;
          const it = rows[h.row.index];
          if (isDone) { h.cell.styles.fillColor = [232, 245, 236]; h.cell.styles.textColor = [70, 90, 80]; }
          if (h.column.index === 0) {
            h.cell.styles.fillColor = PRI_FILL[it.priority] || TINT;
            h.cell.styles.textColor = PRI_TEXT[it.priority] || NAVY; h.cell.styles.fontStyle = "bold";
          }
          if (h.column.index === 10 && it.severity === "redtag" && !it.completed) { h.cell.styles.textColor = RED; h.cell.styles.fontStyle = "bold"; }
        },
      });
      return doc.lastAutoTable.finalY;
    };
    y = sectionBar(doc, y, "OPEN ITEMS (" + data.open.length + ")");
    y = data.open.length ? table(y, data.open, false) : (doc.setFontSize(8), doc.setTextColor(...GRAY), doc.text("No open items.", 30, y + 12), y + 18);
    y += 14;
    if (y > doc.internal.pageSize.getHeight() - 90) { doc.addPage(); y = 30; }
    y = sectionBar(doc, y, "COMPLETED THIS WEEK (" + data.done.length + ")");
    if (data.done.length) y = table(y, data.done, true);
    else { doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(...GRAY); doc.text("Nothing completed this week.", 30, y + 12); }
    footer(doc, "Priority: 1 = fix before it's used   2 = fix at downtime   3 = when mechanic has time      R = Repair   M = Maintenance   U = Upgrade      STX Corporation");
    return { blob: doc.output("blob"), filename: "Equip Plan " + yymmdd(data.weekStart) + ".pdf" };
  }

  async function weeklyXlsx(data) {
    const wb = new ExcelJS.Workbook();
    wb.creator = "STX Mechanic Helper";
    const ws = wb.addWorksheet("Open Items", { views: [{ state: "frozen", ySplit: 2 }], pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 1 } });
    const headers = ["Priority #", "Date Assigned", "EQ#", "R/M/U", "EQ Description", "Category", "Maintenance Description", "Est. Days", "Est. Parts", "Est. MH", "Status / Delays", "Repair Location", "Target Completion", "Completed", "Completion Date", "Act Parts", "Act MH", "Notes"];
    const widths = [8, 11, 9, 6, 20, 21, 41, 7, 9, 7, 24, 12, 11, 10, 11, 10, 7, 44];
    ws.mergeCells(1, 1, 1, headers.length);
    ws.getCell(1, 1).value = data.title || ("STX Equipment Maintenance Plan – Week of " + mdy(data.weekStart) + " – " + mdy(data.weekEnd) + (data.mechanic ? "  (" + data.mechanic + ")" : ""));
    ws.getCell(1, 1).font = { bold: true, size: 13, color: { argb: "FF1F3864" } };
    ws.getRow(1).height = 22;
    const hr = ws.getRow(2);
    headers.forEach((h, i) => {
      const c = hr.getCell(i + 1); c.value = h;
      c.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F3864" } };
      c.alignment = { wrapText: true, vertical: "middle", horizontal: "center" };
      ws.getColumn(i + 1).width = widths[i];
    });
    hr.height = 30;
    const d = (s) => { if (!s) return null; const [y, m, dd] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, dd)); };
    const v = (x) => (x === "" || x == null ? null : x);
    const rows = [...data.open, ...data.done];
    rows.forEach((it, idx) => {
      const r = ws.getRow(idx + 3);
      r.values = [Number(it.priority), d(it.assigned), it.eq, it.type, it.eqDesc, it.eqCat, it.maint, v(it.estDays), v(it.estParts) ?? "TBD", v(it.estMH) ?? "TBD",
        (it.severity === "redtag" && !it.completed ? "RED TAG – " : "") + (it.status || ""), it.location, d(it.target), !!it.completed, d(it.completionDate), v(it.actParts), v(it.actMH), it.notes];
      r.eachCell({ includeEmpty: true }, (c, col) => {
        c.font = { size: 10, color: { argb: it.completed ? "FF4B5B52" : "FF1B2430" } };
        c.alignment = { vertical: "middle", wrapText: [5, 6, 7, 11, 18].includes(col), horizontal: [1, 4, 8, 10, 14, 17].includes(col) ? "center" : undefined };
        c.border = { top: { style: "thin", color: { argb: "FFCFD8E3" } }, bottom: { style: "thin", color: { argb: "FFCFD8E3" } }, left: { style: "thin", color: { argb: "FFCFD8E3" } }, right: { style: "thin", color: { argb: "FFCFD8E3" } } };
        if (it.completed) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8F5EC" } };
        if ([2, 13, 15].includes(col)) c.numFmt = "m/d/yy";
        if ([9, 16].includes(col) && typeof c.value === "number") c.numFmt = '"$"#,##0';
      });
      const pc = r.getCell(1);
      const pf = { 1: "FFFDDCDA", 2: "FFFFECCC", 3: "FFDEEAFA" }[it.priority];
      if (pf) pc.fill = { type: "pattern", pattern: "solid", fgColor: { argb: pf } };
      pc.font = { bold: true, size: 10, color: { argb: { 1: "FFC62828", 2: "FFC77700", 3: "FF2F5496" }[it.priority] || "FF1F3864" } };
      r.getCell(3).font = { bold: true, size: 10 };
    });
    ws.autoFilter = { from: { row: 2, column: 1 }, to: { row: 2 + rows.length, column: headers.length } };
    const buf = await wb.xlsx.writeBuffer();
    return { blob: new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename: "Equip Plan " + yymmdd(data.weekStart) + ".xlsx" };
  }

  // ---------- photos ----------
  function photoGrid(doc, y, photos, opts) {
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 24;
    const perRow = opts && opts.perRow || 2, gap = 10;
    const cw = (W - M * 2 - gap * (perRow - 1)) / perRow;
    const maxH = opts && opts.maxH || 230;
    for (let i = 0; i < photos.length; i += perRow) {
      const row = photos.slice(i, i + perRow);
      const hs = row.map((p) => Math.min(maxH, cw * (p.h / p.w)));
      const rh = Math.max(...hs) + 14;
      if (y + rh > H - 34) { doc.addPage(); y = 30; }
      row.forEach((p, j) => {
        let w = cw, h = cw * (p.h / p.w);
        if (h > maxH) { h = maxH; w = maxH * (p.w / p.h); }
        const x = M + j * (cw + gap) + (cw - w) / 2;
        try { doc.addImage(p.dataUrl, "JPEG", x, y, w, h); } catch (e) { /* skip bad image */ }
        doc.setDrawColor(...LINE); doc.rect(x, y, w, h);
        if (p.caption) { doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...GRAY); doc.text(safe(p.caption).slice(0, 90), M + j * (cw + gap), y + h + 10); }
      });
      y += rh + 4;
    }
    return y;
  }
  function kvBox(doc, y, pairs) {
    const W = doc.internal.pageSize.getWidth();
    doc.autoTable({
      startY: y, body: pairs.map(([k, v]) => [safe(k), safe(v)]), theme: "plain", margin: { left: 24, right: 24 },
      styles: { fontSize: 9.5, cellPadding: 3, textColor: INK },
      columnStyles: { 0: { cellWidth: 120, fontStyle: "bold", textColor: GRAY }, 1: { cellWidth: W - 48 - 120 } },
    });
    return doc.lastAutoTable.finalY + 6;
  }
  function textBlock(doc, y, text, size) {
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
    doc.setFont("helvetica", "normal"); doc.setFontSize(size || 10); doc.setTextColor(...INK);
    const lines = doc.splitTextToSize(safe(text || "–"), W - 60);
    lines.forEach((ln) => { if (y > H - 40) { doc.addPage(); y = 30; } doc.text(ln, 30, y + 10); y += (size || 10) * 1.3; });
    return y + 6;
  }

  // ---------- one-off / red tag alert ----------
  // a: { eq, eqDesc, eqCat, date, time, severity, title, notes, type, priority, status, mechanic, photos:[{dataUrl,w,h}], hours, miles }
  function alertPdf(a) {
    const doc = newDoc("portrait");
    const W = doc.internal.pageSize.getWidth();
    const sevLabel = window.STX_CHECK.SEVERITY_LABEL[a.severity] || "Equipment report";
    let y = header(doc, "Equipment Report – " + a.eq, safe(a.eqDesc) + (a.eqCat ? "  ·  " + a.eqCat : ""), "Sent " + nowStamp());
    const col = SEV_COLOR[a.severity] || NAVY;
    doc.setFillColor(...col); doc.roundedRect(24, y, W - 48, 34, 4, 4, "F");
    doc.setFont("helvetica", "bold"); doc.setFontSize(16); doc.setTextColor(255, 255, 255);
    doc.text(safe(sevLabel.toUpperCase()), W / 2, y + 22, { align: "center" });
    y += 46;
    doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.setTextColor(...INK);
    doc.splitTextToSize(safe(a.title), W - 48).forEach((ln) => { doc.text(ln, 24, y + 4); y += 16; });
    y += 4;
    const pairs = [["EQ#", a.eq + "  –  " + (a.eqDesc || "")], ["Category", a.eqCat || ""], ["Date / time", mdy(a.date) + "  " + (a.time || "")],
      ["Reported by", a.mechanic || ""], ["Work type", window.STX_CHECK.TYPE_LABEL[a.type] || ""], ["Priority", a.priority ? a.priority + " – " + ({ 1: "Fix before it's used", 2: "Fix at downtime", 3: "When mechanic has time" })[a.priority] : ""]];
    if (a.location) pairs.push(["Repair location", a.location]);
    if (a.hours) pairs.push(["Hours", a.hours]);
    if (a.miles) pairs.push(["Miles", a.miles]);
    if (a.status) pairs.push(["Status", a.status]);
    y = kvBox(doc, y, pairs);
    y = sectionBar(doc, y, "NOTES") + 4;
    y = textBlock(doc, y, a.notes, 10.5);
    if (a.photos && a.photos.length) {
      y = sectionBar(doc, y + 4, "PHOTOS (" + a.photos.length + ")") + 8;
      y = photoGrid(doc, y, a.photos, { perRow: a.photos.length === 1 ? 1 : 2, maxH: a.photos.length === 1 ? 380 : 250 });
    }
    footer(doc, "STX Corporation · Mechanic Helper");
    const tag = a.severity === "redtag" ? "RED TAG " : "Equipment Report ";
    return { blob: doc.output("blob"), filename: fileSafe(tag + a.eq + " " + yymmdd(a.date)) + ".pdf" };
  }

  // ---------- inspection ----------
  // ins: { eq, eqDesc, eqCat, date, hours, miles, mechanic, notes, sections:[{title, rows:[{text, v, fail}]}], photos:[{dataUrl,w,h,caption}] }
  function inspectionPdf(ins) {
    const doc = newDoc("portrait");
    let y = header(doc, "Equipment Inspection – " + ins.eq, safe(ins.eqDesc) + (ins.eqCat ? "  ·  " + ins.eqCat : ""), "Created " + nowStamp());
    const all = ins.sections.flatMap((s) => s.rows);
    const cnt = (v) => all.filter((r) => r.v === v).length;
    const fails = all.filter((r) => r.v === "F");
    const worst = fails.find((r) => r.fail && r.fail.severity === "redtag") ? "redtag" : fails.find((r) => r.fail && r.fail.severity === "down") ? "down" : null;
    const c = [["Pass", cnt("P"), GREEN], ["Fail", cnt("F"), RED], ["N/A", cnt("NA")]];
    if (worst) c.push([worst === "redtag" ? "RED TAGGED" : "DOWN", "", RED]);
    y = chips(doc, y, c);
    const pairs = [["Date", mdy(ins.date)], ["Mechanic", ins.mechanic || ""]];
    if (ins.hours) pairs.push(["Hours", ins.hours]);
    if (ins.miles) pairs.push(["Miles", ins.miles]);
    y = kvBox(doc, y, pairs);

    if (fails.length) {
      y = sectionBar(doc, y, "PROBLEMS FOUND (" + fails.length + ")");
      const body = fails.map((r) => {
        const f = r.fail || {};
        const extra = Object.entries(f.follow || {}).filter(([, v]) => v).map(([, v]) => v).join(" · ");
        return [safe(r.text), safe((window.STX_CHECK.SEVERITY_LABEL[f.severity] || "") + (f.priority ? "\nPriority " + f.priority : "")),
          safe((window.STX_CHECK.TYPE_LABEL[f.type] || "") + (extra ? "\n" + extra : "") + (f.location ? "\n" + f.location : "")), safe(f.notes || "")];
      });
      doc.autoTable({
        startY: y, head: [["Item", "Condition", "Work / follow-up", "Notes"]], body, theme: "grid", margin: { left: 24, right: 24, bottom: 30 },
        styles: { fontSize: 8, cellPadding: 3, textColor: INK, lineColor: LINE, lineWidth: 0.4 },
        headStyles: { fillColor: [253, 236, 234], textColor: RED, fontStyle: "bold" },
        columnStyles: { 0: { cellWidth: 150, fontStyle: "bold" }, 1: { cellWidth: 90 }, 2: { cellWidth: 120 } },
        didParseCell: (h) => { if (h.section === "body" && h.column.index === 1) { const s = fails[h.row.index].fail?.severity; h.cell.styles.textColor = SEV_COLOR[s] || INK; h.cell.styles.fontStyle = "bold"; } },
      });
      y = doc.lastAutoTable.finalY + 12;
    }
    ins.sections.forEach((s) => {
      doc.autoTable({
        startY: y, head: [[safe(s.title), "Result"]], body: s.rows.map((r) => [safe(r.text), r.v === "P" ? "PASS" : r.v === "F" ? "FAIL" : r.v === "NA" ? "N/A" : "–"]),
        theme: "grid", margin: { left: 24, right: 24, bottom: 30 }, rowPageBreak: "avoid",
        styles: { fontSize: 8, cellPadding: 2.6, textColor: INK, lineColor: LINE, lineWidth: 0.4 },
        headStyles: { fillColor: NAVY, textColor: 255, fontStyle: "bold" },
        columnStyles: { 1: { cellWidth: 60, halign: "center", fontStyle: "bold" } },
        didParseCell: (h) => {
          if (h.section !== "body" || h.column.index !== 1) return;
          const v = s.rows[h.row.index].v;
          h.cell.styles.textColor = v === "P" ? GREEN : v === "F" ? RED : GRAY;
          if (v === "F") h.cell.styles.fillColor = [253, 236, 234];
        },
      });
      y = doc.lastAutoTable.finalY + 8;
    });
    if (ins.notes) { if (y > 700) { doc.addPage(); y = 30; } y = sectionBar(doc, y, "NOTES") + 4; y = textBlock(doc, y, ins.notes); }
    if (ins.photos && ins.photos.length) {
      if (y > 560) { doc.addPage(); y = 30; }
      y = sectionBar(doc, y + 4, "PHOTOS (" + ins.photos.length + ")") + 8;
      photoGrid(doc, y, ins.photos, { perRow: 2, maxH: 230 });
    }
    footer(doc, "STX Corporation · Mechanic Helper");
    return { blob: doc.output("blob"), filename: fileSafe("Inspection " + ins.eq + " " + yymmdd(ins.date)) + ".pdf" };
  }

  window.STX_REPORTS = { weeklyPdf, weeklyXlsx, alertPdf, inspectionPdf, safe };
})();
