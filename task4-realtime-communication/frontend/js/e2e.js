/* End-to-end encryption helpers (Web Crypto, AES-256-GCM).
   The key is derived (PBKDF2, 150k rounds) from the secret half of the invite code. That secret lives in the
   invite link's #fragment and is never sent to any server. */
const E2E = (() => {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = buf => { const a = new Uint8Array(buf); let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const available = () => !!(window.crypto && crypto.subtle);
  async function deriveKey(secret, roomId) {
    const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: enc.encode('huddle:' + roomId), iterations: 150000, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function fingerprint(secret, roomId) {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode('fp:' + roomId + ':' + secret)));
    return [...h.slice(0, 6)].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase().match(/.{4}/g).join('-');
  }
  async function encryptBytes(key, bytes) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
    const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return out;
  }
  async function decryptBytes(key, data) {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12)));
  }
  const encryptJSON = async (key, obj) => b64(await encryptBytes(key, enc.encode(JSON.stringify(obj))));
  const decryptJSON = async (key, str) => JSON.parse(dec.decode(await decryptBytes(key, unb64(str))));
  const rand = (n, alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789') => {
    const a = crypto.getRandomValues(new Uint8Array(n)); return [...a].map(x => alphabet[x % alphabet.length]).join('');
  };
  return { available, deriveKey, fingerprint, encryptBytes, decryptBytes, encryptJSON, decryptJSON, rand };
})();
