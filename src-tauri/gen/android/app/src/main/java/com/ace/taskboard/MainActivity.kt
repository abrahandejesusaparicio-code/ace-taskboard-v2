package com.ace.taskboard

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  /** The app has its own theme, apart from the phone's. The last one is remembered, to open already in its color. */
  private val look by lazy { getPreferences(MODE_PRIVATE) }
  private val dark get() = look.getBoolean("dark", false)
  private val canvas get() = getColor(if (dark) R.color.canvas_dark else R.color.canvas)

  private val back by lazy { Back(applicationContext) }
  private var page: WebView? = null

  /** The browser, coming back while the app was still there. */
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    if (back.hear(intent)) page?.evaluateJavascript("dispatchEvent(new Event('ace-back'))", null)
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    back.hear(intent) // Android may have closed the app in the meantime
    val bar = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT) { dark }
    enableEdgeToEdge(bar, bar)
    window.setBackgroundDrawable(ColorDrawable(canvas))
    super.onCreate(savedInstanceState)
    // Background Moodle watcher: notifications even with the app closed.
    Notices.ensureChannels(this)
    MoodleWatch.schedule(this)
  }

  /** The page says when: at the start, Android's question would cover the introduction. */
  private fun askToNotify() = runOnUiThread {
    if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
      ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 42)
    }
  }

  /** What the phone's bars and the camera hole take from each side (top, right, bottom, left), in the page's own pixels. */
  @Volatile private var bars = "0,0,0,0"

  override fun onWebViewCreate(webView: WebView) {
    webView.setBackgroundColor(canvas)
    page = webView
    webView.addJavascriptInterface(Bars(), "AceBars")
    webView.addJavascriptInterface(back, "AceBack")
    webView.addJavascriptInterface(Disk(this), "AceDisk")
    webView.addJavascriptInterface(Files(this), "AceFiles")
    webView.addJavascriptInterface(Notices.Page(applicationContext, ::askToNotify), "AceNotices")
    Extras.page(applicationContext, webView)
    // Newer web engines read the bars and the keyboard by themselves, older ones don't. Doing it here works in all.
    ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content)) { content: View, insets ->
      val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
      // The keyboard shortens the page, instead of covering the field being typed in.
      content.setPadding(0, 0, 0, keyboard)
      val kinds = WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      val around = insets.getInsets(kinds).let { if (keyboard > 0) Insets.of(it.left, it.top, it.right, 0) else it }
      val density = resources.displayMetrics.density
      val now = around.run { listOf(top, right, bottom, left) }.joinToString(",") { "${it / density}" }
      if (now != bars) {
        bars = now
        webView.evaluateJavascript("dispatchEvent(new Event('ace-bars'))", null)
      }
      WindowInsetsCompat.Builder(insets)
        .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
        .setInsets(WindowInsetsCompat.Type.systemBars(), around)
        .build()
    }
  }

  /** The sign-in page puts the logo's green behind the bars, whatever the theme. */
  private var green = false to false

  private fun icons() = WindowCompat.getInsetsController(window, window.decorView).run {
    isAppearanceLightStatusBars = !dark && !green.first
    isAppearanceLightNavigationBars = !dark && !green.second
  }

  private inner class Bars {
    /** For lib/native.ts. */
    @JavascriptInterface
    fun size() = bars

    /** The icons of the system bars follow the app's theme (lib/prefs.tsx). */
    @JavascriptInterface
    fun dark(on: Boolean) = runOnUiThread {
      look.edit().putBoolean("dark", on).apply()
      if (Build.VERSION.SDK_INT >= 31) splashScreen.setSplashScreenTheme(if (on) R.style.Theme_ace_taskboard_dark else R.style.Theme_ace_taskboard)
      icons()
    }

    /** White icons on top, at the bottom or both. */
    @JavascriptInterface
    fun overGreen(top: Boolean, bottom: Boolean) = runOnUiThread {
      green = top to bottom
      icons()
    }
  }
}
