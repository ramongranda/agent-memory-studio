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
}
