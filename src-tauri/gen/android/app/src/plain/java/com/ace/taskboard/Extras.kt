package com.ace.taskboard

import android.content.Context
import android.webkit.WebView

/** Where an app built with a source for the published timetable (lib/official) plugs it in. This one has none. */
object Extras {
  fun page(ctx: Context, webView: WebView) = Unit
}
