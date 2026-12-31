package com.trendavci.app;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Kasa anahtarını, telefonun güvenli bölümünde duran ve dışarı verilmeyen bir anahtarla sarar. */
final class AnahtarDeposu implements Kasa.Koruyucu {
    private static final String AD = "trendavci-kasa";

    private static SecretKey anahtar(boolean olustur) throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        SecretKey k = (SecretKey) ks.getKey(AD, null);
        if (k != null || !olustur) return k;
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(AD, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return g.generateKey();
    }

    @Override
    public byte[] koru(byte[] veri) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, anahtar(true));
        byte[] s = c.doFinal(veri);
        byte[] out = Arrays.copyOf(c.getIV(), 12 + s.length);
        System.arraycopy(s, 0, out, 12, s.length);
        return out;
    }

    @Override
    public byte[] coz(byte[] veri) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, anahtar(false), new GCMParameterSpec(128, veri, 0, 12));
        return c.doFinal(veri, 12, veri.length - 12);
    }
}
