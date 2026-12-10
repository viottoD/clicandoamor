/* Anúncios nos players embed (roda DENTRO da página do player, no APK).
   O APK injeta este arquivo em todas as partes da página (inclusive iframes de anúncio).
   Enquanto um anúncio de vídeo estiver passando:
     - a tela fica preta (o anúncio é escondido)
     - o som é cortado (o app avisa o Android pela ponte ClicTVAds)
     - só o botão "Pular" aparece, e apenas quando ele já pode ser apertado.
   Reconhece os players mais comuns: Google IMA, JW Player, Video.js, Fluid Player, YouTube
   e botões com o texto "Pular" / "Skip".                                                      */
(function () {
  if (window.__clictvAds) return;
  window.__clictvAds = true;

  const id = Math.random().toString(36).slice(2);
  const ponte = window.ClicTVAds;
  const DOMINIOS_ANUNCIO = /(imasdk\.googleapis|doubleclick|googlesyndication|googleadservices|adservice\.google|vast|vpaid|adsterra|popads|propeller|exoclick|juicyads|trafficjunky|adnxs|spotx|springserve|vidoomy|aniview|adtelligent)/i;
  const EH_FRAME_ANUNCIO = DOMINIOS_ANUNCIO.test(location.hostname);

  // Classes que os players colocam enquanto o anúncio passa
  const MARCAS = ['.jw-flag-ads', '.vjs-ad-playing', '.ad-showing', '.ad-interrupting', '.videoAdUi',
    '.fluid_ad_playing', '.plyr--ad-playing', '.fp-is-ad', '.ima-ad-playing'];
  // Botões de pular conhecidos
  const PULAR = ['.videoAdUiSkipButton', '.ytp-ad-skip-button', '.ytp-ad-skip-button-modern', '.ytp-skip-ad-button',
    '.jw-skip', '.vjs-ad-skip', '.skip_button', '.skip-button', '.skipButton', '.ima-skip', '[class*="skip" i]', '[id*="skip" i]'];
  const TEXTO_PULAR = /^\s*(pular|skip|ignorar|fechar an[uú]ncio|close ad)/i;
  // Frases que só aparecem em anúncio de vídeo (não pega "Publicidade" de banner comum)
  const TEXTO_ANUNCIO = /(pular an[uú]ncio|skip ad|pular em \d|skip in \d|an[uú]ncio \d+ de \d+|ad \d+ of \d+|seu v[ií]deo come[cç]ar[aá] em|your video will (begin|play) in|an[uú]ncio\s*[·•:]\s*\d|\bad\s*[·•:]\s*\d)/i;

  const classe = (el) => (typeof el.className === 'string' ? el.className : el.getAttribute('class') || '');
  const NAO_EH_ANUNCIO = /skip to|pular para|skip intro|pular abertura|pular introdu|skip recap|skip navigation/i;

  function visivel(el) {
    if (!el || !el.getClientRects().length) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    if (r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight) return false; // fora da tela
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0.05;
  }
  function videoTocando() {
    return [...document.querySelectorAll('video')].some((v) => !v.paused && !v.ended && v.readyState > 2 && visivel(v));
  }

  function botoesPular(largo) {
    if (largo === undefined) largo = true;
    const achados = new Set();
    PULAR.forEach((sel, i) => {
      const generico = i >= PULAR.length - 2; // [class*=skip] / [id*=skip]: só vale se o texto parecer de anúncio
      try {
        document.querySelectorAll(sel).forEach((el) => {
          const t = (el.textContent || '').trim();
          if (generico && !(t.length < 40 && (TEXTO_PULAR.test(t) || /\d/.test(t)))) return;
          achados.add(el);
        });
      } catch (e) { /* seletor não suportado */ }
    });
    // div/span de uma página de player são milhares. Só varre isso de vez em quando.
    if (largo) document.querySelectorAll('button, [role="button"], a').forEach((el) => {
      if (el.children.length > 3) return;
      const t = (el.textContent || '').trim();
      if (t.length < 40 && TEXTO_PULAR.test(t)) achados.add(el);
    });
    // fica só com o elemento mais de fora de cada botão
    return [...achados].filter((el) => !NAO_EH_ANUNCIO.test(el.textContent || '') && visivel(el) && el.getBoundingClientRect().width < 500 && ![...achados].some((o) => o !== el && o.contains(el)));
  }
  function ativo(el) {
    const t = (el.textContent || '').trim();
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
    if (/disabled|inactive|countdown|waiting|unskippable/i.test(classe(el))) return false;
    if (/\d/.test(t) && !/skippable/i.test(classe(el))) return false; // "Pular em 5", "Skip in 3"
    return true;
  }

  function temMarca() {
    return MARCAS.some((sel) => { const el = document.querySelector(sel); return el && visivel(el); });
  }
  function temTextoAnuncio() {
    const b = document.body;
    if (!b) return false;
    return TEXTO_ANUNCIO.test((b.innerText || '').slice(0, 4000));
  }

  // ---------- tela preta ----------
  let estilo = null;
  const CSS = `
    html, body { background: #090c16 !important; }
    body * { visibility: hidden !important; }
    iframe, #clictv-carregando, #clictv-carregando * { visibility: visible !important; }
    video { opacity: 0 !important; }
    #clictv-carregando { position: fixed; inset: 0; z-index: 2147483646; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; background: #090c16; font-family: system-ui, sans-serif; }
    #clictv-carregando .marca { color: #eef1fb; font-size: 34px; font-weight: 800; letter-spacing: -.04em; }
    #clictv-carregando .marca b { font-weight: 800; color: #ff4f9a; }
    #clictv-carregando .roda { width: 54px; height: 54px; border-radius: 50%; border: 5px solid rgba(255,255,255,.12); border-top-color: #7c5cff; border-right-color: #ff4f9a; animation: clictv-gira .8s linear infinite; }
    #clictv-carregando .msg { color: #9aa3c2; font-size: 16px; }
    @keyframes clictv-gira { to { transform: rotate(360deg); } }`;
  function telaPreta(sim) {
    if (sim && !estilo) {
      estilo = document.createElement('style');
      estilo.textContent = CSS;
      (document.head || document.documentElement).appendChild(estilo);
      if (!document.getElementById('clictv-carregando')) {
        const box = document.createElement('div');
        box.id = 'clictv-carregando';
        box.innerHTML = '<div class="marca">Clic<b>k</b></div><div class="roda"></div><div class="msg">Carregando</div>';
        (document.body || document.documentElement).appendChild(box);
      }
    } else if (!sim && estilo) {
      estilo.remove(); estilo = null;
      const box = document.getElementById('clictv-carregando');
      if (box) box.remove();
      document.querySelectorAll('[data-clictv-pular]').forEach((el) => el.removeAttribute('data-clictv-pular'));
    }
  }

  // ---------- som ----------
  const mutadosPorNos = new Set();
  function semSom(sim) {
    document.querySelectorAll('video, audio').forEach((v) => {
      if (sim && !v.muted) { v.muted = true; mutadosPorNos.add(v); }
    });
    // No fim do anúncio devolve o som de todos. O pulo automático mutava o vídeo
    // sem anotar, e o canal ficava mudo para sempre.
    if (!sim) {
      document.querySelectorAll('video, audio').forEach((v) => { try { v.muted = false; } catch (e) {} });
      mutadosPorNos.clear();
    }
  }

  // Clique "de verdade" (alguns players só aceitam a sequência completa de eventos)
  function clicar(el) {
    try {
      const r = el.getBoundingClientRect();
      const o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
      ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].forEach((t) => el.dispatchEvent(new (t.startsWith('pointer') && window.PointerEvent ? PointerEvent : MouseEvent)(t, o)));
      el.click();
    } catch (e) { /* elemento sumiu */ }
  }

  // Anúncio sem botão: acelera só o vídeo que está DENTRO do iframe de anúncio.
  // Na página do filme isso derrubava o próprio vídeo.
  function pularSozinho() {
    if (EH_FRAME_ANUNCIO) {
      document.querySelectorAll('video').forEach((v) => {
        if (!isFinite(v.duration) || v.duration <= 0 || v.duration > 90) return;
        try {
          if (!v.muted) { v.muted = true; mutadosPorNos.add(v); }
          if (v.playbackRate < 16) v.playbackRate = 16;
          if (v.currentTime < v.duration - 0.4) v.currentTime = Math.max(0, v.duration - 0.15);
        } catch (e) { /* anúncio sem duração ainda */ }
      });
    }
    botoesPular().forEach((el) => {
      try { el.disabled = false; el.removeAttribute('aria-disabled'); el.setAttribute('data-clictv-pular', ''); } catch (e) {}
      clicar(el);
    });
  }

  function relatarFaixas() {
    if (!ponte || !ponte.faixas || EH_FRAME_ANUNCIO) return;
    const out = [];
    document.querySelectorAll('video').forEach((v) => {
      const faixas = v.audioTracks;
      if (!faixas || !faixas.length) return;
      for (let i = 0; i < faixas.length; i++) {
        const t = faixas[i];
        out.push({ i: i, nome: t.label || t.language || ('Faixa ' + (i + 1)), ativo: !!t.enabled });
      }
    });
    const json = JSON.stringify(out);
    if (json === faixasEnviadas) return;
    faixasEnviadas = json;
    try { ponte.faixas(json); } catch (e) {}
  }
  let faixasEnviadas = '';
  window.__clictvIdioma = function (nome) {
    const pedido = String(nome || '').toLowerCase();
    let ok = false;
    document.querySelectorAll('video').forEach((v) => {
      const faixas = v.audioTracks;
      if (!faixas || !faixas.length) return;
      let achei = -1;
      for (let i = 0; i < faixas.length; i++) {
        const t = faixas[i];
        const n = ((t.label || '') + ' ' + (t.language || '')).toLowerCase();
        if (n && (n.includes(pedido) || pedido.includes(n.trim()))) achei = i;
      }
      if (achei >= 0) {
        for (let i = 0; i < faixas.length; i++) faixas[i].enabled = i === achei;
        ok = true;
      }
    });
    if (ok) return;
    const el = [...document.querySelectorAll('button, [role="menuitem"], li, span')].find((e) => {
      const t = (e.textContent || '').trim().toLowerCase();
      return t && t.length < 28 && (t === pedido || t.includes(pedido));
    });
    if (el) clicar(el);
  };
  function acelerar() {
    if (!EH_FRAME_ANUNCIO) return;
    document.querySelectorAll('video').forEach((v) => {
      if (!isFinite(v.duration) || v.duration <= 0 || v.duration > 180) return;
      try {
        if (!v.muted) { v.muted = true; mutadosPorNos.add(v); }
        v.playbackRate = 16;
      } catch (e) { /* player não deixa */ }
    });
  }
  function voltarVelocidade() {
    document.querySelectorAll('video').forEach((v) => { if (v.playbackRate > 1) try { v.playbackRate = 1; } catch (e) {} });
  }

  // ---------- pop-ups dentro da página (janelas por cima do player) ----------
  const TEXTO_FECHAR = /^\s*(×|✕|✖|x|fechar|close|continuar|continue|ok|entendi|aceitar|accept|assistir|watch|pular|skip)\s*$/i;
  function ehPlayer(el, area) {
    if (el.querySelector('video')) return true;
    return [...el.querySelectorAll('iframe')].some((f) => { const q = f.getBoundingClientRect(); return q.width * q.height > area * 0.35; });
  }
  function fecharPopups() {
    const area = innerWidth * innerHeight;
    // só depois que o player existe, para não esconder a página antes de ele montar
    if (!ehPlayer(document.body, area)) return;
    const candidatos = new Set(document.body.children);
    document.querySelectorAll('body *').forEach((el) => { if (candidatos.size < 400 && el.style && /fixed/i.test(el.style.position)) candidatos.add(el); });
    candidatos.forEach((el) => {
      if (el.hasAttribute('data-clictv-fechado') || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed' && cs.position !== 'absolute') return;
      const z = parseInt(cs.zIndex, 10) || 0;
      if (z < 10 || !visivel(el)) return;
      const r = el.getBoundingClientRect();
      // banner de anúncio flutuando num canto (z-index altíssimo, fixo, pequeno) também some
      const bannerFlutuante = cs.position === 'fixed' && z >= 99999 && !ehPlayer(el, area);
      if (!bannerFlutuante && (r.width * r.height < area * 0.2 || ehPlayer(el, area))) return;
      const botao = [...el.querySelectorAll('button, a, span, div, i, [aria-label]')].find((b) => b.children.length <= 1 && visivel(b) &&
        (TEXTO_FECHAR.test(b.textContent || '') || /close|fechar|dismiss/i.test((b.getAttribute('aria-label') || '') + ' ' + classe(b))));
      if (botao) clicar(botao); // pop-up de anúncio que abrir é descartado pelo app
      el.setAttribute('data-clictv-fechado', '');
      el.style.setProperty('display', 'none', 'important');
    });
  }

  // ---------- play automático ----------
  // Dá play no vídeo parado e aperta o botão grande de play.
  // A tela preta (anúncio) pode durar mais de 40s: quando ela acaba, a contagem recomeça,
  // senão o canal fica parado esperando o usuário apertar play.
  const BOTOES_PLAY = ['.jw-display-icon-display', '.jw-icon-display', '.vjs-big-play-button', '.plyr__control--overlaid',
    '.fp-play', '.fp-ui', '.play-wrapper', '.player-poster', '.media-control-button[data-play]', '.ytp-large-play-button',
    '.fluid_initial_play', '.mejs__overlay-play', '.dplayer-mobile-play', '.big-play', '.play-button', '.btn-play', '#play',
    '[aria-label="Play" i]', '[aria-label="Reproduzir" i]', '[title="Play" i]', '[class*="big-play" i]', '[class*="bigplay" i]'];
  const inicio = Date.now();
  let jaTocou = false, ultimoPlay = 0, conteudoAvisado = false, fimAnuncio = 0;
  const relogioVideo = new WeakMap();
  function ehConteudo(v) {
    if (!v || v.paused || v.ended || v.playbackRate > 2) return false;
    const r = v.getBoundingClientRect();
    if (r.width < 80 || r.height < 80) return false;
    const agora = Date.now();
    const info = relogioVideo.get(v) || { t: v.currentTime, desde: agora };
    if (v.currentTime > info.t + 0.15) {
      if (agora - info.desde > 2200) { relogioVideo.set(v, info); return true; }
    } else if (agora - info.desde > 4000) {
      info.desde = agora;
      info.t = v.currentTime;
    }
    relogioVideo.set(v, info);
    return false;
  }
  // Depois do anúncio: tira o mudo, volta a velocidade e dá play de verdade.
  // O play() do anúncio deixava o canal parado e, às vezes, mudo e acelerado.
  let timerPlay = null, retriesPlay = 0, ultimoFimForcado = 0;
  function pararTentativas() { if (timerPlay) { clearInterval(timerPlay); timerPlay = null; } }
  function forcarPlay() {
    if (EH_FRAME_ANUNCIO) return;
    voltarVelocidade();
    semSom(false);
    const videos = [...document.querySelectorAll('video')];
    videos.forEach((v) => {
      if (v.ended) return;
      // vídeo curto aqui ainda é o anúncio; o canal e o filme não têm fim curto
      if (isFinite(v.duration) && v.duration > 0 && v.duration <= 90) return;
      const p = v.play();
      if (p && p.catch) p.catch(() => {
        v.muted = true;
        const q = v.play();
        if (q && q.then) q.then(() => { v.muted = false; }).catch(() => {});
      });
    });
    for (const sel of BOTOES_PLAY) {
      let el = null;
      try { el = document.querySelector(sel); } catch (e) { continue; }
      if (!el || !visivel(el)) continue;
      const rotulo = (el.textContent || el.getAttribute('aria-label') || '').trim();
      if (/pausa|pause/i.test(rotulo)) continue;
      clicar(el);
      return;
    }
  }
  function depoisDoAnuncio() {
    if (EH_FRAME_ANUNCIO) return;
    if (Date.now() - ultimoFimForcado < 1500) return;
    ultimoFimForcado = Date.now();
    emAnuncio = false;
    telaPreta(false);
    voltarVelocidade();
    semSom(false);
    jaTocou = false;
    fimAnuncio = Date.now();
    ultimoPlay = 0;
    retriesPlay = 0;
    pararTentativas();
    forcarPlay();
    timerPlay = setInterval(() => {
      if (jaTocou || ++retriesPlay > 12) { pararTentativas(); return; }
      forcarPlay();
    }, 700);
  }
  window.__clictvDepoisDoAnuncio = depoisDoAnuncio;
  window.__clictvPular = function () {
    pularSozinho();
    if (!EH_FRAME_ANUNCIO) {
      setTimeout(forcarPlay, 350);
      setTimeout(depoisDoAnuncio, 900);
    }
  };
  let pedidoLocal = 0;
  function lerPedidoPular() {
    if (!ponte || !ponte.pedidoPular || EH_FRAME_ANUNCIO) return;
    let n = 0;
    try { n = ponte.pedidoPular() | 0; } catch (e) { return; }
    if (!n || n === pedidoLocal) return;
    pedidoLocal = n;
    window.__clictvPular();
  }
  function darPlay() {
    const depois = fimAnuncio && Date.now() - fimAnuncio < 25000;
    if (jaTocou || EH_FRAME_ANUNCIO) return;
    if (!depois && Date.now() - inicio > 45000) return;
    if (Date.now() - ultimoPlay < 1200) return;
    ultimoPlay = Date.now();
    voltarVelocidade();
    const videos = [...document.querySelectorAll('video')];
    videos.forEach((v) => {
      if (v.paused && !v.ended && (v.currentSrc || v.src || v.querySelector('source'))) {
        const p = v.play();
        if (p && p.catch) p.catch(() => { v.muted = true; v.play().catch(() => {}); });
      }
    });
    if (videos.some(ehConteudo)) return;
    for (const sel of BOTOES_PLAY) {
      let el = null;
      try { el = document.querySelector(sel); } catch (e) { continue; }
      if (!el || !visivel(el)) continue;
      const t = (el.textContent || el.getAttribute('aria-label') || '').trim();
      if (/pausa|pause/i.test(t)) continue;
      clicar(el);
      return;
    }
  }

  let ultimoFluxo = '', ultimoAvisoFluxo = 0;
  function acharFluxo() {
    let url = '';
    const videos = document.querySelectorAll('video');
    for (let i = 0; i < videos.length; i++) {
      const s = videos[i].currentSrc || '';
      if (!/^https?:/i.test(s)) continue;
      if (/\.(m3u8|mp4)(\?|$)/i.test(s)) return s;
      url = s;
    }
    if (url) return url;
    // Sem copiar o HTML inteiro (isso travava o vídeo a cada verificação).
    if (window.performance && performance.getEntriesByType) {
      const ents = performance.getEntriesByType('resource');
      for (let i = ents.length - 1; i >= 0 && i > ents.length - 30; i--) {
        const n = ents[i].name || '';
        if (/\.m3u8(\?|$)/i.test(n)) return n;
      }
    }
    return '';
  }
  function avisarFluxo() {
    if (!ponte || !ponte.fluxo || EH_FRAME_ANUNCIO) return;
    const url = acharFluxo();
    if (!url || url === ultimoFluxo || Date.now() - ultimoAvisoFluxo < 2000) return;
    ultimoFluxo = url;
    ultimoAvisoFluxo = Date.now();
    try { ponte.fluxo(url); } catch (e) {}
  }
  let emAnuncio = false, ultimoSinal = 0, botaoFocado = null, ultimoClique = 0, pedidoVisto = 0;
  let tickVerificar = 0, textoAnuncioAte = 0, anuncioAvisado = null, avisoAnuncioEm = 0;
  function verificar() {
    if (!document.body) return;
    try { lerPedidoPular(); } catch (e) {}
    try { avisarFluxo(); } catch (e) {}
    if (window.__clictvLiberar) {
      emAnuncio = false;
      telaPreta(false);
      semSom(false);
      voltarVelocidade();
      return;
    }
    // Enquanto a tela está preta, os elementos ficam invisíveis; tira o estilo um instante para medir
    if (estilo) estilo.disabled = true;
    const noAr = !EH_FRAME_ANUNCIO && [...document.querySelectorAll('video')].some(ehConteudo);
    if (noAr) {
      if (estilo) { estilo.disabled = false; }
      emAnuncio = false;
      ultimoSinal = 0;
      telaPreta(false);
      semSom(false);
      voltarVelocidade();
      jaTocou = true;
      pararTentativas();
      if (!conteudoAvisado && ponte && ponte.conteudo) {
        conteudoAvisado = true;
        try { ponte.conteudo(id); } catch (e) {}
        try { if (ponte.anuncio) ponte.anuncio(id, false, false); } catch (e) {}
      }
      return;
    }
    tickVerificar++;
    const largo = tickVerificar % 3 === 0;
    const botoes = botoesPular(largo);
    const forte = temMarca() || botoes.length > 0 || (EH_FRAME_ANUNCIO && videoTocando());
    if (largo && temTextoAnuncio()) textoAnuncioAte = Date.now() + 2500;
    const anuncio = forte || Date.now() < textoAnuncioAte;
    if (estilo) estilo.disabled = false;
    try { fecharPopups(); } catch (e) { /* página diferente do esperado */ }

    if (anuncio) ultimoSinal = Date.now();
    const agora = anuncio || (emAnuncio && Date.now() - ultimoSinal < 1500); // evita piscar entre dois anúncios

    if (agora !== emAnuncio) {
      emAnuncio = agora;
      telaPreta(agora);
      if (!agora) {
        semSom(false);
        voltarVelocidade();
        botaoFocado = null;
        jaTocou = false;
        fimAnuncio = Date.now();
        ultimoPlay = 0;
        depoisDoAnuncio();
      }
    }
    if (agora) {
      acelerar();
      pularSozinho();
      semSom(true);
    }
    if (!agora) relatarFaixas();
    // A ponte acorda o Android. Sem anúncio, uma vez basta; com anúncio, a cada 2s (o app esquece em 3s).
    if (ponte && ponte.anuncio && (agora !== anuncioAvisado || (agora && Date.now() - avisoAnuncioEm > 2000))) {
      anuncioAvisado = agora;
      avisoAnuncioEm = Date.now();
      try { ponte.anuncio(id, agora, false); } catch (e) {}
    }

    if (!agora) {
      if ([...document.querySelectorAll('video')].some(ehConteudo)) {
        jaTocou = true;
        // avisa o app que o canal começou: some a tela de carregando
        if (!conteudoAvisado && !EH_FRAME_ANUNCIO && ponte && ponte.conteudo) { conteudoAvisado = true; try { ponte.conteudo(id); } catch (e) {} }
      } else {
        darPlay();
      }
    }
  }

  // Toque na tela do player não pode pausar. Se o player pausar por causa do clique, o vídeo volta.
  let toqueNaTela = 0;
  document.addEventListener('pointerup', (e) => {
    const el = e.target;
    if (!el || !el.closest) return;
    const rotulo = ((el.getAttribute && (el.getAttribute('aria-label') || '')) + ' ' + (el.textContent || '')).trim();
    const r = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 999 };
    if (r.width < 140 && /pausa|pause|parar/i.test(rotulo)) return;
    if (el.closest('[data-clictv-pular]')) return;
    toqueNaTela = Date.now();
  }, true);
  document.addEventListener('pause', (e) => {
    const v = e.target;
    if (!v || v.tagName !== 'VIDEO' || v.ended) return;
    if (Date.now() - toqueNaTela > 700) return;
    const p = v.play();
    if (p && p.catch) p.catch(() => {});
  }, true);

  // Controle remoto: OK aperta o botão de pular quando ele está ativo
  document.addEventListener('keydown', (e) => {
    if (!emAnuncio || !(e.key === 'Enter' || e.keyCode === 23 || e.keyCode === 13)) return;
    const b = [...botoesPular()].find(ativo) || document.querySelector('[data-clictv-pular]');
    if (b) { e.preventDefault(); clicar(b); }
    else window.__clictvPular();
  }, true);

  setInterval(verificar, 700);
  window.addEventListener('pagehide', () => { if (ponte && ponte.anuncio) try { ponte.anuncio(id, false, false); } catch (e) {} });
})();
