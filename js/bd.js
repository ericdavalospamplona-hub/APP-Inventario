/* Módulo Base de Datos: Código · Nombre · Unidad de medida (+ tipo y ancho para M2) */
(function () {
  'use strict';
  const UMS = ['UND', 'KG', 'M2', 'TON', 'M', 'LTR', 'MM'];
  const TIPOS = [
    { k: 'A', name: 'Corte sin ancho fijo', desc: 'Suma por anchos en cada carga' },
    { k: 'B', name: 'Corte de ancho fijo', desc: 'Bobinas + metros sueltos de un solo ancho' },
    { k: 'C', name: 'Bobina madre', desc: 'Ej. 1000 / 530 / 500 mm' }
  ];
  const ui = { q: '', sort: 0, limit: 200, dupTab: 'dif', falt: { sector: '', q: '', sel: {}, um: {} }, edit: null };
  let cache = null;

  function map() {
    if (cache) return cache;
    cache = new Map();
    for (const r of S.bd.rows) if (!cache.has(r.code)) cache.set(r.code, r);
    return cache;
  }
  function changed() { cache = null; DB.save('bd'); }
  const lookup = (code) => map().get(code) || null;

  function dupGroups() {
    const g = new Map();
    for (const r of S.bd.rows) { if (!g.has(r.code)) g.set(r.code, []); g.get(r.code).push(r); }
    const out = [];
    for (const [code, rows] of g) if (rows.length > 1) {
      const identical = rows.every((r) => r.name === rows[0].name && r.um === rows[0].um);
      out.push({ code, rows, identical });
    }
    return out.sort((a, b) => U.natCmp(a.code, b.code));
  }

  /* Códigos de los inventarios activos que no están en la Base */
  function faltantes() {
    const out = new Map();
    const add = (inv, modLabel) => {
      if (!inv) return;
      for (const l of inv.lines) {
        if (lookup(l.code)) continue;
        if (!out.has(l.code)) out.set(l.code, { code: l.code, name: l.name, sectors: new Set() });
        out.get(l.code).sectors.add(modLabel || INV.sectorName(l.alm));
      }
    };
    add(S['inv:gen'].active, null);
    add(S['inv:her'].active, 'Herramentería');
    return [...out.values()].sort((a, b) => U.natCmp(a.code, b.code));
  }

  function usedInActive(code) {
    const n = [];
    if (S['inv:gen'].active && S['inv:gen'].active.lines.some((l) => l.code === code)) n.push('Inventario General');
    if (S['inv:her'].active && S['inv:her'].active.lines.some((l) => l.code === code)) n.push('Herramentería');
    return n;
  }

  /* ---------- Importar / Exportar ---------- */
  async function importExcel() {
    const f = await U.pickFile();
    if (!f) return;
    let wb;
    try { wb = await U.readXlsx(f); } catch (e) { U.toast('No se pudo leer el archivo'); return; }
    const sheetName = wb.SheetNames.find((n) => U.norm(n).indexOf('BASE') >= 0) || wb.SheetNames[0];
    const rows = U.rows(wb.Sheets[sheetName]);
    let h = rows.findIndex((r) => r && U.norm(r[0]).startsWith('CODIGO'));
    if (h < 0 || h > 10) {
      U.modal(`<h3>Formato no reconocido</h3><div class="notice notice--bad">No encontré el encabezado. La hoja debe tener: <b>A</b> Código · <b>B</b> Nombre del producto · <b>C</b> Unidad de Medida.</div><button class="btn btn--dark" data-m="cancel">Entendido</button>`);
      return;
    }
    const exist = map();
    const nuevos = [], iguales = [], conflictos = [], errores = [];
    for (let i = h + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      if (r.slice(0, 3).every(U.isBlank)) continue;
      const code = U.code(r[0]);
      const name = U.isBlank(r[1]) ? '' : String(r[1]).trim();
      const um = U.isBlank(r[2]) ? '' : U.norm(r[2]);
      if (!code || !name) { errores.push(`Fila ${i + 1}: falta ${!code ? 'el código' : 'el nombre'}.`); continue; }
      const e = exist.get(code);
      if (!e) nuevos.push({ id: U.uid(), code, name, um });
      else if (e.name === name && e.um === um) iguales.push(code);
      else conflictos.push({ row: e, name, um });
    }
    const dupFile = (() => { const c = {}; nuevos.forEach((n) => { c[n.code] = (c[n.code] || 0) + 1; }); return Object.values(c).filter((x) => x > 1).length; })();
    U.modal(`
      <h3>Importar Base de Datos</h3>
      <div class="small muted">Archivo: ${U.esc(f.name)} · hoja “${U.esc(sheetName)}”</div>
      <table class="mini">
        <tr><td>Artículos nuevos a agregar</td><td class="num"><b>${U.nf(nuevos.length)}</b></td></tr>
        <tr><td>Ya existían iguales (se omiten)</td><td class="num">${U.nf(iguales.length)}</td></tr>
        <tr><td>Mismo código con nombre o UM distinto</td><td class="num">${U.nf(conflictos.length)}</td></tr>
        <tr><td>Filas con error (se omiten)</td><td class="num">${U.nf(errores.length)}</td></tr>
      </table>
      ${dupFile ? `<div class="notice notice--warn">El archivo trae <b>${dupFile}</b> códigos repetidos. Se cargan y vas a poder revisarlos con el botón “Duplicado”.</div>` : ''}
      ${conflictos.length ? `<div class="notice notice--warn"><b>${conflictos.length}</b> códigos ya existen con datos distintos. Elegí qué hacer con ellos:
        <ul>${conflictos.slice(0, 30).map((c) => `<li><span class="code">${U.esc(c.row.code)}</span>: “${U.esc(c.row.name)}” (${U.esc(c.row.um)}) → “${U.esc(c.name)}” (${U.esc(c.um)})</li>`).join('')}${conflictos.length > 30 ? '<li>…</li>' : ''}</ul></div>
        <div class="seg"><button class="on" data-m="keep" id="cfKeep">Mantener los actuales</button><button data-m="upd" id="cfUpd">Actualizar con el Excel</button></div>` : ''}
      ${errores.length ? `<details class="small"><summary>Ver filas con error</summary><ul>${errores.slice(0, 50).map((e) => `<li>${U.esc(e)}</li>`).join('')}</ul></details>` : ''}
      <div class="row"><button class="btn grow" data-m="cancel">Cancelar</button><button class="btn btn--teal grow" data-m="go">Importar</button></div>`,
    (a, m) => {
      if (a === 'keep' || a === 'upd') {
        m.querySelector('#cfKeep').classList.toggle('on', a === 'keep');
        m.querySelector('#cfUpd').classList.toggle('on', a === 'upd');
        return true;
      }
      if (a === 'go') {
        const upd = !!(m.querySelector('#cfUpd') && m.querySelector('#cfUpd').classList.contains('on'));
        S.bd.rows.push(...nuevos);
        if (upd) conflictos.forEach((c) => { c.row.name = c.name; c.row.um = c.um; if (c.um !== 'M2') { delete c.row.m2tipo; delete c.row.ancho; } });
        changed();
        U.toast(`${U.nf(nuevos.length)} artículos agregados${upd && conflictos.length ? `, ${conflictos.length} actualizados` : ''}`);
        App.refresh();
      }
    });
  }

  function exportExcel() {
    const aoa = [['Código', 'Nombre del producto', 'Unidad de Medida']];
    for (const r of U.sortBy(S.bd.rows, 0)) aoa.push([r.code, r.name, r.um]);
    const ws = U.sheet(aoa, [14, 60, 18]);
    for (let i = 2; i <= aoa.length; i++) { const c = ws['A' + i]; if (c) { c.t = 's'; c.v = String(c.v); } }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Base de Datos');
    U.saveWorkbook(wb, `Base_de_Datos_${U.stamp()}.xlsx`);
  }

  /* Borrar toda la base: pide escribir BORRAR y ofrece exportar antes */
  function wipeAll() {
    const n = S.bd.rows.length;
    const nM2 = S.bd.rows.filter((r) => r.um === 'M2' && r.m2tipo).length;
    U.modal(`<h3>Borrar Base de Datos</h3>
      <div class="notice notice--bad">Se borran los <b>${U.nf(n)}</b> artículos${nM2 ? `, incluidos los datos M2 (tipo y ancho) de ${nM2} artículos` : ''}. No se puede deshacer. Los inventarios no se borran, pero sus códigos quedan como “Sin BD” hasta que vuelvas a importar la base.</div>
      <button class="btn btn--green" data-m="exp">${U.I.down}Exportar la base antes de borrar</button>
      <label class="field">Para confirmar, escribí BORRAR<input class="input" id="wipeTxt" autocapitalize="characters" autocomplete="off"></label>
      <div class="row"><button class="btn grow" data-m="cancel">Cancelar</button><button class="btn btn--red grow" data-m="go">Borrar todo</button></div>`,
    (a, m) => {
      if (a === 'exp') { exportExcel(); return true; }
      if (a !== 'go') return;
      if (U.norm(m.querySelector('#wipeTxt').value) !== 'BORRAR') { U.toast('Escribí BORRAR para confirmar'); return true; }
      S.bd.rows = []; changed(); ui.q = ''; U.toast('Base de Datos borrada'); App.refresh();
    });
  }

  /* ---------- Pantallas ---------- */
  function rowHtml(r) {
    const m2 = r.um === 'M2' ? `<span class="tag tag--m2">${r.m2tipo ? 'M2 · ' + r.m2tipo + (r.ancho ? ' · ' + r.ancho + ' mm' : '') : 'M2 · sin tipo'}</span>` : '';
    return `<div class="item" style="padding:8px 4px 8px 12px">
      <div class="grow"><div class="row-wrap"><span class="item__code">${U.esc(r.code)}</span>${m2}</div><div class="item__name">${U.esc(r.name)}</div></div>
      <span class="tag tag--ubic">${U.esc(r.um || '—')}</span>
      <a class="iconbtn iconbtn--light" href="#/bd/edit/${encodeURIComponent(r.id)}" aria-label="Editar o eliminar">${U.I.edit}</a>
    </div>`;
  }

  /* Abrir la edición de un artículo desde la carga del inventario y volver allí al guardar */
  function openFor(code, name, back) {
    const row = S.bd.rows.find((r) => r.code === code);
    if (row) {
      ui.edit = null;
      ui.returnTo = { id: row.id, h: back };
      App.go('#/bd/edit/' + encodeURIComponent(row.id));
    } else {
      ui.edit = { id: '__new', code, name: name || '', um: 'UND', m2tipo: '', ancho: '' };
      ui.returnTo = { id: '__new', h: back };
      App.go('#/bd/nuevo');
    }
  }

  function screenList() {
    ui.returnTo = null;
    const falt = faltantes().length;
    const dups = dupGroups();
    const listHtml = () => {
      const rows = U.sortBy(S.bd.rows.filter((r) => U.matches(ui.q, r.code, r.name)), ui.sort);
      if (!rows.length) return `<div class="empty">${S.bd.rows.length ? 'Sin resultados.' : 'La base está vacía. Importá el Excel o agregá artículos a mano.'}</div>`;
      return rows.slice(0, ui.limit).map(rowHtml).join('') +
        (rows.length > ui.limit ? `<div class="more"><button class="btn btn--s" data-act="more">Mostrar más (${U.nf(rows.length - ui.limit)} restantes)</button></div>` : '');
    };
    App.render(`
      <div class="top">${App.hdr({ back: '#/', kicker: 'Módulo', title: 'Base de Datos' })}</div>
      <div class="pad stack" style="padding-bottom:10px">
        <div class="kpis">
          <div class="kpi"><b>${U.nf(S.bd.rows.length)}</b><span>artículos</span></div>
          <a class="kpi kpi--warn" href="#/bd/faltantes"><b>${falt}</b><span>faltantes ›</span></a>
          <a class="kpi ${dups.length ? 'kpi--bad' : ''}" href="${dups.length ? '#/bd/duplicados' : '#/bd'}"><b>${dups.length}</b><span>duplicados${dups.length ? ' ›' : ''}</span></a>
        </div>
        <div class="row" style="align-items:stretch">
          <div class="stack-s grow">
            <button class="btn btn--amber" data-act="imp">${U.I.up}Importar Excel</button>
            <button class="btn btn--green" data-act="exp">${U.I.down}Exportar Base</button>
          </div>
          <div class="stack-s grow">
            <a class="btn btn--dark" href="#/bd/nuevo">${U.I.plus}Nuevo artículo</a>
            ${dups.length ? `<a class="btn btn--red" href="#/bd/duplicados">Duplicado (${dups.length})</a>` : '<button class="btn btn--grey" disabled>Duplicado</button>'}
          </div>
        </div>
        <div class="xs muted">Importar y exportar usan el mismo Excel: <b>A</b> Código · <b>B</b> Nombre del producto · <b>C</b> Unidad de Medida</div>
        <button class="btn btn--outline-red btn--block btn--s" data-act="wipe" ${S.bd.rows.length ? '' : 'disabled'}>${U.I.trash}Borrar Base de Datos</button>
        <div class="row">
          <label class="search">${U.I.search}<input data-in="q" placeholder="Buscar código o nombre" value="${U.esc(ui.q)}" aria-label="Buscar"></label>
          <button class="pill on" data-act="sort" style="height:44px;border-radius:10px;min-width:116px">${U.SORTS[ui.sort].label}</button>
        </div>
      </div>
      <div class="list" id="lst" style="margin:0 16px 16px;border:1px solid var(--line);border-radius:12px;overflow:hidden">${listHtml()}</div>`,
    {
      acts: {
        imp: importExcel, exp: exportExcel, wipe: wipeAll,
        sort: (el) => { ui.sort = (ui.sort + 1) % 4; el.textContent = U.SORTS[ui.sort].label; document.getElementById('lst').innerHTML = listHtml(); },
        more: () => { ui.limit += 300; document.getElementById('lst').innerHTML = listHtml(); }
      },
      ins: { q: (el) => { ui.q = el.value; ui.limit = 200; document.getElementById('lst').innerHTML = listHtml(); } }
    });
  }

  function screenEdit(id) {
    const isNew = !id;
    const row = isNew ? null : S.bd.rows.find((r) => r.id === id);
    if (!isNew && !row) { App.go('#/bd'); return; }
    if (!ui.edit || ui.edit.id !== (id || '__new')) {
      ui.edit = { id: id || '__new', code: row ? row.code : '', name: row ? row.name : '', um: row ? row.um : 'UND', m2tipo: (row && row.m2tipo) || '', ancho: (row && row.ancho) ? String(row.ancho) : '' };
    }
    const e = ui.edit;
    const back = (ui.returnTo && ui.returnTo.id === e.id) ? ui.returnTo.h : '#/bd';
    const draw = () => {
      App.render(`
        <div class="top">${App.hdr({ back, kicker: 'Base de Datos', title: isNew ? 'Nuevo artículo' : 'Editar artículo' })}</div>
        <div class="pad stack">
          ${isNew ? `<label class="field">Código<input class="input mono" data-in="code" value="${U.esc(e.code)}" autocapitalize="characters" autocomplete="off"></label>`
            : `<div><div class="label-up">Código</div><div><span class="code code--lg">${U.esc(e.code)}</span></div><div class="xs muted">El código no se edita: es la clave que une la base con el Excel del ERP.</div></div>`}
          <label class="field">Nombre del producto<input class="input" data-in="name" value="${U.esc(e.name)}"></label>
          <div class="stack-s"><div class="field">Unidad de medida</div>
            <div class="chips">${UMS.map((u) => `<button class="chip ${e.um === u ? 'on' : ''}" data-act="um" data-v="${u}">${u}</button>`).join('')}</div></div>
          ${e.um === 'M2' ? `
          <div class="m2box">
            <div class="bold small" style="color:var(--teal-dark)">Datos M2 (solo artículos en M2)</div>
            ${TIPOS.map((t) => `<button class="choice ${e.m2tipo === t.k ? 'on' : ''}" data-act="tipo" data-v="${t.k}"><span class="choice__k">${t.k}</span><span><span class="bold small">${t.name}</span><br><span class="xs muted">${t.desc}</span></span></button>`).join('')}
            ${e.m2tipo && e.m2tipo !== 'A' ? `<label class="row small bold" style="color:var(--muted-2)">Ancho (mm)<input class="input mono" style="width:120px" inputmode="numeric" data-in="ancho" value="${U.esc(e.ancho)}"></label>` : ''}
            ${e.m2tipo === 'A' ? '<div class="xs" style="color:var(--muted-2)">Sin ancho fijo: el ancho se elige en cada carga durante el inventario.</div>' : ''}
            ${!e.m2tipo ? '<div class="xs" style="color:var(--muted-2)">Sin tipo: en el inventario se carga con la suma por anchos (metros lineales o M2 directo). Elegí B o C con su ancho para cargar por bobinas.</div>' : ''}
          </div>` : ''}
          <button class="btn btn--dark btn--block" data-act="save">${U.I.check}Guardar ${isNew ? 'artículo' : 'cambios'}</button>
          ${isNew ? '' : `<div style="border-top:1px solid var(--line-2);padding-top:12px" class="stack-s">
            <button class="btn btn--outline-red btn--block" data-act="del">${U.I.trash}Eliminar código de la Base</button>
            <div class="xs muted">Pide confirmación antes de borrar.</div></div>`}
        </div>`,
      {
        acts: {
          um: (el) => { e.um = el.dataset.v; draw(); },
          tipo: (el) => { e.m2tipo = el.dataset.v; draw(); },
          save: () => {
            const code = U.code(e.code);
            if (!code) { U.toast('Falta el código'); return; }
            if (!e.name.trim()) { U.toast('Falta el nombre'); return; }
            let ancho = null;
            if (e.um === 'M2' && e.m2tipo && e.m2tipo !== 'A') {
              const ai = document.querySelector('[data-in="ancho"]');
              if (ai && U.preguntaPunto(ai, () => App.acts.save())) return;
              ancho = U.parseNum(e.ancho);
              if (!Number.isFinite(ancho) || ancho <= 0) { U.toast('Ingresá el ancho en mm'); return; }
            }
            if (isNew) {
              if (lookup(code)) { U.toast('Ese código ya existe en la Base'); return; }
              S.bd.rows.push({ id: U.uid(), code, name: e.name.trim(), um: e.um });
            }
            const target = isNew ? S.bd.rows[S.bd.rows.length - 1] : row;
            target.name = e.name.trim(); target.um = e.um;
            if (e.um === 'M2' && e.m2tipo) { target.m2tipo = e.m2tipo; if (ancho) target.ancho = ancho; else delete target.ancho; }
            else { delete target.m2tipo; delete target.ancho; }
            changed();
            ui.edit = null; ui.returnTo = null;
            U.toast(isNew ? 'Artículo agregado' : 'Cambios guardados');
            App.back(back);
          },
          del: async () => {
            const used = usedInActive(row.code);
            const ok = await U.confirm('Eliminar ' + row.code, `${U.esc(row.name)}${used.length ? `<br><br><b>Está en un inventario activo (${used.join(', ')})</b>: el inventario lo conserva con el nombre del Excel, pero pierde la unidad de medida.` : ''}`, 'Eliminar', true);
            if (!ok) return;
            S.bd.rows = S.bd.rows.filter((r) => r.id !== row.id);
            changed(); ui.edit = null; ui.returnTo = null;
            U.toast('Código eliminado');
            App.back(back);
          }
        },
        ins: {
          code: (el) => { e.code = el.value; },
          name: (el) => { e.name = el.value; },
          ancho: (el) => { e.ancho = el.value; }
        }
      });
    };
    draw();
  }

  function screenFaltantes() {
    const f = ui.falt;
    const all = faltantes();
    const sectors = [...new Set(all.flatMap((x) => [...x.sectors]))].sort(U.natCmp);
    const visible = () => all.filter((x) => (!f.sector || x.sectors.has(f.sector)) && U.matches(f.q, x.code, x.name));
    const listHtml = () => {
      const v = visible();
      if (!all.length) return '<div class="empty">No hay faltantes: todos los códigos de los inventarios activos están en la Base.</div>';
      if (!v.length) return '<div class="empty">Sin resultados.</div>';
      return v.map((x) => {
        const sel = !!f.sel[x.code];
        const um = f.um[x.code] || '';
        return `<div class="item" style="${sel ? 'background:#F1F8F7' : ''}">
          <input type="checkbox" data-ch="sel" data-code="${U.esc(x.code)}" ${sel ? 'checked' : ''} aria-label="Seleccionar" style="width:22px;height:22px;accent-color:var(--teal);flex-shrink:0">
          <div class="grow"><div><span class="item__code">${U.esc(x.code)}</span> <span class="xs muted">· ${U.esc([...x.sectors].join(', '))}</span></div><div class="item__name">${U.esc(x.name)}</div></div>
          <select class="input" style="width:86px;height:40px;padding:0 6px;font-size:14px;font-weight:600;${um ? '' : 'border-color:var(--red);color:var(--red)'}" data-ch="um" data-code="${U.esc(x.code)}" aria-label="Unidad de medida">
            <option value="">UM</option>${UMS.map((u) => `<option ${um === u ? 'selected' : ''}>${u}</option>`).join('')}
          </select>
        </div>`;
      }).join('');
    };
    const nSel = () => Object.keys(f.sel).filter((k) => f.sel[k] && all.some((x) => x.code === k)).length;
    App.render(`
      <div class="top">${App.hdr({ back: '#/bd', kicker: 'Base de Datos', title: `Faltantes (${all.length})` })}
      <div class="toolbar">
        <div class="notice notice--warn">Están en un inventario importado pero no en la Base. El código y el nombre vienen del Excel; completá la <b>UM</b> y agregalos.</div>
        <div class="row">
          <select class="input" style="width:auto;max-width:48%;height:44px" data-ch="sector" aria-label="Sector"><option value="">Sector: Todos</option>${sectors.map((s) => `<option ${f.sector === s ? 'selected' : ''}>${U.esc(s)}</option>`).join('')}</select>
          <label class="search">${U.I.search}<input data-in="q" placeholder="Buscar" value="${U.esc(f.q)}" aria-label="Buscar"></label>
        </div>
        <label class="row small"><input type="checkbox" data-ch="all" style="width:20px;height:20px;accent-color:var(--teal)">Seleccionar todos los visibles</label>
      </div></div>
      <div class="list" id="lst">${listHtml()}</div>
      <div class="footer-bar" style="margin-top:auto"><button class="btn btn--teal btn--block" data-act="add" id="addBtn">Agregar ${nSel()} seleccionados a la Base</button></div>`,
    {
      acts: {
        add: () => {
          const codes = Object.keys(f.sel).filter((k) => f.sel[k]);
          const items = all.filter((x) => codes.includes(x.code));
          if (!items.length) { U.toast('Seleccioná al menos uno'); return; }
          const sinUm = items.filter((x) => !f.um[x.code]);
          if (sinUm.length) { U.toast(`Falta la UM en ${sinUm.length} seleccionados`); return; }
          for (const x of items) S.bd.rows.push({ id: U.uid(), code: x.code, name: x.name, um: f.um[x.code] });
          items.forEach((x) => { delete f.sel[x.code]; delete f.um[x.code]; });
          changed();
          U.toast(`${items.length} artículos agregados a la Base`);
          App.refresh();
        }
      },
      ins: { q: (el) => { f.q = el.value; document.getElementById('lst').innerHTML = listHtml(); } },
      chs: {
        sector: (el) => { f.sector = el.value; document.getElementById('lst').innerHTML = listHtml(); },
        sel: (el) => { f.sel[el.dataset.code] = el.checked; el.closest('.item').style.background = el.checked ? '#F1F8F7' : ''; document.getElementById('addBtn').textContent = `Agregar ${nSel()} seleccionados a la Base`; },
        um: (el) => { f.um[el.dataset.code] = el.value; el.style.borderColor = el.value ? '' : 'var(--red)'; el.style.color = el.value ? '' : 'var(--red)'; },
        all: (el) => { visible().forEach((x) => { f.sel[x.code] = el.checked; }); document.getElementById('lst').innerHTML = listHtml(); document.getElementById('addBtn').textContent = `Agregar ${nSel()} seleccionados a la Base`; }
      }
    });
  }

  function screenDuplicados() {
    const groups = dupGroups();
    if (!groups.length) { U.toast('No hay duplicados'); App.go('#/bd'); return; }
    const dif = groups.filter((g) => !g.identical), idn = groups.filter((g) => g.identical);
    if (ui.dupTab === 'dif' && !dif.length) ui.dupTab = 'idn';
    if (ui.dupTab === 'idn' && !idn.length) ui.dupTab = 'dif';
    const show = ui.dupTab === 'dif' ? dif : idn;
    ui.returnTo = null;
    App.render(`
      <div class="top">${App.hdr({ back: '#/bd', kicker: 'Base de Datos', title: `Duplicados (${groups.length} códigos)` })}
      <div class="toolbar">
        <div class="seg"><button class="${ui.dupTab === 'dif' ? 'on' : ''}" data-act="tab" data-v="dif">Nombre distinto (${dif.length})</button><button class="${ui.dupTab === 'idn' ? 'on' : ''}" data-act="tab" data-v="idn">Idénticos (${idn.length})</button></div>
        <div class="xs muted">Solo se muestran los duplicados. Cada fila se edita (lápiz) o se elimina (tacho) por separado.</div>
      </div></div>
      <div class="pad stack-s">
        ${show.map((g) => `<div class="card" style="padding:0;overflow:hidden;border-color:#EFB8B3">
          <div class="small bold" style="padding:8px 12px;background:var(--red-soft);color:var(--red-dark)"><span class="code" style="background:var(--red-dark)">${U.esc(g.code)}</span> · ${g.rows.length} filas</div>
          ${g.rows.map((r) => `<div class="row" style="padding:4px 4px 4px 12px;border-top:1px solid #F3D3D0">
            <div class="grow small">${U.esc(r.name)}</div><span class="tag tag--ubic">${U.esc(r.um)}</span>
            <button class="iconbtn iconbtn--light" data-act="edit" data-id="${r.id}" aria-label="Editar esta fila">${U.I.edit}</button>
            <button class="iconbtn iconbtn--danger" data-act="del" data-id="${r.id}" aria-label="Eliminar esta fila">${U.I.trash}</button>
          </div>`).join('')}
        </div>`).join('')}
      </div>
      ${idn.length ? `<div class="footer-bar" style="margin-top:auto"><button class="btn btn--outline-red btn--block" data-act="delIdn">Eliminar las ${idn.reduce((a, g) => a + g.rows.length - 1, 0)} copias idénticas</button></div>` : ''}`,
    {
      acts: {
        tab: (el) => { ui.dupTab = el.dataset.v; App.refresh(); },
        edit: (el) => { ui.returnTo = { id: el.dataset.id, h: '#/bd/duplicados' }; App.go('#/bd/edit/' + encodeURIComponent(el.dataset.id)); },
        del: async (el) => {
          const r = S.bd.rows.find((x) => x.id === el.dataset.id);
          if (!r) return;
          if (!(await U.confirm('Eliminar esta fila', `<span class="code">${U.esc(r.code)}</span> · ${U.esc(r.name)}`, 'Eliminar', true))) return;
          S.bd.rows = S.bd.rows.filter((x) => x.id !== r.id); changed(); U.toast('Fila eliminada'); App.refresh();
        },
        delIdn: async () => {
          const n = idn.reduce((a, g) => a + g.rows.length - 1, 0);
          if (!(await U.confirm('Eliminar copias idénticas', `Se borran ${n} filas repetidas y queda una de cada código.`, 'Eliminar', true))) return;
          const drop = new Set(idn.flatMap((g) => g.rows.slice(1).map((r) => r.id)));
          S.bd.rows = S.bd.rows.filter((r) => !drop.has(r.id)); changed(); U.toast(`${n} copias eliminadas`); App.refresh();
        }
      }
    });
  }

  window.BD = { openFor, invalidate: () => { cache = null; }, lookup, dupGroups, faltantes, screenList, screenEdit, screenFaltantes, screenDuplicados, UMS };
})();
