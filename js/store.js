// Capa de datos: primero en el teléfono, siempre respaldada en tu nube de Google (Firestore).
//
// - Todo se guarda al instante en este teléfono (localStorage), aunque no haya internet ni sesión.
// - Con sesión de Google, cada cambio se sube en seguida a Firestore y lo que cambie en la nube
//   (por ejemplo desde otro dispositivo) baja solo mientras la app está abierta.
// - Cada documento lleva `upd` (hora de su último cambio). Al juntar teléfono y nube gana el más
//   reciente; nunca se borra nada por sincronizar. Lo que borras se guarda como `_del: true`
//   para que ese borrado también llegue a tus otros dispositivos.
//
// Firestore: users/{uid}/{coleccion}/{id}
//   cards → tarjetas de crédito · periodos → cortes ({cardId}_{YYYY-MM}) · movs → movimientos · super → lista del súper
//   debito → tarjetas de débito (saldo inicial y fecha de ese saldo)
import { firebaseConfig } from './firebase-config.js';

export const COLECCIONES = ['cards', 'periodos', 'movs', 'super', 'debito'];
export const isConfigured = !!firebaseConfig?.apiKey && !firebaseConfig.apiKey.startsWith('TU_');
const SDK = 'https://www.gstatic.com/firebasejs/10.14.1';
const KEY = 'control-gastos-v2';
const KEY_UID = 'cg-uid';
const CADA = 5 * 60 * 1000; // revisión completa cada 5 minutos mientras la app está abierta

const nuevoId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const vacio = () => Object.fromEntries(COLECCIONES.map((c) => [c, {}]));
const leer = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const escribir = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } };
const limpio = (o) => JSON.parse(JSON.stringify(o)); // quita undefined y Timestamps raros
const cuenta = (m) => Object.values(m || {}).filter((d) => !d._del).length;

export function createStore({ onChange, onStatus }) {
  let data;
  try { data = { ...vacio(), ...(JSON.parse(leer(KEY)) || {}) }; } catch { data = vacio(); }
  const nube = vacio();
  let nubeLeida = null;          // hora en que se leyó la nube del servidor por última vez
  let fb = null, db = null, auth = null, user = null;
  let unsubs = [], primeras = new Set(), cargandoSdk = null;
  let estado = { tipo: isConfigured ? 'conectando' : 'sinsesion', hora: null, detalle: '' };
  let ultimaOk = null;

  const vista = () => Object.fromEntries(COLECCIONES.map((c) => [c,
    Object.fromEntries(Object.entries(data[c]).filter(([, d]) => !d._del))]));
  const emitir = () => onChange(vista());
  const guardarLocal = () => escribir(KEY, JSON.stringify(data));
  function setEstado(tipo, detalle = '') {
    if (tipo === 'ok') ultimaOk = new Date();
    estado = { tipo, hora: ultimaOk, detalle };
    onStatus({ ...estado });
  }
  const ref = (c, id) => fb.doc(db, 'users', user.uid, c, id);

  // Junta un documento de la nube con el del teléfono. Devuelve true si el teléfono cambió.
  function juntar(c, d) {
    const loc = data[c][d.id];
    if (!loc || (Number(d.upd) || 0) > (Number(loc.upd) || 0)) { data[c][d.id] = limpio(d); return true; }
    return false;
  }

  // Sube los documentos del teléfono que la nube no tiene o tiene más viejos.
  function pendientesDeSubir() {
    const out = [];
    for (const c of COLECCIONES) {
      for (const d of Object.values(data[c])) {
        const n = nube[c][d.id];
        if (!n || (Number(d.upd) || 0) > (Number(n.upd) || 0)) out.push([c, d]);
      }
    }
    return out;
  }

  function subir(lista) {
    if (!fb || !user || !lista.length) return 0;
    setEstado(navigator.onLine === false ? 'offline' : 'sincronizando');
    for (const [c, d] of lista) {
      nube[c][d.id] = d; // se da por enviado; Firestore lo guarda en cola si no hay internet
      fb.setDoc(ref(c, d.id), limpio(d)).catch((e) => fallo(e));
    }
    esperarEnvio();
    return lista.length;
  }

  function esperarEnvio() {
    if (!fb || !user) return;
    fb.waitForPendingWrites(db).then(() => { if (user) setEstado('ok'); }).catch((e) => fallo(e));
  }

  function fallo(e) {
    const code = e?.code || '';
    if (navigator.onLine === false || code === 'unavailable') setEstado('offline');
    else if (code === 'unauthenticated') setEstado('relogin');
    else setEstado('error', e?.message || String(e));
  }

  function escuchar() {
    dejarDeEscuchar();
    primeras = new Set();
    setEstado('sincronizando');
    unsubs = COLECCIONES.map((c) => fb.onSnapshot(fb.collection(db, 'users', user.uid, c), { includeMetadataChanges: false }, (s) => {
      let cambio = false;
      const mapa = {};
      s.docs.forEach((doc) => {
        const d = { ...doc.data(), id: doc.id };
        mapa[doc.id] = d;
        if (juntar(c, d)) cambio = true;
      });
      if (!s.metadata.fromCache) { nube[c] = mapa; nubeLeida = new Date(); }
      if (cambio) { guardarLocal(); emitir(); }
      if (!primeras.has(c) && !s.metadata.fromCache) {
        primeras.add(c);
        if (primeras.size === COLECCIONES.length) { // primera lectura completa: sube lo que falte
          if (!subir(pendientesDeSubir())) setEstado('ok');
        }
      } else if (primeras.size === COLECCIONES.length && !s.metadata.hasPendingWrites) {
        setEstado('ok');
      }
    }, (e) => fallo(e)));
  }
  function dejarDeEscuchar() { unsubs.forEach((u) => u()); unsubs = []; }

  async function cargarSdk() {
    if (!isConfigured) return;
    if (fb) return;
    if (cargandoSdk) return cargandoSdk;
    setEstado('conectando');
    cargandoSdk = (async () => {
      try {
        const [appMod, authMod, fs] = await Promise.all([
          import(`${SDK}/firebase-app.js`), import(`${SDK}/firebase-auth.js`), import(`${SDK}/firebase-firestore.js`),
        ]);
        const app = appMod.initializeApp(firebaseConfig);
        auth = authMod.getAuth(app);
        try {
          db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
        } catch { db = fs.getFirestore(app); }
        fb = { ...fs, ...authMod };
        authMod.getRedirectResult(auth).catch((e) => setEstado('error', e?.message || String(e)));
        authMod.onAuthStateChanged(auth, (u) => {
          if (u) {
            escribir(KEY_UID, u.uid);
            user = { uid: u.uid, name: u.displayName || u.email, email: u.email };
            escuchar();
          } else {
            user = null; dejarDeEscuchar();
            setEstado(leer(KEY_UID) ? 'relogin' : 'sinsesion');
          }
          emitir();
        });
      } catch (e) {
        cargandoSdk = null;
        setEstado(navigator.onLine === false ? 'offline' : 'error', 'No se pudo cargar Firebase. ' + (e?.message || ''));
      }
    })();
    return cargandoSdk;
  }

  async function sincronizarAhora({ silencioso = false } = {}) {
    if (!fb) await cargarSdk();
    if (!fb || !user) return { error: user ? 'offline' : 'sinsesion' };
    if (!silencioso) setEstado('sincronizando');
    try {
      let bajados = 0;
      for (const c of COLECCIONES) {
        const s = await fb.getDocsFromServer(fb.collection(db, 'users', user.uid, c));
        const mapa = {};
        s.docs.forEach((doc) => {
          const d = { ...doc.data(), id: doc.id };
          mapa[doc.id] = d;
          const faltaba = !data[c][d.id];
          if (juntar(c, d) && faltaba && !d._del) bajados++;
        });
        nube[c] = mapa;
      }
      nubeLeida = new Date();
      guardarLocal(); emitir();
      const subidos = subir(pendientesDeSubir());
      if (subidos) await fb.waitForPendingWrites(db);
      setEstado('ok');
      return { bajados, subidos };
    } catch (e) {
      fallo(e);
      return { error: estado.tipo, detalle: e?.message || String(e) };
    }
  }

  // Mantener sincronizado mientras la app esté abierta.
  window.addEventListener('online', () => { if (!fb) cargarSdk(); else if (user) sincronizarAhora({ silencioso: true }); });
  window.addEventListener('offline', () => { if (user) setEstado('offline'); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && user) sincronizarAhora({ silencioso: true });
  });
  setInterval(() => { if (document.visibilityState === 'visible' && user) sincronizarAhora({ silencioso: true }); }, CADA);

  function poner(c, id, patch) {
    const k = id || nuevoId();
    const sinUndef = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    const d = { ...(data[c][k] || {}), ...sinUndef, id: k, upd: Date.now() };
    delete d._del;
    data[c][k] = d;
    return [c, d];
  }
  function marcarBorrado(c, id) {
    const d = { id, _del: true, upd: Date.now() };
    data[c][id] = d;
    return [c, d];
  }

  cargarSdk();
  setTimeout(() => { emitir(); onStatus({ ...estado }); }, 0);

  return {
    get user() { return user; },
    get estado() { return { ...estado }; },
    async put(c, id, patch) { const par = poner(c, id, patch); guardarLocal(); emitir(); subir([par]); return par[1].id; },
    async del(c, id) { const par = marcarBorrado(c, id); guardarLocal(); emitir(); subir([par]); },
    async delMany(pares) { const l = pares.map(([c, id]) => marcarBorrado(c, id)); guardarLocal(); emitir(); subir(l); },
    async signIn() {
      if (!fb) await cargarSdk();
      if (!fb) throw new Error('Sin conexión. Intenta de nuevo cuando tengas internet.');
      const gp = new fb.GoogleAuthProvider();
      gp.setCustomParameters({ prompt: 'select_account' });
      try { await fb.signInWithPopup(auth, gp); } catch (e) {
        if (/popup-blocked|operation-not-supported|cancelled-popup/.test(e?.code || '')) return fb.signInWithRedirect(auth, gp);
        throw e;
      }
    },
    async signOut() { escribir(KEY_UID, null); if (fb) await fb.signOut(auth); },
    sincronizarAhora,
    conteos() {
      return {
        telefono: Object.fromEntries(COLECCIONES.map((c) => [c, cuenta(data[c])])),
        nube: nubeLeida ? Object.fromEntries(COLECCIONES.map((c) => [c, cuenta(nube[c])])) : null,
        nubeLeida,
      };
    },
  };
}
