// Seals small JSON values into tamper-proof, encrypted strings for cookies.
// AES-256-GCM with a key derived from SESSION_SECRET; the purpose string is
// bound in as associated data, so a sealed OAuth state can never be replayed
// as a session. Uses Web Crypto only, so it runs in Node and at the edge.

const enc = new TextEncoder();
const dec = new TextDecoder();

async function keyFor(secret: string): Promise<CryptoKey> {
  const raw = await crypto.subtle.digest("SHA-256", enc.encode(`storeready:${secret}`));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

function toB64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function seal(value: unknown, secret: string, purpose: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: enc.encode(purpose) },
      await keyFor(secret),
      enc.encode(JSON.stringify(value)),
    ),
  );
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return toB64Url(out);
}

/** Returns null for anything tampered with, sealed for another purpose, or malformed. */
export async function unseal<T>(sealed: string | undefined, secret: string, purpose: string): Promise<T | null> {
  if (!sealed || sealed.length > 8192) return null;
  try {
    const bytes = fromB64Url(sealed);
    if (bytes.length < 13) return null;
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: enc.encode(purpose) },
      await keyFor(secret),
      bytes.slice(12),
    );
    return JSON.parse(dec.decode(pt)) as T;
  } catch {
    return null;
  }
}
