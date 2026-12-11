'use strict';
(() => {
  const PT_FROM_MSP = { 0: 'FF', 1: 'FS', 2: 'SF', 3: 'SS' };
  const MSP_FROM = { FF: 0, FS: 1, SF: 2, SS: 3 };

  C.fileSafe = (s) => String(s || 'projeto').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 80);

  C.formatPreds = (t, P) => {
    const row = new Map(P.tasks.map((x, i) => [x.id, i + 1]));
    return (t.preds || []).filter((p) => row.has(p.id)).map((p) => {
      const type = C.LINK_EN[p.type] || 'FS';
      const lag = Math.round(+p.lag || 0);
      if (type === 'FS' && !lag) return String(row.get(p.id));
      return `${row.get(p.id)}${C.LINK_PT[type]}${lag ? (lag > 0 ? '+' : '') + lag + 'd' : ''}`;
    }).join('; ');
  };

  C.parsePreds = (str, t, P) => {
    const out = [];
    for (const part of String(str || '').split(/[;,]/).map((s) => s.trim()).filter(Boolean)) {
      const m = part.match(/^(\d+)\s*(TI|II|TT|IT|FS|SS|FF|SF)?\s*(?:([+-])\s*(\d+)\s*(?:d|dia|dias)?)?$/i);
      if (!m) throw new Error(`Não entendi "${part}". Use, por exemplo: 3 ou 3TI+2d ou 5II.`);
      const target = P.tasks[+m[1] - 1];
      if (!target) throw new Error(`Não existe a linha ${m[1]}.`);
      if (target.id === t.id) throw new Error('Uma tarefa não pode depender dela mesma.');
      const type = C.LINK_EN[(m[2] || 'TI').toUpperCase()];
      const lag = m[3] ? (m[3] === '-' ? -1 : 1) * +m[4] : 0;
      if (!out.some((p) => p.id === target.id)) out.push({ id: target.id, type, lag });
    }
    return out;
  };

  C.formatRes = (t, P) => {
    const map = new Map(P.resources.map((r) => [r.id, r.name]));
    return (t.res || []).filter((a) => map.has(a.id)).map((a) => (+a.units && +a.units !== 100 ? `${map.get(a.id)}[${a.units}%]` : map.get(a.id))).join('; ');
  };

  C.parseRes = (str, P) => {
    const out = [];
    for (const part of String(str || '').split(/[;,]/).map((s) => s.trim()).filter(Boolean)) {
      const m = part.match(/^(.+?)\s*(?:\[\s*(\d+)\s*%?\s*\])?$/);
      const name = m[1].trim();
      let r = P.resources.find((x) => x.name.toLowerCase() === name.toLowerCase());
      if (!r) {
        r = { id: C.uid(), name, role: '', capacity: +P.hoursPerDay || 8, cost: 0, color: C.colorFor(P.resources.length) };
        P.resources.push(r);
      }
      if (!out.some((a) => a.id === r.id)) out.push({ id: r.id, units: m[2] ? +m[2] : 100 });
    }
    return out;
  };

  // ---------- CSV (Excel em português usa ;) ----------
  C.toCSV = (P) => {
    const q = (v) => { const s = String(v ?? ''); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const head = ['Id', 'EDT', 'Nome', 'Duração (dias)', 'Início', 'Término', 'Predecessoras', '% Concluído', 'Recursos', 'Folga total (dias)', 'Crítica', 'Notas'];
    const lines = [head.join(';')];
    P.tasks.forEach((t, i) => {
      lines.push([i + 1, t._wbs, '  '.repeat(t.level) + t.name, t._dur, C.fmtDateFull(t._start), C.fmtDateFull(t._finish),
        C.formatPreds(t, P), Math.round(t._sum ? t._pct : +t.pct || 0), C.formatRes(t, P), t._tf, t._crit ? 'Sim' : 'Não', t.notes || ''].map(q).join(';'));
    });
    return lines.join('\r\n');
  };

  // ---------- MS Project XML ----------
  const xe = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  C.toMSPXML = (P) => {
    const hpd = +P.hoursPerDay || 8;
    const uid = new Map(P.tasks.map((t, i) => [t.id, i + 1]));
    const ruid = new Map(P.resources.map((r, i) => [r.id, i + 1]));
    const tasks = P.tasks.map((t, i) => {
      const preds = (t.preds || []).filter((p) => uid.has(p.id)).map((p) => `
      <PredecessorLink><PredecessorUID>${uid.get(p.id)}</PredecessorUID><Type>${MSP_FROM[C.LINK_EN[p.type] || 'FS']}</Type><CrossProject>0</CrossProject><LinkLag>${Math.round((+p.lag || 0) * hpd * 600)}</LinkLag><LagFormat>7</LagFormat></PredecessorLink>`).join('');
      return `
    <Task>
      <UID>${i + 1}</UID><ID>${i + 1}</ID><Name>${xe(t.name)}</Name><Type>1</Type><IsNull>0</IsNull>
      <WBS>${t._wbs}</WBS><OutlineNumber>${t._wbs}</OutlineNumber><OutlineLevel>${t.level + 1}</OutlineLevel>
      <Start>${t._start}T08:00:00</Start><Finish>${t._finish}T17:00:00</Finish>
      <Duration>PT${t._dur * hpd}H0M0S</Duration><DurationFormat>7</DurationFormat>
      <Milestone>${t._ms ? 1 : 0}</Milestone><Summary>${t._sum ? 1 : 0}</Summary>
      <PercentComplete>${Math.round(t._sum ? t._pct : +t.pct || 0)}</PercentComplete>
      <FixedCost>${+t.fixedCost || 0}</FixedCost>
      <ConstraintType>${t.constraint ? 4 : 0}</ConstraintType>${t.constraint ? `<ConstraintDate>${t.constraint}T08:00:00</ConstraintDate>` : ''}
      ${t.notes ? `<Notes>${xe(t.notes)}</Notes>` : ''}${preds}
    </Task>`;
    }).join('');
    const res = P.resources.map((r, i) => `
    <Resource><UID>${i + 1}</UID><ID>${i + 1}</ID><Name>${xe(r.name)}</Name><Type>1</Type><Group>${xe(r.role || '')}</Group><MaxUnits>${((+r.capacity || hpd) / hpd).toFixed(2)}</MaxUnits><StandardRate>${+r.cost || 0}</StandardRate><StandardRateFormat>2</StandardRateFormat></Resource>`).join('');
    let n = 0;
    const asg = P.tasks.flatMap((t) => (t.res || []).filter((a) => ruid.has(a.id)).map((a) => `
    <Assignment><UID>${++n}</UID><TaskUID>${uid.get(t.id)}</TaskUID><ResourceUID>${ruid.get(a.id)}</ResourceUID><Units>${((+a.units || 100) / 100).toFixed(2)}</Units></Assignment>`)).join('');
    const days = [1, 2, 3, 4, 5, 6, 7].map((d) => {
      const work = (P.calendar.workdays || []).includes(d - 1);
      return `<WeekDay><DayType>${d}</DayType><DayWorking>${work ? 1 : 0}</DayWorking>${work ? '<WorkingTimes><WorkingTime><FromTime>08:00:00</FromTime><ToTime>12:00:00</ToTime></WorkingTime><WorkingTime><FromTime>13:00:00</FromTime><ToTime>17:00:00</ToTime></WorkingTime></WorkingTimes>' : ''}</WeekDay>`;
    }).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Name>${xe(P.name)}</Name><Title>${xe(P.name)}</Title>
  <StartDate>${P.start}T08:00:00</StartDate><ScheduleFromStart>1</ScheduleFromStart>
  <MinutesPerDay>${hpd * 60}</MinutesPerDay><MinutesPerWeek>${hpd * 60 * (P.calendar.workdays || []).length}</MinutesPerWeek>
  <CalendarUID>1</CalendarUID>
  <Calendars><Calendar><UID>1</UID><Name>Padrão</Name><IsBaseCalendar>1</IsBaseCalendar><WeekDays>${days}</WeekDays></Calendar></Calendars>
  <Tasks>${tasks}
  </Tasks>
  <Resources>${res}
  </Resources>
  <Assignments>${asg}
  </Assignments>
</Project>
`;
  };

  C.fromMSPXML = (text) => {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('O XML não pôde ser lido.');
    const root = doc.documentElement;
    if (root.localName !== 'Project') throw new Error('Este XML não é um projeto do MS Project.');
    const kids = (el, tag) => [...el.children].filter((c) => c.localName === tag);
    const val = (el, tag) => { const c = kids(el, tag)[0]; return c ? c.textContent.trim() : ''; };
    const group = (tag, item) => { const g = kids(root, tag)[0]; return g ? kids(g, item) : []; };

    const hpd = (+val(root, 'MinutesPerDay') || 480) / 60;
    const P = C.newProject({ name: val(root, 'Name').replace(/\.(mpp|xml)$/i, '') || val(root, 'Title') || 'Projeto importado', kind: 'projeto' });
    P.hoursPerDay = hpd;
    const start = val(root, 'StartDate').slice(0, 10);
    if (C.validISO(start)) P.start = start;

    const cal = kids(root, 'Calendars')[0];
    if (cal) {
      const base = kids(cal, 'Calendar').find((c) => val(c, 'IsBaseCalendar') === '1');
      const wd = base && kids(base, 'WeekDays')[0];
      if (wd) {
        const work = [];
        const hol = [];
        for (const d of kids(wd, 'WeekDay')) {
          const type = +val(d, 'DayType');
          if (type >= 1 && type <= 7 && val(d, 'DayWorking') === '1') work.push(type - 1);
          if (type === 0 && val(d, 'DayWorking') === '0') {
            const tp = kids(d, 'TimePeriod')[0];
            if (tp) {
              let a = val(tp, 'FromDate').slice(0, 10);
              const b = val(tp, 'ToDate').slice(0, 10);
              for (let g = 0; C.validISO(a) && a <= b && g < 400; g++, a = C.addDays(a, 1)) hol.push(a);
            }
          }
        }
        if (work.length) P.calendar.workdays = work.sort();
        P.calendar.holidays = hol;
      }
    }

    const resMap = new Map();
    for (const r of group('Resources', 'Resource')) {
      const name = val(r, 'Name');
      if (!name || val(r, 'UID') === '0') continue;
      const R = { id: C.uid(), name, role: val(r, 'Group'), capacity: Math.round((+val(r, 'MaxUnits') || 1) * hpd), cost: +val(r, 'StandardRate') || 0, color: C.colorFor(P.resources.length) };
      P.resources.push(R);
      resMap.set(val(r, 'UID'), R.id);
    }

    const taskMap = new Map();
    const raw = [];
    for (const t of group('Tasks', 'Task')) {
      if (val(t, 'IsNull') === '1') continue;
      const level = +val(t, 'OutlineLevel') || 0;
      if (level === 0) continue;
      const m = val(t, 'Duration').match(/PT(\d+(?:\.\d+)?)H(\d+)M/);
      const hours = m ? +m[1] + +m[2] / 60 : 0;
      const task = {
        id: C.uid(), level: level - 1, name: val(t, 'Name') || 'Tarefa',
        duration: val(t, 'Milestone') === '1' ? 0 : Math.max(0, Math.round(hours / hpd)),
        pct: +val(t, 'PercentComplete') || 0, preds: [], res: [], notes: val(t, 'Notes'),
        fixedCost: +val(t, 'FixedCost') || 0,
      };
      taskMap.set(val(t, 'UID'), task);
      raw.push({ el: t, task, start: val(t, 'Start').slice(0, 10), ctype: val(t, 'ConstraintType'), cdate: val(t, 'ConstraintDate').slice(0, 10) });
    }
    for (const { el, task, start: st, ctype, cdate } of raw) {
      for (const l of kids(el, 'PredecessorLink')) {
        const p = taskMap.get(val(l, 'PredecessorUID'));
        if (!p) continue;
        const lag = +val(l, 'LinkLag') || 0;
        task.preds.push({ id: p.id, type: PT_FROM_MSP[+val(l, 'Type')] || 'FS', lag: Math.round(lag / 600 / hpd) });
      }
      if ((ctype === '4' || ctype === '2') && C.validISO(cdate)) task.constraint = cdate;
      else if (!task.preds.length && C.validISO(st) && st > P.start) task.constraint = st;
    }
    P.tasks = raw.map((r) => r.task);
    for (const a of group('Assignments', 'Assignment')) {
      const t = taskMap.get(val(a, 'TaskUID'));
      const r = resMap.get(val(a, 'ResourceUID'));
      if (t && r) t.res.push({ id: r, units: Math.round((+val(a, 'Units') || 1) * 100) });
    }
    return P;
  };

  // Lê um arquivo aberto (.cronos/.json/.xml) e devolve um projeto novo
  C.projectFromFile = ({ name, content }) => {
    const text = String(content || '').replace(/^﻿/, '').trim();
    let P;
    if (text.startsWith('<')) P = C.fromMSPXML(text);
    else {
      let data;
      try { data = JSON.parse(text); } catch { throw new Error('O arquivo não é um projeto válido.'); }
      if (!data || !Array.isArray(data.tasks)) throw new Error('O arquivo não tem tarefas.');
      P = Object.assign(C.newProject(), data);
      P.calendar = Object.assign({ workdays: [1, 2, 3, 4, 5], holidays: [] }, data.calendar || {});
      P.resources = Array.isArray(data.resources) ? data.resources : [];
    }
    P.id = C.uid();
    if (!P.name) P.name = String(name || 'Projeto').replace(/\.[^.]+$/, '');
    P.updated = new Date().toISOString();
    return P;
  };
})();
