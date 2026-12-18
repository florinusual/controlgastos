import {
  addMonths, computeCard, parseYM, todayISO, round2, hasNum, cycleDates,
  nextPayday, shiftPayday, asignacionesDe, addDayISO,
} from './logic.js';
import { createStore } from './store.js';

/* ---------- utilidades ---------- */
const $ = (s, el = document) => el.querySelector(s);
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const COLORES = ['#006847', '#111411', '#5DAA2E', '#2E5E8C', '#A8432B', '#8A6D1F'];
const TIENDAS = ['Walmart', 'Aurrera', '3B', 'Supercito', 'Otros'];
const moneyFmt = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const money = (n) => (n === null || n === undefined || Number.isNaN(n) ? '—' : moneyFmt.format(n));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const fechaCorta = (iso) => (iso ? toDate(iso).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '') : '—');
const fechaLarga = (iso) => toDate(iso).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
const mesLargo = (k) => { const { y, m } = parseYM(k); return `${MESES[m - 1]} ${y}`; };
const ahora = () => new Date().toTimeString().slice(0, 5);
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;
// Acepta "1,250.50", "1250.5" y también coma decimal "125,50".
function parseMonto(raw) {
  let s = String(raw ?? '').trim().replace(/\s/g, '').replace(/\$/g, '');
  if (!s) return NaN;
  if (/,\d{1,2}$/.test(s) && !/\.\d/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s.replace(/[^\d.\-]/g, ''));
  return Number.isFinite(n) ? n : NaN;
}

/* ---------- estado ---------- */
const D = { cards: {}, periodos: {}, movs: {}, super: {}, debito: {} };
const hoy0 = todayISO();
const ui = {
  tab: ['tarjetas', 'debito', 'quincenas', 'movimientos'].includes(leer('cg-tab')) ? leer('cg-tab') : 'tarjetas',
  mes: hoy0.slice(0, 7),
  payday: nextPayday(hoy0),
  mesMov: todayISO().slice(0, 7),
  tienda: TIENDAS.includes(leer('cg-tienda')) ? leer('cg-tienda') : 'Walmart',
  draft: nuevoDraft(),
  editMov: null,
  sheet: null,
  cardEdit: null,
  armed: null,
  tips: new Set(),
  mesDeb: todayISO().slice(0, 7),
  contraidas: new Set((() => { try { return JSON.parse(leer('cg-contraidas') || '[]'); } catch { return []; } })()),
  cargado: true,
  error: '',
  sync: { tipo: 'conectando', hora: null, detalle: '' },
  syncMsg: '',
};
let store = null, toastT = null;

function leer(k) { try { return localStorage.getItem(k); } catch { return null; } }
function guardar(k, v) { try { localStorage.setItem(k, v); } catch { /* nada */ } }
function nuevoDraft(extra = {}) {
  return { tipo: 'gasto', monto: '', concepto: '', pago: 'efectivo', metodoViejo: '', origen: '', destino: '', fecha: todayISO(), hora: ahora(), ...extra };
}
const debitos = () => Object.values(D.debito || {}).sort((a, b) => a.nombre.localeCompare(b.nombre));
const cards = () => Object.values(D.cards).sort((a, b) => a.diaCorte - b.diaCorte || a.nombre.localeCompare(b.nombre));

function toast(msg, accion) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${accion ? `<button data-act="toast">${esc(accion.label)}</button>` : ''}`;
  t.hidden = false;
  toast.fn = accion?.fn || null;
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.hidden = true; }, accion ? 6000 : 2600);
}

// Mensajes de los formularios: se guardan en el estado para que un redibujado no los borre.
function avisoMov(t) { ui.movMsg = t; const e = $('#movMsg'); if (e) e.textContent = t; }
function avisoSuper(t) { ui.superMsg = t; const e = $('#superMsg'); if (e) e.textContent = t; }

async function put(c, id, patch) {
  try { return await store.put(c, id, patch); } catch (e) { toast('No se pudo guardar. Revisa tu conexión.'); throw e; }
}
async function del(c, id) {
  try { await store.del(c, id); } catch (e) { toast('No se pudo borrar. Revisa tu conexión.'); }
}

/* ---------- render principal ---------- */
function render() {
  const foco = document.activeElement?.id;
  document.querySelectorAll('#tabs button').forEach((b) => {
    if (b.dataset.tab === ui.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  renderSync();
  const v = $('#view');
  const fab = $('#fab');
  if (!store) return;

  fab.hidden = !['tarjetas', 'debito'].includes(ui.tab);
  fab.textContent = ui.tab === 'debito' ? '+ Débito' : '+ Tarjeta';
  fab.dataset.act = ui.tab === 'debito' ? 'addDeb' : 'addCard';
  const pendQ = asignacionesDe(cards(), D.periodos, nextPayday(todayISO()), todayISO(), movsList()).some((a) => a.q.monto && !a.q.separada);
  $('#qDot').hidden = !pendQ;

  v.innerHTML = avisoSesion() + (ui.error ? `<div class="note err">${esc(ui.error)}</div>` : '') +
    ({ tarjetas: vTarjetas, debito: vDebito, quincenas: vQuincenas, movimientos: vMovimientos })[ui.tab]();
  if (ui.sheet && !$('#sheet .panel')) renderSheet();
  else if (esModal()) { const pn = $('#sheet .panel'); const y = pn ? pn.scrollTop : 0; renderSheet(); const n = $('#sheet .panel'); if (n) n.scrollTop = y; }
  if (foco) document.getElementById(foco)?.focus({ preventScroll: true });
}

/* ---------- sincronización y cuenta ---------- */
const SYNC_TXT = {
  conectando: ['amarillo', 'Conectando…'],
  sincronizando: ['amarillo', 'Sincronizando…'],
  ok: ['verde', 'Sincronizado'],
  offline: ['rojo', 'Sin conexión'],
  error: ['rojo', 'Error al sincronizar'],
  relogin: ['rojo', 'Inicia sesión'],
  sinsesion: ['gris', 'Sin sesión'],
};
const horaCorta = (d) => (d ? d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false }) : '');
function textoSync(s = ui.sync) {
  const [color, txt] = SYNC_TXT[s.tipo] || SYNC_TXT.error;
  return { color, txt: s.tipo === 'ok' && s.hora ? `${txt} ${horaCorta(s.hora)}` : txt };
}
function renderSync() {
  const b = $('#sync');
  if (!b) return;
  const { color, txt } = textoSync();
  b.innerHTML = `<i class="dot ${color}" aria-hidden="true"></i><span>${esc(txt)}</span>`;
  b.setAttribute('aria-label', `Estado de sincronización: ${txt}. Abrir cuenta y sincronización`);
  if (ui.sheet === 'cuenta') renderSheet();
}
function avisoSesion() {
  if (ui.sync.tipo === 'sinsesion') return '<div class="note"><span>Tus datos están solo en este teléfono. Inicia sesión con Google para respaldarlos en tu nube.</span><button data-act="signIn">Iniciar sesión</button></div>';
  if (ui.sync.tipo === 'relogin') return '<div class="note err"><span>Tu sesión de Google se cerró. Lo que anotes se guarda en este teléfono y se subirá al volver a entrar.</span><button data-act="signIn">Iniciar sesión</button></div>';
  return '';
}
function sheetCuenta() {
  const u = store.user, { color, txt } = textoSync();
  const k = store.conteos();
  const filas = [['cards', 'Tarjetas de crédito'], ['debito', 'Tarjetas de débito'], ['periodos', 'Cortes registrados'], ['movs', 'Movimientos']];
  return `<div class="row spread"><h2 style="margin:0">Cuenta y sincronización</h2><button type="button" class="x" data-act="closeSheet" aria-label="Cerrar">×</button></div>
    <div class="cuenta-estado"><i class="dot ${color}" aria-hidden="true"></i><b>${esc(txt)}</b></div>
    <p class="sub" style="margin:4px 0 14px">${u ? `Cuenta de Google: <b>${esc(u.name || '')}</b>${u.email && u.email !== u.name ? ` · ${esc(u.email)}` : ''}` : 'No has iniciado sesión: tus datos solo están en este teléfono.'}
      ${ui.sync.detalle ? `<br><span style="color:var(--bad)">${esc(ui.sync.detalle)}</span>` : ''}</p>
    <div class="conteo">
      <div class="conteo-row h"><span></span><span>En este teléfono</span><span>En tu nube</span></div>
      ${filas.map(([c, l]) => `<div class="conteo-row"><span>${l}</span><span class="num">${k.telefono[c]}</span><span class="num">${k.nube ? k.nube[c] : '—'}</span></div>`).join('')}
    </div>
    <p class="meta" style="margin:6px 0 14px">${k.nubeLeida ? `Nube revisada a las ${esc(horaCorta(k.nubeLeida))}.` : u ? 'Aún no se ha leído tu nube en esta sesión.' : ''}
      La app se sincroniza sola con cada cambio, al abrirla y cada 5 minutos mientras está abierta.</p>
    ${u ? `<button class="btn primary block" data-act="syncNow" ${ui.sync.tipo === 'sincronizando' ? 'disabled' : ''}>Sincronizar ahora</button>
      <p class="msg" role="status" style="margin-top:8px">${esc(ui.syncMsg)}</p>
      <button class="btn ghost block" style="margin-top:6px" data-act="signOut">Cerrar sesión</button>
      <p class="meta" style="margin-top:6px">Al cerrar sesión tus datos se quedan en este teléfono.</p>`
    : `<button class="btn primary block" data-act="signIn">Iniciar sesión con Google</button>
      <p class="msg" role="status" style="margin-top:8px">${esc(ui.syncMsg)}</p>`}`;
}

/* ---------- Tarjetas ---------- */
function filasMes() {
  return cards().filter((c) => c.mesInicial <= ui.mes).map((card) => {
    const rows = computeCard(card, D.periodos, ui.mes, todayISO(), movsList());
    return { card, r: rows[rows.length - 1] };
  });
}
const movsList = () => Object.values(D.movs);
function estadoTag(e) {
  switch (e.tipo) {
    case 'ok': return '<span class="tag ok">Pagado a tiempo</span>';
    case 'tarde': return `<span class="tag mal">Pagado con ${plural(e.dias, 'día', 'días')} de atraso</span>`;
    case 'vencido': return `<span class="tag mal">Vencido hace ${plural(e.dias, 'día', 'días')}</span>`;
    case 'captura': return '<span class="tag neutro">Captura el pago</span>';
    case 'saldada': return '<span class="tag ok">Sin deuda</span>';
    default: return e.dias <= 3 ? `<span class="tag alerta">Vence en ${plural(e.dias, 'día', 'días')}</span>` : `<span class="tag">Vence en ${e.dias} días</span>`;
  }
}

/* Tarjetas pendientes de pagar: el corte más reciente (ya ocurrido) de cada tarjeta que no está marcado como pagado. */
function pendientesDePago() {
  const hoy = todayISO(), mesHoy = hoy.slice(0, 7);
  const out = [];
  for (const card of cards()) {
    if (card.mesInicial > mesHoy) continue;
    const rows = computeCard(card, D.periodos, mesHoy, hoy, movsList()).filter((r) => r.corte <= hoy);
    const sinPagar = rows.filter((r) => !r.pagado && r.estado.tipo !== 'saldada');
    if (!sinPagar.length) continue;
    const r = sinPagar[sinPagar.length - 1];
    if (rows[rows.length - 1] !== r) continue; // el corte más reciente ya está pagado
    out.push({ card, r, anteriores: sinPagar.length - 1 });
  }
  return out.sort((a, b) => a.r.limite.localeCompare(b.r.limite));
}

function vPendientes() {
  const lista = pendientesDePago();
  if (!cards().length) return '';
  if (!lista.length) return '<div class="pend ok"><span class="label">Pendientes de pago</span><p>Todas tus tarjetas están pagadas según sus cortes más recientes.</p></div>';
  const total = round2(lista.reduce((t, { r }) => t + (r.capturado ? r.pagoMes : 0), 0));
  return `<section class="pend"><div class="row spread"><span class="label">Pendientes de pago · ${lista.length}</span>${total ? `<span class="num">${money(total)}</span>` : ''}</div>
    <ul>${lista.map(({ card, r, anteriores }) => `<li><button class="pend-it" data-act="irPend" data-mes="${r.mes}" data-card="${esc(card.id)}">
      <span class="plastic sm" style="background:${esc(card.color || COLORES[0])}"></span>
      <span class="pend-t"><b>${esc(card.nombre)}</b><small>Corte ${esc(fechaCorta(r.corte))} · paga el ${esc(fechaCorta(r.limite))}${anteriores ? ` · ${plural(anteriores, 'corte anterior', 'cortes anteriores')} sin pagar` : ''}</small></span>
      <span class="pend-r"><span class="num">${r.capturado ? money(r.pagoMes) : 'Sin capturar'}</span>${estadoTag(r.estado)}</span></button></li>`).join('')}</ul></section>`;
}

function vTarjetas() {
  const filas = filasMes();
  let h = `<h1>Crédito</h1>${vPendientes()}
    <div class="nav"><button class="round" data-act="mesPrev" aria-label="Mes anterior">‹</button>
      <div class="center"><span class="label">Corte de</span><b>${esc(mesLargo(ui.mes))}</b></div>
      <button class="round" data-act="mesNext" aria-label="Mes siguiente">›</button></div>`;
  if (ui.mes !== todayISO().slice(0, 7)) h += `<p class="sub" style="text-align:center;margin-top:-8px"><button class="link" data-act="mesHoy">Ir al mes actual</button></p>`;
  if (!filas.length) {
    return h + (cards().length
      ? '<div class="empty"><b>Ninguna tarjeta en este mes</b>Tus tarjetas empiezan en un mes posterior.</div>'
      : '<div class="empty"><b>Agrega tu primera tarjeta</b>Necesitas el nombre, el día de corte, el día límite de pago y la deuda actual. Toca “+ Tarjeta”.</div>');
  }
  let deuda = 0, pagos = 0, sep = 0, fin = 0;
  filas.forEach(({ r }) => {
    deuda += r.deudaActual; fin += r.deudaFinal; if (r.capturado) pagos += r.pagoMes;
    r.quincenas.forEach((q) => { if (q.monto && q.separada) sep += q.monto; });
  });
  const pct = pagos ? Math.min(100, Math.round((sep / pagos) * 100)) : 0;
  h += `<div class="kpis">
    <div class="kpi"><span class="label">Deuda actual</span><b>${money(round2(deuda))}</b></div>
    <div class="kpi"><span class="label">Pagos del corte</span><b>${money(round2(pagos))}</b></div>
    <div class="kpi"><span class="label">Separado</span><b>${money(round2(sep))}</b><div class="bar"><i style="width:${pct}%"></i></div></div>
    <div class="kpi dark"><span class="label">Deuda final</span><b>${money(round2(fin))}</b></div></div>`;
  h += `<div class="cc-grid">${filas.map(ccCredito).join('')}</div>`;
  return h;
}

function attrs(card, r) { return `data-card="${esc(card.id)}" data-mes="${r.mes}"`; }
function ckQ(card, r, q, pre) {
  const id = `${pre}-${card.id}-${r.mes}-${q.n}`;
  const mid = `qm-${card.id}-${r.mes}-${q.n}`;
  return `<div class="ck"><input type="checkbox" id="${id}" data-ch="q" data-n="${q.n}" ${attrs(card, r)} ${q.separada ? 'checked' : ''}>
    <label class="box" for="${id}"></label><label class="t" for="${id}">${q.n}ª quincena · ${esc(fechaCorta(q.fecha))}${q.separada && q.fechaSep ? `<small>Separado el ${esc(fechaCorta(q.fechaSep))}</small>` : ''}</label>
    <input class="qm" id="${mid}" inputmode="decimal" data-ch="qMonto" data-n="${q.n}" ${attrs(card, r)} value="${q.monto ?? ''}" placeholder="0.00" aria-label="Monto a separar en la ${q.n}ª quincena"></div>`;
}

// Nota de cuánto conviene separar por quincena. Solo informa: no llena ni cambia ningún campo.
function tipQuincenas(card, r) {
  const key = `${card.id}_${r.mes}`, abierto = ui.tips.has(key);
  const fechas = r.quincenas.map((q) => fechaCorta(q.fecha)).join(' y ');
  let txt;
  if (!r.capturado) txt = `Captura el pago del corte para ver cuánto separar. Te tocan las quincenas del ${fechas}.`;
  else {
    const mitad = round2(r.pagoMes / 2);
    const escrito = round2(r.quincenas.reduce((t, q) => t + (q.monto || 0), 0));
    const falta = round2(r.pagoMes - escrito);
    txt = `Sugerido: ${money(mitad)} en cada quincena (${money(r.pagoMes)} ÷ 2), el ${fechas}.` +
      (escrito ? ` Llevas escrito ${money(escrito)}; ${falta > 0 ? `faltan ${money(falta)}` : falta < 0 ? `te pasaste por ${money(-falta)}` : 'ya cubre el pago'}.` : '');
  }
  if (r.aviso) txt += ` ${r.aviso}`;
  return `<div class="tip"><button type="button" class="tipbtn" data-act="tip" data-k="${esc(key)}" aria-expanded="${abierto}" title="${esc(txt)}">
    <span class="i" aria-hidden="true">i</span>¿Cuánto separar por quincena?</button>${abierto ? `<p class="bubble" role="note">${esc(txt)}</p>` : ''}</div>`;
}

function tarjetaTC({ card, r }) {
  const a = attrs(card, r);
  return `<article class="tc">
    <div class="row spread" style="align-items:center;flex-wrap:wrap;gap:8px">
      <span class="tc-dates">Corte ${esc(fechaCorta(r.corte))} → límite ${esc(fechaCorta(r.limite))}</span>${estadoTag(r.estado)}
    </div>
    <div class="cells">
      <div class="cell"><span class="label">Deuda actual</span><span class="v">${money(r.deudaActual)}</span></div>
      <label class="cell" for="aj-${card.id}-${r.mes}"><span class="label">Intereses del mes</span><small class="meta">Se suma a la deuda de este mes</small>
        <input id="aj-${card.id}-${r.mes}" inputmode="decimal" data-ch="ajuste" ${a} value="${r.ajusteRaw ?? ''}" placeholder="0.00"></label>
      <label class="cell" for="pm-${card.id}-${r.mes}"><span class="label">Pago del corte</span>
        <input id="pm-${card.id}-${r.mes}" inputmode="decimal" data-ch="pagoMes" ${a} value="${r.capturado ? r.pagoMes : ''}" placeholder="Captura"></label>
      <div class="cell"><span class="label">Separado</span><span class="v">${money(round2(r.quincenas.reduce((t, q) => t + (q.separada && q.monto ? q.monto : 0), 0)))}</span></div>
    </div>
    ${tipQuincenas(card, r)}
    <div class="checks">
      ${r.quincenas.map((q) => ckQ(card, r, q, 'q')).join('')}
      <label class="ck" for="pg-${card.id}-${r.mes}"><input type="checkbox" id="pg-${card.id}-${r.mes}" data-ch="pagado" ${a} ${r.pagado ? 'checked' : ''}>
        <span class="box"></span><span class="t"><b>Ya pagué la tarjeta</b></span></label>
    </div>
    <div class="pagorow">
      <label class="field" for="fr-${card.id}-${r.mes}"><span class="label">Fecha real de pago</span>
        <input id="fr-${card.id}-${r.mes}" type="date" data-ch="fechaReal" ${a} value="${esc(r.fechaReal)}"></label>
      <label class="field" for="mp-${card.id}-${r.mes}"><span class="label">Monto pagado</span>
        <input id="mp-${card.id}-${r.mes}" inputmode="decimal" data-ch="montoPagado" ${a} value="${r.montoPagadoRaw ?? ''}" placeholder="${r.capturado ? r.pagoMes.toFixed(2) : '0.00'}"></label>
    </div>
    <div class="cells" style="grid-template-columns:minmax(0,1fr)"><div class="cell final"><span class="label">Deuda final</span><span class="v">${money(r.deudaFinal)}</span></div></div>
    <div class="tc-foot"><span class="meta">${!r.compras.n ? 'Sin compras anotadas con esta tarjeta en este corte' : r.inicial ? `Compras anotadas en este corte: ${money(r.compras.total)} (${r.compras.n}). No se suman: la deuda inicial ya las incluye.` : `Compras de este corte sumadas a la deuda: ${money(r.compras.total)} (${r.compras.n})`}</span>
      <span class="row" style="gap:4px"><button class="link" data-act="editCard" data-card="${esc(card.id)}">Editar tarjeta</button><button class="link" data-act="history" data-card="${esc(card.id)}">Historial</button></span></div>
  </article>`;
}

/* ---------- dibujo de tarjetas ---------- */
const ICONO_CANDADO = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2.2"/><path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7"/></svg>';
function estadoCredito(r) {
  const apartado = r.quincenas.some((q) => (q.monto || 0) > 0 || q.separada);
  // Bloqueada: en este corte no hay deuda, ni pago por capturar, ni compras que indiquen deuda.
  const bloqueada = r.deudaActual <= 0 && r.deudaFinal <= 0 && r.compras.n === 0 && !(r.capturado && r.pagoMes > 0);
  return { apartado, bloqueada, pagada: r.pagado };
}
function ccCredito({ card, r }) {
  const st = estadoCredito(r);
  const separado = round2(r.quincenas.reduce((t, q) => t + (q.separada && q.monto ? q.monto : 0), 0));
  const pct = r.capturado && r.pagoMes > 0 ? Math.min(100, Math.round((separado / r.pagoMes) * 100)) : 0;
  // Círculo amarillo: tiene apartado y todavía no está marcada como pagada. Pagada: solo la palomita.
  const amarillo = st.apartado && !st.pagada && !st.bloqueada;
  return `<div class="cc-wrap"><div class="cc-box">
    <button class="cc${st.bloqueada ? ' cc--lock' : ''}" style="--cc:${esc(card.color || COLORES[0])}" data-act="${st.bloqueada ? 'tcLock' : 'openTC'}" data-card="${esc(card.id)}"
      aria-label="${esc(card.nombre)}${st.pagada ? ', pagada' : ''}${amarillo ? ', con apartado' : ''}${st.bloqueada ? ', bloqueada: sin adeudo' : ''}">
      <span class="cc-top"><span class="cc-tipo">Crédito</span><span class="cc-chip" aria-hidden="true"></span></span>
      <span class="cc-nombre">${esc(card.nombre)}</span>
      <span class="cc-pie"><span><small>Deuda</small><b>${money(r.deudaFinal)}</b></span><span><small>Pago</small><b>${r.capturado ? money(r.pagoMes) : '—'}</b></span></span>
      ${st.bloqueada ? `<span class="cc-candado">${ICONO_CANDADO}<span>Sin adeudo</span></span>` : ''}
    </button>
    <span class="cc-badges">${st.pagada ? '<i class="b-ok" title="Pagada">✓</i>' : ''}${amarillo ? '<i class="b-ap" title="Con apartado"></i>' : ''}</span></div>
    <div class="cc-uso"><div class="bar"><i style="width:${pct}%"></i></div>
      <div class="cc-info"><span>${r.capturado && r.pagoMes > 0 ? `${pct}% separado` : 'Sin pago capturado'}</span>
        <button class="cc-edit" data-act="editCard" data-card="${esc(card.id)}" aria-label="Editar ${esc(card.nombre)}">✎</button></div>
      <div class="cc-fechas">Corte: ${esc(fechaCorta(r.corte))}<br>Límite: ${esc(fechaCorta(r.limite))}</div></div>
  </div>`;
}
function sheetTC(id) {
  const card = D.cards[id];
  if (!card) return '';
  const r = computeCard(card, D.periodos, ui.mes, todayISO(), movsList()).pop();
  return `<div class="modal-head"><div style="min-width:0"><span class="label">Corte de ${esc(mesLargo(ui.mes))}</span><h2 style="margin:2px 0 0">${esc(card.nombre)}</h2></div>
      <button type="button" class="btn primary sm" data-act="closeModal">Listo</button></div>
    ${tarjetaTC({ card, r })}`;
}

/* ---------- Quincenas ---------- */
function vQuincenas() {
  const P = ui.payday;
  // Solo las tarjetas que de verdad requieren apartar algo en esta quincena:
  // ya tiene un monto escrito, o el corte sigue por pagar con deuda y un pago distinto de $0.
  const requiere = ({ r, q }) => (q.monto > 0) ||
    (!r.pagado && r.estado.tipo !== 'saldada' && r.deudaActual > 0 && (!r.capturado || r.pagoMes > 0));
  const lista = asignacionesDe(cards(), D.periodos, P, todayISO(), movsList()).filter(requiere);
  const total = round2(lista.reduce((s, a) => s + (a.q.monto || 0), 0));
  const hecho = round2(lista.reduce((s, a) => s + (a.q.separada ? a.q.monto || 0 : 0), 0));
  const pct = total ? Math.round((hecho / total) * 100) : 0;
  const prox = nextPayday(todayISO());
  let h = `<h1>Quincenas</h1>
    <div class="nav"><button class="round" data-act="qPrev" aria-label="Quincena anterior">‹</button>
      <div class="center"><span class="label">${P === prox ? 'Próxima quincena' : P < prox ? 'Quincena pasada' : 'Quincena'}</span><b>${esc(fechaLarga(P))}</b></div>
      <button class="round" data-act="qNext" aria-label="Quincena siguiente">›</button></div>`;
  if (P !== prox) h += `<p class="sub" style="text-align:center;margin-top:-8px"><button class="link" data-act="qHoy">Ir a la próxima quincena</button></p>`;
  h += `<div class="qtotal"><span class="label">Separar de esta quincena para tarjetas</span><b>${money(total)}</b>
    <div class="row spread meta" style="color:#B9C4BC;margin-top:4px"><span>Separado ${money(hecho)}</span><span>Falta ${money(round2(total - hecho))}</span></div>
    <div class="bar"><i style="width:${pct}%"></i></div></div>`;
  if (!lista.length) return h + '<div class="empty"><b>Nada que separar</b>Ninguna tarjeta requiere apartar dinero en esta quincena.</div>';
  h += '<p class="sub" style="margin:0 0 8px">Escribe lo que apartas para cada tarjeta y márcala cuando ya lo tengas separado. Se actualiza también en Crédito.</p>';
  h += '<div class="card checks" style="border-top:1px solid var(--line);padding-top:6px">' + lista.map(({ card, r, q }) => {
    const id = `qq-${card.id}-${r.mes}-${q.n}`;
    return `<div class="ck"><input type="checkbox" id="${id}" data-ch="q" data-n="${q.n}" ${attrs(card, r)} ${q.separada ? 'checked' : ''}>
      <label class="box" for="${id}"></label><label class="t" for="${id}"><b>${esc(card.nombre)}</b><small>${q.n}ª parte del corte de ${esc(mesLargo(r.mes))} · paga el ${esc(fechaCorta(r.limite))}</small></label>
      <input class="qm" id="qqm-${card.id}-${r.mes}-${q.n}" inputmode="decimal" data-ch="qMonto" data-n="${q.n}" ${attrs(card, r)} value="${q.monto ?? ''}" placeholder="0.00" aria-label="Monto que apartas para ${esc(card.nombre)}"></div>`;
  }).join('') + '</div>';
  return h;
}

/* ---------- Débito ---------- */
// Saldo actual = saldo inicial − salidas + entradas, desde la fecha del saldo inicial.
// Cuentan las salidas/entradas pagadas con la tarjeta y los movimientos interbancarios donde es origen o destino.
function efectoDeb(m, id) {
  if (m.tipo === 'transfer') {
    if (m.origen === 'deb:' + id) return -(m.monto || 0);
    if (m.destino === 'deb:' + id) return m.monto || 0;
    return 0;
  }
  if (m.debitoId !== id) return 0;
  return m.tipo === 'ingreso' ? (m.monto || 0) : -(m.monto || 0);
}
function movsDebito(deb) {
  return movsList().filter((m) => m.fecha >= (deb.fechaInicial || '') && efectoDeb(m, deb.id) !== 0)
    .sort((a, b) => (b.fecha + (b.hora || '')).localeCompare(a.fecha + (a.hora || '')));
}
function saldoDebito(deb) {
  const lista = movsDebito(deb);
  const salidas = round2(-lista.reduce((t, m) => t + Math.min(0, efectoDeb(m, deb.id)), 0));
  const entradas = round2(lista.reduce((t, m) => t + Math.max(0, efectoDeb(m, deb.id)), 0));
  return { salidas, entradas, saldo: round2((Number(deb.saldoInicial) || 0) - salidas + entradas), lista };
}
function mesDebito(deb, mes) {
  const ini = mes + '-01', fin = addMonths(mes, 1) + '-01';
  const todos = movsDebito(deb);
  const inicio = round2((Number(deb.saldoInicial) || 0) + todos.filter((m) => m.fecha < ini).reduce((t, m) => t + efectoDeb(m, deb.id), 0));
  const lista = todos.filter((m) => m.fecha >= ini && m.fecha < fin);
  const entradas = round2(lista.reduce((t, m) => t + Math.max(0, efectoDeb(m, deb.id)), 0));
  const salidas = round2(-lista.reduce((t, m) => t + Math.min(0, efectoDeb(m, deb.id)), 0));
  const antesDeEmpezar = fin <= (deb.fechaInicial || '');
  const empiezaEsteMes = (deb.fechaInicial || '') >= ini && (deb.fechaInicial || '') < fin;
  return { inicio, entradas, salidas, cierre: round2(inicio + entradas - salidas), lista, antesDeEmpezar, empiezaEsteMes };
}
function ccDebito(deb) {
  const m = mesDebito(deb, ui.mesDeb);
  const actual = saldoDebito(deb).saldo;
  const pasado = ui.mesDeb < todayISO().slice(0, 7);
  return `<div class="cc-wrap"><div class="cc-box">
    <button class="cc${m.antesDeEmpezar ? ' cc--lock' : ''}" style="--cc:${esc(deb.color || COLORES[0])}" data-act="${m.antesDeEmpezar ? 'debLock' : 'openDeb'}" data-id="${esc(deb.id)}" aria-label="${esc(deb.nombre)}">
      <span class="cc-top"><span class="cc-tipo">Débito</span><span class="cc-chip" aria-hidden="true"></span></span>
      <span class="cc-nombre">${esc(deb.nombre)}</span>
      <span class="cc-pie"><span><small>${pasado ? 'Saldo al cierre' : 'Saldo actual'}</small><b>${money(pasado ? m.cierre : actual)}</b></span></span>
      ${m.antesDeEmpezar ? `<span class="cc-candado">${ICONO_CANDADO}<span>Aún no registrada</span></span>` : ''}
    </button></div>
    <div class="cc-uso">
      <div class="cc-info"><span class="cc-movs">${plural(m.lista.length, 'movimiento', 'movimientos')}</span>
        <button class="cc-edit" data-act="editDeb" data-id="${esc(deb.id)}" aria-label="Editar ${esc(deb.nombre)}">✎</button></div></div>
  </div>`;
}
function vDebito() {
  const lista = debitos();
  let h = `<h1>Débito</h1>
    <div class="nav"><button class="round" data-act="debPrev" aria-label="Mes anterior">‹</button>
      <div class="center"><span class="label">Movimientos de</span><b>${esc(mesLargo(ui.mesDeb))}</b></div>
      <button class="round" data-act="debNext" aria-label="Mes siguiente">›</button></div>`;
  if (ui.mesDeb !== todayISO().slice(0, 7)) h += `<p class="sub" style="text-align:center;margin-top:-8px"><button class="link" data-act="debHoy">Ir al mes actual</button></p>`;
  if (!lista.length) return h + '<div class="empty"><b>Agrega tu primera tarjeta de débito</b>Escribe su nombre y cuánto tienes hoy en ella. Toca “+ Débito”.</div>';
  const total = round2(lista.reduce((t, d) => t + saldoDebito(d).saldo, 0));
  const mes = lista.map((d) => mesDebito(d, ui.mesDeb));
  const ent = round2(mes.reduce((t, x) => t + x.entradas, 0)), sal = round2(mes.reduce((t, x) => t + x.salidas, 0));
  h += `<div class="kpis">
    <div class="kpi dark"><span class="label">Saldo total hoy</span><b>${money(total)}</b></div>
    <div class="kpi"><span class="label">Entradas del mes</span><b style="color:var(--good)">+${money(ent)}</b></div>
    <div class="kpi"><span class="label">Salidas del mes</span><b style="color:var(--bad)">−${money(sal)}</b></div>
    <div class="kpi"><span class="label">Movimientos</span><b>${mes.reduce((t, x) => t + x.lista.length, 0)}</b></div></div>`;
  h += `<div class="cc-grid">${lista.map(ccDebito).join('')}</div>
    <p class="meta" style="margin-top:10px">Toca una tarjeta para ver sus entradas, salidas y todos sus movimientos del mes; ✎ para editar sus datos.</p>`;
  return h;
}
function sheetDebMes(id) {
  const deb = D.debito[id];
  if (!deb) return '';
  const m = mesDebito(deb, ui.mesDeb);
  const esActual = ui.mesDeb === todayISO().slice(0, 7);
  const lista = m.lista.slice().sort((a, b) => (b.fecha + (b.hora || '')).localeCompare(a.fecha + (a.hora || '')));
  return `<div class="modal-head"><div style="min-width:0"><span class="label">Movimientos de ${esc(mesLargo(ui.mesDeb))}</span><h2 style="margin:2px 0 0">${esc(deb.nombre)}</h2></div>
      <button type="button" class="btn primary sm" data-act="closeModal">Listo</button></div>
    <div class="cells" style="grid-template-columns:repeat(2,minmax(0,1fr))">
      <div class="cell"><span class="label">${m.empiezaEsteMes ? `Saldo inicial (${esc(fechaCorta(deb.fechaInicial))})` : 'Saldo al inicio del mes'}</span><span class="v">${money(m.inicio)}</span></div>
      <div class="cell final"><span class="label">${esActual ? 'Saldo actual' : 'Saldo al cierre del mes'}</span><span class="v">${money(m.cierre)}</span></div>
      <div class="cell"><span class="label">Entradas</span><span class="v" style="color:var(--good)">+${money(m.entradas)}</span></div>
      <div class="cell"><span class="label">Salidas</span><span class="v" style="color:var(--bad)">−${money(m.salidas)}</span></div>
    </div>
    <h2 style="margin:16px 0 6px;font-size:16px">Desglose del mes</h2>
    ${lista.length ? `<ul class="hist-lista">${lista.map((x) => { const e = efectoDeb(x, deb.id); return `<li><button class="hist-mov" data-act="irMov" data-id="${esc(x.id)}">
        <span>${esc(fechaCorta(x.fecha))} · ${x.tipo === 'transfer' ? '⇄ ' : ''}${esc(x.concepto || tituloMov(x))}<br><small class="meta">${esc(x.metodo || '')}</small></span>
        <span class="amt ${e > 0 ? 'in' : 'out'}">${e > 0 ? '+' : '−'}${money(Math.abs(e))}</span></button></li>`; }).join('')}</ul>`
      : '<p class="meta">Sin movimientos con esta tarjeta en este mes.</p>'}
    <p class="meta" style="margin-top:10px">Toca un movimiento para editarlo.</p>
    <div class="grid2" style="margin-top:14px">
      <button class="btn deb-in" data-act="dmNuevo" data-t="ingreso" data-id="${esc(deb.id)}">＋ Entrada</button>
      <button class="btn deb-out" data-act="dmNuevo" data-t="gasto" data-id="${esc(deb.id)}">− Salida</button></div>
    <button class="btn primary block" style="margin-top:8px" data-act="trNuevo" data-id="${esc(deb.id)}">⇄ Mov interbancario</button>
    <button class="btn ghost block" style="margin-top:8px" data-act="editDeb" data-id="${esc(deb.id)}">Editar tarjeta de débito</button>`;
}
function sheetDeb() {
  const d = ui.debEdit;
  return `<form id="debForm" class="stack" autocomplete="off">
    <div class="row spread"><h2 style="margin:0">${d.id ? 'Editar tarjeta de débito' : 'Nueva tarjeta de débito'}</h2><button type="button" class="x" data-act="closeSheet" aria-label="Cerrar">×</button></div>
    <label class="field" for="d-nombre"><span class="label">Nombre</span><input id="d-nombre" data-df="nombre" value="${esc(d.nombre)}" placeholder="Ej. BBVA nómina" maxlength="40"></label>
    <label class="field" for="d-saldo"><span class="label">Saldo que tienes</span><input id="d-saldo" data-df="saldoInicial" inputmode="decimal" value="${esc(d.saldoInicial)}" placeholder="0.00"></label>
    <label class="field" for="d-fecha"><span class="label">A la fecha de</span><input id="d-fecha" data-df="fechaInicial" type="date" value="${esc(d.fechaInicial)}"></label>
    <p class="hint">Desde esta fecha, las salidas y entradas que anotes con esta tarjeta en Movimientos o Súper ajustan su saldo.</p>
    <div class="field"><span class="label">Color</span><div class="swatches">${COLORES.map((col) => `<button type="button" class="sw" style="background:${col}" data-act="debColor" data-c="${col}" aria-pressed="${d.color === col}" aria-label="Color ${col}"></button>`).join('')}</div></div>
    <p class="msg" id="debMsg" role="alert" style="color:var(--bad)"></p>
    <button class="btn primary block" type="submit">Guardar</button>
    ${d.id ? `<button type="button" class="btn danger block" data-act="delDeb">${ui.armed === 'deb' ? 'Confirmar: eliminar tarjeta de débito' : 'Eliminar tarjeta de débito'}</button>
      <p class="meta">Los movimientos que anotaste con ella se conservan en Movimientos.</p>` : ''}
  </form>`;
}
async function guardarDeb() {
  const d = ui.debEdit, msg = $('#debMsg');
  const saldo = parseMonto(d.saldoInicial);
  const deb = { nombre: String(d.nombre || '').trim(), saldoInicial: Number.isFinite(saldo) ? round2(saldo) : NaN, fechaInicial: d.fechaInicial, color: d.color || COLORES[0] };
  if (!deb.nombre) { msg.textContent = 'Escribe el nombre de la tarjeta.'; return; }
  if (!Number.isFinite(deb.saldoInicial)) { msg.textContent = 'Escribe el saldo que tienes, por ejemplo 3500.00'; return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deb.fechaInicial || '')) { msg.textContent = 'Elige la fecha de ese saldo.'; return; }
  put('debito', d.id || d.nuevoId, deb).catch(() => {});
  cerrarSheet(); toast('Tarjeta de débito guardada');
}

/* Desplegable "¿De dónde lo pagaste?": efectivo, tarjetas de crédito o de débito. */
function opcionesPago(d) {
  const tc = cards();
  const sel = (v) => (d.pago === v ? ' selected' : '');
  let h = `<option value="efectivo"${sel('efectivo')}>Efectivo (no afecta tarjetas)</option>`;
  if (d.tipo !== 'ingreso' && tc.length) h += `<optgroup label="Tarjetas de crédito">${tc.map((c) => `<option value="tc:${esc(c.id)}"${sel('tc:' + c.id)}>${esc(c.nombre)}</option>`).join('')}</optgroup>`;
  if (d.pago === 'viejo') h += `<option value="viejo" selected>${esc(d.metodoViejo)} (anotado antes)</option>`;
  return h;
}
function notaPago(d) {
  if (d.pago.startsWith('tc:')) return 'Se suma a la deuda de esta tarjeta de crédito en su corte.';
  if (d.pago.startsWith('deb:')) return d.tipo === 'ingreso' ? 'Se suma al saldo de esta tarjeta de débito.' : 'Se resta del saldo de esta tarjeta de débito.';
  if (d.pago === 'viejo') return 'Apunte anterior: no afecta ninguna tarjeta. Elige una opción para cambiarlo.';
  return 'El efectivo no afecta ninguna tarjeta.';
}
// Convierte la opción elegida en los campos que se guardan en el movimiento.
function camposPago(d) {
  if (d.pago.startsWith('tc:')) { const c = D.cards[d.pago.slice(3)]; return { metodo: c?.nombre || 'Tarjeta de crédito', cardId: d.pago.slice(3), debitoId: null }; }
  if (d.pago.startsWith('deb:')) { const c = D.debito[d.pago.slice(4)]; return { metodo: c?.nombre || 'Tarjeta de débito', cardId: null, debitoId: d.pago.slice(4) }; }
  if (d.pago === 'viejo') return { metodo: d.metodoViejo, cardId: null, debitoId: null };
  return { metodo: 'Efectivo', cardId: null, debitoId: null };
}
function pagoDeMov(m) {
  if (m.cardId && D.cards[m.cardId]) return { pago: 'tc:' + m.cardId, metodoViejo: '' };
  if (m.debitoId && D.debito[m.debitoId]) return { pago: 'deb:' + m.debitoId, metodoViejo: '' };
  if (!m.metodo || m.metodo === 'Efectivo') return { pago: 'efectivo', metodoViejo: '' };
  return { pago: 'viejo', metodoViejo: m.metodo };
}

/* Mov Interbancario: de efectivo/débito hacia efectivo/débito/crédito. */
function nombreCuenta(v) {
  if (v === 'efectivo') return 'Efectivo';
  if (v.startsWith('deb:')) return D.debito[v.slice(4)]?.nombre || 'Tarjeta de débito';
  if (v.startsWith('tc:')) return D.cards[v.slice(3)]?.nombre || 'Tarjeta de crédito';
  return '';
}
function opcionesCuenta(valor, conCredito) {
  const sel = (v) => (valor === v ? ' selected' : '');
  let h = `<option value=""${sel('')} disabled>Elige…</option><option value="efectivo"${sel('efectivo')}>Efectivo</option>`;
  const db = debitos(), tc = cards();
  if (db.length) h += `<optgroup label="Tarjetas de débito">${db.map((c) => `<option value="deb:${esc(c.id)}"${sel('deb:' + c.id)}>${esc(c.nombre)}</option>`).join('')}</optgroup>`;
  if (conCredito && tc.length) h += `<optgroup label="Tarjetas de crédito (pago)">${tc.map((c) => `<option value="tc:${esc(c.id)}"${sel('tc:' + c.id)}>${esc(c.nombre)}</option>`).join('')}</optgroup>`;
  return h;
}
function notaDestino(d) {
  if (d.destino.startsWith('tc:')) return 'Se resta de la tarjeta de origen. Para bajar la deuda de la tarjeta de crédito, marca “Ya pagué la tarjeta” en Tarjetas.';
  if (d.destino.startsWith('deb:')) return 'Se suma al saldo de esta tarjeta de débito.';
  if (d.destino === 'efectivo') return 'Pasa a efectivo: no se suma a ninguna tarjeta.';
  return '';
}
const tituloMov = (m) => (m.tipo === 'transfer' ? 'Mov interbancario' : m.tipo === 'ingreso' ? 'Entrada' : 'Gasto');

/* Formulario de Mov Interbancario (se abre desde la ventana de una tarjeta de débito). */
function sheetTransfer() {
  const t = ui.trEdit;
  return `<form id="trForm" class="stack" autocomplete="off">
    <div class="modal-head"><div style="min-width:0"><span class="label">${t.id ? 'Editar' : 'Nuevo'}</span><h2 style="margin:2px 0 0">⇄ Mov interbancario</h2></div>
      <button type="button" class="btn ghost sm" data-act="trCancelar">Cancelar</button></div>
    <label class="field" for="t-monto"><span class="label">Monto que moviste</span><input id="t-monto" class="amount" inputmode="decimal" data-tr="monto" value="${esc(t.monto)}" placeholder="0.00"></label>
    <label class="field" for="t-origen"><span class="label">De</span><select id="t-origen" class="pago" data-tr="origen">${opcionesCuenta(t.origen, false)}</select></label>
    <label class="field" for="t-destino"><span class="label">A</span><select id="t-destino" class="pago" data-tr="destino">${opcionesCuenta(t.destino, true)}</select>
      <p class="pago-nota" id="t-nota">${esc(notaDestino(t))}</p></label>
    <label class="field" for="t-concepto"><span class="label">Detalle</span><input id="t-concepto" data-tr="concepto" maxlength="80" value="${esc(t.concepto)}" placeholder="Ej. Parte 1 de Mercado Libre"></label>
    <div class="grid2"><label class="field" for="t-fecha"><span class="label">Fecha</span><input id="t-fecha" type="date" data-tr="fecha" value="${esc(t.fecha)}"></label>
      <label class="field" for="t-hora"><span class="label">Hora</span><input id="t-hora" type="time" data-tr="hora" value="${esc(t.hora)}"></label></div>
    <p class="msg" id="trMsg" role="alert" style="color:var(--bad)">${esc(t.msg || '')}</p>
    <button class="btn primary block" type="submit">${t.id ? 'Guardar cambios' : 'Guardar movimiento'}</button>
    ${t.id ? `<button type="button" class="btn danger block" data-act="trBorrar">${ui.armed === 'tr' ? 'Confirmar: borrar movimiento' : 'Borrar movimiento'}</button>` : ''}
  </form>`;
}
function abrirTransfer(datos, volver) {
  ui.trEdit = { id: null, monto: '', origen: '', destino: '', concepto: '', fecha: todayISO(), hora: ahora(), msg: '', volver: volver || null, ...datos };
  ui.sheet = 'trx'; ui.armed = null; renderSheet(); $('#t-monto')?.focus();
}
function transferDeMov(m) {
  return { id: m.id, monto: String(m.monto), origen: m.origen || '', destino: m.destino || '', concepto: m.concepto || '', fecha: m.fecha, hora: m.hora || '' };
}
function guardarTransfer() {
  const t = ui.trEdit, monto = parseMonto(t.monto);
  const error = (x) => { t.msg = x; const e = $('#trMsg'); if (e) e.textContent = x; };
  if (!(monto > 0)) return error('Escribe un monto mayor que cero, por ejemplo 1500.');
  if (!t.origen || !t.destino) return error('Elige de qué tarjeta sale y a cuál llega el dinero.');
  if (t.origen === t.destino) return error('El origen y el destino deben ser distintos.');
  const mov = { tipo: 'transfer', monto: round2(monto), concepto: String(t.concepto || '').trim(), origen: t.origen, destino: t.destino,
    metodo: `${nombreCuenta(t.origen)} → ${nombreCuenta(t.destino)}`, cardId: null, debitoId: null, fecha: t.fecha || todayISO(), hora: t.hora || '' };
  put('movs', t.id || null, t.id ? mov : { ...mov, anotado: false, creado: Date.now() }).catch(() => {});
  toast(`${t.id ? 'Cambios guardados' : 'Movimiento anotado'}: ${money(mov.monto)} ${mov.metodo}`);
  volverDeTransfer();
}
/* Entrada / Salida anotada desde una tarjeta de débito (la tarjeta va fija). */
function sheetDebMov() {
  const t = ui.dmEdit, deb = D.debito[t.debId];
  const saldo = deb ? saldoDebito(deb).saldo : 0;
  return `<form id="dmForm" class="stack" autocomplete="off">
    <div class="modal-head"><div style="min-width:0"><span class="label">${t.id ? 'Editar' : 'Nueva'} · ${esc(deb?.nombre || 'Tarjeta de débito')}</span>
      <h2 style="margin:2px 0 0">${t.tipo === 'ingreso' ? '＋ Entrada' : '− Salida'}</h2></div>
      <button type="button" class="btn ghost sm" data-act="dmCancelar">Cancelar</button></div>
    <div class="seg" role="group" aria-label="Tipo de movimiento" style="margin:0">
      <button type="button" class="out" data-act="dmTipo" data-t="gasto" aria-pressed="${t.tipo !== 'ingreso'}">Salida</button>
      <button type="button" class="in" data-act="dmTipo" data-t="ingreso" aria-pressed="${t.tipo === 'ingreso'}">Entrada</button></div>
    <label class="field" for="dm-monto"><span class="label">Monto</span><input id="dm-monto" class="amount" inputmode="decimal" data-dm="monto" value="${esc(t.monto)}" placeholder="0.00"></label>
    <label class="field" for="dm-concepto"><span class="label">${t.tipo === 'ingreso' ? '¿De qué?' : '¿En qué?'}</span><input id="dm-concepto" data-dm="concepto" maxlength="80" value="${esc(t.concepto)}" placeholder="${t.tipo === 'ingreso' ? 'Ej. quincena, depósito, reembolso' : 'Ej. súper, gasolina, farmacia'}"></label>
    <div class="grid2"><label class="field" for="dm-fecha"><span class="label">Fecha</span><input id="dm-fecha" type="date" data-dm="fecha" value="${esc(t.fecha)}"></label>
      <label class="field" for="dm-hora"><span class="label">Hora</span><input id="dm-hora" type="time" data-dm="hora" value="${esc(t.hora)}"></label></div>
    <p class="pago-nota">${t.tipo === 'ingreso' ? 'Se suma al saldo de' : 'Se resta del saldo de'} ${esc(deb?.nombre || 'la tarjeta')}. Saldo actual: ${money(saldo)}.</p>
    <p class="msg" id="dmMsg" role="alert" style="color:var(--bad)">${esc(t.msg || '')}</p>
    <button class="btn primary block" type="submit">${t.id ? 'Guardar cambios' : t.tipo === 'ingreso' ? 'Anotar entrada' : 'Anotar salida'}</button>
    ${t.id ? `<button type="button" class="btn danger block" data-act="dmBorrar">${ui.armed === 'dm' ? 'Confirmar: borrar movimiento' : 'Borrar movimiento'}</button>` : ''}
  </form>`;
}
function abrirDebMov(datos, volver) {
  ui.dmEdit = { id: null, tipo: 'gasto', monto: '', concepto: '', fecha: todayISO(), hora: ahora(), msg: '', volver: volver || null, ...datos };
  ui.sheet = 'dmx'; ui.armed = null; renderSheet(); $('#dm-monto')?.focus();
}
function guardarDebMov() {
  const t = ui.dmEdit, deb = D.debito[t.debId], monto = parseMonto(t.monto);
  const error = (x) => { t.msg = x; const e = $('#dmMsg'); if (e) e.textContent = x; };
  if (!deb) return error('Esta tarjeta de débito ya no existe.');
  if (!(monto > 0)) return error('Escribe un monto mayor que cero, por ejemplo 125.50.');
  const mov = { tipo: t.tipo === 'ingreso' ? 'ingreso' : 'gasto', monto: round2(monto), concepto: String(t.concepto || '').trim(),
    metodo: deb.nombre, cardId: null, debitoId: deb.id, pagoTarjeta: null, fecha: t.fecha || todayISO(), hora: t.hora || '' };
  put('movs', t.id || null, t.id ? mov : { ...mov, anotado: false, creado: Date.now() }).catch(() => {});
  toast(`${mov.tipo === 'ingreso' ? 'Entrada' : 'Salida'} de ${money(mov.monto)} ${mov.tipo === 'ingreso' ? 'sumada a' : 'restada de'} ${deb.nombre}. Saldo: ${money(saldoDebito(deb).saldo)}`);
  volverDeDebMov();
}
function volverDeDebMov() {
  const v = ui.dmEdit?.volver;
  ui.dmEdit = null; ui.armed = null;
  if (v) { ui.sheet = v; renderSheet(); } else { cerrarSheet(); render(); }
}
function volverDeTransfer() {
  const v = ui.trEdit?.volver;
  ui.trEdit = null; ui.armed = null;
  if (v) { ui.sheet = v; renderSheet(); } else { cerrarSheet(); render(); }
}

/* ---------- Movimientos (Libreta) ---------- */
function vMovimientos() {
  const d = ui.draft;
  if (d.tipo === 'transfer') d.tipo = 'gasto';
  if (!ui.editMov && String(d.pago || '').startsWith('deb:')) d.pago = 'efectivo';
  let h = `<h1>Movimientos</h1>
    <form class="card stack" id="movForm" autocomplete="off">
      ${ui.editMov ? '<div class="editing"><span>Editando apunte</span><button type="button" class="link" data-act="movCancel">Cancelar</button></div>' : ''}
      <div class="seg" role="group" aria-label="Tipo de movimiento" style="margin:0">
        <button type="button" class="out" data-act="movTipo" data-t="gasto" aria-pressed="${d.tipo === 'gasto'}">Salida</button>
        <button type="button" class="in" data-act="movTipo" data-t="ingreso" aria-pressed="${d.tipo === 'ingreso'}">Entrada</button>
</div>
      <label class="field" for="m-monto"><span class="label">${d.tipo === 'transfer' ? 'Monto que moviste' : 'Monto'}</span><input id="m-monto" class="amount" inputmode="decimal" data-draft="monto" value="${esc(d.monto)}" placeholder="0.00"></label>
      ${d.tipo === 'transfer' ? `
      <label class="field" for="m-origen"><span class="label">De</span>
        <select id="m-origen" class="pago" data-draftsel="origen">${opcionesCuenta(d.origen, false)}</select></label>
      <label class="field" for="m-destino"><span class="label">A</span>
        <select id="m-destino" class="pago" data-draftsel="destino">${opcionesCuenta(d.destino, true)}</select>
        <p class="pago-nota" id="m-destino-nota">${esc(notaDestino(d))}</p></label>
      <label class="field" for="m-concepto"><span class="label">Detalle</span><input id="m-concepto" data-draft="concepto" maxlength="80" value="${esc(d.concepto)}" placeholder="Ej. Parte 1 de Mercado Libre"></label>`
      : `
      <label class="field" for="m-concepto"><span class="label">¿En qué?</span><input id="m-concepto" data-draft="concepto" maxlength="80" value="${esc(d.concepto)}" placeholder="Ej. almuerzo, gasolina, farmacia"></label>
      <label class="field" for="m-pago"><span class="label">${d.tipo === 'ingreso' ? '¿A dónde entró?' : '¿De dónde lo pagaste?'}</span>
        <select id="m-pago" class="pago" data-draftsel="pago">${opcionesPago(d)}</select>
        <p class="pago-nota" id="m-pago-nota">${esc(notaPago(d))}</p></label>`}
      <div class="grid2"><label class="field" for="m-fecha"><span class="label">Fecha</span><input id="m-fecha" type="date" data-draft="fecha" value="${esc(d.fecha)}"></label>
        <label class="field" for="m-hora"><span class="label">Hora</span><input id="m-hora" type="time" data-draft="hora" value="${esc(d.hora)}"></label></div>
      <button class="btn primary block" type="submit">${ui.editMov ? 'Guardar cambios' : d.tipo === 'ingreso' ? 'Anotar entrada' : d.tipo === 'transfer' ? 'Anotar movimiento' : 'Anotar salida'}</button>
      <p class="msg" id="movMsg" role="status">${esc(ui.movMsg || '')}</p>
    </form>`;
  const movs = Object.values(D.movs);
  const vis = movs.filter((m) => (m.fecha || '').slice(0, 7) === ui.mesMov)
    .sort((a, b) => (b.fecha + (b.hora || '')).localeCompare(a.fecha + (a.hora || '')) || (b.creado || 0) - (a.creado || 0));
  const outMes = round2(vis.filter((m) => m.tipo === 'gasto' || !m.tipo).reduce((t, m) => t + m.monto, 0));
  const inMes = round2(vis.filter((m) => m.tipo === 'ingreso').reduce((t, m) => t + m.monto, 0));
  h += `<div class="nav" style="margin-top:22px"><button class="round" data-act="movPrev" aria-label="Mes anterior">‹</button>
      <div class="center"><span class="label">Movimientos de</span><b>${esc(mesLargo(ui.mesMov))}</b></div>
      <button class="round" data-act="movNext" aria-label="Mes siguiente">›</button></div>`;
  if (ui.mesMov !== todayISO().slice(0, 7)) h += `<p class="sub" style="text-align:center;margin-top:-8px"><button class="link" data-act="movHoy">Ir al mes actual</button></p>`;
  h += `<div class="kpis"><div class="kpi"><span class="label">Salidas</span><b style="color:var(--bad)">−${money(outMes)}</b></div>
    <div class="kpi"><span class="label">Entradas</span><b style="color:var(--good)">+${money(inMes)}</b></div></div>`;
  if (!vis.length) {
    return h + `<div class="empty">${movs.length ? `<b>Sin movimientos en ${esc(mesLargo(ui.mesMov))}</b>Cambia de mes con las flechas.` : '<b>Aún no hay apuntes</b>Escribe el monto, de dónde lo pagaste y toca Anotar.'}</div>`;
  }
  const seccionDia = (f, lista) => {
    const out = lista.filter((m) => m.tipo === 'gasto' || !m.tipo).reduce((t, m) => t + m.monto, 0);
    const inn = lista.filter((m) => m.tipo === 'ingreso').reduce((t, m) => t + m.monto, 0);
    return `<section class="day"><div class="day-head"><b>${f === todayISO() ? 'Hoy' : esc(fechaLarga(f))}</b>
      <span class="day-tot">${out ? `<span>−${money(round2(out))}</span>` : ''}${inn ? `<span>+${money(round2(inn))}</span>` : ''}</span></div>
      <ul class="items">${lista.map((m) => `<li class="it it--sin">
        <button class="what" data-act="movEdit" data-id="${esc(m.id)}"><b>${m.tipo === 'transfer' ? '⇄ ' : ''}${esc(m.concepto || tituloMov(m))}</b>
          <span>${esc([m.metodo, m.hora].filter(Boolean).join(' · '))}</span></button>
        <span class="right"><span class="amt ${m.tipo === 'ingreso' ? 'in' : m.tipo === 'transfer' ? 'tr' : 'out'}">${m.tipo === 'ingreso' ? '+' : m.tipo === 'transfer' ? '' : '−'}${money(m.monto)}</span>
          <button class="x ${ui.armed === 'm' + m.id ? 'armed' : ''}" data-act="movDel" data-id="${esc(m.id)}" aria-label="Borrar">${ui.armed === 'm' + m.id ? '¿Borrar?' : '×'}</button></span>
      </li>`).join('')}</ul></section>`;
  };
  const dias = {};
  vis.forEach((m) => { (dias[m.fecha] = dias[m.fecha] || []).push(m); });
  h += `<p class="meta" style="margin:0 0 8px">${plural(vis.length, 'movimiento', 'movimientos')} en el mes. Toca uno para editarlo.</p>`;
  h += '<div class="stack">' + Object.keys(dias).sort().reverse().map((f) => seccionDia(f, dias[f])).join('') + '</div>';
  return h;
}

/* ---------- Súper ---------- */
function vSuper() {
  const items = Object.values(D.super);
  const deTienda = (t) => items.filter((i) => (TIENDAS.includes(i.tienda) ? i.tienda : 'Otros') === t);
  const lista = deTienda(ui.tienda).sort((a, b) => (a.comprado - b.comprado) || (a.creado || 0) - (b.creado || 0));
  let h = `<h1>Súper</h1><div class="chips">${TIENDAS.map((t) => {
    const n = deTienda(t).filter((i) => !i.comprado).length;
    return `<button class="chip" data-act="tienda" data-t="${esc(t)}" aria-pressed="${ui.tienda === t}">${esc(t)}${n ? `<span class="n">${n}</span>` : ''}</button>`;
  }).join('')}</div>
    <form class="card stack" id="superForm" autocomplete="off">
      <div class="grid2" style="grid-template-columns:minmax(0,2fr) minmax(0,1fr)">
        <label class="field" for="s-prod"><span class="label">Se me acabó…</span><input id="s-prod" maxlength="60" placeholder="Ej. leche, huevo, café"></label>
        <label class="field" for="s-cant"><span class="label">Cantidad</span><input id="s-cant" maxlength="12" placeholder="Opcional"></label></div>
      <button class="btn primary block" type="submit">Agregar a ${esc(ui.tienda)}</button>
      <p class="msg" id="superMsg" role="status">${esc(ui.superMsg || '')}</p></form>
    <div class="row spread" style="margin:22px 0 10px"><h2 style="margin:0">Lista de ${esc(ui.tienda)}</h2>
      <button class="chip" data-act="superLimpiar">${ui.armed === 'limpiar' ? `¿Quitar ${lista.filter((i) => i.comprado).length}?` : 'Quitar lo comprado'}</button></div>`;
  if (!lista.length) return h + `<div class="empty"><b>Nada pendiente</b>Anota arriba lo que se te vaya acabando para ${esc(ui.tienda)}.</div>`;
  const falt = lista.filter((i) => !i.comprado).length;
  h += `<section class="day"><ul class="items">${lista.map((i) => `<li class="it ${i.comprado ? 'done' : ''}">
    <button class="tick" data-act="superTick" data-id="${esc(i.id)}" aria-label="${i.comprado ? 'Marcar como pendiente' : 'Marcar como comprado'}">${i.comprado ? '✓' : ''}</button>
    <span class="what"><b>${esc(i.nombre)}</b>${i.cant ? `<span>Cantidad: ${esc(i.cant)}</span>` : ''}</span>
    <span class="right"><button class="x ${ui.armed === 's' + i.id ? 'armed' : ''}" data-act="superDel" data-id="${esc(i.id)}" aria-label="Borrar">${ui.armed === 's' + i.id ? '¿Borrar?' : '×'}</button></span></li>`).join('')}</ul>
    <div class="day-head" style="border-top:1px solid var(--line);border-bottom:0"><span class="meta">Te faltan</span><span class="day-tot">${falt} de ${lista.length}</span></div></section>`;
  if (lista.some((i) => i.comprado)) h += `<button class="btn dark block" style="margin-top:12px" data-act="superPagar">Ya pagué: anotar el gasto de esta compra</button>`;
  return h;
}

/* ---------- hojas ---------- */
function renderSheet() {
  const s = $('#sheet');
  document.body.classList.toggle('bloqueado', !!ui.sheet);
  if (!ui.sheet) { s.hidden = true; s.innerHTML = ''; return; }
  s.hidden = false;
  s.classList.toggle('fijo', esModal());
  if (ui.sheet === 'cuenta') s.innerHTML = `<div class="panel" role="dialog" aria-modal="true" aria-label="Cuenta y sincronización"><div class="grab"></div>${sheetCuenta()}</div>`;
  if (ui.sheet.startsWith('tcm:')) s.innerHTML = `<div class="panel modal" role="dialog" aria-modal="true" aria-label="Tarjeta de crédito">${sheetTC(ui.sheet.slice(4))}</div>`;
  if (ui.sheet.startsWith('debm:')) s.innerHTML = `<div class="panel modal" role="dialog" aria-modal="true" aria-label="Tarjeta de débito">${sheetDebMes(ui.sheet.slice(5))}</div>`;
  if (ui.sheet === 'superPago') s.innerHTML = `<div class="panel" role="dialog" aria-modal="true" aria-label="¿Con qué pagaste?"><div class="grab"></div>
    <div class="row spread"><h2 style="margin:0">¿Con qué pagaste en ${esc(ui.tienda)}?</h2><button type="button" class="x" data-act="closeSheet" aria-label="Cerrar">×</button></div>
    <p class="sub" style="margin:6px 0 12px">Con débito se resta del saldo de esa tarjeta. Efectivo o crédito se anotan en Movimientos.</p>
    <div class="stack">${debitos().map((d) => `<button class="btn ghost block" data-act="superPagoDeb" data-id="${esc(d.id)}">Débito · ${esc(d.nombre)}</button>`).join('')}
      <button class="btn block" data-act="superPagoMov">Efectivo o tarjeta de crédito</button></div></div>`;
  if (ui.sheet === 'dmx') s.innerHTML = `<div class="panel modal" role="dialog" aria-modal="true" aria-label="Movimiento de débito">${sheetDebMov()}</div>`;
  if (ui.sheet === 'trx') s.innerHTML = `<div class="panel modal" role="dialog" aria-modal="true" aria-label="Mov interbancario">${sheetTransfer()}</div>`;
  if (ui.sheet === 'deb') s.innerHTML = `<div class="panel" role="dialog" aria-modal="true" aria-label="Tarjeta de débito"><div class="grab"></div>${sheetDeb()}</div>`;
  if (ui.sheet === 'card') s.innerHTML = `<div class="panel" role="dialog" aria-modal="true" aria-label="Tarjeta"><div class="grab"></div>${sheetCard()}</div>`;
  if (ui.sheet.startsWith('hist:')) s.innerHTML = `<div class="panel" role="dialog" aria-modal="true" aria-label="Historial"><div class="grab"></div>${sheetHist(ui.sheet.slice(5))}</div>`;
}
function sheetCard() {
  const c = ui.cardEdit;
  return `<form id="cardForm" class="stack" autocomplete="off">
    <div class="row spread"><h2 style="margin:0">${c.id ? 'Editar tarjeta' : 'Nueva tarjeta'}</h2><button type="button" class="x" data-act="closeSheet" aria-label="Cerrar">×</button></div>
    <label class="field" for="f-nombre"><span class="label">Nombre</span><input id="f-nombre" data-cf="nombre" value="${esc(c.nombre)}" placeholder="Ej. BBVA Oro" maxlength="40"></label>
    <div class="grid2">
      <label class="field" for="f-corte"><span class="label">Día de corte</span><input id="f-corte" data-cf="diaCorte" type="number" min="1" max="31" value="${esc(c.diaCorte)}"></label>
      <label class="field" for="f-pago"><span class="label">Día límite de pago</span><input id="f-pago" data-cf="diaPago" type="number" min="1" max="31" value="${esc(c.diaPago)}"></label></div>
      <label class="field" for="f-mes"><span class="label">Mes del primer corte</span><input id="f-mes" data-cf="mesInicial" type="month" value="${esc(c.mesInicial)}"></label>
      <label class="field" for="f-deuda"><span class="label">Deuda en ese corte</span><input id="f-deuda" data-cf="deudaInicial" inputmode="decimal" value="${esc(c.deudaInicial)}" placeholder="0.00"></label>
    <div class="field"><span class="label">¿Cuándo separas el pago?</span>
      <div class="seg" role="group" aria-label="Cuándo separas el pago" style="margin:0">
        <button type="button" data-act="separar" data-v="despues" aria-pressed="${c.separar !== 'antes'}">Después del corte</button>
        <button type="button" data-act="separar" data-v="antes" aria-pressed="${c.separar === 'antes'}">Antes del corte</button></div>
      <span class="meta">${c.separar === 'antes' ? 'Mes corriente: apartas en las dos quincenas que llegan hasta el corte (por ejemplo, un pago domiciliado).' : 'Apartas en las quincenas entre el corte y la fecha límite de pago.'}</span></div>
    <div class="field"><span class="label">Color</span><div class="swatches">${COLORES.map((col) => `<button type="button" class="sw" style="background:${col}" data-act="color" data-c="${col}" aria-pressed="${c.color === col}" aria-label="Color ${col}"></button>`).join('')}</div></div>
    <p class="hint" id="cardPreview">${esc(previewCard(c))}</p>
    <p class="msg" id="cardMsg" role="alert" style="color:var(--bad)"></p>
    <button class="btn primary block" type="submit">Guardar</button>
    ${c.id ? `<button type="button" class="btn danger block" data-act="delCard">${ui.armed === 'card' ? 'Confirmar: borrar tarjeta y su historial' : 'Eliminar tarjeta'}</button>` : ''}
  </form>`;
}
function previewCard(c) {
  const dc = Number(c.diaCorte), dp = Number(c.diaPago);
  if (!(dc >= 1 && dc <= 31 && dp >= 1 && dp <= 31) || dc === dp) return 'Escribe los días de corte y de pago para ver en qué quincenas separas.';
  const mes = c.mesInicial || ui.mes;
  const r = computeCard({ id: '_', diaCorte: dc, diaPago: dp, mesInicial: mes, deudaInicial: 0, separar: c.separar === 'antes' ? 'antes' : undefined }, {}, mes)[0];
  return `Corte ${fechaCorta(r.corte)} → pago ${fechaCorta(r.limite)}. Separas en: ${r.quincenas.map((q) => fechaCorta(q.fecha)).join(' y ')}.`;
}
function sheetHist(id) {
  const card = D.cards[id];
  if (!card) return '';
  const movs = movsList();
  const deEstaTarjeta = movs.filter((m) => m.cardId === card.id && m.tipo !== 'ingreso' && m.tipo !== 'transfer' && !m.pagoTarjeta);
  // El historial llega hasta el corte donde cae la compra más reciente (aunque sea un corte futuro).
  let hasta = [ui.mes, todayISO().slice(0, 7), card.mesInicial].sort().pop();
  for (let i = 0; i < 24 && deEstaTarjeta.some((m) => m.fecha > cycleDates(card, hasta).corte); i++) hasta = addMonths(hasta, 1);
  const rows = computeCard(card, D.periodos, hasta, todayISO(), movs).reverse();
  const inicioRegistro = cycleDates(card, addMonths(card.mesInicial, -1)).corte;
  const previas = deEstaTarjeta.filter((m) => m.fecha <= inicioRegistro);
  const pagosMov = movs.filter((m) => m.tipo === 'transfer' && m.destino === 'tc:' + card.id)
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
  const item = (m) => `<li><button class="hist-mov" data-act="irMov" data-id="${esc(m.id)}">
      <span>${esc(fechaCorta(m.fecha))} · ${esc(m.concepto || tituloMov(m))}</span><span class="num">${money(m.monto)}</span></button></li>`;
  const futuro = (r) => r.corte > todayISO();
  return `<div class="row spread"><h2 style="margin:0">${esc(card.nombre)}</h2><button type="button" class="x" data-act="closeSheet" aria-label="Cerrar">×</button></div>
    <p class="sub">Historial por corte. Toca un mes para abrirlo y “Ver compras” para ver qué se sumó. Toca una compra para editarla.</p>
    <div class="hist"><div class="hrow h"><span>Corte</span><span class="r">Deuda actual</span><span class="r">Pagado</span><span class="r">Deuda final</span></div>
    ${rows.map((r) => `<div class="hrow"><button class="link" style="text-align:left;padding:0" data-act="irMes" data-mes="${r.mes}">${esc(mesLargo(r.mes))}${futuro(r) ? '<br><small class="meta">corte próximo</small>' : ''}</button>
      <span class="r">${money(r.deudaActual)}${r.comprasSumadas ? `<br><small class="meta">+${money(r.comprasSumadas)} compras</small>` : ''}${r.ajuste ? `<br><small class="meta">+${money(r.ajuste)} int.</small>` : ''}</span>
      <span class="r">${r.pagado ? money(r.depositado) : '—'}</span><span class="r"><b>${money(r.deudaFinal)}</b></span></div>
      ${r.compras.n ? `<details class="hist-det"><summary>Ver compras · ${plural(r.compras.n, 'compra', 'compras')} · ${money(r.compras.total)}</summary>
        <p class="meta">Del ${esc(fechaCorta(addDayISO(r.compras.desde, 1)))} al ${esc(fechaCorta(r.compras.corte))}${r.inicial ? '. No se suman: es el primer mes y la deuda inicial ya las incluye.' : ''}</p>
        <ul class="hist-lista">${r.compras.lista.map(item).join('')}</ul></details>` : ''}`).join('')}</div>
    ${previas.length ? `<details class="hist-det aparte"><summary>Compras antes del primer corte registrado · ${plural(previas.length, 'compra', 'compras')} · ${money(round2(previas.reduce((t, m) => t + m.monto, 0)))}</summary>
      <p class="meta">Tienen fecha hasta el ${esc(fechaCorta(inicioRegistro))}, antes del corte de ${esc(mesLargo(card.mesInicial))}: no se suman a ningún mes.</p>
      <ul class="hist-lista">${previas.map(item).join('')}</ul></details>` : ''}
    ${pagosMov.length ? `<details class="hist-det aparte"><summary>Pagos por Mov Interbancario · ${plural(pagosMov.length, 'pago', 'pagos')} · ${money(round2(pagosMov.reduce((t, m) => t + m.monto, 0)))}</summary>
      <p class="meta">No restan deuda: la deuda baja con “Ya pagué la tarjeta” en cada corte.</p>
      <ul class="hist-lista">${pagosMov.map(item).join('')}</ul></details>` : ''}`;
}

/* ---------- eventos ---------- */
document.addEventListener('input', (ev) => {
  const el = ev.target;
  if (el.dataset.draft && ui.movMsg) avisoMov('');
  if ((el.id === 's-prod' || el.id === 's-cant') && ui.superMsg) avisoSuper('');
  if (el.dataset.draft) {
    ui.draft[el.dataset.draft] = el.value;
  }
  if (el.dataset.df && ui.debEdit) ui.debEdit[el.dataset.df] = el.value;
  if (el.dataset.dm && ui.dmEdit) { ui.dmEdit[el.dataset.dm] = el.value; if (ui.dmEdit.msg) { ui.dmEdit.msg = ''; const e = $('#dmMsg'); if (e) e.textContent = ''; } }
  if (el.dataset.tr && ui.trEdit) { ui.trEdit[el.dataset.tr] = el.value; if (ui.trEdit.msg) { ui.trEdit.msg = ''; const e = $('#trMsg'); if (e) e.textContent = ''; } }
  if (el.dataset.cf && ui.cardEdit) {
    ui.cardEdit[el.dataset.cf] = el.value;
    const pv = $('#cardPreview'); if (pv) pv.textContent = previewCard(ui.cardEdit);
  }
});

/* Toques en el celular: si la pantalla se redibuja (o se recorre al cerrarse el teclado) entre que
   pones el dedo y lo levantas, el toque puede caer en otra casilla. Por eso:
   1) los datos que llegan mientras tocas esperan a que termine el toque para redibujar, y
   2) una casilla solo cambia si el toque empezó sobre esa misma casilla. */
const toque = { activo: false, fin: 0, inicio: 0, casilla: null };
document.addEventListener('pointerdown', (ev) => {
  toque.activo = true; toque.inicio = Date.now();
  toque.casilla = ev.target.closest?.('.ck')?.querySelector('input[type="checkbox"]')?.id || null;
}, true);
['pointerup', 'pointercancel'].forEach((t) => document.addEventListener(t, () => { toque.activo = false; toque.fin = Date.now(); }, true));
function pedirRender() {
  clearTimeout(pedirRender.t);
  if (toque.activo || Date.now() - toque.fin < 250) { pedirRender.t = setTimeout(pedirRender, 120); return; }
  render();
}

document.addEventListener('change', async (ev) => {
  const el = ev.target;
  if (el.dataset.tr && ui.trEdit) {
    ui.trEdit[el.dataset.tr] = el.value;
    const n = $('#t-nota'); if (n) n.textContent = notaDestino(ui.trEdit);
    return;
  }
  if (el.dataset.draftsel) {
    ui.draft[el.dataset.draftsel] = el.value;
    const n = $('#m-pago-nota'); if (n) n.textContent = notaPago(ui.draft);
    const nd = $('#m-destino-nota'); if (nd) nd.textContent = notaDestino(ui.draft);
    return;
  }
  const k = el.dataset.ch;
  if (!k) return;
  if (el.type === 'checkbox' && Date.now() - toque.inicio < 1500 && toque.casilla !== el.id) {
    el.checked = !el.checked; // toque que empezó en otro lugar: no cambiar esta casilla
    return;
  }
  const { card, mes } = el.dataset;
  const p = D.periodos[`${card}_${mes}`] || {};
  let patch;
  if (k === 'q') patch = { [`q${el.dataset.n}`]: el.checked, [`q${el.dataset.n}Fecha`]: el.checked ? todayISO() : null };
  else if (k === 'pagado') { patch = { pagado: el.checked }; if (el.checked && !p.fechaReal) patch.fechaReal = todayISO(); }
  else if (k === 'fechaReal') { patch = { fechaReal: el.value || null }; if (el.value) patch.pagado = true; }
  else if (k === 'qMonto') {
    const v = parseMonto(el.value);
    patch = { [`q${el.dataset.n}Monto`]: Number.isFinite(v) && v >= 0 ? round2(v) : null };
  } else {
    const v = parseMonto(el.value);
    if (el.value.trim() && !Number.isFinite(v)) { toast('Escribe solo números, por ejemplo 1250.50'); return; }
    patch = { [k]: Number.isFinite(v) ? round2(v) : null };
  }
  // Con las dos quincenas apartadas (monto escrito y marcadas), el Pago del corte es su suma.
  if (k === 'q' || k === 'qMonto') {
    const x = { ...p, ...patch };
    if (x.q1 && x.q2 && hasNum(x.q1Monto) && hasNum(x.q2Monto) && (x.q1Monto > 0 || x.q2Monto > 0)) {
      const suma = round2(Number(x.q1Monto) + Number(x.q2Monto));
      if (!hasNum(p.pagoMes) || Number(p.pagoMes) !== suma) { patch.pagoMes = suma; toast(`Pago del corte de ${D.cards[card]?.nombre || 'la tarjeta'}: ${money(suma)}`); }
    }
  }
  await put('periodos', `${card}_${mes}`, { cardId: card, mes, ...patch }).catch(() => {});
});

document.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = ev.target;
  if (f.id === 'movForm') {
    const d = ui.draft, monto = parseMonto(d.monto);
    if (!(monto > 0)) { avisoMov('Escribe un monto mayor que cero, por ejemplo 125.50.'); $('#m-monto').focus(); return; }
    if (d.tipo === 'transfer') {
      if (!d.origen || !d.destino) { avisoMov('Elige de qué tarjeta sale y a cuál llega el dinero.'); return; }
      if (d.origen === d.destino) { avisoMov('El origen y el destino deben ser distintos.'); return; }
    }
    const mov = d.tipo === 'transfer' ? {
      tipo: 'transfer', monto: round2(monto), concepto: d.concepto.trim(), origen: d.origen, destino: d.destino,
      metodo: `${nombreCuenta(d.origen)} → ${nombreCuenta(d.destino)}`, cardId: null, debitoId: null, fecha: d.fecha || todayISO(), hora: d.hora || '',
    } : { tipo: d.tipo, monto: round2(monto), concepto: d.concepto.trim(), ...camposPago(d), pagoTarjeta: d.pagoTarjeta || null, fecha: d.fecha || todayISO(), hora: d.hora || '' };
    try {
      if (ui.editMov) await put('movs', ui.editMov, mov);
      else await put('movs', null, { ...mov, anotado: false, creado: Date.now() });
      ui.mesMov = (mov.fecha || todayISO()).slice(0, 7);
      const txt = ui.editMov ? 'Cambios guardados.' : d.tipo === 'transfer' ? `Movimiento de ${money(mov.monto)} anotado: ${mov.metodo}.` : `${d.tipo === 'ingreso' ? 'Entrada' : 'Salida'} de ${money(mov.monto)} anotada.`;
      ui.editMov = null; ui.draft = nuevoDraft({ tipo: d.tipo, pago: d.pago === 'viejo' ? 'efectivo' : d.pago, origen: d.origen }); render();
      avisoMov(txt); $('#m-monto')?.focus();
    } catch { /* toast ya avisó */ }
  }
  if (f.id === 'superForm') {
    const nombre = $('#s-prod').value.trim();
    if (!nombre) { avisoSuper('Escribe qué necesitas comprar.'); $('#s-prod').focus(); return; }
    try {
      await put('super', null, { tienda: ui.tienda, nombre, cant: $('#s-cant').value.trim(), comprado: false, creado: Date.now() });
      render(); avisoSuper(`${nombre} agregado a ${ui.tienda}.`); $('#s-prod').focus();
    } catch { /* toast ya avisó */ }
  }
  if (f.id === 'cardForm') guardarCard();
  if (f.id === 'debForm') guardarDeb();
  if (f.id === 'trForm') guardarTransfer();
  if (f.id === 'dmForm') guardarDebMov();
});

async function guardarCard() {
  const c = ui.cardEdit, msg = $('#cardMsg');
  const card = {
    nombre: String(c.nombre).trim(), diaCorte: Number(c.diaCorte), diaPago: Number(c.diaPago),
    deudaInicial: round2(Number.isFinite(parseMonto(c.deudaInicial)) ? parseMonto(c.deudaInicial) : 0), mesInicial: c.mesInicial, color: c.color || COLORES[0], separar: c.separar === 'antes' ? 'antes' : 'despues',
  };
  if (!card.nombre) { msg.textContent = 'Escribe el nombre de la tarjeta.'; return; }
  if (!(card.diaCorte >= 1 && card.diaCorte <= 31 && card.diaPago >= 1 && card.diaPago <= 31)) { msg.textContent = 'Los días de corte y de pago van del 1 al 31.'; return; }
  if (card.diaCorte === card.diaPago) { msg.textContent = 'El día de pago debe ser distinto al día de corte.'; return; }
  if (!/^\d{4}-\d{2}$/.test(card.mesInicial || '')) { msg.textContent = 'Elige el mes del primer corte que vas a registrar.'; return; }
  if (ui.guardando) return;
  ui.guardando = true;
  const btn = $('#cardForm button[type="submit"]');
  if (btn) { btn.disabled = true; btn.textContent = 'Guardando…'; }
  // El id se fija al abrir el formulario: si se toca Guardar dos veces, se actualiza la misma tarjeta.
  const pendiente = put('cards', c.id || c.nuevoId, card).catch(() => null);
  cerrarSheet(); toast('Tarjeta guardada');
  await pendiente;
  ui.guardando = false;
}

function irTab(t) { ui.tab = t; ui.armed = null; guardar('cg-tab', t); render(); window.scrollTo(0, 0); }
const esModal = () => !!ui.sheet && (/^(tcm|debm):/.test(ui.sheet) || ui.sheet === 'trx' || ui.sheet === 'dmx');
function cerrarSheet() { ui.sheet = null; ui.cardEdit = null; ui.debEdit = null; ui.armed = null; renderSheet(); }
function armar(key) {
  ui.armed = key; render();
  clearTimeout(armar.t); armar.t = setTimeout(() => { if (ui.armed === key) { ui.armed = null; render(); } }, 3500);
}

document.addEventListener('click', async (ev) => {
  if (ev.target.id === 'sheet') { if (!esModal()) cerrarSheet(); return; }
  const el = ev.target.closest('[data-act],[data-tab]');
  if (!el) return;
  if (el.dataset.tab) { irTab(el.dataset.tab); return; }
  const a = el.dataset.act, id = el.dataset.id;
  switch (a) {
    case 'toast': $('#toast').hidden = true; toast.fn?.(); break;
    case 'signIn':
      try { ui.syncMsg = ''; await store.signIn(); } catch (e) { ui.syncMsg = `No se pudo iniciar sesión: ${e.message || e}`; toast('No se pudo iniciar sesión'); renderSheet(); }
      break;
    case 'signOut': await store.signOut(); ui.syncMsg = ''; renderSheet(); break;
    case 'cuenta': ui.sheet = 'cuenta'; ui.syncMsg = ''; renderSheet(); break;
    case 'syncNow': {
      ui.syncMsg = 'Revisando tu nube…'; renderSheet();
      const r = await store.sincronizarAhora();
      ui.syncMsg = r.error ? (r.error === 'offline' ? 'Sin conexión. Se sincronizará cuando vuelva el internet.' : r.error === 'sinsesion' ? 'Inicia sesión para sincronizar.' : `Error al sincronizar: ${r.detalle || ''}`)
        : `Listo. Bajé ${plural(r.bajados, 'elemento nuevo', 'elementos nuevos')} y subí ${plural(r.subidos, 'cambio', 'cambios')} de este teléfono. No se borró nada.`;
      renderSheet(); break;
    }
    case 'mesPrev': ui.mes = addMonths(ui.mes, -1); render(); break;
    case 'mesNext': ui.mes = addMonths(ui.mes, 1); render(); break;
    case 'mesHoy': ui.mes = todayISO().slice(0, 7); render(); break;
    case 'irPend': {
      ui.mes = el.dataset.mes; ui.sheet = 'tcm:' + el.dataset.card; ui.armed = null; render(); renderSheet(); break;
    }
    case 'irMes': ui.mes = el.dataset.mes; ui.tab = 'tarjetas'; cerrarSheet(); render(); break;
    case 'qPrev': ui.payday = shiftPayday(ui.payday, -1); render(); break;
    case 'qNext': ui.payday = shiftPayday(ui.payday, 1); render(); break;
    case 'qHoy': ui.payday = nextPayday(todayISO()); render(); break;
    case 'addDeb':
      ui.debEdit = { id: null, nuevoId: 'db' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), nombre: '', saldoInicial: '', fechaInicial: todayISO(), color: COLORES[debitos().length % COLORES.length] };
      ui.sheet = 'deb'; ui.armed = null; renderSheet(); $('#d-nombre')?.focus(); break;
    case 'editDeb': { const x = D.debito[el.dataset.id]; ui.debEdit = { ...x, saldoInicial: String(x.saldoInicial ?? '') }; ui.sheet = 'deb'; ui.armed = null; renderSheet(); break; }
    case 'debColor': ui.debEdit.color = el.dataset.c; renderSheet(); break;
    case 'delDeb':
      if (ui.armed !== 'deb') { ui.armed = 'deb'; renderSheet(); break; }
      del('debito', ui.debEdit.id); cerrarSheet(); toast('Tarjeta de débito eliminada'); break;
    case 'addCard':
      ui.cardEdit = { id: null, nuevoId: 'tc' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), nombre: '', diaCorte: '', diaPago: '', deudaInicial: '', mesInicial: ui.mes, color: COLORES[cards().length % COLORES.length] };
      ui.sheet = 'card'; ui.armed = null; renderSheet(); $('#f-nombre')?.focus(); break;
    case 'editCard': if (esModal()) document.activeElement?.blur?.(); ui.cardEdit = { ...D.cards[el.dataset.card] }; ui.sheet = 'card'; ui.armed = null; renderSheet(); break;
    case 'color': ui.cardEdit.color = el.dataset.c; renderSheet(); break;
    case 'separar': ui.cardEdit.separar = el.dataset.v; renderSheet(); break;
    case 'delCard':
      if (ui.armed !== 'card') { ui.armed = 'card'; renderSheet(); break; }
      try {
        const cid = ui.cardEdit.id;
        await store.delMany([...Object.values(D.periodos).filter((p) => p.cardId === cid).map((p) => ['periodos', p.id]), ['cards', cid]]);
        cerrarSheet(); toast('Tarjeta eliminada');
      } catch { toast('No se pudo eliminar. Revisa tu conexión.'); }
      break;
    case 'history': if (esModal()) document.activeElement?.blur?.(); ui.sheet = 'hist:' + el.dataset.card; renderSheet(); break;
    case 'closeSheet': cerrarSheet(); break;
    case 'dmNuevo': abrirDebMov({ tipo: el.dataset.t, debId: el.dataset.id }, 'debm:' + el.dataset.id); break;
    case 'dmTipo': ui.dmEdit.tipo = el.dataset.t; renderSheet(); break;
    case 'dmCancelar': volverDeDebMov(); break;
    case 'dmBorrar':
      if (ui.armed !== 'dm') { ui.armed = 'dm'; renderSheet(); break; }
      del('movs', ui.dmEdit.id); toast('Movimiento borrado'); volverDeDebMov(); break;
    case 'trNuevo': abrirTransfer({ origen: 'deb:' + el.dataset.id }, 'debm:' + el.dataset.id); break;
    case 'trCancelar': volverDeTransfer(); break;
    case 'trBorrar':
      if (ui.armed !== 'tr') { ui.armed = 'tr'; renderSheet(); break; }
      del('movs', ui.trEdit.id); toast('Movimiento borrado'); volverDeTransfer(); break;
    case 'closeModal': document.activeElement?.blur?.(); setTimeout(() => { cerrarSheet(); render(); }, 0); break;
    case 'openTC': ui.sheet = 'tcm:' + el.dataset.card; ui.armed = null; renderSheet(); break;
    case 'tcLock': toast('Bloqueada: sin adeudo ni compras en este corte. Usa ✎ para editarla.'); break;
    case 'openDeb': ui.sheet = 'debm:' + el.dataset.id; ui.armed = null; renderSheet(); break;
    case 'debLock': toast('Esta tarjeta empieza después de este mes.'); break;
    case 'debPrev': ui.mesDeb = addMonths(ui.mesDeb, -1); render(); break;
    case 'debNext': ui.mesDeb = addMonths(ui.mesDeb, 1); render(); break;
    case 'debHoy': ui.mesDeb = todayISO().slice(0, 7); render(); break;
    case 'fold': {
      const k = el.dataset.card;
      if (ui.contraidas.has(k)) ui.contraidas.delete(k); else ui.contraidas.add(k);
      guardar('cg-contraidas', JSON.stringify([...ui.contraidas])); render(); break;
    }
    case 'tip': { const k = el.dataset.k; if (ui.tips.has(k)) ui.tips.delete(k); else ui.tips.add(k); render(); break; }
    case 'movTipo':
      ui.draft.tipo = el.dataset.t; ui.movMsg = '';
      if (ui.draft.tipo === 'ingreso' && ui.draft.pago.startsWith('tc:')) ui.draft.pago = 'efectivo';
      if (ui.draft.tipo === 'transfer' && !ui.draft.origen && debitos().length) ui.draft.origen = 'deb:' + debitos()[0].id;
      render(); break;
    case 'movPrev': ui.mesMov = addMonths(ui.mesMov, -1); render(); break;
    case 'movNext': ui.mesMov = addMonths(ui.mesMov, 1); render(); break;
    case 'movHoy': ui.mesMov = todayISO().slice(0, 7); render(); break;
    case 'movEdit': {
      const m = D.movs[id];
      if (m?.tipo === 'transfer') { abrirTransfer(transferDeMov(m), null); break; }
      if (m?.debitoId && D.debito[m.debitoId]) {
        abrirDebMov({ id: m.id, tipo: m.tipo === 'ingreso' ? 'ingreso' : 'gasto', monto: String(m.monto), concepto: m.concepto || '', fecha: m.fecha, hora: m.hora || '', debId: m.debitoId }, null);
        break;
      }
      ui.editMov = id; ui.draft = { tipo: m.tipo || 'gasto', monto: String(m.monto), concepto: m.concepto || '', ...pagoDeMov(m), origen: m.origen || '', destino: m.destino || '', pagoTarjeta: m.pagoTarjeta || null, fecha: m.fecha, hora: m.hora || '' };
      render(); window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); $('#m-monto')?.focus({ preventScroll: true }); break;
    }
    case 'irMov': {
      const m = D.movs[el.dataset.id];
      if (!m) break;
      if (m.tipo === 'transfer') { abrirTransfer(transferDeMov(m), ui.sheet && esModal() ? ui.sheet : null); break; }
      if (m.debitoId && D.debito[m.debitoId] && /^debm:/.test(ui.sheet || '')) {
        abrirDebMov({ id: m.id, tipo: m.tipo === 'ingreso' ? 'ingreso' : 'gasto', monto: String(m.monto), concepto: m.concepto || '', fecha: m.fecha, hora: m.hora || '', debId: m.debitoId }, ui.sheet);
        break;
      }
      cerrarSheet(); ui.tab = 'movimientos'; guardar('cg-tab', 'movimientos'); ui.movMsg = '';
      ui.editMov = m.id; ui.draft = { tipo: m.tipo || 'gasto', monto: String(m.monto), concepto: m.concepto || '', ...pagoDeMov(m), origen: m.origen || '', destino: m.destino || '', pagoTarjeta: m.pagoTarjeta || null, fecha: m.fecha, hora: m.hora || '' };
      render(); window.scrollTo(0, 0); $('#m-monto')?.focus({ preventScroll: true }); break;
    }
    case 'movCancel': ui.editMov = null; ui.draft = nuevoDraft(); render(); break;
    case 'movDel': if (ui.armed === 'm' + id) { ui.armed = null; await del('movs', id); } else armar('m' + id); break;
    case 'tienda': ui.tienda = el.dataset.t; guardar('cg-tienda', ui.tienda); ui.armed = null; render(); break;
    case 'superTick': await put('super', id, { comprado: !D.super[id].comprado }).catch(() => {}); break;
    case 'superDel': if (ui.armed === 's' + id) { ui.armed = null; await del('super', id); } else armar('s' + id); break;
    case 'superLimpiar': {
      const hechos = Object.values(D.super).filter((i) => i.comprado && (TIENDAS.includes(i.tienda) ? i.tienda : 'Otros') === ui.tienda);
      if (!hechos.length) { toast('No hay productos marcados como comprados.'); break; }
      if (ui.armed !== 'limpiar') { armar('limpiar'); break; }
      ui.armed = null;
      try { await store.delMany(hechos.map((i) => ['super', i.id])); } catch { toast('No se pudo quitar. Revisa tu conexión.'); }
      break;
    }
    case 'superPagar':
      if (debitos().length) { ui.sheet = 'superPago'; ui.armed = null; renderSheet(); break; }
      // sin tarjetas de débito: directo a Movimientos (efectivo o crédito)
      // falls through
    case 'superPagoMov':
      if (ui.sheet === 'superPago') cerrarSheet();
      ui.editMov = null; ui.draft = nuevoDraft({ concepto: ui.tienda === 'Otros' ? 'Súper' : `Súper ${ui.tienda}` });
      irTab('movimientos'); $('#m-monto')?.focus(); avisoMov(`Escribe el total que pagaste en ${ui.tienda} y de dónde lo pagaste.`); break;
    case 'superPagoDeb':
      abrirDebMov({ tipo: 'gasto', debId: el.dataset.id, concepto: ui.tienda === 'Otros' ? 'Súper' : `Súper ${ui.tienda}` }, null); break;
    default: break;
  }
});
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && ui.sheet && !esModal()) cerrarSheet(); });

/* ---------- arranque ---------- */
store = createStore({
  onChange: (d) => { Object.assign(D, d); pedirRender(); },
  onStatus: (st) => { ui.sync = st; renderSync(); if (['sinsesion', 'relogin', 'ok'].includes(st.tipo) && !ui.sheet) pedirRender(); },
});
render();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
