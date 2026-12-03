package com.clictv.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.UiModeManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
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

        web.setWebViewClient(new WebViewClient());
        web.setWebChromeClient(new WebChromeClient() {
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
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
