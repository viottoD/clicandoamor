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

  function botoesPular() {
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
    document.querySelectorAll('button, [role="button"], a, div, span').forEach((el) => {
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
    html, body { background: #000 !important; }
    body * { visibility: hidden !important; }
    iframe, [data-clictv-pular], [data-clictv-pular] * { visibility: visible !important; }
    [data-clictv-pular] { z-index: 2147483647 !important; outline: 3px solid #fff !important; outline-offset: 2px; }
    video { opacity: 0 !important; }`;
  function telaPreta(sim) {
    if (sim && !estilo) {
      estilo = document.createElement('style');
      estilo.textContent = CSS;
      (document.head || document.documentElement).appendChild(estilo);
    } else if (!sim && estilo) {
      estilo.remove(); estilo = null;
      document.querySelectorAll('[data-clictv-pular]').forEach((el) => el.removeAttribute('data-clictv-pular'));
    }
  }

  // ---------- som ----------
  const mutadosPorNos = new Set();
  function semSom(sim) {
    document.querySelectorAll('video, audio').forEach((v) => {
      if (sim && !v.muted) { v.muted = true; mutadosPorNos.add(v); }
    });
    if (!sim) { mutadosPorNos.forEach((v) => { v.muted = false; }); mutadosPorNos.clear(); }
  }

  let emAnuncio = false, ultimoSinal = 0, botaoFocado = null;
  function verificar() {
    if (!document.body) return;
    // Enquanto a tela está preta, os elementos ficam invisíveis; tira o estilo um instante para medir
    if (estilo) estilo.disabled = true;
    const botoes = botoesPular();
    const anuncio = temMarca() || botoes.length > 0 || temTextoAnuncio() || (EH_FRAME_ANUNCIO && videoTocando());
    if (estilo) estilo.disabled = false;

    if (anuncio) ultimoSinal = Date.now();
    const agora = anuncio || (emAnuncio && Date.now() - ultimoSinal < 1500); // evita piscar entre dois anúncios

    if (agora !== emAnuncio) {
      emAnuncio = agora;
      telaPreta(agora);
      if (!agora) { semSom(false); botaoFocado = null; }
    }
    if (agora) {
      semSom(true);
      // marca só o botão de pular que já está ativo
      document.querySelectorAll('[data-clictv-pular]').forEach((el) => el.removeAttribute('data-clictv-pular'));
      const pronto = botoes.find(ativo);
      if (pronto) {
        pronto.setAttribute('data-clictv-pular', '');
        if (botaoFocado !== pronto) { botaoFocado = pronto; try { if (pronto.tabIndex < 0) pronto.tabIndex = 0; pronto.focus(); } catch (e) {} }
      }
    }
    if (ponte && ponte.anuncio) { try { ponte.anuncio(id, agora); } catch (e) {} }
  }

  // Controle remoto: OK aperta o botão de pular quando ele está ativo
  document.addEventListener('keydown', (e) => {
    if (!emAnuncio || !(e.key === 'Enter' || e.keyCode === 23 || e.keyCode === 13)) return;
    const b = document.querySelector('[data-clictv-pular]');
    if (b) { e.preventDefault(); b.click(); }
  }, true);

  setInterval(verificar, 700);
  window.addEventListener('pagehide', () => { if (ponte && ponte.anuncio) try { ponte.anuncio(id, false); } catch (e) {} });
})();
