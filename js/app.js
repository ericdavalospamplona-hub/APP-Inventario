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

  /* ---------- Copia de seguridad ----------
     Un archivo de texto con todo lo guardado. Sale como .txt porque así se puede compartir
     por WhatsApp o guardar en Drive desde cualquier teléfono. */
  const COPIA_APP = 'inventario-pamplona', COPIA_KEYS = ['bd', 'sectores', 'inv:gen', 'inv:her', 'cajas'];
  const contados = (d) => ['inv:gen', 'inv:her'].reduce((a, k) => a + (d[k].active ? INV.progress(d[k].active).done : 0), 0) + (d.cajas.active ? CAJ.progress(d.cajas.active).done : 0);

  // Cargas y observaciones hechas después de una fecha, en los inventarios activos
  function cargasDesde(ts) {
    let n = 0;
    const cuenta = (l) => { for (const e of l || []) if (e.at && e.at > ts) n++; };
    for (const k of ['inv:gen', 'inv:her']) {
      const a = S[k].active;
      if (a) { Object.values(a.counts || {}).forEach((c) => cuenta(c.entries)); Object.values(a.obs || {}).forEach(cuenta); }
    }
    const c = S.cajas.active;
    if (c) { c.lines.forEach((l) => cuenta(l.sums)); Object.values(c.obs || {}).forEach(cuenta); }
    return n;
  }
  function copiaTxt() {
    const ts = S.meta.copia, n = cargasDesde(ts || 0);
    return { n, txt: `${ts ? 'Última copia: ' + U.fmtDateTime(ts) : 'Todavía no hiciste ninguna copia'}${n ? ` · ${U.nf(n)} ${n === 1 ? 'carga' : 'cargas'}${ts ? ' desde entonces' : ' sin copia'}` : ''}` };
  }

  async function guardarCopia() {
    const at = Date.now(), data = {};
    COPIA_KEYS.forEach((k) => { data[k] = S[k]; });
    const hora = new Date(at).toTimeString().slice(0, 5).replace(':', '');
    const blob = new Blob([JSON.stringify({ app: COPIA_APP, formato: 1, fecha: at, data })], { type: 'text/plain' });
    if (!(await U.saveBlob(blob, `Copia_Inventario_${U.stamp()}_${hora}.txt`))) { U.toast('Copia cancelada'); return false; }
    S.meta.copia = at; DB.save('meta');
    U.toast('Copia lista: fijate que el archivo haya quedado guardado', 3600);
    return true;
  }

  /* Revisa que el archivo sea una copia sana antes de usarlo. Devuelve la copia o null. */
  function leerCopia(txt) {
    let c;
    try { c = JSON.parse(txt); } catch (e) { return null; }
    const obj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
    const id = (x) => typeof x === 'string' && /^[\w-]+$/.test(x);
    const num = (x) => x == null || (typeof x === 'number' && Number.isFinite(x));
    const cargas = (l) => Array.isArray(l) && l.every((e) => obj(e) && ['v', 'kg', 'w', 'm2', 'ml', 'b', 'len', 'at', 'q'].every((k) => num(e[k])));
    const mapa = (m) => m == null || (obj(m) && Object.values(m).every(cargas));
    const inv = (i) => obj(i) && id(i.id) && typeof i.name === 'string' && Array.isArray(i.lines) && i.lines.every((l) => obj(l) && typeof l.id === 'string' && typeof l.code === 'string' && Number.isFinite(l.sys) && num(l.nUbic)) &&
      obj(i.counts) && Object.values(i.counts).every((x) => obj(x) && cargas(x.entries)) && obj(i.obs) && mapa(i.obs);
    const caj = (i) => obj(i) && typeof i.name === 'string' && Array.isArray(i.boxes) && i.boxes.every((b) => obj(b) && typeof b.id === 'string' && typeof b.name === 'string') &&
      Array.isArray(i.moves) && i.moves.every((m) => obj(m) && Number.isFinite(m.qty) && Number.isFinite(m.sysMoved)) && mapa(i.obs) &&
      Array.isArray(i.lines) && i.lines.every((l) => obj(l) && id(l.id) && typeof l.code === 'string' && Number.isFinite(l.sys) && num(l.found) && (l.sums == null || cargas(l.sums)) && i.boxes.some((b) => b.id === l.box));
    const mod = (m) => obj(m) && (m.active == null || inv(m.active)) && (m.history == null || (Array.isArray(m.history) && m.history.every(inv)));
    const d = obj(c) && c.app === COPIA_APP && c.formato === 1 && Number.isFinite(c.fecha) && obj(c.data) ? c.data : null;
    const ok = d && obj(d.bd) && Array.isArray(d.bd.rows) && d.bd.rows.every((r) => obj(r) && id(r.id) && typeof r.code === 'string' && num(r.ancho) && (!r.m2tipo || /^[ABC]$/.test(r.m2tipo))) &&
      obj(d.sectores) && Object.values(d.sectores).every((v) => typeof v === 'string') && mod(d['inv:gen']) && mod(d['inv:her']) && obj(d.cajas) && (d.cajas.active == null || caj(d.cajas.active));
    return ok ? c : null;
  }

  async function recuperarCopia() {
    const f = await U.pickFile('.txt,.json,text/plain,application/json');
    if (!f) return;
    let c = null;
    try { c = leerCopia(await f.text()); } catch (e) { /* se avisa abajo */ }
    if (!c) {
      U.modal(`<h3>No es una copia de esta app</h3><div class="notice notice--bad">“${U.esc(f.name)}” no es una copia de seguridad, o está dañada. No se cambió nada.</div><button class="btn btn--dark" data-m="cancel">Entendido</button>`);
      return;
    }
    const leido = DB.ready !== false, enCopia = contados(c.data), ahora = leido ? contados(S) : 0, menos = ahora - enCopia;
    U.modal(`<h3>¿Recuperar esta copia?</h3><div class="small muted">${U.esc(f.name)}</div>
      <table class="mini">
        <tr><td><b>En la copia</b> · ${U.fmtDateTime(c.fecha)}</td><td class="num">${U.nf(enCopia)} contados</td></tr>
        <tr><td>Base de Datos de la copia</td><td class="num">${U.nf(c.data.bd.rows.length)} artículos</td></tr>
        ${leido ? `<tr><td><b>En este teléfono</b> · ahora</td><td class="num">${U.nf(ahora)} contados</td></tr>
        <tr><td>Base de Datos del teléfono</td><td class="num">${U.nf(S.bd.rows.length)} artículos</td></tr>` : ''}
      </table>
      <div class="notice notice--bad">Reemplaza <b>todo</b> lo que hay en este teléfono${leido ? (menos > 0 ? `, y la copia tiene ${U.nf(menos)} ${menos === 1 ? 'código contado' : 'códigos contados'} menos` : '') : ', incluso lo que ahora no se puede leer'}. No se puede deshacer.</div>
      ${leido ? '<button class="btn btn--green" data-m="guardar">Guardar lo actual antes</button>' : ''}
      <div class="row"><button class="btn grow" data-m="cancel">Cancelar</button><button class="btn btn--red grow" data-m="go">Reemplazar</button></div>`,
    (a) => {
      if (a === 'guardar') { guardarCopia(); return true; }
      if (a !== 'go') return;
      const data = { meta: { copia: c.fecha } };
      COPIA_KEYS.forEach((k) => { data[k] = c.data[k]; });
      DB.replaceAll(data).then(() => {
        BD.invalidate();
        U.toast('Copia recuperada: ' + U.fmtDateTime(c.fecha), 3600);
        App.go('#/');
      }).catch((e) => { console.error(e); U.toast('No se pudo recuperar la copia. No se cambió nada.', 3600); });
    });
  }

  function screenCopia() {
    const e = copiaTxt();
    App.render(`
      <div class="top">${App.hdr({ back: '#/', kicker: 'Inicio', title: 'Copia de seguridad' })}</div>
      <div class="pad stack">
        <div class="card stack-s">
          <h2>Guardar copia</h2>
          <div class="small muted">Un solo archivo con todo: General, Herramentería, Cajas, Base de Datos y observaciones. Mandátelo por WhatsApp o guardalo en Archivos o Drive.</div>
          <div class="small bold" style="color:${e.n ? '#7A4F00' : 'var(--teal)'}">${e.txt}</div>
          <button class="btn btn--green" data-act="guardar">${U.I.down}Guardar copia ahora</button>
        </div>
        <div class="card stack-s">
          <h2>Recuperar copia</h2>
          <div class="small muted">Para volver atrás o seguir el conteo en otro teléfono. Antes de reemplazar, te muestra qué tiene y pide confirmar.</div>
          <button class="btn" data-act="recuperar">${U.I.up}Elegir archivo de copia</button>
        </div>
      </div>`, { acts: { guardar: async () => { if (await guardarCopia()) App.refresh(); }, recuperar: recuperarCopia } });
  }

  /* No se pudieron leer los datos: no se deja cargar ni guardar hasta poder leerlos */
  function screenFalla() {
    App.render(`
      <header class="hdr hdr--home"><div class="hdr__txt"><div class="hdr__kicker">Pamplona</div><div class="hdr__title">Inventario</div></div>${U.LOGO}</header>
      <div class="pad stack">
        <div class="card stack" style="border-color:var(--red)">
          <h2 style="color:var(--red-dark);margin:0;font-size:19px">No se pudieron leer tus datos</h2>
          <div>La app no borró nada. Hasta poder leerlos, no te deja cargar ni guardar, para no reemplazar tu conteo.</div>
          <button class="btn btn--dark" data-act="otra">Reintentar</button>
          <button class="btn" data-act="recuperar">Recuperar una copia guardada</button>
        </div>
        <div class="small muted" style="line-height:1.5"><b style="color:var(--ink)">Si sigue sin abrir:</b> cerrá la app del todo y volvé a abrirla. No la desinstales ni borres los datos del navegador, porque ahí está tu inventario.</div>
      </div>`, {
      acts: {
        otra: async (el) => {
          el.disabled = true; el.textContent = 'Leyendo…';
          const ok = await DB.load();
          if (ok) { BD.invalidate(); U.toast('Datos leídos: tu inventario está como lo dejaste'); } else U.toast('Todavía no se pueden leer');
          route();
        },
        recuperar: recuperarCopia
      }
    });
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
    const cop = copiaTxt();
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
        ${cop.n >= 100 ? `<div class="notice notice--warn" style="margin-bottom:8px"><b>Conviene guardar una copia.</b> ${cop.txt}.</div>` : ''}
        <a class="btn btn--block" href="#/copia" style="margin-bottom:8px">${U.I.down}Copia de seguridad</a>
        <button class="btn btn--block" data-act="share" style="border-color:#25D366;color:#128C7E">${SHARE_ICON}Compartir app</button>
        <div class="xs muted" style="text-align:center;margin-top:8px">Versión 2.10 · Comparte solo el link de instalación (sin datos)</div>
      </div>`, { acts: { share: shareApp } });
  }

  /* ---------- Rutas ---------- */
  const routes = [
    [/^$/, home],
    [/^copia$/, screenCopia],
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

  let cargado = false; // pasa a true cuando terminó el primer intento de leer los datos
  function route(isRefresh) {
    const h = location.hash.replace(/^#\/?/, '');
    if (!isRefresh && App.cur !== h) App.scroll[App.cur] = window.scrollY;
    App.cur = h;
    if (DB.ready === false) { if (cargado) screenFalla(); return; }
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

  DB.load().then(() => { cargado = true; route(); });

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
