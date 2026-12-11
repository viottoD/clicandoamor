'use strict';
(() => {
  // ================= RECURSOS =================
  const RV = (C.resourcesView = { open: new Set() });

  function weeks(P) {
    const s = P._s;
    const out = [];
    if (!P.tasks.length) return out;
    for (let w = C.mondayOf(s.start); w <= s.finish; w = C.addDays(w, 7)) out.push(w);
    return out;
  }

  RV.render = (root) => {
    const P = C.S.project;
    const s = P._s;
    const load = C.resourceLoad(P);
    const hpd = +P.hoursPerDay || 8;
    const ws = weeks(P);
    const cal = s.cal;
    const weekCells = (R) => ws.map((w) => {
      let h = 0;
      let cap = 0;
      for (let i = 0; i < 7; i++) {
        const d = C.addDays(w, i);
        if (!cal.isWork(d)) continue;
        cap += +R.r.capacity || hpd;
        const k = cal.indexOnOrAfter(d);
        h += R.daily.get(k) || 0;
      }
      const ratio = cap ? h / cap : 0;
      const over = h > cap + 1e-6;
      const alpha = Math.round(C.clamp(ratio, 0, 1) * 70);
      return `<div class="hm-c ${over ? 'over' : ''} ${h ? '' : 'zero'}" style="${h && !over ? `background:color-mix(in srgb, var(--accent) ${alpha}%, transparent)` : ''}" title="${C.esc(R.r.name)} · semana de ${C.fmtDate(w)}: ${C.fmtNum(h, 0)} h de ${C.fmtNum(cap, 0)} h disponíveis">${h ? C.fmtNum(h, 0) : ''}</div>`;
    }).join('');

    const rows = P.resources.map((r) => {
      const R = load.get(r.id);
      const open = RV.open.has(r.id);
      return `<tr data-rid="${r.id}" class="${R.over ? 'is-over' : ''}">
        <td><button class="caret" data-open="${r.id}">${C.icon(open ? 'downc' : 'right', 13)}</button></td>
        <td><input type="color" class="sw" data-f="color" value="${C.esc(r.color || '#6d7cff')}" title="Cor"></td>
        <td><input class="fin" data-f="name" value="${C.esc(r.name)}"></td>
        <td><input class="fin" data-f="role" value="${C.esc(r.role || '')}" placeholder="—"></td>
        <td class="num"><input class="fin num" data-f="capacity" type="number" min="0" step="0.5" value="${+r.capacity || hpd}"></td>
        <td class="num"><input class="fin num" data-f="cost" type="number" min="0" step="1" value="${+r.cost || 0}"></td>
        <td class="num">${R.tasks.length}</td>
        <td class="num">${C.fmtNum(R.hours)} h</td>
        <td class="num">${C.fmtMoney(R.cost)}</td>
        <td>${R.over ? `<span class="tag bad">${C.icon('alert', 12)} Superalocado</span>` : R.tasks.length ? '<span class="tag ok">OK</span>' : '<span class="tag">Sem tarefas</span>'}</td>
        <td><button class="ib sm" data-del="${r.id}" title="Excluir recurso">${C.icon('trash', 15)}</button></td>
      </tr>${open ? `<tr class="sub"><td></td><td colspan="10">${R.tasks.length ? `<div class="asg">${R.tasks.map((t) => {
        const a = t.res.find((x) => x.id === r.id);
        return `<button class="asg-i" data-goto="${t.id}"><b>${t._i + 1}</b> ${C.esc(t.name)} <span>${C.fmtDate(t._start)} → ${C.fmtDate(t._finish)} · ${a.units || 100}%</span></button>`;
      }).join('')}</div>` : '<span class="muted">Nenhuma tarefa usa este recurso.</span>'}</td></tr>` : ''}`;
    }).join('');

    const total = [...load.values()].reduce((a, R) => a + R.hours, 0);
    const cost = C.projectCost(P, load);
    const overN = [...load.values()].filter((R) => R.over).length;

    root.innerHTML = `<div class="page">
      <div class="page-head">
        <div><h2>Recursos</h2><p class="muted">Pessoas e equipes do projeto, com capacidade, custo e carga de cada semana.</p></div>
        <button class="btn primary" data-add>${C.icon('plus', 15)}Novo recurso</button>
      </div>
      <div class="kpis k3">
        <div class="kpi"><span>Horas planejadas</span><b>${C.fmtNum(total)} h</b><small>${P.resources.length} recursos</small></div>
        <div class="kpi"><span>Custo previsto</span><b>${C.fmtMoney(cost)}</b><small>mão de obra + custos fixos</small></div>
        <div class="kpi ${overN ? 'bad' : ''}"><span>Superalocados</span><b>${overN}</b><small>${overN ? 'carga acima da capacidade em algum dia' : 'ninguém acima da capacidade'}</small></div>
      </div>
      <div class="card">
        <table class="tbl res-tbl">
          <thead><tr><th style="width:28px"></th><th style="width:34px"></th><th>Nome</th><th>Função</th><th class="num">Capacidade (h/dia)</th><th class="num">Custo por hora (R$)</th><th class="num">Tarefas</th><th class="num">Horas</th><th class="num">Custo</th><th>Situação</th><th style="width:40px"></th></tr></thead>
          <tbody>${rows || '<tr><td colspan="11" class="empty-row">Nenhum recurso ainda. Crie aqui ou digite o nome na coluna Recursos do Gantt.</td></tr>'}</tbody>
        </table>
      </div>
      ${P.resources.length && ws.length ? `<div class="card">
        <div class="card-h"><h3>Carga por semana</h3><span class="muted">horas alocadas · vermelho = acima da capacidade</span></div>
        <div class="hm" style="--cols:${ws.length}">
          <div class="hm-row hm-head"><div class="hm-n"></div>${ws.map((w) => `<div class="hm-c h">${C.fmtDate(w).slice(0, 5)}</div>`).join('')}</div>
          ${P.resources.map((r) => `<div class="hm-row"><div class="hm-n"><i style="background:${C.esc(r.color || '#888')}"></i>${C.esc(r.name)}</div>${weekCells(load.get(r.id))}</div>`).join('')}
        </div>
      </div>` : ''}
    </div>`;

    root.querySelector('[data-add]').onclick = () => {
      C.mutate((Q) => { Q.resources.push({ id: C.uid(), name: `Recurso ${Q.resources.length + 1}`, role: '', capacity: hpd, cost: 0, color: C.colorFor(Q.resources.length) }); });
      setTimeout(() => { const ins = C.$$('.res-tbl input[data-f="name"]'); const last = ins[ins.length - 1]; if (last) { last.focus(); last.select(); } }, 0);
    };
    root.querySelectorAll('.res-tbl input').forEach((inp) => {
      inp.addEventListener('change', () => {
        const rid = inp.closest('tr').dataset.rid;
        const f = inp.dataset.f;
        C.mutate((Q) => {
          const r = Q.resources.find((x) => x.id === rid);
          if (f === 'capacity' || f === 'cost') r[f] = Math.max(0, +inp.value || 0);
          else if (f === 'name') r.name = inp.value.trim() || r.name;
          else r[f] = inp.value;
        });
      });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
    });
    root.querySelectorAll('[data-del]').forEach((b) => {
      b.onclick = async () => {
        const r = P.resources.find((x) => x.id === b.dataset.del);
        const n = load.get(r.id).tasks.length;
        if (n && !(await C.confirm(`Excluir <b>${C.esc(r.name)}</b>? Ele sai de ${n} tarefa(s).`, { ok: 'Excluir', danger: true }))) return;
        C.mutate((Q) => {
          Q.resources = Q.resources.filter((x) => x.id !== r.id);
          Q.tasks.forEach((t) => { t.res = (t.res || []).filter((a) => a.id !== r.id); });
        });
      };
    });
    root.querySelectorAll('[data-open]').forEach((b) => {
      b.onclick = () => { const id = b.dataset.open; if (RV.open.has(id)) RV.open.delete(id); else RV.open.add(id); C.renderView(); };
    });
    root.querySelectorAll('[data-goto]').forEach((b) => {
      b.onclick = () => { C.S.sel = new Set([b.dataset.goto]); C.setView('gantt'); setTimeout(() => C.gantt.scrollToTask(b.dataset.goto), 0); };
    });
  };

  // ================= PAINEL =================
  const DV = (C.dashboardView = {});

  function sCurve(P) {
    const s = P._s;
    const hasBase = P.tasks.some((t) => t.base);
    let a = s.start;
    let b = s.finish;
    if (hasBase) for (const t of P.tasks) if (t.base) { if (t.base.start < a) a = t.base.start; if (t.base.finish > b) b = t.base.finish; }
    const days = Math.max(1, C.diffDays(a, b));
    const W = 640, H = 230, L = 40, R = 14, T = 14, B = 30;
    const X = (iso) => L + (C.diffDays(a, iso) / days) * (W - L - R);
    const Y = (p) => T + (1 - p / 100) * (H - T - B);
    const N = Math.min(80, days + 1);
    const pts = (fn) => Array.from({ length: N }, (_, i) => { const d = C.addDays(a, Math.round((i / (N - 1 || 1)) * days)); return `${X(d).toFixed(1)},${Y(fn(d)).toFixed(1)}`; }).join(' ');
    const plan = pts((d) => C.plannedPct(P, d));
    const base = hasBase ? pts((d) => C.plannedPct(P, d, true)) : '';
    const today = C.today();
    const act = C.actualPct(P);
    const inRange = today >= a && today <= b;
    let grid = '';
    for (const p of [0, 25, 50, 75, 100]) grid += `<line x1="${L}" x2="${W - R}" y1="${Y(p)}" y2="${Y(p)}"/><text x="${L - 8}" y="${Y(p) + 4}" text-anchor="end">${p}%</text>`;
    let xl = '';
    for (let i = 0; i <= 4; i++) { const d = C.addDays(a, Math.round((i / 4) * days)); xl += `<text x="${X(d)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}">${C.fmtDate(d)}</text>`; }
    const tx = inRange ? X(today) : null;
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <g class="grid">${grid}</g><g class="xl">${xl}</g>
      ${base ? `<polyline class="s-base" points="${base}"/>` : ''}
      <polyline class="s-plan" points="${plan}"/>
      ${tx !== null ? `<line class="s-today" x1="${tx}" x2="${tx}" y1="${T}" y2="${H - B}"/><circle class="s-act" cx="${tx}" cy="${Y(act)}" r="5"/><text class="s-lbl" x="${tx + 8}" y="${Y(act) - 8}">${Math.round(act)}% real</text>` : ''}
    </svg>
    <div class="legend"><span><i class="lg-plan"></i>Planejado</span>${base ? '<span><i class="lg-base"></i>Linha de base</span>' : ''}<span><i class="lg-act"></i>Realizado hoje</span></div>`;
  }

  DV.render = (root) => {
    const P = C.S.project;
    const s = P._s;
    const today = C.today();
    const leaves = s.leaves.map((i) => P.tasks[i]);
    const st = leaves.map((t) => C.taskStatus(t, today));
    const n = (k) => st.filter((x) => x === k).length;
    const act = C.actualPct(P);
    const plan = C.plannedPct(P, today);
    const diff = act - plan;
    const load = C.resourceLoad(P);
    const cost = C.projectCost(P, load);
    const crit = leaves.filter((t) => t._crit && (+t.pct || 0) < 100);
    const hasBase = P.tasks.some((t) => t.base);
    let baseVar = null;
    if (hasBase) {
      const bf = P.tasks.filter((t) => t.base).map((t) => t.base.finish).sort().pop();
      baseVar = s.cal.countWork(bf < s.finish ? C.addDays(bf, 1) : C.addDays(s.finish, 1), bf < s.finish ? s.finish : bf) * (bf < s.finish ? 1 : -1);
    }
    const remaining = today <= s.finish ? s.cal.countWork(today > s.start ? today : s.start, s.finish) : 0;
    const phases = P.tasks.filter((t) => t.level === 0 && t._sum);
    const miles = leaves.filter((t) => t._ms && (+t.pct || 0) < 100).sort((x, y) => (x._start < y._start ? -1 : 1)).slice(0, 6);
    const late = leaves.filter((t) => C.taskStatus(t, today) === 'late').slice(0, 8);
    const overs = [...load.values()].filter((R) => R.over);

    const item = (t, right) => `<button class="li" data-goto="${t.id}"><b>${t._i + 1}</b><span class="li-n">${C.esc(t.name)}</span><span class="li-r">${right}</span></button>`;

    root.innerHTML = `<div class="page">
      <div class="kpis">
        <div class="kpi big">
          <span>Progresso</span>
          <div class="ring" style="--p:${act}"><b>${Math.round(act)}%</b></div>
          <small>Planejado para hoje: <b>${Math.round(plan)}%</b></small>
          <em class="tag ${diff < -5 ? 'bad' : diff > 2 ? 'ok' : ''}">${Math.abs(diff) < 1 ? 'No ritmo' : diff < 0 ? `${Math.round(-diff)} p.p. atrás` : `${Math.round(diff)} p.p. à frente`}</em>
        </div>
        <div class="kpi"><span>Término previsto</span><b>${C.fmtDateLong(s.finish)}</b><small>Início em ${C.fmtDateLong(s.start)} · ${C.fmtNum(s.workdays)} dias úteis</small>${baseVar !== null ? `<em class="tag ${baseVar > 0 ? 'bad' : 'ok'}">${baseVar > 0 ? `${baseVar} dias após a linha de base` : baseVar < 0 ? `${-baseVar} dias antes da linha de base` : 'Igual à linha de base'}</em>` : `<em class="tag">${remaining ? `faltam ${remaining} dias úteis` : today > s.finish ? 'prazo encerrado' : 'ainda não começou'}</em>`}</div>
        <div class="kpi"><span>Tarefas</span><b>${n('done')} <small class="of">de ${leaves.length}</small></b><small>${n('progress')} em andamento · ${n('todo') + n('risk')} a iniciar</small><em class="tag ${n('late') ? 'bad' : 'ok'}">${n('late') ? `${n('late')} atrasada(s)` : 'nenhuma atrasada'}</em></div>
        <div class="kpi"><span>Caminho crítico</span><b>${crit.length}</b><small>tarefas sem folga ainda abertas</small><em class="tag">${C.icon('bolt', 12)} qualquer atraso aqui atrasa o fim</em></div>
        <div class="kpi"><span>Custo previsto</span><b>${C.fmtMoney(cost)}</b><small>${C.fmtNum([...load.values()].reduce((a, R) => a + R.hours, 0))} horas de recursos</small>${overs.length ? `<em class="tag bad">${overs.length} recurso(s) superalocado(s)</em>` : '<em class="tag ok">carga equilibrada</em>'}</div>
      </div>
      <div class="grid2">
        <div class="card"><div class="card-h"><h3>Curva S</h3><span class="muted">% concluído acumulado</span></div>${P.tasks.length ? sCurve(P) : '<p class="muted">Sem tarefas.</p>'}</div>
        <div class="card"><div class="card-h"><h3>Progresso por fase</h3><span class="muted">real × planejado hoje</span></div>
          <div class="phases">${phases.length ? phases.map((t) => {
            const pl = (() => {
              let w = 0, acc = 0;
              const k = s.cal.indexOnOrAfter(C.addDays(today, 1));
              for (const i of s.leaves) {
                const x = P.tasks[i];
                let p = x._parent; let inside = false;
                while (p >= 0) { if (p === t._i) { inside = true; break; } p = P.tasks[p]._parent; }
                if (!inside || !s.dur[i]) continue;
                w += s.dur[i]; acc += C.clamp(k - x._es, 0, s.dur[i]);
              }
              return w ? (acc / w) * 100 : 0;
            })();
            return `<button class="ph" data-goto="${t.id}"><div class="ph-t"><span>${C.esc(t.name)}</span><b>${Math.round(t._pct)}%</b></div><div class="ph-b"><i style="width:${t._pct}%"></i><s style="left:${pl}%" title="Planejado hoje: ${Math.round(pl)}%"></s></div><div class="ph-d">${C.fmtDate(t._start)} → ${C.fmtDate(t._finish)}</div></button>`;
          }).join('') : '<p class="muted">Crie tarefas-resumo (fases) para ver o progresso de cada uma.</p>'}</div>
        </div>
      </div>
      <div class="grid3">
        <div class="card"><div class="card-h"><h3>${C.icon('flag', 15)} Próximos marcos</h3></div><div class="list">${miles.length ? miles.map((t) => item(t, `${C.fmtDate(t._start)}${t._start < today ? ' <em class="tag bad">vencido</em>' : ''}`)).join('') : '<p class="muted">Nenhum marco pendente.</p>'}</div></div>
        <div class="card"><div class="card-h"><h3>${C.icon('alert', 15)} Atrasadas</h3></div><div class="list">${late.length ? late.map((t) => item(t, `${Math.round(+t.pct || 0)}% · fim ${C.fmtDate(t._finish)}`)).join('') : '<p class="muted">Nenhuma tarefa atrasada. 👏</p>'}</div></div>
        <div class="card"><div class="card-h"><h3>${C.icon('bolt', 15)} Críticas em aberto</h3></div><div class="list">${crit.length ? crit.slice(0, 8).map((t) => item(t, `${C.fmtDate(t._start)} → ${C.fmtDate(t._finish)}`)).join('') : '<p class="muted">Nenhuma.</p>'}</div></div>
      </div>
    </div>`;
    root.querySelectorAll('[data-goto]').forEach((b) => {
      b.onclick = () => { C.S.sel = new Set([b.dataset.goto]); C.setView('gantt'); setTimeout(() => C.gantt.scrollToTask(b.dataset.goto), 0); };
    });
  };
})();
