'use strict';
(() => {
  const api = window.api;
  const LS = 'cronos.p.';
  const meta = (p) => ({ id: p.id, name: p.name, kind: p.kind, start: p.start, updated: p.updated, summary: p.summary || null });

  // ---------- Versão web: pasta escolhida pela pessoa (Chrome/Edge) ou o próprio navegador ----------
  const FS = typeof window.showDirectoryPicker === 'function';
  const idb = (op, val) => new Promise((res, rej) => {
    const r = indexedDB.open('cronos', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onerror = () => rej(r.error);
    r.onsuccess = () => {
      const st = r.result.transaction('kv', op === 'get' ? 'readonly' : 'readwrite').objectStore('kv');
      const q = op === 'get' ? st.get('dir') : op === 'del' ? st.delete('dir') : st.put(val, 'dir');
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    };
  });
  let dir = null;
  let dirOK = false;
  const names = new Map();
  const safeName = (n) => String(n || 'Projeto').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 70) || 'Projeto';
  const fileNameFor = (p) => `${safeName(p.name)} [${String(p.id).replace(/[^a-zA-Z0-9_-]/g, '')}].cronos`;
  const useDir = () => dir && dirOK;

  async function scanDir() {
    names.clear();
    const out = [];
    for await (const [n, h] of dir.entries()) {
      if (h.kind !== 'file' || !n.toLowerCase().endsWith('.cronos')) continue;
      try {
        const p = JSON.parse(await (await h.getFile()).text());
        if (!p || !p.id || names.has(p.id)) continue;
        names.set(p.id, n);
        out.push(meta(p));
      } catch { /* ignora arquivo inválido */ }
    }
    return out;
  }
  async function writeFile(d, name, text) {
    const fh = await d.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(text);
    await w.close();
  }

  const local = {
    list() {
      return Object.keys(localStorage).filter((k) => k.startsWith(LS)).map((k) => {
        try { return meta(JSON.parse(localStorage.getItem(k))); } catch { return null; }
      }).filter(Boolean);
    },
    load(id) { try { return JSON.parse(localStorage.getItem(LS + id)); } catch { return null; } },
  };

  const browser = {
    electron: false,
    web: true,
    async init() {
      if (!FS) return;
      try {
        dir = (await idb('get')) || null;
        if (dir) dirOK = (await dir.queryPermission({ mode: 'readwrite' })) === 'granted';
      } catch { dir = null; dirOK = false; }
    },
    folder() { return { supported: FS, name: dir ? dir.name : null, ok: dirOK }; },
    async grant() {
      if (!dir) return false;
      try { dirOK = (await dir.requestPermission({ mode: 'readwrite' })) === 'granted'; } catch { dirOK = false; }
      return dirOK;
    },
    async chooseFolder() {
      if (!FS) return null;
      let h;
      try { h = await window.showDirectoryPicker({ id: 'cronos', mode: 'readwrite', startIn: 'documents' }); } catch { return null; }
      // leva os projetos atuais para a pasta escolhida
      const current = [];
      for (const m of await this.list()) { const p = await this.load(m.id); if (p) current.push(p); }
      dir = h;
      dirOK = true;
      await idb('put', h);
      await scanDir();
      for (const p of current) if (!names.has(p.id)) await this.save(p);
      return h.name;
    },
    async list() {
      if (dir && !dirOK) return [];
      if (useDir()) return scanDir();
      return local.list();
    },
    async load(id) {
      if (useDir()) {
        if (!names.has(id)) await scanDir();
        const n = names.get(id);
        if (!n) return null;
        return JSON.parse(await (await (await dir.getFileHandle(n)).getFile()).text());
      }
      return local.load(id);
    },
    async save(p) {
      const text = JSON.stringify(p, C.replacer, 1);
      if (useDir()) {
        if (!names.has(p.id)) await scanDir();
        const old = names.get(p.id);
        const target = fileNameFor(p);
        await writeFile(dir, target, text);
        if (old && old !== target) { try { await dir.removeEntry(old); } catch { /* já não existe */ } }
        names.set(p.id, target);
        return true;
      }
      if (dir && !dirOK) throw new Error('Permita o acesso à pasta para salvar.');
      localStorage.setItem(LS + p.id, text);
      return true;
    },
    async remove(id) {
      if (useDir()) {
        const n = names.get(id);
        if (n) {
          const lix = await dir.getDirectoryHandle('lixeira', { create: true });
          const text = await (await (await dir.getFileHandle(n)).getFile()).text();
          await writeFile(lix, n.replace(/\.cronos$/i, '') + ' - ' + Date.now() + '.cronos', text);
          await dir.removeEntry(n);
          names.delete(id);
        }
        return true;
      }
      localStorage.removeItem(LS + id);
      return true;
    },
    openFile() {
      return new Promise((res) => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = '.cronos,.json,.xml';
        inp.onchange = () => { const f = inp.files[0]; if (!f) return res(null); f.text().then((content) => res({ name: f.name, content })); };
        inp.click();
      });
    },
    async saveFile({ defaultPath, content, bom }) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([(bom ? '﻿' : '') + content], { type: 'application/octet-stream' }));
      a.download = defaultPath;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      return defaultPath;
    },
    async pdf() { window.print(); return 'impressão'; },
    async openDataDir() {},
    async info() { return { version: 'web', dataDir: dir ? `pasta "${dir.name}"${dirOK ? '' : ' (sem permissão)'}` : 'este navegador' }; },
    async pendingFile() { return null; },
    setTheme() {},
    onFileOpened() {},
    async checkUpdate() { return { status: 'web' }; },
    async installUpdate() { return false; },
    onUpdate() {},
  };

  const electron = api && {
    electron: true,
    list: () => api.list(),
    load: (id) => api.load(id),
    save: (p) => api.save(C.clone(p)),
    remove: (id) => api.remove(id),
    openFile: (o) => api.openFile(o),
    saveFile: (o) => api.saveFile(o),
    pdf: (o) => api.pdf(o),
    openDataDir: () => api.openDataDir(),
    async init() { this._dir = await api.getFolder(); },
    folder() { return { supported: true, name: this._dir, ok: true }; },
    async chooseFolder() { const d = await api.chooseFolder(); if (d) this._dir = d; return d; },
    async grant() { return true; },
    info: () => api.info(),
    pendingFile: () => api.pendingFile(),
    setTheme: (t) => api.setTheme(t),
    onFileOpened: (cb) => api.onFileOpened(cb),
    checkUpdate: () => api.checkUpdate(),
    installUpdate: () => api.installUpdate(),
    onUpdate: (cb) => api.onUpdate(cb),
  };

  C.store = electron || browser;
})();
