# ClicTV — app de TV para TV box (Android)

Player de IPTV próprio, com visual no estilo do Myflix: menu no topo, destaque grande, fileiras de capas,
canais com categorias na lateral, filmes, séries
(temporadas/episódios), favoritos, "continuar assistindo", busca e navegação 100% pelo
controle remoto. **Não vem com canais nem filmes** — você coloca os seus links.

## Onde colocar os links (o jeito fácil)

No app, vá em **Ajustes → Minhas fontes**. Há três campos:

| Campo | O que colar |
|---|---|
| **TV ao vivo** | link da sua lista de canais |
| **Filmes** | link da sua lista de filmes |
| **Séries** | link da sua lista de séries |

Cole o link e clique em **Salvar e carregar**. Embaixo de cada campo aparece quantos itens
foram lidos ou, se der erro, o motivo. Deixe em branco o que não for usar.

Cada campo aceita:
- lista **.m3u / .m3u8** (formato IPTV padrão; categorias vêm do `group-title`, logos do `tvg-logo`);
- **JSON / API** com uma lista de itens. O app reconhece campos como `name`/`title`/`nome`,
  `url`/`link`/`stream`, `logo`/`poster`/`capa`, `category`/`genre`, `description`/`overview`,
  `year`, e para séries `series`, `season`, `episode`. Em séries também entende nomes com `S01E02`.

Para deixar links fixos de fábrica (todos os aparelhos e o APK), preencha `FONTES_PADRAO`
em `js/app.js`. Exemplo gratuito de canais públicos: `https://iptv-org.github.io/iptv/countries/br.m3u`.

**Outros jeitos (opcionais):**
- botão **+** no topo: um canal, filme ou episódio por vez (fica salvo no aparelho);
- arquivo `dados/conteudo.json`: cadastro à mão, no formato dos exemplos;
- painel `admin.html` (com `node servidor.js` rodando no computador).

Se um link funcionar no VLC mas não no navegador, o servidor está bloqueando navegadores
(CORS) ou o link é `http://` num site `https://`. No APK esses bloqueios não existem.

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
| `js/fontes.js` | Lê os links de Ajustes (M3U ou JSON) e separa em TV, Filmes e Séries |
| `js/tmdb.js` | Capas e sinopses automáticas pelo TMDB |
| `servidor.js` | Back-end: serve o app e salva o painel admin |
| `admin.html` | Painel para colar os links |

## APK
Só depois da sua aprovação. Plano: empacotar com Capacitor (Android), com
`mediaPlaybackRequiresUserGesture=false`, ícone/banner para Android TV e botão Voltar físico
(já tratado no código).

> Use apenas links de conteúdo que você tem direito de assistir.
