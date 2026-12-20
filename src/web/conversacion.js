(() => {
  // Si se llegó desde el resumen a un mensaje concreto, la vista lo centra (otra vez al cargar las imágenes).
  const llevar = () => { const marcado = document.querySelector('.msg.destacado'); if (marcado) marcado.scrollIntoView({ block: 'center' }); };
  llevar();
  addEventListener('load', llevar);
  const items = Array.from(document.querySelectorAll('#lista > li'));
  const entrada = document.getElementById('buscar');
  const resultado = document.getElementById('resultado');
  const sinAcentos = (t) => String(t).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const mensajes = items.filter((li) => !li.classList.contains('dia'));
  function aplicar() {
    const q = sinAcentos(entrada.value.trim());
    const tipo = (document.querySelector('input[name="tipo"]:checked') || {}).value || 'todo';
    let visibles = 0;
    mensajes.forEach((li) => {
      if (li._k === undefined) li._k = sinAcentos(li.textContent);
      li.hidden = !((tipo === 'todo' || li.dataset.tipo === tipo) && (q === '' || li._k.includes(q)));
      if (!li.hidden) visibles += 1;
    });
    // Un separador de día solo se ve si debajo de él queda algún mensaje.
    let hayDebajo = false;
    for (let i = items.length - 1; i >= 0; i -= 1) {
      if (items[i].classList.contains('dia')) { items[i].hidden = !hayDebajo; hayDebajo = false; }
      else if (!items[i].hidden) hayDebajo = true;
    }
    const filtrando = q !== '' || tipo !== 'todo';
    resultado.textContent = !filtrando ? '' : visibles === 0 ? 'Ningún mensaje coincide en esta página.' : visibles + ' de ' + mensajes.length + ' mensajes en esta página.';
  }
  // "Transcribir": manda el audio guardado a Gemini y pone el texto en su lugar.
  async function transcribir(fila, parrafo) {
    const boton = parrafo.querySelector('button');
    if (boton) { boton.disabled = true; boton.textContent = 'Transcribiendo…'; } else { parrafo.textContent = 'Transcribiendo…'; }
    try {
      const r = await fetch('/medios/transcribir', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat: document.getElementById('lista').dataset.chat, id: fila.dataset.msg }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'No se pudo transcribir.');
      const fuerte = document.createElement('strong');
      fuerte.textContent = 'Transcripción';
      parrafo.replaceChildren(fuerte, ' ' + d.texto);
      fila._k = undefined; // el buscador vuelve a leer el texto, ahora con la transcripción
    } catch (err) {
      parrafo.replaceChildren();
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'transcribir boton secundario'; b.textContent = 'Reintentar transcripción';
      const aviso = document.createElement('span'); aviso.textContent = ' ' + err.message;
      parrafo.append(b, aviso);
    }
  }
  document.addEventListener('click', (e) => {
    const boton = e.target.closest('button.transcribir');
    if (boton) transcribir(boton.closest('li.msg'), boton.closest('.transcripcion'));
  });
  // "Cargar imagen / audio": lo pide a WhatsApp y lo pone en el lugar del aviso.
  async function cargar(boton) {
    const caja = boton.closest('.sin-medio');
    const fila = boton.closest('li.msg');
    const motivo = caja.querySelector('span');
    boton.disabled = true;
    boton.textContent = 'Pidiéndolo a WhatsApp…';
    motivo.textContent = 'Puede tardar hasta un minuto.';
    try {
      const r = await fetch('/medios/recuperar', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat: document.getElementById('lista').dataset.chat, id: fila.dataset.msg }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'No se pudo cargar.');
      let nodo;
      if (fila.dataset.tipo === 'imagen') {
        nodo = document.createElement('a');
        nodo.className = 'foto'; nodo.href = d.url; nodo.target = '_blank'; nodo.rel = 'noopener';
        const img = document.createElement('img');
        img.src = d.url; img.alt = 'Imagen recuperada'; img.loading = 'lazy';
        nodo.append(img);
      } else {
        nodo = document.createElement('audio');
        nodo.controls = true; nodo.preload = 'none';
        [['audio/ogg', d.url], ['audio/mp4', d.url + '.m4a']].forEach(([tipo, src]) => {
          const fuente = document.createElement('source');
          fuente.src = src; fuente.type = tipo;
          nodo.append(fuente);
        });
      }
      caja.replaceWith(nodo);
      if (fila.dataset.tipo === 'audio') {
        const p = document.createElement('p');
        p.className = 'transcripcion';
        nodo.after(p);
        transcribir(fila, p);
      }
    } catch (err) {
      boton.disabled = false;
      boton.textContent = 'Reintentar';
      motivo.textContent = err.message;
    }
  }
  document.addEventListener('click', (e) => {
    const boton = e.target.closest('button.cargar');
    if (boton) cargar(boton);
  });
  // Las imágenes que entran en pantalla se piden solas, de dos en dos. Los audios no: transcribirlos cuesta.
  const cola = [];
  let activos = 0;
  function siguiente() {
    while (activos < 2 && cola.length) {
      const boton = cola.shift();
      if (!boton.isConnected || boton.disabled) continue;
      activos += 1;
      cargar(boton).finally(() => { activos -= 1; siguiente(); });
    }
  }
  if ('IntersectionObserver' in window) {
    const vigia = new IntersectionObserver((entradas) => {
      entradas.forEach((en) => {
        if (!en.isIntersecting) return;
        vigia.unobserve(en.target);
        const boton = en.target.querySelector('button.cargar');
        if (boton) { cola.push(boton); siguiente(); }
      });
    }, { rootMargin: '300px' });
    document.querySelectorAll('li.msg[data-tipo="imagen"]').forEach((li) => { if (li.querySelector('button.cargar')) vigia.observe(li); });
  }
  entrada.addEventListener('input', aplicar);
  document.querySelectorAll('input[name="tipo"]').forEach((r) => r.addEventListener('change', aplicar));
})();
