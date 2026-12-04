# ClicTV — prompt completo para recriar o app

Este arquivo guarda **tudo o que é preciso para recriar o ClicTV do zero**: os pedidos feitos ao
Claude, um prompt único pronto para colar numa sessão nova e os detalhes técnicos (formatos das
APIs, ponte com o Android, decisões tomadas e por quê).

O código atual já está nesta pasta (`tvbox-app/`). Use este arquivo se precisar refazer o app,
levar para outro repositório ou explicar a outra pessoa como ele funciona.

---

## 1. Como usar

1. Abra uma sessão nova do Claude Code com um repositório vazio (ou este).
2. Cole o **prompt mestre** da seção 3.
3. Se o ambiente da sessão bloquear a internet, libere estes sites (eles foram necessários para ler
   as APIs e testar): `reidosembeds.lat`, `embedtv.my`, `api.themoviedb.org`, `vidsrc.mov`.
   Para ver as capas no teste, libere também `image.tmdb.org`.
4. Peça um pedaço por vez, se preferir: a seção 3 está dividida por partes.

---

## 2. Pedidos originais (na ordem em que foram feitos)

Primeira parte do app (sessões anteriores, resumida pelo histórico do repositório):

- Player de IPTV próprio com visual no estilo Myflix: menu no topo, destaque grande, fileiras de capas.
- Ajustes com um campo para TV, Filmes e Séries que lê M3U ou JSON; botão **+** para colar links.
- Chave do TMDB em Ajustes para preencher capas e sinopses.
- APK para TV box gerado pelo GitHub Actions; depois com chave de assinatura fixa e atualização sozinho.
- Celular: layout em pé, rotação livre, controles de toque e "Espelhar na TV".
- Servidor local (`node servidor.js`) que busca listas e APIs bloqueadas no navegador.
- Ler JSON de API em qualquer formato, API colada com "GET" na frente, listas `.txt`, páginas HTML
  (campo Site), guia XMLTV, APIs sem `.json` no link, links do YouTube, APIs de embed (`embed_url`, `logo_url`).

Pedidos desta conversa (texto do usuário, na ordem):

1. "Claude tire as travas relacionadas a player"
2. "Coloque a opção de abrir o player pelo navegador padrão do celular. Deixe ele escolher automaticamente por onde abrir."
3. "Retire qualquer trava de adsense também"
4. "O player ativou pelo navegador. Incorpore ele no player principal, não quero sair do app."
5. "Ainda está saindo do app. Tente abrir o navegador dentro do player."
6. "Consegue deixar a tela preta enquanto estiver passando o ADS? E sem som. Disponibilizar somente o botão de pular quando ficar ativo."
7. "Ficou ótimo. Antes aparece um popup, consegue cuidar dele? E durante a tela preta, coloque uma arte dizendo que está carregando a tela. E pule sozinho o anúncio quando puder."
8. "Dê o play no vídeo automaticamente e antes já deixe com a tela preta. Corrija a mensagem de carregando que está quebrada." (print: textos cortados como "Cli", "Carr", "Prepa")
9. "Adicione 3 links padrão que intercalam entre si, se um cair, entra o outro automaticamente:
   `https://reidosembeds.lat/api/channels`, `https://embedtv.my/api/channels`.
   Faça a mesma coisa para os filmes e séries. `https://embedtv.my/api/epg_all` — adicione o EPG também.
   API filme `https://vidsrc.mov/embed/movie/{id}` · API série `https://vidsrc.mov/embed/tv/{id}/{season}/{ep}` ·
   API TMDB `<sua chave do TMDB>`"
10. "Filmes e séries estão aparecendo muito popup durante os filmes"

---

## 3. Prompt mestre (cole numa sessão nova)

```text
Crie o ClicTV: um app de TV (IPTV + filmes + séries) que roda como site estático (GitHub Pages)
e como APK Android para TV box e celular. Tudo em português do Brasil, textos simples para leigos.
Pasta do app: tvbox-app/. Sem framework: HTML + CSS + JavaScript puro. Player HLS com hls.js
(vendor/hls.min.js). Dados guardados no aparelho em localStorage com prefixo "clictv:".

=== PARTE 1 — TELAS E VISUAL ===
- Visual escuro estilo Myflix/Netflix: fundo #0b0b0f, destaque vermelho #e50914, logo "Clic" branco + "TV" vermelho.
- Menu no topo: Início, Canais (ao vivo), Filmes, Séries, Minha lista; à direita Buscar, + (adicionar link), Ajustes e relógio.
- Início: destaque grande (hero) com fundo, título, sinopse e botões; fileiras: Continuar assistindo,
  Canais, Filmes por gênero, Séries.
- Canais: categorias à esquerda (Todos, Minha lista e as da fonte), grade de cartões com logo, número,
  nome e "Agora: <programa>" do guia; pré-visualização do canal focado.
- Filmes: chips de gênero e grade de capas. Séries: grade de capas.
- Detalhe de filme/série: fundo, capa, selo, título, nota (★), ano, gênero, sinopse, botões
  Assistir/Continuar/Do início/+ Minha lista; séries com chips de temporada e lista de episódios
  (E1, E2… com "◐ continuar").
- Buscar: campo que procura em canais, filmes e séries.
- Favoritos (Minha lista) e "Continuar assistindo" (progresso salvo a cada 5s, retoma de onde parou).
- Navegação completa por controle remoto (setas, OK, Voltar) em js/navegacao.js: qualquer elemento
  .focusable recebe foco; o foco anda para o elemento mais próximo na direção da seta.
- Celular/tablet (detecta toque): layout em pé, ícones no menu, controles de toque no player
  (voltar, título, Espelhar na TV, Outro app, Navegador, anterior/−10/play/+10/próximo, barra de tempo).

=== PARTE 2 — FONTES (Ajustes → Minhas fontes) ===
- Campos: TV ao vivo, Filmes, Séries, Site, Guia (EPG). Cada campo aceita VÁRIOS links separados por espaço.
- Formatos aceitos: lista .m3u/.m3u8, JSON de API em qualquer formato (procura links em todos os
  níveis; campos comuns de nome/link/logo/categoria/descrição/ano/série/temporada/episódio),
  JSON embrulhado (JSONP, )]}', JSON em texto, um JSON por linha), texto .txt (nome e link por linha,
  [Categoria] vira categoria), página HTML (pega links .m3u8/.mp4 e listas .m3u da página),
  link colado com "GET " na frente, API sem .json no link (pede JSON no cabeçalho Accept).
- API com lista de categorias separada ({categories:[{id,name}], channels:[{categories:[ids]}]}):
  traduz os números para os nomes (ignora "Todos").
- Link de API sem extensão de vídeo e sem cara de transmissão (ex.: https://site/canal) = página de
  player (embed). Ignora itens com is_active:false e categorias/nome adulto.
- O "id" texto do canal vira tvgId (liga ao guia e a outras fontes).
- Também: abrir arquivo do aparelho (.txt/.m3u/.json) escolhendo a seção; botão + para adicionar
  canal/filme/episódio à mão; arquivo dados/conteudo.json com o formato próprio
  { aoVivo:[{categoria, canais:[...]}], filmes:[...], series:[{titulo, temporadas:[{numero, episodios:[...]}]}] }.

LINKS PADRÃO DE FÁBRICA (js/app.js, FONTES_PADRAO):
- TV: https://reidosembeds.lat/api/channels https://embedtv.my/api/channels
- Filmes: https://vidsrc.mov/embed/movie/{id}
- Séries: https://vidsrc.mov/embed/tv/{id}/{season}/{ep}
- EPG: https://embedtv.my/api/epg_all
- TMDB: chave padrão <SUA_CHAVE_TMDB> em js/tmdb.js (CHAVE_PADRAO); em Ajustes dá para salvar outra.
  (Gere uma chave gratuita em themoviedb.org → Configurações → API e coloque no lugar.)
- Migração: quem já tinha Ajustes salvos recebe os padrões nos campos vazios (ou com o link antigo), uma vez só.

TROCA AUTOMÁTICA ENTRE LINKS (TV):
- Lê todos os links do campo ao mesmo tempo. O primeiro (na ordem) que responder manda na lista.
- O mesmo canal nas outras fontes (mesmo id, ou mesmo nome sem acento/HD) vira "alternativas" (link reserva).
- Canais que só existem nas outras fontes entram na lista.
- Ajustes mostra "N canais carregados · links: 1 ✓, 2 ✕".
- No player: se o canal cair (erro do vídeo, ou player embed sem começar em 20s, sem contar tempo de
  anúncio), troca sozinho para o próximo link e avisa "Link fora do ar. Trocando para outro servidor (2/3)…".
  Ao trocar de canal ou reabrir, volta ao primeiro link.

CATÁLOGO DE FILMES E SÉRIES (js/catalogo.js) — quando o link tem {id}:
- Monta a lista pelo TMDB (pt-BR, region BR): filmes = trending/movie/week (2 páginas), movie/popular (3),
  movie/now_playing (1), movie/top_rated (2); séries = trending/tv/week (2), tv/popular (3), tv/on_the_air (1),
  tv/top_rated (2). Sem repetidos, sem adulto, só com pôster. Guarda no aparelho por 6 horas.
- Cada item: título, ano, gênero (nome pelo /genre), capa w342, fundo w1280, sinopse, nota.
- Link do filme = modelo com {id} preenchido (embed). Vários modelos = alternativas.
- Série: temporadas e episódios buscados ao abrir (/tv/{id}: seasons com episode_count, sem a temporada 0),
  link = modelo com {id}/{season}/{ep}; nomes dos episódios buscados ao abrir a temporada (/tv/{id}/season/{n}).
  Enquanto busca: "Carregando temporadas…".
- TMDB também completa capa/sinopse dos filmes e séries de outras fontes (busca pelo nome).

GUIA DE PROGRAMAÇÃO (js/epg.js):
- XMLTV (.xml e .xml.gz) e JSON de API. JSON do embedtv:
  [{ "id": "adultswim", "data": [{ "title", "desc", "start_date": "2026-12-03T00:06:00-03:00" }] }]
  sem horário de fim: o fim é o início do próximo programa (o último dura 1h).
- Leitor JSON genérico: acha listas de programas (title/start…) agrupadas por canal (id/channel…) ou
  objeto { canal: [programas] }; datas em ISO, "AAAA-MM-DD HH:MM:SS", segundos, ms ou formato XMLTV.
- Liga ao canal pelo tvgId/id ou pelo nome (sem acento, sem HD/FHD). Guarda 3h para trás e 36h para frente, cache 6h.
- Mostra "Agora: …" nos cartões e "Agora / A seguir" com barra de progresso no player.

=== PARTE 3 — PLAYER (js/player.js) ===
- .m3u8 via hls.js (com 1 nova tentativa de rede e recuperação de erro de mídia); se falhar, player
  nativo; .mp4 nativo. Links http:// em site https:// são tentados como https://. Aviso se nada tocar em 20s.
- Mensagens claras por motivo (http bloqueado, servidor fora, demorou, formato).
- Controle remoto: OK pausa, ◀ ▶ ±10s, ▲ ▼ ou Canal +/− trocam de canal, Voltar sai.
- Links do YouTube (watch, youtu.be, live, shorts, playlist, channel/UC…/live) tocam no player
  embutido do YouTube controlado por mensagens (configuração em js/youtube.js).
- Página de embed (iframe) para links de player. SEM TRAVAS: faixas de título, mensagens e spinner com
  pointer-events:none por cima do embed; OK/setas/espaço vão para o embed (o iframe recebe o foco);
  só Canal +/− trocam de canal; botão Voltar sempre visível no modo embed/YouTube.
- Botão "Navegador": no APK abre o link no navegador DENTRO do app; no site abre em aba nova.
- Botão "Outro app": abre o vídeo em VLC/MX Player etc. (tela de escolha do Android).
- Botão "Espelhar na TV": abre a tela de Transmitir do Android (ou a do navegador).
- No APK, se um vídeo direto falhar e não houver link reserva, tenta sozinho pelo navegador interno.
- No APK, links do YouTube também abrem no navegador interno (não pulam para o app do YouTube).

=== PARTE 4 — APK ANDROID (tvbox-app/android, Java, sem Kotlin) ===
- MainActivity com WebView em tela cheia carregando file:///android_asset/www/index.html
  (o Gradle copia index.html, css, js, vendor e dados para os assets a cada build).
- Configurações: JavaScript, DOM storage, mídia sem gesto, acesso universal a partir de file:// (sem CORS),
  conteúdo misto permitido (links http), user agent + " ClicTV/1.0", tela sempre ligada, barras escondidas.
- TV box (leanback ou sem tela de toque): sempre deitado. Celular: gira livremente e deita sozinho no vídeo.
- Pop-ups da página principal descartados; anúncio não consegue trocar a página do app (bloqueia
  navegação do quadro principal para fora de file://).
- Ponte JavaScript "AndroidApp": sair, ehTv, paisagem(bool), espelhar, versao, atualizar(url),
  progressoAtualizacao, abrirYoutube(url), abrirNavegador(url), abrirExterno(url),
  abrirEmbed(url), fecharEmbed().
- Botão Voltar: sai da tela cheia do vídeo → fecha o navegador interno → fecha o player → volta uma tela.

NAVEGADOR INTERNO DO PLAYER (embed):
- Segunda WebView por cima da principal (FrameLayout), abrindo a página do player como no Chrome:
  cookies e cookies de terceiros liberados, user agent sem "; wv", JavaScript abrindo janelas
  (descartadas), wide viewport, conteúdo misto, tela cheia do vídeo (onShowCustomView).
- Bloqueia links intent:// e market:// e, depois que a página carregou, troca de página para outro site.
- Caixas alert/confirm/beforeunload do site fecham sozinhas (prompt é cancelado).
- Bloqueia (resposta vazia) scripts de redes de pop-up: lista de redes conhecidas (propellerads, monetag,
  popads, popcash, adsterra, exoclick, juicyads, hilltopads, clickadu, galaksion, doubleclick,
  googlesyndication, taboola, outbrain, mgid etc., e as do vidsrc: createlouisville.org, tagivi.com)
  e qualquer endereço no formato /<1 a 3 dígitos>/<32 hexadecimais>.
- Injeta js/anuncios.js em TODAS as partes da página, inclusive iframes
  (androidx.webkit: WebViewCompat.addDocumentStartJavaScript com "*"; em WebView antigo, só na página principal).
- Ponte "ClicTVAds": anuncio(id, ativo, pularPronto), conteudo(id), pedidoPular().
- Som: enquanto qualquer parte da página disser que há anúncio, corta o som de mídia do aparelho
  (AudioManager) e devolve ao acabar, ao sair do app ou ao fechar. Parte que some sem avisar é
  esquecida depois de 3s sem sinal.
- Tela "Carregando a tela" (nativa, por cima de tudo, elevação alta, toque não passa):
  logo "Clic"+"TV" vermelho, círculo vermelho girando (progressBarStyleLarge),
  "Carregando a tela…" e "Preparando o canal, só um instante" (cinza). Textos com largura total,
  uma linha, terminando em "…" se faltar espaço, acentos escritos como \uXXXX no Java.
  Aparece assim que o canal abre e fica até a página avisar que o vídeo começou, durante qualquer
  anúncio e 1,2s depois dele. Se em 20s (sem contar anúncio) o vídeo não começar: pede ao player o
  link reserva; sem reserva, some para o usuário mexer.
  Botão vermelho "Pular anúncio" só aparece se o botão de pular do site estiver ativo há 2,5s
  (o pulo automático falhou); apertar aumenta pedidoPular e a página clica no botão.

SCRIPT DE ANÚNCIOS (js/anuncios.js, roda dentro da página do player):
- Detecta anúncio por: classes dos players (.jw-flag-ads, .vjs-ad-playing, .ad-showing, .ad-interrupting,
  .videoAdUi, .fluid_ad_playing, .plyr--ad-playing, .fp-is-ad, .ima-ad-playing), botões de pular
  (seletores conhecidos e texto "Pular/Skip"), frases de anúncio de vídeo ("Pular anúncio", "Skip ad",
  "Pular em 5", "Anúncio 1 de 2", "Seu vídeo começará em"…) e vídeo tocando em iframe de domínio de anúncio.
  Não confunde "Pular para o conteúdo", "Pular abertura" nem o selo "Publicidade" de banner.
- Durante o anúncio: esconde tudo menos o botão de pular ATIVO (contagem "Pular em 5" fica escondida),
  fundo preto, vídeo invisível, som mudo; acelera (16x, mudo) só vídeo com duração conhecida até 180s
  (nunca ao vivo); aperta o botão de pular sozinho assim que libera (mousedown/up/click completos,
  repete a cada 1,5s); OK do controle também aperta.
- Fecha pop-ups da página: elementos fixos/absolutos com z-index ≥ 10 cobrindo ≥ 20% da tela e que não
  contêm o player (clica no X/Fechar/Continuar se houver e esconde); e banners fixos com z-index
  ≥ 99999 fora do player, de qualquer tamanho. Só depois que o player existe na página.
- Play automático nos primeiros 40s: dá play no vídeo parado (se o aparelho exigir, toca mudo) ou aperta
  o botão grande de play do player (JW, Video.js, Plyr, Flowplayer, Clappr, YouTube, Fluid, MediaElement,
  DPlayer e genéricos). Depois que tocou uma vez, não insiste mais (respeita pausa).
- Avisa o app "conteudo" quando o vídeo (não o anúncio) começa a tocar.

=== PARTE 5 — PUBLICAÇÃO E ATUALIZAÇÃO ===
- GitHub Actions (.github/workflows/clictv-apk.yml): a cada mudança em tvbox-app/, Java 17 + Gradle 8.9,
  gradle assembleRelease -PversionCode=<número da execução>, publica em Releases como clictv-v<N>
  com o arquivo ClicTV.apk. AGP 8.5.2, compileSdk/targetSdk 34, minSdk 21, Java 8,
  dependência androidx.webkit:webkit:1.8.0, android.useAndroidX=true.
- Chave de assinatura FIXA (para instalar por cima): segredos CLICTV_KEYSTORE_BASE64 e
  CLICTV_KEYSTORE_PASSWORD; sem eles, chave criada no primeiro build e guardada no cache do GitHub.
  A chave nunca fica no repositório.
- js/atualizacao.js: no APK, ao abrir, olha os Releases (viottoD/clicandoamor, prefixo clictv-v,
  arquivo ClicTV.apk); se houver versão maior que a instalada, baixa pelo DownloadManager e abre a
  tela Instalar (pede "Instalar apps desconhecidos" se faltar). Botão "Procurar atualização" em Ajustes.
- Site: GitHub Pages da mesma branch. No navegador, APIs sem CORS não abrem; "node servidor.js"
  serve o app em http://localhost:8080 com /proxy?url= para essas APIs e admin.html para colar links.
```

---

## 4. Detalhes técnicos que valem ouro

### Formatos reais das APIs (lidos em 03/12/2026)

**reidosembeds.lat/api/channels** — 327 canais:
```json
{ "success": true, "data": [
  { "id": "ae", "name": "A&E", "logo_url": "https://…/ae.png", "preview_url": "https://…/preview.jpg",
    "embed_url": "https://v1.rdembed.online/ae", "category": "Variedades", "is_active": true,
    "now_playing_title": "…", "now_playing_progress": 0 } ] }
```

**embedtv.my/api/channels** — 147 canais:
```json
{ "categories": [ { "id": 0, "name": "Todos" }, { "id": 4, "name": "Filmes e Séries" } ],
  "channels": [ { "id": "ae", "name": "AE", "image": "https://…/ae.png", "preview": "https://…/ae.prev.png",
                  "categories": [0, 4], "url": "https://<código>.ebtv.lat/ae" } ] }
```
O `url` é uma página de player, mesmo sem "embed" no endereço. Os `id` das duas APIs coincidem em 90 canais.

**embedtv.my/api/epg_all** — 108 canais:
```json
[ { "id": "adultswim", "data": [
    { "title": "Batman: A Série Animada", "desc": "…", "start_date": "2026-12-03T00:06:00-03:00" } ] } ]
```
Bate pelo `id` com 77 canais da primeira API e 95 da segunda.

**vidsrc.mov/embed/movie/{id}** — página "casca" com um iframe para `vidsrc.sh/embed/movie/{id}/` e dois
scripts de pop-up (`createlouisville.org/14/<32 hex>` e `tagivi.com/1/<32 hex>`): é por isso que o
bloqueio por formato `/<n>/<32 hex>` existe.

**TMDB**: `https://api.themoviedb.org/3/...?api_key=<chave>&language=pt-BR`; imagens em
`https://image.tmdb.org/t/p/w342` (capa) e `w1280` (fundo).

### Problemas encontrados e como foram resolvidos

| Problema | Causa | Solução |
|---|---|---|
| Não dava para clicar nos controles do embed | Faixa de informações (mesmo invisível) e spinner por cima do iframe | `pointer-events: none` nessas camadas no modo embed/YouTube |
| Controle remoto não mexia no embed | O app "engolia" todas as teclas | Interceptador devolve `'passar'`; o iframe recebe o foco |
| Embed só tocava no navegador do celular | iframe dentro de file:// (sem referrer/cookies, marca "wv") | Navegador interno: segunda WebView abrindo a página direto |
| Ainda saía do app | Botão Navegador e YouTube abriam apps externos | Ambos usam o navegador interno |
| Mensagem "Carregando" cortada ("Cli", "Carr") | Textos medidos com a largura do círculo | Textos com largura total, uma linha, "…" no fim |
| Pop-ups nos filmes | Scripts de rede de pop-up na página do vidsrc | Bloqueio de rede no navegador interno + banners fixos escondidos |
| Link 2 de canais falha no navegador do PC | A API não manda cabeçalho CORS | Normal: no APK não há CORS; no PC use `node servidor.js` |

### Testes feitos (Playwright, Chromium)

- Página de anúncio simulada: contagem → tela preta, botão Pular aparece só ativo, pulo sozinho em ~3,5s.
- Pop-up por cima do player fechado; página normal (com "Pular para o conteúdo" e "Publicidade") intacta.
- Play automático em < 1s, inclusive quando o vídeo só aparece após clicar no botão de play do site; pausa respeitada.
- APIs reais: 315 canais (link 1), 357 com os dois links juntos, 115 filmes, 136 séries, 64–66 canais com guia.
- Troca de link: vídeo quebrado → reserva 2 → reserva 3 (embed), com os avisos na tela.
- O APK só foi compilado (GitHub Actions); a parte nativa não foi testada em aparelho por aqui.

### Versões publicadas nesta conversa

| Versão | O que trouxe |
|---|---|
| v22 | Sem travas no player embed |
| v23 | Botão Navegador (abria o navegador do celular) |
| v24 | Pop-ups descartados, anúncio não troca a tela do app |
| v25 | Embed no navegador interno |
| v26 | Botão Navegador e YouTube no navegador interno; tentativa automática |
| v27 | Anúncio: tela preta, sem som, só o botão Pular ativo |
| v28 | Pula sozinho, fecha pop-ups, arte "Carregando a tela" |
| v29 | Carregando desde o início, play automático, texto sem cortes |
| v30 | Links padrão com reserva, catálogo TMDB + vidsrc, EPG em JSON |
| v31 | Bloqueio de scripts de pop-up e banners flutuantes |
