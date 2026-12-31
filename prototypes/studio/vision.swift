// One local JPEG on stdin. No file URLs, image metadata or network services.
import Foundation
import ImageIO
import Vision
import CoreImage

let input = FileHandle.standardInput.readDataToEndOfFile()
guard input.count <= 144000, input.starts(with: [0xff,0xd8,0xff]),
      let source = CGImageSourceCreateWithData(input as CFData, nil),
      let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let width = properties[kCGImagePropertyPixelWidth] as? Int, (1...960).contains(width),
      let height = properties[kCGImagePropertyPixelHeight] as? Int, (1...960).contains(height),
      let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { exit(2) }

let handler = VNImageRequestHandler(cgImage: image)
// Portraits only need a matte. Skip classification and OCR entirely.
if CommandLine.arguments.dropFirst().first == "--portrait" {
    let segment = VNGeneratePersonSegmentationRequest()
    segment.qualityLevel = .accurate
    segment.outputPixelFormat = kCVPixelFormatType_OneComponent8
    do { try handler.perform([segment]) } catch { exit(3) }
    guard let pixels = segment.results?.first?.pixelBuffer else { exit(3) }
    let mask = CIImage(cvPixelBuffer: pixels)
    let context = CIContext(options: [.workingColorSpace: NSNull()])
    guard let png = context.pngRepresentation(of: mask, format: .L8,
                                               colorSpace: CGColorSpaceCreateDeviceGray()) else { exit(3) }
    FileHandle.standardOutput.write(png)
    exit(0)
}

let classify = VNClassifyImageRequest()
let attention = VNGenerateAttentionBasedSaliencyImageRequest()
let ocr = VNRecognizeTextRequest()
ocr.recognitionLanguages = ["zh-Hans", "en-US"]
ocr.usesLanguageCorrection = false
ocr.minimumTextHeight = 0.022
var available = 0
for task: VNRequest in [classify, attention, ocr] {
    do {
        try handler.perform([task])
        available += 1
    } catch { continue }
}
guard available > 0 else { exit(3) }
let labels = (classify.results ?? []).prefix(8).map { item -> [String: Any] in
    ["id": item.identifier, "score": Int(item.confidence * 100)]
}
let words = (ocr.results ?? []).compactMap { observation -> String? in
    guard let candidate = observation.topCandidates(1).first, candidate.confidence > 0.45 else { return nil }
    return String(candidate.string.prefix(60))
}
let box = attention.results?.first?.salientObjects?.first?.boundingBox
func percent(_ value: CGFloat) -> Int { Int((min(1, max(0, value)) * 100).rounded()) }
let result: [String: Any] = [
    "labels": labels, "words": Array(words.prefix(6)),
    "x": percent(box?.midX ?? 0.5), "y": percent(1 - (box?.midY ?? 0.5)),
    "focused": box != nil
]
guard let data = try? JSONSerialization.data(withJSONObject: result) else { exit(3) }
FileHandle.standardOutput.write(data)
