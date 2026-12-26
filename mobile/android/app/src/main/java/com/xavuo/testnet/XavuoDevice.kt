package com.xavuo.testnet.keyprobe

import android.hardware.biometrics.BiometricPrompt
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.AudioAttributes
import android.os.Build
import android.os.CancellationSignal
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.spec.GCMParameterSpec
import android.util.AtomicFile
import android.util.Base64
import android.view.HapticFeedbackConstants
import android.app.Dialog
import android.webkit.WebView
import android.webkit.WebViewClient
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
  private val mediaPool = java.util.concurrent.Executors.newFixedThreadPool(3)
  private val mediaClient = okhttp3.OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
    .callTimeout(15, java.util.concurrent.TimeUnit.SECONDS).build()

  @ReactMethod fun nftMedia(gateway: Int, path: String, promise: Promise) {
    mediaPool.execute { promise.resolve(runCatching { fetchNft(gateway, path) }.getOrNull()) }
  }
  private fun fetchNft(gateway: Int, path: String): String? {
    val host = listOf("ipfs.filebase.io","ipfs.aleph.cloud","gateway.pinata.cloud").getOrNull(gateway) ?: return null
    if (path.length > 512 || !Regex("(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{50,110})(/[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,127})*").matches(path)) return null
    val request = okhttp3.Request.Builder().url("https://$host/ipfs/$path").build()
    val bytes = mediaClient.newCall(request).execute().use { response ->
      if (response.code != 200) return null
      val source = response.body?.source() ?: return null
      if (source.request(8388609L)) return null
      source.readByteArray()
    }
    if (bytes.size <= 65536) {
      val text = bytes.toString(Charsets.UTF_8)
      if (text.trimStart().startsWith("{")) return text
    }
    val options = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
    android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
    if (options.outMimeType !in listOf("image/png","image/jpeg") || options.outWidth !in 1..4096 || options.outHeight !in 1..4096) return null
    options.inJustDecodeBounds = false
    options.inSampleSize = 1
    while (maxOf(options.outWidth, options.outHeight) / options.inSampleSize > 384) options.inSampleSize *= 2
    val bitmap = android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: return null
    val out = java.io.ByteArrayOutputStream()
    try {
      if (!bitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG, 89, out)) return null
    } finally { bitmap.recycle() }
    return "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
  }

  // The document provider only receives or returns ciphertext.
  private var document: Pair<String,Promise>? = null
  private var resetRequest: Pair<String, Promise>? = null

  @Suppress("DEPRECATION")
  @ReactMethod fun resetLocal(reason: String, p: Promise) {
    app.runOnUiQueueThread {
      try {
        check(resetRequest == null)
        val lock = checkNotNull(app.getSystemService(android.app.KeyguardManager::class.java))
        check(lock.isDeviceSecure)
        val intent = checkNotNull(lock.createConfirmDeviceCredentialIntent("XAVUO", reason))
        val expected = savedProof()
        checkNotNull(app.currentActivity).startActivityForResult(intent, 47022)
        resetRequest = Pair(expected, p)
      } catch (_: Exception) { p.reject("RESET", "Device lock unavailable") }
    }
  }

  private fun clearLocal(expected: String): Boolean {
    check(savedProof() == expected)
    TestnetAlerts.configure(app, "", 0, 0, false, "")
    TestnetAlerts.show(app, 0, "")
    check(app.getSharedPreferences("preferences", 0).edit().clear().commit())
    val store = keyStore()
    val prefixes = listOf("XAVUO.Testnet.Biometry.", "XAVUO.Testnet.DeviceAccess.", "com.xavuo.testnet.cache.v3.")
    val slots = store.aliases().toList().filter { alias -> prefixes.any { alias.startsWith(it) } }
    slots.forEach { store.deleteEntry(it) }
    check(bioStore.edit().clear().commit())
    synchronized(avatarLock) { avatarFolder.deleteRecursively() }
    file.delete()
    check(listOf("", ".new", ".bak").none { File(file.baseFile.path + it).exists() })
    return true
  }

  private val picker = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: android.app.Activity, requestCode: Int, resultCode: Int, data: android.content.Intent?) {
      if (requestCode == 47022) {
        val (expected, promise) = resetRequest ?: return
        resetRequest = null
        if (resultCode != android.app.Activity.RESULT_OK) promise.resolve(false)
        else runSafe(promise) { clearLocal(expected) }
        return
      }
      if (requestCode != 47021) return
      val (payload, promise) = document ?: return
      document = null
      val uri = data?.data
      if (resultCode != android.app.Activity.RESULT_OK || uri == null) { promise.resolve(null); return }
      Thread {
        runSafe(promise) {
          require(uri.scheme == "content")
          if (payload.isEmpty()) {
            val output = java.io.ByteArrayOutputStream()
            checkNotNull(app.contentResolver.openInputStream(uri)).use { input ->
              val bytes = ByteArray(16384)
              while (true) {
                val n = input.read(bytes)
                if (n < 0) break
                require(output.size()+n <= 1600000)
                output.write(bytes,0,n)
              }
            }
            val fileData = output.toString("US-ASCII")
            require(fileData.startsWith("XAVUO-BACKUP-1."))
            fileData
          } else {
            checkNotNull(app.contentResolver.openOutputStream(uri,"wt")).use { it.write(payload.toByteArray(Charsets.US_ASCII)) }
            "saved"
          }
        }
      }.start()
    }
  }
  @ReactMethod fun backupDocument(payload: String, p: Promise) {
    app.runOnUiQueueThread {
      try {
        require(document==null && (payload.isEmpty() || (payload.startsWith("XAVUO-BACKUP-1.") && payload.length<=1600000)))
        val save = payload.isNotEmpty()
        val intent = android.content.Intent(if (save) android.content.Intent.ACTION_CREATE_DOCUMENT else android.content.Intent.ACTION_OPEN_DOCUMENT)
        intent.type = if (save) "application/octet-stream" else "*/*"
        intent.addCategory(android.content.Intent.CATEGORY_OPENABLE)
        if(save) intent.putExtra(android.content.Intent.EXTRA_TITLE,"XAVUO-"+System.currentTimeMillis()+".xavuo")
        checkNotNull(app.currentActivity).startActivityForResult(intent,47021)
        document = Pair(payload,p)
      } catch (_: Exception) { p.reject("DOCUMENT","Unavailable") }
    }
  }
  @Volatile private var listener: java.net.ServerSocket? = null
  @Volatile private var connection: java.net.Socket? = null
  private fun wifi(): android.net.LinkAddress {
    val manager = app.getSystemService(android.net.ConnectivityManager::class.java)
    val net = checkNotNull(manager.activeNetwork)
    require(manager.getNetworkCapabilities(net)?.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)==true)
    return checkNotNull(manager.getLinkProperties(net)).linkAddresses.first { it.address is java.net.Inet4Address && it.address.isSiteLocalAddress && it.prefixLength in 1..30 }
  }
  private fun neighbor(local: android.net.LinkAddress, peer: java.net.InetAddress) {
    require(peer is java.net.Inet4Address && peer.isSiteLocalAddress && peer != local.address)
    val mask = -1 shl (32-local.prefixLength)
    fun subnet(ip:java.net.InetAddress)=java.nio.ByteBuffer.wrap(ip.address).int and mask
    require(subnet(peer)==subnet(local.address))
  }
  @ReactMethod fun stopMove() {
    runCatching { listener?.close() }
    runCatching { connection?.close() }
    listener=null
    connection=null
  }
  @ReactMethod fun listenMove(p:Promise) {
    stopMove()
    runSafe(p) {
      val address=wifi().address
      val server=java.net.ServerSocket(0,1,address)
      server.soTimeout=180000
      listener=server
      address.hostAddress + "|" + server.localPort
    }
  }
  @ReactMethod fun readMove(p:Promise) {
    val server=listener
    Thread {
      runSafe(p) {
        checkNotNull(server).use {
          server.accept().use { peer ->
            if(listener!==server) throw java.io.IOException()
            connection=peer
            server.close()
            neighbor(wifi(),peer.inetAddress)
            peer.soTimeout=15000
            val input=java.io.DataInputStream(peer.getInputStream())
            val size=input.readInt()
            require(size in 100..1600000)
            val content=ByteArray(size)
            input.readFully(content)
            String(content,Charsets.US_ASCII)
          }
        }
      }
    }.start()
  }
  @ReactMethod fun sendMove(host:String,port:Int,packet:String,p:Promise) {
    stopMove()
    val socket=java.net.Socket()
    connection=socket
    Thread {
      runSafe(p) {
        socket.use {
          require(port in 10240..65535 && packet.length in 100..1600000 && host.matches(Regex("[0-9.]{7,15}")))
          val local=wifi()
          val remote=java.net.InetAddress.getByName(host)
          neighbor(local,remote)
          socket.bind(java.net.InetSocketAddress(local.address,0))
          socket.connect(java.net.InetSocketAddress(remote,port),10000)
          val output=java.io.DataOutputStream(socket.getOutputStream())
          output.writeInt(packet.length)
          output.write(packet.toByteArray(Charsets.US_ASCII))
          output.flush()
          true
        }
      }
    }.start()
  }
  override fun getName() = "XavuoDevice"
  private val rng = SecureRandom()
  private var scanner: Dialog? = null

  init {
    app.addActivityEventListener(picker)
    app.addLifecycleEventListener(object: LifecycleEventListener {
      override fun onHostPause() {
        stopMove()
        auth?.cancel()
        scanner?.dismiss()
        runCatching { TestnetAlerts.pause(app) }
      }
      override fun onHostDestroy() { scanner?.dismiss() }
      override fun onHostResume() { TestnetAlerts.resume() }
    })
  }

  private var lab: WebView? = null

  // Load the packaged document in a secure origin, with all network and file access denied.
  @ReactMethod fun mlsCheck(p: Promise) = startMLS(null,p)
  @ReactMethod fun mls(input: String, p: Promise) {
    if (input.length !in 1..180000 || !input.matches(Regex("[a-zA-Z0-9+/]+=*"))) { p.resolve(false); return }
    startMLS(input,p)
  }
  private fun startMLS(input: String?, p: Promise) {
    app.runOnUiQueueThread {
      if (lab != null || app.currentActivity == null) {
        p.resolve(false)
        return@runOnUiQueueThread
      }
      val handler = android.os.Handler(android.os.Looper.getMainLooper())
      val deadline = android.os.SystemClock.elapsedRealtime() + 20000
      fun finish(ok: Any) {
        lab?.destroy()
        lab = null
        p.resolve(ok)
      }
      try {
        val html = app.assets.open("MLSCheck.html").bufferedReader().use { it.readText() }
        val view = WebView(app)
        lab = view
        view.settings.apply {
          blockNetworkLoads = true
          allowFileAccess = false
          allowContentAccess = false
          domStorageEnabled = false
          javaScriptEnabled = true
        }
        view.webViewClient = object : WebViewClient() {
          override fun shouldOverrideUrlLoading(view: WebView, request: android.webkit.WebResourceRequest) = true
        }
        val page = if (input == null) html else html.replace("<title>", "<meta name=mls content='$input'><title>")
        view.loadDataWithBaseURL("https://appassets.androidplatform.net/", page, "text/html", "utf-8", null)
        handler.postDelayed(object : Runnable {
          override fun run() {
            if (lab !== view) return
            val status = view.title
            if (status == "mls-ok" || status == "mls-failed" || status == "mls-unavailable" ||
              android.os.SystemClock.elapsedRealtime() >= deadline || !TestnetAlerts.visible) {
              finish(status == "mls-ok")
            } else if (status == "mls-done" && input != null) {
              view.evaluateJavascript("globalThis.xavuoResult") { raw ->
                if (lab === view) finish(if (TestnetAlerts.visible) raw.trim('"') else false)
              }
              handler.postDelayed({ if (lab === view) finish(false) }, 3000)
            } else handler.postDelayed(this,200)
          }
        },200)
      } catch (_: Exception) { finish(false) }
    }
  }

  @ReactMethod fun scan(p: Promise) = startScanner(false, p)
  @ReactMethod fun scanMLS(p: Promise) = startScanner(true, p)
  private fun startScanner(group: Boolean, p: Promise) {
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
        val progress = android.widget.TextView(host)
        if (group) {
          val layout = android.widget.FrameLayout(host)
          layout.addView(view)
          progress.text = "XAVUO  ·  MLS"
          progress.textSize = 17f
          progress.setTextColor(android.graphics.Color.WHITE)
          progress.setBackgroundColor(0xCC101820.toInt())
          progress.gravity = android.view.Gravity.CENTER
          progress.setPadding(16, 24, 16, 24)
          layout.addView(progress, android.widget.FrameLayout.LayoutParams(-1, -2, android.view.Gravity.BOTTOM))
          dialog.setContentView(layout)
        } else dialog.setContentView(view)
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
        if (group) {
          var transfer: String? = null
          val frames = mutableMapOf<Int,String>()
          view.decodeContinuous { code ->
            if (scanner !== dialog || code.text.length > 430) return@decodeContinuous
            val parts = code.text.split(':')
            if (parts.size != 5 || parts[0] != "XVM1" || parts[1].length != 24 ||
                parts[4].length !in 1..384) return@decodeContinuous
            val count = parts[2].toIntOrNull() ?: return@decodeContinuous
            val index = parts[3].toIntOrNull() ?: return@decodeContinuous
            val id = parts[1] + ":" + count
            if (count !in 1..96 || index !in 0 until count || frames.containsKey(index) ||
                (transfer != null && transfer != id)) return@decodeContinuous
            transfer = id
            frames[index] = code.text
            progress.text = "MLS  ·  " + frames.size + " / " + count
            if (frames.size == count) {
              result = (0 until count).joinToString("\n") { frames.getValue(it) }
              dialog.dismiss()
            }
          }
        } else view.decodeSingle { code ->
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

  @ReactMethod fun copyMessage(text: String, p: Promise) = runSafe(p) {
    require(text.length in 1..4096)
    val clip = android.content.ClipData.newPlainText("XAVUO", text)
    clip.description.extras = android.os.PersistableBundle().apply {
      putBoolean("android.content.extra.IS_SENSITIVE", true)
    }
    checkNotNull(app.getSystemService(android.content.ClipboardManager::class.java)).setPrimaryClip(clip)
    true
  }

  @ReactMethod fun copyAddress(address: String, p: Promise) = runSafe(p) {
    require(address.matches(Regex("r[1-9A-HJ-NP-Za-km-z]{24,34}")))
    val clipboard = checkNotNull(app.getSystemService(android.content.ClipboardManager::class.java))
    clipboard.setPrimaryClip(android.content.ClipData.newPlainText("XRPL Testnet", address))
    true
  }

  @ReactMethod fun random(p: Promise) = runSafe(p) { encode(ByteArray(48).also(rng::nextBytes)) }
  @ReactMethod fun preferences(value: String, p: Promise) = runSafe(p) {
    val store = app.getSharedPreferences("preferences", 0)
    if (value.length == 4) store.edit().putString("ui", value).apply()
    store.getString("ui", "0001")
  }
  private val avatarLock = Any()
  private val avatarFolder get() = File(app.cacheDir, "xavuo-avatar-v1")

  @ReactMethod fun avatarCache(slot: String, operation: String, blob: String, p: Promise) = runSafe(p) {
    synchronized(avatarLock) {
      val folder = avatarFolder
      if (operation == "clear") {
        folder.deleteRecursively()
        return@synchronized null
      }
      require(Regex("[0-9a-f]{64}").matches(slot))
      val target = AtomicFile(File(folder, slot))
      when (operation) {
        "read" -> {
          val age = System.currentTimeMillis() - target.baseFile.lastModified()
          if (age !in 0L..86400000L || target.baseFile.length() !in 1L..600000L) {
            target.delete()
            null
          } else String(target.readFully(), Charsets.US_ASCII)
        }
        "write" -> {
          if (blob.isEmpty()) target.delete()
          else {
            require(blob.length <= 600000)
            check(folder.isDirectory || folder.mkdirs())
            val stream = target.startWrite()
            try {
              stream.write(blob.toByteArray(Charsets.US_ASCII))
              target.finishWrite(stream)
            } catch (e: Exception) { target.failWrite(stream); throw e }
          }
          null
        }
        else -> error("Unknown avatar cache action")
      }
    }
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

  private fun makeProof(): String {
    val id = UUID.randomUUID()
    val device = DeviceKey(id)
    val salt = ByteArray(32).also(rng::nextBytes)
    device.create()
    try { return id.toString() + "." + encode(device.wrap(salt, aad)) }
    catch (e: Exception) { device.delete(); throw e }
    finally { salt.fill(0) }
  }

  private fun savedProof() = org.json.JSONArray(String(file.readFully(), Charsets.UTF_8)).getString(1)

  @ReactMethod fun preparePin(expected: String, p: Promise) = runSafe(p) {
    check(savedProof() == expected)
    makeProof()
  }

  @ReactMethod fun retirePin(id: String, p: Promise) = runSafe(p) {
    val obsolete = UUID.fromString(id)
    check(UUID.fromString(savedProof().substringBefore('.')) != obsolete)
    DeviceKey(obsolete).delete()
    true
  }

  @ReactMethod fun derive(pin: String, proof: String, p: Promise) = runSafe(p) {
    require(pin.matches(Regex("[0-9]{6}")))
    if (proof.isEmpty()) check(!file.baseFile.exists())
    val challenge = if (proof.isEmpty()) makeProof() else proof
    val parts = challenge.split('.')
    require(parts.size == 2)
    val salt = DeviceKey(UUID.fromString(parts[0])).unwrap(Base64.decode(parts[1], Base64.NO_WRAP), aad)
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

  private val bioStore by lazy { app.getSharedPreferences("local-unlock", 0) }
  private var auth: CancellationSignal? = null
  private fun slot(id: String) = "XAVUO.Testnet.Biometry." + UUID.fromString(id)
  private fun keyStore() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

  // Separate, revocable key for profiles explicitly opened without an app prompt.
  @ReactMethod fun deviceAccess(id: String, action: String, value: String, p: Promise) = runSafe(p) {
    val alias = "XAVUO.Testnet.DeviceAccess." + UUID.fromString(id)
    val store = keyStore()
    when (action) {
      "clear" -> {
        if (store.containsAlias(alias)) store.deleteEntry(alias)
        check(bioStore.edit().remove(alias).commit())
        ""
      }
      "store" -> {
        check(!store.containsAlias(alias))
        val secret = Base64.decode(value, Base64.NO_WRAP)
        try {
          require(secret.size == 32)
          val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
          generator.init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setUnlockedDeviceRequired(true).build())
          val cipher = Cipher.getInstance("AES/GCM/NoPadding")
          cipher.init(Cipher.ENCRYPT_MODE, generator.generateKey())
          require(cipher.iv.size == 12)
          cipher.updateAAD(alias.toByteArray())
          val box = cipher.iv + cipher.doFinal(secret)
          check(bioStore.edit().putString(alias, encode(box)).commit())
          ""
        } catch (e: Exception) {
          store.deleteEntry(alias)
          throw e
        } finally { secret.fill(0) }
      }
      "read" -> {
        val stored = bioStore.getString(alias, null) ?: return@runSafe ""
        val box = Base64.decode(stored, Base64.NO_WRAP)
        require(box.size == 60)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, store.getKey(alias, null), GCMParameterSpec(128, box, 0, 12))
        cipher.updateAAD(alias.toByteArray())
        val secret = cipher.doFinal(box, 12, box.size - 12)
        try { require(secret.size == 32); encode(secret) } finally { secret.fill(0) }
      }
      else -> error("Unknown action")
    }
  }

  @ReactMethod fun hasBio(id: String, p: Promise) = runSafe(p) {
    bioStore.contains(slot(id)) && keyStore().containsAlias(slot(id))
  }
  @ReactMethod fun clearBio(id: String, p: Promise) = runSafe(p) {
    val alias = slot(id)
    keyStore().deleteEntry(alias)
    check(bioStore.edit().remove(alias).commit())
    true
  }
  @ReactMethod fun biometric(id: String, value: String, title: String, cancel: String, p: Promise) {
    app.runOnUiQueueThread {
      val signal = CancellationSignal()
      fun reject() {
        if (auth === signal) auth = null
        p.reject("BIOMETRY", "Authentication unavailable")
      }
      try {
        val activity = checkNotNull(app.currentActivity)
        check(auth == null)
        auth = signal
        val alias = slot(id)
        val enroll = value.isNotEmpty()
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        val box = if (enroll) {
          val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setUserAuthenticationRequired(true).setInvalidatedByBiometricEnrollment(true)
          if (Build.VERSION.SDK_INT >= 30) spec.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
          val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
          generator.init(spec.build())
          cipher.init(Cipher.ENCRYPT_MODE, generator.generateKey())
          null
        } else {
          val bytes = Base64.decode(checkNotNull(bioStore.getString(alias, null)), Base64.NO_WRAP)
          require(bytes.size == 60)
          cipher.init(Cipher.DECRYPT_MODE, keyStore().getKey(alias, null), GCMParameterSpec(128, bytes, 0, 12))
          bytes
        }
        val prompt = BiometricPrompt.Builder(activity).setTitle(title)
          .setNegativeButton(cancel, app.mainExecutor) { _, _ -> reject() }
        if (Build.VERSION.SDK_INT >= 30) prompt.setAllowedAuthenticators(android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_STRONG)
        prompt.build().authenticate(BiometricPrompt.CryptoObject(cipher), signal, app.mainExecutor,
          object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationError(code: Int, description: CharSequence?) = reject()
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
              if (auth !== signal || signal.isCanceled) return reject()
              auth = null
              runSafe(p) {
                val unlocked = checkNotNull(result.cryptoObject?.cipher)
                unlocked.updateAAD(alias.toByteArray())
                if (box == null) {
                  val secret = Base64.decode(value, Base64.NO_WRAP)
                  try {
                    require(secret.size == 32 && unlocked.iv.size == 12)
                    val wrapped = unlocked.iv + unlocked.doFinal(secret)
                    check(bioStore.edit().putString(alias, encode(wrapped)).commit())
                    ""
                  } finally { secret.fill(0) }
                } else {
                  val secret = unlocked.doFinal(box, 12, box.size - 12)
                  try { encode(secret) } finally { secret.fill(0) }
                }
              }
            }
          })
      } catch (_: Exception) { reject() }
    }
  }

  @ReactMethod fun requestBadge(p: Promise) = runSafe(p) { TestnetAlerts.available(app,false) }
  @ReactMethod fun badge(count: Int, label: String, announce: Boolean) {
    app.runOnUiQueueThread { runCatching { TestnetAlerts.show(app,count,label) } }
  }
  @ReactMethod fun watchActivity(address: String, high: Double, count: Int, sound: Boolean, label: String, p: Promise) {
    app.runOnUiQueueThread {
      runSafe(p) { TestnetAlerts.configure(app,address,high.toLong(),count,sound,label); true }
    }
  }
  @ReactMethod fun demoAlert(label: String, count: Int, sound: Boolean, p: Promise) {
    app.runOnUiQueueThread {
      runSafe(p) { TestnetAlerts.preview(app,label,sound); true }
    }
  }
  private val tones = listOf("a-message.wav", "message.wav", "chat-message.wav")
  @ReactMethod fun hasTones(p: Promise) {
    p.resolve(runCatching { tones.all { file -> app.assets.openFd(file).use { it.length > 0 } } }.getOrDefault(false))
  }
  private var chime: MediaPlayer? = null
  @ReactMethod fun alertTone(choice: Int) {
    app.runOnUiQueueThread {
      chime?.release()
      chime = null
      val file = tones.getOrNull(choice - 1)
      if (file != null && app.currentActivity?.hasWindowFocus() == true &&
          app.getSystemService(AudioManager::class.java).ringerMode == AudioManager.RINGER_MODE_NORMAL) {
        val player = MediaPlayer()
        fun finish() {
          if (chime === player) chime = null
          player.release()
        }
        try {
          chime = player
          player.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
          app.assets.openFd(file).use { player.setDataSource(it.fileDescriptor, it.startOffset, it.length) }
          player.setVolume(0.45f, 0.45f)
          player.setOnCompletionListener { finish() }
          player.setOnErrorListener { _, _, _ -> finish(); true }
          player.setOnPreparedListener { if (chime === it && app.currentActivity?.hasWindowFocus() == true) it.start() else finish() }
          player.prepareAsync()
        } catch (_: Exception) { finish() }
      }
    }
  }

  @ReactMethod fun tap(success: Boolean) {
    app.runOnUiQueueThread {
      app.currentActivity?.window?.decorView?.performHapticFeedback(
        if (success && android.os.Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.CONFIRM
        else HapticFeedbackConstants.KEYBOARD_TAP)
    }
  }
}
