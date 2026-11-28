# ClicTV — app de TV para TV box (Android)

Player de IPTV próprio, com visual no estilo do Myflix: menu no topo, destaque grande, fileiras de capas,
canais com categorias na lateral, filmes, séries
(temporadas/episódios), favoritos, "continuar assistindo", busca e navegação 100% pelo
controle remoto. **Não vem com canais nem filmes** — você coloca os seus links.

## Onde colocar os links

**Opção 0 — direto no app:** botão **+** no topo (ou Ajustes → Meus links). Escolha Canal, Filme
ou Episódio de série, cole o link e pronto. Fica salvo no aparelho.

**Opção 1 — editar o arquivo:** `dados/conteudo.json`
Troque cada `COLE_AQUI_...` pelo link (`.m3u8`, `.mp4`...). Itens marcados `[Exemplo]`
usam vídeos de teste públicos e podem ser apagados.

**Opção 2 — painel no computador (mais fácil):**
```
cd tvbox-app
node servidor.js
```
Abra http://localhost:8080/admin.html, cole os links, clique em **Salvar**.
O app fica em http://localhost:8080 (setas do teclado = controle, Enter = OK, Esc = Voltar).

**Opção 3 — lista online, sem gerar outro APK:** no app, vá em **Ajustes** e cole o link
de uma lista `.m3u` ou de um `.json` no mesmo formato. Ela é somada ao conteúdo local.

O app vem sem lista padrão. Em **Ajustes** você cola o link que quiser ou clica em
**Remover lista**. A escolha fica salva no aparelho. Para deixar uma lista fixa de fábrica
(vale para todos os aparelhos e para o APK), coloque o link em `LISTA_PADRAO` em `js/app.js`.
Exemplo gratuito de canais públicos: `https://iptv-org.github.io/iptv/countries/br.m3u`.

## Capas e sinopses automáticas (TMDB)
Em **Ajustes → Capas e sinopses (TMDB)** cole sua chave gratuita do TMDB (themoviedb.org →
Configurações → API). O app passa a preencher capa, fundo, sinopse, ano, gênero e nota dos
filmes e séries pelo nome. Campos que você já preencheu não são trocados, então deixe
`capa` e `descricao` vazios no `conteudo.json` para o TMDB completar. O TMDB não fornece vídeos.

## Estrutura

| Arquivo | O que é |
|---|---|
| `index.html`, `css/app.css` | Telas e visual |
| `js/app.js` | Telas, favoritos, histórico, carregamento dos dados |
| `js/navegacao.js` | Navegação pelo controle remoto |
| `js/player.js` | Player (HLS via `vendor/hls.min.js`, MP4 nativo) |
| `js/m3u.js` | Leitor de listas M3U |
| `js/tmdb.js` | Capas e sinopses automáticas pelo TMDB |
| `servidor.js` | Back-end: serve o app e salva o painel admin |
| `admin.html` | Painel para colar os links |

## APK
Só depois da sua aprovação. Plano: empacotar com Capacitor (Android), com
`mediaPlaybackRequiresUserGesture=false`, ícone/banner para Android TV e botão Voltar físico
(já tratado no código).

> Use apenas links de conteúdo que você tem direito de assistir.
