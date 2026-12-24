package com.ace.taskboard

import android.content.Context
import android.webkit.JavascriptInterface
import androidx.core.util.AtomicFile
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.URLDecoder
import java.net.URLEncoder
import org.json.JSONArray

/**
 * Where the page keeps what it saves (lib/disk.ts): one file per key, written at once.
 * The web engine's own storage can take minutes to reach the disk, and closing the app before that loses the change.
 */
class Disk(context: Context) {
  private val folder = File(context.filesDir, "disk").apply { mkdirs() }

  private fun file(key: String) = AtomicFile(File(folder, URLEncoder.encode(key, "UTF-8") + END))

  @JavascriptInterface
  @Synchronized
  fun getItem(key: String): String? = try {
    file(key).readFully().decodeToString()
  } catch (_: IOException) {
    null
  }

  /** False when it couldn't be saved: there is no room. What was there before stays. */
  @JavascriptInterface
  @Synchronized
  fun setItem(key: String, value: String): Boolean {
    val file = file(key)
    var out: FileOutputStream? = null
    return try {
      out = file.startWrite()
      out.write(value.encodeToByteArray())
      file.finishWrite(out)
      true
    } catch (_: IOException) {
      file.failWrite(out)
      false
    }
  }

  @JavascriptInterface
  @Synchronized
  fun removeItem(key: String) = file(key).delete()

  /** As a JSON list, because only plain values can cross to the page. */
  @JavascriptInterface
  @Synchronized
  fun keys(): String = JSONArray(folder.list().orEmpty().filter { it.endsWith(END) }.map { URLDecoder.decode(it.removeSuffix(END), "UTF-8") }).toString()

  private companion object {
    const val END = ".txt"
  }
}
