package com.trendavci.app;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.SecureRandom;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Şifreli kasa; kuralları desktop/core/vault.js ile aynıdır.
 * Veri anahtarı telefonun güvenli anahtar deposuyla (Android Keystore) korunur; telefonun dışına çıkarılamaz.
 */
final class Kasa {
    interface Koruyucu {
        byte[] koru(byte[] veri) throws Exception;
        byte[] coz(byte[] veri) throws Exception;
    }

    interface Saat { long simdi(); }

    static final Pattern AJAN = Pattern.compile("agent-[a-z0-9]{4,12}");
    private static final byte[] AAD = "trend-avci/data/v1".getBytes(StandardCharsets.UTF_8);
    private static final Set<String> VERILER = new HashSet<>(Arrays.asList("settings", "library", "auto", "usage", "notes", "voice", "music"));
    private static final Set<String> ANAHTARLAR = new HashSet<>(Arrays.asList("youtube", "speech", "gemini", "groq", "openrouter", "openai",
        "anthropic", "pexels", "pixabay", "elevenlabs", "googletts", "cartesia", "azure", "pollinations", "custom"));
    private static final int EN_BUYUK = 8 * 1024 * 1024;
    private static final int SERBEST_DENEME = 5;
    static final int N = 1 << 15; // 32 MB: eski telefonlarda da çalışır; ayrıca Keystore ile sarılır

    private final File baslik;
    private final File veri;
    private final File deneme;
    private final File otomatik;
    private final Koruyucu koruyucu;
    private final Saat saat;
    private final SecureRandom rastgele = new SecureRandom();
    private byte[] anahtar;
    private JSONObject durum;

    Kasa(File klasor, Koruyucu koruyucu, Saat saat) {
        klasor.mkdirs();
        this.koruyucu = koruyucu;
        this.saat = saat;
        baslik = new File(klasor, "vault.bin");
        veri = new File(klasor, "data.bin");
        deneme = new File(klasor, "attempts.json");
        otomatik = new File(klasor, "auto.bin");
    }

    private static JSONObject bos() throws JSONException {
        return new JSONObject().put("values", new JSONObject()).put("secrets", new JSONObject()).put("hosts", new JSONArray());
    }

    private byte[] kapat(byte[] k, byte[] duz) throws Exception {
        byte[] iv = new byte[12];
        rastgele.nextBytes(iv);
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(k, "AES"), new GCMParameterSpec(128, iv));
        c.updateAAD(AAD);
        byte[] s = c.doFinal(duz);
        byte[] out = Arrays.copyOf(iv, 12 + s.length);
        System.arraycopy(s, 0, out, 12, s.length);
        return out;
    }

    private static byte[] ac(byte[] k, byte[] kapali) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(k, "AES"), new GCMParameterSpec(128, kapali, 0, 12));
        c.updateAAD(AAD);
        return c.doFinal(kapali, 12, kapali.length - 12);
    }

    private static void yaz(File f, byte[] b) throws IOException {
        File gecici = new File(f.getPath() + ".tmp");
        try (FileOutputStream o = new FileOutputStream(gecici)) {
            o.write(b);
            o.getFD().sync();
        }
        if (!gecici.renameTo(f)) throw new IOException("Kayıt yazılamadı.");
    }

    private static byte[] oku(File f) throws IOException {
        return Files.readAllBytes(f.toPath());
    }

    private boolean parolasiz() { return otomatik.exists(); }

    private boolean var() { return baslik.exists() || parolasiz(); }

    private long[] denemeler() {
        try {
            JSONObject a = new JSONObject(new String(oku(deneme), StandardCharsets.UTF_8));
            return new long[] {a.optLong("failed"), a.optLong("until")};
        } catch (IOException | JSONException e) {
            return new long[] {0, 0};
        }
    }

    private void denemeYaz(long yanlis, long bekle) throws IOException {
        yaz(deneme, ("{\"failed\":" + yanlis + ",\"until\":" + bekle + "}").getBytes(StandardCharsets.UTF_8));
    }

    synchronized JSONObject durum() throws JSONException {
        long[] a = denemeler();
        return new JSONObject().put("exists", var()).put("unlocked", anahtar != null).put("passwordless", parolasiz())
            .put("canSkipPassword", true).put("failedAttempts", a[0]).put("lockedUntil", a[1] > saat.simdi() ? a[1] : 0);
    }

    synchronized void acikOlmali() throws Hata {
        if (anahtar == null) throw new Hata("LOCKED", "Kasa kilitli. Parolanı gir.");
    }

    private void yukle(byte[] k) throws Exception {
        JSONObject yeni = bos();
        if (veri.exists()) {
            try {
                yeni = new JSONObject(new String(ac(k, oku(veri)), StandardCharsets.UTF_8));
            } catch (Exception e) {
                throw new Hata("CORRUPT", "Veri dosyası değiştirilmiş veya bozulmuş.");
            }
        }
        anahtar = k;
        durum = yeni;
    }

    private void sakla() throws Exception {
        yaz(veri, kapat(anahtar, durum.toString().getBytes(StandardCharsets.UTF_8)));
    }

    synchronized JSONObject basla() throws Exception {
        if (anahtar != null) return durum();
        if (parolasiz()) {
            byte[] k;
            try {
                k = koruyucu.coz(oku(otomatik));
                if (k.length != 32) throw new IOException("boy");
            } catch (Exception e) {
                throw new Hata("WRONG_DEVICE", "Kayıtlı veriler bu telefonda açılamadı.");
            }
            yukle(k);
        } else if (!var()) {
            byte[] k = new byte[32];
            rastgele.nextBytes(k);
            yaz(otomatik, koruyucu.koru(k));
            // Yarım kalmış eski veri yeni anahtarla açılamaz.
            veri.delete();
            anahtar = k;
            durum = bos();
            sakla();
        }
        return durum();
    }

    private static void parolaUygun(String p) throws Hata {
        if (p.length() < 8 || p.length() > 200) throw new Hata("WEAK_PASSWORD", "Parola en az 8 karakter olmalı.");
    }

    private static byte[] parolaBayt(String p) {
        return Normalizer.normalize(p, Normalizer.Form.NFKC).getBytes(StandardCharsets.UTF_8);
    }

    private void baslikYaz(String parola, byte[] k) throws Exception {
        byte[] tuz = new byte[16];
        rastgele.nextBytes(tuz);
        byte[] kek = Scrypt.hash(parolaBayt(parola), tuz, N, 8, 1, 32);
        JSONObject h = new JSONObject().put("n", N).put("salt", Base64.getEncoder().encodeToString(tuz))
            .put("key", Base64.getEncoder().encodeToString(kapat(kek, k)));
        Arrays.fill(kek, (byte) 0);
        yaz(baslik, koruyucu.koru(h.toString().getBytes(StandardCharsets.UTF_8)));
    }

    // Sayaç kontrolden ÖNCE artırılır; program kapatılsa da deneme sayılır.
    private byte[] denetle(String parola) throws Exception {
        if (!baslik.exists()) throw new Hata("NO_VAULT", "Henüz parola belirlenmemiş.");
        if (parola.length() > 200) throw new Hata("BAD_PASSWORD", "Parola yanlış.");
        long[] a = denemeler();
        long simdi = saat.simdi();
        if (a[1] > simdi) throw new Hata("TOO_MANY", "Çok fazla hatalı deneme. " + (a[1] - simdi + 999) / 1000 + " saniye bekle.");
        long yanlis = a[0] + 1;
        long bekle = yanlis >= SERBEST_DENEME ? Math.min(30000L << Math.min(yanlis - SERBEST_DENEME, 10), 15 * 60000L) : 0;
        denemeYaz(yanlis, bekle > 0 ? simdi + bekle : 0);
        JSONObject h;
        try {
            h = new JSONObject(new String(koruyucu.coz(oku(baslik)), StandardCharsets.UTF_8));
        } catch (Exception e) {
            throw new Hata("WRONG_DEVICE", "Bu kasa başka bir telefonda oluşturulmuş.");
        }
        byte[] kek = Scrypt.hash(parolaBayt(parola), Base64.getDecoder().decode(h.getString("salt")), h.getInt("n"), 8, 1, 32);
        byte[] k;
        try {
            k = ac(kek, Base64.getDecoder().decode(h.getString("key")));
        } catch (Exception e) {
            throw new Hata("BAD_PASSWORD", "Parola yanlış.");
        } finally {
            Arrays.fill(kek, (byte) 0);
        }
        denemeYaz(0, 0);
        return k;
    }

    synchronized JSONObject olustur(String parola) throws Exception {
        if (var()) throw new Hata("EXISTS", "Parola zaten belirlenmiş.");
        parolaUygun(parola);
        byte[] k = new byte[32];
        rastgele.nextBytes(k);
        baslikYaz(parola, k);
        anahtar = k;
        durum = bos();
        sakla();
        return durum();
    }

    synchronized JSONObject kilitAc(String parola) throws Exception {
        yukle(denetle(parola));
        return durum();
    }

    synchronized JSONObject dogrula(String parola) throws Exception {
        Arrays.fill(denetle(parola), (byte) 0);
        return tamam();
    }

    synchronized JSONObject parolaDegistir(String eski, String yeni) throws Exception {
        acikOlmali();
        parolaUygun(yeni);
        baslikYaz(yeni, denetle(eski));
        return tamam();
    }

    synchronized JSONObject parolaKaldir(String parola) throws Exception {
        acikOlmali();
        if (parolasiz()) return durum();
        yaz(otomatik, koruyucu.koru(denetle(parola)));
        baslik.delete();
        return durum();
    }

    synchronized JSONObject parolaKoy(String parola) throws Exception {
        acikOlmali();
        if (!parolasiz()) throw new Hata("EXISTS", "Parola zaten belirlenmiş.");
        parolaUygun(parola);
        baslikYaz(parola, anahtar);
        otomatik.delete();
        return durum();
    }

    synchronized JSONObject kilitle() throws JSONException {
        if (anahtar != null) Arrays.fill(anahtar, (byte) 0);
        anahtar = null;
        durum = null;
        return durum();
    }

    synchronized JSONObject sifirla() throws JSONException {
        kilitle();
        for (File f : new File[] {baslik, otomatik, veri, deneme}) f.delete();
        return durum();
    }

    static JSONObject tamam() throws JSONException {
        return new JSONObject().put("ok", true);
    }

    synchronized String al(String ad) throws Exception {
        acikOlmali();
        if (!VERILER.contains(ad)) throw new Hata("BAD_KEY", "Bilinmeyen veri adı.");
        JSONObject v = durum.getJSONObject("values");
        return v.has(ad) ? v.getString(ad) : null;
    }

    synchronized void koy(String ad, String deger) throws Exception {
        acikOlmali();
        if (!VERILER.contains(ad)) throw new Hata("BAD_KEY", "Bilinmeyen veri adı.");
        if (deger.length() > EN_BUYUK) throw new Hata("TOO_BIG", "Veri çok büyük.");
        durum.getJSONObject("values").put(ad, deger);
        sakla();
    }

    synchronized void anahtarKoy(String ad, String deger, String kaynak) throws Exception {
        acikOlmali();
        if (!ANAHTARLAR.contains(ad) && !AJAN.matcher(ad).matches()) throw new Hata("BAD_KEY", "Bilinmeyen anahtar adı.");
        String d = deger.trim();
        if (d.length() < 4 || d.length() > 500 || !d.matches("[\\x21-\\x7e]+")) throw new Hata("BAD_SECRET", "Anahtar geçersiz görünüyor.");
        durum.getJSONObject("secrets").put(ad, new JSONObject().put("value", d).put("origin", kaynak == null ? JSONObject.NULL : kaynak));
        sakla();
    }

    synchronized void anahtarSil(String ad) throws Exception {
        acikOlmali();
        durum.getJSONObject("secrets").remove(ad);
        sakla();
    }

    // Anahtarların kendisi arayüze hiç verilmez; yalnız hangilerinin kayıtlı olduğu.
    synchronized JSONObject anahtarAdlari() throws Exception {
        acikOlmali();
        JSONObject out = new JSONObject();
        for (Iterator<String> i = durum.getJSONObject("secrets").keys(); i.hasNext();) out.put(i.next(), true);
        return out;
    }

    /** {değer, kaynak} ya da null. */
    synchronized String[] anahtar(String ad) throws Exception {
        acikOlmali();
        JSONObject s = durum.getJSONObject("secrets").optJSONObject(ad);
        return s == null ? null : new String[] {s.getString("value"), s.isNull("origin") ? null : s.getString("origin")};
    }

    synchronized List<String> adresler() throws Exception {
        acikOlmali();
        List<String> out = new ArrayList<>();
        JSONArray a = durum.getJSONArray("hosts");
        for (int i = 0; i < a.length(); i++) out.add(a.getString(i));
        return out;
    }

    synchronized void adresEkle(String kaynak) throws Exception {
        if (adresler().contains(kaynak)) return;
        durum.getJSONArray("hosts").put(kaynak);
        sakla();
    }

    synchronized void adresSil(String kaynak) throws Exception {
        JSONArray kalan = new JSONArray();
        for (String h : adresler()) if (!h.equals(kaynak)) kalan.put(h);
        durum.put("hosts", kalan);
        JSONObject s = durum.getJSONObject("secrets");
        List<String> sil = new ArrayList<>();
        for (Iterator<String> i = s.keys(); i.hasNext();) {
            String ad = i.next();
            if (kaynak.equals(s.getJSONObject(ad).opt("origin"))) sil.add(ad);
        }
        for (String ad : sil) s.remove(ad);
        sakla();
    }
}
