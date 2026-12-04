/* Catálogo de Filmes e Séries montado pelo TMDB, tocando por um link-modelo de embed.
   Em Ajustes, o link de Filmes/Séries com {id} vira um modelo:
     Filmes: https://vidsrc.mov/embed/movie/{id}
     Séries: https://vidsrc.mov/embed/tv/{id}/{season}/{ep}
   {id} = número do TMDB · {season} = temporada · {ep} = episódio.
   Vários modelos separados por espaço: se o primeiro não tocar, o player tenta o próximo.
   A lista (em alta, populares, mais bem avaliados) fica guardada no aparelho por 6 horas;
   as temporadas e episódios de cada série são buscados quando ela é aberta.           */
window.Catalogo = (function () {
  const PREFIXO = 'clictv:';
  const VALIDADE = 6 * 3600e3;
  const ler = (k, p) => { try { const v = localStorage.getItem(PREFIXO + k); return v === null ? p : JSON.parse(v); } catch { return p; } };
  const gravar = (k, v) => { try { localStorage.setItem(PREFIXO + k, JSON.stringify(v)); } catch {} };

  const ehModelo = (link) => /\{(id|tmdb|tmdb_id)\}/i.test(link || '');
  function preencher(modelo, v) {
    return modelo.replace(/\{(id|tmdb|tmdb_id)\}/gi, v.id).replace(/\{(season|temporada|s)\}/gi, v.season || 1).replace(/\{(ep|episode|episodio|e)\}/gi, v.ep || 1);
  }
  // Primeiro modelo vira o link principal; os outros, alternativas automáticas
  function links(modelos, v) {
    const todos = modelos.map((m) => preencher(m, v));
    return { url: todos[0], embed: true, alternativas: todos.slice(1).map((url) => ({ url, embed: true })) };
  }

  const LISTAS = {
    filme: [['/trending/movie/week', 2], ['/movie/popular', 3], ['/movie/now_playing', 1], ['/movie/top_rated', 2]],
    serie: [['/trending/tv/week', 2], ['/tv/popular', 3], ['/tv/on_the_air', 1], ['/tv/top_rated', 2]]
  };

  async function baixarLista(tipo) {
    const chaveCache = 'catalogo:' + tipo;
    const cache = ler(chaveCache, null);
    if (cache && Date.now() - cache.quando < VALIDADE && cache.itens && cache.itens.length) return cache.itens;
    const pedidos = [];
    LISTAS[tipo].forEach(([caminho, paginas]) => { for (let p = 1; p <= paginas; p++) pedidos.push(TMDB.pedir(caminho, { page: p, region: 'BR' })); });
    const res = await Promise.allSettled(pedidos);
    const ok = res.filter((r) => r.status === 'fulfilled').map((r) => r.value);
    if (!ok.length) {
      const erro = res.find((r) => r.status === 'rejected');
      throw new Error('Não consegui buscar a lista no TMDB' + (erro ? ' (' + erro.reason.message + ')' : '') + '.');
    }
    const g = await TMDB.carregarGeneros().catch(() => ({ filme: {}, serie: {} }));
    const vistos = new Set(), itens = [];
    ok.forEach((pag) => (pag.results || []).forEach((r) => {
      if (!r || vistos.has(r.id) || r.adult || !r.poster_path) return;
      vistos.add(r.id);
      const data = r.release_date || r.first_air_date || '';
      itens.push({
        tmdbId: r.id,
        titulo: r.title || r.name || '',
        ano: data ? Number(data.slice(0, 4)) : '',
        genero: (r.genre_ids || []).map((id) => g[tipo][id]).filter(Boolean)[0] || '',
        capa: TMDB.imagem(r.poster_path, 'w342'),
        fundo: TMDB.imagem(r.backdrop_path, 'w1280'),
        descricao: r.overview || '',
        nota: r.vote_average ? Math.round(r.vote_average * 10) / 10 : ''
      });
    }));
    gravar(chaveCache, { quando: Date.now(), itens });
    return itens;
  }

  async function filmes(modelos) {
    const itens = await baixarLista('filme');
    return itens.map((i) => ({ ...i, ...links(modelos, { id: i.tmdbId }) }));
  }

  async function series(modelos) {
    const itens = await baixarLista('serie');
    // temporadas ficam vazias até abrir a série (ver carregarTemporadas)
    return itens.map((i) => ({ ...i, temporadas: [], modelos, tmdbSerie: true }));
  }

  /* Busca temporadas e episódios de uma série do catálogo. Devolve [{numero, episodios:[...]}] */
  async function carregarTemporadas(serie) {
    const d = await TMDB.pedir('/tv/' + serie.tmdbId);
    return (d.seasons || [])
      .filter((t) => t.season_number > 0 && t.episode_count > 0)
      .map((t) => ({
        numero: t.season_number,
        tmdb: true,
        episodios: Array.from({ length: t.episode_count }, (_, n) => ({
          numero: n + 1,
          titulo: 'Episódio ' + (n + 1),
          ...links(serie.modelos, { id: serie.tmdbId, season: t.season_number, ep: n + 1 })
        }))
      }));
  }

  /* Nomes dos episódios de uma temporada (opcional, só para mostrar) */
  async function nomesEpisodios(serie, temporada) {
    const d = await TMDB.pedir('/tv/' + serie.tmdbId + '/season/' + temporada.numero);
    const nomes = {};
    (d.episodes || []).forEach((e) => { if (e.name) nomes[e.episode_number] = e.name; });
    return nomes;
  }

  function limparCache() { gravar('catalogo:filme', null); gravar('catalogo:serie', null); }

  return { ehModelo, filmes, series, carregarTemporadas, nomesEpisodios, limparCache };
})();
