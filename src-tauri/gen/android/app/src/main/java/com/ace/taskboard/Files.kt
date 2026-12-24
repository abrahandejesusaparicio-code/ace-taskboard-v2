package com.ace.taskboard

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import java.io.File

/** Opens with the phone's own apps the files that files.rs left in the cache (lib/moodle/openFile.ts). */
class Files(private val activity: Activity) {
  private val folder = File(activity.cacheDir, "moodle").canonicalFile

  /** False when the phone has no app for that kind of file. */
  @JavascriptInterface
  fun open(path: String): Boolean {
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
