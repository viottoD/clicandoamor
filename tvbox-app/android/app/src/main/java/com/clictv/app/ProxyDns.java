package com.clictv.app;

import android.util.Log;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.IDN;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * O DNS do roteador da TV box às vezes não responde (no 4G do celular funciona).
 * Este proxy local resolve o nome em 1.1.1.1 e 8.8.8.8 e só então abre o link.
 * O WebView do app passa por aqui; o resto do aparelho não muda.
 */
public final class ProxyDns {
    private static final String TAG = "ClickDNS";
    private static final String[] SERVIDORES = {"1.1.1.1", "8.8.8.8", "1.0.0.1", "9.9.9.9"};

    private static ServerSocket servidor;
    private static int porta;
    private static final ExecutorService fila = Executors.newCachedThreadPool(r -> {
        Thread t = new Thread(r, "click-dns");
        t.setDaemon(true);
        return t;
    });
    private static final Map<String, Cache> cache = new ConcurrentHashMap<>();

    private static final class Cache {
        final List<InetAddress> ips;
        final long ate;
        Cache(List<InetAddress> ips, long ate) { this.ips = ips; this.ate = ate; }
    }

    private ProxyDns() {}

    public static synchronized boolean ativo() {
        return servidor != null && !servidor.isClosed();
    }

    public static synchronized int porta() { return ativo() ? porta : 0; }

    /** Sobe o proxy. Devolve a porta, ou 0 se não conseguiu. */
    public static synchronized int ligar() {
        if (ativo()) return porta;
        try {
            servidor = new ServerSocket();
            servidor.setReuseAddress(true);
            servidor.bind(new InetSocketAddress("127.0.0.1", 0));
            porta = servidor.getLocalPort();
            Thread t = new Thread(ProxyDns::aceitar, "click-dns-aceita");
            t.setDaemon(true);
            t.start();
            Log.i(TAG, "proxy na porta " + porta);
            return porta;
        } catch (Exception e) {
            Log.e(TAG, "não abriu o proxy", e);
            servidor = null;
            return 0;
        }
    }

    public static synchronized void parar() {
        ServerSocket s = servidor;
        servidor = null;
        porta = 0;
        if (s != null) try { s.close(); } catch (Exception ignorado) {}
    }

    private static void aceitar() {
        ServerSocket s = servidor;
        while (s != null && !s.isClosed()) {
            try {
                Socket cliente = s.accept();
                fila.execute(() -> atender(cliente));
            } catch (Exception e) {
                if (servidor == null || servidor.isClosed()) return;
            }
        }
    }

    private static void atender(Socket cliente) {
        Socket destino = null;
        try {
            cliente.setTcpNoDelay(true);
            cliente.setSoTimeout(20000);
            InputStream in = cliente.getInputStream();
            ByteArrayOutputStream cab = new ByteArrayOutputStream();
            int prev3 = 0, prev2 = 0, prev1 = 0;
            while (cab.size() < 65536) {
                int b = in.read();
                if (b < 0) { cliente.close(); return; }
                cab.write(b);
                if (prev3 == '\r' && prev2 == '\n' && prev1 == '\r' && b == '\n') break;
                if (prev1 == '\n' && b == '\n') break;
                prev3 = prev2; prev2 = prev1; prev1 = b;
            }
            String texto = cab.toString("ISO-8859-1");
            int corte = texto.indexOf("\r\n");
            if (corte < 0) corte = texto.indexOf('\n');
            if (corte < 0) { cliente.close(); return; }
            String linha = texto.substring(0, corte);
            String[] pedacos = linha.split(" ");
            if (pedacos.length < 2) { recusar(cliente, 400); return; }
            String metodo = pedacos[0];
            String alvo = pedacos[1];

            if ("CONNECT".equalsIgnoreCase(metodo)) {
                String[] hp = hostPorta(alvo, 443);
                destino = abrir(hp[0], Integer.parseInt(hp[1]));
                cliente.setSoTimeout(0);
                destino.setSoTimeout(0);
                cliente.getOutputStream().write("HTTP/1.1 200 Connection Established\r\n\r\n".getBytes("ISO-8859-1"));
                cliente.getOutputStream().flush();
                tunel(cliente, destino);
                return;
            }

            String host;
            int portaDestino = 80;
            String caminho = alvo;
            if (alvo.startsWith("http://") || alvo.startsWith("https://")) {
                boolean https = alvo.startsWith("https://");
                String resto = alvo.substring(https ? 8 : 7);
                int barra = resto.indexOf('/');
                String autoridade = barra < 0 ? resto : resto.substring(0, barra);
                caminho = barra < 0 ? "/" : resto.substring(barra);
                String[] hp = hostPorta(autoridade, https ? 443 : 80);
                host = hp[0];
                portaDestino = Integer.parseInt(hp[1]);
                if (https) {
                    // HTTPS sem CONNECT não dá para encaminhar sem quebrar o cadeado.
                    recusar(cliente, 400);
                    return;
                }
            } else {
                host = cabecalho(texto, "Host");
                if (host == null) { recusar(cliente, 400); return; }
                String[] hp = hostPorta(host, 80);
                host = hp[0];
                portaDestino = Integer.parseInt(hp[1]);
            }
            destino = abrir(host, portaDestino);
            cliente.setSoTimeout(0);
            destino.setSoTimeout(0);
            String pedido = reescrever(texto, metodo, caminho);
            destino.getOutputStream().write(pedido.getBytes("ISO-8859-1"));
            destino.getOutputStream().flush();
            tunel(cliente, destino);
        } catch (Exception e) {
            Log.w(TAG, "link não abriu: " + e.getMessage());
            recusar(cliente, 502);
            if (destino != null) try { destino.close(); } catch (Exception ignorado) {}
        }
    }

    /** Tira o endereço absoluto e pede para fechar a conexão no fim da resposta. */
    private static String reescrever(String texto, String metodo, String caminho) {
        String[] linhas = texto.split("\r\n");
        StringBuilder sb = new StringBuilder();
        sb.append(metodo).append(' ').append(caminho.isEmpty() ? "/" : caminho).append(" HTTP/1.1\r\n");
        for (int i = 1; i < linhas.length; i++) {
            String l = linhas[i];
            if (l.isEmpty()) break;
            String baixa = l.toLowerCase();
            if (baixa.startsWith("proxy-connection") || baixa.startsWith("connection:") || baixa.startsWith("proxy-authorization")) continue;
            sb.append(l).append("\r\n");
        }
        sb.append("Connection: close\r\n\r\n");
        return sb.toString();
    }

    private static String cabecalho(String texto, String nome) {
        String marca = nome.toLowerCase() + ":";
        for (String l : texto.split("\r\n")) {
            if (l.toLowerCase().startsWith(marca)) return l.substring(marca.length()).trim();
        }
        return null;
    }

    private static String[] hostPorta(String hp, int portaPadrao) {
        hp = hp.trim();
        if (hp.startsWith("[")) {
            int fim = hp.indexOf(']');
            String h = fim > 1 ? hp.substring(1, fim) : hp;
            int p = portaPadrao;
            if (fim > 0 && fim + 1 < hp.length() && hp.charAt(fim + 1) == ':') p = Integer.parseInt(hp.substring(fim + 2));
            return new String[]{h, String.valueOf(p)};
        }
        int c = hp.lastIndexOf(':');
        if (c > 0 && hp.indexOf(':') == c) return new String[]{hp.substring(0, c), hp.substring(c + 1)};
        return new String[]{hp, String.valueOf(portaPadrao)};
    }

    private static Socket abrir(String host, int portaDestino) throws Exception {
        List<InetAddress> ips = resolver(host);
        Exception ultimo = null;
        for (InetAddress ip : ips) {
            Socket s = new Socket();
            try {
                s.setTcpNoDelay(true);
                s.connect(new InetSocketAddress(ip, portaDestino), 10000);
                return s;
            } catch (Exception e) {
                ultimo = e;
                try { s.close(); } catch (Exception ignorado) {}
            }
        }
        if (ultimo != null) {
            esquecer(host);
            throw ultimo;
        }
        esquecer(host);
        throw new java.net.UnknownHostException(host);
    }

    private static void recusar(Socket cliente, int codigo) {
        try {
            if (cliente.isClosed()) return;
            String msg = "HTTP/1.1 " + codigo + " Erro\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
            cliente.getOutputStream().write(msg.getBytes("ISO-8859-1"));
            cliente.close();
        } catch (Exception ignorado) {}
    }

    private static void tunel(Socket a, Socket b) {
        Thread ida = new Thread(() -> copiar(a, b), "click-dns-ida");
        Thread volta = new Thread(() -> copiar(b, a), "click-dns-volta");
        ida.setDaemon(true);
        volta.setDaemon(true);
        ida.start();
        volta.start();
        fila.execute(() -> {
            try { ida.join(); } catch (InterruptedException ignorado) {}
            try { volta.join(); } catch (InterruptedException ignorado) {}
            try { a.close(); } catch (Exception ignorado) {}
            try { b.close(); } catch (Exception ignorado) {}
        });
    }

    private static void copiar(Socket de, Socket para) {
        try {
            byte[] buf = new byte[32768];
            InputStream in = de.getInputStream();
            OutputStream out = para.getOutputStream();
            int n;
            while ((n = in.read(buf)) >= 0) {
                out.write(buf, 0, n);
                out.flush();
            }
        } catch (Exception ignorado) {
        } finally {
            try { para.shutdownOutput(); } catch (Exception ignorado) {}
        }
    }

    /** O IP guardado não abriu. A próxima tentativa pergunta o DNS de novo. */
    static void esquecer(String host) {
        if (host == null) return;
        String nome = host.trim().toLowerCase();
        if (nome.startsWith("[") && nome.endsWith("]") && nome.length() > 2) nome = nome.substring(1, nome.length() - 1);
        cache.remove(nome);
    }

    /** Nomes resolvidos sem o DNS do roteador. */
    static List<InetAddress> resolver(String host) throws Exception {
        String nome = host == null ? "" : host.trim();
        if (nome.isEmpty()) throw new java.net.UnknownHostException(host);
        if (nome.startsWith("[") && nome.endsWith("]")) nome = nome.substring(1, nome.length() - 1);
        if (ehNumero(nome)) return Arrays.asList(InetAddress.getByName(nome));
        String chave = nome.toLowerCase();
        Cache c = cache.get(chave);
        long agora = System.currentTimeMillis();
        if (c != null && c.ate > agora) {
            if (c.ips.isEmpty()) throw new java.net.UnknownHostException(nome);
            return c.ips;
        }
        String ascii = IDN.toASCII(nome);
        byte[] consulta = pergunta(ascii);
        for (String srv : SERVIDORES) {
            try {
                byte[] resp = udp(srv, consulta);
                List<InetAddress> ips = extrairA(resp);
                if (!ips.isEmpty()) {
                    cache.put(chave, new Cache(ips, agora + 120000));
                    return ips;
                }
            } catch (Exception e) {
                Log.w(TAG, srv + " não respondeu " + nome);
            }
        }
        cache.put(chave, new Cache(new ArrayList<>(), agora + 15000));
        throw new java.net.UnknownHostException(nome);
    }

    private static boolean ehNumero(String nome) {
        if (nome.indexOf(':') >= 0) return true;
        int pontos = 0;
        for (int i = 0; i < nome.length(); i++) {
            char ch = nome.charAt(i);
            if (ch == '.') pontos++;
            else if (ch < '0' || ch > '9') return false;
        }
        return pontos == 3;
    }

    private static byte[] udp(String servidor, byte[] consulta) throws Exception {
        DatagramSocket s = new DatagramSocket();
        try {
            s.setSoTimeout(1500);
            InetAddress ip = InetAddress.getByName(servidor);
            s.send(new DatagramPacket(consulta, consulta.length, ip, 53));
            byte[] buf = new byte[2048];
            DatagramPacket resp = new DatagramPacket(buf, buf.length);
            s.receive(resp);
            return Arrays.copyOf(buf, resp.getLength());
        } finally {
            s.close();
        }
    }

    private static byte[] pergunta(String ascii) throws Exception {
        ByteArrayOutputStream q = new ByteArrayOutputStream();
        int id = (int) (System.nanoTime() & 0xffff);
        q.write(id >> 8); q.write(id);
        q.write(1); q.write(0); // recursão
        q.write(0); q.write(1); // uma pergunta
        q.write(0); q.write(0);
        q.write(0); q.write(0);
        q.write(0); q.write(0);
        for (String parte : ascii.split("\\.")) {
            byte[] b = parte.getBytes("US-ASCII");
            q.write(b.length);
            q.write(b);
        }
        q.write(0);
        q.write(0); q.write(1); // tipo A
        q.write(0); q.write(1); // classe IN
        return q.toByteArray();
    }

    private static List<InetAddress> extrairA(byte[] msg) {
        List<InetAddress> ips = new ArrayList<>();
        try {
            if (msg.length < 12) return ips;
            if ((msg[3] & 0x0f) != 0) return ips; // erro do servidor
            int perguntas = u16(msg, 4);
            int respostas = u16(msg, 6);
            int pos = 12;
            for (int i = 0; i < perguntas && pos < msg.length; i++) pos = pularNome(msg, pos) + 4;
            for (int i = 0; i < respostas && pos + 10 < msg.length; i++) {
                pos = pularNome(msg, pos);
                int tipo = u16(msg, pos);
                int tam = u16(msg, pos + 8);
                pos += 10;
                if (tipo == 1 && tam == 4 && pos + 4 <= msg.length) {
                    byte[] ip = Arrays.copyOfRange(msg, pos, pos + 4);
                    ips.add(Inet4Address.getByAddress(ip));
                }
                pos += tam;
            }
        } catch (Exception ignorado) {}
        return ips;
    }

    private static int u16(byte[] m, int i) {
        return ((m[i] & 0xff) << 8) | (m[i + 1] & 0xff);
    }

    private static int pularNome(byte[] m, int pos) {
        while (pos < m.length) {
            int n = m[pos] & 0xff;
            if (n == 0) return pos + 1;
            if ((n & 0xc0) == 0xc0) return pos + 2;
            pos += 1 + n;
        }
        return pos;
    }
}
