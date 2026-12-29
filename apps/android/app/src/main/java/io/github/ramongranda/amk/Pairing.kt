package io.github.ramongranda.amk

import android.util.Base64
import org.json.JSONObject
import java.net.URL
import java.security.KeyStore
import java.security.cert.CertificateFactory
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManagerFactory

// The certificate is scoped to this session. Keep platform hostname verification.
class Pairing(bytes: ByteArray) {
    private val url: URL
    private val token: String
    private val tls = SSLContext.getInstance("TLS")
    val expires: Long
    init {
        require(bytes.size <= 8192)
        val p = JSONObject(String(bytes, Charsets.UTF_8))
        require(p.getString("schema") == "agent.pair.v1")
        val host = p.getString("host")
        val port = p.getInt("port")
        require(Regex("""\d{1,3}(\.\d{1,3}){3}""").matches(host) && port in 1..65535)
        url = URL("https", host, port, "/v1/mobile")
        expires = p.getLong("expires")
        token = p.getString("token")
        require(Regex("[a-zA-Z0-9_-]{43}").matches(token))
        val der = Base64.decode(p.getString("certificate"), Base64.DEFAULT)
        val cert = CertificateFactory.getInstance("X.509").generateCertificate(der.inputStream())
        val store = KeyStore.getInstance(KeyStore.getDefaultType())
        store.load(null)
        store.setCertificateEntry("studio", cert)
        val factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
        factory.init(store)
        tls.init(null, factory.trustManagers, null)
    }

    fun fetch(): Report {
        val conn = url.openConnection() as HttpsURLConnection
        conn.sslSocketFactory = tls.socketFactory
        conn.instanceFollowRedirects = false
        conn.useCaches = false
        conn.connectTimeout = 5000
        conn.readTimeout = 5000
        conn.setRequestProperty("Authorization", "Bearer $token")
        return try {
            require(conn.responseCode == 200)
            conn.inputStream.use(::readReport)
        } finally { conn.disconnect() }
    }
}
