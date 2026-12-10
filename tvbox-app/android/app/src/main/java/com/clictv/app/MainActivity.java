package com.clictv.app;

import android.annotation.SuppressLint;
import android.app.DownloadManager;
import androidx.appcompat.app.AppCompatActivity;
import android.app.UiModeManager;
import android.content.BroadcastReceiver;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.database.Cursor;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Message;
import android.os.SystemClock;
import android.media.AudioManager;
import androidx.webkit.ProxyConfig;
import androidx.webkit.ProxyController;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import android.provider.Settings;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Button;
import android.view.Gravity;
import android.graphics.Color;
import android.content.res.ColorStateList;
import android.webkit.JsResult;
import android.webkit.WebResourceResponse;
import android.webkit.JsPromptResult;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.mediarouter.media.MediaRouter;
import androidx.mediarouter.media.MediaRouteSelector;

import com.google.android.gms.cast.MediaInfo;
import com.google.android.gms.cast.MediaLoadRequestData;
import com.google.android.gms.cast.MediaMetadata;
import com.google.android.gms.cast.CastMediaControlIntent;
import com.google.android.gms.cast.framework.CastContext;
import com.google.android.gms.cast.framework.CastSession;
import com.google.android.gms.cast.framework.SessionManagerListener;
import com.google.android.gms.cast.framework.media.RemoteMediaClient;

/**
 * ClicTV: abre o app (pasta www dentro do APK) em tela cheia.
 * Como o app roda a partir de arquivos locais, o Android permite ler listas e vídeos
 * de qualquer servidor, sem o bloqueio (CORS) que existe no navegador.
 *
 * Orientação: na TV box fica sempre deitado; no celular/tablet gira livremente
 * (respeitando a trava de rotação) e deita sozinho enquanto um vídeo está tocando.
 */
public class MainActivity extends AppCompatActivity {

    private WebView web;
    private FrameLayout raiz;
    private WebView embed;               // tela do player embed (navegador dentro do app)
    private String hostEmbed;
    private boolean embedCarregou;
    private View telaCheia;              // vídeo em tela cheia pedido pelo player embed
    private WebChromeClient.CustomViewCallback telaCheiaCb;
    private String scriptAnuncios;                                        // js/anuncios.js
    private final java.util.HashMap<String, Long> anuncios = new java.util.HashMap<>(); // partes da página com anúncio passando
    private boolean somCortado;
    private boolean esperandoConteudo;   // tela de carregando desde que o canal abre, até o vídeo começar
    private boolean videoNoAr;           // o canal já começou: a tela preta não pode voltar por cima
    private long abriuEm, anuncioAcabouEm;
    private final java.util.HashSet<String> pularPronto = new java.util.HashSet<>(); // partes com botão Pular ativo
    private volatile int pedidosPular;            // vezes que o usuário apertou "Pular anúncio" na tela de carregando
    private View telaCarregando;         // arte "Carregando a tela" por cima do anúncio
    private Button botaoPular;
    private Button botaoIdioma;
    private Button botaoTransmitir;
    private FrameLayout painelIdioma;
    private LinearLayout barraCanal;
    private TextView tituloCanal;
    private Button botaoCanalProx;
    private boolean canalAoVivo;
    private long prontoDesde;
    private boolean ehTv;
    private ValueCallback<Uri[]> arquivoEscolhido;
    private static final int PEDIDO_ARQUIVO = 7;
    private boolean dnsLigado;
    private String modoDns = "off";
    private boolean paginaAberta;
    private Bundle estadoSalvo;
    private long downloadAtualizacao = -1;
    private boolean castDisponivel;
    private String castUrl;
    private int tentativasEnvio;
    private String castTitulo = "Click";
    private boolean castAoVivo;
    private volatile String fluxoUrl;
    private volatile long fluxoEm;
    private volatile String faixasJson = "[]";
    private MediaRouteSelector seletorCast;
    private MediaRouter.Callback buscaRotas;
    private FrameLayout painelTvs;
    private LinearLayout listaTvs;
    private RedeTv rede;
    private PlayerChip chip;
    private String enderecoApp = "";
    private String castPagina;
    private boolean castEmbed;
    private boolean anuncioNaTela;
    private long overlayDesde;
    private final java.util.List<RedeTv.Aparelho> aparelhosLan = new java.util.ArrayList<>();
    private BroadcastReceiver fimDownload;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ehTv = detectarTv();
        setRequestedOrientation(ehTv
                ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                : ActivityInfo.SCREEN_ORIENTATION_FULL_USER);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        web = new WebView(this);
        web.setBackgroundColor(0xFF0B0B0F);
        raiz = new FrameLayout(this);
        raiz.setBackgroundColor(0xFF000000);
        raiz.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        chip = new PlayerChip(this, raiz);
        chip.setAoToque(this::acordarControles);
        setContentView(raiz);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true); // players em iframe que dependem de cookie

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);          // guarda links, favoritos e progresso no aparelho
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(true);
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true); // libera listas/vídeos de outros servidores
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW); // aceita links http://
        }
        s.setUserAgentString(s.getUserAgentString() + " ClicTV/1.0");
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setRenderPriority(WebSettings.RenderPriority.HIGH);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        }
        // Players embed com anúncio: muitos só liberam o vídeo depois de abrir um pop-up.
        // Deixa o pop-up "abrir" (é descartado em onCreateWindow), assim o player destrava.
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setSupportMultipleWindows(true);

        web.setWebViewClient(new WebViewClient() {
            // Anúncio tentando trocar a tela inteira do app (top.location): bloqueia e fica no app
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP && r.isForMainFrame() && saiDoApp(r.getUrl().toString());
            }
            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView v, String url) {
                return saiDoApp(url);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            // Pop-up de anúncio: cria uma janela invisível que é jogada fora assim que começa a carregar
            @Override
            public boolean onCreateWindow(WebView v, boolean dialogo, boolean gestoDoUsuario, Message msg) {
                return descartarPopup(msg);
            }

            // Botão "Abrir arquivo" em Ajustes: abre o seletor de arquivos do Android
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (arquivoEscolhido != null) arquivoEscolhido.onReceiveValue(null);
                arquivoEscolhido = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                try {
                    startActivityForResult(Intent.createChooser(i, "Escolha o arquivo"), PEDIDO_ARQUIVO);
                } catch (ActivityNotFoundException e) {
                    arquivoEscolhido = null;
                    return false;
                }
                return true;
            }
        });
        web.addJavascriptInterface(new Ponte(), "AndroidApp");
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        web.requestFocus();

        estadoSalvo = savedInstanceState;
        definirDns(querDns(), false);

        esconderBarras();
        iniciarCast();
        rede = new RedeTv(this);
        rede.ligar(this::aoReceberDaRede);
    }

    private final java.util.concurrent.Executor fioDns = r -> new Thread(r, "click-dns-cb").start();
    private Runnable esperaProxy;

    /** Na TV box o DNS direto começa ligado. No celular, só se a pessoa ligar em Ajustes. */
    private boolean querDns() {
        return getSharedPreferences("clictv", MODE_PRIVATE).getBoolean("dns_direto", ehTv);
    }

    /**
     * Manda o WebView resolver os nomes por 1.1.1.1 e 8.8.8.8.
     * Assim a lista e o vídeo abrem mesmo quando o roteador da box não responde.
     */
    private void definirDns(boolean ligar, boolean recarregar) {
        if (esperaProxy != null) web.removeCallbacks(esperaProxy);
        if (!ligar) {
            dnsLigado = false;
            modoDns = "off";
            ProxyDns.parar();
            if (!paginaAberta) {
                esperaProxy = this::abrirPagina;
                web.postDelayed(esperaProxy, 2000);
            }
            if (WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
                try {
                    ProxyController.getInstance().clearProxyOverride(fioDns, () -> runOnUiThread(() -> {
                        if (esperaProxy != null) web.removeCallbacks(esperaProxy);
                        if (recarregar && paginaAberta) web.reload();
                        else abrirPagina();
                    }));
                    return;
                } catch (Exception ignorado) { /* segue e abre do jeito normal */ }
            }
            if (esperaProxy != null) web.removeCallbacks(esperaProxy);
            if (recarregar && paginaAberta) web.reload();
            else abrirPagina();
            return;
        }
        int porta = ProxyDns.ligar();
        if (porta > 0 && WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
            aplicarProxy(porta, recarregar, true);
            return;
        }
        ProxyDns.parar();
        modoDns = WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE) ? "off" : "sem";
        if (recarregar && paginaAberta) web.reload();
        else abrirPagina();
    }

    private void aplicarProxy(int porta, boolean recarregar, boolean comLoopback) {
        ProxyConfig.Builder regra = new ProxyConfig.Builder()
                .addProxyRule("http://127.0.0.1:" + porta)
                .addBypassRule("localhost")
                .addBypassRule("127.0.0.1");
        if (comLoopback) regra.addBypassRule("<-loopback>");
        if (esperaProxy != null) web.removeCallbacks(esperaProxy);
        final boolean loop = comLoopback;
        esperaProxy = () -> {
            if (dnsLigado) return;
            if (loop) aplicarProxy(porta, recarregar, false);
            else abrirPagina();
        };
        web.postDelayed(esperaProxy, 3000);
        try {
            ProxyController.getInstance().setProxyOverride(regra.build(), fioDns, () -> runOnUiThread(() -> {
                if (esperaProxy != null) web.removeCallbacks(esperaProxy);
                dnsLigado = true;
                modoDns = "proxy";
                if (recarregar && paginaAberta) web.reload();
                else abrirPagina();
            }));
        } catch (Exception e) {
            if (comLoopback) aplicarProxy(porta, recarregar, false);
            else abrirPagina();
        }
    }

    private void abrirPagina() {
        if (paginaAberta || web == null) return;
        paginaAberta = true;
        if (estadoSalvo != null) web.restoreState(estadoSalvo);
        else web.loadUrl("file:///android_asset/www/index.html");
    }

    /** Janela aberta pelo site (anúncio). Não fecha na hora: o site trata isso como anúncio bloqueado. */
    private boolean descartarPopup(Message msg) {
        final WebView janela = new WebView(this);
        WebSettings s = janela.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUserAgentString(s.getUserAgentString().replace("; wv)", ")").replace(" wv)", ")").replace("Version/4.0 ", ""));
        janela.setAlpha(0f);
        raiz.addView(janela, 0, new FrameLayout.LayoutParams(1, 1));
        WebView.WebViewTransport t = (WebView.WebViewTransport) msg.obj;
        t.setWebView(janela);
        msg.sendToTarget();
        janela.postDelayed(() -> {
            try { raiz.removeView(janela); } catch (Exception ignorado) {}
            try { janela.destroy(); } catch (Exception ignorado) {}
        }, 20000);
        return true;
    }

    /* ---------- Player embed: abre a página do player como no navegador, mas dentro do app ----------
       No iframe muitos sites recusam tocar (bloqueiam incorporação, exigem cookies ou detectam o app).
       Aqui a página é aberta direto, como no Chrome, numa tela por cima do app.                      */
    @SuppressLint("SetJavaScriptEnabled")
    private void mostrarEmbed(String url) {
        if (embed == null) {
            embed = new WebView(this);
            // Fundo transparente e sem camada extra: na box, fundo opaco faz o Chrome
            // desenhar o vídeo na página (~20fps). Assim ele pode ir para o chip de vídeo.
            embed.setBackgroundColor(0xFF000000);
            if (ehTv) embed.setLayerType(View.LAYER_TYPE_NONE, null);
            WebSettings s = embed.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setDatabaseEnabled(true);
            s.setMediaPlaybackRequiresUserGesture(false);
            s.setJavaScriptCanOpenWindowsAutomatically(true);
            s.setSupportMultipleWindows(true);
            s.setUseWideViewPort(true);
            s.setLoadWithOverviewMode(true);
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
            // Chrome de verdade: sem "wv" e sem "Version/4.0", que denunciam o app.
            s.setUserAgentString(s.getUserAgentString().replace("; wv)", ")").replace(" wv)", ")").replace("Version/4.0 ", ""));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                embed.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
            }
            CookieManager.getInstance().setAcceptThirdPartyCookies(embed, true);
            // Anúncio de vídeo: tela preta, sem som e só o botão Pular (ver js/anuncios.js)
            embed.addJavascriptInterface(new PonteAnuncio(), "ClicTVAds");
            scriptAnuncios = lerAsset("www/js/anuncios.js");
            if (scriptAnuncios != null && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                // roda em todas as partes da página, inclusive iframes do anúncio
                WebViewCompat.addDocumentStartJavaScript(embed, scriptAnuncios, java.util.Collections.singleton("*"));
                scriptAnuncios = null; // já instalado; não precisa do plano B
            }
            embed.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                    Uri u = r.getUrl();
                    String esquema = u.getScheme() == null ? "" : u.getScheme();
                    if (!esquema.equals("http") && !esquema.equals("https")) return true; // intent://, market://
                    return false;
                }
                // Scripts de redes de pop-up/anúncio: nem chegam a carregar
                @Override
                public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                    guardarFluxo(r.getUrl());
                    // Não corta a rede do anúncio. Vários players só soltam o filme depois que o anúncio carrega.
                    return null;
                }
                @Override
                public void onPageFinished(WebView v, String url) {
                    if (scriptAnuncios != null) v.evaluateJavascript(scriptAnuncios, null); // WebView antigo: só a página principal
                    if (!embedCarregou && url != null && url.startsWith("http")) {
                        embedCarregou = true;
                        hostEmbed = Uri.parse(url).getHost();
                    }
                    v.evaluateJavascript(
                            "(function(){var vs=document.querySelectorAll('video');"
                                    + "for(var i=0;i<vs.length;i++){var e=vs[i];e.play&&e.play().catch(function(){});"
                                    + "e.style.position='fixed';e.style.left='0';e.style.top='0';e.style.width='100vw';e.style.height='100vh';e.style.zIndex='2147483646';e.style.background='#000';}"
                                    + "})();",
                            null);
                }
            });
            embed.setWebChromeClient(new WebChromeClient() {
                @Override
                public boolean onCreateWindow(WebView v, boolean dialogo, boolean gesto, Message msg) {
                    return descartarPopup(msg);
                }
                // Caixas de aviso do site (alert/confirm/prompt): fecha sozinho, sem mostrar
                @Override
                public boolean onJsAlert(WebView v, String url, String msg, JsResult r) { r.confirm(); return true; }
                @Override
                public boolean onJsConfirm(WebView v, String url, String msg, JsResult r) { r.confirm(); return true; }
                @Override
                public boolean onJsPrompt(WebView v, String url, String msg, String padrao, JsPromptResult r) { r.cancel(); return true; }
                @Override
                public boolean onJsBeforeUnload(WebView v, String url, String msg, JsResult r) { r.confirm(); return true; }
                @Override
                public void onShowCustomView(View v, CustomViewCallback cb) {
                    sairTelaCheia();
                    telaCheia = v;
                    telaCheiaCb = cb;
                    raiz.addView(v, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                    esconderBarras();
                }
                @Override
                public void onHideCustomView() {
                    sairTelaCheia();
                }
            });
            embed.setFocusable(true);
            embed.setFocusableInTouchMode(true);
            embed.setOnTouchListener((v, ev) -> {
                if (ev.getAction() == MotionEvent.ACTION_DOWN) acordarControles();
                return false;
            });
            raiz.addView(embed, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }
        sairTelaCheia();
        anuncios.clear();
        fluxoUrl = null;
        faixasJson = "[]";
        atualizarSom();
        embed.removeCallbacks(vigiaAnuncios);
        embed.postDelayed(vigiaAnuncios, 1000);
        esperandoConteudo = true;            // já começa com a tela de carregando
        videoNoAr = false;
        abriuEm = SystemClock.uptimeMillis();
        mostrarCarregando(true);
        embedCarregou = false;
        hostEmbed = null;
        embed.setVisibility(View.VISIBLE);
        embed.onResume();
        java.util.Map<String, String> origem = new java.util.HashMap<>();
        try {
            Uri alvo = Uri.parse(url);
            if (alvo.getHost() != null) origem.put("Referer", alvo.getScheme() + "://" + alvo.getHost() + "/");
        } catch (Exception ignorado) {}
        embed.loadUrl(url, origem);
        embed.requestFocus();
        mostrarBotaoIdioma(true);
        mostrarBotaoTransmitir(true);
        if (canalAoVivo) mostrarBarraCanal(true);
        acordarControles();
        if (telaCarregando != null && telaCarregando.getVisibility() == View.VISIBLE) telaCarregando.bringToFront();
    }

    private void esconderEmbed() {
        sairTelaCheia();
        if (embed == null) return;
        embed.stopLoading();
        embed.removeCallbacks(vigiaAnuncios);
        anuncios.clear();
        videoNoAr = false;
        atualizarSom();
        embed.loadUrl("about:blank"); // para o som/vídeo
        embed.setVisibility(View.GONE);
        if (chip != null) chip.fechar();
        canalAoVivo = false;
        raiz.removeCallbacks(esconderControles);
        mostrarBarraCanal(false);
        mostrarBotaoTransmitir(false);
        mostrarBotaoIdioma(false);
        web.requestFocus();
    }

    private void sairTelaCheia() {
        if (telaCheia == null) return;
        raiz.removeView(telaCheia);
        telaCheia = null;
        if (telaCheiaCb != null) { telaCheiaCb.onCustomViewHidden(); telaCheiaCb = null; }
    }

    /** Recebe dos scripts da página: anúncio passando (true) ou acabou (false). */
    private class PonteAnuncio {
        @JavascriptInterface
        public void anuncio(final String id, final boolean ativo, final boolean pronto) {
            runOnUiThread(() -> {
                if (id == null) return;
                if (ativo && videoNoAr) return; // o canal já está na tela: não cobre de novo
                if (ativo) anuncios.put(id, SystemClock.uptimeMillis());
                else anuncios.remove(id);
                if (ativo && pronto) pularPronto.add(id); else pularPronto.remove(id);
                atualizarSom();
            });
        }

        /** O vídeo do canal (não o anúncio) começou a tocar: tira a tela de carregando. */
        @JavascriptInterface
        public void conteudo(final String id) {
            runOnUiThread(() -> {
                videoNoAr = true;
                esperandoConteudo = false;
                anuncios.clear();
                pularPronto.clear();
                anuncioAcabouEm = 0;
                if (embed != null) embed.evaluateJavascript("window.__clictvLiberar=true;", null);
                atualizarSom();
                // O filme já está na tela. Só agora o arquivo vai para o chip, nunca o anúncio de antes.
                if (ehTv && fluxoUrl != null && SystemClock.uptimeMillis() - fluxoEm < 6000 && (chip == null || !chip.aberto())) {
                    String u = fluxoUrl.toLowerCase(java.util.Locale.ROOT);
                    if (u.contains("m3u8") || u.contains(".mpd") || u.contains(".mp4")) oferecerChip(fluxoUrl);
                }
            });
        }

        /** Endereço real do vídeo que está tocando (m3u8/mp4), para mandar só ele à TV. */
        @JavascriptInterface
        public void fluxo(String url) {
            if (url != null && url.startsWith("http") && !url.contains(".html")) {
                fluxoUrl = url;
                fluxoEm = SystemClock.uptimeMillis();
            }
        }

        /** Os scripts da página olham este número; quando muda, apertam o botão de pular. */
        @JavascriptInterface
        public int pedidoPular() { return pedidosPular; }

        /** Faixas de áudio do vídeo que está tocando. */
        @JavascriptInterface
        public void faixas(String json) {
            if (json != null && json.startsWith("[")) faixasJson = json;
        }
    }

    // Parte da página que sumiu sem avisar (iframe removido): esquece depois de 3s sem sinal
    private final Runnable vigiaAnuncios = new Runnable() {
        @Override public void run() {
            long agora = SystemClock.uptimeMillis();
            java.util.Iterator<Long> it = anuncios.values().iterator();
            while (it.hasNext()) if (agora - it.next() > 3000) it.remove();
            pularPronto.retainAll(anuncios.keySet());
            atualizarSom();
            if (embedAberto()) embed.postDelayed(this, anuncios.isEmpty() ? 2000 : 500);
        }
    };

    /** Corta o som do aparelho enquanto houver anúncio passando no player embed; devolve quando acaba. */
    private void atualizarSom() {
        boolean cortar = embedAberto() && !anuncios.isEmpty();
        long agora = SystemClock.uptimeMillis();
        if (cortar) anuncioAcabouEm = agora;
        if (cortar) abriuEm = Math.max(abriuEm, agora - 5000);
        if (cortar) anuncioNaTela = true;
        else if (anuncioNaTela) {
            anuncioNaTela = false;
            abriuEm = agora; // o tempo do anúncio não come a espera do play
            if (embed != null) embed.evaluateJavascript("window.__clictvDepoisDoAnuncio&&__clictvDepoisDoAnuncio()", null);
        } // tempo de anúncio não conta
        // sem sinal do vídeo em 20s: o app tenta o link reserva do canal; sem reserva, libera a tela para o usuário mexer
        if (esperandoConteudo && agora - abriuEm > 20000) {
            esperandoConteudo = false;
            web.evaluateJavascript("window.Player&&Player.embedSemVideo()", null);
        }
        // fica no carregando: antes do vídeo começar, durante o anúncio e um instante depois (evita piscar)
        mostrarCarregando(embedAberto() && (esperandoConteudo || cortar || agora - anuncioAcabouEm < 800));
        if (cortar == somCortado) return;
        somCortado = cortar;
        AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (am == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.adjustStreamVolume(AudioManager.STREAM_MUSIC, cortar ? AudioManager.ADJUST_MUTE : AudioManager.ADJUST_UNMUTE, 0);
            } else {
                am.setStreamMute(AudioManager.STREAM_MUSIC, cortar);
            }
        } catch (Exception e) { /* aparelho sem controle de volume */ }
    }

    /** Devolve o som (app foi para segundo plano ou fechou com anúncio passando). */
    private void restaurarSom() {
        anuncios.clear();
        pularPronto.clear();
        mostrarCarregando(false);
        if (!somCortado) return;
        somCortado = false;
        AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (am == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, 0);
            else am.setStreamMute(AudioManager.STREAM_MUSIC, false);
        } catch (Exception e) { /* sem controle de volume */ }
    }

    /** Arte por cima do anúncio: "Carregando a tela". O botão Pular só aparece se o pulo automático não deu certo. */
    private void mostrarCarregando(boolean sim) {
        if (telaCarregando == null) {
            if (!sim) return;
            telaCarregando = criarTelaCarregando();
            raiz.addView(telaCarregando, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }
        if (sim) {
            if (telaCarregando.getVisibility() != View.VISIBLE || raiz.getChildAt(raiz.getChildCount() - 1) != telaCarregando) {
                telaCarregando.bringToFront();
                telaCarregando.setVisibility(View.VISIBLE);
            }
            if (overlayDesde == 0) overlayDesde = SystemClock.uptimeMillis();
            boolean mostrarPular = SystemClock.uptimeMillis() - overlayDesde > 3000;
            if (botaoPular != null) {
                botaoPular.setVisibility(mostrarPular ? View.VISIBLE : View.GONE);
                if (mostrarPular && !botaoPular.isFocused()) botaoPular.requestFocus();
            }
        } else if (telaCarregando.getVisibility() == View.VISIBLE) {
            telaCarregando.setVisibility(View.GONE);
            botaoPular.setVisibility(View.GONE);
            overlayDesde = 0;
            prontoDesde = 0;
            if (embedAberto()) {
                mostrarBotaoIdioma(true);
                mostrarBotaoTransmitir(true);
                if (canalAoVivo) mostrarBarraCanal(true);
                acordarControles();
            }
        }
    }

    private boolean controlesVisiveis;
    private final Runnable esconderControles = () -> {
        controlesVisiveis = false;
        if (barraCanal != null) barraCanal.setVisibility(View.GONE);
        if (botaoTransmitir != null) botaoTransmitir.setVisibility(View.GONE);
        if (botaoIdioma != null) botaoIdioma.setVisibility(View.GONE);
        fecharPainelIdioma();
        if (embedAberto()) embed.requestFocus();
    };

    /** Mostra Transmitir, Idioma e a barra do canal. Some tudo em 5s sem toque. */
    private void acordarControles() {
        if (!embedAberto() && !chipAberto()) return;
        boolean estavam = controlesVisiveis;
        controlesVisiveis = true;
        if (botaoTransmitir != null) {
            botaoTransmitir.setVisibility(View.VISIBLE);
            botaoTransmitir.bringToFront();
        }
        if (botaoIdioma != null) {
            botaoIdioma.setVisibility(View.VISIBLE);
            botaoIdioma.bringToFront();
        }
        if (canalAoVivo && barraCanal != null) {
            barraCanal.setVisibility(View.VISIBLE);
            barraCanal.bringToFront();
        }
        if (telaCarregando != null && telaCarregando.getVisibility() == View.VISIBLE) telaCarregando.bringToFront();
        if (painelIdioma != null) painelIdioma.bringToFront();
        ligarFocoTv();
        if (ehTv && !estavam && botaoTransmitir != null && botaoTransmitir.getVisibility() == View.VISIBLE) {
            botaoTransmitir.requestFocus();
        }
        raiz.removeCallbacks(esconderControles);
        raiz.postDelayed(esconderControles, 5000);
    }

    private void ligarFocoTv() {
        if (!ehTv || botaoTransmitir == null) return;
        if (botaoTransmitir.getId() == View.NO_ID) botaoTransmitir.setId(View.generateViewId());
        if (botaoIdioma != null) {
            if (botaoIdioma.getId() == View.NO_ID) botaoIdioma.setId(View.generateViewId());
            botaoTransmitir.setNextFocusRightId(botaoIdioma.getId());
            botaoIdioma.setNextFocusLeftId(botaoTransmitir.getId());
        }
        if (canalAoVivo && botaoCanalProx != null) {
            botaoTransmitir.setNextFocusDownId(botaoCanalProx.getId());
            if (botaoIdioma != null) botaoIdioma.setNextFocusDownId(botaoCanalProx.getId());
            botaoCanalProx.setNextFocusUpId(botaoTransmitir.getId());
        }
    }

    /** Barra do canal por cima do WebView. */
    private void mostrarBarraCanal(boolean sim) {
        if (!sim) {
            if (barraCanal != null) barraCanal.setVisibility(View.GONE);
            return;
        }
        if (barraCanal == null) {
            float dp = getResources().getDisplayMetrics().density;
            barraCanal = new LinearLayout(this);
            barraCanal.setOrientation(LinearLayout.HORIZONTAL);
            barraCanal.setGravity(Gravity.CENTER_VERTICAL);
            int p = (int) (8 * dp);
            barraCanal.setPadding(p, p, p, p);
            barraCanal.setBackgroundColor(Color.parseColor("#D1090C16"));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) barraCanal.setElevation(28f * dp);
            tituloCanal = new TextView(this);
            tituloCanal.setTextColor(Color.WHITE);
            tituloCanal.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 15);
            tituloCanal.setMaxLines(2);
            LinearLayout.LayoutParams tp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            tp.leftMargin = (int) (8 * dp);
            tp.rightMargin = (int) (8 * dp);
            barraCanal.addView(botaoCanal("Voltar", () -> {
                if (web != null) web.evaluateJavascript("window.Player&&Player.fechar&&Player.fechar()", null);
            }));
            barraCanal.addView(tituloCanal, tp);
            barraCanal.addView(botaoCanal("Anterior", () -> trocarCanalEmbed(-1)));
            botaoCanalProx = botaoCanal("Próximo", () -> trocarCanalEmbed(1));
            barraCanal.addView(botaoCanalProx);
            raiz.addView(barraCanal, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
        }
        atualizarTituloCanal();
    }

    private Button botaoCanal(String texto, Runnable acao) {
        Button b = new Button(this);
        b.setAllCaps(false);
        b.setText(texto);
        b.setTextColor(Color.WHITE);
        b.setId(View.generateViewId());
        b.setFocusable(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            b.setBackgroundTintList(ColorStateList.valueOf(Color.parseColor("#7C5CFF")));
        }
        b.setOnClickListener(v -> {
            acordarControles();
            acao.run();
        });
        return b;
    }

    private void trocarCanalEmbed(int delta) {
        if (web != null) web.evaluateJavascript("window.Player&&Player.trocarCanal&&Player.trocarCanal(" + delta + ")", null);
    }

    private void atualizarTituloCanal() {
        if (web == null || tituloCanal == null) return;
        web.evaluateJavascript("(function(){var t=document.getElementById('pt-titulo');var s=document.getElementById('pt-sub');return (t?t.textContent:'')+(s&&s.textContent?'\\n'+s.textContent:'');})()", valor -> runOnUiThread(() -> {
            if (tituloCanal == null) return;
            String cru = valor == null ? "" : valor.trim();
            if (cru.length() >= 2 && cru.charAt(0) == '"') {
                try { cru = new org.json.JSONArray("[" + cru + "]").getString(0); } catch (Exception e) { cru = ""; }
            }
            tituloCanal.setText(cru.isEmpty() ? "Ao vivo" : cru);
        }));
    }

    /** Transmitir fica no topo. A barra de baixo é só do canal. */
    private void mostrarBotaoTransmitir(boolean sim) {
        if (!sim) {
            if (botaoTransmitir != null) botaoTransmitir.setVisibility(View.GONE);
            return;
        }
        if (botaoTransmitir == null) {
            float dp = getResources().getDisplayMetrics().density;
            botaoTransmitir = new Button(this);
            botaoTransmitir.setText("Transmitir");
            botaoTransmitir.setAllCaps(false);
            botaoTransmitir.setTextColor(Color.WHITE);
            botaoTransmitir.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 15);
            botaoTransmitir.setPadding((int) (16 * dp), (int) (8 * dp), (int) (16 * dp), (int) (8 * dp));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                botaoTransmitir.setBackgroundTintList(ColorStateList.valueOf(Color.parseColor("#E615192C")));
                botaoTransmitir.setElevation(24f * dp);
            }
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                    Gravity.TOP | Gravity.CENTER_HORIZONTAL);
            lp.topMargin = (int) (14 * dp);
            raiz.addView(botaoTransmitir, lp);
            botaoTransmitir.setOnClickListener(v -> {
                acordarControles();
                if (web != null) web.evaluateJavascript("window.Player&&Player.espelhar&&Player.espelhar()", null);
            });
        }
        botaoTransmitir.setVisibility(View.VISIBLE);
        botaoTransmitir.bringToFront();
    }

    /** Por cima do player da página: o WebView do embed cobre o botão Idioma do site. */
    private void mostrarBotaoIdioma(boolean sim) {
        if (!sim) {
            if (botaoIdioma != null) botaoIdioma.setVisibility(View.GONE);
            fecharPainelIdioma();
            return;
        }
        if (botaoIdioma == null) {
            float dp = getResources().getDisplayMetrics().density;
            botaoIdioma = new Button(this);
            botaoIdioma.setText("Idioma");
            botaoIdioma.setAllCaps(false);
            botaoIdioma.setTextColor(Color.WHITE);
            botaoIdioma.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 15);
            botaoIdioma.setPadding((int) (16 * dp), (int) (8 * dp), (int) (16 * dp), (int) (8 * dp));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                botaoIdioma.setBackgroundTintList(ColorStateList.valueOf(Color.parseColor("#E615192C")));
                botaoIdioma.setElevation(24f * dp);
            }
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                    Gravity.TOP | Gravity.END);
            lp.topMargin = (int) (14 * dp);
            lp.rightMargin = (int) (14 * dp);
            raiz.addView(botaoIdioma, lp);
            botaoIdioma.setOnClickListener(v -> {
                acordarControles();
                pedirIdiomas();
            });
        }
        botaoIdioma.setVisibility(View.VISIBLE);
        botaoIdioma.bringToFront();
    }

    private void pedirIdiomas() {
        if (web == null) return;
        web.evaluateJavascript(
                "(function(){try{var l=(window.Player&&Player.idiomas)?Player.idiomas():[];return JSON.stringify(l)}catch(e){return '[]'}})()",
                valor -> runOnUiThread(() -> desenharPainelIdioma(lerIdiomas(valor))));
    }

    private org.json.JSONArray lerIdiomas(String valor) {
        org.json.JSONArray out = new org.json.JSONArray();
        java.util.LinkedHashMap<String, Boolean> mapa = new java.util.LinkedHashMap<>();
        String cru = valor == null ? "" : valor.trim();
        if (cru.startsWith("\"")) {
            try { cru = new org.json.JSONArray("[" + cru + "]").getString(0); } catch (Exception e) { cru = ""; }
        }
        somarIdiomas(mapa, cru);
        somarIdiomas(mapa, faixasJson);
        for (java.util.Map.Entry<String, Boolean> e : mapa.entrySet()) {
            org.json.JSONObject o = new org.json.JSONObject();
            try {
                o.put("nome", e.getKey());
                o.put("ativo", e.getValue());
                out.put(o);
            } catch (Exception ignorado) { }
        }
        return out;
    }

    private void somarIdiomas(java.util.LinkedHashMap<String, Boolean> mapa, String json) {
        if (json == null || !json.startsWith("[")) return;
        try {
            org.json.JSONArray a = new org.json.JSONArray(json);
            for (int i = 0; i < a.length(); i++) {
                org.json.JSONObject o = a.optJSONObject(i);
                if (o == null) continue;
                String nome = o.optString("nome", "").trim();
                if (nome.isEmpty()) continue;
                boolean ativo = o.optBoolean("ativo");
                if (!mapa.containsKey(nome) || ativo) mapa.put(nome, ativo);
            }
        } catch (Exception ignorado) { }
    }

    private void desenharPainelIdioma(org.json.JSONArray lista) {
        fecharPainelIdioma();
        float dp = getResources().getDisplayMetrics().density;
        painelIdioma = new FrameLayout(this);
        painelIdioma.setBackgroundColor(Color.parseColor("#CC090C16"));
        painelIdioma.setClickable(true);
        painelIdioma.setOnClickListener(v -> fecharPainelIdioma());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) painelIdioma.setElevation(40f * dp);

        LinearLayout cartao = new LinearLayout(this);
        cartao.setOrientation(LinearLayout.VERTICAL);
        cartao.setBackgroundColor(Color.parseColor("#15192C"));
        int p = (int) (18 * dp);
        cartao.setPadding(p, p, p, p);
        cartao.setClickable(true);
        cartao.addView(textoFixo("Idioma", Color.WHITE, 20, true));
        TextView sub = textoFixo(lista.length() == 0 ? "Este vídeo não informou outra faixa." : "Toque no idioma para trocar o áudio.", Color.parseColor("#9AA3C2"), 14, false);
        sub.setSingleLine(false);
        sub.setPadding(0, (int) (6 * dp), 0, (int) (12 * dp));
        cartao.addView(sub);
        for (int i = 0; i < lista.length(); i++) {
            org.json.JSONObject o = lista.optJSONObject(i);
            if (o == null) continue;
            String nome = o.optString("nome");
            boolean ativo = o.optBoolean("ativo");
            Button b = new Button(this);
            b.setAllCaps(false);
            b.setText(ativo ? nome + "  ·  tocando" : nome);
            b.setTextColor(Color.WHITE);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                b.setBackgroundTintList(ColorStateList.valueOf(Color.parseColor(ativo ? "#FF4F9A" : "#7C5CFF")));
            }
            b.setOnClickListener(v -> {
                String q = org.json.JSONObject.quote(nome);
                if (web != null) web.evaluateJavascript("window.Player&&Player.escolherIdioma&&Player.escolherIdioma(" + q + ")", null);
                if (embed != null) embed.evaluateJavascript("window.__clictvIdioma&&__clictvIdioma(" + q + ")", null);
                fecharPainelIdioma();
                aviso("Idioma: " + nome);
            });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.bottomMargin = (int) (8 * dp);
            cartao.addView(b, lp);
        }
        Button fechar = new Button(this);
        fechar.setAllCaps(false);
        fechar.setText("Fechar");
        fechar.setTextColor(Color.WHITE);
        fechar.setOnClickListener(v -> fecharPainelIdioma());
        cartao.addView(fechar);
        painelIdioma.addView(cartao, new FrameLayout.LayoutParams((int) (320 * dp), ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        raiz.addView(painelIdioma, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        painelIdioma.bringToFront();
    }

    private void fecharPainelIdioma() {
        if (painelIdioma != null) { raiz.removeView(painelIdioma); painelIdioma = null; }
        if (botaoIdioma != null && botaoIdioma.getVisibility() == View.VISIBLE) botaoIdioma.bringToFront();
    }

    private View criarTelaCarregando() {
        float dp = getResources().getDisplayMetrics().density;
        int violeta = Color.parseColor("#7C5CFF");
        int magenta = Color.parseColor("#FF4F9A");
        FrameLayout tela = new FrameLayout(this);
        tela.setBackgroundColor(Color.parseColor("#090C16"));
        tela.setClickable(true);          // o toque não passa para o anúncio por baixo
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) tela.setElevation(1000f * dp);

        LinearLayout meio = new LinearLayout(this);
        meio.setOrientation(LinearLayout.VERTICAL);
        meio.setGravity(Gravity.CENTER);
        int lado = (int) (24 * dp);
        meio.setPadding(lado, lado, lado, lado);

        LinearLayout logo = new LinearLayout(this);
        logo.setOrientation(LinearLayout.HORIZONTAL);
        logo.setGravity(Gravity.CENTER);
        logo.addView(textoFixo("Clic", Color.WHITE, 40, true));
        logo.addView(textoFixo("k", magenta, 40, true));
        meio.addView(logo, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        View roda = new View(this) {
            private final android.graphics.Paint tinta = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
            private final android.graphics.RectF arco = new android.graphics.RectF();
            private float angulo;
            {
                tinta.setStyle(android.graphics.Paint.Style.STROKE);
                tinta.setStrokeCap(android.graphics.Paint.Cap.ROUND);
                tinta.setStrokeWidth(5f * dp);
            }
            @Override protected void onDraw(android.graphics.Canvas canvas) {
                float borda = tinta.getStrokeWidth();
                arco.set(borda, borda, getWidth() - borda, getHeight() - borda);
                tinta.setShader(new android.graphics.SweepGradient(getWidth() / 2f, getHeight() / 2f,
                        new int[] { 0x007C5CFF, violeta, magenta }, null));
                canvas.save();
                canvas.rotate(angulo, getWidth() / 2f, getHeight() / 2f);
                canvas.drawArc(arco, 0, 300, false, tinta);
                canvas.restore();
                angulo = (angulo + 7f) % 360f;
                if (getVisibility() == VISIBLE) postInvalidateOnAnimation();
            }
            @Override protected void onAttachedToWindow() { super.onAttachedToWindow(); postInvalidateOnAnimation(); }
        };
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams((int) (64 * dp), (int) (64 * dp));
        lp.topMargin = (int) (26 * dp);
        lp.bottomMargin = (int) (18 * dp);
        lp.gravity = Gravity.CENTER_HORIZONTAL;
        meio.addView(roda, lp);

        meio.addView(textoFixo("Carregando", Color.WHITE, 18, true),
                new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        TextView sub = textoFixo("S\u00f3 o v\u00eddeo do Click", Color.parseColor("#9AA3C2"), 14, false);
        sub.setPadding(0, (int) (6 * dp), 0, 0);
        meio.addView(sub, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        botaoPular = new Button(this);
        botaoPular.setText("Pular an\u00fancio");
        botaoPular.setAllCaps(false);
        botaoPular.setTextColor(Color.WHITE);
        botaoPular.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 16);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) botaoPular.setBackgroundTintList(ColorStateList.valueOf(violeta));
        botaoPular.setPadding((int) (28 * dp), (int) (10 * dp), (int) (28 * dp), (int) (10 * dp));
        botaoPular.setVisibility(View.GONE);
        botaoPular.setFocusable(true);
        botaoPular.setOnClickListener(v -> {
            pedidosPular++;
            if (embed != null) embed.evaluateJavascript("window.__clictvPular&&window.__clictvPular()", null);
        });
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        bp.topMargin = (int) (26 * dp);
        bp.gravity = Gravity.CENTER_HORIZONTAL;
        meio.addView(botaoPular, bp);

        tela.addView(meio, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        return tela;
    }

    private TextView textoFixo(String texto, int cor, int tamanhoSp, boolean negrito) {
        TextView t = new TextView(this);
        t.setText(texto);
        t.setTextColor(cor);
        t.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, tamanhoSp);
        t.setGravity(Gravity.CENTER);
        t.setSingleLine(true);
        t.setEllipsize(android.text.TextUtils.TruncateAt.END);
        t.setIncludeFontPadding(false);
        if (negrito) t.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        return t;
    }

    private String lerAsset(String caminho) {
        try (java.io.InputStream in = getAssets().open(caminho)) {
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } catch (Exception e) {
            return null;
        }
    }

    private boolean embedAberto() {
        return embed != null && embed.getVisibility() == View.VISIBLE;
    }

    private boolean chipAberto() {
        return chip != null && chip.aberto();
    }

    // Redes de pop-up / anúncio invasivo conhecidas (o app bloqueia só dentro do player embed)
    private static final String[] REDES_ANUNCIO = {
            "createlouisville.org", "tagivi.com", "propellerads", "propellerclick", "monetag", "popads.net", "popcash.net",
            "adsterra", "highperformanceformat.com", "profitablecpmrate", "effectivegatecpm", "displayvertising",
            "a-ads.com", "adcash", "ad-maven", "admaven", "hilltopads", "clickadu", "exoclick", "exosrv.com", "juicyads",
            "onclickads", "onclicka", "onclckmn", "galaksion", "richpartners", "pushame", "evadav", "notix.io", "pushground",
            "rollerads", "popmyads", "adspyglass", "dolohen.com", "acscdn.com", "pemsrv.com", "bvtpk.com", "trafficjunky",
            "doubleclick.net", "googlesyndication.com", "adnxs.com", "taboola.com", "outbrain.com", "mgid.com", "revcontent"
    };
    // Formato típico dessas redes: https://dominio-qualquer/14/0123456789abcdef0123456789abcdef
    private static final java.util.regex.Pattern CAMINHO_ANUNCIO = java.util.regex.Pattern.compile("^/\\d{1,3}/[0-9a-f]{32}/?$");

    private static boolean ehRedeDeAnuncio(Uri u) {
        String host = u.getHost();
        if (host == null) return false;
        host = host.toLowerCase(java.util.Locale.ROOT);
        for (String rede : REDES_ANUNCIO) if (host.contains(rede)) return true;
        String caminho = u.getPath();
        return caminho != null && CAMINHO_ANUNCIO.matcher(caminho).matches();
    }

    /** true = endereço fora do app (o app roda em file:///android_asset). */
    private boolean saiDoApp(String url) {
        return url != null && !url.startsWith("file:") && !url.startsWith("about:") && !url.startsWith("javascript:");
    }

        private boolean detectarTv() {
        UiModeManager ui = (UiModeManager) getSystemService(Context.UI_MODE_SERVICE);
        if (ui != null && ui.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION) return true;
        PackageManager pm = getPackageManager();
        if (pm.hasSystemFeature("android.software.leanback")) return true;
        return !pm.hasSystemFeature("android.hardware.touchscreen"); // TV box sem tela de toque
    }

    /** Chromecast: só o vídeo, nunca a tela do celular. */
    private void iniciarCast() {
        try {
            CastContext.getSharedInstance(this).getSessionManager()
                    .addSessionManagerListener(castOuvinte, CastSession.class);
            castDisponivel = true;
            ligarBuscaTvs();
        } catch (Exception e) {
            castDisponivel = false;
        }
    }

    /** O player é uma página. A TV só toca arquivo. Guarda o .m3u8 ou .mp4 que a página pedir. */
    private void guardarFluxo(Uri u) {
        if (u == null || ehRedeDeAnuncio(u)) return;
        String s = u.toString();
        if (!s.startsWith("http") || !ehArquivoDeVideo(s)) return;
        String baixo = s.toLowerCase();
        if (baixo.contains(".ts")) return;
        boolean playlist = baixo.contains("m3u8") || baixo.contains(".mpd");
        if (!playlist && fluxoUrl != null) {
            String atual = fluxoUrl.toLowerCase();
            if (atual.contains("m3u8") || atual.contains(".mpd")) return;
        }
        fluxoUrl = s;
        fluxoEm = SystemClock.uptimeMillis();
    }

    /** A página pediu o arquivo do canal. Toca no chip e tira o site da frente. */
    private void oferecerChip(String url) {
        runOnUiThread(() -> {
            if (!ehTv || chip == null || chip.aberto() || !embedAberto()) return;
            String referer = embed != null ? embed.getUrl() : null;
            final WebView pagina = embed;
            chip.tocar(url, canalAoVivo, referer, () -> {
                if (pagina != null) {
                    pagina.setVisibility(View.VISIBLE);
                    pagina.onResume();
                }
                acordarControles();
            }, () -> {
                if (pagina != null) {
                    pagina.onPause();
                    pagina.setVisibility(View.INVISIBLE);
                }
                acordarControles();
            });
            acordarControles();
        });
    }

    private void ligarBuscaTvs() {
        if (seletorCast == null) {
            seletorCast = new MediaRouteSelector.Builder()
                    .addControlCategory(CastMediaControlIntent.categoryForCast(CastMediaControlIntent.DEFAULT_MEDIA_RECEIVER_APPLICATION_ID))
                    .build();
        }
        if (buscaRotas == null) {
            buscaRotas = new MediaRouter.Callback() {
                @Override public void onRouteAdded(MediaRouter router, MediaRouter.RouteInfo route) { runOnUiThread(() -> { if (painelTvs != null) desenharRotas(); }); }
                @Override public void onRouteRemoved(MediaRouter router, MediaRouter.RouteInfo route) { runOnUiThread(() -> { if (painelTvs != null) desenharRotas(); }); }
                @Override public void onRouteChanged(MediaRouter router, MediaRouter.RouteInfo route) { runOnUiThread(() -> { if (painelTvs != null) desenharRotas(); }); }
            };
        }
        MediaRouter.getInstance(this).addCallback(seletorCast, buscaRotas,
                MediaRouter.CALLBACK_FLAG_REQUEST_DISCOVERY | MediaRouter.CALLBACK_FLAG_PERFORM_ACTIVE_SCAN);
    }

    private static boolean ehArquivoDeVideo(String url) {
        String u = url.toLowerCase();
        return u.contains(".m3u8") || u.contains(".m3u") || u.contains(".mp4") || u.contains(".mpd") || u.contains(".webm") || u.contains(".mkv");
    }

    private static boolean ehAoVivo(String url) {
        String u = url.toLowerCase();
        return u.contains(".m3u8") || u.contains(".m3u") || u.contains(".mpd");
    }

    private void aviso(String msg) {
        String seguro = msg.replace("\\", "\\\\").replace("'", "\\'");
        web.post(() -> web.evaluateJavascript("window.App&&App.toast('" + seguro + "')", null));
    }

    private void abrirSeletorCast() {
        if (rede != null) {
            enderecoApp = rede.urlDoApp();
            rede.definirComando(castPagina != null ? castPagina : "", castTitulo, castAoVivo, castEmbed);
            aparelhosLan.clear();
            rede.procurar(lista -> runOnUiThread(() -> {
                aparelhosLan.clear();
                aparelhosLan.addAll(lista);
                if (painelTvs != null) desenharRotas();
            }));
        }
        if (castDisponivel) ligarBuscaTvs();
        mostrarListaTvs();
    }

    private void mostrarListaTvs() {
        if (painelTvs != null) raiz.removeView(painelTvs);
        float dp = getResources().getDisplayMetrics().density;
        painelTvs = new FrameLayout(this);
        painelTvs.setBackgroundColor(Color.parseColor("#CC090C16"));
        painelTvs.setClickable(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) painelTvs.setElevation(2000f * dp);

        LinearLayout cartao = new LinearLayout(this);
        cartao.setOrientation(LinearLayout.VERTICAL);
        cartao.setBackgroundColor(Color.parseColor("#15192C"));
        int p = (int) (22 * dp);
        cartao.setPadding(p, p, p, p);
        cartao.addView(textoFixo("Transmitir", Color.WHITE, 22, true));
        TextView sub = textoFixo("Smart TVs na mesma rede Wi-Fi.", Color.parseColor("#9AA3C2"), 14, false);
        sub.setPadding(0, (int) (6 * dp), 0, (int) (14 * dp));
        cartao.addView(sub);

        listaTvs = new LinearLayout(this);
        listaTvs.setOrientation(LinearLayout.VERTICAL);
        android.widget.ScrollView rolagem = new android.widget.ScrollView(this);
        rolagem.addView(listaTvs);
        cartao.addView(rolagem, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (int) (300 * dp)));

        Button fechar = new Button(this);
        fechar.setText("Fechar");
        fechar.setAllCaps(false);
        fechar.setTextColor(Color.WHITE);
        fechar.setOnClickListener(v -> fecharListaTvs());
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = (int) (12 * dp);
        cartao.addView(fechar, lp);

        FrameLayout.LayoutParams caixa = new FrameLayout.LayoutParams((int) (340 * dp), ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        painelTvs.addView(cartao, caixa);
        raiz.addView(painelTvs, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        painelTvs.bringToFront();
        desenharRotas();
    }

    private void desenharRotas() {
        if (listaTvs == null) return;
        listaTvs.removeAllViews();
        float dp = getResources().getDisplayMetrics().density;
        listaTvs.addView(textoFixo("O app na TV", Color.WHITE, 16, true));
        String endereco = enderecoApp == null || enderecoApp.isEmpty() ? "Abrindo o endereço nesta rede…" : enderecoApp;
        TextView url = textoFixo(endereco, Color.parseColor("#C9D0EA"), 15, false);
        url.setPadding(0, (int) (4 * dp), 0, (int) (4 * dp));
        url.setTextIsSelectable(true);
        listaTvs.addView(url);
        TextView dica = textoFixo("No navegador da smart TV, abra esse endereço. O Click entra lá com o que está tocando.", Color.parseColor("#9AA3C2"), 13, false);
        dica.setSingleLine(false);
        dica.setPadding(0, 0, 0, (int) (12 * dp));
        listaTvs.addView(dica);
        int n = 0;
        for (RedeTv.Aparelho ap : aparelhosLan) {
            if (!"click".equals(ap.tipo)) continue;
            n++;
            listaTvs.addView(botaoTv(ap.nome + " · abrir o app", "#FF4F9A", () -> {
                boolean ok = rede.enviarApp(ap, castPagina != null ? castPagina : castUrl, castTitulo, castAoVivo, castEmbed);
                fecharListaTvs();
                aviso(ok ? "O app foi para " + ap.nome + "." : "Não consegui abrir o app nessa TV.");
            }), margemBotao(dp));
        }
        listaTvs.addView(textoFixo("Só o vídeo", Color.WHITE, 16, true));
        if (seletorCast != null) {
            for (MediaRouter.RouteInfo route : MediaRouter.getInstance(this).getRoutes()) {
                if (route == null || route.isDefaultOrBluetooth() || !route.matchesSelector(seletorCast)) continue;
                n++;
                final String id = route.getId();
                final String nome = String.valueOf(route.getName());
                listaTvs.addView(botaoTv(nome + " · vídeo", "#7C5CFF", () -> {
                    if (castUrl == null || !ehArquivoDeVideo(castUrl)) {
                        aviso("Esse vídeo ainda não tem arquivo para a TV. O app, sim: use o endereço acima.");
                        return;
                    }
                    for (MediaRouter.RouteInfo r : MediaRouter.getInstance(this).getRoutes()) {
                        if (id.equals(r.getId())) { r.select(); break; }
                    }
                    fecharListaTvs();
                    aviso("Conectando em " + nome + ". Vai só o vídeo.");
                }), margemBotao(dp));
            }
        }
        for (RedeTv.Aparelho ap : aparelhosLan) {
            if (!"dlna".equals(ap.tipo)) continue;
            n++;
            listaTvs.addView(botaoTv(ap.nome + " · vídeo", "#7C5CFF", () -> {
                if (castUrl == null || !ehArquivoDeVideo(castUrl)) {
                    aviso("Esse vídeo ainda não tem arquivo. Abra o app pelo endereço acima.");
                    return;
                }
                boolean ok = rede.enviarVideo(ap, castUrl, castTitulo);
                fecharListaTvs();
                aviso(ok ? "O vídeo foi para " + ap.nome + "." : "Essa TV não aceitou o vídeo.");
            }), margemBotao(dp));
        }
        if (n == 0) listaTvs.addView(textoFixo("Procurando TVs na mesma rede…", Color.parseColor("#9AA3C2"), 15, false));
    }

    private Button botaoTv(String texto, String cor, Runnable aoClicar) {
        Button b = new Button(this);
        b.setAllCaps(false);
        b.setText(texto);
        b.setTextColor(Color.WHITE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) b.setBackgroundTintList(ColorStateList.valueOf(Color.parseColor(cor)));
        b.setOnClickListener(v -> aoClicar.run());
        return b;
    }

    private LinearLayout.LayoutParams margemBotao(float dp) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = (int) (8 * dp);
        return lp;
    }

    private void fecharListaTvs() {
        if (painelTvs != null) { raiz.removeView(painelTvs); painelTvs = null; listaTvs = null; }
        if (buscaRotas != null) MediaRouter.getInstance(this).removeCallback(buscaRotas);
        if (rede != null) rede.pararBusca();
    }

    private void enviarParaTv(CastSession sessao) {
        if (sessao == null || !sessao.isConnected()) return;
        if ((castUrl == null || !ehArquivoDeVideo(castUrl)) && fluxoUrl != null && fluxoUrl.startsWith("http")) {
            castUrl = fluxoUrl;
            castAoVivo = castAoVivo || ehAoVivo(fluxoUrl);
        }
        if (castUrl == null || !ehArquivoDeVideo(castUrl)) {
            if (tentativasEnvio < 8) {
                tentativasEnvio++;
                if (tentativasEnvio == 1) aviso("A TV foi escolhida. O vídeo vai assim que a imagem começar.");
                web.postDelayed(() -> {
                    try {
                        CastSession atual = CastContext.getSharedInstance(this).getSessionManager().getCurrentCastSession();
                        if (atual != null && atual.isConnected()) enviarParaTv(atual);
                    } catch (Exception e) { /* sessão já acabou */ }
                }, 2000);
            } else aviso("A TV não recebeu o arquivo deste vídeo.");
            return;
        }
        tentativasEnvio = 0;
        RemoteMediaClient cliente = sessao.getRemoteMediaClient();
        if (cliente == null) { aviso("A TV conectou, mas não aceitou o vídeo."); return; }
        String u = castUrl.toLowerCase();
        String tipo = "video/mp4";
        int fluxo = castAoVivo ? MediaInfo.STREAM_TYPE_LIVE : MediaInfo.STREAM_TYPE_BUFFERED;
        if (u.contains(".m3u8") || u.contains(".m3u")) { tipo = "application/x-mpegurl"; fluxo = MediaInfo.STREAM_TYPE_LIVE; }
        else if (u.contains(".mpd")) tipo = "application/dash+xml";
        else if (u.contains(".webm")) tipo = "video/webm";
        MediaMetadata meta = new MediaMetadata(MediaMetadata.MEDIA_TYPE_MOVIE);
        meta.putString(MediaMetadata.KEY_TITLE, castTitulo);
        try {
            MediaInfo info = new MediaInfo.Builder(castUrl)
                    .setStreamType(fluxo)
                    .setContentType(tipo)
                    .setMetadata(meta)
                    .build();
            cliente.load(new MediaLoadRequestData.Builder().setMediaInfo(info).setAutoplay(true).build());
            aviso("Só o vídeo foi para a TV. A tela do celular não foi espelhada.");
        } catch (Exception e) {
            aviso("A TV não conseguiu abrir este vídeo.");
        }
    }

    private final SessionManagerListener<CastSession> castOuvinte = new SessionManagerListener<CastSession>() {
        @Override public void onSessionStarting(CastSession s) {}
        @Override public void onSessionStarted(CastSession s, String id) { enviarParaTv(s); }
        @Override public void onSessionStartFailed(CastSession s, int erro) { aviso("Não consegui conectar na TV."); }
        @Override public void onSessionEnding(CastSession s) {}
        @Override public void onSessionEnded(CastSession s, int erro) {}
        @Override public void onSessionResuming(CastSession s, String id) {}
        @Override public void onSessionResumed(CastSession s, boolean foiSuspensa) { enviarParaTv(s); }
        @Override public void onSessionResumeFailed(CastSession s, int erro) {}
        @Override public void onSessionSuspended(CastSession s, int razao) {}
    };

    /** Funções que o app (JavaScript) pode chamar. */
    private class Ponte {
        @JavascriptInterface
        public void sair() {
            runOnUiThread(new Runnable() {
                @Override public void run() { finish(); }
            });
        }

        @JavascriptInterface
        public boolean ehTv() { return ehTv; }

        /** true quando os nomes dos sites não passam pelo DNS do roteador. */
        @JavascriptInterface
        public boolean dnsAtivo() { return dnsLigado; }

        @JavascriptInterface
        public String dnsModo() { return modoDns == null ? "off" : modoDns; }

        /** Liga ou desliga o DNS direto e recarrega o app. */
        @JavascriptInterface
        public void dns(final boolean ligar) {
            runOnUiThread(() -> {
                getSharedPreferences("clictv", MODE_PRIVATE).edit().putBoolean("dns_direto", ligar).apply();
                definirDns(ligar, true);
            });
        }

        /** true = deitar a tela (vídeo tocando); false = voltar a girar livremente. */
        @JavascriptInterface
        public void paisagem(final boolean deitar) {
            if (ehTv) return;
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    setRequestedOrientation(deitar
                            ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                            : ActivityInfo.SCREEN_ORIENTATION_FULL_USER);
                }
            });
        }

        /** Abre a lista: o app na smart TV da mesma rede, ou só o vídeo. */
        @JavascriptInterface
        public String transmitir(String url, String titulo, boolean aoVivo, boolean embed) {
            String bruto = (url != null && url.startsWith("http")) ? url : null;
            String video = null;
            if (bruto != null && ehArquivoDeVideo(bruto)) video = bruto;
            else if (fluxoUrl != null && ehArquivoDeVideo(fluxoUrl)) video = fluxoUrl;
            castUrl = video;
            castPagina = bruto != null ? bruto : video;
            castEmbed = embed || (bruto != null && !ehArquivoDeVideo(bruto));
            tentativasEnvio = 0;
            castTitulo = (titulo == null || titulo.trim().isEmpty()) ? "Click" : titulo.trim();
            castAoVivo = aoVivo || (video != null && ehAoVivo(video));
            runOnUiThread(MainActivity.this::abrirSeletorCast);
            return "ok";
        }

        /** Versões antigas do botão. Não abre mais o espelhamento da tela. */
        @JavascriptInterface
        public boolean espelhar() { return false; }

        @JavascriptInterface
        public String faixasAudio() { return faixasJson == null ? "[]" : faixasJson; }

        @JavascriptInterface
        public void escolherFaixa(String nome) {
            if (embed == null || nome == null || nome.trim().isEmpty()) return;
            String q = org.json.JSONObject.quote(nome.trim());
            embed.post(() -> {
                if (embed != null) embed.evaluateJavascript("window.__clictvIdioma&&__clictvIdioma(" + q + ")", null);
            });
        }

        /** Número da versão instalada (o mesmo número do Release clictv-vN no GitHub). */
        @JavascriptInterface
        public int versao() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
            } catch (Exception e) {
                return 0;
            }
        }

        /** Versão mais nova publicada no GitHub. O pedido sai pelo Android, não pelo navegador do app. */
        @JavascriptInterface
        public String buscarRelease() {
            String peloSite = releasePeloSite();
            if (peloSite != null) return peloSite;
            return releasePelaApi();
        }

        private String releasePeloSite() {
            java.net.HttpURLConnection c = null;
            try {
                java.net.URL u = new java.net.URL("https://github.com/viottoD/clicandoamor/releases/latest");
                c = (java.net.HttpURLConnection) u.openConnection();
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(12000);
                c.setReadTimeout(12000);
                c.setRequestProperty("User-Agent", "Click");
                c.setRequestProperty("Accept", "text/html");
                c.getResponseCode();
                String loc = c.getHeaderField("Location");
                if (loc == null) return null;
                java.util.regex.Matcher m = java.util.regex.Pattern.compile("clictv-v(\\d+)").matcher(loc);
                if (!m.find()) return null;
                int n = Integer.parseInt(m.group(1));
                String url = "https://github.com/viottoD/clicandoamor/releases/download/clictv-v" + n + "/ClicTV.apk";
                return "{\"numero\":" + n + ",\"url\":\"" + url + "\"}";
            } catch (Exception e) {
                return null;
            } finally {
                if (c != null) c.disconnect();
            }
        }

        private String releasePelaApi() {
            java.net.HttpURLConnection c = null;
            try {
                java.net.URL u = new java.net.URL("https://api.github.com/repos/viottoD/clicandoamor/releases?per_page=20");
                c = (java.net.HttpURLConnection) u.openConnection();
                c.setConnectTimeout(12000);
                c.setReadTimeout(15000);
                c.setRequestProperty("User-Agent", "Click");
                c.setRequestProperty("Accept", "application/vnd.github+json");
                int code = c.getResponseCode();
                if (code == 403 || code == 429) return "{\"erro\":\"limite\"}";
                if (code < 200 || code >= 300) return "{\"erro\":\"http\"}";
                java.io.InputStream in = c.getInputStream();
                java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                in.close();
                org.json.JSONArray arr = new org.json.JSONArray(out.toString("UTF-8"));
                int melhor = 0;
                String url = "";
                for (int i = 0; i < arr.length(); i++) {
                    org.json.JSONObject r = arr.getJSONObject(i);
                    if (r.optBoolean("draft")) continue;
                    String tag = r.optString("tag_name", "");
                    if (!tag.startsWith("clictv-v")) continue;
                    int num;
                    try { num = Integer.parseInt(tag.substring("clictv-v".length())); } catch (Exception e) { continue; }
                    org.json.JSONArray assets = r.optJSONArray("assets");
                    if (assets == null) continue;
                    for (int j = 0; j < assets.length(); j++) {
                        org.json.JSONObject a = assets.getJSONObject(j);
                        if ("ClicTV.apk".equals(a.optString("name")) && num > melhor) {
                            melhor = num;
                            url = a.optString("browser_download_url");
                        }
                    }
                }
                if (melhor == 0 || url.isEmpty()) return "{\"erro\":\"sem\"}";
                return "{\"numero\":" + melhor + ",\"url\":" + org.json.JSONObject.quote(url) + "}";
            } catch (Exception e) {
                return "{\"erro\":\"rede\"}";
            } finally {
                if (c != null) c.disconnect();
            }
        }

        /** Baixa o APK novo e, ao terminar, abre a tela "Instalar" do Android.
         *  Devolve "baixando", "permissao" (falta liberar "Instalar apps desconhecidos") ou o erro. */
        @JavascriptInterface
        public String atualizar(String url) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
                try {
                    Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()));
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(i);
                } catch (Exception e) {
                    try {
                        Intent i = new Intent(Settings.ACTION_SECURITY_SETTINGS);
                        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(i);
                    } catch (Exception ignorado) { /* sem tela de ajustes */ }
                }
                return "permissao";
            }
            try {
                java.io.File arquivo = arquivoAtualizacao();
                if (arquivo.exists()) arquivo.delete();
                DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                DownloadManager.Request pedido = new DownloadManager.Request(Uri.parse(url));
                pedido.setTitle("ClicTV - atualiza\u00e7\u00e3o");
                pedido.setMimeType("application/vnd.android.package-archive");
                pedido.setDestinationUri(Uri.fromFile(arquivo));
                pedido.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE);
                ouvirFimDownload();
                downloadAtualizacao = dm.enqueue(pedido);
                return "baixando";
            } catch (Exception e) {
                return String.valueOf(e.getMessage());
            }
        }

        /** Porcentagem baixada da atualização (0-100), ou -1 se não souber. */
        @JavascriptInterface
        public int progressoAtualizacao() {
            if (downloadAtualizacao < 0) return -1;
            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            Cursor c = dm.query(new DownloadManager.Query().setFilterById(downloadAtualizacao));
            try {
                if (c == null || !c.moveToFirst()) return -1;
                long feito = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                long total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                return total > 0 ? (int) (feito * 100 / total) : -1;
            } finally {
                if (c != null) c.close();
            }
        }

        /** Abre o link no app oficial do YouTube (TV ou celular). */
        @JavascriptInterface
        public boolean abrirYoutube(String url) {
            String[] apps = {"com.google.android.youtube.tv", "com.google.android.youtube", "com.google.android.apps.youtube.kids"};
            for (String app : apps) {
                try {
                    Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    i.setPackage(app);
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(i);
                    return true;
                } catch (Exception e) { /* app não instalado: tenta o próximo */ }
            }
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        /** Abre a página do vídeo no Chrome. Se o Chrome não estiver instalado, usa o navegador padrão. */
        @JavascriptInterface
        public boolean abrirChrome(String url) {
            if (url == null || !url.startsWith("http")) return false;
            String[] pacotes = {"com.android.chrome", "com.chrome.beta", "com.chrome.dev", "com.google.android.apps.chrome"};
            for (String pacote : pacotes) {
                try {
                    Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    i.setPackage(pacote);
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(i);
                    return true;
                } catch (Exception e) { /* este Chrome não está instalado */ }
            }
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                i.addCategory(Intent.CATEGORY_BROWSABLE);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        /** Toca uma página de player embed numa tela de navegador dentro do app. */
        @JavascriptInterface
        public void abrirEmbed(final String url) {
            abrirEmbed(url, false);
        }

        @JavascriptInterface
        public void abrirEmbed(final String url, final boolean aoVivo) {
            runOnUiThread(() -> {
                canalAoVivo = aoVivo;
                mostrarEmbed(url);
            });
        }

        /** Link direto (.m3u8, .mp4): na box toca no chip, não no Chrome. */
        @JavascriptInterface
        public void abrirVideoNativo(final String url, final boolean aoVivo) {
            runOnUiThread(() -> {
                if (chip == null) return;
                canalAoVivo = aoVivo;
                chip.tocar(url, aoVivo, null, () -> {
                    if (web != null) web.evaluateJavascript("window.Player&&Player.chipFalhou&&Player.chipFalhou()", null);
                });
            });
        }

        @JavascriptInterface
        public void fecharVideoNativo() {
            runOnUiThread(() -> { if (chip != null) chip.fechar(); });
        }

        /** Fecha a tela do player embed. */
        @JavascriptInterface
        public void fecharEmbed() {
            runOnUiThread(MainActivity.this::esconderEmbed);
        }

        /** Abre o link no navegador padrão do aparelho. Sem tela de escolha: o Android usa o app padrão. */
        @JavascriptInterface
        public boolean abrirNavegador(String url) {
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                i.addCategory(Intent.CATEGORY_BROWSABLE);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        /** Abre o vídeo em outro app (VLC, Web Video Caster, MX Player...), que pode transmitir para a TV. */
        @JavascriptInterface
        public boolean abrirExterno(String url) {
            try {
                Intent i = new Intent(Intent.ACTION_VIEW);
                i.setDataAndType(Uri.parse(url), "video/*");
                Intent escolha = Intent.createChooser(i, "Abrir v\u00eddeo com");
                escolha.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(escolha);
                return true;
            } catch (Exception e) {
                return false;
            }
        }
    }

    /** Botão Voltar do controle/celular: fecha o player ou volta uma tela (o app decide quando sair). */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int tecla = event.getKeyCode();
        boolean trocaCanal = tecla == KeyEvent.KEYCODE_CHANNEL_UP || tecla == KeyEvent.KEYCODE_CHANNEL_DOWN
                || (chipAberto() && (tecla == KeyEvent.KEYCODE_DPAD_UP || tecla == KeyEvent.KEYCODE_DPAD_DOWN));
        if ((embedAberto() || chipAberto()) && trocaCanal) {
            if (event.getAction() == KeyEvent.ACTION_UP) {
                int delta = (tecla == KeyEvent.KEYCODE_CHANNEL_UP || tecla == KeyEvent.KEYCODE_DPAD_UP) ? -1 : 1;
                web.evaluateJavascript("window.Player&&Player.trocarCanal(" + delta + ")", null);
                acordarControles();
            }
            return true;
        }
        if (chipAberto() && event.getAction() == KeyEvent.ACTION_DOWN) {
            if (tecla == KeyEvent.KEYCODE_DPAD_CENTER || tecla == KeyEvent.KEYCODE_ENTER
                    || tecla == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || tecla == KeyEvent.KEYCODE_MEDIA_PLAY
                    || tecla == KeyEvent.KEYCODE_MEDIA_PAUSE) {
                chip.alternar();
                return true;
            }
            if (tecla == KeyEvent.KEYCODE_DPAD_LEFT || tecla == KeyEvent.KEYCODE_MEDIA_REWIND) {
                chip.pular(-10_000);
                return true;
            }
            if (tecla == KeyEvent.KEYCODE_DPAD_RIGHT || tecla == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD) {
                chip.pular(10_000);
                return true;
            }
        }
        if (embedAberto() && event.getAction() == KeyEvent.ACTION_DOWN && tecla != KeyEvent.KEYCODE_BACK) {
            boolean revela = tecla == KeyEvent.KEYCODE_DPAD_CENTER || tecla == KeyEvent.KEYCODE_ENTER
                    || tecla == KeyEvent.KEYCODE_DPAD_UP || tecla == KeyEvent.KEYCODE_DPAD_DOWN
                    || tecla == KeyEvent.KEYCODE_DPAD_LEFT || tecla == KeyEvent.KEYCODE_DPAD_RIGHT
                    || tecla == KeyEvent.KEYCODE_MENU;
            if (!controlesVisiveis && revela) {
                acordarControles();
                return true;
            }
            if (controlesVisiveis) acordarControles();
        }
        if (tecla == KeyEvent.KEYCODE_BACK) {
            if (event.getAction() == KeyEvent.ACTION_UP) {
                if (telaCheia != null) { sairTelaCheia(); return true; } // primeiro sai da tela cheia do vídeo
        if (embedAberto() || chipAberto()) esconderEmbed();
                web.evaluateJavascript(
                        "(window.Player&&Player.aberto)?Player.fechar():(window.Nav&&Nav.voltar());", null);
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    private void esconderBarras() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) esconderBarras();
    }

    private java.io.File arquivoAtualizacao() {
        return new java.io.File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "ClicTV-atualizacao.apk");
    }

    private void ouvirFimDownload() {
        if (fimDownload != null) return;
        fimDownload = new BroadcastReceiver() {
            @Override
            public void onReceive(Context ctx, Intent intent) {
                long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
                if (id != downloadAtualizacao) return;
                DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                boolean ok = false;
                Cursor c = dm.query(new DownloadManager.Query().setFilterById(id));
                if (c != null) {
                    if (c.moveToFirst()) ok = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_SUCCESSFUL;
                    c.close();
                }
                downloadAtualizacao = -1;
                if (ok && instalar(dm, id)) avisarJs("instalando");
                else avisarJs("falhou");
            }
        };
        IntentFilter filtro = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(fimDownload, filtro, Context.RECEIVER_EXPORTED);
        else registerReceiver(fimDownload, filtro);
    }

    private boolean instalar(DownloadManager dm, long id) {
        try {
            Uri apk = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
                    ? dm.getUriForDownloadedFile(id)
                    : Uri.fromFile(arquivoAtualizacao());
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(apk, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private void aoReceberDaRede(String url, String titulo, boolean aoVivo, boolean embed) {
        if (web == null || url == null || !url.startsWith("http")) return;
        final String js = "window.Player&&Player.abrir({lista:[{titulo:" + org.json.JSONObject.quote(titulo == null ? "Click" : titulo)
                + ",sub:'Na TV',url:" + org.json.JSONObject.quote(url)
                + ",embed:" + embed + ",id:'rede'}],indice:0,aoVivo:" + aoVivo + "})";
        final int[] vezes = {0};
        Runnable tentar = new Runnable() {
            @Override public void run() {
                if (web == null || vezes[0]++ > 6) return;
                web.evaluateJavascript("(function(){if(!window.Player)return 0;" + js + ";return 1})()", valor -> {
                    if (!"1".equals(valor) && web != null) web.postDelayed(this, 1000);
                });
            }
        };
        web.post(tentar);
        aviso("O app chegou de outro aparelho da mesma rede.");
    }

    private void avisarJs(String estado) {
        web.post(() -> web.evaluateJavascript("window.Atualizacao&&Atualizacao.aviso('" + estado + "')", null));
    }

    @Override
    protected void onActivityResult(int pedido, int resultado, Intent dados) {
        if (pedido == PEDIDO_ARQUIVO && arquivoEscolhido != null) {
            Uri u = (resultado == RESULT_OK && dados != null) ? dados.getData() : null;
            arquivoEscolhido.onReceiveValue(u != null ? new Uri[]{u} : null);
            arquivoEscolhido = null;
            return;
        }
        super.onActivityResult(pedido, resultado, dados);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();
        if (embed != null) embed.onPause();
        if (chip != null) chip.pausar();
        restaurarSom();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        if (embedAberto()) embed.onResume();
        if (chip != null) chip.continuar();
    }

    @Override
    protected void onDestroy() {
        if (fimDownload != null) {
            try { unregisterReceiver(fimDownload); } catch (Exception ignorado) { /* já removido */ }
        }
        restaurarSom();
        if (rede != null) rede.parar();
        if (chip != null) chip.fechar();
        if (embed != null) embed.destroy();
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
