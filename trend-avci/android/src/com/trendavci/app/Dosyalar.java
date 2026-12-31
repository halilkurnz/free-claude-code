package com.trendavci.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.json.JSONObject;

/**
 * Üretilen dosyalar: İndirilenler/TrendAvci/<video adı>/ içine yazılır.
 * Depolama izni istenmez; uygulama yalnız kendi oluşturduğu dosyaları görebilir.
 */
final class Dosyalar {
    static final String KOK = "Download/TrendAvci/";
    private static final long EN_BUYUK = 3L * 1024 * 1024 * 1024;
    private static final int EN_BUYUK_PARCA = 6 * 1024 * 1024;
    private static final Uri DEPO = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);

    private static final class Acik {
        Uri uri;
        ParcelFileDescriptor pfd;
        FileChannel kanal;
        long boy;
    }

    static final class Kayit {
        Uri uri;
        String tur;
    }

    private final ContentResolver cr;
    private final Map<String, Acik> acik = new HashMap<>();
    private final Map<String, String> klasorler = new HashMap<>();

    Dosyalar(Context c) { cr = c.getContentResolver(); }

    static String temizAd(String ham) {
        String s = java.text.Normalizer.normalize(ham, java.text.Normalizer.Form.NFC)
            .replaceAll("[\\u0000-\\u001f\\u007f<>:\"/\\\\|?*%\\u202a-\\u202e\\u2066-\\u2069]", " ").replaceAll("\\s+", " ").replaceAll("^[. ]+|[. ]+$", "");
        if (s.length() > 80) s = s.substring(0, Character.isHighSurrogate(s.charAt(79)) ? 79 : 80).replaceAll("[. ]+$", "");
        return s.isEmpty() ? "dosya-" + System.currentTimeMillis() : s;
    }

    private static String tur(String uzanti) throws Hata {
        switch (uzanti) {
            case ".mp4": return "video/mp4";
            case ".wav": return "audio/x-wav";
            case ".txt": return "text/plain";
            case ".srt": return "application/octet-stream"; // başka bir tür verilirse Android adın sonuna uzantı ekler
            default: throw new Hata("BAD_TYPE", "Bu dosya türü kaydedilemez.");
        }
    }

    synchronized JSONObject klasor(String ad) throws Exception {
        String temel = temizAd(ad);
        String son = temel;
        for (int i = 2; klasorler.containsValue(KOK + son + "/") || !icindekiler(KOK + son + "/").isEmpty(); i++) son = temel + " (" + i + ")";
        String id = UUID.randomUUID().toString();
        klasorler.put(id, KOK + son + "/");
        return new JSONObject().put("id", id).put("path", KOK + son + "/").put("name", son);
    }

    synchronized void klasorBirak(String id) { klasorler.remove(id); }

    synchronized JSONObject basla(String ad, String klasor) throws Exception {
        int nokta = ad.lastIndexOf('.');
        String uzanti = nokta < 0 ? "" : ad.substring(nokta).toLowerCase(Locale.ROOT);
        String tur = tur(uzanti);
        String yol = klasor.isEmpty() ? KOK : klasorler.get(klasor);
        if (yol == null) throw new Hata("NO_FOLDER", "Kayıt klasörü bulunamadı.");
        if (acik.size() >= 8) throw new Hata("BUSY", "Çok fazla açık dosya.");
        String temiz = temizAd(ad.substring(0, nokta)) + uzanti;
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, temiz);
        v.put(MediaStore.MediaColumns.MIME_TYPE, tur);
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, yol);
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Acik a = new Acik();
        a.uri = cr.insert(DEPO, v);
        if (a.uri == null) throw new Hata("NOT_WRITABLE", "Dosya oluşturulamadı. Telefonda boş yer kalmamış olabilir.");
        a.pfd = cr.openFileDescriptor(a.uri, "rw");
        a.kanal = new FileOutputStream(a.pfd.getFileDescriptor()).getChannel();
        String id = UUID.randomUUID().toString();
        acik.put(id, a);
        return new JSONObject().put("id", id).put("name", temiz);
    }

    synchronized JSONObject yaz(String id, String base64, long konum) throws Exception {
        Acik a = acik.get(id);
        if (a == null) throw new Hata("NO_FILE", "Dosya açık değil.");
        if (base64.length() > EN_BUYUK_PARCA) throw new Hata("TOO_BIG", "Parça çok büyük.");
        byte[] b = Base64.getDecoder().decode(base64);
        long yer = konum < 0 ? a.boy : konum;
        if (yer + b.length > EN_BUYUK) {
            birak(id);
            throw new Hata("TOO_BIG", "Dosya çok büyük.");
        }
        try {
            ByteBuffer t = ByteBuffer.wrap(b);
            while (t.hasRemaining()) a.kanal.write(t, yer + t.position());
        } catch (IOException e) {
            throw new Hata("NOT_WRITABLE", "Dosyaya yazılamadı. Telefonda boş yer kalmamış olabilir.");
        }
        a.boy = Math.max(a.boy, yer + b.length);
        return new JSONObject().put("size", a.boy);
    }

    synchronized JSONObject bitir(String id) throws Exception {
        Acik a = acik.remove(id);
        if (a == null) throw new Hata("NO_FILE", "Dosya açık değil.");
        a.kanal.force(true);
        a.kanal.close();
        a.pfd.close();
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.IS_PENDING, 0);
        cr.update(a.uri, v, null, null);
        String ad = "";
        try (Cursor c = cr.query(a.uri, new String[] {MediaStore.MediaColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) ad = c.getString(0);
        }
        return new JSONObject().put("path", a.uri.toString()).put("name", ad);
    }

    synchronized void birak(String id) {
        Acik a = acik.remove(id);
        if (a == null) return;
        try {
            a.kanal.close();
            a.pfd.close();
        } catch (IOException e) {
            // zaten kapalı
        }
        cr.delete(a.uri, null, null);
    }

    synchronized void hepsiniBirak() {
        for (String id : new ArrayList<>(acik.keySet())) birak(id);
    }

    private List<Kayit> icindekiler(String klasor) {
        return sor(DEPO, MediaStore.MediaColumns.RELATIVE_PATH + "=?", new String[] {klasor});
    }

    private List<Kayit> sor(Uri uri, String kosul, String[] deger) {
        List<Kayit> out = new ArrayList<>();
        String[] sutun = {MediaStore.MediaColumns._ID, MediaStore.MediaColumns.MIME_TYPE, MediaStore.MediaColumns.RELATIVE_PATH};
        try (Cursor c = cr.query(uri, sutun, kosul, deger, null)) {
            while (c != null && c.moveToNext()) {
                String yol = c.getString(2);
                if (yol == null || !yol.startsWith(KOK)) continue;
                Kayit k = new Kayit();
                k.uri = Uri.withAppendedPath(DEPO, String.valueOf(c.getLong(0)));
                k.tur = c.getString(1) == null ? "application/octet-stream" : c.getString(1);
                out.add(k);
            }
        }
        return out;
    }

    /** Arayüzden gelen yol yalnız bu uygulamanın kayıt klasöründeki dosya ya da üretim klasörü olabilir; değilse liste boş döner. */
    List<Kayit> bul(String yol) {
        String on = DEPO.toString() + "/";
        if (yol.startsWith(on) && yol.substring(on.length()).matches("[0-9]{1,18}")) return sor(Uri.parse(yol), null, null);
        if (yol.startsWith(KOK) && yol.length() > KOK.length() && yol.endsWith("/") && !yol.contains("..")) return icindekiler(yol);
        return new ArrayList<>();
    }

    void sil(List<Kayit> kayitlar) {
        for (Kayit k : kayitlar) cr.delete(k.uri, null, null);
    }
}
