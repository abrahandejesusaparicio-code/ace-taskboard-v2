package com.ace.taskboard

import android.content.Context
import android.content.Intent
import android.webkit.JavascriptInterface

/**
 * Coming back from the browser after signing in with Google: the page there opens a link that belongs to
 * this app. What it brings is worth nothing without what the app kept (lib/account/google.ts), and it's
 * given to the page once.
 */
class Back(private val context: Context) {
  @Volatile private var link: String? = null

  /** Whether this is why the app was opened. */
  fun hear(intent: Intent?): Boolean {
    val data = intent?.takeIf { it.action == Intent.ACTION_VIEW }?.data ?: return false
    if (data.scheme != context.packageName || data.host != "entrar") return false
    link = data.toString().take(8192)
    intent.data = null // so that turning the phone doesn't bring it again
    return true
  }

  @JavascriptInterface
  fun scheme(): String = context.packageName

  @JavascriptInterface
  fun take(): String = link.orEmpty().also { link = null }
}
