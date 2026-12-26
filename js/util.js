/* Utilidades compartidas. Todo cuelga de window.U */
(function () {
  'use strict';
  const U = {};

  U.esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  U.norm = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase().replace(/\s+/g, ' ');
  U.isBlank = (v) => v == null || String(v).trim() === '';
  U.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  U.round = (v, d = 3) => { const f = Math.pow(10, d); return Math.round((v + Number.EPSILON) * f) / f; };

  /* Código siempre como texto (sin perder ceros ni guiones). */
  U.code = (v) => {
    if (v == null) return '';
    if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
    return String(v).trim();
  };

  /* Número con formato es-PY: miles con punto, decimales con coma. */
  U.nf = (v, min = 0, max = 3) => {
    if (v == null || !Number.isFinite(v)) return '';
    return v.toLocaleString('es-PY', { minimumFractionDigits: min, maximumFractionDigits: max });
  };
  U.nf2 = (v) => U.nf(v, 2, 2);
  U.difCls = (d) => (d < 0 ? 'd-neg' : d > 0 ? 'd-pos' : 'd-zero');
  U.signed = (v, min = 0, max = 3) => (v > 0 ? '+' : v < 0 ? '−' : '') + U.nf(Math.abs(v), min, max);

  /* Lee lo que escribe el usuario: "0,5", "0.5", "1.234,5" o "1234.5". */
  /* Cantidad con cuenta: "12x25+3" = 303. Acepta x, X, × o * para multiplicar y + para sumar.
     Cada número se lee con U.parseNum (coma decimal). Devuelve { v, ex } o null si la cuenta está incompleta. */
  U.evalQty = (str) => {
    const t = String(str == null ? '' : str).replace(/\s/g, '').replace(/[xX×*]/g, '*');
    if (!t) return null;
    if (!/^[0-9.,]+([*+][0-9.,]+)*$/.test(t)) return null;
    let total = 0;
    for (const part of t.split('+')) {
      let p = 1;
      for (const f of part.split('*')) { const n = U.parseNum(f); if (!Number.isFinite(n)) return null; p *= n; }
      total += p;
    }
    return { v: U.round(total, 6), ex: /[*+]/.test(t) ? t.replace(/\*/g, 'x') : '' };
  };
  /* "1.500" es dudoso: puede ser mil quinientos o uno y medio. Un solo punto seguido de tres cifras.
     "0.500", "1.234,5" y "1.250.000" no tienen dudas. */
  const DUDA = /(^|[xX×*+])([1-9]\d{0,2})\.(\d{3})(?=$|[xX×*+])/g;
  U.dudoso = (str) => String(str == null ? '' : str).replace(/\s/g, '').search(DUDA) >= 0;
  // Reescribe la cuenta sin dudas: "mil" saca el punto y "dec" lo cambia por coma
  U.sinDuda = (str, modo) => String(str).replace(/\s/g, '').replace(DUDA, (m, a, b, c) => a + b + (modo === 'mil' ? '' : ',') + c);
  /* Si la cantidad del campo es dudosa, pregunta debajo del campo y devuelve true.
     Al elegir, corrige lo escrito y vuelve a intentar con "seguir". */
  U.preguntaPunto = (inp, seguir) => {
    const old = document.getElementById('askPunto');
    if (old) old.remove();
    if (!U.dudoso(inp.value)) return false;
    const op = (modo) => U.evalQty(U.sinDuda(inp.value, modo));
    const mil = op('mil'), dec = op('dec');
    if (!mil || !dec) return false;
    const box = document.createElement('div');
    box.id = 'askPunto'; box.className = 'askpunto'; box.setAttribute('role', 'group');
    box.innerHTML = `<b>Escribiste ${U.esc(inp.value.trim())}. ¿Cuánto es?</b><div class="row">
      <button type="button" class="on" data-m1="mil"><span class="mono">${U.nf(mil.v)}</span><span>el punto separa miles</span></button>
      <button type="button" data-m1="dec"><span class="mono">${U.nf(dec.v)}</span><span>el punto es una coma</span></button></div>`;
    (inp.closest('.row') || inp.closest('.field')).after(box);
    inp.addEventListener('input', () => box.remove(), { once: true });
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-m1]');
      if (!b) return;
      e.preventDefault(); e.stopPropagation();
      inp.value = U.sinDuda(inp.value, b.getAttribute('data-m1'));
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      seguir();
    });
    box.scrollIntoView({ block: 'nearest' });
    return true;
  };
  U.TXT_DUDA = 'Hay un punto: te pregunto al cargar';
  U.prettyEx = (ex) => String(ex).replace(/x/g, ' × ').replace(/\+/g, ' + ');
  // Fila de ayuda bajo el campo de cantidad: resultado en vivo y botones × y +
  U.exHelp = (extra) => `<div class="exhelp"><span class="exprev" id="exPrev">${extra || 'Podés escribir una cuenta: 12x25+3'}</span>
    <button type="button" class="exkey" data-act="exkey" data-v="x" aria-label="Multiplicar">×</button><button type="button" class="exkey" data-act="exkey" data-v="+" aria-label="Sumar">+</button></div>`;
  /* ---------- Observaciones (común a General, Herramentería y Cajas) ----------
     Una observación con cantidad puede sumarse o no a lo encontrado. Si suma, o.suma = true y hay una
     carga con el mismo o.id (en la carga, "oid") en el historial de suma: así el total sale de un solo lugar. */
  const oEl = (id) => document.getElementById(id);
  U.obsForm = {
    html: (isTon, um) => `<div class="row" style="align-items:flex-end">
        <label class="field grow">Cantidad${isTon ? ' (KG, se pasa a TON)' : um ? ' (' + U.esc(um) + ')' : ''} · opcional<input class="input input--big" id="oQ" inputmode="decimal" placeholder="Ej. 12x25+3" autocomplete="off" data-enter="add" data-in="oprev"></label>
        <button class="btn btn--teal" style="min-height:52px" data-act="add">${U.I.plus}Agregar</button>
      </div>
      ${U.exHelp('')}
      <label class="obssum"><input type="checkbox" id="oS" data-ch="osum"><span class="grow"><b>Sumar a la cantidad encontrada</b><span class="xs" id="oSt">Sin marcar, queda solo como dato</span></span></label>`,
    /* Resultado de la cuenta en vivo y cómo queda el total si se suma */
    update: (total, isTon) => {
      const v = oEl('oQ').value, q = U.evalQty(v), on = oEl('oS').checked;
      const p = oEl('exPrev');
      p.className = 'exprev' + (!v ? '' : q ? ' ok' : ' bad');
      const base = q && (q.ex ? `${U.prettyEx(q.ex)} = ${U.nf(q.v, 0, 3)}` : `= ${U.nf(q.v, 0, 3)}`);
      if (q && U.dudoso(v)) {
        p.className = 'exprev duda'; p.textContent = U.TXT_DUDA;
        oEl('oS').closest('.obssum').classList.toggle('on', on);
        oEl('oSt').textContent = on ? 'Se suma cuando elijas la cantidad' : 'Sin marcar, queda solo como dato';
        return;
      }
      p.textContent = !v ? 'Podés escribir una cuenta: 12x25+3' : !q ? 'Cuenta incompleta' : isTon ? `${base} kg = ${U.nf(q.v / 1000, 0, 6)} TON` : base;
      oEl('oS').closest('.obssum').classList.toggle('on', on);
      const fin = q && U.round((total || 0) + (isTon ? q.v / 1000 : q.v), 3);
      oEl('oSt').textContent = !on ? 'Sin marcar, queda solo como dato' : !q ? 'Falta la cantidad a sumar'
        : total == null ? `El total queda en ${U.nf(fin)}` : `El total pasa de ${U.nf(total)} a ${U.nf(fin)}`;
    },
    exkey: (el) => { const i = oEl('oQ'); i.value += el.dataset.v; i.dispatchEvent(new Event('input', { bubbles: true })); i.focus(); },
    /* Lee el formulario; devuelve la observación o null (y avisa qué falta) */
    read: (isTon) => {
      const text = oEl('oT').value.trim(), raw = oEl('oQ').value, suma = oEl('oS').checked;
      if (!text) { U.toast('Escribí la observación'); return null; }
      const q = U.evalQty(raw);
      if (!U.isBlank(raw) && !q) { U.toast('Ingresá una cantidad o una cuenta completa'); return null; }
      if (suma && !q) { U.toast('Falta la cantidad a sumar'); return null; }
      if (U.preguntaPunto(oEl('oQ'), () => App.acts.add())) return null;
      const o = { id: U.uid(), text, q: q ? q.v : null, at: Date.now() };
      if (q && isTon) { o.kg = q.v; o.q = U.round(q.v / 1000, 6); }
      if (q && q.ex) o.ex = q.ex;
      return { o, suma };
    },
    /* Redibuja sin perder lo que se estaba escribiendo */
    keep: (draw) => {
      const t = oEl('oT').value, q = oEl('oQ').value, s = oEl('oS').checked;
      draw();
      oEl('oT').value = t; oEl('oQ').value = q; oEl('oS').checked = s;
      oEl('oQ').dispatchEvent(new Event('input', { bubbles: true }));
    },
    toggle: (o, i) => (o.q == null || o.q < 0 ? '' : `<button class="obstog ${o.suma ? 'on' : ''}" data-act="tog" data-i="${i}" aria-pressed="${!!o.suma}">${o.suma ? '✓ Suma' : 'No suma'}</button>`),
    cuenta: (o, isTon) => (o.ex ? ` · Cuenta: ${U.esc(U.prettyEx(o.ex))}${isTon ? ' kg' : ''}` : ''),
    /* Carga que se agrega al historial de suma */
    entry: (o) => Object.assign({ v: o.q, at: Date.now(), oid: o.id, note: 'Observación: ' + o.text }, o.kg != null ? { kg: o.kg } : {}, o.ex ? { ex: o.ex } : {}),
    /* Total de las cargas que vienen de observaciones */
    total: (entries) => U.round((entries || []).reduce((a, e) => a + (e.oid ? e.v : 0), 0), 6),
    split: (v, ob) => (ob ? `Contado ${U.nf(U.round(v - ob, 6))} + OBS ${U.nf(ob)}` : '')
  };
  U.parseNum = (v) => {
    if (typeof v === 'number') return v;
    if (U.isBlank(v)) return NaN;
    let s = String(v).trim().replace(/\s/g, '');
    if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
    else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
    return Number(s);
  };
  /* Número leído desde Excel (puede venir como número o texto). */
  U.cellNum = (v, modo) => (typeof v === 'number' ? v : U.parseNum(modo && U.dudoso(v) ? U.sinDuda(v, modo) : v));
  /* Cantidades que vienen como texto con un punto dudoso ("1.500"): pregunta una sola vez cómo leerlas.
     dudas = [{ code, t }]. Devuelve 'mil', 'dec' o null si se cancela. */
  U.preguntaPuntoExcel = (dudas) => new Promise((res) => {
    let r = null;
    const n = dudas.length, v = (t, modo) => String(U.cellNum(t, modo)).replace('.', ',');
    U.modal(`<h3>${n === 1 ? '1 cantidad dudosa' : `${U.nf(n)} cantidades dudosas`}</h3>
      <div class="notice notice--warn">${n === 1 ? 'Viene' : 'Vienen'} en el Excel como texto con un punto. Elegí cómo leerlas. Se aplica a todas.</div>
      <button class="btn btn--dos" data-m="mil"><b>El punto separa miles</b><span>${U.esc(dudas[0].t)} se lee ${v(dudas[0].t, 'mil')}</span></button>
      <button class="btn btn--dos" data-m="dec"><b>El punto es una coma</b><span>${U.esc(dudas[0].t)} se lee ${v(dudas[0].t, 'dec')}</span></button>
      <table class="mini">${dudas.slice(0, 8).map((d) => `<tr><td><span class="code">${U.esc(d.code)}</span></td><td class="num">${U.esc(d.t)}</td></tr>`).join('')}</table>
      ${n > 8 ? `<div class="xs muted">… y ${U.nf(n - 8)} más.</div>` : ''}
      <button class="btn" data-m="cancel">Cancelar la importación</button>`, (a) => { r = a; });
    const m = document.getElementById('modal');
    const obs = new MutationObserver(() => { if (m.hidden) { obs.disconnect(); res(r); } });
    obs.observe(m, { attributes: true, attributeFilter: ['hidden'] });
  });

  U.natCmp = (a, b) => String(a).localeCompare(String(b), 'es', { numeric: true, sensitivity: 'base' });

  /* Orden de 4 estados: Código ↑, Código ↓, Nombre A→Z, Nombre Z→A */
  U.SORTS = [
    { label: 'Código ↑', key: 'code', dir: 1 },
    { label: 'Código ↓', key: 'code', dir: -1 },
    { label: 'Nombre A→Z', key: 'name', dir: 1 },
    { label: 'Nombre Z→A', key: 'name', dir: -1 }
  ];
  U.sortBy = (arr, idx, getCode = (x) => x.code, getName = (x) => x.name) => {
    const m = U.SORTS[idx || 0];
    const get = m.key === 'code' ? getCode : getName;
    return arr.slice().sort((a, b) => m.dir * U.natCmp(get(a), get(b)) || U.natCmp(getCode(a), getCode(b)));
  };

  U.matches = (q, ...fields) => {
    if (!q) return true;
    const nq = U.norm(q);
    return fields.some((f) => U.norm(f).indexOf(nq) >= 0);
  };

  U.MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  U.monthName = (d = new Date()) => U.MESES[d.getMonth()] + ' ' + d.getFullYear();
  U.fmtDate = (ts) => { if (!ts) return ''; const d = new Date(ts); return d.toLocaleDateString('es-PY', { day: '2-digit', month: '2-digit', year: 'numeric' }); };
  U.fmtDateTime = (ts) => { if (!ts) return ''; const d = new Date(ts); return U.fmtDate(ts) + ' ' + d.toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' }); };
  U.stamp = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };

  /* ---------- Íconos ---------- */
  const sv = (p, w = 20, sw = 2) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  U.I = {
    back: sv('<path d="M15 18l-6-6 6-6"/>'),
    chev: sv('<path d="M9 6l6 6-6 6"/>', 18),
    search: sv('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>', 18),
    edit: sv('<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>', 18),
    trash: sv('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', 18),
    plus: sv('<path d="M12 5v14M5 12h14"/>', 18, 2.4),
    check: sv('<path d="M5 12l5 5L20 7"/>', 18, 2.6),
    up: sv('<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>', 20, 2.2),
    down: sv('<path d="M12 4v12M7 11l5 5 5-5M5 20h14"/>', 20, 2.2),
    close: sv('<path d="M6 6l12 12M18 6L6 18"/>', 18, 2.2),
    move: sv('<path d="M5 12h14M13 6l6 6-6 6"/>', 18),
    undo: sv('<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-3"/>', 18)
  };
  U.LOGO = `<svg width="60" height="60" viewBox="0 0 100 100" fill="none" stroke-width="7" stroke-linecap="round" role="img" aria-label="Logo Pamplona" style="flex-shrink:0">
<g stroke="#F39A2B"><circle cx="27" cy="27" r="11"/><path d="M16 27V48"/></g>
<g stroke="#8A8C8E"><circle cx="73" cy="27" r="11"/><path d="M52 16H73"/></g>
<g stroke="#6DB38A"><circle cx="73" cy="73" r="11"/><path d="M84 73V52"/></g>
<g stroke="#1E9BD7"><circle cx="27" cy="73" r="11"/><path d="M48 84H27"/></g></svg>`;

  /* ---------- Toast y modales ---------- */
  let toastT;
  U.toast = (msg, ms = 2400) => {
    const t = document.getElementById('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms);
  };

  U.modal = (html, onAction) => {
    const m = document.getElementById('modal');
    m.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="sheet__grip"></div>${html}</div>`;
    m.hidden = false;
    const close = () => { m.hidden = true; m.innerHTML = ''; m.onclick = null; };
    m.onclick = (e) => {
      if (e.target === m) { close(); return; }
      const b = e.target.closest('[data-m]');
      if (!b) return;
      const act = b.getAttribute('data-m');
      if (act === 'cancel') { close(); return; }
      const keep = onAction && onAction(act, m, b);
      if (keep !== true) close();
    };
    const f = m.querySelector('input,textarea,select');
    if (f) setTimeout(() => f.focus(), 60);
    return { close, el: m };
  };

  U.confirm = (title, text, okLabel = 'Confirmar', danger = false) => new Promise((res) => {
    let done = false;
    U.modal(`<h3>${U.esc(title)}</h3>${text ? `<div class="small muted" style="line-height:1.5">${text}</div>` : ''}
      <div class="row"><button class="btn grow" data-m="cancel">Cancelar</button>
      <button class="btn grow ${danger ? 'btn--red' : 'btn--dark'}" data-m="ok">${U.esc(okLabel)}</button></div>`,
    (a) => { if (a === 'ok') { done = true; res(true); } });
    const m = document.getElementById('modal');
    const obs = new MutationObserver(() => { if (m.hidden) { obs.disconnect(); if (!done) res(false); } });
    obs.observe(m, { attributes: true, attributeFilter: ['hidden'] });
  });

  U.prompt = (title, label, value = '', okLabel = 'Guardar') => new Promise((res) => {
    let done = false;
    U.modal(`<h3>${U.esc(title)}</h3>
      <label class="field">${U.esc(label)}<input class="input" id="mPrompt" value="${U.esc(value)}"></label>
      <div class="row"><button class="btn grow" data-m="cancel">Cancelar</button><button class="btn btn--dark grow" data-m="ok">${U.esc(okLabel)}</button></div>`,
    (a, m) => { if (a === 'ok') { done = true; res(m.querySelector('#mPrompt').value.trim()); } });
    const m = document.getElementById('modal');
    m.querySelector('#mPrompt').addEventListener('keydown', (e) => { if (e.key === 'Enter') m.querySelector('[data-m="ok"]').click(); });
    const obs = new MutationObserver(() => { if (m.hidden) { obs.disconnect(); if (!done) res(null); } });
    obs.observe(m, { attributes: true, attributeFilter: ['hidden'] });
  });

  /* ---------- Archivos ---------- */
  U.pickFile = (accept = '.xlsx,.xls') => new Promise((res) => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept; i.style.display = 'none';
    i.onchange = () => { const f = i.files && i.files[0]; document.body.removeChild(i); res(f || null); };
    document.body.appendChild(i); i.click();
  });
  U.readXlsx = (file) => file.arrayBuffer().then((buf) => XLSX.read(buf, { type: 'array' }));
  U.rows = (ws) => XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: false });

  U.saveWorkbook = (wb, fileName) => {
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    return U.saveBlob(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName);
  };
  /* Cargar una librería del directorio vendor solo cuando hace falta */
  U.loadScript = (src) => new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('No se pudo cargar ' + src));
    document.head.appendChild(s);
  });
  // Devuelve false si la persona cancela al elegir dónde compartirlo
  U.saveBlob = async (blob, fileName) => {
    try {
      const file = new File([blob], fileName, { type: blob.type });
      const mobile = /iphone|ipad|ipod|android/i.test(navigator.userAgent);
      if (mobile && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: fileName });
        return true;
      }
    } catch (e) { if (e && e.name === 'AbortError') return false; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = fileName; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
    return true;
  };

  /* Hoja con anchos de columna razonables */
  U.sheet = (aoa, widths) => {
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    if (widths) ws['!cols'] = widths.map((w) => ({ wch: w }));
    return ws;
  };

  window.U = U;
})();
