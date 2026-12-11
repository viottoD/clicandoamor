'use strict';
(() => {
  const RH = 32;
  const G = (C.gantt = {
    leftW: +localStorage.getItem('cronos.leftW') || 0,
    px: +localStorage.getItem('cronos.px') || 14,
    projectId: null,
  });
  G.RH = RH;

  const modeOf = (px) => (px >= 18 ? 'dia' : px >= 5 ? 'semana' : 'mes');
  G.modeOf = modeOf;

  G.visible = (P) => {
    const out = [];
    let hideBelow = Infinity;
    for (const t of P.tasks) {
      if (t.level > hideBelow) continue;
      hideBelow = Infinity;
      out.push(t);
      if (t._sum && t.collapsed) hideBelow = t.level;
    }
    return out;
  };

  G.range = (P, mode) => {
    const s = P._s;
    let a = s.start;
    let b = s.finish;
    for (const t of P.tasks) {
      if (t.base) { if (t.base.start < a) a = t.base.start; if (t.base.finish > b) b = t.base.finish; }
    }
    const today = C.today();
    if (today >= C.addDays(a, -45) && today <= C.addDays(b, 45)) { if (today < a) a = today; if (today > b) b = today; }
    a = C.addDays(a, mode === 'mes' ? -20 : -7);
    b = C.addDays(b, mode === 'mes' ? 75 : 28);
    a = mode === 'mes' ? a.slice(0, 8) + '01' : C.mondayOf(a);
    const min = mode === 'mes' ? 240 : 70;
    if (C.diffDays(a, b) < min) b = C.addDays(a, min);
    return { a, b, days: C.diffDays(a, b) + 1 };
  };

  // Faixas do cabeçalho da linha do tempo
  function spans(r, keyFn, labelFn) {
    const out = [];
    let cur = null;
    for (let i = 0, d = r.a; i < r.days; i++, d = C.addDays(d, 1)) {
      const k = keyFn(d);
      if (!cur || cur.k !== k) { cur = { k, start: i, len: 0, d }; out.push(cur); }
      cur.len++;
    }
    return out.map((s) => ({ ...s, label: labelFn(s.d, s) }));
  }

  G.tiers = (r, mode) => {
    const month = (d) => d.slice(0, 7);
    const monthLbl = (d, s) => (s.len * 1 > 0 ? `${C.MONTHS_FULL[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}` : '');
    if (mode === 'dia') {
      return [spans(r, month, monthLbl), spans(r, (d) => d, (d) => `${+d.slice(8)}`)];
    }
    if (mode === 'semana') {
      return [spans(r, month, monthLbl), spans(r, (d) => C.mondayOf(d), (d) => C.fmtDate(C.mondayOf(d)).slice(0, 5))];
    }
    return [spans(r, (d) => d.slice(0, 4), (d) => d.slice(0, 4)), spans(r, month, (d) => C.MONTHS[+d.slice(5, 7) - 1])];
  };

  G.chartHTML = (P, vis, px, r, opts = {}) => {
    const s = P._s;
    const cal = s.cal;
    const mode = modeOf(px);
    const W = Math.ceil(r.days * px);
    const H = Math.max(vis.length * RH, opts.minH || 0);
    const x = (iso) => C.diffDays(r.a, iso) * px;
    const [t1, t2] = G.tiers(r, mode);
    const today = C.today();
    const showCrit = opts.crit !== false;
    const showBase = opts.base !== false;
    const rowOf = new Map(vis.map((t, i) => [t.id, i]));

    const head = `<div class="tl-tier">${t1.map((sp) => `<div class="tl-c" style="left:${sp.start * px}px;width:${sp.len * px}px"><span>${C.esc(sp.len * px > 60 ? sp.label : sp.len * px > 26 ? sp.label.slice(0, 3) : '')}</span></div>`).join('')}</div>
      <div class="tl-tier t2">${t2.map((sp) => {
        const we = mode === 'dia' && !cal.isWork(sp.d);
        const td = mode === 'dia' && sp.d === today;
        return `<div class="tl-c ${we ? 'we' : ''} ${td ? 'td' : ''}" style="left:${sp.start * px}px;width:${sp.len * px}px"><span>${sp.len * px >= 16 ? C.esc(sp.label) : ''}</span></div>`;
      }).join('')}</div>`;

    let bg = '';
    if (mode !== 'mes') {
      for (let i = 0, d = r.a; i < r.days; i++, d = C.addDays(d, 1)) {
        if (!cal.isWork(d)) bg += `<div class="nw" style="left:${i * px}px;width:${px}px"></div>`;
      }
    }
    bg += t2.map((sp) => `<div class="vl" style="left:${sp.start * px}px"></div>`).join('');
    bg += vis.map((t, i) => `<div class="crow ${opts.sel && opts.sel.has(t.id) ? 'sel' : ''}" data-id="${t.id}" style="top:${i * RH}px"></div>`).join('');

    let bars = '';
    const resName = new Map(P.resources.map((rr) => [rr.id, rr.name]));
    vis.forEach((t, i) => {
      const y = i * RH;
      const crit = showCrit && t._crit ? ' crit' : '';
      const pct = t._sum ? t._pct : +t.pct || 0;
      const done = pct >= 100 ? ' done' : '';
      if (showBase && t.base) {
        const bx = x(t.base.start);
        if (t.base.dur === 0 && !t._sum) bars += `<div class="bl-ms" style="left:${bx + (t._msEnd ? px : 0) - 5}px;top:${y + 21}px"></div>`;
        else bars += `<div class="bl" style="left:${bx}px;top:${y + 24}px;width:${Math.max(2, (C.diffDays(t.base.start, t.base.finish) + 1) * px)}px"></div>`;
      }
      let label = '';
      if (t._ms) {
        const cx = x(t._start) + (t._msEnd ? px : 0);
        bars += `<div class="ms${crit}${done}" data-id="${t.id}" style="left:${cx - 8}px;top:${y + 8}px"></div>`;
        label = `<div class="blabel" style="left:${cx + 12}px;top:${y}px">${C.fmtDate(t._start)}</div>`;
      } else {
        const bx = x(t._start);
        const bw = Math.max(3, (C.diffDays(t._start, t._finish) + 1) * px);
        if (t._sum) {
          bars += `<div class="bar sum${crit}" data-id="${t.id}" style="left:${bx}px;top:${y + 9}px;width:${bw}px"><i style="width:${pct}%"></i></div>`;
        } else {
          bars += `<div class="bar${crit}${done}" data-id="${t.id}" style="left:${bx}px;top:${y + 7}px;width:${bw}px"><i style="width:${pct}%"></i>${!opts.print ? '<b class="rz"></b>' : ''}${bw > 46 && pct > 0 ? `<em>${Math.round(pct)}%</em>` : ''}</div>`;
        }
        const names = (t.res || []).map((a) => resName.get(a.id)).filter(Boolean);
        const txt = t._sum ? '' : names.join(', ');
        if (txt) label = `<div class="blabel" style="left:${bx + bw + 6}px;top:${y}px">${C.esc(txt)}</div>`;
      }
      bars += label;
    });

    let arrows = '';
    for (const L of s.links) {
      const p = P.tasks[L.p];
      const q = P.tasks[L.s];
      if (!rowOf.has(p.id) || !rowOf.has(q.id)) continue;
      const y1 = rowOf.get(p.id) * RH + RH / 2;
      const y2 = rowOf.get(q.id) * RH + RH / 2;
      const ends = (t) => {
        if (t._ms) { const c = x(t._start) + (t._msEnd ? px : 0); return [c - 7, c + 7]; }
        const a = x(t._start);
        return [a, a + Math.max(3, (C.diffDays(t._start, t._finish) + 1) * px)];
      };
      const [pa, pb] = ends(p);
      const [qa, qb] = ends(q);
      const fromEnd = L.type === 'FS' || L.type === 'FF';
      const toStart = L.type === 'FS' || L.type === 'SS';
      const x1 = fromEnd ? pb : pa;
      const x2 = toStart ? qa : qb;
      const down = y2 > y1;
      let d;
      if (L.type === 'FS' && x2 >= x1 + 6 && !q._ms) {
        const tx = Math.max(x2 + 5, x1 + 6);
        d = `M${x1} ${y1}H${tx}V${down ? y2 - (q._sum ? 4 : 9) : y2 + (q._sum ? 4 : 9)}`;
      } else if (toStart) {
        const out = fromEnd ? x1 + 8 : Math.min(x1, x2) - 10;
        const ym = down ? y2 - RH / 2 : y2 + RH / 2;
        d = fromEnd ? `M${x1} ${y1}H${out}V${ym}H${x2 - 10}V${y2}H${x2 - 1}` : `M${x1} ${y1}H${out}V${y2}H${x2 - 1}`;
      } else {
        const out = Math.max(fromEnd ? x1 + 8 : x1, x2 + 10);
        d = fromEnd ? `M${x1} ${y1}H${out}V${y2}H${x2 + 1}` : `M${x1} ${y1}H${x1 - 8}V${(y1 + y2) / 2}H${out}V${y2}H${x2 + 1}`;
      }
      const c = showCrit && p._crit && q._crit && !s.cyclic;
      arrows += `<path d="${d}" class="${c ? 'crit' : ''}" marker-end="url(#${c ? 'ahc' : 'ah'}${opts.print ? 'p' : ''})"/>`;
    }
    const mk = opts.print ? 'p' : '';
    const svg = `<svg class="links" width="${W}" height="${H}"><defs>
      <marker id="ah${mk}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L8 4L0 8z" class="ahd"/></marker>
      <marker id="ahc${mk}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L8 4L0 8z" class="ahd crit"/></marker>
      </defs>${arrows}</svg>`;

    let todayLine = '';
    if (today >= r.a && today <= r.b) todayLine = `<div class="today" style="left:${x(today) + px / 2}px"><span>Hoje</span></div>`;

    return { head, canvas: bg + todayLine + svg + bars, W, H, x, mode };
  };

  // ---------- Tabela ----------
  const COLS = [
    { k: 'num', t: '', w: '44px' },
    { k: 'ind', t: '', w: '26px' },
    { k: 'name', t: 'Nome da tarefa', w: 'minmax(230px,1fr)' },
    { k: 'duration', t: 'Duração', w: '70px' },
    { k: 'start', t: 'Início', w: '80px' },
    { k: 'finish', t: 'Término', w: '80px' },
    { k: 'preds', t: 'Predec.', w: '80px' },
    { k: 'pct', t: '% concl.', w: '84px' },
    { k: 'res', t: 'Recursos', w: '150px' },
  ];
  G.cols = COLS.map((c) => c.w).join(' ');

  function indicators(t, today) {
    const st = C.taskStatus(t, today);
    let h = '';
    if (st === 'done') h = `<span class="ind ok" title="Concluída">${C.icon('check', 13)}</span>`;
    else if (st === 'late') h = `<span class="ind bad" title="Atrasada: o término já passou e não está 100%">${C.icon('alert', 13)}</span>`;
    else if (t.constraint && !t._sum) h = `<span class="ind" title="Não iniciar antes de ${C.fmtDateFull(t.constraint)}">${C.icon('calendar', 13)}</span>`;
    else if (t.notes) h = `<span class="ind" title="${C.esc(t.notes)}">${C.icon('file', 13)}</span>`;
    return h;
  }

  G.rowHTML = (t, i, P, sel, today) => {
    const pct = Math.round(t._sum ? t._pct : +t.pct || 0);
    const crit = C.S.showCrit && t._crit ? ' crit' : '';
    const caret = t._sum ? `<button class="caret" data-caret="${t.id}" tabindex="-1">${C.icon(t.collapsed ? 'right' : 'downc', 13)}</button>` : '<span class="caret-sp"></span>';
    return `<div class="g-row${t._sum ? ' sum' : ''}${t._ms ? ' isms' : ''}${sel.has(t.id) ? ' sel' : ''}${crit}" data-id="${t.id}" style="grid-template-columns:${G.cols}">
      <div class="c c-num">${t._i + 1}</div>
      <div class="c c-ind">${indicators(t, today)}</div>
      <div class="c c-name" data-f="name" style="padding-left:${6 + t.level * 18}px">${caret}${t._ms ? `<span class="msdot"></span>` : ''}<span class="nm" title="${C.esc(t._wbs + ' ' + t.name)}">${C.esc(t.name)}</span></div>
      <div class="c c-dur" data-f="duration">${C.fmtDur(t._dur)}</div>
      <div class="c" data-f="start">${C.fmtDate(t._start)}</div>
      <div class="c" data-f="finish">${C.fmtDate(t._finish)}</div>
      <div class="c c-pred" data-f="preds">${C.esc(C.formatPreds(t, P))}</div>
      <div class="c c-pct" data-f="pct"><div class="pbar"><i style="width:${pct}%"></i></div><span>${pct}%</span></div>
      <div class="c c-res" data-f="res">${C.esc(C.formatRes(t, P))}</div>
    </div>`;
  };

  // ---------- Desenho da tela ----------
  G.render = (root) => {
    const S = C.S;
    const P = S.project;
    const vis = G.visible(P);
    G.vis = vis;
    const mode = modeOf(G.px);
    const r = G.range(P, mode);
    G.r = r;
    const today = C.today();
    const first = G.projectId !== P.id;
    const keepTop = !first && G.cbody ? G.cbody.scrollTop : 0;
    const keepLeft = !first && G.cbody ? G.cbody.scrollLeft : null;
    const ch = G.chartHTML(P, vis, G.px, r, { sel: S.sel, crit: S.showCrit, base: S.showBase });
    G.x = ch.x;
    if (!G.leftW) G.leftW = Math.round(Math.min(980, Math.max(600, (innerWidth - 264) * 0.6)));

    root.innerHTML = `
      <div class="gantt">
        <div class="toolbar">
          <div class="tg">
            <button class="btn sm primary" data-cmd="addTask" title="Nova tarefa (Insert)">${C.icon('plus', 15)}Tarefa</button>
            <button class="btn sm" data-cmd="addMilestone" title="Novo marco">${C.icon('milestone', 14)}Marco</button>
          </div>
          <div class="tg">
            <button class="ib" data-cmd="outdent" title="Subir um nível (Alt+Shift+←)">${C.icon('outdent')}</button>
            <button class="ib" data-cmd="indent" title="Transformar em subtarefa (Alt+Shift+→)">${C.icon('indent')}</button>
            <button class="ib" data-cmd="moveUp" title="Mover para cima (Alt+↑)">${C.icon('up')}</button>
            <button class="ib" data-cmd="moveDown" title="Mover para baixo (Alt+↓)">${C.icon('down')}</button>
          </div>
          <div class="tg">
            <button class="ib" data-cmd="link" title="Vincular tarefas selecionadas (Ctrl+F2)">${C.icon('link')}</button>
            <button class="ib" data-cmd="unlink" title="Desvincular">${C.icon('unlink')}</button>
            <button class="ib" data-cmd="info" title="Informações da tarefa (Shift+F2)">${C.icon('info')}</button>
            <button class="ib" data-cmd="remove" title="Excluir (Delete)">${C.icon('trash')}</button>
          </div>
          <div class="tg">
            <button class="ib" data-cmd="undo" title="Desfazer (Ctrl+Z)" ${S.undo.length ? '' : 'disabled'}>${C.icon('undo')}</button>
            <button class="ib" data-cmd="redo" title="Refazer (Ctrl+Y)" ${S.redo.length ? '' : 'disabled'}>${C.icon('redo')}</button>
          </div>
          <div class="sp"></div>
          <div class="tg">
            <button class="chip ${S.showCrit ? 'on' : ''}" data-cmd="toggleCrit" title="Destacar o caminho crítico">${C.icon('bolt', 14)}Caminho crítico</button>
            <button class="chip ${S.showBase ? 'on' : ''}" data-cmd="toggleBase" title="Mostrar a linha de base">${C.icon('layers', 14)}Linha de base</button>
          </div>
          <div class="seg">
            <button data-zoom="30" class="${mode === 'dia' ? 'on' : ''}">Dias</button>
            <button data-zoom="13" class="${mode === 'semana' ? 'on' : ''}">Semanas</button>
            <button data-zoom="3.2" class="${mode === 'mes' ? 'on' : ''}">Meses</button>
          </div>
          <div class="tg">
            <button class="ib" data-cmd="zoomOut" title="Afastar (Ctrl+roda do mouse)">${C.icon('zoomout')}</button>
            <button class="ib" data-cmd="zoomIn" title="Aproximar">${C.icon('zoomin')}</button>
            <button class="ib" data-cmd="fit" title="Ajustar o projeto inteiro na tela">${C.icon('fit')}</button>
            <button class="btn sm" data-cmd="today" title="Ir para hoje">${C.icon('target', 14)}Hoje</button>
          </div>
        </div>
        ${P._s.cyclic ? `<div class="banner bad">${C.icon('alert', 15)} Há um vínculo circular entre as tarefas. Revise as predecessoras: as datas podem estar erradas.</div>` : ''}
        <div class="g-main">
          <div class="g-left" style="width:${G.leftW}px">
            <div class="g-left-in">
              <div class="g-thead" style="grid-template-columns:${G.cols}">${COLS.map((c) => `<div class="c">${c.t}</div>`).join('')}</div>
              <div class="g-tbody">
                ${vis.map((t, i) => G.rowHTML(t, i, P, S.sel, today)).join('')}
                <div class="g-row g-new" style="grid-template-columns:${G.cols}"><div class="c c-num"></div><div class="c"></div><div class="c c-name">${C.icon('plus', 13)} Clique para adicionar tarefa</div></div>
                <div class="g-pad"></div>
              </div>
            </div>
          </div>
          <div class="g-split" title="Arraste para redimensionar"></div>
          <div class="g-right">
            <div class="g-chead"><div class="g-chead-in" style="width:${ch.W}px">${ch.head}</div></div>
            <div class="g-cbody">
              <div class="g-canvas" style="width:${ch.W}px;height:${ch.H + RH * 2 + 40}px">${ch.canvas}</div>
            </div>
          </div>
        </div>
        ${!P.tasks.length ? `<div class="empty-g"><div>${C.icon('gantt', 40)}</div><h3>Cronograma vazio</h3><p>Crie a primeira tarefa com o botão <b>Tarefa</b> ou pressione <kbd>Insert</kbd>.<br>Use <b>Marco</b> para eventos de duração zero.</p></div>` : ''}
      </div>`;

    G.root = root;
    G.tbody = C.$('.g-tbody', root);
    G.cbody = C.$('.g-cbody', root);
    G.chead = C.$('.g-chead', root);
    G.projectId = P.id;
    bind(root);

    G.cbody.scrollTop = keepTop;
    G.tbody.scrollTop = keepTop;
    if (keepLeft === null) {
      const target = P.tasks.length ? Math.max(0, ch.x(P._s.start) - 60) : Math.max(0, ch.x(C.today()) - 60);
      G.cbody.scrollLeft = target;
    } else G.cbody.scrollLeft = keepLeft;
    G.chead.scrollLeft = G.cbody.scrollLeft;
  };

  G.refreshSelection = () => {
    if (!G.root) return;
    const sel = C.S.sel;
    C.$$('.g-tbody .g-row[data-id]', G.root).forEach((el) => el.classList.toggle('sel', sel.has(el.dataset.id)));
    C.$$('.crow', G.root).forEach((el) => el.classList.toggle('sel', sel.has(el.dataset.id)));
  };

  G.scrollToTask = (id) => {
    const i = G.vis.findIndex((t) => t.id === id);
    if (i < 0) return;
    const top = i * RH;
    const h = G.cbody.clientHeight;
    if (top < G.cbody.scrollTop) G.cbody.scrollTop = top;
    else if (top + RH > G.cbody.scrollTop + h - 20) G.cbody.scrollTop = top + RH - h + 40;
  };

  G.scrollToDate = (iso, frac = 0.3) => {
    if (!G.cbody) return;
    G.cbody.scrollLeft = Math.max(0, G.x(iso) - G.cbody.clientWidth * frac);
  };

  G.setPx = (px, anchorClientX) => {
    const old = G.px;
    px = C.clamp(px, 0.8, 60);
    if (Math.abs(px - old) < 0.01) return;
    let dayAtAnchor = null;
    if (G.cbody) {
      const rect = G.cbody.getBoundingClientRect();
      const ax = anchorClientX != null ? anchorClientX - rect.left : rect.width / 2;
      dayAtAnchor = { d: C.addDays(G.r.a, Math.floor((G.cbody.scrollLeft + ax) / old)), ax };
    }
    G.px = px;
    localStorage.setItem('cronos.px', String(px));
    C.renderView();
    if (dayAtAnchor) {
      G.cbody.scrollLeft = Math.max(0, G.x(dayAtAnchor.d) - dayAtAnchor.ax);
      G.chead.scrollLeft = G.cbody.scrollLeft;
    }
  };

  G.fit = () => {
    const P = C.S.project;
    if (!P.tasks.length) return;
    const w = G.cbody.clientWidth - 80;
    const days = C.diffDays(P._s.start, P._s.finish) + 1;
    const m = modeOf(w / (days + 14));
    G.setPx(C.clamp(w / (days + (m === 'mes' ? 30 : 10)), 0.8, 60));
    G.scrollToDate(C.addDays(P._s.start, -2), 0);
  };

  // ---------- Edição na própria tabela ----------
  const EDITABLE = {
    name: () => true,
    duration: (t) => !t._sum,
    start: (t) => !t._sum,
    finish: (t) => !t._sum && !t._ms,
    preds: () => true,
    pct: (t) => !t._sum,
    res: (t) => !t._sum,
  };
  const ORDER = ['name', 'duration', 'start', 'finish', 'preds', 'pct', 'res'];

  G.edit = (id, f) => {
    const P = C.S.project;
    const t = P.tasks.find((x) => x.id === id);
    if (!t || !EDITABLE[f] || !EDITABLE[f](t)) return false;
    const cell = C.$(`.g-tbody .g-row[data-id="${id}"] [data-f="${f}"]`, G.root);
    if (!cell) return false;
    G.scrollToTask(id);
    const val = {
      name: t.name,
      duration: String(t.duration ?? 0),
      start: C.fmtDateFull(t._start),
      finish: C.fmtDateFull(t._finish),
      preds: C.formatPreds(t, P),
      pct: String(Math.round(+t.pct || 0)),
      res: C.formatRes(t, P),
    }[f];
    const inp = document.createElement('input');
    inp.className = 'cell-in';
    inp.value = val;
    inp.spellcheck = false;
    if (f === 'res') inp.setAttribute('list', 'dl-res');
    if (f === 'preds') inp.placeholder = 'ex.: 3; 5II+2d';
    if (f === 'start') inp.placeholder = 'dd/mm/aaaa';
    cell.classList.add('editing');
    const keepHTML = cell.innerHTML;
    if (f === 'name') {
      const nm = cell.querySelector('.nm');
      nm.replaceWith(inp);
    } else { cell.innerHTML = ''; cell.appendChild(inp); }
    if (f === 'res') {
      let dl = document.getElementById('dl-res');
      if (!dl) { dl = document.createElement('datalist'); dl.id = 'dl-res'; document.body.appendChild(dl); }
      dl.innerHTML = P.resources.map((r) => `<option value="${C.esc(r.name)}">`).join('');
    }
    inp.focus();
    inp.select();
    let done = false;
    const finish = (save, next) => {
      if (done) return;
      done = true;
      const v = inp.value;
      if (!save || v === val) {
        cell.classList.remove('editing');
        cell.innerHTML = keepHTML;
      } else {
        G.commit(id, f, v);
      }
      if (next === 'down') C.actions.moveSel(1);
      else if (next === 'right' || next === 'left') {
        const i = ORDER.indexOf(f);
        const dir = next === 'right' ? 1 : -1;
        const t2 = C.S.project.tasks.find((x) => x.id === id);
        for (let k = i + dir; k >= 0 && k < ORDER.length; k += dir) {
          if (EDITABLE[ORDER[k]](t2)) { G.edit(id, ORDER[k]); break; }
        }
      }
    };
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); finish(true, 'down'); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      else if (e.key === 'Tab') { e.preventDefault(); finish(true, e.shiftKey ? 'left' : 'right'); }
    });
    inp.addEventListener('blur', () => finish(true));
    inp.addEventListener('mousedown', (e) => e.stopPropagation());
    inp.addEventListener('dblclick', (e) => e.stopPropagation());
    return true;
  };

  G.commit = (id, f, v) => {
    try {
      C.mutate((P) => {
        const t = P.tasks.find((x) => x.id === id);
        const cal = P._s.cal;
        if (f === 'name') t.name = v.trim() || 'Tarefa sem nome';
        else if (f === 'duration') {
          const d = C.parseDur(v, cal.perWeek);
          if (d === null) throw new Error('Duração inválida. Use, por exemplo: 5, 5d, 2 sem ou 0 para marco.');
          t.duration = d;
        } else if (f === 'start') {
          const iso = C.parseDateInput(v);
          if (iso === null) throw new Error('Data inválida. Use dd/mm/aaaa.');
          if (iso) t.constraint = iso; else delete t.constraint;
        } else if (f === 'finish') {
          const iso = C.parseDateInput(v);
          if (!iso) throw new Error('Data inválida. Use dd/mm/aaaa.');
          const a = cal.indexOnOrAfter(t._start);
          const b = cal.indexOnOrBefore(iso);
          if (b < a) throw new Error('O término não pode ficar antes do início.');
          t.duration = b - a + 1;
        } else if (f === 'preds') t.preds = C.parsePreds(v, t, P);
        else if (f === 'pct') {
          const n = parseFloat(String(v).replace('%', '').replace(',', '.'));
          if (!Number.isFinite(n)) throw new Error('Informe um número de 0 a 100.');
          t.pct = C.clamp(Math.round(n), 0, 100);
        } else if (f === 'res') t.res = C.parseRes(v, P);
      });
    } catch (e) {
      C.toast(e.message, 'error', 4500);
      C.renderView();
    }
  };

  // ---------- Eventos ----------
  function bind(root) {
    const S = C.S;
    C.$('.toolbar', root).addEventListener('click', (e) => {
      const b = e.target.closest('[data-cmd],[data-zoom]');
      if (!b) return;
      if (b.dataset.zoom) { G.setPx(+b.dataset.zoom, G.cbody.getBoundingClientRect().left + 1); return; }
      const cmd = b.dataset.cmd;
      if (cmd === 'zoomIn') G.setPx(G.px * 1.35);
      else if (cmd === 'zoomOut') G.setPx(G.px / 1.35);
      else if (cmd === 'fit') G.fit();
      else if (cmd === 'today') G.scrollToDate(C.today());
      else C.actions[cmd]();
    });

    const tb = G.tbody;
    const cb = G.cbody;
    let syncing = false;
    cb.addEventListener('scroll', () => {
      G.chead.scrollLeft = cb.scrollLeft;
      if (syncing) { syncing = false; return; }
      if (tb.scrollTop !== cb.scrollTop) { syncing = true; tb.scrollTop = cb.scrollTop; }
    });
    tb.addEventListener('scroll', () => {
      if (syncing) { syncing = false; return; }
      if (tb.scrollTop !== cb.scrollTop) { syncing = true; cb.scrollTop = tb.scrollTop; }
    });

    tb.addEventListener('mousedown', (e) => {
      if (e.target.closest('.cell-in')) return;
      const caret = e.target.closest('[data-caret]');
      if (caret) { e.preventDefault(); C.actions.toggleCollapse(caret.dataset.caret); return; }
      if (e.target.closest('.g-new')) { e.preventDefault(); C.actions.addTask({ atEnd: true }); return; }
      const row = e.target.closest('.g-row[data-id]');
      if (!row) return;
      if (e.button === 2 && S.sel.has(row.dataset.id)) return;
      const cell = e.target.closest('[data-f]');
      const wasOnly = S.sel.size === 1 && S.sel.has(row.dataset.id);
      C.actions.select(row.dataset.id, e);
      if (wasOnly && cell && e.button === 0 && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        G.edit(row.dataset.id, cell.dataset.f);
      }
    });
    tb.addEventListener('dblclick', (e) => {
      const row = e.target.closest('.g-row[data-id]');
      if (!row) return;
      const cell = e.target.closest('[data-f]');
      if (e.target.closest('.c-num') || !cell || !G.edit(row.dataset.id, cell.dataset.f)) C.openTaskDialog(row.dataset.id);
    });
    const ctx = (e) => {
      const row = e.target.closest('[data-id]');
      if (!row) return;
      e.preventDefault();
      if (!S.sel.has(row.dataset.id)) C.actions.select(row.dataset.id, {});
      C.actions.contextMenu(e.clientX, e.clientY);
    };
    tb.addEventListener('contextmenu', ctx);
    cb.addEventListener('contextmenu', ctx);

    // gráfico
    const canvas = C.$('.g-canvas', root);
    canvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const bar = e.target.closest('.bar,.ms');
      if (bar) { startDrag(e, bar); return; }
      const rowEl = e.target.closest('.crow');
      if (rowEl) C.actions.select(rowEl.dataset.id, e);
    });
    canvas.addEventListener('dblclick', (e) => {
      const el = e.target.closest('[data-id]');
      if (el) C.openTaskDialog(el.dataset.id);
    });
    canvas.addEventListener('mousemove', (e) => {
      if (G.dragging) return;
      const bar = e.target.closest('.bar,.ms');
      if (!bar) { C.tip.hide(); return; }
      C.tip.show(tipHTML(bar.dataset.id), e.clientX, e.clientY);
    });
    canvas.addEventListener('mouseleave', () => C.tip.hide());
    cb.addEventListener('wheel', (e) => {
      if (e.ctrlKey) { e.preventDefault(); G.setPx(G.px * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX); }
      else if (e.shiftKey && !e.deltaX) { e.preventDefault(); cb.scrollLeft += e.deltaY; }
    }, { passive: false });

    const split = C.$('.g-split', root);
    split.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const left = C.$('.g-left', root);
      const x0 = e.clientX;
      const w0 = left.offsetWidth;
      document.body.classList.add('resizing');
      const mv = (ev) => { G.leftW = C.clamp(w0 + ev.clientX - x0, 300, innerWidth - 320); left.style.width = G.leftW + 'px'; };
      const up = () => {
        document.body.classList.remove('resizing');
        removeEventListener('mousemove', mv);
        removeEventListener('mouseup', up);
        localStorage.setItem('cronos.leftW', String(G.leftW));
      };
      addEventListener('mousemove', mv);
      addEventListener('mouseup', up);
    });
  }

  function tipHTML(id) {
    const P = C.S.project;
    const t = P.tasks.find((x) => x.id === id);
    if (!t) return '';
    const pct = Math.round(t._sum ? t._pct : +t.pct || 0);
    const res = C.formatRes(t, P);
    let base = '';
    if (t.base) {
      const v = C.diffDays(t.base.finish, t._finish);
      base = `<div><span>Linha de base</span>${C.fmtDate(t.base.start)} → ${C.fmtDate(t.base.finish)} ${v ? `<b class="${v > 0 ? 'bad' : 'ok'}">(${v > 0 ? '+' : ''}${v}d)</b>` : ''}</div>`;
    }
    return `<div class="tip-h">${C.esc(t._wbs)} · ${C.esc(t.name)} ${t._crit && C.S.showCrit ? '<em class="tag crit">Crítica</em>' : ''}</div>
      <div><span>${t._ms ? 'Data' : 'Período'}</span>${t._ms ? C.fmtDateFull(t._start) : `${C.fmtDateFull(t._start)} → ${C.fmtDateFull(t._finish)}`}</div>
      ${t._ms ? '' : `<div><span>Duração</span>${C.fmtDur(t._dur)}</div>`}
      <div><span>Concluído</span>${pct}%</div>
      <div><span>Folga total</span>${C.fmtDur(Math.max(0, t._tf))}</div>
      ${res ? `<div><span>Recursos</span>${C.esc(res)}</div>` : ''}${base}`;
  }

  function startDrag(e, bar) {
    const P = C.S.project;
    const id = bar.dataset.id;
    const t = P.tasks.find((x) => x.id === id);
    C.actions.select(id, e);
    if (!t || t._sum) return;
    e.preventDefault();
    const resize = e.target.classList.contains('rz');
    const x0 = e.clientX;
    const w0 = bar.offsetWidth;
    const px = G.px;
    let dx = 0;
    let moved = false;
    const mv = (ev) => {
      dx = ev.clientX - x0;
      if (!moved && Math.abs(dx) < 4) return;
      if (!moved) { moved = true; G.dragging = true; bar.classList.add('drag'); document.body.classList.add(resize ? 'resizing' : 'moving'); }
      const dd = Math.round(dx / px);
      if (resize) {
        bar.style.width = Math.max(px, w0 + dd * px) + 'px';
        C.tip.show(`<div class="tip-h">Término: ${C.fmtDateFull(C.addDays(t._finish, dd))}</div>`, ev.clientX, ev.clientY);
      } else {
        bar.style.transform = `translateX(${dd * px}px)`;
        C.tip.show(`<div class="tip-h">Início: ${C.fmtDateFull(C.addDays(t._start, dd))}</div>`, ev.clientX, ev.clientY);
      }
    };
    const up = () => {
      removeEventListener('mousemove', mv);
      removeEventListener('mouseup', up);
      document.body.classList.remove('resizing', 'moving');
      G.dragging = false;
      C.tip.hide();
      if (!moved) return;
      const dd = Math.round(dx / px);
      if (!dd) { C.renderView(); return; }
      if (resize) {
        C.mutate((Q) => {
          const q = Q.tasks.find((x) => x.id === id);
          const cal = Q._s.cal;
          const a = cal.indexOnOrAfter(t._start);
          const b = cal.indexOnOrBefore(C.addDays(t._finish, dd));
          q.duration = Math.max(1, b - a + 1);
        });
      } else {
        const want = C.addDays(t._start, dd);
        C.mutate((Q) => { Q.tasks.find((x) => x.id === id).constraint = want; });
        const Q = C.S.project;
        const now = Q.tasks.find((x) => x.id === id);
        const snapped = Q._s.cal.dateOf(Q._s.cal.indexOnOrAfter(want));
        if (now && now._start > snapped) C.toast('A tarefa não pode começar antes das predecessoras.', 'warn');
      }
    };
    addEventListener('mousemove', mv);
    addEventListener('mouseup', up);
  }
})();
