// Prints the text on a screenshot, top to bottom (Apple Vision, on device).
//   swift scripts/sim/ocr.swift shot.png
import Foundation
import Vision
import AppKit

let path = CommandLine.arguments[1]
guard let image = NSImage(contentsOfFile: path), let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
  print("cannot read \(path)"); exit(1)
}
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false
try VNImageRequestHandler(cgImage: cg).perform([request])
let lines = (request.results ?? []).compactMap { obs -> (CGFloat, CGFloat, String)? in
  guard let text = obs.topCandidates(1).first?.string else { return nil }
  return (1 - obs.boundingBox.midY, obs.boundingBox.minX, text)
}.sorted { $0.0 == $1.0 ? $0.1 < $1.1 : $0.0 < $1.0 }
for line in lines { print(String(format: "%.3f\t%@", line.0, line.2)) }
