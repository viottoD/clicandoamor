/* =====================================================================================
   >>>>>>>>>>>>>>>>>>>>>>   CONFIGURAÇÃO DO YOUTUBE (EDITE AQUI)   <<<<<<<<<<<<<<<<<<<<<<
   =====================================================================================
   Arquivo: tvbox-app/js/youtube.js  (procure por "CONFIGURAÇÃO DO YOUTUBE")

   Qualquer link do YouTube colado no app (canal, lista, botão + ou conteudo.json) toca aqui.
   Links aceitos:
     https://www.youtube.com/watch?v=ID_DO_VIDEO
     https://youtu.be/ID_DO_VIDEO
     https://www.youtube.com/live/ID_DO_VIDEO          (transmissão ao vivo)
     https://www.youtube.com/shorts/ID_DO_VIDEO
     https://www.youtube.com/embed/ID_DO_VIDEO
     https://www.youtube.com/channel/UC.../live         (o ao vivo atual do canal)
     https://www.youtube.com/playlist?list=ID_DA_LISTA
   Depois de mudar, salve o arquivo. No APK, a mudança entra no próximo APK gerado.
   ===================================================================================== */
window.YOUTUBE_CONFIG = {
  // Endereço do player. Use 'https://www.youtube-nocookie.com' (modo privacidade, sem cookies)
  // ou 'https://www.youtube.com'. Só endereços do YouTube são aceitos.
  dominio: 'https://www.youtube-nocookie.com',

  autoplay: 1,          // 1 = começa a tocar sozinho · 0 = espera apertar play
  controles: 1,         // 1 = mostra os controles do YouTube · 0 = esconde
  legendas: 0,          // 1 = liga legendas automaticamente · 0 = desligadas
  idiomaLegenda: 'pt',  // idioma da legenda quando ligada ('pt', 'en', 'es'...)
  idiomaPlayer: 'pt',   // idioma dos textos do player
  mudo: 0,              // 1 = começa sem som
  repetir: 0,           // 1 = repete o vídeo quando termina
  videosRelacionados: 0, // 0 = no fim mostra só vídeos do mesmo canal · 1 = qualquer vídeo

  // Dentro do APK (TV box / celular), como abrir links do YouTube:
  //   'app'      -> abre no app oficial do YouTube (recomendado: o YouTube bloqueia vídeos
  //                 embutidos em apps instalados por fora da loja, o que dá "Erro 153")
  //   'embutido' -> tenta tocar dentro do ClicTV mesmo assim
  noApk: 'app'
};
/* ============================ FIM DA CONFIGURAÇÃO ============================ */

window.YouTube = (function () {
  const cfg = () => window.YOUTUBE_CONFIG || {};
  const DOMINIOS = ['https://www.youtube-nocookie.com', 'https://www.youtube.com', 'https://youtube.com'];

  // Lê o link e diz o que tocar: { video } | { canal } | { lista } | { handle }
  function analisar(url) {
    if (!url) return null;
    let u;
    try { u = new URL(String(url).trim()); } catch { return null; }
    const host = u.hostname.replace(/^(www|m|music)\./, '');
    const partes = u.pathname.split('/').filter(Boolean);
    const ok = (id) => /^[\w-]{6,}$/.test(id || '') ? id : '';
    if (host === 'youtu.be') return partes[0] && ok(partes[0]) ? { video: partes[0], inicio: tempo(u) } : null;
    if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null;
    if (u.searchParams.get('v')) return { video: ok(u.searchParams.get('v')), lista: u.searchParams.get('list') || '', inicio: tempo(u) };
    if (['live', 'shorts', 'embed', 'v'].includes(partes[0]) && ok(partes[1])) {
      if (partes[1] === 'live_stream' && u.searchParams.get('channel')) return { canal: u.searchParams.get('channel') };
      if (partes[1] === 'videoseries' && u.searchParams.get('list')) return { lista: u.searchParams.get('list') };
      return { video: partes[1], inicio: tempo(u) };
    }
    if (partes[0] === 'playlist' && u.searchParams.get('list')) return { lista: u.searchParams.get('list') };
    if (partes[0] === 'channel' && /^UC[\w-]{20,}$/.test(partes[1] || '')) return { canal: partes[1] };
    if (partes[0] && partes[0].startsWith('@')) return { handle: partes[0] };
    return null;
  }
  function tempo(u) {
    const t = u.searchParams.get('t') || u.searchParams.get('start') || '';
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(t);
    return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
  }

  const ehLink = (url) => !!analisar(url);

  // Monta o endereço do player embutido, com as opções da configuração
  function linkEmbed(url, inicio) {
    const a = analisar(url);
    if (!a || a.handle) return '';
    const c = cfg();
    const dom = DOMINIOS.includes(c.dominio) ? c.dominio : DOMINIOS[0];
    const p = new URLSearchParams({
      autoplay: c.autoplay ? 1 : 0, controls: c.controles ? 1 : 0, cc_load_policy: c.legendas ? 1 : 0,
      cc_lang_pref: c.idiomaLegenda || 'pt', hl: c.idiomaPlayer || 'pt', mute: c.mudo ? 1 : 0,
      rel: c.videosRelacionados ? 1 : 0, playsinline: 1, enablejsapi: 1, fs: 0
    });
    if (/^https?:/.test(location.protocol)) p.set('origin', location.origin);
    const ini = inicio || a.inicio;
    if (ini) p.set('start', Math.floor(ini));
    let caminho;
    if (a.canal) { caminho = '/embed/live_stream'; p.set('channel', a.canal); }
    else if (a.video) { caminho = '/embed/' + a.video; if (a.lista) p.set('list', a.lista); }
    else { caminho = '/embed/videoseries'; p.set('list', a.lista); }
    if (c.repetir && a.video) { p.set('loop', 1); if (!a.lista) p.set('playlist', a.video); }
    return dom + caminho + '?' + p.toString();
  }

  // Capa do vídeo (para a pré-visualização dos canais)
  function capa(url) {
    const a = analisar(url);
    return a && a.video ? 'https://i.ytimg.com/vi/' + a.video + '/hqdefault.jpg' : '';
  }

  // No APK: abre no app oficial do YouTube?
  const abrirNoApp = () => !!(window.AndroidApp && window.AndroidApp.abrirYoutube) && cfg().noApk !== 'embutido';

  // ---------- Player embutido (iframe) controlado por mensagens ----------
  let iframe = null, estado = { tempo: 0, duracao: 0, tocando: false }, aoEstado = null;

  function montar(caixa, url, inicio, aoMudar) {
    desmontar();
    const src = linkEmbed(url, inicio);
    if (!src) return false;
    aoEstado = aoMudar;
    estado = { tempo: inicio || 0, duracao: 0, tocando: false };
    iframe = document.createElement('iframe');
    iframe.src = src;
    iframe.tabIndex = -1; // o controle remoto continua no ClicTV
    iframe.allow = 'autoplay; encrypted-media; picture-in-picture';
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.addEventListener('load', () => enviar({ event: 'listening', id: 'clictv' }));
    caixa.appendChild(iframe);
    return true;
  }
  function desmontar() {
    if (iframe) { iframe.remove(); iframe = null; }
    aoEstado = null;
  }
  function enviar(msg) { if (iframe && iframe.contentWindow) iframe.contentWindow.postMessage(JSON.stringify(msg), '*'); }
  function comando(func, args) { enviar({ event: 'command', func, args: args || [] }); }

  window.addEventListener('message', (e) => {
    if (!iframe || e.source !== iframe.contentWindow) return;
    let d; try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
    if (!d || d.event === undefined) return;
    if (d.event === 'onError') { if (aoEstado) aoEstado({ erro: d.info }); return; }
    const info = d.info || {};
    if (typeof info.currentTime === 'number') estado.tempo = info.currentTime;
    if (typeof info.duration === 'number' && info.duration) estado.duracao = info.duration;
    if (typeof info.playerState === 'number') estado.tocando = info.playerState === 1 || info.playerState === 3;
    if (aoEstado) aoEstado({ ...estado, estadoPlayer: info.playerState });
  });

  const controle = {
    alternar() { comando(estado.tocando ? 'pauseVideo' : 'playVideo'); estado.tocando = !estado.tocando; },
    pular(seg) { estado.tempo = Math.max(0, estado.tempo + seg); comando('seekTo', [estado.tempo, true]); },
    irPara(seg) { estado.tempo = seg; comando('seekTo', [seg, true]); },
    get estado() { return estado; }
  };

  return { analisar, ehLink, linkEmbed, capa, abrirNoApp, montar, desmontar, controle };
})();
