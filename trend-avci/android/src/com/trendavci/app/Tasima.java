package com.trendavci.app;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.util.Map;

/** Android'in kendi ağ katmanı. Yönlendirme izlenmez, çerez ve önbellek kullanılmaz. */
final class Tasima implements AgKapisi.Tasiyici {
    @Override
    public AgKapisi.Yanit gonder(String url, String yontem, Map<String, String> basliklar, byte[] govde, int sureMs, int enCok) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        long son = System.currentTimeMillis() + sureMs;
        try {
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(Math.min(sureMs, 30000));
            c.setReadTimeout(sureMs);
            c.setRequestMethod(yontem);
            for (Map.Entry<String, String> b : basliklar.entrySet()) c.setRequestProperty(b.getKey(), b.getValue());
            if (govde != null) {
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(govde.length);
                try (OutputStream o = c.getOutputStream()) {
                    o.write(govde);
                }
            }
            AgKapisi.Yanit y = new AgKapisi.Yanit();
            y.kod = c.getResponseCode();
            y.tur = bosDegil(c.getHeaderField("Content-Type"));
            y.bekle = bosDegil(c.getHeaderField("Retry-After"));
            y.konum = bosDegil(c.getHeaderField("Location"));
            InputStream in = y.kod >= 400 ? c.getErrorStream() : c.getInputStream();
            if (in != null) {
                ByteArrayOutputStream out = new ByteArrayOutputStream(Math.min(Math.max(c.getContentLength(), 8192), enCok));
                byte[] b = new byte[65536];
                for (int n; (n = in.read(b)) > 0;) {
                    if (out.size() + n > enCok) throw new Hata("TOO_BIG", "Yanıt çok büyük.");
                    if (System.currentTimeMillis() > son) throw new SocketTimeoutException();
                    out.write(b, 0, n);
                }
                y.govde = out.toByteArray();
            }
            return y;
        } catch (SocketTimeoutException e) {
            throw new Hata("TIMEOUT", "Sunucu zamanında yanıt vermedi.");
        } catch (IOException e) {
            throw new Hata("NETWORK", "Bağlantı kurulamadı. İnternetini kontrol et.");
        } finally {
            c.disconnect();
        }
    }

    private static String bosDegil(String s) { return s == null ? "" : s; }
}
