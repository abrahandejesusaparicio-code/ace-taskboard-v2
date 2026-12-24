package com.ace.taskboard

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import java.io.File

/**
 * Opens with the phone's own apps the files that the Rust side keeps: the copies of Moodle's (files.rs)
 * and the ones that wait to be handed in (handin.rs).
 */
class Files(private val activity: Activity) {
  private val copies = File(activity.cacheDir, "moodle").canonicalFile
  private val outbox = File(activity.filesDir, "outbox").canonicalFile

  /** False when the phone has no app for that kind of file. */
  @JavascriptInterface
  fun open(path: String): Boolean = show(copies, path)

  @JavascriptInterface
  fun openWaiting(path: String): Boolean = show(outbox, path)

  private fun show(folder: File, path: String): Boolean {
    val file = File(folder, path).canonicalFile
    if (!file.startsWith(folder) || !file.isFile) return false
    // The other app may read this one file, and only while it is showing it.
    val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)
    val type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase()) ?: "application/octet-stream"
    return try {
      activity.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
      true
    } catch (_: ActivityNotFoundException) {
      false
    }
  }
}
