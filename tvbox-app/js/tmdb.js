/* TMDB — busca capa, fundo, sinopse, ano, gênero e nota dos filmes e séries cadastrados.
   O TMDB só fornece informações (não tem vídeos). A chave é gratuita: themoviedb.org → Configurações → API.
   Aceita a "Chave da API" (v3) ou o "Token de leitura" (v4, começa com eyJ).
   Nunca substitui o que você já preencheu no conteudo.json ou no botão +.            */
window.TMDB = (function () {
  const API = 'https://api.themoviedb.org/3';
  const IMG = 'https://image.tmdb.org/t/p/';
  const PREFIXO = 'clictv:';
  const ler = (k, p) => { try { const v = localStorage.getItem(PREFIXO + k); return v === null ? p : JSON.parse(v); } catch { return p; } };
  const gravar = (k, v) => { try { localStorage.setItem(PREFIXO + k, JSON.stringify(v)); } catch {} };

  let generos = null; // { filme: {id: nome}, serie: {...} }

  // Chave padrão do app (usada quando você não salvou uma sua em Ajustes)
  const CHAVE_PADRAO = '0682607397d5628660b307d20446a1dd';
  function chaveSalva() { return ler('tmdbKey', ''); }
  function chave() { return chaveSalva() || CHAVE_PADRAO; }
  function definir(k) { gravar('tmdbKey', (k || '').trim()); }

  async function pedir(caminho, params = {}, k = chave()) {
    const url = new URL(API + caminho);
    const headers = { accept: 'application/json' };
    if (/^eyJ/.test(k)) headers.Authorization = 'Bearer ' + k; else url.searchParams.set('api_key', k);
    url.searchParams.set('language', 'pt-BR');
    Object.entries(params).forEach(([n, v]) => { if (v !== undefined && v !== '') url.searchParams.set(n, v); });
    const r = await fetch(url, { headers });
    if (!r.ok) throw new Error(r.status === 401 ? 'chave inválida' : 'HTTP ' + r.status);
    return r.json();
  }

  async function testar(k) {
    try { await pedir('/genre/movie/list', {}, k); return { ok: true }; }
    catch (e) { return { ok: false, erro: e.message === 'chave inválida' ? 'A chave não foi aceita pelo TMDB. Confira se copiou inteira.' : 'Não consegui falar com o TMDB (' + e.message + ').' }; }
  }

  async function carregarGeneros() {
    if (generos) return generos;
    const [f, s] = await Promise.all([pedir('/genre/movie/list'), pedir('/genre/tv/list')]);
    const mapa = (l) => Object.fromEntries((l.genres || []).map((g) => [g.id, g.name]));
    generos = { filme: mapa(f), serie: mapa(s) };
    return generos;
  }

  // Limpa o título para buscar melhor: tira [Exemplo], (2024), S01E02, "Dublado", "HD"...
  function limpar(titulo) {
    let ano = '';
    const m = String(titulo).match(/\((19|20)\d{2}\)/);
    if (m) ano = m[0].slice(1, 5);
    const t = String(titulo)
      .replace(/\[.*?\]|\(.*?\)/g, ' ')
      .replace(/S\d{1,2}\s*E\d{1,3}.*$/i, ' ')
      .replace(/\b(dublado|legendado|dual|nacional|4k|uhd|fhd|hd|sd|1080p|720p)\b/gi, ' ')
      .replace(/[-_.|]+$/g, ' ')
      .replace(/\s+/g, ' ').trim();
    return { t, ano };
  }

  async function buscar(item) {
    const { t, ano } = limpar(item.titulo);
    if (!t) return 0;
    const anoBusca = item.ano || ano;
    const ehSerie = item.tipo === 'serie';
    const params = { query: t, include_adult: 'false' };
    if (anoBusca) params[ehSerie ? 'first_air_date_year' : 'year'] = anoBusca;
    let res = await pedir(ehSerie ? '/search/tv' : '/search/movie', params);
    if (!res.results.length && anoBusca) { delete params.year; delete params.first_air_date_year; res = await pedir(ehSerie ? '/search/tv' : '/search/movie', params); }
    const r = res.results[0];
    if (!r) return 0;
    const g = await carregarGeneros();
    const data = r.release_date || r.first_air_date || '';
    return {
      capa: r.poster_path ? IMG + 'w342' + r.poster_path : '',
      fundo: r.backdrop_path ? IMG + 'w1280' + r.backdrop_path : '',
      descricao: r.overview || '',
      ano: data ? Number(data.slice(0, 4)) : '',
      genero: (r.genre_ids || []).map((id) => g[ehSerie ? 'serie' : 'filme'][id]).filter(Boolean)[0] || '',
      nota: r.vote_average ? Math.round(r.vote_average * 10) / 10 : ''
    };
  }

  function aplicar(item, info) {
    let mudou = false;
    ['capa', 'fundo', 'descricao', 'ano', 'genero', 'nota'].forEach((c) => {
      if (info[c] && !item[c]) { item[c] = info[c]; mudou = true; }
    });
    return mudou;
  }

  /* Completa os itens. aoAtualizar(item) é chamado para cada item que ganhou informação.
     Resultados ficam guardados no aparelho para não buscar de novo.                    */
  let rodada = 0;
  async function enriquecer(itens, aoAtualizar) {
    if (!chave()) return;
    const minha = ++rodada;
    const cache = ler('tmdbCache', {});
    const fila = itens.filter((i) => i && i.titulo && (!i.capa || !i.descricao));
    let salvar = false;

    const proximo = async () => {
      while (fila.length && minha === rodada) {
        const item = fila.shift();
        const k = item.tipo + '|' + item.titulo + '|' + (item.ano || '');
        let info = cache[k];
        if (info === undefined) {
          try { info = await buscar(item); } catch (e) { if (/inválida/.test(e.message)) { fila.length = 0; return; } continue; }
          cache[k] = info; salvar = true;
        }
        if (info && aplicar(item, info)) aoAtualizar(item);
      }
    };
    await Promise.all([proximo(), proximo(), proximo(), proximo()]); // 4 buscas por vez
    if (salvar) {
      const chaves = Object.keys(cache);
      if (chaves.length > 400) chaves.slice(0, chaves.length - 250).forEach((c) => delete cache[c]);
      gravar('tmdbCache', cache);
    }
  }

  function limparCache() { gravar('tmdbCache', {}); }

  const imagem = (caminho, tam) => (caminho ? IMG + tam + caminho : '');
  return { chave, chaveSalva, definir, testar, enriquecer, limparCache, pedir, carregarGeneros, imagem };
})();
