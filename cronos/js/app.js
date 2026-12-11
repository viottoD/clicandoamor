'use strict';
(() => {
  const S = (C.S = {
    list: [],
    project: null,
    view: localStorage.getItem('cronos.view') || 'gantt',
    sel: new Set(),
    anchor: null,
    undo: [],
    redo: [],
    showCrit: localStorage.getItem('cronos.crit') !== '0',
    showBase: localStorage.getItem('cronos.base') !== '0',
    theme: localStorage.getItem('cronos.theme') || 'dark',
    search: '',
    saving: false,
  });

  // ---------- Estado / desfazer ----------
  C.recalc = () => { if (S.project) C.schedule(S.project); };

  C.mutate = (fn) => {
    const P = S.project;
    const snap = JSON.stringify(P, C.replacer);
    try { fn(P); } catch (e) {
      S.project = JSON.parse(snap);
      C.recalc();
      throw e;
    }
    S.undo.push(snap);
    if (S.undo.length > 150) S.undo.shift();
    S.redo = [];
    C.touch();
  };

  C.touch = () => {
    C.recalc();
    C.renderHeader();
    C.renderView();
    C.save();
  };

  const restore = (from, to) => {
    if (!from.length) return;
    to.push(JSON.stringify(S.project, C.replacer));
    S.project = JSON.parse(from.pop());
    const ids = new Set(S.project.tasks.map((t) => t.id));
    S.sel = new Set([...S.sel].filter((id) => ids.has(id)));
    C.touch();
  };

  // ---------- Salvamento automático ----------
  const doSave = C.debounce(async () => {
    const P = S.project;
    if (!P) return;
    P.updated = new Date().toISOString();
    P.summary = { finish: P._s ? P._s.finish : P.start, pct: Math.round(C.actualPct(P)), tasks: P.tasks.length };
    try {
      await C.store.save(P);
      const i = S.list.findIndex((x) => x.id === P.id);
      const meta = { id: P.id, name: P.name, kind: P.kind, start: P.start, updated: P.updated, summary: P.summary };
      if (i >= 0) S.list[i] = meta; else S.list.push(meta);
      S.saving = false;
      C.renderSidebar();
      setStatus('Salvo');
    } catch (e) {
      setStatus('Erro ao salvar');
      C.toast('Não foi possível salvar: ' + e.message, 'error');
    }
  }, 500);
  C.save = () => { S.saving = true; setStatus('Salvando…'); doSave(); };
  function setStatus(t) { const el = C.$('#save-status'); if (el) { el.textContent = t; el.classList.toggle('busy', t !== 'Salvo'); } }

  // ---------- Tema ----------
  C.setTheme = (t) => {
    S.theme = t;
    localStorage.setItem('cronos.theme', t);
    document.body.classList.toggle('theme-light', t === 'light');
    document.body.classList.toggle('theme-dark', t !== 'light');
    C.store.setTheme(t);
  };

  // ---------- Abrir / listar projetos ----------
  C.openProject = async (id) => {
    if (S.project && S.project.id === id) return;
    const P = await C.store.load(id);
    if (!P) { C.toast('Projeto não encontrado.', 'error'); return; }
    normalize(P);
    S.project = P;
    S.undo = [];
    S.redo = [];
    S.sel = new Set();
    S.anchor = null;
    localStorage.setItem('cronos.last', id);
    C.recalc();
    C.renderAll();
  };

  function normalize(P) {
    P.calendar = Object.assign({ workdays: [1, 2, 3, 4, 5], holidays: [] }, P.calendar || {});
    P.tasks = (P.tasks || []).map((t) => Object.assign({ preds: [], res: [], pct: 0, level: 0, duration: 1 }, t));
    P.resources = P.resources || [];
    P.hoursPerDay = +P.hoursPerDay || 8;
    if (!C.validISO(P.start)) P.start = C.mondayOf(C.today());
  }

  async function addProject(P, open = true) {
    normalize(P);
    C.schedule(P);
    P.summary = { finish: P._s.finish, pct: Math.round(C.actualPct(P)), tasks: P.tasks.length };
    await C.store.save(P);
    S.list.push({ id: P.id, name: P.name, kind: P.kind, start: P.start, updated: P.updated, summary: P.summary });
    if (open) { S.project = null; await C.openProject(P.id); } else C.renderSidebar();
  }

  C.importFile = async (payload) => {
    if (!payload) payload = await C.store.openFile({ title: 'Importar projeto', filters: [{ name: 'Projetos (Cronos, MS Project XML)', extensions: ['cronos', 'xml', 'json'] }] });
    if (!payload) return;
    try {
      const P = C.projectFromFile(payload);
      await addProject(P);
      C.toast(`"${P.name}" importado com ${P.tasks.length} tarefas.`, 'ok');
    } catch (e) {
      C.toast(e.message, 'error', 5000);
    }
  };

  // ---------- Render ----------
  C.renderAll = () => { C.renderSidebar(); C.renderHeader(); C.renderView(); };

  C.renderSidebar = () => {
    const sb = C.$('#sidebar');
    const q = S.search.trim().toLowerCase();
    const items = S.list.filter((p) => !q || (p.name || '').toLowerCase().includes(q)).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'pt-BR'));
    const group = (kind, title, icon) => {
      const g = items.filter((p) => (p.kind || 'projeto') === kind);
      if (!g.length) return '';
      return `<div class="sb-group"><div class="sb-gt">${title}<span>${g.length}</span></div>${g.map((p) => {
        const pct = p.summary ? p.summary.pct : 0;
        return `<button class="sb-item ${S.project && S.project.id === p.id ? 'on' : ''}" data-open="${p.id}" title="${C.esc(p.name)}">
          <span class="sb-ic k-${kind}">${C.icon(icon, 15)}</span>
          <span class="sb-tx"><span class="sb-n">${C.esc(p.name)}</span><span class="sb-s">${p.summary ? `até ${C.fmtDate(p.summary.finish)} · ${pct}%` : ''}</span><span class="sb-pb"><i style="width:${pct}%"></i></span></span>
        </button>`;
      }).join('')}</div>`;
    };
    sb.innerHTML = `
      <div class="sb-top">
        <div class="sb-search">${C.icon('search', 14)}<input id="sb-q" placeholder="Buscar projeto" value="${C.esc(S.search)}"></div>
        <button class="ib" data-new title="Novo projeto (Ctrl+N)">${C.icon('plus', 17)}</button>
      </div>
      <div class="sb-list">${group('projeto', 'Projetos', 'briefcase')}${group('parada', 'Paradas', 'wrench')}${!items.length ? `<div class="sb-empty">${q ? 'Nada encontrado.' : 'Nenhum projeto ainda.'}</div>` : ''}</div>
      ${folderCard()}${updateCard()}
      <div class="sb-foot">
        <button class="sb-btn" data-import>${C.icon('upload', 15)}Importar</button>
        <button class="ib" data-folder title="Pasta dos projetos">${C.icon('folder', 16)}</button>
        ${C.store.web ? `<button class="ib" data-winapp title="Baixar o Cronos para Windows">${C.icon('download', 16)}</button>` : ''}
        <button class="ib" data-theme title="Tema claro/escuro">${C.icon(S.theme === 'light' ? 'moon' : 'sun', 16)}</button>
        <button class="ib" data-help title="Atalhos e ajuda (F1)">${C.icon('info', 16)}</button>
      </div>`;
    const qi = C.$('#sb-q', sb);
    qi.oninput = () => { S.search = qi.value; const pos = qi.selectionStart; C.renderSidebar(); const n = C.$('#sb-q'); n.focus(); n.setSelectionRange(pos, pos); };
    sb.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => C.openProject(b.dataset.open); });
    sb.querySelectorAll('[data-open]').forEach((b) => {
      b.oncontextmenu = (e) => {
        e.preventDefault();
        C.openProject(b.dataset.open).then(() => projectMenu(e.clientX, e.clientY));
      };
    });
    sb.querySelector('[data-new]').onclick = () => C.newProjectDialog();
    sb.querySelector('[data-import]').onclick = () => C.importFile();
    sb.querySelector('[data-theme]').onclick = () => { C.setTheme(S.theme === 'light' ? 'dark' : 'light'); C.renderAll(); };
    sb.querySelector('[data-help]').onclick = () => C.helpDialog();
    const up = sb.querySelector('[data-update]');
    if (up) up.onclick = () => C.installUpdate();
    const f = sb.querySelector('[data-folder]');
    if (f) f.onclick = (e) => folderMenu(e.currentTarget);
    const wa = sb.querySelector('[data-winapp]');
    if (wa) wa.onclick = () => window.open(WIN_APP, '_blank');
    sb.querySelectorAll('[data-choose]').forEach((b) => { b.onclick = () => C.changeFolder(); });
    const gr = sb.querySelector('[data-grant]');
    if (gr) gr.onclick = () => C.grantFolder();
    const dm = sb.querySelector('[data-dismiss]');
    if (dm) dm.onclick = () => { localStorage.setItem('cronos.noFsTip', '1'); C.renderSidebar(); };
  };

  C.renderHeader = () => {
    const h = C.$('#phead');
    const tt = C.$('#tb-project');
    const P = S.project;
    if (!P) { h.innerHTML = ''; tt.textContent = ''; return; }
    tt.textContent = P.name;
    const s = P._s;
    const pct = Math.round(C.actualPct(P));
    const kindLbl = P.kind === 'parada' ? 'Parada' : 'Projeto';
    h.innerHTML = `
      <div class="ph-row">
        <div class="ph-title">
          <span class="badge k-${P.kind || 'projeto'}">${C.icon(P.kind === 'parada' ? 'wrench' : 'briefcase', 13)}${kindLbl}</span>
          <h1 title="Clique para editar o projeto" data-settings>${C.esc(P.name)}</h1>
        </div>
        <div class="ph-actions">
          <div class="ph-prog" title="${pct}% concluído"><div class="ring sm" style="--p:${pct}"><b>${pct}%</b></div></div>
          <button class="btn" data-baseline title="Guardar as datas atuais como linha de base para comparar depois">${C.icon('layers', 15)}Linha de base</button>
          <button class="btn" data-export>${C.icon('download', 15)}Exportar</button>
          <button class="ib" data-settings title="Configurações do projeto">${C.icon('sliders', 17)}</button>
          <button class="ib" data-more title="Mais">${C.icon('more', 17)}</button>
        </div>
      </div>
      <div class="ph-row ph-sub">
        <div class="ph-meta">
          <span>${C.icon('calendar', 13)} ${P.tasks.length ? `${C.fmtDateFull(s.start)} → ${C.fmtDateFull(s.finish)}` : `Início ${C.fmtDateFull(P.start)}`}</span>
          ${P.tasks.length ? `<span>${C.icon('clock', 13)} ${C.fmtNum(s.workdays)} dias úteis</span>` : ''}
          <span>${C.icon('gantt', 13)} ${P.tasks.length} tarefas</span>
          ${P.owner ? `<span>${C.icon('users', 13)} ${C.esc(P.owner)}</span>` : ''}
        </div>
        <div class="tabs">
          <button data-view="gantt" class="${S.view === 'gantt' ? 'on' : ''}">${C.icon('gantt', 15)}Gantt</button>
          <button data-view="resources" class="${S.view === 'resources' ? 'on' : ''}">${C.icon('users', 15)}Recursos</button>
          <button data-view="dashboard" class="${S.view === 'dashboard' ? 'on' : ''}">${C.icon('dashboard', 15)}Painel</button>
        </div>
      </div>`;
    h.querySelectorAll('[data-view]').forEach((b) => { b.onclick = () => C.setView(b.dataset.view); });
    h.querySelectorAll('[data-settings]').forEach((b) => { b.onclick = () => C.projectDialog(); });
    h.querySelector('[data-baseline]').onclick = () => C.actions.baseline();
    h.querySelector('[data-export]').onclick = (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      C.menu(r.left, r.bottom + 6, [
        { label: 'PDF do cronograma', icon: 'printer', onClick: () => C.exportPDF() },
        { label: 'Planilha (Excel / CSV)', icon: 'file', onClick: () => exportAs('csv') },
        { label: 'MS Project (XML)', icon: 'gantt', onClick: () => exportAs('xml') },
        { sep: true },
        { label: 'Arquivo Cronos (para enviar)', icon: 'download', onClick: () => exportAs('cronos') },
      ]);
    };
    h.querySelector('[data-more]').onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); projectMenu(r.left - 160, r.bottom + 6); };
  };

  function projectMenu(x, y) {
    C.menu(x, y, [
      { label: 'Configurações do projeto', icon: 'sliders', onClick: () => C.projectDialog() },
      { label: 'Duplicar projeto', icon: 'copy', onClick: () => C.actions.duplicateProject() },
      { label: 'Limpar linha de base', icon: 'layers', onClick: () => C.actions.clearBaseline(), disabled: !S.project.tasks.some((t) => t.base) },
      { sep: true },
      { label: 'Excluir projeto', icon: 'trash', onClick: () => C.actions.deleteProject() },
    ]);
  }

  C.setView = (v) => {
    S.view = v;
    localStorage.setItem('cronos.view', v);
    C.renderHeader();
    C.renderView();
  };

  C.renderView = () => {
    const root = C.$('#view');
    const fst = C.store.folder ? C.store.folder() : {};
    if (!S.project && fst.name && !fst.ok) {
      root.innerHTML = `<div class="welcome"><img src="img/logo.svg" alt=""><h2>Reabrir seus projetos</h2><p>Os projetos estão na pasta <b>${C.esc(fst.name)}</b>. O navegador pede sua permissão para usá-la de novo.</p>
        <div class="wl-a"><button class="btn primary" data-grant2>${C.icon('folder', 15)}Permitir acesso à pasta</button><button class="btn" data-choose2>Escolher outra pasta</button></div></div>`;
      root.querySelector('[data-grant2]').onclick = () => C.grantFolder();
      root.querySelector('[data-choose2]').onclick = () => C.changeFolder();
      return;
    }
    if (!S.project) {
      root.innerHTML = `<div class="welcome"><img src="img/logo.svg" alt=""><h2>Bem-vindo ao Cronos</h2><p>Monte cronogramas de projetos e paradas com Gantt, caminho crítico e recursos.</p>
        <div class="wl-a"><button class="btn primary" data-new>${C.icon('plus', 15)}Novo projeto</button><button class="btn" data-import>${C.icon('upload', 15)}Importar do MS Project</button></div></div>`;
      root.querySelector('[data-new]').onclick = () => C.newProjectDialog();
      root.querySelector('[data-import]').onclick = () => C.importFile();
      return;
    }
    root.className = 'view-' + S.view;
    if (S.view === 'resources') C.resourcesView.render(root);
    else if (S.view === 'dashboard') C.dashboardView.render(root);
    else C.gantt.render(root);
  };

  // ---------- Exportação ----------
  async function exportAs(kind) {
    const P = S.project;
    const base = C.fileSafe(P.name);
    let r;
    if (kind === 'csv') r = await C.store.saveFile({ defaultPath: base + '.csv', content: C.toCSV(P), bom: true, filters: [{ name: 'Planilha CSV', extensions: ['csv'] }] });
    else if (kind === 'xml') r = await C.store.saveFile({ defaultPath: base + '.xml', content: C.toMSPXML(P), filters: [{ name: 'MS Project XML', extensions: ['xml'] }] });
    else r = await C.store.saveFile({ defaultPath: base + '.cronos', content: JSON.stringify(C.clone(P), null, 1), filters: [{ name: 'Projeto Cronos', extensions: ['cronos'] }] });
    if (r) C.toast('Arquivo exportado.', 'ok');
  }

  C.exportPDF = async () => {
    const P = S.project;
    if (!P.tasks.length) { C.toast('O cronograma está vazio.', 'warn'); return; }
    const root = C.$('#print-root');
    const vis = C.gantt.visible(P);
    const tableW = 560;
    const total = 1500;
    const days = C.diffDays(P._s.start, P._s.finish) + 1;
    const mode = C.gantt.modeOf((total - tableW) / (days + 16));
    const a = C.addDays(P._s.start, -3);
    const rr = { a: mode === 'mes' ? a.slice(0, 8) + '01' : C.mondayOf(a), b: C.addDays(P._s.finish, 12) };
    rr.days = C.diffDays(rr.a, rr.b) + 1;
    const px = (total - tableW) / rr.days;
    const ch = C.gantt.chartHTML(P, vis, px, rr, { print: true, crit: S.showCrit, base: S.showBase });
    const pct = Math.round(C.actualPct(P));
    root.innerHTML = `<div class="pr">
      <div class="pr-head"><div><h1>${C.esc(P.name)}</h1><p>${P.kind === 'parada' ? 'Parada' : 'Projeto'} · ${C.fmtDateFull(P._s.start)} a ${C.fmtDateFull(P._s.finish)} · ${C.fmtNum(P._s.workdays)} dias úteis · ${pct}% concluído${P.owner ? ' · ' + C.esc(P.owner) : ''}</p></div><div class="pr-gen">Emitido em ${C.fmtDateFull(C.today())}</div></div>
      <div class="pr-body">
        <div class="pr-tbl" style="width:${tableW}px">
          <div class="pr-th"><span>#</span><span>Tarefa</span><span>Dur.</span><span>Início</span><span>Término</span><span>%</span></div>
          ${vis.map((t) => `<div class="pr-tr ${t._sum ? 'sum' : ''} ${S.showCrit && t._crit ? 'crit' : ''}"><span>${t._i + 1}</span><span style="padding-left:${t.level * 12}px">${C.esc(t.name)}</span><span>${t._dur}d</span><span>${C.fmtDate(t._start)}</span><span>${C.fmtDate(t._finish)}</span><span>${Math.round(t._sum ? t._pct : +t.pct || 0)}%</span></div>`).join('')}
        </div>
        <div class="pr-chart" style="width:${ch.W}px">
          <div class="g-chead-in" style="width:${ch.W}px">${ch.head}</div>
          <div class="g-canvas" style="width:${ch.W}px;height:${ch.H}px">${ch.canvas}</div>
        </div>
      </div>
      <div class="pr-legend"><span><i class="lg-bar"></i>Tarefa</span><span><i class="lg-crit"></i>Caminho crítico</span><span><i class="lg-sum"></i>Resumo</span><span><i class="lg-ms"></i>Marco</span>${P.tasks.some((t) => t.base) ? '<span><i class="lg-bl"></i>Linha de base</span>' : ''}</div>
    </div>`;
    try {
      const out = await C.store.pdf({ defaultPath: C.fileSafe(P.name) + '.pdf', pageSize: 'A3', landscape: true });
      if (out && C.store.electron) C.toast('PDF salvo e aberto.', 'ok');
    } finally {
      setTimeout(() => { root.innerHTML = ''; }, 500);
    }
  };

  // ---------- Ações ----------
  const A = (C.actions = {});
  const T = () => S.project.tasks;
  const selIdx = () => T().map((t, i) => (S.sel.has(t.id) ? i : -1)).filter((i) => i >= 0);
  const subtreeEnd = (i) => { const tasks = T(); let e = i + 1; while (e < tasks.length && tasks[e].level > tasks[i].level) e++; return e; };

  A.select = (id, e = {}) => {
    const vis = C.gantt.vis || T();
    if (e.shiftKey && S.anchor) {
      const a = vis.findIndex((t) => t.id === S.anchor);
      const b = vis.findIndex((t) => t.id === id);
      if (a >= 0 && b >= 0) S.sel = new Set(vis.slice(Math.min(a, b), Math.max(a, b) + 1).map((t) => t.id));
    } else if (e.ctrlKey || e.metaKey) {
      if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id);
      S.anchor = id;
    } else {
      S.sel = new Set([id]);
      S.anchor = id;
    }
    C.gantt.refreshSelection();
  };

  A.moveSel = (dir, extend) => {
    const vis = C.gantt.vis || [];
    if (!vis.length) return;
    const cur = S.anchor && S.sel.has(S.anchor) ? S.anchor : [...S.sel].pop();
    let i = vis.findIndex((t) => t.id === cur);
    i = C.clamp(i < 0 ? 0 : i + dir, 0, vis.length - 1);
    if (extend) { S.sel.add(vis[i].id); C.gantt.refreshSelection(); S.anchor = vis[i].id; } else A.select(vis[i].id);
    C.gantt.scrollToTask(vis[i].id);
  };

  A.addTask = ({ milestone = false, atEnd = false } = {}) => {
    if (S.view !== 'gantt') C.setView('gantt');
    const t = { id: C.uid(), name: milestone ? 'Novo marco' : 'Nova tarefa', duration: milestone ? 0 : 1, level: 0, preds: [], pct: 0, res: [], notes: '' };
    C.mutate((P) => {
      const idx = selIdx();
      if (atEnd || !idx.length) {
        const last = P.tasks[P.tasks.length - 1];
        t.level = last ? (last._sum ? last.level + 1 : last.level) : 0;
        if (last && last._sum && last.collapsed) t.level = last.level;
        P.tasks.push(t);
      } else {
        const i = idx[idx.length - 1];
        const cur = P.tasks[i];
        if (cur._sum && !cur.collapsed) { t.level = cur.level + 1; P.tasks.splice(i + 1, 0, t); }
        else { t.level = cur.level; P.tasks.splice(subtreeEnd(i), 0, t); }
      }
    });
    S.sel = new Set([t.id]);
    S.anchor = t.id;
    C.gantt.refreshSelection();
    C.gantt.scrollToTask(t.id);
    C.gantt.edit(t.id, 'name');
  };
  A.addMilestone = () => A.addTask({ milestone: true });

  A.indent = () => {
    const idx = selIdx();
    if (!idx.length) return;
    C.mutate((P) => {
      const done = new Set();
      for (const i of idx) {
        if (done.has(i) || i === 0) continue;
        const e = subtreeEnd(i);
        if (P.tasks[i - 1].level < P.tasks[i].level) continue;
        for (let k = i; k < e; k++) { P.tasks[k].level++; done.add(k); }
      }
    });
  };

  A.outdent = () => {
    const idx = selIdx();
    if (!idx.length) return;
    C.mutate((P) => {
      const done = new Set();
      for (const i of idx) {
        if (done.has(i) || P.tasks[i].level === 0) continue;
        const e = subtreeEnd(i);
        for (let k = i; k < e; k++) { P.tasks[k].level--; done.add(k); }
      }
    });
  };

  A.moveUp = () => {
    const idx = selIdx();
    if (idx.length !== 1) { if (idx.length) C.toast('Selecione uma tarefa só para mover.', 'warn'); return; }
    const i = idx[0];
    const tasks = T();
    const lv = tasks[i].level;
    let j = i - 1;
    while (j >= 0 && tasks[j].level > lv) j--;
    if (j < 0 || tasks[j].level < lv) return;
    C.mutate((P) => { const e = subtreeEnd(i); const block = P.tasks.splice(i, e - i); P.tasks.splice(j, 0, ...block); });
    C.gantt.scrollToTask(tasks[i].id);
  };

  A.moveDown = () => {
    const idx = selIdx();
    if (idx.length !== 1) { if (idx.length) C.toast('Selecione uma tarefa só para mover.', 'warn'); return; }
    const i = idx[0];
    const tasks = T();
    const e = subtreeEnd(i);
    if (e >= tasks.length || tasks[e].level !== tasks[i].level) return;
    const f = subtreeEnd(e);
    C.mutate((P) => { const block = P.tasks.splice(i, e - i); P.tasks.splice(i + (f - e), 0, ...block); });
  };

  A.remove = async () => {
    const idx = selIdx();
    if (!idx.length) return;
    const ids = new Set();
    for (const i of idx) for (let k = i, e = subtreeEnd(i); k < e; k++) ids.add(T()[k].id);
    if (ids.size > 1 && !(await C.confirm(`Excluir ${ids.size} tarefas (incluindo as subtarefas)?`, { ok: 'Excluir', danger: true }))) return;
    const first = idx[0];
    C.mutate((P) => {
      P.tasks = P.tasks.filter((t) => !ids.has(t.id));
      P.tasks.forEach((t) => { t.preds = (t.preds || []).filter((p) => !ids.has(p.id)); });
    });
    const next = T()[Math.min(first, T().length - 1)];
    S.sel = new Set(next ? [next.id] : []);
    S.anchor = next ? next.id : null;
    C.gantt.refreshSelection();
  };

  A.link = () => {
    const idx = selIdx();
    if (!idx.length) return;
    C.mutate((P) => {
      const list = idx.length === 1 ? [idx[0] - 1, idx[0]].filter((i) => i >= 0) : idx;
      if (list.length < 2) return;
      for (let k = 1; k < list.length; k++) {
        const a = P.tasks[list[k - 1]];
        const b = P.tasks[list[k]];
        if (!(b.preds || []).some((p) => p.id === a.id) && !(a.preds || []).some((p) => p.id === b.id)) b.preds.push({ id: a.id, type: 'FS', lag: 0 });
      }
    });
  };

  A.unlink = () => {
    const idx = selIdx();
    if (!idx.length) return;
    const ids = new Set(idx.map((i) => T()[i].id));
    C.mutate((P) => {
      if (ids.size === 1) {
        const [id] = ids;
        P.tasks.forEach((t) => { if (t.id === id) t.preds = []; else t.preds = (t.preds || []).filter((p) => p.id !== id); });
      } else {
        P.tasks.forEach((t) => { if (ids.has(t.id)) t.preds = (t.preds || []).filter((p) => !ids.has(p.id)); });
      }
    });
  };

  A.info = () => { const idx = selIdx(); if (idx.length) C.openTaskDialog(T()[idx[0]].id); };
  A.undo = () => restore(S.undo, S.redo);
  A.redo = () => restore(S.redo, S.undo);

  A.toggleCollapse = (id) => {
    const t = T().find((x) => x.id === id);
    if (!t) return;
    t.collapsed = !t.collapsed;
    C.renderView();
    C.save();
  };

  A.toggleCrit = () => { S.showCrit = !S.showCrit; localStorage.setItem('cronos.crit', S.showCrit ? '1' : '0'); C.renderView(); };
  A.toggleBase = () => { S.showBase = !S.showBase; localStorage.setItem('cronos.base', S.showBase ? '1' : '0'); C.renderView(); };

  A.baseline = async () => {
    const P = S.project;
    if (!P.tasks.length) return;
    const had = P.tasks.some((t) => t.base);
    if (had && !(await C.confirm('Substituir a linha de base atual pelas datas de agora?', { ok: 'Substituir' }))) return;
    C.mutate((Q) => {
      Q.tasks.forEach((t) => { t.base = { start: t._start, finish: t._finish, dur: t._dur }; });
      Q.baselineDate = C.today();
    });
    S.showBase = true;
    localStorage.setItem('cronos.base', '1');
    C.renderView();
    C.toast('Linha de base salva. As barras cinza mostram o plano original.', 'ok');
  };

  A.clearBaseline = () => {
    C.mutate((Q) => { Q.tasks.forEach((t) => { delete t.base; }); delete Q.baselineDate; });
    C.toast('Linha de base removida.', 'ok');
  };

  A.duplicateProject = async () => {
    const P = C.clone(S.project);
    P.id = C.uid();
    P.name += ' (cópia)';
    P.created = P.updated = new Date().toISOString();
    await addProject(P);
    C.toast('Projeto duplicado.', 'ok');
  };

  A.deleteProject = async () => {
    const P = S.project;
    if (!(await C.confirm(`Excluir o projeto <b>${C.esc(P.name)}</b>?${C.store.electron ? '<br><span class="muted">O arquivo vai para a pasta Cronos/lixeira, em Documentos.</span>' : ''}`, { title: 'Excluir projeto', ok: 'Excluir', danger: true }))) return;
    await C.store.remove(P.id);
    S.list = S.list.filter((x) => x.id !== P.id);
    S.project = null;
    const next = S.list[0];
    if (next) await C.openProject(next.id); else C.renderAll();
  };

  A.contextMenu = (x, y) => {
    const n = S.sel.size;
    C.menu(x, y, [
      { label: 'Informações da tarefa', icon: 'info', kbd: 'Shift+F2', onClick: A.info, disabled: n !== 1 },
      { label: 'Renomear', icon: 'edit', kbd: 'F2', onClick: () => C.gantt.edit([...S.sel][0], 'name'), disabled: n !== 1 },
      { sep: true },
      { label: 'Nova tarefa abaixo', icon: 'plus', kbd: 'Insert', onClick: () => A.addTask() },
      { label: 'Novo marco abaixo', icon: 'milestone', onClick: () => A.addMilestone() },
      { sep: true },
      { label: 'Transformar em subtarefa', icon: 'indent', kbd: 'Alt+Shift+→', onClick: A.indent },
      { label: 'Subir um nível', icon: 'outdent', kbd: 'Alt+Shift+←', onClick: A.outdent },
      { label: n > 1 ? 'Vincular as selecionadas' : 'Vincular à anterior', icon: 'link', kbd: 'Ctrl+F2', onClick: A.link },
      { label: 'Desvincular', icon: 'unlink', onClick: A.unlink },
      { sep: true },
      { label: n > 1 ? `Excluir ${n} tarefas` : 'Excluir tarefa', icon: 'trash', kbd: 'Delete', onClick: A.remove },
    ]);
  };

  // ---------- Diálogo: tarefa ----------
  C.openTaskDialog = (id) => {
    const P = S.project;
    const t = P.tasks.find((x) => x.id === id);
    if (!t) return;
    const isSum = t._sum;
    const others = P.tasks.filter((x) => x.id !== t.id);
    const taskOpt = (sel) => others.map((x) => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${x._i + 1} — ${C.esc(x.name)}</option>`).join('');
    const resOpt = (sel) => P.resources.map((r) => `<option value="${r.id}" ${r.id === sel ? 'selected' : ''}>${C.esc(r.name)}</option>`).join('');
    const predRow = (p = {}) => `<div class="lrow" data-pred><select class="in" data-k="id">${taskOpt(p.id)}</select>
      <select class="in" data-k="type">${Object.keys(C.LINK_NAME).map((k) => `<option value="${k}" ${(C.LINK_EN[p.type] || 'FS') === k ? 'selected' : ''}>${C.LINK_NAME[k]}</option>`).join('')}</select>
      <input class="in num" data-k="lag" type="number" step="1" value="${+p.lag || 0}" title="Latência em dias (negativo = antecipação)"><span class="unit">dias</span>
      <button class="ib sm" data-rm>${C.icon('x', 14)}</button></div>`;
    const resRow = (a = {}) => `<div class="lrow" data-res><select class="in" data-k="id">${resOpt(a.id)}</select>
      <input class="in num" data-k="units" type="number" min="1" max="1000" step="5" value="${+a.units || 100}"><span class="unit">%</span>
      <button class="ib sm" data-rm>${C.icon('x', 14)}</button></div>`;
    const varTxt = t.base ? (() => { const v = C.diffDays(t.base.finish, t._finish); return v ? `${v > 0 ? '+' : ''}${v} dias` : 'sem variação'; })() : '—';

    C.dialog({
      title: isSum ? 'Informações da fase' : t._ms ? 'Informações do marco' : 'Informações da tarefa',
      wide: true,
      body: `
        <div class="form">
          <label class="fl full">Nome<input class="in" id="f-name" value="${C.esc(t.name)}" autofocus></label>
          ${isSum ? '' : `
          <label class="fl">Duração (dias úteis)<input class="in" id="f-dur" type="number" min="0" step="1" value="${+t.duration || 0}"></label>
          <label class="fl">Não iniciar antes de<input class="in" id="f-cons" type="date" value="${t.constraint || ''}"></label>
          <label class="fl">% concluído<div class="rng"><input id="f-pct" type="range" min="0" max="100" step="5" value="${+t.pct || 0}"><output id="f-pcto">${+t.pct || 0}%</output></div></label>
          <label class="fl">Custo fixo (R$)<input class="in" id="f-cost" type="number" min="0" step="10" value="${+t.fixedCost || 0}"></label>`}
        </div>
        <div class="facts">
          <div><span>EDT</span><b>${t._wbs}</b></div>
          <div><span>Início</span><b>${C.fmtDateFull(t._start)}</b></div>
          <div><span>Término</span><b>${C.fmtDateFull(t._finish)}</b></div>
          <div><span>Folga total</span><b>${C.fmtDur(Math.max(0, t._tf))}</b></div>
          <div><span>Crítica</span><b class="${t._crit ? 'bad' : ''}">${t._crit ? 'Sim' : 'Não'}</b></div>
          <div><span>Variação (linha de base)</span><b>${varTxt}</b></div>
        </div>
        <div class="sec"><div class="sec-h"><h3>Predecessoras</h3><button class="btn sm" data-addpred ${others.length ? '' : 'disabled'}>${C.icon('plus', 14)}Adicionar</button></div><div id="f-preds" data-noenter>${(t.preds || []).map(predRow).join('')}</div></div>
        ${isSum ? '' : `<div class="sec"><div class="sec-h"><h3>Recursos</h3><div class="sec-a"><input class="in sm" id="f-newres" placeholder="Novo recurso…"><button class="btn sm" data-addres>${C.icon('plus', 14)}Adicionar</button></div></div><div id="f-res" data-noenter>${(t.res || []).map(resRow).join('')}</div></div>`}
        <div class="sec"><div class="sec-h"><h3>Notas</h3></div><textarea class="in" id="f-notes" rows="3" placeholder="Observações, materiais, permissões…">${C.esc(t.notes || '')}</textarea></div>`,
      actions: [
        { label: 'Excluir', kind: 'ghost danger', left: true, onClick: () => { S.sel = new Set([t.id]); A.remove(); } },
        { label: 'Cancelar' },
        {
          label: 'Salvar', kind: 'primary', onClick: (dlg) => {
            const el = dlg.el;
            const preds = C.$$('[data-pred]', el).map((r) => ({ id: C.$('[data-k=id]', r).value, type: C.$('[data-k=type]', r).value, lag: Math.round(+C.$('[data-k=lag]', r).value || 0) }));
            const seen = new Set();
            const predsU = preds.filter((p) => p.id && !seen.has(p.id) && seen.add(p.id));
            const newRes = el.querySelector('#f-newres');
            try {
              C.mutate((Q) => {
                const q = Q.tasks.find((x) => x.id === id);
                q.name = el.querySelector('#f-name').value.trim() || q.name;
                q.preds = predsU;
                q.notes = el.querySelector('#f-notes').value;
                if (!isSum) {
                  q.duration = Math.max(0, Math.round(+el.querySelector('#f-dur').value || 0));
                  const c = el.querySelector('#f-cons').value;
                  if (c) q.constraint = c; else delete q.constraint;
                  q.pct = +el.querySelector('#f-pct').value || 0;
                  q.fixedCost = Math.max(0, +el.querySelector('#f-cost').value || 0);
                  const rs = C.$$('[data-res]', el).map((r) => ({ id: C.$('[data-k=id]', r).value, units: C.clamp(Math.round(+C.$('[data-k=units]', r).value || 100), 1, 1000) }));
                  const seenR = new Set();
                  q.res = rs.filter((a) => a.id && !seenR.has(a.id) && seenR.add(a.id));
                  if (newRes && newRes.value.trim()) q.res.push(...C.parseRes(newRes.value, Q).filter((a) => !seenR.has(a.id)));
                }
              });
            } catch (e) { C.toast(e.message, 'error'); return false; }
            return true;
          },
        },
      ],
      onOpen: (dlg) => {
        const el = dlg.el;
        const pr = el.querySelector('#f-pct');
        if (pr) pr.oninput = () => { el.querySelector('#f-pcto').textContent = pr.value + '%'; };
        el.addEventListener('click', (e) => {
          if (e.target.closest('[data-rm]')) e.target.closest('.lrow').remove();
          if (e.target.closest('[data-addpred]')) el.querySelector('#f-preds').insertAdjacentHTML('beforeend', predRow({ id: (others.filter((x) => x._i < t._i).pop() || others[0]).id }));
          if (e.target.closest('[data-addres]')) {
            const nr = el.querySelector('#f-newres');
            if (nr.value.trim()) {
              const name = nr.value.trim();
              let r = P.resources.find((x) => x.name.toLowerCase() === name.toLowerCase());
              if (!r) { r = { id: C.uid(), name, role: '', capacity: +P.hoursPerDay || 8, cost: 0, color: C.colorFor(P.resources.length) }; P.resources.push(r); }
              nr.value = '';
              C.$$('[data-res] select', el).forEach((s) => { if (!s.querySelector(`option[value="${r.id}"]`)) s.insertAdjacentHTML('beforeend', `<option value="${r.id}">${C.esc(r.name)}</option>`); });
              el.querySelector('#f-res').insertAdjacentHTML('beforeend', resRow({ id: r.id }));
            } else if (P.resources.length) el.querySelector('#f-res').insertAdjacentHTML('beforeend', resRow({ id: P.resources[0].id }));
            else nr.focus();
          }
        });
      },
    });
  };

  // ---------- Diálogo: projeto ----------
  const wdBoxes = (sel) => C.WEEKDAYS.map((n, i) => `<label class="wd"><input type="checkbox" value="${i}" ${sel.includes(i) ? 'checked' : ''}><span>${n}</span></label>`).join('');

  C.projectDialog = () => {
    const P = S.project;
    C.dialog({
      title: 'Configurações do projeto',
      wide: true,
      body: `<div class="form">
        <label class="fl full">Nome<input class="in" id="p-name" value="${C.esc(P.name)}" autofocus></label>
        <div class="fl">Tipo<div class="seg in-seg" id="p-kind"><button data-k="projeto" class="${P.kind !== 'parada' ? 'on' : ''}">${C.icon('briefcase', 14)}Projeto</button><button data-k="parada" class="${P.kind === 'parada' ? 'on' : ''}">${C.icon('wrench', 14)}Parada</button></div></div>
        <label class="fl">Data de início<input class="in" id="p-start" type="date" value="${P.start}"></label>
        <label class="fl">Responsável<input class="in" id="p-owner" value="${C.esc(P.owner || '')}" placeholder="Opcional"></label>
        <label class="fl">Horas por dia<input class="in" id="p-hpd" type="number" min="1" max="24" step="0.5" value="${+P.hoursPerDay || 8}"></label>
        <label class="fl full">Descrição<textarea class="in" id="p-desc" rows="2">${C.esc(P.description || '')}</textarea></label>
        <div class="fl full">Dias de trabalho<div class="wds" id="p-wd">${wdBoxes(P.calendar.workdays)}</div></div>
        <label class="fl full">Feriados e dias sem trabalho <span class="muted">(um por linha, dd/mm/aaaa)</span><textarea class="in" id="p-hol" rows="3" placeholder="25/12/2026">${(P.calendar.holidays || []).map(C.fmtDateFull).join('\n')}</textarea></label>
      </div>`,
      actions: [
        { label: 'Cancelar' },
        {
          label: 'Salvar', kind: 'primary', onClick: (dlg) => {
            const el = dlg.el;
            const wd = C.$$('#p-wd input:checked', el).map((i) => +i.value);
            if (!wd.length) { C.toast('Escolha pelo menos um dia de trabalho.', 'error'); return false; }
            const hol = [];
            for (const line of el.querySelector('#p-hol').value.split(/\n|;|,/).map((s) => s.trim()).filter(Boolean)) {
              const iso = C.parseDateInput(line);
              if (!iso) { C.toast(`Data de feriado inválida: ${line}`, 'error'); return false; }
              hol.push(iso);
            }
            const start = el.querySelector('#p-start').value;
            if (!C.validISO(start)) { C.toast('Informe a data de início.', 'error'); return false; }
            C.mutate((Q) => {
              Q.name = el.querySelector('#p-name').value.trim() || Q.name;
              Q.kind = el.querySelector('#p-kind .on').dataset.k;
              Q.start = start;
              Q.owner = el.querySelector('#p-owner').value.trim();
              Q.hoursPerDay = C.clamp(+el.querySelector('#p-hpd').value || 8, 1, 24);
              Q.description = el.querySelector('#p-desc').value;
              Q.calendar.workdays = wd;
              Q.calendar.holidays = [...new Set(hol)].sort();
            });
            C.renderSidebar();
            return true;
          },
        },
      ],
      onOpen: (dlg) => segToggle(dlg.el.querySelector('#p-kind')),
    });
  };

  function segToggle(seg) {
    seg.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      e.preventDefault();
      seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    });
  }

  C.newProjectDialog = () => {
    C.dialog({
      title: 'Novo projeto',
      body: `<div class="form">
        <label class="fl full">Nome<input class="in" id="n-name" placeholder="Ex.: Parada da linha 3" autofocus></label>
        <div class="fl">Tipo<div class="seg in-seg" id="n-kind"><button data-k="projeto" class="on">${C.icon('briefcase', 14)}Projeto</button><button data-k="parada">${C.icon('wrench', 14)}Parada</button></div></div>
        <label class="fl">Data de início<input class="in" id="n-start" type="date" value="${C.mondayOf(C.today())}"></label>
        <label class="fl full">Começar com
          <select class="in" id="n-tpl"><option value="">Cronograma em branco</option><option value="parada">Exemplo: parada de manutenção</option><option value="projeto">Exemplo: projeto de instalação</option></select>
        </label>
      </div>`,
      actions: [
        { label: 'Cancelar' },
        {
          label: 'Criar projeto', kind: 'primary', onClick: async (dlg) => {
            const el = dlg.el;
            const tpl = el.querySelector('#n-tpl').value;
            const name = el.querySelector('#n-name').value.trim();
            const kind = el.querySelector('#n-kind .on').dataset.k;
            const start = el.querySelector('#n-start').value || C.mondayOf(C.today());
            let P;
            if (tpl) {
              P = tpl === 'parada' ? C.sampleShutdown() : C.sampleProject();
              const shift = C.diffDays(P.start, start);
              P.start = start;
              P.tasks.forEach((t) => { if (t.constraint) t.constraint = C.addDays(t.constraint, shift); t.pct = 0; });
              if (name) P.name = name;
              P.kind = kind;
            } else P = C.newProject({ name: name || 'Novo projeto', kind, start });
            await addProject(P);
            S.view = 'gantt';
            C.renderAll();
            return true;
          },
        },
      ],
      onOpen: (dlg) => segToggle(dlg.el.querySelector('#n-kind')),
    });
  };

  C.helpDialog = async () => {
    const info = await C.store.info();
    const k = (a, b) => `<div class="kb"><kbd>${a}</kbd><span>${b}</span></div>`;
    C.dialog({
      title: 'Atalhos e ajuda',
      wide: true,
      body: `<div class="help">
        <div><h3>Teclado</h3>
          ${k('Insert', 'Nova tarefa abaixo')}${k('F2', 'Renomear a tarefa')}${k('Shift+F2', 'Informações da tarefa')}
          ${k('Alt+Shift+→ / ←', 'Subtarefa / subir nível')}${k('Alt+↑ / ↓', 'Mover tarefa')}${k('Ctrl+F2', 'Vincular tarefas')}
          ${k('Delete', 'Excluir')}${k('Ctrl+Z / Ctrl+Y', 'Desfazer / refazer')}${k('Ctrl+roda', 'Zoom na linha do tempo')}${k('Ctrl+N', 'Novo projeto')}
        </div>
        <div><h3>Como digitar</h3>
          <p><b>Duração:</b> <code>5</code>, <code>5d</code>, <code>2 sem</code>, <code>16h</code>. Zero vira marco.</p>
          <p><b>Predecessoras:</b> número da linha e o tipo: <code>3</code> (término-início), <code>3II</code>, <code>3TT</code>, <code>3IT</code>. Latência: <code>3TI+2d</code> ou antecipação <code>3TI-1d</code>. Separe com <code>;</code>.</p>
          <p><b>Recursos:</b> nomes separados por <code>;</code>. Use <code>Nome[50%]</code> para meio período. Nome novo cria o recurso.</p>
          <p><b>Início:</b> digitar uma data cria a restrição "não iniciar antes de". Apague para remover.</p>
          <p><b>No gráfico:</b> arraste a barra para mover e a ponta direita para mudar a duração.</p>
        </div>
      </div>
      <p class="muted small">Cronos ${C.esc(info.version)} · projetos salvos em ${C.esc(info.dataDir)}</p>`,
      actions: [
        ...(C.store.folder && C.store.folder().supported ? [{ label: 'Trocar pasta', left: true, onClick: () => { C.changeFolder(); } }] : []),
        { label: 'Procurar atualizações', left: !(C.store.folder && C.store.folder().supported), onClick: () => { C.checkUpdate(); } },
        { label: 'Fechar', kind: 'primary' },
      ],
    });
  };

  // ---------- Pasta dos projetos ----------
  const WIN_APP = 'https://github.com/viottoD/clicandoamor/releases/tag/cronos-ultima';
  function folderCard() {
    const st = C.store.folder ? C.store.folder() : null;
    if (!st || C.store.electron) return '';
    if (st.name && !st.ok) {
      return `<div class="upd"><div class="upd-t">${C.icon('folder', 15)}Reabrir a pasta</div><small>O navegador pede sua permissão para usar a pasta <b>${C.esc(st.name)}</b> de novo.</small><button class="btn primary sm" data-grant>Permitir acesso</button></div>`;
    }
    if (!st.name && st.supported) {
      return `<div class="upd"><div class="upd-t">${C.icon('folder', 15)}Escolha onde salvar</div><small>Hoje os projetos ficam só neste navegador. Escolha uma pasta do computador para guardá-los como arquivos.</small><button class="btn primary sm" data-choose>Escolher pasta</button></div>`;
    }
    if (!st.supported && !localStorage.getItem('cronos.noFsTip')) {
      return `<div class="upd"><div class="upd-t">${C.icon('info', 15)}Projetos neste navegador</div><small>Para salvar numa pasta do computador, abra no Chrome ou no Edge, ou use o app para Windows.</small><button class="btn sm" data-dismiss>Entendi</button></div>`;
    }
    return '';
  }

  function folderMenu(anchor) {
    const st = C.store.folder ? C.store.folder() : { supported: false };
    const r = anchor.getBoundingClientRect();
    const items = [];
    items.push({ label: st.name ? `Pasta: ${st.name}` : 'Salvando neste navegador', icon: 'folder', disabled: true, onClick() {} });
    if (C.store.electron) items.push({ label: 'Abrir a pasta', icon: 'folder', onClick: () => C.store.openDataDir() });
    if (st.supported) items.push({ label: st.name ? 'Trocar a pasta dos projetos…' : 'Escolher a pasta dos projetos…', icon: 'sliders', onClick: () => C.changeFolder() });
    else items.push({ label: 'Use Chrome ou Edge para escolher pasta', icon: 'info', disabled: true, onClick() {} });
    C.menu(r.left, r.top - 8 - 36 * items.length, items);
  }

  async function reloadList(keepId) {
    S.list = await C.store.list();
    const id = keepId && S.list.some((p) => p.id === keepId) ? keepId : (S.list[0] || {}).id;
    S.project = null;
    if (id) await C.openProject(id); else C.renderAll();
  }

  C.changeFolder = async () => {
    const keep = S.project ? S.project.id : null;
    if (S.project) await C.store.save(S.project);
    const name = await C.store.chooseFolder();
    if (!name) return;
    await reloadList(keep);
    C.toast(`Os projetos agora são salvos em ${name}.`, 'ok', 5000);
  };

  C.grantFolder = async () => {
    if (!(await C.store.grant())) { C.toast('Sem permissão, não dá para abrir os projetos da pasta.', 'warn'); return; }
    await reloadList(localStorage.getItem('cronos.last'));
  };

  // ---------- Atualização ----------
  S.update = null; // { state: 'available'|'downloading'|'ready'|'error', version, portable, pct }
  function updateCard() {
    const u = S.update;
    if (!u) return '';
    if (u.state === 'downloading') return `<div class="upd"><div class="upd-t">${C.icon('download', 15)}Baixando a versão ${C.esc(u.version)}…</div><div class="upd-bar"><i style="width:${u.pct || 0}%"></i></div><small>${u.pct || 0}%</small></div>`;
    if (u.state === 'ready') return `<div class="upd"><div class="upd-t">${C.icon('check', 15)}Instalando…</div><small>O Cronos vai fechar e abrir de novo já atualizado.</small></div>`;
    return `<div class="upd"><div class="upd-t">${C.icon('bolt', 15)}Nova versão disponível</div><small>Versão ${C.esc(u.version)}${u.state === 'error' ? ' · a última tentativa falhou' : ''}</small>
      <button class="btn primary sm" data-update>${u.portable ? 'Baixar a nova versão' : u.state === 'error' ? 'Tentar de novo' : 'Atualizar agora'}</button></div>`;
  }
  C.installUpdate = async () => {
    if (!S.update) return;
    if (!S.update.portable) { S.update.state = 'downloading'; S.update.pct = 0; C.renderSidebar(); }
    await C.store.installUpdate();
  };
  C.checkUpdate = async () => {
    const r = await C.store.checkUpdate();
    if (r.status === 'available') C.toast(`Versão ${r.version} disponível. Clique em "Atualizar agora" na barra lateral.`, 'ok');
    else if (r.status === 'none') C.toast('Você já está na versão mais nova.', 'ok');
    else if (r.status === 'dev') C.toast('Atualizações só funcionam no programa instalado.', 'info');
    else if (r.status === 'web') C.toast('A versão web já abre sempre na versão mais nova.', 'ok');
    else C.toast('Não foi possível procurar atualizações. Verifique a internet.', 'error');
  };
  C.store.onUpdate((kind, data) => {
    if (kind === 'available') { if (!S.update || S.update.state !== 'downloading') { S.update = { state: 'available', ...data }; C.toast(`Nova versão ${data.version} do Cronos disponível.`, 'ok', 6000); } }
    else if (kind === 'progress' && S.update) { S.update.state = 'downloading'; S.update.pct = data; }
    else if (kind === 'ready' && S.update) S.update.state = 'ready';
    else if (kind === 'error' && S.update && S.update.state === 'downloading') { S.update.state = 'error'; C.toast('A atualização falhou: ' + data, 'error', 6000); }
    else return;
    C.renderSidebar();
  });

  // ---------- Teclado ----------
  document.addEventListener('keydown', (e) => {
    if (C.dialogOpen()) return;
    const inField = e.target.closest('input,textarea,select,[contenteditable]');
    const ctrl = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (key === 'f1') { e.preventDefault(); C.helpDialog(); return; }
    if (ctrl && key === 'n') { e.preventDefault(); C.newProjectDialog(); return; }
    if (ctrl && key === 's') { e.preventDefault(); C.save(); C.toast('Salvo.', 'ok', 1500); return; }
    if (!S.project || inField) return;
    if (ctrl && key === 'z' && !e.shiftKey) { e.preventDefault(); A.undo(); return; }
    if (ctrl && (key === 'y' || (key === 'z' && e.shiftKey))) { e.preventDefault(); A.redo(); return; }
    if (ctrl && key === 'p') { e.preventDefault(); C.exportPDF(); return; }
    if (S.view !== 'gantt') return;
    if (e.key === 'Insert' || (ctrl && e.key === 'Enter')) { e.preventDefault(); A.addTask(); }
    else if (e.key === 'Delete') { e.preventDefault(); A.remove(); }
    else if (e.altKey && e.shiftKey && e.key === 'ArrowRight') { e.preventDefault(); A.indent(); }
    else if (e.altKey && e.shiftKey && e.key === 'ArrowLeft') { e.preventDefault(); A.outdent(); }
    else if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); A.moveUp(); }
    else if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); A.moveDown(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); A.moveSel(-1, e.shiftKey); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); A.moveSel(1, e.shiftKey); }
    else if (e.key === 'F2' && ctrl) { e.preventDefault(); A.link(); }
    else if (e.key === 'F2' && e.shiftKey) { e.preventDefault(); A.info(); }
    else if (e.key === 'F2' || (e.key === 'Enter' && S.sel.size === 1)) { e.preventDefault(); if (S.sel.size === 1) C.gantt.edit([...S.sel][0], 'name'); }
    else if (ctrl && key === 'a') { e.preventDefault(); S.sel = new Set((C.gantt.vis || []).map((t) => t.id)); C.gantt.refreshSelection(); }
    else if (e.key === 'Escape') { S.sel = new Set(); C.gantt.refreshSelection(); }
  });

  // ---------- Início ----------
  async function init() {
    document.body.classList.add('platform-' + (navigator.userAgent.includes('Mac') ? 'mac' : navigator.userAgent.includes('Windows') ? 'win' : 'linux'));
    if (!C.store.electron) document.body.classList.add('web');
    C.setTheme(S.theme);
    if (C.store.init) await C.store.init();
    S.list = await C.store.list();
    const fst = C.store.folder ? C.store.folder() : {};
    const waiting = fst.name && !fst.ok;
    if (!S.list.length && !waiting && !localStorage.getItem('cronos.seeded')) {
      localStorage.setItem('cronos.seeded', '1');
      await addProject(C.sampleProject(), false);
      await addProject(C.sampleShutdown(), false);
    }
    const last = localStorage.getItem('cronos.last');
    const first = S.list.find((p) => p.id === last) || S.list.find((p) => p.kind === 'parada') || S.list[0];
    if (first) await C.openProject(first.id); else C.renderAll();
    if (waiting) C.toast(`Clique em "Permitir acesso" para abrir os projetos da pasta ${fst.name}.`, 'info', 6000);
    const pending = await C.store.pendingFile();
    if (pending) await C.importFile(pending);
    C.store.onFileOpened((p) => C.importFile(p));
    window.addEventListener('resize', C.debounce(() => { if (S.view === 'gantt' && S.project) C.renderView(); }, 150));
    window.addEventListener('beforeunload', () => { if (S.saving && S.project) C.store.save(S.project); });
  }
  document.addEventListener('DOMContentLoaded', init);
})();
