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

  const noApp = !!window.AndroidApp;
  const paginaHttps = location.protocol === 'https:';
  const hlsNativo = (el) => !!el.canPlayType('application/vnd.apple.mpegurl');

  function falhar(el, motivo) { el.dispatchEvent(new CustomEvent('falhou', { detail: motivo })); }

  /* Carrega o link no elemento <video>. Ordem de tentativas:
     1) hls.js  2) player nativo do aparelho (quando o servidor bloqueia o hls.js)
     Links http:// em página https:// (GitHub Pages) são tentados como https://.   */
  function carregar(el, url, hlsAtual) {
    if (hlsAtual) hlsAtual.destroy();
    el.removeAttribute('src');
    let novo = null;
    const original = url;
    const ehHttp = /^http:/i.test(url);
    if (ehHttp && paginaHttps && !noApp) url = url.replace(/^http:/i, 'https:');
    const motivoRede = ehHttp && paginaHttps && !noApp ? 'http' : 'rede';
    const ehHls = /\.m3u8(\?|$)/i.test(url) || /m3u8|\/hls\//i.test(url);

    const nativo = () => {
      if (novo) { novo.destroy(); novo = null; }
      el.src = url;
      el.play().catch(() => {});
      el.addEventListener('error', () => falhar(el, motivoRede), { once: true });
    };

    if (ehHls && window.Hls && Hls.isSupported()) {
      let errosRede = 0;
      novo = new Hls({ maxBufferLength: 30, enableWorker: true, manifestLoadingMaxRetry: 1, levelLoadingMaxRetry: 2 });
      novo.loadSource(url);
      novo.attachMedia(el);
      novo.on(Hls.Events.ERROR, (_, d) => {
        if (!d.fatal) return;
        if (d.type === Hls.ErrorTypes.MEDIA_ERROR) { novo.recoverMediaError(); return; }
        if (d.type === Hls.ErrorTypes.NETWORK_ERROR && ++errosRede < 2 && d.details !== 'manifestLoadError') { novo.startLoad(); return; }
        // hls.js não conseguiu (servidor bloqueia navegador/CORS, offline ou http). Tenta o player nativo.
        if (hlsNativo(el)) nativo(); else { novo.destroy(); novo = null; falhar(el, motivoRede); }
      });
    } else {
      el.src = url;
      el.addEventListener('error', () => falhar(el, el.error && el.error.code === 3 ? 'formato' : motivoRede), { once: true });
    }
    el.play().catch(() => {});
    // Se em 20s nada começou a tocar, avisa
    const timer = setTimeout(() => { if (el.readyState < 3 && el.isConnected) falhar(el, 'tempo'); }, 20000);
    el.addEventListener('playing', () => clearTimeout(timer), { once: true });
    el.addEventListener('emptied', () => clearTimeout(timer), { once: true });
    return { destroy() { clearTimeout(timer); if (novo) novo.destroy(); }, original };
  }

  const MOTIVOS = {
    http: 'Este canal usa link <b>http://</b>, que o navegador bloqueia em sites https (como o GitHub Pages).<br><small>No APK esse tipo de link vai funcionar. Para testar agora, use <code>node servidor.js</code> no computador.</small>',
    rede: noApp
      ? 'O servidor deste canal não respondeu.<br><small>O canal pode estar fora do ar, com o link errado ou bloqueado na sua região.</small>'
      : 'O servidor deste canal não respondeu ou bloqueia reprodução pelo navegador.<br><small>O canal pode estar fora do ar ou bloqueado fora do Brasil. Alguns funcionam só no APK.</small>',
    tempo: 'O canal demorou demais para responder.<br><small>Provavelmente está fora do ar. Tente outro canal.</small>',
    formato: noApp
      ? 'Este formato de vídeo não é suportado pelo aparelho.<br><small>Prefira links .m3u8 ou .mp4.</small>'
      : 'Este formato de vídeo não é suportado pelo navegador.<br><small>No APK mais formatos serão aceitos.</small>'
  };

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
  video.addEventListener('falhou', (e) => { carregando(false); mostrarMsg(MOTIVOS[e.detail] || MOTIVOS.rede); });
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
      previewEl.addEventListener('falhou', (e) => { el.innerHTML = '<span style="padding:20px;text-align:center">' + (MOTIVOS[e.detail] || MOTIVOS.rede) + '</span>'; });
    }, 600); // espera o usuário parar de navegar
  }
  function pararPreview() {
    clearTimeout(previewTimer);
    if (previewHls) { previewHls.destroy(); previewHls = null; }
    if (previewEl) { previewEl.pause(); previewEl.removeAttribute('src'); previewEl.load(); previewEl.remove(); previewEl = null; }
  }

  return { abrir, fechar, preview, pararPreview, linkValido, get aberto() { return !$('player').classList.contains('oculto'); } };
})();
