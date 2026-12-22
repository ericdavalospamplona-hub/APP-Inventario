/* Router, encabezados y pantalla de inicio */
(function () {
  'use strict';
  const view = document.getElementById('view');
  const App = { acts: {}, ins: {}, chs: {}, scroll: {}, pendingRestore: false, cur: '' };

  /* Botón X en cada buscador: borra todo lo escrito de un toque */
  function addSearchClear(root) {
    root.querySelectorAll('.search input').forEach((inp) => {
      if (inp.parentNode.querySelector('.searchx')) return;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'searchx'; b.setAttribute('aria-label', 'Borrar búsqueda'); b.textContent = '×';
      b.hidden = !inp.value;
      b.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true })); b.hidden = true; inp.focus();
      });
      inp.addEventListener('input', () => { b.hidden = !inp.value; });
      inp.after(b);
    });
  }
  App.render = (html, opts = {}) => {
    App.acts = opts.acts || {};
    App.ins = opts.ins || {};
    App.chs = opts.chs || {};
    view.innerHTML = html;
    addSearchClear(view);
    if (App.pendingRestore && App.scroll[App.cur] != null) {
      const y = App.scroll[App.cur];
      requestAnimationFrame(() => window.scrollTo(0, y));
    } else {
      window.scrollTo(0, 0);
    }
    App.pendingRestore = false;
    if (opts.after) opts.after(view);
  };

  /* Re-dibuja sin mover el scroll (para listas que cambian por filtros) */
  App.refresh = () => { const y = window.scrollY; route(true); requestAnimationFrame(() => window.scrollTo(0, y)); };

  App.go = (h) => { if (location.hash === h) route(); else location.hash = h; };
  App.back = (h) => { App.pendingRestore = true; App.go(h); };

  App.hdr = (o) => `
    <header class="hdr">
      ${o.back ? `<a class="iconbtn" href="${o.back}" aria-label="Volver" ${o.restore ? 'data-act="__back" data-h="' + o.back + '"' : ''}>${U.I.back}</a>` : ''}
      <div class="hdr__txt">
        ${o.kicker ? `<div class="hdr__kicker">${o.kicker}</div>` : ''}
        <div class="hdr__title">${o.title}</div>
        ${o.sub ? `<div class="hdr__sub">${o.sub}</div>` : ''}
      </div>
      ${o.right || ''}
    </header>`;

  App.progressThin = (done, total) => `<div class="progress-thin"><div style="width:${total ? Math.round(done / total * 100) : 0}%"></div></div>`;

  /* ---------- Eventos delegados ---------- */
  view.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || !view.contains(el)) return;
    const a = el.getAttribute('data-act');
    if (a === '__back') { e.preventDefault(); App.back(el.getAttribute('data-h')); return; }
    if (a === '__go') { e.preventDefault(); App.go(el.getAttribute('data-h')); return; }
    if (a === '__bdedit') { e.preventDefault(); BD.openFor(el.getAttribute('data-code'), el.getAttribute('data-name'), location.hash); return; }
    const fn = App.acts[a];
    if (fn) { e.preventDefault(); fn(el, e); }
  });
  view.addEventListener('input', (e) => {
    const el = e.target.closest('[data-in]');
    if (!el) return;
    const fn = App.ins[el.getAttribute('data-in')];
    if (fn) fn(el, e);
  });
  view.addEventListener('change', (e) => {
    const el = e.target.closest('[data-ch]');
    if (!el) return;
    const fn = App.chs[el.getAttribute('data-ch')];
    if (fn) fn(el, e);
  });
  view.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const el = e.target.closest('[data-enter]');
    if (!el) return;
    e.preventDefault();
    const fn = App.acts[el.getAttribute('data-enter')];
    if (fn) fn(el, e);
  });

  /* ---------- Compartir app (solo el link) ---------- */
  const SHARE_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>';
  function appLink() { return location.href.split('#')[0].split('?')[0].replace(/index\.html$/, ''); }
  async function shareApp() {
    const url = appLink();
    const text = 'Inventario Pamplona: abrí este link en Safari (iPhone) o Chrome (Android) y tocá "Agregar a pantalla de inicio".';
    if (navigator.share) {
      try { await navigator.share({ title: 'Inventario Pamplona', text, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    window.open('https://wa.me/?text=' + encodeURIComponent(text + ' ' + url), '_blank');
  }

  /* ---------- Inicio ---------- */
  function home() {
    const st = (key) => {
      const a = S[key].active;
      if (!a) return 'Sin inventario activo';
      const p = INV.progress(a);
      return `Activo: ${U.esc(a.name)} · ${U.nf(p.done)} / ${U.nf(p.total)} contados`;
    };
    const cj = S.cajas.active;
    const cst = cj ? (() => { const p = CAJ.progress(cj); return `Activo: ${U.esc(cj.name)} · ${U.nf(p.done)} / ${U.nf(p.total)} líneas`; })() : 'Sin inventario activo';
    const falt = BD.faltantes().length;
    const dup = BD.dupGroups().length;
    const mods = [
      { tag: 'GEN', name: 'Inventario General', desc: 'Sectores del Excel del ERP (A–E)', status: st('inv:gen'), h: '#/gen' },
      { tag: 'HER', name: 'Inventario Herramentería', desc: 'Conteo por estante', status: st('inv:her'), h: '#/her' },
      { tag: 'CAJ', name: 'Inventario - Cajas', desc: 'Cajas de etiquetas · nombres editables', status: cst, h: '#/cajas' },
      { tag: 'BD', name: 'Base de Datos', desc: 'Código · Nombre · Unidad de medida', status: `${U.nf(S.bd.rows.length)} artículos · ${falt} faltantes · ${dup} duplicados`, h: '#/bd' }
    ];
    App.render(`
      <header class="hdr hdr--home">
        <div class="hdr__txt">
          <div class="hdr__kicker">Pamplona</div>
          <div class="hdr__title">Inventario</div>
          <div class="hdr__sub">Funciona sin conexión · datos en este teléfono</div>
        </div>
        ${U.LOGO}
      </header>
      <div class="pad stack">
        ${mods.map((m) => `
          <a class="navcard" href="${m.h}">
            <div class="navcard__tag">${m.tag}</div>
            <div class="grow"><div class="navcard__name">${m.name}</div><div class="navcard__desc">${m.desc}</div><div class="navcard__status">${m.status}</div></div>
            ${U.I.chev}
          </a>`).join('')}
      </div>
      <div class="pad" style="margin-top:auto;padding-bottom:calc(16px + var(--safe-bottom))">
        <button class="btn btn--block" data-act="share" style="border-color:#25D366;color:#128C7E">${SHARE_ICON}Compartir app</button>
        <div class="xs muted" style="text-align:center;margin-top:8px">Versión 2.8 · Comparte solo el link de instalación (sin datos)</div>
      </div>`, { acts: { share: shareApp } });
  }

  /* ---------- Rutas ---------- */
  const routes = [
    [/^$/, home],
    [/^bd$/, () => BD.screenList()],
    [/^bd\/nuevo$/, () => BD.screenEdit(null)],
    [/^bd\/edit\/(.+)$/, (m) => BD.screenEdit(decodeURIComponent(m[1]))],
    [/^bd\/faltantes$/, () => BD.screenFaltantes()],
    [/^bd\/duplicados$/, () => BD.screenDuplicados()],
    [/^(gen|her)$/, (m) => INV.screenMenu(m[1])],
    [/^(gen|her)\/io$/, (m) => INV.screenIO(m[1])],
    [/^gen\/sectores$/, () => INV.screenSectores()],
    [/^her\/estantes$/, () => INV.screenEstantes()],
    [/^(gen|her)\/s\/([^/]+)$/, (m) => INV.screenModo(m[1], decodeURIComponent(m[2]))],
    [/^(gen|her)\/s\/([^/]+)\/u\/([^/]+)$/, (m) => INV.screenList(m[1], decodeURIComponent(m[2]), decodeURIComponent(m[3]))],
    [/^(gen|her)\/s\/([^/]+)\/u\/([^/]+)\/agregar$/, (m) => INV.screenAgregar(m[1], decodeURIComponent(m[2]), decodeURIComponent(m[3]))],
    [/^(gen|her)\/l\/([^/]+)\/suma$/, (m) => INV.screenSuma(m[1], decodeURIComponent(m[2]))],
    [/^(gen|her)\/l\/([^/]+)\/obs$/, (m) => INV.screenObs(m[1], decodeURIComponent(m[2]))],
    [/^(gen|her)\/resumen$/, (m) => INV.screenResumen(m[1])],
    [/^cajas$/, () => CAJ.screenMenu()],
    [/^cajas\/io$/, () => CAJ.screenIO()],
    [/^cajas\/lista$/, () => CAJ.screenBoxes()],
    [/^cajas\/caja\/([^/]+)$/, (m) => CAJ.screenBox(decodeURIComponent(m[1]))],
    [/^cajas\/caja\/([^/]+)\/agregar$/, (m) => CAJ.screenAgregar(decodeURIComponent(m[1]))],
    [/^cajas\/obs\/([^/]+)$/, (m) => CAJ.screenObs(decodeURIComponent(m[1]))],
    [/^cajas\/suma\/([^/]+)$/, (m) => CAJ.screenSuma(decodeURIComponent(m[1]))],
    [/^cajas\/mover\/([^/]+)$/, (m) => CAJ.screenMove(decodeURIComponent(m[1]))],
    [/^cajas\/resumen$/, () => CAJ.screenResumen()]
  ];

  function route(isRefresh) {
    const h = location.hash.replace(/^#\/?/, '');
    if (!isRefresh && App.cur !== h) App.scroll[App.cur] = window.scrollY;
    App.cur = h;
    for (const [re, fn] of routes) {
      const m = h.match(re);
      if (m) {
        try { fn(m); } catch (err) { console.error(err); App.render(`${App.hdr({ back: '#/', title: 'Error' })}<div class="pad"><div class="notice notice--bad">Ocurrió un error: ${U.esc(err.message)}</div></div>`); }
        return;
      }
    }
    location.hash = '#/';
  }
  App.route = route;

  window.App = App;
  window.addEventListener('hashchange', () => route());

  DB.load().then(() => route());

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
