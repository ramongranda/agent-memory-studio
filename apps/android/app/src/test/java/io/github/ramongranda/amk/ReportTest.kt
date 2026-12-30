package io.github.ramongranda.amk

import java.io.File
import org.junit.Assert.*
import org.junit.Test

class ReportTest {
    private val source = File(System.getProperty("amk.sample")!!).readText()

    @Test fun exportedCatalog() {
        val report = readReport(source.byteInputStream())
        assertEquals(8, report.sections.size)
        assertEquals(18, report.sections[2].rows.size)
    }

    @Test fun rejectsInvalidImport() {
        for (invalid in listOf(
            source.replace("amk.mobile.v1", "invalid"),
            source.replace("\"percent\": 100", "\"percent\": 101"),
            source.replace("\"id\": \"memory\"", "\"id\": \"other\""),
            source + " ".repeat(1_048_576)
        )) {
            assertThrows(Exception::class.java) { readReport(invalid.byteInputStream()) }
        }
    }
    @Test fun alertPolicy() {
        assertFalse(shouldNotify(1,22,7,23,true))
        assertFalse(shouldNotify(2,22,7,6,true))
        assertTrue(shouldNotify(1,22,7,7,true))
        assertFalse(shouldNotify(1,22,7,12,false))
        assertTrue(shouldNotify(2,8,8,8,false))
        assertFalse(shouldNotify(0,8,8,8,true))
        val row = org.json.JSONObject().put("agent","local").put("kind","memory-sync")
            .put("status","failed").put("updated",1)
        val rows = org.json.JSONArray().put(row).put(row)
        assertEquals(1,parseAlerts(rows).size)
        row.put("agent","private")
        assertThrows(IllegalArgumentException::class.java) { parseAlerts(rows) }
    }
}
