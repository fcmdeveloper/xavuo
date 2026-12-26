package com.xavuo.testnet.keyprobe

import android.util.AtomicFile
import android.util.Base64
import android.view.HapticFeedbackConstants
import android.app.Dialog
import android.view.WindowManager
import com.google.zxing.BarcodeFormat
import com.journeyapps.barcodescanner.BarcodeView
import com.journeyapps.barcodescanner.DefaultDecoderFactory
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import java.io.File
import java.security.SecureRandom
import java.util.UUID
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

class DevicePackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext) = listOf<NativeModule>(XavuoDevice(context))
  override fun createViewManagers(context: ReactApplicationContext) = emptyList<ViewManager<*, *>>()
}

class XavuoDevice(private val app: ReactApplicationContext) : ReactContextBaseJavaModule(app) {
  override fun getName() = "XavuoDevice"
  private val rng = SecureRandom()
  private var scanner: Dialog? = null

  init {
    app.addLifecycleEventListener(object: LifecycleEventListener {
      override fun onHostPause() { scanner?.dismiss() }
      override fun onHostDestroy() { scanner?.dismiss() }
      override fun onHostResume() {}
    })
  }

  @ReactMethod fun scan(p: Promise) {
    app.runOnUiQueueThread {
      val host = app.currentActivity
      if (host == null || scanner != null) {
        p.reject("SCAN", "Camera unavailable")
        return@runOnUiQueueThread
      }
      try {
        val dialog = Dialog(host)
        val view = BarcodeView(host)
        view.decoderFactory = DefaultDecoderFactory(listOf(BarcodeFormat.QR_CODE))
        dialog.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        dialog.setContentView(view)
        var result: String? = null
        dialog.setOnDismissListener {
          view.pause()
          scanner = null
          p.resolve(result)
        }
        dialog.show()
        scanner = dialog
        val size = (host.resources.displayMetrics.widthPixels * .90).toInt()
        dialog.window?.setLayout(size, size)
        view.decodeSingle { code ->
          result = code.text.take(151)
          dialog.dismiss()
        }
        view.resume()
      } catch (_: Exception) {
        scanner?.dismiss()
        if (scanner == null) p.reject("SCAN", "Camera unavailable")
      }
    }
  }
  private val file = AtomicFile(File(app.noBackupFilesDir, "xavuo-testnet"))
  private val aad = "XAVUO/testnet/mobile/v1".toByteArray()

  private fun encode(data: ByteArray) = Base64.encodeToString(data, Base64.NO_WRAP)
  private fun runSafe(p: Promise, task: () -> Any?) {
    try { p.resolve(task()) } catch (_: Exception) { p.reject("DEVICE", "Local storage unavailable") }
  }

  @ReactMethod fun random(p: Promise) = runSafe(p) { encode(ByteArray(48).also(rng::nextBytes)) }
  @ReactMethod fun preferences(value: String, p: Promise) = runSafe(p) {
    val store = app.getSharedPreferences("preferences", 0)
    if (value.length == 4) store.edit().putString("ui", value).apply()
    store.getString("ui", "0001")
  }
  @ReactMethod fun load(p: Promise) = runSafe(p) {
    if (file.baseFile.exists()) String(file.readFully(), Charsets.UTF_8) else null
  }
  @ReactMethod fun save(blob: String, p: Promise) = runSafe(p) {
    require(blob.length <= 1048576)
    val stream = file.startWrite()
    try { stream.write(blob.toByteArray()); file.finishWrite(stream) }
    catch (e: Exception) { file.failWrite(stream); throw e }
    true
  }

  // Vault PBKDF2 must not monopolize the JS or native modules queue.
  @ReactMethod fun vaultKey(value: String, context: String, p: Promise) {
    Thread({
      runSafe(p) {
        val salt = Base64.decode(context, Base64.NO_WRAP)
        val chars = value.toCharArray()
        try {
          require(chars.size in 1..128 && salt.size in 1..512)
          val spec = PBEKeySpec(chars, salt, 600000, 256)
          try {
            val key = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
            try { encode(key) } finally { key.fill(0) }
          } finally { spec.clearPassword() }
        } finally { salt.fill(0); chars.fill(0.toChar()) }
      }
    }, "XavuoVault").start()
  }

  @ReactMethod fun derive(pin: String, proof: String, p: Promise) = runSafe(p) {
    require(pin.matches(Regex("[0-9]{6}")))
    val salt: ByteArray
    val challenge: String
    if (proof.isEmpty()) {
      check(!file.baseFile.exists())
      val id = UUID.randomUUID()
      val device = DeviceKey(id)
      device.create()
      salt = ByteArray(32).also(rng::nextBytes)
      challenge = id.toString() + "." + encode(device.wrap(salt, aad))
    } else {
      val parts = proof.split('.')
      require(parts.size == 2)
      salt = DeviceKey(UUID.fromString(parts[0])).unwrap(Base64.decode(parts[1], Base64.NO_WRAP), aad)
      challenge = proof
    }
    val spec = PBEKeySpec(pin.toCharArray(), salt, 600000, 256)
    try {
      val key = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
      Arguments.createMap().apply {
        putString("key", encode(key))
        putString("proof", challenge)
        key.fill(0)
      }
    } finally { spec.clearPassword(); salt.fill(0) }
  }

  @ReactMethod fun tap(success: Boolean) {
    app.runOnUiQueueThread {
      app.currentActivity?.window?.decorView?.performHapticFeedback(
        if (success && android.os.Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.CONFIRM
        else HapticFeedbackConstants.KEYBOARD_TAP)
    }
  }
}
