// =====================================================================
// Almacén GPC · Panel administrador (requiere login)
// Solo pedidos de material: los operarios piden (con su ID y contraseña) y aquí se revisa cada
// solicitud para despacharla (hay en bodega) o rechazarla (hay que comprar,
// no aplica, etc.). Sin inventario. Todo pasa por funciones de la base que
// verifican que el usuario esté en la tabla "admins".
// =====================================================================
{
const { sb, $, $$, esc, fmt, ago, fechaHora, pad, msg, errText, solCard, alCambiar } = GPC;

const st = { pend: [], hist: [], mes: [], ops: [], cfg: { obras: [], obras_terminadas: [] }, cred: [] };
let regFilas = [], ocupado = false, iniciado = false;

// Fecha de solicitud (columna "fecha", tipo date) o, para solicitudes viejas, la fecha de envío
const fechaCorta = v => { if (!v) return ''; const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v + 'T12:00:00') : new Date(v); return d.toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }); };
const lineasTxt = ls => (ls || []).map(l => `${fmt(l.cant)} ${l.unidad} ${l.nombre}${l.obs ? ` (${l.obs})` : ''}`).join('; ');
const lineasHTML = ls => (ls || []).map(l => `${fmt(l.cant)} ${esc(l.unidad)} · ${esc(l.nombre)}${l.obs ? ` <small class="muted">(${esc(l.obs)})</small>` : ''}`).join('<br>');
const botones = folio => `<button type="button" data-xls="${folio}">Descargar Excel</button><button type="button" class="danger" data-delrem="${folio}">Borrar</button>`;

// ---------- Navegación ----------
function view() {
  let v = (location.hash || '#despacho').slice(1);
  if (!$('#v-' + v) || v === 'login') v = 'despacho';
  $$('#panel .view').forEach(s => s.hidden = s.id !== 'v-' + v);
  $$('.side-nav a').forEach(a => a.classList.toggle('on', a.dataset.v === v));
  if (v === 'registro' && !regFilas.length) buscarRegistro();
}
window.addEventListener('hashchange', view);

// ---------- Sesión ----------
async function verificarAdmin() {
  const { data } = await sb.from('admins').select('email').limit(1);
  return !!(data && data.length);
}

async function mostrar(session) {
  const logged = !!session;
  if (logged && !(await verificarAdmin())) {
    await sb.auth.signOut();
    msg('Ese usuario no está autorizado como administrador.', true);
    return mostrar(null);
  }
  $('#v-login').hidden = logged;
  $('#panel').hidden = !logged;
  $('#userChip').hidden = !logged;
  if (!logged) return;
  $('#userMail').textContent = session.user.email;
  view();
  await cargar();
  if (!iniciado) { iniciado = true; alCambiar('admin', ['remisiones'], cargar); }
}

$('#fLogin').addEventListener('submit', async e => {
  e.preventDefault();
  $('#lBtn').disabled = true;
  const { data, error } = await sb.auth.signInWithPassword({ email: $('#lEmail').value.trim(), password: $('#lPass').value });
  $('#lBtn').disabled = false;
  if (error) return msg(error.message === 'Invalid login credentials' ? 'Correo o contraseña incorrectos.' : errText(error), true);
  $('#lPass').value = '';
  msg('');
  mostrar(data.session);
});
$('#logout').addEventListener('click', async () => { await sb.auth.signOut(); mostrar(null); });

// ---------- Carga de datos ----------
async function cargar() {
  const ahora = new Date();
  const inicioMes = new Date(ahora.getFullYear(), ahora.getMonth(), 1).toISOString();
  const [pe, hi, me, cf, op] = await Promise.all([
    sb.from('remisiones').select('*').eq('estado', 'pendiente').order('folio'),
    sb.from('remisiones').select('*').neq('estado', 'pendiente').order('despachada', { ascending: false }).limit(20),
    sb.from('remisiones').select('estado,obra').gte('creada', inicioMes).limit(5000),
    sb.from('config').select('obras,obras_terminadas').eq('id', 1).maybeSingle(),
    sb.from('operarios').select('id,nombre,especialidad,activo,debe_cambiar,ultimo_ingreso,bloqueado_hasta').order('id')
  ]);
  const err = [pe, hi, me, cf, op].map(r => r.error).find(Boolean);
  if (err) return msg('No se pudo cargar: ' + errText(err), true);
  st.pend = pe.data; st.hist = hi.data; st.mes = me.data;
  st.cfg = { obras: cf.data?.obras || [], obras_terminadas: cf.data?.obras_terminadas || [] };
  st.ops = op.data || [];
  render();
}

// ---------- Pintar ----------
function render() {
  const { pend, hist, mes, cfg } = st;
  const cuenta = e => mes.filter(r => r.estado === e).length;
  $$('#cPend').forEach(e => { e.textContent = pend.length || ''; e.style.display = pend.length ? '' : 'none'; });
  $('#kpis').innerHTML = `
    <div class="kpi ${pend.length ? 'warn' : 'good'}"><span>Solicitudes pendientes</span><strong>${pend.length}</strong></div>
    <div class="kpi"><span>Recibidas este mes</span><strong>${mes.length}</strong></div>
    <div class="kpi good"><span>Despachadas este mes</span><strong>${cuenta('despachada')}</strong></div>
    <div class="kpi ${cuenta('rechazada') ? 'alert' : ''}"><span>Rechazadas este mes</span><strong>${cuenta('rechazada')}</strong></div>`;

  // Obras activas (con cuántas solicitudes pendientes y del mes tiene cada una)
  const de = (lista, o) => lista.filter(r => mismaObra(r.obra, o)).length;
  $('#obrasL').innerHTML = cfg.obras.length ? cfg.obras.map((o, i) => {
    const p = de(pend, o);
    return `<article class="obra"><b>${esc(o)}</b>
      <div class="obra-num"><span class="${p ? 'hay' : ''}"><strong>${p}</strong>pendiente${p === 1 ? '' : 's'}</span><span><strong>${de(mes, o)}</strong>este mes</span></div>
      <div class="acts"><button type="button" data-obrafin="${i}">Terminar obra</button></div></article>`;
  }).join('') : '<p class="obras-vacio">No hay obras activas. Agrega la primera arriba; los operarios la verán en el portal.</p>';
  $('#obrasFin').hidden = !cfg.obras_terminadas.length;
  $('#obrasFinN').textContent = cfg.obras_terminadas.length;
  $('#obrasFinL').innerHTML = cfg.obras_terminadas.map((o, i) => `<article class="obra fin"><b>${esc(o)}</b>
      <div class="acts"><button type="button" data-obrare="${i}">Reabrir</button><button type="button" class="danger" data-obradel="${i}">Quitar</button></div></article>`).join('');

  // Solicitudes por revisar (no se repinta si estás escribiendo una cantidad o un motivo)
  if (!document.activeElement?.closest('#despL')) {
    const pendU = [...pend].sort((a, b) => GPC.URG_ORDEN[GPC.urgMax(a.lineas)] - GPC.URG_ORDEN[GPC.urgMax(b.lineas)]);
    $('#despL').innerHTML = pendU.length ? pendU.map(s => `
      <article class="sol pendiente urg-${GPC.urgMax(s.lineas)}">
        <header><b>#${pad(s.folio)} · ${esc(s.operario)} ${['alta', 'media'].includes(GPC.urgMax(s.lineas)) ? GPC.sem(GPC.urgMax(s.lineas)) : ''}</b><span class="est">${ago(s.creada)}</span></header>
        <p class="who">Obra: <strong>${esc(s.obra || 'Sin obra asignada')}</strong> · Solicitud del ${fechaCorta(s.fecha || s.creada)} · enviada ${fechaHora(s.creada)}</p>
        ${s.observaciones ? `<p>“${esc(s.observaciones)}”</p>` : ''}
        <div class="scroll"><table class="dl">
          <tr><th>#</th><th>Urgencia</th><th>Material</th><th class="num">Pidió</th><th class="num">Entregar</th></tr>
          ${(s.lineas || []).map((l, k) => `<tr><td>${k + 1}</td>
            <td>${selUrg(s.folio, k, GPC.urgDe(l))}</td>
            <td>${esc(l.nombre)}${l.obs ? `<br><small class="muted">${esc(l.obs)}</small>` : ''}</td>
            <td class="num">${fmt(l.cant)} ${esc(l.unidad)}</td>
            <td class="num"><input inputmode="decimal" data-s="${s.folio}" data-i="${k}" value="${esc(l.cant)}" aria-label="Entregar ${esc(l.nombre)}"></td></tr>`).join('')}
        </table></div>
        <div class="acts">
          <button class="pri" data-desp="${s.folio}">Despachar</button>
          <input id="mot-${s.folio}" placeholder="Motivo si se rechaza (ej. toca comprarlo)" aria-label="Motivo del rechazo" maxlength="300">
          <button data-rech="${s.folio}">Rechazar</button>
        </div>
        <div class="acts">${botones(s.folio)}</div>
      </article>`).join('') : '<p class="empty">Todo al día. No hay solicitudes pendientes.</p>';
  }
  $('#despH').innerHTML = hist.map(s => solCard(s).replace(/<\/article>$/, `<div class="acts">${botones(s.folio)}</div></article>`)).join('') || '<p class="muted">Sin historial aún.</p>';

  // Operarios
  const ahora = Date.now();
  $('#otab tbody').innerHTML = st.ops.length ? st.ops.map(o => {
    const bloq = o.bloqueado_hasta && Date.parse(o.bloqueado_hasta) > ahora;
    const [txt, cls] = !o.activo ? ['Desactivado', 'off'] : bloq ? ['Bloqueado por intentos', 'nuevo'] : o.debe_cambiar ? ['Sin estrenar (clave temporal)', 'nuevo'] : ['Activo', 'ok'];
    return `<tr><td class="num">${esc(o.id)}</td><td><b>${esc(o.nombre)}</b></td><td>${o.especialidad ? esc(o.especialidad) : '<span class="muted">—</span>'} <button type="button" class="mini" data-esp="${esc(o.id)}" aria-label="Cambiar especialidad de ${esc(o.nombre)}">Editar</button></td><td><span class="op-estado ${cls}">${txt}</span></td>
      <td>${o.ultimo_ingreso ? fechaHora(o.ultimo_ingreso) : '<span class="muted">Nunca</span>'}</td>
      <td style="white-space:nowrap"><button type="button" data-reset="${esc(o.id)}">Nueva contraseña</button>
        <button type="button" data-opact="${esc(o.id)}">${o.activo ? 'Desactivar' : 'Activar'}</button>
        <button type="button" class="danger" data-delop="${esc(o.id)}">Borrar</button></td></tr>`;
  }).join('') : '<tr><td colspan="6" class="muted">Todavía no hay operarios. Créalos arriba.</td></tr>';

  listaEspecialidades();

  // Ajustes
  qr();
}

let qrHecho = false;
function qr() {
  const url = new URL('index.html', location.href).href.split('#')[0];
  $('#qrT').textContent = url;
  if (qrHecho || !window.QRCode) return;
  qrHecho = true;
  new QRCode($('#qr'), { text: url, width: 360, height: 360 });
}

// ---------- Acciones ----------
async function rpc(nombre, args, ok) {
  if (ocupado) return false;
  ocupado = true;
  const { error } = await sb.rpc(nombre, args);
  ocupado = false;
  if (error) { msg(errText(error), true); return false; }
  if (ok) msg(ok);
  await cargar();
  return true;
}
const buscar = folio => [...st.pend, ...st.hist, ...regFilas].find(x => x.folio === folio);

document.addEventListener('click', async e => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.desp) {
    const folio = Number(t.dataset.desp);
    const entregado = $$(`[data-s="${folio}"]`).map(inp => ({ i: Number(inp.dataset.i), cant: parseFloat(String(inp.value).replace(',', '.')) || 0 }));
    if (!entregado.some(x => x.cant > 0)) return msg('No hay nada para entregar. Si no hay material, usa Rechazar.');
    t.disabled = true;
    document.activeElement?.blur();
    if (!(await rpc('despachar', { p_folio: folio, p_entregado: entregado }, `Solicitud #${pad(folio)} despachada.`))) t.disabled = false;
    return;
  }
  if (t.dataset.rech) {
    const folio = Number(t.dataset.rech);
    t.disabled = true;
    if (!(await rpc('rechazar', { p_folio: folio, p_motivo: $('#mot-' + folio)?.value || '' }, `Solicitud #${pad(folio)} rechazada.`))) t.disabled = false;
    return;
  }
  if (t.dataset.xls) {
    const r = buscar(Number(t.dataset.xls));
    if (!r) return msg('No encontré esa solicitud. Recarga la página.');
    t.disabled = true;
    try { await GPC_EXCEL.descargar(r); } catch (err) { msg('No se pudo generar el Excel: ' + (err.message || err), true); }
    t.disabled = false;
    return;
  }
  if (t.dataset.delrem) {
    const folio = Number(t.dataset.delrem), r = buscar(folio);
    if (!confirm(`¿Borrar la solicitud #${pad(folio)}${r ? ` de ${r.operario}` : ''}?\n\nSe borra del historial y del registro.\nNo se puede deshacer.`)) return;
    t.disabled = true;
    if (await rpc('eliminar_remision', { p_folio: folio }, `Solicitud #${pad(folio)} borrada.`)) {
      regFilas = regFilas.filter(x => x.folio !== folio);
      if (!$('#v-registro').hidden) buscarRegistro();
    } else t.disabled = false;
    return;
  }
  if (t.dataset.obrafin || t.dataset.obrare || t.dataset.obradel) { t.disabled = true; await accionObra(t); t.disabled = false; return; }
  if (t.dataset.esp) {
    const o = st.ops.find(x => x.id === t.dataset.esp);
    if (!o) return;
    const v = prompt(`Especialidad de ${o.nombre} (ej. Soldador, Pintor, Ayudante):`, o.especialidad || '');
    if (v === null) return;
    const { error } = await sb.from('operarios').update({ especialidad: normObra(v) || null }).eq('id', o.id);
    if (error) return msg(errText(error), true);
    msg('Especialidad guardada.');
    return cargar();
  }
  if (t.dataset.urg) {
    const s = st.pend.find(x => String(x.folio) === t.dataset.sf), k = +t.dataset.si;
    const l = s?.lineas?.[k]; if (!l) return;
    const nueva = GPC.urgDe(l) === t.dataset.urg ? null : t.dataset.urg;   // tocar el mismo color lo quita
    $$(`.urg-sel[data-sf="${s.folio}"][data-si="${k}"] button`).forEach(b => b.disabled = true);
    const { error } = await sb.rpc('admin_urgencia', { p_folio: s.folio, p_i: k, p_urg: nueva });
    t.blur();
    if (error) { msg(errText(error), true); return cargar(); }
    l.urg = nueva;
    render();
    return;
  }
  if (t.dataset.reset) {
    const o = st.ops.find(x => x.id === t.dataset.reset);
    if (!o || !confirm(`¿Darle una contraseña nueva a ${o.nombre} (ID ${o.id})?\n\nSe le cierra la sesión en su celular y en el próximo ingreso tendrá que crear la suya.`)) return;
    t.disabled = true;
    const { data, error } = await sb.rpc('admin_restablecer_clave', { p_id: o.id });
    t.disabled = false;
    if (error) return msg(errText(error), true);
    mostrarClaves([{ id: o.id, nombre: o.nombre, especialidad: o.especialidad, clave: data }]);
    return cargar();
  }
  if (t.dataset.opact) {
    const o = st.ops.find(x => x.id === t.dataset.opact);
    if (!o) return;
    if (o.activo && !confirm(`¿Desactivar a ${o.nombre}? No podrá pedir material hasta que lo actives de nuevo.`)) return;
    t.disabled = true;
    await rpc('admin_estado_operario', { p_id: o.id, p_activo: !o.activo }, o.activo ? `${o.nombre} desactivado.` : `${o.nombre} activado.`);
    return;
  }
  if (t.dataset.delop) {
    const o = st.ops.find(x => x.id === t.dataset.delop);
    if (!o || !confirm(`¿Borrar a ${o.nombre} (ID ${o.id})?\n\nSus solicitudes se quedan en el historial. No se puede deshacer.`)) return;
    t.disabled = true;
    if (!(await rpc('admin_borrar_operario', { p_id: o.id }, `${o.nombre} borrado.`))) t.disabled = false;
    return;
  }
  if (t.id === 'credCopiar') return copiarClaves(t);
  if (t.id === 'credImprimir') return window.print();
  if (t.id === 'credCerrar') { st.cred = []; $('#credBox').hidden = true; $('#credL').innerHTML = ''; return; }
  if (t.id === 'csv') return descargarCSV();
});

// ---------- Semáforo de urgencia (lo decide bodega) ----------
const selUrg = (folio, k, u) => `<div class="urg-sel" role="group" aria-label="Urgencia del material ${k + 1}" data-sf="${folio}" data-si="${k}">${['alta', 'media', 'baja'].map(x =>
  `<button type="button" class="u-${x}" data-urg="${x}" data-sf="${folio}" data-si="${k}" aria-pressed="${u === x}" title="${GPC.URG[x].t}: ${GPC.URG[x].d}"><i aria-hidden="true"></i><span>${GPC.URG[x].t}</span></button>`).join('')}</div>`;

// ---------- Obras activas ----------
const normObra = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const mismaObra = (a, b) => normObra(a).toLocaleUpperCase('es-CO') === normObra(b).toLocaleUpperCase('es-CO');
async function guardarObras(obras, terminadas, ok) {
  const { error } = await sb.from('config').update({ obras, obras_terminadas: terminadas }).eq('id', 1);
  if (error) { msg(errText(error), true); return false; }
  msg(ok); cargar(); return true;
}
$('#fObra').addEventListener('submit', async e => {
  e.preventDefault();
  const n = normObra($('#obraNueva').value);
  if (!n) return $('#obraNueva').focus();
  const { obras, obras_terminadas: fin } = st.cfg;
  if (obras.some(o => mismaObra(o, n))) return msg(`"${n}" ya está en las obras activas.`);
  if (await guardarObras([...obras, n], fin.filter(o => !mismaObra(o, n)), `Obra "${n}" agregada. Ya aparece en el portal de planta.`)) $('#obraNueva').value = '';
});
async function accionObra(t) {
  const { obras, obras_terminadas: fin } = st.cfg;
  if (t.dataset.obrafin) {
    const o = obras[+t.dataset.obrafin]; if (o == null) return;
    if (!confirm(`¿Terminar la obra "${o}"?\n\nDeja de aparecer en el portal de planta. Sus solicitudes se quedan en el registro y la puedes reabrir cuando quieras.`)) return;
    return guardarObras(obras.filter(x => x !== o), [o, ...fin.filter(x => !mismaObra(x, o))], `Obra "${o}" terminada.`);
  }
  if (t.dataset.obrare) {
    const o = fin[+t.dataset.obrare]; if (o == null) return;
    return guardarObras([...obras, o], fin.filter(x => x !== o), `Obra "${o}" reabierta.`);
  }
  if (t.dataset.obradel) {
    const o = fin[+t.dataset.obradel]; if (o == null) return;
    if (!confirm(`¿Quitar "${o}" de la lista de terminadas? Sus solicitudes se quedan en el registro.`)) return;
    return guardarObras(obras, fin.filter(x => x !== o), `"${o}" quitada de la lista.`);
  }
}

// ---------- Operarios ----------
const ESP_BASE = ['Soldador', 'Pintor', 'Ensamblador', 'Ayudante', 'Armador', 'Carpintero', 'Electricista', 'Conductor'];
function filaOp() {
  const d = document.createElement('div'); d.className = 'op-fila';
  d.innerHTML = `<label>Nombre completo<input data-f="nombre" maxlength="80" autocomplete="off" placeholder="Ej. Camilo Garcia"></label>
    <label>Especialidad<input data-f="especialidad" list="dlEspOp" maxlength="60" autocomplete="off" placeholder="Ej. Soldador"></label>
    <button type="button" class="op-x" aria-label="Quitar esta fila">×</button>`;
  $('#opsFilas').appendChild(d);
  ordenarFilasOp();
  return d;
}
function ordenarFilasOp() {
  const filas = $$('#opsFilas .op-fila');
  filas.forEach(f => f.querySelector('.op-x').hidden = filas.length === 1);
  $('#opsBtn').textContent = filas.length === 1 ? 'Crear cuenta' : `Crear ${filas.length} cuentas`;
}
function listaEspecialidades() {
  const todas = [...ESP_BASE, ...st.ops.map(o => o.especialidad).filter(Boolean)];
  const vistas = new Set(), out = [];
  for (const e of todas) { const k = e.toLocaleLowerCase('es-CO'); if (!vistas.has(k)) { vistas.add(k); out.push(e); } }
  $('#dlEspOp').innerHTML = out.map(e => `<option value="${esc(e)}">`).join('');
}
filaOp();
$('#opsMas').addEventListener('click', () => filaOp().querySelector('input').focus());
$('#opsFilas').addEventListener('click', e => {
  const x = e.target.closest('.op-x'); if (!x) return;
  x.closest('.op-fila').remove(); ordenarFilasOp();
});
$('#opsFilas').addEventListener('input', e => e.target.classList.remove('bad'));

$('#fOps').addEventListener('submit', async e => {
  e.preventDefault();
  const filas = $$('#opsFilas .op-fila').map(f => {
    const v = k => normObra(f.querySelector(`[data-f="${k}"]`).value);
    return { f, nombre: v('nombre'), especialidad: v('especialidad') };
  }).filter(x => x.nombre || x.especialidad);
  if (!filas.length) { $('#opsFilas [data-f="nombre"]').focus(); return msg('Escribe el nombre del operario.'); }
  const sinNombre = filas.filter(x => !x.nombre);
  if (sinNombre.length) { sinNombre.forEach(x => x.f.querySelector('[data-f="nombre"]').classList.add('bad')); return msg('Falta el nombre en una de las filas.', true); }
  const repetidos = filas.filter(x => st.ops.some(o => o.nombre.toLowerCase() === x.nombre.toLowerCase())).map(x => x.nombre);
  if (repetidos.length && !confirm(`Ya existe un operario con este nombre:\n${repetidos.join('\n')}\n\n¿Crearlo de todas formas?`)) return;
  const b = $('#opsBtn'); b.disabled = true;
  const { data, error } = await sb.rpc('admin_crear_operarios', { p_operarios: filas.map(({ nombre, especialidad }) => ({ nombre, especialidad })) });
  b.disabled = false;
  if (error) return msg(errText(error), true);
  $('#opsFilas').innerHTML = ''; filaOp();
  const n = (data || []).length;
  mostrarClaves(data || []);
  msg(`${n} cuenta${n === 1 ? '' : 's'} creada${n === 1 ? '' : 's'}. Entrega el ID y la contraseña temporal.`);
  cargar();
});

const urlPlanta = () => new URL('index.html', location.href).href.split('#')[0];
function mostrarClaves(lista) {
  st.cred = [...st.cred.filter(c => !lista.some(n => n.id === c.id)), ...lista];
  $('#credL').innerHTML = `<table><tr><th>ID</th><th>Nombre</th><th>Especialidad</th><th>Contraseña temporal</th></tr>${st.cred.map(c => `<tr><td class="id">${esc(c.id)}</td><td>${esc(c.nombre)}</td><td>${esc(c.especialidad || '')}</td><td class="clave">${esc(c.clave)}</td></tr>`).join('')}</table>
    <p style="margin-top:10px">Entran en <b>${esc(urlPlanta())}</b> y al primer ingreso crean su propia contraseña.</p>`;
  $('#credBox').hidden = false;
  $('#credBox').scrollIntoView({ block: 'start', behavior: 'smooth' });
}
async function copiarClaves(btn) {
  const txt = 'Almacén GPC: acceso al portal de planta\n' + urlPlanta() + '\n\n' +
    st.cred.map(c => `${c.nombre}${c.especialidad ? ` (${c.especialidad})` : ''}\n  ID: ${c.id}\n  Contraseña temporal: ${c.clave}`).join('\n\n') +
    '\n\nAl primer ingreso cada uno crea su propia contraseña.';
  try { await navigator.clipboard.writeText(txt); btn.textContent = '¡Copiado!'; } catch (err) { msg(txt, true); }
  setTimeout(() => btn.textContent = 'Copiar', 2000);
}

// ---------- Registro ----------
const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
$('#rHasta').value = hoyISO();
$('#rDesde').value = (() => { const d = new Date(Date.now() - 30 * 864e5); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); })();
$('#fReg').addEventListener('submit', e => { e.preventDefault(); buscarRegistro(); });

async function buscarRegistro() {
  const desde = $('#rDesde').value ? new Date($('#rDesde').value + 'T00:00:00').toISOString() : null;
  const hasta = $('#rHasta').value ? new Date($('#rHasta').value + 'T23:59:59.999').toISOString() : null;
  const op = $('#rOp').value.trim(), obra = $('#rObra').value.trim();
  let q = sb.from('remisiones').select('*').order('creada', { ascending: false }).limit(2000);
  if (desde) q = q.gte('creada', desde);
  if (hasta) q = q.lte('creada', hasta);
  if (op) q = q.ilike('operario', `%${op}%`);
  if (obra) q = q.ilike('obra', `%${obra}%`);
  if ($('#rEst').value) q = q.eq('estado', $('#rEst').value);
  const { data, error } = await q;
  if (error) return msg(errText(error), true);
  regFilas = data;
  $('#rCount').textContent = `${data.length} solicitud${data.length === 1 ? '' : 'es'}${data.length === 2000 ? ' (máximo; acorta las fechas)' : ''}`;
  $('#rtab thead').innerHTML = '<tr><th>Folio</th><th>Fecha solicitud</th><th>Enviada</th><th>Operario</th><th>Obra</th><th>Materiales pedidos</th><th>Observaciones</th><th>Estado</th><th>Entregado</th><th>Cierre</th><th>Acciones</th></tr>';
  $('#rtab tbody').innerHTML = data.map(r => `<tr>
    <td class="num">#${pad(r.folio)}</td><td>${fechaCorta(r.fecha || r.creada)}</td><td>${fechaHora(r.creada)}</td><td>${esc(r.operario)}</td><td>${esc(r.obra || '—')}</td>
    <td class="mat">${lineasHTML(r.lineas)}</td>
    <td>${esc(r.observaciones || '')}</td><td><span class="tag ${esc(r.estado)}">${esc(r.estado)}</span>${r.motivo ? `<br><small class="muted">${esc(r.motivo)}</small>` : ''}</td>
    <td class="mat">${lineasHTML(r.entregado)}</td>
    <td>${fechaHora(r.despachada)}</td><td style="white-space:nowrap"><button type="button" data-xls="${r.folio}">Excel</button> <button type="button" class="danger" data-delrem="${r.folio}">Borrar</button></td></tr>`).join('')
    || '<tr><td colspan="11" class="muted">No hay solicitudes con esos filtros.</td></tr>';
}

function descargarCSV() {
  if (!regFilas.length) return msg('No hay solicitudes para descargar. Ajusta los filtros y busca.');
  const cel = v => { const s = String(v ?? ''); return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const f = t => { if (!t) return ''; const d = new Date(t), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; };
  const filas = [['Folio', 'Fecha solicitud', 'Enviada', 'Operario', 'Obra', 'Materiales pedidos', 'Observaciones', 'Estado', 'Entregado', 'Motivo', 'Cierre'],
    ...regFilas.map(r => [pad(r.folio), r.fecha || '', f(r.creada), r.operario, r.obra, lineasTxt(r.lineas), r.observaciones, r.estado, lineasTxt(r.entregado), r.motivo, f(r.despachada)])];
  // Separador ";" y BOM para que Excel en español lo abra bien
  const csv = '﻿' + filas.map(fl => fl.map(cel).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `almacen-gpc-solicitudes-${hoyISO()}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- Arranque ----------
if (!sb) { GPC.avisoSinConfigurar(); }
else {
  sb.auth.getSession().then(({ data }) => mostrar(data.session));
  sb.auth.onAuthStateChange((ev, session) => { if (ev === 'SIGNED_OUT') mostrar(null); });
}
}
