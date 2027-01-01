// Makes the two keys IpCosy needs for phone alerts (Web Push / VAPID).
// Run once:  node apps/web/scripts/make-push-keys.mjs
// Then add both lines as Vercel environment variables (Production), and redeploy.
// Keep WEB_PUSH_PRIVATE_KEY secret. Changing the keys later means every device has to turn alerts on again.
import { createECDH } from "node:crypto";

const ecdh = createECDH("prime256v1");
ecdh.generateKeys();
console.log(`WEB_PUSH_PUBLIC_KEY=${ecdh.getPublicKey().toString("base64url")}`);
console.log(`WEB_PUSH_PRIVATE_KEY=${ecdh.getPrivateKey().toString("base64url")}`);
