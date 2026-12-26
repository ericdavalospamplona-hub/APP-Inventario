/* Inventario General y Herramentería (mismo motor) */
(function () {
  'use strict';
  const GROUPED = new Set(['DIPR001']); // se muestra sumado, sin ubicaciones
  const MODS = {
    gen: { key: 'inv:gen', label: 'Inventario General', short: 'General', home: '#/gen/sectores' },
    her: { key: 'inv:her', label: 'Inventario Herramentería', short: 'Herramentería', home: '#/her/estantes' }
  };
  const mkUi = () => ({ q: '', sort: 0, pend: false, rep: false, lastList: null, bobLen: '1000', anchoMode: 'ml', width: '110', widthOther: '', resTab: null, secQ: '', ubQ: '', ubPend: false, addQ: '', addUbic: '', addNew: null, post: null, obsText: '', obsQty: '' });
  const ui = { gen: mkUi(), her: mkUi() };

  const store = (mod) => S[MODS[mod].key];
  const active = (mod) => store(mod).active;
  const save = (mod) => DB.save(MODS[mod].key);
  const sectorName = (alm) => S.sectores[alm] || alm;
  const isGrouped = (mod, alm) => mod === 'gen' && GROUPED.has(alm);
  const enc = encodeURIComponent;
  const plain = (v) => String(U.round(v, 2)).replace('.', ',');

  /* ---------- Cálculos ---------- */
  function kindFor(line) {
    const b = BD.lookup(line.code);
    // v2.5: los artículos en M2 se cargan con M2 directo, en la suma común (sin anchos ni bobinas)
    return 'simple';
  }
  const wLabel = (w) => (w ? String(w) : 'Sin ancho');
  const mlOf = (e) => (e.m2 != null ? (e.w ? e.m2 / (e.w / 1000) : 0) : e.ml);
  const entryM2Anchos = (e) => (e.m2 != null ? e.m2 : e.w / 1000 * e.ml);
  const entryMetrosBob = (e) => (e.b || 0) * (e.len || 1000) + (e.ml || 0);
  function valueOfCount(c) {
    if (!c || !c.entries || !c.entries.length) return null;
    let t = 0;
    for (const e of c.entries) {
      if (c.kind === 'anchos') t += entryM2Anchos(e);
      else if (c.kind === 'bobinas') t += entryMetrosBob(e) * e.w / 1000;
      else t += e.v;
    }
    return U.round(t, 4);
  }
  const countOf = (inv, line) => valueOfCount(inv.counts[line.id]);
  // Parte de lo encontrado que viene de observaciones que suman
  const obsQty = (inv, line) => U.obsForm.total((inv.counts[line.id] || {}).entries);
  function progress(inv) {
    let done = 0;
    for (const l of inv.lines) if (countOf(inv, l) != null) done++;
    return { done, total: inv.lines.length };
  }
  function stats(inv, lines) {
    let done = 0, dif = 0;
    for (const l of lines) { const v = countOf(inv, l); if (v != null) { done++; if (U.round(v - l.sys, 3) !== 0) dif++; } }
    return { done, total: lines.length, dif };
  }

  /* Ubicación / estante / sector marcado como "Terminado" (aunque queden pendientes) */
  const isUbDone = (inv, alm, ub) => !!(inv.done && (inv.done[alm + '|' + ub] || inv.done[alm + '|*']));
  const isAlmDone = (inv, a) => !!(inv.done && (inv.done[a.alm + '|*'] || [...a.ubics.keys()].every((ub) => inv.done[a.alm + '|' + ub])));
  const doneTag = '<span class="tag tag--sum">✓ Terminado</span>';

  /* Índice: almacenes → líneas y ubicaciones; códigos repetidos dentro de un sector */
  function index(mod, inv) {
    const alms = new Map();
    for (const l of inv.lines) {
      if (!alms.has(l.alm)) alms.set(l.alm, { alm: l.alm, lines: [], ubics: new Map() });
      const a = alms.get(l.alm);
      a.lines.push(l);
      const uk = l.ubic || '';
      if (!a.ubics.has(uk)) a.ubics.set(uk, []);
      a.ubics.get(uk).push(l);
    }
    const dup = new Map(); // lineId → [otras ubicaciones]
    for (const a of alms.values()) {
      if (isGrouped(mod, a.alm)) continue;
      const byCode = new Map();
      for (const l of a.lines) { if (!byCode.has(l.code)) byCode.set(l.code, []); byCode.get(l.code).push(l); }
      for (const ls of byCode.values()) if (ls.length > 1) for (const l of ls) dup.set(l.id, ls.filter((o) => o !== l).map((o) => o.ubic || '—'));
    }
    return { alms, dup };
  }

  /* ---------- Importar ---------- */
  function parseInventory(mod, rows, modo) {
    const h = rows.findIndex((r) => r && U.norm(r[0]).startsWith('CODIGO'));
    if (h < 0 || h > 10) return { fatal: 'No encontré el encabezado. La primera columna debe llamarse “Código”.' };
    const hdr = (rows[h] || []).map(U.norm);
    const exp = ['CODIGO', 'NOMBRE', 'ALMACEN', 'UBICACION', 'DISPONIBLE'];
    const bad = exp.filter((x, i) => !(hdr[i] || '').startsWith(x));
    if (bad.length) return { fatal: `Las columnas A–E deben ser: Código · Nombre del producto · Almacén · Ubicación · Disponible. Se leyó: ${(rows[h] || []).slice(0, 5).map((v) => '“' + U.esc(v == null ? '' : v) + '”').join(', ')}` };
    const lines = [], errors = [], dudas = [], ids = new Set(), grouped = new Map();
    let desv = 0;
    for (let i = h + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      if (r.slice(0, 5).every(U.isBlank)) continue;
      const code = U.code(r[0]);
      const name = U.isBlank(r[1]) ? '' : String(r[1]).trim();
      const alm = U.code(r[2]).toUpperCase();
      const ubic = U.code(r[3]);
      const sys = U.cellNum(r[4], modo);
      if (!code) { errors.push(`Fila ${i + 1}: falta el código.`); continue; }
      if (!alm) { errors.push(`Fila ${i + 1} (${code}): falta el almacén.`); continue; }
      if (!Number.isFinite(sys)) { errors.push(`Fila ${i + 1} (${code}): disponible inválido “${r[4] == null ? '' : r[4]}”.`); continue; }
      if (mod === 'gen' && U.norm(code).startsWith('DESV')) { desv++; continue; }
      if (typeof r[4] === 'string' && U.dudoso(r[4])) dudas.push({ code, t: r[4].trim() });
      if (isGrouped(mod, alm)) {
        const k = alm + '|' + code;
        if (!grouped.has(k)) {
          const l = { id: `${alm}||${code}`, code, name, alm, ubic: '', sys: 0, nUbic: 0, _u: new Set() };
          grouped.set(k, l); lines.push(l);
        }
        const g = grouped.get(k);
        g.sys = U.round(g.sys + sys, 4); g._u.add(ubic); g.nUbic = g._u.size;
        continue;
      }
      let id = `${alm}|${ubic}|${code}`, n = 2;
      while (ids.has(id)) id = `${alm}|${ubic}|${code}#${n++}`;
      ids.add(id);
      lines.push({ id, code, name, alm, ubic, sys });
    }
    lines.forEach((l) => { delete l._u; });
    const almacenes = [...new Set(lines.map((l) => l.alm))];
    const warnings = [];
    if (mod === 'gen' && almacenes.length === 1 && almacenes[0] === 'DCEN') warnings.push('El archivo tiene solo el almacén DCEN: parece el Excel de Herramentería.');
    if (mod === 'her' && almacenes.length > 1) warnings.push(`El archivo tiene ${almacenes.length} almacenes (${almacenes.slice(0, 6).join(', ')}${almacenes.length > 6 ? '…' : ''}): parece el Excel del Inventario General.`);
    return { lines, errors, warnings, almacenes, desv, dudas };
  }

  async function importFile(mod) {
    const f = await U.pickFile();
    if (!f) return;
    let wb;
    try { wb = await U.readXlsx(f); } catch (e) { U.toast('No se pudo leer el archivo'); return; }
    let sheet = wb.SheetNames[0];
    const pref = mod === 'her' ? 'HERRAMENT' : 'INVENTARIO';
    const match = wb.SheetNames.find((n) => U.norm(n).indexOf(pref) >= 0);
    if (match) sheet = match;
    if (wb.SheetNames.length > 1) {
      sheet = await new Promise((res) => {
        let chosen = null;
        U.modal(`<h3>¿Qué hoja leo?</h3><div class="small muted">El archivo tiene ${wb.SheetNames.length} hojas.</div>
          <div class="stack-s">${wb.SheetNames.map((n) => `<button class="btn ${n === sheet ? 'btn--dark' : ''}" data-m="s" data-n="${U.esc(n)}">${U.esc(n)}</button>`).join('')}</div>
          <button class="btn" data-m="cancel">Cancelar</button>`, (a, m, b) => { if (a === 's') { chosen = b.getAttribute('data-n'); res(chosen); } });
        const m = document.getElementById('modal');
        const obs = new MutationObserver(() => { if (m.hidden) { obs.disconnect(); if (!chosen) res(null); } });
        obs.observe(m, { attributes: true, attributeFilter: ['hidden'] });
      });
      if (!sheet) return;
    }
    let p = parseInventory(mod, U.rows(wb.Sheets[sheet]));
    if (p.fatal) { U.modal(`<h3>Formato no reconocido</h3><div class="notice notice--bad">${p.fatal}</div><button class="btn btn--dark" data-m="cancel">Entendido</button>`); return; }
    if (p.dudas.length) {
      const modo = await U.preguntaPuntoExcel(p.dudas);
      if (!modo) return;
      p = parseInventory(mod, U.rows(wb.Sheets[sheet]), modo);
    }
    const ubics = new Set(p.lines.map((l) => l.alm + '|' + l.ubic)).size;
    const falt = new Set(p.lines.filter((l) => !BD.lookup(l.code)).map((l) => l.code)).size;
    U.modal(`
      <h3>Importar ${MODS[mod].short}</h3>
      <div class="small muted">${U.esc(f.name)} · hoja “${U.esc(sheet)}”</div>
      <table class="mini">
        <tr><td>Líneas a inventariar</td><td class="num"><b>${U.nf(p.lines.length)}</b></td></tr>
        <tr><td>${mod === 'gen' ? 'Sectores (almacenes)' : 'Almacenes'}</td><td class="num">${p.almacenes.length}</td></tr>
        <tr><td>${mod === 'gen' ? 'Ubicaciones' : 'Estantes'}</td><td class="num">${ubics}</td></tr>
        ${mod === 'gen' ? `<tr><td>Códigos DESV excluidos</td><td class="num">${p.desv}</td></tr>` : ''}
        <tr><td>Códigos que no están en la Base</td><td class="num">${falt}</td></tr>
        <tr><td>Filas con error (se omiten)</td><td class="num">${p.errors.length}</td></tr>
      </table>
      ${p.warnings.map((w) => `<div class="notice notice--warn">${U.esc(w)}</div>`).join('')}
      ${p.errors.length ? `<details class="small"><summary>Ver filas con error</summary><ul>${p.errors.slice(0, 60).map((e) => `<li>${U.esc(e)}</li>`).join('')}</ul></details>` : ''}
      <div class="row"><button class="btn grow" data-m="cancel">Cancelar</button><button class="btn btn--teal grow" data-m="go" ${p.lines.length ? '' : 'disabled'}>Cargar inventario</button></div>`,
    (a) => {
      if (a !== 'go') return;
      const inv = { id: U.uid(), mod, name: `${MODS[mod].short} – ${U.monthName()}`, createdAt: Date.now(), fileName: f.name, lines: p.lines, counts: {}, obs: {}, closedAt: null };
      store(mod).active = inv;
      save(mod);
      const unknown = mod === 'gen' ? p.almacenes.filter((x) => !S.sectores[x]) : [];
      ui[mod].post = { falt, unknown };
      U.toast('Inventario cargado');
      App.refresh();
    });
  }

  /* ---------- Exportar ---------- */
  function obsText(inv, line, um) {
    const o = inv.obs[line.id];
    if (!o || !o.length) return '';
    return o.map((x) => {
      if (x.q == null) return x.text;
      const s = x.suma ? ', sumado' : '';
      if (x.kg != null) return `${x.text} (${U.nf(x.q, 0, 3)} TON = ${U.nf(x.kg, 0, 3)} kg${s})`;
      return `${x.text} (${U.nf(x.q, 0, 3)}${um ? ' ' + um : ''}${s})`;
    }).join('; ');
  }
  const bobEq = (ml) => plain(ml / 1000);
  /* Grupos por ancho de una línea en M2: [{w, ml, m2, n}] */
  function widthGroups(c, bd) {
    if (!c || !c.entries || !c.entries.length) return [];
    if (c.kind === 'anchos') {
      const byW = new Map();
      for (const e of c.entries) { const g = byW.get(e.w) || { w: e.w, ml: 0, m2: 0, n: 0 }; g.m2 += entryM2Anchos(e); g.ml += mlOf(e); g.n++; byW.set(e.w, g); }
      return [...byW.values()].sort((a, b) => a.w - b.w);
    }
    if (c.kind === 'bobinas') {
      const w = c.entries[0].w;
      const ml = c.entries.reduce((a, e) => a + entryMetrosBob(e), 0);
      return [{ w, ml, m2: ml * w / 1000, n: c.entries.length }];
    }
    const tot = valueOfCount(c);
    if (bd && bd.ancho) return [{ w: bd.ancho, ml: tot / (bd.ancho / 1000), m2: tot, n: c.entries.length }];
    return [{ w: 0, ml: 0, m2: tot, n: c.entries.length }];
  }
  function m2Detail(c, bd) {
    if (!c || !c.entries || !c.entries.length) return { det: '', agr: '' };
    let det;
    if (c.kind === 'anchos') det = c.entries.map((e) => (e.m2 != null ? `(${wLabel(e.w)}: ${plain(e.m2)} m2)` : `(${e.w}x${plain(e.ml)})`)).join('+');
    else if (c.kind === 'bobinas') det = c.entries.map((e) => { const p = []; if (e.b) p.push(`(${e.w}x${plain(e.len)})x${e.b}`); if (e.ml) p.push(`(${e.w}x${plain(e.ml)})`); return p.join('+'); }).join('+');
    else det = c.entries.map((e) => `(${plain(e.v)})`).join('+');
    const agr = widthGroups(c, bd).map((g) => (g.w ? `${g.w}: ${plain(g.m2)} m2 x ${plain(g.ml)} mts (${bobEq(g.ml)} bob)` : `Sin ancho: ${plain(g.m2)} m2`)).join('\n');
    return { det, agr };
  }

  /* alms: lista de almacenes a incluir (null = todos) */
  function exportInv(mod, inv, alms) {
    const isGen = mod === 'gen';
    const inc = (l) => !alms || alms.includes(l.alm);
    const head = ['Código', 'Nombre del producto', 'Almacén', 'Ubicación', 'Cantidad s/Sistema'].concat(isGen ? ['Sector'] : [], ['UM', 'Cantidad Encontrada', 'Diferencia', 'Observación', 'Agregado']);
    const aoa = [head];
    const m2 = [['Código', 'Nombre del producto', 'Sector', 'Ubicación', 'Tipo', 'Ancho mm', 'Cantidad s/Sistema M2', 'Cantidad Encontrada M2', 'Diferencia', 'Detalles', 'Agrupado']];
    const byW = [['Código', 'Nombre del producto', 'Sector', 'Ubicación', 'Ancho mm', 'Metros lineales', 'M2', 'Bobinas eq. (1.000 m)', 'N° cargas']];
    for (const l of inv.lines) {
      if (!inc(l)) continue;
      const bd = BD.lookup(l.code);
      const um = bd ? bd.um : '';
      const v = countOf(inv, l);
      const sec = isGen ? sectorName(l.alm) : 'Herramentería';
      aoa.push([l.code, l.name, l.alm, l.ubic, l.sys].concat(isGen ? [sec] : [], [um, v == null ? '' : v, v == null ? '' : U.round(v - l.sys, 4), obsText(inv, l, um), l.added ? 'Sí' : '']));
      if (um === 'M2') {
        const c = inv.counts[l.id];
        const d = m2Detail(c, bd);
        m2.push([l.code, l.name, sec, l.ubic, bd.m2tipo || '', bd.ancho || '', l.sys, v == null ? '' : v, v == null ? '' : U.round(v - l.sys, 4), d.det, d.agr]);
        for (const g of widthGroups(c, bd)) byW.push([l.code, l.name, sec, l.ubic, g.w || 'Sin ancho', g.w ? U.round(g.ml, 2) : '', U.round(g.m2, 2), g.w ? U.round(g.ml / 1000, 3) : '', g.n]);
      }
    }
    const textA = (ws, n) => { for (let i = 2; i <= n; i++) { const c = ws['A' + i]; if (c) { c.t = 's'; c.v = String(c.v); } } };
    const wb = XLSX.utils.book_new();
    const ws = U.sheet(aoa, isGen ? [12, 50, 10, 10, 18, 22, 7, 20, 12, 40, 9] : [12, 50, 10, 10, 18, 7, 20, 12, 40, 9]);
    textA(ws, aoa.length);
    XLSX.utils.book_append_sheet(wb, ws, isGen ? 'Inventario' : 'Herramenteria');
    if (m2.length > 1) {
      const ws2 = U.sheet(m2, [12, 42, 18, 10, 6, 9, 20, 22, 12, 50, 40]);
      textA(ws2, m2.length);
      XLSX.utils.book_append_sheet(wb, ws2, 'Detalle M2');
    }
    if (byW.length > 1) {
      const ws3 = U.sheet(byW, [12, 42, 18, 10, 10, 15, 12, 20, 10]);
      textA(ws3, byW.length);
      XLSX.utils.book_append_sheet(wb, ws3, 'Detalle por ancho');
    }
    const part = alms && isGen ? '_' + (alms.length === 1 ? sectorName(alms[0]).replace(/[^\wÁÉÍÓÚÑáéíóúñ]+/g, '') : alms.length + 'sectores') : '';
    U.saveWorkbook(wb, `Inventario_${MODS[mod].short.replace(/\s/g, '')}${part}_${U.stamp()}.xlsx`);
  }

  /* Exportar eligiendo sectores (General) */
  function exportPick(mod, inv) {
    if (mod !== 'gen') { exportInv(mod, inv, null); return; }
    const alms = [...new Set(inv.lines.map((l) => l.alm))].sort((a, b) => U.natCmp(sectorName(a), sectorName(b)));
    U.modal(`<h3>Exportar resultados</h3>
      <div class="small muted">Elegí los sectores a incluir.</div>
      <label class="row small bold"><input type="checkbox" id="exAll" checked style="width:20px;height:20px;accent-color:var(--teal)">Todos los sectores</label>
      <div class="stack-s" style="max-height:46vh;overflow:auto;padding-left:4px">${alms.map((a) => {
        const s = stats(inv, inv.lines.filter((l) => l.alm === a));
        return `<label class="row small"><input type="checkbox" class="exAlm" value="${U.esc(a)}" checked style="width:20px;height:20px;accent-color:var(--teal)"><span class="grow">${U.esc(sectorName(a))} <span class="mono xs muted">${U.esc(a)}</span></span><span class="xs muted">${s.done}/${s.total}</span></label>`;
      }).join('')}</div>
      <div class="row"><button class="btn grow" data-m="cancel">Cancelar</button><button class="btn btn--green grow" data-m="go">Exportar</button></div>`,
    (a, m) => {
      if (a !== 'go') return;
      const sel = [...m.querySelectorAll('.exAlm')].filter((x) => x.checked).map((x) => x.value);
      if (!sel.length) { U.toast('Elegí al menos un sector'); return true; }
      exportInv(mod, inv, sel.length === alms.length ? null : sel);
    });
    const m = document.getElementById('modal');
    m.querySelector('#exAll').addEventListener('change', (e) => m.querySelectorAll('.exAlm').forEach((x) => { x.checked = e.target.checked; }));
    m.querySelectorAll('.exAlm').forEach((x) => x.addEventListener('change', () => { m.querySelector('#exAll').checked = [...m.querySelectorAll('.exAlm')].every((y) => y.checked); }));
  }

  /* ---------- Pantallas: menú e importación ---------- */
  function activeCard(mod, inv) {
    const p = progress(inv);
    const pct = p.total ? Math.round(p.done / p.total * 100) : 0;
    const nAlm = new Set(inv.lines.map((l) => l.alm)).size;
    return `<div class="card">
      <div class="label-up">Inventario activo</div>
      <div style="font-size:18px;font-weight:600;margin-top:4px">${U.esc(inv.name)}</div>
      <div class="small muted">Importado ${U.fmtDate(inv.createdAt)} · ${mod === 'gen' ? nAlm + ' sectores · ' : ''}${U.nf(p.total)} líneas</div>
      <div class="bar" style="margin-top:12px"><div style="width:${pct}%"></div></div>
      <div class="row small" style="justify-content:space-between;margin-top:6px"><b>${U.nf(p.done)} / ${U.nf(p.total)} contados</b><span class="muted">${pct}%</span></div>
    </div>`;
  }

  function screenMenu(mod) {
    const inv = active(mod);
    const items = [
      { n: '1', name: 'Importar / Exportar', desc: 'Cargar Excel del ERP, exportar resultados, historial', h: `#/${mod}/io` },
      { n: '2', name: 'Cargar inventario', desc: mod === 'gen' ? 'Elegir sector → ubicación → cargar cantidades' : 'Elegir estante → cargar cantidades', h: inv ? MODS[mod].home : `#/${mod}/io` },
      { n: '3', name: 'Resumen', desc: mod === 'gen' ? 'Progreso por sector y ubicación, diferencias' : 'Progreso por estante, diferencias', h: inv ? `#/${mod}/resumen` : `#/${mod}/io` }
    ];
    App.render(`
      <div class="top">${App.hdr({ back: '#/', kicker: 'Módulo', title: MODS[mod].label })}</div>
      <div class="pad stack">
        ${inv ? activeCard(mod, inv) : '<div class="notice notice--info">No hay un inventario activo. Empezá por <b>Importar / Exportar</b>.</div>'}
        ${items.map((m) => `<a class="navcard" href="${m.h}"><div class="navcard__num">${m.n}</div><div class="grow"><div class="navcard__name" style="font-size:16px">${m.name}</div><div class="navcard__desc">${m.desc}</div></div>${U.I.chev}</a>`).join('')}
      </div>`);
  }

  function screenIO(mod) {
    const st = store(mod);
    const inv = st.active;
    const post = ui[mod].post;
    const hist = st.history || [];
    App.render(`
      <div class="top">${App.hdr({ back: `#/${mod}`, kicker: MODS[mod].label, title: 'Importar / Exportar' })}</div>
      <div class="pad stack">
        ${inv ? `
          ${post ? `<div class="card stack-s">
            <div class="label-up">Resultado de la importación</div>
            ${post.falt ? `<div class="notice notice--warn row"><div class="grow"><b>${post.falt} códigos</b> no están en la Base de Datos</div><a class="btn btn--dark btn--s" href="#/bd/faltantes">Ver faltantes</a></div>` : '<div class="notice notice--ok">Todos los códigos están en la Base de Datos.</div>'}
            ${post.unknown && post.unknown.length ? `<div class="notice notice--warn">Almacenes nuevos sin nombre de sector. Poneles un nombre:</div>
              ${post.unknown.map((a) => `<label class="field"><span class="mono">${U.esc(a)}</span><input class="input" data-alm="${U.esc(a)}" value="${U.esc(S.sectores[a] || '')}" placeholder="Nombre del sector"></label>`).join('')}
              <button class="btn btn--dark" data-act="names">Guardar nombres</button>` : ''}
          </div>` : ''}
          <div class="card stack-s">
            <div class="label-up teal" style="color:var(--teal)">● Activo</div>
            <div style="font-size:16px;font-weight:600">${U.esc(inv.name)}</div>
            <div class="xs muted">${U.fmtDate(inv.createdAt)} · ${U.esc(inv.fileName || '')} · ${U.nf(progress(inv).done)} / ${U.nf(inv.lines.length)} contados</div>
            <button class="btn btn--green" data-act="exp">${U.I.down}Exportar resultados</button>
            <div class="row"><button class="btn grow" data-act="close">Cerrar (pasa al historial)</button><button class="btn btn--outline-red" data-act="del" aria-label="Borrar inventario">${U.I.trash}</button></div>
            <div class="xs muted">Para importar un Excel nuevo, primero cerrá o borrá el inventario activo.</div>
          </div>` : `
          <button class="btn btn--amber btn--block" data-act="imp" style="min-height:56px">${U.I.up}Importar Excel del ERP</button>
          <div class="xs muted" style="margin-top:-6px">Columnas A–E: Código · Nombre del producto · Almacén · Ubicación · Disponible</div>`}
        <div class="label-up" style="margin-top:4px">Historial</div>
        ${hist.length ? hist.slice().reverse().map((h) => {
          const p = progress(h); const s = stats(h, h.lines);
          return `<div class="card row" style="padding:10px 6px 10px 14px">
            <div class="grow"><div class="bold">${U.esc(h.name)}</div><div class="xs muted">Cerrado ${U.fmtDate(h.closedAt)} · ${U.nf(p.total)} líneas · ${s.dif} con diferencia</div></div>
            <button class="iconbtn iconbtn--light" style="color:var(--teal)" data-act="hexp" data-id="${h.id}" aria-label="Exportar">${U.I.down}</button>
            <button class="iconbtn iconbtn--danger" data-act="hdel" data-id="${h.id}" aria-label="Borrar del historial">${U.I.trash}</button>
          </div>`;
        }).join('') : '<div class="small muted">Todavía no hay inventarios cerrados.</div>'}
      </div>`,
    {
      acts: {
        imp: () => importFile(mod),
        exp: () => exportPick(mod, inv),
        names: () => {
          document.querySelectorAll('[data-alm]').forEach((i) => { if (i.value.trim()) S.sectores[i.dataset.alm] = i.value.trim(); });
          DB.save('sectores'); ui[mod].post.unknown = []; U.toast('Nombres guardados'); App.refresh();
        },
        close: async () => {
          if (!(await U.confirm('Cerrar inventario', 'Pasa al historial (lo podés seguir exportando) y queda libre para importar uno nuevo.', 'Cerrar'))) return;
          inv.closedAt = Date.now(); st.history = (st.history || []).concat([inv]); st.active = null; ui[mod].post = null; save(mod); U.toast('Inventario cerrado'); App.refresh();
        },
        del: async () => {
          if (!(await U.confirm('Borrar inventario activo', 'Se pierden los conteos cargados. Esta acción no se puede deshacer.', 'Borrar', true))) return;
          st.active = null; ui[mod].post = null; save(mod); U.toast('Inventario borrado'); App.refresh();
        },
        hexp: (el) => { const h = hist.find((x) => x.id === el.dataset.id); if (h) exportPick(mod, h); },
        hdel: async (el) => {
          const h = hist.find((x) => x.id === el.dataset.id);
          if (!h || !(await U.confirm('Borrar del historial', U.esc(h.name), 'Borrar', true))) return;
          st.history = hist.filter((x) => x.id !== h.id); save(mod); App.refresh();
        }
      }
    });
  }

  function needActive(mod) {
    const inv = active(mod);
    if (!inv) { U.toast('Primero importá un inventario'); App.go(`#/${mod}/io`); }
    return inv;
  }

  /* ---------- Sectores, modo y estantes ---------- */
  function listHref(mod, alm, ubic) { return `#/${mod}/s/${enc(alm)}/u/${enc(ubic)}`; }

  function screenSectores() {
    const mod = 'gen';
    const inv = needActive(mod); if (!inv) return;
    const { alms } = index(mod, inv);
    const listHtml = () => {
      const arr = [...alms.values()].filter((a) => U.matches(ui.gen.secQ, a.alm, sectorName(a.alm))).sort((a, b) => b.lines.length - a.lines.length);
      return arr.map((a) => {
        const s = stats(inv, a.lines);
        const grouped = isGrouped(mod, a.alm);
        const nu = a.ubics.size;
        const href = (grouped || nu <= 1) ? listHref(mod, a.alm, '*') : `#/${mod}/s/${enc(a.alm)}`;
        return `<div class="card row" style="padding:0">
          <a class="grow" href="${href}" style="padding:10px 12px;color:var(--ink)">
            <div class="row" style="gap:8px;align-items:baseline"><span class="bold">${U.esc(sectorName(a.alm))}</span><span class="mono xs muted">${U.esc(a.alm)}</span>${isAlmDone(inv, a) ? doneTag : ''}</div>
            <div class="xs muted">${U.nf(a.lines.length)} líneas · ${grouped ? 'Sumado (sin ubicaciones)' : nu + (nu === 1 ? ' ubicación' : ' ubicaciones')} · <b class="teal">${U.nf(s.done)} / ${U.nf(s.total)}</b></div>
          </a>
          <button class="iconbtn iconbtn--light" data-act="ren" data-alm="${U.esc(a.alm)}" aria-label="Editar nombre del sector">${U.I.edit}</button>
        </div>`;
      }).join('') || '<div class="empty">Sin resultados.</div>';
    };
    App.render(`
      <div class="top">${App.hdr({ back: '#/gen', kicker: 'Inventario General · Cargar', title: 'Elegí un sector' })}
      <div class="toolbar"><label class="search">${U.I.search}<input data-in="q" placeholder="Buscar sector o almacén" value="${U.esc(ui.gen.secQ)}" aria-label="Buscar sector"></label></div></div>
      <div class="pad stack-s" id="lst">${listHtml()}</div>`,
    {
      acts: { ren: (el) => renameSector(el.dataset.alm) },
      ins: { q: (el) => { ui.gen.secQ = el.value; document.getElementById('lst').innerHTML = listHtml(); } }
    });
  }

  async function renameSector(alm) {
    const v = await U.prompt('Nombre del sector', alm, sectorName(alm));
    if (v == null) return;
    S.sectores[alm] = v || alm; DB.save('sectores'); U.toast('Nombre guardado'); App.refresh();
  }

  function screenModo(mod, alm) {
    const inv = needActive(mod); if (!inv) return;
    const { alms } = index(mod, inv);
    const a = alms.get(alm);
    if (!a) { App.go(MODS[mod].home); return; }
    if (isGrouped(mod, alm) || a.ubics.size <= 1) { location.replace(listHref(mod, alm, '*')); return; }
    const s = stats(inv, a.lines);
    const ubs = [...a.ubics.keys()].sort(U.natCmp);
    App.render(`
      <div class="top">${App.hdr({ back: MODS[mod].home, kicker: `<span class="mono">${U.esc(alm)}</span>`, title: U.esc(sectorName(alm)),
        right: mod === 'gen' ? `<button class="iconbtn" data-act="ren" aria-label="Editar nombre del sector">${U.I.edit}</button>` : '' })}</div>
      <div class="pad stack">
        <div class="label-up">¿Cómo querés cargar?</div>
        <a class="navcard" href="${listHref(mod, alm, '*')}" style="background:var(--ink);color:#fff;border-color:var(--ink)">
          <div class="grow"><div class="navcard__name">Todo el sector</div><div class="navcard__desc" style="color:var(--on-dark-muted)">${U.nf(a.lines.length)} líneas · todas las ubicaciones juntas</div></div>
          <span class="small bold" style="color:var(--amber)">${U.nf(s.done)} / ${U.nf(s.total)}</span>
        </a>
        <div class="label-up">O por ubicación</div>
        ${ubs.map((u) => {
          const ls = a.ubics.get(u); const su = stats(inv, ls); const pct = Math.round(su.done / su.total * 100);
          return `<a class="card stack-s" href="${listHref(mod, alm, u)}" style="color:var(--ink)">
            <div class="row" style="justify-content:space-between"><span class="row" style="gap:8px"><span class="mono bold" style="font-size:16px">${U.esc(u || '—')}</span>${isUbDone(inv, alm, u) ? doneTag : ''}</span><span class="small muted"><b style="color:var(--ink)">${su.done}</b> / ${su.total}</span></div>
            <div class="bar bar--s"><div style="width:${pct}%"></div></div></a>`;
        }).join('')}
      </div>`, { acts: { ren: () => renameSector(alm) } });
  }

  function screenEstantes() {
    const mod = 'her';
    const inv = needActive(mod); if (!inv) return;
    const { alms } = index(mod, inv);
    const multiAlm = alms.size > 1;
    const all = [];
    for (const a of alms.values()) for (const [u, ls] of a.ubics) all.push({ alm: a.alm, u, ls, s: stats(inv, ls) });
    all.sort((x, y) => U.natCmp(x.u, y.u) || U.natCmp(x.alm, y.alm));
    const tot = progress(inv);
    const listHtml = () => {
      const v = all.filter((x) => U.matches(ui.her.ubQ, x.u) && (!ui.her.ubPend || (x.s.done < x.s.total && !isUbDone(inv, x.alm, x.u))));
      if (!v.length) return '<div class="empty">Sin resultados.</div>';
      return v.map((x) => {
        const st = x.s.done === x.s.total ? ['Completo', 'var(--teal)'] : isUbDone(inv, x.alm, x.u) ? ['✓ Terminado', 'var(--teal)'] : x.s.done === 0 ? ['Pendiente', 'var(--muted)'] : ['En curso', '#7A4F00'];
        return `<a class="rowlink" href="${listHref(mod, x.alm, x.u)}">
          <span class="mono bold" style="font-size:16px;width:78px">${U.esc(x.u || '—')}</span>
          <div class="grow stack-s" style="gap:5px"><div class="xs muted">${x.s.done} / ${x.s.total} artículos${multiAlm ? ' · ' + U.esc(x.alm) : ''}</div><div class="bar bar--s"><div style="width:${Math.round(x.s.done / x.s.total * 100)}%"></div></div></div>
          <span class="xs bold" style="color:${st[1]};width:66px;text-align:right">${st[0]}</span>${U.I.chev}</a>`;
      }).join('');
    };
    App.render(`
      <div class="top">${App.hdr({ back: '#/her', kicker: 'Herramentería · Cargar', title: 'Estantes', right: `<div class="hdr__count"><b>${U.nf(tot.done)} / ${U.nf(tot.total)}</b>contados</div>` })}
      <div class="toolbar"><div class="row">
        <label class="search">${U.I.search}<input data-in="q" placeholder="Buscar estante (ej. C7A)" value="${U.esc(ui.her.ubQ)}" aria-label="Buscar estante" autocapitalize="characters"></label>
        <button class="pill ${ui.her.ubPend ? 'on' : ''}" data-act="pend" style="height:44px;border-radius:10px">Pendientes</button>
      </div></div></div>
      <div class="list" id="lst">${listHtml()}</div>`,
    {
      acts: { pend: (el) => { ui.her.ubPend = !ui.her.ubPend; el.classList.toggle('on', ui.her.ubPend); document.getElementById('lst').innerHTML = listHtml(); } },
      ins: { q: (el) => { ui.her.ubQ = el.value; document.getElementById('lst').innerHTML = listHtml(); } }
    });
  }

  /* ---------- Lista de carga ---------- */
  function m2Tag(line) {
    const b = BD.lookup(line.code);
    if (!b || b.um !== 'M2') return '';
    const k = kindFor(line);
    if (k === 'anchos') return `<span class="tag tag--m2">${b.m2tipo === 'A' ? 'M2 · sin ancho fijo' : 'M2 · por anchos'}</span>`;
    if (k === 'bobinas') return `<span class="tag tag--m2">M2 · ancho fijo ${b.ancho}</span>`;
    return '<span class="tag tag--m2">M2</span>';
  }
  function diffHtml(v, sys) {
    if (v == null) return '<span style="color:var(--muted);font-weight:600">Pendiente</span>';
    const d = U.round(v - sys, 3);
    return d === 0 ? '<span class="d-zero bold">Dif. 0</span>' : `<span class="${U.difCls(d)} bold">Dif. ${U.signed(d)}</span>`;
  }

  function screenList(mod, alm, ubic) {
    const inv = needActive(mod); if (!inv) return;
    const idx = index(mod, inv);
    const a = idx.alms.get(alm);
    if (!a) { App.go(MODS[mod].home); return; }
    const u = ui[mod];
    u.lastList = location.hash;
    const grouped = isGrouped(mod, alm);
    const all = ubic === '*' ? a.lines : (a.ubics.get(ubic) || []);
    const showUbicTag = ubic === '*' && a.ubics.size > 1 && !grouped;
    const anyDup = all.some((l) => idx.dup.has(l.id));
    const s = stats(inv, all);
    const back = mod === 'her' ? MODS.her.home : (grouped || a.ubics.size <= 1 ? MODS.gen.home : `#/gen/s/${enc(alm)}`);
    const title = mod === 'her' ? `Estante <span class="mono">${U.esc(ubic)}</span>` :
      (ubic === '*' ? (grouped || a.ubics.size <= 1 ? U.esc(sectorName(alm)) : 'Todo el sector') : `Ubicación <span class="mono">${U.esc(ubic || '—')}</span>`);
    const kicker = mod === 'her' ? `Herramentería · ${U.esc(alm)}` : (ubic === '*' && (grouped || a.ubics.size <= 1) ? `<span class="mono">${U.esc(alm)}</span>` : `${U.esc(sectorName(alm))} · ${U.esc(alm)}`);

    const rowHtml = (l) => {
      const v = countOf(inv, l);
      const b = BD.lookup(l.code);
      const um = b ? b.um : '';
      const dupO = idx.dup.get(l.id);
      const nObs = (inv.obs[l.id] || []).length;
      return `<div class="item ${dupO ? 'item--dup' : ''}">
        <div class="dot ${v != null ? 'dot--on' : ''}"></div>
        <div class="grow">
          <div class="row-wrap"><span class="item__code">${U.esc(l.code)}</span>
            ${showUbicTag ? `<span class="tag tag--ubic">${U.esc(l.ubic || '—')}</span>` : ''}
            ${grouped && l.nUbic > 1 ? `<span class="tag tag--sum">Σ ${l.nUbic} ubic.</span>` : ''}
            ${dupO ? `<span class="tag tag--dup">Repetido · también en ${U.esc(dupO.join(', '))}</span>` : ''}
            ${!b ? '<span class="tag tag--warn">⚠ Sin BD</span>' : ''}
            ${m2Tag(l)}
            ${l.added ? '<span class="tag tag--add">Agregado</span>' : ''}
          </div>
          <div class="item__name">${U.esc(l.name)}</div>
          <div class="item__meta">Sistema <b>${U.nf(l.sys, 0, 3)}</b> ${U.esc(um || 'sin UM')} · ${diffHtml(v, l.sys)}</div>
          ${obsQty(inv, l) ? `<div class="xs" style="color:var(--teal-dark);font-weight:600;margin-top:2px">Incluye ${U.nf(obsQty(inv, l))} ${U.esc(um)} de OBS</div>` : ''}
        </div>
        <button class="obsbtn ${nObs ? 'obsbtn--on' : ''}" data-act="obs" data-id="${U.esc(l.id)}" aria-label="Observaciones">${nObs ? 'OBS ' + nObs : 'OBS'}</button>
        <button class="qtybox ${v == null ? 'qtybox--empty' : ''}" data-act="suma" data-id="${U.esc(l.id)}" aria-label="Cargar o sumar cantidad">${v == null ? '—' : U.nf(v, 0, 3)}</button>
      </div>`;
    };
    const listHtml = () => {
      let rows = all.filter((l) => U.matches(u.q, l.code, l.name));
      if (u.pend) rows = rows.filter((l) => countOf(inv, l) == null);
      if (u.rep) rows = rows.filter((l) => idx.dup.has(l.id));
      rows = U.sortBy(rows, u.sort);
      return rows.length ? rows.map(rowHtml).join('') : '<div class="empty">Sin resultados.</div>';
    };
    const nDup = all.filter((l) => idx.dup.has(l.id)).length;
    const canMark = ubic !== '*' || grouped || a.ubics.size <= 1;
    const dKey = alm + '|' + ubic;
    const isDone = canMark && !!(inv.done && inv.done[dKey]);
    App.render(`
      <div class="top">
        ${App.hdr({ back, kicker, title, right: `<div class="hdr__count"><b>${U.nf(s.done)} / ${U.nf(s.total)}</b>${isDone ? '<span style="color:var(--mint)">✓ terminado</span>' : 'contados'}</div>` })}
        ${App.progressThin(s.done, s.total)}
        <div class="toolbar">
          ${grouped ? '<div class="notice notice--info">Sin ubicaciones: cada código aparece <b>una vez</b> con el disponible sumado. Los códigos DESV no se muestran.</div>' : ''}
          <label class="search">${U.I.search}<input data-in="q" placeholder="Buscar por código o nombre" value="${U.esc(u.q)}" aria-label="Buscar"></label>
          <div class="row" style="gap:6px">
            <button class="pill on" data-act="sort" style="min-width:112px">${U.SORTS[u.sort].label}</button>
            <span class="grow"></span>
            ${anyDup ? `<button class="pill pill--red ${u.rep ? 'on' : ''}" data-act="rep">Repetidos (${nDup})</button>` : ''}
            <button class="pill ${u.pend ? 'on' : ''}" data-act="pend">Pendientes</button>
          </div>
          ${canMark ? `<button class="btn btn--s ${isDone ? 'btn--teal' : ''}" data-act="done">${isDone ? U.I.check + (mod === 'her' ? 'Estante terminado · tocar para reabrir' : 'Terminado · tocar para reabrir') : 'Marcar ' + (mod === 'her' ? 'estante' : ubic === '*' ? 'sector' : 'ubicación') + ' como terminado'}</button>` : ''}
        </div>
      </div>
      <div class="list" id="lst">${listHtml()}</div>
      <div class="footer-bar" style="margin-top:auto"><a class="btn btn--dashed btn--block" href="#/${mod}/s/${enc(alm)}/u/${enc(ubic)}/agregar">${U.I.plus}Agregar artículo no listado</a></div>`,
    {
      acts: {
        sort: (el) => { u.sort = (u.sort + 1) % 4; el.textContent = U.SORTS[u.sort].label; document.getElementById('lst').innerHTML = listHtml(); },
        pend: (el) => { u.pend = !u.pend; el.classList.toggle('on', u.pend); document.getElementById('lst').innerHTML = listHtml(); },
        rep: (el) => { u.rep = !u.rep; el.classList.toggle('on', u.rep); document.getElementById('lst').innerHTML = listHtml(); },
        suma: (el) => App.go(`#/${mod}/l/${enc(el.dataset.id)}/suma`),
        obs: (el) => App.go(`#/${mod}/l/${enc(el.dataset.id)}/obs`),
        done: async () => {
          inv.done = inv.done || {};
          if (isDone) { delete inv.done[dKey]; save(mod); App.refresh(); return; }
          const pend = s.total - s.done;
          if (pend && !(await U.confirm('Marcar como terminado', `Quedan <b>${pend}</b> artículos sin cargar. Quedan como pendientes en el Excel, pero esta ${mod === 'her' ? 'estantería' : 'ubicación'} se muestra como terminada.`, 'Marcar terminado'))) return;
          inv.done[dKey] = Date.now(); save(mod); U.toast('Marcado como terminado'); App.refresh();
        }
      },
      ins: { q: (el) => { u.q = el.value; document.getElementById('lst').innerHTML = listHtml(); } }
    });
  }

  /* ---------- Suma ---------- */
  function lineCtx(mod, lineId) {
    const inv = needActive(mod); if (!inv) return null;
    const line = inv.lines.find((l) => l.id === lineId);
    if (!line) { App.go(MODS[mod].home); return null; }
    return { inv, line, bd: BD.lookup(line.code) };
  }
  function sumHead(mod, ctx, tag) {
    const { line, bd } = ctx;
    const um = bd ? bd.um : '';
    const where = mod === 'her' ? `Herramentería · ${U.esc(line.ubic || '—')}` : `${U.esc(sectorName(line.alm))} · ${U.esc(line.alm)}${line.ubic ? ' · ' + U.esc(line.ubic) : ''}`;
    return `<div class="sumhead">
      <button class="closebtn" data-act="close">${U.I.check}${tag === 'obs' ? 'Cerrar observaciones' : 'Cerrar suma'}</button>
      <div>
        <div class="row-wrap"><span class="hdr__kicker" style="text-transform:none">${where}</span>${tag && tag !== 'obs' ? `<span class="tag tag--m2">${tag}</span>` : ''}</div>
        <div class="row" style="gap:6px;margin-top:2px"><span class="code code--dark" style="font-size:15px">${U.esc(line.code)}</span>
          <button class="iconbtn" style="width:36px;height:32px;border-radius:8px" data-act="__bdedit" data-code="${U.esc(line.code)}" data-name="${U.esc(line.name)}" aria-label="${bd ? 'Editar este artículo en Base de Datos' : 'Agregar este artículo a la Base de Datos'}">${U.I.edit}</button>
          ${bd ? '' : '<span class="tag tag--warn">⚠ Sin BD</span>'}</div>
        <div style="font-size:16px;font-weight:600">${U.esc(line.name)}</div>
        <div class="hdr__sub" style="margin-top:2px">Sistema: <b style="color:#fff">${U.nf(line.sys, 0, 3)} ${U.esc(um)}</b>${line.added ? ' · agregado' : ''}</div>
      </div></div>`;
  }
  function totalsHtml(v, sys, um, extra) {
    const d = v == null ? null : U.round(v - sys, 3);
    const cls = d == null ? '' : d === 0 ? 'dif-zero' : d < 0 ? 'dif-neg' : 'dif-pos';
    return `<div class="totals">
      <div><div class="lbl">Total encontrado</div><div class="big">${v == null ? '—' : U.nf(v, 0, 3)}</div><div class="sub">${U.esc(um || '')}${extra ? ' · ' + extra : ''}</div></div>
      <div style="text-align:right"><div class="lbl">Diferencia</div><div class="big ${cls}">${d == null ? '—' : U.signed(d)}</div><div class="sub">vs. sistema ${U.nf(sys, 0, 3)}</div></div>
    </div>`;
  }
  function delEntry(ctx, mod, i) {
    const c = ctx.inv.counts[ctx.line.id];
    if (!c) return;
    c.entries.splice(i, 1);
    if (!c.entries.length) delete ctx.inv.counts[ctx.line.id];
    save(mod);
  }
  function addEntry(ctx, mod, kind, e) {
    const inv = ctx.inv;
    let c = inv.counts[ctx.line.id];
    if (!c) c = inv.counts[ctx.line.id] = { kind, entries: [] };
    e.at = Date.now();
    c.entries.push(e);
    save(mod);
  }
  const closeTo = (mod) => () => App.back(ui[mod].lastList || MODS[mod].home);
  const obsRow = (n, e) => `<div class="entry"><span class="small muted" style="width:24px">${n}.</span><span class="grow mono" style="font-size:16px">+ ${e.kg != null ? U.nf(e.kg, 0, 3) + ' kg' : U.nf(e.v, 0, 3)}<br><span class="xs muted" style="font-family:var(--sans)">${U.esc(e.note)}</span></span>${e.kg != null ? `<span class="xs muted">${U.nf(e.v, 0, 3)} TON</span>` : ''}<button class="obsgo" data-act="obs">Ver OBS</button></div>`;
  const entryRow = (n, text, sub, i) => `<div class="entry"><span class="small muted" style="width:24px">${n}.</span><span class="grow mono" style="font-size:16px">${text}</span>${sub ? `<span class="xs muted">${sub}</span>` : ''}<button class="iconbtn iconbtn--danger" data-act="del" data-i="${i}" aria-label="Borrar esta carga">${U.I.trash}</button></div>`;

  // Cargas hechas antes por anchos o por bobinas: pasan a la suma común con su valor en M2
  function toSimple(mod, ctx) {
    const c = ctx.inv.counts[ctx.line.id];
    if (!c || !c.entries.length || (c.kind !== 'anchos' && c.kind !== 'bobinas')) return;
    const m2 = (e) => (c.kind === 'anchos' ? entryM2Anchos(e) : entryMetrosBob(e) * e.w / 1000);
    c.entries = c.entries.map((e) => ({ v: Math.round(m2(e) * 1000) / 1000, at: e.at }));
    c.kind = 'simple'; save(mod);
  }

  function screenSuma(mod, lineId) {
    const ctx = lineCtx(mod, lineId); if (!ctx) return;
    toSimple(mod, ctx);
    const c = ctx.inv.counts[ctx.line.id];
    const kf = kindFor(ctx.line);
    const kind = (c && c.entries.length && c.kind) || kf;
    if (kind === 'anchos') return sumaAnchos(mod, ctx);
    if (kind === 'bobinas') return sumaBobinas(mod, ctx);
    return sumaSimple(mod, ctx);
  }

  function sumaSimple(mod, ctx) {
    const { inv, line, bd } = ctx;
    const um = bd ? bd.um : '';
    const isTon = um === 'TON'; // en toneladas se carga en kg y el total se convierte
    const draw = () => {
      const c = inv.counts[line.id];
      const ents = c ? c.entries : [];
      const v = valueOfCount(c);
      App.render(`
        ${sumHead(mod, ctx, isTon ? 'Carga en KG → TON' : (um === 'M2' ? 'M2' : ''))}
        ${totalsHtml(v, line.sys, um, [isTon && v != null ? '= ' + U.nf(v * 1000, 0, 3) + ' kg' : '', U.obsForm.split(v, obsQty(inv, line))].filter(Boolean).join(' · '))}
        <div class="toolbar">
          <div class="row" style="align-items:flex-end">
            <label class="field grow">Cantidad encontrada${isTon ? ' (KG)' : um ? ' (' + U.esc(um) + ')' : ''}<input class="input input--big" id="qIn" inputmode="decimal" placeholder="${isTon ? 'Ej. 125' : 'Ej. 12x25+3'}" autocomplete="off" data-enter="add" data-in="qprev"></label>
            <button class="btn btn--teal" style="min-height:52px" data-act="add">${U.I.plus}Sumar</button>
          </div>
          ${U.exHelp(isTon ? 'Cargá en kilos: la app lo pasa a toneladas (125 kg = 0,125 TON).' : '')}
        </div>
        <div class="section-title"><span class="label-up">Historial de suma</span><span class="label-up">${ents.length} cargas</span></div>
        <div class="list" style="margin:0 16px;border:1px solid var(--line);border-radius:12px;overflow:hidden">
          ${ents.length ? ents.map((e, i) => { if (e.oid) return obsRow(i + 1, e); const cta = e.ex ? `<br><span class="xs muted" style="font-family:var(--sans)">Cuenta: ${U.esc(U.prettyEx(e.ex))}</span>` : '';
            return e.kg != null ? entryRow(i + 1, '+ ' + U.nf(e.kg, 0, 3) + ' kg' + cta, U.nf(e.v, 0, 3) + ' TON', i) : entryRow(i + 1, '+ ' + U.nf(e.v, 0, 3) + cta, '', i); }).reverse().join('') : '<div class="empty">Todavía no cargaste cantidades.<br>Para registrar que no hay nada, cargá 0.</div>'}
        </div>
        <div style="height:16px"></div>`,
      {
        acts: {
          close: closeTo(mod),
          obs: () => App.go(`#/${mod}/l/${enc(line.id)}/obs`),
          add: () => {
            const q = U.evalQty(document.getElementById('qIn').value);
            if (!q) { U.toast('Ingresá una cantidad o una cuenta completa'); return; }
            if (U.preguntaPunto(document.getElementById('qIn'), () => App.acts.add())) return;
            const n = q.v, ex = q.ex ? { ex: q.ex } : {};
            addEntry(ctx, mod, 'simple', Object.assign(isTon ? { v: U.round(n / 1000, 6), kg: n } : { v: n }, ex)); draw();
            document.getElementById('qIn').focus();
          },
          exkey: (el) => { const i = document.getElementById('qIn'); i.value += el.dataset.v; i.dispatchEvent(new Event('input', { bubbles: true })); i.focus(); },
          del: (el) => { delEntry(ctx, mod, +el.dataset.i); draw(); }
        },
        ins: {
          qprev: (el) => {
            const p = document.getElementById('exPrev');
            const q = U.evalQty(el.value);
            p.className = 'exprev' + (!el.value ? '' : q ? ' ok' : ' bad');
            if (!el.value) { p.textContent = isTon ? 'Cargá en kilos: la app lo pasa a toneladas (125 kg = 0,125 TON).' : 'Podés escribir una cuenta: 12x25+3'; return; }
            if (!q) { p.textContent = 'Cuenta incompleta'; return; }
            if (U.dudoso(el.value)) { p.className = 'exprev duda'; p.textContent = U.TXT_DUDA; return; }
            const base = q.ex ? `${U.prettyEx(q.ex)} = ${U.nf(q.v, 0, 3)}` : `= ${U.nf(q.v, 0, 3)}`;
            p.textContent = isTon ? `${base} kg = ${U.nf(q.v / 1000, 0, 6)} TON` : base;
          }
        },
        after: () => document.getElementById('qIn').focus()
      });
    };
    draw();
  }

  function sumaAnchos(mod, ctx) {
    const { inv, line } = ctx;
    const u = ui[mod];
    const widths = []; for (let w = 50; w <= 300; w += 5) widths.push(w);
    if (u.anchoLine !== line.id) { u.anchoLine = line.id; u.anchoMode = 'ml'; } // cada artículo arranca en metros lineales
    const draw = () => {
      const c = inv.counts[line.id];
      const ents = c ? c.entries : [];
      const v = valueOfCount(c);
      const isOther = u.width === 'otro';
      const curW = isOther ? U.parseNum(u.widthOther) : Number(u.width);
      const byW = new Map();
      ents.forEach((e, i) => { if (!byW.has(e.w)) byW.set(e.w, []); byW.get(e.w).push({ e, i }); });
      const groups = [...byW.keys()].sort((a, b) => a - b).map((w) => {
        const items = byW.get(w);
        const m2 = items.reduce((t, x) => t + entryM2Anchos(x.e), 0);
        const ml = items.reduce((t, x) => t + mlOf(x.e), 0);
        return `<div class="groupcard"><div class="groupcard__head">${w ? `${w}: ${plain(m2)} m2 x ${plain(ml)} mts` : `Sin ancho: ${plain(m2)} m2`}</div>
          ${items.slice().reverse().map((x) => `<div class="entry"><span class="grow mono">${x.e.m2 != null ? `(${wLabel(w)}: ${plain(x.e.m2)} m2)` : `(${w}x${plain(x.e.ml)})`}</span><span class="xs muted">${U.nf(entryM2Anchos(x.e), 2, 2)} M2</span><button class="iconbtn iconbtn--danger" data-act="del" data-i="${x.i}" aria-label="Borrar esta carga">${U.I.trash}</button></div>`).join('')}</div>`;
      });
      App.render(`
        ${sumHead(mod, ctx, ctx.bd && ctx.bd.m2tipo === 'A' ? 'M2 · sin ancho fijo · por anchos' : 'M2 · por anchos')}
        ${totalsHtml(v, line.sys, 'M2')}
        <div class="toolbar">
          <div class="seg"><button class="${u.anchoMode === 'ml' ? 'on' : ''}" data-act="mode" data-v="ml">Cargar metros lineales</button><button class="${u.anchoMode === 'm2' ? 'on' : ''}" data-act="mode" data-v="m2">Cargar M2 directo</button></div>
          <div class="row" style="align-items:flex-end">
            <label class="field" style="width:110px">Ancho
              <select class="input mono" data-ch="w" style="padding:0 6px">${widths.map((w) => `<option value="${w}" ${String(w) === u.width ? 'selected' : ''}>${w} mm</option>`).join('')}<option value="otro" ${isOther ? 'selected' : ''}>Otro…</option></select>
            </label>
            ${isOther ? `<label class="field" style="width:84px">mm<input class="input mono" inputmode="numeric" data-in="wo" value="${U.esc(u.widthOther)}"></label>` : ''}
            <label class="field grow">${u.anchoMode === 'ml' ? 'Metros lineales' : 'M2 encontrados'}<input class="input input--big" id="qIn" inputmode="decimal" placeholder="${u.anchoMode === 'ml' ? 'Ej. 700' : 'Ej. 50'}" autocomplete="off" data-enter="add" data-in="prev"></label>
            <button class="btn btn--teal" style="min-height:52px;width:56px;padding:0" data-act="add" aria-label="Sumar">${U.I.plus}</button>
          </div>
          <div class="xs muted" id="prev">${u.anchoMode === 'ml' ? '= 0 M2 (ancho × metros)' : '≈ 0 metros lineales equivalentes'}</div>
        </div>
        <div class="section-title"><span class="label-up">Por ancho</span><span class="label-up">${groups.length} anchos</span></div>
        <div class="stack-s" style="padding:0 16px">${groups.join('') || '<div class="empty">Elegí un ancho y cargá los metros lineales.</div>'}</div>
        <div style="height:16px"></div>`,
      {
        acts: {
          close: closeTo(mod),
          mode: (el) => { u.anchoMode = el.dataset.v; draw(); },
          add: () => {
            const n = U.parseNum(document.getElementById('qIn').value);
            const w = u.width === 'otro' ? U.parseNum(u.widthOther) : Number(u.width);
            if (!Number.isFinite(w) || w <= 0) { U.toast('Ingresá el ancho'); return; }
            if (!Number.isFinite(n)) { U.toast('Ingresá una cantidad'); return; }
            addEntry(ctx, mod, 'anchos', u.anchoMode === 'm2' ? { w, m2: n } : { w, ml: n });
            draw(); document.getElementById('qIn').focus();
          },
          del: (el) => { delEntry(ctx, mod, +el.dataset.i); draw(); }
        },
        ins: {
          wo: (el) => { u.widthOther = el.value; },
          prev: (el) => {
            const n = U.parseNum(el.value);
            const p = document.getElementById('prev');
            if (!Number.isFinite(n) || !Number.isFinite(curW) || curW <= 0) return;
            p.textContent = u.anchoMode === 'ml' ? `= ${U.nf(curW / 1000 * n, 0, 2)} M2 (ancho × metros)` : `≈ ${U.nf(n / (curW / 1000), 0, 0)} metros lineales equivalentes`;
          }
        },
        chs: { w: (el) => { u.width = el.value; draw(); } },
        after: () => document.getElementById('qIn').focus()
      });
    };
    draw();
  }

  function sumaBobinas(mod, ctx) {
    const { inv, line, bd } = ctx;
    const u = ui[mod];
    const c0 = inv.counts[line.id];
    const W = (c0 && c0.entries.length && c0.entries[0].w) || bd.ancho;
    const draw = () => {
      const c = inv.counts[line.id];
      const ents = c ? c.entries : [];
      const v = valueOfCount(c);
      const totM = ents.reduce((t, e) => t + entryMetrosBob(e), 0);
      const label = (e) => { const p = []; if (e.b) p.push(`(${e.w}x${plain(e.len)})x${e.b}`); if (e.ml) p.push(`(${e.w}x${plain(e.ml)})`); return p.join('+'); };
      App.render(`
        ${sumHead(mod, ctx, `M2 · ancho fijo ${W} mm`)}
        ${totalsHtml(v, line.sys, 'M2', `≈ ${U.nf(totM / 1000, 0, 2)} bobinas de 1.000 m`)}
        <div class="toolbar">
          <div class="row" style="align-items:flex-end">
            <label class="field grow">Bobinas enteras<input class="input input--big" id="bIn" inputmode="numeric" placeholder="0" autocomplete="off" data-enter="add" data-in="prev"></label>
            <label class="field grow">Metros sueltos<input class="input input--big" id="mIn" inputmode="decimal" placeholder="0" autocomplete="off" data-enter="add" data-in="prev"></label>
            <button class="btn btn--teal" style="min-height:52px;width:56px;padding:0" data-act="add" aria-label="Sumar">${U.I.plus}</button>
          </div>
          <div class="row small">
            <label class="row bold" style="color:var(--muted-2)">Metros por bobina<input class="input mono" style="width:90px;height:40px" inputmode="numeric" id="lIn" value="${U.esc(u.bobLen)}" data-in="len"></label>
            <span class="grow xs muted" style="text-align:right" id="prev">= 0 M2</span>
          </div>
        </div>
        <div class="section-title"><span class="label-up">Historial de suma</span><span class="label-up">${ents.length} cargas</span></div>
        <div class="list" style="margin:0 16px;border:1px solid var(--line);border-radius:12px;overflow:hidden">
          ${ents.length ? ents.map((e, i) => entryRow(i + 1, label(e), U.nf(entryMetrosBob(e) * e.w / 1000, 0, 2) + ' M2', i)).reverse().join('') : '<div class="empty">Cargá bobinas enteras y/o metros sueltos.</div>'}
        </div>
        ${ents.length ? `<div class="notice notice--ok mono" style="margin:8px 16px 0">${W}: ${plain(totM * W / 1000)} m2 x ${plain(totM)} mts</div>` : ''}
        <div style="height:16px"></div>`,
      {
        acts: {
          close: closeTo(mod),
          add: () => {
            const bRaw = document.getElementById('bIn').value, mRaw = document.getElementById('mIn').value;
            const b = U.isBlank(bRaw) ? 0 : U.parseNum(bRaw);
            const ml = U.isBlank(mRaw) ? 0 : U.parseNum(mRaw);
            const len = U.parseNum(u.bobLen);
            if (!Number.isFinite(b) || !Number.isFinite(ml)) { U.toast('Cantidad inválida'); return; }
            if (b && (!Number.isFinite(len) || len <= 0)) { U.toast('Ingresá los metros por bobina'); return; }
            if (U.isBlank(bRaw) && U.isBlank(mRaw)) { U.toast('Ingresá bobinas o metros'); return; }
            addEntry(ctx, mod, 'bobinas', { w: W, b, len: b ? len : 1000, ml });
            draw(); document.getElementById('bIn').focus();
          },
          del: (el) => { delEntry(ctx, mod, +el.dataset.i); draw(); }
        },
        ins: {
          len: (el) => { u.bobLen = el.value; App.ins.prev(); },
          prev: () => {
            const b = U.parseNum(document.getElementById('bIn').value) || 0;
            const ml = U.parseNum(document.getElementById('mIn').value) || 0;
            const len = U.parseNum(u.bobLen) || 0;
            document.getElementById('prev').textContent = `= ${U.nf((b * len + ml) * W / 1000, 0, 2)} M2`;
          }
        },
        after: () => document.getElementById('bIn').focus()
      });
    };
    draw();
  }

  /* ---------- Observaciones ---------- */
  function screenObs(mod, lineId) {
    const ctx = lineCtx(mod, lineId); if (!ctx) return;
    const { inv, line, bd } = ctx;
    const um = bd ? bd.um : '';
    const isTon = um === 'TON';
    const chips = ['Bobina dañada', 'Mojado', 'Etiqueta ilegible', 'En otro sector', 'Vencido', 'Envase abierto'];
    // Sumar o dejar de sumar una observación: agrega o saca su carga del historial de suma
    const setSuma = (o, on) => {
      if (on) { toSimple(mod, ctx); addEntry(ctx, mod, 'simple', U.obsForm.entry(o)); o.suma = true; return; }
      const c = inv.counts[line.id];
      const i = c ? c.entries.findIndex((e) => e.oid === o.id) : -1;
      if (i >= 0) delEntry(ctx, mod, i);
      delete o.suma;
    };
    const draw = () => {
      const list = inv.obs[line.id] || [];
      const v = countOf(inv, line);
      App.render(`
        ${sumHead(mod, ctx, 'obs')}
        ${totalsHtml(v, line.sys, um, U.obsForm.split(v, obsQty(inv, line)))}
        <div class="toolbar">
          <label class="field">Observación<input class="input" id="oT" placeholder="Ej. Bobina dañada" autocomplete="off" data-enter="add"></label>
          <div class="chips">${chips.map((c) => `<button class="pill" data-act="chip" data-v="${U.esc(c)}">${U.esc(c)}</button>`).join('')}</div>
          ${U.obsForm.html(isTon, um)}
        </div>
        <div class="section-title"><span class="label-up">Historial de observaciones</span><span class="label-up">${list.length}</span></div>
        <div class="list" style="margin:0 16px 20px;border:1px solid var(--line);border-radius:12px;overflow:hidden">
          ${list.length ? list.map((o, i) => `<div class="entry"><span class="small muted" style="width:22px">${i + 1}.</span>
            <div class="grow"><div>${U.esc(o.text)}</div><div class="xs muted">${U.fmtDateTime(o.at)}${U.obsForm.cuenta(o, isTon)}</div></div>
            <span class="mono" style="text-align:right">${o.q == null ? '—' : o.kg != null ? U.nf(o.kg, 0, 3) + ' kg<br><span class="xs muted">' + U.nf(o.q, 0, 3) + ' TON</span>' : U.nf(o.q, 0, 3) + ' ' + U.esc(um)}</span>${U.obsForm.toggle(o, i)}
            <button class="iconbtn iconbtn--danger" data-act="del" data-i="${i}" aria-label="Borrar esta observación">${U.I.trash}</button></div>`).reverse().join('') : '<div class="empty">Sin observaciones para este artículo.</div>'}
        </div>`,
      {
        acts: {
          close: closeTo(mod),
          chip: (el) => { document.getElementById('oT').value = el.dataset.v; document.getElementById('oQ').focus(); },
          add: () => {
            const r = U.obsForm.read(isTon);
            if (!r) return;
            (inv.obs[line.id] = inv.obs[line.id] || []).push(r.o);
            if (r.suma) setSuma(r.o, true);
            save(mod); draw();
          },
          exkey: U.obsForm.exkey,
          tog: (el) => {
            const o = inv.obs[line.id][+el.dataset.i];
            if (!o.id) o.id = U.uid(); // observaciones cargadas antes de la versión 2.9
            setSuma(o, !o.suma);
            save(mod); U.obsForm.keep(draw);
          },
          del: (el) => {
            const l = inv.obs[line.id], o = l[+el.dataset.i];
            if (o.suma) setSuma(o, false);
            l.splice(+el.dataset.i, 1);
            if (!l.length) delete inv.obs[line.id];
            save(mod); U.obsForm.keep(draw);
          }
        },
        ins: { oprev: () => U.obsForm.update(countOf(inv, line), isTon) },
        chs: { osum: () => U.obsForm.update(countOf(inv, line), isTon) }
      });
    };
    draw();
  }

  /* ---------- Agregar artículo no listado ---------- */
  function screenAgregar(mod, alm, ubic) {
    const inv = needActive(mod); if (!inv) return;
    const idx = index(mod, inv);
    const a = idx.alms.get(alm);
    if (!a) { App.go(MODS[mod].home); return; }
    const u = ui[mod];
    const grouped = isGrouped(mod, alm);
    const ubics = [...a.ubics.keys()].sort(U.natCmp);
    const chooseUbic = ubic === '*' && !grouped && ubics.length > 1;
    if (!chooseUbic) u.addUbic = grouped ? '' : (ubic === '*' ? ubics[0] : ubic);
    else if (!ubics.includes(u.addUbic)) u.addUbic = ubics[0];
    const backH = listHref(mod, alm, ubic);
    const place = () => (grouped ? '' : u.addUbic);
    const createLine = (code, name) => {
      const ub = place();
      const exists = inv.lines.find((l) => l.alm === alm && (l.ubic || '') === ub && l.code === code);
      if (exists) { U.toast('Ese código ya está en esta ubicación'); App.go(`#/${mod}/l/${enc(exists.id)}/suma`); return; }
      const line = { id: `${alm}|${ub}|${code}|+${U.uid()}`, code, name, alm, ubic: ub, sys: 0, added: true };
      inv.lines.push(line); save(mod);
      u.lastList = backH;
      U.toast('Artículo agregado: cargá la cantidad');
      App.go(`#/${mod}/l/${enc(line.id)}/suma`);
    };
    const resHtml = () => {
      if ((u.addQ || '').trim().length < 2) return '<div class="empty">Escribí al menos 2 letras o números.</div>';
      const r = S.bd.rows.filter((x) => U.matches(u.addQ, x.code, x.name));
      const seen = new Set();
      const uniq = r.filter((x) => (seen.has(x.code) ? false : seen.add(x.code)));
      const sorted = U.sortBy(uniq, 0).slice(0, 40);
      if (!sorted.length) return '<div class="empty">No está en la Base de Datos. Podés crearlo abajo.</div>';
      return sorted.map((x) => `<button class="rowlink" data-act="pick" data-code="${U.esc(x.code)}" style="min-height:52px"><div class="grow"><div class="xs"><span class="code">${U.esc(x.code)}</span> · ${U.esc(x.um)}</div><div class="small">${U.esc(x.name)}</div></div>${U.I.plus}</button>`).join('') +
        (uniq.length > 40 ? `<div class="empty">… ${uniq.length - 40} más. Afiná la búsqueda.</div>` : '');
    };
    const nw = u.addNew;
    App.render(`
      <div class="top">${App.hdr({ back: backH, restore: true, kicker: 'Agregar artículo no listado', title: mod === 'her' ? `Estante ${U.esc(place())}` : `${U.esc(sectorName(alm))}${place() ? ' · ' + U.esc(place()) : ''}` })}
      <div class="toolbar">
        ${chooseUbic ? `<label class="field">Ubicación<select class="input" data-ch="ub">${ubics.map((x) => `<option ${x === u.addUbic ? 'selected' : ''}>${U.esc(x)}</option>`).join('')}</select></label>` : ''}
        <label class="search">${U.I.search}<input data-in="q" placeholder="Buscar en la Base de Datos" value="${U.esc(u.addQ)}" aria-label="Buscar en la Base de Datos"></label>
        <div class="xs muted">Se agrega con Sistema = 0 y sale marcado como “Agregado” en el Excel.</div>
      </div></div>
      <div class="list" id="lst">${resHtml()}</div>
      <div class="pad stack-s" style="border-top:1px solid var(--line-2)">
        <div class="bold small">¿No está en la Base de Datos?</div>
        ${nw ? `
          <label class="field">Código<input class="input mono" data-in="nc" value="${U.esc(nw.code)}" autocapitalize="characters" autocomplete="off"></label>
          <label class="field">Nombre<input class="input" data-in="nn" value="${U.esc(nw.name)}"></label>
          <div class="chips">${BD.UMS.map((x) => `<button class="chip ${nw.um === x ? 'on' : ''}" data-act="num" data-v="${x}">${x}</button>`).join('')}</div>
          <button class="btn btn--dark" data-act="create">Crear y agregar</button>
          <div class="xs muted">Queda guardado también en la Base de Datos.</div>`
        : '<button class="btn btn--dashed" data-act="newf">Crear artículo nuevo (Código · Nombre · UM)</button>'}
      </div>`,
    {
      acts: {
        pick: (el) => { const b = BD.lookup(el.dataset.code); createLine(b.code, b.name); },
        newf: () => { u.addNew = { code: '', name: '', um: 'UND' }; App.refresh(); },
        num: (el) => { nw.um = el.dataset.v; App.refresh(); },
        create: () => {
          const code = U.code(nw.code), name = (nw.name || '').trim();
          if (!code || !name) { U.toast('Completá código y nombre'); return; }
          if (!BD.lookup(code)) { S.bd.rows.push({ id: U.uid(), code, name, um: nw.um }); DB.save('bd'); BD.invalidate(); }
          u.addNew = null;
          createLine(code, BD.lookup(code).name);
        }
      },
      ins: {
        q: (el) => { u.addQ = el.value; document.getElementById('lst').innerHTML = resHtml(); },
        nc: (el) => { nw.code = el.value; }, nn: (el) => { nw.name = el.value; }
      },
      chs: { ub: (el) => { u.addUbic = el.value; App.refresh(); } }
    });
  }

  /* ---------- Resumen ---------- */
  function screenResumen(mod) {
    const inv = needActive(mod); if (!inv) return;
    const idx = index(mod, inv);
    const u = ui[mod];
    const tabs = mod === 'gen' ? [['sector', 'Por sector'], ['ubic', 'Por ubicación'], ['dif', 'Diferencias']] : [['ubic', 'Por estante'], ['dif', 'Diferencias']];
    if (!u.resTab || !tabs.some((t) => t[0] === u.resTab)) u.resTab = tabs[0][0];
    const all = stats(inv, inv.lines);
    const pct = all.total ? Math.round(all.done / all.total * 100) : 0;
    const card = (title, s, href, dn) => `<a class="card stack-s" href="${href}" style="color:var(--ink);padding:10px 12px">
      <div class="row" style="justify-content:space-between"><span class="bold small">${title} ${dn ? doneTag : ''}</span><span class="small muted"><b style="color:var(--ink)">${U.nf(s.done)}</b> / ${U.nf(s.total)}</span></div>
      <div class="bar bar--s"><div style="width:${s.total ? Math.round(s.done / s.total * 100) : 0}%"></div></div>
      <div class="xs muted">${s.total ? Math.round(s.done / s.total * 100) : 0}% · <span class="red bold">${s.dif} con diferencia</span></div></a>`;
    let body = '';
    if (u.resTab === 'sector') {
      body = [...idx.alms.values()].sort((a, b) => b.lines.length - a.lines.length).map((a) => {
        const grouped = isGrouped(mod, a.alm);
        return card(`${U.esc(sectorName(a.alm))} <span class="mono xs muted">${U.esc(a.alm)}</span>`, stats(inv, a.lines), (grouped || a.ubics.size <= 1) ? listHref(mod, a.alm, '*') : `#/${mod}/s/${enc(a.alm)}`, isAlmDone(inv, a));
      }).join('');
    } else if (u.resTab === 'ubic') {
      const items = [];
      for (const a of idx.alms.values()) for (const [ub, ls] of a.ubics) items.push({ a, ub, ls });
      items.sort((x, y) => (mod === 'gen' ? U.natCmp(sectorName(x.a.alm), sectorName(y.a.alm)) : 0) || U.natCmp(x.ub, y.ub));
      body = items.map((x) => card(mod === 'gen' ? `${U.esc(sectorName(x.a.alm))} · <span class="mono">${isGrouped(mod, x.a.alm) ? 'Sumado' : U.esc(x.ub || '—')}</span>` : `<span class="mono">${U.esc(x.ub || '—')}</span>`, stats(inv, x.ls), listHref(mod, x.a.alm, isGrouped(mod, x.a.alm) ? '*' : x.ub), isUbDone(inv, x.a.alm, x.ub))).join('');
    } else {
      const difs = [];
      for (const l of inv.lines) { const v = countOf(inv, l); if (v != null) { const d = U.round(v - l.sys, 3); if (d !== 0) difs.push({ l, v, d }); } }
      difs.sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
      body = difs.length ? difs.slice(0, 300).map((x) => {
        const um = (BD.lookup(x.l.code) || {}).um || '';
        return `<a class="card row" href="#/${mod}/l/${enc(x.l.id)}/suma" style="color:var(--ink);padding:10px 12px" data-act="fromRes">
          <div class="grow"><div class="xs"><span class="code">${U.esc(x.l.code)}</span> · ${mod === 'gen' ? U.esc(sectorName(x.l.alm)) : 'Estante'}${x.l.ubic ? ' · ' + U.esc(x.l.ubic) : ''}</div><div class="small">${U.esc(x.l.name)}</div><div class="xs muted">Sistema ${U.nf(x.l.sys, 0, 3)} · Contado ${U.nf(x.v, 0, 3)} ${U.esc(um)}</div></div>
          <div class="mono bold ${U.difCls(x.d)}">${U.signed(x.d)}</div></a>`;
      }).join('') + (difs.length > 300 ? `<div class="small muted">Se muestran las 300 mayores de ${difs.length}.</div>` : '') : '<div class="empty">No hay diferencias en lo contado hasta ahora.</div>';
    }
    App.render(`
      <div class="top">${App.hdr({ back: `#/${mod}`, kicker: U.esc(inv.name), title: 'Resumen' })}</div>
      <div class="pad stack-s">
        <div class="kpis">
          <div class="kpi"><b>${pct}%</b><span>${U.nf(all.done)} / ${U.nf(all.total)} contados</span></div>
          <div class="kpi"><b class="red">${U.nf(all.dif)}</b><span>con diferencia</span></div>
          <div class="kpi"><b>${U.nf(all.total - all.done)}</b><span>pendientes</span></div>
        </div>
        <div class="seg" style="margin-top:6px">${tabs.map((t) => `<button class="${u.resTab === t[0] ? 'on' : ''}" data-act="tab" data-v="${t[0]}">${t[1]}</button>`).join('')}</div>
        ${body}
      </div>`,
    {
      acts: {
        tab: (el) => { u.resTab = el.dataset.v; App.refresh(); },
        fromRes: (el) => { u.lastList = `#/${mod}/resumen`; App.go(el.getAttribute('href')); }
      }
    });
  }

  window.INV = { progress, sectorName, screenMenu, screenIO, screenSectores, screenEstantes, screenModo, screenList, screenSuma, screenObs, screenAgregar, screenResumen, _parse: parseInventory, _value: valueOfCount };
})();
