// =====================================================================
// Almacén GPC · Panel administrador (requiere login)
// Todo lo que cambia stock pasa por funciones de la base que verifican
// que el usuario esté en la tabla "admins".
// =====================================================================
{
const { sb, $, $$, esc, CATS, PREF, BASE_SKU, BINC, fmt, ago, day, fechaHora, pad, byName, sug, itemState, cnt, msg, errText, solCard, alCambiar } = GPC;

const st = { items: [], pend: [], hist: [], prest: [], movs30: [], cfg: { operarios: [], obras: [] }, pin: null };
let icat = '', regModo = 'rem', regFilas = [], ocupado = false, iniciado = false;

// ---------- Navegación ----------
function view() {
  let v = (location.hash || '#despacho').slice(1);
  if (!$('#v-' + v) || v === 'login') v = 'despacho';
  $$('#panel .view').forEach(s => s.hidden = s.id !== 'v-' + v);
  $$('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.v === v));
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
  $('#tabs').hidden = !logged;
  $('#userChip').hidden = !logged;
  if (!logged) return;
  $('#userMail').textContent = session.user.email;
  view();
  await cargar();
  if (!iniciado) { iniciado = true; alCambiar('admin', ['remisiones', 'items', 'prestamos'], cargar); }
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
  const desde30 = new Date(Date.now() - 30 * 864e5).toISOString();
  const [it, pe, hi, pr, mv, cf, se] = await Promise.all([
    sb.from('items').select('*'),
    sb.from('remisiones').select('*').eq('estado', 'pendiente').order('folio'),
    sb.from('remisiones').select('*').neq('estado', 'pendiente').order('despachada', { ascending: false }).limit(20),
    sb.from('prestamos').select('*').eq('devuelto', false).order('salida'),
    sb.from('movimientos').select('nombre,unidad,cantidad').eq('tipo', 'salida').gte('fecha', desde30).limit(5000),
    sb.from('config').select('operarios,obras').eq('id', 1).maybeSingle(),
    sb.from('secreto').select('pin_planta').eq('id', 1).maybeSingle()
  ]);
  const err = [it, pe, hi, pr, mv, cf, se].map(r => r.error).find(Boolean);
  if (err) return msg('No se pudo cargar: ' + errText(err), true);
  st.items = it.data; st.pend = pe.data; st.hist = hi.data; st.prest = pr.data; st.movs30 = mv.data;
  st.cfg = cf.data || { operarios: [], obras: [] };
  st.pin = se.data?.pin_planta || null;
  render();
}

// ---------- Pintar ----------
function chips() {
  $('#ichips').innerHTML = [['', 'Todo'], ...Object.entries(CATS)]
    .map(([k, l]) => `<button type="button" data-c="${k}" class="${k === icat ? 'on' : ''}">${k ? l.split(' ')[0] : l}</button>`).join('');
}

function render() {
  const { items, pend, hist, prest, movs30, cfg } = st;
  const activos = items.filter(i => i.activo);
  const bajo = activos.filter(i => i.stock != null && i.min > 0 && i.stock <= i.min);
  const agot = activos.filter(i => i.stock != null && i.stock <= 0);
  const sinc = activos.filter(i => i.stock == null);

  cnt('#cPend', pend.length); cnt('#cBajo', bajo.length); cnt('#cSin', sinc.length); cnt('#cPres', prest.length);
  $('#kpis').innerHTML = `
    <div class="kpi good"><span>Referencias activas</span><strong>${activos.length}</strong></div>
    <div class="kpi ${pend.length ? 'warn' : ''}"><span>Remisiones pendientes</span><strong>${pend.length}</strong></div>
    <div class="kpi ${bajo.length ? 'alert' : 'good'}"><span>Alertas de mínimo (${agot.length} agot.)</span><strong>${bajo.length}</strong></div>
    <div class="kpi"><span>Herramientas afuera</span><strong>${prest.length}</strong></div>`;

  // Despacho (no se repinta si estás escribiendo una cantidad)
  if (!document.activeElement?.closest('#despL')) {
    $('#despL').innerHTML = pend.length ? pend.map(s => `
      <article class="sol pendiente">
        <header><b>#${pad(s.folio)} · ${esc(s.operario)}</b><span class="est">${ago(s.creada)}</span></header>
        <p class="who">Obra: <strong>${esc(s.obra || 'Sin obra asignada')}</strong> · Solicitud del ${fechaCorta(s.fecha || s.creada)} · enviada ${fechaHora(s.creada)}</p>
        ${s.observaciones ? `<p>“${esc(s.observaciones)}”</p>` : ''}
        <div class="scroll"><table class="dl">
          <tr><th>Material</th><th class="num">Pidió</th><th class="num">Stock</th><th class="num">Entregar</th></tr>
          ${(s.lineas || []).map((l, k) => {
            const it = l.id ? items.find(i => i.id === l.id) : null;
            return `<tr><td>${esc(l.nombre)}${l.obs ? `<br><small class="muted">${esc(l.obs)}</small>` : ''}</td><td class="num">${fmt(l.cant)} ${esc(l.unidad)}</td>
              <td class="num">${it && it.stock != null ? fmt(it.stock) : '—'}</td>
              <td class="num"><input inputmode="decimal" data-s="${s.folio}" data-i="${k}" value="${esc(l.cant)}" aria-label="Entregar ${esc(l.nombre)}"></td></tr>`;
          }).join('')}
        </table></div>
        <div class="acts">
          <button class="pri" data-desp="${s.folio}">Despachar material</button>
          <input id="mot-${s.folio}" placeholder="Motivo si se rechaza" aria-label="Motivo del rechazo" maxlength="300">
          <button data-rech="${s.folio}">Rechazar</button>
          <button type="button" data-xls="${s.folio}">Descargar Excel</button>
        </div>
      </article>`).join('') : '<p class="empty">Todo al día. No hay remisiones pendientes por despachar.</p>';
  }
  $('#despH').innerHTML = hist.map(s => solCard(s).replace(/<\/article>$/, `<div class="acts"><button type="button" data-xls="${s.folio}">Descargar Excel</button></div></article>`)).join('') || '<p class="muted">Sin historial aún.</p>';

  // Inventario
  chips();
  $('#invNote').textContent = sinc.length
    ? `Hay ${sinc.length} materiales pendientes de conteo inicial. Escribe el stock y se guarda al salir de la casilla.`
    : 'Edita stock o mínimo directamente en la tabla; se guarda al salir de la casilla.';
  const iq = $('#iq').value.trim().toLowerCase();
  const il = items.filter(i => (!icat || i.cat === icat) && (!iq || i.nombre.toLowerCase().includes(iq) || (i.ubic || '').toLowerCase().includes(iq) || (i.sku || '').toLowerCase().includes(iq))).sort(byName);
  if (!document.activeElement?.dataset?.f) {
    $('#itab tbody').innerHTML = il.map(i => {
      const [l, c] = i.activo ? itemState(i) : ['Retirado', 'none'];
      return `<tr style="${i.activo ? '' : 'opacity:.55'}">
        <td><span class="dot" style="--b:${BINC[i.cat] || '#999'}"></span><b>${esc(i.nombre)}</b> <span class="sku">(${esc(i.sku || 'REF')})</span></td>
        <td>${esc(i.ubic || '—')}</td>
        <td class="num"><input inputmode="decimal" data-f="stock" data-id="${esc(i.id)}" value="${i.stock ?? ''}" placeholder="contar" aria-label="Stock de ${esc(i.nombre)}"></td>
        <td class="num"><input inputmode="decimal" data-f="min" data-id="${esc(i.id)}" value="${i.min ?? ''}" aria-label="Mínimo de ${esc(i.nombre)}"></td>
        <td>${esc(i.unidad)}</td>
        <td><span class="st ${c}">${l}</span></td>
        <td style="white-space:nowrap"><button type="button" data-act="${esc(i.id)}" style="min-height:36px;font-size:13px">${i.activo ? 'Retirar' : 'Reactivar'}</button>
          <button type="button" class="danger" data-del="${esc(i.id)}" style="min-height:36px;font-size:13px">Eliminar</button></td>
      </tr>`;
    }).join('');
  }
  const sel = $('#eIt'), sv = sel.value;
  sel.innerHTML = '<option value="">Selecciona material que ingresa…</option>' + activos.slice().sort(byName).map(i => `<option value="${esc(i.id)}">${esc(i.nombre)} (${i.stock == null ? 'sin contar' : fmt(i.stock) + ' ' + esc(i.unidad)})</option>`).join('');
  sel.value = sv;

  // Préstamos
  $('#ptab tbody').innerHTML = prest.length ? prest.map(p => `<tr>
      <td><b>${esc(p.nombre)}</b></td><td class="num">${fmt(p.cantidad)}</td><td>${esc(p.operario)}</td>
      <td>${p.folio ? '#' + pad(p.folio) : '—'}</td><td>${day(p.salida)} <small class="muted">(${ago(p.salida)})</small></td>
      <td><button data-dev="${p.id}">Registrar devolución</button></td></tr>`).join('')
    : '<tr><td colspan="6" class="muted">Todas las herramientas están guardadas en el almacén.</td></tr>';

  // Compras
  $('#ctab tbody').innerHTML = bajo.length ? bajo.sort(byName).map(i => `<tr>
      <td><b>${esc(i.nombre)}</b> <span class="sku">(${esc(i.sku || 'REF')})</span></td>
      <td class="num">${fmt(i.stock)}</td><td class="num">${fmt(i.min)}</td>
      <td class="num" style="color:var(--bad);font-weight:700">${fmt(sug(i))}</td><td>${esc(i.unidad)}</td></tr>`).join('')
    : `<tr><td colspan="5" class="muted">${sinc.length === activos.length ? 'Primero haz el conteo inicial en Inventario; lo que está sin contar no entra aquí.' : 'Inventario saludable: ningún material está por debajo del mínimo.'}</td></tr>`;
  const agg = {};
  movs30.forEach(m => { const k = m.nombre + '|' + (m.unidad || ''); agg[k] = (agg[k] || 0) + Number(m.cantidad); });
  const top = Object.entries(agg).sort((a, b) => b[1] - a[1]).slice(0, 8), mx = top[0]?.[1] || 1;
  $('#top').innerHTML = top.length ? top.map(([k, v]) => { const [n, u] = k.split('|'); return `<div class="bar"><span>${esc(n)}</span><i style="width:${(v / mx * 100).toFixed(1)}%"></i><span class="num">${fmt(v)} ${esc(u)}</span></div>`; }).join('')
    : '<p class="muted">Sin salidas registradas en los últimos 30 días.</p>';

  // Ajustes
  if (!document.activeElement?.closest('#fCfg')) { $('#cOp').value = cfg.operarios.join('\n'); $('#cPr').value = cfg.obras.join('\n'); }
  $('#pinEstado').textContent = st.pin ? 'Hay un PIN activo. Los operarios lo escriben una vez y el celular lo recuerda.' : 'Sin PIN: cualquiera con el link puede enviar remisiones.';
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

document.addEventListener('click', async e => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.c !== undefined) { icat = t.dataset.c; render(); return; }
  if (t.dataset.desp) {
    const folio = Number(t.dataset.desp);
    const entregado = $$(`[data-s="${folio}"]`).map(inp => ({ i: Number(inp.dataset.i), cant: parseFloat(String(inp.value).replace(',', '.')) || 0 }));
    if (!entregado.some(x => x.cant > 0)) return msg('No hay nada para entregar. Si no hay material, usa Rechazar.');
    t.disabled = true;
    document.activeElement?.blur();
    if (!(await rpc('despachar', { p_folio: folio, p_entregado: entregado }, `Remisión #${pad(folio)} despachada.`))) t.disabled = false;
    return;
  }
  if (t.dataset.xls) {
    const folio = Number(t.dataset.xls);
    const r = [...st.pend, ...st.hist, ...regFilas].find(x => x.folio === folio);
    if (!r) return msg('No encontré esa solicitud. Recarga la página.');
    t.disabled = true;
    try { await GPC_EXCEL.descargar(r); } catch (err) { msg('No se pudo generar el Excel: ' + (err.message || err), true); }
    t.disabled = false;
    return;
  }
  if (t.dataset.rech) {
    const folio = Number(t.dataset.rech);
    t.disabled = true;
    if (!(await rpc('rechazar', { p_folio: folio, p_motivo: $('#mot-' + folio)?.value || '' }, `Remisión #${pad(folio)} rechazada.`))) t.disabled = false;
    return;
  }
  if (t.dataset.dev) {
    t.disabled = true;
    if (!(await rpc('devolver', { p_prestamo: Number(t.dataset.dev) }, 'Devolución registrada.'))) t.disabled = false;
    return;
  }
  if (t.dataset.act) {
    const it = st.items.find(i => i.id === t.dataset.act);
    if (!it) return;
    const { error } = await sb.from('items').update({ activo: !it.activo }).eq('id', it.id);
    if (error) return msg(errText(error), true);
    msg(it.activo ? `${it.nombre} ya no aparece en la estantería de planta.` : `${it.nombre} vuelve a la estantería.`);
    return cargar();
  }
  if (t.dataset.del) {
    const it = st.items.find(i => i.id === t.dataset.del);
    if (!it) return;
    if (st.prest.some(p => p.item_id === it.id)) return msg(`No se puede eliminar ${it.nombre}: hay unidades prestadas. Registra la devolución primero.`, true);
    if (!confirm(`¿Eliminar "${it.nombre}" (${it.sku || 'sin código'}) del inventario?\n\nNo se puede deshacer. Las remisiones y movimientos viejos conservan el nombre.\nSi solo quieres ocultarlo de la planta, usa "Retirar".`)) return;
    t.disabled = true;
    const { data, error } = await sb.from('items').delete().eq('id', it.id).select('id');
    if (error || !data?.length) { t.disabled = false; return msg(error ? errText(error) : 'No se pudo eliminar.', true); }
    msg(`${it.nombre} eliminado del inventario.`);
    return cargar();
  }
  if (t.dataset.r) {
    regModo = t.dataset.r;
    $$('#regTabs button').forEach(b => b.classList.toggle('on', b === t));
    $('#rEstWrap').hidden = regModo !== 'rem';
    $('#rTipoWrap').hidden = regModo !== 'mov';
    return buscarRegistro();
  }
  if (t.id === 'copy') return copiar(t);
  if (t.id === 'csv') return descargarCSV();
});

document.addEventListener('input', e => { if (e.target.id === 'iq') render(); });

// Stock y mínimo editables en la tabla
document.addEventListener('change', async e => {
  const t = e.target;
  if (!t.dataset.f) return;
  const it = st.items.find(i => i.id === t.dataset.id);
  if (!it) return;
  const raw = String(t.value).trim().replace(',', '.');
  const v = raw === '' ? null : parseFloat(raw);
  if (raw !== '' && !(v >= 0)) { t.value = it[t.dataset.f] ?? ''; return msg('Escribe un número válido.'); }
  if (t.dataset.f === 'min' && v == null) { t.value = it.min; return; }
  if (v === (it[t.dataset.f] ?? null)) return;
  const { error } = t.dataset.f === 'stock'
    ? await sb.rpc('ajustar_stock', { p_item: it.id, p_stock: v })
    : await sb.from('items').update({ min: v }).eq('id', it.id);
  if (error) { t.value = it[t.dataset.f] ?? ''; return msg(errText(error), true); }
  it[t.dataset.f] = v;
  msg(`Actualizado ${it.nombre}.`);
});

$('#fEnt').addEventListener('submit', async e => {
  e.preventDefault();
  const it = st.items.find(i => i.id === $('#eIt').value);
  const q = parseFloat($('#eQ').value);
  if (!it || !(q > 0)) return;
  if (await rpc('registrar_entrada', { p_item: it.id, p_cant: q, p_ref: $('#eRef').value.trim() }, `Entrada registrada: +${fmt(q)} ${it.unidad} de ${it.nombre}.`)) e.target.reset();
});

$('#nC').innerHTML = Object.entries(CATS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('');
$('#fNew').addEventListener('submit', async e => {
  e.preventDefault();
  const n = $('#nN').value.trim();
  if (!n) return;
  const id = n.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || ('m' + Date.now());
  if (st.items.some(i => i.id === id)) return msg('Ese material ya existe en el inventario.');
  const catVal = $('#nC').value, pref = PREF[catVal];
  const last = st.items.filter(i => (i.sku || '').startsWith(pref + '-')).reduce((m, i) => Math.max(m, parseInt(i.sku.split('-')[1], 10) || 0), BASE_SKU[pref]);
  const sku = `${pref}-${last + 1}`;
  const { error } = await sb.from('items').insert({ id, sku, nombre: n, cat: catVal, unidad: $('#nU').value.trim(), ubic: $('#nUb').value.trim() || null, min: parseFloat($('#nM').value) || 0, stock: null });
  if (error) return msg(errText(error), true);
  msg(`Referencia creada: ${n} (${sku}). Ponle el stock en la tabla.`);
  e.target.reset();
  cargar();
});

$('#fCfg').addEventListener('submit', async e => {
  e.preventDefault();
  const lines = s => [...new Set(s.split('\n').map(x => x.trim()).filter(Boolean))];
  const { error } = await sb.from('config').update({ operarios: lines($('#cOp').value), obras: lines($('#cPr').value) }).eq('id', 1);
  if (error) return msg(errText(error), true);
  document.activeElement.blur();
  msg('Listas guardadas.');
  cargar();
});

$('#fPin').addEventListener('submit', async e => {
  e.preventDefault();
  const v = $('#pinIn').value.trim();
  if (await rpc('cambiar_pin', { p_pin: v }, v ? 'PIN guardado. Dáselo a los operarios.' : 'PIN quitado.')) $('#pinIn').value = '';
});

async function copiar(btn) {
  const b = st.items.filter(i => i.activo && i.stock != null && i.min > 0 && i.stock <= i.min).sort(byName);
  const txt = 'ORDEN DE COMPRA ALMACÉN GPC — ' + new Date().toLocaleDateString('es-CO') + '\n' + b.map(i => `- ${i.nombre} [${i.sku || 'REF'}]: ${fmt(sug(i))} ${i.unidad}`).join('\n');
  try { await navigator.clipboard.writeText(txt); btn.textContent = '¡Lista copiada!'; } catch (err) { msg(txt, true); }
  setTimeout(() => btn.textContent = 'Copiar lista para compras', 2200);
}

// ---------- Registro (log) ----------
const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
$('#rHasta').value = hoyISO();
$('#rDesde').value = (() => { const d = new Date(Date.now() - 30 * 864e5); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); })();
$('#fReg').addEventListener('submit', e => { e.preventDefault(); buscarRegistro(); });

const lineasTxt = ls => (ls || []).map(l => `${fmt(l.cant)} ${l.unidad} ${l.nombre}${l.obs ? ` (${l.obs})` : ''}`).join('; ');
// Fecha de solicitud (columna "fecha", tipo date) o, para solicitudes viejas, la fecha de envío
const fechaCorta = v => { if (!v) return ''; const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v + 'T12:00:00') : new Date(v); return d.toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }); };

async function buscarRegistro() {
  const desde = $('#rDesde').value ? new Date($('#rDesde').value + 'T00:00:00').toISOString() : null;
  const hasta = $('#rHasta').value ? new Date($('#rHasta').value + 'T23:59:59.999').toISOString() : null;
  const op = $('#rOp').value.trim(), obra = $('#rObra').value.trim();
  const campoFecha = regModo === 'rem' ? 'creada' : 'fecha';
  let q = sb.from(regModo === 'rem' ? 'remisiones' : 'movimientos').select('*').order(campoFecha, { ascending: false }).limit(2000);
  if (desde) q = q.gte(campoFecha, desde);
  if (hasta) q = q.lte(campoFecha, hasta);
  if (op) q = q.ilike('operario', `%${op}%`);
  if (obra) q = q.ilike('obra', `%${obra}%`);
  if (regModo === 'rem' && $('#rEst').value) q = q.eq('estado', $('#rEst').value);
  if (regModo === 'mov' && $('#rTipo').value) q = q.eq('tipo', $('#rTipo').value);
  const { data, error } = await q;
  if (error) return msg(errText(error), true);
  regFilas = data;
  $('#rCount').textContent = `${data.length} registro${data.length === 1 ? '' : 's'}${data.length === 2000 ? ' (máximo; acorta las fechas)' : ''}`;
  if (regModo === 'rem') {
    $('#rtab thead').innerHTML = '<tr><th>Folio</th><th>Fecha solicitud</th><th>Enviada</th><th>Operario</th><th>Obra</th><th>Materiales pedidos</th><th>Observaciones</th><th>Estado</th><th>Entregado</th><th>Cierre</th><th>Formato</th></tr>';
    $('#rtab tbody').innerHTML = data.map(r => `<tr>
      <td class="num">#${pad(r.folio)}</td><td>${fechaCorta(r.fecha || r.creada)}</td><td>${fechaHora(r.creada)}</td><td>${esc(r.operario)}</td><td>${esc(r.obra || '—')}</td>
      <td class="mat">${(r.lineas || []).map(l => `${fmt(l.cant)} ${esc(l.unidad)} · ${esc(l.nombre)}${l.obs ? ` <small class="muted">(${esc(l.obs)})</small>` : ''}`).join('<br>')}</td>
      <td>${esc(r.observaciones || '')}</td><td><span class="tag ${esc(r.estado)}">${esc(r.estado)}</span>${r.motivo ? `<br><small class="muted">${esc(r.motivo)}</small>` : ''}</td>
      <td class="mat">${(r.entregado || []).map(l => `${fmt(l.cant)} ${esc(l.unidad)} · ${esc(l.nombre)}`).join('<br>')}</td>
      <td>${fechaHora(r.despachada)}</td><td><button type="button" data-xls="${r.folio}">Excel</button></td></tr>`).join('') || '<tr><td colspan="11" class="muted">No hay remisiones con esos filtros.</td></tr>';
  } else {
    $('#rtab thead').innerHTML = '<tr><th>Fecha y hora</th><th>Tipo</th><th>Material</th><th class="num">Cantidad</th><th class="num">Antes</th><th class="num">Después</th><th>Operario</th><th>Obra</th><th>Remisión / Ref.</th></tr>';
    $('#rtab tbody').innerHTML = data.map(m => `<tr>
      <td>${fechaHora(m.fecha)}</td><td><span class="tag ${esc(m.tipo)}">${esc(m.tipo)}</span></td><td>${esc(m.nombre)}</td>
      <td class="num">${fmt(m.cantidad)} ${esc(m.unidad || '')}</td><td class="num">${m.stock_antes == null ? '—' : fmt(m.stock_antes)}</td><td class="num">${m.stock_despues == null ? '—' : fmt(m.stock_despues)}</td>
      <td>${esc(m.operario || '')}</td><td>${esc(m.obra || '')}</td><td>${m.folio ? '#' + pad(m.folio) : esc(m.referencia || '')}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">No hay movimientos con esos filtros.</td></tr>';
  }
}

function descargarCSV() {
  if (!regFilas.length) return msg('No hay registros para descargar. Ajusta los filtros y busca.');
  const cel = v => { const s = String(v ?? ''); return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const num = v => v == null ? '' : String(v).replace('.', ',');
  const f = t => { if (!t) return ''; const d = new Date(t), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; };
  const filas = regModo === 'rem'
    ? [['Folio', 'Fecha solicitud', 'Enviada', 'Operario', 'Obra', 'Materiales pedidos', 'Observaciones', 'Estado', 'Entregado', 'Motivo', 'Cierre'],
       ...regFilas.map(r => [pad(r.folio), r.fecha || '', f(r.creada), r.operario, r.obra, lineasTxt(r.lineas), r.observaciones, r.estado, lineasTxt(r.entregado), r.motivo, f(r.despachada)])]
    : [['Fecha', 'Tipo', 'Material', 'Cantidad', 'Unidad', 'Stock antes', 'Stock después', 'Operario', 'Obra', 'Remisión', 'Referencia'],
       ...regFilas.map(m => [f(m.fecha), m.tipo, m.nombre, num(m.cantidad), m.unidad, num(m.stock_antes), num(m.stock_despues), m.operario, m.obra, m.folio ? pad(m.folio) : '', m.referencia])];
  // Separador ";" y BOM para que Excel en español lo abra bien
  const csv = '﻿' + filas.map(f => f.map(cel).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `almacen-gpc-${regModo === 'rem' ? 'remisiones' : 'movimientos'}-${hoyISO()}.csv`;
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
