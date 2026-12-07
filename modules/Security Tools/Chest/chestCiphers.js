import crypto from 'node:crypto';

const VERIFIER_SECRET =
  process.env.CHEST_SECRET?.trim() ||
  process.env.REFERRAL_SECRET?.trim() ||
  crypto.createHash('sha256').update(`${process.env.DISCORD_TOKEN || 'axo-fallback'}:chest`).digest('hex');

function rotAlpha(text, shift) {
  const s = ((shift % 26) + 26) % 26;
  return text.replace(/[A-Za-z]/g, (ch) => {
    const base = ch <= 'Z' ? 65 : 97;
    return String.fromCharCode(base + ((ch.charCodeAt(0) - base + s) % 26));
  });
}

function xorBytes(buf, keyByte) {
  const out = Buffer.alloc(buf.length);
  for (let i = 0; i < buf.length; i++) {
    out[i] = buf[i] ^ keyByte;
  }
  return out;
}

export function computeFlagVerifier(flag) {
  const normalized = String(flag || '').trim().toUpperCase();
  return crypto.createHmac('sha256', VERIFIER_SECRET).update(normalized).digest('hex');
}

export function verifyFlagSubmission(submittedText, expectedVerifier) {
  const match = String(submittedText || '').match(/AXO-\{[A-Z0-9_]+\}/i);
  if (!match) return false;
  const candidateVerifier = computeFlagVerifier(match[0]);
  const a = Buffer.from(candidateVerifier, 'utf8');
  const b = Buffer.from(String(expectedVerifier || ''), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function buildChallengeForFlag(flag) {
  const roll = crypto.randomInt(0, 100);

  if (roll < 22) {
    // Grade F (Easy): Base64 or Hex
    if (crypto.randomInt(0, 2) === 0) {
      return {
        grade: 'F',
        difficultyLabel: 'Easy',
        cipherName: 'Base64',
        hint: 'Decode Base64 using `/decode` (Data Format -> From Base64).',
        payload: Buffer.from(flag, 'utf8').toString('base64'),
      };
    }
    return {
      grade: 'F',
      difficultyLabel: 'Easy',
      cipherName: 'Hexadecimal',
      hint: 'Decode Hex using `/decode` (Data Format -> From Hex).',
      payload: Buffer.from(flag, 'utf8').toString('hex'),
    };
  }

  if (roll < 42) {
    // Grade D (Moderate): Binary or URL encoding
    if (crypto.randomInt(0, 2) === 0) {
      const bits = [...Buffer.from(flag, 'utf8')]
        .map((b) => b.toString(2).padStart(8, '0'))
        .join(' ');
      return {
        grade: 'D',
        difficultyLabel: 'Moderate',
        cipherName: '8-Bit Binary',
        hint: 'Convert binary bits to ASCII using `/decode` (Data Format -> From Binary).',
        payload: bits,
      };
    }
    const pctEncoded = [...Buffer.from(flag, 'utf8')]
      .map((b) => `%${b.toString(16).padStart(2, '0').toUpperCase()}`)
      .join('');
    return {
      grade: 'D',
      difficultyLabel: 'Moderate',
      cipherName: 'Percent / URL Encoding',
      hint: 'Decode percent-encoded bytes using `/decode` (Data Format -> URL Decode).',
      payload: pctEncoded,
    };
  }

  if (roll < 62) {
    // Grade C (Tricky): ROT13 or Caesar shift
    if (crypto.randomInt(0, 2) === 0) {
      return {
        grade: 'C',
        difficultyLabel: 'Tricky',
        cipherName: 'ROT13',
        hint: 'Shift letters by 13 using `/decode` (Encryption / Classical Ciphers -> ROT13).',
        payload: rotAlpha(flag, 13),
      };
    }
    const shift = crypto.randomInt(1, 12);
    return {
      grade: 'C',
      difficultyLabel: 'Tricky',
      cipherName: `Caesar Shift (+${shift})`,
      hint: `Try Caesar shift (-${shift}) or test shifts in \`/decode\` (Encryption / Classical Ciphers).`,
      payload: rotAlpha(flag, shift),
    };
  }

  if (roll < 82) {
    // Grade B (Hard): Multi-stage (Reverse -> Base64 -> Hex)
    const reversed = [...flag].reverse().join('');
    const b64 = Buffer.from(reversed, 'utf8').toString('base64');
    const hexOut = Buffer.from(b64, 'utf8').toString('hex');
    return {
      grade: 'B',
      difficultyLabel: 'Hard',
      cipherName: 'Multi-Stage (Hex -> Base64 -> Reverse)',
      hint: 'Chain From Hex -> From Base64 -> Reverse Bytes in `/decode`.',
      payload: hexOut,
    };
  }

  // Grade A (Super Hard): XOR -> Base64 -> Reverse
  const xorKey = crypto.randomInt(0x11, 0x5f);
  const xored = xorBytes(Buffer.from(flag, 'utf8'), xorKey);
  const b64 = xored.toString('base64');
  const reversedB64 = [...b64].reverse().join('');

  return {
    grade: 'A',
    difficultyLabel: 'Super Hard',
    cipherName: 'Multi-Stage (Reverse -> Base64 -> XOR)',
    hint: `Reverse -> From Base64 -> XOR Brute (1-Byte) in \`/decode\` (key byte: 0x${xorKey.toString(16)}).`,
    payload: reversedB64,
  };
}