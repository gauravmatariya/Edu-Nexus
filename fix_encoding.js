/**
 * fix_encoding.js
 * ---------------
 * The source file's UTF-8 emoji/Unicode bytes were misread as Windows-1252
 * and those wrong codepoints were re-saved as UTF-8, producing mojibake.
 *
 * This script reverses that by re-encoding the content back to its binary
 * form using the Windows-1252 byte mapping, then decoding as UTF-8.
 *
 * Windows-1252 byte → correct Unicode codepoint for the 128-159 range
 * (the part that differs from ISO-8859-1).
 */

const fs   = require('fs');
const path = require('path');

// ── Windows-1252 code-page map for the 0x80–0x9F range ──────────────────────
// (ISO-8859-1 bytes 0x80-0x9F are control characters; Windows-1252 maps them
//  to printable glyphs. The mojibake process went through this mapping.)
const WIN1252 = {
  0x80: 0x20AC, // €
  0x82: 0x201A, // ‚
  0x83: 0x0192, // ƒ
  0x84: 0x201E, // „
  0x85: 0x2026, // …
  0x86: 0x2020, // †
  0x87: 0x2021, // ‡
  0x88: 0x02C6, // ˆ
  0x89: 0x2030, // ‰
  0x8A: 0x0160, // Š
  0x8B: 0x2039, // ‹
  0x8C: 0x0152, // Œ
  0x8E: 0x017D, // Ž
  0x91: 0x2018, // '
  0x92: 0x2019, // '
  0x93: 0x201C, // "
  0x94: 0x201D, // "
  0x95: 0x2022, // •
  0x96: 0x2013, // –
  0x97: 0x2014, // —
  0x98: 0x02DC, // ˜
  0x99: 0x2122, // ™
  0x9A: 0x0161, // š
  0x9B: 0x203A, // ›
  0x9C: 0x0152, // œ  (note: 0x9C in Win1252 maps to U+0153 œ not U+0152 Œ — fix below)
  0x9E: 0x017E, // ž
  0x9F: 0x0178, // Ÿ
};
// Fix the 0x9C mapping (it's U+0153 œ, not U+0152 Œ)
WIN1252[0x9C] = 0x0153;

/**
 * Given a Unicode codepoint that came from the Windows-1252 misread,
 * return the original byte value (0x00–0xFF).
 */
function unicodeToWin1252Byte(cp) {
  // Special W1252 range
  for (const [byte, uni] of Object.entries(WIN1252)) {
    if (uni === cp) return parseInt(byte);
  }
  // ISO-8859-1 is an identity map for 0x00-0x7F and 0xA0-0xFF
  if (cp <= 0x7F) return cp;
  if (cp >= 0xA0 && cp <= 0xFF) return cp;
  return null; // not representable in W1252 — shouldn't happen
}

/**
 * Convert a string that was created by misreading UTF-8 bytes as Windows-1252
 * back to the correct Unicode string.
 *
 * Process:
 *   1. Walk each character in the mojibake string.
 *   2. Map its codepoint back to the original byte using the W1252 map.
 *   3. Collect those bytes into a Buffer.
 *   4. Decode the Buffer as UTF-8 → correct Unicode string.
 *
 * Only re-encodes sequences that look like multi-byte UTF-8 introduced by the
 * W1252 mis-decoding. ASCII characters pass through unchanged.
 */
function fixMojibake(str) {
  const bytes = [];
  let i = 0;
  const chars = [...str]; // iterate over Unicode codepoints (handles surrogate pairs)

  while (i < chars.length) {
    const cp = chars[i].codePointAt(0);
    const byte = unicodeToWin1252Byte(cp);
    if (byte !== null) {
      bytes.push(byte);
    } else {
      // Codepoint that can't map back — emit UTF-8 bytes directly
      const encoded = Buffer.from(chars[i], 'utf8');
      for (const b of encoded) bytes.push(b);
    }
    i++;
  }

  // Now try to decode the reconstructed bytes as UTF-8
  // If it fails, return original string (safety net)
  try {
    const buf = Buffer.from(bytes);
    // Verify it's valid UTF-8 by checking round-trip
    const decoded = buf.toString('utf8');
    // If decoded has replacement chars (U+FFFD), the bytes weren't valid UTF-8
    // fall back to original
    if (decoded.includes('\uFFFD')) return str;
    return decoded;
  } catch {
    return str;
  }
}

// ── Process a single file ────────────────────────────────────────────────────

const TARGET = path.join(__dirname, 'frontend/src/components/dashboard/ModuleManager.jsx');

const original = fs.readFileSync(TARGET, 'utf8');

// We'll do a line-by-line pass, only touching lines that contain the known
// mojibake codepoints (those from WIN1252 + high-latin range 0xC0-0xFF).
const MOJIBAKE_CP = new Set([
  ...Object.values(WIN1252),
  // Latin-1 supplement that appears due to high-bytes (0xC2-0xFF in W1252)
  0x00C2, 0x00C3, 0x00C4, 0x00C5, 0x00C6, 0x00C7, 0x00C8, 0x00C9,
  0x00CA, 0x00CB, 0x00CC, 0x00CD, 0x00CE, 0x00CF,
  0x00D0, 0x00D1, 0x00D2, 0x00D3, 0x00D4, 0x00D5, 0x00D6,
  0x00D8, 0x00D9, 0x00DA, 0x00DB, 0x00DC, 0x00DD, 0x00DE, 0x00DF,
  0x00E0, 0x00E1, 0x00E2, 0x00E3, 0x00E4, 0x00E5, 0x00E6, 0x00E7,
  0x00E8, 0x00E9, 0x00EA, 0x00EB, 0x00EC, 0x00ED, 0x00EE, 0x00EF,
  0x00F0, 0x00F1, 0x00F2, 0x00F3, 0x00F4, 0x00F5, 0x00F6,
  0x00F8, 0x00F9, 0x00FA, 0x00FB, 0x00FC, 0x00FD, 0x00FE, 0x00FF,
  0x00A0, 0x00A1, 0x00A2, 0x00A3, 0x00A4, 0x00A5, 0x00A6, 0x00A7,
  0x00A8, 0x00A9, 0x00AA, 0x00AB, 0x00AC, 0x00AD, 0x00AE, 0x00AF,
  0x00B0, 0x00B1, 0x00B2, 0x00B3, 0x00B4, 0x00B5, 0x00B6, 0x00B7,
  0x00B8, 0x00B9, 0x00BA, 0x00BB, 0x00BC, 0x00BD, 0x00BE, 0x00BF,
]);

function lineHasMojibake(line) {
  for (const ch of line) {
    if (MOJIBAKE_CP.has(ch.codePointAt(0))) return true;
  }
  return false;
}

/**
 * For a given line, split it into spans of:
 *  - pure ASCII (pass through)
 *  - mojibake sequences (fix)
 * This avoids accidentally re-encoding genuinely ASCII content.
 */
function fixLine(line) {
  // Split into contiguous mojibake spans and ASCII spans
  let result = '';
  let span = '';
  let spanIsMojibake = false;

  const flush = () => {
    if (span.length === 0) return;
    if (spanIsMojibake) {
      result += fixMojibake(span);
    } else {
      result += span;
    }
    span = '';
  };

  for (const ch of line) {
    const cp = ch.codePointAt(0);
    const isMoji = MOJIBAKE_CP.has(cp);
    if (isMoji !== spanIsMojibake) {
      flush();
      spanIsMojibake = isMoji;
    }
    span += ch;
  }
  flush();
  return result;
}

// Process file line by line (preserve CRLF line endings)
const lineEnding = original.includes('\r\n') ? '\r\n' : '\n';
const lines = original.split(/\r?\n/);

let fixedCount = 0;
const fixed = lines.map((line, idx) => {
  if (!lineHasMojibake(line)) return line;
  const fixedLine = fixLine(line);
  if (fixedLine !== line) {
    fixedCount++;
    // Uncomment for debugging:
    // console.log(`  L${idx+1}: fixed`);
  }
  return fixedLine;
});

const output = fixed.join(lineEnding);

// Write UTF-8 WITHOUT BOM
fs.writeFileSync(TARGET, output, { encoding: 'utf8' });

console.log(`Done. Fixed ${fixedCount} lines in ${path.basename(TARGET)}`);

// ── Verification pass ────────────────────────────────────────────────────────
// Re-read and check a sample of expected codepoints
const verify = fs.readFileSync(TARGET, 'utf8');
const checks = [
  { search: '\u2705', label: '✅ check mark' },
  { search: '\u{1F4CB}', label: '📋 clipboard emoji' },
  { search: '\u2190', label: '← left arrow' },
  { search: '\u2192', label: '→ right arrow' },
  { search: '\u{1F4E6}', label: '📦 package emoji' },
  { search: '\u{1F680}', label: '🚀 rocket emoji' },
];
checks.forEach(({ search, label }) => {
  const found = verify.includes(search);
  console.log(`  ${found ? '✓' : '✗'} ${label} ${found ? 'present' : 'MISSING'}`);
});
