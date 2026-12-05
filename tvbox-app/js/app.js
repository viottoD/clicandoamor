/* ClicTV — lógica principal (telas, dados, favoritos, histórico, "meus links") */
window.App = (function () {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const urlCss = (u) => String(u || '').replace(/["'()\\\s]/g, encodeURIComponent);

  // ---------- Armazenamento local (fica salvo no aparelho) ----------
  // Cache em memória: antes a mesma chave era lida e convertida (JSON.parse) uma vez por cartão desenhado.
  const cacheStore = new Map();
  const store = {
    get(k, padrao) {
      if (cacheStore.has(k)) { const c = cacheStore.get(k); return c === null ? padrao : c; }
      let v = null;
      try { const t = localStorage.getItem('clictv:' + k); v = t === null ? null : JSON.parse(t); } catch { v = null; }
      cacheStore.set(k, v);
      return v === null ? padrao : v;
    },
    set(k, v) { cacheStore.set(k, v); try { localStorage.setItem('clictv:' + k, JSON.stringify(v)); } catch {} },
    // Igual a set, mas avisa (lança erro) se o aparelho não tiver espaço
    setOuFalha(k, v) { localStorage.setItem('clictv:' + k, JSON.stringify(v)); cacheStore.set(k, v); }
  };

  const progresso = {
    get(id) { return (store.get('progresso', {})[id] || {}).t || 0; },
    pct(id) { const p = store.get('progresso', {})[id]; return p && p.dur ? Math.min(100, p.t / p.dur * 100) : 0; },
    set(id, t, dur) {
      const p = store.get('progresso', {});
      if (dur && t / dur > 0.95) delete p[id]; else p[id] = { t, dur, quando: Date.now() };
      store.set('progresso', p);
    },
    todos() { return store.get('progresso', {}); }
  };

  const favoritos = {
    tem(id) { return store.get('favoritos', []).includes(id); },
    alternar(id) {
      let f = store.get('favoritos', []);
      if (f.includes(id)) { f = f.filter((x) => x !== id); toast('Removido da Minha lista'); }
      else { f.push(id); toast('Adicionado à Minha lista'); }
      store.set('favoritos', f);
      return f.includes(id);
    },
    todos() { return store.get('favoritos', []); }
  };

  // ---------- Dados ----------
  // MINHAS FONTES — um link para cada seção (lista .m3u ou JSON/API).
  // O usuário cola os links em Ajustes. Para deixar links fixos de fábrica (todos os aparelhos e o APK),
  // preencha aqui. Exemplo gratuito de canais públicos: 'https://iptv-org.github.io/iptv/countries/br.m3u'
  // Vários links no mesmo campo (separados por espaço): se um cair, o app usa o próximo sozinho.
  // Filmes/Séries com {id}: catálogo do TMDB tocando pelo link-modelo (ver js/catalogo.js).
  const FONTES_PADRAO = {
    tv: 'https://reidosembeds.lat/api/channels https://embedtv.my/api/channels',
    filmes: 'https://vidsrc.mov/embed/movie/{id}',
    series: 'https://vidsrc.mov/embed/tv/{id}/{season}/{ep}',
    site: '',
    epg: 'https://embedtv.my/api/epg_all' // guia: XMLTV (.xml / .xml.gz) ou JSON de API
  };
  const NOMES_FONTE = { tv: 'TV ao vivo', filmes: 'Filmes', series: 'Séries', site: 'Site' };
  const VERSAO_FONTES = 2;
  function fontes() {
    const f = { ...FONTES_PADRAO, ...store.get('fontes', {}) };
    const antiga = store.get('fonteUrl', ''); // lista única da versão anterior
    if (antiga && !store.get('fontes', null)) f.tv = antiga;
    // Quem já tinha salvo Ajustes antes dos links padrão novos: campos vazios (ou o link antigo) ganham os padrões
    if (store.get('fontesVersao', 0) < VERSAO_FONTES) {
      const salvas = store.get('fontes', null);
      if (salvas) {
        ['tv', 'filmes', 'series', 'epg'].forEach((k) => {
          if (!salvas[k] || (k === 'tv' && salvas[k] === 'https://reidosembeds.lat/api/channels')) f[k] = FONTES_PADRAO[k];
        });
        store.set('fontes', f);
      }
      store.set('fontesVersao', VERSAO_FONTES);
    }
    return f;
  }
  const separarLinks = (v) => String(v || '').split(/[\s,;]+/).map((u) => Fontes.limparLink(u)).filter(Boolean);

  // Chave para achar o mesmo canal em fontes diferentes: id do canal (ou o nome, sem acento/HD)
  const chaveCanal = (c) => (c.tvgId ? 'id:' + EPG.norm(c.tvgId) : '') || 'nome:' + EPG.norm(c.nome);
  /* Junta as fontes de TV na ordem: a 1ª que funcionar manda; canais repetidos nas outras viram
     link reserva (alternativas) e canais que só existem nas outras entram na lista. */
  function juntarTv(listas) {
    const saida = [], cats = {}, porChave = {};
    listas.forEach((d) => (d.aoVivo || []).forEach((cat) => (cat.canais || []).forEach((c) => {
      const k = chaveCanal(c);
      const nomeK = 'nome:' + EPG.norm(c.nome);
      const existente = porChave[k] || porChave[nomeK];
      if (existente) {
        if (existente.url !== c.url) (existente.alternativas = existente.alternativas || []).push({ url: c.url, embed: !!c.embed });
        return;
      }
      if (!cats[cat.categoria]) { cats[cat.categoria] = { categoria: cat.categoria, canais: [] }; saida.push(cats[cat.categoria]); }
      const novo = { ...c };
      cats[cat.categoria].canais.push(novo);
      porChave[k] = novo; porChave[nomeK] = novo;
    })));
    return { aoVivo: saida, filmes: [], series: [] };
  }

  /* Lê um campo de Ajustes (um ou vários links) e devolve { dados, total, guia, detalhe } */
  async function lerCampo(tipo, valor) {
    const links = separarLinks(valor);
    if ((tipo === 'filmes' || tipo === 'series') && links.some(Catalogo.ehModelo)) {
      const modelos = links.filter(Catalogo.ehModelo);
      const itens = tipo === 'filmes' ? await Catalogo.filmes(modelos) : await Catalogo.series(modelos);
      return { dados: { aoVivo: [], filmes: tipo === 'filmes' ? itens : [], series: tipo === 'series' ? itens : [] }, total: itens.length, guia: [], detalhe: ' (catálogo TMDB)' };
    }
    const res = await Promise.allSettled(links.map((l) => Fontes.ler(l, tipo)));
    const ok = res.filter((r) => r.status === 'fulfilled').map((r) => r.value);
    if (!ok.length) throw res[0].reason;
    const guia = ok.flatMap((r) => r.guia || []);
    const detalhe = links.length > 1 ? ' · links: ' + res.map((r, i) => (i + 1) + (r.status === 'fulfilled' ? ' ✓' : ' ✕')).join(', ') : '';
    if (tipo === 'tv') {
      const dados = juntarTv(ok.map((r) => r.dados));
      return { dados, total: dados.aoVivo.reduce((n, c) => n + c.canais.length, 0), guia, detalhe };
    }
    return { dados: ok.map((r) => r.dados).reduce(juntar, { aoVivo: [], filmes: [], series: [] }), total: ok.reduce((n, r) => n + r.total, 0), guia, detalhe };
  }
  const statusFontes = {}; // tv/filmes/series -> { ok, texto }
  const arquivos = () => store.get('arquivos', []); // [{ nome, tipo, texto }] abertos do aparelho
  const statusArquivos = [];
  let tipoArquivo = 'tv';
  let statusGuia = null;     // { ok, texto }
  let guiasDasListas = [];   // links de guia que vieram no cabeçalho das listas .m3u

  let dados = { aoVivo: [], filmes: [], series: [] };
  let canais = [];
  const porId = {};

  async function carregarFonte(url) {
    const texto = await Fontes.baixar(url);
    if (texto.trim().startsWith('#EXTM3U') || /\.m3u8?(\?|$)/i.test(url)) return M3U.parse(texto);
    return JSON.parse(texto);
  }

  // Links adicionados pelo botão "+" (ficam salvos no aparelho)
  function meusLinksComoDados() {
    const d = { aoVivo: [], filmes: [], series: [] };
    const cats = {}, series = {};
    store.get('meusLinks', []).forEach((l) => {
      if (l.tipo === 'canal') {
        const c = l.cat || 'Meus canais';
        if (!cats[c]) { cats[c] = { categoria: c, canais: [] }; d.aoVivo.push(cats[c]); }
        cats[c].canais.push({ numero: '', nome: l.nome, logo: l.img, url: l.url });
      } else if (l.tipo === 'filme') {
        d.filmes.push({ titulo: l.nome, genero: l.cat || '', capa: l.img, url: l.url, descricao: '' });
      } else if (l.tipo === 'episodio') {
        const s = series[l.serie] || (series[l.serie] = { titulo: l.serie, genero: l.cat || '', capa: l.img, descricao: '', temporadas: [] });
        let t = s.temporadas.find((x) => x.numero === l.temp);
        if (!t) { t = { numero: l.temp, episodios: [] }; s.temporadas.push(t); s.temporadas.sort((a, b) => a.numero - b.numero); }
        t.episodios.push({ numero: l.ep, titulo: l.nome, url: l.url });
        t.episodios.sort((a, b) => a.numero - b.numero);
        if (!s.capa && l.img) s.capa = l.img;
      }
    });
    d.series = Object.values(series);
    return d;
  }

  function juntar(a, b) {
    return {
      aoVivo: [...(a.aoVivo || []), ...(b.aoVivo || [])],
      filmes: [...(a.filmes || []), ...(b.filmes || [])],
      series: [...(a.series || []), ...(b.series || [])]
    };
  }

  async function carregarDados() {
    let base = { aoVivo: [], filmes: [], series: [] };
    try { base = await carregarFonte('dados/conteudo.json'); }
    catch (e) { console.warn('conteudo.json não carregado', e); }
    base = juntar(meusLinksComoDados(), base);
    const f = fontes();
    guiasDasListas = [];
    const resultados = await Promise.all(Object.keys(NOMES_FONTE).map(async (tipo) => {
      if (!f[tipo]) { statusFontes[tipo] = null; return null; }
      try {
        const r = await lerCampo(tipo, f[tipo]);
        const um = r.total === 1;
        const unidade = tipo === 'tv' ? (um ? 'canal carregado' : 'canais carregados')
          : tipo === 'filmes' ? (um ? 'filme carregado' : 'filmes carregados')
          : tipo === 'site' ? (um ? 'vídeo encontrado no site' : 'vídeos encontrados no site')
          : (um ? 'série carregada' : 'séries carregadas');
        statusFontes[tipo] = { ok: true, texto: r.total + ' ' + unidade + (r.detalhe || '') };
        if (r.guia && r.guia.length) guiasDasListas.push(...r.guia);
        return r.dados;
      } catch (e) {
        statusFontes[tipo] = { ok: false, texto: e.message };
        return null;
      }
    }));
    resultados.forEach((d) => { if (d) base = juntar(base, d); });
    // Arquivos abertos do aparelho (.txt, .m3u, .json)
    statusArquivos.length = 0;
    for (const [n, a] of arquivos().entries()) {
      try {
        const r = await Fontes.lerTexto(a.texto, a.tipo);
        statusArquivos[n] = { ok: true, texto: r.total + (a.tipo === 'series' ? ' série(s)' : a.tipo === 'filmes' ? ' filme(s)' : ' canal(is)') + ' carregado(s)' };
        if (r.guia && r.guia.length) guiasDasListas.push(...r.guia);
        base = juntar(base, r.dados);
      } catch (e) { statusArquivos[n] = { ok: false, texto: e.message }; }
    }
    const falhas = Object.keys(statusFontes).filter((k) => statusFontes[k] && !statusFontes[k].ok);
    if (falhas.length) toast('Não consegui ler: ' + falhas.map((k) => NOMES_FONTE[k]).join(', ') + '. Veja em Ajustes.');
    // Junta categorias de canais com o mesmo nome (ex.: "Notícias" do arquivo e da lista)
    const porNome = {};
    base.aoVivo = base.aoVivo.filter((c) => {
      const k = String(c.categoria || '').trim().toLowerCase();
      if (porNome[k]) { porNome[k].canais.push(...(c.canais || [])); return false; }
      porNome[k] = c; c.canais = c.canais || []; return true;
    });
    dados = base;
    canais = [];
    Object.keys(porId).forEach((k) => delete porId[k]);
    dados.aoVivo.forEach((cat) => (cat.canais || []).forEach((c) => {
      c.id = 'c:' + c.nome + '|' + c.url; c.categoria = cat.categoria; canais.push(c); porId[c.id] = c;
    }));
    dados.filmes.forEach((f) => { f.id = 'f:' + f.titulo + '|' + f.url; f.tipo = 'filme'; porId[f.id] = f; });
    dados.series.forEach((s) => {
      s.id = 's:' + s.titulo; s.tipo = 'serie'; porId[s.id] = s;
      registrarEpisodios(s);
    });
    completarComTmdb();
    carregarGuia();
  }

  // ---------- Guia de programação (EPG) ----------
  function linksGuia() {
    const f = fontes();
    const meus = separarLinks(f.epg);
    return meus.length ? meus : guiasDasListas; // o link de Ajustes tem prioridade sobre o da lista
  }
  async function carregarGuia(forcar) {
    const urls = linksGuia();
    if (!urls.length) { statusGuia = null; EPG.carregar([], []); return; }
    statusGuia = { ok: true, texto: 'Carregando o guia…' };
    try {
      const r = await EPG.carregar(urls, canais, forcar);
      statusGuia = { ok: true, texto: r.canais + (r.canais === 1 ? ' canal' : ' canais') + ' com programação' + (r.doCache ? ' (guardado no aparelho)' : '')
        + (fontes().epg ? '' : ' · guia da sua lista') };
    } catch (e) {
      statusGuia = { ok: false, texto: e.message === 'rede'
        ? 'Não consegui baixar o guia (bloqueio do navegador ou link fora do ar). No APK ou com node servidor.js deve funcionar.'
        : e.message };
    }
    const el = $('#status-epg');
    if (el) { el.className = 'fonte-status ' + (statusGuia.ok ? 'ok' : 'erro'); el.textContent = (statusGuia.ok ? '✓ ' : '✕ ') + statusGuia.texto; }
  }
  function textoGuia(c) {
    const g = window.EPG && EPG.agora(c.id);
    if (!g) return '';
    if (g.atual) return 'Agora: ' + g.atual.titulo;
    return g.proximo ? EPG.hora(g.proximo.ini) + ' ' + g.proximo.titulo : '';
  }
  // Atualiza "Agora: ..." nos cartões de canal que estão na tela
  function atualizarGuiaNaTela() {
    $$('[data-canal].card').forEach((card) => {
      const c = porId[card.dataset.canal]; if (!c) return;
      const sub = $('.sub', card);
      if (sub) sub.textContent = textoGuia(c) || c.categoria;
    });
  }
  EPG.aoAtualizar(atualizarGuiaNaTela);
  setInterval(atualizarGuiaNaTela, 60000);

  // ---------- Capas e sinopses automáticas (TMDB) ----------
  function completarComTmdb() {
    TMDB.enriquecer([...dados.filmes, ...dados.series], atualizarItemNaTela);
  }
  // Atualiza na hora os cartões que já estão na tela, sem perder o foco
  function atualizarItemNaTela(item) {
    $$(`[data-abrir="${CSS.escape(item.id)}"].card`).forEach((card) => {
      const capa = $('.capa', card);
      if (item.capa) {
        capa.style.backgroundImage = `url('${urlCss(item.capa)}')`;
        const sp = $('span', capa);
        if (sp) sp.textContent = '';
      }
      const sub = $('.sub', card);
      if (sub) sub.textContent = [item.ano, item.genero].filter(Boolean).join(' · ') || sub.textContent;
    });
    const hero = $('#tela-inicio .hero[data-id]');
    if (hero && hero.dataset.id === item.id && telaAtual === 'inicio') {
      const fundo = item.fundo || item.capa;
      if (fundo) $('.hero-bg', hero).style.backgroundImage = `linear-gradient(rgba(9,12,22,.35),rgba(9,12,22,.35)),url('${urlCss(fundo)}')`;
      if (item.descricao) $('.hero-desc', hero).textContent = item.descricao;
      $('.hero-meta', hero).innerHTML = metaHtml(item);
    }
  }
  function metaHtml(item) {
    const partes = [item.ano, item.genero, item.duracao].filter(Boolean).map((m) => `<span>${esc(m)}</span>`);
    if (item.nota) partes.unshift(`<span>★ ${esc(item.nota)}</span>`);
    if (item.tipo === 'filme' && Player.linkValido(item.url)) partes.unshift('<span class="tag">Pronto para assistir</span>');
    return partes.join('');
  }

  // ---------- Componentes ----------
  function cardVod(item) {
    const semLink = item.tipo === 'filme' && !Player.linkValido(item.url);
    const pct = item.tipo === 'filme' ? progresso.pct(item.id) : 0;
    const sub = [item.ano, item.genero].filter(Boolean).join(' · ') || (item.tipo === 'serie' ? 'Série' : 'Filme');
    const capa = item.capa
      ? `<img alt="" decoding="async" loading="lazy" src="${esc(item.capa)}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover">`
      : `<span>${esc(item.titulo)}</span>`;
    return `<button class="card focusable" data-abrir="${esc(item.id)}">
      <div class="capa">${capa}
        ${semLink ? '<div class="selo aviso">sem link</div>' : ''}
        ${pct ? `<div class="barra"><i style="width:${pct}%"></i></div>` : ''}</div>
      <div class="info"><div class="nome">${esc(item.titulo)}</div><div class="sub">${esc(sub)}</div></div>
    </button>`;
  }

  function cardCanal(c) {
    const meio = c.logo
      ? `<img class="logo-canal" alt="" decoding="async" loading="lazy" src="${esc(c.logo)}">`
      : `<span>${esc(c.nome)}</span>`;
    return `<button class="card largo focusable" data-canal="${esc(c.id)}">
      <div class="capa">${meio}
        <div class="selo${Player.linkValido(c.url) ? '' : ' aviso'}">${Player.linkValido(c.url) ? 'ao vivo' : 'sem link'}</div></div>
      <div class="info"><div class="nome">${c.numero ? esc(c.numero) + ' · ' : ''}${esc(c.nome)}</div><div class="sub">${esc(textoGuia(c) || c.categoria)}</div></div>
    </button>`;
  }

  // A TV box trava se desenhar centenas de cartões. Mostra um lote e o resto no "Ver mais".
  const LOTE = 36;
  function gradeEmLotes(el, itens, desenhar) {
    if (!el) return;
    let n = 0;
    const pintar = (qtd, focarIndice) => {
      n = Math.min(itens.length, qtd);
      const mais = n < itens.length
        ? `<button class="card largo focusable" data-mais="1"><div class="capa"><span>Ver mais</span></div><div class="info"><div class="nome">+ ${itens.length - n}</div></div></button>`
        : '';
      el.innerHTML = (itens.length ? itens.slice(0, n).map(desenhar).join('') + mais : '')
        || '<div class="vazio">Nada por aqui.</div>';
      if (focarIndice != null) {
        const alvo = el.querySelectorAll('.focusable')[focarIndice];
        if (alvo) Nav.focar(alvo);
      }
    };
    pintar(LOTE);
    el.onclick = (e) => {
      const b = e.target.closest('[data-mais]');
      if (!b) return;
      e.stopPropagation();
      pintar(n + LOTE, n);
    };
  }

  function fileira(titulo, html) {
    return html ? `<div class="fileira"><div class="fileira-titulo">${esc(titulo)}</div><div class="trilho">${html}</div></div>` : '';
  }

  // ---------- Telas ----------
  const telas = {
    inicio() {
      const comLink = dados.filmes.filter((f) => Player.linkValido(f.url));
      const destaque = comLink[Math.floor(Math.random() * comLink.length)] || dados.filmes[0] || dados.series[0];
      const continuar = Object.entries(progresso.todos())
        .sort((a, b) => b[1].quando - a[1].quando)
        .map(([id]) => porId[id]).filter(Boolean)
        .map((it) => it.serie ? it.serie : it)
        .filter((v, i, arr) => arr.indexOf(v) === i && !v.id.startsWith('c:'));
      const minhaLista = favoritos.todos().map((id) => porId[id]).filter((i) => i && !i.id.startsWith('c:'));
      const fundo = destaque && (destaque.fundo || destaque.capa);
      const catsInicio = dados.aoVivo.filter((c) => c.canais && c.canais.length).slice(0, 2);
      return `
        <section class="hero"${destaque ? ` data-id="${esc(destaque.id)}"` : ''}>
          <div class="hero-bg"${fundo ? ` style="background-image:linear-gradient(rgba(9,12,22,.35),rgba(9,12,22,.35)),url('${urlCss(fundo)}')"` : ''}></div>
          <div class="hero-fade"></div>
          <div class="hero-conteudo">
            <div class="hero-selo">${destaque ? 'Destaque' : 'Bem-vindo'}</div>
            <h1 class="hero-titulo">${destaque ? esc(destaque.titulo) : 'Click'}</h1>
            <div class="hero-meta">${destaque ? metaHtml(destaque) : ''}</div>
            <p class="hero-desc">${destaque ? esc(destaque.descricao || '') : 'Vá em Ajustes e cole o link da sua lista de TV, de filmes ou de séries.'}</p>
            <div class="botoes">
              ${destaque ? `<button class="btn btn-play focusable" data-abrir="${esc(destaque.id)}">▶ Assistir</button>` : `<button class="btn btn-play focusable" data-ir="config">Colar meus links</button>`}
              <button class="btn btn-sec focusable" data-ir="aovivo">Canais ao vivo</button>
            </div>
          </div>
        </section>
        <div class="fileiras">
          ${fileira('Continuar assistindo', continuar.map(cardVod).join(''))}
          ${fileira('Minha lista', minhaLista.map(cardVod).join(''))}
          ${catsInicio.map((c) => fileira('Canais · ' + c.categoria, c.canais.slice(0, 12).map(cardCanal).join(''))).join('')}
          ${fileira('Filmes', dados.filmes.slice(0, 12).map(cardVod).join(''))}
          ${fileira('Séries', dados.series.slice(0, 12).map(cardVod).join(''))}
        </div>`;
    },

    aovivo() {
      return `<div class="canais-layout">
        <aside class="lateral"><div class="lateral-titulo">Categorias</div><div id="lv-cats"></div></aside>
        <div style="min-width:0">
          <h1 class="titulo-secao" id="lv-titulo">Canais</h1>
          <p class="sub-secao" id="lv-sub"></p>
          <div class="grade grade-canais" id="lv-canais"></div>
        </div>
      </div>`;
    },

    filmes() {
      return `<div class="canais-layout">
        <aside class="lateral"><div class="lateral-titulo">Grupos</div><div id="fm-grupos"></div></aside>
        <div style="min-width:0">
          <h1 class="titulo-secao" id="fm-titulo">Filmes</h1>
          <p class="sub-secao" id="fm-sub">${dados.filmes.length} filmes</p>
          <div class="chips" id="fm-idiomas"></div>
          <div class="grade" id="grade-filmes"></div>
        </div>
      </div>`;
    },

    series() {
      return `<div class="canais-layout">
        <aside class="lateral"><div class="lateral-titulo">Grupos</div><div id="sr-grupos"></div></aside>
        <div style="min-width:0">
          <h1 class="titulo-secao" id="sr-titulo">Séries</h1>
          <p class="sub-secao" id="sr-sub">${dados.series.length} séries</p>
          <div class="chips" id="sr-idiomas"></div>
          <div class="grade" id="grade-series"></div>
        </div>
      </div>`;
    },

    favoritos() {
      const itens = favoritos.todos().map((id) => porId[id]).filter(Boolean);
      const cs = itens.filter((i) => i.id.startsWith('c:'));
      const vods = itens.filter((i) => !i.id.startsWith('c:'));
      return `<h1 class="titulo-secao">Minha lista</h1>
        <p class="sub-secao">Itens que você salvou</p>
        ${fileira('Canais', cs.map(cardCanal).join(''))}
        ${vods.length ? `<div class="fileira-titulo" style="padding-left:0">Filmes e séries</div><div class="grade">${vods.map(cardVod).join('')}</div>` : ''}
        ${!itens.length ? '<div class="vazio">Sua lista está vazia.<br>Abra um filme, série ou canal e escolha <b>+ Minha lista</b>.</div>' : ''}`;
    },

    busca() {
      return `<h1 class="titulo-secao">Buscar</h1>
        <p class="sub-secao">Canais, filmes e séries</p>
        <input class="campo focusable" id="campo-busca" placeholder="Digite o nome…" autocomplete="off" style="max-width:720px">
        <div id="resultados" style="margin-top:20px"></div>`;
    },

    config() {
      const meus = store.get('meusLinks', []);
      const nomesTipo = { canal: 'Canal', filme: 'Filme', episodio: 'Episódio' };
      return `<h1 class="titulo-secao">Ajustes</h1>
        <p class="sub-secao">${canais.length} canais · ${dados.filmes.length} filmes · ${dados.series.length} séries carregados</p>
        <div class="bloco">
          <h2>Minhas fontes</h2>
          <p>Cole o link da sua lista <code>.m3u</code>, da sua API (JSON) ou de uma página de site. O app lê e coloca tudo na seção certa.
          Pode colocar <b>vários links no mesmo campo</b>, separados por espaço: se um cair, o app usa o próximo sozinho.
          Em Filmes e Séries, um link com <code>{id}</code> monta o catálogo pelo TMDB (ex.: <code>…/embed/movie/{id}</code> e <code>…/embed/tv/{id}/{season}/{ep}</code>).
          No campo <b>Site</b>, o app abre a página e pega os links diretos de vídeo (.m3u8, .mp4) e de listas .m3u que estiverem nela.
          Deixe em branco o que não for usar.</p>
          ${Object.keys(NOMES_FONTE).map((tipo) => {
            const st = statusFontes[tipo];
            return `<label class="fonte"><span class="fonte-nome">${NOMES_FONTE[tipo]}</span>
              <input class="campo focusable" id="fonte-${tipo}" placeholder="${tipo === 'site' ? 'Endereço de uma página com vídeos (https://...)' : 'Lista .m3u/.txt, JSON ou API de embed (ex.: …/api/channels)'}" value="${esc(fontes()[tipo])}" autocomplete="off">
              ${st ? `<span class="fonte-status ${st.ok ? 'ok' : 'erro'}">${st.ok ? '✓ ' : '✕ '}${esc(st.texto)}</span>` : ''}</label>`;
          }).join('')}
          <label class="fonte"><span class="fonte-nome">Guia de programação (EPG)</span>
            <input class="campo focusable" id="fonte-epg" placeholder="Link do guia XMLTV (.xml / .xml.gz) ou JSON — opcional" value="${esc(fontes().epg || '')}" autocomplete="off">
            ${statusGuia ? `<span class="fonte-status ${statusGuia.ok ? 'ok' : 'erro'}" id="status-epg">${statusGuia.ok ? '✓ ' : '✕ '}${esc(statusGuia.texto)}</span>`
              : `<span class="fonte-status" id="status-epg" style="color:var(--texto2)">${guiasDasListas.length ? '' : 'Se a sua lista .m3u já traz o guia (url-tvg), ele é usado sozinho.'}</span>`}</label>
          <div class="botoes">
            <button class="btn btn-primario focusable" id="btn-salvar-fontes">Salvar e carregar</button>
            <button class="btn btn-ghost focusable" id="btn-limpar-fontes">Limpar tudo</button>
          </div>
        </div>
        <div class="bloco">
          <h2>Arquivo do aparelho (.txt)</h2>
          <p>Abra um arquivo <code>.txt</code>, <code>.m3u</code> ou <code>.json</code> guardado na TV box ou no celular.
          No <code>.txt</code>, escreva um canal por linha (<code>Nome, https://link</code>) ou o nome numa linha e o link na de baixo.
          Uma linha como <code>[Esportes]</code> vira categoria. Escolha antes em qual seção os itens vão entrar:</p>
          <div class="tipos" id="arq-tipos">
            ${['tv', 'filmes', 'series'].map((t) => `<button class="chip focusable${t === tipoArquivo ? ' ativo' : ''}" data-arq-tipo="${t}">${NOMES_FONTE[t]}</button>`).join('')}
          </div>
          <div class="botoes">
            <button class="btn btn-primario focusable" id="btn-abrir-arquivo">Abrir arquivo</button>
          </div>
          <input type="file" id="arq-input" accept=".txt,.m3u,.m3u8,.json,text/plain" hidden>
          ${arquivos().map((a, n) => {
            const st = statusArquivos[n];
            return `<div class="fonte"><span class="fonte-nome">${esc(a.nome)} · ${NOMES_FONTE[a.tipo]}</span>
              ${st ? `<span class="fonte-status ${st.ok ? 'ok' : 'erro'}">${st.ok ? '✓ ' : '✕ '}${esc(st.texto)}</span>` : ''}
              <div class="botoes"><button class="btn btn-ghost focusable" data-remover-arquivo="${n}">Remover arquivo</button></div></div>`;
          }).join('')}
        </div>
        <div class="bloco">
          <h2>Meus links</h2>
          <p>Links que você adicionou pelo botão <b>+</b> no topo. Ficam salvos neste aparelho.</p>
          <div class="botoes"><button class="btn btn-primario focusable" data-acao="add">+ Adicionar link</button></div>
          <div class="meus-links">${meus.map((l, i) => `<div class="meu-link"><span class="t">${nomesTipo[l.tipo]}</span>
            <span>${esc(l.tipo === 'episodio' ? `${l.serie} T${l.temp}E${l.ep}` : l.nome)}</span><span class="u">${esc(l.url)}</span>
            <button class="focusable" data-remover-link="${i}">Remover</button></div>`).join('') || '<p style="margin:12px 0 0">Nenhum link adicionado ainda.</p>'}</div>
        </div>
        <div class="bloco">
          <h2>Capas e sinopses (TMDB)</h2>
          <p>Com a chave do TMDB, o app preenche sozinho capa, fundo, sinopse, ano, gênero e nota dos filmes e séries que você cadastrar.
          O TMDB só fornece informações, não vídeos. A chave é gratuita: crie uma conta em <code>themoviedb.org</code> e vá em Configurações → API.
          Pode colar a "Chave da API" ou o "Token de leitura".</p>
          <input class="campo focusable" id="campo-tmdb" placeholder="Cole aqui a chave do TMDB" value="${esc(TMDB.chaveSalva())}" autocomplete="off">
          <p id="tmdb-status" style="margin-bottom:0">${TMDB.chaveSalva() ? 'Chave salva. Capas e sinopses são buscadas automaticamente.' : 'Usando a chave padrão do app: capas, sinopses e o catálogo de filmes e séries já funcionam.'}</p>
          <div class="botoes">
            <button class="btn btn-primario focusable" id="btn-salvar-tmdb">Salvar chave</button>
            <button class="btn btn-sec focusable" id="btn-atualizar-tmdb">Buscar capas de novo</button>
            <button class="btn btn-ghost focusable" id="btn-remover-tmdb">Remover chave</button>
          </div>
        </div>
        <div class="bloco">
          <h2>Dublagem (OMDb)</h2>
          <p>A OMDb diz o idioma do filme. Se for português, o app marca como <b>Dublado</b> e o grupo aparece em Filmes.
          A chave é gratuita em <code>omdbapi.com</code>.</p>
          <input class="campo focusable" id="campo-omdb" placeholder="Chave da OMDb" value="${esc(OMDB.chave())}" autocomplete="off">
          <p id="omdb-status" style="margin-bottom:0">${OMDB.chaveSalva() && OMDB.chaveSalva() !== '514b01aa' ? 'Chave salva. O idioma é buscado ao abrir o filme.' : 'Chave padrão ativa (514b01aa). O idioma aparece ao abrir o filme.'}</p>
          <div class="botoes">
            <button class="btn btn-primario focusable" id="btn-salvar-omdb">Salvar chave</button>
            <button class="btn btn-ghost focusable" id="btn-remover-omdb">Usar a padrão</button>
          </div>
        </div>
        <div class="bloco">
          <h2>Arquivo de links</h2>
          <p>Para cadastrar muitos itens de uma vez, edite <code>tvbox-app/dados/conteudo.json</code> e troque cada <code>COLE_AQUI_...</code> pelo link.
          Ou rode <code>node servidor.js</code> no computador e use o painel <code>http://localhost:8080/admin.html</code>.</p>
        </div>
        <div class="bloco">
          <h2>Atualização do app</h2>
          ${Atualizacao.noApp
            ? `<p>Versão instalada: <b>v${Atualizacao.versaoInstalada()}</b>. O Click procura versão nova sempre que abre e avisa quando tiver.</p>
               <div class="botoes"><button class="btn btn-sec focusable" id="btn-atualizar-app">Procurar atualização</button></div>`
            : '<p>No site você usa sempre a versão mais nova. No APK, o app avisa e se atualiza sozinho.</p>'}
        </div>
        <div class="bloco">
          <h2>Dados do aparelho</h2>
          <div class="botoes">
            <button class="btn btn-ghost focusable" id="btn-limpar-hist">Limpar "Continuar assistindo"</button>
            <button class="btn btn-ghost focusable" id="btn-limpar-fav">Limpar Minha lista</button>
          </div>
        </div>`;
    }
  };

  function vazioLinks(o) {
    return `<div class="vazio">Nenhum ${o} cadastrado.<br>Use o botão <b>+</b> no topo para colar um link, ou edite <b>dados/conteudo.json</b>.</div>`;
  }

  // ---------- Controle das telas ----------
  let telaAtual = 'inicio';
  let pilha = [];

  function mostrar(nome, opts = {}) {
    Player.pararPreview();
    $$('.tela').forEach((t) => t.classList.remove('ativa'));
    const el = $('#tela-' + nome);
    if (telas[nome]) el.innerHTML = telas[nome]();
    el.classList.add('ativa');
    el.scrollTop = 0;
    if (nome !== 'detalhe') {
      $$('.menu-item').forEach((m) => m.classList.toggle('ativo', m.dataset.tela === nome));
      pilha = [];
    }
    telaAtual = nome;
    if (nome === 'aovivo') montarAoVivo(opts.canalId, opts.focarConteudo !== false);
    if (nome === 'busca') ligarBusca();
    if (nome === 'config') ligarConfig();
    if (nome === 'filmes') montarGrupos('filmes');
    if (nome === 'series') montarGrupos('series');
    if (opts.focarConteudo !== false && nome !== 'aovivo') setTimeout(() => Nav.primeiro('#tela-' + nome + ' .focusable'), 30);
  }

  // ---------- Canais ----------
  let catAtual = null;
  function montarAoVivo(canalId, focar) {
    const cats = [{ categoria: 'Todos', canais }, { categoria: 'Minha lista', canais: canais.filter((c) => favoritos.tem(c.id)) }, ...dados.aoVivo];
    const elCats = $('#lv-cats');
    elCats.innerHTML = cats.map((c, i) => `<button class="cat focusable" data-cat="${i}"><span>${esc(c.categoria)}</span><span class="n">${c.canais.length}</span></button>`).join('');
    let timerCat = null;
    const selecionar = (i, ja) => {
      catAtual = cats[i];
      $$('.cat', elCats).forEach((b) => b.classList.toggle('ativo', +b.dataset.cat === i));
      $('#lv-titulo').textContent = catAtual.categoria;
      const n = catAtual.canais.length;
      $('#lv-sub').textContent = n + (n === 1 ? ' canal' : ' canais') + (document.body.classList.contains('toque')
        ? ' · toque para assistir'
        : ' · OK para assistir · ▲▼ troca de canal no player');
      gradeEmLotes($('#lv-canais'), catAtual.canais, cardCanal);
      if (ja) { /* a grade acabou de nascer; o foco fica na categoria */ }
    };
    elCats.addEventListener('foco', (e) => {
      const b = e.target.closest('[data-cat]');
      if (!b) return;
      // Passar rápido pelas categorias não redesenha a grade a cada seta.
      clearTimeout(timerCat);
      timerCat = setTimeout(() => selecionar(+b.dataset.cat), 180);
    });
    elCats.addEventListener('click', (e) => {
      const b = e.target.closest('[data-cat]');
      if (!b) return;
      clearTimeout(timerCat);
      selecionar(+b.dataset.cat);
      Nav.primeiro('#lv-canais .focusable');
    });

    let ini = 0;
    if (canalId && porId[canalId]) ini = Math.max(0, cats.findIndex((x) => x.categoria === porId[canalId].categoria));
    selecionar(ini);
    if (!focar && !canalId) return;
    setTimeout(() => {
      const alvo = canalId && $(`#lv-canais [data-canal="${CSS.escape(canalId)}"]`);
      if (alvo) Nav.focar(alvo); else Nav.focar($$('.cat', elCats)[ini]);
    }, 30);
  }

  function tocarCanal(id) {
    const c = porId[id];
    if (!c) return;
    const lista = telaAtual === 'aovivo' && catAtual && catAtual.canais.length ? catAtual.canais : canais.filter((x) => x.categoria === c.categoria);
    const idx = Math.max(0, lista.findIndex((x) => x.id === id));
    Player.abrir({
      aoVivo: true,
      lista: lista.map((x) => ({ titulo: (x.numero ? x.numero + ' · ' : '') + x.nome, sub: x.categoria, url: x.url, id: x.id, embed: !!x.embed, alternativas: x.alternativas })),
      indice: idx,
      aoFechar: (item) => {
        if (telaAtual === 'aovivo') { const a = $(`#lv-canais [data-canal="${CSS.escape(item.id)}"]`); if (a) Nav.focar(a); }
        else restaurarFoco();
      }
    });
  }

  // ---------- Detalhe de filme / série ----------
  function registrarEpisodios(s) {
    (s.temporadas || []).forEach((t) => (t.episodios || []).forEach((ep) => {
      ep.id = s.id + ':T' + t.numero + 'E' + ep.numero; ep.serie = s; ep.temporada = t.numero; porId[ep.id] = ep;
    }));
  }
  let detalheId = null;
  function abrirDetalhe(id, temporadaIni) {
    const item = porId[id];
    if (!item) return;
    detalheId = id;
    // Série do catálogo TMDB: busca temporadas e episódios na primeira vez que abre
    if (item.tmdbSerie && !item.temporadasProntas) {
      if (!item.buscando) {
        item.buscando = Catalogo.carregarTemporadas(item)
          .then((temps) => { item.temporadas = temps; item.temporadasProntas = true; registrarEpisodios(item); })
          .catch(() => { toast('Não consegui buscar os episódios. Tente de novo.'); })
          .finally(() => { item.buscando = null; if (telaAtual === 'detalhe' && detalheId === id && item.temporadasProntas) abrirDetalhe(id, temporadaIni); });
      }
    }
    if (telaAtual !== 'detalhe') pilha.push({ tela: telaAtual, foco: Nav.atual && Nav.atual.dataset.abrir });
    $$('.tela').forEach((t) => t.classList.remove('ativa'));
    const el = $('#tela-detalhe');
    el.classList.add('ativa'); el.scrollTop = 0;
    telaAtual = 'detalhe';
    const fundo = item.fundo || item.capa;
    const idiomas = String(item.idioma || '').split(',').map((s) => s.trim()).filter(Boolean);
    const escolhido = (store.get('idiomaEscolhido', {})[item.id]) || '';
    const meta = [item.ano, item.genero, item.duracao].filter(Boolean);
    const ehSerie = item.tipo === 'serie';
    const selo = item.dublado ? 'Dublado' : (ehSerie ? 'Série' : 'Filme');
    const fav = () => favoritos.tem(item.id) ? '✓ Na Minha lista' : '+ Minha lista';
    const cont = !ehSerie && progresso.get(item.id) > 10;
    el.innerHTML = `
      <section class="det-hero">
        <div class="hero-bg"${fundo ? ` style="background-image:url('${urlCss(fundo)}');opacity:.5"` : ''}></div>
        <div class="hero-fade"></div>
        <div class="det-conteudo">
          <div class="det-capa"${item.capa ? ` style="background-image:url('${urlCss(item.capa)}')"` : ''}>${item.capa ? '' : esc(item.titulo)}</div>
          <div class="det-info">
            <div class="hero-selo">${selo}</div>
            <h1 class="hero-titulo">${esc(item.titulo)}</h1>
            <div class="hero-meta">${item.nota ? `<span>★ ${esc(item.nota)}</span>` : ''}${meta.map((m) => `<span>${esc(m)}</span>`).join('')}${ehSerie ? `<span>${(item.temporadas || []).length} temporada(s)</span>` : ''}</div>
            ${idiomas.length ? `<div class="chips" id="det-idiomas">${idiomas.map((n) => `<button class="chip focusable${n === escolhido ? ' ativo' : ''}" data-idioma="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : `<p class="sub-secao">${item.omdbOk ? 'A OMDb não informou o idioma deste título.' : 'Buscando idiomas…'}</p>`}
            <p class="descricao">${esc(item.descricao || '')}</p>
            <div class="botoes">
              ${ehSerie ? '' : `<button class="btn btn-play focusable" id="btn-assistir">▶ ${cont ? 'Continuar' : 'Assistir'}</button>`}
              ${cont ? '<button class="btn btn-sec focusable" id="btn-inicio">↺ Do início</button>' : ''}
              <button class="btn btn-sec focusable" id="btn-tv">Transmitir</button>
              <button class="btn btn-sec focusable" id="btn-fav">${fav()}</button>
            </div>
          </div>
        </div>
      </section>
      ${ehSerie ? `<div class="chips" id="temps">${(item.temporadas || []).map((t, i) => `<button class="chip focusable" data-temp="${i}">Temporada ${esc(t.numero)}</button>`).join('')}</div>
        <div class="episodios" id="eps"></div>` : ''}`;

    const caixaIdioma = $('#det-idiomas', el);
    if (caixaIdioma) caixaIdioma.onclick = (e) => {
      const b = e.target.closest('[data-idioma]');
      if (!b) return;
      const mapa = store.get('idiomaEscolhido', {});
      mapa[item.id] = b.dataset.idioma;
      store.set('idiomaEscolhido', mapa);
      abrirDetalhe(id, temporadaIni);
    };

    $('#btn-fav', el).onclick = (e) => { favoritos.alternar(item.id); e.currentTarget.textContent = fav(); };
    const alvoTv = () => {
      if (!ehSerie) return { titulo: item.titulo, url: item.url, id: item.id, embed: !!item.embed, alternativas: item.alternativas };
      const t = (item.temporadas || [])[temporadaIni || 0] || (item.temporadas || [])[0];
      const ep = t && (t.episodios || [])[0];
      if (!ep) return null;
      return { titulo: item.titulo, sub: 'T' + t.numero + ' · E' + ep.numero, url: ep.url, id: ep.id, embed: !!ep.embed, alternativas: ep.alternativas };
    };
    $('#btn-tv', el).onclick = () => {
      const alvo = alvoTv();
      if (!alvo || !Player.linkValido(alvo.url)) { toast(ehSerie ? 'Espere as temporadas carregarem.' : 'Este título não tem link.'); return; }
      Player.abrir({ lista: [alvo], aoFechar: () => abrirDetalhe(item.id, temporadaIni) });
      setTimeout(() => Player.espelhar(), 500);
    };
    if (!ehSerie) {
      const tocar = () => Player.abrir({ lista: [{ titulo: item.titulo, sub: meta.join(' · '), url: item.url, id: item.id, embed: !!item.embed, alternativas: item.alternativas }], aoFechar: () => abrirDetalhe(item.id) });
      $('#btn-assistir', el).onclick = tocar;
      const bi = $('#btn-inicio', el);
      if (bi) bi.onclick = () => { progresso.set(item.id, 0, 1); tocar(); };
      buscarDublagem(item, id, temporadaIni);
      setTimeout(() => Nav.focar($('#btn-assistir', el)), 30);
      return;
    }
    const mostrarTemp = (i, focarEp) => {
      const t = item.temporadas[i];
      if (!t) return;
      if (t.tmdb && !t.nomes) {
        t.nomes = Catalogo.nomesEpisodios(item, t).then((nomes) => {
          t.episodios.forEach((ep) => { if (nomes[ep.numero]) ep.titulo = nomes[ep.numero]; });
          const ativo = $('#temps .chip.ativo', el);
          if (telaAtual === 'detalhe' && detalheId === item.id && ativo && +ativo.dataset.temp === i) mostrarTemp(i, false);
        }).catch(() => {});
      }
      $$('[data-temp]', el).forEach((b) => b.classList.toggle('ativo', +b.dataset.temp === i));
      $('#eps', el).innerHTML = (t.episodios || []).map((ep, j) => `<button class="episodio focusable" data-ep="${j}">
        <span class="n">E${esc(ep.numero)}</span><span>${esc(ep.titulo)}</span>
        <span class="st">${Player.linkValido(ep.url) ? (progresso.get(ep.id) > 10 ? '◐ continuar' : '') : 'sem link'}</span></button>`).join('')
        || '<div class="vazio">Nenhum episódio nesta temporada.</div>';
      $('#eps', el).onclick = (e) => {
        const b = e.target.closest('[data-ep]'); if (!b) return;
        const lista = t.episodios.map((ep) => ({ titulo: item.titulo, sub: `T${t.numero} · E${ep.numero} — ${ep.titulo}`, url: ep.url, id: ep.id, embed: !!ep.embed, alternativas: ep.alternativas }));
        Player.abrir({ lista, indice: +b.dataset.ep, aoFechar: () => abrirDetalhe(item.id, i) });
      };
      if (focarEp) setTimeout(() => Nav.primeiro('#eps .focusable'), 30);
    };
    $('#temps', el).addEventListener('click', (e) => { const b = e.target.closest('[data-temp]'); if (b) mostrarTemp(+b.dataset.temp, true); });
    mostrarTemp(temporadaIni || 0, true);
    buscarDublagem(item, id, temporadaIni);
    if (!(item.temporadas || []).length) {
      if (item.buscando) $('#eps', el).innerHTML = '<div class="vazio">Carregando temporadas…</div>';
      setTimeout(() => Nav.focar($('#btn-fav', el)), 30);
    }
  }

  function restaurarFoco() { if (Nav.atual && Nav.atual.isConnected) Nav.focar(Nav.atual); }

  // ---------- Adicionar link (janela) ----------
  let tipoAdd = 'canal', focoAntesModal = null;
  function abrirModalAdd() {
    focoAntesModal = Nav.atual;
    $('#modal-add').classList.remove('oculto');
    ['add-nome', 'add-url', 'add-img', 'add-cat', 'add-serie'].forEach((id) => { $('#' + id).value = ''; });
    $('#add-temp').value = '1'; $('#add-epn').value = '1';
    escolherTipo('canal');
    setTimeout(() => Nav.focar($('#add-nome')), 30);
  }
  const modalAberto = () => $$('.modal-fundo').some((m) => !m.classList.contains('oculto'));
  function fecharModal() {
    $$('.modal-fundo').forEach((m) => m.classList.add('oculto'));
    if (focoAntesModal && focoAntesModal.isConnected) Nav.focar(focoAntesModal); else Nav.primeiro('.menu-item.ativo');
  }
  function escolherTipo(t) {
    tipoAdd = t;
    $$('#add-tipos .chip').forEach((c) => c.classList.toggle('ativo', c.dataset.tipo === t));
    $('#add-ep').classList.toggle('oculto', t !== 'episodio');
    $('#add-cat-l').firstChild.textContent = t === 'canal' ? 'Categoria' : 'Gênero (opcional)';
    $('#add-nome').placeholder = t === 'canal' ? 'Ex.: Meu canal' : t === 'filme' ? 'Título do filme' : 'Título do episódio';
  }
  async function salvarLink() {
    const v = (id) => $('#' + id).value.trim();
    const l = { tipo: tipoAdd, nome: v('add-nome'), url: v('add-url'), img: v('add-img'), cat: v('add-cat') };
    if (tipoAdd === 'episodio') { l.serie = v('add-serie'); l.temp = parseInt(v('add-temp'), 10) || 1; l.ep = parseInt(v('add-epn'), 10) || 1; if (!l.nome) l.nome = 'Episódio ' + l.ep; }
    if (!l.nome || (tipoAdd === 'episodio' && !l.serie)) { toast('Preencha o nome' + (tipoAdd === 'episodio' ? ' da série' : '')); return; }
    if (!Player.linkValido(l.url)) { toast('Cole um link válido (começando com http)'); return; }
    const meus = store.get('meusLinks', []); meus.push(l); store.set('meusLinks', meus);
    $('#modal-add').classList.add('oculto');
    await carregarDados();
    toast('Link adicionado');
    mostrar(telaAtual === 'detalhe' ? 'inicio' : telaAtual);
  }

  // ---------- Ligações específicas ----------
  function ligarBusca() {
    const campo = $('#campo-busca');
    let t = null;
    campo.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const q = campo.value.trim().toLowerCase();
        if (q.length < 2) { $('#resultados').innerHTML = ''; return; }
        const has = (s) => String(s || '').toLowerCase().includes(q);
        const cs = canais.filter((c) => has(c.nome)).slice(0, 40);
        const fs = dados.filmes.filter((f) => has(f.titulo) || has(f.genero)).slice(0, 40);
        const ss = dados.series.filter((s) => has(s.titulo) || has(s.genero)).slice(0, 40);
        $('#resultados').innerHTML = fileira('Canais', cs.map(cardCanal).join('')) + fileira('Filmes', fs.map(cardVod).join('')) + fileira('Séries', ss.map(cardVod).join(''))
          || '<div class="vazio">Nada encontrado.</div>';
      }, 250);
    });
  }

  function ehDublado(f) {
    if (f.dublado) return true;
    return /\b(dublad[oa]s?|dual[aá]udio|nacional)\b/i.test((f.titulo || '') + ' ' + (f.genero || '') + ' ' + (f.idioma || ''));
  }

  function buscarDublagem(item, id, temporadaIni) {
    if (!item || item.omdbOk || item.omdbBusca) return;
    item.omdbBusca = OMDB.completar(item).then((mudou) => {
      item.omdbOk = true;
      if (mudou && telaAtual === 'detalhe' && detalheId === id) abrirDetalhe(id, temporadaIni);
    }).catch(() => { item.omdbOk = true; });
  }

  function idiomasDe(item) {
    return String(item && item.idioma || '').split(',').map((s) => s.trim()).filter(Boolean);
  }

  function montarGrupos(tela) {
    const serie = tela === 'series';
    const lista = serie ? dados.series : dados.filmes;
    const box = serie ? $('#sr-grupos') : $('#fm-grupos');
    const grade = serie ? $('#grade-series') : $('#grade-filmes');
    const titulo = serie ? $('#sr-titulo') : $('#fm-titulo');
    const sub = serie ? $('#sr-sub') : $('#fm-sub');
    if (!box || !grade) return;
    const mapa = new Map();
    const porIdioma = new Map();
    lista.forEach((f) => {
      const g = (f.genero || 'Outros').trim() || 'Outros';
      if (!mapa.has(g)) mapa.set(g, []);
      mapa.get(g).push(f);
      idiomasDe(f).forEach((idioma) => {
        if (!porIdioma.has(idioma)) porIdioma.set(idioma, []);
        porIdioma.get(idioma).push(f);
      });
    });
    const grupos = [{ nome: 'Todos', itens: lista }];
    const dublados = lista.filter(ehDublado);
    if (dublados.length) grupos.push({ nome: 'Dublado', itens: dublados });
    [...porIdioma.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'pt'))
      .forEach(([nome, itens]) => grupos.push({ nome, itens }));
    [...mapa.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'pt'))
      .forEach(([nome, itens]) => { if (!porIdioma.has(nome)) grupos.push({ nome, itens }); });
    box.innerHTML = grupos.map((g, i) => `<button class="cat focusable" data-grupo="${i}"><span>${esc(g.nome)}</span><span class="n">${g.itens.length}</span></button>`).join('')
      || '<div class="vazio">Nenhum título.</div>';
    let timer = null;
    const unidade = serie ? ['série', 'séries'] : ['filme', 'filmes'];
    const selecionar = (i) => {
      const g = grupos[i];
      if (!g) return;
      $$('.cat', box).forEach((b) => b.classList.toggle('ativo', +b.dataset.grupo === i));
      titulo.textContent = g.nome === 'Todos' ? (serie ? 'Séries' : 'Filmes') : g.nome;
      sub.textContent = g.itens.length + ' ' + (g.itens.length === 1 ? unidade[0] : unidade[1]);
      gradeEmLotes(grade, g.itens, cardVod);
      if (!g.itens.length) grade.innerHTML = vazioLinks(serie ? 'série' : 'filme');
    };
    if (box._foco) box.removeEventListener('foco', box._foco);
    box._foco = (e) => {
      const b = e.target.closest('[data-grupo]');
      if (!b) return;
      clearTimeout(timer);
      timer = setTimeout(() => selecionar(+b.dataset.grupo), 180);
    };
    box.addEventListener('foco', box._foco);
    box.onclick = (e) => {
      const b = e.target.closest('[data-grupo]');
      if (!b) return;
      clearTimeout(timer);
      selecionar(+b.dataset.grupo);
      Nav.primeiro('#' + grade.id + ' .focusable');
    };
    const chips = serie ? $('#sr-idiomas') : $('#fm-idiomas');
    if (chips) {
      const opcoes = grupos.filter((g) => g.nome === 'Todos' || g.nome === 'Dublado' || porIdioma.has(g.nome));
      chips.innerHTML = opcoes.map((g) => `<button class="chip focusable" data-idioma-grupo="${grupos.indexOf(g)}">${esc(g.nome)}</button>`).join('');
      chips.onclick = (e) => {
        const b = e.target.closest('[data-idioma-grupo]');
        if (!b) return;
        selecionar(+b.dataset.idiomaGrupo);
        $$('.chip', chips).forEach((c) => c.classList.toggle('ativo', c === b));
      };
    }
    selecionar(0);
    if (chips) { const primeiro = $('.chip', chips); if (primeiro) primeiro.classList.add('ativo'); }
    pedirIdiomas(lista, tela);
  }

  function pedirIdiomas(lista, tela) {
    const falta = lista.filter((i) => i && !i.omdbOk && !i.omdbBusca).slice(0, 12);
    if (!falta.length) return;
    Promise.all(falta.map((item) => OMDB.completar(item).then(() => { item.omdbOk = true; }).catch(() => { item.omdbOk = true; })))
      .then(() => { if (telaAtual === tela) montarGrupos(tela); });
  }

  function montarFilmes() { montarGrupos('filmes'); }

  function ligarConfig() {
    const recarregar = async (msg) => { toast('Carregando…'); await carregarDados(); toast(msg); mostrar('config'); };
    $('#btn-salvar-fontes').onclick = () => {
      const f = {};
      Object.keys(NOMES_FONTE).forEach((tipo) => { f[tipo] = separarLinks($('#fonte-' + tipo).value).join(' '); });
      f.epg = separarLinks($('#fonte-epg').value).join(' ');
      if (f.epg !== fontes().epg) EPG.limparCache();
      Catalogo.limparCache();
      store.set('fontes', f); store.set('fonteUrl', '');
      recarregar('Fontes carregadas');
    };
    $('#btn-limpar-fontes').onclick = () => { store.set('fontes', { tv: '', filmes: '', series: '', site: '', epg: '' }); store.set('fonteUrl', ''); EPG.limparCache(); recarregar('Fontes removidas'); };
    $('#btn-salvar-tmdb').onclick = async () => {
      const k = $('#campo-tmdb').value.trim();
      if (!k) { toast('Cole a chave antes de salvar'); return; }
      $('#tmdb-status').textContent = 'Testando a chave…';
      const r = await TMDB.testar(k);
      if (!r.ok) { $('#tmdb-status').textContent = r.erro; toast('Chave não aceita'); return; }
      TMDB.definir(k);
      $('#tmdb-status').textContent = 'Chave salva. Buscando capas e sinopses…';
      toast('Chave do TMDB salva');
      completarComTmdb();
    };
    $('#btn-atualizar-tmdb').onclick = async () => {
      if (!TMDB.chave()) { toast('Salve uma chave primeiro'); return; }
      TMDB.limparCache(); await carregarDados(); toast('Buscando capas e sinopses…'); mostrar('config');
    };
    $('#btn-remover-tmdb').onclick = () => { TMDB.definir(''); recarregar('Chave removida'); };
    $('#btn-salvar-omdb').onclick = async () => {
      const k = $('#campo-omdb').value.trim();
      if (!k) { toast('Cole a chave antes de salvar'); return; }
      $('#omdb-status').textContent = 'Testando a chave…';
      const r = await OMDB.testar(k);
      if (!r.ok) { $('#omdb-status').textContent = r.erro; toast('Chave não aceita'); return; }
      OMDB.definir(k);
      OMDB.limparCache();
      dados.filmes.forEach((f) => { f.omdbOk = false; f.omdbBusca = null; });
      $('#omdb-status').textContent = 'Chave salva. O idioma é buscado ao abrir o filme.';
      toast('Chave da OMDb salva');
    };
    $('#btn-remover-omdb').onclick = () => { OMDB.usarPadrao(); OMDB.limparCache(); toast('Voltando para a chave padrão'); mostrar('config'); };
    $$('#arq-tipos [data-arq-tipo]').forEach((b) => { b.onclick = () => {
      tipoArquivo = b.dataset.arqTipo;
      $$('#arq-tipos .chip').forEach((c) => c.classList.toggle('ativo', c === b));
    }; });
    $('#btn-abrir-arquivo').onclick = () => $('#arq-input').click();
    $('#arq-input').onchange = async (e) => {
      const arq = e.target.files && e.target.files[0]; if (!arq) return;
      const texto = await arq.text();
      try { await Fontes.lerTexto(texto, tipoArquivo); }
      catch (err) { toast('Não consegui ler o arquivo: ' + err.message); return; }
      const lista = arquivos().filter((a) => a.nome !== arq.name || a.tipo !== tipoArquivo);
      lista.push({ nome: arq.name, tipo: tipoArquivo, texto });
      try { store.setOuFalha('arquivos', lista); }
      catch { toast('O arquivo é grande demais para guardar no aparelho. Use um link em Minhas fontes.'); return; }
      recarregar('Arquivo carregado');
    };
    if ($('#btn-atualizar-app')) $('#btn-atualizar-app').onclick = () => Atualizacao.verificar(true);
    $('#btn-limpar-hist').onclick = () => { store.set('progresso', {}); toast('Histórico limpo'); };
    $('#btn-limpar-fav').onclick = () => { store.set('favoritos', []); toast('Minha lista limpa'); };
    $('#tela-config').onclick = (e) => {
      const ra = e.target.closest('[data-remover-arquivo]');
      if (ra) { const l = arquivos(); l.splice(+ra.dataset.removerArquivo, 1); store.set('arquivos', l); recarregar('Arquivo removido'); return; }
      const b = e.target.closest('[data-remover-link]'); if (!b) return;
      const meus = store.get('meusLinks', []); meus.splice(+b.dataset.removerLink, 1); store.set('meusLinks', meus);
      recarregar('Link removido');
    };
  }

  // ---------- Cliques globais (delegação) ----------
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('[data-fechar-modal]')) { fecharModal(); return; }
    const tp = t.closest('#add-tipos [data-tipo]'); if (tp) { escolherTipo(tp.dataset.tipo); return; }
    if (t.closest('#add-salvar')) { salvarLink(); return; }
    if (t.closest('#btn-add') || t.closest('[data-acao="add"]')) { abrirModalAdd(); return; }
    const m = t.closest('.menu-item'); if (m) { mostrar(m.dataset.tela); return; }
    const ab = t.closest('[data-abrir]'); if (ab) { abrirDetalhe(ab.dataset.abrir); return; }
    const cv = t.closest('[data-canal]'); if (cv) { tocarCanal(cv.dataset.canal); return; }
    const ir = t.closest('[data-ir]'); if (ir) mostrar(ir.dataset.ir);
  });

  // ---------- Botão Voltar ----------
  let ultimoVoltar = 0;
  Nav.onVoltar(() => {
    if (modalAberto()) { fecharModal(); return; }
    const noMenu = Nav.atual && Nav.atual.closest('#topnav');
    if (telaAtual === 'detalhe' && pilha.length) {
      const p = pilha.pop();
      mostrar(p.tela, { focarConteudo: false });
      setTimeout(() => {
        const alvo = p.foco && $(`#tela-${p.tela} [data-abrir="${CSS.escape(p.foco)}"]`);
        if (alvo) Nav.focar(alvo); else Nav.primeiro('#tela-' + p.tela + ' .focusable');
      }, 40);
      return;
    }
    if (!noMenu) { $('#tela-' + telaAtual).scrollTop = 0; Nav.primeiro('.menu-item.ativo'); return; }
    if (telaAtual !== 'inicio') { mostrar('inicio', { focarConteudo: false }); Nav.primeiro('.menu-item.ativo'); return; }
    if (Date.now() - ultimoVoltar < 2000) { sair(); return; }
    ultimoVoltar = Date.now();
    toast('Pressione Voltar novamente para sair');
  });

  function sair() {
    if (window.AndroidApp) window.AndroidApp.sair();
    else toast('No APK o app fecha aqui');
  }

  // Botão voltar físico do Android (quando virar APK com Capacitor)
  if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
    window.Capacitor.Plugins.App.addListener('backButton', () => { if (Player.aberto) Player.fechar(); else Nav.voltar(); });
  }

  // ---------- Utilidades ----------
  let tToast = null;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.remove('oculto');
    clearTimeout(tToast); tToast = setTimeout(() => t.classList.add('oculto'), 2200);
  }

  function relogio() {
    const d = new Date();
    $('#relogio').textContent = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  // ---------- Início ----------
  async function iniciar() {
    // Celular/tablet: ativa controles de toque. TV box: modo controle remoto.
    const ehTv = !!(window.AndroidApp && window.AndroidApp.ehTv && window.AndroidApp.ehTv());
    if (ehTv) document.body.classList.add('tv');
    else if (window.matchMedia('(pointer: coarse)').matches) document.body.classList.add('toque');
    window.addEventListener('touchstart', () => { if (!ehTv) document.body.classList.add('toque'); }, { once: true, passive: true });
    relogio(); setInterval(relogio, 15000);
    await carregarDados();
    mostrar('inicio');
  }
  // hls.js tem ~400 KB: baixa em paralelo, sem travar a abertura do app.
  function carregarHls() {
    if (window.Hls || document.getElementById('hls-js')) return;
    const sc = document.createElement('script');
    sc.id = 'hls-js'; sc.src = 'vendor/hls.min.js'; sc.async = true;
    document.head.appendChild(sc);
  }
  document.addEventListener('DOMContentLoaded', () => { carregarHls(); iniciar(); });

  return { progresso, favoritos, toast, mostrar, get dados() { return dados; } };
})();
