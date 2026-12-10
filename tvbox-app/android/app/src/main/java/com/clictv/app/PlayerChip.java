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
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.DefaultLivePlaybackSpeedControl;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.PlayerView;

import java.util.HashMap;
import java.util.Map;

/**
 * O mesmo caminho do player da box que não trava: o vídeo vai para o chip
 * (MediaCodec), numa superfície própria, e não é desenhado pelo Chrome.
 * Se o aparelho não aguenta um quadro, ele descarta. Não acelera para o ao vivo.
 * Se não começar, devolve o canal para o player da página.
 */
public final class PlayerChip {
    private static final int ESPERA_MS = 18_000;

    private final Activity activity;
    private final FrameLayout raiz;
    private final Handler fio = new Handler(Looper.getMainLooper());
    private PlayerView tela;
    private ExoPlayer player;
    private boolean aoVivo;
    private boolean querTocar;
    private Runnable aoFalhar;
    private int retomadas;
    private final Runnable vigia = () -> {
        if (player != null && player.getPlaybackState() != Player.STATE_READY) desistir();
    };

    public PlayerChip(Activity activity, FrameLayout raiz) {
        this.activity = activity;
        this.raiz = raiz;
    }

    public boolean aberto() {
        return tela != null;
    }

    public boolean aoVivo() {
        return aoVivo;
    }

    public void tocar(String url, boolean aoVivo, String referer, Runnable aoFalhar) {
        if (url == null || !url.startsWith("http")) {
            if (aoFalhar != null) aoFalhar.run();
            return;
        }
        fechar();
        this.aoVivo = aoVivo;
        this.aoFalhar = aoFalhar;
        this.retomadas = 0;

        Map<String, String> cabecalhos = new HashMap<>();
        if (referer != null && referer.startsWith("http")) cabecalhos.put("Referer", referer);
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
                .setUserAgent("Mozilla/5.0 (Linux; Android 10; TV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")
                .setAllowCrossProtocolRedirects(true)
                .setConnectTimeoutMs(15_000)
                .setReadTimeoutMs(20_000)
                .setDefaultRequestProperties(cabecalhos);
        // Começa rápido e não enche a memória da box. Buffer grande derruba o quadro.
        DefaultLoadControl buffer = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(2_000, 8_000, 400, 1_000)
                .setPrioritizeTimeOverSizeThresholds(true)
                .build();
        DefaultRenderersFactory chips = new DefaultRenderersFactory(activity)
                .setEnableDecoderFallback(true);
        player = new ExoPlayer.Builder(activity, chips)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(activity).setDataSourceFactory(http))
                .setLoadControl(buffer)
                .setLivePlaybackSpeedControl(new DefaultLivePlaybackSpeedControl.Builder()
                        .setFallbackMinPlaybackSpeed(1f)
                        .setFallbackMaxPlaybackSpeed(1f)
                        .build())
                .build();
        player.setMediaItem(new MediaItem.Builder().setUri(Uri.parse(url)).build());
        player.addListener(new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int state) {
                if (state == Player.STATE_READY) fio.removeCallbacks(vigia);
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
        raiz.addView(tela, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        fio.postDelayed(vigia, ESPERA_MS);
    }

    /** Caiu da janela ao vivo ou a rede piscou: volta uma vez para o ponto seguro, sem ficar perseguindo. */
    private void retomar(PlaybackException error) {
        if (player == null) return;
        int code = error.errorCode;
        boolean daParaVoltar = code == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW
                || code == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED
                || code == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT
                || code == PlaybackException.ERROR_CODE_TIMEOUT;
        if (daParaVoltar && retomadas < 2) {
            retomadas++;
            player.seekToDefaultPosition();
            player.prepare();
            player.play();
            fio.removeCallbacks(vigia);
            fio.postDelayed(vigia, ESPERA_MS);
            return;
        }
        desistir();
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
        fio.removeCallbacks(vigia);
        querTocar = false;
        aoFalhar = null;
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
