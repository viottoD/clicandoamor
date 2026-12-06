/* Clicando Amor — menu do celular, galeria em tela cheia e ano do rodapé. Sem bibliotecas. */
(function () {
    // ---------- Menu (celular) ----------
    const menu = document.querySelector('.menu');
    const navmenu = document.querySelector('.nav-menu');
    if (menu && navmenu) {
        const alternar = (abrir) => {
            menu.classList.toggle('ativo', abrir);
            navmenu.classList.toggle('ativo', abrir);
            menu.setAttribute('aria-expanded', String(abrir));
            menu.setAttribute('aria-label', abrir ? 'Fechar menu' : 'Abrir menu');
        };
        menu.addEventListener('click', () => alternar(!menu.classList.contains('ativo')));
        navmenu.addEventListener('click', (e) => { if (e.target.closest('a')) alternar(false); });
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') alternar(false); });
    }

    // ---------- Ano no rodapé ----------
    document.querySelectorAll('[data-ano]').forEach((el) => { el.textContent = new Date().getFullYear(); });

    // ---------- Galeria em tela cheia ----------
    const galeria = document.getElementById('galeria');
    const lb = document.getElementById('lightbox');
    if (!galeria || !lb || typeof lb.showModal !== 'function') return; // sem <dialog>: o link abre a foto normalmente

    const fotos = [...galeria.querySelectorAll('.foto')];
    const img = document.getElementById('lb-img');
    const contador = document.getElementById('lb-contador');
    const webp = document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp');
    let atual = 0;

    const fonte = (a) => (webp && a.dataset.grande) || a.getAttribute('href');
    function mostrar(i) {
        atual = (i + fotos.length) % fotos.length;
        const a = fotos[atual];
        img.src = fonte(a);
        img.alt = a.querySelector('img').alt;
        contador.textContent = (atual + 1) + ' / ' + fotos.length;
        // adianta a próxima foto
        const prox = new Image(); prox.src = fonte(fotos[(atual + 1) % fotos.length]);
    }

    galeria.addEventListener('click', (e) => {
        const a = e.target.closest('.foto'); if (!a) return;
        e.preventDefault();
        mostrar(fotos.indexOf(a));
        lb.showModal();
    });
    lb.addEventListener('click', (e) => {
        const b = e.target.closest('[data-lb]');
        if (b) { const acao = b.dataset.lb; if (acao === 'fechar') lb.close(); else mostrar(atual + (acao === 'prox' ? 1 : -1)); return; }
        if (e.target === lb) lb.close(); // clique fora da foto
    });
    lb.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') mostrar(atual + 1);
        if (e.key === 'ArrowLeft') mostrar(atual - 1);
    });
    lb.addEventListener('close', () => { if (fotos[atual]) fotos[atual].focus(); });

    // Abre direto pela âncora (ex.: gallery.html#foto-2, vindo da página inicial)
    let alvo = null;
    try { alvo = location.hash && document.querySelector(location.hash + '.foto'); } catch { alvo = null; }
    if (alvo) { mostrar(fotos.indexOf(alvo)); lb.showModal(); }
})();
