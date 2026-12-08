import { describe, expect, it } from "vitest";
import { inspectPng, validateIconPng } from "../src/lib/png.js";

function makePngHeader(width: number, height: number, colorType: number): Uint8Array {
  const bytes = new Uint8Array(33);
  // PNG signature
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13, false); // IHDR length
  bytes.set([0x49, 0x48, 0x44, 0x52], 12); // "IHDR"
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  bytes[24] = 8; // bit depth
  bytes[25] = colorType;
  return bytes;
}

describe("validateIconPng", () => {
  it("accepts a 1024x1024 RGB PNG without alpha", () => {
    const res = validateIconPng(makePngHeader(1024, 1024, 2), { ios: true });
    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);
    expect(res.warnings).toEqual([]);
    expect(res.info?.hasAlpha).toBe(false);
  });

  it("warns on RGBA alpha channel", () => {
    const res = validateIconPng(makePngHeader(1024, 1024, 6), { ios: true });
    expect(res.ok).toBe(true);
    expect(res.warnings.length).toBe(1);
    expect(res.info?.hasAlpha).toBe(true);
  });

  it("rejects wrong dimensions, bad signature, and truncated buffers", () => {
    expect(validateIconPng(makePngHeader(512, 512, 2)).ok).toBe(false);
    expect(validateIconPng(new Uint8Array([1, 2, 3, 4])).ok).toBe(false);
    expect(inspectPng(new Uint8Array(33))).toBeNull();
  });
});
