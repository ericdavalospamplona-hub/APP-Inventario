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
  U.prettyEx = (ex) => String(ex).replace(/x/g, ' × ').replace(/\+/g, ' + ');
  // Fila de ayuda bajo el campo de cantidad: resultado en vivo y botones × y +
  U.exHelp = (extra) => `<div class="exhelp"><span class="exprev" id="exPrev">${extra || 'Podés escribir una cuenta: 12x25+3'}</span>
    <button type="button" class="exkey" data-act="exkey" data-v="x" aria-label="Multiplicar">×</button><button type="button" class="exkey" data-act="exkey" data-v="+" aria-label="Sumar">+</button></div>`;
  U.parseNum = (v) => {
    if (typeof v === 'number') return v;
    if (U.isBlank(v)) return NaN;
    let s = String(v).trim().replace(/\s/g, '');
    if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
    else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
    return Number(s);
  };
  /* Número leído desde Excel (puede venir como número o texto). */
  U.cellNum = (v) => (typeof v === 'number' ? v : U.parseNum(v));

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
  U.saveBlob = async (blob, fileName) => {
    try {
      const file = new File([blob], fileName, { type: blob.type });
      const mobile = /iphone|ipad|ipod|android/i.test(navigator.userAgent);
      if (mobile && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: fileName });
        return;
      }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = fileName; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
  };

  /* Hoja con anchos de columna razonables */
  U.sheet = (aoa, widths) => {
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    if (widths) ws['!cols'] = widths.map((w) => ({ wch: w }));
    return ws;
  };

  window.U = U;
})();
