import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const PNG_SIGNATURE = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

export const ICON_SIZES = [16, 32, 48, 128] as const;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    const byte = data[i] ?? 0;
    c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function uint32BE(value: number): Uint8Array {
  const buf = new Uint8Array(4);
  buf[0] = (value >>> 24) & 0xff;
  buf[1] = (value >>> 16) & 0xff;
  buf[2] = (value >>> 8) & 0xff;
  buf[3] = value & 0xff;
  return buf;
}

function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const chunk of chunks) {
    total += chunk.length;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const body = concatBytes([typeBytes, data]);
  const checksum = uint32BE(crc32(body));
  return concatBytes([uint32BE(data.length), body, checksum]);
}

function encodeRgbaPng(
  width: number,
  height: number,
  rgba: Uint8Array,
): Uint8Array {
  const ihdr = new Uint8Array(13);
  ihdr.set(uint32BE(width), 0);
  ihdr.set(uint32BE(height), 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA color type
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type None
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), rowStart + 1);
  }

  const compressed = new Uint8Array(deflateSync(raw, { level: 9 }));

  return concatBytes([
    PNG_SIGNATURE,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', new Uint8Array(0)),
  ]);
}

interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

function blendOver(dst: RgbaColor, src: RgbaColor): RgbaColor {
  const sa = src.a / 255;
  const da = dst.a / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) {
    return { r: 0, g: 0, b: 0, a: 0 };
  }
  return {
    r: (src.r * sa + dst.r * da * (1 - sa)) / outA,
    g: (src.g * sa + dst.g * da * (1 - sa)) / outA,
    b: (src.b * sa + dst.b * da * (1 - sa)) / outA,
    a: outA * 255,
  };
}

function sdRoundedBox(
  px: number,
  py: number,
  cx: number,
  cy: number,
  hw: number,
  hh: number,
  radius: number,
): number {
  const qx = Math.abs(px - cx) - (hw - radius);
  const qy = Math.abs(py - cy) - (hh - radius);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - radius;
}

function pointInTriangle(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): boolean {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

function distToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq === 0) {
    return Math.hypot(px - ax, py - ay);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
  return Math.hypot(px - (ax + t * abx), py - (ay + t * aby));
}

function sampleIconPixel(nx: number, ny: number): RgbaColor {
  // Background rounded dark-indigo badge
  const badgeDist = sdRoundedBox(nx, ny, 0.5, 0.5, 0.455, 0.455, 0.21);
  if (badgeDist > 0) {
    return { r: 0, g: 0, b: 0, a: 0 };
  }

  // Smooth diagonal indigo gradient (#1e1b4b -> #4338ca -> #6366f1)
  const t = Math.max(0, Math.min(1, nx * 0.45 + ny * 0.55));
  let color: RgbaColor = {
    r: 34 + t * 44,
    g: 30 + t * 42,
    b: 108 + t * 114,
    a: 255,
  };

  // Subtle top-edge sheen inside badge
  if (badgeDist > -0.03 && ny < 0.55) {
    color = blendOver(color, { r: 165, g: 180, b: 252, a: 60 });
  }

  // White chat bubble body + bottom-left speech tail
  const bubbleDist = sdRoundedBox(nx, ny, 0.5, 0.465, 0.295, 0.225, 0.085);
  const inTail = pointInTriangle(
    nx,
    ny,
    0.27,
    0.64,
    0.42,
    0.67,
    0.23,
    0.795,
  );
  const inBubble = bubbleDist <= 0 || inTail;

  if (inBubble) {
    color = { r: 248, g: 250, b: 252, a: 255 };

    // Stylized envelope chevron / message flap inside the chat bubble
    const flapStroke = 0.036;
    const dLeft = distToSegment(nx, ny, 0.285, 0.355, 0.5, 0.515);
    const dRight = distToSegment(nx, ny, 0.5, 0.515, 0.715, 0.355);
    const dFlap = Math.min(dLeft, dRight);

    if (dFlap <= flapStroke) {
      color = { r: 67, g: 56, b: 202, a: 255 };
    } else {
      // Subtle cyan accent dot at bottom-right of bubble to represent live relay/AI
      const dotDist = Math.hypot(nx - 0.695, ny - 0.585);
      if (dotDist <= 0.055) {
        color = { r: 16, g: 185, b: 129, a: 255 };
      }
    }
  }

  return color;
}

export function renderIconPng(size: number): Uint8Array {
  const rgba = new Uint8Array(size * size * 4);
  const samples = 4; // 4x4 supersampling for crisp anti-aliasing
  const invSamples = 1 / (samples * samples);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;
      let aAcc = 0;

      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const nx = (x + (sx + 0.5) / samples) / size;
          const ny = (y + (sy + 0.5) / samples) / size;
          const s = sampleIconPixel(nx, ny);
          const alphaFrac = s.a / 255;
          rAcc += s.r * alphaFrac;
          gAcc += s.g * alphaFrac;
          bAcc += s.b * alphaFrac;
          aAcc += s.a;
        }
      }

      const avgA = aAcc * invSamples;
      const offset = (y * size + x) * 4;
      if (avgA > 0.001) {
        const alphaSum = aAcc / 255;
        rgba[offset] = Math.round(Math.min(255, rAcc / alphaSum));
        rgba[offset + 1] = Math.round(Math.min(255, gAcc / alphaSum));
        rgba[offset + 2] = Math.round(Math.min(255, bAcc / alphaSum));
        rgba[offset + 3] = Math.round(Math.min(255, avgA));
      } else {
        rgba[offset] = 0;
        rgba[offset + 1] = 0;
        rgba[offset + 2] = 0;
        rgba[offset + 3] = 0;
      }
    }
  }

  return encodeRgbaPng(size, size, rgba);
}

export interface GenerateIconsOptions {
  rootDir?: string;
  extraOutDirs?: readonly string[];
}

export async function generateIcons(
  options: GenerateIconsOptions = {},
): Promise<string[]> {
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = options.rootDir ?? resolve(scriptDir, '..');
  const publicIconsDir = resolve(rootDir, 'packages/extension/public/icons');
  const targetDirs = [publicIconsDir, ...(options.extraOutDirs ?? [])];

  for (const dir of targetDirs) {
    await mkdir(dir, { recursive: true });
  }

  const writtenPaths: string[] = [];

  for (const size of ICON_SIZES) {
    const png = renderIconPng(size);
    const filename = `icon-${size}.png`;
    for (const dir of targetDirs) {
      const outPath = resolve(dir, filename);
      await writeFile(outPath, png);
      writtenPaths.push(outPath);
    }
  }

  return writtenPaths;
}

const isMain =
  typeof process.argv[1] === 'string' &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  generateIcons()
    .then((paths) => {
      for (const p of paths) {
        console.log(`Generated ${p}`);
      }
    })
    .catch((err) => {
      console.error('Failed to generate icons:', err);
      process.exit(1);
    });
}
