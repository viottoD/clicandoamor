/* Back-end simples do ClicTV (sem dependências — só precisa do Node.js instalado).
   Uso:  node servidor.js     ->  abra http://localhost:8080  (app)
                                   http://localhost:8080/admin.html (painel para colar links)
   Também serve o app para a TV box na mesma rede: http://IP-DO-PC:8080            */
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const PORTA = process.env.PORTA || 8080;
const RAIZ = __dirname;
const ARQ_DADOS = path.join(RAIZ, 'dados', 'conteudo.json');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

function enviar(res, status, corpo, tipo = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': tipo, 'Cache-Control': 'no-store' });
  res.end(corpo);
}

// Busca um link pelo servidor, seguindo redirecionamentos (para listas e APIs bloqueadas no navegador)
function buscarRemoto(alvo, res, saltos = 0) {
  let u;
  try { u = new URL(alvo); } catch { return enviar(res, 400, '{"erro":"link inválido"}'); }
  if (!/^https?:$/.test(u.protocol)) return enviar(res, 400, '{"erro":"só http/https"}');
  const mod = u.protocol === 'https:' ? https : http;
  const pedido = mod.get(u, { headers: { 'User-Agent': 'Mozilla/5.0 ClicTV/1.0', Accept: '*/*' }, timeout: 30000 }, (r) => {
    if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location && saltos < 5) {
      r.resume();
      return buscarRemoto(new URL(r.headers.location, u).toString(), res, saltos + 1);
    }
    res.writeHead(r.statusCode, {
      'Content-Type': r.headers['content-type'] || 'text/plain; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store'
    });
    r.pipe(res);
  });
  pedido.on('timeout', () => pedido.destroy(new Error('tempo esgotado')));
  pedido.on('error', (e) => { if (!res.headersSent) enviar(res, 502, JSON.stringify({ erro: e.message })); else res.end(); });
}

http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);

  // Proxy: /proxy?url=https://... (usado pelo app quando o navegador bloqueia o link)
  if (url === '/proxy' && req.method === 'GET') {
    const alvo = new URL(req.url, 'http://localhost').searchParams.get('url');
    return buscarRemoto(alvo || '', res);
  }

  // API: ler conteúdo
  if (url === '/api/conteudo' && req.method === 'GET') {
    return fs.readFile(ARQ_DADOS, (e, d) => e ? enviar(res, 500, '{"erro":"sem arquivo"}') : enviar(res, 200, d));
  }
  // API: salvar conteúdo (usado pelo admin.html)
  if (url === '/api/conteudo' && req.method === 'POST') {
    let corpo = '';
    req.on('data', (c) => { corpo += c; if (corpo.length > 20e6) req.destroy(); });
    req.on('end', () => {
      try {
        const json = JSON.parse(corpo);
        if (!Array.isArray(json.aoVivo) || !Array.isArray(json.filmes) || !Array.isArray(json.series)) throw new Error('formato inválido');
        fs.copyFileSync(ARQ_DADOS, ARQ_DADOS + '.bak'); // backup automático
        fs.writeFileSync(ARQ_DADOS, JSON.stringify(json, null, 2));
        enviar(res, 200, '{"ok":true}');
      } catch (e) { enviar(res, 400, JSON.stringify({ erro: e.message })); }
    });
    return;
  }

  // Arquivos estáticos
  let arq = path.normalize(path.join(RAIZ, url === '/' ? 'index.html' : url));
  if (!arq.startsWith(RAIZ) || arq.endsWith('servidor.js')) return enviar(res, 403, 'proibido', 'text/plain');
  fs.readFile(arq, (e, d) => {
    if (e) return enviar(res, 404, 'não encontrado', 'text/plain');
    enviar(res, 200, d, TIPOS[path.extname(arq)] || 'application/octet-stream');
  });
}).listen(PORTA, '0.0.0.0', () => {
  console.log(`ClicTV rodando em http://localhost:${PORTA}`);
  console.log(`Painel de links:  http://localhost:${PORTA}/admin.html`);
  console.log('Listas e APIs bloqueadas no navegador são buscadas por este servidor (/proxy).');
});
