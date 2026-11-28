/* Player de vídeo (HLS .m3u8 via hls.js, .mp4 nativo).
   Player.abrir({ lista: [{titulo, sub, url, id}], indice, aoVivo })                 */
window.Player = (function () {
  const $ = (id) => document.getElementById(id);
  const video = $('video');
  let hls = null, previewHls = null;
  let lista = [], indice = 0, aoVivo = false, aoFechar = null;
  let timerInfo = null, timerSalvar = null;

  function linkValido(url) {
    return url && /^(https?|rtmp|rtsp|file):/i.test(url.trim()) && !/COLE_AQUI/i.test(url);
  }

  function carregar(el, url, hlsAtual) {
    if (hlsAtual) hlsAtual.destroy();
    el.removeAttribute('src');
    let novo = null;
    const ehHls = /\.m3u8(\?|$)/i.test(url) || /m3u8|\/hls\//i.test(url);
    if (ehHls && window.Hls && Hls.isSupported()) {
      novo = new Hls({ maxBufferLength: 30, enableWorker: true });
      novo.loadSource(url);
      novo.attachMedia(el);
      novo.on(Hls.Events.ERROR, (_, d) => {
        if (!d.fatal) return;
        if (d.type === Hls.ErrorTypes.NETWORK_ERROR) novo.startLoad();
        else if (d.type === Hls.ErrorTypes.MEDIA_ERROR) novo.recoverMediaError();
        else el.dispatchEvent(new Event('falhou'));
      });
    } else {
      el.src = url;
    }
    el.play().catch(() => {});
    return novo;
  }

  function mostrarMsg(txt) { const m = $('player-msg'); m.innerHTML = txt; m.classList.toggle('oculto', !txt); }
  function carregando(sim) { $('player-carregando').classList.toggle('oculto', !sim); }

  function mostrarInfo() {
    $('player-info').classList.remove('escondido');
    clearTimeout(timerInfo);
    timerInfo = setTimeout(() => { if (!video.paused) $('player-info').classList.add('escondido'); }, 4000);
  }

  function fmt(s) {
    if (!isFinite(s)) return '';
    s = Math.floor(s);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(ss).padStart(2, '0');
  }

  function tocarAtual() {
    const item = lista[indice];
    $('pi-titulo').textContent = item.titulo;
    $('pi-sub').textContent = item.sub || '';
    $('pi-progresso').style.width = '0';
    $('pi-tempo').textContent = aoVivo ? '● AO VIVO' : '';
    mostrarMsg('');
    mostrarInfo();
    if (!linkValido(item.url)) {
      if (hls) { hls.destroy(); hls = null; }
      video.removeAttribute('src'); video.load();
      carregando(false);
      mostrarMsg('Link não configurado.<br><small>Coloque o link deste item no arquivo <b>dados/conteudo.json</b> ou em Ajustes.</small>');
      return;
    }
    carregando(true);
    hls = carregar(video, item.url.trim(), hls);
    const pos = !aoVivo && item.id ? App.progresso.get(item.id) : 0;
    if (pos > 10) video.addEventListener('loadedmetadata', () => { video.currentTime = pos; }, { once: true });
  }

  video.addEventListener('playing', () => { carregando(false); mostrarMsg(''); });
  video.addEventListener('waiting', () => carregando(true));
  const falha = () => { carregando(false); mostrarMsg('Não foi possível reproduzir este link.<br><small>Verifique se o link está correto e online.</small>'); };
  video.addEventListener('error', falha);
  video.addEventListener('falhou', falha);
  video.addEventListener('timeupdate', () => {
    if (aoVivo || !video.duration) return;
    $('pi-progresso').style.width = (video.currentTime / video.duration * 100) + '%';
    $('pi-tempo').textContent = fmt(video.currentTime) + ' / ' + fmt(video.duration);
  });

  function salvarProgresso() {
    const item = lista[indice];
    if (!aoVivo && item && item.id && video.duration) App.progresso.set(item.id, video.currentTime, video.duration);
  }

  function abrir(opts) {
    pararPreview();
    lista = opts.lista; indice = opts.indice || 0; aoVivo = !!opts.aoVivo; aoFechar = opts.aoFechar || null;
    $('player').classList.remove('oculto');
    tocarAtual();
    clearInterval(timerSalvar);
    timerSalvar = setInterval(salvarProgresso, 5000);
    Nav.interceptar(teclas);
  }

  function fechar() {
    salvarProgresso();
    clearInterval(timerSalvar);
    if (hls) { hls.destroy(); hls = null; }
    video.pause(); video.removeAttribute('src'); video.load();
    $('player').classList.add('oculto');
    Nav.interceptar(null);
    if (aoFechar) aoFechar(lista[indice], indice);
  }

  function trocar(delta) {
    if (lista.length < 2) return;
    salvarProgresso();
    indice = (indice + delta + lista.length) % lista.length;
    tocarAtual();
  }

  function teclas(e, ehVoltar) {
    if (ehVoltar) { fechar(); return true; }
    mostrarInfo();
    switch (e.key) {
      case 'Enter': case ' ': case 'MediaPlayPause':
        if (video.paused) video.play(); else video.pause();
        return true;
      case 'ArrowUp': case 'ChannelUp': trocar(-1); return true;
      case 'ArrowDown': case 'ChannelDown': trocar(1); return true;
      case 'ArrowLeft': case 'MediaRewind': if (!aoVivo) video.currentTime = Math.max(0, video.currentTime - 10); return true;
      case 'ArrowRight': case 'MediaFastForward': if (!aoVivo) video.currentTime += 10; return true;
    }
    if (e.keyCode === 23 || e.keyCode === 13) { if (video.paused) video.play(); else video.pause(); return true; }
    return true;
  }

  // Clique na tela do player (PC/mouse): mostra info / pausa
  $('player').addEventListener('click', () => { mostrarInfo(); if (video.paused) video.play(); else video.pause(); });

  // ---------- Pré-visualização (tela Ao Vivo) ----------
  let previewEl = null, previewTimer = null;
  function preview(el, url) {
    clearTimeout(previewTimer);
    pararPreview();
    if (!linkValido(url)) { el.innerHTML = '<span>Link não configurado</span>'; return; }
    el.innerHTML = '<span>Carregando…</span>';
    previewTimer = setTimeout(() => {
      el.innerHTML = '';
      previewEl = document.createElement('video');
      previewEl.muted = false; previewEl.playsInline = true;
      el.appendChild(previewEl);
      previewHls = carregar(previewEl, url.trim(), null);
      previewEl.addEventListener('error', () => { el.innerHTML = '<span>Não foi possível carregar</span>'; });
    }, 600); // espera o usuário parar de navegar
  }
  function pararPreview() {
    clearTimeout(previewTimer);
    if (previewHls) { previewHls.destroy(); previewHls = null; }
    if (previewEl) { previewEl.pause(); previewEl.removeAttribute('src'); previewEl.load(); previewEl.remove(); previewEl = null; }
  }

  return { abrir, fechar, preview, pararPreview, linkValido, get aberto() { return !$('player').classList.contains('oculto'); } };
})();
