package com.ace.taskboard

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.text.HtmlCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.File
import java.net.URLEncoder
import java.security.KeyStore
import java.security.cert.CertificateException
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager

/**
 * Watches ULatina's Moodle in the background (WorkManager, every 30 min, survives
 * reboots and the app being closed) and notifies once per event: a new assignment
 * or quiz, due within 24 h, due within 2 h, overdue without a submission. Every two
 * hours it also looks for new grades; what they mean for the course is worked out by
 * the app when it opens. Uses the session the app saved when you connected Moodle
 * (dataDir/moodle-token, empty after disconnecting). It only reads.
 */
object MoodleWatch {
  private const val WORK = "ace-moodle-watch"
  const val CHANNEL = "moodle"
  const val GRADES = "grades"

  fun schedule(ctx: Context) {
    val req = PeriodicWorkRequestBuilder<MoodleWatchWorker>(30, TimeUnit.MINUTES)
      .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
      .build()
    WorkManager.getInstance(ctx).enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.UPDATE, req)
  }

  fun ensureChannel(ctx: Context) {
    if (Build.VERSION.SDK_INT >= 26) {
      val ch = NotificationChannel(CHANNEL, "Tareas de Moodle", NotificationManager.IMPORTANCE_HIGH)
      ch.description = "Nuevas entregas, entregas que vencen pronto y vencidas"
      val grades = NotificationChannel(GRADES, "Notas nuevas", NotificationManager.IMPORTANCE_DEFAULT)
      grades.description = "Cuando Moodle publica o cambia una nota"
      ctx.getSystemService(NotificationManager::class.java).createNotificationChannels(listOf(ch, grades))
    }
  }
}

class MoodleWatchWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
  private val site = "https://moodle.ulatina.edu.pa"
  private val prefs = ctx.getSharedPreferences("ace-moodle-watch", Context.MODE_PRIVATE)

  override suspend fun doWork(): Result {
    val token = File(applicationContext.dataDir, "moodle-token").takeIf { it.exists() }?.readText()?.trim()
    if (token.isNullOrEmpty()) return Result.success()
    return try {
      check(token)
      grades(token)
      prefs.edit().remove("expired").apply()
      Result.success()
    } catch (e: SessionExpired) {
      if (!prefs.getBoolean("expired", false)) {
        notify(9001, "Moodle se desconectó", "Abre Ace Taskboard → Ajustes → Conexión con Moodle para seguir recibiendo avisos.")
        prefs.edit().putBoolean("expired", true).apply()
      }
      Result.success()
    } catch (e: Exception) {
      Result.retry()
    }
  }

  private class SessionExpired : Exception()

  private data class Item(val id: Long, val name: String, val course: String, val due: Long, val overdue: Boolean, val url: String)

  private fun check(token: String) {
    val now = System.currentTimeMillis() / 1000
    val items = pending(token, now)
    val firstRun = !prefs.getBoolean("baseline", false)
    val seen = prefs.getStringSet("seen", emptySet())!!.toMutableSet()
    val sent = prefs.getStringSet("sent", emptySet())!!.toMutableSet()

    for (it in items) {
      val key = it.id.toString()
      val left = it.due - now
      when {
        it.overdue || left <= 0 -> once(sent, "late:$key") { notify(it, "Vencida sin entregar", "${it.name} · ${it.course}") }
        left <= 2 * 3600 -> once(sent, "2h:$key") { notify(it, "Vence en menos de 2 horas", "${it.name} · ${it.course} · ${fmt(it.due)}") }
        left <= 24 * 3600 -> once(sent, "24h:$key") { notify(it, "Vence mañana o antes", "${it.name} · ${it.course} · ${fmt(it.due)}") }
        !firstRun && key !in seen -> notify(it, "Nueva entrega en Moodle", "${it.name} · ${it.course} · vence ${fmt(it.due)}")
      }
      seen.add(key)
    }
    if (firstRun) {
      notify(9000, "Vigilando Moodle", if (items.isEmpty()) "No tienes entregas pendientes. Te aviso cuando aparezca algo." else "${items.size} entregas pendientes. Te aviso de las nuevas y de las que venzan.")
    }
    // forget what Moodle no longer lists (submitted or gone)
    val live = items.map { it.id.toString() }.toSet()
    seen.retainAll(live)
    sent.retainAll { s -> s.substringAfter(':') in live }
    prefs.edit().putStringSet("seen", seen).putStringSet("sent", sent).putBoolean("baseline", true).apply()
  }

  /** New or changed scores since the last look. The first look at a course is only the starting point. */
  private fun grades(token: String) {
    val now = System.currentTimeMillis()
    if (now - prefs.getLong("gradesAt", 0) < 110 * 60_000L) return
    val known = JSONObject(prefs.getString("grades", "{}")!!)
    val next = JSONObject()
    val me = (call(token, "core_webservice_get_site_info") as JSONObject).getLong("userid").toString()
    val courses = call(token, "core_enrol_get_users_courses", "userid" to me) as JSONArray
    for (i in 0 until courses.length()) {
      val course = courses.getJSONObject(i)
      val id = course.getLong("id").toString()
      val end = course.optLong("enddate") * 1000
      // Grades keep arriving for some weeks after a course ends.
      if (end in 1 until now - 45 * 86_400_000L) continue
      val before = known.optJSONObject(id)
      val items = try {
        (call(token, "gradereport_user_get_grade_items", "courseid" to id, "userid" to me) as JSONObject)
          .getJSONArray("usergrades").getJSONObject(0).getJSONArray("gradeitems")
      } catch (e: IllegalStateException) {
        // One course that hides its report must not stop the others, nor lose what was known.
        if (before != null) next.put(id, before)
        continue
      }
      val seen = JSONObject()
      for (j in 0 until items.length()) {
        val item = items.getJSONObject(j)
        val type = item.optString("itemtype")
        if (type == "course" || type == "category" || item.isNull("graderaw") || item.optBoolean("gradeishidden")) continue
        val key = item.getLong("id").toString()
        val score = item.getDouble("graderaw")
        seen.put(key, score)
        if (before == null) continue
        val had = if (before.has(key)) before.getDouble(key) else null
        if (had != null && kotlin.math.abs(had - score) < 0.005) continue
        val text = "${number(score)} de ${number(item.optDouble("grademax", 100.0))} · ${plain(course.optString("fullname")).substringAfter(" - ")}"
        notify(("g$id:$key").hashCode(), "${if (had == null) "Nota nueva" else "Cambió una nota"}: ${plain(item.optString("itemname"))}", text, MoodleWatch.GRADES)
      }
      next.put(id, seen)
    }
    prefs.edit().putString("grades", next.toString()).putLong("gradesAt", now).apply()
  }

  /** Names come with HTML entities ("Quiz &amp; taller"). */
  private fun plain(s: String): String = HtmlCompat.fromHtml(s, HtmlCompat.FROM_HTML_MODE_LEGACY).toString().trim()

  private fun number(x: Double): String = java.math.BigDecimal(x).setScale(2, java.math.RoundingMode.HALF_UP).stripTrailingZeros().toPlainString()

  /** One read. Moodle answers errors with a normal page, so they are told apart here. */
  private fun call(token: String, fn: String, vararg params: Pair<String, String>): Any {
    val form = listOf("wstoken" to token, "moodlewsrestformat" to "json", "wsfunction" to fn) + params
    val json = JSONTokener(post("$site/webservice/rest/server.php", form)).nextValue()
    if (json is JSONObject && (json.has("exception") || json.has("errorcode"))) {
      if (json.optString("errorcode") == "invalidtoken") throw SessionExpired()
      throw IllegalStateException(json.optString("message"))
    }
    return json
  }

  private inline fun once(sent: MutableSet<String>, key: String, block: () -> Unit) {
    if (sent.add(key)) block()
  }

  private fun pending(token: String, now: Long): List<Item> {
    val out = mutableListOf<Item>()
    var after: Long? = null
    repeat(10) {
      val params = mutableListOf("timesortfrom" to (now - 14 * 86400).toString(), "limitnum" to "50", "limittononsuspendedevents" to "1")
      if (after != null) params.add("aftereventid" to after.toString())
      val json = call(token, "core_calendar_get_action_events_by_timesort", *params.toTypedArray()) as JSONObject
      val events = json.optJSONArray("events") ?: return out
      for (i in 0 until events.length()) {
        val e = events.getJSONObject(i)
        val mod = e.optString("modulename")
        if (mod != "assign" && mod != "quiz") continue
        if (e.optJSONObject("action")?.optBoolean("actionable") != true) continue
        val course = e.optJSONObject("course")?.optString("fullname").orEmpty().substringAfter(" - ").trim()
        val due = e.optLong("timesort")
        out.add(Item(e.optLong("id"), e.optString("activityname").ifEmpty { e.optString("name") }.trim(), course, due, e.optBoolean("overdue") || due < now, e.optString("url")))
      }
      if (events.length() < 50) return out
      after = events.getJSONObject(events.length() - 1).optLong("id")
    }
    return out
  }

  private fun fmt(unix: Long): String {
    val f = SimpleDateFormat("EEE d MMM, h:mm a", Locale("es", "PA"))
    f.timeZone = TimeZone.getTimeZone("America/Panama")
    return f.format(Date(unix * 1000))
  }

  // ULatina's server leaves out its intermediate certificate: trust the system roots,
  // and if that fails, the bundled Sectigo chain (verification stays on).
  private val ssl: SSLContext by lazy {
    val system = tm(null)
    val ks = KeyStore.getInstance(KeyStore.getDefaultType()).apply { load(null, null) }
    val cf = CertificateFactory.getInstance("X.509")
    listOf(R.raw.sectigo_dv_r36, R.raw.sectigo_root_r46).forEachIndexed { i, res ->
      applicationContext.resources.openRawResource(res).use { ks.setCertificateEntry("ace$i", cf.generateCertificate(it)) }
    }
    val bundled = tm(ks)
    val both = object : X509TrustManager {
      override fun checkClientTrusted(chain: Array<X509Certificate>, auth: String) = system.checkClientTrusted(chain, auth)
      override fun checkServerTrusted(chain: Array<X509Certificate>, auth: String) {
        try { system.checkServerTrusted(chain, auth) } catch (e: CertificateException) { bundled.checkServerTrusted(chain, auth) }
      }
      override fun getAcceptedIssuers(): Array<X509Certificate> = system.acceptedIssuers + bundled.acceptedIssuers
    }
    SSLContext.getInstance("TLS").apply { init(null, arrayOf(both), null) }
  }

  private fun tm(ks: KeyStore?): X509TrustManager {
    val f = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
    f.init(ks)
    return f.trustManagers.filterIsInstance<X509TrustManager>().first()
  }

  private fun post(url: String, form: List<Pair<String, String>>): String {
    val body = form.joinToString("&") { (k, v) -> URLEncoder.encode(k, "UTF-8") + "=" + URLEncoder.encode(v, "UTF-8") }.toByteArray()
    val c = (java.net.URL(url).openConnection() as HttpsURLConnection).apply {
      sslSocketFactory = ssl.socketFactory
      requestMethod = "POST"
      doOutput = true
      connectTimeout = 30_000
      readTimeout = 60_000
      setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
      setRequestProperty("User-Agent", "MoodleMobile")
    }
    c.outputStream.use { it.write(body) }
    return c.inputStream.bufferedReader().use { it.readText() }
  }

  private fun notify(item: Item, title: String, text: String) = notify((item.id % 100000).toInt() + title.hashCode() % 7, title, text)

  private fun notify(id: Int, title: String, text: String, channel: String = MoodleWatch.CHANNEL) {
    val ctx = applicationContext
    if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
    MoodleWatch.ensureChannel(ctx)
    val open = PendingIntent.getActivity(ctx, 0, Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP), PendingIntent.FLAG_IMMUTABLE)
    val n = NotificationCompat.Builder(ctx, channel)
      .setSmallIcon(R.drawable.ic_notify)
      .setContentTitle(title)
      .setContentText(text)
      .setStyle(NotificationCompat.BigTextStyle().bigText(text))
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      .setContentIntent(open)
      .build()
    NotificationManagerCompat.from(ctx).notify(id, n)
  }
}
