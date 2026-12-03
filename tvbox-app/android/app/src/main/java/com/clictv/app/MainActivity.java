package com.clictv.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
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
import android.provider.Settings;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * ClicTV: abre o app (pasta www dentro do APK) em tela cheia.
 * Como o app roda a partir de arquivos locais, o Android permite ler listas e vídeos
 * de qualquer servidor, sem o bloqueio (CORS) que existe no navegador.
 *
 * Orientação: na TV box fica sempre deitado; no celular/tablet gira livremente
 * (respeitando a trava de rotação) e deita sozinho enquanto um vídeo está tocando.
 */
public class MainActivity extends Activity {

    private WebView web;
    private boolean ehTv;
    private ValueCallback<Uri[]> arquivoEscolhido;
    private static final int PEDIDO_ARQUIVO = 7;
    private long downloadAtualizacao = -1;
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
        setContentView(web);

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
                final WebView descartavel = new WebView(MainActivity.this);
                descartavel.setWebViewClient(new WebViewClient() {
                    @Override
                    @SuppressWarnings("deprecation")
                    public boolean shouldOverrideUrlLoading(WebView w, String url) {
                        w.post(w::destroy);
                        return true;
                    }
                    @Override
                    public void onPageStarted(WebView w, String url, android.graphics.Bitmap icone) {
                        w.stopLoading();
                        w.post(w::destroy);
                    }
                });
                WebView.WebViewTransport t = (WebView.WebViewTransport) msg.obj;
                t.setWebView(descartavel);
                msg.sendToTarget();
                return true;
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

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl("file:///android_asset/www/index.html");

        esconderBarras();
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

        /** Abre a tela de "Transmitir / Espelhar tela" do Android. Devolve false se o aparelho não tiver. */
        @JavascriptInterface
        public boolean espelhar() {
            String[] telas = {
                    "android.settings.CAST_SETTINGS",
                    "android.settings.WIFI_DISPLAY_SETTINGS",
                    Settings.ACTION_WIRELESS_SETTINGS
            };
            for (String acao : telas) {
                try {
                    Intent i = new Intent(acao);
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(i);
                    return true;
                } catch (ActivityNotFoundException | SecurityException e) {
                    // tenta a próxima
                }
            }
            return false;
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
                pedido.setTitle("ClicTV - atualização");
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
                Intent escolha = Intent.createChooser(i, "Abrir vídeo com");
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
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK) {
            if (event.getAction() == KeyEvent.ACTION_UP) {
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
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onDestroy() {
        if (fimDownload != null) {
            try { unregisterReceiver(fimDownload); } catch (Exception ignorado) { /* já removido */ }
        }
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
