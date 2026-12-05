/* Na smart TV: o celular serve o Click nesta rede e manda o que está tocando. */
(function () {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(location.hostname)) return;
  let seq = 0;
  function aplicar(c) {
    if (!c || !c.seq || c.seq === seq || !c.url || !window.Player) return;
    seq = c.seq;
    Player.abrir({
      lista: [{ titulo: c.titulo || 'Click', sub: 'Na TV', url: c.url, embed: !!c.embed, id: 'rede-' + c.seq }],
      indice: 0,
      aoVivo: !!c.aoVivo
    });
  }
  function ler() {
    fetch('/comando', { cache: 'no-store' }).then((r) => r.json()).then(aplicar).catch(() => {});
  }
  setInterval(ler, 1000);
  ler();
})();
