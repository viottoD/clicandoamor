'use strict';
(() => {
  class Calendar {
    constructor(start, cal) {
      this.start = start;
      const wd = cal && Array.isArray(cal.workdays) && cal.workdays.length ? cal.workdays : [1, 2, 3, 4, 5];
      this.work = new Set(wd.map(Number));
      this.holidays = new Set((cal && cal.holidays) || []);
      this.dates = [];
      this._cursor = start;
    }
    isWork(iso) { return this.work.has(C.dow(iso)) && !this.holidays.has(iso); }
    get perWeek() { return this.work.size; }
    _grow() {
      let iso = this._cursor;
      let guard = 0;
      while (!this.isWork(iso)) {
        iso = C.addDays(iso, 1);
        if (++guard > 3700) { iso = this._cursor; break; }
      }
      this.dates.push(iso);
      this._cursor = C.addDays(iso, 1);
    }
    dateOf(i) {
      i = Math.max(0, Math.floor(i));
      while (this.dates.length <= i) this._grow();
      return this.dates[i];
    }
    indexOnOrAfter(iso) {
      if (!iso || iso <= this.start) return 0;
      while (!this.dates.length || this.dates[this.dates.length - 1] < iso) {
        this._grow();
        if (this.dates.length > 60000) break;
      }
      let lo = 0, hi = this.dates.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (this.dates[mid] < iso) lo = mid + 1; else hi = mid; }
      return lo;
    }
    indexOnOrBefore(iso) {
      const i = this.indexOnOrAfter(iso);
      return this.dates[i] > iso ? i - 1 : i;
    }
    // quantos dias úteis entre duas datas (inclusive)
    countWork(a, b) {
      let n = 0;
      for (let d = a; d <= b; d = C.addDays(d, 1)) if (this.isWork(d)) n++;
      return n;
    }
  }
  C.Calendar = Calendar;

  // Método do caminho crítico: ida (datas mais cedo) e volta (datas mais tarde)
  C.schedule = function schedule(P) {
    const cal = new Calendar(P.start, P.calendar);
    const T = P.tasks;
    const n = T.length;

    let prev = -1;
    T.forEach((t) => {
      let lv = Math.max(0, t.level | 0);
      if (lv > prev + 1) lv = prev + 1;
      t.level = lv;
      prev = lv;
    });

    const parent = new Array(n).fill(-1);
    const kids = T.map(() => []);
    const stack = [];
    for (let i = 0; i < n; i++) {
      while (stack.length && T[stack[stack.length - 1]].level >= T[i].level) stack.pop();
      if (stack.length) { parent[i] = stack[stack.length - 1]; kids[parent[i]].push(i); }
      stack.push(i);
    }
    const isSum = (i) => kids[i].length > 0;
    const anc = T.map((_, i) => { const a = []; let p = parent[i]; while (p >= 0) { a.push(p); p = parent[p]; } return a; });
    const leafMemo = new Map();
    const leavesOf = (i) => {
      if (leafMemo.has(i)) return leafMemo.get(i);
      const r = isSum(i) ? kids[i].flatMap(leavesOf) : [i];
      leafMemo.set(i, r);
      return r;
    };
    const idx = new Map(T.map((t, i) => [t.id, i]));
    const dur = T.map((t) => Math.max(0, Math.round(+t.duration || 0)));
    const cons = T.map((t) => (t.constraint ? cal.indexOnOrAfter(t.constraint) : 0));

    const links = [];
    const into = T.map(() => []);
    T.forEach((t, i) => {
      t.preds = (t.preds || []).filter((p) => idx.has(p.id) && p.id !== t.id);
      for (const p of t.preds) {
        const j = idx.get(p.id);
        if (anc[i].includes(j) || anc[j].includes(i)) continue;
        const L = { p: j, s: i, type: C.LINK_EN[p.type] || 'FS', lag: Math.round(+p.lag || 0) };
        links.push(L);
        into[i].push(L);
      }
    });

    const leaves = [];
    for (let i = 0; i < n; i++) if (!isSum(i)) leaves.push(i);

    const ES = new Array(n).fill(0);
    const EF = new Array(n).fill(0);
    const rollup = () => {
      for (let i = n - 1; i >= 0; i--) {
        if (!isSum(i)) continue;
        let a = Infinity, b = -Infinity;
        for (const k of kids[i]) { a = Math.min(a, ES[k]); b = Math.max(b, EF[k]); }
        ES[i] = a; EF[i] = b;
      }
    };
    for (const i of leaves) { ES[i] = cons[i]; EF[i] = ES[i] + dur[i]; }
    rollup();

    const maxIt = n + 10;
    let changed = true, it = 0;
    while (changed && it < maxIt) {
      changed = false; it++;
      for (const i of leaves) {
        let es = cons[i];
        const chain = [i, ...anc[i]];
        for (const k of chain) {
          if (k !== i) es = Math.max(es, cons[k]);
          for (const L of into[k]) {
            const p = L.p;
            let b;
            switch (L.type) {
              case 'SS': b = ES[p] + L.lag; break;
              case 'FF': b = EF[p] + L.lag - dur[i]; break;
              case 'SF': b = ES[p] + L.lag - dur[i]; break;
              default: b = EF[p] + L.lag;
            }
            if (b > es) es = b;
          }
        }
        es = Math.max(0, es);
        if (es !== ES[i]) { ES[i] = es; EF[i] = es + dur[i]; changed = true; }
      }
      rollup();
    }
    const cyclic = changed;

    let first = Infinity, end = 0;
    for (const i of leaves) { first = Math.min(first, ES[i]); end = Math.max(end, EF[i]); }
    if (!leaves.length) first = 0;

    const LF = new Array(n).fill(end);
    const X = [];
    for (const L of links) for (const a of leavesOf(L.p)) for (const b of leavesOf(L.s)) X.push([a, b, L.type, L.lag]);
    X.reverse();
    changed = true; it = 0;
    while (changed && it < maxIt && !cyclic) {
      changed = false; it++;
      for (const [a, b, type, lag] of X) {
        const LSb = LF[b] - dur[b];
        let bound;
        switch (type) {
          case 'SS': bound = LSb - lag + dur[a]; break;
          case 'FF': bound = LF[b] - lag; break;
          case 'SF': bound = LF[b] - lag + dur[a]; break;
          default: bound = LSb - lag;
        }
        if (bound < LF[a]) { LF[a] = bound; changed = true; }
      }
    }

    const TF = new Array(n).fill(0);
    for (const i of leaves) TF[i] = cyclic ? 0 : LF[i] - EF[i];
    for (let i = n - 1; i >= 0; i--) if (isSum(i)) TF[i] = Math.min(...kids[i].map((k) => TF[k]));

    // % concluído das tarefas-resumo, ponderado pela duração
    const pct = T.map((t) => C.clamp(+t.pct || 0, 0, 100));
    for (let i = n - 1; i >= 0; i--) {
      if (!isSum(i)) continue;
      const ls = leavesOf(i);
      let w = 0, s = 0;
      for (const l of ls) { const wt = dur[l] || 0; w += wt; s += wt * pct[l]; }
      if (w === 0) { w = ls.length; s = ls.reduce((a, l) => a + pct[l], 0); }
      pct[i] = w ? s / w : 0;
    }

    const counters = [];
    T.forEach((t, i) => {
      counters.length = t.level + 1;
      counters[t.level] = (counters[t.level] || 0) + 1;
      t._wbs = counters.join('.');
      t._i = i;
      t._parent = parent[i];
      t._sum = isSum(i);
      t._kids = kids[i];
      t._es = ES[i];
      t._ef = EF[i];
      t._dur = t._sum ? EF[i] - ES[i] : dur[i];
      t._ms = !t._sum && dur[i] === 0;
      t._tf = TF[i];
      t._pct = pct[i];
      t._crit = !cyclic && TF[i] <= 0;
      if (t._ms) {
        const byLink = ES[i] > 0 && ES[i] !== cons[i];
        t._msEnd = byLink;
        t._start = t._finish = cal.dateOf(byLink ? ES[i] - 1 : ES[i]);
      } else {
        t._msEnd = false;
        t._start = cal.dateOf(ES[i]);
        t._finish = EF[i] > ES[i] ? cal.dateOf(EF[i] - 1) : t._start;
      }
    });

    const finishIdx = Math.max(first, end - 1);
    const info = {
      cal,
      links,
      cyclic,
      firstIdx: first,
      endIdx: end,
      start: cal.dateOf(first),
      finish: end > first ? cal.dateOf(finishIdx) : cal.dateOf(first),
      workdays: end - first,
      leaves,
      dur,
    };
    Object.defineProperty(P, '_s', { value: info, configurable: true, enumerable: false, writable: true });
    return info;
  };

  // % planejado até a data (fim do dia), ponderado pela duração
  C.plannedPct = function plannedPct(P, iso, useBaseline) {
    const s = P._s;
    if (!s) return 0;
    const k = s.cal.indexOnOrAfter(C.addDays(iso, 1));
    let w = 0, acc = 0;
    for (const i of s.leaves) {
      const t = P.tasks[i];
      let es, d;
      if (useBaseline) {
        if (!t.base) continue;
        es = s.cal.indexOnOrAfter(t.base.start);
        d = t.base.dur || 0;
      } else { es = t._es; d = s.dur[i]; }
      if (!d) continue;
      w += d;
      acc += C.clamp(k - es, 0, d);
    }
    return w ? (acc / w) * 100 : 0;
  };

  C.actualPct = function actualPct(P) {
    const s = P._s;
    if (!s) return 0;
    let w = 0, acc = 0;
    for (const i of s.leaves) {
      const d = s.dur[i];
      if (!d) continue;
      w += d;
      acc += d * C.clamp(+P.tasks[i].pct || 0, 0, 100);
    }
    if (!w) {
      const ms = s.leaves.map((i) => +P.tasks[i].pct || 0);
      return ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : 0;
    }
    return acc / w;
  };

  C.taskStatus = function taskStatus(t, today) {
    const pct = t._sum ? t._pct : +t.pct || 0;
    if (pct >= 100) return 'done';
    if (t._finish < today) return 'late';
    if (t._start <= today && pct === 0 && t._start < today) return 'risk';
    if (pct > 0) return 'progress';
    return 'todo';
  };

  // Carga diária de cada recurso (horas por dia útil)
  C.resourceLoad = function resourceLoad(P) {
    const s = P._s;
    const hpd = +P.hoursPerDay || 8;
    const byRes = new Map();
    for (const r of P.resources) byRes.set(r.id, { r, daily: new Map(), hours: 0, cost: 0, tasks: [], peak: 0, over: false });
    if (!s) return byRes;
    for (const i of s.leaves) {
      const t = P.tasks[i];
      for (const a of t.res || []) {
        const R = byRes.get(a.id);
        if (!R) continue;
        const h = ((+a.units || 100) / 100) * hpd;
        R.tasks.push(t);
        for (let k = t._es; k < t._ef; k++) {
          const v = (R.daily.get(k) || 0) + h;
          R.daily.set(k, v);
          R.hours += h;
        }
      }
    }
    for (const R of byRes.values()) {
      R.cost = R.hours * (+R.r.cost || 0);
      const cap = +R.r.capacity || hpd;
      for (const v of R.daily.values()) { R.peak = Math.max(R.peak, v); if (v > cap + 1e-6) R.over = true; }
    }
    return byRes;
  };

  C.projectCost = function projectCost(P, load) {
    let c = 0;
    for (const R of load.values()) c += R.cost;
    for (const t of P.tasks) if (!t._sum) c += +t.fixedCost || 0;
    return c;
  };
})();
