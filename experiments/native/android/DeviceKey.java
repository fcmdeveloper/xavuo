package com.xavuo.testnet.keyprobe;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.nio.ByteBuffer;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class DeviceKey {
    private final String alias;
    private final KeyStore store;

    DeviceKey(UUID profile) throws Exception {
        alias = "com.xavuo.testnet.cache.v3." + profile;
        store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
    }

    void create() throws Exception {
        if (store.containsAlias(alias)) throw new GeneralSecurityException();
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(alias,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).setUnlockedDeviceRequired(true).build());
        generator.generateKey();
    }

    private SecretKey load() throws Exception {
        SecretKey key = (SecretKey) store.getKey(alias, null);
        if (key == null || key.getEncoded() != null) throw new GeneralSecurityException();
        return key;
    }

    byte[] wrap(byte[] key, byte[] context) throws Exception {
        if (key.length != 32 || context.length == 0) throw new GeneralSecurityException();
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, load());
        cipher.updateAAD(context);
        if (cipher.getIV().length != 12) throw new GeneralSecurityException();
        return ByteBuffer.allocate(60).put(cipher.getIV()).put(cipher.doFinal(key)).array();
    }

    byte[] unwrap(byte[] box, byte[] context) throws Exception {
        if (box.length != 60 || context.length == 0) throw new GeneralSecurityException();
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, load(), new GCMParameterSpec(128, box, 0, 12));
        cipher.updateAAD(context);
        return cipher.doFinal(box, 12, 48);
    }

    void delete() throws Exception { store.deleteEntry(alias); }
}
