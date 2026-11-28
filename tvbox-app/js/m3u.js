/* Converte uma lista .m3u / .m3u8 (formato IPTV padrão) para o formato interno do app.
   Regras de separação pelo group-title:
     - contém "filme" ou "movie"  -> Filmes
     - contém "serie"/"série"     -> Séries (agrupa por nome usando S01E02 no título)
     - resto                      -> Ao Vivo                                           */
window.M3U = (function () {
  function attr(linha, nome) {
    const m = linha.match(new RegExp(nome + '="([^"]*)"', 'i'));
    return m ? m[1].trim() : '';
  }

  function parse(texto) {
    const linhas = texto.split(/\r?\n/);
    const itens = [];
    let atual = null;
    for (const bruta of linhas) {
      const l = bruta.trim();
      if (!l) continue;
      if (l.startsWith('#EXTINF')) {
        const virgula = l.lastIndexOf(',');
        atual = {
          nome: virgula >= 0 ? l.slice(virgula + 1).trim() : 'Sem nome',
          logo: attr(l, 'tvg-logo'),
          grupo: attr(l, 'group-title') || 'Outros',
          numero: parseInt(attr(l, 'tvg-chno'), 10) || null
        };
      } else if (!l.startsWith('#') && atual) {
        atual.url = l;
        itens.push(atual);
        atual = null;
      }
    }
    return organizar(itens);
  }

  function organizar(itens) {
    const dados = { aoVivo: [], filmes: [], series: [] };
    const cats = {};
    const series = {};
    let n = 1;
    for (const it of itens) {
      const g = it.grupo.toLowerCase();
      if (/filme|movie|vod/.test(g)) {
        dados.filmes.push({ titulo: it.nome, genero: it.grupo, capa: it.logo, url: it.url, descricao: '' });
      } else if (/s[eé]rie/.test(g)) {
        const m = it.nome.match(/^(.*?)[\s\-_.]*S(\d{1,2})\s*E(\d{1,3})/i);
        const nomeSerie = m ? m[1].trim() : it.nome;
        const temp = m ? parseInt(m[2], 10) : 1;
        const ep = m ? parseInt(m[3], 10) : 1;
        if (!series[nomeSerie]) series[nomeSerie] = { titulo: nomeSerie, genero: it.grupo, capa: it.logo, descricao: '', temporadas: {} };
        const s = series[nomeSerie];
        if (!s.temporadas[temp]) s.temporadas[temp] = { numero: temp, episodios: [] };
        s.temporadas[temp].episodios.push({ numero: ep, titulo: it.nome, url: it.url });
      } else {
        if (!cats[it.grupo]) { cats[it.grupo] = { categoria: it.grupo, canais: [] }; dados.aoVivo.push(cats[it.grupo]); }
        cats[it.grupo].canais.push({ numero: it.numero || n, nome: it.nome, logo: it.logo, url: it.url });
        n++;
      }
    }
    dados.series = Object.values(series).map(s => ({
      ...s,
      temporadas: Object.values(s.temporadas)
        .sort((a, b) => a.numero - b.numero)
        .map(t => ({ ...t, episodios: t.episodios.sort((a, b) => a.numero - b.numero) }))
    }));
    return dados;
  }

  return { parse };
})();
