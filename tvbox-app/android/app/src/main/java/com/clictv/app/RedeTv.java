package com.clictv.app;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * O Click nesta rede Wi-Fi.
 * O celular serve o app (navegador da smart TV abre o endereço) e acha
 * outros Click e TVs DLNA na mesma rede.
 */
public class RedeTv {
    public interface AoReceber {
        void receber(String url, String titulo, boolean aoVivo, boolean embed);
    }

    public static class Aparelho {
        public final String nome;
        public final String tipo; // click | dlna
        public final String host;
        public final int porta;
        public final String controle;

        Aparelho(String nome, String tipo, String host, int porta, String controle) {
            this.nome = nome;
            this.tipo = tipo;
            this.host = host;
            this.porta = porta;
            this.controle = controle;
        }
    }

    public interface AoAchar {
        void lista(List<Aparelho> aparelhos);
    }

    private final Context ctx;
    private ServerSocket servidor;
    private int porta;
    private volatile boolean vivo;
    private volatile String comando = "{\"seq\":0}";
    private final AtomicInteger seq = new AtomicInteger();
    private NsdManager nsd;
    private NsdManager.RegistrationListener registro;
    private NsdManager.DiscoveryListener descoberta;
    private WifiManager.MulticastLock multicast;
    private volatile boolean buscando;
    private Thread fioBusca;
    private final Map<String, Aparelho> achados = new LinkedHashMap<>();

    public RedeTv(Context ctx) {
        this.ctx = ctx.getApplicationContext();
    }

    public void ligar(AoReceber aoReceber) {
        if (vivo) return;
        if (!abrirPorta()) return;
        vivo = true;
        new Thread(() -> aceitar(aoReceber), "click-rede").start();
        new Handler(Looper.getMainLooper()).post(this::anunciar);
    }

    public void parar() {
        vivo = false;
        pararBusca();
        try { if (servidor != null) servidor.close(); } catch (Exception ignorado) { }
        if (nsd != null && registro != null) {
            try { nsd.unregisterService(registro); } catch (Exception ignorado) { }
        }
        soltarMulticast();
    }

    public void pararBusca() {
        buscando = false;
        if (fioBusca != null) fioBusca.interrupt();
        if (nsd != null && descoberta != null) {
            try { nsd.stopServiceDiscovery(descoberta); } catch (Exception ignorado) { }
            descoberta = null;
        }
        soltarMulticast();
    }

    /** Endereço para abrir no navegador da TV. Vazio se o servidor não subiu. */
    public String urlDoApp() {
        String ip = ipLocal();
        if (ip == null || porta <= 0) return "";
        return "http://" + ip + ":" + porta + "/";
    }

    public void definirComando(String url, String titulo, boolean aoVivo, boolean embed) {
        int n = url == null || url.isEmpty() ? seq.get() : seq.incrementAndGet();
        StringBuilder j = new StringBuilder();
        j.append("{\"seq\":").append(n);
        if (url != null && url.startsWith("http")) {
            j.append(",\"acao\":\"tocar\",\"url\":").append(org.json.JSONObject.quote(url));
            j.append(",\"titulo\":").append(org.json.JSONObject.quote(titulo == null ? "Click" : titulo));
            j.append(",\"aoVivo\":").append(aoVivo);
            j.append(",\"embed\":").append(embed);
        }
        j.append('}');
        comando = j.toString();
    }

    public boolean enviarApp(Aparelho ap, String url, String titulo, boolean aoVivo, boolean embed) {
        if (ap == null || !"click".equals(ap.tipo) || url == null || !url.startsWith("http")) return false;
        String corpo = "{\"url\":" + org.json.JSONObject.quote(url)
                + ",\"titulo\":" + org.json.JSONObject.quote(titulo == null ? "Click" : titulo)
                + ",\"aoVivo\":" + aoVivo + ",\"embed\":" + embed + "}";
        return post("http://" + ap.host + ":" + ap.porta + "/receber", corpo);
    }

    public boolean enviarVideo(Aparelho ap, String url, String titulo) {
        if (ap == null || ap.controle == null || url == null || !url.startsWith("http")) return false;
        String nome = titulo == null ? "Click" : titulo;
        String inner = "<DIDL-Lite xmlns=\"urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\"><item id=\"0\" parentID=\"-1\" restricted=\"1\"><dc:title>"
                + escapar(nome)
                + "</dc:title><upnp:class>object.item.videoItem</upnp:class><res protocolInfo=\"http-get:*:video/mp4:*\">"
                + escapar(url) + "</res></item></DIDL-Lite>";
        String set = soap("SetAVTransportURI", "<InstanceID>0</InstanceID><CurrentURI>" + escapar(url) + "</CurrentURI><CurrentURIMetaData>" + escapar(inner) + "</CurrentURIMetaData>");
        String play = soap("Play", "<InstanceID>0</InstanceID><Speed>1</Speed>");
        return postSoap(ap.controle, "urn:schemas-upnp-org:service:AVTransport:1#SetAVTransportURI", set)
                && postSoap(ap.controle, "urn:schemas-upnp-org:service:AVTransport:1#Play", play);
    }

    public void procurar(AoAchar aoAchar) {
        pararBusca();
        buscando = true;
        synchronized (achados) { achados.clear(); }
        pegarMulticast();
        descobrirClick(aoAchar);
        fioBusca = new Thread(() -> {
            procurarSsdp(aoAchar);
        }, "click-ssdp");
        fioBusca.start();
    }

    private boolean abrirPorta() {
        try {
            servidor = new ServerSocket();
            servidor.setReuseAddress(true);
            servidor.bind(new InetSocketAddress(8765));
            porta = servidor.getLocalPort();
            return true;
        } catch (Exception e) {
            try {
                servidor = new ServerSocket(0);
                porta = servidor.getLocalPort();
                return true;
            } catch (Exception e2) {
                return false;
            }
        }
    }

    private void aceitar(AoReceber aoReceber) {
        while (vivo) {
            try {
                Socket s = servidor.accept();
                new Thread(() -> atender(s, aoReceber), "click-http").start();
            } catch (Exception e) {
                if (!vivo) break;
            }
        }
    }

    private void atender(Socket s, AoReceber aoReceber) {
        try {
            s.setSoTimeout(8000);
            InputStream in = s.getInputStream();
            ByteArrayOutputStream bruto = new ByteArrayOutputStream();
            byte[] buf = new byte[2048];
            int lido;
            int cabe = -1;
            while ((lido = in.read(buf)) > 0) {
                bruto.write(buf, 0, lido);
                byte[] tudo = bruto.toByteArray();
                cabe = indiceDe(tudo, "\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
                if (cabe >= 0) break;
                if (bruto.size() > 65536) break;
            }
            if (cabe < 0) { s.close(); return; }
            byte[] tudo = bruto.toByteArray();
            String cabeca = new String(tudo, 0, cabe, StandardCharsets.ISO_8859_1);
            String[] linhas = cabeca.split("\r\n");
            String[] pedido = linhas[0].split(" ");
            if (pedido.length < 2) { s.close(); return; }
            String metodo = pedido[0];
            String caminho = pedido[1];
            int q = caminho.indexOf('?');
            if (q >= 0) caminho = caminho.substring(0, q);
            int tamanho = 0;
            for (String linha : linhas) {
                if (linha.toLowerCase(Locale.ROOT).startsWith("content-length:")) {
                    try { tamanho = Integer.parseInt(linha.substring(15).trim()); } catch (Exception ignorado) { }
                }
            }
            int corpoInicio = cabe + 4;
            byte[] corpo = new byte[Math.max(0, tamanho)];
            int ja = Math.max(0, tudo.length - corpoInicio);
            if (ja > 0) System.arraycopy(tudo, corpoInicio, corpo, 0, Math.min(ja, corpo.length));
            while (ja < corpo.length) {
                int n = in.read(corpo, ja, corpo.length - ja);
                if (n < 0) break;
                ja += n;
            }
            if ("/comando".equals(caminho)) {
                responder(s, 200, "application/json; charset=utf-8", comando.getBytes(StandardCharsets.UTF_8));
            } else if ("/receber".equals(caminho) && "POST".equals(metodo)) {
                tratarReceber(new String(corpo, StandardCharsets.UTF_8), aoReceber);
                responder(s, 200, "application/json", "{\"ok\":true}".getBytes(StandardCharsets.UTF_8));
            } else if ("GET".equals(metodo) || "HEAD".equals(metodo)) {
                servirArquivo(s, caminho, "HEAD".equals(metodo));
            } else {
                responder(s, 404, "text/plain", "nao".getBytes(StandardCharsets.UTF_8));
            }
        } catch (Exception ignorado) {
        } finally {
            try { s.close(); } catch (Exception ignorado) { }
        }
    }

    private void tratarReceber(String json, AoReceber aoReceber) {
        if (aoReceber == null) return;
        try {
            org.json.JSONObject o = new org.json.JSONObject(json);
            String url = o.optString("url", "");
            aoReceber.receber(url, o.optString("titulo", "Click"), o.optBoolean("aoVivo"), o.optBoolean("embed"));
        } catch (Exception ignorado) { }
    }

    private void servirArquivo(Socket s, String caminho, boolean soCabeca) throws Exception {
        if (caminho.contains("..")) { responder(s, 403, "text/plain", "nao".getBytes(StandardCharsets.UTF_8)); return; }
        if ("/".equals(caminho)) caminho = "/index.html";
        String asset = "www" + caminho;
        byte[] bytes;
        try (InputStream in = ctx.getAssets().open(asset)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            bytes = out.toByteArray();
        } catch (Exception e) {
            responder(s, 404, "text/plain", "nao".getBytes(StandardCharsets.UTF_8));
            return;
        }
        if (soCabeca) bytes = new byte[0];
        responder(s, 200, tipo(caminho), bytes);
    }

    private static void responder(Socket s, int codigo, String tipo, byte[] corpo) throws Exception {
        String frase = codigo == 200 ? "OK" : "ERRO";
        byte[] cabeca = ("HTTP/1.1 " + codigo + " " + frase + "\r\nContent-Type: " + tipo
                + "\r\nContent-Length: " + corpo.length
                + "\r\nConnection: close\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *\r\n\r\n")
                .getBytes(StandardCharsets.US_ASCII);
        OutputStream out = s.getOutputStream();
        out.write(cabeca);
        out.write(corpo);
        out.flush();
    }

    private static String tipo(String caminho) {
        String c = caminho.toLowerCase(Locale.ROOT);
        if (c.endsWith(".html")) return "text/html; charset=utf-8";
        if (c.endsWith(".js")) return "text/javascript; charset=utf-8";
        if (c.endsWith(".css")) return "text/css; charset=utf-8";
        if (c.endsWith(".json")) return "application/json";
        if (c.endsWith(".svg")) return "image/svg+xml";
        if (c.endsWith(".png")) return "image/png";
        if (c.endsWith(".jpg") || c.endsWith(".jpeg")) return "image/jpeg";
        if (c.endsWith(".webp")) return "image/webp";
        if (c.endsWith(".m3u8")) return "application/vnd.apple.mpegurl";
        return "application/octet-stream";
    }

    private void anunciar() {
        try {
            nsd = (NsdManager) ctx.getSystemService(Context.NSD_SERVICE);
            if (nsd == null) return;
            NsdServiceInfo info = new NsdServiceInfo();
            info.setServiceName("Click");
            info.setServiceType("_click._tcp.");
            info.setPort(porta);
            registro = new NsdManager.RegistrationListener() {
                @Override public void onServiceRegistered(NsdServiceInfo i) { }
                @Override public void onRegistrationFailed(NsdServiceInfo i, int erro) { }
                @Override public void onServiceUnregistered(NsdServiceInfo i) { }
                @Override public void onUnregistrationFailed(NsdServiceInfo i, int erro) { }
            };
            nsd.registerService(info, NsdManager.PROTOCOL_DNS_SD, registro);
        } catch (Exception ignorado) { }
    }

    private void descobrirClick(AoAchar aoAchar) {
        if (nsd == null) nsd = (NsdManager) ctx.getSystemService(Context.NSD_SERVICE);
        if (nsd == null) return;
        descoberta = new NsdManager.DiscoveryListener() {
            @Override public void onDiscoveryStarted(String tipo) { }
            @Override public void onDiscoveryStopped(String tipo) { }
            @Override public void onStartDiscoveryFailed(String tipo, int erro) { }
            @Override public void onStopDiscoveryFailed(String tipo, int erro) { }
            @Override public void onServiceLost(NsdServiceInfo info) { }
            @Override public void onServiceFound(NsdServiceInfo info) {
                if (!buscando || info.getServiceName() == null) return;
                nsd.resolveService(info, new NsdManager.ResolveListener() {
                    @Override public void onResolveFailed(NsdServiceInfo i, int erro) { }
                    @Override public void onServiceResolved(NsdServiceInfo i) {
                        if (i.getHost() == null || i.getPort() == porta && mesmoIp(i.getHost().getHostAddress())) return;
                        somar(new Aparelho(i.getServiceName(), "click", i.getHost().getHostAddress(), i.getPort(), null), aoAchar);
                    }
                });
            }
        };
        try { nsd.discoverServices("_click._tcp.", NsdManager.PROTOCOL_DNS_SD, descoberta); }
        catch (Exception ignorado) { }
    }

    private void procurarSsdp(AoAchar aoAchar) {
        DatagramSocket udp = null;
        try {
            udp = new DatagramSocket();
            udp.setSoTimeout(700);
            String busca = "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: ssdp:all\r\n\r\n";
            byte[] msg = busca.getBytes(StandardCharsets.US_ASCII);
            udp.send(new DatagramPacket(msg, msg.length, InetAddress.getByName("239.255.255.250"), 1900));
            long fim = System.currentTimeMillis() + 2500;
            byte[] buf = new byte[2048];
            while (buscando && System.currentTimeMillis() < fim) {
                DatagramPacket pacote = new DatagramPacket(buf, buf.length);
                try { udp.receive(pacote); } catch (Exception e) { continue; }
                String texto = new String(pacote.getData(), 0, pacote.getLength(), StandardCharsets.ISO_8859_1);
                String loc = cabeca(texto, "LOCATION");
                if (loc == null || !loc.startsWith("http")) continue;
                lerDispositivo(loc, aoAchar);
            }
        } catch (Exception ignorado) {
        } finally {
            if (udp != null) udp.close();
        }
    }

    private void lerDispositivo(String location, AoAchar aoAchar) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(location).openConnection();
            c.setConnectTimeout(1500);
            c.setReadTimeout(1500);
            c.setRequestProperty("User-Agent", "Click");
            InputStream in = c.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[2048];
            int n, total = 0;
            while ((n = in.read(buf)) > 0 && total < 80000) { out.write(buf, 0, n); total += n; }
            String xml = out.toString("UTF-8");
            if (!xml.contains("AVTransport")) return;
            String nome = textoTag(xml, "friendlyName");
            String controle = textoTagPerto(xml, "AVTransport", "controlURL");
            if (nome == null || controle == null) return;
            if (!controle.startsWith("http")) controle = resolver(location, controle);
            URL u = new URL(location);
            somar(new Aparelho(nome, "dlna", u.getHost(), u.getPort() > 0 ? u.getPort() : 80, controle), aoAchar);
        } catch (Exception ignorado) {
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private void somar(Aparelho ap, AoAchar aoAchar) {
        if (ap.host == null || ap.nome == null) return;
        String chave = ap.tipo + ":" + ap.host + ":" + ap.porta;
        List<Aparelho> copia;
        synchronized (achados) {
            achados.put(chave, ap);
            copia = new ArrayList<>(achados.values());
        }
        if (aoAchar != null) aoAchar.lista(copia);
    }

    private boolean mesmoIp(String host) {
        String meu = ipLocal();
        return meu != null && meu.equals(host);
    }

    private void pegarMulticast() {
        try {
            WifiManager wm = (WifiManager) ctx.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm == null) return;
            multicast = wm.createMulticastLock("click");
            multicast.setReferenceCounted(false);
            multicast.acquire();
        } catch (Exception ignorado) { }
    }

    private void soltarMulticast() {
        try { if (multicast != null && multicast.isHeld()) multicast.release(); } catch (Exception ignorado) { }
        multicast = null;
    }

    private static String ipLocal() {
        try {
            List<NetworkInterface> ifs = Collections.list(NetworkInterface.getNetworkInterfaces());
            String reserva = null;
            for (NetworkInterface ni : ifs) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (!(a instanceof Inet4Address) || a.isLoopbackAddress()) continue;
                    String ip = a.getHostAddress();
                    if (ip.startsWith("192.168.") || ip.startsWith("10.")) return ip;
                    if (reserva == null) reserva = ip;
                }
            }
            return reserva;
        } catch (Exception e) {
            return null;
        }
    }

    private static boolean post(String url, String corpo) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(2500);
            c.setReadTimeout(2500);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            byte[] b = corpo.getBytes(StandardCharsets.UTF_8);
            c.setFixedLengthStreamingMode(b.length);
            c.getOutputStream().write(b);
            return c.getResponseCode() < 400;
        } catch (Exception e) {
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static boolean postSoap(String url, String acao, String corpo) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(2500);
            c.setReadTimeout(2500);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "text/xml; charset=utf-8");
            c.setRequestProperty("SOAPAction", "\"" + acao + "\"");
            byte[] b = corpo.getBytes(StandardCharsets.UTF_8);
            c.setFixedLengthStreamingMode(b.length);
            c.getOutputStream().write(b);
            return c.getResponseCode() < 400;
        } catch (Exception e) {
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String soap(String acao, String miolo) {
        return "<?xml version=\"1.0\" encoding=\"utf-8\"?>"
                + "<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\">"
                + "<s:Body><u:" + acao + " xmlns:u=\"urn:schemas-upnp-org:service:AVTransport:1\">"
                + miolo + "</u:" + acao + "></s:Body></s:Envelope>";
    }

    private static String escapar(String s) {
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
    }

    private static String resolver(String base, String relativo) {
        try {
            return new URL(new URL(base), relativo).toString();
        } catch (Exception e) {
            return relativo;
        }
    }

    private static String cabeca(String texto, String nome) {
        String baixo = nome.toLowerCase(Locale.ROOT);
        for (String linha : texto.split("\r\n")) {
            int i = linha.indexOf(':');
            if (i > 0 && linha.substring(0, i).trim().toLowerCase(Locale.ROOT).equals(baixo)) return linha.substring(i + 1).trim();
        }
        return null;
    }

    private static String textoTag(String xml, String tag) {
        String abre = "<" + tag;
        int i = xml.toLowerCase(Locale.ROOT).indexOf(abre.toLowerCase(Locale.ROOT));
        if (i < 0) return null;
        int fim = xml.indexOf('>', i);
        int fecha = xml.toLowerCase(Locale.ROOT).indexOf("</" + tag.toLowerCase(Locale.ROOT), fim);
        if (fim < 0 || fecha < 0) return null;
        return xml.substring(fim + 1, fecha).replaceAll("<[^>]+>", "").trim();
    }

    /** controlURL do serviço cujo tipo contém a marca (AVTransport). */
    private static String textoTagPerto(String xml, String marca, String tag) {
        String baixo = xml.toLowerCase(Locale.ROOT);
        int i = baixo.indexOf(marca.toLowerCase(Locale.ROOT));
        if (i < 0) return null;
        int janelaFim = Math.min(xml.length(), i + 800);
        return textoTag(xml.substring(i, janelaFim), tag);
    }

    private static int indiceDe(byte[] dados, byte[] agulha) {
        fora: for (int i = 0; i + agulha.length <= dados.length; i++) {
            for (int j = 0; j < agulha.length; j++) if (dados[i + j] != agulha[j]) continue fora;
            return i;
        }
        return -1;
    }
}
