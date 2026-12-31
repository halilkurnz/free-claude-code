package com.trendavci.app;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Base64;
import java.util.Collections;
import java.util.List;
import org.json.JSONObject;

/**
 * Gerçek Android üzerinde, ekran gerektirmeyen bölümlerin denemesi. Yalnız DENEME_APK=1 ile derlenen dosyada bulunur:
 *   adb shell am instrument -w com.trendavci.app/.CihazDenemesi   (tek bölüm için: -e yalniz sesi)
 */
public final class CihazDenemesi extends Instrumentation {
    private final StringBuilder rapor = new StringBuilder("\n");
    private boolean hepsi = true;
    private String yalniz;

    interface Is { String yap() throws Exception; }

    @Override public void onCreate(Bundle b) { super.onCreate(b); yalniz = b == null ? null : b.getString("yalniz"); start(); }

    private void dene(String ad, Is is) {
        if (yalniz != null && !ad.contains(yalniz)) return;
        String s;
        try {
            s = "tamam " + is.yap();
        } catch (Throwable t) {
            hepsi = false;
            s = "HATA " + android.util.Log.getStackTraceString(t);
        }
        rapor.append(ad).append(": ").append(s).append('\n');
    }

    private static void dogru(boolean b, String ad) { if (!b) throw new AssertionError(ad); }

    private static String b64(String s) { return Base64.getEncoder().encodeToString(s.getBytes(StandardCharsets.UTF_8)); }

    private static String oku(Context c, Dosyalar.Kayit k) throws Exception {
        try (ParcelFileDescriptor p = c.getContentResolver().openFileDescriptor(k.uri, "r"); FileInputStream in = new FileInputStream(p.getFileDescriptor())) {
            byte[] b = new byte[100];
            int n = in.read(b);
            return new String(b, 0, Math.max(n, 0), StandardCharsets.UTF_8);
        }
    }

    @Override public void onStart() {
        Context c = getTargetContext();
        dene("kasa (Android Keystore)", () -> {
            File d = new File(c.getCacheDir(), "deneme-kasa-" + System.nanoTime());
            Kasa k = new Kasa(d, new AnahtarDeposu(), System::currentTimeMillis);
            k.basla();
            k.koy("settings", "gizli");
            k.kilitle();
            for (File f : d.listFiles()) dogru(!new String(Files.readAllBytes(f.toPath()), StandardCharsets.ISO_8859_1).contains("gizli"), "şifreli");
            Kasa k2 = new Kasa(d, new AnahtarDeposu(), System::currentTimeMillis);
            k2.basla();
            dogru("gizli".equals(k2.al("settings")), "yeniden açılmalı");
            long t = System.currentTimeMillis();
            k2.parolaKoy("uzun bir parola");
            t = System.currentTimeMillis() - t;
            k2.kilitle();
            try {
                k2.kilitAc("yanlış parola");
                throw new AssertionError("yanlış parola kabul edildi");
            } catch (Hata h) {
                dogru(h.kod.equals("BAD_PASSWORD"), h.kod);
            }
            k2.kilitAc("uzun bir parola");
            dogru("gizli".equals(k2.al("settings")), "parolayla açılmalı");
            k2.sifirla();
            return "(parola " + t + " ms)";
        });
        dene("dosyalar (MediaStore)", () -> {
            Dosyalar d = new Dosyalar(c);
            String ad = "Deneme: gökyüzü/mavi? " + System.nanoTime();
            JSONObject kl = d.klasor(ad);
            StringBuilder adlar = new StringBuilder();
            String yol = "";
            for (String uz : new String[] {".mp4", ".srt", ".txt", ".wav"}) {
                String id = d.basla(ad + uz, kl.getString("id")).getString("id");
                d.yaz(id, b64("merhaba dünya"), -1);
                d.yaz(id, b64("M"), 0);
                JSONObject s = d.bitir(id);
                yol = s.getString("path");
                dogru(s.getString("name").endsWith(uz), s.getString("name"));
                adlar.append(s.getString("name")).append(" | ");
            }
            List<Dosyalar.Kayit> l = d.bul(kl.getString("path"));
            dogru(l.size() == 4, "klasörde " + l.size());
            dogru(d.bul(yol).size() == 1 && oku(c, d.bul(yol).get(0)).equals("Merhaba dünya"), "içerik: " + oku(c, d.bul(yol).get(0)));
            dogru(d.klasor(ad).getString("name").endsWith("(2)"), "aynı adda ikinci klasör");
            dogru(d.bul("Download/").isEmpty() && d.bul("Download/TrendAvci/../").isEmpty() && d.bul("content://media/external/images/1").isEmpty() && d.bul("/sdcard/x").isEmpty(), "dışarısı kapalı");
            String yarim = d.basla("yarım.mp4", "").getString("id");
            d.birak(yarim);
            try {
                d.basla("kotu.apk", "");
                throw new AssertionError("apk yazılabildi");
            } catch (Hata h) {
                dogru(h.kod.equals("BAD_TYPE"), h.kod);
            }
            d.sil(l);
            dogru(d.bul(kl.getString("path")).isEmpty(), "silinmeli");
            return adlar + kl.getString("path");
        });
        dene("bağlantı", () -> {
            try (ServerSocket s = new ServerSocket(0)) {
                Thread t = new Thread(() -> {
                    try (Socket x = s.accept()) {
                        InputStream in = x.getInputStream();
                        StringBuilder g = new StringBuilder();
                        while (!g.toString().endsWith("govde")) g.append((char) in.read());
                        boolean iyi = g.toString().startsWith("POST /v1") && g.toString().toLowerCase().contains("x-deneme: 1");
                        x.getOutputStream().write(((iyi ? "HTTP/1.1 302 X" : "HTTP/1.1 500 X") + "\r\nLocation: http://127.0.0.1/baska\r\nContent-Length: 2\r\n\r\nok").getBytes(StandardCharsets.UTF_8));
                    } catch (Exception e) {
                        // aşağıdaki denetim yakalar
                    }
                });
                t.start();
                AgKapisi.Yanit y = new Tasima().gonder("http://127.0.0.1:" + s.getLocalPort() + "/v1", "POST", Collections.singletonMap("x-deneme", "1"), "govde".getBytes(StandardCharsets.UTF_8), 60000, 1000);
                dogru(y.kod == 302 && y.konum.endsWith("/baska"), "yanıt " + y.kod);
            }
            try {
                new Tasima().gonder("http://10.0.2.2:1/", "GET", Collections.emptyMap(), null, 5000, 1000);
                throw new AssertionError("şifresiz bağlantı açıldı");
            } catch (Hata h) {
                return "(şifresiz bağlantı reddedildi)";
            }
        });
        dene("telefon sesi", () -> {
            Konusma k = new Konusma(c);
            k.beklemeSayisi = 400;
            org.json.JSONArray l = k.liste().getJSONArray("voices");
            String ilk = l.length() == 0 ? "" : l.getJSONObject(0).toString();
            String tr = "";
            for (int i = 0; i < l.length(); i++) if (l.getJSONObject(i).getString("lang").startsWith("tr")) tr = l.getJSONObject(i).toString();
            dogru(l.length() > 0, "ses yok");
            byte[] wav = Base64.getDecoder().decode(k.oku("Merhaba, this is a test.", l.getJSONObject(0).getString("id"), 1, 1).getString("base64"));
            k.kapat();
            dogru(new String(wav, 0, 4, StandardCharsets.US_ASCII).equals("RIFF"), "wav değil");
            return l.length() + " ses, wav " + wav.length + " bayt, ilk " + ilk + ", tr " + tr;
        });
        Bundle b = new Bundle();
        b.putString(Instrumentation.REPORT_KEY_STREAMRESULT, rapor + (hepsi ? "HEPSİ GEÇTİ" : "HATA VAR") + "\n");
        finish(hepsi ? Activity.RESULT_OK : Activity.RESULT_CANCELED, b);
    }
}
