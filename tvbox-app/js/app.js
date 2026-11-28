/* ClicTV — lógica principal (telas, dados, favoritos, histórico) */
window.App = (function () {
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- Armazenamento local (fica salvo no aparelho) ----------
  const store = {
    get(k, padrao) { try { const v = localStorage.getItem('clictv:' + k); return v === null ? padrao : JSON.parse(v); } catch { return padrao; } },
    set(k, v) { try { localStorage.setItem('clictv:' + k, JSON.stringify(v)); } catch {} }
  };

  const progresso = {
    get(id) { return (store.get('progresso', {})[id] || {}).t || 0; },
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
      if (f.includes(id)) { f = f.filter((x) => x !== id); toast('Removido dos favoritos'); }
      else { f.push(id); toast('Adicionado aos favoritos ★'); }
      store.set('favoritos', f);
      return f.includes(id);
    },
    todos() { return store.get('favoritos', []); }
  };

  // ---------- Dados ----------
  // Lista padrão: canais gratuitos e públicos do Brasil (projeto aberto iptv-org).
  // Para trocar a lista padrão, altere este link.
  const LISTA_PADRAO = 'https://iptv-org.github.io/iptv/countries/br.m3u';
  const fonteUrl = () => store.get('fonteUrl', LISTA_PADRAO);
  let dados = { aoVivo: [], filmes: [], series: [] };
  let canais = [];        // lista plana de canais
  const porId = {};       // id -> item

  async function carregarFonte(url) {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const texto = await r.text();
    if (texto.trim().startsWith('#EXTM3U') || /\.m3u8?(\?|$)/i.test(url)) return M3U.parse(texto);
    return JSON.parse(texto);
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
    const extra = fonteUrl();
    if (extra) {
      try { base = juntar(base, await carregarFonte(extra)); }
      catch (e) { toast('Não consegui carregar a lista dos Ajustes'); }
    }
    dados = base;
    canais = [];
    dados.aoVivo.forEach((cat) => (cat.canais || []).forEach((c) => {
      c.id = 'c:' + c.nome + '|' + c.url; c.categoria = cat.categoria; canais.push(c); porId[c.id] = c;
    }));
    dados.filmes.forEach((f) => { f.id = 'f:' + f.titulo; f.tipo = 'filme'; porId[f.id] = f; });
    dados.series.forEach((s) => {
      s.id = 's:' + s.titulo; s.tipo = 'serie'; porId[s.id] = s;
      (s.temporadas || []).forEach((t) => (t.episodios || []).forEach((ep) => {
        ep.id = s.id + ':T' + t.numero + 'E' + ep.numero; ep.serie = s; ep.temporada = t.numero; porId[ep.id] = ep;
      }));
    });
  }

  // ---------- Componentes ----------
  function capaStyle(url) { return url ? ` style="background-image:url('${esc(url)}')"` : ''; }

  function cardVod(item) {
    const temCapa = !!item.capa;
    const semLink = item.tipo === 'filme' && !Player.linkValido(item.url);
    return `<button class="card focusable" data-abrir="${esc(item.id)}">
      <div class="capa"${capaStyle(item.capa)}>${temCapa ? '' : esc(item.titulo)}</div>
      <div class="nome">${esc(item.titulo)}</div>
      ${semLink ? '<div class="sem-link">sem link</div>' : ''}
    </button>`;
  }

  function cardCanal(c) {
    return `<button class="card card-canal focusable" data-canal="${esc(c.id)}">
      <div class="capa"${c.logo ? ` style="background:#1a2238 url('${esc(c.logo)}') center/60% no-repeat"` : ''}>${c.logo ? '' : esc(c.nome)}</div>
      <div class="nome">${esc(c.numero ?? '')} · ${esc(c.nome)}</div>
    </button>`;
  }

  function fileira(titulo, html) { return html ? `<h2>${esc(titulo)}</h2><div class="fileira">${html}</div>` : ''; }

  // ---------- Telas ----------
  const telas = {
    inicio() {
      const comLink = dados.filmes.filter((f) => Player.linkValido(f.url));
      const destaque = comLink[Math.floor(Math.random() * comLink.length)] || dados.filmes[0];
      const continuar = Object.entries(progresso.todos())
        .sort((a, b) => b[1].quando - a[1].quando)
        .map(([id]) => porId[id]).filter(Boolean)
        .map((it) => it.serie ? it.serie : it)
        .filter((v, i, arr) => arr.indexOf(v) === i);
      const fundo = destaque && (destaque.fundo || destaque.capa);
      return `
        <div class="hero"${fundo ? ` style="background-image:url('${esc(fundo)}')"` : ''}>
          <div>
            <h1>${destaque ? esc(destaque.titulo) : 'Bem-vindo ao ClicTV'}</h1>
            <p>${destaque ? esc(destaque.descricao || destaque.genero || '') : 'Adicione seus links em dados/conteudo.json ou em Ajustes.'}</p>
            <div class="botoes">
              ${destaque ? `<button class="btn primario focusable" data-abrir="${esc(destaque.id)}">▶ Assistir</button>` : ''}
              <button class="btn focusable" data-ir="aovivo">📡 TV ao Vivo</button>
            </div>
          </div>
        </div>
        ${fileira('Continuar assistindo', continuar.map(cardVod).join(''))}
        ${fileira('Canais', canais.slice(0, 20).map(cardCanal).join(''))}
        ${fileira('Filmes', dados.filmes.slice(0, 20).map(cardVod).join(''))}
        ${fileira('Séries', dados.series.slice(0, 20).map(cardVod).join(''))}
        ${!canais.length && !dados.filmes.length && !dados.series.length ? '<div class="vazio">Nenhum conteúdo ainda. Vá em <b>Ajustes</b> para ver onde colocar seus links.</div>' : ''}`;
    },

    aovivo() {
      return `<div class="aovivo">
        <div class="coluna" id="lv-cats"></div>
        <div class="coluna" id="lv-canais"></div>
        <div class="preview">
          <div class="preview-tela" id="lv-preview"><span>Selecione um canal</span></div>
          <div class="preview-info" id="lv-info"><h3>—</h3><p>Use ▲ ▼ para escolher e OK para tela cheia.</p></div>
        </div>
      </div>`;
    },

    filmes() {
      const generos = [...new Set(dados.filmes.map((f) => f.genero).filter(Boolean))];
      return `<h1>Filmes</h1>
        <div class="temporadas" id="generos">
          <button class="chip focusable ativo" data-genero="">Todos</button>
          ${generos.map((g) => `<button class="chip focusable" data-genero="${esc(g)}">${esc(g)}</button>`).join('')}
        </div>
        <div class="grade" id="grade-filmes">${dados.filmes.map(cardVod).join('') || '<div class="vazio">Nenhum filme cadastrado.</div>'}</div>`;
    },

    series() {
      return `<h1>Séries</h1>
        <div class="grade">${dados.series.map(cardVod).join('') || '<div class="vazio">Nenhuma série cadastrada.</div>'}</div>`;
    },

    favoritos() {
      const itens = favoritos.todos().map((id) => porId[id]).filter(Boolean);
      const cs = itens.filter((i) => i.id.startsWith('c:'));
      const vods = itens.filter((i) => !i.id.startsWith('c:'));
      return `<h1>Favoritos</h1>
        ${fileira('Canais', cs.map(cardCanal).join(''))}
        ${fileira('Filmes e Séries', vods.map(cardVod).join(''))}
        ${!itens.length ? '<div class="vazio">Você ainda não tem favoritos.<br>Abra um filme, série ou canal e escolha ★ Favoritar.</div>' : ''}`;
    },

    busca() {
      return `<h1>Buscar</h1>
        <input class="campo focusable" id="campo-busca" placeholder="Digite o nome do canal, filme ou série…" autocomplete="off">
        <div id="resultados"></div>`;
    },

    config() {
      return `<h1>Ajustes</h1>
        <div class="config-bloco">
          <h2 style="margin-top:0">Lista online (opcional)</h2>
          <p>Cole aqui o link de uma lista <code>.m3u</code> / <code>.m3u8</code> ou de um arquivo <code>.json</code> no mesmo formato do <code>dados/conteudo.json</code>.
          Ela é somada ao conteúdo do arquivo local. Assim você atualiza os canais sem gerar outro APK. Por padrão vem a lista gratuita de canais públicos do Brasil (iptv-org).</p>
          <input class="campo focusable" id="campo-fonte" placeholder="https://..." value="${esc(fonteUrl())}">
          <div class="botoes">
            <button class="btn primario focusable" id="btn-salvar-fonte">Salvar e recarregar</button>
            <button class="btn focusable" id="btn-padrao-fonte">Restaurar lista padrão</button>
            <button class="btn focusable" id="btn-limpar-fonte">Remover lista</button>
          </div>
        </div>
        <div class="config-bloco">
          <h2 style="margin-top:0">Onde colocar os links</h2>
          <p>Abra o arquivo <code>tvbox-app/dados/conteudo.json</code> e troque cada <code>COLE_AQUI_...</code> pelo link do canal, filme ou episódio.
          Também dá para editar pelo painel no computador: rode <code>node servidor.js</code> e abra <code>http://localhost:8080/admin.html</code>.</p>
          <p>Conteúdo carregado: <b>${canais.length}</b> canais · <b>${dados.filmes.length}</b> filmes · <b>${dados.series.length}</b> séries.</p>
        </div>
        <div class="config-bloco">
          <h2 style="margin-top:0">Dados do aparelho</h2>
          <div class="botoes">
            <button class="btn focusable" id="btn-limpar-hist">Limpar "Continuar assistindo"</button>
            <button class="btn focusable" id="btn-limpar-fav">Limpar favoritos</button>
          </div>
        </div>`;
    }
  };

  // ---------- Controle das telas ----------
  let telaAtual = 'inicio';
  let pilha = [];

  function mostrar(nome, opts = {}) {
    Player.pararPreview();
    document.querySelectorAll('.tela').forEach((t) => t.classList.remove('ativa'));
    const el = $('#tela-' + nome);
    if (telas[nome]) el.innerHTML = telas[nome]();
    el.classList.add('ativa');
    el.scrollTop = 0;
    if (nome !== 'detalhe') {
      document.querySelectorAll('.menu-item').forEach((m) => m.classList.toggle('ativo', m.dataset.tela === nome));
      pilha = [];
    }
    telaAtual = nome;
    if (nome === 'aovivo') montarAoVivo(opts.canalId);
    if (nome === 'busca') ligarBusca();
    if (nome === 'config') ligarConfig();
    if (nome === 'filmes') ligarGeneros();
    if (opts.focarConteudo !== false) setTimeout(() => {
      if (opts.canalId) return;
      Nav.primeiro('#tela-' + nome + ' .focusable');
    }, 30);
  }

  // ---------- Ao Vivo ----------
  let catAtual = null;
  function montarAoVivo(canalId) {
    const cats = [{ categoria: 'Todos', canais }, { categoria: '★ Favoritos', canais: canais.filter((c) => favoritos.tem(c.id)) }, ...dados.aoVivo];
    const elCats = $('#lv-cats');
    elCats.innerHTML = cats.map((c, i) => `<button class="item-lista focusable" data-cat="${i}">${esc(c.categoria)}<span class="conta">${c.canais.length}</span></button>`).join('');
    const selecionarCat = (i, focar) => {
      catAtual = cats[i];
      elCats.querySelectorAll('.item-lista').forEach((b) => b.classList.toggle('ativo', +b.dataset.cat === i));
      const elC = $('#lv-canais');
      elC.innerHTML = catAtual.canais.map((c) => `<button class="item-lista focusable" data-canal-lv="${esc(c.id)}">
        <span class="num">${esc(c.numero ?? '')}</span>
        <span class="mini-logo"${c.logo ? ` style="background-image:url('${esc(c.logo)}')"` : ''}></span>
        <span>${esc(c.nome)}</span>${favoritos.tem(c.id) ? '<span class="fav">★</span>' : ''}</button>`).join('')
        || '<div class="vazio" style="padding:20px">Nenhum canal aqui.</div>';
      if (focar) Nav.primeiro('#lv-canais .focusable');
    };
    elCats.addEventListener('foco', (e) => { const b = e.target.closest('[data-cat]'); if (b) selecionarCat(+b.dataset.cat, false); });
    elCats.addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (b) selecionarCat(+b.dataset.cat, true); });

    const elC = $('#lv-canais');
    elC.addEventListener('foco', (e) => {
      const b = e.target.closest('[data-canal-lv]'); if (!b) return;
      const c = porId[b.dataset.canalLv];
      elC.querySelectorAll('.item-lista').forEach((x) => x.classList.toggle('ativo', x === b));
      $('#lv-info').innerHTML = `<h3>${esc(c.numero ?? '')} · ${esc(c.nome)}</h3>
        <p>${esc(c.categoria)}${Player.linkValido(c.url) ? '' : ' · <b style="color:var(--destaque2)">link não configurado</b>'}</p>
        <p style="margin-top:10px">OK: tela cheia · ▶ para favoritar</p>
        <div class="botoes" style="margin-top:14px"><button class="btn focusable" data-fav-canal="${esc(c.id)}">${favoritos.tem(c.id) ? '★ Remover favorito' : '☆ Favoritar'}</button></div>`;
      Player.preview($('#lv-preview'), c.url);
    });
    elC.addEventListener('click', (e) => { const b = e.target.closest('[data-canal-lv]'); if (b) tocarCanal(b.dataset.canalLv, catAtual.canais); });
    $('#lv-info').addEventListener('click', (e) => {
      const b = e.target.closest('[data-fav-canal]'); if (!b) return;
      const ativo = favoritos.alternar(b.dataset.favCanal);
      b.textContent = ativo ? '★ Remover favorito' : '☆ Favoritar';
    });

    let iniCat = 0, alvo = null;
    if (canalId) { const c = porId[canalId]; iniCat = Math.max(0, cats.findIndex((x) => x.categoria === c.categoria)); alvo = canalId; }
    selecionarCat(iniCat, false);
    setTimeout(() => {
      const el = alvo && $(`#lv-canais [data-canal-lv="${CSS.escape(alvo)}"]`);
      if (el) Nav.focar(el); else Nav.primeiro('#lv-canais .focusable') || Nav.primeiro('#lv-cats .focusable');
    }, 30);
  }

  function tocarCanal(id, listaCanais) {
    const lista = (listaCanais && listaCanais.length ? listaCanais : canais);
    const idx = Math.max(0, lista.findIndex((c) => c.id === id));
    store.set('ultimoCanal', id);
    Player.abrir({
      aoVivo: true,
      lista: lista.map((c) => ({ titulo: (c.numero ?? '') + ' · ' + c.nome, sub: c.categoria, url: c.url, id: c.id })),
      indice: idx,
      aoFechar: (item) => {
        if (telaAtual === 'aovivo') { mostrar('aovivo', { canalId: item.id }); }
        else restaurarFoco();
      }
    });
  }

  // ---------- Detalhe de filme / série ----------
  let focoAntes = null;
  function abrirDetalhe(id) {
    const item = porId[id];
    if (!item) return;
    pilha.push({ tela: telaAtual, foco: Nav.atual });
    document.querySelectorAll('.tela').forEach((t) => t.classList.remove('ativa'));
    const el = $('#tela-detalhe');
    el.classList.add('ativa'); el.scrollTop = 0;
    telaAtual = 'detalhe';
    const fundo = item.fundo || item.capa;
    const meta = [item.ano, item.genero, item.duracao].filter(Boolean).join(' · ');
    const ehSerie = item.tipo === 'serie';
    el.innerHTML = `
      <div class="detalhe">
        <div class="capa-grande"${capaStyle(item.capa)}>${item.capa ? '' : esc(item.titulo)}</div>
        <div style="flex:1">
          <h1>${esc(item.titulo)}</h1>
          <div class="meta">${esc(meta)}</div>
          <div class="descricao">${esc(item.descricao || '')}</div>
          <div class="botoes">
            ${ehSerie ? '' : `<button class="btn primario focusable" id="btn-assistir">▶ ${progresso.get(item.id) > 10 ? 'Continuar' : 'Assistir'}</button>`}
            ${!ehSerie && progresso.get(item.id) > 10 ? '<button class="btn focusable" id="btn-inicio">↺ Do início</button>' : ''}
            <button class="btn focusable" id="btn-fav">${favoritos.tem(item.id) ? '★ Remover favorito' : '☆ Favoritar'}</button>
          </div>
          ${ehSerie ? `<div class="temporadas" id="temps">${(item.temporadas || []).map((t, i) => `<button class="chip focusable ${i === 0 ? 'ativo' : ''}" data-temp="${i}">Temporada ${esc(t.numero)}</button>`).join('')}</div>
            <div class="episodios" id="eps"></div>` : ''}
        </div>
      </div>`;
    if (fundo) el.style.background = `linear-gradient(90deg, var(--bg) 35%, rgba(11,15,26,.85)), url('${fundo.replace(/'/g, '%27')}') center/cover`;
    else el.style.background = '';

    $('#btn-fav', el).onclick = (e) => { e.currentTarget.textContent = favoritos.alternar(item.id) ? '★ Remover favorito' : '☆ Favoritar'; };
    if (!ehSerie) {
      const tocar = () => Player.abrir({ lista: [{ titulo: item.titulo, sub: meta, url: item.url, id: item.id }], aoFechar: () => abrirDetalheDeNovo(item.id) });
      $('#btn-assistir', el).onclick = tocar;
      const bi = $('#btn-inicio', el);
      if (bi) bi.onclick = () => { progresso.set(item.id, 0, 1); tocar(); };
    } else {
      const mostrarTemp = (i) => {
        const t = item.temporadas[i];
        el.querySelectorAll('[data-temp]').forEach((b) => b.classList.toggle('ativo', +b.dataset.temp === i));
        $('#eps', el).innerHTML = (t.episodios || []).map((ep, j) => `<button class="episodio focusable" data-ep="${j}">
          <span class="n">E${esc(ep.numero)}</span><span>${esc(ep.titulo)}</span>
          <span style="margin-left:auto;color:var(--texto2)">${Player.linkValido(ep.url) ? (progresso.get(ep.id) > 10 ? '◐ continuar' : '') : 'sem link'}</span></button>`).join('');
        $('#eps', el).onclick = (e) => {
          const b = e.target.closest('[data-ep]'); if (!b) return;
          const lista = t.episodios.map((ep) => ({ titulo: item.titulo, sub: `T${t.numero} · E${ep.numero} — ${ep.titulo}`, url: ep.url, id: ep.id }));
          Player.abrir({ lista, indice: +b.dataset.ep, aoFechar: () => abrirDetalheDeNovo(item.id, i) });
        };
      };
      if (item.temporadas && item.temporadas.length) mostrarTemp(0);
      $('#temps', el)?.addEventListener('click', (e) => { const b = e.target.closest('[data-temp]'); if (b) mostrarTemp(+b.dataset.temp); });
      el._mostrarTemp = mostrarTemp;
    }
    setTimeout(() => Nav.primeiro('#tela-detalhe .btn.primario') || Nav.primeiro('#eps .focusable') || Nav.primeiro('#tela-detalhe .focusable'), 30);
  }

  function abrirDetalheDeNovo(id, temp) {
    const p = pilha.pop();
    abrirDetalhe(id);
    if (p) { pilha.pop(); pilha.push(p); }
    if (temp != null && $('#tela-detalhe')._mostrarTemp) { $('#tela-detalhe')._mostrarTemp(temp); setTimeout(() => Nav.primeiro('#eps .focusable'), 40); }
  }

  function restaurarFoco() { if (Nav.atual && Nav.atual.isConnected) Nav.focar(Nav.atual); }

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
        const cs = canais.filter((c) => has(c.nome)).slice(0, 30);
        const fs = dados.filmes.filter((f) => has(f.titulo) || has(f.genero)).slice(0, 30);
        const ss = dados.series.filter((s) => has(s.titulo) || has(s.genero)).slice(0, 30);
        $('#resultados').innerHTML = fileira('Canais', cs.map(cardCanal).join('')) + fileira('Filmes', fs.map(cardVod).join('')) + fileira('Séries', ss.map(cardVod).join(''))
          || '<div class="vazio">Nada encontrado.</div>';
      }, 250);
    });
  }

  function ligarGeneros() {
    $('#generos').addEventListener('click', (e) => {
      const b = e.target.closest('[data-genero]'); if (!b) return;
      document.querySelectorAll('#generos .chip').forEach((c) => c.classList.toggle('ativo', c === b));
      const g = b.dataset.genero;
      $('#grade-filmes').innerHTML = dados.filmes.filter((f) => !g || f.genero === g).map(cardVod).join('');
    });
  }

  function ligarConfig() {
    $('#btn-salvar-fonte').onclick = async () => {
      store.set('fonteUrl', $('#campo-fonte').value.trim());
      toast('Carregando…'); await carregarDados(); toast('Conteúdo atualizado'); mostrar('config');
    };
    $('#btn-padrao-fonte').onclick = async () => { store.set('fonteUrl', LISTA_PADRAO); toast('Carregando…'); await carregarDados(); toast('Lista padrão restaurada'); mostrar('config'); };
    $('#btn-limpar-fonte').onclick = async () => { store.set('fonteUrl', ''); await carregarDados(); toast('Lista removida'); mostrar('config'); };
    $('#btn-limpar-hist').onclick = () => { store.set('progresso', {}); toast('Histórico limpo'); };
    $('#btn-limpar-fav').onclick = () => { store.set('favoritos', []); toast('Favoritos limpos'); };
  }

  // ---------- Cliques globais (delegação) ----------
  document.addEventListener('click', (e) => {
    const m = e.target.closest('.menu-item');
    if (m) { mostrar(m.dataset.tela); return; }
    const ab = e.target.closest('[data-abrir]');
    if (ab) { abrirDetalhe(ab.dataset.abrir); return; }
    const cv = e.target.closest('[data-canal]');
    if (cv) { const c = porId[cv.dataset.canal]; tocarCanal(c.id, canais.filter((x) => x.categoria === c.categoria)); return; }
    const ir = e.target.closest('[data-ir]');
    if (ir) { mostrar(ir.dataset.ir); }
  });

  // Menu abre quando o foco está nele
  document.addEventListener('foco', (e) => {
    $('#menu').classList.toggle('aberto', !!e.target.closest('#menu'));
  });

  // ---------- Botão Voltar ----------
  let ultimoVoltar = 0;
  Nav.onVoltar(() => {
    const noMenu = Nav.atual && Nav.atual.closest('#menu');
    if (telaAtual === 'detalhe' && pilha.length) {
      const p = pilha.pop();
      mostrar(p.tela, { focarConteudo: false });
      setTimeout(() => {
        const alvo = p.foco && p.foco.dataset.abrir && $(`#tela-${p.tela} [data-abrir="${CSS.escape(p.foco.dataset.abrir)}"]`);
        if (alvo) Nav.focar(alvo); else Nav.primeiro('#tela-' + p.tela + ' .focusable');
      }, 40);
      return;
    }
    if (!noMenu) { Nav.primeiro('.menu-item.ativo'); return; }
    if (telaAtual !== 'inicio') { mostrar('inicio', { focarConteudo: false }); Nav.primeiro('.menu-item.ativo'); return; }
    if (Date.now() - ultimoVoltar < 2000) { sair(); return; }
    ultimoVoltar = Date.now();
    toast('Pressione Voltar novamente para sair');
  });

  function sair() {
    const cap = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
    if (cap) cap.exitApp(); else toast('Saindo… (no APK o app fecha aqui)');
  }

  // Botão voltar físico do Android (quando virar APK com Capacitor)
  document.addEventListener('deviceready', () => {}, false);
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
    relogio(); setInterval(relogio, 15000);
    await carregarDados();
    mostrar('inicio');
  }
  document.addEventListener('DOMContentLoaded', iniciar);

  return { progresso, favoritos, toast, mostrar, get dados() { return dados; } };
})();
