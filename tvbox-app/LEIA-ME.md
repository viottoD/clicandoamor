# ClicTV — app de TV para TV box (Android)

Player de IPTV próprio, com visual no estilo do Myflix: menu no topo, destaque grande, fileiras de capas,
canais com categorias na lateral, filmes, séries
(temporadas/episódios), favoritos, "continuar assistindo", busca e navegação 100% pelo
controle remoto. A TV ao vivo já abre a API de embeds `https://reidosembeds.lat/api/channels` (dá para trocar em Ajustes). Filmes e séries continuam vazios até você colocar os seus links.

## Onde colocar os links (o jeito fácil)

No app, vá em **Ajustes → Minhas fontes**. Há quatro campos:

| Campo | O que colar |
|---|---|
| **TV ao vivo** | link da sua lista de canais |
| **Filmes** | link da sua lista de filmes |
| **Séries** | link da sua lista de séries |
| **Site** | endereço de uma página de site que tenha vídeos |

Cole o link e clique em **Salvar e carregar**. Embaixo de cada campo aparece quantos itens
foram lidos ou, se der erro, o motivo. Deixe em branco o que não for usar.

Cada campo aceita:
- lista **.m3u / .m3u8** (formato IPTV padrão; categorias vêm do `group-title`, logos do `tvg-logo`);
- **JSON / API** com uma lista de itens. O link não precisa terminar em `.json`: o app olha o que
  o servidor respondeu (aceita também JSONP `callback({...})`, um JSON por linha e links relativos
  como `/stream/1.m3u8`, que são completados com o endereço da API). O app reconhece campos como `name`/`title`/`nome`,
  `url`/`link`/`stream`, `embed_url`/`player` (página de player, tocada dentro do app), `logo`/`logo_url`/`poster`/`capa`, `preview_url`, `category`/`genre`, `description`/`overview`,
  `year`, e para séries `series`, `season`, `episode`. Um JSON `{ "success": true, "data": [ ... ] }` como o de `https://reidosembeds.lat/api/channels` entra direto. Em séries também entende nomes com `S01E02`. Canais com `is_active: false` e categorias adulto são ignorados;
- **texto simples (.txt)** com um canal por linha (`Nome, https://link` ou `Nome | https://link`),
  ou o nome numa linha e o link na linha de baixo. Linhas como `[Esportes]`, `== Esportes ==`
  ou `Esportes:` viram categoria; um link de imagem (.png, .jpg) na mesma linha vira o logo;
- **página de site** (HTML): o app abre a página e pega os links diretos de vídeo (`.m3u8`, `.mp4`,
  `.webm`...) e de listas `.m3u` que estiverem nela.

No campo **Site**, transmissões (`.m3u8` e listas) vão para **Canais** e arquivos de vídeo (`.mp4`...)
vão para **Filmes**. O nome vem do texto do link e a categoria do título da página. Players embutidos
(iframe) e vídeos que o site só carrega por script não são lidos.

### Links padrão de fábrica

O app já vem com links prontos (em `js/app.js`, `FONTES_PADRAO`):

| Campo | Link(s) |
|---|---|
| TV ao vivo | `https://reidosembeds.lat/api/channels` e `https://embedtv.my/api/channels` |
| Filmes | `https://vidsrc.mov/embed/movie/{id}` |
| Séries | `https://vidsrc.mov/embed/tv/{id}/{season}/{ep}` |
| Guia (EPG) | `https://embedtv.my/api/epg_all` (JSON) |

- **Vários links no mesmo campo** (separados por espaço): o app lê todos. O primeiro que responder
  manda; o mesmo canal nas outras fontes vira **link reserva**, e canais que só existem nas outras entram na lista.
  Se o canal não tocar (vídeo com erro, ou o player embed sem começar em 20s), o player troca sozinho para o próximo link.
- **Link com `{id}`** em Filmes/Séries: o catálogo (em alta, populares, mais bem avaliados) vem do TMDB
  e cada item toca pelo link-modelo (`{id}` = número do TMDB, `{season}` = temporada, `{ep}` = episódio).
  As temporadas de cada série são buscadas quando ela é aberta (`js/catalogo.js`).
- O guia aceita XMLTV ou JSON de API; os programas são ligados aos canais pelo `id` do canal.
- A chave do TMDB já vem no app; em Ajustes dá para colocar outra.

### Arquivo guardado no aparelho

Em **Ajustes → Arquivo do aparelho (.txt)**, escolha a seção (TV ao vivo, Filmes ou Séries),
clique em **Abrir arquivo** e escolha um `.txt`, `.m3u` ou `.json` da TV box ou do celular
(pendrive, Downloads etc.). O conteúdo fica guardado no app; para trocar, abra o arquivo de novo.
Exemplo de `.txt`:

```
[Notícias]
Canal Notícias, https://exemplo.com/noticias.m3u8

[Esportes]
Esporte Um
https://exemplo.com/esporte1.m3u8
```

Para deixar links fixos de fábrica (todos os aparelhos e o APK), preencha `FONTES_PADRAO`
em `js/app.js`. Exemplo gratuito de canais públicos: `https://iptv-org.github.io/iptv/countries/br.m3u`.

**Guia de programação (EPG):** se a sua lista `.m3u` traz o guia no cabeçalho
(`#EXTM3U url-tvg="..."`), ele é usado sozinho. Ou cole o link de um guia **XMLTV**
(`.xml` ou `.xml.gz`) no campo **Guia de programação (EPG)**. Os canais são ligados ao guia
pelo `tvg-id` da lista ou, se não houver, pelo nome. O app mostra "Agora: ..." nos cartões
de canal e "Agora / A seguir" com barra de progresso no player. O guia fica guardado no
aparelho por 6 horas.

**Outros jeitos (opcionais):**
- botão **+** no topo: um canal, filme ou episódio por vez (fica salvo no aparelho);
- arquivo `dados/conteudo.json`: cadastro à mão, no formato dos exemplos;
- painel `admin.html` (com `node servidor.js` rodando no computador).

Se um link funcionar no VLC mas não no navegador, o servidor está bloqueando navegadores
(CORS) ou o link é `http://` num site `https://`. No APK esses bloqueios não existem.
Para testar no PC, rode `node servidor.js` e abra `http://localhost:8080`: quando o navegador
bloquear uma lista ou API, o próprio servidor busca o link (`/proxy`). No GitHub Pages isso
não existe, porque lá não há servidor.

## YouTube

Links do YouTube funcionam em qualquer lugar onde se cola um link (botão **+**, Minhas fontes,
`.txt`, `.m3u`, `conteudo.json`): vídeo (`watch?v=`, `youtu.be/`), transmissão ao vivo (`/live/...`),
shorts, lista (`playlist?list=`) e o ao vivo atual de um canal (`youtube.com/channel/UC.../live`).

- **No site/navegador:** toca dentro do ClicTV, com os controles do próprio YouTube. No controle remoto:
  OK pausa, ◀ ▶ voltam/avançam 10s, ▲ ▼ trocam de canal.
- **No APK:** abre no navegador interno do player, sem sair do ClicTV (o YouTube costuma bloquear
  vídeos embutidos em apps instalados por fora da loja, e assim isso não acontece).

**Para mudar as opções** (autoplay, legendas, idioma, mudo, repetir, abrir no app ou dentro do ClicTV),
abra `js/youtube.js`: o bloco **CONFIGURAÇÃO DO YOUTUBE** fica logo no começo do arquivo, com cada opção
explicada.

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
| `js/epg.js` | Guia de programação (XMLTV ou JSON) |
| `js/catalogo.js` | Catálogo de filmes e séries pelo TMDB, tocando pelo link-modelo com `{id}` |
| `js/anuncios.js` | Roda dentro da página do player embed (APK): anúncio, pop-ups e play automático |
| `js/fontes.js` | Lê os links de Ajustes (M3U ou JSON) e separa em TV, Filmes e Séries |
| `js/tmdb.js` | Capas e sinopses automáticas pelo TMDB |
| `servidor.js` | Back-end: serve o app e salva o painel admin |
| `admin.html` | Painel para colar os links |
| `PROMPT-COMPLETO.md` | Tudo para recriar o app do zero: pedidos, prompt mestre e detalhes técnicos |

## APK (TV box)

O GitHub gera o APK sozinho (GitHub Actions) sempre que algo muda na pasta `tvbox-app`.

- **Versão mais nova:** https://github.com/viottoD/clicandoamor/releases/latest/download/ClicTV.apk
- **Todas as versões:** aba **Releases** do repositório.
- **Andamento da compilação:** aba **Actions** do repositório (leva uns 3 a 5 minutos).

**Instalar na TV box:** instale o app **Downloader** (Play Store da TV), abra, digite o link da
versão mais nova e confirme a instalação. Na primeira vez o Android pede para permitir
"instalar apps desconhecidos" para o Downloader.

Dentro do APK as listas e vídeos são lidos direto pelo Android, sem o bloqueio (CORS) do
navegador, e links `http://` funcionam.

**Atualização automática:** ao abrir, o app procura uma versão nova nos Releases do GitHub. Se
tiver, aparece a janela **Atualização do ClicTV** → **Atualizar agora**: ele baixa o APK e abre a
tela **Instalar** do Android, que instala por cima mantendo links, favoritos e ajustes. Também dá
para procurar na mão em **Ajustes → Atualização do app**. Na primeira vez o Android pede para
liberar **Instalar apps desconhecidos** para o ClicTV. Configuração em `js/atualizacao.js`
(bloco **CONFIGURAÇÃO DA ATUALIZAÇÃO**).

**Chave de assinatura fixa:** o Android só instala por cima se todo APK tiver a mesma chave. O build
cria uma chave no primeiro APK e a guarda no cache do GitHub. Se ficar 7 dias sem nenhum build, o
cache some, uma chave nova é criada e será preciso desinstalar uma vez. Para uma chave permanente,
cadastre nos segredos do GitHub (Settings → Secrets and variables → Actions) `CLICTV_KEYSTORE_BASE64`
(o arquivo `.keystore` em base64) e `CLICTV_KEYSTORE_PASSWORD`. A chave nunca fica no repositório.

**Celular e tablet:** o mesmo APK funciona no celular. Lá o app gira livremente (em pé ou
deitado), deita sozinho ao abrir um vídeo e mostra controles de toque no player, com o botão
**Espelhar na TV** (abre o "Transmitir / Espelhar tela" do Android) e **Outro app** (abre o
vídeo no VLC, Web Video Caster etc., que podem transmitir para a TV ou Chromecast).
Na TV box o app fica sempre deitado e é usado com o controle remoto.

Projeto Android: `tvbox-app/android` (WebView simples, sem bibliotecas extras).

> Use apenas links de conteúdo que você tem direito de assistir.
