// =====================================================================
// Almacén GPC · Página del operario (sin login)
// Lee el catálogo y crea remisiones con la función crear_remision().
// =====================================================================
{
const { sb, $, $$, esc, CATS, fmt, ago, day, byName, itemState, cnt, msg, errText, solCard, alCambiar } = GPC;

const st = { items: [], sols: [], prest: [], cfg: { operarios: [], obras: [] }, pin: false, ready: false };
let cart = {}, cat = '', enviando = false;

const guardado = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
$('#op').value = guardado('gpc-op');
$('#pr').value = guardado('gpc-obra');
$('#pin').value = guardado('gpc-pin');
$('#fecha').textContent = new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

function view() {
  let v = (location.hash || '#pedir').slice(1);
  if (!$('#v-' + v)) v = 'pedir';
  $$('.view').forEach(s => s.hidden = s.id !== 'v-' + v);
  $$('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.v === v));
}
window.addEventListener('hashchange', view);

function chips() {
  $('#chips').innerHTML = [['', 'Todo'], ...Object.entries(CATS)]
    .map(([k, l]) => `<button type="button" data-c="${k}" class="${k === cat ? 'on' : ''}">${k ? l.split(' ')[0] : l}</button>`)
    .join('');
}

function binHTML(i) {
  const [l, c] = itemState(i);
  const n = cart[i.id] || 0;
  return `
    <div class="bin c-${esc(i.cat)}">
      ${n ? `<span class="qty">${fmt(n)}</span>` : ''}
      <div class="lbl">
        <div>
          <div class="lbl-top">
            <span class="sku">${esc(i.sku || 'REF')}</span>
            ${i.ubic ? `<span class="ubic-pill">${esc(i.ubic)}</span>` : ''}
          </div>
          <b style="margin-top:4px">${esc(i.nombre)}</b>
        </div>
        <span class="st ${c}">${l}${i.stock != null ? ` · ${fmt(i.stock)} ${esc(i.unidad)}` : ''}</span>
      </div>
      <div class="step">
        <button type="button" data-a="-" data-id="${esc(i.id)}" aria-label="Quitar uno de ${esc(i.nombre)}">−</button>
        <input inputmode="decimal" data-q="${esc(i.id)}" value="${n || ''}" placeholder="0" aria-label="Cantidad de ${esc(i.nombre)}">
        <button type="button" data-a="+" data-id="${esc(i.id)}" aria-label="Agregar uno de ${esc(i.nombre)}">+</button>
      </div>
    </div>`;
}

function render() {
  const { items, sols, prest, cfg } = st;
  renderOperarios();
  $('#dlPr').innerHTML = cfg.obras.map(o => `<option value="${esc(o)}">`).join('');
  $('#pinRow').hidden = !st.pin;
  cnt('#cPres', prest.length);
  chips();

  const q = $('#q').value.trim().toLowerCase();
  const list = items
    .filter(i => (!cat || i.cat === cat) && (!q || i.nombre.toLowerCase().includes(q) || (i.sku || '').toLowerCase().includes(q) || (i.ubic || '').toLowerCase().includes(q)))
    .sort(byName);

  // No repintar la estantería mientras el operario escribe una cantidad
  if (!document.activeElement?.closest('#plist')) $('#plist').innerHTML = !st.ready
    ? '<div class="shelf"><p class="empty">Cargando la estantería…</p></div>'
    : list.length
      ? Object.keys(CATS).map(k => {
          const g = list.filter(i => i.cat === k);
          return g.length ? `<div class="shelf"><div class="shelf-head"><h2>${CATS[k]}</h2><span class="shelf-tag">${g.length} ref.</span></div><div class="bins">${g.map(binHTML).join('')}</div></div>` : '';
        }).join('')
      : `<div class="shelf"><p class="empty">${q ? `No hay referencias con “${esc(q)}”. Prueba otro término o anótalo en observaciones.` : 'La estantería está vacía.'}</p></div>`;

  renderCart();
  renderMine();

  $('#ptab tbody').innerHTML = prest.length
    ? prest.map(p => `<tr><td><b>${esc(p.nombre)}</b></td><td class="num">${fmt(p.cantidad)}</td><td>${esc(p.operario)}</td><td>${day(p.salida)} <small class="muted">(${ago(p.salida)})</small></td></tr>`).join('')
    : '<tr><td colspan="4" class="muted">Todas las herramientas están guardadas en el almacén.</td></tr>';
}

// Lista de operarios (una sola opción). Los nombres vienen de Ajustes → Operarios en el panel.
// Si la lista está vacía, queda el campo de texto para escribir el nombre.
let opKey = null;
function renderOperarios() {
  const lista = [...new Set((st.cfg.operarios || []).map(n => String(n).trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  const key = lista.join('|');
  if (key === opKey) return;           // solo se repinta si la lista cambió
  opKey = key;
  const hay = lista.length > 0;
  $('#opList').hidden = !hay;
  $('#op').hidden = hay;
  $('#opLbl').htmlFor = hay ? '' : 'op';
  if (!hay) return;
  if (!lista.includes($('#op').value.trim())) $('#op').value = '';   // el nombre guardado ya no está en la lista
  const actual = $('#op').value.trim();
  $('#opList').innerHTML = lista.map(n => `<label class="who-opt${n === actual ? ' on' : ''}"><input type="radio" name="operario" value="${esc(n)}"${n === actual ? ' checked' : ''}><span>${esc(n)}</span></label>`).join('');
  $('#opList .on')?.scrollIntoView({ block: 'nearest' });
}
$('#opList').addEventListener('change', e => {
  if (e.target.name !== 'operario') return;
  $('#op').value = e.target.value;
  $$('#opList .who-opt').forEach(l => l.classList.toggle('on', l.contains(e.target)));
  guardar('gpc-op', e.target.value);
  // Un momento después, para que la página no se mueva justo cuando tocan "Enviar"
  setTimeout(renderMine, 400);
});

// Remisiones del operario (se repinta sola al cambiar el nombre, sin tocar la estantería)
function renderMine() {
  const { sols } = st;
  const me = $('#op').value.trim().toLowerCase();
  const mine = sols.filter(s => !me || String(s.operario).toLowerCase() === me).slice(0, 12);
  $('#mineT').textContent = me ? `Remisiones de ${$('#op').value.trim()}` : 'Remisiones recientes en planta';
  $('#mineL').innerHTML = mine.length ? mine.map(solCard).join('') : '<p class="empty">Cuando envíes una remisión, aquí verás su estado de despacho.</p>';
}

function renderCart() {
  const ks = Object.keys(cart).filter(k => cart[k] > 0);
  $('#cartL').innerHTML = ks.length
    ? ks.map(k => { const i = st.items.find(x => x.id === k); return i ? `<li><span>${esc(i.nombre)}</span><b>${fmt(cart[k])} ${esc(i.unidad)}</b></li>` : ''; }).join('')
    : '<li><span class="muted">Toca + en un material para agregarlo a la remisión.</span></li>';
}

function bump(id) {
  const b = document.querySelector(`[data-q="${CSS.escape(id)}"]`)?.closest('.bin');
  if (!b) return;
  let t = b.querySelector('.qty');
  const n = cart[id] || 0;
  if (!n) { t?.remove(); return; }
  if (!t) { t = document.createElement('span'); t.className = 'qty'; b.prepend(t); }
  t.textContent = fmt(n);
  t.classList.remove('pop'); void t.offsetWidth; t.classList.add('pop');
}

document.addEventListener('click', e => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.c !== undefined) { cat = t.dataset.c; render(); return; }
  if (t.dataset.a) {
    const id = t.dataset.id;
    cart[id] = Math.max(0, (cart[id] || 0) + (t.dataset.a === '+' ? 1 : -1));
    const inp = document.querySelector(`[data-q="${CSS.escape(id)}"]`);
    if (inp) inp.value = cart[id] || '';
    bump(id); renderCart();
    return;
  }
  if (t.id === 'clearCart') { cart = {}; render(); return; }
  if (t.id === 'send') enviar();
});

document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.q) {
    const v = parseFloat(String(t.value).replace(',', '.'));
    cart[t.dataset.q] = v > 0 ? v : 0;
    bump(t.dataset.q); renderCart();
  }
  if (t.id === 'q') render();
});
// Se repinta un momento después: si se hace al instante, la página se mueve justo cuando tocan "Enviar"
$('#op').addEventListener('change', () => { guardar('gpc-op', $('#op').value.trim()); setTimeout(renderMine, 400); });
$('#pr').addEventListener('change', () => guardar('gpc-obra', $('#pr').value.trim()));

async function enviar() {
  if (enviando) return;
  const op = $('#op').value.trim();
  const ks = Object.keys(cart).filter(k => cart[k] > 0);
  if (!op) {
    if ($('#op').hidden) { $('#opList').scrollIntoView({ block: 'center' }); return msg('Selecciona tu nombre en la lista para saber quién solicita.'); }
    $('#op').focus(); return msg('Escribe tu nombre en la remisión para saber quién solicita.');
  }
  if (!ks.length) return msg('La remisión está vacía. Agrega al menos un ítem de la estantería.');
  if (st.pin && !$('#pin').value.trim()) { $('#pin').focus(); return msg('Escribe el PIN de planta. Pídeselo al encargado.'); }
  enviando = true; $('#send').disabled = true;
  const { data: folio, error } = await sb.rpc('crear_remision', {
    p_pin: $('#pin').value.trim() || null,
    p_operario: op,
    p_obra: $('#pr').value.trim(),
    p_observaciones: $('#nota').value.trim(),
    p_lineas: ks.map(id => ({ id, cant: cart[id] }))
  });
  enviando = false; $('#send').disabled = false;
  if (error) return msg('No se envió: ' + errText(error), true);
  guardar('gpc-op', op); guardar('gpc-obra', $('#pr').value.trim()); guardar('gpc-pin', $('#pin').value.trim());
  cart = {}; $('#nota').value = '';
  msg(`Remisión #${GPC.pad(folio)} enviada a bodega. Abajo ves cuando la despachen.`);
  cargar();
}

async function cargar() {
  const [it, so, pr, cf, pin] = await Promise.all([
    sb.from('items').select('id,sku,nombre,cat,unidad,ubic,min,stock').eq('activo', true),
    sb.from('remisiones').select('folio,creada,operario,obra,estado,lineas,entregado,motivo').order('folio', { ascending: false }).limit(60),
    sb.from('prestamos').select('id,salida,nombre,cantidad,operario').eq('devuelto', false).order('salida'),
    sb.from('config').select('operarios,obras').eq('id', 1).maybeSingle(),
    sb.rpc('pin_requerido')
  ]);
  const err = it.error || so.error || pr.error || cf.error;
  if (err) { msg('No se pudo cargar el almacén: ' + errText(err), true); return; }
  st.items = it.data; st.sols = so.data; st.prest = pr.data;
  st.cfg = cf.data || { operarios: [], obras: [] };
  st.pin = !!pin.data;
  st.ready = true;
  // El folio que se muestra es aproximado; el definitivo lo da la base al enviar
  $('#folioNum').textContent = 'N° ' + GPC.pad((st.sols[0]?.folio || 0) + 1);
  render();
}

view();
if (!sb) { GPC.avisoSinConfigurar(); }
else { render(); cargar(); alCambiar('operario', ['items', 'remisiones', 'prestamos'], cargar); }
}
