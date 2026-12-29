import Foundation

let sample = try Data(contentsOf: URL(fileURLWithPath: "../../contracts/mobile-v1/example.json"))
let report = try Report.parse(sample)
precondition(report.sections.count == 8 && report.sections[2].rows.count == 18)
let broken = String(decoding: sample, as: UTF8.self)
for invalid in [broken.replacingOccurrences(of: "amk.mobile.v1", with: "invalid"),
                broken.replacingOccurrences(of: "\"percent\": 100", with: "\"percent\": 101")] {
    precondition((try? Report.parse(Data(invalid.utf8))) == nil)
}
precondition((try? Report.parse(Data(repeating: 0, count: 1_048_577))) == nil)
print("PASS mobile report")
