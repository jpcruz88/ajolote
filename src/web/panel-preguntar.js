(() => {
  const form = document.getElementById('form-preguntar');
  const campo = document.getElementById('pregunta');
  const charla = document.getElementById('charla');
  const boton = form.querySelector('button');
  const historial = [];
  const texto = (etiqueta, valor) => { const e = document.createElement(etiqueta); e.textContent = valor; return e; };
  function burbuja(clase, texto) {
    const li = document.createElement('li');
    li.className = clase;
    const p = document.createElement('p');
    p.textContent = texto;
    li.append(p);
    charla.append(li);
    li.scrollIntoView({ block: 'end' });
    return li;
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
      espera.querySelector('p').textContent = v.respuesta;
      if (v.fuentes.length) {
        const ul = document.createElement('ul');
        v.fuentes.forEach((f) => {
          const a = document.createElement('a');
          a.href = f.url;
          a.textContent = f.nombre + ' · ' + f.fecha;
          const li = document.createElement('li');
          li.append(a);
          if (f.texto) li.append(texto('q', f.texto));
          ul.append(li);
        });
        espera.append(ul);
      }
      historial.push({ pregunta, respuesta: v.respuesta });
    } catch (err) {
      espera.className = 'suya error';
      espera.querySelector('p').textContent = err.message + '. Intenta de nuevo.';
    } finally {
      boton.disabled = false;
      campo.focus();
    }
  });
})();
