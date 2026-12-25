package com.ace.taskboard

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.webkit.JavascriptInterface
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

/** The phone's notifications: what the watcher finds (MoodleWatch.kt) and how a submission ended. */
object Notices {
  const val TASKS = "moodle"
  const val GRADES = "grades"
  const val CLASSES = "classes"
  private const val HANDIN = "handin"

  fun ensureChannels(ctx: Context) {
    if (Build.VERSION.SDK_INT < 26) return
    fun channel(id: String, name: String, about: String, importance: Int) = NotificationChannel(id, name, importance).apply { description = about }
    ctx.getSystemService(NotificationManager::class.java).createNotificationChannels(
      listOf(
        channel(TASKS, "Tareas de Moodle", "Nuevas entregas, entregas que vencen pronto y vencidas", NotificationManager.IMPORTANCE_HIGH),
        channel(GRADES, "Notas nuevas", "Cuando Moodle publica o cambia una nota", NotificationManager.IMPORTANCE_DEFAULT),
        channel(CLASSES, "Tu horario", "Cuando cambia un salón, un día o una hora", NotificationManager.IMPORTANCE_HIGH),
        channel(HANDIN, "Tus entregas", "Cómo terminó una entrega si saliste de la app mientras subía", NotificationManager.IMPORTANCE_HIGH),
      ),
    )
  }

  fun show(ctx: Context, id: Int, title: String, text: String, channel: String = TASKS) {
    if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
    ensureChannels(ctx)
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

  /** For lib/notify.ts. */
  class Page(private val ctx: Context, private val permit: () -> Unit) {
    /** Android's question, if it still has to be answered. After two refusals, Android itself stops asking. */
    @JavascriptInterface
    fun ask() = permit()

    @JavascriptInterface
    fun handin(tag: String, title: String, text: String) = show(ctx, tag.hashCode(), title, text, HANDIN)
  }
}
