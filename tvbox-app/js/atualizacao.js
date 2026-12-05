/* =====================================================================================
   >>>>>>>>>>>>>>>>>>>   CONFIGURAÇÃO DA ATUALIZAÇÃO (EDITE AQUI)   <<<<<<<<<<<<<<<<<<<
   =====================================================================================
   Arquivo: tvbox-app/js/atualizacao.js  (procure por "CONFIGURAÇÃO DA ATUALIZAÇÃO")

   Só vale no APK. Ao abrir, o ClicTV olha os Releases do GitHub; se houver um APK mais novo,
   avisa, baixa e abre a tela "Instalar" do Android (por cima da versão atual, sem perder os links).
   ===================================================================================== */
window.ATUALIZACAO_CONFIG = {
  repositorio: 'viottoD/clicandoamor', // dono/repositório onde o GitHub publica o APK
  prefixoVersao: 'clictv-v',           // as versões são publicadas como clictv-v1, clictv-v2...
  nomeArquivo: 'ClicTV.apk',           // nome do APK dentro de cada versão
  verificarAoAbrir: true               // false = só procura quando você aperta o botão em Ajustes
};
/* =========================== FIM DA CONFIGURAÇÃO =========================== */

window.Atualizacao = (function () {
  const cfg = () => window.ATUALIZACAO_CONFIG;
  const $ = (id) => document.getElementById(id);
  const ponte = () => window.AndroidApp && window.AndroidApp.versao && window.AndroidApp.atualizar ? window.AndroidApp : null;
  const versaoInstalada = () => (ponte() ? ponte().versao() : 0);
  let novidade = null, timerProgresso = null;

  // Procura a versão mais nova nos Releases do GitHub: { numero, url }
  async function buscarUltima() {
    const p = ponte();
    if (p && p.buscarRelease) {
      let j = {};
      try { j = JSON.parse(p.buscarRelease() || '{}'); } catch (e) { j = { erro: 'rede' }; }
      if (j.numero && j.url) return { numero: j.numero, url: j.url };
      const erro = new Error(j.erro || 'rede');
      throw erro;
    }
    const c = cfg();
    const texto = await Fontes.baixar('https://api.github.com/repos/' + c.repositorio + '/releases?per_page=20', 20000);
    let melhor = null;
    for (const r of JSON.parse(texto)) {
      const m = new RegExp('^' + c.prefixoVersao.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\d+)$').exec(r.tag_name || '');
      const apk = (r.assets || []).find((a) => a.name === c.nomeArquivo);
      if (m && apk && !r.draft && (!melhor || +m[1] > melhor.numero)) melhor = { numero: +m[1], url: apk.browser_download_url };
    }
    return melhor;
  }

  async function verificar(manual) {
    if (!ponte()) { if (manual) App.toast('No site você já usa sempre a versão mais nova.'); return; }
    if (manual) App.toast('Procurando atualização…');
    let ultima;
    try { ultima = await buscarUltima(); }
    catch (e) {
      if (manual) App.toast(e && e.message === 'limite'
        ? 'O GitHub limitou as consultas. Espere um pouco e tente de novo.'
        : 'Não consegui falar com o GitHub. Confira a internet.');
      return;
    }
    if (!ultima || ultima.numero <= versaoInstalada()) { if (manual) App.toast('Você já está na versão mais nova (v' + versaoInstalada() + ').'); return; }
    novidade = ultima;
    mostrarJanela('Tem uma versão nova do Click: <b>v' + ultima.numero + '</b>. Você está na v' + versaoInstalada() + '.'
      + '<br><small>Seus links, favoritos e ajustes continuam salvos.</small>', true);
  }

  function mostrarJanela(html, comBotao) {
    $('atu-texto').innerHTML = html;
    $('atu-ok').classList.toggle('oculto', !comBotao);
    $('atu-barra').classList.add('oculto');
    $('modal-atualizar').classList.remove('oculto');
    setTimeout(() => Nav.focar(comBotao ? $('atu-ok') : $('atu-depois')), 30);
  }

  function atualizar() {
    if (!novidade || !ponte()) return;
    const r = ponte().atualizar(novidade.url);
    if (r === 'permissao') {
      mostrarJanela('Falta uma permissão: o Android abriu a tela <b>Instalar apps desconhecidos</b>.'
        + '<br><small>Ative para o <b>Click</b>, volte aqui e aperte <b>Atualizar agora</b> de novo.</small>', true);
      return;
    }
    if (r !== 'baixando') { aviso('falhou', r); return; }
    $('atu-ok').classList.add('oculto');
    $('atu-texto').innerHTML = 'Baixando a versão v' + novidade.numero + '…';
    $('atu-barra').classList.remove('oculto');
    $('atu-progresso').style.width = '0';
    Nav.focar($('atu-depois'));
    clearInterval(timerProgresso);
    timerProgresso = setInterval(() => {
      const p = ponte().progressoAtualizacao();
      if (p >= 0) $('atu-progresso').style.width = p + '%';
    }, 700);
  }

  // Chamado pelo Android quando o download termina
  function aviso(estado, detalhe) {
    clearInterval(timerProgresso);
    if (estado === 'instalando') {
      mostrarJanela('Download concluído. Confirme em <b>Instalar</b> na tela do Android.'
        + '<br><small>Se aparecer "App não instalado", o APK instalado hoje foi assinado com outra chave: '
        + 'desinstale o Click uma última vez e instale o novo. Daí em diante as atualizações entram por cima.</small>', false);
    } else {
      mostrarJanela('Não consegui baixar a atualização' + (detalhe ? ' (' + detalhe + ')' : '') + '.<br><small>Confira a internet e tente de novo.</small>', true);
    }
  }

  document.addEventListener('click', (e) => { if (e.target.closest('#atu-ok')) atualizar(); });
  document.addEventListener('DOMContentLoaded', () => {
    if (ponte() && cfg().verificarAoAbrir) setTimeout(() => verificar(false), 4000);
  });

  return { verificar, aviso, versaoInstalada, get noApp() { return !!ponte(); } };
})();
