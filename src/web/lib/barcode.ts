// Barcode detection: native BarcodeDetector when it supports retail formats, otherwise a lazily
// loaded zxing-wasm ponyfill whose .wasm is bundled as a same-origin asset (never a CDN).

export interface DetectedCode {
  rawValue: string;
  format: string;
}
export interface Detector {
  detect(source: HTMLVideoElement): Promise<DetectedCode[]>;
}

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'] as const;

interface NativeCtor {
  new (opts: { formats: string[] }): Detector;
  getSupportedFormats(): Promise<string[]>;
}

let cached: Promise<Detector> | null = null;

export function createDetector(): Promise<Detector> {
  if (!cached) {
    cached = make();
    cached.catch(() => {
      cached = null;
    });
  }
  return cached;
}

async function make(): Promise<Detector> {
  const Native = (globalThis as unknown as { BarcodeDetector?: NativeCtor }).BarcodeDetector;
  if (Native) {
    try {
      const supported = await Native.getSupportedFormats();
      const formats = FORMATS.filter((f) => supported.includes(f));
      if (formats.length) return new Native({ formats });
    } catch {
      /* fall through to the ponyfill */
    }
  }
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ]);
  // Point Emscripten at our own copy of the wasm (default would be jsDelivr).
  prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? new URL(wasmUrl, location.href).href : prefix + path),
    },
  });
  return new BarcodeDetector({ formats: [...FORMATS] }) as unknown as Detector;
}

/** Normalize UPC-A (12) to EAN-13 style is left to the server; we just keep digits. */
export function cleanCode(raw: string): string {
  return raw.replace(/\D/g, '');
}
