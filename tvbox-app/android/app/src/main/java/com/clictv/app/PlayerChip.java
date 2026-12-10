package com.clictv.app;

import android.app.Activity;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.widget.FrameLayout;

import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.datasource.okhttp.OkHttpDataSource;
import androidx.media3.exoplayer.DefaultLivePlaybackSpeedControl;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector;
import androidx.media3.ui.PlayerView;

import java.net.UnknownHostException;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;

/**
 * Vídeo no chip (MediaCodec), numa superfície própria. Na box não passa de 720p,
 * descarta atraso em vez de travar e não corre para o ao vivo. O nome do canal
 * sai do cache de DNS, não do roteador. Se cair, tenta de novo com folga.
 */
public final class PlayerChip {
    private static final int ESPERA_MS = 18_000;

    private final Activity activity;
    private final FrameLayout raiz;
    private final Handler fio = new Handler(Looper.getMainLooper());
    private final OkHttpClient http = new OkHttpClient.Builder()
            .dns(host -> {
                try {
                    return ProxyDns.resolver(host);
                } catch (UnknownHostException e) {
                    throw e;
                } catch (Exception e) {
                    UnknownHostException falha = new UnknownHostException(host);
                    falha.initCause(e);
                    throw falha;
                }
            })
            .connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build();
    private PlayerView tela;
    private ExoPlayer player;
    private String url;
    private boolean aoVivo;
    private boolean querTocar;
    private Runnable aoFalhar;
    private Runnable aoPronto;
    private Runnable aoToque;
    private boolean avisouPronto;
    private int retomadas;
    private int geracao;
    private long prontoEm;
    private final Runnable vigia = () -> {
        if (player != null && player.getPlaybackState() != Player.STATE_READY) desistir();
    };
    /** Travou no buffer: reconecta o arquivo, sem saltar para a ponta do ao vivo. */
    private final Runnable folga = () -> {
        if (player == null || !aoVivo || player.getPlaybackState() != Player.STATE_BUFFERING) return;
        if (retomadas >= 2) return;
        retomadas++;
        player.prepare();
        player.play();
    };

    public PlayerChip(Activity activity, FrameLayout raiz) {
        this.activity = activity;
        this.raiz = raiz;
    }

    public boolean aberto() {
        return tela != null;
    }

    public void setAoToque(Runnable aoToque) {
        this.aoToque = aoToque;
    }

    public void tocar(String url, boolean aoVivo, String referer, Runnable aoFalhar) {
        tocar(url, aoVivo, referer, aoFalhar, null);
    }

    public void tocar(String url, boolean aoVivo, String referer, Runnable aoFalhar, Runnable aoPronto) {
        if (url == null || !url.startsWith("http")) {
            if (aoFalhar != null) aoFalhar.run();
            return;
        }
        fechar();
        this.url = url;
        this.aoVivo = aoVivo;
        this.aoFalhar = aoFalhar;
        this.aoPronto = aoPronto;
        this.avisouPronto = false;
        this.retomadas = 0;
        this.prontoEm = 0;

        Map<String, String> cabecalhos = new HashMap<>();
        if (referer != null && referer.startsWith("http")) cabecalhos.put("Referer", referer);
        OkHttpDataSource.Factory fonte = new OkHttpDataSource.Factory(http)
                .setUserAgent("Mozilla/5.0 (Linux; Android 10; TV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")
                .setDefaultRequestProperties(cabecalhos);
        // Pouco buffer: a box começa rápido e não enche a memória.
        DefaultLoadControl buffer = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(1_500, 6_000, 300, 800)
                .setPrioritizeTimeOverSizeThresholds(true)
                .build();
        DefaultRenderersFactory chips = new DefaultRenderersFactory(activity)
                .setEnableDecoderFallback(true)
                .setAllowedVideoJoiningTimeMs(0);
        // 1080p na box cai para uns 20 fps. Acima de 720p só se não houver outra faixa.
        DefaultTrackSelector faixas = new DefaultTrackSelector(activity);
        faixas.setParameters(faixas.buildUponParameters()
                .setMaxVideoSize(1280, 720)
                .setMaxVideoBitrate(2_800_000)
                .setExceedVideoConstraintsIfNecessary(true));
        player = new ExoPlayer.Builder(activity, chips)
                .setTrackSelector(faixas)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(activity).setDataSourceFactory(fonte))
                .setLoadControl(buffer)
                .setLivePlaybackSpeedControl(new DefaultLivePlaybackSpeedControl.Builder()
                        .setFallbackMinPlaybackSpeed(1f)
                        .setFallbackMaxPlaybackSpeed(1f)
                        .build())
                .build();
        MediaItem.Builder item = new MediaItem.Builder().setUri(Uri.parse(url));
        if (aoVivo) {
            // Folga de 10s, sem piso mínimo: janela curta não trava e a velocidade não sobe.
            item.setLiveConfiguration(new MediaItem.LiveConfiguration.Builder()
                    .setTargetOffsetMs(10_000)
                    .setMinPlaybackSpeed(1f)
                    .setMaxPlaybackSpeed(1f)
                    .build());
        }
        player.setMediaItem(item.build());
        player.addListener(new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int state) {
                if (state == Player.STATE_READY) {
                    fio.removeCallbacks(vigia);
                    fio.removeCallbacks(folga);
                    retomadas = 0;
                    prontoEm = System.currentTimeMillis();
                    if (!avisouPronto && aoPronto != null) {
                        avisouPronto = true;
                        Runnable ok = aoPronto;
                        activity.runOnUiThread(ok);
                    }
                } else if (state == Player.STATE_BUFFERING && prontoEm > 0 && aoVivo) {
                    fio.removeCallbacks(folga);
                    fio.postDelayed(folga, 5_000);
                }
            }

            @Override
            public void onPlayerError(PlaybackException error) {
                activity.runOnUiThread(() -> retomar(error));
            }
        });
        player.setPlayWhenReady(true);
        player.prepare();
        querTocar = true;

        tela = new PlayerView(activity);
        tela.setPlayer(player);
        tela.setUseController(false);
        tela.setKeepScreenOn(true);
        tela.setFocusable(false);
        tela.setBackgroundColor(0xFF000000);
        tela.setOnTouchListener((v, ev) -> {
            if (ev.getAction() == android.view.MotionEvent.ACTION_DOWN && aoToque != null) aoToque.run();
            return false;
        });
        raiz.addView(tela, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        fio.postDelayed(vigia, ESPERA_MS);
    }

    /** Caiu a rede ou a janela ao vivo: espera um pouco e tenta de novo, sem correr para a ponta. */
    private void retomar(PlaybackException error) {
        if (player == null) return;
        int code = error.errorCode;
        boolean rede = code == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW
                || code == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED
                || code == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT
                || code == PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS
                || code == PlaybackException.ERROR_CODE_IO_UNSPECIFIED
                || code == PlaybackException.ERROR_CODE_TIMEOUT;
        boolean instavel = prontoEm > 0 && System.currentTimeMillis() - prontoEm < 4000;
        if (!rede || retomadas >= 4 || (instavel && retomadas >= 2)) {
            desistir();
            return;
        }
        retomadas++;
        try {
            String host = Uri.parse(url).getHost();
            ProxyDns.esquecer(host);
        } catch (Exception ignorado) {}
        int espera = 600 * retomadas;
        int marca = ++geracao;
        boolean atras = code == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW;
        fio.postDelayed(() -> {
            if (player == null || marca != geracao) return;
            if (atras) player.seekToDefaultPosition();
            player.prepare();
            player.play();
            fio.removeCallbacks(vigia);
            fio.postDelayed(vigia, ESPERA_MS);
        }, espera);
    }

    private void desistir() {
        Runnable falha = aoFalhar;
        fechar();
        if (falha != null) falha.run();
    }

    public void alternar() {
        if (player == null) return;
        if (player.isPlaying()) player.pause();
        else player.play();
    }

    public void pular(long ms) {
        if (player == null || aoVivo) return;
        long dur = player.getDuration();
        long vai = player.getCurrentPosition() + ms;
        if (vai < 0) vai = 0;
        if (dur > 0 && vai > dur) vai = dur;
        player.seekTo(vai);
    }

    public void pausar() {
        if (player != null && player.isPlaying()) {
            player.pause();
            querTocar = true;
        }
    }

    public void continuar() {
        if (player != null && querTocar) player.play();
    }

    public void fechar() {
        geracao++;
        fio.removeCallbacks(vigia);
        fio.removeCallbacks(folga);
        querTocar = false;
        aoFalhar = null;
        aoPronto = null;
        if (player != null) {
            player.release();
            player = null;
        }
        if (tela != null) {
            tela.setPlayer(null);
            raiz.removeView(tela);
            tela = null;
        }
    }
}
