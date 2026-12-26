/* Módulo Inventario - Cajas (cajas de etiquetas). Excel con hoja "Resumen"
   (Caja · Código · Descripción · Cliente · Cantidad, o el original Código · Nombre · Cantidad · Caja · Cliente) y hojas por caja. Los nombres de caja se editan. */
(function () {
  'use strict';
  const ui = { q: '', boxQ: '', sort: 0, pend: false, f: { cliente: '', caja: '', tipo: '', estado: '' }, moveMode: 'exist', moveDest: '', moveNew: '', moveQty: null, moveLine: null, estado: 'todas', sel: null, addQ: '', addNew: null };
  const st = () => S.cajas;
  const act = () => S.cajas.active;
  const save = () => DB.save('cajas');
  const enc = encodeURIComponent;

  const boxKey = (v) => {
    const s = U.norm(v).replace(/\s+/g, '');
    return /^\d+$/.test(s) ? 'CAJA' + s : s;
  };
  const typeOf = (code) => { const c = String(code || '').toUpperCase(); return c.startsWith('ECI') ? 'ECI' : c.startsWith('ESI') ? 'ESI' : 'Otros'; };
  const boxById = (inv, id) => inv.boxes.find((b) => b.id === id);
  const finalQty = (l) => (l.found != null ? l.found : l.sys);
  // Una línea que quedó en 0 porque se movieron todas sus unidades (y sin faltante en sistema)
  // ya no se muestra: ni en la caja, ni en el buscador, ni en el Resumen. Lo contado a mano en 0 sí se ve.
  function isGone(inv, l) {
    if (l.found !== 0 || U.round(l.sys, 3) !== 0) return false;
    return inv.moves.some((m) => m.from === l.id);
  }
  const visLines = (inv) => inv.lines.filter((l) => !isGone(inv, l));
  // Cajas que quedaron sin ningún código visible (se movió todo) tampoco se muestran.
  const visBoxes = (inv) => { const vl = visLines(inv); return inv.boxes.filter((b) => vl.some((l) => l.box === b.id)); };
  function progress(inv) { const vl = visLines(inv); const done = vl.filter((l) => l.found != null).length; return { done, total: vl.length }; }
  /* ---------- Cajas terminadas y observaciones ----------
     inv.done = { idCaja: fecha } y inv.obs = { idLínea: [...] }. Los inventarios cargados antes
     de la versión 2.8 no los tienen: se crean recién cuando hacen falta. */
  const obsOf = (inv, id) => (inv.obs && inv.obs[id]) || [];
  const isMarked = (inv, id) => !!(inv.done && inv.done[id]);
  const boxLines = (inv, id) => visLines(inv).filter((l) => l.box === id);
  // Terminada: marcada con "Completar caja", o con todos sus códigos contados a mano.
  const isBoxDone = (inv, id, ls) => isMarked(inv, id) || (ls.length > 0 && ls.every((l) => l.found != null));
  // Un código agregado sin cantidad no se completa solo: el sistema no tiene un número para él.
  const canComplete = (l) => l.found == null && !(l.added && l.sys === 0);
  // Al sacar una carga no puede quedar menos de lo que ya se movió a otra caja
  function dropEntry(inv, l, test) {
    const rest = l.sums.filter((e) => !test(e));
    if (U.round(rest.reduce((a, e) => a + e.v, 0), 3) < 0) { U.toast('No se puede: esas unidades se movieron a otra caja. Deshacé el movimiento en Resumen.'); return false; }
    l.sums = rest; l.found = sumOf(l);
    if (!l.sums.length && inv.done) delete inv.done[l.box]; // vuelve a faltar: la caja ya no está terminada
    return true;
  }
  // Sumar o dejar de sumar una observación. Si la observación llegó con un movimiento, su cantidad
  // ya está dentro de lo movido: para cambiarla hay que deshacer el movimiento.
  function setObsSuma(inv, l, o, on) {
    if (on) { ensureSums(l).push(U.obsForm.entry(o)); l.found = sumOf(l); o.suma = true; return true; }
    if (!ensureSums(l).some((e) => e.oid === o.id)) { U.toast('Esas unidades vinieron de otra caja. Deshacé el movimiento en Resumen para cambiarlo.', 3600); return false; }
    if (!dropEntry(inv, l, (e) => e.oid === o.id)) return false;
    delete o.suma;
    return true;
  }
  function moveObs(inv, fromId, toId) {
    const o = obsOf(inv, fromId);
    if (!o.length) return;
    inv.obs[toId] = obsOf(inv, toId).concat(o).sort((a, b) => a.at - b.at);
    delete inv.obs[fromId];
  }
  const sortBoxes = (boxes) => boxes.slice().sort((a, b) => U.natCmp(a.name, b.name));

  /* ---------- Importar ---------- */
  function analyze(wb, modo) {
    const resName = wb.SheetNames.find((n) => U.norm(n) === 'RESUMEN');
    if (!resName) return { fatal: 'El archivo no tiene una hoja llamada “Resumen”.' };
    const rows = U.rows(wb.Sheets[resName]);
    const hdr = (rows[0] || []).map(U.norm);
    /* Dos formatos de "Resumen":
       - original (ERP):       Código · Nombre · Cantidad · Caja · Cliente
       - resultado de la app:  Caja · Código · Descripción · Cliente · Cantidad (con TOTAL al final)
       Así el Excel exportado se puede volver a cargar para hacer un inventario nuevo. */
    const FORMATS = [
      { exp: ['CODIGO', 'NOMBRE', 'CANTIDAD', 'CAJA', 'CLIENTE'], c: 0, n: 1, q: 2, b: 3, k: 4 },
      { exp: ['CAJA', 'CODIGO', 'DESCRIPCION', 'CLIENTE', 'CANTIDAD'], c: 1, n: 2, q: 4, b: 0, k: 3 }
    ];
    const fm = FORMATS.find((F) => F.exp.every((x, i) => (hdr[i] || '').startsWith(x)));
    if (!fm) return { fatal: `Los encabezados de “Resumen” deben ser: Caja · Código · Descripción · Cliente · Cantidad (o el formato original Código · Nombre · Cantidad · Caja · Cliente). Se leyó: ${(rows[0] || []).slice(0, 5).map((v) => '“' + U.esc(v == null ? '' : v) + '”').join(', ')}` };
    const lines = [], errors = [], dudas = [], boxes = new Map();
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i] || [];
      if (r.slice(0, 5).every(U.isBlank)) continue;
      // Fila de TOTAL al pie del Resumen exportado: se ignora
      if (U.isBlank(r[fm.c]) && r.slice(0, 5).some((v) => U.norm(v) === 'TOTAL')) continue;
      const code = U.code(r[fm.c]);
      const qty = U.cellNum(r[fm.q], modo);
      if (typeof r[fm.q] === 'string' && U.dudoso(r[fm.q])) dudas.push({ code, t: r[fm.q].trim() });
      if (!code) { errors.push(`Resumen fila ${i + 1}: falta el código.`); continue; }
      if (!Number.isFinite(qty) || qty < 0) { errors.push(`Resumen fila ${i + 1} (${code}): cantidad inválida.`); continue; }
      if (U.isBlank(r[fm.b])) { errors.push(`Resumen fila ${i + 1} (${code}): falta la caja.`); continue; }
      const orig = String(r[fm.b]).trim();
      const id = boxKey(orig);
      if (!boxes.has(id)) boxes.set(id, { id, orig: /^\d+$/.test(orig) ? 'CAJA ' + orig : orig, name: /^\d+$/.test(orig) ? 'CAJA ' + orig : orig });
      lines.push({ id: U.uid(), code, name: U.isBlank(r[fm.n]) ? '' : String(r[fm.n]).trim(), client: U.isBlank(r[fm.k]) ? '' : String(r[fm.k]).trim(), box: id, sys: qty, found: null });
    }
    /* Cruce con las hojas por caja (si existen). Acepta el formato original
       (Código/SKU · Nombre · Cantidad · Nro. Caja) y el formato para imprimir que exporta la app. */
    const warnings = [];
    const sheetSums = new Map();
    const resKeys = new Set(lines.map((l) => l.box));
    let nBoxSheets = 0, nEmpty = 0;
    for (const n of wb.SheetNames) {
      if (n === resName || U.norm(n) === 'MOVIMIENTOS') continue;
      const rr = U.rows(wb.Sheets[n]);
      const hi = rr.findIndex((r) => r && r.some((c) => U.norm(c).startsWith('CODIGO')));
      if (hi < 0 || hi > 8) continue;
      const hdr = rr[hi].map(U.norm);
      const ci = hdr.findIndex((h) => h.startsWith('CODIGO'));
      const qi = hdr.findIndex((h) => h.startsWith('CANTIDAD'));
      if (qi < 0) continue; // no es una hoja de caja (por ejemplo, la hoja "Observaciones")
      const cands = [n];
      for (let i = 0; i < hi; i++) for (const c of (rr[i] || [])) if (!U.isBlank(c)) { cands.push(String(c)); cands.push(String(c).replace(/^\s*CAJA\s*N\s*[°ºo.]?\s*/i, '')); }
      const hit = cands.find((c) => resKeys.has(boxKey(c)));
      const bk = boxKey(hit || n);
      let nData = 0;
      for (let i = hi + 1; i < rr.length; i++) {
        const r = rr[i] || [];
        if (U.isBlank(r[ci])) continue;
        nData++;
        const k = bk + '|' + U.code(r[ci]);
        sheetSums.set(k, (sheetSums.get(k) || 0) + (U.cellNum(r[qi], modo) || 0));
        if (typeof r[qi] === 'string' && U.dudoso(r[qi])) dudas.push({ code: U.code(r[ci]), t: r[qi].trim() });
      }
      nBoxSheets++;
      if (!nData) nEmpty++;
    }
    if (nBoxSheets) {
      const resSums = new Map();
      for (const l of lines) { const k = l.box + '|' + l.code; resSums.set(k, (resSums.get(k) || 0) + l.sys); }
      const keys = new Set([...resSums.keys(), ...sheetSums.keys()]);
      for (const k of keys) {
        const a = resSums.get(k) || 0, b = sheetSums.get(k) || 0;
        if (U.round(a - b, 3) !== 0) { const [bx, cd] = k.split('|'); errors.push(`${bx} · ${cd}: Resumen ${U.nf(a)} vs hoja de caja ${U.nf(b)}.`); }
      }
      if (nEmpty) warnings.push(`${nEmpty} hojas de caja vacías (cajas sin contenido) se ignoran.`);
    } else warnings.push('El archivo no tiene hojas por caja; se usa solo la hoja Resumen.');
    return { lines, boxes: [...boxes.values()], errors, warnings, nBoxSheets, dudas };
  }

  async function importFile() {
    const f = await U.pickFile();
    if (!f) return;
    let wb;
    try { wb = await U.readXlsx(f); } catch (e) { U.toast('No se pudo leer el archivo'); return; }
    let p = analyze(wb);
    if (p.fatal) { U.modal(`<h3>Formato no reconocido</h3><div class="notice notice--bad">${p.fatal}</div><button class="btn btn--dark" data-m="cancel">Entendido</button>`); return; }
    if (p.dudas.length) {
      const modo = await U.preguntaPuntoExcel(p.dudas);
      if (!modo) return;
      p = analyze(wb, modo);
    }
    const total = p.lines.reduce((a, l) => a + l.sys, 0);
    const clients = new Set(p.lines.map((l) => l.client).filter(Boolean)).size;
    const cur = act();
    U.modal(`
      <h3>Importar Cajas</h3>
      <div class="small muted">${U.esc(f.name)}</div>
      <table class="mini">
        <tr><td>Líneas</td><td class="num"><b>${U.nf(p.lines.length)}</b></td></tr>
        <tr><td>Cajas</td><td class="num">${p.boxes.length}</td></tr>
        <tr><td>Clientes</td><td class="num">${clients}</td></tr>
        <tr><td>Unidades en total</td><td class="num">${U.nf(total)}</td></tr>
      </table>
      ${p.errors.length ? `<div class="notice notice--bad"><b>${p.errors.length === 1 ? 'Se encontró 1 diferencia o error' : `Se encontraron ${p.errors.length} diferencias o errores`}</b><ul>${p.errors.slice(0, 80).map((e) => `<li>${U.esc(e)}</li>`).join('')}</ul></div>
        <label class="row small"><input type="checkbox" id="ack" style="width:20px;height:20px">Revisé las diferencias y quiero cargar igual usando la hoja Resumen.</label>` : '<div class="notice notice--ok">Validación correcta.</div>'}
      ${p.warnings.map((w) => `<div class="notice notice--info">${U.esc(w)}</div>`).join('')}
      ${cur ? `<div class="notice notice--warn"><b>Esto reemplaza el inventario de cajas actual</b> (${U.nf(progress(cur).done)} líneas contadas, ${cur.moves.length} movimientos). Exportalo antes si lo querés conservar.</div>` : ''}
      <div class="row"><button class="btn grow" data-m="cancel">Cancelar</button><button class="btn btn--teal grow" data-m="go">Cargar inventario</button></div>`,
    (a, m) => {
      if (a !== 'go') return;
      const ack = m.querySelector('#ack');
      if (ack && !ack.checked) { U.toast('Marcá que revisaste las diferencias'); return true; }
      st().active = { id: U.uid(), name: 'Cajas – ' + U.monthName(), fileName: f.name, createdAt: Date.now(), boxes: p.boxes, lines: p.lines, moves: [], obs: {}, done: {} };
      ui.sel = null; ui.estado = 'todas';
      save(); U.toast('Inventario de cajas cargado'); App.refresh();
    });
  }

  /* ---------- Exportar ---------- */
  /* Une las líneas del mismo código dentro de una caja */
  function mergedRows(inv, boxId) {
    const by = new Map();
    for (const l of inv.lines.filter((x) => x.box === boxId)) {
      if (!by.has(l.code)) by.set(l.code, []);
      by.get(l.code).push(l);
    }
    const out = [];
    for (const [code, ls] of by) {
      const counted = ls.filter((l) => l.found != null);
      const big = ls.slice().sort((a, b) => finalQty(b) - finalQty(a))[0];
      const sys = U.round(ls.reduce((a, l) => a + l.sys, 0), 3);
      const fin = U.round(ls.reduce((a, l) => a + finalQty(l), 0), 3);
      const all = counted.length === ls.length, any = counted.length > 0;
      const dif = any ? U.round(counted.reduce((a, l) => a + (l.found - l.sys), 0), 3) : null;
      out.push({
        code, name: big.name, client: ls.map((l) => l.client).find(Boolean) || '', sys, fin,
        found: any ? fin : null, dif,
        estado: all ? (dif === 0 ? 'Contado' : 'Con diferencia') : any ? 'Parcial' : 'Pendiente'
      });
    }
    return out.sort((a, b) => U.natCmp(a.code, b.code));
  }
  const boxLabel = (name) => (/^\s*caja/i.test(name) ? name : 'caja ' + name);
  const boxTitle = (name) => (/^\s*caja/i.test(name) ? name.toUpperCase() : 'CAJA ' + name);

  /* Antes de exportar: si faltan contar códigos, avisa que salen con la cantidad del sistema */
  function exportAsk(inv) {
    const vl = visLines(inv), pend = vl.filter((l) => l.found == null);
    if (!pend.length) { exportExcel(inv); return; }
    const sum = (ls) => U.round(ls.reduce((a, l) => a + finalQty(l), 0), 3);
    const cont = sum(vl.filter((l) => l.found != null)), sis = sum(pend);
    U.modal(`<h3>${pend.length === 1 ? 'Falta contar 1 código' : `Faltan contar ${U.nf(pend.length)} códigos`}</h3>
      <div class="small muted" style="line-height:1.5">En el Excel, ${pend.length === 1 ? 'ese código sale' : 'esos códigos salen'} con la cantidad del sistema, como si ${pend.length === 1 ? 'estuviera contado' : 'estuvieran contados'}.</div>
      <table class="mini">
        <tr><td>Contado por vos</td><td class="num">${U.nf(cont)}</td></tr>
        <tr><td>Sin contar, según el sistema</td><td class="num">${U.nf(sis)}</td></tr>
        <tr><td><b>Total del Excel</b></td><td class="num"><b>${U.nf(U.round(cont + sis, 3))}</b></td></tr>
      </table>
      <button class="btn btn--dark" data-m="ver">Ver los pendientes</button>
      <button class="btn" data-m="exp">Exportar igual</button>
      <button class="btn" data-m="cancel" style="border-color:transparent">Cancelar</button>`,
    (a) => {
      if (a === 'exp') exportExcel(inv);
      if (a === 'ver') { ui.f = { cliente: '', caja: '', tipo: '', estado: 'pend' }; App.go('#/cajas/resumen'); }
    });
  }

  async function exportExcel(inv) {
    U.toast('Generando Excel…', 4000);
    if (!window.ExcelJS) { try { await U.loadScript('vendor/exceljs.min.js'); } catch (e) { U.toast('No se pudo cargar el generador de Excel'); return; } }
    const X = window.ExcelJS;
    const wb = new X.Workbook();
    wb.creator = 'Inventario Pamplona';
    const DARK = 'FF172024', AMBER = 'FFF2B233', ZEBRA = 'FFF3F5F2', GREY = 'FF5A6468';
    const fill = (c) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: c } });
    const thin = { style: 'thin', color: { argb: 'FFC9CEC9' } };
    const box4 = { top: thin, left: thin, bottom: thin, right: thin };
    const fecha = U.fmtDate(Date.now());
    const boxes = sortBoxes(inv.boxes);
    // Formato de número sin punto final en enteros (Excel muestra "7.150," con '#,##0.###')
    const qf = (v) => (v == null || Number.isInteger(v) ? '#,##0' : '#,##0.00#');

    /* ---- Resumen: resultado final del inventario ----
       Caja · Código · Descripción · Cliente · Cantidad, con filtros y TOTAL al pie.
       Es el mismo formato que se puede volver a importar para el próximo inventario. */
    const rs = wb.addWorksheet('Resumen', { views: [{ state: 'frozen', ySplit: 1 }] });
    rs.columns = [
      { header: 'Caja', width: 10 }, { header: 'Código', width: 13 }, { header: 'Descripción', width: 62 }, { header: 'Cliente', width: 34 }, { header: 'Cantidad', width: 12 }
    ];
    const h = rs.getRow(1);
    h.height = 20;
    h.eachCell((c, i) => { c.fill = fill(DARK); c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.alignment = { vertical: 'middle', horizontal: i === 5 ? 'right' : 'left' }; });
    const perBox = new Map();
    let totalUnits = 0;
    for (const b of boxes) {
      // Solo lo que quedó en la caja: las líneas en 0 no van (tampoco van en la hoja de la caja)
      const rows = mergedRows(inv, b.id).filter((r) => r.fin > 0);
      perBox.set(b.id, rows);
      for (const r of rows) {
        const row = rs.addRow([b.name, r.code, r.name, r.client, r.fin]);
        row.getCell(5).numFmt = qf(r.fin);
        totalUnits += r.fin;
      }
    }
    const lastData = rs.rowCount;
    const tr = rs.addRow([null, null, null, 'TOTAL', { formula: `SUM(E2:E${Math.max(lastData, 2)})`, result: U.round(totalUnits, 3) }]);
    tr.getCell(4).font = { bold: true }; tr.getCell(4).alignment = { horizontal: 'right' };
    tr.getCell(5).font = { bold: true }; tr.getCell(5).numFmt = qf(U.round(totalUnits, 3));
    tr.getCell(4).border = tr.getCell(5).border = { top: { style: 'medium' } };
    rs.autoFilter = { from: 'A1', to: `E${Math.max(lastData, 1)}` };

    /* ---- Observaciones: solo si hay alguna ----
       Ningún encabezado empieza con "Cantidad": así, al volver a importar, no se confunde con una hoja de caja. */
    const conObs = inv.lines.filter((l) => obsOf(inv, l.id).length);
    if (conObs.length) {
      const os = wb.addWorksheet('Observaciones', { views: [{ state: 'frozen', ySplit: 1 }] });
      os.columns = [
        { header: 'Caja', width: 10 }, { header: 'Código', width: 13 }, { header: 'Descripción', width: 55 }, { header: 'Cliente', width: 30 },
        { header: 'Encontrado', width: 12 }, { header: 'Observación', width: 45 }, { header: 'Cant. observada', width: 16 }, { header: 'Suma', width: 8 }, { header: 'Fecha', width: 18 }
      ];
      const oh = os.getRow(1);
      oh.height = 20;
      oh.eachCell((c, i) => { c.fill = fill(DARK); c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.alignment = { vertical: 'middle', horizontal: i === 5 || i === 7 ? 'right' : 'left' }; });
      for (const b of boxes) {
        for (const l of U.sortBy(conObs.filter((x) => x.box === b.id), 0)) {
          for (const o of obsOf(inv, l.id)) {
            const row = os.addRow([b.name, l.code, l.name, l.client, l.found, o.text, o.q, o.q == null ? '' : o.suma ? 'Sí' : 'No', U.fmtDateTime(o.at)]);
            row.getCell(5).numFmt = qf(l.found); row.getCell(7).numFmt = qf(o.q);
            row.getCell(6).alignment = { wrapText: true, vertical: 'top' };
          }
        }
      }
      os.autoFilter = { from: 'A1', to: `I${os.rowCount}` };
    }

    /* ---- Una hoja por caja, lista para imprimir (A4 vertical) ---- */
    let logoId = null;
    try { const buf = await (await fetch('icons/logo-print.png')).arrayBuffer(); logoId = wb.addImage({ buffer: buf, extension: 'png' }); } catch (e) { /* sin logo */ }
    const used = new Set(['RESUMEN', 'MOVIMIENTOS', 'OBSERVACIONES']);
    for (const b of boxes) {
      const rows = perBox.get(b.id) || [];
      if (!rows.length) continue; // caja vacía: sin hoja
      let sn = b.name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || b.id;
      let k = 2; const base = sn;
      while (used.has(sn.toUpperCase())) sn = (base.slice(0, 28) + ' ' + k++).slice(0, 31);
      used.add(sn.toUpperCase());
      const ws = wb.addWorksheet(sn, {
        pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true,
          margins: { left: 0.4, right: 0.4, top: 0.45, bottom: 0.6, header: 0.2, footer: 0.3 } },
        // Pie: solo "Hoja X de Y" a la derecha. Después del tamaño de letra (&9) va un espacio para que
        // Excel no lo mezcle con números del texto (antes salía un número gigante).
        headerFooter: { oddFooter: '&R&9 Hoja &P de &N' }
      });
      ws.columns = [{ width: 5 }, { width: 12 }, { width: 50 }, { width: 22 }, { width: 11 }]; // entra en A4 vertical
      const clients = [...new Set(rows.map((r) => r.client).filter(Boolean))];
      const units = rows.reduce((a, r) => a + r.fin, 0);
      ws.mergeCells('A1:B1'); ws.mergeCells('A2:B2'); ws.mergeCells('A3:B3');
      ws.mergeCells('C1:D1'); ws.mergeCells('C2:D2'); ws.mergeCells('C3:D3');
      ws.getRow(1).height = 18; ws.getRow(2).height = 44; ws.getRow(3).height = 18; ws.getRow(4).height = 6;
      ['A1', 'A2', 'A3'].forEach((a) => { ws.getCell(a).fill = fill(DARK); });
      const t = boxTitle(b.name);
      const num = t.replace(/^CAJA\s*/i, '');
      Object.assign(ws.getCell('A1'), { value: 'CAJA N°' });
      ws.getCell('A1').font = { bold: true, size: 10, color: { argb: AMBER } };
      ws.getCell('A1').alignment = { vertical: 'bottom', horizontal: 'center' };
      ws.getCell('A2').value = num;
      ws.getCell('A2').font = { bold: true, size: num.length > 6 ? 22 : 28, color: { argb: 'FFFFFFFF' } };
      ws.getCell('A2').alignment = { vertical: 'middle', horizontal: 'center', shrinkToFit: true };
      ws.getCell('C1').value = 'PAMPLONA S.A. · INVENTARIO DE ETIQUETAS';
      ws.getCell('C1').font = { bold: true, size: 9, color: { argb: GREY } };
      ws.getCell('C1').alignment = { indent: 1, vertical: 'bottom' };
      ws.getCell('C2').value = clients.length === 0 ? 'Sin cliente' : clients.length === 1 ? clients[0] : 'Varios clientes: ' + clients.join(', ');
      ws.getCell('C2').font = { bold: true, size: clients.length > 1 ? 12 : 16 };
      ws.getCell('C2').alignment = { indent: 1, vertical: 'middle', wrapText: true };
      ws.getCell('C3').value = `${rows.length} ${rows.length === 1 ? 'código' : 'códigos'} · ${U.nf(units)} unidades · Inventario ${fecha}`;
      ws.getCell('C3').font = { size: 10, color: { argb: 'FF3F484C' } };
      ws.getCell('C3').alignment = { indent: 1, vertical: 'top' };
      ['A1', 'C1', 'E1'].forEach((a) => { ws.getCell(a).border = { top: { style: 'medium' } }; });
      ['A3', 'C3', 'E3'].forEach((a) => { ws.getCell(a).border = Object.assign({}, ws.getCell(a).border, { bottom: { style: 'medium' } }); });
      ws.getCell('E1').border = { top: { style: 'medium' }, right: { style: 'medium' } };
      ws.getCell('E2').border = { right: { style: 'medium' } };
      ws.getCell('E3').border = { bottom: { style: 'medium' }, right: { style: 'medium' } };
      if (logoId != null) ws.addImage(logoId, { tl: { col: 4.3, row: 0.25 }, ext: { width: 56, height: 56 } });
      const hr = ws.getRow(5);
      hr.values = ['N°', 'CÓDIGO', 'DESCRIPCIÓN', 'CLIENTE', 'CANTIDAD'];
      hr.height = 20;
      hr.eachCell((c, i) => { c.fill = fill(DARK); c.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } }; c.alignment = { vertical: 'middle', horizontal: i === 5 ? 'right' : i === 1 ? 'center' : 'left' }; });
      rows.forEach((r, i) => {
        const row = ws.addRow([i + 1, r.code, r.name, r.client, r.fin]);
        // sin alto fijo: la descripción y el cliente pasan a dos renglones si no entran a lo ancho
        row.eachCell({ includeEmpty: true }, (c, ci) => {
          c.border = box4;
          if (i % 2) c.fill = fill(ZEBRA);
          c.alignment = { vertical: 'middle', horizontal: ci === 1 ? 'center' : ci === 5 ? 'right' : 'left', wrapText: ci === 3 || ci === 4 };
          c.font = { size: ci === 4 ? 8 : ci === 3 ? 9 : 10, bold: ci === 2 || ci === 5, color: { argb: ci === 1 ? GREY : 'FF172024' } };
        });
        row.getCell(5).numFmt = qf(r.fin);
      });
      // sin fila de total (pedido): debajo de la tabla va directo "Controló / Fecha"
      ws.addRow([]).height = 14;
      const cr = ws.addRow(['', '', 'Controló: _________________________', 'Fecha: ___/___/______', '']);
      cr.height = 24;
      [3, 4].forEach((ci) => { cr.getCell(ci).font = { size: 11 }; cr.getCell(ci).alignment = { vertical: 'bottom' }; });
      ws.pageSetup.printTitlesRow = '1:5';
      ws.pageSetup.printArea = `A1:E${cr.number}`;
    }

    const buf = await wb.xlsx.writeBuffer();
    await U.saveBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `Inventario_Cajas_${U.stamp()}.xlsx`);
  }

  /* ---------- Pantallas ---------- */
  function needActive() { const a = act(); if (!a) { U.toast('Primero importá el Excel de cajas'); App.go('#/cajas/io'); } return a; }

  function screenMenu() {
    const inv = act();
    const p = inv ? progress(inv) : null;
    const pct = p && p.total ? Math.round(p.done / p.total * 100) : 0;
    const items = [
      { n: '1', name: 'Importar / Exportar', desc: 'Cargar el Excel de cajas, exportar resultados', h: '#/cajas/io' },
      { n: '2', name: 'Cargar inventario', desc: 'Conteo · completar cajas · agregar códigos · mover', h: inv ? '#/cajas/lista' : '#/cajas/io' },
      { n: '3', name: 'Resumen', desc: 'Totales, filtros por cliente/caja/tipo, movimientos', h: inv ? '#/cajas/resumen' : '#/cajas/io' }
    ];
    App.render(`
      <div class="top">${App.hdr({ back: '#/', kicker: 'Módulo', title: 'Inventario - Cajas' })}</div>
      <div class="pad stack">
        ${inv ? `<div class="card"><div class="label-up">Inventario activo</div>
          <div style="font-size:18px;font-weight:600;margin-top:4px">${U.esc(inv.name)}</div>
          <div class="small muted">${visBoxes(inv).length} cajas · ${U.nf(visLines(inv).length)} líneas</div>
          <div class="bar" style="margin-top:12px"><div style="width:${pct}%"></div></div>
          <div class="row small" style="justify-content:space-between;margin-top:6px"><b>${U.nf(p.done)} / ${U.nf(p.total)} líneas contadas</b><span class="muted">${pct}%</span></div></div>`
        : '<div class="notice notice--info">No hay un inventario de cajas activo. Empezá por <b>Importar / Exportar</b>.</div>'}
        ${items.map((m) => `<a class="navcard" href="${m.h}"><div class="navcard__num">${m.n}</div><div class="grow"><div class="navcard__name" style="font-size:16px">${m.name}</div><div class="navcard__desc">${m.desc}</div></div>${U.I.chev}</a>`).join('')}
      </div>`);
  }

  function screenIO() {
    const inv = act();
    App.render(`
      <div class="top">${App.hdr({ back: '#/cajas', kicker: 'Inventario - Cajas', title: 'Importar / Exportar' })}</div>
      <div class="pad stack">
        ${inv ? `<div class="card stack-s">
          <div class="label-up" style="color:var(--teal)">● Activo</div>
          <div class="bold">${U.esc(inv.name)}</div>
          <div class="xs muted">${U.fmtDate(inv.createdAt)} · ${U.esc(inv.fileName || '')} · ${visBoxes(inv).length} cajas</div>
          <button class="btn btn--green" data-act="exp">${U.I.down}Exportar Excel</button>
          <div class="xs muted">Resumen con el resultado final (Caja · Código · Descripción · Cliente · Cantidad y total), y una hoja por caja lista para imprimir en A4. Si hay observaciones, van en una hoja aparte. Este mismo archivo se puede volver a importar para el próximo inventario.</div>
          <button class="btn btn--outline-red" data-act="del">${U.I.trash}Borrar inventario de cajas</button>
        </div>` : ''}
        <div class="card stack-s">
          <h2>Importar Excel</h2>
          <div class="xs muted">Archivo .xlsx con la hoja “Resumen” (Caja · Código · Descripción · Cliente · Cantidad, como el que exporta la app; también sirve el formato original Código · Nombre · Cantidad · Caja · Cliente) y las hojas por caja. Se valida antes de cargar.</div>
          <button class="btn ${inv ? '' : 'btn--amber'}" data-act="imp">${U.I.up}Seleccionar archivo Excel</button>
        </div>
      </div>`,
    {
      acts: {
        imp: importFile,
        exp: () => exportAsk(inv),
        del: async () => {
          if (!(await U.confirm('Borrar inventario de cajas', 'Se pierden los conteos, movimientos y observaciones.', 'Borrar', true))) return;
          st().active = null; save(); App.refresh();
        }
      }
    });
  }

  async function renameBox(inv, id) {
    const b = boxById(inv, id);
    const v = await U.prompt('Nombre de la caja', 'Nombre', b.name);
    if (v == null || !v) return;
    if (inv.boxes.some((x) => x.id !== id && U.norm(x.name) === U.norm(v))) { U.toast('Ya hay una caja con ese nombre'); return; }
    b.name = v; save(); U.toast('Nombre guardado'); App.refresh();
  }

  /* ---------- Completar / reabrir cajas ---------- */
  // Da por contados los códigos pendientes con la cantidad del sistema. Lo ya contado no se toca.
  async function completeBoxes(inv, ids) {
    const ls = ids.flatMap((id) => boxLines(inv, id));
    const pend = ls.filter(canComplete);
    const sinCant = ls.filter((l) => l.found == null && !canComplete(l)).length;
    const names = sortBoxes(ids.map((id) => boxById(inv, id))).map((b) => U.esc(b.name));
    const txt = `<b>${names.slice(0, 12).join(', ')}${names.length > 12 ? ` y ${names.length - 12} más` : ''}</b><br>
      Se dan por contados <b>${U.nf(pend.length)}</b> ${pend.length === 1 ? 'código pendiente' : 'códigos pendientes'} (<b>${U.nf(U.round(pend.reduce((a, l) => a + l.sys, 0), 3))}</b> unidades) con la cantidad del Excel importado.<br>
      Lo que ya contaste no se toca.${sinCant ? `<br><b>${sinCant}</b> ${sinCant === 1 ? 'código agregado sin cantidad sigue pendiente' : 'códigos agregados sin cantidad siguen pendientes'}.` : ''}`;
    if (!(await U.confirm(ids.length === 1 ? 'Completar caja' : `Completar ${ids.length} cajas`, txt, 'Completar'))) return false;
    const at = Date.now();
    for (const l of pend) {
      ensureSums(l).push({ v: l.sys, at, auto: true, note: 'Caja completada con la cantidad del sistema' });
      l.found = sumOf(l);
    }
    inv.done = inv.done || {};
    for (const id of ids) inv.done[id] = at;
    save(); U.toast(ids.length === 1 ? 'Caja terminada' : `${ids.length} cajas terminadas`);
    return true;
  }

  // Al reabrir vuelven a pendiente solo los que se completaron solos y no se movieron a otra caja.
  async function reopenBox(inv, id) {
    if (!(await U.confirm('Reabrir caja', 'Los códigos que se completaron solos vuelven a pendiente. Lo contado a mano y lo que ya moviste a otra caja no cambia.', 'Reabrir'))) return;
    for (const l of inv.lines) {
      if (l.box !== id || !l.sums || !l.sums.some((e) => e.auto) || l.sums.some((e) => e.mid)) continue;
      l.sums = l.sums.filter((e) => !e.auto);
      l.found = sumOf(l);
    }
    delete inv.done[id];
    save(); U.toast('Caja reabierta'); App.refresh();
  }

  function screenBoxes() {
    const inv = needActive(); if (!inv) return;
    const vl = visLines(inv);
    const byBox = new Map();
    for (const l of vl) { if (!byBox.has(l.box)) byBox.set(l.box, []); byBox.get(l.box).push(l); }
    const all = sortBoxes(inv.boxes.filter((b) => byBox.has(b.id)));
    const fin = new Set(all.filter((b) => isBoxDone(inv, b.id, byBox.get(b.id))).map((b) => b.id));
    const selecting = !!ui.sel;
    if (selecting) for (const id of [...ui.sel]) if (!byBox.has(id) || fin.has(id)) ui.sel.delete(id);
    const shown = () => all.filter((b) => {
      const st = selecting ? 'faltan' : ui.estado;
      if (st !== 'todas' && fin.has(b.id) !== (st === 'fin')) return false;
      if (!ui.boxQ) return true;
      return U.matches(ui.boxQ, b.name) || byBox.get(b.id).some((l) => U.matches(ui.boxQ, l.code, l.name, l.client));
    });
    const listHtml = () => {
      const bx = shown();
      if (!bx.length) return `<div class="empty">${ui.boxQ ? 'Sin resultados.' : selecting || ui.estado === 'faltan' ? 'No falta ninguna caja.' : 'Todavía no hay cajas terminadas.'}</div>`;
      return bx.map((b) => {
        const ls = byBox.get(b.id);
        const done = ls.filter((l) => l.found != null).length;
        const cl = [...new Set(ls.map((l) => l.client).filter(Boolean))];
        const body = `<div class="row" style="justify-content:space-between"><span class="bold">${U.esc(b.name)} ${fin.has(b.id) ? '<span class="tag tag--sum">✓ Terminada</span>' : ''}</span><span class="small muted"><b style="color:var(--ink)">${done}</b> / ${ls.length}</span></div>
            <div class="bar bar--s" style="margin:6px 0"><div style="width:${ls.length ? Math.round(done / ls.length * 100) : 0}%"></div></div>
            <div class="xs muted">${cl.length ? U.esc(cl.slice(0, 3).join(', ')) + (cl.length > 3 ? ` +${cl.length - 3}` : '') : 'Sin cliente'}</div>`;
        if (selecting) return `<label class="card row" style="padding:10px 12px;cursor:pointer"><input type="checkbox" data-ch="pick" data-id="${U.esc(b.id)}" ${ui.sel.has(b.id) ? 'checked' : ''} style="width:22px;height:22px;flex-shrink:0;accent-color:var(--teal)"><span class="grow">${body}</span></label>`;
        return `<div class="card row" style="padding:0">
          <a class="grow" href="#/cajas/caja/${enc(b.id)}" style="padding:10px 12px;color:var(--ink)">${body}</a>
          <button class="iconbtn iconbtn--light" data-act="ren" data-id="${U.esc(b.id)}" aria-label="Editar nombre de la caja">${U.I.edit}</button>
        </div>`;
      }).join('');
    };
    const footText = () => (ui.sel.size ? `Completar ${ui.sel.size} ${ui.sel.size === 1 ? 'caja' : 'cajas'}` : 'Marcá las cajas');
    const draw = () => {
      document.getElementById('lst').innerHTML = listHtml();
      const go = document.getElementById('selGo');
      if (go) { go.textContent = footText(); go.disabled = !ui.sel.size; }
    };
    const p = progress(inv);
    const nFin = fin.size, nFal = all.length - fin.size;
    App.render(`
      <div class="top">${App.hdr({ back: '#/cajas', kicker: 'Inventario - Cajas · Cargar', title: 'Cajas', right: `<div class="hdr__count"><b>${U.nf(p.done)} / ${U.nf(p.total)}</b>líneas</div>` })}
      <div class="toolbar"><label class="search">${U.I.search}<input data-in="q" placeholder="Buscar caja, código o cliente" value="${U.esc(ui.boxQ)}" aria-label="Buscar"></label>
        ${selecting ? `<div class="row"><span class="small grow">Marcá las cajas ya inventariadas.</span><button class="pill" data-act="all">Marcar todas</button></div>`
          : `<div class="seg">${[['faltan', `Faltan (${nFal})`], ['fin', `Terminadas (${nFin})`], ['todas', `Todas (${all.length})`]].map(([k, t]) => `<button class="${ui.estado === k ? 'on' : ''}" data-act="estado" data-v="${k}">${t}</button>`).join('')}</div>
        ${nFal ? `<button class="btn btn--s" data-act="selOn">${U.I.check}Completar varias cajas</button>` : ''}`}
      </div></div>
      <div class="pad stack-s" id="lst">${listHtml()}</div>
      ${selecting ? `<div class="footer-bar row" style="margin-top:auto"><button class="btn grow" data-act="selOff">Cancelar</button><button class="btn btn--teal grow" id="selGo" data-act="selGo" ${ui.sel.size ? '' : 'disabled'}>${footText()}</button></div>` : ''}`,
    {
      acts: {
        ren: (el) => renameBox(inv, el.dataset.id),
        estado: (el) => { ui.estado = el.dataset.v; App.refresh(); },
        selOn: () => { ui.sel = new Set(); App.refresh(); },
        selOff: () => { ui.sel = null; App.refresh(); },
        // "Marcar todas" respeta la búsqueda; si ya están todas marcadas, las desmarca
        all: () => { const ids = shown().map((b) => b.id); const on = ids.every((id) => ui.sel.has(id)); ids.forEach((id) => (on ? ui.sel.delete(id) : ui.sel.add(id))); draw(); },
        selGo: async () => {
          if (!ui.sel.size || !(await completeBoxes(inv, [...ui.sel]))) return;
          ui.sel = null; ui.estado = 'faltan'; ui.boxQ = ''; App.refresh();
        }
      },
      ins: { q: (el) => { ui.boxQ = el.value; draw(); } },
      chs: { pick: (el) => { if (el.checked) ui.sel.add(el.dataset.id); else ui.sel.delete(el.dataset.id); draw(); } }
    });
  }

  function diffHtml(l) {
    if (l.found == null) return '<span class="muted bold">Pendiente</span>';
    const d = U.round(l.found - l.sys, 3);
    return d === 0 ? '<span class="d-zero bold">Dif. 0</span>' : `<span class="${U.difCls(d)} bold">Dif. ${U.signed(d)}</span>`;
  }

  function screenBox(boxId) {
    const inv = needActive(); if (!inv) return;
    const b = boxById(inv, boxId);
    if (!b) { App.go('#/cajas/lista'); return; }
    const all = boxLines(inv, boxId);
    const marked = isMarked(inv, boxId);
    const rowHtml = (l) => { const nObs = obsOf(inv, l.id).length; return `<div class="item" data-row="${l.id}">
        <div class="dot ${l.found != null ? 'dot--on' : ''}"></div>
        <div class="grow">
          <div class="row-wrap"><span class="item__code">${U.esc(l.code)}</span><span class="tag tag--ubic">${typeOf(l.code)}</span>${l.added ? '<span class="tag tag--add">Agregado</span>' : ''}${l.movedIn ? '<span class="tag tag--add">Movido</span>' : ''}</div>
          <div class="item__name">${U.esc(l.name)}</div>
          ${l.client ? `<div class="xs" style="color:var(--teal-dark);font-weight:600;margin-top:2px">${U.esc(l.client)}</div>` : ''}
          <div class="item__meta">Sistema <b>${U.nf(l.sys)}</b> · <span data-diff>${diffHtml(l)}</span></div>
          ${U.obsForm.total(l.sums) ? `<div class="xs" style="color:var(--teal-dark);font-weight:600;margin-top:2px">Incluye ${U.nf(U.obsForm.total(l.sums))} de OBS</div>` : ''}
        </div>
        <div class="stack-s" style="align-items:flex-end;gap:6px">
          <button class="qtybox ${l.found == null ? 'qtybox--empty' : ''}" data-act="suma" data-id="${l.id}" aria-label="Cargar o sumar cantidad">${l.found == null ? '—' : U.nf(l.found, 0, 3)}</button>
          <div class="row" style="gap:6px">
            <button class="obsbtn ${nObs ? 'obsbtn--on' : ''}" data-act="obs" data-id="${l.id}" aria-label="Observaciones">${nObs ? 'OBS ' + nObs : 'OBS'}</button>
            <button class="btn btn--s" data-act="move" data-id="${l.id}" ${l.found ? '' : 'disabled'} style="min-height:30px">${U.I.move}Mover</button>
          </div>
        </div>
      </div>`; };
    const listHtml = () => {
      let rows = all.filter((l) => U.matches(ui.q, l.code, l.name, l.client));
      if (ui.pend) rows = rows.filter((l) => l.found == null);
      rows = U.sortBy(rows, ui.sort);
      return rows.length ? rows.map(rowHtml).join('') : '<div class="empty">Sin resultados.</div>';
    };
    const done = all.filter((l) => l.found != null).length;
    App.render(`
      <div class="top">
        ${App.hdr({ back: '#/cajas/lista', kicker: 'Inventario - Cajas', title: U.esc(b.name), right: `<button class="iconbtn" data-act="ren" aria-label="Editar nombre de la caja">${U.I.edit}</button>` })}
        ${App.progressThin(done, all.length)}
        <div class="toolbar">
          <label class="search">${U.I.search}<input data-in="q" placeholder="Buscar código, nombre o cliente" value="${U.esc(ui.q)}" aria-label="Buscar"></label>
          <div class="row"><button class="pill on" data-act="sort" style="min-width:112px">${U.SORTS[ui.sort].label}</button><span class="grow"></span><span class="xs muted">${done} / ${all.length} contadas</span><button class="pill ${ui.pend ? 'on' : ''}" data-act="pend">Pendientes</button></div>
          ${marked ? `<button class="btn btn--s btn--teal" data-act="reopen">${U.I.check}Caja terminada · tocar para reabrir</button>`
            : done < all.length ? '<button class="btn btn--s" data-act="complete">Completar caja</button>' : ''}
        </div>
      </div>
      <div class="list" id="lst">${listHtml()}</div>
      <div class="footer-bar" style="margin-top:auto"><a class="btn btn--dashed btn--block" href="#/cajas/caja/${enc(boxId)}/agregar">${U.I.plus}Agregar artículo no listado</a></div>`,
    {
      acts: {
        ren: () => renameBox(inv, boxId),
        complete: async () => { if (await completeBoxes(inv, [boxId])) App.refresh(); },
        reopen: () => reopenBox(inv, boxId),
        obs: (el) => App.go('#/cajas/obs/' + enc(el.dataset.id)),
        sort: (el) => { ui.sort = (ui.sort + 1) % 4; el.textContent = U.SORTS[ui.sort].label; document.getElementById('lst').innerHTML = listHtml(); },
        pend: (el) => { ui.pend = !ui.pend; el.classList.toggle('on', ui.pend); document.getElementById('lst').innerHTML = listHtml(); },
        move: (el) => App.go('#/cajas/mover/' + enc(el.dataset.id)),
        suma: (el) => App.go('#/cajas/suma/' + enc(el.dataset.id))
      },
      ins: {
        q: (el) => { ui.q = el.value; document.getElementById('lst').innerHTML = listHtml(); }
      }
    });
  }

  /* ---------- Suma de cantidades (igual que en General y Herramentería) ---------- */
  // Cada línea guarda su historial en l.sums; l.found es siempre la suma del historial.
  // Lo cargado antes de esta versión (un solo número) pasa como primera carga.
  function ensureSums(l) {
    if (!l.sums) l.sums = l.found == null ? [] : [{ v: l.found, at: null }];
    return l.sums;
  }
  const sumOf = (l) => (l.sums.length ? U.round(l.sums.reduce((a, e) => a + e.v, 0), 3) : null);

  function screenSuma(lineId) {
    const inv = needActive(); if (!inv) return;
    const l = inv.lines.find((x) => x.id === lineId);
    if (!l) { App.go('#/cajas/lista'); return; }
    const b = boxById(inv, l.box);
    ensureSums(l);
    const back = () => App.back('#/cajas/caja/' + enc(l.box));
    const draw = () => {
      const v = l.found, d = v == null ? null : U.round(v - l.sys, 3);
      const cls = d == null ? '' : d === 0 ? 'dif-zero' : d < 0 ? 'dif-neg' : 'dif-pos';
      const row = (e, i) => `<div class="entry"><span class="small muted" style="width:24px">${i + 1}.</span>
        <span class="grow"><span class="mono" style="font-size:16px">${e.v < 0 ? '− ' + U.nf(-e.v, 0, 3) : '+ ' + U.nf(e.v, 0, 3)}</span>${e.note ? `<br><span class="xs muted">${U.esc(e.note)}</span>` : e.ex ? `<br><span class="xs muted">Cuenta: ${U.esc(U.prettyEx(e.ex))}</span>` : ''}</span>
        ${e.mid ? '<span class="tag tag--ubic" style="margin-right:8px">Movimiento</span>' : e.oid ? '<button class="obsgo" data-act="obs">Ver OBS</button>' : `<button class="iconbtn iconbtn--danger" data-act="del" data-i="${i}" aria-label="Borrar esta carga">${U.I.trash}</button>`}</div>`;
      App.render(`
        <div class="sumhead">
          <button class="closebtn" data-act="close">${U.I.check}Cerrar suma</button>
          <div>
            <div class="hdr__kicker" style="text-transform:none">Inventario - Cajas · ${U.esc(b ? b.name : '')}</div>
            <div class="row" style="gap:6px;margin-top:2px"><span class="code code--dark" style="font-size:15px">${U.esc(l.code)}</span><span class="tag tag--m2">${typeOf(l.code)}</span></div>
            <div style="font-size:16px;font-weight:600">${U.esc(l.name)}</div>
            ${l.client ? `<div class="xs" style="color:var(--amber);font-weight:600">${U.esc(l.client)}</div>` : ''}
            <div class="hdr__sub" style="margin-top:2px">Sistema: <b style="color:#fff">${U.nf(l.sys, 0, 3)}</b></div>
          </div></div>
        <div class="totals">
          <div><div class="lbl">Total encontrado</div><div class="big">${v == null ? '—' : U.nf(v, 0, 3)}</div><div class="sub">${U.obsForm.split(v, U.obsForm.total(l.sums)) || 'unidades'}</div></div>
          <div style="text-align:right"><div class="lbl">Diferencia</div><div class="big ${cls}">${d == null ? '—' : U.signed(d)}</div><div class="sub">vs. sistema ${U.nf(l.sys, 0, 3)}</div></div>
        </div>
        <div class="toolbar">
          <div class="row" style="align-items:flex-end">
            <label class="field grow">Cantidad encontrada<input class="input input--big" id="qIn" inputmode="decimal" placeholder="Ej. 12x25+3" autocomplete="off" data-enter="add" data-in="qprev"></label>
            <button class="btn btn--teal" style="min-height:52px" data-act="add">${U.I.plus}Sumar</button>
          </div>
          ${U.exHelp('')}
        </div>
        <div class="section-title"><span class="label-up">Historial de suma</span><span class="label-up">${l.sums.length} cargas</span></div>
        <div class="list" style="margin:0 16px;border:1px solid var(--line);border-radius:12px;overflow:hidden">
          ${l.sums.length ? l.sums.map(row).reverse().join('') : '<div class="empty">Todavía no cargaste cantidades.<br>Para registrar que no hay nada, cargá 0.</div>'}
        </div>
        <div style="height:16px"></div>`,
      {
        acts: {
          close: back,
          add: () => {
            const q = U.evalQty(document.getElementById('qIn').value);
            if (!q) { U.toast('Ingresá una cantidad o una cuenta completa'); return; }
            if (U.preguntaPunto(document.getElementById('qIn'), () => App.acts.add())) return;
            l.sums.push(Object.assign({ v: q.v, at: Date.now() }, q.ex ? { ex: q.ex } : {})); l.found = sumOf(l); save(); draw();
            document.getElementById('qIn').focus();
          },
          exkey: (el) => { const i = document.getElementById('qIn'); i.value += el.dataset.v; i.dispatchEvent(new Event('input', { bubbles: true })); i.focus(); },
          obs: () => App.go('#/cajas/obs/' + enc(l.id)),
          del: (el) => {
            const e = l.sums[+el.dataset.i];
            if (!dropEntry(inv, l, (x) => x === e)) return;
            save(); draw();
          }
        },
        ins: {
          qprev: (el) => {
            const p = document.getElementById('exPrev');
            const q = U.evalQty(el.value);
            if (q && U.dudoso(el.value)) { p.className = 'exprev duda'; p.textContent = U.TXT_DUDA; return; }
            p.className = 'exprev' + (!el.value ? '' : q ? ' ok' : ' bad');
            p.textContent = !el.value ? 'Podés escribir una cuenta: 12x25+3' : !q ? 'Cuenta incompleta' : q.ex ? `${U.prettyEx(q.ex)} = ${U.nf(q.v, 0, 3)}` : `= ${U.nf(q.v, 0, 3)}`;
          }
        },
        after: () => document.getElementById('qIn').focus()
      });
    };
    draw();
  }

  /* ---------- Observaciones (igual que en General y Herramentería) ---------- */
  function screenObs(lineId) {
    const inv = needActive(); if (!inv) return;
    const l = inv.lines.find((x) => x.id === lineId);
    if (!l) { App.go('#/cajas/lista'); return; }
    const b = boxById(inv, l.box);
    const chips = ['Etiqueta dañada', 'Mojado', 'Etiqueta ilegible', 'En otra caja', 'Mezclado con otro código', 'Obsoleto'];
    const draw = () => {
      const list = obsOf(inv, l.id);
      const v = l.found, d = v == null ? null : U.round(v - l.sys, 3);
      App.render(`
        <div class="sumhead">
          <button class="closebtn" data-act="close">${U.I.check}Cerrar observaciones</button>
          <div>
            <div class="hdr__kicker" style="text-transform:none">Inventario - Cajas · ${U.esc(b ? b.name : '')}</div>
            <div class="row" style="gap:6px;margin-top:2px"><span class="code code--dark" style="font-size:15px">${U.esc(l.code)}</span><span class="tag tag--m2">${typeOf(l.code)}</span></div>
            <div style="font-size:16px;font-weight:600">${U.esc(l.name)}</div>
            ${l.client ? `<div class="xs" style="color:var(--amber);font-weight:600">${U.esc(l.client)}</div>` : ''}
            <div class="hdr__sub" style="margin-top:2px">Sistema: <b style="color:#fff">${U.nf(l.sys, 0, 3)}</b></div>
          </div></div>
        <div class="totals">
          <div><div class="lbl">Total encontrado</div><div class="big">${v == null ? '—' : U.nf(v, 0, 3)}</div><div class="sub">${U.obsForm.split(v, U.obsForm.total(l.sums)) || 'unidades'}</div></div>
          <div style="text-align:right"><div class="lbl">Diferencia</div><div class="big ${d == null ? '' : d === 0 ? 'dif-zero' : d < 0 ? 'dif-neg' : 'dif-pos'}">${d == null ? '—' : U.signed(d)}</div><div class="sub">vs. sistema ${U.nf(l.sys, 0, 3)}</div></div>
        </div>
        <div class="toolbar">
          <label class="field">Observación<input class="input" id="oT" placeholder="Ej. Etiqueta dañada" autocomplete="off" data-enter="add"></label>
          <div class="chips">${chips.map((c) => `<button class="pill" data-act="chip" data-v="${U.esc(c)}">${U.esc(c)}</button>`).join('')}</div>
          ${U.obsForm.html(false, '')}
        </div>
        <div class="section-title"><span class="label-up">Historial de observaciones</span><span class="label-up">${list.length}</span></div>
        <div class="list" style="margin:0 16px 20px;border:1px solid var(--line);border-radius:12px;overflow:hidden">
          ${list.length ? list.map((o, i) => `<div class="entry"><span class="small muted" style="width:22px">${i + 1}.</span>
            <div class="grow"><div>${U.esc(o.text)}</div><div class="xs muted">${U.fmtDateTime(o.at)}${U.obsForm.cuenta(o)}</div></div>
            <span class="mono" style="text-align:right">${o.q == null ? '—' : U.nf(o.q, 0, 3)}</span>${U.obsForm.toggle(o, i)}
            <button class="iconbtn iconbtn--danger" data-act="del" data-i="${i}" aria-label="Borrar esta observación">${U.I.trash}</button></div>`).reverse().join('') : '<div class="empty">Sin observaciones para este artículo.</div>'}
        </div>`,
      {
        acts: {
          close: () => App.back('#/cajas/caja/' + enc(l.box)),
          chip: (el) => { document.getElementById('oT').value = el.dataset.v; document.getElementById('oQ').focus(); },
          add: () => {
            const r = U.obsForm.read(false);
            if (!r) return;
            inv.obs = inv.obs || {};
            (inv.obs[l.id] = inv.obs[l.id] || []).push(r.o);
            if (r.suma) setObsSuma(inv, l, r.o, true);
            save(); draw();
          },
          exkey: U.obsForm.exkey,
          tog: (el) => {
            const o = inv.obs[l.id][+el.dataset.i];
            if (!o.id) o.id = U.uid(); // observaciones cargadas antes de la versión 2.9
            if (!setObsSuma(inv, l, o, !o.suma)) return;
            save(); U.obsForm.keep(draw);
          },
          del: (el) => {
            const list2 = inv.obs[l.id], o = list2[+el.dataset.i];
            if (o.suma && !setObsSuma(inv, l, o, false)) return;
            list2.splice(+el.dataset.i, 1);
            if (!list2.length) delete inv.obs[l.id];
            save(); U.obsForm.keep(draw);
          }
        },
        ins: { oprev: () => U.obsForm.update(l.found, false) },
        chs: { osum: () => U.obsForm.update(l.found, false) }
      });
    };
    draw();
  }

  /* ---------- Agregar artículo no listado ---------- */
  function screenAgregar(boxId) {
    const inv = needActive(); if (!inv) return;
    const b = boxById(inv, boxId);
    if (!b) { App.go('#/cajas/lista'); return; }
    const backH = '#/cajas/caja/' + enc(boxId);
    const same = (x, y) => U.norm(x) === U.norm(y);
    // Clientes con los que ese código ya figura en este inventario
    const clientsOf = (code) => [...new Set(inv.lines.filter((l) => same(l.code, code)).map((l) => l.client).filter(Boolean))];
    const openIfExists = (code) => {
      const ex = boxLines(inv, boxId).find((l) => same(l.code, code));
      if (!ex) return false;
      U.toast('Ese código ya está en esta caja'); App.go('#/cajas/suma/' + enc(ex.id));
      return true;
    };
    const createLine = (code, name, client) => {
      const line = { id: U.uid(), code, name, client: client || '', box: boxId, sys: 0, found: null, added: true };
      inv.lines.push(line); save();
      ui.addQ = ''; ui.addNew = null;
      U.toast('Artículo agregado: cargá la cantidad');
      App.go('#/cajas/suma/' + enc(line.id));
    };
    const pick = async (code) => {
      const x = BD.lookup(code);
      if (openIfExists(x.code)) return;
      const cl = clientsOf(x.code);
      let client = cl[0] || '';
      // Los ESI no llevan cliente. En los demás se pregunta solo si no se sabe cuál es.
      if (cl.length !== 1 && typeOf(x.code) !== 'ESI') {
        client = await U.prompt('Cliente de ' + x.code, 'Cliente (opcional)', client, 'Agregar');
        if (client == null) return;
      }
      createLine(x.code, x.name, client);
    };
    const resHtml = () => {
      if (ui.addQ.trim().length < 2) return '<div class="empty">Escribí al menos 2 letras o números.</div>';
      const seen = new Set();
      const uniq = S.bd.rows.filter((x) => U.matches(ui.addQ, x.code, x.name)).filter((x) => (seen.has(x.code) ? false : seen.add(x.code)));
      const sorted = U.sortBy(uniq, 0).slice(0, 40);
      if (!sorted.length) return '<div class="empty">No está en la Base de Datos. Podés crearlo abajo.</div>';
      return sorted.map((x) => `<button class="rowlink" data-act="pick" data-code="${U.esc(x.code)}" style="min-height:52px"><div class="grow"><div class="xs"><span class="code">${U.esc(x.code)}</span> · ${U.esc(x.um)}</div><div class="small">${U.esc(x.name)}</div></div>${U.I.plus}</button>`).join('') +
        (uniq.length > 40 ? `<div class="empty">… ${uniq.length - 40} más. Afiná la búsqueda.</div>` : '');
    };
    const nw = ui.addNew;
    App.render(`
      <div class="top">${App.hdr({ back: backH, restore: true, kicker: 'Agregar artículo no listado', title: U.esc(b.name) })}
      <div class="toolbar">
        <label class="search">${U.I.search}<input data-in="q" placeholder="Buscar en la Base de Datos" value="${U.esc(ui.addQ)}" aria-label="Buscar en la Base de Datos"></label>
        <div class="xs muted">Se agrega a esta caja con Sistema = 0. Después cargás la cantidad.</div>
      </div></div>
      <div class="list" id="lst">${resHtml()}</div>
      <div class="pad stack-s" style="border-top:1px solid var(--line-2)">
        <div class="bold small">¿No está en la Base de Datos?</div>
        ${nw ? `
          <label class="field">Código<input class="input mono" data-in="nc" value="${U.esc(nw.code)}" autocapitalize="characters" autocomplete="off"></label>
          <label class="field">Nombre<input class="input" data-in="nn" value="${U.esc(nw.name)}"></label>
          <label class="field">Cliente (opcional)<input class="input" data-in="nk" value="${U.esc(nw.client)}"></label>
          <div class="chips">${BD.UMS.map((x) => `<button class="chip ${nw.um === x ? 'on' : ''}" data-act="num" data-v="${x}">${x}</button>`).join('')}</div>
          <button class="btn btn--dark" data-act="create">Crear y agregar</button>
          <div class="xs muted">Queda guardado también en la Base de Datos (sin el cliente).</div>`
        : '<button class="btn btn--dashed" data-act="newf">Crear artículo nuevo (Código · Nombre · UM)</button>'}
      </div>`,
    {
      acts: {
        pick: (el) => pick(el.dataset.code),
        newf: () => { ui.addNew = { code: '', name: '', client: '', um: 'UND' }; App.refresh(); },
        num: (el) => { nw.um = el.dataset.v; App.refresh(); },
        create: () => {
          let code = U.code(nw.code).toUpperCase();
          const name = nw.name.trim();
          if (!code || !name) { U.toast('Completá código y nombre'); return; }
          // Si ya estaba en la Base, se usa el artículo de la Base
          let x = S.bd.rows.find((y) => same(y.code, code));
          if (!x) { x = { id: U.uid(), code, name, um: nw.um }; S.bd.rows.push(x); DB.save('bd'); BD.invalidate(); }
          code = x.code;
          if (openIfExists(code)) { ui.addNew = null; return; }
          const cl = clientsOf(code);
          createLine(code, x.name, nw.client.trim() || (cl.length === 1 ? cl[0] : ''));
        }
      },
      ins: {
        q: (el) => { ui.addQ = el.value; document.getElementById('lst').innerHTML = resHtml(); },
        nc: (el) => { nw.code = el.value; }, nn: (el) => { nw.name = el.value; }, nk: (el) => { nw.client = el.value; }
      }
    });
  }

  function screenMove(lineId) {
    const inv = needActive(); if (!inv) return;
    const l = inv.lines.find((x) => x.id === lineId);
    if (!l || !l.found) { App.go('#/cajas/lista'); return; }
    const from = boxById(inv, l.box);
    const others = sortBoxes(visBoxes(inv).filter((b) => b.id !== l.box));
    if (!others.some((b) => b.id === ui.moveDest)) ui.moveDest = others[0] ? others[0].id : '';
    if (!others.length) ui.moveMode = 'new';
    const nextName = () => { let n = inv.boxes.length + 1; while (inv.boxes.some((b) => U.norm(b.name) === U.norm('CAJA ' + n))) n++; return 'CAJA ' + n; };
    if (!ui.moveNew) ui.moveNew = nextName();
    if (ui.moveLine !== l.id) { ui.moveLine = l.id; ui.moveQty = String(l.found).replace('.', ','); ui.moveMode = 'exist'; ui.moveNew = nextName(); }
    App.render(`
      <div class="top">${App.hdr({ back: '#/cajas/caja/' + enc(l.box), restore: true, kicker: 'Mover desde ' + U.esc(from.name), title: U.esc(l.code) })}</div>
      <div class="pad stack">
        <div class="card"><div class="bold">${U.esc(l.name)}</div>${l.client ? `<div class="xs teal bold">${U.esc(l.client)}</div>` : ''}<div class="small muted" style="margin-top:4px">Sistema ${U.nf(l.sys)} · Encontrado ${U.nf(l.found)}</div></div>
        <label class="field">Cantidad a mover (máx. ${U.nf(l.found)})<input class="input input--big" id="mq" inputmode="decimal" data-in="mq" value="${U.esc(ui.moveQty)}"></label>
        <div class="seg"><button class="${ui.moveMode === 'exist' ? 'on' : ''}" data-act="mode" data-v="exist" ${others.length ? '' : 'disabled'}>Caja existente</button><button class="${ui.moveMode === 'new' ? 'on' : ''}" data-act="mode" data-v="new">Caja nueva</button></div>
        ${ui.moveMode === 'exist' ? `<label class="field">Caja destino<select class="input" data-ch="dest">${others.map((b) => `<option value="${U.esc(b.id)}" ${b.id === ui.moveDest ? 'selected' : ''}>${U.esc(b.name)}</option>`).join('')}</select></label>`
          : `<label class="field">Nombre de la caja nueva<input class="input" data-in="nn" value="${U.esc(ui.moveNew)}"></label>`}
        <div class="notice notice--info">Si hay sobrante, viaja con las unidades movidas. El faltante queda en la caja de origen.</div>
        <button class="btn btn--dark btn--block" data-act="go">${U.I.move}Confirmar movimiento</button>
      </div>`,
    {
      acts: {
        mode: (el) => { ui.moveMode = el.dataset.v; App.refresh(); },
        go: () => {
          if (U.preguntaPunto(document.getElementById('mq'), () => App.acts.go())) return;
          const q = U.parseNum(document.getElementById('mq').value);
          if (!Number.isFinite(q) || q <= 0 || q > l.found) { U.toast(`La cantidad debe estar entre 0 y ${U.nf(l.found)}`); return; }
          let destId, newBox = false;
          if (ui.moveMode === 'new') {
            const nm = (ui.moveNew || '').trim();
            if (!nm) { U.toast('Poné un nombre a la caja nueva'); return; }
            if (inv.boxes.some((b) => U.norm(b.name) === U.norm(nm))) { U.toast('Ya existe una caja con ese nombre'); return; }
            destId = 'N-' + U.uid();
            inv.boxes.push({ id: destId, orig: '', name: nm });
            newBox = true;
          } else destId = ui.moveDest;
          ensureSums(l); // antes de restar, para que el historial quede igual al encontrado
          const surplus = Math.max(l.found - l.sys, 0);
          const sysMoved = U.round(Math.max(q - surplus, 0), 3);
          l.found = U.round(l.found - q, 3); l.sys = U.round(l.sys - sysMoved, 3);
          const mid = U.uid(), at = Date.now();
          l.sums.push({ v: -q, at, mid, note: 'Movido a ' + boxById(inv, destId).name });
          const nl = { id: U.uid(), code: l.code, name: l.name, client: l.client, box: destId, sys: sysMoved, found: q, movedIn: true, added: l.added,
            sums: [{ v: q, at, mid, note: 'Movido desde ' + from.name }] };
          inv.lines.push(nl);
          inv.moves.push({ id: mid, at, from: l.id, to: nl.id, qty: q, sysMoved, newBox, destId, code: l.code, name: l.name });
          if (isGone(inv, l)) moveObs(inv, l.id, nl.id); // se fue todo: las observaciones van con las unidades
          ui.moveNew = ''; ui.moveLine = null;
          save(); U.toast(`Movido a ${boxById(inv, destId).name}`);
          App.back('#/cajas/caja/' + enc(l.box));
        }
      },
      ins: { nn: (el) => { ui.moveNew = el.value; }, mq: (el) => { ui.moveQty = el.value; } },
      chs: { dest: (el) => { ui.moveDest = el.value; } }
    });
  }

  // Lo que se cargó en la caja de destino después de mover (a mano o con una observación que suma)
  const despuesDeMover = (inv, m) => { const to = inv.lines.find((x) => x.id === m.to); return ((to && to.sums) || []).filter((e) => e.mid !== m.id); };

  function undoLast(inv) {
    const m = inv.moves[inv.moves.length - 1];
    if (!m) return;
    const from = inv.lines.find((x) => x.id === m.from);
    if (from) {
      from.found = U.round((from.found || 0) + m.qty, 3); from.sys = U.round(from.sys + m.sysMoved, 3);
      if (from.sums) from.sums = from.sums.filter((e) => e.mid !== m.id);
    }
    const to = inv.lines.find((x) => x.id === m.to);
    const extra = despuesDeMover(inv, m);
    if (to && extra.length) {
      // Se contó algo más en la caja de destino: eso queda ahí, como artículo agregado (sistema 0)
      to.sums = extra; to.found = sumOf(to); to.sys = U.round(to.sys - m.sysMoved, 3);
      to.added = true; delete to.movedIn;
      // Las observaciones hechas en el destino se quedan; las que viajaron con el movimiento vuelven
      const suyas = (o) => o.at >= m.at || extra.some((e) => e.oid && e.oid === o.id);
      const todas = obsOf(inv, to.id), vuelven = todas.filter((o) => !suyas(o)), quedan = todas.filter(suyas);
      if (vuelven.length) {
        inv.obs[m.from] = obsOf(inv, m.from).concat(vuelven).sort((a, b) => a.at - b.at);
        if (quedan.length) inv.obs[to.id] = quedan; else delete inv.obs[to.id];
      }
    } else {
      moveObs(inv, m.to, m.from); // no perder las observaciones de la línea que se borra
      inv.lines = inv.lines.filter((x) => x.id !== m.to);
    }
    if (m.newBox && !inv.lines.some((x) => x.box === m.destId)) inv.boxes = inv.boxes.filter((b) => b.id !== m.destId);
    inv.moves.pop();
    save();
  }

  function screenResumen() {
    const inv = needActive(); if (!inv) return;
    const f = ui.f;
    const clients = [...new Set(inv.lines.map((l) => l.client).filter(Boolean))].sort(U.natCmp);
    const boxes = sortBoxes(visBoxes(inv));
    const rows = visLines(inv).filter((l) => (!f.cliente || l.client === f.cliente) && (!f.caja || l.box === f.caja) && (!f.tipo || typeOf(l.code) === f.tipo) &&
      (!f.estado || (f.estado === 'pend' ? l.found == null : f.estado === 'cont' ? l.found != null : (l.found != null && U.round(l.found - l.sys, 3) !== 0))));
    const sys = rows.reduce((a, l) => a + l.sys, 0);
    const counted = rows.filter((l) => l.found != null);
    const found = rows.reduce((a, l) => a + finalQty(l), 0);
    const dif = counted.reduce((a, l) => a + (l.found - l.sys), 0);
    const sel = (key, opts, label) => `<select class="input" data-ch="f" data-k="${key}" style="height:44px">${[['', label]].concat(opts).map(([v, t]) => `<option value="${U.esc(v)}" ${f[key] === v ? 'selected' : ''}>${U.esc(t)}</option>`).join('')}</select>`;
    const lastMoves = inv.moves.slice(-8).reverse();
    App.render(`
      <div class="top">${App.hdr({ back: '#/cajas', kicker: U.esc(inv.name), title: 'Resumen' })}</div>
      <div class="pad stack-s">
        <div class="kpis">
          <div class="kpi"><b>${U.nf(counted.length)}</b><span>de ${U.nf(rows.length)} contadas</span></div>
          <div class="kpi"><b>${U.nf(found)}</b><span>unidades (sist. ${U.nf(sys)})</span></div>
          <div class="kpi"><b class="${U.difCls(U.round(dif, 3))}">${U.signed(U.round(dif, 3))}</b><span>diferencia</span></div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">
          ${sel('cliente', clients.map((c) => [c, c]), 'Todos los clientes')}
          ${sel('caja', boxes.map((b) => [b.id, b.name]), 'Todas las cajas')}
          ${sel('tipo', [['ECI', 'ECI'], ['ESI', 'ESI'], ['Otros', 'Otros']], 'Todos los tipos')}
          ${sel('estado', [['pend', 'Pendientes'], ['cont', 'Contadas'], ['dif', 'Con diferencia']], 'Todos los estados')}
        </div>
        <div class="list" style="border:1px solid var(--line);border-radius:12px;overflow:hidden">
          ${rows.slice(0, 300).map((l) => { const b = boxById(inv, l.box); return `<a class="item" href="#/cajas/caja/${enc(l.box)}" style="color:var(--ink)">
            <div class="dot ${l.found != null ? 'dot--on' : ''}"></div>
            <div class="grow"><div class="row-wrap"><span class="item__code">${U.esc(l.code)}</span><span class="tag tag--ubic">${U.esc(b ? b.name : '')}</span></div><div class="item__name">${U.esc(l.name)}</div>${l.client ? `<div class="xs teal bold">${U.esc(l.client)}</div>` : ''}</div>
            <div style="text-align:right" class="small"><div class="mono">${l.found == null ? '—' : U.nf(l.found)}</div><div class="xs">${diffHtml(l)}</div></div></a>`; }).join('') || '<div class="empty">Sin resultados.</div>'}
          ${rows.length > 300 ? `<div class="empty">Se muestran 300 de ${U.nf(rows.length)}. Usá los filtros.</div>` : ''}
        </div>
        <div class="row" style="justify-content:space-between;margin-top:8px"><span class="label-up">Movimientos (${inv.moves.length})</span>${inv.moves.length ? `<button class="btn btn--s" data-act="undo">${U.I.undo}Deshacer último</button>` : ''}</div>
        ${lastMoves.length ? `<div class="card" style="padding:4px 12px"><table class="mini">${lastMoves.map((m) => {
          const to = inv.lines.find((x) => x.id === m.to), fr = inv.lines.find((x) => x.id === m.from);
          return `<tr><td><span class="code">${U.esc(m.code)}</span><br><span class="xs muted">${U.esc((fr && boxById(inv, fr.box) || {}).name || '')} → ${U.esc((to && boxById(inv, to.box) || {}).name || '')} · ${U.fmtDateTime(m.at)}</span></td><td class="num">${U.nf(m.qty)}</td></tr>`;
        }).join('')}</table></div>` : '<div class="small muted">Sin movimientos.</div>'}
      </div>`,
    {
      acts: {
        undo: async () => {
          const m = inv.moves[inv.moves.length - 1];
          const from = inv.lines.find((x) => x.id === m.from), to = inv.lines.find((x) => x.id === m.to);
          const nom = (l) => { const b = l && boxById(inv, l.box); return U.esc(b ? boxLabel(b.name) : 'caja de origen'); };
          const mas = U.round(despuesDeMover(inv, m).reduce((a, e) => a + e.v, 0), 3);
          const hay = despuesDeMover(inv, m).length > 0;
          const txt = `<b>${U.nf(m.qty)} unidades</b> de ${U.esc(m.code)} vuelven a la ${nom(from)}.` + (hay && from ? `
            <div class="notice notice--warn" style="margin:10px 0">Después de mover, cargaste <b>${U.nf(mas)} más</b> en la ${nom(to)}. Eso <b>no se borra</b>: queda en la ${nom(to)}.</div>
            <table class="mini"><tr><td style="text-transform:capitalize">${nom(from)}</td><td class="num">${U.nf(from.found || 0)} → ${U.nf(U.round((from.found || 0) + m.qty, 3))}</td></tr>
            <tr><td style="text-transform:capitalize">${nom(to)}</td><td class="num">${U.nf(to.found)} → ${U.nf(mas)}</td></tr></table>` : '');
          if (!(await U.confirm('Deshacer último movimiento', txt, 'Deshacer'))) return;
          undoLast(inv); U.toast('Movimiento deshecho'); App.refresh();
        }
      },
      chs: { f: (el) => { f[el.dataset.k] = el.value; App.refresh(); } }
    });
  }

  window.CAJ = { progress, screenMenu, screenIO, screenBoxes, screenBox, screenSuma, screenObs, screenAgregar, screenMove, screenResumen, _analyze: analyze };
})();
