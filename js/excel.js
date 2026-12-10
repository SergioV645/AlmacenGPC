// =====================================================================
// Almacén GPC · Excel en el formato de la empresa
// Toma plantillas/formato-solicitud-material.xlsx (el "Formato de Solicitud
// de Material" de Gestión de Compras) y le escribe los datos de la solicitud
// directamente en sus celdas. No toca estilos, bordes, logo ni tamaños.
//   Encabezado (los títulos ocupan A y B): C5 fecha · C6 solicitante · C7 área · C8 proyecto
//   Tabla (filas 12 a 24, 13 ítems): B descripción · F cantidad · G unidad ·
//   H proveedor · J observación · K firma
// Necesita JSZip (cargado en admin.html).
// =====================================================================
window.GPC_EXCEL = (() => {
  const PLANTILLA = 'plantillas/formato-solicitud-material.xlsx';
  const HOJA = 'xl/worksheets/sheet1.xml';
  const FILA_1 = 12, MAX = 13;

  const xml = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

  // Escribe un valor en una celda que ya existe en la plantilla, conservando su estilo (s="…")
  function celda(hoja, ref, valor, numero) {
    const re = new RegExp(`<c r="${ref}"((?:\\s+[a-zA-Z:]+="[^"]*")*?)\\s*(?:/>|>[\\s\\S]*?</c>)`);
    const m = hoja.match(re);
    if (!m) throw new Error(`La plantilla no tiene la celda ${ref}`);
    const attrs = m[1].replace(/\s+t="[^"]*"/, '');
    const nueva = valor === '' || valor == null
      ? `<c r="${ref}"${attrs}/>`
      : numero
        ? `<c r="${ref}"${attrs}><v>${Number(valor)}</v></c>`
        : `<c r="${ref}"${attrs} t="inlineStr"><is><t xml:space="preserve">${xml(valor)}</t></is></c>`;
    return hoja.replace(re, nueva);
  }

  const M = v => String(v ?? '').toLocaleUpperCase('es-CO');   // todo en MAYÚSCULAS
  const fechaTxt = v => {
    if (!v) return '';
    const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v + 'T12:00:00') : new Date(v);
    return d.toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' });
  };
  const nombreArchivo = r => {
    const limpio = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const f = (r.fecha || String(r.creada || '').slice(0, 10) || '').replace(/-/g, '');
    return `Solicitud_${String(r.folio).padStart(3, '0')}_${limpio(r.operario).slice(0, 30)}_${f}.xlsx`;
  };

  async function descargar(r) {
    if (!window.JSZip) throw new Error('No cargó JSZip. Revisa la conexión y recarga.');
    const lineas = r.lineas || [];
    if (lineas.length > MAX) throw new Error(`El formato tiene ${MAX} renglones y la solicitud trae ${lineas.length}.`);
    const res = await fetch(PLANTILLA, { cache: 'no-cache' });
    if (!res.ok) throw new Error('No encontré la plantilla del formato.');
    const zip = await JSZip.loadAsync(await res.arrayBuffer());
    let hoja = await zip.file(HOJA).async('string');

    hoja = celda(hoja, 'C5', fechaTxt(r.fecha || r.creada));
    hoja = celda(hoja, 'C6', M(r.operario));
    hoja = celda(hoja, 'C8', M(r.obra || ''));

    for (let k = 0; k < MAX; k++) {
      const l = lineas[k], fila = FILA_1 + k;
      let obs = l ? [{ alta: 'URGENTE', media: 'PRONTO' }[l.urg], l.obs].filter(Boolean).join(' · ') : '';
      if (k === 0 && r.observaciones) obs = obs ? `${obs}. OBS. GENERAL: ${r.observaciones}` : `OBS. GENERAL: ${r.observaciones}`;
      hoja = celda(hoja, 'B' + fila, l ? M(l.nombre) : '');
      hoja = celda(hoja, 'F' + fila, l ? l.cant : '', true);
      hoja = celda(hoja, 'G' + fila, l ? M(l.unidad) : '');
      hoja = celda(hoja, 'J' + fila, l ? M(obs) : '');
    }
    zip.file(HOJA, hoja);

    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nombreArchivo(r);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }

  return { descargar, nombreArchivo };
})();
