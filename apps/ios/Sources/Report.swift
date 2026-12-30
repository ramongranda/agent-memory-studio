import Foundation

struct Report: Decodable, Sendable {
    struct Entry: Decodable, Sendable {
        let label, detail: String
        let percent: Int?
    }

    struct Page: Decodable, Identifiable, Sendable {
        let id, title, source: String
        let rows: [Entry]
    }

    struct Review: Decodable, Identifiable, Sendable { let id, subject: String }
    let review: Review?
    let alerts: [StudioAlert]?
    let schema: String
    let at: Int
    let sections: [Page]

    enum Failure: Error { case invalid }

    static func parse(_ data: Data) throws -> Report {
        guard data.count <= 1_048_576 else { throw Failure.invalid }
        let report = try JSONDecoder().decode(Report.self, from: data)
        if let alerts = report.alerts {
            guard alerts.count <= 128, alerts.allSatisfy({ $0.valid }) else { throw Failure.invalid }
        }
        let ids = ["overview", "memory", "skills", "learning", "agents", "sky", "eval", "governance"]
        guard report.schema == "amk.mobile.v1", (1...253402300799).contains(report.at),
              report.sections.map(\.id) == ids else { throw Failure.invalid }
        func valid(_ text: String) -> Bool {
            text.utf16.count <= 4096 && !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
        for page in report.sections {
            guard valid(page.title), valid(page.source), page.rows.count <= 500 else { throw Failure.invalid }
            for row in page.rows {
                guard valid(row.label), valid(row.detail), (0...100).contains(row.percent ?? 0)
                    else { throw Failure.invalid }
            }
        }
        return report
    }

    static func read(_ url: URL) throws -> Report {
        let access = url.startAccessingSecurityScopedResource()
        defer { if access { url.stopAccessingSecurityScopedResource() } }
        let file = try FileHandle(forReadingFrom: url)
        defer { try? file.close() }
        return try parse(file.read(upToCount: 1_048_577) ?? Data())
    }
}

struct StudioAlert: Codable, Identifiable, Sendable {
    let agent, kind, status: String
    let updated: Int
    var id: String { [agent, kind, status, String(updated)].joined(separator: "/") }
    var valid: Bool {
        ["local","codex","opencode","copilot","claude"].contains(agent)
        && ["turn","sync","memory-sync","analysis","review","test","build","deploy"].contains(kind)
        && ["failed","silent","interrupted"].contains(status)
        && (1...253402300799).contains(updated)
    }
    var label: String {
        if status == "silent" { return "Sin señal" }
        if status == "interrupted" { return "Seguimiento interrumpido" }
        return kind == "memory-sync" ? "Fallo de sincronización de memoria" : "Tarea fallida"
    }
    func allowed(mode: Int, start: Int, end: Int, hour: Int) -> Bool {
        let quiet = start <= end ? hour >= start && hour < end : hour >= start || hour < end
        return !quiet && (mode == 2 || (mode == 1 && status == "failed"))
    }
}
