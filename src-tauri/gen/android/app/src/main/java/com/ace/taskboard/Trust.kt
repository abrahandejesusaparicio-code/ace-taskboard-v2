package com.ace.taskboard

import android.content.Context
import java.security.KeyStore
import java.security.cert.CertificateException
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocketFactory
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager

/**
 * ULatina's server leaves out its intermediate certificate, and older phones don't know its root:
 * trust the system roots, and if that fails, the bundled Sectigo chain (verification stays on).
 */
object Trust {
  @Volatile private var made: SSLSocketFactory? = null

  fun sockets(ctx: Context): SSLSocketFactory = made ?: synchronized(this) { made ?: make(ctx).also { made = it } }

  private fun make(ctx: Context): SSLSocketFactory {
    val system = manager(null)
    val store = KeyStore.getInstance(KeyStore.getDefaultType()).apply { load(null, null) }
    val reader = CertificateFactory.getInstance("X.509")
    listOf(R.raw.sectigo_dv_r36, R.raw.sectigo_root_r46).forEachIndexed { i, res ->
      ctx.resources.openRawResource(res).use { store.setCertificateEntry("ace$i", reader.generateCertificate(it)) }
    }
    val bundled = manager(store)
    val both = object : X509TrustManager {
      override fun checkClientTrusted(chain: Array<X509Certificate>, auth: String) = system.checkClientTrusted(chain, auth)
      override fun checkServerTrusted(chain: Array<X509Certificate>, auth: String) {
        try { system.checkServerTrusted(chain, auth) } catch (e: CertificateException) { bundled.checkServerTrusted(chain, auth) }
      }
      override fun getAcceptedIssuers(): Array<X509Certificate> = system.acceptedIssuers + bundled.acceptedIssuers
    }
    return SSLContext.getInstance("TLS").apply { init(null, arrayOf(both), null) }.socketFactory
  }

  private fun manager(store: KeyStore?): X509TrustManager {
    val f = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
    f.init(store)
    return f.trustManagers.filterIsInstance<X509TrustManager>().first()
  }
}
