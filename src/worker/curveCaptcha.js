// 100% self-hosted Broken-Curve Missing-Segment Drag-to-Connect CAPTCHA for RosePanel Bot.
// Runs entirely on Cloudflare Workers with zero external APIs, zero third-party keys, and zero npm deps.
//
// Security design:
// - Both the board background (broken multi-bend curve + same-color decoy broken curves + micro-noise)
//   and the draggable missing curved segment are server-rendered 1.5x Retina indexed-color PNGs.
// - No curve geometry or target coordinates ever leave the server (`targetX/Y` stay in KV only).
// - Every puzzle carries a single-use `nonce` and server-recorded `servedAt` timestamp.
// - Atomic claim (`vclaim:nonce:<nonce>`) prevents parallel KV race brute-forcing on D1 & in-isolate bursts.

import { escapeHtml } from './telegram.js';

export const CURVE_BOARD_W = 320;
export const CURVE_BOARD_H = 236;
export const CURVE_RENDER_SCALE = 1.5; // 480x354 indexed-color PNG (~1.5-2.5ms CPU, crisp on 3x Retina)
export const CURVE_TOLERANCE_PX = 14;
export const CURVE_MIN_SERVER_MS = 750;
export const CURVE_MIN_DRAG_MS = 160;
export const CURVE_MAX_DRAG_MS = 180000;
export const CURVE_MIN_TRAIL_POINTS = 5;
export const CURVE_MAX_REFRESHES = 5;

// Bounded per-binding synchronous claim set to defeat same-isolate parallel burst guesses on KV-only deploys.
// WeakMap-scoped to the KV/DB binding object so separate Workers/test environments stay cleanly isolated.
const ISOLATE_CLAIMS_BY_SCOPE = new WeakMap();
const FALLBACK_ISOLATE_CLAIMS = new Map();
const MAX_ISOLATE_CLAIMS = 512;

export function claimInIsolate(key, ttlMs = 600000, nowMs = Date.now(), scopeObj = null) {
  const clean = String(key || '').trim();
  if (!clean) return false;
  let claims = FALLBACK_ISOLATE_CLAIMS;
  if (scopeObj && typeof scopeObj === 'object') {
    claims = ISOLATE_CLAIMS_BY_SCOPE.get(scopeObj);
    if (!claims) {
      claims = new Map();
      ISOLATE_CLAIMS_BY_SCOPE.set(scopeObj, claims);
    }
  }
  const prevExp = claims.get(clean);
  if (prevExp && prevExp > nowMs) {
    return false;
  }
  if (claims.size >= MAX_ISOLATE_CLAIMS) {
    // Evict expired entries first, then oldest
    for (const [k, exp] of claims.entries()) {
      if (exp <= nowMs || claims.size >= MAX_ISOLATE_CLAIMS) {
        claims.delete(k);
        if (claims.size < MAX_ISOLATE_CLAIMS * 0.75) break;
      }
    }
  }
  claims.set(clean, nowMs + ttlMs);
  return true;
}

export function clearIsolateClaimsForTest() {
  FALLBACK_ISOLATE_CLAIMS.clear();
}

// --- Crypto-grade PRNG helpers ---

function randomUint32() {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0];
}

function randFloat(min, max) {
  return min + (randomUint32() / 0x100000000) * (max - min);
}

function randInt(min, max) {
  return Math.floor(randFloat(min, max + 1));
}

function randomHex(byteLen = 12) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// --- Pure-JS Indexed-Color PNG Encoder (Color Type 3: PLTE + optional tRNS) ---

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function writeU32BE(arr, offset, val) {
  arr[offset] = (val >>> 24) & 0xff;
  arr[offset + 1] = (val >>> 16) & 0xff;
  arr[offset + 2] = (val >>> 8) & 0xff;
  arr[offset + 3] = val & 0xff;
}

function makePngChunk(typeStr, data) {
  const chunk = new Uint8Array(12 + data.length);
  writeU32BE(chunk, 0, data.length);
  chunk[4] = typeStr.charCodeAt(0);
  chunk[5] = typeStr.charCodeAt(1);
  chunk[6] = typeStr.charCodeAt(2);
  chunk[7] = typeStr.charCodeAt(3);
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  writeU32BE(chunk, 8 + data.length, crc);
  return chunk;
}

async function deflateZlib(rawBytes) {
  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  // Do not await write before reading to avoid backpressure deadlock on large streams;
  // attach a catch handler so a read failure never surfaces as an unhandled rejection.
  const writePromise = writer.write(rawBytes).then(() => writer.close());
  writePromise.catch(() => {});
  const compressed = new Uint8Array(await new Response(cs.readable).arrayBuffer());
  await writePromise;
  return compressed;
}

function uint8ToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Encodes a 1-byte-per-pixel indexed image into raw standards-compliant PNG bytes.
 * `paletteRgb`: array of `[r, g, b]` (1..256 entries).
 * `paletteAlpha`: optional array of `0..255` alpha values for `tRNS`.
 */
export async function encodeIndexedPngBytes(width, height, indices, paletteRgb, paletteAlpha = null) {
  const stride = width + 1;
  const scanlines = new Uint8Array(height * stride);
  for (let y = 0; y < height; y += 1) {
    scanlines[y * stride] = 0; // Filter type 0 (None) — fastest & compresses cleanly with indexed strips
    scanlines.set(indices.subarray(y * width, (y + 1) * width), y * stride + 1);
  }

  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, width);
  writeU32BE(ihdr, 4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 3; // indexed color
  ihdr[10] = 0; // deflate
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // non-interlaced

  const plte = new Uint8Array(paletteRgb.length * 3);
  for (let i = 0; i < paletteRgb.length; i += 1) {
    plte[i * 3] = paletteRgb[i][0] & 0xff;
    plte[i * 3 + 1] = paletteRgb[i][1] & 0xff;
    plte[i * 3 + 2] = paletteRgb[i][2] & 0xff;
  }

  const idatData = await deflateZlib(scanlines);

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const chunks = [
    sig,
    makePngChunk('IHDR', ihdr),
    makePngChunk('PLTE', plte),
  ];
  if (Array.isArray(paletteAlpha) && paletteAlpha.length > 0) {
    chunks.push(makePngChunk('tRNS', Uint8Array.from(paletteAlpha)));
  }
  chunks.push(makePngChunk('IDAT', idatData), makePngChunk('IEND', new Uint8Array(0)));

  let totalLen = 0;
  for (const c of chunks) totalLen += c.length;
  const png = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    png.set(c, offset);
    offset += c.length;
  }
  return png;
}

/**
 * Encodes a 1-byte-per-pixel indexed image into a standards-compliant PNG data URL.
 */
async function encodeIndexedPngDataUrl(width, height, indices, paletteRgb, paletteAlpha = null) {
  const png = await encodeIndexedPngBytes(width, height, indices, paletteRgb, paletteAlpha);
  return `data:image/png;base64,${uint8ToBase64(png)}`;
}

// --- Spline & Raster Helpers ---

function evalCatmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function sampleCatmullRomCurve(knots, stepsPerSpan = 42) {
  const pts = [];
  const n = knots.length;
  for (let i = 0; i < n - 1; i += 1) {
    const k0 = knots[Math.max(0, i - 1)];
    const k1 = knots[i];
    const k2 = knots[i + 1];
    const k3 = knots[Math.min(n - 1, i + 2)];
    const count = i === n - 2 ? stepsPerSpan : stepsPerSpan;
    for (let s = 0; s < count; s += 1) {
      const t = s / count;
      pts.push({
        x: evalCatmullRom(k0.x, k1.x, k2.x, k3.x, t),
        y: evalCatmullRom(k0.y, k1.y, k2.y, k3.y, t),
      });
    }
  }
  pts.push({ ...knots[n - 1] });
  return pts;
}

/**
 * Resamples a polyline to uniform spacing (~stepPx) so disc stamping produces
 * uniform smooth strokes regardless of spline velocity.
 */
export function resamplePolyline(pts, stepPx = 1.1) {
  if (pts.length < 2) return pts;
  const out = [pts[0]];
  let accum = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const dx = cur.x - prev.x;
    const dy = cur.y - prev.y;
    const segLen = Math.hypot(dx, dy);
    if (segLen < 1e-4) continue;
    let d = stepPx - accum;
    while (d <= segLen) {
      const ratio = d / segLen;
      out.push({ x: prev.x + dx * ratio, y: prev.y + dy * ratio });
      d += stepPx;
    }
    accum = segLen - (d - stepPx);
  }
  const last = pts[pts.length - 1];
  const prevOut = out[out.length - 1];
  if (Math.hypot(last.x - prevOut.x, last.y - prevOut.y) > 0.25) {
    out.push(last);
  }
  return out;
}

/**
 * Precomputes a small 2D anti-aliased disc kernel once per stroke radius so
 * stamping never calls `Math.sqrt` inside the inner pixel loop.
 */
function buildDiscKernel(radiusPx, maxAlpha = 255) {
  const rOuter = radiusPx + 1.05;
  const rInner = Math.max(0, radiusPx - 0.55);
  const span = Math.max(0.5, rOuter - rInner);
  const ceilR = Math.ceil(rOuter);
  const size = ceilR * 2 + 1;
  const data = new Uint8Array(size * size);
  for (let dy = -ceilR; dy <= ceilR; dy += 1) {
    for (let dx = -ceilR; dx <= ceilR; dx += 1) {
      const d2 = dx * dx + dy * dy;
      if (d2 >= rOuter * rOuter) continue;
      let alpha;
      if (d2 <= rInner * rInner) {
        alpha = maxAlpha;
      } else {
        alpha = Math.round(((rOuter - Math.sqrt(d2)) / span) * maxAlpha);
      }
      data[(dy + ceilR) * size + (dx + ceilR)] = alpha;
    }
  }
  return { ceilR, size, data };
}

/**
 * Stamps precomputed anti-aliased discs along `pts` into a `Uint8Array` coverage layer (0..255).
 * Only touches the tight local bounding box of each disc -> sub-millisecond in V8.
 */
export function stampCurveLayer(cov, width, height, pts, radiusPx, maxAlpha = 255) {
  if (!pts || pts.length === 0) return;
  const { ceilR, size, data } = buildDiscKernel(radiusPx, maxAlpha);

  for (let p = 0; p < pts.length; p += 1) {
    const cx = Math.round(pts[p].x);
    const cy = Math.round(pts[p].y);
    const minDx = Math.max(-ceilR, -cx);
    const maxDx = Math.min(ceilR, width - 1 - cx);
    const minDy = Math.max(-ceilR, -cy);
    const maxDy = Math.min(ceilR, height - 1 - cy);

    for (let dy = minDy; dy <= maxDy; dy += 1) {
      const covRow = (cy + dy) * width + cx;
      const kerRow = (dy + ceilR) * size + ceilR;
      for (let dx = minDx; dx <= maxDx; dx += 1) {
        const a = data[kerRow + dx];
        if (a > cov[covRow + dx]) cov[covRow + dx] = a;
      }
    }
  }
}

function maxChordDeviation(pts) {
  if (pts.length < 3) return 0;
  const a = pts[0];
  const b = pts[pts.length - 1];
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abLen = Math.hypot(abx, aby) || 1;
  let maxDev = 0;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const dev = Math.abs((pts[i].x - a.x) * aby - (pts[i].y - a.y) * abx) / abLen;
    if (dev > maxDev) maxDev = dev;
  }
  return maxDev;
}

function hslToRgb(hDeg, s, l) {
  const h = ((hDeg % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

function lerpRgb(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

// --- Curve Puzzle Generator ---

function generateCurveGeometry() {
  const W = CURVE_BOARD_W;
  const CURVE_TOP = 24;
  const CURVE_BOTTOM = 136;
  const DOCK_TOP = 152;
  const DOCK_BOTTOM = 224;
  const SAFE_EDGE_X = 26;

  let chosen = null;
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const dir = randInt(0, 1) === 0 ? 1 : -1;
    const midY = 80;
    const knots = [
      { x: randFloat(SAFE_EDGE_X, 36), y: midY + dir * randFloat(20, 40) },
      { x: randFloat(82, 102), y: midY - dir * randFloat(28, 46) },
      { x: randFloat(150, 170), y: midY + dir * randFloat(26, 46) },
      { x: randFloat(218, 238), y: midY - dir * randFloat(28, 46) },
      { x: randFloat(284, W - SAFE_EDGE_X), y: midY + dir * randFloat(18, 38) },
    ].map((k) => ({
      x: k.x,
      y: Math.min(CURVE_BOTTOM - 6, Math.max(CURVE_TOP + 6, k.y)),
    }));

    const dense = resamplePolyline(sampleCatmullRomCurve(knots, 40), 1.4);
    const total = dense.length;
    if (total < 60) continue;

    // Cut a curved middle segment so both left & right stubs are visibly substantial
    const t0 = randFloat(0.28, 0.48);
    const span = randFloat(0.22, 0.27);
    const i0 = Math.floor(total * t0);
    const i1 = Math.min(total - 16, Math.floor(total * (t0 + span)));
    if (i1 - i0 < 18) continue;

    const leftPts = dense.slice(0, i0 + 1);
    const midPts = dense.slice(i0, i1 + 1);
    const rightPts = dense.slice(i1);

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of midPts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    const segW = maxX - minX;
    const segH = maxY - minY;
    const bend = maxChordDeviation(midPts);

    // Ensure the missing segment is genuinely curved/bent, clear of edges, and fits comfortably in the dock
    if (
      minX >= 52 &&
      maxX <= W - 52 &&
      segW >= 46 &&
      segW <= 92 &&
      segH >= 18 &&
      segH <= 54 &&
      bend >= 9
    ) {
      chosen = { leftPts, midPts, rightPts, minX, maxX, minY, maxY, dir };
      break;
    }
  }

  // Deterministic safe fallback (guaranteed to satisfy all invariants)
  if (!chosen) {
    const knots = [
      { x: 28, y: 106 },
      { x: 92, y: 40 },
      { x: 160, y: 112 },
      { x: 228, y: 42 },
      { x: 292, y: 104 },
    ];
    const dense = resamplePolyline(sampleCatmullRomCurve(knots, 40), 1.4);
    const i0 = Math.floor(dense.length * 0.35);
    const i1 = Math.floor(dense.length * 0.61);
    const midPts = dense.slice(i0, i1 + 1);
    const xs = midPts.map((p) => p.x);
    const ys = midPts.map((p) => p.y);
    chosen = {
      leftPts: dense.slice(0, i0 + 1),
      midPts,
      rightPts: dense.slice(i1),
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minY: Math.min(...ys),
      maxY: Math.max(...ys),
      dir: 1,
    };
  }

  // Fixed piece canvas dimensions so outer PNG bounds never leak inner curve padding offsets
  const pieceW = 112;
  const pieceH = 68;
  const segCenterX = (chosen.minX + chosen.maxX) / 2;
  const segCenterY = (chosen.minY + chosen.maxY) / 2;
  const jitterX = randInt(-4, 4);
  const jitterY = randInt(-3, 3);
  const targetX = Math.round(segCenterX - pieceW / 2 + jitterX);
  const targetY = Math.round(segCenterY - pieceH / 2 + jitterY);

  // Place draggable piece in lower dock on the OPPOSITE horizontal side from the gap
  const gapCenterX = segCenterX;
  const minStartX = SAFE_EDGE_X;
  const maxStartX = Math.max(SAFE_EDGE_X, W - SAFE_EDGE_X - pieceW);
  let startX;
  if (gapCenterX < W / 2) {
    const lo = Math.min(maxStartX, Math.max(minStartX, Math.round(W * 0.50)));
    startX = randInt(lo, maxStartX);
  } else {
    const hi = Math.max(minStartX, Math.min(maxStartX, Math.round(W * 0.50 - pieceW)));
    startX = randInt(minStartX, hi);
  }
  const dockSpaceY = Math.max(0, DOCK_BOTTOM - DOCK_TOP - pieceH);
  const startY = Math.round(
    DOCK_TOP + dockSpaceY * 0.5 + randFloat(-Math.min(3, dockSpaceY * 0.35), Math.min(3, dockSpaceY * 0.35))
  );

  // Generate 2 same-color, same-thickness broken decoy arcs in opposite corners with clearly
  // mismatched slopes/gap widths: breaks palette-filtering & skeleton-endpoint scripts while
  // staying 1-second unmistakable to human Gestalt continuity perception.
  const decoyBranches = [];
  for (let d = 0; d < 2; d += 1) {
    const isTop = d === 0;
    const baseY = isTop ? randFloat(22, 34) : randFloat(116, 130);
    const slope = isTop ? randFloat(8, 18) : -randFloat(8, 18);
    const decoyKnots = [
      { x: randFloat(22, 42), y: baseY },
      { x: randFloat(105, 135), y: baseY + slope * 0.6 },
      { x: randFloat(185, 215), y: baseY - slope * 0.5 },
      { x: randFloat(276, 298), y: baseY + slope * 0.25 },
    ].map((k) => ({
      x: k.x,
      y: Math.min(CURVE_BOTTOM - 2, Math.max(CURVE_TOP - 4, k.y)),
    }));
    const dPts = resamplePolyline(sampleCatmullRomCurve(decoyKnots, 22), 1.6);
    // Deliberately wide gap on decoy arcs so they clearly don't match the curvy missing piece
    const cutStart = Math.floor(dPts.length * randFloat(0.18, 0.30));
    const cutEnd = Math.min(dPts.length - 8, Math.floor(dPts.length * randFloat(0.68, 0.80)));
    if (cutStart > 6 && cutEnd < dPts.length - 6) {
      decoyBranches.push(dPts.slice(0, cutStart), dPts.slice(cutEnd));
    }
  }

  return {
    leftPts: chosen.leftPts,
    midPts: chosen.midPts,
    rightPts: chosen.rightPts,
    decoyBranches,
    targetX,
    targetY,
    startX,
    startY,
    pieceW,
    pieceH,
  };
}

/**
 * Generates a fresh self-hosted broken-curve drag puzzle.
 * Returns `{ secret, client }` — NEVER send `secret` (`targetX`, `targetY`) to the browser!
 */
export async function generateCurveChallenge(options = {}) {
  const nowMs = Number.isFinite(Number(options?.nowMs)) ? Math.trunc(Number(options.nowMs)) : Date.now();
  const geom = generateCurveGeometry();
  const scale = CURVE_RENDER_SCALE;

  const bw = Math.round(CURVE_BOARD_W * scale);
  const bh = Math.round(CURVE_BOARD_H * scale);
  const pw = Math.max(16, Math.round(geom.pieceW * scale));
  const ph = Math.max(16, Math.round(geom.pieceH * scale));

  // Slight per-challenge stroke width & hue jitter (anti-CV while always RosePanel-harmonious)
  const hueOptions = [340, 346, 334, 352, 206, 158, 266];
  const baseHue = hueOptions[randInt(0, hueOptions.length - 1)] + randFloat(-8, 8);
  const strokeCssRadius = randFloat(3.3, 4.0);
  const strokeScaledR = strokeCssRadius * scale;
  // Same palette & matched thickness for decoy arcs so scripts cannot isolate the main curve by PNG palette index
  const decoyScaledR = Math.max(3.0, (strokeCssRadius - randFloat(0.05, 0.25)) * scale);

  const primaryRgb = hslToRgb(baseHue, 0.68, 0.46);
  const primaryHighlightRgb = hslToRgb(baseHue, 0.72, 0.68);
  const bgTop = [253, 246, 249];
  const bgBot = [247, 236, 241];
  const dockBg = [255, 250, 252];
  const dockLineRgb = lerpRgb(bgBot, primaryRgb, 0.22);

  // --- 1. Render Board Indexed PNG (480x354, 1 byte/px) ---
  // Unified palette layout (23 entries) — decoys and main curve share the EXACT same palette slots 7..22!
  //   0..3  : subtle vertical bg gradient (upper zone)
  //   4..5  : dock zone subtle tint + subtle grid dot shade
  //   6     : dock divider hairline
  //   7..18 : 12 AA ramp steps bg -> unified curve color (both main & decoy curves!)
  //   19..22: 4 subtle highlight core steps along curve centerline
  const boardPalette = [];
  for (let i = 0; i < 4; i += 1) {
    boardPalette.push(lerpRgb(bgTop, bgBot, i / 3));
  }
  boardPalette.push(dockBg); // 4
  boardPalette.push(lerpRgb(bgTop, primaryRgb, 0.11)); // 5 (soft dot grid)
  boardPalette.push(dockLineRgb); // 6 (dock separator)
  for (let i = 1; i <= 12; i += 1) {
    boardPalette.push(lerpRgb(bgTop, primaryRgb, i / 12));
  }
  for (let i = 1; i <= 4; i += 1) {
    boardPalette.push(lerpRgb(primaryRgb, primaryHighlightRgb, i / 4));
  }

  const boardIdx = new Uint8Array(bw * bh);
  const dockSplitY = Math.round(146 * scale);
  const tileShiftX = randInt(0, 15);
  const tileShiftY = randInt(0, 15);

  // Fill soft vertical gradient + compressible subtle woven/dot porcelain texture (keeps deflate < 2ms & PNG ~5KB)
  for (let y = 0; y < bh; y += 1) {
    const row = y * bw;
    if (y >= dockSplitY) {
      boardIdx.fill(4, row, row + bw);
      continue;
    }
    const baseBand = Math.min(3, Math.floor((y / dockSplitY) * 3.2));
    boardIdx.fill(baseBand, row, row + bw);
    const ty = (y + tileShiftY) & 15;
    if (ty === 0 || ty === 8) {
      const offset = ty === 0 ? tileShiftX : (tileShiftX + 8) & 15;
      for (let x = offset; x < bw; x += 16) {
        boardIdx[row + x] = 5;
        if (x + 1 < bw) boardIdx[row + x + 1] = 5;
      }
    }
  }

  // Subtle dashed divider between curve zone and dock tray
  for (let x = Math.round(16 * scale); x < bw - Math.round(16 * scale); x += 1) {
    if ((x >> 3) & 1) {
      boardIdx[dockSplitY * bw + x] = 6;
    }
  }

  // Render BOTH decoy curves AND primary broken curve into ONE unified coverage & highlight layer
  // so every curve stroke occupies the exact same PNG palette range (7..22).
  const curveCov = new Uint8Array(bw * bh);
  const coreCov = new Uint8Array(bw * bh);
  const coreRadius = Math.max(1.0, strokeScaledR * 0.34);
  for (const branch of geom.decoyBranches) {
    const scaled = branch.map((p) => ({ x: p.x * scale, y: p.y * scale }));
    stampCurveLayer(curveCov, bw, bh, scaled, decoyScaledR, 255);
    stampCurveLayer(coreCov, bw, bh, scaled, Math.max(0.9, decoyScaledR * 0.30), 255);
  }
  const leftScaled = geom.leftPts.map((p) => ({ x: p.x * scale, y: p.y * scale }));
  const rightScaled = geom.rightPts.map((p) => ({ x: p.x * scale, y: p.y * scale }));
  stampCurveLayer(curveCov, bw, bh, leftScaled, strokeScaledR, 255);
  stampCurveLayer(curveCov, bw, bh, rightScaled, strokeScaledR, 255);
  stampCurveLayer(coreCov, bw, bh, leftScaled, coreRadius, 255);
  stampCurveLayer(coreCov, bw, bh, rightScaled, coreRadius, 255);

  for (let i = 0; i < curveCov.length; i += 1) {
    const a = curveCov[i];
    if (a > 8) {
      const step = Math.min(11, (a * 12) >> 8);
      boardIdx[i] = 7 + step;
    }
    const c = coreCov[i];
    if (c > 80 && a > 220) {
      const hStep = Math.min(3, (((c - 80) * 4) / 176) | 0);
      boardIdx[i] = 19 + hStep;
    }
  }

  // --- 2. Render Transparent Draggable Piece Indexed PNG ---
  // Palette layout (28 entries):
  //   0     : transparent
  //   1..8  : soft drop shadow (darkened primary hue, alpha 12..78)
  //   9..23 : 15 smooth alpha ramp levels of exact primary curve color (alpha 18..255)
  //   24..27: 4 highlight core levels (alpha 255)
  const piecePalette = [[0, 0, 0]];
  const pieceAlpha = [0];
  const shadowRgb = [
    Math.round(primaryRgb[0] * 0.45),
    Math.round(primaryRgb[1] * 0.3),
    Math.round(primaryRgb[2] * 0.4),
  ];
  for (let i = 1; i <= 8; i += 1) {
    piecePalette.push(shadowRgb);
    pieceAlpha.push(Math.round((i / 8) * 74));
  }
  for (let i = 1; i <= 15; i += 1) {
    piecePalette.push(primaryRgb);
    pieceAlpha.push(Math.round((i / 15) * 255));
  }
  for (let i = 1; i <= 4; i += 1) {
    piecePalette.push(lerpRgb(primaryRgb, primaryHighlightRgb, i / 4));
    pieceAlpha.push(255);
  }

  const pieceShadowCov = new Uint8Array(pw * ph);
  const pieceMainCov = new Uint8Array(pw * ph);
  const pieceCoreCov = new Uint8Array(pw * ph);
  const midScaled = geom.midPts.map((p) => ({
    x: (p.x - geom.targetX) * scale,
    y: (p.y - geom.targetY) * scale,
  }));
  const midShadowScaled = midScaled.map((p) => ({ x: p.x, y: p.y + 2.5 * scale }));

  stampCurveLayer(pieceShadowCov, pw, ph, midShadowScaled, strokeScaledR + 1.4, 255);
  stampCurveLayer(pieceMainCov, pw, ph, midScaled, strokeScaledR, 255);
  stampCurveLayer(pieceCoreCov, pw, ph, midScaled, Math.max(1.0, strokeScaledR * 0.34), 255);

  const pieceIdx = new Uint8Array(pw * ph);
  for (let i = 0; i < pieceIdx.length; i += 1) {
    const sa = pieceShadowCov[i];
    if (sa > 16) {
      pieceIdx[i] = 1 + Math.min(7, (sa * 8) >> 8);
    }
    const ma = pieceMainCov[i];
    if (ma > 10) {
      pieceIdx[i] = 9 + Math.min(14, (ma * 15) >> 8);
    }
    const ca = pieceCoreCov[i];
    if (ca > 80 && ma > 220) {
      pieceIdx[i] = 24 + Math.min(3, (((ca - 80) * 4) / 176) | 0);
    }
  }

  const [bgDataUrl, pieceDataUrl] = await Promise.all([
    encodeIndexedPngDataUrl(bw, bh, boardIdx, boardPalette),
    encodeIndexedPngDataUrl(pw, ph, pieceIdx, piecePalette, pieceAlpha),
  ]);

  const nonce = randomHex(12);

  return {
    secret: {
      nonce,
      targetX: geom.targetX,
      targetY: geom.targetY,
      startX: geom.startX,
      startY: geom.startY,
      pieceW: geom.pieceW,
      pieceH: geom.pieceH,
      boardW: CURVE_BOARD_W,
      boardH: CURVE_BOARD_H,
      servedAt: nowMs,
    },
    client: {
      nonce,
      bgDataUrl,
      pieceDataUrl,
      startX: geom.startX,
      startY: geom.startY,
      pieceW: geom.pieceW,
      pieceH: geom.pieceH,
      boardW: CURVE_BOARD_W,
      boardH: CURVE_BOARD_H,
    },
  };
}

// --- Server-Side Validation ---

export function validateCurveSubmission(secret, payload = {}, nowMs = Date.now()) {
  if (!secret || typeof secret !== 'object') {
    return { ok: false, code: 'expired', error: '验证题目已过期，请刷新重试' };
  }

  const servedAt = Number(secret.servedAt || 0);
  if (servedAt > 0 && nowMs - servedAt < CURVE_MIN_SERVER_MS) {
    return { ok: false, code: 'too_fast', error: '操作过快，请按住曲线缓慢拖入缺口' };
  }

  const dropX = Number(payload.dropX);
  const dropY = Number(payload.dropY);
  if (!Number.isFinite(dropX) || !Number.isFinite(dropY)) {
    return { ok: false, code: 'bad_coords', error: '提交坐标无效' };
  }
  if (dropX < -40 || dropX > CURVE_BOARD_W + 40 || dropY < -40 || dropY > CURVE_BOARD_H + 40) {
    return { ok: false, code: 'out_of_bounds', error: '位置超出画布范围' };
  }

  // Basic human drag telemetry sanity check (supplementary to server-side servedAt + atomic nonce)
  const durationMs = Number(payload.durationMs);
  if (!Number.isFinite(durationMs) || durationMs < CURVE_MIN_DRAG_MS || durationMs > CURVE_MAX_DRAG_MS) {
    return { ok: false, code: 'bad_duration', error: '拖动时长异常，请手动拖动曲线完成验证' };
  }

  const rawTrail = Array.isArray(payload.trail) ? payload.trail : [];
  if (rawTrail.length < CURVE_MIN_TRAIL_POINTS) {
    return { ok: false, code: 'short_trail', error: '未检测到有效拖动轨迹，请按住拖动补全缺口' };
  }

  const trail = rawTrail
    .slice(0, 80)
    .map((pt) => (Array.isArray(pt) ? [Number(pt[0]), Number(pt[1]), Number(pt[2] || 0)] : null))
    .filter((pt) => pt && Number.isFinite(pt[0]) && Number.isFinite(pt[1]) && Number.isFinite(pt[2]));

  if (trail.length < CURVE_MIN_TRAIL_POINTS) {
    return { ok: false, code: 'invalid_trail', error: '拖动轨迹无效，请重新拖动' };
  }

  const first = trail[0];
  const last = trail[trail.length - 1];
  const startDist = Math.hypot(first[0] - secret.startX, first[1] - secret.startY);
  if (startDist > 64) {
    return { ok: false, code: 'bad_start', error: '拖动起点异常，请重试' };
  }
  const endDist = Math.hypot(last[0] - dropX, last[1] - dropY);
  if (endDist > 12) {
    return { ok: false, code: 'bad_end', error: '拖动终点不一致，请重试' };
  }

  let totalPath = 0;
  let maxSingleJump = 0;
  for (let i = 1; i < trail.length; i += 1) {
    if (trail[i][2] < trail[i - 1][2]) {
      return { ok: false, code: 'non_monotonic_time', error: '拖动时间序列异常，请重试' };
    }
    const step = Math.hypot(trail[i][0] - trail[i - 1][0], trail[i][1] - trail[i - 1][1]);
    totalPath += step;
    if (step > maxSingleJump) maxSingleJump = step;
  }

  const straightDist = Math.hypot(dropX - secret.startX, dropY - secret.startY);
  if (totalPath < 28 || (straightDist > 40 && maxSingleJump > totalPath * 0.94)) {
    return { ok: false, code: 'teleport', error: '请平滑拖动曲线，不要瞬移点击' };
  }

  // Primary geometric match check against secret server-only target
  const missDist = Math.hypot(dropX - secret.targetX, dropY - secret.targetY);
  if (missDist > CURVE_TOLERANCE_PX) {
    return {
      ok: false,
      code: 'missed',
      missDist: Math.round(missDist),
      error: '位置差了一点点，已换一道新曲线，请对齐缺口两端再松手',
    };
  }

  return { ok: true, missDist: Math.round(missDist) };
}

// --- Self-Contained Telegram WebApp HTML Page ---

function safeInlineJson(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function renderCurveVerifyPage({
  verifyId,
  puzzle,
  attemptsLeft = 2,
  refreshesLeft = CURVE_MAX_REFRESHES,
  verifiedDays = 30,
  escalated = false,
}) {
  const safeVid = escapeHtml(verifyId || '');
  const initPayload = safeInlineJson({
    verifyId: String(verifyId || ''),
    puzzle,
    attemptsLeft: Math.max(1, Number(attemptsLeft) || 1),
    refreshesLeft: Math.max(0, Number(refreshesLeft) || 0),
    verifiedDays: Math.max(1, Number(verifiedDays) || 30),
  });

  const badgeText = escalated ? '风控自动升级 · 本地免 Key 核验' : '自托管防脚本核验 · 免第三方密钥';
  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>曲线缺口验证 · RosePanel</title>
  <script src="https://telegram.org/js/telegram-web-app.js" async></script>
  <style>
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    html, body {
      margin: 0;
      padding: 0;
      min-height: 100vh;
      overflow-x: hidden;
      overscroll-behavior: none;
    }
    body {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      background: linear-gradient(160deg, #fff8fa 0%, #f9edf2 55%, #f5e2ea 100%);
      color: #1f161a;
      font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'PingFang SC', 'Helvetica Neue', sans-serif;
    }
    .card {
      width: 100%;
      max-width: 372px;
      background: rgba(255, 255, 255, 0.94);
      border-radius: 26px;
      border: 1px solid rgba(168, 46, 88, 0.13);
      box-shadow: 0 14px 36px rgba(140, 38, 72, 0.10);
      padding: 20px 18px 18px;
      text-align: center;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 11px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      color: #a62b56;
      background: rgba(196, 56, 104, 0.10);
      margin-bottom: 10px;
    }
    h1 {
      margin: 0 0 6px;
      font-size: 19px;
      font-weight: 800;
      letter-spacing: -0.01em;
    }
    .sub {
      margin: 0 0 14px;
      font-size: 12.5px;
      color: #6f5a63;
      line-height: 1.5;
    }
    .stage-shell {
      position: relative;
      width: 100%;
      max-width: 320px;
      margin: 0 auto 12px;
      border-radius: 18px;
      overflow: hidden;
      border: 1.5px solid rgba(168, 46, 88, 0.16);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.7), 0 6px 18px rgba(130, 34, 68, 0.08);
      background: #fdf6f9;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
    }
    .stage-shell.shake {
      animation: stageShake 0.36s ease;
    }
    @keyframes stageShake {
      0%, 100% { transform: translateX(0); }
      20% { transform: translateX(-7px); }
      45% { transform: translateX(6px); }
      70% { transform: translateX(-4px); }
      88% { transform: translateX(2px); }
    }
    .stage {
      position: relative;
      width: 100%;
      aspect-ratio: 320 / 236;
      touch-action: none;
    }
    .bg-img {
      display: block;
      width: 100%;
      height: 100%;
      pointer-events: none;
      user-select: none;
      -webkit-user-drag: none;
    }
    .dock-caption {
      position: absolute;
      left: 10px;
      top: 63.5%;
      font-size: 10px;
      font-weight: 600;
      color: rgba(138, 68, 92, 0.65);
      pointer-events: none;
      letter-spacing: 0.02em;
    }
    .piece-wrap {
      position: absolute;
      left: 0;
      top: 0;
      cursor: grab;
      touch-action: none;
      will-change: transform;
      z-index: 4;
      transition: filter 0.16s ease;
    }
    .piece-wrap.dragging {
      cursor: grabbing;
      z-index: 8;
      filter: drop-shadow(0 6px 12px rgba(148, 30, 72, 0.24));
    }
    .piece-wrap.lifting {
      transition: transform 0.08s ease-out, filter 0.16s ease;
    }
    .piece-wrap.solved {
      pointer-events: none;
      filter: drop-shadow(0 0 10px rgba(22, 147, 93, 0.45));
    }
    .piece-img {
      display: block;
      width: 100%;
      height: 100%;
      pointer-events: none;
      user-select: none;
      -webkit-user-drag: none;
    }
    .grab-hint {
      position: absolute;
      left: 50%;
      bottom: -11px;
      transform: translateX(-50%);
      white-space: nowrap;
      font-size: 10px;
      font-weight: 700;
      color: #a62b56;
      background: rgba(255, 255, 255, 0.92);
      border: 1px solid rgba(168, 46, 88, 0.22);
      border-radius: 999px;
      padding: 2px 8px;
      box-shadow: 0 3px 8px rgba(140, 38, 72, 0.12);
      pointer-events: none;
      animation: hintBob 1.7s ease-in-out infinite;
    }
    .piece-wrap.dragging .grab-hint,
    .piece-wrap.touched .grab-hint,
    .piece-wrap.solved .grab-hint {
      opacity: 0;
      animation: none;
      transition: opacity 0.14s ease;
    }
    @keyframes hintBob {
      0%, 100% { transform: translate(-50%, 0); }
      50% { transform: translate(-50%, -3px); }
    }
    .touch-beacon {
      position: absolute;
      width: 26px;
      height: 26px;
      margin-left: -13px;
      margin-top: -13px;
      border-radius: 999px;
      border: 1.5px dashed rgba(186, 48, 96, 0.58);
      background: rgba(214, 72, 120, 0.12);
      pointer-events: none;
      opacity: 0;
      z-index: 3;
      transition: opacity 0.12s ease;
    }
    .touch-beacon.visible {
      opacity: 1;
    }
    .toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      max-width: 320px;
      margin: 0 auto 10px;
    }
    .refresh-btn {
      appearance: none;
      border: 1px solid rgba(168, 46, 88, 0.20);
      background: rgba(196, 56, 104, 0.07);
      color: #9e2450;
      border-radius: 999px;
      padding: 6px 12px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      transition: background 0.15s ease, opacity 0.15s ease;
    }
    .refresh-btn:active { background: rgba(196, 56, 104, 0.15); }
    .refresh-btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .meta-pill {
      font-size: 11.5px;
      font-weight: 600;
      color: #7b606c;
    }
    .status {
      min-height: 22px;
      font-size: 13px;
      font-weight: 700;
      color: #9e2450;
      line-height: 1.45;
    }
    .status.ok { color: #16935d; }
    .status.err { color: #d43448; }
    .foot {
      margin-top: 8px;
      font-size: 11px;
      color: #967c87;
    }
    html.dark body {
      background: linear-gradient(160deg, #171114 0%, #1e151a 55%, #191216 100%);
      color: #f7eef2;
    }
    html.dark .card {
      background: rgba(34, 25, 30, 0.96);
      border-color: rgba(255, 210, 226, 0.12);
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.38);
    }
    html.dark .badge {
      color: #f597b7;
      background: rgba(240, 120, 162, 0.16);
    }
    html.dark .sub { color: #baa6af; }
    html.dark .stage-shell {
      border-color: rgba(255, 192, 214, 0.22);
      box-shadow: 0 8px 22px rgba(0, 0, 0, 0.35);
    }
    html.dark .stage-shell .bg-img,
    html.dark .stage-shell .piece-img {
      filter: brightness(0.92) contrast(1.02);
    }
    html.dark .refresh-btn {
      background: rgba(240, 120, 162, 0.14);
      border-color: rgba(240, 120, 162, 0.28);
      color: #f6a3bf;
    }
    html.dark .meta-pill { color: #bda7b1; }
    html.dark .status { color: #f48fb2; }
    html.dark .status.ok { color: #47d195; }
    html.dark .status.err { color: #ff7a8a; }
    html.dark .foot { color: #8c7680; }
    @media (prefers-color-scheme: dark) {
      html:not(.light) body {
        background: linear-gradient(160deg, #171114 0%, #1e151a 55%, #191216 100%);
        color: #f7eef2;
      }
      html:not(.light) .card {
        background: rgba(34, 25, 30, 0.96);
        border-color: rgba(255, 210, 226, 0.12);
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.38);
      }
      html:not(.light) .badge {
        color: #f597b7;
        background: rgba(240, 120, 162, 0.16);
      }
      html:not(.light) .sub { color: #baa6af; }
      html:not(.light) .stage-shell {
        border-color: rgba(255, 192, 214, 0.22);
        box-shadow: 0 8px 22px rgba(0, 0, 0, 0.35);
      }
      html:not(.light) .stage-shell .bg-img,
      html:not(.light) .stage-shell .piece-img {
        filter: brightness(0.92) contrast(1.02);
      }
      html:not(.light) .refresh-btn {
        background: rgba(240, 120, 162, 0.14);
        border-color: rgba(240, 120, 162, 0.28);
        color: #f6a3bf;
      }
      html:not(.light) .meta-pill { color: #bda7b1; }
      html:not(.light) .status { color: #f48fb2; }
      html:not(.light) .status.ok { color: #47d195; }
      html:not(.light) .status.err { color: #ff7a8a; }
      html:not(.light) .foot { color: #8c7680; }
    }
  </style>
</head>
<body>
  <main class="card" data-verify-id="${safeVid}">
    <div class="badge"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M2 15c3-7 5-7 8 0s5 7 8 0c1-2.5 2-3.5 4-3.5"/></svg>${escapeHtml(badgeText)}</div>
    <h1>拖动补全缺口曲线</h1>
    <p class="sub">按住下方弯曲的线段，拖到上方断开曲线的缺口中拼合即可</p>

    <div id="stageShell" class="stage-shell">
      <div id="stage" class="stage">
        <img id="bgImg" class="bg-img" alt="broken curve puzzle" draggable="false" />
        <div id="dockCaption" class="dock-caption">拖动线段 ↗</div>
        <div id="touchBeacon" class="touch-beacon"></div>
        <div id="pieceWrap" class="piece-wrap" role="slider" aria-label="可拖动曲线片段">
          <img id="pieceImg" class="piece-img" alt="missing curve segment" draggable="false" />
          <div class="grab-hint">按住拖入缺口</div>
        </div>
      </div>
    </div>

    <div class="toolbar">
      <button id="refreshBtn" class="refresh-btn" type="button">🔄 换一条曲线</button>
      <span id="attemptsPill" class="meta-pill"></span>
    </div>

    <div id="status" class="status">松手后自动核验，通过后消息立即送达</div>
    <div id="foot" class="foot"></div>
  </main>

  <script>
    (function () {
      const INIT = ${initPayload};
      function getTg() {
        return (window.Telegram && window.Telegram.WebApp) || null;
      }
      function syncTelegramEnv() {
        const tg = getTg();
        if (!tg) return;
        try {
          tg.ready();
          tg.expand();
          if (typeof tg.disableVerticalSwipes === 'function') tg.disableVerticalSwipes();
          if (tg.colorScheme === 'dark') {
            document.documentElement.classList.add('dark');
            document.documentElement.classList.remove('light');
          } else if (tg.colorScheme === 'light') {
            document.documentElement.classList.add('light');
            document.documentElement.classList.remove('dark');
          }
        } catch {}
      }
      syncTelegramEnv();
      window.addEventListener('load', syncTelegramEnv);

      const stageShell = document.getElementById('stageShell');
      const stage = document.getElementById('stage');
      const bgImg = document.getElementById('bgImg');
      const pieceWrap = document.getElementById('pieceWrap');
      const pieceImg = document.getElementById('pieceImg');
      const dockCaption = document.getElementById('dockCaption');
      const touchBeacon = document.getElementById('touchBeacon');
      const refreshBtn = document.getElementById('refreshBtn');
      const attemptsPill = document.getElementById('attemptsPill');
      const statusEl = document.getElementById('status');
      const footEl = document.getElementById('foot');

      footEl.textContent = '通过后 ' + INIT.verifiedDays + ' 天内免重复验证 · RosePanel 本地验证';

      let puzzle = INIT.puzzle;
      let attemptsLeft = INIT.attemptsLeft;
      let refreshesLeft = INIT.refreshesLeft;
      let curX = 0;
      let curY = 0;
      let dragging = false;
      let busy = false;
      let locked = false;
      let activePointerId = null;
      let grabOffsetX = 0;
      let grabOffsetY = 0;
      let activeLiftY = 0;
      let dragStartTs = 0;
      let pointerStartX = 0;
      let pointerStartY = 0;
      let maxPointerTravel = 0;
      let trail = [];
      let lastTrailTs = 0;
      let trailMinIntervalMs = 18;

      function haptic(type) {
        try {
          const tg = getTg();
          if (tg && tg.HapticFeedback) {
            if (type === 'success' || type === 'error') {
              tg.HapticFeedback.notificationOccurred(type);
            } else {
              tg.HapticFeedback.impactOccurred('light');
            }
          }
        } catch {}
      }

      // Falls back to Telegram's native URL hash (#tgWebAppData=...) so users behind in-app proxies
      // where telegram.org fails to load still pass identity checks cleanly.
      function getInitData() {
        const tg = getTg();
        if (tg && typeof tg.initData === 'string' && tg.initData) return tg.initData;
        try {
          const hash = (window.location.hash || '').replace(/^#/, '');
          return new URLSearchParams(hash).get('tgWebAppData') || '';
        } catch {
          return '';
        }
      }

      function setStatus(text, tone) {
        statusEl.className = 'status' + (tone ? ' ' + tone : '');
        statusEl.textContent = text;
      }

      function updateMeta() {
        attemptsPill.textContent = locked ? '已进入冷却' : ('剩余 ' + attemptsLeft + ' 次机会');
        refreshBtn.disabled = busy || locked || refreshesLeft <= 0;
        refreshBtn.textContent = refreshesLeft > 0 ? '🔄 换一条曲线' : '已达换题上限';
      }

      function applyPiecePos(x, y) {
        curX = x;
        curY = y;
        const rect = stage.getBoundingClientRect();
        const pxX = (x / puzzle.boardW) * rect.width;
        const pxY = (y / puzzle.boardH) * rect.height;
        pieceWrap.style.transform = 'translate3d(' + pxX.toFixed(2) + 'px,' + pxY.toFixed(2) + 'px,0)';
      }

      function loadPuzzle(next) {
        puzzle = next;
        bgImg.src = puzzle.bgDataUrl;
        pieceImg.src = puzzle.pieceDataUrl;
        pieceWrap.style.width = ((puzzle.pieceW / puzzle.boardW) * 100).toFixed(4) + '%';
        pieceWrap.style.height = ((puzzle.pieceH / puzzle.boardH) * 100).toFixed(4) + '%';
        pieceWrap.classList.remove('dragging', 'lifting', 'solved', 'touched');
        touchBeacon.classList.remove('visible');
        if (dockCaption) {
          if (puzzle.startX < puzzle.boardW * 0.42) {
            dockCaption.style.left = 'auto';
            dockCaption.style.right = '12px';
            dockCaption.textContent = '↖ 拖动线段';
          } else {
            dockCaption.style.right = 'auto';
            dockCaption.style.left = '12px';
            dockCaption.textContent = '拖动线段 ↗';
          }
        }
        applyPiecePos(puzzle.startX, puzzle.startY);
        updateMeta();
      }

      function clientToBoard(clientX, clientY) {
        const rect = stage.getBoundingClientRect();
        const scaleX = puzzle.boardW / Math.max(1, rect.width);
        const scaleY = puzzle.boardH / Math.max(1, rect.height);
        return {
          x: (clientX - rect.left) * scaleX,
          y: (clientY - rect.top) * scaleY,
          rect,
        };
      }

      function clampPiece(x, y) {
        const minX = -12;
        const maxX = puzzle.boardW - puzzle.pieceW + 12;
        const minY = -12;
        const maxY = puzzle.boardH - puzzle.pieceH + 12;
        return {
          x: Math.min(maxX, Math.max(minX, x)),
          y: Math.min(maxY, Math.max(minY, y)),
        };
      }

      function updateBeacon(clientX, clientY, rect, visible) {
        if (!visible) {
          touchBeacon.classList.remove('visible');
          return;
        }
        touchBeacon.style.left = (clientX - rect.left).toFixed(1) + 'px';
        touchBeacon.style.top = (clientY - rect.top).toFixed(1) + 'px';
        touchBeacon.classList.add('visible');
      }

      pieceWrap.addEventListener('pointerdown', function (e) {
        if (busy || locked) return;
        e.preventDefault();
        activePointerId = e.pointerId;
        try { pieceWrap.setPointerCapture(e.pointerId); } catch {}
        dragging = true;
        dragStartTs = performance.now();
        lastTrailTs = dragStartTs;

        const pt = clientToBoard(e.clientX, e.clientY);
        grabOffsetX = pt.x - curX;
        grabOffsetY = pt.y - curY;
        pointerStartX = pt.x;
        pointerStartY = pt.y;
        maxPointerTravel = 0;
        // Lift piece above fingertip on touch devices so the thumb never hides the curve ends
        activeLiftY = e.pointerType === 'touch' ? 42 : 0;

        pieceWrap.classList.add('dragging', 'touched');
        if (activeLiftY > 0) {
          pieceWrap.classList.add('lifting');
          setTimeout(function () { pieceWrap.classList.remove('lifting'); }, 95);
        }

        const next = clampPiece(pt.x - grabOffsetX, pt.y - grabOffsetY - activeLiftY);
        applyPiecePos(next.x, next.y);
        trailMinIntervalMs = 18;
        trail = [[Math.round(next.x * 10) / 10, Math.round(next.y * 10) / 10, 0]];
        updateBeacon(e.clientX, e.clientY, pt.rect, activeLiftY > 0);
        haptic('light');
      });

      pieceWrap.addEventListener('pointermove', function (e) {
        if (!dragging || e.pointerId !== activePointerId) return;
        e.preventDefault();
        const pt = clientToBoard(e.clientX, e.clientY);
        const travel = Math.hypot(pt.x - pointerStartX, pt.y - pointerStartY);
        if (travel > maxPointerTravel) maxPointerTravel = travel;
        const next = clampPiece(pt.x - grabOffsetX, pt.y - grabOffsetY - activeLiftY);
        applyPiecePos(next.x, next.y);
        updateBeacon(e.clientX, e.clientY, pt.rect, activeLiftY > 0);

        const now = performance.now();
        if (now - lastTrailTs >= trailMinIntervalMs) {
          lastTrailTs = now;
          // Decimate buffer on slow/careful drags instead of dropping tail points (avoids false teleport)
          if (trail.length >= 76) {
            const reduced = [trail[0]];
            for (let i = 1; i < trail.length; i += 2) reduced.push(trail[i]);
            trail = reduced;
            trailMinIntervalMs = Math.min(200, trailMinIntervalMs * 2);
          }
          trail.push([
            Math.round(next.x * 10) / 10,
            Math.round(next.y * 10) / 10,
            Math.round(now - dragStartTs),
          ]);
        }
      });

      function cancelDrag(e) {
        if (!dragging || (e && e.pointerId !== activePointerId)) return;
        dragging = false;
        activePointerId = null;
        pieceWrap.classList.remove('dragging', 'lifting');
        touchBeacon.classList.remove('visible');
        applyPiecePos(puzzle.startX, puzzle.startY);
      }

      async function finishDrag(e) {
        if (!dragging || e.pointerId !== activePointerId) return;
        e.preventDefault();
        dragging = false;
        activePointerId = null;
        try { pieceWrap.releasePointerCapture(e.pointerId); } catch {}
        pieceWrap.classList.remove('dragging', 'lifting');
        touchBeacon.classList.remove('visible');

        const durationMs = Math.round(performance.now() - dragStartTs);
        trail.push([Math.round(curX * 10) / 10, Math.round(curY * 10) / 10, durationMs]);

        // Ignore accidental quick tap / tiny slip (< 32 board units, aligned with server >= 28 path check)
        if (maxPointerTravel < 32) {
          applyPiecePos(puzzle.startX, puzzle.startY);
          setStatus('请按住弯曲的线段，向上拖到缺口中拼合', '');
          return;
        }

        busy = true;
        updateMeta();
        setStatus('正在核验拼合位置…', '');

        try {
          const res = await fetch('/verify-submit', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Telegram-Init-Data': getInitData(),
            },
            body: JSON.stringify({
              verifyId: INIT.verifyId,
              mode: 'curve_drag',
              puzzleNonce: puzzle.nonce,
              dropX: Math.round(curX * 10) / 10,
              dropY: Math.round(curY * 10) / 10,
              durationMs,
              trail,
            }),
          });
          const data = await res.json().catch(function () { return {}; });
          if (res.ok && data.ok) {
            locked = true;
            pieceWrap.classList.add('solved');
            haptic('success');
            setStatus('✅ 曲线已拼合！消息已自动送达，正在返回聊天…', 'ok');
            updateMeta();
            setTimeout(function () {
              const tg = getTg();
              if (tg && typeof tg.close === 'function') tg.close();
            }, 950);
            return;
          }

          haptic('error');
          stageShell.classList.remove('shake');
          void stageShell.offsetWidth;
          stageShell.classList.add('shake');

          if (data.locked) {
            locked = true;
            setStatus('⏳ ' + (data.error || '验证失败次数过多，请稍后再试'), 'err');
            updateMeta();
            return;
          }

          if (typeof data.attemptsLeft === 'number') {
            attemptsLeft = data.attemptsLeft;
          }
          if (data.nextPuzzle) {
            loadPuzzle(data.nextPuzzle);
          } else {
            applyPiecePos(puzzle.startX, puzzle.startY);
          }
          setStatus('❌ ' + (data.error || '位置未对齐，请重试'), 'err');
        } catch {
          applyPiecePos(puzzle.startX, puzzle.startY);
          setStatus('❌ 网络异常，请稍后再试', 'err');
        } finally {
          busy = false;
          updateMeta();
        }
      }

      pieceWrap.addEventListener('pointerup', finishDrag);
      pieceWrap.addEventListener('pointercancel', cancelDrag);
      pieceWrap.addEventListener('lostpointercapture', cancelDrag);
      stageShell.addEventListener('animationend', function () {
        stageShell.classList.remove('shake');
        applyPiecePos(curX, curY);
      });

      refreshBtn.addEventListener('click', async function () {
        if (busy || locked || refreshesLeft <= 0) return;
        busy = true;
        updateMeta();
        setStatus('正在生成新曲线…', '');
        try {
          const res = await fetch('/verify-refresh', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Telegram-Init-Data': getInitData(),
            },
            body: JSON.stringify({ verifyId: INIT.verifyId }),
          });
          const data = await res.json().catch(function () { return {}; });
          if (res.ok && data.ok && data.puzzle) {
            if (typeof data.refreshesLeft === 'number') refreshesLeft = data.refreshesLeft;
            loadPuzzle(data.puzzle);
            setStatus('已换一条新曲线，请拖入上方缺口', '');
          } else {
            setStatus('❌ ' + (data.error || '换题失败，请重试'), 'err');
          }
        } catch {
          setStatus('❌ 网络异常，请稍后再试', 'err');
        } finally {
          busy = false;
          updateMeta();
        }
      });

      window.addEventListener('resize', function () {
        if (!stageShell.classList.contains('shake')) {
          applyPiecePos(curX, curY);
        }
      });

      loadPuzzle(puzzle);
    })();
  </script>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
