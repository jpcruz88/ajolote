(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  // Foto de perfil: si no carga (el chat no tiene) se quita y queda la inicial de debajo.
  const quitarFoto = (i) => i.parentNode && i.parentNode.removeChild(i);
  addEventListener('error', (e) => { if (e.target && e.target.matches && e.target.matches('img.foto-perfil')) quitarFoto(e.target); }, true);
  $$('img.foto-perfil').forEach((i) => { if (i.complete && i.naturalWidth === 0) quitarFoto(i); });
  // Ocultar, eliminar o volver a mostrar un chat. Delegado: el detalle del chat se reemplaza sin recargar.
  if (!window.__quitar) {
    window.__quitar = true;
    document.addEventListener('click', async (e) => {
      const b = e.target.closest && e.target.closest('button[data-fuera], button[data-confirmar]');
      if (!b) return;
      const estado = b.parentNode.querySelector('[role=status]');
      b.disabled = true;
      try {
        if (b.dataset.confirmar) {
          const c = await fetch('/chat/confirmar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat: b.dataset.confirmar }) });
          if (!c.ok) throw new Error('No se pudo. Vuelve a intentarlo.');
          location.reload();
          return;
        }
        const r = await fetch('/chat/fuera', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat: b.dataset.chat, accion: b.dataset.fuera }) });
        if (!r.ok) throw new Error('No se pudo. Vuelve a intentarlo.');
        // Volver: lo oculto se ve enseguida en su chat; lo eliminado no tiene mensajes y hay que decirlo.
        if (b.dataset.fuera !== 'volver') location.href = '/';
        else if (b.dataset.estado === 'oculto') location.href = '/chat?chat=' + encodeURIComponent(b.dataset.chat);
        else estado.textContent = 'Permitido. No tiene mensajes guardados: aparecerá en la lista cuando llegue un mensaje nuevo.';
      } catch (err) {
        estado.textContent = err.message;
        b.disabled = false;
      }
    });
  }
  // Filtro local: sin red. Ignora mayúsculas y acentos.
  const sinAcentos = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const LIMITE = 40;
  const entrada = $('#buscar');
  const mas = $('#mas');
  if (!entrada) return;
  let limite = LIMITE;
  const filtroActual = () => (document.querySelector('input[name="filtro"]:checked') || {}).value || 'todos';
  function buscar(reiniciar) {
    if (reiniciar) limite = LIMITE;
    const q = sinAcentos(entrada.value.trim());
    const filtro = filtroActual();
    let total = 0, mostradas = 0;
    $$('#lista li').forEach((f) => {
      if (f._k === undefined) f._k = sinAcentos(f.dataset.buscar);
      const tipoOk = filtro === 'todos' || (filtro === 'grupos') === (f.dataset.tipo === 'grupo');
      const ok = tipoOk && (q === '' || f._k.includes(q));
      if (ok) total += 1;
      f.hidden = !ok || mostradas >= limite;
      if (ok && mostradas < limite) mostradas += 1;
    });
    const ayuda = $('#ayuda-busqueda');
    if (total === 0) ayuda.textContent = 'Sin coincidencias. Prueba con otra parte del nombre o del número.';
    else if (total > mostradas) ayuda.textContent = 'Mostrando ' + mostradas + ' de ' + total + '.';
    else ayuda.textContent = total + (total === 1 ? ' chat.' : ' chats.');
    mas.hidden = total <= mostradas;
  }
  // Al cambiar de chat la página se recarga: se recuerda el scroll y la búsqueda de la lista.
  const lista = $('.lat-lista');
  try {
    const guardado = JSON.parse(sessionStorage.getItem('lateral') || '{}');
    if (guardado.q) entrada.value = guardado.q;
    if (guardado.f) { const r = document.querySelector('input[name="filtro"][value="' + guardado.f + '"]'); if (r) r.checked = true; }
  } catch { /* sin almacenamiento: no pasa nada */ }
  entrada.addEventListener('input', () => buscar(true));
  $$('input[name="filtro"]').forEach((x) => x.addEventListener('change', () => buscar(true)));
  mas.addEventListener('click', () => { limite += LIMITE; buscar(false); });
  buscar(true);
  if (lista) {
    try { lista.scrollTop = Number(JSON.parse(sessionStorage.getItem('lateral') || '{}').y) || 0; } catch { /* igual */ }
    const activa = $('.fila[aria-current="page"]');
    if (activa && !(lista.scrollTop > 0)) activa.scrollIntoView({ block: 'center' });
    $$('.fila').forEach((a) => a.addEventListener('click', () => {
      try { sessionStorage.setItem('lateral', JSON.stringify({ y: lista.scrollTop, q: entrada.value, f: filtroActual() })); } catch { /* igual */ }
    }));
  }

  // Escritorio: elegir un chat cambia solo el detalle (lista, búsqueda y scroll se quedan donde están).
  // En móvil, con teclas modificadoras o si algo falla, el enlace navega como siempre.
  const escritorio = () => window.matchMedia('(min-width: 900px)').matches;
  let turno = 0;
  async function abrirChat(url, empujar) {
    // Sin el script de la pantalla de chat (Preguntar, Ajustes) el formulario quedaría sin vida: se navega normal.
    if (!window.iniciarChat) { window.location.href = url; return; }
    const mio = (turno += 1);
    const actual = $('main.detalle');
    actual.style.opacity = '.55';
    try {
      const r = await fetch(url, { headers: { accept: 'text/html' } });
      if (!r.ok) throw new Error('estado ' + r.status);
      const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
      const nuevo = doc.querySelector('main.detalle');
      if (!nuevo) throw new Error('sin detalle');
      if (mio !== turno) return; // otra elección más reciente ya ganó
      actual.replaceWith(document.importNode(nuevo, true));
      $('.app').className = doc.querySelector('.app').className;
      document.title = doc.title;
      const marcada = doc.querySelector('.fila[aria-current="page"]');
      $$('.fila').forEach((a) => {
        if (marcada && a.getAttribute('href') === marcada.getAttribute('href')) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      });
      if (empujar) history.pushState({ chat: true }, '', url);
      if (window.iniciarChat && document.getElementById('form-resumen')) window.iniciarChat();
    } catch {
      actual.style.opacity = '';
      window.location.href = url;
    }
  }
  const lateral = $('.lateral');
  if (lateral) {
    lateral.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a.fila');
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !escritorio()) return;
      e.preventDefault();
      abrirChat(a.getAttribute('href'), true);
    });
    window.addEventListener('popstate', () => { if (escritorio()) abrirChat(location.pathname + location.search, false); });
  }
})();
