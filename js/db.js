/* Almacenamiento en el teléfono (IndexedDB). Todo el estado vive en memoria (window.S)
   y se guarda por partes: bd, sectores, inv:gen, inv:her, cajas, meta.
   Si al abrir no se puede leer alguna parte, DB.ready queda en false y no se guarda nada:
   así un inventario que no se pudo leer nunca se reemplaza por uno vacío. */
(function () {
  'use strict';
  const DB_NAME = 'inventario-pamplona';
  const STORE = 'kv';
  let dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      // En iPhone a veces la base no contesta: después de 10 s se toma como falla y se puede reintentar
      const t = setTimeout(() => rej(new Error('El teléfono no respondió')), 10000);
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => { clearTimeout(t); r.result.onclose = () => { dbp = null; }; res(r.result); };
      r.onerror = () => { clearTimeout(t); rej(r.error); };
    });
    dbp.catch(() => { dbp = null; });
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
  // Guarda una o varias partes juntas: o entran todas, o no cambia ninguna
  async function putAll(obj) {
    const db = await open();
    return new Promise((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite');
      for (const k of Object.keys(obj)) tx.objectStore(STORE).put(obj[k], k);
      tx.oncomplete = () => res();
      tx.onerror = tx.onabort = () => rej(tx.error || new Error('No se pudo guardar'));
    });
  }
  // Si se cortó la conexión con la base (pasa al volver a la app), reconecta y prueba una vez más
  const put = (key, val) => putAll({ [key]: val }).catch(() => { dbp = null; return putAll({ [key]: val }); });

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

  const KEYS = ['bd', 'sectores', 'inv:gen', 'inv:her', 'cajas', 'meta'];
  const S = {
    bd: { rows: [] },                 // {id, code, name, um, m2tipo, ancho}
    sectores: Object.assign({}, DEFAULT_SECTORES),
    'inv:gen': { active: null, history: [] },
    'inv:her': { active: null, history: [] },
    cajas: { active: null },
    meta: { copia: null }             // copia: fecha de la última copia de seguridad
  };

  const timers = {};
  function save(key) {
    if (!DB.ready) { U.toast('No se guardó: primero hay que poder leer tus datos'); return; }
    clearTimeout(timers[key]);
    timers[key] = setTimeout(() => {
      put(key, S[key]).catch((e) => { console.error(e); U.toast('No se pudo guardar en el teléfono'); });
    }, 250);
  }
  function saveNow(key) {
    clearTimeout(timers[key]);
    return DB.ready ? put(key, S[key]) : Promise.reject(new Error('Datos sin leer'));
  }

  // Lee todo antes de tocar la memoria. Devuelve true si se pudo leer todo.
  async function load() {
    const got = {};
    try {
      for (const k of KEYS) { const v = await get(k); if (v !== undefined) got[k] = v; }
    } catch (e) { console.error(e); dbp = null; DB.ready = false; return false; }
    Object.assign(S, got);
    DB.ready = true;
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    return true;
  }

  /* Reemplaza todo por una copia de seguridad */
  async function replaceAll(data) {
    KEYS.forEach((k) => clearTimeout(timers[k]));
    await putAll(data);
    Object.assign(S, data);
    DB.ready = true;
  }

  /* Guardar todo al salir/ocultar la app */
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') KEYS.forEach((k) => { if (timers[k] && DB.ready) saveNow(k).catch((e) => console.error(e)); });
  });

  window.S = S;
  const DB = { load, save, saveNow, replaceAll, ready: false };
  window.DB = DB;
})();
