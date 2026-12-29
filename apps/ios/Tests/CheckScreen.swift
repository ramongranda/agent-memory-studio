import Foundation
import Vision

let image = URL(fileURLWithPath: CommandLine.arguments[1])
let text = VNRecognizeTextRequest()
text.recognitionLevel = .fast
try VNImageRequestHandler(url: image).perform([text])
let labels = (text.results ?? []).compactMap { $0.topCandidates(1).first?.string.lowercased() }
let content = labels.joined(separator: " ")
let matches = ["resumen", "ejemplo", "skills", "skyvektor", "conectar", "pruebas"].filter { content.contains($0) }
guard matches.count >= 2 else { exit(1) }
print("PASS visible Studio labels", matches)
