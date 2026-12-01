import crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const CIPHER_PREFIX = 'AXO-';

export class ReferralCrypto {
  #key;

  constructor(secret = process.env.REFERRAL_SECRET || process.env.DISCORD_TOKEN) {
    if (!secret) {
      throw new Error('[ReferralCrypto] Missing REFERRAL_SECRET or DISCORD_TOKEN.');
    }
    this.#key = crypto.scryptSync(secret, 'axolosint-referral-gatehouse-v2', 32);
  }

  hashCipher(cipherText) {
    return crypto.createHash('sha256').update(cipherText.trim()).digest('hex');
  }

  mintCipher({ inviterId, targetId, guildId, ttlMs = 24 * 60 * 60 * 1000 }) {
    const entropy = crypto.randomBytes(16).toString('hex');
    const payload = JSON.stringify({
      nonce: entropy,
      inv: inviterId,
      tgt: targetId,
      gld: guildId,
      exp: Date.now() + ttlMs,
    });

    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv(ALGORITHM, this.#key, iv);
    const encrypted = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();

    const tokenBody = Buffer.concat([iv, authTag, encrypted]).toString('base64url');
    const fullCipher = `${CIPHER_PREFIX}${tokenBody}`;

    return {
      cipherText: fullCipher,
      cipherHash: this.hashCipher(fullCipher),
      expiresAt: new Date(Date.now() + ttlMs),
    };
  }

  verifyAndDecrypt(rawCipher) {
    if (!rawCipher || typeof rawCipher !== 'string') {
      return { valid: false, reason: 'Empty cipher provided.' };
    }

    const cleaned = rawCipher.trim();
    if (!cleaned.startsWith(CIPHER_PREFIX)) {
      return { valid: false, reason: 'Invalid cipher format.' };
    }

    try {
      const buf = Buffer.from(cleaned.slice(CIPHER_PREFIX.length), 'base64url');
      if (buf.length < 29) {
        return { valid: false, reason: 'Malformed cipher payload.' };
      }

      const iv = buf.subarray(0, 12);
      const authTag = buf.subarray(12, 28);
      const ciphertext = buf.subarray(28);

      const decipher = crypto.createDecipheriv(ALGORITHM, this.#key, iv);
      decipher.setAuthTag(authTag);

      const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
      const data = JSON.parse(decrypted);

      if (!data.nonce || !data.inv || !data.tgt || !data.gld || !data.exp) {
        return { valid: false, reason: 'Corrupted cipher structure.' };
      }

      if (Date.now() > Number(data.exp)) {
        return { valid: false, reason: 'This cipher has expired (24-hour window elapsed).' };
      }

      return {
        valid: true,
        cipherHash: this.hashCipher(cleaned),
        inviterId: data.inv,
        targetId: data.tgt,
        guildId: data.gld,
      };
    } catch {
      return { valid: false, reason: 'Cryptographic authentication failed — invalid or tampered cipher.' };
    }
  }
}