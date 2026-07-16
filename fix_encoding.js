const fs   = require('fs');
const path = require('path');

const WIN1252 = {
  0x80: 0x20AC,
  0x81: 0x0081,
  0x82: 0x201A,
  0x83: 0x0192,
  0x84: 0x201E,
  0x85: 0x2026,
  0x86: 0x2020,
  0x87: 0x2021,
  0x88: 0x02C6,
  0x89: 0x2030,
  0x8A: 0x0160,
  0x8B: 0x2039,
  0x8C: 0x0152,
  0x8D: 0x008D,
  0x8E: 0x017D,
  0x8F: 0x008F,
  0x90: 0x0090,
  0x91: 0x2018,
  0x92: 0x2019,
  0x93: 0x201C,
  0x94: 0x201D,
  0x95: 0x2022,
  0x96: 0x2013,
  0x97: 0x2014,
  0x98: 0x02DC,
  0x99: 0x2122,
  0x9A: 0x0161,
  0x9B: 0x203A,
  0x9C: 0x0153,
  0x9D: 0x009D,
  0x9E: 0x017E,
  0x9F: 0x0178,
};

function unicodeToWin1252Byte(cp) {
  for (const [byte, uni] of Object.entries(WIN1252)) {
    if (uni === cp) return parseInt(byte);
  }
  if (cp <= 0x7F) return cp;
  if (cp >= 0xA0 && cp <= 0xFF) return cp;
  return null;
}

function fixMojibake(str) {
  const bytes = [];
  let i = 0;
  const chars = [...str];

  while (i < chars.length) {
    const cp = chars[i].codePointAt(0);
    const byte = unicodeToWin1252Byte(cp);
    if (byte !== null) {
      bytes.push(byte);
    } else {
      const encoded = Buffer.from(chars[i], 'utf8');
      for (const b of encoded) bytes.push(b);
    }
    i++;
  }

  try {
    const buf = Buffer.from(bytes);
    const decoded = buf.toString('utf8');
    if (decoded.includes('\uFFFD')) return str;
    return decoded;
  } catch {
    return str;
  }
}

const TARGET = path.join(__dirname, 'frontend/src/components/dashboard/ModuleManager.jsx');

const original = fs.readFileSync(TARGET, 'utf8');

const MOJIBAKE_CP = new Set([
  ...Object.values(WIN1252),
  ...Array.from({length: 0x100 - 0xC0}, (_, i) => 0xC0 + i),
  ...Array.from({length: 0xC0 - 0xA0}, (_, i) => 0xA0 + i),
]);

function lineHasMojibake(line) {
  for (const ch of line) {
    if (MOJIBAKE_CP.has(ch.codePointAt(0))) return true;
  }
  return false;
}

function fixLine(line) {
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

const lineEnding = original.includes('\r\n') ? '\r\n' : '\n';
const lines = original.split(/\r?\n/);

let fixedCount = 0;
const fixed = lines.map((line, idx) => {
  if (!lineHasMojibake(line)) return line;
  const fixedLine = fixLine(line);
  if (fixedLine !== line) {
    fixedCount++;
  }
  return fixedLine;
});

const output = fixed.join(lineEnding);
fs.writeFileSync(TARGET, output, { encoding: 'utf8' });

// Strip BOM if present
const buf = fs.readFileSync(TARGET);
if (buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF) {
  fs.writeFileSync(TARGET, buf.slice(3));
}

console.log(`Fixed ${fixedCount} lines in ${path.basename(TARGET)}`);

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
