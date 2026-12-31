package com.trendavci.app;

import android.content.Context;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Log;
import java.io.File;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/** Telefonda yüklü seslerle okuma. İnternet isteyen sesler listelenmez: metin telefondan çıkmaz. */
final class Konusma {
    private final Context c;
    private TextToSpeech motor;
    int beklemeSayisi = 16; // deneme, yavaş sanal telefonda artırır

    Konusma(Context c) { this.c = c; }

    private TextToSpeech motor() throws Exception {
        if (motor != null) return motor;
        CountDownLatch bekle = new CountDownLatch(1);
        int[] sonuc = {TextToSpeech.ERROR};
        TextToSpeech t = new TextToSpeech(c, s -> { sonuc[0] = s; bekle.countDown(); });
        if (!bekle.await(20, TimeUnit.SECONDS) || sonuc[0] != TextToSpeech.SUCCESS) {
            t.shutdown();
            throw new Hata("NO_TTS", "Telefonun metin okuma özelliği açılamadı. Play Store’dan “Google Konuşma Hizmetleri” uygulamasını yükle.");
        }
        return motor = t;
    }

    // Motor yeni açıldığında liste boş ya da "yüklü değil" işaretli dönebilir: kısa süre yeniden sorulur.
    private List<Voice> sesler() throws Exception {
        for (int i = 0; ; i++) {
            List<Voice> out = new ArrayList<>();
            java.util.Set<Voice> hepsi = motor().getVoices();
            if (hepsi != null) {
                for (Voice v : hepsi) {
                    boolean yuklu = v.getFeatures() == null || !v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED);
                    if (yuklu && !v.isNetworkConnectionRequired()) out.add(v);
                }
            }
            if (!out.isEmpty() || i >= beklemeSayisi) {
                Collections.sort(out, (a, b) -> a.getName().compareTo(b.getName()));
                return out;
            }
            Log.i("TrendAvci", "ses listesi bekleniyor: " + (hepsi == null ? "yok" : String.valueOf(hepsi.size())));
            Thread.sleep(500);
        }
    }

    synchronized JSONObject liste() throws Exception {
        JSONArray out = new JSONArray();
        Map<String, Integer> sayi = new HashMap<>();
        for (Voice v : sesler()) {
            String dil = v.getLocale().toLanguageTag();
            int n = sayi.containsKey(dil) ? sayi.get(dil) + 1 : 1;
            sayi.put(dil, n);
            out.put(new JSONObject().put("id", v.getName()).put("name", v.getLocale().getDisplayLanguage(new Locale("tr")) + " ses " + n).put("lang", dil).put("gender", ""));
        }
        return new JSONObject().put("voices", out);
    }

    private static float sinir(double x, double az, double cok) { return (float) (x >= az && x <= cok ? x : 1); }

    synchronized JSONObject oku(String metin, String ses, double hiz, double perde) throws Exception {
        TextToSpeech t = motor();
        Voice secili = null;
        for (Voice v : sesler()) if (v.getName().equals(ses)) secili = v;
        if (secili != null) t.setVoice(secili);
        else t.setLanguage(new Locale("tr", "TR"));
        t.setSpeechRate(sinir(hiz, 0.5, 2));
        t.setPitch(sinir(perde, 0.5, 1.5));
        // Motorun tek seferde okuyabildiği uzunluk sınırlıdır.
        if (metin.length() > TextToSpeech.getMaxSpeechInputLength()) throw new Hata("TOO_BIG", "Sahne metni telefonun sesi için çok uzun. Sahneyi böl.");
        File f = File.createTempFile("ses", ".wav", c.getCacheDir());
        String id = UUID.randomUUID().toString();
        CountDownLatch bekle = new CountDownLatch(1);
        boolean[] oldu = {false};
        t.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String u) { }
            @Override public void onDone(String u) { if (id.equals(u)) { oldu[0] = true; bekle.countDown(); } }
            @Override public void onError(String u) { if (id.equals(u)) bekle.countDown(); }
            @Override public void onError(String u, int kod) { onError(u); }
        });
        try {
            if (t.synthesizeToFile(metin, new Bundle(), f, id) != TextToSpeech.SUCCESS || !bekle.await(120, TimeUnit.SECONDS) || !oldu[0]) {
                throw new Hata("TTS", "Telefonun sesi bu metni okuyamadı. Başka bir ses seçip tekrar dene.");
            }
            return new JSONObject().put("base64", Base64.getEncoder().encodeToString(Files.readAllBytes(f.toPath())));
        } finally {
            f.delete();
        }
    }

    synchronized void kapat() {
        if (motor != null) motor.shutdown();
        motor = null;
    }
}
