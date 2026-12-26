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
  const val handoffMs = 20_000L
  private const val channel = "testnet.activity"
  private const val quiet = "testnet.count"
  private val handler = Handler(Looper.getMainLooper())
  var visible = false
  private var transition: ActivityProbe? = null
  fun resume() {
    visible = true
    transition?.stop()
    transition = null
  }
  fun pause(app: Context) {
    visible = false
    transition?.stop()
    if (store(app).contains("account")) {
      transition = ActivityProbe(app,true) {}
      // The short stream and the scheduled catch-up must survive each other's failures.
      try { transition?.start() } finally { schedule(app,handoffMs) }
    }
  }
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
    return manager.areNotificationsEnabled() && current.importance != NotificationManager.IMPORTANCE_NONE
  }
  fun show(app: Context, count: Int, label: String, sound: Boolean = false, test: Boolean = false): Boolean {
    val manager = app.getSystemService(NotificationManager::class.java)
    if (!test) {
      demo?.let { handler.removeCallbacks(it) }
      demo = null
      manager.cancel(7)
    }
    if (count <= 0) { manager.cancel(6); return true }
    if (!available(app, sound)) return false
    val launch = app.packageManager.getLaunchIntentForPackage(app.packageName) ?: return false
    val open = PendingIntent.getActivity(app, 6, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    manager.notify(if (test) 7 else 6, Notification.Builder(app, if (sound) channel else quiet)
      .setSmallIcon(com.xavuo.testnet.R.drawable.ic_message).setContentTitle("XAVUO Testnet")
      .setContentText(label).setNumber(count).setVisibility(Notification.VISIBILITY_SECRET)
      .setOnlyAlertOnce(!sound).setContentIntent(open).build())
    return true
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
    // Scheduling can fail independently of the permission to listen. Keep the
    // opt-in snapshot for the short WebSocket and report the error to Settings.
    if (old != address || !visible) schedule(app,handoffMs)
  }
}

// Only a public address and a ledger watermark. No profile access or transaction submission.
class WatchJob : JobService() {
  private var probe: ActivityProbe? = null
  override fun onStopJob(params: JobParameters): Boolean {
    probe?.stop()
    probe = null
    return true
  }
  override fun onStartJob(params: JobParameters): Boolean {
    probe = ActivityProbe(this,false) {
      jobFinished(params,false)
      runCatching { TestnetAlerts.schedule(this,15*60*1000L) }
    }
    return probe?.start() == true
  }
}

// Read one bounded history window. During handoff a validated account event
// can trigger another read before the OS freezes the background process.
private class ActivityProbe(val app: Context, val follow: Boolean, val done: () -> Unit) {
  companion object {
    private val client = OkHttpClient.Builder().followRedirects(false).build()
  }
  private val main = Handler(Looper.getMainLooper())
  @Volatile private var socket: WebSocket? = null
  private val timeout = Runnable { finish() }
  private var deadline = 0L
  fun stop() {
    socket?.cancel()
    socket = null
    main.removeCallbacks(timeout)
  }
  private fun finish() {
    if(socket == null)return
    stop()
    done()
  }
  fun start(): Boolean {
    val prefs = TestnetAlerts.store(app)
    val address = prefs.getString("account",null) ?: return false
    val high = prefs.getLong("high",0)
    if (high <= 0 || TestnetAlerts.visible) return false
    val duration = if(follow) TestnetAlerts.handoffMs else 16000L
    deadline = android.os.SystemClock.elapsedRealtime() + duration
    main.postDelayed(timeout,duration)
    socket = client.newWebSocket(Request.Builder().url("wss://s.altnet.rippletest.net:51233").build(),
      object: WebSocketListener() {
        private var upper = 0L
        private var reads = 0
        private fun history(ws: WebSocket) {
          if(upper<=high || ++reads>3)return
          ws.send(JSONObject().put("command","account_tx").put("id",2).put("api_version",2)
            .put("account",address).put("ledger_index_min",high+1).put("ledger_index_max",upper)
            .put("binary",false).put("forward",false).put("limit",50).toString())
        }
        override fun onOpen(ws: WebSocket,response: Response) {
          ws.send(JSONObject().put("id",1).put("api_version",2).put("command","server_info").toString())
        }
        override fun onFailure(ws: WebSocket,t: Throwable,response: Response?) {
          main.post { if (socket === ws) finish() }
        }
        override fun onMessage(ws: WebSocket,text: String) {
          try {
            require(text.length <= 1000000 && android.os.SystemClock.elapsedRealtime() <= deadline && socket === ws)
            val data = JSONObject(text)
            if (follow && upper>0 && data.optString("type")=="transaction") {
              val index = data.optLong("ledger_index")
              if(data.optBoolean("validated") && index>upper) {
                upper=index
                history(ws)
              }
              return
            }
            require(data.getString("status")=="success")
            val result = data.getJSONObject("result")
            if (upper==0L) {
              val info = result.getJSONObject("info")
              val ledger = info.getJSONObject("validated_ledger")
              require(data.getInt("id")==1 && info.getInt("network_id")==1 && ledger.getInt("age") in 0..45)
              upper=ledger.getLong("seq")
              if(follow) {
                ws.send(JSONObject().put("command","subscribe").put("id",3).put("api_version",2)
                  .put("accounts",org.json.JSONArray().put(address)).toString())
                return
              }
              if(upper>high) { history(ws);return }
            } else if(data.getInt("id")==3 && follow) {
              history(ws)
              return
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
                  !memo.startsWith("01") || !memo.startsWith("0001",34) ||
                  !(memo.startsWith("58563033",102) ||
                    (memo.length==1894 && memo.startsWith("58563034",102)))) continue
                seen.add(hash)
                newest=maxOf(newest,index)
              }
              if(follow && newest<=prefs.getLong("notified",0))return
              main.post {
                if (socket !== ws) return@post
                if (!TestnetAlerts.visible && prefs.getString("account",null)==address &&
                    prefs.getLong("high",0)==high && newest>prefs.getLong("notified",0)) {
                  runCatching {
                    val posted = TestnetAlerts.show(app,prefs.getInt("count",0)+seen.size,
                      prefs.getString("label",null) ?: "XAVUO",prefs.getBoolean("sound",false))
                    if (posted) prefs.edit().putLong("notified",newest).apply()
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
