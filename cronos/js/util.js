'use strict';
window.C = window.C || {};
(() => {
  const DAY = 86400000;
  C.DAY = DAY;
  C.uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  C.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  C.replacer = (k, v) => (k && k[0] === '_' ? undefined : v);
  C.clone = (o) => JSON.parse(JSON.stringify(o, C.replacer));

  // Datas sempre como texto ISO 'AAAA-MM-DD', calculadas em UTC.
  C.ms = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  C.iso = (ms) => new Date(ms).toISOString().slice(0, 10);
  C.addDays = (iso, n) => C.iso(C.ms(iso) + n * DAY);
  C.diffDays = (a, b) => Math.round((C.ms(b) - C.ms(a)) / DAY);
  C.dow = (iso) => new Date(C.ms(iso)).getUTCDay();
  C.today = () => { const d = new Date(); return C.iso(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); };
  C.mondayOf = (iso) => C.addDays(iso, -((C.dow(iso) + 6) % 7));
  C.validISO = (iso) => /^\d{4}-\d{2}-\d{2}$/.test(iso || '') && C.iso(C.ms(iso)) === iso;

  C.MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  C.MONTHS_FULL = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  C.WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

  C.fmtDate = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y.slice(2)}`; };
  C.fmtDateFull = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
  C.fmtDateLong = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${+d} ${C.MONTHS[+m - 1]} ${y}`; };
  C.fmtWeekday = (iso) => C.WEEKDAYS[C.dow(iso)].toLowerCase();

  C.parseDateInput = (s) => {
    s = String(s || '').trim().toLowerCase();
    if (!s) return '';
    if (s === 'hoje') return C.today();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    let y, mo, d;
    if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; } else {
      m = s.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/);
      if (!m) return null;
      d = +m[1]; mo = +m[2];
      y = m[3] ? (m[3].length <= 2 ? 2000 + +m[3] : +m[3]) : new Date().getFullYear();
    }
    const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return C.validISO(iso) ? iso : null;
  };

  C.fmtNum = (n, d = 0) => (Number.isFinite(n) ? n : 0).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
  C.fmtMoney = (n) => (Number.isFinite(n) ? n : 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
  C.fmtDur = (d) => `${C.fmtNum(d)} ${Math.abs(d) === 1 ? 'dia' : 'dias'}`;

  // "5", "5d", "2 sem", "1 mês", "16h" → dias úteis inteiros
  C.parseDur = (s, perWeek = 5) => {
    const m = String(s || '').trim().toLowerCase().match(/^(\d+(?:[.,]\d+)?)\s*(d|dia|dias|s|sem|semana|semanas|m|mes|mês|meses|h|hr|hrs|hora|horas)?\.?\s*\??$/);
    if (!m) return null;
    let n = parseFloat(m[1].replace(',', '.'));
    const u = m[2] || 'd';
    if (/^s/.test(u)) n *= perWeek;
    else if (/^m/.test(u)) n *= perWeek * 4;
    else if (/^h/.test(u)) n /= 8;
    return Math.max(0, Math.round(n));
  };

  C.clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  C.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  C.h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  C.$ = (sel, root = document) => root.querySelector(sel);
  C.$$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  C.PALETTE = ['#6d7cff', '#22b8cf', '#f59f00', '#e64980', '#40c057', '#ae3ec9', '#fd7e14', '#15aabf', '#94d82d', '#f06595'];
  C.colorFor = (i) => C.PALETTE[i % C.PALETTE.length];

  // Tipos de vínculo com a nomenclatura do MS Project em português
  C.LINK_PT = { FS: 'TI', SS: 'II', FF: 'TT', SF: 'IT' };
  C.LINK_EN = { TI: 'FS', II: 'SS', TT: 'FF', IT: 'SF', FS: 'FS', SS: 'SS', FF: 'FF', SF: 'SF' };
  C.LINK_NAME = { FS: 'Término-Início (TI)', SS: 'Início-Início (II)', FF: 'Término-Término (TT)', SF: 'Início-Término (IT)' };
})();
