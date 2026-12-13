import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const buildDir = path.join(rootDir, 'build');
const svgPath = path.join(buildDir, 'icon.svg');
const pngPath = path.join(buildDir, 'icon.png');
const icnsPath = path.join(buildDir, 'icon.icns');
const icoPath = path.join(buildDir, 'icon.ico');
const iconsetDir = path.join(buildDir, 'icon.iconset');

function renderSvgToTransparentPngMac(inputSvg, outputPng) {
  // Use macOS Swift + WKWebView with transparent background so outer corners remain true alpha=0
  const swiftScript = `
import AppKit
import WebKit

let svgURL = URL(fileURLWithPath: CommandLine.arguments[1])
let pngURL = URL(fileURLWithPath: CommandLine.arguments[2])
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)

let config = WKWebViewConfiguration()
let webView = WKWebView(frame: NSRect(x: 0, y: 0, width: 1024, height: 1024), configuration: config)
webView.setValue(false, forKey: "drawsBackground")
if #available(macOS 12.0, *) {
  webView.underPageBackgroundColor = .clear
}

let svgData = try! Data(contentsOf: svgURL)
let svgString = String(data: svgData, encoding: .utf8)!
let html = """
<!doctype html><html><head><style>
html,body{margin:0;padding:0;width:1024px;height:1024px;background:transparent !important;overflow:hidden;}
svg{width:1024px;height:1024px;display:block;}
</style></head><body>\\(svgString)</body></html>
"""

class Delegate: NSObject, WKNavigationDelegate {
  let pngURL: URL
  init(_ url: URL) { self.pngURL = url }
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) {
      let snapConfig = WKSnapshotConfiguration()
      snapConfig.rect = NSRect(x: 0, y: 0, width: 1024, height: 1024)
      snapConfig.snapshotWidth = 1024
      webView.takeSnapshot(with: snapConfig) { image, error in
        guard let image = image,
              let tiff = image.tiffRepresentation,
              let rep = NSBitmapImageRep(data: tiff) else {
          fputs("Snapshot failed: \\(String(describing: error))\\n", stderr)
          exit(1)
        }
        // Force exact 1024x1024 RGBA bitmap with premultiplied alpha preserved
        let target = NSBitmapImageRep(
          bitmapDataPlanes: nil,
          pixelsWide: 1024,
          pixelsHigh: 1024,
          bitsPerSample: 8,
          samplesPerPixel: 4,
          hasAlpha: true,
          isPlanar: false,
          colorSpaceName: .deviceRGB,
          bytesPerRow: 0,
          bitsPerPixel: 0
        )!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: target)
        NSColor.clear.set()
        NSRect(x: 0, y: 0, width: 1024, height: 1024).fill()
        rep.draw(in: NSRect(x: 0, y: 0, width: 1024, height: 1024))
        NSGraphicsContext.restoreGraphicsState()

        guard let png = target.representation(using: .png, properties: [:]) else {
          exit(1)
        }
        try! png.write(to: self.pngURL)
        exit(0)
      }
    }
  }
}

let delegate = Delegate(pngURL)
webView.navigationDelegate = delegate
webView.loadHTMLString(html, baseURL: nil)
RunLoop.main.run()
`;
  const swiftPath = path.join(buildDir, '.render-icon.swift');
  fs.writeFileSync(swiftPath, swiftScript, 'utf8');
  try {
    execFileSync('swift', [swiftPath, inputSvg, outputPng], { stdio: 'inherit' });
  } finally {
    fs.rmSync(swiftPath, { force: true });
  }
}

function assertTransparentCorner(pngFile) {
  const buf = fs.readFileSync(pngFile);
  let pos = 8;
  const idatChunks = [];
  let width = 0;
  let colorType = 0;
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    }
    pos += 12 + len;
  }
  if (colorType !== 6 || width !== 1024) {
    throw new Error(`Unexpected PNG format: width=${width}, colorType=${colorType}`);
  }
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  // First pixel RGBA sits at bytes 1..4 after row 0 filter byte
  const cornerAlpha = raw[4];
  if (cornerAlpha !== 0) {
    throw new Error(`Expected transparent corner (alpha=0), got alpha=${cornerAlpha}`);
  }
  console.log('[icons] Verified 1024x1024 RGBA transparent corner (alpha=0).');
}

function buildIcnsMac(masterPng, outputIcns) {
  fs.rmSync(iconsetDir, { recursive: true, force: true });
  fs.mkdirSync(iconsetDir, { recursive: true });

  const sizes = [
    ['icon_16x16.png', 16],
    ['icon_16x16@2x.png', 32],
    ['icon_32x32.png', 32],
    ['icon_32x32@2x.png', 64],
    ['icon_128x128.png', 128],
    ['icon_128x128@2x.png', 256],
    ['icon_256x256.png', 256],
    ['icon_256x256@2x.png', 512],
    ['icon_512x512.png', 512],
    ['icon_512x512@2x.png', 1024],
  ];

  for (const [name, px] of sizes) {
    execFileSync('sips', ['-z', String(px), String(px), masterPng, '--out', path.join(iconsetDir, name)], {
      stdio: 'pipe',
    });
  }

  execFileSync('iconutil', ['-c', 'icns', iconsetDir, '-o', outputIcns], { stdio: 'pipe' });
  fs.rmSync(iconsetDir, { recursive: true, force: true });
}

function buildIcoFromPng(masterPng, outputIco) {
  const png256Path = path.join(buildDir, '.icon-256.png');
  execFileSync('sips', ['-z', '256', '256', masterPng, '--out', png256Path], { stdio: 'pipe' });
  const pngBuf = fs.readFileSync(png256Path);
  fs.rmSync(png256Path, { force: true });

  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  header.writeUInt8(0, 6);
  header.writeUInt8(0, 7);
  header.writeUInt8(0, 8);
  header.writeUInt8(0, 9);
  header.writeUInt16LE(1, 10);
  header.writeUInt16LE(32, 12);
  header.writeUInt32LE(pngBuf.length, 14);
  header.writeUInt32LE(22, 18);

  fs.writeFileSync(outputIco, Buffer.concat([header, pngBuf]));
}

if (process.platform === 'darwin') {
  renderSvgToTransparentPngMac(svgPath, pngPath);
  assertTransparentCorner(pngPath);
  buildIcnsMac(pngPath, icnsPath);
  buildIcoFromPng(pngPath, icoPath);
  console.log('Generated transparent icons:', { pngPath, icnsPath, icoPath });
} else {
  console.log('Non-macOS host detected: keeping existing build/icon.* assets.');
}
