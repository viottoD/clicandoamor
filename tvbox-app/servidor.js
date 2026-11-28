/* Back-end simples do ClicTV (sem dependências — só precisa do Node.js instalado).
   Uso:  node servidor.js     ->  abra http://localhost:8080  (app)
                                   http://localhost:8080/admin.html (painel para colar links)
   Também serve o app para a TV box na mesma rede: http://IP-DO-PC:8080            */
const http = require('http');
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

http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);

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
});
