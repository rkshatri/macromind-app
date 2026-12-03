export {};
// Generate VAPID keys for web push.  npx tsx scripts/vapid.ts
// Put VAPID_PUBLIC_KEY in wrangler.jsonc "vars" and set the private key as a secret:
//   npx wrangler secret put VAPID_PRIVATE_JWK   (paste the JSON)
// For local dev, both go in .dev.vars (gitignored).
const kp = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
const b64url = (b: Uint8Array) => Buffer.from(b).toString('base64url');
console.log(`VAPID_PUBLIC_KEY=${b64url(raw)}`);
console.log(`VAPID_PRIVATE_JWK=${JSON.stringify({ kty: jwk.kty, crv: jwk.crv, d: jwk.d, x: jwk.x, y: jwk.y })}`);
