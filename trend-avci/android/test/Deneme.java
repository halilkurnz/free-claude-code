package com.trendavci.app;

import java.io.File;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import org.json.JSONObject;

/** Telefon gerekmeden çalışan bölümlerin denemesi. test/android.test.mjs çalıştırır. */
public final class Deneme {
    static int sayi;

    interface Is { void yap() throws Exception; }

    static void dogru(boolean b, String ad) {
        sayi++;
        if (!b) throw new AssertionError(ad);
    }

    static void hata(String kod, Is is) throws Exception {
        sayi++;
        try {
            is.yap();
        } catch (Hata h) {
            if (h.kod.equals(kod)) return;
            throw new AssertionError(kod + " beklenirken " + h.kod);
        }
        throw new AssertionError(kod + " beklenirken hata olmadı");
    }

    static String hex(byte[] b) {
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format("%02x", x));
        return s.toString();
    }

    static byte[] b(String s) { return s.getBytes(StandardCharsets.UTF_8); }

    public static void main(String[] a) throws Exception {
        if (a.length > 0) {
            System.out.println(String.join(" ", AgKapisi.HOSTLAR));
            for (Map.Entry<String, String[]> e : AgKapisi.YETKI.entrySet()) System.out.println(e.getKey() + " " + String.join(" ", Arrays.toString(e.getValue())));
            return;
        }
        // RFC 7914 örnekleri
        dogru(hex(Scrypt.hash(b(""), b(""), 16, 1, 1, 64)).startsWith("77d6576238657b203b19ca42c18a0497"), "scrypt 1");
        dogru(hex(Scrypt.hash(b("password"), b("NaCl"), 1024, 8, 16, 64)).equals("fdbabe1c9d3472007856e7190d01e9fe7c6ad7cbc8237830e77376634b3731622eaf30d92e22a3886ff109279d9830dac727afb94a83ee6d8360cbdfa2cc0640"), "scrypt 2");
        dogru(hex(Scrypt.hash(b("pleaseletmein"), b("SodiumChloride"), 16384, 8, 1, 64)).startsWith("7023bdcb3afd7348461c06cd81fd38eb"), "scrypt 3");
        kasa();
        ag();
        System.out.println("tamam " + sayi);
    }

    static final long[] SAAT = {1_000_000};

    static Kasa kasa(File dir, int n) {
        return new Kasa(dir, new Kasa.Koruyucu() {
            // Android Keystore gibi: başka anahtarla sarılan veri açılmaz.
            public byte[] koru(byte[] v) { byte[] o = Arrays.copyOf(v, v.length + 1); o[v.length] = (byte) n; return cevir(o); }
            public byte[] coz(byte[] v) throws Exception {
                byte[] o = cevir(v);
                if (o[o.length - 1] != n) throw new Exception("başka cihaz");
                return Arrays.copyOf(o, o.length - 1);
            }
            byte[] cevir(byte[] v) { byte[] o = v.clone(); for (int i = 0; i < o.length; i++) o[i] ^= (byte) (n * 11); return o; }
        }, () -> SAAT[0]);
    }

    static void kasa() throws Exception {
        File dir = Files.createTempDirectory("kasa").toFile();
        Kasa k = kasa(dir, 7);
        hata("LOCKED", () -> kasa(dir, 7).al("settings"));
        dogru(k.basla().getBoolean("unlocked"), "ilk açılış");
        k.koy("settings", "gizli-deger");
        k.anahtarKoy("gemini", "anahtar-degeri", null);
        for (File f : dir.listFiles()) dogru(!new String(Files.readAllBytes(f.toPath()), StandardCharsets.ISO_8859_1).matches("(?s).*(gizli-deger|anahtar-degeri).*"), "şifreli");
        dogru(k.anahtarAdlari().toString().equals("{\"gemini\":true}"), "anahtar değeri verilmez");
        hata("BAD_KEY", () -> k.koy("baska", "x"));
        hata("BAD_KEY", () -> k.anahtarKoy("baska", "xxxxx", null));
        hata("BAD_SECRET", () -> k.anahtarKoy("gemini", "abc\r\nx: y", null));
        k.kilitle();
        Kasa baskaCihaz = kasa(dir, 9);
        hata("WRONG_DEVICE", baskaCihaz::basla);
        Kasa k2 = kasa(dir, 7);
        k2.basla();
        dogru("gizli-deger".equals(k2.al("settings")), "yeniden açma");
        hata("WEAK_PASSWORD", () -> k2.parolaKoy("kisa"));
        k2.parolaKoy("uzun bir parola");
        k2.kilitle();
        Kasa k3 = kasa(dir, 7);
        dogru(!k3.basla().getBoolean("unlocked"), "parola istenmeli");
        for (int i = 0; i < 5; i++) hata("BAD_PASSWORD", () -> k3.kilitAc("yanlış parola"));
        hata("TOO_MANY", () -> k3.kilitAc("uzun bir parola"));
        hata("TOO_MANY", () -> kasa(dir, 7).kilitAc("uzun bir parola"));
        SAAT[0] += 30_001;
        dogru(k3.kilitAc("uzun bir parola").getBoolean("unlocked"), "doğru parola");
        dogru(k3.durum().getInt("failedAttempts") == 0, "sayaç sıfırlanır");
        k3.parolaDegistir("uzun bir parola", "yepyeni parola");
        k3.parolaKaldir("yepyeni parola");
        k3.kilitle();
        dogru(k3.basla().getBoolean("passwordless") && "gizli-deger".equals(k3.al("settings")), "parola kaldırma");
        k3.adresEkle("https://ornek.com");
        k3.anahtarKoy("agent-abcd", "ajan-anahtari", "https://ornek.com");
        k3.adresSil("https://ornek.com");
        dogru(k3.anahtar("agent-abcd") == null, "adres silinince anahtarı da silinir");
        k3.kilitle();
        File veri = new File(dir, "data.bin");
        byte[] x = Files.readAllBytes(veri.toPath());
        x[x.length - 20] ^= 1;
        Files.write(veri.toPath(), x);
        hata("CORRUPT", k3::basla);
        dogru(!k3.sifirla().getBoolean("exists"), "sıfırlama");
    }

    static String ip = "8.8.8.8";
    static final List<String> GIDEN = new ArrayList<>();
    static final List<AgKapisi.Yanit> SIRA = new ArrayList<>();

    static AgKapisi.Yanit yanit(int kod, String konum) {
        AgKapisi.Yanit y = new AgKapisi.Yanit();
        y.kod = kod;
        y.konum = konum;
        y.govde = b("merhaba");
        return y;
    }

    static JSONObject istek(String url, String yetki) throws Exception { return new JSONObject().put("url", url).put("auth", yetki); }

    static void ag() throws Exception {
        Kasa k = kasa(Files.createTempDirectory("ag").toFile(), 3);
        AgKapisi g = new AgKapisi(k, (url, yontem, bas, govde, sure, enCok) -> {
            GIDEN.add(yontem + " " + url + " " + bas + " " + (govde == null ? "" : new String(govde, StandardCharsets.UTF_8)));
            return SIRA.isEmpty() ? yanit(200, "") : SIRA.remove(0);
        }, h -> new InetAddress[] {InetAddress.getByName(ip)}, (govde, tur) -> "/__yanit/1");
        hata("LOCKED", () -> g.getir(istek("https://news.google.com/", "")));
        k.basla();
        k.anahtarKoy("gemini", "GIZLI1", null);
        k.anahtarKoy("pixabay", "GIZLI2", null);
        dogru(g.getir(istek("https://news.google.com/rss?q=a", "")).getString("body").equals("merhaba"), "izinli adres");
        for (String u : new String[] {"https://ornek.com/", "https://news.google.com:8443/", "https://news.google.com.ornek.com/", "https://a.wikipedia.org.ornek.com/", "http://127.0.0.1:8880/"}) hata("NOT_ALLOWED", () -> g.getir(istek(u, "")));
        for (String u : new String[] {"http://news.google.com/", "file:///data/data/x", "content://x/1", "javascript:1"}) hata("INSECURE", () -> g.getir(istek(u, "")));
        for (String u : new String[] {"https://a@news.google.com/", "https://news.google.com./", "https://news.google.com\\@ornek.com/", "https://www.googleapis.com/youtube/../drive", "https://www.googleapis.com/youtube/%2e%2E/drive", "https://news.google.com/ x"}) hata("BAD_URL", () -> g.getir(istek(u, "")));
        for (String s : new String[] {"127.0.0.1", "10.0.0.1", "192.168.1.1", "172.20.0.1", "169.254.169.254", "100.64.1.1", "0.0.0.0", "224.0.0.1", "::1", "fe80::1", "fd00::1", "::ffff:10.0.0.1", "2002:a00:1::", "2001:db8::1"}) {
            ip = s;
            hata("PRIVATE", () -> g.getir(istek("https://news.google.com/", "")));
        }
        ip = "2a00:1450:4001:80e::200e";
        g.getir(istek("https://news.google.com/", ""));
        ip = "8.8.8.8";
        // Anahtar yalnız kendi adresine gider.
        g.getir(istek("https://generativelanguage.googleapis.com/v1", "gemini"));
        dogru(GIDEN.get(GIDEN.size() - 1).contains("x-goog-api-key=GIZLI1"), "gemini anahtarı");
        hata("BAD_AUTH", () -> g.getir(istek("https://news.google.com/", "gemini")));
        hata("BAD_AUTH", () -> g.getir(istek("https://www.googleapis.com/drive/v3", "youtube")));
        hata("NO_KEY", () -> g.getir(istek("https://api.groq.com/x", "groq")));
        g.getir(istek("https://pixabay.com/api/?q=a", "pixabay"));
        dogru(GIDEN.get(GIDEN.size() - 1).contains("/api/?q=a&key=GIZLI2 "), "pixabay anahtarı");
        // Yönlendirme yeniden denetlenir, anahtar başka adrese taşınmaz.
        SIRA.add(yanit(302, "https://ornek.com/"));
        hata("NOT_ALLOWED", () -> g.getir(istek("https://news.google.com/", "")));
        SIRA.add(yanit(302, "http://127.0.0.1/"));
        hata("NOT_ALLOWED", () -> g.getir(istek("https://news.google.com/", "")));
        SIRA.add(yanit(302, "https://i.ytimg.com/a"));
        g.getir(istek("https://generativelanguage.googleapis.com/v1", "gemini"));
        dogru(GIDEN.get(GIDEN.size() - 1).startsWith("GET https://i.ytimg.com/a") && !GIDEN.get(GIDEN.size() - 1).contains("GIZLI"), "yönlendirmede anahtar yok");
        SIRA.add(yanit(307, "https://i.ytimg.com/a"));
        hata("REDIRECT", () -> g.getir(istek("https://api.groq.com/x", "").put("method", "POST")));
        for (int i = 0; i < 5; i++) SIRA.add(yanit(302, "https://news.google.com/x"));
        hata("REDIRECT", () -> g.getir(istek("https://news.google.com/", "")));
        // Başlıklar ve boyutlar
        g.getir(istek("https://news.google.com/", "").put("headers", new JSONObject().put("Cookie", "x").put("Accept", "a/b").put("Authorization", "x")));
        dogru(GIDEN.get(GIDEN.size() - 1).contains("accept=a/b") && !GIDEN.get(GIDEN.size() - 1).toLowerCase().matches(".*(cookie|authorization).*"), "başlık süzgeci");
        char[] cok = new char[3 * 1024 * 1024];
        Arrays.fill(cok, 'a');
        hata("TOO_BIG", () -> g.getir(istek("https://openrouter.ai/api/x", "").put("method", "POST").put("body", new String(cok))));
        dogru(g.getir(istek("https://i.ytimg.com/a", "").put("as", "base64").put("direct", true)).getString("bodyUrl").equals("/__yanit/1"), "doğrudan yanıt");
        dogru(g.getir(istek("https://i.ytimg.com/a", "").put("as", "base64")).getString("body").equals("bWVyaGFiYQ=="), "base64 yanıt");
        // Onaylı adresler
        hata("PRIVATE", () -> AgKapisi.onaylanabilir("https://192.168.1.5/v1"));
        hata("BAD_URL", () -> AgKapisi.onaylanabilir("https://0x7f.1/"));
        hata("BAD_URL", () -> AgKapisi.onaylanabilir("https://2130706433/"));
        dogru(AgKapisi.onaylanabilir("https://Ajan.Ornek.com/v1/x?y").equals("https://ajan.ornek.com"), "kaynak");
        k.adresEkle("https://ajan.ornek.com");
        k.anahtarKoy("agent-abcd", "GIZLI3", "https://ajan.ornek.com");
        g.getir(istek("https://ajan.ornek.com/v1", "agent-abcd"));
        dogru(GIDEN.get(GIDEN.size() - 1).contains("Bearer GIZLI3"), "ajan anahtarı");
        g.getir(istek("https://news.google.com/", "agent-abcd"));
        dogru(!GIDEN.get(GIDEN.size() - 1).contains("GIZLI"), "ajan anahtarı başka yere gitmez");
        ip = "10.0.0.1";
        hata("PRIVATE", () -> g.getir(istek("https://ajan.ornek.com/v1", "agent-abcd")));
        ip = "8.8.8.8";
        g.getir(new JSONObject("{\"url\":\"https://api.groq.com/x\",\"method\":\"POST\",\"form\":[{\"name\":\"a\\\"\\r\\nb\",\"value\":\"1\"},{\"name\":\"file\",\"filename\":\"s.wav\",\"type\":\"audio/wav\",\"base64\":\"bWVyaGFiYQ==\"}]}"));
        String f = GIDEN.get(GIDEN.size() - 1);
        dogru(f.contains("name=\"a___b\"") && f.contains("filename=\"s.wav\"") && f.contains("merhaba"), "form");
    }
}
