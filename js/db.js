/* Almacenamiento en el teléfono (IndexedDB). Todo el estado vive en memoria (window.S)
   y se guarda por partes: bd, sectores, inv:gen, inv:her, cajas. */
(function () {
  'use strict';
  const DB_NAME = 'inventario-pamplona';
  const STORE = 'kv';
  let dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function get(key) {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      t.onsuccess = () => res(t.result);
      t.onerror = () => rej(t.error);
    });
  }
  async function put(key, val) {
    const db = await open();
    return new Promise((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(val, key);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  }

  /* Nombres de sector sugeridos (columna F "Referencia" del Excel de ejemplo). Editables. */
  const DEFAULT_SECTORES = {
    DCEN2: 'Clisé Bolsa',
    DELG002: 'Químicos - Dpto. Externo',
    DESUC: 'Sucursal',
    DICC001: 'Control de Calidad',
    DICO001: 'Químicos',
    DILB001: 'Laboratorio',
    DILG001: 'Productos Terminados',
    DILG002: 'Logística',
    DILG003: 'Sin Movimiento',
    DIPQ001: 'Químicos',
    DIPR001: 'Producción',
    DRCH001: 'Rechazados',
    DRET001: 'Retenidos',
    TANQ001: 'Combustible'
  };

  const KEYS = ['bd', 'sectores', 'inv:gen', 'inv:her', 'cajas'];
  const S = {
    bd: { rows: [] },                 // {id, code, name, um, m2tipo, ancho}
    sectores: Object.assign({}, DEFAULT_SECTORES),
    'inv:gen': { active: null, history: [] },
    'inv:her': { active: null, history: [] },
    cajas: { active: null }
  };

  const timers = {};
  function save(key) {
    clearTimeout(timers[key]);
    timers[key] = setTimeout(() => {
      put(key, S[key]).catch((e) => { console.error(e); U.toast('No se pudo guardar en el teléfono'); });
    }, 250);
  }
  function saveNow(key) { clearTimeout(timers[key]); return put(key, S[key]); }

  async function load() {
    for (const k of KEYS) {
      try {
        const v = await get(k);
        if (v !== undefined) S[k] = v;
      } catch (e) { console.error(e); }
    }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }

  /* Guardar todo al salir/ocultar la app */
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') KEYS.forEach((k) => { if (timers[k]) saveNow(k); });
  });

  window.S = S;
  window.DB = { load, save, saveNow };
})();
