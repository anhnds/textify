// Đọc từng khung của video quay màn hình (.mov), in thời điểm + tỉ lệ điểm ảnh đỏ / nền che / trắng.
//   swift frames.swift <video.mov> [coverR,G,B=0,0,0]
// Dòng ra: "<ms> <đỏ> <nền> <trắng>" (tỉ lệ 0..1). Dùng bởi real-test.js.
import AVFoundation
import Foundation

let args = CommandLine.arguments
let url = URL(fileURLWithPath: args[1])
let cover = (args.count > 2 ? args[2] : "0,0,0").split(separator: ",").map { Int($0)! }

let asset = AVURLAsset(url: url)
let sem = DispatchSemaphore(value: 0)
var track: AVAssetTrack?
Task { track = try? await asset.loadTracks(withMediaType: .video).first; sem.signal() }
sem.wait()
guard let track else { print("không có track video"); exit(1) }

let reader = try! AVAssetReader(asset: asset)
let output = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
reader.add(output)
reader.startReading()

while let sample = output.copyNextSampleBuffer() {
  guard let buf = CMSampleBufferGetImageBuffer(sample) else { continue }
  let ms = Int(CMSampleBufferGetPresentationTimeStamp(sample).seconds * 1000)
  CVPixelBufferLockBaseAddress(buf, .readOnly)
  let w = CVPixelBufferGetWidth(buf), h = CVPixelBufferGetHeight(buf), row = CVPixelBufferGetBytesPerRow(buf)
  let p = CVPixelBufferGetBaseAddress(buf)!.assumingMemoryBound(to: UInt8.self)
  var red = 0, bg = 0, white = 0, n = 0
  var y = 0
  while y < h {
    var x = 0
    while x < w {
      let o = y * row + x * 4
      let b = Int(p[o]), g = Int(p[o + 1]), r = Int(p[o + 2])
      if r > 170 && g < 70 && b < 70 { red += 1 }
      if abs(r - cover[0]) < 12 && abs(g - cover[1]) < 12 && abs(b - cover[2]) < 12 { bg += 1 }
      if r > 240 && g > 240 && b > 240 { white += 1 }
      n += 1
      x += 2
    }
    y += 2
  }
  CVPixelBufferUnlockBaseAddress(buf, .readOnly)
  let f = { (v: Int) in String(format: "%.4f", Double(v) / Double(n)) }
  print("\(ms) \(f(red)) \(f(bg)) \(f(white))")
}
