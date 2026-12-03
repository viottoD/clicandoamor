/* Leitor das "Minhas fontes" (Ajustes): um link para TV ao vivo, um para Filmes e um para Séries.
   Aceita:
     - lista .m3u / .m3u8 (formato IPTV padrão)
     - JSON (API) com uma lista de itens, usando nomes de campo comuns:
         nome/name/title/titulo · url/link/stream/src/file · embed_url/player (página de embed)
         logo/logo_url/poster/capa · preview_url (fundo) · categoria/category/group/genero/genre
         descricao/description/overview/sinopse · ano/year
         séries: serie/series/show · temporada/season · episodio/episode
     - JSON no mesmo formato do dados/conteudo.json (aoVivo / filmes / series)
     - texto simples (.txt) com nome e link por linha
     - página de site (HTML): pega os links diretos de vídeo e de listas .m3u que estiverem na página
   Tudo que vier do link de Filmes vira filme, do link de Séries vira série, e assim por diante. */
window.Fontes = (function () {
  /* Baixa um texto. Usa XMLHttpRequest porque, dentro do APK (arquivos locais),
     o fetch() não lê arquivos do próprio app, e o XHR lê. No APK também não há bloqueio CORS. */
  function baixar(url, tempo = 30000) {
    return new Promise((ok, falha) => {
      const x = new XMLHttpRequest();
      x.open('GET', url, true);
      x.timeout = tempo;
      if (/^https?:/i.test(url)) x.setRequestHeader('Accept', 'application/json, application/x-mpegurl, text/plain, */*;q=0.8');
      x.onload = () => {
        // arquivos locais respondem com status 0
        if ((x.status >= 200 && x.status < 300) || (x.status === 0 && x.responseText)) ok(x.responseText);
        else { const e = new Error('HTTP ' + x.status); e.http = x.status; falha(e); }
      };
      x.onerror = () => { const e = new Error('rede'); e.rede = true; falha(e); };
      x.ontimeout = () => { const e = new Error('tempo'); e.tempo = true; falha(e); };
      x.send();
    });
  }
  const noApp = () => !!window.AndroidApp;

  // Quando o app roda pelo "node servidor.js", links bloqueados no navegador (CORS)
  // são buscados pelo próprio servidor. No GitHub Pages esse caminho não existe e o erro original aparece.
  async function baixarComProxy(url) {
    try { return await baixar(url); }
    catch (e) {
      const podeProxy = e.rede && !noApp() && /^https?:/i.test(url) && /^http:/.test(location.protocol);
      if (!podeProxy) throw e;
      try { return await baixar('/proxy?url=' + encodeURIComponent(url)); }
      catch (e2) { if (e2.http && e2.http !== 404) throw e2; throw e; }
    }
  }

  const CAMPOS = {
    nome: ['nome', 'name', 'title', 'titulo', 'título', 'channel', 'canal'],
    url: ['url', 'link', 'stream', 'stream_url', 'streamUrl', 'src', 'file', 'm3u8', 'video', 'play'],
    logo: ['logo', 'logo_url', 'poster', 'poster_url', 'capa', 'capa_url', 'image', 'image_url', 'imagem', 'icon', 'icon_url', 'thumbnail', 'thumb', 'cover', 'stream_icon'],
    grupo: ['categoria', 'category', 'group', 'grupo', 'group_title', 'genero', 'gênero', 'genre'],
    descricao: ['descricao', 'descrição', 'description', 'overview', 'sinopse', 'plot'],
    ano: ['ano', 'year', 'release_year'],
    fundo: ['fundo', 'preview_url', 'preview', 'backdrop', 'backdrop_url', 'background', 'banner', 'fanart'],
    serie: ['serie', 'série', 'series', 'show', 'series_name'],
    temporada: ['temporada', 'season', 'season_number'],
    episodio: ['episodio', 'episódio', 'episode', 'episode_number', 'ep'],
    tvgId: ['tvg_id', 'tvgId', 'tvg-id', 'epg_id', 'epgId', 'epg_channel_id', 'xmltv_id']
  };
  const LISTAS = ['data', 'items', 'itens', 'results', 'list', 'lista', 'channels', 'canais', 'movies', 'filmes', 'series', 'séries', 'streams', 'videos', 'episodes', 'episodios'];

  function pegar(obj, campo) {
    for (const k of CAMPOS[campo]) {
      const v = obj[k];
      if (v !== undefined && v !== null && v !== '') return typeof v === 'object' ? (v.url || v.name || '') : v;
    }
    return '';
  }

  // ---- Leitura de JSON de qualquer formato ----
  // Procura, em qualquer nível do JSON, objetos que tenham um link de vídeo.
  // O nome dos objetos "pais" (categoria, série, temporada) é levado junto para organizar.
  let categoriasPorId = {}; // { 4: "Filmes e Séries" } quando a API manda as categorias numa lista separada
  let baseAtual = ''; // endereço da API que está sendo lida, para completar links relativos
  const ehLink = (v) => typeof v === 'string' && (/^(https?|rtmp|rtsp):\/\//i.test(v.trim())
    || (!!baseAtual && /^(\/\/|\/|\.\.?\/)?[^\s:"'<>]+\.(m3u8?|mp4|ts|mpd|webm|mkv|mov)(\?\S*)?$/i.test(v.trim())));
  const completar = (v) => { v = v.trim(); try { return new URL(v, baseAtual || undefined).href; } catch { return v; } };
  const NOMES_LINK_EXTRA = ['hls', 'hls_url', 'm3u8_url', 'video_url', 'stream_link', 'streamURL', 'source', 'playback_url', 'live_url', 'direct_source'];
  const NOMES_EMBED = ['embed_url', 'embedUrl', 'embed', 'player_url', 'playerUrl', 'iframe', 'iframe_url', 'iframeUrl'];
  const LISTAS_FONTES = ['sources', 'streams', 'urls', 'links', 'qualities', 'files'];
  const ehMidia = (u) => /\.(m3u8?|mp4|ts|mpd|webm|mkv|mov)(\?|$)/i.test(u);
  const ADULTO = /(adult[oa]?|xxx|porn|er[oó]tic|\+18|18\+)/i;

  function absoluto(v) {
    v = String(v).trim();
    if (v.startsWith('//')) v = 'https:' + v;
    return completar(v);
  }

  // Devolve { url, embed }. Link direto de vídeo tem prioridade sobre a página de embed.
  // Link de API sem extensão de vídeo e sem cara de transmissão (ex.: https://site/canal) é página de player
  const pareceTransmissao = (u) => ehMidia(u) || /m3u8|\/hls\/|\/live\/|^(rtmp|rtsp):|:\d+\/[^/]+\/[^/]+\/\d+/i.test(u);
  function linkDe(o) {
    for (const k of [...CAMPOS.url, ...NOMES_LINK_EXTRA]) {
      const v = o[k];
      if (ehLink(v)) { const u = completar(v); return { url: u, embed: !pareceTransmissao(u) }; }
      if (v && typeof v === 'object' && !Array.isArray(v)) { const d = linkDe(v); if (d.url) return d; }
    }
    for (const k of LISTAS_FONTES) {
      const v = o[k];
      if (Array.isArray(v)) for (const f of v) {
        if (ehLink(f)) return { url: completar(f), embed: false };
        if (f && typeof f === 'object') { const d = linkDe(f); if (d.url) return d; }
      }
    }
    for (const k of NOMES_EMBED) {
      const v = o[k];
      if (typeof v === 'string' && /^(https?:)?\/\//i.test(v.trim())) {
        const url = absoluto(v);
        if (/^https?:/i.test(url)) return { url, embed: !ehMidia(url) };
      }
    }
    return { url: '', embed: false };
  }

  function texto(o, campo) {
    const v = pegar(o, campo);
    return v === undefined || v === null ? '' : String(v).trim();
  }

  function coletar(no, ctx, saida, prof) {
    if (prof > 10 || saida.length > 60000 || !no || typeof no !== 'object') return;
    if (Array.isArray(no)) { no.forEach((x) => coletar(x, ctx, saida, prof + 1)); return; }
    const achado = linkDe(no);
    const url = achado.url;
    const nome = texto(no, 'nome');
    if (url) {
      if (no.is_active === false || no.active === false || no.enabled === false) return;
      let grupo = texto(no, 'grupo') || '';
      const ids = no.categories || no.category_ids || no.categorias;
      if (!grupo && Array.isArray(ids)) grupo = ids.map((i) => categoriasPorId[i]).find((n) => n && !/^(todos|all|geral)$/i.test(n)) || '';
      grupo = grupo || ctx.grupo || '';
      if (ADULTO.test(grupo) || ADULTO.test(nome)) return;
      const temp = parseInt(pegar(no, 'temporada'), 10) || ctx.temporada || 0;
      saida.push({
        nome, url, embed: !!achado.embed,
        logo: texto(no, 'logo') || ctx.logo || '',
        grupo,
        descricao: texto(no, 'descricao'),
        ano: pegar(no, 'ano') || '',
        fundo: texto(no, 'fundo') || ctx.fundo || '',
        serie: texto(no, 'serie') || ctx.serie || '',
        temporada: temp,
        episodio: parseInt(pegar(no, 'episodio'), 10) || 0,
        // id do canal (texto) serve para ligar ao guia de programação e a outras fontes do mesmo canal
        tvgId: texto(no, 'tvgId') || (typeof no.id === 'string' && !/^\d+$/.test(no.id) ? no.id : '')
      });
      return;
    }
    // Não é um vídeo: é um "pai" (categoria, série, temporada...). Desce nos filhos levando o contexto.
    const filhos = Object.entries(no).filter(([, v]) => v && typeof v === 'object');
    if (!filhos.length) return;
    const mTemp = /(temporada|season)\s*(\d+)/i.exec(nome);
    const tempPai = parseInt(pegar(no, 'temporada'), 10) || (mTemp ? parseInt(mTemp[2], 10) : 0);
    for (const [chave, valor] of filhos) {
      const novo = { ...ctx };
      if (tempPai) novo.temporada = tempPai;
      else if (nome) {
        if (!ctx.serie) novo.serie = nome;   // primeiro nome encontrado acima dos vídeos
        novo.grupo = nome;
        if (!ctx.logo) novo.logo = texto(no, 'logo');
      }
      // { "Notícias": [...], "Esportes": [...] } -> a chave vira a categoria
      const chaveGenerica = LISTAS.includes(chave) || LISTAS_FONTES.includes(chave) || /^\d+$/.test(chave)
        || ['seasons', 'temporadas', 'categories', 'categorias', 'groups', 'grupos', 'payload', 'response', 'content', 'conteudo', 'result'].includes(chave);
      if (!nome && !chaveGenerica) {
        const mt = /(temporada|season)\s*(\d+)/i.exec(chave);
        if (mt) novo.temporada = parseInt(mt[2], 10); else { novo.grupo = chave; if (!ctx.serie) novo.serie = chave; }
      }
      coletar(valor, novo, saida, prof + 1);
    }
  }

  function itensDoJson(json) {
    categoriasPorId = {};
    const listaCats = json && !Array.isArray(json) && (json.categories || json.categorias);
    if (Array.isArray(listaCats)) listaCats.forEach((c) => { if (c && c.id !== undefined && c.name) categoriasPorId[c.id] = String(c.name); });
    const saida = [];
    coletar(json, {}, saida, 0);
    return saida.map((i, n) => ({ ...i, nome: i.nome || i.serie || 'Item ' + (n + 1) }));
  }

  // Descreve o JSON recebido, para a mensagem de erro ajudar a entender o formato
  function resumoJson(json) {
    const amostra = (o) => o && typeof o === 'object' && !Array.isArray(o) ? Object.keys(o).slice(0, 12).join(', ') : '';
    if (Array.isArray(json)) return 'uma lista com ' + json.length + ' itens' + (json[0] ? ' (campos do 1º item: ' + (amostra(json[0]) || typeof json[0]) + ')' : '');
    if (json && typeof json === 'object') {
      const chaves = amostra(json);
      const lista = Object.values(json).find(Array.isArray);
      return 'um objeto com os campos: ' + chaves + (lista && lista[0] ? '. Itens com: ' + amostra(lista[0]) : '');
    }
    return 'um valor simples (' + typeof json + ')';
  }

  function itensDoM3u(texto) {
    return M3U.itens(texto).map((i) => ({ ...i, descricao: '', ano: '', fundo: '', serie: '', temporada: 0, episodio: 0 }));
  }

  // ---- Texto simples (.txt) ----
  /* Entende listas escritas à mão, um canal por linha ou nome e link em linhas seguidas:
       Globo News, https://...m3u8          Nome | https://...      https://... Nome
       Nome do canal
       https://...
     Linhas como "[Esportes]", "== Esportes ==", "# Esportes", "Categoria: Esportes" ou "Esportes:" viram categoria.
     Se a linha tiver também um link de imagem (.png, .jpg...), ele vira o logo. */
  const RE_URL = /(?:https?|rtmp|rtsp):\/\/[^\s"'<>|,;]+/gi;
  const ehImagem = (u) => /\.(png|jpe?g|gif|webp|svg|ico)(\?|$)/i.test(u);
  const limparNome = (s) => s.replace(/^\s*(?:\d+\s*[.)\-:]\s+)?[\s\-–—:;,|=>*•#]*/, '').replace(/[\s\-–—:;,|=<>*•]+$/, '').replace(/^["']|["']$/g, '').trim();

  function categoriaDaLinha(l) {
    let m;
    if ((m = /^\[(.+)\]$/.exec(l)) || (m = /^=+\s*(.+?)\s*=+$/.exec(l)) || (m = /^-{2,}\s*(.+?)\s*-{2,}$/.exec(l))
      || (m = /^#+\s*(.+)$/.exec(l)) || (m = /^(?:categoria|category|grupo|group|genero|gênero)\s*[:=]\s*(.+)$/i.exec(l))
      || (m = /^(.+?):$/.exec(l))) return m[1].trim();
    return '';
  }

  function itensDoTexto(texto) {
    const itens = [];
    let grupo = '', nomePendente = '';
    for (const bruta of texto.split(/\r?\n/)) {
      const l = bruta.trim();
      if (!l || /^\/\//.test(l)) continue;
      const urls = l.match(RE_URL) || [];
      const video = urls.find((u) => !ehImagem(u));
      if (!video) {
        const cat = categoriaDaLinha(l);
        if (cat) { grupo = cat; nomePendente = ''; continue; }
        if (urls.length) continue; // linha só com imagem
        if (nomePendente) grupo = nomePendente; // duas linhas de texto seguidas: a primeira era categoria
        nomePendente = limparNome(l);
        continue;
      }
      let resto = l;
      urls.forEach((u) => { resto = resto.replace(u, ' '); });
      const nome = limparNome(resto) || nomePendente || nomeDoArquivo(video) || 'Canal ' + (itens.length + 1);
      nomePendente = '';
      itens.push({ nome, url: video.replace(/[.)\]]+$/, ''), logo: urls.find(ehImagem) || '', grupo, numero: 0, tvgId: '', descricao: '', ano: '', fundo: '', serie: '', temporada: 0, episodio: 0 });
    }
    return itens;
  }

  // ---- Página de site (HTML) ----
  const EXT_VIDEO = /\.(m3u8|mp4|webm|mkv|mov|ts|mpd)(\?[^"'\s<>]*)?$/i;
  const EXT_LISTA = /\.m3u(\?[^"'\s<>]*)?$/i;
  const ehHtml = (t) => /^<!doctype html|^<html|<head[\s>]|<body[\s>]/i.test(t.slice(0, 2000));
  const semTags = (s) => s.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  const nomeDoArquivo = (u) => decodeURIComponent(u.split('?')[0].split('/').pop() || '').replace(/\.[a-z0-9]+$/i, '').replace(/[_\-.]+/g, ' ').trim();

  // Procura no HTML links diretos de vídeo e de listas .m3u (em <a>, <video>, <source>, meta og:video e no texto/scripts)
  async function itensDoHtml(html, base) {
    const tituloPag = semTags((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || '') || 'Site';
    const achados = new Map();
    const abs = (h) => { try { return new URL(h.replace(/&amp;/g, '&').replace(/\\\//g, '/'), base).href; } catch { return ''; } };
    const anotar = (href, nome) => {
      const u = abs(href);
      if (!/^https?:/i.test(u) || !(EXT_VIDEO.test(u) || EXT_LISTA.test(u))) return;
      if (!achados.has(u) || (nome && !achados.get(u))) achados.set(u, nome || '');
    };
    let m;
    const reA = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    while ((m = reA.exec(html))) anotar(m[1], semTags(m[2]));
    const reSrc = /<(?:video|source)\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi;
    while ((m = reSrc.exec(html))) anotar(m[1], '');
    const reOg = /<meta\b[^>]*property\s*=\s*["']og:video(?::url|:secure_url)?["'][^>]*content\s*=\s*["']([^"']+)["']/gi;
    while ((m = reOg.exec(html))) anotar(m[1], '');
    const reSolto = /https?:(?:\/|\\\/){2}[^"'\s<>()]+?\.(?:m3u8?|mp4|webm|mkv|mov|mpd)(?:\?[^"'\s<>()]*)?(?=["'\s<>()]|$)/gi;
    while ((m = reSolto.exec(html))) anotar(m[0], '');

    const itens = [];
    for (const [url, nome] of achados) {
      if (EXT_LISTA.test(url) && itens.length < 60000) {
        // link para uma lista .m3u dentro da página: abre a lista e junta os canais
        try {
          const t = await baixarComProxy(url);
          if (/#EXTINF/i.test(t)) { itensDoM3u(t).forEach((i) => itens.push({ ...i, grupo: i.grupo || nome || tituloPag })); continue; }
        } catch { /* lista fora do ar: ignora */ }
        continue;
      }
      itens.push({ nome: nome || nomeDoArquivo(url) || 'Vídeo ' + (itens.length + 1), url, logo: '', grupo: tituloPag, numero: 0, tvgId: '', descricao: '', ano: '', fundo: '', serie: '', temporada: 0, episodio: 0 });
    }
    return itens;
  }

  // ---- Converte a lista crua para a seção escolhida ----
  function comoTv(itens) {
    const cats = {}, aoVivo = [];
    itens.forEach((i, n) => {
      const g = i.grupo || 'Canais';
      if (!cats[g]) { cats[g] = { categoria: g, canais: [] }; aoVivo.push(cats[g]); }
      cats[g].canais.push({ numero: i.numero || n + 1, nome: i.nome || 'Canal ' + (n + 1), logo: i.logo, fundo: i.fundo || '', url: i.url, embed: !!i.embed, tvgId: i.tvgId || '' });
    });
    return { aoVivo, filmes: [], series: [] };
  }

  function comoFilmes(itens) {
    return {
      aoVivo: [], series: [],
      filmes: itens.map((i, n) => ({ titulo: i.nome || 'Filme ' + (n + 1), genero: i.grupo, capa: i.logo, fundo: i.fundo, descricao: i.descricao, ano: i.ano, url: i.url, embed: !!i.embed }))
    };
  }

  function comoSeries(itens) {
    const series = {}, ordem = [];
    itens.forEach((i, n) => {
      const m = i.nome.match(/^(.*?)[\s\-_.|]*S(\d{1,2})\s*E(\d{1,3})/i) || i.nome.match(/^(.*?)[\s\-_.|]*(\d{1,2})x(\d{1,3})/i);
      const grupoUtil = i.grupo && !/^(outros|geral|series|séries|undefined)$/i.test(i.grupo) ? i.grupo : '';
      const nomeSerie = (i.serie || (m && m[1].trim()) || grupoUtil || i.nome || 'Série').trim();
      const temp = i.temporada || (m ? parseInt(m[2], 10) : 1);
      if (!series[nomeSerie]) { series[nomeSerie] = { titulo: nomeSerie, genero: grupoUtil && grupoUtil !== nomeSerie ? grupoUtil : '', capa: i.logo, fundo: i.fundo, descricao: '', ano: i.ano, temporadas: {} }; ordem.push(nomeSerie); }
      const s = series[nomeSerie];
      if (!s.temporadas[temp]) s.temporadas[temp] = { numero: temp, episodios: [] };
      const lista = s.temporadas[temp].episodios;
      const ep = i.episodio || (m ? parseInt(m[3], 10) : lista.length + 1);
      lista.push({ numero: ep, titulo: i.nome || 'Episódio ' + ep, url: i.url, embed: !!i.embed });
    });
    return {
      aoVivo: [], filmes: [],
      series: ordem.map((k) => {
        const s = series[k];
        return { ...s, temporadas: Object.values(s.temporadas).sort((a, b) => a.numero - b.numero).map((t) => ({ ...t, episodios: t.episodios.sort((a, b) => a.numero - b.numero) })) };
      })
    };
  }

  function explicarErro(e, url) {
    if (/^http:/i.test(url) && location.protocol === 'https:') return 'O link começa com http://, que o navegador bloqueia em sites https (como o GitHub Pages). No APK vai funcionar.';
    if (e.tempo) return 'O servidor demorou demais para responder. Tente de novo mais tarde.';
    if (e.rede) return noApp()
      ? 'Não consegui acessar o link. Confira a internet da TV box e se o link está certo e no ar.'
      : 'O servidor não deixou o app ler este link pelo navegador, ou está fora do ar. No APK esse bloqueio não existe. Para testar no PC, rode "node servidor.js" e abra http://localhost:8080.';
    if (e.http) return 'O servidor respondeu com erro (HTTP ' + e.http + '). Confira se o link está certo.';
    return e.message;
  }

  /* Lê o link e devolve { dados, total } já separado na seção pedida.
     tipo: 'tv' | 'filmes' | 'series'                                             */
  // Aceita o link colado como na documentação de APIs: "GET https://..." (ou com aspas/espaços)
  function limparLink(url) {
    return String(url || '').trim().replace(/^(GET|POST)\s+/i, '').replace(/^["'<]+|["'>]+$/g, '').trim();
  }

  async function ler(url, tipo) {
    url = limparLink(url);
    let texto;
    try { texto = await baixarComProxy(url); }
    catch (e) { throw new Error(explicarErro(e, url)); }
    return interpretar(texto, url, tipo);
  }

  // Lê o conteúdo de um arquivo escolhido no aparelho (.txt, .m3u, .json)
  function lerTexto(texto, tipo) { return interpretar(texto, location.href, tipo); }

  /* Tira o JSON de dentro de respostas de API que não são JSON puro:
     callback({...});   )]}',\n{...}   while(1);{...}   "{\"a\":1}" (JSON em texto)   um objeto JSON por linha */
  function extrairJson(t) {
    let s = t.replace(/^\)\]\}'?,?\s*/, '').replace(/^(while\s*\(1\)\s*;|for\s*\(;;\)\s*;)\s*/, '');
    const jsonp = /^[\w$.]+\s*\(\s*([\[{][\s\S]*[\]}])\s*\)\s*;?$/.exec(s);
    if (jsonp) s = jsonp[1];
    try {
      let v = JSON.parse(s);
      if (typeof v === 'string' && /^\s*[\[{]/.test(v)) v = JSON.parse(v);
      return v;
    } catch { /* tenta um JSON por linha */ }
    const linhas = s.split(/\r?\n/).filter((l) => l.trim());
    if (linhas.length > 1 && linhas.every((l) => /^\s*[\[{]/.test(l))) {
      try { return linhas.map((l) => JSON.parse(l)); } catch { /* não é JSON */ }
    }
    return undefined;
  }

  async function interpretar(texto, url, tipo) {
    baseAtual = /^https?:/i.test(url) ? url : '';
    let itens, guia = [];
    const t = String(texto || '').replace(/^\uFEFF/, '').trim();
    if (t.startsWith('#EXTM3U') || /#EXTINF/i.test(t.slice(0, 5000))) {
      itens = itensDoM3u(t);
      guia = M3U.linkGuia(t);
    } else if (ehHtml(t)) {
      itens = await itensDoHtml(t, url);
      if (!itens.length) throw new Error('Li a página do site, mas não achei links diretos de vídeo (.m3u8, .mp4) nem listas .m3u nela. Players embutidos ou vídeos carregados por script não são lidos.');
    } else {
      const json = extrairJson(t);
      if (!json || typeof json !== 'object') {
        itens = itensDoTexto(t);
        if (!itens.length) {
          if (/^[\[{"]/.test(t)) throw new Error('O conteúdo parece JSON, mas está com erro de formatação e não tem links que eu consiga ler.');
          const inicio = t.slice(0, 80).replace(/\s+/g, ' ');
          throw new Error('Não achei links de vídeo (http...) nessa resposta. Ela não é uma lista .m3u, um JSON nem um texto com links. Começo: "' + inicio + '"');
        }
      } else {
        // Formato do dados/conteudo.json (aoVivo/filmes/series com temporadas). Outros JSON passam pelo leitor genérico.
        const formatoProprio = !Array.isArray(json) && (
          (Array.isArray(json.aoVivo) && json.aoVivo.some((c) => c && Array.isArray(c.canais))) ||
          (Array.isArray(json.filmes) && json.filmes.some((f) => f && f.titulo && f.url)) ||
          (Array.isArray(json.series) && json.series.some((x) => x && Array.isArray(x.temporadas))));
        if (formatoProprio) {
          const d = { aoVivo: json.aoVivo || [], filmes: json.filmes || [], series: json.series || [] };
          const total = d.aoVivo.reduce((n, c) => n + (c.canais || []).length, 0) + d.filmes.length + d.series.length;
          return { dados: d, total };
        }
        itens = itensDoJson(json);
        if (!itens.length) throw new Error('Li o JSON da API, mas não achei links de vídeo nele. Recebi ' + resumoJson(json) + '.');
      }
    }
    if (!itens.length) throw new Error('Li a lista, mas não encontrei nenhum item com link de vídeo.');
    let dados;
    if (tipo === 'site') {
      // Site: transmissões (.m3u8 / listas) vão para Canais; arquivos de vídeo (.mp4...) vão para Filmes
      const arquivo = (i) => /\.(mp4|webm|mkv|mov)(\?|$)/i.test(i.url);
      dados = { ...comoTv(itens.filter((i) => !arquivo(i))), filmes: comoFilmes(itens.filter(arquivo)).filmes };
    } else dados = tipo === 'filmes' ? comoFilmes(itens) : tipo === 'series' ? comoSeries(itens) : comoTv(itens);
    const total = tipo === 'series' ? dados.series.length : itens.length;
    return { dados, total, guia };
  }

  return { ler, lerTexto, baixar, limparLink };
})();
