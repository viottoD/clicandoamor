/* Navegação por controle remoto (setas + OK + Voltar).
   Qualquer elemento com a classe .focusable pode receber foco.
   Funciona também com teclado no PC (setas, Enter, Esc/Backspace). */
window.Nav = (function () {
  let atual = null;
  let interceptador = null; // usado pelo player quando está aberto
  let aoVoltar = () => {};

  function visivel(el) {
    if (!el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    return el.offsetParent !== null;
  }

  function candidatos() {
    // Só a tela aberta e o menu. Varrer o app inteiro a cada seta trava a TV box.
    const modal = document.querySelector('.modal-fundo:not(.oculto)');
    const raiz = modal || document.querySelector('.tela.ativa') || document;
    const lista = [...raiz.querySelectorAll('.focusable')];
    if (!modal) document.querySelectorAll('.topnav .focusable').forEach((el) => lista.push(el));
    return lista.filter(visivel);
  }

  function focar(el, opts = {}) {
    if (!el) return;
    if (atual) atual.classList.remove('focado');
    atual = el;
    el.classList.add('focado');
    if (el.tagName === 'INPUT') el.focus();
    else if (document.activeElement && document.activeElement.tagName === 'INPUT') document.activeElement.blur();
    if (!opts.semRolagem) el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
    el.dispatchEvent(new CustomEvent('foco', { bubbles: true }));
  }

  function mover(dir) {
    const lista = candidatos();
    if (!atual || !visivel(atual)) { focar(lista[0]); return; }
    const a = atual.getBoundingClientRect();
    const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let melhor = null, melhorPontos = Infinity;
    for (const el of lista) {
      if (el === atual) continue;
      const r = el.getBoundingClientRect();
      const bx = r.left + r.width / 2, by = r.top + r.height / 2;
      let principal, lateral;
      if (dir === 'direita') { if (r.left < a.right - 4) continue; principal = r.left - a.right; lateral = Math.abs(by - ay); }
      if (dir === 'esquerda') { if (r.right > a.left + 4) continue; principal = a.left - r.right; lateral = Math.abs(by - ay); }
      if (dir === 'baixo') { if (r.top < a.bottom - 4) continue; principal = r.top - a.bottom; lateral = Math.abs(bx - ax); }
      if (dir === 'cima') { if (r.bottom > a.top + 4) continue; principal = a.top - r.bottom; lateral = Math.abs(bx - ax); }
      const pontos = Math.max(principal, 0) + lateral * 2.5;
      if (pontos < melhorPontos) { melhorPontos = pontos; melhor = el; }
    }
    if (melhor) focar(melhor);
  }

  const DIRECOES = { ArrowUp: 'cima', ArrowDown: 'baixo', ArrowLeft: 'esquerda', ArrowRight: 'direita' };
  const VOLTAR = ['Escape', 'Backspace', 'GoBack', 'BrowserBack'];

  document.addEventListener('keydown', (e) => {
    const emInput = document.activeElement && document.activeElement.tagName === 'INPUT';
    const ehVoltar = VOLTAR.includes(e.key) || e.keyCode === 4 || e.keyCode === 10009;

    if (interceptador) {
      const r = interceptador(e, ehVoltar);
      if (r === 'passar') return;            // tecla segue para o player embutido, sem mexer no app
      if (r) { e.preventDefault(); return; }
    }

    if (emInput) {
      const inp = document.activeElement;
      if (e.key === 'Backspace') return; // apagar texto
      if (e.key === 'ArrowLeft' && inp.selectionStart > 0) return;
      if (e.key === 'ArrowRight' && inp.selectionStart < inp.value.length) return;
    }

    if (DIRECOES[e.key]) { e.preventDefault(); mover(DIRECOES[e.key]); return; }
    if (e.key === 'Enter' || e.keyCode === 23) {
      if (atual && !emInput) { e.preventDefault(); atual.click(); }
      return;
    }
    if (ehVoltar) { e.preventDefault(); aoVoltar(); }
  });

  // Clique com mouse também move o foco (útil para testar no PC)
  document.addEventListener('mousedown', (e) => {
    const el = e.target.closest('.focusable');
    if (el) focar(el, { semRolagem: true });
  });

  return {
    focar, mover,
    get atual() { return atual; },
    primeiro(seletor) { const el = [...document.querySelectorAll(seletor)].find(visivel); if (el) focar(el); return el; },
    interceptar(fn) { interceptador = fn; },
    onVoltar(fn) { aoVoltar = fn; },
    voltar() { aoVoltar(); }
  };
})();
