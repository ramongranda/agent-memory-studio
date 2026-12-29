package io.github.ramongranda.amk

import java.io.InputStream
import org.json.JSONObject

data class Entry(val label: String, val detail: String, val percent: Int?)
data class Section(val title: String, val source: String, val rows: List<Entry>)
data class Review(val id: String, val subject: String)
data class Report(val at: Long, val sections: List<Section>, val review: Review? = null)

private val ids = listOf("overview", "memory", "skills", "learning", "agents", "sky", "eval", "governance")

private fun JSONObject.text(key: String) = (get(key) as String).also {
    require(it.isNotBlank() && it.length <= 4096)
}

fun readReport(input: InputStream): Report {
    val bytes = ByteArray(1048577)
    var size = 0
    while (size < bytes.size) {
        val n = input.read(bytes, size, bytes.size - size)
        if (n <= 0) break
        size += n
    }
    require(size < bytes.size)
    val root = JSONObject(String(bytes, 0, size, Charsets.UTF_8))
    require(root.text("schema") == "amk.mobile.v1")
    val at = root.get("at")
    require(at is Int || at is Long)
    val seconds = (at as Number).toLong()
    require(seconds in 1..253402300799L)
    val pages = root.getJSONArray("sections")
    require(pages.length() == ids.size)
    val review = root.optJSONObject("review")?.let {
        val id = it.text("id")
        require(Regex("[A-Za-z0-9_-]{22}").matches(id))
        Review(id, it.text("subject"))
    }
    return Report(seconds, ids.mapIndexed { i, id ->
        val s = pages.getJSONObject(i)
        require(s.text("id") == id)
        val rows = s.getJSONArray("rows")
        require(rows.length() <= 500)
        Section(s.text("title"), s.text("source"), List(rows.length()) { j ->
            val r = rows.getJSONObject(j)
            val p = if (r.isNull("percent")) null else (r.get("percent") as Int).also { require(it in 0..100) }
            Entry(r.text("label"), r.text("detail"), p)
        })
    }, review)
}
