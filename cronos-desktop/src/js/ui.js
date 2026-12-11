'use strict';
(() => {
  // ---------- Avisos ----------
  C.toast = (msg, kind = 'info', ms = 3200) => {
    const box = C.$('#toasts');
    const ic = { info: 'info', ok: 'check', error: 'alert', warn: 'alert' }[kind] || 'info';
    const el = C.h(`<div class="toast t-${kind}">${C.icon(ic, 16)}<span>${C.esc(msg)}</span></div>`);
    box.appendChild(el);
    requestAnimationFrame(() => el.classList.add('in'));
    setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 250); }, ms);
  };

  // ---------- Diálogos ----------
  const stack = [];
  C.dialog = ({ title, body, wide, actions = [], onOpen, className = '' }) => {
    const ov = C.$('#overlay');
    const el = C.h(`<div class="dlg-wrap"><div class="dlg ${wide ? 'wide' : ''} ${className}" role="dialog" aria-modal="true">
      <div class="dlg-head"><h2>${C.esc(title)}</h2><button class="ib" data-x title="Fechar (Esc)">${C.icon('x', 16)}</button></div>
      <div class="dlg-body">${body}</div>
      <div class="dlg-foot">${actions.map((a, i) => `<button class="btn ${a.kind || ''}" data-a="${i}" ${a.left ? 'style="margin-right:auto"' : ''}>${a.label}</button>`).join('')}</div>
    </div></div>`);
    ov.appendChild(el);
    ov.classList.add('on');
    const api = {
      el,
      close() {
        el.remove();
        stack.splice(stack.indexOf(api), 1);
        if (!stack.length) ov.classList.remove('on');
      },
    };
    stack.push(api);
    el.querySelector('[data-x]').onclick = () => api.close();
    el.querySelectorAll('[data-a]').forEach((b) => {
      b.onclick = async () => {
        const a = actions[+b.dataset.a];
        if (a.onClick) { const r = await a.onClick(api); if (r === false) return; }
        api.close();
      };
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); api.close(); }
      if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !e.target.closest('[data-noenter]')) {
        const i = actions.findIndex((a) => a.kind && a.kind.includes('primary'));
        if (i >= 0) { e.preventDefault(); el.querySelector(`[data-a="${i}"]`).click(); }
      }
    });
    if (onOpen) onOpen(api);
    const f = el.querySelector('[autofocus]') || el.querySelector('input,select,textarea,button.primary');
    if (f) setTimeout(() => { f.focus(); if (f.select && f.type !== 'date') f.select(); }, 30);
    return api;
  };
  C.dialogOpen = () => stack.length > 0;

  C.confirm = (msg, { title = 'Confirmar', ok = 'Confirmar', danger = false } = {}) => new Promise((res) => {
    let done = false;
    const d = C.dialog({
      title,
      body: `<p class="dlg-text">${msg}</p>`,
      actions: [
        { label: 'Cancelar', onClick: () => { done = true; res(false); } },
        { label: ok, kind: danger ? 'danger primary' : 'primary', onClick: () => { done = true; res(true); } },
      ],
    });
    const close = d.close;
    d.close = () => { close(); if (!done) res(false); };
  });

  // ---------- Menu de contexto ----------
  C.menu = (x, y, items) => {
    const m = C.$('#ctxmenu');
    m.innerHTML = items.map((it, i) => (it.sep ? '<div class="m-sep"></div>'
      : `<button class="m-item" data-i="${i}" ${it.disabled ? 'disabled' : ''}>${it.icon ? C.icon(it.icon, 15) : '<span class="ic-sp"></span>'}<span>${C.esc(it.label)}</span>${it.kbd ? `<kbd>${it.kbd}</kbd>` : ''}</button>`)).join('');
    m.classList.add('on');
    const r = m.getBoundingClientRect();
    m.style.left = Math.min(x, innerWidth - r.width - 8) + 'px';
    m.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
    m.querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => { C.closeMenu(); items[+b.dataset.i].onClick(); }; });
  };
  C.closeMenu = () => C.$('#ctxmenu').classList.remove('on');
  document.addEventListener('mousedown', (e) => { if (!e.target.closest('#ctxmenu')) C.closeMenu(); });
  window.addEventListener('blur', C.closeMenu);

  // ---------- Dica flutuante ----------
  C.tip = {
    show(html, x, y) {
      const t = C.$('#tooltip');
      t.innerHTML = html;
      t.classList.add('on');
      const r = t.getBoundingClientRect();
      t.style.left = Math.min(x + 14, innerWidth - r.width - 10) + 'px';
      t.style.top = (y + 18 + r.height > innerHeight ? y - r.height - 10 : y + 18) + 'px';
    },
    hide() { C.$('#tooltip').classList.remove('on'); },
  };
})();
