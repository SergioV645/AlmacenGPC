// =====================================================================
// Almacén GPC · Utilidades compartidas entre la página del operario y el panel admin
// =====================================================================
window.GPC = (() => {
  const conf = window.GPC_CONFIG || {};
  const configurado = !!conf.SUPABASE_URL && !conf.SUPABASE_URL.includes('TU-PROYECTO') && !!conf.SUPABASE_ANON_KEY && !conf.SUPABASE_ANON_KEY.includes('PEGA-AQUI');
  const sb = configurado && window.supabase ? window.supabase.createClient(conf.SUPABASE_URL, conf.SUPABASE_ANON_KEY) : null;

  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const CATS = {
    consumible: 'Consumibles y Abrasivos',
    materia: 'Materia Prima y Perfilería',
    herramienta: 'Herramientas Eléctricas y Manuales',
    epp: 'Dotación y Seguridad (EPP)'
  };
  const PREF = { consumible: 'CON', materia: 'MAT', herramienta: 'HER', epp: 'EPP' };
  const BASE_SKU = { CON: 100, MAT: 200, HER: 300, EPP: 400 };
  const BINC = { consumible: '#14488c', materia: '#5b6576', herramienta: '#7a8f1c', epp: '#c98a00' };

  const fmt = n => Number(n).toLocaleString('es-CO', { maximumFractionDigits: 2 });
  const ts = t => typeof t === 'number' ? t : Date.parse(t);
  const ago = t => {
    const m = Math.round((Date.now() - ts(t)) / 6e4);
    if (m < 1) return 'ahora';
    if (m < 60) return 'hace ' + m + ' min';
    const h = Math.round(m / 60);
    if (h < 24) return 'hace ' + h + ' h';
    return 'hace ' + Math.round(h / 24) + ' d';
  };
  const day = t => new Date(ts(t)).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' });
  const fechaHora = t => t ? new Date(ts(t)).toLocaleString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  const pad = n => String(n).padStart(3, '0');
  const byName = (a, b) => a.nombre.localeCompare(b.nombre, 'es');
  const sug = i => Math.max(i.min * 2 - (i.stock || 0), i.min || 1);

  function itemState(it) {
    if (it.stock == null) return ['Sin contar', 'none'];
    if (it.stock <= 0) return ['Agotado', 'out'];
    if (it.min > 0 && it.stock <= it.min) return ['Stock bajo', 'low'];
    return ['Disponible', 'ok'];
  }

  function cnt(id, n) {
    const e = $(id);
    if (!e) return;
    e.textContent = n || '';
    e.style.display = n ? '' : 'none';
  }

  function msg(t, sticky) {
    const m = $('#msg');
    if (!m) return;
    m.textContent = t || '';
    m.style.display = t ? 'block' : 'none';
    clearTimeout(msg._t);
    if (t && !sticky) msg._t = setTimeout(() => { m.style.display = 'none'; }, 5500);
  }

  // Mensaje de error legible (los de la base ya vienen en español)
  function errText(err) {
    if (!err) return 'Error desconocido';
    if (err.code === '42501') return 'No tienes permiso para esto.';
    if (/Failed to fetch|NetworkError/i.test(err.message || '')) return 'Sin conexión. Revisa el internet.';
    return err.message || String(err);
  }

  // Tarjeta de remisión (operario y admin)
  // Semáforo de urgencia por material
  // Lo decide bodega en el panel; lo que llega nuevo queda "sin prioridad".
  const URG = { alta: { t: 'Urgente', d: 'para hoy' }, media: { t: 'Pronto', d: 'en 2 o 3 días' }, baja: { t: 'Normal', d: 'sin afán' }, sin: { t: 'Sin prioridad', d: 'falta decidir' } };
  const URG_ORDEN = { alta: 0, media: 1, sin: 2, baja: 3 };
  const urgDe = l => ['alta', 'media', 'baja'].includes(l?.urg) ? l.urg : 'sin';
  const urgMax = lineas => (lineas || []).map(urgDe).sort((a, b) => URG_ORDEN[a] - URG_ORDEN[b])[0] || 'sin';
  const sem = (u, txt = true) => `<span class="sem sem-${u}"><i aria-hidden="true"></i>${txt ? URG[u].t : `<span class="sr">${URG[u].t}</span>`}</span>`;

  function solCard(s, opc) {
    const conUrg = opc?.urg !== false;   // el portal de planta no muestra el semáforo
    const E = { pendiente: 'Pendiente despacho', despachada: 'Despachado', rechazada: 'Rechazado' };
    return `<article class="sol ${esc(s.estado)}">
      <header>
        <b>#${pad(s.folio)} · ${esc(s.operario)}</b>
        <span class="est">${E[s.estado] || ''}</span>
      </header>
      <p class="who">${esc(s.obra || 'Sin obra')} · ${ago(s.creada)}</p>
      <p>${(s.entregado || s.lineas || []).map((l, k) => `${conUrg ? sem(urgDe((s.lineas || [])[k] || l), false) : '•'} <strong>${fmt(l.cant)} ${esc(l.unidad)}</strong> de ${esc(l.nombre)}`).join('<br>')}</p>
      ${s.motivo ? `<p class="who" style="color:var(--bad)">Motivo: ${esc(s.motivo)}</p>` : ''}
    </article>`;
  }

  // Recarga cuando cambian las tablas (tiempo real) y, por si acaso, cada 60 s
  function alCambiar(nombre, tablas, fn) {
    let t = null;
    const go = () => { clearTimeout(t); t = setTimeout(fn, 250); };
    if (sb && tablas.length) {
      let ch = sb.channel('gpc-' + nombre);
      tablas.forEach(tabla => { ch = ch.on('postgres_changes', { event: '*', schema: 'public', table: tabla }, go); });
      ch.subscribe();
    }
    setInterval(() => { if (!document.hidden) fn(); }, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) go(); });
  }

  // Etiqueta las celdas de las tablas en celular (vista apilada)
  new MutationObserver(() => {
    for (const c of document.querySelectorAll('.stack td:not([data-l])')) {
      let i = 0, p = c;
      while (p = p.previousElementSibling) i += p.colSpan;
      c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || '';
    }
  }).observe(document, { childList: true, subtree: true });

  function avisoSinConfigurar() {
    const main = document.querySelector('main .wrap') || document.body;
    main.innerHTML = `<div class="setup"><h2>Falta conectar la base de datos</h2>
      <p>Abre <code>js/config.js</code> y pega la URL y la <em>anon public key</em> de tu proyecto de Supabase
      (Project Settings → API). Los pasos completos están en el <code>README.md</code>.</p></div>`;
  }

  return { sb, configurado, $, $$, esc, CATS, PREF, BASE_SKU, BINC, fmt, ago, day, fechaHora, pad, byName, sug, itemState, cnt, msg, errText, solCard, alCambiar, URG, URG_ORDEN, urgDe, urgMax, sem, avisoSinConfigurar };
})();
