/** WebCrypto helpers: random tokens, SHA-256, HMAC (keys derived per purpose from SESSION_SECRET), base64url. */

const enc = new TextEncoder();

export function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (const b of u8) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function fromB64url(s: string): Uint8Array {
  const bin = atob(s.replaceAll("-", "+").replaceAll("_", "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** 32 random bytes, base64url (43 characters). */
export const randomToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)));

export async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}

export const hex = (u8: Uint8Array) => [...u8].map((b) => b.toString(16).padStart(2, "0")).join("");

const keys = new Map<string, Promise<CryptoKey>>();

/** An HMAC-SHA256 key for one purpose ("csrf", "oauth-state"), derived from the secret with HKDF. */
function hmacKey(secret: string, purpose: string): Promise<CryptoKey> {
  const id = purpose + "\u0000" + secret;
  let k = keys.get(id);
  if (!k) {
    k = (async () => {
      const base = await crypto.subtle.importKey("raw", enc.encode(secret), "HKDF", false, ["deriveKey"]);
      return crypto.subtle.deriveKey(
        { name: "HKDF", hash: "SHA-256", salt: enc.encode("safeplate"), info: enc.encode(purpose) },
        base,
        { name: "HMAC", hash: "SHA-256", length: 256 },
        false,
        ["sign", "verify"],
      );
    })();
    keys.set(id, k);
  }
  return k;
}

export async function sign(secret: string, purpose: string, data: string): Promise<string> {
  return b64url(await crypto.subtle.sign("HMAC", await hmacKey(secret, purpose), enc.encode(data)));
}

/** Constant-time check of a signature made by sign(). */
export async function verify(secret: string, purpose: string, data: string, signature: string): Promise<boolean> {
  let sig: Uint8Array;
  try {
    sig = fromB64url(signature);
  } catch {
    return false;
  }
  return crypto.subtle.verify("HMAC", await hmacKey(secret, purpose), sig, enc.encode(data));
}
