(() => {
  const botones = Array.from(document.querySelectorAll('.icono[data-abre]'));
  const paneles = botones.map((b) => document.getElementById(b.dataset.abre));
  function alternar(boton, abrir) {
    botones.forEach((b, i) => {
      const abierto = b === boton && abrir;
      b.setAttribute('aria-expanded', String(abierto));
      paneles[i].hidden = !abierto;
    });
    if (abrir) { const campo = document.getElementById(boton.dataset.abre).querySelector('input'); if (campo) campo.focus(); }
  }
  botones.forEach((b) => b.addEventListener('click', () => alternar(b, b.getAttribute('aria-expanded') !== 'true')));
  addEventListener('keydown', (e) => { if (e.key === 'Escape') botones.forEach((b) => b.setAttribute('aria-expanded', 'false') || (document.getElementById(b.dataset.abre).hidden = true)); });
})();
