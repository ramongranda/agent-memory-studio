package io.github.ramongranda.amk

import java.io.File
import org.junit.Assert.*
import org.junit.Test

class ReportTest {
    @Test fun qrAddresses() {
        listOf("127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.1", "192.168.1.2").forEach {
            assertTrue(Pairing.localHost(it))
        }
        listOf("0.0.0.0", "10.1.02.3", "10.1.2.256", "172.32.0.1", "8.8.8.8", "localhost").forEach {
            assertFalse(Pairing.localHost(it))
        }
    }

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
