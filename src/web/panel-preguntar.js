(() => {
  const form = document.getElementById('form-preguntar');
  const campo = document.getElementById('pregunta');
  const charla = document.getElementById('charla');
  const boton = form.querySelector('button');
  const historial = [];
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
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pregunta = campo.value.trim();
    if (!pregunta || boton.disabled) return;
    boton.disabled = true;
    campo.value = '';
    burbuja('mia', pregunta);
    const espera = burbuja('suya', 'Buscando…');
    try {
      const r = await fetch('/preguntar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pregunta, historial }) });
      const v = await r.json();
      if (!r.ok) throw new Error(v.error || 'No se pudo responder');
      pintarTexto(espera, v.respuesta);
      if (v.fuentes.length) pintarFuentes(espera, v.fuentes);
      historial.push({ pregunta, respuesta: v.respuesta });
    } catch (err) {
      espera.className = 'suya error';
      espera.replaceChildren(nodo('p', '', err.message + '. Intenta de nuevo.'));
    } finally {
      boton.disabled = false;
      campo.focus();
    }
  });
})();
