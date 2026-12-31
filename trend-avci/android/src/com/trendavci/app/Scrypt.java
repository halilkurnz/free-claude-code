package com.trendavci.app;

import java.security.GeneralSecurityException;
import java.util.Arrays;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/** RFC 7914 scrypt. Android'de hazır bulunmadığı için burada yazıldı; standardın örnekleriyle denenir. */
final class Scrypt {
    private Scrypt() { }

    static byte[] hash(byte[] parola, byte[] tuz, int n, int r, int p, int boy) throws GeneralSecurityException {
        if (n < 2 || (n & (n - 1)) != 0 || n > 1 << 20 || r < 1 || r > 32 || p < 1 || p > 16) throw new GeneralSecurityException("scrypt");
        byte[] b = pbkdf2(parola, tuz, p * 128 * r);
        int[] x = new int[32 * r];
        int[] v = new int[32 * r * n];
        for (int i = 0; i < p; i++) {
            int at = i * 128 * r;
            for (int k = 0; k < x.length; k++) {
                x[k] = (b[at + 4 * k] & 255) | (b[at + 4 * k + 1] & 255) << 8 | (b[at + 4 * k + 2] & 255) << 16 | (b[at + 4 * k + 3] & 255) << 24;
            }
            romix(x, v, n, r);
            for (int k = 0; k < x.length; k++) {
                for (int s = 0; s < 4; s++) b[at + 4 * k + s] = (byte) (x[k] >>> (8 * s));
            }
        }
        byte[] out = pbkdf2(parola, b, boy);
        Arrays.fill(v, 0);
        Arrays.fill(x, 0);
        Arrays.fill(b, (byte) 0);
        return out;
    }

    // PBKDF2-HMAC-SHA256, tek tur.
    private static byte[] pbkdf2(byte[] parola, byte[] tuz, int boy) throws GeneralSecurityException {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(parola.length == 0 ? new byte[64] : parola, "HmacSHA256"));
        byte[] out = new byte[boy];
        for (int i = 1, at = 0; at < boy; i++, at += 32) {
            mac.update(tuz);
            mac.update(new byte[] {(byte) (i >>> 24), (byte) (i >>> 16), (byte) (i >>> 8), (byte) i});
            byte[] u = mac.doFinal();
            System.arraycopy(u, 0, out, at, Math.min(32, boy - at));
        }
        return out;
    }

    private static void romix(int[] x, int[] v, int n, int r) {
        int len = 32 * r;
        int[] y = new int[len];
        int[] t = new int[16];
        int[] w = new int[16];
        for (int i = 0; i < n; i++) {
            System.arraycopy(x, 0, v, i * len, len);
            blockmix(x, y, r, t, w);
        }
        for (int i = 0; i < n; i++) {
            int j = x[(2 * r - 1) * 16] & (n - 1);
            for (int k = 0; k < len; k++) x[k] ^= v[j * len + k];
            blockmix(x, y, r, t, w);
        }
    }

    private static void blockmix(int[] b, int[] y, int r, int[] x, int[] w) {
        System.arraycopy(b, (2 * r - 1) * 16, x, 0, 16);
        for (int i = 0; i < 2 * r; i++) {
            for (int k = 0; k < 16; k++) x[k] ^= b[i * 16 + k];
            salsa8(x, w);
            System.arraycopy(x, 0, y, ((i & 1) == 0 ? i / 2 : r + i / 2) * 16, 16);
        }
        System.arraycopy(y, 0, b, 0, 32 * r);
    }

    private static void salsa8(int[] b, int[] x) {
        System.arraycopy(b, 0, x, 0, 16);
        for (int i = 0; i < 4; i++) {
            quarter(x, 0, 4, 8, 12); quarter(x, 5, 9, 13, 1); quarter(x, 10, 14, 2, 6); quarter(x, 15, 3, 7, 11);
            quarter(x, 0, 1, 2, 3); quarter(x, 5, 6, 7, 4); quarter(x, 10, 11, 8, 9); quarter(x, 15, 12, 13, 14);
        }
        for (int i = 0; i < 16; i++) b[i] += x[i];
    }

    private static void quarter(int[] x, int a, int b, int c, int d) {
        x[b] ^= Integer.rotateLeft(x[a] + x[d], 7);
        x[c] ^= Integer.rotateLeft(x[b] + x[a], 9);
        x[d] ^= Integer.rotateLeft(x[c] + x[b], 13);
        x[a] ^= Integer.rotateLeft(x[d] + x[c], 18);
    }
}
