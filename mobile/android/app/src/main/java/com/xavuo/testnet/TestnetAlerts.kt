package com.xavuo.testnet.keyprobe

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.os.Handler
import android.os.Looper
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject

internal object TestnetAlerts {
  private const val id = 701
  private const val channel = "testnet.activity"
  private const val quiet = "testnet.count"
  private val handler = Handler(Looper.getMainLooper())
  var visible = false
  private var demo: Runnable? = null
  fun store(app: Context) = app.getSharedPreferences("public-watch", Context.MODE_PRIVATE)

  fun available(app: Context, sound: Boolean): Boolean {
    val manager = app.getSystemService(NotificationManager::class.java)
    val stream = NotificationChannel(if (sound) channel else quiet, "XAVUO Testnet" + (if(sound) " ♪" else ""),
      if(sound) NotificationManager.IMPORTANCE_HIGH else NotificationManager.IMPORTANCE_DEFAULT)
    stream.setShowBadge(true)
    if (!sound) stream.setSound(null, null)
    manager.createNotificationChannel(stream)
    val current = manager.getNotificationChannel(stream.id)
    return manager.areNotificationsEnabled() && current.importance != NotificationManager.IMPORTANCE_NONE && current.canShowBadge()
  }
  fun show(app: Context, count: Int, label: String, sound: Boolean = false, test: Boolean = false) {
    val manager = app.getSystemService(NotificationManager::class.java)
    if (!test) {
      demo?.let { handler.removeCallbacks(it) }
      demo = null
      manager.cancel(7)
    }
    if (count <= 0) { manager.cancel(6); return }
    if (!available(app, sound)) return
    val launch = app.packageManager.getLaunchIntentForPackage(app.packageName) ?: return
    val open = PendingIntent.getActivity(app, 6, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    manager.notify(if (test) 7 else 6, Notification.Builder(app, if (sound) channel else quiet)
      .setSmallIcon(com.xavuo.testnet.R.drawable.ic_message).setContentTitle("XAVUO Testnet")
      .setContentText(label).setNumber(count).setVisibility(Notification.VISIBILITY_SECRET)
      .setOnlyAlertOnce(!sound).setContentIntent(open).build())
  }
  fun preview(app: Context, label: String, sound: Boolean) {
    check(available(app,sound))
    demo?.let { handler.removeCallbacks(it) }
    demo = Runnable { runCatching { show(app,1,label,sound,true) } }
    handler.postDelayed(checkNotNull(demo),7000)
  }
  fun schedule(app: Context, delay: Long) {
    val scheduler = app.getSystemService(JobScheduler::class.java)
    if (store(app).getString("account",null) == null) { scheduler.cancel(id); return }
    val job = JobInfo.Builder(id,ComponentName(app,WatchJob::class.java))
      .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setMinimumLatency(delay).build()
    check(scheduler.schedule(job) == JobScheduler.RESULT_SUCCESS)
  }
  fun configure(app: Context, address: String, high: Long, count: Int, sound: Boolean, label: String) {
    val prefs = store(app)
    if (address.isEmpty()) {
      check(prefs.edit().clear().commit())
      schedule(app,0)
      return
    }
    require(high>0 && available(app,sound))
    val old = prefs.getString("account",null)
    val edit = prefs.edit()
    if (old != address) edit.clear()
    check(edit.putString("account",address).putLong("high",high).putInt("count",count)
      .putBoolean("sound",sound).putString("label",label).commit())
    if (old == null || !visible) {
      try { schedule(app,60000) }
      catch (error: Exception) { prefs.edit().clear().commit(); throw error }
    }
  }
}

// Only a public address and a ledger watermark. No profile access or transaction submission.
class WatchJob : JobService() {
  private val main = Handler(Looper.getMainLooper())
  private var current: JobParameters? = null
  private var socket: WebSocket? = null
  private val client = OkHttpClient.Builder().followRedirects(false).build()
  private val timeout = Runnable { finish() }
  private fun stop() {
    current = null
    socket?.cancel()
    socket = null
    main.removeCallbacks(timeout)
  }
  private fun finish() {
    val params = current ?: return
    stop()
    jobFinished(params,false)
    runCatching { TestnetAlerts.schedule(this,15*60*1000L) }
  }
  override fun onStopJob(params: JobParameters): Boolean { stop(); return true }
  override fun onStartJob(params: JobParameters): Boolean {
    val prefs = TestnetAlerts.store(this)
    val address = prefs.getString("account",null) ?: return false
    val high = prefs.getLong("high",0)
    if (high <= 0 || TestnetAlerts.visible) return false
    current = params
    main.postDelayed(timeout,16000)
    socket = client.newWebSocket(Request.Builder().url("wss://s.altnet.rippletest.net:51233").build(),
      object: WebSocketListener() {
        private var upper = 0L
        override fun onOpen(ws: WebSocket,response: Response) {
          ws.send(JSONObject().put("id",1).put("api_version",2).put("command","server_info").toString())
        }
        override fun onFailure(ws: WebSocket,t: Throwable,response: Response?) {
          main.post { if (socket === ws) finish() }
        }
        override fun onMessage(ws: WebSocket,text: String) {
          try {
            require(text.length <= 1000000)
            val data = JSONObject(text)
            require(data.getString("status")=="success")
            val result = data.getJSONObject("result")
            if (upper==0L) {
              val info = result.getJSONObject("info")
              val ledger = info.getJSONObject("validated_ledger")
              require(data.getInt("id")==1 && info.getInt("network_id")==1 && ledger.getInt("age") in 0..45)
              upper=ledger.getLong("seq")
              if (upper>high) {
                ws.send(JSONObject().put("command","account_tx").put("id",2).put("api_version",2)
                  .put("account",address).put("ledger_index_min",high+1).put("ledger_index_max",upper)
                  .put("binary",false).put("forward",false).put("limit",50).toString())
                return
              }
            } else {
              require(data.getInt("id")==2 && result.getString("account")==address && result.getBoolean("validated"))
              val rows=result.getJSONArray("transactions")
              val seen=mutableSetOf<String>()
              var newest=0L
              for(i in 0 until minOf(50,rows.length())) {
                val row=rows.optJSONObject(i) ?: continue
                val index=row.optLong("ledger_index")
                val meta=row.optJSONObject("meta") ?: continue
                val tx=row.optJSONObject("tx_json") ?: continue
                val memos=tx.optJSONArray("Memos") ?: continue
                val memo=memos.optJSONObject(0)?.optJSONObject("Memo")?.optString("MemoData") ?: continue
                val hash=row.optString("hash")
                if (index<=high || index>upper || !row.optBoolean("validated") || hash.length!=64 ||
                  meta.optString("TransactionResult")!="tesSUCCESS" || meta.optString("delivered_amount")!="1" ||
                  tx.optString("TransactionType")!="Payment" || tx.optString("Destination")!=address ||
                  tx.optString("Account")==address || memos.length()!=1 || memo.length !in 616..2038 ||
                  !memo.startsWith("01") || !memo.startsWith("0001",34) || !memo.startsWith("58563033",102)) continue
                seen.add(hash)
                newest=maxOf(newest,index)
              }
              main.post {
                if (socket !== ws) return@post
                if (!TestnetAlerts.visible && prefs.getString("account",null)==address &&
                    prefs.getLong("high",0)==high && newest>prefs.getLong("notified",0)) {
                  runCatching {
                    TestnetAlerts.show(this@WatchJob,prefs.getInt("count",0)+seen.size,
                      prefs.getString("label",null) ?: "XAVUO",prefs.getBoolean("sound",false))
                    prefs.edit().putLong("notified",newest).apply()
                  }
                }
                finish()
              }
              return
            }
          } catch (_: Exception) { /* Incomplete or invalid response, try on the next scheduled check. */ }
          main.post { if(socket === ws) finish() }
        }
      })
    return true
  }
}
