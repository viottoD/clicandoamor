/* Player de vídeo (HLS .m3u8 via hls.js, .mp4 nativo).
   Player.abrir({ lista: [{titulo, sub, url, id}], indice, aoVivo })                 */
window.Player = (function () {
  const $ = (id) => document.getElementById(id);
  const video = $('video');
  let hls = null, previewHls = null;
  let lista = [], indice = 0, aoVivo = false, aoFechar = null;
  let timerInfo = null, timerSalvar = null;
  let modoYt = false; // tocando um link do YouTube (ver js/youtube.js)
  let modoEmbed = false; // página de embed (iframe), não um arquivo de vídeo
  let modoNativo = false; // vídeo no chip da box, fora do Chrome

  function linkValido(url) {
    return url && /^(https?|rtmp|rtsp|file):/i.test(url.trim()) && !/COLE_AQUI/i.test(url);
  }
  function itemEhEmbed(item) {
    if (!item) return false;
    if (item.embed) return true;
    const u = (item.url || '').trim();
    if (!linkValido(u) || (window.YouTube && YouTube.ehLink(u))) return false;
    if (/\.(m3u8?|mp4|webm|mkv|mov|ts|mpd)(\?|$)/i.test(u)) return false;
    return /embed/i.test(u);
  }

  const noApp = !!window.AndroidApp;
  const paginaHttps = location.protocol === 'https:';
  const hlsNativo = (el) => !!el.canPlayType('application/vnd.apple.mpegurl');
  const naTv = !!(window.AndroidApp && window.AndroidApp.ehTv && window.AndroidApp.ehTv());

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
    let acabou = false;
    let timer = 0;
    const falharUma = (motivo) => {
      if (acabou) return;
      acabou = true;
      clearTimeout(timer);
      falhar(el, motivo);
    };
    const tocar = () => { if (!acabou) el.play().catch(() => {}); };

    const nativo = () => {
      if (novo) { novo.destroy(); novo = null; }
      el.src = url;
      tocar();
      el.addEventListener('error', () => falharUma(motivoRede), { once: true });
    };

    if (ehHls && window.Hls && Hls.isSupported()) {
      let errosRede = 0, errosMidia = 0;
      const opcoes = {
        maxBufferLength: naTv ? 8 : 30,
        maxMaxBufferLength: naTv ? 12 : 60,
        enableWorker: !naTv,
        manifestLoadingMaxRetry: 4,
        levelLoadingMaxRetry: 4,
        fragLoadingMaxRetry: 4,
        manifestLoadingRetryDelay: 800,
        fragLoadingRetryDelay: 800
      };
      // Ao vivo: fica atrás da ponta e nunca corre nem pula para alcançá-la. Esse pulo é o que trava.
      if (aoVivo) {
        opcoes.lowLatencyMode = false;
        opcoes.liveDurationInfinity = true;
        opcoes.maxLiveSyncPlaybackRate = 1;
        opcoes.liveSyncDurationCount = naTv ? 6 : 4;
        opcoes.liveMaxLatencyDurationCount = Infinity;
        opcoes.capLevelOnFPSDrop = true;
      }
      novo = new Hls(opcoes);
      novo.loadSource(url);
      novo.attachMedia(el);
      // play() antes do manifesto falha e o canal fica parado. Espera a lista carregar.
      novo.on(Hls.Events.MANIFEST_PARSED, () => {
        // Na box, se o canal tiver várias qualidades, não passa de 720p: 1080p cai para ~20fps.
        if (naTv && novo && novo.levels && novo.levels.length > 1) {
          let teto = -1;
          novo.levels.forEach((lvl, i) => {
            const h = lvl.height || 0;
            const br = lvl.bitrate || 0;
            if ((h > 0 && h <= 720) || (!h && br > 0 && br <= 2800000)) teto = i;
          });
          if (teto >= 0 && teto < novo.levels.length - 1) novo.autoLevelCapping = teto;
        }
        tocar();
      });
      novo.on(Hls.Events.ERROR, (_, d) => {
        if (!d.fatal || acabou || !novo) return;
        if (d.type === Hls.ErrorTypes.MEDIA_ERROR && ++errosMidia <= 1) { novo.recoverMediaError(); return; }
        if (d.type === Hls.ErrorTypes.NETWORK_ERROR && ++errosRede <= 4 && d.details !== 'manifestLoadError') {
          const t = el.currentTime;
          // Continua de onde parou. startLoad() sem posição joga o canal de volta na ponta e trava.
          if (aoVivo && isFinite(t) && t > 1) novo.startLoad(t);
          else novo.startLoad();
          return;
        }
        // hls.js não conseguiu (servidor bloqueia navegador/CORS, offline ou http). Tenta o player nativo.
        if (hlsNativo(el)) nativo(); else { novo.destroy(); novo = null; falharUma(motivoRede); }
      });
    } else {
      el.src = url;
      el.addEventListener('error', () => falharUma(el.error && el.error.code === 3 ? 'formato' : motivoRede), { once: true });
      tocar();
    }
    // Se em 20s nada começou a tocar, avisa. Uma vez só: erro + tempo não podem pular dois links reserva.
    timer = setTimeout(() => { if (el.readyState < 3 && el.isConnected) falharUma('tempo'); }, 20000);
    el.addEventListener('playing', () => clearTimeout(timer), { once: true });
    el.addEventListener('emptied', () => clearTimeout(timer), { once: true });
    if (novo) novo.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => { if (el === video) atualizarMenuIdioma(); });
    return {
      destroy() { acabou = true; clearTimeout(timer); if (novo) novo.destroy(); },
      original,
      faixas() { return faixasDe(novo, el); },
      escolher(nome) { return escolherFaixa(novo, el, nome); }
    };
  }

  const TRADUZ = { en: 'Inglês', eng: 'Inglês', english: 'Inglês', pt: 'Português', por: 'Português', portuguese: 'Português', 'pt-br': 'Português', es: 'Espanhol', spa: 'Espanhol', spanish: 'Espanhol', fr: 'Francês', fre: 'Francês', french: 'Francês', de: 'Alemão', ger: 'Alemão', german: 'Alemão', it: 'Italiano', ita: 'Italiano', italian: 'Italiano', ja: 'Japonês', jpn: 'Japonês', ko: 'Coreano', kor: 'Coreano', zh: 'Chinês', chi: 'Chinês', ru: 'Russo', rus: 'Russo' };
  function nomeFaixa(bruto, i) {
    const t = String(bruto || '').trim();
    return TRADUZ[t.toLowerCase()] || t || ('Faixa ' + (i + 1));
  }
  function faixasDe(hlsObj, el) {
    const out = [];
    if (hlsObj && hlsObj.audioTracks && hlsObj.audioTracks.length) {
      hlsObj.audioTracks.forEach((t, i) => out.push({ nome: nomeFaixa(t.name || t.lang, i), ativo: hlsObj.audioTrack === i }));
      return out;
    }
    const faixas = el && el.audioTracks;
    if (faixas && faixas.length) {
      for (let i = 0; i < faixas.length; i++) {
        const t = faixas[i];
        out.push({ nome: nomeFaixa(t.label || t.language, i), ativo: !!t.enabled });
      }
    }
    return out;
  }
  function escolherFaixa(hlsObj, el, nome) {
    const pedido = String(nome || '').toLowerCase();
    const bate = (bruto) => {
      const a = String(bruto || '').toLowerCase();
      if (!a) return false;
      if (a === pedido || a.includes(pedido) || pedido.includes(a)) return true;
      return Object.keys(TRADUZ).some((k) => TRADUZ[k].toLowerCase() === pedido && (a === k || a.includes(k)));
    };
    if (hlsObj && hlsObj.audioTracks) {
      const i = hlsObj.audioTracks.findIndex((t) => bate(t.name) || bate(t.lang) || bate(nomeFaixa(t.name || t.lang, 0)));
      if (i >= 0) { hlsObj.audioTrack = i; return true; }
    }
    const faixas = el && el.audioTracks;
    if (faixas && faixas.length) {
      let achei = -1;
      for (let i = 0; i < faixas.length; i++) {
        const t = faixas[i];
        if (bate(t.label) || bate(t.language) || bate(nomeFaixa(t.label || t.language, i))) achei = i;
      }
      if (achei >= 0) {
        for (let i = 0; i < faixas.length; i++) faixas[i].enabled = i === achei;
        return true;
      }
    }
    return false;
  }
  function opcoesIdioma() {
    const it = lista[indice] || {};
    const vistos = new Set();
    const opcoes = [];
    const somar = (nome, ativo) => {
      const n = String(nome || '').trim();
      if (!n || vistos.has(n.toLowerCase())) return;
      vistos.add(n.toLowerCase());
      opcoes.push({ nome: n, ativo: !!ativo });
    };
    if (hls && hls.faixas) hls.faixas().forEach((f) => somar(f.nome, f.ativo));
    if (window.AndroidApp && AndroidApp.faixasAudio) {
      try { JSON.parse(AndroidApp.faixasAudio() || '[]').forEach((f) => somar(nomeFaixa(f.nome, f.i), f.ativo)); } catch (e) {}
    }
    String(it.idioma || '').split(',').forEach((n) => somar(n, false));
    if (opcoes.length && !opcoes.some((o) => o.ativo)) opcoes[0].ativo = true;
    return opcoes;
  }
  function desenharIdiomas(box, opcoes) {
    if (!box) return;
    const html = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&', '<': '<', '>': '>', '"': '"', "'": '&#39;' }[c]));
    box.innerHTML = opcoes.map((o) => `<button type="button" class="chip focusable${o.ativo ? ' ativo' : ''}" data-idioma="${html(o.nome)}">${html(o.nome)}</button>`).join('');
  }
  function atualizarMenuIdioma() {
    const opcoes = opcoesIdioma();
    desenharIdiomas($('pi-idiomas'), opcoes);
    desenharIdiomas($('menu-idioma'), opcoes);
    const btn = $('pt-idioma');
    if (btn) btn.querySelector('span').textContent = (opcoes.find((o) => o.ativo) || {}).nome || 'Idioma';
  }
  function escolherIdioma(nome) {
    let ok = hls && hls.escolher && hls.escolher(nome);
    if (!ok && window.AndroidApp && AndroidApp.escolherFaixa) {
      try { AndroidApp.escolherFaixa(nome); ok = true; } catch (e) { ok = false; }
    }
    if (!ok) App.toast('Este vídeo não tem a faixa ' + nome + '.');
    else App.toast('Idioma: ' + nome);
    atualizarMenuIdioma();
    $('menu-idioma').classList.add('oculto');
  }
  function abrirMenuIdioma() {
    atualizarMenuIdioma();
    const menu = $('menu-idioma');
    const aberto = !menu.classList.contains('oculto');
    menu.classList.toggle('oculto', aberto);
    if (!aberto && !opcoesIdioma().length) App.toast('Este vídeo tem uma faixa de áudio só.');
  }

  const MOTIVOS = {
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

  function mostrarInfo() { mostrarToque(); }

  function fmt(s) {
    if (!isFinite(s)) return '';
    s = Math.floor(s);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(ss).padStart(2, '0');
  }

  // ---------- Links reserva: se o canal cair, troca sozinho para o próximo link ----------
  function voltarAoPrimeiroLink(item) {
    if (item && item.original) { item.url = item.original.url; item.embed = item.original.embed; item.tentativa = 0; }
  }
  function proximoLink() {
    const item = lista[indice];
    if (!item || !item.alternativas || !item.alternativas.length) return false;
    item.tentativa = item.tentativa || 0;
    if (item.tentativa >= item.alternativas.length) return false;
    if (!item.original) item.original = { url: item.url, embed: item.embed };
    const alt = item.alternativas[item.tentativa++];
    item.url = alt.url; item.embed = alt.embed;
    App.toast('Link fora do ar. Trocando para outro servidor (' + (item.tentativa + 1) + '/' + (item.alternativas.length + 1) + ')…');
    tocarAtual();
    return true;
  }
  // Chamado pelo APK quando a página do player embed não começou a tocar a tempo
  function embedSemVideo() { if (modoEmbed) proximoLink(); }

  function tocarAtual() {
    const item = lista[indice];
    $('pi-titulo').textContent = item.titulo;
    $('pt-titulo').textContent = item.titulo;
    $('pt-sub').textContent = item.sub || '';
    ajustarToque();
    $('pi-sub').textContent = item.sub || '';
    $('pi-progresso').style.width = '0';
    $('pi-tempo').textContent = aoVivo ? '● AO VIVO' : '';
    if (aoVivo) mostrarGuia();
    mostrarMsg('');
    mostrarInfo();
    sairDoYoutube();
    sairDoEmbed();
    sairDoChip();
    if (!linkValido(item.url)) {
      if (hls) { hls.destroy(); hls = null; }
      video.removeAttribute('src'); video.load();
      carregando(false);
      mostrarMsg('Link não configurado.<br><small>Coloque o link deste item no arquivo <b>dados/conteudo.json</b> ou em Ajustes.</small>');
      return;
    }
    if (YouTube.ehLink(item.url)) { tocarYoutube(item); return; }
    if (podeChip(item.url)) { tocarNoChip(item); return; }
    if (itemEhEmbed(item)) { tocarEmbed(item); return; }
    carregando(true);
    hls = carregar(video, item.url.trim(), hls);
    const pos = !aoVivo && item.id ? App.progresso.get(item.id) : 0;
    if (pos > 10) video.addEventListener('loadedmetadata', () => { video.currentTime = pos; }, { once: true });
  }

  // ---------- YouTube (configuração em js/youtube.js) ----------
  const ERROS_YT = {
    2: 'O link do YouTube está incompleto ou errado.',
    5: 'Este vídeo do YouTube não toca neste aparelho.',
    100: 'Vídeo não encontrado no YouTube (pode ter sido removido ou ser privado).',
    101: 'O dono deste vídeo não permite que ele toque fora do YouTube.',
    150: 'O dono deste vídeo não permite que ele toque fora do YouTube.',
    153: 'O YouTube recusou tocar dentro do app.<br><small>Em <b>js/youtube.js</b> deixe <b>noApk: \'app\'</b> para abrir no app do YouTube.</small>'
  };
  function sairDoYoutube() {
    if (!modoYt) return;
    YouTube.desmontar();
    modoYt = false;
    $('player').classList.remove('modo-yt');
    $('player-yt').classList.add('oculto');
    video.classList.remove('oculto');
  }
  // APK: o embed abre numa tela de navegador dentro do app (toca como no Chrome, sem sair do ClicTV)
  const embedNativo = () => !!(window.AndroidApp && window.AndroidApp.abrirEmbed);
  function podeChip(url) {
    return !!(window.AndroidApp && AndroidApp.ehTv && AndroidApp.ehTv() && AndroidApp.abrirVideoNativo
      && /\.(m3u8?|mp4|webm|mkv|mpd)(\?|$)/i.test(url || ''));
  }
  function sairDoChip() {
    if (!modoNativo) return;
    modoNativo = false;
    if (window.AndroidApp && AndroidApp.fecharVideoNativo) AndroidApp.fecharVideoNativo();
  }
  function tocarNoChip(item) {
    if (hls) { hls.destroy(); hls = null; }
    video.pause(); video.removeAttribute('src'); video.load();
    modoNativo = true;
    carregando(false);
    window.AndroidApp.abrirVideoNativo(item.url.trim(), !!aoVivo);
  }
  // O chip da box não conseguiu. O canal abre no player da página, em vez de ficar preto.
  function chipFalhou() {
    if ($('player').classList.contains('oculto') || !modoNativo) return;
    const item = lista[indice];
    modoNativo = false;
    if (!item || !linkValido(item.url)) return;
    carregando(true);
    hls = carregar(video, item.url.trim(), hls);
  }
  function sairDoEmbed() {
    if (!modoEmbed) return;
    modoEmbed = false;
    if (embedNativo()) window.AndroidApp.fecharEmbed();
    $('player').classList.remove('modo-embed');
    const box = $('player-embed');
    box.classList.add('oculto');
    box.innerHTML = '';
    video.classList.remove('oculto');
  }
  function tocarEmbed(item) {
    if (hls) { hls.destroy(); hls = null; }
    video.pause(); video.removeAttribute('src'); video.load();
    if (window.AndroidApp && AndroidApp.abrirChrome && AndroidApp.abrirChrome(item.url.trim())) {
      App.toast('Abrindo no Chrome…');
      setTimeout(fechar, 0);
      return;
    }
    modoEmbed = true;
    $('player').classList.add('modo-embed');
    video.classList.add('oculto');
    const box = $('player-embed');
    box.classList.remove('oculto');
    box.innerHTML = '';
    mostrarMsg('');
    if (embedNativo()) { carregando(false); window.AndroidApp.abrirEmbed(item.url.trim(), !!aoVivo); return; }
    carregando(true);
    const frame = document.createElement('iframe');
    frame.setAttribute('allow', 'autoplay; fullscreen; encrypted-media; picture-in-picture');
    frame.setAttribute('allowfullscreen', 'true');
    frame.referrerPolicy = 'origin';
    frame.src = item.url.trim();
    frame.addEventListener('load', () => { carregando(false); focarEmbed(); });
    box.appendChild(frame);
    mostrarMsg('');
  }
  // Passa o controle remoto/teclado para o player embutido (OK, setas, play/pausa vão direto para ele)
  function focarEmbed() {
    const f = $('player-embed').querySelector('iframe');
    if (!f) return;
    try { f.focus(); if (f.contentWindow) f.contentWindow.focus(); } catch (e) { /* outro domínio: o foco no iframe já basta */ }
  }
  function tocarYoutube(item) {
    if (hls) { hls.destroy(); hls = null; }
    video.pause(); video.removeAttribute('src'); video.load();
    carregando(false);
    const url = item.url.trim();
    if (YouTube.abrirNoApp() && embedNativo()) { tocarEmbed(item); return; } // abre o YouTube no navegador do player, sem sair do app
    if (YouTube.abrirNoApp()) {
      // APK: abre no app oficial do YouTube; ao voltar, o usuário cai na lista do ClicTV
      if (window.AndroidApp.abrirYoutube(url)) { App.toast('Abrindo no YouTube…'); setTimeout(fechar, 0); }
      else mostrarMsg('Não encontrei o app do YouTube neste aparelho.<br><small>Instale o YouTube, ou mude <b>noApk</b> para <b>\'embutido\'</b> em <b>js/youtube.js</b>.</small>');
      return;
    }
    if (YouTube.analisar(url).handle) {
      mostrarMsg('Link de canal com @nome não toca dentro do app.<br><small>Use o link de um vídeo ou da transmissão (youtube.com/watch?v=… ou youtube.com/live/…) ou o endereço youtube.com/channel/UC…/live.</small>');
      return;
    }
    modoYt = true;
    $('player').classList.add('modo-yt');
    video.classList.add('oculto');
    $('player-yt').classList.remove('oculto');
    const pos = !aoVivo && item.id ? App.progresso.get(item.id) : 0;
    YouTube.montar($('player-yt'), url, pos > 10 ? pos : 0, (s) => {
      if (s.erro !== undefined) { mostrarMsg(ERROS_YT[s.erro] || 'O YouTube não conseguiu tocar este vídeo (erro ' + s.erro + ').'); return; }
      if (s.estadoPlayer === 1) mostrarMsg('');
      if (!aoVivo && s.duracao) {
        $('pi-tempo').textContent = fmt(s.tempo) + ' / ' + fmt(s.duracao);
      }
    });
  }

  video.addEventListener('playing', () => { carregando(false); mostrarMsg(''); });
  video.addEventListener('waiting', () => carregando(true));
  video.addEventListener('falhou', (e) => {
    carregando(false);
    if (proximoLink()) return; // canal caiu: tenta o link reserva
    const it = lista[indice];
    // APK: se o vídeo não tocou direto, tenta sozinho pelo navegador dentro do player
    if (embedNativo() && it && linkValido(it.url) && !modoEmbed && !$('player').classList.contains('oculto')) {
      App.toast('Tentando pelo navegador do player…');
      tocarEmbed(it);
      return;
    }
    mostrarMsg(MOTIVOS[e.detail] || MOTIVOS.rede);
  });
  video.addEventListener('timeupdate', () => {
    if (aoVivo || !video.duration) return;
    $('pi-progresso').style.width = (video.currentTime / video.duration * 100) + '%';
    $('pi-tempo').textContent = fmt(video.currentTime) + ' / ' + fmt(video.duration);
  });

  function salvarProgresso() {
    const item = lista[indice];
    if (aoVivo || !item || !item.id) return;
    if (modoYt) { const e = YouTube.controle.estado; if (e.duracao) App.progresso.set(item.id, e.tempo, e.duracao); return; }
    if (video.duration) App.progresso.set(item.id, video.currentTime, video.duration);
  }

  function abrir(opts) {
    pararPreview();
    lista = opts.lista; indice = opts.indice || 0;
    lista.forEach(voltarAoPrimeiroLink); aoVivo = !!opts.aoVivo; aoFechar = opts.aoFechar || null;
    $('player').classList.remove('oculto');
    $('player').classList.toggle('aovivo', !!aoVivo);
    destravar(); $('player').classList.remove('mouse'); $('player-toque').classList.remove('visivel');
    if (window.AndroidApp && window.AndroidApp.ehTv && window.AndroidApp.ehTv()) $('player').classList.add('tv');
    if (window.AndroidApp && window.AndroidApp.paisagem) window.AndroidApp.paisagem(true); // celular: deita a tela
    tocarAtual();
    atualizarMenuIdioma();
    $('menu-idioma').classList.add('oculto');
    mostrarToque();
    manterTelaAcesa(true);
    clearInterval(timerSalvar);
    timerSalvar = setInterval(salvarProgresso, 5000);
    Nav.interceptar(teclas);
  }

  function fechar() {
    salvarProgresso();
    clearInterval(timerSalvar);
    if (hls) { hls.destroy(); hls = null; }
    sairDoYoutube();
    sairDoEmbed();
    sairDoChip();
    video.pause(); video.removeAttribute('src'); video.load();
    $('player').classList.add('oculto');
    $('player').classList.remove('aovivo');
    $('player').classList.remove('tv');
    $('menu-idioma').classList.add('oculto');
    $('player-toque').classList.remove('visivel');
    destravar();
    manterTelaAcesa(false);
    if (window.AndroidApp && window.AndroidApp.paisagem) window.AndroidApp.paisagem(false); // celular: volta a girar
    Nav.interceptar(null);
    if (aoFechar) aoFechar(lista[indice], indice);
  }

  function trocar(delta) {
    if (lista.length < 2) return;
    salvarProgresso();
    indice = (indice + delta + lista.length) % lista.length;
    voltarAoPrimeiroLink(lista[indice]);
    tocarAtual();
  }

  function teclas(e, ehVoltar) {
    if (bloqueado) { mostrarTrava(); return true; } // tela bloqueada: ignora teclas e o Voltar
    if (ehVoltar) { fechar(); return true; }
    mostrarToque();
    if (modoNativo) {
      switch (e.key) {
        case 'Enter': case ' ': case 'MediaPlayPause':
          if (window.AndroidApp && AndroidApp.abrirVideoNativo) { /* play/pause fica no aparelho */ }
          return true;
        case 'ArrowUp': case 'ChannelUp': trocar(-1); return true;
        case 'ArrowDown': case 'ChannelDown': trocar(1); return true;
        case 'ArrowLeft': case 'MediaRewind': return true;
        case 'ArrowRight': case 'MediaFastForward': return true;
      }
      if (e.keyCode === 23 || e.keyCode === 13) return true;
      return true;
    }
    if (modoEmbed) {
      // Só troca de canal; o resto (OK, setas, espaço) segue para o player embutido
      switch (e.key) {
        case 'ChannelUp': trocar(-1); return true;
        case 'ChannelDown': trocar(1); return true;
      }
      focarEmbed();
      return 'passar';
    }
    if (modoYt) {
      const yt = YouTube.controle;
      switch (e.key) {
        case 'Enter': case ' ': case 'MediaPlayPause': yt.alternar(); return true;
        case 'ArrowUp': case 'ChannelUp': trocar(-1); return true;
        case 'ArrowDown': case 'ChannelDown': trocar(1); return true;
        case 'ArrowLeft': case 'MediaRewind': if (!aoVivo) yt.pular(-10); return true;
        case 'ArrowRight': case 'MediaFastForward': if (!aoVivo) yt.pular(10); return true;
      }
      if (e.keyCode === 23 || e.keyCode === 13) yt.alternar();
      return true;
    }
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

  // ---------- Guia de programação no player (canal ao vivo) ----------
  function mostrarGuia() {
    const item = lista[indice];
    const g = item && window.EPG && EPG.agora(item.id);
    if (!g) return;
    const partes = [];
    if (g.atual) partes.push('Agora: ' + g.atual.titulo + ' (' + EPG.hora(g.atual.ini) + '–' + EPG.hora(g.atual.fim) + ')');
    if (g.proximo) partes.push('A seguir: ' + EPG.hora(g.proximo.ini) + ' ' + g.proximo.titulo);
    const texto = partes.join(' · ');
    $('pi-sub').textContent = texto || item.sub || '';
    $('pt-sub').textContent = g.atual ? 'Agora: ' + g.atual.titulo : (item.sub || '');
    $('pi-progresso').style.width = g.atual ? Math.round(g.progresso * 100) + '%' : '0';
    $('pi-tempo').textContent = '● AO VIVO' + (g.atual && g.atual.desc ? ' · ' + g.atual.desc : '');
  }
  setInterval(() => { if (aoVivo && !$('player').classList.contains('oculto')) mostrarGuia(); }, 30000);

  // ---------- Controles de toque (celular/tablet) ----------
  const ehToque = () => document.body.classList.contains('toque');
  let timerToque = null;
  function mostrarToque() {
    $('player-toque').classList.add('visivel');
    if (!$('player').classList.contains('tv') && !$('player').classList.contains('aovivo')) $('player-info').classList.remove('escondido');
    clearTimeout(timerToque);
    clearTimeout(timerInfo);
    timerToque = setTimeout(() => {
      $('player-toque').classList.remove('visivel');
      $('player-info').classList.add('escondido');
      const menu = $('menu-idioma');
      if (menu) menu.classList.add('oculto');
    }, 5000);
  }
  function ajustarToque() {
    const varios = lista.length > 1;
    $('pt-ant').classList.toggle('oculto', !varios);
    $('pt-prox').classList.toggle('oculto', !varios);
    $('pt-menos').classList.toggle('oculto', aoVivo);
    $('pt-mais').classList.toggle('oculto', aoVivo);
    ['pt-atual', 'pt-barra', 'pt-total'].forEach((id) => $(id).classList.toggle('oculto', aoVivo));
    $('pt-aovivo').classList.toggle('oculto', !aoVivo);
    $('pt-externo').classList.toggle('oculto', !(window.AndroidApp && window.AndroidApp.abrirExterno));
    $('pt-navegador').classList.toggle('oculto', !!window.AndroidApp && !window.AndroidApp.abrirEmbed); // APK antigo não tem
    $('pt-barra').value = 0; $('pt-atual').textContent = '0:00'; $('pt-total').textContent = '';
  }
  function iconePlay() {
    $('pt-ico-pausa').classList.toggle('oculto', video.paused);
    $('pt-ico-play').classList.toggle('oculto', !video.paused);
  }
  video.addEventListener('play', iconePlay);
  let toqueNaTela = 0;
  video.addEventListener('pause', () => {
    iconePlay();
    if (ehToque()) mostrarToque();
    if (Date.now() - toqueNaTela < 700 && !video.ended) video.play().catch(() => {});
  });
  video.addEventListener('timeupdate', () => {
    if (aoVivo || !video.duration || arrastando) return;
    $('pt-barra').value = Math.round(video.currentTime / video.duration * 1000);
    $('pt-atual').textContent = fmt(video.currentTime);
    $('pt-total').textContent = fmt(video.duration);
  });
  let arrastando = false;
  $('pt-barra').addEventListener('input', () => {
    arrastando = true; mostrarToque();
    if (video.duration) $('pt-atual').textContent = fmt($('pt-barra').value / 1000 * video.duration);
  });
  $('pt-barra').addEventListener('change', () => {
    if (video.duration) video.currentTime = $('pt-barra').value / 1000 * video.duration;
    arrastando = false;
  });

  function espelhar() {
    const it = lista[indice] || {};
    const url = (it.url || '').trim();
    const embed = !!(it.embed || itemEhEmbed(it));
    if (window.AndroidApp && window.AndroidApp.transmitir) {
      const r = window.AndroidApp.transmitir(linkValido(url) ? url : '', it.titulo || '', !!aoVivo, embed);
      if (r === 'ok') { App.toast('Escolha a TV da mesma rede.'); return; }
      return;
    }
    if (linkValido(url) && !embed && video.remote && video.remote.prompt) {
      video.remote.prompt().catch(() => mostrarMsg('Não achei uma TV nesta rede.'));
      return;
    }
    mostrarMsg('No celular, o botão Transmitir acha as smart TVs da mesma rede.<br><small>Dá para abrir o app na TV ou mandar só o vídeo.</small>');
  }

  // Abre o link atual num navegador. No APK é o navegador DENTRO do player (não sai do app);
  // no PC/navegador abre em uma aba nova.
  function abrirNoNavegador() {
    const it = lista[indice];
    if (!it || !linkValido(it.url)) { App.toast('Este item não tem link'); return; }
    const url = it.url.trim();
    if (embedNativo()) { sairDoYoutube(); tocarEmbed(it); return; }
    const janela = window.open(url, '_blank', 'noopener');
    if (janela === null && !window.AndroidApp) location.href = url; // bloqueador de pop-up: abre na mesma aba
    else { video.pause(); }
  }

  const acoesToque = {
    'pt-voltar': () => fechar(),
    'pt-espelhar': espelhar,
    'pt-idioma': abrirMenuIdioma,
    'pt-externo': () => {
      const it = lista[indice]; if (!it) return;
      const ok = YouTube.ehLink(it.url) && window.AndroidApp.abrirYoutube ? window.AndroidApp.abrirYoutube(it.url) : window.AndroidApp.abrirExterno(it.url);
      if (!ok) App.toast('Nenhum app de vídeo encontrado');
    },
    'pt-navegador': abrirNoNavegador,
    'pt-play': () => { if (video.paused) video.play(); else video.pause(); },
    'pt-menos': () => { video.currentTime = Math.max(0, video.currentTime - 10); },
    'pt-mais': () => { video.currentTime += 10; },
    'pt-ant': () => trocar(-1),
    'pt-prox': () => trocar(1)
  };
  // ---------- Cadeado (bloqueia toques sem querer) ----------
  let bloqueado = false, timerTrava = null;
  function mostrarTrava() {
    $('player-trava').classList.add('visivel');
    clearTimeout(timerTrava);
    timerTrava = setTimeout(() => $('player-trava').classList.remove('visivel'), 2500);
  }
  function destravar() {
    bloqueado = false;
    soltarCadeado();
    clearTimeout(timerTrava);
    $('player').classList.remove('bloqueado');
    $('player-trava').classList.add('oculto');
    $('player-trava').classList.remove('visivel');
  }
  function bloquear(sim) {
    $('player-toque').classList.remove('visivel');
    if (!sim) { destravar(); mostrarToque(); return; }
    bloqueado = true;
    $('player').classList.add('bloqueado');
    $('player-trava').classList.remove('oculto');
    mostrarTrava();
  }
  acoesToque['pt-bloquear'] = () => bloquear(true);

  // Desbloquear exige SEGURAR o cadeado ~1s, e ele só responde depois de aparecer
  // (um toque qualquer na tela só mostra o cadeado). Assim um toque sem querer não destrava.
  let timerSegurar = null;
  const btnDesbloquear = $('pt-desbloquear');
  function soltarCadeado() { clearTimeout(timerSegurar); btnDesbloquear.classList.remove('segurando'); }
  btnDesbloquear.addEventListener('pointerdown', (e) => {
    const jaAparecia = $('player-trava').classList.contains('visivel');
    mostrarTrava();
    if (!jaAparecia) return;
    e.preventDefault();
    btnDesbloquear.classList.add('segurando');
    clearTimeout(timerSegurar);
    timerSegurar = setTimeout(() => bloquear(false), 900);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => btnDesbloquear.addEventListener(ev, soltarCadeado));
  btnDesbloquear.addEventListener('contextmenu', (e) => e.preventDefault());
  $('player-trava').addEventListener('pointerdown', (e) => { if (!e.target.closest('#pt-desbloquear')) mostrarTrava(); });

  // Mantém a tela acesa enquanto o player está aberto (no APK o app já faz isso sozinho)
  let wakeLock = null, querAcesa = false;
  async function manterTelaAcesa(sim) {
    querAcesa = sim;
    try {
      if (sim && !wakeLock && navigator.wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      } else if (!sim && wakeLock) { const w = wakeLock; wakeLock = null; await w.release(); }
    } catch (_) { wakeLock = null; }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && querAcesa) manterTelaAcesa(true);
  });

  $('player').addEventListener('pointerup', (e) => {
    if (e.target.closest('.pt-btn, #pt-barra, #pt-desbloquear, #menu-idioma, #pi-idiomas')) return;
    toqueNaTela = Date.now();
  }, true);
  $('player').addEventListener('click', (e) => {
    if (bloqueado) {
      // tela bloqueada: só o cadeado responde
      mostrarTrava(); // desbloqueio é segurando o cadeado (ver acima)
      return;
    }
    const idioma = e.target.closest('[data-idioma]');
    if (idioma) { e.stopPropagation(); escolherIdioma(idioma.getAttribute('data-idioma')); return; }
    const b = e.target.closest('.pt-btn');
    if (b && acoesToque[b.id]) { e.stopPropagation(); acoesToque[b.id](); if (!bloqueado) mostrarToque(); return; }
    if (e.target.closest('#pt-barra')) { mostrarToque(); return; }
    if (!ehToque()) $('player').classList.add('mouse');
    mostrarToque();
  });

  // ---------- Pré-visualização (tela Ao Vivo) ----------
  let previewEl = null, previewTimer = null;
  function preview(el, url) {
    clearTimeout(previewTimer);
    pararPreview();
    if (!linkValido(url)) { el.innerHTML = '<span>Link não configurado</span>'; return; }
    if (YouTube.ehLink(url)) {
      const img = YouTube.capa(url);
      el.innerHTML = (img ? '<img src="' + img + '" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.55">' : '')
        + '<span style="position:relative">YouTube · aperte OK para assistir</span>';
      return;
    }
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

  return { espelhar, abrirNoNavegador, embedSemVideo, trocarCanal: trocar, abrir, fechar, chipFalhou, preview, pararPreview, linkValido, idiomas: opcoesIdioma, escolherIdioma, get aberto() { return !$('player').classList.contains('oculto'); } };
})();
