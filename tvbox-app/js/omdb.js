/* OMDb — ficha do filme (idioma, duração, nota, capa) para saber se há dublagem em português.
   A OMDb não tem vídeo. Uma consulta por título, guardada no aparelho. */
window.OMDB = (function () {
  const API = 'https://www.omdbapi.com/';
  const PREFIXO = 'clictv:';
  const CHAVE_PADRAO = '514b01aa';
  const ler = (k, p) => { try { const v = localStorage.getItem(PREFIXO + k); return v === null ? p : JSON.parse(v); } catch { return p; } };
  const gravar = (k, v) => { try { localStorage.setItem(PREFIXO + k, JSON.stringify(v)); } catch {} };

  function chaveSalva() { return ler('omdbKey', ''); }
  function chave() { return chaveSalva() || CHAVE_PADRAO; }
  function definir(k) { gravar('omdbKey', (k || '').trim()); }

  function limpar(titulo) {
    let ano = '';
    const m = String(titulo || '').match(/\((19|20)\d{2}\)/);
    if (m) ano = m[0].slice(1, 5);
    const t = String(titulo || '')
      .replace(/\[.*?\]|\(.*?\)/g, ' ')
      .replace(/\b(dublado|legendado|dual|nacional|4k|uhd|fhd|hd|sd|1080p|720p)\b/gi, ' ')
      .replace(/\s+/g, ' ').trim();
    return { t, ano };
  }

  function portugues(idioma) { return /portuguese|portugu[eê]s/i.test(idioma || ''); }

  async function pedir(params, k) {
    const url = new URL(API);
    url.searchParams.set('apikey', k || chave());
    url.searchParams.set('plot', 'short');
    Object.entries(params).forEach(([n, v]) => { if (v) url.searchParams.set(n, v); });
    const r = await fetch(url);
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.Response === 'False') throw new Error(j.Error || ('HTTP ' + r.status));
    return j;
  }

  async function testar(k) {
    try { await pedir({ i: 'tt3896198' }, k); return { ok: true }; }
    catch (e) { return { ok: false, erro: /Invalid API key/i.test(e.message) ? 'A OMDb não aceitou essa chave. Gere outra em omdbapi.com.' : 'Não consegui falar com a OMDb (' + e.message + ').' }; }
  }

  function fichaDe(d) {
    const idioma = d.Language && d.Language !== 'N/A' ? d.Language : '';
    const genero = d.Genre && d.Genre !== 'N/A' ? d.Genre.split(',')[0].trim() : '';
    return {
      imdb: d.imdbID || '',
      idioma,
      dublado: portugues(idioma),
      duracao: d.Runtime && d.Runtime !== 'N/A' ? d.Runtime : '',
      genero,
      capa: d.Poster && d.Poster !== 'N/A' ? d.Poster : '',
      descricao: d.Plot && d.Plot !== 'N/A' ? d.Plot : '',
      ano: d.Year && d.Year !== 'N/A' ? String(d.Year).slice(0, 4) : '',
      nota: d.imdbRating && d.imdbRating !== 'N/A' ? d.imdbRating : ''
    };
  }

  async function completar(item) {
    if (!item || !item.titulo) return false;
    const cache = ler('omdbCache', {});
    const k = (item.imdb || '') + '|' + item.tipo + '|' + item.titulo + '|' + (item.ano || '');
    let info = cache[k];
    if (!info) {
      const { t, ano } = limpar(item.titulo);
      const anoBusca = item.ano || ano;
      const tipo = item.tipo === 'serie' ? 'series' : 'movie';
      const d = item.imdb
        ? await pedir({ i: item.imdb })
        : await pedir({ t, y: anoBusca, type: tipo });
      info = fichaDe(d);
      cache[k] = info;
      gravar('omdbCache', cache);
    }
    let mudou = false;
    if (info.idioma && item.idioma !== info.idioma) { item.idioma = info.idioma; item.dublado = !!info.dublado; mudou = true; }
    if (info.imdb && !item.imdb) { item.imdb = info.imdb; mudou = true; }
    ['duracao', 'genero', 'capa', 'descricao', 'ano', 'nota'].forEach((c) => {
      if (info[c] && !item[c]) { item[c] = info[c]; mudou = true; }
    });
    return mudou;
  }

  function limparCache() { gravar('omdbCache', {}); }

  return { chave, chaveSalva, definir, testar, completar, limparCache, portugues };
})();
