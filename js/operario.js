// =====================================================================
// Almacén GPC · Página del operario (sin login)
// La solicitud es lo principal: nombre, obra, fecha y materiales escritos
// en un orden fijo (cantidad, unidad, qué es, espesor, medida, material).
// Se envía con la función crear_remisión() de la base.
// =====================================================================
{
const { sb, $, $$, esc, fmt, ago, day, cnt, msg, errText, solCard, alCambiar } = GPC;

const MAX_LINEAS = 13;   // igual que el formato de solicitud de material de la empresa
const UNIDADES = ['und', 'lámina', 'tramo', 'm', 'kg', 'galón', 'cuñete', 'caja', 'par', 'rollo', 'bulto', 'juego'];
// Sugerencias para cada campo (se pueden escribir otras)
const SUG = {
  dlProd: ['Lámina', 'Tubo cuadrado', 'Tubo rectangular', 'Tubo redondo', 'Ángulo', 'Platina', 'Varilla lisa', 'Varilla corrugada', 'Perfil', 'Canal', 'Malla',
           'Tornillo', 'Tuerca', 'Arandela', 'Remache', 'Disco de corte', 'Disco de desbaste', 'Soldadura', 'Electrodo', 'Pegante PL', 'Pegante Carpincol',
           'Pintura', 'Anticorrosivo', 'Thinner', 'Lija', 'Tapabocas', 'Guantes'],
  dlEsp: ['Cal 24', 'Cal 22', 'Cal 20', 'Cal 18', 'Cal 16', 'Cal 14', 'Cal 12', '1/16', '1/8', '3/16', '1/4', '5/16', '3/8', '1/2', '5/8', '3/4'],
  dlMed: ['4x8', '4x10', '5x10', '1x1', '1x2', '2x2', '1 1/2x1 1/2', '2x4', '6 m', '3 m'],
  dlMat: ['Acero Inox 304', 'Acero Inox 430', 'Acero Inox satinado', 'Cold Rolled', 'Hot Rolled', 'Galvanizado', 'Aluminio', 'Hierro negro', 'Bronce']
};

const st = { sols: [], prest: [], cfg: { operarios: [], obras: [] }, pin: false };
let lineas = [], enviando = false;

const guardado = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const limpio = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const mayus = v => v ? v.charAt(0).toLocaleUpperCase('es') + v.slice(1) : v;
const vacia = () => ({ cant: '', unidad: 'und', producto: '', espesor: '', medida: '', material: '', obs: '' });

$('#op').value = guardado('gpc-op');
$('#pr').value = guardado('gpc-obra');
$('#pin').value = guardado('gpc-pin');
$('#fechaSol').value = hoyISO();
$('#fecha').textContent = new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
Object.entries(SUG).forEach(([id, vals]) => { $('#' + id).innerHTML = vals.map(v => `<option value="${esc(v)}">`).join(''); });

// Borrador: si recargan la página no pierden lo que llevaban escrito
try { const b = JSON.parse(sessionStorage.getItem('gpc-borrador') || 'null'); if (Array.isArray(b) && b.length) lineas = b.slice(0, MAX_LINEAS); } catch (e) {}
if (!lineas.length) lineas = [vacia()];
const guardarBorrador = () => { try { sessionStorage.setItem('gpc-borrador', JSON.stringify(lineas)); } catch (e) {} };

// ---------- Navegación ----------
function view() {
  let v = (location.hash || '#pedir').slice(1);
  if (!$('#v-' + v)) v = 'pedir';
  $$('.view').forEach(s => s.hidden = s.id !== 'v-' + v);
  $$('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.v === v));
}
window.addEventListener('hashchange', view);

// ---------- Líneas de material ----------
const descripcion = l => [mayus(limpio(l.producto)), limpio(l.espesor), limpio(l.medida), limpio(l.material)].filter(Boolean).join(' ');
function previa(l) {
  const d = descripcion(l), c = limpio(l.cant);
  if (!d && !c) return 'Así queda: <span class="muted">empieza por la cantidad</span>';
  return `Así queda: <b>${esc(c || '?')} ${esc(l.unidad || 'und')} · ${esc(d || '¿qué es?')}</b>`;
}

function renderLineas() {
  $('#lineas').innerHTML = lineas.map((l, k) => `
    <div class="linea" data-k="${k}">
      <div class="linea-n" aria-hidden="true">${k + 1}</div>
      <div class="linea-campos">
        <label class="f f-cant">Cantidad<input data-f="cant" inputmode="decimal" placeholder="${k ? '' : 'Ej. 15'}" value="${esc(l.cant)}"></label>
        <label class="f f-uni">Unidad<select data-f="unidad">${UNIDADES.map(u => `<option${u === l.unidad ? ' selected' : ''}>${u}</option>`).join('')}</select></label>
        <label class="f f-prod">Qué es<input data-f="producto" list="dlProd" placeholder="${k ? '' : 'Ej. Lámina'}" maxlength="60" value="${esc(l.producto)}"></label>
        <label class="f f-esp">Espesor o calibre<input data-f="espesor" list="dlEsp" placeholder="${k ? 'Opcional' : 'Ej. 5/16'}" maxlength="40" value="${esc(l.espesor)}"></label>
        <label class="f f-med">Medida<input data-f="medida" list="dlMed" placeholder="${k ? 'Opcional' : 'Ej. 4x8'}" maxlength="40" value="${esc(l.medida)}"></label>
        <label class="f f-mat">Material<input data-f="material" list="dlMat" placeholder="${k ? 'Opcional' : 'Ej. Acero Inox'}" maxlength="60" value="${esc(l.material)}"></label>
        <label class="f f-obs">Observación (opcional)<input data-f="obs" placeholder="${k ? '' : 'Ej. cortar a 1 m'}" maxlength="200" value="${esc(l.obs)}"></label>
      </div>
      <p class="linea-prev">${previa(l)}</p>
      ${lineas.length > 1 ? `<button type="button" class="linea-x" data-del="${k}" aria-label="Quitar material ${k + 1}">×</button>` : ''}
    </div>`).join('');
  $('#addLinea').hidden = lineas.length >= MAX_LINEAS;
  $('#tope').hidden = lineas.length < MAX_LINEAS;
}

$('#lineas').addEventListener('input', e => {
  const t = e.target, box = t.closest('.linea');
  if (!t.dataset.f || !box) return;
  const l = lineas[+box.dataset.k];
  l[t.dataset.f] = t.value;
  t.classList.remove('bad');
  box.querySelector('.linea-prev').innerHTML = previa(l);
  guardarBorrador();
});
$('#lineas').addEventListener('change', e => {   // al salir del campo: mayúscula inicial en "Qué es"
  const t = e.target, box = t.closest('.linea');
  if (t.dataset.f !== 'producto' || !box) return;
  const l = lineas[+box.dataset.k];
  l.producto = mayus(limpio(t.value)); t.value = l.producto;
  box.querySelector('.linea-prev').innerHTML = previa(l);
  guardarBorrador();
});

$('#addLinea').addEventListener('click', () => {
  if (lineas.length >= MAX_LINEAS) return;
  lineas.push(vacia());
  renderLineas(); guardarBorrador();
  $(`.linea[data-k="${lineas.length - 1}"] [data-f="cant"]`)?.focus();
});

document.addEventListener('click', e => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.del !== undefined) { lineas.splice(+t.dataset.del, 1); if (!lineas.length) lineas = [vacia()]; renderLineas(); guardarBorrador(); return; }
  if (t.id === 'clearCart') { lineas = [vacia()]; $('#nota').value = ''; renderLineas(); guardarBorrador(); return; }
});
$('#fSol').addEventListener('submit', e => { e.preventDefault(); enviar(); });
// Enter en un campo de material pasa al siguiente campo en vez de enviar
$('#lineas').addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !e.target.dataset.f) return;
  e.preventDefault();
  const campos = $$('#lineas [data-f]'); const i = campos.indexOf(e.target);
  (campos[i + 1] || $('#addLinea')).focus();
});

// ---------- Lista de operarios (una sola opción, desde Ajustes → Operarios) ----------
let opKey = null;
function renderOperarios() {
  const lista = [...new Set((st.cfg.operarios || []).map(n => String(n).trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  const key = lista.join('|');
  if (key === opKey) return;
  opKey = key;
  const hay = lista.length > 0;
  $('#opList').hidden = !hay;
  $('#op').hidden = hay;
  $('#opLbl').htmlFor = hay ? '' : 'op';
  if (!hay) return;
  if (!lista.includes($('#op').value.trim())) $('#op').value = '';
  const actual = $('#op').value.trim();
  $('#opList').innerHTML = lista.map(n => `<label class="who-opt${n === actual ? ' on' : ''}"><input type="radio" name="operario" value="${esc(n)}"${n === actual ? ' checked' : ''}><span>${esc(n)}</span></label>`).join('');
  $('#opList .on')?.scrollIntoView({ block: 'nearest' });
}
$('#opList').addEventListener('change', e => {
  if (e.target.name !== 'operario') return;
  $('#op').value = e.target.value;
  $$('#opList .who-opt').forEach(l => l.classList.toggle('on', l.contains(e.target)));
  guardar('gpc-op', e.target.value);
  setTimeout(renderMine, 400);   // un momento después, para que la página no se mueva al tocar "Enviar"
});
$('#op').addEventListener('change', () => { guardar('gpc-op', $('#op').value.trim()); setTimeout(renderMine, 400); });
$('#pr').addEventListener('change', () => guardar('gpc-obra', $('#pr').value.trim()));

// ---------- Pintar ----------
function render() {
  $('#dlPr').innerHTML = (st.cfg.obras || []).map(o => `<option value="${esc(o)}">`).join('');
  $('#pinRow').hidden = !st.pin;
  cnt('#cPres', st.prest.length);
  renderOperarios();
  renderMine();
  $('#ptab tbody').innerHTML = st.prest.length
    ? st.prest.map(p => `<tr><td><b>${esc(p.nombre)}</b></td><td class="num">${fmt(p.cantidad)}</td><td>${esc(p.operario)}</td><td>${day(p.salida)} <small class="muted">(${ago(p.salida)})</small></td></tr>`).join('')
    : '<tr><td colspan="4" class="muted">Todas las herramientas están guardadas en el almacén.</td></tr>';
}

function renderMine() {
  const me = $('#op').value.trim().toLowerCase();
  const mine = st.sols.filter(s => !me || String(s.operario).toLowerCase() === me).slice(0, 10);
  $('#mineT').textContent = me ? `Solicitudes de ${$('#op').value.trim()}` : 'Estado de solicitudes recientes';
  $('#mineL').innerHTML = mine.length ? mine.map(solCard).join('') : '<p class="empty">Cuando envíes una solicitud, aquí verás si ya la despacharon.</p>';
}

// ---------- Enviar ----------
async function enviar() {
  if (enviando) return;
  const op = $('#op').value.trim();
  if (!op) {
    if ($('#op').hidden) { $('#opList').scrollIntoView({ block: 'center' }); return msg('Selecciona tu nombre en la lista para saber quién solicita.'); }
    $('#op').focus(); return msg('Escribe tu nombre para saber quién solicita.');
  }
  if (!$('#fechaSol').value) { $('#fechaSol').focus(); return msg('Pon la fecha de la solicitud.'); }

  // Las líneas totalmente vacías se ignoran; las demás deben tener cantidad y "qué es"
  const usadas = lineas.map((l, k) => ({ l, k })).filter(({ l }) => [l.cant, l.producto, l.espesor, l.medida, l.material, l.obs].some(v => limpio(v)));
  if (!usadas.length) { $('#lineas [data-f="cant"]')?.focus(); return msg('Agrega al menos un material: empieza por la cantidad.'); }
  let primero = null;
  usadas.forEach(({ l, k }) => {
    const box = $(`.linea[data-k="${k}"]`);
    const c = parseFloat(String(l.cant).replace(',', '.'));
    if (!(c > 0)) { box.querySelector('[data-f="cant"]').classList.add('bad'); primero = primero || box.querySelector('[data-f="cant"]'); }
    if (!limpio(l.producto)) { box.querySelector('[data-f="producto"]').classList.add('bad'); primero = primero || box.querySelector('[data-f="producto"]'); }
  });
  if (primero) { primero.focus(); return msg('Revisa lo marcado en rojo: cada material necesita la cantidad y qué es.'); }
  if (st.pin && !$('#pin').value.trim()) { $('#pin').focus(); return msg('Escribe el PIN de planta. Pídeselo al encargado.'); }

  enviando = true; $('#send').disabled = true;
  const { data: folio, error } = await sb.rpc('crear_remision', {
    p_pin: $('#pin').value.trim() || null,
    p_operario: op,
    p_obra: $('#pr').value.trim(),
    p_observaciones: $('#nota').value.trim(),
    p_fecha: $('#fechaSol').value,
    p_lineas: usadas.map(({ l }) => ({
      cant: parseFloat(String(l.cant).replace(',', '.')),
      unidad: l.unidad || 'und',
      producto: mayus(limpio(l.producto)),
      espesor: limpio(l.espesor), medida: limpio(l.medida), material: limpio(l.material), obs: limpio(l.obs)
    }))
  });
  enviando = false; $('#send').disabled = false;
  if (error) return msg('No se envió: ' + errText(error), true);
  guardar('gpc-op', op); guardar('gpc-obra', $('#pr').value.trim()); guardar('gpc-pin', $('#pin').value.trim());
  lineas = [vacia()]; $('#nota').value = ''; $('#fechaSol').value = hoyISO();
  renderLineas(); guardarBorrador();
  msg(`Solicitud #${GPC.pad(folio)} enviada a bodega. En "Estado de solicitudes" ves cuando la despachen.`);
  window.scrollTo({ top: 0, behavior: 'smooth' });
  cargar();
}

// ---------- Datos ----------
async function cargar() {
  const [so, pr, cf, pin] = await Promise.all([
    sb.from('remisiones').select('folio,creada,fecha,operario,obra,estado,lineas,entregado,motivo').order('folio', { ascending: false }).limit(60),
    sb.from('prestamos').select('id,salida,nombre,cantidad,operario').eq('devuelto', false).order('salida'),
    sb.from('config').select('operarios,obras').eq('id', 1).maybeSingle(),
    sb.rpc('pin_requerido')
  ]);
  const err = so.error || pr.error || cf.error;
  if (err) { msg('No se pudo cargar: ' + errText(err), true); return; }
  st.sols = so.data; st.prest = pr.data;
  st.cfg = cf.data || { operarios: [], obras: [] };
  st.pin = !!pin.data;
  // El folio que se muestra es aproximado; el definitivo lo da la base al enviar
  $('#folioNum').textContent = 'N° ' + GPC.pad((st.sols[0]?.folio || 0) + 1);
  render();
}

view();
renderLineas();
if (!sb) { GPC.avisoSinConfigurar(); }
else { render(); cargar(); alCambiar('operario', ['remisiones', 'prestamos'], cargar); }
}
