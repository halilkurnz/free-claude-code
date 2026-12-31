package com.trendavci.app;

import java.io.ByteArrayOutputStream;
import java.net.InetAddress;
import java.net.URL;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/** Uygulamanın internete açılan tek kapısı; kuralları desktop/core/netguard.js ile aynıdır (test/android.test.mjs karşılaştırır). */
final class AgKapisi {
    static final class Yanit {
        int kod;
        String tur = "";
        String bekle = "";
        String konum = "";
        byte[] govde = new byte[0];
    }

    interface Tasiyici { Yanit gonder(String url, String yontem, Map<String, String> basliklar, byte[] govde, int sureMs, int enCok) throws Exception; }

    interface Cozucu { InetAddress[] coz(String host) throws UnknownHostException; }

    /** Büyük dosyalar köprüden metin olarak geçirilmez; arayüz bunları tek kullanımlık bir adresten okur. */
    interface Depo { String koy(byte[] govde, String tur); }

    static final Set<String> HOSTLAR = new HashSet<>(Arrays.asList(
        "www.googleapis.com", "generativelanguage.googleapis.com", "news.google.com", "trends.google.com", "i.ytimg.com", "wikimedia.org",
        "commons.wikimedia.org", "upload.wikimedia.org", "hn.algolia.com", "www.youtube.com", "www.tiktok.com", "vimeo.com",
        "api.dailymotion.com", "s1.dmcdn.net", "s2.dmcdn.net", "sepiasearch.org", "archive.org", "www.bing.com", "mastodon.social",
        "lemmy.world", "rss.marketingtools.apple.com", "www.trthaber.com", "www.aa.com.tr", "www.ntv.com.tr", "www.hurriyet.com.tr",
        "www.sozcu.com.tr", "rss.dw.com", "tr.euronews.com", "www.webtekno.com", "speech.googleapis.com", "texttospeech.googleapis.com",
        "api.elevenlabs.io", "api.pexels.com", "images.pexels.com", "videos.pexels.com", "pixabay.com", "cdn.pixabay.com", "api.groq.com",
        "openrouter.ai", "api.openai.com", "api.anthropic.com", "api.openverse.org", "cdn.freesound.org", "images-api.nasa.gov",
        "images-assets.nasa.gov", "api.artic.edu", "www.artic.edu", "api.cartesia.ai", "gen.pollinations.ai"));
    private static final Pattern DESEN = Pattern.compile(
        "([a-z0-9-]{1,40}\\.){1,3}jamendo\\.com|[a-z0-9]{3,30}\\.tts\\.speech\\.microsoft\\.com|[a-z]{2,3}(-[a-z]{2,8})?\\.wikipedia\\.org");
    private static final Pattern AZURE = Pattern.compile("[a-z0-9]{3,30}\\.tts\\.speech\\.microsoft\\.com");
    private static final Pattern URL_BICIMI = Pattern.compile("(https?)://([a-z0-9.-]{1,253}|\\[::1\\])(?::([0-9]{1,5}))?([/?][^#]*)?(?:#.*)?", Pattern.CASE_INSENSITIVE);

    // ad -> {host, yol başlangıcı, başlık (ya da "?ad"), ön ek}
    static final Map<String, String[]> YETKI = new LinkedHashMap<>();
    static {
        YETKI.put("youtube", new String[] {"www.googleapis.com", "/youtube/", "x-goog-api-key", ""});
        YETKI.put("speech", new String[] {"speech.googleapis.com", "/v1/speech", "x-goog-api-key", ""});
        YETKI.put("gemini", new String[] {"generativelanguage.googleapis.com", "/", "x-goog-api-key", ""});
        YETKI.put("groq", new String[] {"api.groq.com", "/", "authorization", "Bearer "});
        YETKI.put("openrouter", new String[] {"openrouter.ai", "/api/", "authorization", "Bearer "});
        YETKI.put("openai", new String[] {"api.openai.com", "/", "authorization", "Bearer "});
        YETKI.put("anthropic", new String[] {"api.anthropic.com", "/", "x-api-key", ""});
        YETKI.put("googletts", new String[] {"texttospeech.googleapis.com", "/v1/", "x-goog-api-key", ""});
        YETKI.put("elevenlabs", new String[] {"api.elevenlabs.io", "/", "xi-api-key", ""});
        YETKI.put("cartesia", new String[] {"api.cartesia.ai", "/", "authorization", "Bearer "});
        YETKI.put("azure", new String[] {null, "/cognitiveservices/", "ocp-apim-subscription-key", ""});
        YETKI.put("pollinations", new String[] {"gen.pollinations.ai", "/", "authorization", "Bearer "});
        YETKI.put("pexels", new String[] {"api.pexels.com", "/", "authorization", ""});
        YETKI.put("pixabay", new String[] {"pixabay.com", "/api/", "?key", ""});
    }

    private static final Set<String> BASLIKLAR = new HashSet<>(Arrays.asList("content-type", "accept", "accept-language"));
    private static final Set<String> SES_HOSTLARI = new HashSet<>(Arrays.asList("generativelanguage.googleapis.com", "speech.googleapis.com", "api.groq.com"));
    private static final int EN_BUYUK_GOVDE = 2 * 1024 * 1024;
    private static final int EN_BUYUK_SES = 24 * 1024 * 1024;
    static final int EN_BUYUK_YANIT = 40 * 1024 * 1024;

    private final Kasa kasa;
    private final Tasiyici tasiyici;
    private final Cozucu cozucu;
    private final Depo depo;

    AgKapisi(Kasa kasa, Tasiyici tasiyici, Cozucu cozucu, Depo depo) {
        this.kasa = kasa;
        this.tasiyici = tasiyici;
        this.cozucu = cozucu;
        this.depo = depo;
    }

    static final class Adres {
        String sema;
        String host;
        int port;
        String yol;

        boolean yerel() { return host.equals("127.0.0.1") || host.equals("localhost") || host.equals("[::1]"); }

        boolean olaganPort() { return port == (sema.equals("https") ? 443 : 80); }

        String kaynak() { return sema + "://" + host + (olaganPort() ? "" : ":" + port); }

        String metin() { return kaynak() + yol; }

        // Yol karşılaştırması sorgudan önceki bölümle yapılır.
        String yalnizYol() { return yol.split("\\?", 2)[0]; }
    }

    static Adres coz(String ham) throws Hata {
        if (ham.length() > 4000 || !ham.matches("[\\x21-\\x7e]+") || ham.indexOf('\\') >= 0) throw new Hata("BAD_URL", "Geçersiz adres.");
        Matcher m = URL_BICIMI.matcher(ham);
        if (!m.matches()) {
            if (!ham.toLowerCase(Locale.ROOT).startsWith("http")) throw new Hata("INSECURE", "Yalnızca şifreli (https) bağlantıya izin var.");
            throw new Hata("BAD_URL", "Geçersiz adres.");
        }
        Adres a = new Adres();
        a.sema = m.group(1).toLowerCase(Locale.ROOT);
        a.host = m.group(2).toLowerCase(Locale.ROOT);
        a.port = m.group(3) == null ? (a.sema.equals("https") ? 443 : 80) : Integer.parseInt(m.group(3));
        a.yol = m.group(4) == null ? "/" : m.group(4).startsWith("?") ? "/" + m.group(4) : m.group(4);
        if (a.port < 1 || a.port > 65535 || a.host.endsWith(".") || a.host.startsWith(".") || a.host.contains("..")) throw new Hata("BAD_URL", "Geçersiz adres.");
        // Sayıyla biten adres yalnız olağan IPv4 yazımıyla olabilir ("0x7f.1", "2130706433" gibi gizli yazımlar değil).
        if (a.host.matches("(.*\\.)?([0-9]+|0x[0-9a-f]*)") && !a.host.matches("((25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])(\\.(?!$)|$)){4}")) throw new Hata("BAD_URL", "Geçersiz adres.");
        // "/v1/../gizli" gibi yollar anahtar kuralını atlatmasın.
        String yol = a.yalnizYol().toLowerCase(Locale.ROOT).replace("%2e", ".");
        if (yol.contains("/../") || yol.endsWith("/..") || yol.contains("/./")) throw new Hata("BAD_URL", "Geçersiz adres.");
        if (a.sema.equals("http") && !a.yerel()) throw new Hata("INSECURE", "Yalnızca şifreli (https) bağlantıya izin var.");
        return a;
    }

    /** true: herkese açık olmayan (yerel, özel, ayrılmış) adres. */
    static boolean ozel(InetAddress adres) {
        byte[] b = adres.getAddress();
        if (b.length == 4) {
            int x = b[0] & 255;
            int y = b[1] & 255;
            int z = b[2] & 255;
            return x == 0 || x == 10 || x == 127 || x >= 224 || (x == 100 && y >= 64 && y <= 127) || (x == 169 && y == 254)
                || (x == 172 && y >= 16 && y <= 31) || (x == 192 && y == 168) || (x == 192 && y == 0 && (z == 0 || z == 2))
                || (x == 198 && (y == 18 || y == 19)) || (x == 198 && y == 51 && z == 100) || (x == 203 && y == 0 && z == 113);
        }
        int ilk = (b[0] & 255) << 8 | (b[1] & 255);
        // Yalnız 2000::/3 herkese açıktır; belge (2001:db8) ve 6to4 (2002) dışarıda.
        return (ilk & 0xe000) != 0x2000 || ilk == 0x2002 || (ilk == 0x2001 && (b[2] & 255) == 0x0d && (b[3] & 255) == 0xb8);
    }

    /** Kullanıcının onaylayabileceği kaynak. */
    static String onaylanabilir(String ham) throws Hata {
        Adres a = coz(ham);
        if (!a.yerel() && a.host.matches("[0-9.]+")) {
            try {
                if (ozel(InetAddress.getByName(a.host))) throw new Hata("PRIVATE", "Ev veya iş ağındaki adreslere izin verilmiyor.");
            } catch (UnknownHostException e) {
                throw new Hata("BAD_URL", "Geçersiz adres.");
            }
        }
        return a.kaynak();
    }

    private void adresDenetle(Adres a, List<String> onayli) throws Hata {
        boolean onay = onayli.contains(a.kaynak());
        boolean hazir = a.sema.equals("https") && a.olaganPort() && (HOSTLAR.contains(a.host) || DESEN.matcher(a.host).matches());
        if (!onay && !hazir) throw new Hata("NOT_ALLOWED", "Bu adrese izin verilmedi: " + a.host);
        if (onay && a.yerel()) return;
        InetAddress[] liste;
        try {
            liste = cozucu.coz(a.host);
        } catch (UnknownHostException e) {
            throw new Hata("OFFLINE", "İnternet bağlantısı kurulamadı.");
        }
        if (liste.length == 0) throw new Hata("OFFLINE", "İnternet bağlantısı kurulamadı.");
        for (InetAddress x : liste) if (ozel(x)) throw new Hata("PRIVATE", "Yerel ağ adreslerine istek engellendi.");
    }

    private String yetkiEkle(Adres a, Map<String, String> basliklar, String yetki) throws Exception {
        if (yetki.isEmpty()) return a.metin();
        if (yetki.equals("custom") || Kasa.AJAN.matcher(yetki).matches()) {
            String[] s = kasa.anahtar(yetki);
            if (s != null && a.kaynak().equals(s[1])) basliklar.put("authorization", "Bearer " + s[0]);
            return a.metin();
        }
        String[] k = YETKI.get(yetki);
        if (k == null) throw new Hata("BAD_AUTH", "Bilinmeyen anahtar türü.");
        boolean host = k[0] == null ? AZURE.matcher(a.host).matches() : k[0].equals(a.host);
        if (!host || !a.sema.equals("https") || !a.olaganPort() || !a.yalnizYol().startsWith(k[1])) throw new Hata("BAD_AUTH", "Anahtar bu adrese gönderilemez.");
        String[] s = kasa.anahtar(yetki);
        if (s == null) throw new Hata("NO_KEY", "\"" + yetki + "\" anahtarı kayıtlı değil. Ayarlar bölümünden ekle.");
        if (k[2].startsWith("?")) {
            return a.metin() + (a.yol.contains("?") ? "&" : "?") + k[2].substring(1) + "=" + java.net.URLEncoder.encode(s[0], "UTF-8");
        }
        basliklar.put(k[2], k[3] + s[0]);
        if (yetki.equals("anthropic")) basliklar.put("anthropic-version", "2023-06-01");
        if (yetki.equals("cartesia")) basliklar.put("cartesia-version", "2026-08-14");
        if (yetki.equals("azure")) basliklar.put("x-microsoft-outputformat", "riff-24khz-16bit-mono-pcm");
        return a.metin();
    }

    private static String guvenli(String s) {
        String t = s.replaceAll("[\\r\\n\"\\\\]", "_");
        return t.length() > 100 ? t.substring(0, 100) : t;
    }

    private static byte[] form(JSONArray alanlar, String sinir) throws Exception {
        if (alanlar.length() > 12) throw new Hata("BAD_PARAM", "Geçersiz istek.");
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (int i = 0; i < alanlar.length(); i++) {
            JSONObject f = alanlar.getJSONObject(i);
            boolean dosya = f.has("base64");
            out.write(("--" + sinir + "\r\ncontent-disposition: form-data; name=\"" + guvenli(f.optString("name")) + "\""
                + (dosya ? "; filename=\"" + guvenli(f.optString("filename")) + "\"\r\ncontent-type: " + guvenli(f.optString("type")) : "")
                + "\r\n\r\n").getBytes(StandardCharsets.UTF_8));
            out.write(dosya ? Base64.getDecoder().decode(f.getString("base64")) : f.optString("value").getBytes(StandardCharsets.UTF_8));
            out.write("\r\n".getBytes(StandardCharsets.UTF_8));
        }
        out.write(("--" + sinir + "--\r\n").getBytes(StandardCharsets.UTF_8));
        return out.toByteArray();
    }

    JSONObject getir(JSONObject istek) throws Exception {
        kasa.acikOlmali();
        boolean post = "POST".equals(istek.optString("method"));
        Map<String, String> temiz = new LinkedHashMap<>();
        JSONObject gelen = istek.optJSONObject("headers");
        if (gelen != null) {
            for (Iterator<String> i = gelen.keys(); i.hasNext();) {
                String ad = i.next();
                Object d = gelen.get(ad);
                String kucuk = ad.toLowerCase(Locale.ROOT);
                if (BASLIKLAR.contains(kucuk) && d instanceof String && !((String) d).matches("(?s).*[\\r\\n].*")) temiz.put(kucuk, (String) d);
            }
        }
        byte[] govde = null;
        if (post && istek.optJSONArray("form") != null) {
            byte[] r = new byte[16];
            new SecureRandom().nextBytes(r);
            StringBuilder sinir = new StringBuilder("----trend");
            for (byte b : r) sinir.append(String.format(Locale.ROOT, "%02x", b));
            govde = form(istek.getJSONArray("form"), sinir.toString());
            temiz.put("content-type", "multipart/form-data; boundary=" + sinir);
        } else if (post) {
            govde = istek.optString("body").getBytes(StandardCharsets.UTF_8);
        }
        int sure = Math.min(Math.max(istek.optInt("timeoutMs", 30000), 1000), 180000);
        String yetki = istek.isNull("auth") ? "" : istek.optString("auth");
        Adres a = coz(istek.getString("url"));
        String ilk = a.kaynak();
        if (govde != null && govde.length > (SES_HOSTLARI.contains(a.host) && a.olaganPort() ? EN_BUYUK_SES : EN_BUYUK_GOVDE)) throw new Hata("TOO_BIG", "İstek çok büyük.");
        for (int adim = 0; adim < 5; adim++) {
            adresDenetle(a, kasa.adresler());
            Map<String, String> basliklar = new LinkedHashMap<>(temiz);
            basliklar.put("user-agent", "TrendAvci/1.0 (kisisel telefon uygulamasi)");
            // Yönlendirme başka bir adrese giderse anahtar eklenmez.
            String hedef = a.kaynak().equals(ilk) ? yetkiEkle(a, basliklar, yetki) : a.metin();
            Yanit y = tasiyici.gonder(hedef, post ? "POST" : "GET", basliklar, govde, sure, EN_BUYUK_YANIT);
            if (y.kod >= 300 && y.kod < 400 && !y.konum.isEmpty()) {
                if (post) throw new Hata("REDIRECT", "Beklenmeyen yönlendirme engellendi.");
                a = coz(new URL(new URL(a.metin()), y.konum).toString().replace(" ", "%20"));
                continue;
            }
            JSONObject out = new JSONObject().put("status", y.kod).put("headers", new JSONObject().put("content-type", y.tur).put("retry-after", y.bekle));
            boolean ikili = "base64".equals(istek.optString("as"));
            if (ikili && istek.optBoolean("direct") && y.kod >= 200 && y.kod < 300) return out.put("body", "").put("bodyUrl", depo.koy(y.govde, y.tur));
            return out.put("body", ikili ? Base64.getEncoder().encodeToString(y.govde) : new String(y.govde, StandardCharsets.UTF_8));
        }
        throw new Hata("REDIRECT", "Çok fazla yönlendirme.");
    }
}
