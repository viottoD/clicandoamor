/* Leitor das "Minhas fontes" (Ajustes): um link para TV ao vivo, um para Filmes e um para Séries.
   Aceita:
     - lista .m3u / .m3u8 (formato IPTV padrão)
     - JSON (API) com uma lista de itens, usando nomes de campo comuns:
         nome/name/title/titulo · url/link/stream/src/file · logo/poster/capa/image/icon
         categoria/category/group/genero/genre · descricao/description/overview/sinopse · ano/year
         séries: serie/series/show · temporada/season · episodio/episode
     - JSON no mesmo formato do dados/conteudo.json (aoVivo / filmes / series)
   Tudo que vier do link de Filmes vira filme, do link de Séries vira série, e assim por diante. */
window.Fontes = (function () {
  /* Baixa um texto. Usa XMLHttpRequest porque, dentro do APK (arquivos locais),
     o fetch() não lê arquivos do próprio app, e o XHR lê. No APK também não há bloqueio CORS. */
  function baixar(url, tempo = 30000) {
    return new Promise((ok, falha) => {
      const x = new XMLHttpRequest();
      x.open('GET', url, true);
      x.timeout = tempo;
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
    logo: ['logo', 'poster', 'capa', 'image', 'imagem', 'icon', 'thumbnail', 'thumb', 'cover', 'stream_icon'],
    grupo: ['categoria', 'category', 'group', 'grupo', 'group_title', 'genero', 'gênero', 'genre'],
    descricao: ['descricao', 'descrição', 'description', 'overview', 'sinopse', 'plot'],
    ano: ['ano', 'year', 'release_year'],
    fundo: ['fundo', 'backdrop', 'background', 'banner'],
    serie: ['serie', 'série', 'series', 'show', 'series_name'],
    temporada: ['temporada', 'season', 'season_number'],
    episodio: ['episodio', 'episódio', 'episode', 'episode_number', 'ep']
  };
  const LISTAS = ['data', 'items', 'itens', 'results', 'list', 'lista', 'channels', 'canais', 'movies', 'filmes', 'series', 'séries', 'streams', 'videos', 'episodes', 'episodios'];

  function pegar(obj, campo) {
    for (const k of CAMPOS[campo]) {
      const v = obj[k];
      if (v !== undefined && v !== null && v !== '') return typeof v === 'object' ? (v.url || v.name || '') : v;
    }
    return '';
  }

  function acharLista(json) {
    if (Array.isArray(json)) return json;
    if (json && typeof json === 'object') {
      for (const k of LISTAS) if (Array.isArray(json[k])) return json[k];
      const primeira = Object.values(json).find(Array.isArray);
      if (primeira) return primeira;
      // objeto de objetos: { "id1": {...}, "id2": {...} }
      const vals = Object.values(json);
      if (vals.length && vals.every((v) => v && typeof v === 'object')) return vals;
    }
    return [];
  }

  function itensDoJson(json) {
    return acharLista(json).filter((o) => o && typeof o === 'object').map((o) => ({
      nome: String(pegar(o, 'nome') || '').trim(),
      url: String(pegar(o, 'url') || '').trim(),
      logo: String(pegar(o, 'logo') || ''),
      grupo: String(pegar(o, 'grupo') || ''),
      descricao: String(pegar(o, 'descricao') || ''),
      ano: pegar(o, 'ano'),
      fundo: String(pegar(o, 'fundo') || ''),
      serie: String(pegar(o, 'serie') || ''),
      temporada: parseInt(pegar(o, 'temporada'), 10) || 0,
      episodio: parseInt(pegar(o, 'episodio'), 10) || 0
    })).filter((i) => i.url);
  }

  function itensDoM3u(texto) {
    return M3U.itens(texto).map((i) => ({ ...i, descricao: '', ano: '', fundo: '', serie: '', temporada: 0, episodio: 0 }));
  }

  // ---- Converte a lista crua para a seção escolhida ----
  function comoTv(itens) {
    const cats = {}, aoVivo = [];
    itens.forEach((i, n) => {
      const g = i.grupo || 'Canais';
      if (!cats[g]) { cats[g] = { categoria: g, canais: [] }; aoVivo.push(cats[g]); }
      cats[g].canais.push({ numero: i.numero || n + 1, nome: i.nome || 'Canal ' + (n + 1), logo: i.logo, url: i.url });
    });
    return { aoVivo, filmes: [], series: [] };
  }

  function comoFilmes(itens) {
    return {
      aoVivo: [], series: [],
      filmes: itens.map((i, n) => ({ titulo: i.nome || 'Filme ' + (n + 1), genero: i.grupo, capa: i.logo, fundo: i.fundo, descricao: i.descricao, ano: i.ano, url: i.url }))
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
      lista.push({ numero: ep, titulo: i.nome || 'Episódio ' + ep, url: i.url });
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

    let itens;
    const t = texto.trim();
    if (t.startsWith('#EXTM3U') || /#EXTINF/i.test(t.slice(0, 5000))) {
      itens = itensDoM3u(t);
    } else {
      let json;
      try { json = JSON.parse(t); } catch { throw new Error('O link não devolveu uma lista .m3u nem um JSON. Confira se é o link da lista (e não de uma página).'); }
      if (json && (json.aoVivo || json.filmes || json.series)) {
        const d = { aoVivo: json.aoVivo || [], filmes: json.filmes || [], series: json.series || [] };
        const total = d.aoVivo.reduce((n, c) => n + (c.canais || []).length, 0) + d.filmes.length + d.series.length;
        return { dados: d, total };
      }
      itens = itensDoJson(json);
    }
    if (!itens.length) throw new Error('Li o link, mas não encontrei nenhum item com link de vídeo.');
    const dados = tipo === 'filmes' ? comoFilmes(itens) : tipo === 'series' ? comoSeries(itens) : comoTv(itens);
    const total = tipo === 'series' ? dados.series.length : itens.length;
    return { dados, total };
  }

  return { ler, baixar, limparLink };
})();
