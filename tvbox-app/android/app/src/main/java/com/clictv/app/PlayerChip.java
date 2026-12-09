package com.clictv.app;

import android.app.Activity;
import android.net.Uri;
import android.view.ViewGroup;
import android.widget.FrameLayout;

import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.PlayerView;

import java.util.HashMap;
import java.util.Map;

/**
 * Vídeo no chip da box (MediaCodec), fora do Chrome. É o mesmo caminho que deixa
 * o outro app liso: superfície própria, sem desenhar o quadro dentro da página.
 */
public final class PlayerChip {
    private final Activity activity;
    private final FrameLayout raiz;
    private PlayerView tela;
    private ExoPlayer player;
    private boolean aoVivo;
    private boolean querTocar;
    private Runnable aoFalhar;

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
        if (url == null || !url.startsWith("http")) return;
        this.aoVivo = aoVivo;
        this.aoFalhar = aoFalhar;
        fechar();
        this.aoVivo = aoVivo;
        this.aoFalhar = aoFalhar;

        Map<String, String> cabecalhos = new HashMap<>();
        if (referer != null && referer.startsWith("http")) cabecalhos.put("Referer", referer);
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
                .setUserAgent("Mozilla/5.0 (Linux; Android 10; TV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36")
                .setAllowCrossProtocolRedirects(true)
                .setDefaultRequestProperties(cabecalhos);
        DefaultLoadControl buffer = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(12_000, 50_000, 1_500, 2_500)
                .build();
        player = new ExoPlayer.Builder(activity)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(activity).setDataSourceFactory(http))
                .setLoadControl(buffer)
                .build();

        MediaItem.Builder item = new MediaItem.Builder().setUri(Uri.parse(url));
        if (aoVivo) {
            // Folga fixa. Sem acelerar para alcançar o ao vivo: isso é o que trava.
            item.setLiveConfiguration(new MediaItem.LiveConfiguration.Builder()
                    .setTargetOffsetMs(10_000)
                    .setMinOffsetMs(6_000)
                    .setMaxOffsetMs(25_000)
                    .setMinPlaybackSpeed(1f)
                    .setMaxPlaybackSpeed(1f)
                    .build());
        }
        player.setMediaItem(item.build());
        player.addListener(new Player.Listener() {
            @Override
            public void onPlayerError(PlaybackException error) {
                activity.runOnUiThread(() -> {
                    Runnable falha = PlayerChip.this.aoFalhar;
                    fechar();
                    if (falha != null) falha.run();
                });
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
