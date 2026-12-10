// =====================================================================
// Almacén GPC · Página del operario
// Cada operario entra con su ID y contraseña (la primera es temporal y se
// cambia al primer ingreso) y queda con la sesión abierta en su celular.
// La solicitud es lo principal: obra, fecha y materiales escritos en un orden
// fijo (cantidad, unidad, qué es, espesor, medida, material). Se envía con la
// función crear_remision() de la base, usando el token de la sesión.
// =====================================================================
{
const { sb, $, $$, esc, msg, errText, solCard, alCambiar } = GPC;

const MAX_LINEAS = 13;   // igual que el formato de solicitud de material de la empresa
const UNIDADES = ['und', 'lámina', 'tramo', 'm', 'kg', 'galón', 'cuñete', 'caja', 'par', 'rollo', 'bulto', 'juego'];
// Sugerencias para cada campo (se pueden escribir otras)
const SUG = {
  dlProd: ['Lámina', 'Tubo cuadrado', 'Tubo rectangular', 'Tubo redondo', 'Ángulo', 'Platina', 'Varilla lisa', 'Varilla corrugada', 'Perfil', 'Canal', 'Malla',
           'Tornillo', 'Tuerca', 'Arandela', 'Remache', 'Disco de corte', 'Disco de desbaste', 'Soldadura', 'Electrodo', 'Pegante PL', 'Pegante Carpincol',
           'Pintura', 'Anticorrosivo', 'Thinner', 'Lija', 'Tapabocas', 'Guantes'],
  dlEsp: ['24', '22', '20', '18', '16', '14', '12', '1/16', '1/8', '3/16', '1/4', '5/16', '3/8', '1/2', '5/8', '3/4'],   // solo números (calibre o fracción)
  dlMed: ['4x8', '4x10', '5x10', '1x1', '1x2', '2x2', '1 1/2x1 1/2', '2x4', '6 m', '3 m'],
  dlMat: ['Acero Inox 304', 'Acero Inox 430', 'Acero Inox satinado', 'Cold Rolled', 'Hot Rolled', 'Galvanizado', 'Aluminio', 'Hierro negro', 'Bronce']
};

const st = { sols: [], obras: [], yo: null };   // yo = {id, nombre} del operario con sesión
let lineas = [], enviando = false, iniciado = false;

const guardado = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
// La fecha de solicitud va de 2 días antes a 2 días después de hoy (hora de Colombia)
const hoyISO = (dias = 0) => new Date(Date.now() + dias * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
function limitesFecha() { const f = $('#fechaSol'); f.min = hoyISO(-2); f.max = hoyISO(2); }
const fechaOK = v => !!v && v >= hoyISO(-2) && v <= hoyISO(2);
const limpio = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const up = v => limpio(v).toLocaleUpperCase('es-CO');   // todo lo que se escribe va en MAYÚSCULAS
const vacia = () => ({ cant: '', unidad: 'und', producto: '', espesor: '', medida: '', material: '', obs: '', urg: 'baja' });

$('#pr').value = guardado('gpc-obra');
$('#fechaSol').value = hoyISO(); limitesFecha();
$('#fechaSol').addEventListener('change', () => { limitesFecha(); const f = $('#fechaSol'); const ok = fechaOK(f.value); f.classList.toggle('bad', !ok); if (!ok) msg(`La fecha debe estar entre ${fechaFormato(hoyISO(-2))} y ${fechaFormato(hoyISO(2))}.`, true); });
$('#fecha').textContent = new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
Object.entries(SUG).forEach(([id, vals]) => { $('#' + id).innerHTML = vals.map(v => `<option value="${esc(v)}">`).join(''); });

try { localStorage.removeItem('gpc-op'); localStorage.removeItem('gpc-pin'); } catch (e) {}
const TOKEN = 'gpc-token';
const token = () => guardado(TOKEN);

// Solo números en Cantidad; solo números y fracciones en Espesor o calibre (ej. 5/16, 18, 1 1/2)
const SOLO = {
  cant: v => v.replace(/[^0-9.,]/g, '').replace(/^([^.,]*[.,])(.*)$/, (m, a, b) => a + b.replace(/[.,]/g, '')),
  espesor: v => v.replace(/[^0-9 ./,]/g, '').replace(/^[^0-9]+/, '')
};
const ESP_OK = v => !limpio(v) || /^[0-9][0-9 ./,]*$/.test(limpio(v));

// Borrador: si recargan la página no pierden lo que llevaban escrito
try { const b = JSON.parse(sessionStorage.getItem('gpc-borrador') || 'null'); if (Array.isArray(b) && b.length) lineas = b.slice(0, MAX_LINEAS); } catch (e) {}
if (!lineas.length) lineas = [vacia()];
const guardarBorrador = () => { try { sessionStorage.setItem('gpc-borrador', JSON.stringify(lineas)); } catch (e) {} };

// ---------- Pantallas: ingreso, cambio de contraseña, solicitud ----------
function pantalla(v) {
  $$('.view').forEach(s => s.hidden = s.id !== 'v-' + v);
  $('#yo').hidden = v === 'ingreso' || !st.yo;
  if (st.yo) {
    $('#yoNombre').textContent = st.yo.nombre; $('#yoId').textContent = st.yo.id;
    $('#opNombre').textContent = st.yo.nombre; $('#opId').textContent = st.yo.id;
  }
  window.scrollTo(0, 0);
}
function cerrarSesion(aviso) {
  try { localStorage.removeItem(TOKEN); } catch (e) {}
  st.yo = null; st.sols = [];
  $('#iClave').value = '';
  pantalla('ingreso');
  if (aviso) msg(aviso, true);
}
// Si la base dice que la sesión ya no sirve (clave restablecida, operario desactivado…)
const sesionVencida = err => /sesión se cerró|cambia tu contraseña/i.test(err?.message || '');

// ---------- Líneas de material ----------
const descripcion = l => [up(l.producto), up(l.espesor), up(l.medida), up(l.material)].filter(Boolean).join(' ');
function previa(l) {
  const d = descripcion(l), c = limpio(l.cant);
  if (!d && !c) return 'Así queda: <span class="muted">empieza por la cantidad</span>';
  return `Así queda: <b>${esc(c || '?')} ${esc(up(l.unidad || 'und'))} · ${esc(d || '¿QUÉ ES?')}</b> ${GPC.sem(GPC.urgDe(l))}`;
}

function renderLineas() {
  $('#lineas').innerHTML = lineas.map((l, k) => `
    <div class="linea" data-k="${k}">
      <div class="linea-n" aria-hidden="true">${k + 1}</div>
      <div class="linea-campos">
        <label class="f f-cant">Cantidad<input data-f="cant" inputmode="decimal" placeholder="${k ? '' : 'Ej. 15'}" value="${esc(l.cant)}"></label>
        <label class="f f-uni">Unidad<select data-f="unidad">${UNIDADES.map(u => `<option${u === l.unidad ? ' selected' : ''}>${u}</option>`).join('')}</select></label>
        <label class="f f-prod">Qué es<input data-f="producto" list="dlProd" placeholder="${k ? '' : 'Ej. Lámina'}" maxlength="60" value="${esc(l.producto)}"></label>
        <label class="f f-esp">Espesor o calibre<input data-f="espesor" list="dlEsp" inputmode="decimal" placeholder="${k ? 'Opcional' : 'Ej. 5/16 o 18'}" maxlength="40" value="${esc(l.espesor)}"></label>
        <label class="f f-med">Medida<input data-f="medida" list="dlMed" placeholder="${k ? 'Opcional' : 'Ej. 4x8'}" maxlength="40" value="${esc(l.medida)}"></label>
        <label class="f f-mat">Material<input data-f="material" list="dlMat" placeholder="${k ? 'Opcional' : 'Ej. Acero Inox'}" maxlength="60" value="${esc(l.material)}"></label>
        <fieldset class="f f-urg"><legend>Urgencia</legend><div class="urg-op">${['alta', 'media', 'baja'].map(u => `<label class="urg urg-${u}"><input type="radio" name="urg-${k}" data-f="urg" value="${u}"${GPC.urgDe(l) === u ? ' checked' : ''}><i aria-hidden="true"></i><b>${GPC.URG[u].t}</b><small>${GPC.URG[u].d}</small></label>`).join('')}</div></fieldset>
        <label class="f f-obs">Observación (opcional)<input data-f="obs" placeholder="${k ? '' : 'Ej. cortar a 1 m'}" maxlength="200" value="${esc(l.obs)}"></label>
      </div>
      <p class="linea-prev">${previa(l)}</p>
      ${lineas.length > 1 ? `<button type="button" class="linea-x" data-del="${k}" aria-label="Quitar material ${k + 1}">×</button>` : ''}
    </div>`).join('');
  $('#addLinea').hidden = lineas.length >= MAX_LINEAS;
  $('#tope').hidden = lineas.length < MAX_LINEAS;
  programarFormato();
}

$('#lineas').addEventListener('input', e => {
  const t = e.target, box = t.closest('.linea');
  if (!t.dataset.f || !box) return;
  const l = lineas[+box.dataset.k];
  if (SOLO[t.dataset.f]) { const v = SOLO[t.dataset.f](t.value); if (v !== t.value) t.value = v; }
  l[t.dataset.f] = t.value;
  t.classList.remove('bad');
  box.querySelector('.linea-prev').innerHTML = previa(l);
  guardarBorrador();
});
$('#lineas').addEventListener('change', e => {   // al salir de un campo de texto: queda en MAYÚSCULAS
  const t = e.target, box = t.closest('.linea');
  if (!box || !t.dataset.f || t.tagName !== 'INPUT' || t.dataset.f === 'cant' || t.type === 'radio') return;
  const l = lineas[+box.dataset.k];
  l[t.dataset.f] = up(t.value); t.value = l[t.dataset.f];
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

// ---------- Vista previa del formato (igual al Excel que descarga bodega) ----------
const fechaFormato = v => { if (!v) return ''; const [y, m, d] = v.split('-'); return `${d}/${m}/${y}`; };
let previaPendiente = false;
function programarFormato() {
  if (previaPendiente) return;
  previaPendiente = true;
  requestAnimationFrame(() => { previaPendiente = false; renderFormato(); });
}
function renderFormato() {
  const usadas = lineas.filter(l => [l.cant, l.producto, l.espesor, l.medida, l.material, l.obs].some(v => limpio(v)));
  const general = up($('#nota').value);
  const filas = Array.from({ length: MAX_LINEAS }, (_, k) => {
    const l = usadas[k];
    let obs = l ? [{ alta: 'URGENTE', media: 'PRONTO' }[GPC.urgDe(l)], up(l.obs)].filter(Boolean).join(' · ') : '';
    if (k === 0 && general) obs = obs ? `${obs}. OBS. GENERAL: ${general}` : `OBS. GENERAL: ${general}`;
    if (!l) return `<tr class="fx-vacia"><td class="fx-n">${k + 1}</td><td class="fx-desc">·</td><td>·</td><td>·</td><td></td><td>${esc(obs)}</td><td></td></tr>`;
    return `<tr><td class="fx-n">${k + 1}</td><td class="fx-desc">${GPC.sem(GPC.urgDe(l), false)} ${esc(descripcion(l))}</td><td>${esc(limpio(l.cant))}</td><td>${esc(up(l.unidad || 'und'))}</td><td></td><td>${esc(obs)}</td><td></td></tr>`;
  }).join('');
  $('#formato').innerHTML = `
    <table class="fx-top">
      <tr><td class="fx-logo" rowspan="2"><img src="img/logo-gpc.png" alt="Grupo Plus Colombia"></td><td class="fx-tit">FORMATO DE SOLICITUD DE MATERIAL</td><td class="fx-meta">FECHA 19/05/2025</td></tr>
      <tr><td>GESTIÓN DE COMPRAS</td><td class="fx-meta">VERSION 01<br>CODIGO:</td></tr>
    </table>
    <div class="fx-datos">
      <div><b>Fecha de Solicitud:</b><span>${esc(fechaFormato($('#fechaSol').value))}</span></div>
      <div><b>Nombre del Solicitante:</b><span>${esc(up(st.yo?.nombre || ''))}</span></div>
      <div><b>Area:</b><span></span></div>
      <div><b>Proyecto:</b><span>${esc(up($('#pr').value))}</span></div>
    </div>
    <table class="fx-tabla">
      <colgroup><col class="c-n"><col class="c-desc"><col class="c-cant"><col class="c-uni"><col class="c-prov"><col class="c-obs"><col class="c-firma"></colgroup>
      <tr><th>ITEM</th><th>DESCRIPCIÓN DE MATERIAL</th><th>CANTIDAD</th><th>UNIDAD</th><th>PROVEEDOR</th><th>OBSERVACION</th><th>FIRMA</th></tr>
      ${filas}
    </table>
    <table class="fx-firmas"><tr><td>Firma del Solicitante :</td><td>Firma de Aprobación:</td></tr></table>`;
}
$('#fSol').addEventListener('input', programarFormato);
$('#fSol').addEventListener('change', programarFormato);

$('#pr').addEventListener('change', () => guardar('gpc-obra', $('#pr').value.trim()));
$('#pr').addEventListener('input', marcarObra);

// ---------- Obras activas (tarjetas para tocar) ----------
const igualObra = (a, b) => String(a || '').replace(/\s+/g, ' ').trim().toLocaleUpperCase('es-CO') === String(b || '').replace(/\s+/g, ' ').trim().toLocaleUpperCase('es-CO');
function renderObras() {
  $('#obrasBox').hidden = !st.obras.length;
  $('#obrasL').innerHTML = st.obras.map((o, i) => `<button type="button" class="obra-b" data-obra="${i}" aria-pressed="false"><i aria-hidden="true"></i><span>${esc(o)}</span></button>`).join('');
  marcarObra();
}
function marcarObra() {
  $$('#obrasL .obra-b').forEach(b => b.setAttribute('aria-pressed', String(igualObra(st.obras[+b.dataset.obra], $('#pr').value))));
}
$('#obrasL').addEventListener('click', e => {
  const b = e.target.closest('.obra-b'); if (!b) return;
  $('#pr').value = st.obras[+b.dataset.obra];
  guardar('gpc-obra', $('#pr').value);
  marcarObra(); programarFormato();
  $('#pr').classList.remove('bad');
});

// ---------- Pintar ----------
function render() {
  $('#dlPr').innerHTML = st.obras.map(o => `<option value="${esc(o)}">`).join('');
  renderObras();
  renderMine();
  programarFormato();
}

function renderMine() {
  const mine = st.sols.slice(0, 10);
  $('#mineT').textContent = 'Tus solicitudes';
  $('#mineL').innerHTML = mine.length ? mine.map(solCard).join('') : '<p class="empty">Cuando envíes una solicitud, aquí verás si ya la despacharon.</p>';
}

// ---------- Enviar ----------
async function enviar() {
  if (enviando) return;
  if (!st.yo) return cerrarSesion('Ingresa con tu ID y contraseña para pedir.');
  limitesFecha();
  if (!fechaOK($('#fechaSol').value)) { $('#fechaSol').classList.add('bad'); $('#fechaSol').focus(); return msg(`La fecha de solicitud debe estar entre ${fechaFormato(hoyISO(-2))} y ${fechaFormato(hoyISO(2))}.`, true); }

  // Las líneas totalmente vacías se ignoran; las demás deben tener cantidad y "qué es"
  const usadas = lineas.map((l, k) => ({ l, k })).filter(({ l }) => [l.cant, l.producto, l.espesor, l.medida, l.material, l.obs].some(v => limpio(v)));
  if (!usadas.length) { $('#lineas [data-f="cant"]')?.focus(); return msg('Agrega al menos un material: empieza por la cantidad.'); }
  let primero = null;
  usadas.forEach(({ l, k }) => {
    const box = $(`.linea[data-k="${k}"]`);
    const c = parseFloat(String(l.cant).replace(',', '.'));
    if (!(c > 0)) { box.querySelector('[data-f="cant"]').classList.add('bad'); primero = primero || box.querySelector('[data-f="cant"]'); }
    if (!limpio(l.producto)) { box.querySelector('[data-f="producto"]').classList.add('bad'); primero = primero || box.querySelector('[data-f="producto"]'); }
    if (!ESP_OK(l.espesor)) { box.querySelector('[data-f="espesor"]').classList.add('bad'); primero = primero || box.querySelector('[data-f="espesor"]'); }
  });
  if (primero) { primero.focus(); return msg('Revisa lo marcado en rojo: cada material necesita la cantidad (solo números) y qué es. El espesor o calibre solo lleva números, como 5/16 o 18.'); }

  enviando = true; $('#send').disabled = true;
  const { data: folio, error } = await sb.rpc('crear_remision', {
    p_token: token(),
    p_obra: up($('#pr').value),
    p_observaciones: up($('#nota').value),
    p_fecha: $('#fechaSol').value,
    p_lineas: usadas.map(({ l }) => ({
      cant: parseFloat(String(l.cant).replace(',', '.')),
      unidad: up(l.unidad || 'und'),
      producto: up(l.producto),
      espesor: up(l.espesor), medida: up(l.medida), material: up(l.material), obs: up(l.obs), urg: GPC.urgDe(l)
    }))
  });
  enviando = false; $('#send').disabled = false;
  if (error) return sesionVencida(error) ? cerrarSesion(errText(error)) : msg('No se envió: ' + errText(error), true);
  guardar('gpc-obra', $('#pr').value.trim());
  lineas = [vacia()]; $('#nota').value = ''; $('#fechaSol').value = hoyISO(); limitesFecha(); $('#fechaSol').classList.remove('bad');
  renderLineas(); guardarBorrador();
  msg(`Solicitud #${GPC.pad(folio)} enviada a bodega. En "Tus solicitudes" ves cuando la despachen.`);
  window.scrollTo({ top: 0, behavior: 'smooth' });
  cargar();
}

// ---------- Datos ----------
async function cargar() {
  if (!st.yo) return;
  const [so, cf] = await Promise.all([
    sb.rpc('op_mis_solicitudes', { p_token: token() }),
    sb.from('config').select('obras').eq('id', 1).maybeSingle()
  ]);
  if (so.error) return sesionVencida(so.error) ? cerrarSesion(errText(so.error)) : msg('No se pudo cargar: ' + errText(so.error), true);
  st.sols = so.data || [];
  st.obras = cf.data?.obras || [];
  render();
}

// ---------- Ingreso ----------
async function entrarConSesion(datos) {
  st.yo = { id: datos.id, nombre: datos.nombre };
  if (datos.debe_cambiar) return pedirClaveNueva(true);
  pantalla('pedir');
  renderLineas();
  await cargar();
  if (!iniciado) { iniciado = true; alCambiar('operario', [], cargar); }
}

$('#iId').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, ''); });
$('#fIngreso').addEventListener('submit', async e => {
  e.preventDefault();
  const id = $('#iId').value.trim(), clave = $('#iClave').value;
  if (!id || !clave) return msg('Escribe tu ID y tu contraseña.');
  $('#iBtn').disabled = true;
  const { data, error } = await sb.rpc('op_login', { p_id: id, p_clave: clave });
  $('#iBtn').disabled = false;
  if (error) return msg('No se pudo ingresar: ' + errText(error), true);
  if (!data?.ok) { $('#iClave').value = ''; $('#iClave').focus(); return msg(data?.error || 'ID o contraseña incorrectos.', true); }
  guardar(TOKEN, data.token);
  guardar('gpc-ultimo-id', id);
  msg('');
  $('#cActual').value = clave;   // en el primer ingreso no se la volvemos a pedir
  entrarConSesion(data);
});

// ---------- Cambio de contraseña ----------
let claveObligatoria = false;
function pedirClaveNueva(obligatoria) {
  claveObligatoria = obligatoria;
  $('#cTitulo').textContent = obligatoria ? 'Crea tu contraseña' : 'Cambiar contraseña';
  $('#cTexto').textContent = obligatoria
    ? 'Es tu primer ingreso. Cambia la clave temporal por una tuya de mínimo 6 caracteres. No la compartas.'
    : 'Escribe tu contraseña actual y la nueva (mínimo 6 caracteres).';
  $('#cActualRow').hidden = obligatoria && !!$('#cActual').value;
  $('#cCancelar').hidden = obligatoria;
  if (!obligatoria) $('#cActual').value = '';
  $('#cNueva').value = ''; $('#cNueva2').value = '';
  pantalla('clave');
  ($('#cActualRow').hidden ? $('#cNueva') : $('#cActual')).focus();
}
$('#cambiarClave').addEventListener('click', () => pedirClaveNueva(false));
$('#cCancelar').addEventListener('click', () => pantalla('pedir'));
$('#fClave').addEventListener('submit', async e => {
  e.preventDefault();
  const actual = $('#cActual').value, nueva = $('#cNueva').value, nueva2 = $('#cNueva2').value;
  if (!actual) { $('#cActualRow').hidden = false; $('#cActual').focus(); return msg('Escribe tu contraseña actual.'); }
  if (nueva.length < 6) { $('#cNueva').focus(); return msg('La nueva contraseña debe tener mínimo 6 caracteres.'); }
  if (nueva !== nueva2) { $('#cNueva2').focus(); return msg('Las dos contraseñas nuevas no son iguales.'); }
  $('#cBtn').disabled = true;
  const { data, error } = await sb.rpc('op_cambiar_clave', { p_token: token(), p_actual: actual, p_nueva: nueva });
  $('#cBtn').disabled = false;
  if (error) return msg('No se pudo cambiar: ' + errText(error), true);
  if (!data?.ok) {
    if (/sesión se cerró/i.test(data?.error || '')) return cerrarSesion(data.error);
    if (/actual/i.test(data?.error || '')) { $('#cActualRow').hidden = false; $('#cActual').value = ''; $('#cActual').focus(); }
    return msg(data?.error || 'No se pudo cambiar la contraseña.', true);
  }
  $('#cActual').value = ''; $('#cNueva').value = ''; $('#cNueva2').value = '';
  msg('Contraseña guardada. Ya puedes pedir material.');
  if (claveObligatoria) entrarConSesion({ ...st.yo, debe_cambiar: false });
  else pantalla('pedir');
});

$('#salir').addEventListener('click', async () => {
  const t = token();
  cerrarSesion();
  if (t) await sb.rpc('op_salir', { p_token: t });
  msg('Cerraste sesión en este celular.');
});

// ---------- Arranque ----------
renderLineas();
if (!sb) { GPC.avisoSinConfigurar(); }
else {
  $('#iId').value = guardado('gpc-ultimo-id');
  if (!token()) pantalla('ingreso');
  else sb.rpc('op_sesion', { p_token: token() }).then(({ data, error }) => {
    if (error) { pantalla('ingreso'); return msg('No se pudo conectar: ' + errText(error), true); }
    if (!data) return cerrarSesion('Tu sesión se cerró. Vuelve a ingresar con tu ID y contraseña.');
    entrarConSesion(data);
  });
}
}
