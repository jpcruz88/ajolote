(() => {
  const caja = document.querySelector('#sync');
  const titulo = caja.querySelector('#sync-titulo');
  const barra = caja.querySelector('#sync-barra');
  const detalle = caja.querySelector('#sync-detalle');
  const num = (n) => n.toLocaleString('es');
  const hace = (s) => (s < 60 ? 'hace un momento' : s < 3600 ? 'hace ' + Math.round(s / 60) + ' min' : 'hace ' + Math.round(s / 3600) + ' h');
  function pintar(v) {
    // Terminada solo se muestra donde se pide (Ajustes): en la lista de chats no estorba.
    caja.hidden = v.estado === 'sin-datos' || (v.estado === 'terminado' && !('siempre' in caja.dataset));
    if (caja.hidden) return;
    const guardados = num(v.guardados) + (v.guardados === 1 ? ' mensaje guardado' : ' mensajes guardados');
    const conPorcentaje = v.progreso !== null;
    caja.className = 'sync' + (v.estado === 'fallo' || v.estado === 'detenido' ? ' error' : v.estado === 'terminado' ? ' ok' : '');
    barra.hidden = !conPorcentaje || v.estado === 'fallo' || v.estado === 'terminado';
    if (!barra.hidden) barra.value = v.progreso;
    if (v.estado === 'sincronizando') {
      titulo.textContent = 'Sincronizando el historial' + (conPorcentaje ? ' · ' + v.progreso + ' %' : '');
      detalle.textContent = (v.faltanMin ? 'Faltan unos ' + v.faltanMin + ' min · ' : '') + guardados;
    } else if (v.estado === 'terminado') {
      titulo.textContent = 'Sincronización terminada';
      detalle.textContent = 'Terminó ' + hace(v.hace) + ' · ' + guardados;
    } else if (v.estado === 'detenido') {
      titulo.textContent = 'La sincronización se detuvo' + (conPorcentaje ? ' en ' + v.progreso + ' %' : '');
      detalle.textContent = 'Último lote ' + hace(v.hace) + '. Revisa que WhatsApp esté conectado. ' + guardados;
    } else {
      titulo.textContent = 'La sincronización falló';
      detalle.textContent = v.error + ' (' + hace(v.hace) + '). ' + guardados;
    }
  }
  async function ciclo() {
    let espera = 30000;
    try {
      const r = await fetch('/sincronizacion', { cache: 'no-store' });
      if (r.ok) {
        const v = await r.json();
        pintar(v);
        if (v.estado === 'sincronizando') espera = 5000;
      }
    } catch { /* sin conexión con el servicio: se reintenta */ }
    setTimeout(ciclo, espera);
  }
  ciclo();
})();
