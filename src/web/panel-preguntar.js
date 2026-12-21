(() => {
  const form = document.getElementById('form-preguntar');
  const campo = document.getElementById('pregunta');
  const charla = document.getElementById('charla');
  const boton = form.querySelector('button');
  const nodo = (etiqueta, clase, valor) => {
    const e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (valor !== undefined) e.textContent = valor;
    return e;
  };
  // Texto con **negritas**; todo se escribe con textContent, nunca como HTML.
  function enLinea(destino, texto) {
    texto.split(/\*\*(.+?)\*\*/).forEach((trozo, i) => { if (trozo) destino.append(i % 2 ? nodo('strong', '', trozo) : trozo); });
  }
  // Párrafos y listas con viñetas ("- " o "* ").
  function pintarTexto(destino, texto) {
    let lista = null;
    destino.replaceChildren();
    for (const linea of texto.split('\n')) {
      const viñeta = /^\s*[-*•]\s+(.*)$/.exec(linea);
      if (viñeta) {
        if (!lista) { lista = nodo('ul', 'lista'); destino.append(lista); }
        const li = nodo('li'); enLinea(li, viñeta[1]); lista.append(li);
        continue;
      }
      lista = null;
      if (!linea.trim()) continue;
      const p = nodo('p'); enLinea(p, linea); destino.append(p);
    }
  }
  function burbuja(clase, texto) {
    const li = nodo('li', clase);
    li.append(nodo('p', '', texto));
    charla.append(li);
    li.scrollIntoView({ block: 'end' });
    return li;
  }
  function pintarFuentes(destino, fuentes) {
    const det = nodo('details', 'fuentes');
    det.append(nodo('summary', '', 'Fuentes (' + fuentes.length + ')'));
    const ul = nodo('ul', 'citas');
    fuentes.forEach((f) => {
      const li = nodo('li');
      const a = nodo('a', '', f.nombre + ' · ' + f.fecha);
      a.href = f.url;
      li.append(a);
      if (f.texto) li.append(nodo('q', '', f.texto));
      ul.append(li);
    });
    det.append(ul);
    destino.append(det);
  }
  const pintarRespuesta = (li, m) => {
    pintarTexto(li, m.respuesta);
    if (m.fuentes && m.fuentes.length) pintarFuentes(li, m.fuentes);
  };

  // La conversación abierta se guarda en el servidor; su id va en la dirección (?c=) para recargar o volver.
  let id = null;
  const url = (c) => (c ? '/preguntar?c=' + encodeURIComponent(c) : '/preguntar?nueva');
  function limpiar() { charla.replaceChildren(); id = null; history.replaceState(null, '', url(null)); }
  async function abrir(conversacion) {
    const r = await fetch('/preguntar/conversacion?id=' + encodeURIComponent(conversacion)).catch(() => null);
    if (!r || !r.ok) return false;
    const c = await r.json();
    charla.replaceChildren();
    c.mensajes.forEach((m) => { burbuja('mia', m.pregunta); pintarRespuesta(burbuja('suya', ''), m); });
    id = c.id;
    history.replaceState(null, '', url(id));
    return true;
  }
  async function restaurar() {
    const buscada = new URLSearchParams(location.search);
    if (buscada.has('nueva')) return;
    if (buscada.get('c') && await abrir(buscada.get('c'))) return;
    const r = await fetch('/preguntar/conversaciones').catch(() => null);
    const lista = r && r.ok ? (await r.json()).conversaciones : [];
    if (lista.length) await abrir(lista[0].id);
  }

  // Lista de conversaciones anteriores: ventana flotante, no empuja nada.
  const anteriores = document.querySelector('.anteriores');
  const lista = document.getElementById('anteriores-lista');
  const cuando = (iso) => new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
  async function cargarLista() {
    const r = await fetch('/preguntar/conversaciones').catch(() => null);
    const conversaciones = r && r.ok ? (await r.json()).conversaciones : [];
    lista.replaceChildren();
    if (!conversaciones.length) { lista.append(nodo('li', 'vacia', 'Aún no hay conversaciones.')); return; }
    conversaciones.forEach((c) => {
      const li = nodo('li');
      const abrirBtn = nodo('button', 'abrir', c.titulo);
      abrirBtn.type = 'button';
      abrirBtn.append(nodo('span', 'meta', cuando(c.actualizado) + ' · ' + c.total + (c.total === 1 ? ' pregunta' : ' preguntas')));
      abrirBtn.addEventListener('click', async () => { await abrir(c.id); anteriores.open = false; });
      const borrar = nodo('button', 'borrar', 'Borrar');
      borrar.type = 'button';
      borrar.setAttribute('aria-label', 'Borrar la conversación ' + c.titulo);
      let espera = null;
      borrar.addEventListener('click', async () => {
        if (borrar.textContent === 'Borrar') {
          borrar.textContent = 'Confirmar';
          espera = setTimeout(() => { borrar.textContent = 'Borrar'; }, 3000);
          return;
        }
        clearTimeout(espera);
        await fetch('/preguntar/borrar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: c.id }) });
        if (c.id === id) limpiar();
        cargarLista();
      });
      li.append(abrirBtn, borrar);
      lista.append(li);
    });
  }
  anteriores.addEventListener('toggle', () => { if (anteriores.open) cargarLista(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') anteriores.open = false; });
  document.getElementById('nueva-conversacion').addEventListener('click', () => { limpiar(); campo.focus(); });

  // Barra de avance: los pasos son los reales del servidor (se consultan cada rato). Dentro de cada paso la barra
  // avanza sola para que se note que sigue trabajando; no promete un tiempo, solo cuántos pasos van.
  const PASOS = ['Leer resúmenes', 'Decidir qué buscar', 'Buscar en mensajes', 'Redactar la respuesta'];
  function cargando(token) {
    const li = nodo('li', 'suya cargando');
    const caja = nodo('div', 'progreso');
    caja.setAttribute('role', 'status');
    const titulo = nodo('p', 'prog-titulo', 'Empezando…');
    const barra = nodo('div', 'prog-barra');
    barra.setAttribute('role', 'progressbar');
    barra.setAttribute('aria-valuemin', '0');
    barra.setAttribute('aria-valuemax', '100');
    const relleno = nodo('span', 'prog-relleno');
    barra.append(relleno);
    const lista = nodo('ol', 'prog-pasos');
    const items = PASOS.map((t) => { const i = nodo('li', 'pendiente', t); lista.append(i); return i; });
    const meta = nodo('p', 'prog-meta', '');
    caja.append(titulo, barra, lista, meta);
    li.append(caja);
    charla.append(li);
    li.scrollIntoView({ block: 'end' });
    const inicio = Date.now();
    let etapa = 0;
    let visto = 0;
    const pintar = () => {
      const objetivo = etapa === 0 ? 0.04 : (etapa - 0.12) / PASOS.length;
      visto += (objetivo - visto) * 0.08;
      const pct = Math.round(Math.max(visto, 0.03) * 100);
      relleno.style.width = pct + '%';
      barra.setAttribute('aria-valuenow', String(pct));
      items.forEach((it, i) => { it.className = i + 1 < etapa ? 'hecho' : i + 1 === etapa ? 'activo' : 'pendiente'; });
      meta.textContent = (etapa ? 'Paso ' + etapa + ' de ' + PASOS.length + ' · ' : '') + Math.round((Date.now() - inicio) / 1000) + ' s';
    };
    const consultar = async () => {
      try {
        const r = await fetch('/preguntar/progreso?token=' + token, { cache: 'no-store' });
        if (!r.ok) return;
        const v = await r.json();
        if (v.etapa > 0) { etapa = v.etapa; titulo.textContent = v.texto + '…'; }
      } catch (e) { /* el resultado lo da la petición principal */ }
    };
    const animacion = setInterval(pintar, 120);
    const sondeo = setInterval(consultar, 700);
    pintar();
    return {
      li,
      terminar() {
        clearInterval(animacion); clearInterval(sondeo);
        return new Promise((fin) => {
          etapa = PASOS.length + 1; visto = 1; relleno.style.width = '100%';
          items.forEach((it) => { it.className = 'hecho'; });
          titulo.textContent = 'Listo';
          setTimeout(fin, 250);
        });
      },
      parar() { clearInterval(animacion); clearInterval(sondeo); },
    };
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pregunta = campo.value.trim();
    if (!pregunta || boton.disabled) return;
    boton.disabled = true;
    campo.value = '';
    burbuja('mia', pregunta);
    const token = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2));
    const carga = cargando(token);
    const espera = carga.li;
    try {
      const r = await fetch('/preguntar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pregunta, id, token }) });
      const v = await r.json();
      if (!r.ok) throw new Error(v.error || 'No se pudo responder');
      await carga.terminar();
      pintarRespuesta(espera, v);
      espera.className = 'suya';
      id = v.id;
      history.replaceState(null, '', url(id));
    } catch (err) {
      carga.parar();
      espera.className = 'suya error';
      espera.replaceChildren(nodo('p', '', err.message + '. Intenta de nuevo.'));
    } finally {
      boton.disabled = false;
      campo.focus();
    }
  });
  restaurar();
})();
