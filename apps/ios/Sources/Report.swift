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
    let schema: String
    let at: Int
    let sections: [Page]

    enum Failure: Error { case invalid }

    static func parse(_ data: Data) throws -> Report {
        guard data.count <= 1_048_576 else { throw Failure.invalid }
        let report = try JSONDecoder().decode(Report.self, from: data)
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
