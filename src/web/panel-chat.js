window.iniciarChat = () => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const post = (ruta, cuerpo) => fetch(ruta, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo),
  });
  const form = $('#form-resumen');
  const estado = $('#estado');
  function mensaje(tipo, texto) {
    estado.replaceChildren();
    const m = document.createElement('div');
    m.className = 'msg ' + tipo;
    m.setAttribute('role', tipo === 'error' ? 'alert' : 'status');
    const p = document.createElement('p');
    p.textContent = texto;
    m.append(p);
    estado.append(m);
    return m;
  }
  // Si algo falla en el navegador, que se vea escrito en pantalla en vez de quedarse mudo.
  // Los oyentes se ponen una sola vez y escriben en el aviso del chat que esté abierto.
  window.mensajeChat = mensaje;
  if (!window.erroresChat) {
    window.erroresChat = true;
    window.addEventListener('error', (e) => { if (!(e.target && e.target.tagName === 'IMG')) window.mensajeChat('error', 'Error en la página: ' + e.message + '. Recárgala; si sigue igual, avisa a quien la mantiene.'); });
    window.addEventListener('unhandledrejection', () => window.mensajeChat('error', 'Algo falló al comunicarse con el servicio. Recarga la página e intenta de nuevo.'));
  }

  const escritorio = () => window.matchMedia('(min-width: 900px)').matches;
  // En escritorio el resultado se muestra a la derecha; en móvil se navega en la misma pestaña.
  function abrir(url) {
    if (!escritorio()) { window.location.href = url; return false; }
    $('#marco').src = url;
    $('#vista').hidden = false;
    const ayuda = $('#vista-ayuda');
    if (ayuda) ayuda.hidden = true;
    return true;
  }

  const rango = $('#rango');
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const dia = (mas) => { const d = new Date(); d.setDate(d.getDate() + mas); return d; };
  // El servidor deja puestas las fechas del último resumen; si no hay, hoy.
  for (const campo of [form.elements.desde, form.elements.hasta]) if (!campo.value) campo.value = iso(dia(0));
  // Un resumen guardado se abre donde se abren los demás.
  $$('a[data-reporte]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); abrir(a.getAttribute('href')); }));
  const alternar = () => { rango.hidden = form.elements.periodo.value !== 'rango'; };
  // El rango es una ventana flotante: se cierra al pedir algo y se reabre al tocar «Rango».
  const cerrarRango = () => { rango.hidden = true; };
  $('label[for="p-rango"]').addEventListener('click', () => { rango.hidden = false; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarRango(); });
  $$('input[name="periodo"]').forEach((r) => r.addEventListener('change', alternar));
  // "Usar el último día con mensajes": deja el rango en ese día.
  const sugerido = $('[data-dia]');
  if (sugerido) sugerido.addEventListener('click', () => {
    $('#p-rango').checked = true;
    form.elements.desde.value = form.elements.hasta.value = sugerido.dataset.dia;
    alternar();
    $('#generar').focus();
  });
  function periodo() {
    const v = form.elements.periodo.value;
    if (v === 'hoy') return [iso(dia(0)), iso(dia(0)), 'hoy'];
    if (v === 'ayer') return [iso(dia(-1)), iso(dia(-1)), 'ayer'];
    if (v === '7dias') return [iso(dia(-6)), iso(dia(0)), 'los últimos 7 días'];
    return [form.elements.desde.value, form.elements.hasta.value, 'ese rango'];
  }
  function validar() {
    const [desde, hasta, cuando] = periodo();
    if (!desde || !hasta) { mensaje('error', 'Elige las dos fechas del rango.'); return null; }
    if (desde > hasta) { mensaje('error', 'La fecha inicial no puede ser posterior a la final.'); return null; }
    return { desde, hasta, cuando };
  }
  $('#ver-conversacion').addEventListener('click', () => {
    const p = validar();
    if (!p) return;
    cerrarRango();
    const q = new URLSearchParams({ chat: form.dataset.chat, desde: p.desde, hasta: p.hasta });
    abrir('/conversacion?' + q.toString());
  });
  // "hace 5 min", "hace 2 h" o "el 15 dic": cuándo se generó el resumen que ya existía.
  function hace(iso) {
    const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
    if (!Number.isFinite(min)) return 'antes';
    if (min < 1) return 'hace un momento';
    if (min < 60) return 'hace ' + min + ' min';
    if (min < 1440) return 'hace ' + Math.round(min / 60) + ' h';
    return 'el ' + new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
  }
  // Mientras se genera: los pasos reales (el servicio dice en cuál va), con contadores y el tiempo que lleva.
  const PASOS = [
    ['cargando', 'Cargar los audios y las imágenes del historial'],
    ['transcribiendo', 'Transcribir los audios y describir las imágenes'],
    ['resumiendo', 'Resumir con IA'],
    ['guardando', 'Guardar el reporte'],
  ];
  const reloj = (ms) => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  function seguirAvance(p, inicio) {
    let tarjeta = null;
    let tiempo = null;
    const lis = {};
    const vistos = new Set();
    function construir() {
      tarjeta = mensaje('progreso', '');
      tarjeta.replaceChildren();
      const tit = document.createElement('p');
      tit.className = 'tit';
      tit.append('Preparando el resumen ');
      tiempo = document.createElement('span');
      tiempo.className = 'tiempo';
      tit.append(tiempo);
      const ol = document.createElement('ol');
      ol.className = 'pasos';
      for (const [fase, texto] of PASOS) {
        const li = document.createElement('li');
        li.append(texto);
        const det = document.createElement('span');
        det.className = 'det';
        li.append(det);
        lis[fase] = li;
        ol.append(li);
      }
      const pista = document.createElement('p');
      pista.className = 'pista';
      pista.textContent = 'Si hay audios tarda un par de minutos. No cierres esta pantalla.';
      tarjeta.append(tit, ol, pista);
    }
    function pintar(d) {
      if (!d || !d.fase) return;
      if (!tarjeta) construir();
      const actual = PASOS.findIndex((x) => x[0] === d.fase);
      if (actual >= 0) vistos.add(d.fase);
      PASOS.forEach(([fase], i) => {
        const li = lis[fase];
        li.className = i < actual ? 'hecho' : i === actual ? 'activo' : '';
        li.hidden = i < actual && !vistos.has(fase);
        if (i === actual) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
        li.querySelector('.det').textContent = i === actual && d.total ? ' · ' + d.hecho + ' de ' + d.total : '';
      });
    }
    const consulta = new URLSearchParams({ chat: form.dataset.chat, desde: p.desde, hasta: p.hasta });
    const ciclo = setInterval(async () => {
      if (tiempo) tiempo.textContent = reloj(Date.now() - inicio);
      try {
        const r = await fetch('/resumen/estado?' + consulta.toString(), { cache: 'no-store' });
        if (r.ok) pintar(await r.json());
      } catch (e) { /* si falla la consulta, el resultado lo da la petición principal */ }
    }, 1200);
    return () => clearInterval(ciclo);
  }
  // Pedir otra vez el mismo periodo abre el resumen que ya existe sin gastar; solo "Volver a generar" lo rehace.
  async function generar(regenerar) {
    const p = validar();
    if (!p) return;
    cerrarRango();
    const boton = $('#generar');
    boton.disabled = true;
    boton.dataset.cargando = 'true';
    boton.textContent = 'Generando…';
    mensaje('', regenerar
      ? 'Generando el resumen de nuevo. Puede tardar un par de minutos.'
      : 'Buscando el resumen. Si no existe, se cargan y transcriben los audios y se arma. Puede tardar un par de minutos.');
    const dejarDeSeguir = seguirAvance(p, Date.now());
    try {
      const r = await post('/resumen', { chat: form.dataset.chat, desde: p.desde, hasta: p.hasta, ...(regenerar ? { regenerar: true } : {}) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'respuesta ' + r.status);
      if (d.reutilizado) {
        const nuevos = d.nuevos > 0 ? 'Hay ' + d.nuevos + (d.nuevos === 1 ? ' mensaje nuevo' : ' mensajes nuevos') + ' desde entonces.' : 'No hay mensajes nuevos desde entonces.';
        const m = mensaje('info', 'Ya tenías este resumen, generado ' + hace(d.creado) + '. ' + nuevos);
        const pista = document.createElement('p');
        pista.className = 'pista';
        pista.textContent = 'Abrirlo es sin gastar. «Volver a generar» lo pide otra vez a Gemini y sí gasta.';
        const acciones = document.createElement('div');
        acciones.className = 'acciones-msg';
        const rehacer = document.createElement('button');
        rehacer.type = 'button';
        rehacer.className = 'boton secundario regenerar';
        rehacer.textContent = 'Volver a generar';
        rehacer.addEventListener('click', () => generar(true));
        if (escritorio()) abrir(d.url);
        else {
          const a = document.createElement('a');
          a.className = 'boton primario';
          a.href = d.url;
          a.textContent = 'Abrir reporte';
          acciones.append(a);
          setTimeout(() => a.focus(), 0);
        }
        acciones.append(rehacer);
        m.append(pista, acciones);
      } else if (escritorio()) {
        estado.replaceChildren();
        abrir(d.url);
      } else {
        const m = mensaje('ok', 'Resumen de ' + form.dataset.nombre + ' de ' + p.cuando + ' listo.');
        const a = document.createElement('a');
        a.className = 'boton primario';
        a.href = d.url;
        a.textContent = 'Abrir reporte';
        m.append(a);
        a.focus();
      }
    } catch (err) {
      const motivo = err && err.message ? ' Motivo: ' + err.message + '.' : '';
      mensaje('error', 'No se pudo generar el resumen.' + motivo + ' Intenta de nuevo; si sigue fallando, revisa que el servicio esté encendido.');
    } finally {
      dejarDeSeguir();
      boton.disabled = false;
      delete boton.dataset.cargando;
      boton.textContent = 'Generar resumen';
    }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); generar(false); });
  // Recupera lo que se estaba escribiendo en este chat.
  if (window.restaurarRespuesta) window.restaurarRespuesta();
};
if (document.getElementById('form-resumen')) window.iniciarChat();
// Marcar o desmarcar el chat abierto para «Preguntar». Delegado: sigue valiendo al cambiar de chat sin recargar.
document.addEventListener('change', async (e) => {
  const caja = e.target.closest && e.target.closest('[data-incluir]');
  if (!caja) return;
  const r = await fetch('/preguntar/marca', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat: caja.dataset.incluir, incluir: caja.checked }) }).catch(() => null);
  if (!r || !r.ok) caja.checked = !caja.checked;
});

// Poner a mano el nombre del contacto o grupo (WhatsApp solo da el de perfil). Se guarda en la Mac y vale en toda la app.
document.addEventListener('click', (e) => {
  const boton = e.target.closest && e.target.closest('.renombrar-chat');
  if (!boton) return;
  const cab = boton.closest('.det-barra');
  const titulo = cab.querySelector('h1');
  const form = document.createElement('form');
  form.className = 'renombrar-form';
  const campo = document.createElement('input');
  campo.type = 'text'; campo.maxLength = 60; campo.value = boton.dataset.nombre; campo.setAttribute('aria-label', 'Nombre');
  const guardar = document.createElement('button');
  guardar.type = 'submit'; guardar.textContent = 'Guardar';
  const aviso = document.createElement('span');
  aviso.className = 'renombrar-aviso'; aviso.setAttribute('role', 'status');
  form.append(campo, guardar, aviso);
  titulo.replaceWith(form);
  boton.hidden = true;
  campo.focus(); campo.select();
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    guardar.disabled = true;
    try {
      const r = await fetch('/apodos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jid: boton.dataset.jid, nombre: campo.value }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No se pudo guardar');
      location.reload();
    } catch (err) { aviso.textContent = err.message; guardar.disabled = false; }
  });
});

// «Visible para el agente»: delegado, como el de «Preguntar».
document.addEventListener('change', async (e) => {
  const caja = e.target.closest && e.target.closest('[data-agente]');
  if (!caja) return;
  const r = await fetch('/agente/marca', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat: caja.dataset.agente, visible: caja.checked }) }).catch(() => null);
  if (!r || !r.ok) caja.checked = !caja.checked;
});
