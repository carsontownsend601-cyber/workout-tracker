// The camera barcode reader, and the Open Food Facts lookup.

const CDN = 'https://cdn.jsdelivr.net/npm/', LIBRARY = CDN + 'barcode-detector@3.2.4/dist/es/ponyfill.js', READER = CDN + 'zxing-wasm@3.1.7/dist/reader/zxing_reader.wasm';
const pause = ms => new Promise(r => setTimeout(r, ms));
let run = 0; // goes up when a scan starts or stops, so an older one knows to end

export function stopScan() { run++; }

// Shows the camera in the video and resolves to a barcode (13 digits, or 8 for EAN-8; the library widens UPC codes), or to null if stopScan runs first.
export async function scan(video) {
  const mine = ++run, stopped = () => mine !== run;
  const { BarcodeDetector, setZXingModuleOverrides } = await import(LIBRARY);
  if (stopped()) return null;
  setZXingModuleOverrides({ locateFile: () => READER });
  const detector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } });
  try {
    if (stopped()) return null;
    video.srcObject = stream;
    await video.play();
    while (!stopped()) {
      const [hit] = await detector.detect(video);
      if (hit && !stopped()) return hit.rawValue;
      await pause(150);
    }
    return null;
  } finally {
    stream.getTracks().forEach(t => t.stop());
    video.srcObject = null;
  }
}

// The Open Food Facts product for a barcode, or null when it has none.
export async function findProduct(barcode) {
  const fields = 'product_name,brands,nutriments,serving_quantity,serving_quantity_unit,product_quantity_unit';
  const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${barcode}.json?fields=${fields}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Open Food Facts answered with error ${res.status}.`);
  return (await res.json()).product ?? null;
}
