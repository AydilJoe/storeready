// Pure PNG header validator (no I/O). Checks signature, IHDR dimensions
// (1024x1024 required for app icons), and whether the image has an alpha
// channel (App Store Connect rejects AppIcon PNGs with alpha).

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export interface PngInfo {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  hasAlpha: boolean;
}

export interface PngValidation {
  ok: boolean;
  info?: PngInfo;
  errors: string[];
  warnings: string[];
}

export function inspectPng(bytes: Uint8Array): PngInfo | null {
  // Minimum PNG header: 8-byte signature + 4-byte length + 4-byte "IHDR" + 13-byte IHDR data = 29 bytes
  if (bytes.length < 29) return null;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return null;
  }
  // Chunk type must be IHDR
  if (bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ihdrLength = view.getUint32(8, false);
  if (ihdrLength !== 13) return null;

  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  const bitDepth = bytes[24];
  const colorType = bytes[25];
  // Color types 4 (greyscale+alpha) and 6 (truecolour+alpha) carry an alpha channel.
  // Indexed color (3) can also carry tRNS transparency, checked separately below.
  let hasAlpha = colorType === 4 || colorType === 6;
  if (!hasAlpha && colorType === 3) {
    hasAlpha = hasTrnsChunk(bytes);
  }
  return { width, height, bitDepth, colorType, hasAlpha };
}

function hasTrnsChunk(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset, false);
    const type =
      String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
    if (type === "tRNS") return true;
    if (type === "IEND") return false;
    offset += 12 + length;
  }
  return false;
}

export function validateIconPng(bytes: Uint8Array, options?: { ios?: boolean }): PngValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const info = inspectPng(bytes);

  if (!info) {
    return {
      ok: false,
      errors: ["File is not a valid PNG image (bad signature or truncated IHDR header)."],
      warnings,
    };
  }

  if (info.width !== 1024 || info.height !== 1024) {
    errors.push(`Icon must be 1024x1024 pixels (found ${info.width}x${info.height}).`);
  }

  if (info.hasAlpha) {
    const msg =
      "Icon PNG has an alpha/transparency channel. App Store Connect rejects transparent iOS icons; flatten onto a solid background or use @capacitor/assets with --iconBackgroundColor.";
    if (options?.ios) {
      warnings.push(msg);
    } else {
      warnings.push(msg);
    }
  }

  return { ok: errors.length === 0, info, errors, warnings };
}
