package com.trendavci.app;

/** Arayüze kodu ve Türkçe açıklamasıyla dönen hata. */
class Hata extends Exception {
    final String kod;

    Hata(String kod, String ileti) {
        super(ileti);
        this.kod = kod;
    }
}
