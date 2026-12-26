package com.xavuo.testnet.keyprobe;

import android.app.Instrumentation;
import android.os.Bundle;
import java.io.File;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.UUID;

public final class Probe extends Instrumentation {
    @Override public void onCreate(Bundle args) { start(); }

    @Override public void onStart() {
        Bundle result = new Bundle();
        try {
            result.putString("phase", check());
            finish(-1, result);
        } catch (Exception e) {
            result.putString("phase", e.getClass().getSimpleName());
            finish(0, result);
        }
    }

    private static void reject(DeviceKey device, byte[] box, byte[] aad) throws Exception {
        try { device.unwrap(box, aad); } catch (GeneralSecurityException expected) { return; }
        throw new IllegalStateException();
    }

    private String check() throws Exception {
        File file = new File(getTargetContext().getNoBackupFilesDir(), "sample");
        byte[] aad = "XAVUO/testnet/v3/cache".getBytes("UTF-8");
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        if (!file.exists()) {
            UUID id = UUID.randomUUID();
            DeviceKey device = new DeviceKey(id);
            device.create();
            byte[] key = new byte[32];
            new SecureRandom().nextBytes(key);
            byte[] box = device.wrap(key, aad);
            Files.write(file.toPath(), ByteBuffer.allocate(108).putLong(id.getMostSignificantBits())
                .putLong(id.getLeastSignificantBits()).put(digest.digest(key)).put(box).array());
            return "wrapped";
        }
        ByteBuffer sample = ByteBuffer.wrap(Files.readAllBytes(file.toPath()));
        DeviceKey device = new DeviceKey(new UUID(sample.getLong(), sample.getLong()));
        byte[] hash = new byte[32], box = new byte[60];
        sample.get(hash).get(box);
        if (!Arrays.equals(hash, digest.digest(device.unwrap(box, aad)))) throw new IllegalStateException();
        reject(device, box, new byte[]{0});
        byte[] modified = box.clone();
        modified[0] ^= 1;
        reject(device, modified, aad);
        device.delete();
        reject(device, box, aad);
        Files.delete(file.toPath());
        return "verified";
    }
}
