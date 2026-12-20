from pathlib import Path
root = Path(__file__).resolve().parents[1]
source = (root / 'extension/product-importer/capture.js').read_text()
# Exactly the same public metadata extractor as the desktop importer.
source = source.replace("if(typeof module!=='undefined')module.exports=roseCaptureProduct;", "").strip()
wrapper = """
// Safari Shortcuts: return only the local capture payload to Amanda Rose.
try {
  const capture = roseCaptureProduct();
  const destination = 'https://amanda-rose-website.vercel.app/mobile-capture.html#rose-import=';
  const encoded = encodeURIComponent(JSON.stringify(capture));
  if (encoded.length > 23900) throw Error('Product capture is too large');
  completion(destination + encoded);
} catch (error) {
  // A URL-only handoff still allows the administrator to enter missing details.
  const url = new URL(location.href);
  if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 4096) {
    completion('https://amanda-rose-website.vercel.app/mobile-capture.html#rose-error');
  } else {
    completion('https://amanda-rose-website.vercel.app/mobile-capture.html#rose-url=' + encodeURIComponent(url.href));
  }
}
"""
(root / 'downloads').mkdir(exist_ok=True)
(root / 'downloads/amanda-rose-safari-capture.js').write_text(source + '\n' + wrapper)
