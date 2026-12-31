package com.trendavci.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognizerIntent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Tek ekran: arayüz (web/ klasörü) WebView içinde, uygulamanın kendi dosyalarından açılır.
 * Arayüz internete çıkamaz; yalnız aşağıdaki kapalı listedeki işlemleri çağırabilir.
 */
public final class AnaEkran extends Activity {
    private static final String KAYNAK = "https://trendavci.invalid/";
    private static final String CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; "
        + "font-src 'self'; connect-src 'self' blob:; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-src 'none'; frame-ancestors 'none'";
    private static final int IST_DOSYA = 1;
    private static final int IST_KONUS = 2;
    private static final int IST_MIKROFON = 3;

    private final ExecutorService isler = Executors.newFixedThreadPool(8);
    private final Map<String, byte[]> yanitlar = new ConcurrentHashMap<>();
    private final Map<String, String> yanitTurleri = new ConcurrentHashMap<>();
    private WebView web;
    private Kasa kasa;
    private AgKapisi ag;
    private Dosyalar dosyalar;
    private Konusma konusma;
    private ValueCallback<Uri[]> dosyaSecimi;
    private CompletableFuture<String> konusBekleyen;
    private PermissionRequest mikrofonIstegi;

    @Override
    protected void onCreate(Bundle eski) {
        super.onCreate(eski);
        kasa = new Kasa(new File(getFilesDir(), "kasa"), new AnahtarDeposu(), System::currentTimeMillis);
        dosyalar = new Dosyalar(this);
        konusma = new Konusma(getApplicationContext());
        ag = new AgKapisi(kasa, new Tasima(), InetAddress::getAllByName, (govde, tur) -> {
            String id = UUID.randomUUID().toString();
            yanitTurleri.put(id, tur);
            yanitlar.put(id, govde);
            return "/__yanit/" + id;
        });
        web = new WebView(this);
        FrameLayout kok = new FrameLayout(this);
        kok.setBackgroundColor(getColor(R.color.zemin));
        kok.addView(web, new FrameLayout.LayoutParams(-1, -1));
        // Durum çubuğu, kamera çentiği ve klavye arayüzün üstüne binmesin.
        kok.setOnApplyWindowInsetsListener((v, i) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets b = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(b.left, b.top, b.right, b.bottom);
                return WindowInsets.CONSUMED;
            }
            v.setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(), i.getSystemWindowInsetRight(), i.getSystemWindowInsetBottom());
            return i.consumeSystemWindowInsets();
        });
        setContentView(kok);
        kur();
        web.loadUrl(KAYNAK + "index.html");
    }

    private void kur() {
        web.setBackgroundColor(getColor(R.color.zemin));
        web.setFilterTouchesWhenObscured(true); // başka uygulama üstüne görünmez düğme koyamasın
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings a = web.getSettings();
        a.setJavaScriptEnabled(true);
        a.setAllowFileAccess(false);
        a.setAllowContentAccess(false);
        a.setMediaPlaybackRequiresUserGesture(false);
        a.setGeolocationEnabled(false);
        a.setSupportZoom(false);
        a.setCacheMode(WebSettings.LOAD_NO_CACHE);
        a.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.addJavascriptInterface(new Kopru(), "AndroidBridge");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest r) { return sun(r); }

            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) { return true; }

            // Görüntü süreci çökerse ya da bellek için kapatılırsa boş ekranda kalma.
            @Override public boolean onRenderProcessGone(WebView w, RenderProcessGoneDetail d) {
                recreate();
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest r) {
                boolean yalnizSes = r.getResources().length == 1 && PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r.getResources()[0]);
                if (!yalnizSes || !KAYNAK.startsWith(r.getOrigin().toString())) { r.deny(); return; }
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) { r.grant(r.getResources()); return; }
                if (mikrofonIstegi != null) mikrofonIstegi.deny();
                mikrofonIstegi = r;
                requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, IST_MIKROFON);
            }

            @Override public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> sonuc, FileChooserParams p) {
                if (dosyaSecimi != null) dosyaSecimi.onReceiveValue(null);
                dosyaSecimi = sonuc;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                List<String> turler = new ArrayList<>();
                for (String t : p.getAcceptTypes()) for (String x : t.split(",")) if (x.trim().contains("/")) turler.add(x.trim());
                if (turler.size() == 1) i.setType(turler.get(0));
                else if (!turler.isEmpty()) i.putExtra(Intent.EXTRA_MIME_TYPES, turler.toArray(new String[0]));
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try {
                    startActivityForResult(i, IST_DOSYA);
                } catch (ActivityNotFoundException e) {
                    dosyaSecimi = null;
                    sonuc.onReceiveValue(null);
                }
                return true;
            }
        });
    }

    // --- Uygulamanın kendi dosyaları ---
    private static WebResourceResponse yanit(int kod, String tur, InputStream govde) {
        Map<String, String> b = new HashMap<>();
        b.put("content-security-policy", CSP);
        b.put("x-content-type-options", "nosniff");
        b.put("cache-control", "no-store");
        return new WebResourceResponse(tur, tur.startsWith("text/") ? "utf-8" : null, kod, kod == 200 ? "OK" : "Yok", b, govde);
    }

    private WebResourceResponse sun(WebResourceRequest r) {
        String url = r.getUrl().toString();
        if (url.startsWith("blob:") || url.startsWith("data:")) return null;
        WebResourceResponse yok = yanit(404, "text/plain", new ByteArrayInputStream(new byte[0]));
        if (!url.startsWith(KAYNAK)) return yok;
        String yol = r.getUrl().getPath();
        if (yol == null || yol.contains("..")) return yok;
        if (yol.startsWith("/__yanit/")) {
            String id = yol.substring(9);
            byte[] b = yanitlar.remove(id);
            String tur = yanitTurleri.remove(id);
            // Dışarıdan gelen içerik hiçbir zaman sayfa ya da betik türüyle sunulmaz.
            return b == null ? yok : yanit(200, tur != null && tur.matches("(image|audio|video)/[a-z0-9.+-]+") && !tur.contains("svg") ? tur : "application/octet-stream", new ByteArrayInputStream(b));
        }
        try {
            return yanit(200, tur(yol), getAssets().open("web" + yol));
        } catch (IOException e) {
            return yok;
        }
    }

    private static String tur(String yol) {
        if (yol.endsWith(".html")) return "text/html";
        if (yol.endsWith(".js") || yol.endsWith(".mjs")) return "text/javascript";
        if (yol.endsWith(".css")) return "text/css";
        if (yol.endsWith(".png")) return "image/png";
        if (yol.endsWith(".svg")) return "image/svg+xml";
        return "application/octet-stream";
    }

    // --- Arayüz köprüsü ---
    private final class Kopru {
        @JavascriptInterface
        public void post(String id, String islem, String veri) {
            isler.execute(() -> {
                JSONObject s = new JSONObject();
                try {
                    try {
                        s.put("ok", true).put("result", calistir(islem, new JSONObject(veri)));
                    } catch (Hata e) {
                        hata(s, e.kod, e.getMessage());
                    } catch (Exception e) {
                        hata(s, "ERROR", "Beklenmeyen bir hata oluştu (" + e.getClass().getSimpleName() + ").");
                    } catch (OutOfMemoryError e) {
                        hata(s, "MEMORY", "Telefonun belleği yetmedi. Daha kısa ya da daha düşük kaliteli bir video dene.");
                    }
                } catch (org.json.JSONException e) {
                    return;
                }
                String js = "window.__nativeResult(" + JSONObject.quote(id) + "," + JSONObject.quote(s.toString()) + ")";
                runOnUiThread(() -> { if (web != null) web.evaluateJavascript(js, null); });
            });
        }

        private void hata(JSONObject s, String kod, String ileti) throws org.json.JSONException {
            s.remove("result");
            s.put("ok", false).put("error", new JSONObject().put("code", kod).put("message", ileti));
        }
    }

    private static String metin(JSONObject p, String ad, int enCok) throws Hata {
        Object o = p.opt(ad);
        if (o == null || o == JSONObject.NULL) return "";
        if (!(o instanceof String) || ((String) o).length() > enCok) throw new Hata("BAD_PARAM", "Geçersiz istek.");
        return (String) o;
    }

    private Object calistir(String islem, JSONObject p) throws Exception {
        switch (islem) {
            case "app.info":
                return new JSONObject().put("platform", "android").put("version", getPackageManager().getPackageInfo(getPackageName(), 0).versionName)
                    .put("startView", "").put("outputDir", "İndirilenler/TrendAvci");
            case "vault.status": return kasa.durum();
            case "vault.start": return kasa.basla();
            case "vault.create": return kasa.olustur(metin(p, "password", 200));
            case "vault.unlock": return kasa.kilitAc(metin(p, "password", 200));
            case "vault.lock": yanitlar.clear(); yanitTurleri.clear(); return kasa.kilitle();
            case "vault.reset":
                return sor("Tüm veriler silinsin mi?", "Parola, API anahtarları, ayarlar ve kayıtlar kalıcı olarak silinir. Ürettiğin video dosyaları silinmez.")
                    ? kasa.sifirla() : kasa.durum();
            default:
        }
        kasa.acikOlmali();
        switch (islem) {
            case "vault.verify": return kasa.dogrula(metin(p, "password", 200));
            case "vault.changePassword": return kasa.parolaDegistir(metin(p, "oldPassword", 200), metin(p, "newPassword", 200));
            case "vault.removePassword": return kasa.parolaKaldir(metin(p, "password", 200));
            case "vault.setPassword": return kasa.parolaKoy(metin(p, "password", 200));
            case "output.get": return new JSONObject().put("dir", "İndirilenler/TrendAvci").put("isDefault", true);
            case "data.get": {
                String d = kasa.al(metin(p, "key", 40));
                return new JSONObject().put("value", d == null ? JSONObject.NULL : d);
            }
            case "data.set": kasa.koy(metin(p, "key", 40), metin(p, "value", 8 * 1024 * 1024)); return Kasa.tamam();
            case "secret.set": {
                String ad = metin(p, "name", 40);
                String kaynak = null;
                if (ad.equals("custom") || Kasa.AJAN.matcher(ad).matches()) {
                    kaynak = AgKapisi.coz(metin(p, "url", 500)).kaynak();
                    if (!kasa.adresler().contains(kaynak)) throw new Hata("NOT_ALLOWED", "Önce bu sunucu adresini onayla.");
                }
                kasa.anahtarKoy(ad, metin(p, "value", 500), kaynak);
                return kasa.anahtarAdlari();
            }
            case "secret.delete": kasa.anahtarSil(metin(p, "name", 40)); return kasa.anahtarAdlari();
            case "secret.list": return kasa.anahtarAdlari();
            case "net.fetch": return ag.getir(p);
            case "net.approve": {
                String kaynak = AgKapisi.onaylanabilir(metin(p, "url", 500));
                boolean izin = kasa.adresler().contains(kaynak) || sor(kaynak + " adresine bağlanılsın mı?",
                    "Uygulamanın bu adrese veri (ve varsa bu sunucu için girdiğin anahtarı) göndermesine izin verirsin. Adresi tanımıyorsan “Hayır” de.");
                if (izin) kasa.adresEkle(kaynak);
                return new JSONObject().put("approved", izin).put("origin", kaynak);
            }
            case "net.forget": kasa.adresSil(metin(p, "origin", 500)); return new JSONObject().put("hosts", new JSONArray(kasa.adresler()));
            case "net.approved": return new JSONObject().put("hosts", new JSONArray(kasa.adresler()));
            case "tts.voices": return konusma.liste();
            case "tts.synthesize": return konusma.oku(metin(p, "text", 6000), metin(p, "voice", 300), p.optDouble("rate", 1), p.optDouble("pitch", 1));
            case "speech.listen": return new JSONObject().put("text", dinle(metin(p, "language", 20)));
            case "file.folder": return dosyalar.klasor(metin(p, "name", 300));
            case "file.dropFolder": dosyalar.klasorBirak(metin(p, "id", 60)); return Kasa.tamam();
            case "file.start": return dosyalar.basla(metin(p, "name", 300), metin(p, "folder", 60));
            case "file.append": return dosyalar.yaz(metin(p, "id", 60), metin(p, "base64", 6 * 1024 * 1024), -1);
            case "file.write": {
                long konum = p.optLong("position", -1);
                if (konum < 0) throw new Hata("BAD_PARAM", "Geçersiz istek.");
                return dosyalar.yaz(metin(p, "id", 60), metin(p, "base64", 6 * 1024 * 1024), konum);
            }
            case "file.finish": return dosyalar.bitir(metin(p, "id", 60));
            case "file.abort": dosyalar.birak(metin(p, "id", 60)); return Kasa.tamam();
            case "file.exists": return new JSONObject().put("exists", !dosyalar.bul(metin(p, "path", 1000)).isEmpty());
            case "file.play": {
                Dosyalar.Kayit k = varOlan(p).get(0);
                if (!k.tur.matches("(video|audio)/.*")) throw new Hata("NO_FILE", "Dosya bulunamadı. Taşınmış ya da silinmiş olabilir.");
                ac(new Intent(Intent.ACTION_VIEW).setDataAndType(k.uri, k.tur).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                return Kasa.tamam();
            }
            case "file.share": paylas(varOlan(p)); return Kasa.tamam();
            case "file.reveal": ac(new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS)); return Kasa.tamam();
            case "file.trash": {
                List<Dosyalar.Kayit> l = varOlan(p);
                boolean izin = sor("Bu üretim silinsin mi?", l.size() + " dosya telefondan kalıcı olarak silinir.");
                if (izin) dosyalar.sil(l);
                return new JSONObject().put("ok", izin);
            }
            case "ui.confirm": return new JSONObject().put("ok", sor(metin(p, "message", 300), metin(p, "detail", 1000)));
            case "ui.openExternal": {
                Uri u = Uri.parse(metin(p, "url", 2000));
                if (!"https".equals(u.getScheme()) && !"http".equals(u.getScheme())) throw new Hata("BAD_URL", "Yalnızca web adresleri açılabilir.");
                ac(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE));
                return Kasa.tamam();
            }
            case "ui.keepAwake": bayrak(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON, p.optBoolean("on")); return Kasa.tamam();
            case "ui.secureScreen": bayrak(WindowManager.LayoutParams.FLAG_SECURE, p.optBoolean("on")); return Kasa.tamam();
            default: throw new Hata("UNKNOWN", "Bilinmeyen işlem.");
        }
    }

    private List<Dosyalar.Kayit> varOlan(JSONObject p) throws Hata {
        List<Dosyalar.Kayit> l = dosyalar.bul(metin(p, "path", 1000));
        if (l.isEmpty()) throw new Hata("NO_FILE", "Dosya bulunamadı. Taşınmış ya da silinmiş olabilir.");
        return l;
    }

    private void bayrak(int hangi, boolean acik) {
        runOnUiThread(() -> { if (acik) getWindow().addFlags(hangi); else getWindow().clearFlags(hangi); });
    }

    private boolean sor(String baslik, String ayrinti) throws Exception {
        CompletableFuture<Boolean> cevap = new CompletableFuture<>();
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed()) { cevap.complete(false); return; }
            new AlertDialog.Builder(this).setTitle(baslik).setMessage(ayrinti)
                .setPositiveButton("Evet", (d, n) -> cevap.complete(true)).setNegativeButton("Hayır", (d, n) -> cevap.complete(false))
                .setOnDismissListener(d -> cevap.complete(false)).show();
        });
        return cevap.get();
    }

    private void ac(Intent i) throws Exception {
        CompletableFuture<Boolean> oldu = new CompletableFuture<>();
        runOnUiThread(() -> {
            try {
                startActivity(i);
                oldu.complete(true);
            } catch (ActivityNotFoundException e) {
                oldu.complete(false);
            }
        });
        if (!oldu.get()) throw new Hata("NO_APP", "Telefonda bunu açacak bir uygulama bulunamadı.");
    }

    private void paylas(List<Dosyalar.Kayit> l) throws Exception {
        ArrayList<Uri> uriler = new ArrayList<>();
        ClipData izin = null;
        for (Dosyalar.Kayit k : l) {
            uriler.add(k.uri);
            if (izin == null) izin = ClipData.newRawUri("", k.uri);
            else izin.addItem(new ClipData.Item(k.uri));
        }
        Intent i = l.size() == 1 ? new Intent(Intent.ACTION_SEND).setType(l.get(0).tur).putExtra(Intent.EXTRA_STREAM, uriler.get(0))
            : new Intent(Intent.ACTION_SEND_MULTIPLE).setType("*/*").putParcelableArrayListExtra(Intent.EXTRA_STREAM, uriler);
        i.setClipData(izin);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        ac(Intent.createChooser(i, "Paylaş"));
    }

    // Telefonun kendi konuşma tanıma penceresi.
    private String dinle(String dil) throws Exception {
        CompletableFuture<String> f = new CompletableFuture<>();
        runOnUiThread(() -> {
            if (konusBekleyen != null) konusBekleyen.complete("");
            konusBekleyen = f;
            Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_WEB_SEARCH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, dil.isEmpty() ? "tr-TR" : dil);
            try {
                startActivityForResult(i, IST_KONUS);
            } catch (ActivityNotFoundException e) {
                konusBekleyen = null;
                f.complete(null);
            }
        });
        String s = f.get();
        if (s == null) throw new Hata("NO_SPEECH", "Telefonda konuşma tanıma bulunamadı.");
        return s;
    }

    @Override
    protected void onActivityResult(int istek, int sonuc, Intent veri) {
        super.onActivityResult(istek, sonuc, veri);
        if (istek == IST_DOSYA && dosyaSecimi != null) {
            List<Uri> l = new ArrayList<>();
            if (sonuc == RESULT_OK && veri != null) {
                ClipData c = veri.getClipData();
                if (c != null) for (int i = 0; i < c.getItemCount(); i++) l.add(c.getItemAt(i).getUri());
                else if (veri.getData() != null) l.add(veri.getData());
            }
            // Başka bir uygulama, bu uygulamanın kendi gizli dosyasını seçtiremesin.
            l.removeIf(u -> !"content".equals(u.getScheme()));
            dosyaSecimi.onReceiveValue(l.isEmpty() ? null : l.toArray(new Uri[0]));
            dosyaSecimi = null;
        }
        if (istek == IST_KONUS && konusBekleyen != null) {
            ArrayList<String> l = sonuc == RESULT_OK && veri != null ? veri.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS) : null;
            konusBekleyen.complete(l == null || l.isEmpty() ? "" : l.get(0));
            konusBekleyen = null;
        }
    }

    @Override
    public void onRequestPermissionsResult(int istek, String[] izinler, int[] sonuclar) {
        super.onRequestPermissionsResult(istek, izinler, sonuclar);
        if (istek != IST_MIKROFON || mikrofonIstegi == null) return;
        if (sonuclar.length > 0 && sonuclar[0] == PackageManager.PERMISSION_GRANTED) mikrofonIstegi.grant(mikrofonIstegi.getResources());
        else mikrofonIstegi.deny();
        mikrofonIstegi = null;
    }

    // Geri tuşu önce arayüze sorulur; ana sayfadaysa uygulama arka plana geçer (üretim yarıda kesilmez).
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.__back ? window.__back() : false", s -> { if (!"true".equals(s)) moveTaskToBack(true); });
    }

    @Override
    protected void onDestroy() {
        WebView w = web;
        web = null;
        if (konusBekleyen != null) konusBekleyen.complete("");
        if (w != null) w.destroy();
        yanitlar.clear();
        isler.shutdown();
        new Thread(() -> {
            dosyalar.hepsiniBirak();
            konusma.kapat();
            try {
                kasa.kilitle();
            } catch (org.json.JSONException e) {
                // olamaz
            }
        }).start();
        super.onDestroy();
    }
}
