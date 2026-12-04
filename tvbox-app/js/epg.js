/* Guia de programação (EPG) no padrão XMLTV (.xml ou .xml.gz) ou em JSON de API
   (ex.: [{ id: "canal", data: [{ title, desc, start_date }] }] — o fim de cada programa é o início do próximo).
   - Link informado em Ajustes, ou o que vem no cabeçalho da lista .m3u (url-tvg / x-tvg-url).
   - Liga cada programa ao canal pelo tvg-id da lista ou, se não houver, pelo nome do canal.
   - Guarda só o que interessa (canais da sua lista, das últimas 3h às próximas 36h)
     e mantém uma cópia no aparelho por 6 horas.                                        */
window.EPG = (function () {
  const PREFIXO = 'clictv:';
  const VALIDADE = 6 * 3600e3;
  let porCanal = {};   // id do canal no app -> [{ini, fim, titulo, desc}]
  let ouvintes = [];

  const ler = (k, p) => { try { const v = localStorage.getItem(PREFIXO + k); return v === null ? p : JSON.parse(v); } catch { return p; } };
  const gravar = (k, v) => { try { localStorage.setItem(PREFIXO + k, JSON.stringify(v)); } catch {} };

  // Nome "limpo" para comparar canais: sem acento, sem HD/FHD, só letras e números
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\[.*?\]|\(.*?\)/g, ' ').replace(/\b(hd|fhd|uhd|sd|4k|h265|hevc)\b/g, ' ').replace(/[^a-z0-9]/g, '');

  const entidades = (s) => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/&amp;/g, '&').trim();
  const atributo = (t, nome) => { const m = new RegExp('\\b' + nome + '="([^"]*)"', 'i').exec(t); return m ? entidades(m[1]) : ''; };
  const etiqueta = (b, nome) => { const m = new RegExp('<' + nome + '\\b[^>]*>([\\s\\S]*?)</' + nome + '>', 'i').exec(b); return m ? entidades(m[1]) : ''; };

  // "20261128180000 -0300" -> milissegundos
  function dataXmltv(s) {
    const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4})?/.exec(String(s || '').trim());
    if (!m) return 0;
    let t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    if (m[7]) { const sinal = m[7][0] === '-' ? -1 : 1; t -= sinal * ((+m[7].slice(1, 3)) * 60 + (+m[7].slice(3, 5))) * 60000; }
    else t += new Date().getTimezoneOffset() * 60000; // sem fuso: considera horário local
    return t;
  }

  // ---- download (aceita .gz) com a mesma lógica de bloqueio/proxy das listas ----
  function baixarBytes(url) {
    return new Promise((ok, falha) => {
      const x = new XMLHttpRequest();
      x.open('GET', url, true);
      x.responseType = 'arraybuffer';
      x.timeout = 90000;
      x.onload = () => ((x.status >= 200 && x.status < 300) || (x.status === 0 && x.response && x.response.byteLength))
        ? ok(new Uint8Array(x.response)) : falha(Object.assign(new Error('HTTP ' + x.status), { http: x.status }));
      x.onerror = () => falha(Object.assign(new Error('rede'), { rede: true }));
      x.ontimeout = () => falha(Object.assign(new Error('tempo'), { tempo: true }));
      x.send();
    });
  }
  async function baixarTexto(url) {
    let bytes;
    try { bytes = await baixarBytes(url); }
    catch (e) {
      if (!(e.rede && !window.AndroidApp && /^http:/.test(location.protocol))) throw e;
      bytes = await baixarBytes('/proxy?url=' + encodeURIComponent(url)); // node servidor.js
    }
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
      if (typeof DecompressionStream === 'undefined') throw new Error('este aparelho não abre arquivos .gz; use o link .xml sem .gz');
      const fluxo = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      return await new Response(fluxo).text();
    }
    return new TextDecoder('utf-8').decode(bytes);
  }

  // ---- Guia em JSON (APIs) ----
  const CAMPO_TITULO = ['title', 'titulo', 'título', 'name', 'nome', 'programa', 'program'];
  const CAMPO_INICIO = ['start', 'start_date', 'start_time', 'startTime', 'inicio', 'início', 'begin', 'since', 'from'];
  const CAMPO_FIM = ['end', 'end_date', 'end_time', 'endTime', 'stop', 'fim', 'till', 'to'];
  const CAMPO_DESC = ['desc', 'description', 'descricao', 'descrição', 'sinopse', 'overview', 'plot'];
  const CAMPO_CANAL = ['id', 'channel', 'channel_id', 'channelId', 'canal', 'tvg_id', 'tvgId', 'epg_id', 'slug'];
  const CAMPO_PROGRAMAS = ['data', 'programs', 'programmes', 'programas', 'epg', 'items', 'schedule', 'guide', 'guia', 'listings'];
  const valor = (o, nomes) => { for (const n of nomes) if (o && o[n] !== undefined && o[n] !== null && o[n] !== '') return o[n]; return ''; };

  // 1733200000 (segundos), 1733200000000 (ms), "2026-12-03T00:06:00-03:00", "2026-12-03 00:06:00", "20261203000600 -0300"
  function dataQualquer(v) {
    if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
    const s = String(v || '').trim();
    if (/^\d{10}$/.test(s)) return +s * 1000;
    if (/^\d{13}$/.test(s)) return +s;
    if (/^\d{12,14}/.test(s)) return dataXmltv(s);
    const t = Date.parse(/^\d{4}-\d{2}-\d{2} \d/.test(s) ? s.replace(' ', 'T') : s);
    return isNaN(t) ? 0 : t;
  }
  const ehPrograma = (o) => o && typeof o === 'object' && !Array.isArray(o) && valor(o, CAMPO_TITULO) && valor(o, CAMPO_INICIO);

  // Devolve [{ chave, nome, programas: [...] }]
  function canaisDoJson(json) {
    const saida = [];
    const visitar = (no, chavePai, prof) => {
      if (!no || typeof no !== 'object' || prof > 6) return;
      if (Array.isArray(no)) {
        if (no.length && no.every(ehPrograma)) { if (chavePai) saida.push({ chave: chavePai, nome: '', programas: no }); return; }
        no.forEach((x) => visitar(x, chavePai, prof + 1));
        return;
      }
      const lista = CAMPO_PROGRAMAS.map((k) => no[k]).find((v) => Array.isArray(v) && v.length && v.some(ehPrograma));
      const chave = valor(no, CAMPO_CANAL);
      if (lista && chave) { saida.push({ chave: String(chave), nome: String(valor(no, ['name', 'nome', 'display_name', 'title']) || ''), programas: lista.filter(ehPrograma) }); return; }
      // { "globo": [programas], "sbt": [programas] }
      Object.entries(no).forEach(([k, v]) => visitar(v, /^\d+$/.test(k) && chavePai ? chavePai : k, prof + 1));
    };
    visitar(json, '', 0);
    return saida;
  }

  function lerJson(texto, porTvg, porNome, desde, ate, novo) {
    let json;
    try { json = JSON.parse(texto); } catch { return false; }
    const lista = canaisDoJson(json);
    if (!lista.length) return false;
    lista.forEach((c) => {
      const ids = new Set([...(porTvg[norm(c.chave)] || []), ...(porNome[norm(c.chave)] || []), ...(c.nome ? porNome[norm(c.nome)] || [] : [])]);
      if (!ids.size) return;
      const progs = c.programas.map((p) => ({ ini: dataQualquer(valor(p, CAMPO_INICIO)), fimBruto: valor(p, CAMPO_FIM), p }))
        .filter((x) => x.ini).sort((a, b) => a.ini - b.ini);
      progs.forEach((x, i) => {
        const fim = x.fimBruto ? dataQualquer(x.fimBruto) : (progs[i + 1] ? progs[i + 1].ini : x.ini + 3600e3);
        if (fim < desde || x.ini > ate) return;
        const prog = { ini: x.ini, fim, titulo: String(valor(x.p, CAMPO_TITULO)), desc: String(valor(x.p, CAMPO_DESC) || '').slice(0, 240) };
        ids.forEach((id) => (novo[id] = novo[id] || []).push(prog));
      });
    });
    return true;
  }

  /* Lê os guias e liga aos canais do app. canais: [{id, nome, tvgId}] */
  async function carregar(urls, canais, forcar) {
    urls = [...new Set((urls || []).map((u) => String(u || '').trim()).filter(Boolean))];
    if (!urls.length || !canais.length) { porCanal = {}; avisar(); return null; }

    const chaveCache = urls.join('|');
    const cache = ler('epgCache', null);
    if (!forcar && cache && cache.chave === chaveCache && Date.now() - cache.quando < VALIDADE) {
      porCanal = cache.porCanal || {};
      avisar();
      return { canais: Object.keys(porCanal).length, doCache: true };
    }

    // índices dos canais do app
    const porTvg = {}, porNome = {};
    canais.forEach((c) => {
      if (c.tvgId) (porTvg[norm(c.tvgId)] = porTvg[norm(c.tvgId)] || []).push(c.id);
      (porNome[norm(c.nome)] = porNome[norm(c.nome)] || []).push(c.id);
    });

    const desde = Date.now() - 3 * 3600e3, ate = Date.now() + 36 * 3600e3;
    const novo = {};
    let erros = [];
    for (const url of urls) {
      let xml;
      try { xml = await baixarTexto(url); }
      catch (e) { erros.push(e.message); continue; }
      if (/^\s*[\[{]/.test(xml)) {
        if (!lerJson(xml, porTvg, porNome, desde, ate, novo)) erros.push('não achei programas nesse guia em JSON');
        continue;
      }
      if (!/<tv[\s>]/i.test(xml.slice(0, 5000))) { erros.push('o link não é um guia XMLTV nem JSON'); continue; }

      // canal do guia -> canais do app
      const mapa = {};
      const reC = /<channel\b([^>]*)>([\s\S]*?)<\/channel>/gi;
      let m;
      while ((m = reC.exec(xml))) {
        const id = atributo(m[1], 'id');
        const nomes = [...m[2].matchAll(/<display-name\b[^>]*>([\s\S]*?)<\/display-name>/gi)].map((x) => entidades(x[1]));
        const alvo = new Set([...(porTvg[norm(id)] || []), ...nomes.flatMap((n) => porNome[norm(n)] || []), ...(porNome[norm(id)] || [])]);
        if (alvo.size) mapa[id] = [...alvo];
      }
      // programas
      const reP = /<programme\b([^>]*)>([\s\S]*?)<\/programme>/gi;
      while ((m = reP.exec(xml))) {
        const a = m[1];
        const ids = mapa[atributo(a, 'channel')];
        if (!ids) continue;
        const fim = dataXmltv(atributo(a, 'stop'));
        if (fim < desde) continue;
        const ini = dataXmltv(atributo(a, 'start'));
        if (ini > ate) continue;
        const p = { ini, fim, titulo: etiqueta(m[2], 'title'), desc: etiqueta(m[2], 'desc').slice(0, 240) };
        ids.forEach((id) => (novo[id] = novo[id] || []).push(p));
      }
    }
    Object.values(novo).forEach((l) => l.sort((a, b) => a.ini - b.ini));
    porCanal = novo;
    const total = Object.keys(novo).length;
    if (total) gravar('epgCache', { chave: chaveCache, quando: Date.now(), porCanal: novo });
    avisar();
    if (!total && erros.length) throw new Error(erros[0]);
    if (!total) throw new Error('Li o guia, mas nenhum canal dele bateu com os canais da sua lista (tvg-id ou nome).');
    return { canais: total, erros };
  }

  /* Programa atual e próximo de um canal do app */
  function agora(idCanal) {
    const l = porCanal[idCanal];
    if (!l) return null;
    const t = Date.now();
    const i = l.findIndex((p) => p.ini <= t && p.fim > t);
    if (i < 0) { const prox = l.find((p) => p.ini > t); return prox ? { atual: null, proximo: prox } : null; }
    return { atual: l[i], proximo: l[i + 1] || null, progresso: (t - l[i].ini) / (l[i].fim - l[i].ini) };
  }

  const hora = (ms) => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  function aoAtualizar(fn) { ouvintes.push(fn); }
  function avisar() { ouvintes.forEach((fn) => { try { fn(); } catch (e) { console.warn(e); } }); }
  function limparCache() { gravar('epgCache', null); }

  return { norm, carregar, agora, hora, aoAtualizar, limparCache, tem: () => Object.keys(porCanal).length > 0 };
})();
