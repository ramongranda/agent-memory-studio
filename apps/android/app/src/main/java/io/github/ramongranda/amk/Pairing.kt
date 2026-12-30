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
    val reviewEnabled: Boolean
    val pushAvailable: Boolean
    init {
        require(bytes.size <= 8192)
        val p = JSONObject(String(bytes, Charsets.UTF_8))
        require(p.getString("schema") == "agent.pair.v1")
        val host = p.getString("host")
        val port = p.getInt("port")
        require(Regex("""\d{1,3}(\.\d{1,3}){3}""").matches(host) && port in 1..65535)
        url = URL("https", host, port, "/v1/mobile")
        expires = p.getLong("expires")
        reviewEnabled = p.optBoolean("review")
        pushAvailable = !reviewEnabled && p.optJSONArray("push")?.let { a -> (0 until a.length()).any { a.optString(it)=="fcm" } } == true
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

    private fun open(endpoint: URL): HttpsURLConnection {
        val conn = endpoint.openConnection() as HttpsURLConnection
        conn.sslSocketFactory = tls.socketFactory
        conn.instanceFollowRedirects = false
        conn.useCaches = false
        conn.connectTimeout = 5000
        conn.readTimeout = 5000
        conn.setRequestProperty("Authorization", "Bearer $token")
        return conn
    }

    fun decide(request: Review, approve: Boolean) {
        require(reviewEnabled)
        val choice = if (approve) "approve" else "reject"
        val conn = open(URL(url, "/v1/decision/${request.id}/$choice"))
        try {
            conn.requestMethod = "POST"
            require(conn.responseCode == 204)
        } finally { conn.disconnect() }
    }

    fun subscribe(device: String, mode: Int, from: Int, until: Int) {
        require(pushAvailable)
        val conn = open(URL(url, "/v1/push"))
        try {
            conn.requestMethod = "POST"
            conn.doOutput = true
            conn.setRequestProperty("Content-Type","application/json")
            val body = JSONObject().put("platform","fcm").put("token",device).put("mode",mode)
                .put("from",from).put("until",until).put("offset",java.time.OffsetDateTime.now().offset.totalSeconds/60)
            conn.outputStream.use { it.write(body.toString().toByteArray()) }
            require(conn.responseCode == 204)
        } finally { conn.disconnect() }
    }

    fun fetch(): Report {
        val conn = open(url)
        return try {
            require(conn.responseCode == 200)
            conn.inputStream.use(::readReport)
        } finally { conn.disconnect() }
    }
}
