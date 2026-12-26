// 100% self-hosted Image Digit CAPTCHA for RosePanel Bot.
// Pure-JS zero-dependency PNG generator running directly on Cloudflare Workers:
// - Renders 5 large deep-blue digits interleaved with 3 smaller muted-gray distractor digits
//   across 8 left-to-right slots over subtle diagonal background lines.
// - Smooth anti-aliased cubic Bézier typography (no blocky bitmap fonts, no WASM, no external APIs).
// - Outputs a compact ~6–10 KB indexed-color PNG (~2–4 ms CPU) ready for Telegram `sendPhoto`.

import { encodeIndexedPngBytes, resamplePolyline, stampCurveLayer } from './curveCaptcha.js';

export const DIGIT_CAPTCHA_W = 640;
export const DIGIT_CAPTCHA_H = 200;
export const DIGIT_CAPTCHA_TARGET_COUNT = 5;
export const DIGIT_CAPTCHA_DECOY_COUNT = 3;
export const DIGIT_CAPTCHA_TTL_SEC = 120; // 2 minutes validity
export const DIGIT_CAPTCHA_REFRESH_COOLDOWN_MS = 15000; // 15s between manual refreshes
export const DIGIT_CAPTCHA_MAX_REFRESHES = 5;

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

function lerpRgb(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function sampleCubic(p0, p1, p2, p3, steps = 22) {
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const mt = 1 - t;
    const mt2 = mt * mt;
    const t2 = t * t;
    const x =
      mt2 * mt * p0[0] +
      3 * mt2 * t * p1[0] +
      3 * mt * t2 * p2[0] +
      t2 * t * p3[0];
    const y =
      mt2 * mt * p0[1] +
      3 * mt2 * t * p1[1] +
      3 * mt * t2 * p2[1] +
      t2 * t * p3[1];
    pts.push({ x, y });
  }
  return pts;
}

function sampleLine(p0, p1, steps = 14) {
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    pts.push({
      x: p0[0] + (p1[0] - p0[0]) * t,
      y: p0[1] + (p1[1] - p0[1]) * t,
    });
  }
  return pts;
}

function sampleEllipse(cx, cy, rx, ry, steps = 44) {
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const a = (i / steps) * Math.PI * 2;
    pts.push({
      x: cx + Math.cos(a) * rx,
      y: cy + Math.sin(a) * ry,
    });
  }
  return pts;
}

/**
 * Clean humanist sans-serif vector strokes for digits '0'..'9' in normalized [0..1] x [0..1] space.
 * Each digit returns an array of polylines so disconnected strokes never bridge accidentally.
 */
function buildDigitStrokes(digit) {
  switch (String(digit)) {
    case '0':
      return [sampleEllipse(0.5, 0.5, 0.34, 0.43, 48)];
    case '1':
      return [
        sampleLine([0.28, 0.25], [0.55, 0.08], 12),
        sampleLine([0.55, 0.08], [0.55, 0.93], 24),
      ];
    case '2':
      return [
        [
          ...sampleCubic([0.18, 0.27], [0.21, 0.05], [0.54, 0.03], [0.73, 0.13], 18),
          ...sampleCubic([0.73, 0.13], [0.87, 0.21], [0.85, 0.39], [0.68, 0.53], 18),
          ...sampleCubic([0.68, 0.53], [0.49, 0.68], [0.29, 0.80], [0.16, 0.92], 18),
        ],
        sampleLine([0.16, 0.92], [0.85, 0.92], 16),
      ];
    case '3':
      return [
        [
          ...sampleCubic([0.20, 0.21], [0.28, 0.05], [0.71, 0.04], [0.79, 0.22], 18),
          ...sampleCubic([0.79, 0.22], [0.84, 0.36], [0.71, 0.46], [0.44, 0.48], 16),
        ],
        [
          ...sampleCubic([0.44, 0.48], [0.77, 0.49], [0.88, 0.63], [0.82, 0.78], 18),
          ...sampleCubic([0.82, 0.78], [0.75, 0.95], [0.29, 0.97], [0.17, 0.80], 18),
        ],
      ];
    case '4':
      return [
        sampleLine([0.66, 0.08], [0.13, 0.66], 22),
        sampleLine([0.13, 0.66], [0.88, 0.66], 18),
        sampleLine([0.66, 0.08], [0.66, 0.93], 24),
      ];
    case '5':
      return [
        sampleLine([0.80, 0.09], [0.24, 0.09], 14),
        sampleLine([0.24, 0.09], [0.21, 0.47], 14),
        [
          ...sampleCubic([0.21, 0.47], [0.35, 0.37], [0.64, 0.37], [0.77, 0.49], 18),
          ...sampleCubic([0.77, 0.49], [0.90, 0.61], [0.86, 0.82], [0.70, 0.90], 18),
          ...sampleCubic([0.70, 0.90], [0.51, 0.97], [0.26, 0.93], [0.17, 0.79], 16),
        ],
      ];
    case '6':
      return [
        [
          ...sampleCubic([0.74, 0.13], [0.56, 0.03], [0.28, 0.08], [0.19, 0.35], 18),
          ...sampleCubic([0.19, 0.35], [0.12, 0.56], [0.14, 0.82], [0.35, 0.91], 18),
          ...sampleCubic([0.35, 0.91], [0.58, 0.98], [0.85, 0.88], [0.84, 0.67], 18),
          ...sampleCubic([0.84, 0.67], [0.83, 0.46], [0.54, 0.39], [0.32, 0.48], 16),
          ...sampleCubic([0.32, 0.48], [0.21, 0.53], [0.16, 0.61], [0.16, 0.68], 10),
        ],
      ];
    case '7':
      return [
        sampleLine([0.13, 0.09], [0.87, 0.09], 18),
        sampleCubic([0.87, 0.09], [0.69, 0.33], [0.51, 0.62], [0.36, 0.93], 24),
      ];
    case '8':
      return [
        sampleEllipse(0.5, 0.28, 0.28, 0.20, 36),
        sampleEllipse(0.5, 0.71, 0.34, 0.23, 40),
      ];
    case '9':
      return [
        [
          ...sampleCubic([0.83, 0.32], [0.83, 0.12], [0.57, 0.04], [0.35, 0.11], 18),
          ...sampleCubic([0.35, 0.11], [0.14, 0.19], [0.14, 0.45], [0.34, 0.53], 18),
          ...sampleCubic([0.34, 0.53], [0.53, 0.61], [0.76, 0.54], [0.83, 0.36], 16),
        ],
        [
          ...sampleCubic([0.83, 0.32], [0.85, 0.55], [0.77, 0.79], [0.60, 0.89], 20),
          ...sampleCubic([0.60, 0.89], [0.47, 0.96], [0.31, 0.94], [0.24, 0.86], 14),
        ],
      ];
    default:
      return [sampleEllipse(0.5, 0.5, 0.34, 0.43, 40)];
  }
}

/**
 * Draws a razor-smooth sub-pixel anti-aliased hairline across `cov` (0..255)
 * using exact vertical/horizontal linear interpolation (zero stairstep beading).
 */
function drawSmoothLine(cov, width, height, x0, y0, x1, y1, maxAlpha = 255) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  if (steps < 1) return;
  const steep = Math.abs(dy) > Math.abs(dx);
  const incX = dx / steps;
  const incY = dy / steps;
  let x = x0;
  let y = y0;
  for (let i = 0; i <= steps; i += 1) {
    if (steep) {
      const ix = Math.floor(x);
      const iy = Math.round(y);
      const fx = x - ix;
      if (iy >= 0 && iy < height) {
        const row = iy * width;
        const a0 = Math.round((1 - fx) * maxAlpha);
        const a1 = Math.round(fx * maxAlpha);
        if (ix >= 0 && ix < width && a0 > cov[row + ix]) cov[row + ix] = a0;
        if (ix + 1 >= 0 && ix + 1 < width && a1 > cov[row + ix + 1]) cov[row + ix + 1] = a1;
      }
    } else {
      const ix = Math.round(x);
      const iy = Math.floor(y);
      const fy = y - iy;
      if (ix >= 0 && ix < width) {
        const a0 = Math.round((1 - fy) * maxAlpha);
        const a1 = Math.round(fy * maxAlpha);
        if (iy >= 0 && iy < height && a0 > cov[iy * width + ix]) cov[iy * width + ix] = a0;
        if (iy + 1 >= 0 && iy + 1 < height && a1 > cov[(iy + 1) * width + ix]) cov[(iy + 1) * width + ix] = a1;
      }
    }
    x += incX;
    y += incY;
  }
}

function drawSmoothPolyline(cov, width, height, pts, maxAlpha = 255) {
  for (let i = 1; i < pts.length; i += 1) {
    drawSmoothLine(cov, width, height, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y, maxAlpha);
  }
}

function transformStroke(pts, { cx, cy, width, height, angleRad, slant = 0 }) {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const out = new Array(pts.length);
  for (let i = 0; i < pts.length; i += 1) {
    const nx = (pts[i].x - 0.5) * width;
    const ny = (pts[i].y - 0.5) * height;
    const sx = nx + ny * slant;
    out[i] = {
      x: cx + sx * cos - ny * sin,
      y: cy + sx * sin + ny * cos,
    };
  }
  return resamplePolyline(out, 1.0);
}

/**
 * Picks `count` distinct indices out of `0..total-1` using crypto-grade Fisher-Yates shuffle.
 */
function pickRandomSlotSet(total, count) {
  const slots = Array.from({ length: total }, (_, i) => i);
  for (let i = slots.length - 1; i > 0; i -= 1) {
    const j = randInt(0, i);
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  return new Set(slots.slice(0, count));
}

/**
 * Generates a fresh 5-target + 3-decoy digit CAPTCHA PNG image.
 * Returns `{ code, pngBytes, width, height, slots }` — NEVER leak `code` to untrusted clients.
 */
export async function generateDigitCaptcha(options = {}) {
  const W = DIGIT_CAPTCHA_W;
  const H = DIGIT_CAPTCHA_H;
  const targetCount = DIGIT_CAPTCHA_TARGET_COUNT;
  const decoyCount = DIGIT_CAPTCHA_DECOY_COUNT;
  const totalSlots = targetCount + decoyCount; // 8 slots

  const targetSlots = pickRandomSlotSet(totalSlots, targetCount);
  const codeChars = [];
  const slots = [];

  for (let i = 0; i < totalSlots; i += 1) {
    const isTarget = targetSlots.has(i);
    const digit = String(randInt(0, 9));
    if (isTarget) codeChars.push(digit);
    slots.push({ index: i, digit, isTarget });
  }
  const code = codeChars.join('');

  // Subtle per-image color jitter while keeping unmistakable high-contrast Deep Blue vs Light Gray
  const bgTop = [250, 252, 255];
  const bgBot = [242, 246, 251];
  const lineRgb = [219, 226, 236];
  const decoyRgb = [
    randInt(168, 182),
    randInt(176, 190),
    randInt(190, 204),
  ];
  const targetRgb = [
    randInt(16, 30),
    randInt(58, 76),
    randInt(142, 166),
  ];

  // Indexed palette (38 entries):
  //   0..3  : subtle vertical light background gradient
  //   4..9  : 6 AA levels for delicate background interference lines
  //   10..21: 12 AA levels for small light-gray distractor digits
  //   22..37: 16 AA levels for large deep-blue target digits
  const palette = [];
  for (let i = 0; i < 4; i += 1) {
    palette.push(lerpRgb(bgTop, bgBot, i / 3));
  }
  for (let i = 1; i <= 6; i += 1) {
    palette.push(lerpRgb(bgTop, lineRgb, i / 6));
  }
  for (let i = 1; i <= 12; i += 1) {
    palette.push(lerpRgb(bgTop, decoyRgb, i / 12));
  }
  for (let i = 1; i <= 16; i += 1) {
    palette.push(lerpRgb(bgTop, targetRgb, i / 16));
  }

  const indices = new Uint8Array(W * H);
  for (let y = 0; y < H; y += 1) {
    const band = Math.min(3, Math.floor((y / H) * 4));
    indices.fill(band, y * W, (y + 1) * W);
  }

  // Layer 1: Razor-smooth pale diagonal/sweeping interference hairlines
  const lineCov = new Uint8Array(W * H);
  const lineCount = randInt(10, 14);
  for (let l = 0; l < lineCount; l += 1) {
    const y0 = randFloat(-8, H + 8);
    const y1 = randFloat(-8, H + 8);
    const ctrlY = (y0 + y1) * 0.5 + randFloat(-22, 22);
    const pts = sampleCubic(
      [0, y0],
      [W * 0.33, ctrlY],
      [W * 0.67, ctrlY + randFloat(-10, 10)],
      [W, y1],
      18
    );
    drawSmoothPolyline(lineCov, W, H, pts, randInt(170, 245));
  }

  // Layer 2 & 3: Decoy small gray digits & target large deep-blue digits
  const decoyCov = new Uint8Array(W * H);
  const targetCov = new Uint8Array(W * H);

  const marginX = 52;
  const usableW = W - marginX * 2;
  const slotStep = usableW / (totalSlots - 1);

  for (const slot of slots) {
    const baseCx = marginX + slot.index * slotStep;
    const rawStrokes = buildDigitStrokes(slot.digit);
    if (slot.isTarget) {
      const gh = randFloat(96, 108);
      const gw = gh * randFloat(0.54, 0.60);
      const cx = baseCx + randFloat(-4.5, 4.5);
      const cy = H * 0.5 + randFloat(-13, 13);
      const angleRad = (randFloat(-12, 12) * Math.PI) / 180;
      const slant = randFloat(-0.07, 0.04);
      const strokeRadius = randFloat(5.4, 6.2);
      for (const s of rawStrokes) {
        const transformed = transformStroke(s, { cx, cy, width: gw, height: gh, angleRad, slant });
        stampCurveLayer(targetCov, W, H, transformed, strokeRadius, 255);
      }
    } else {
      const gh = randFloat(56, 65);
      const gw = gh * randFloat(0.55, 0.62);
      const cx = baseCx + randFloat(-5, 5);
      const cy = H * 0.5 + randFloat(-18, 18);
      const angleRad = (randFloat(-14, 14) * Math.PI) / 180;
      const slant = randFloat(-0.06, 0.06);
      const strokeRadius = randFloat(3.8, 4.3);
      for (const s of rawStrokes) {
        const transformed = transformStroke(s, { cx, cy, width: gw, height: gh, angleRad, slant });
        stampCurveLayer(decoyCov, W, H, transformed, strokeRadius, 255);
      }
    }
  }

  // Composite layers: background < interference lines < gray decoys < deep-blue targets
  const totalPx = W * H;
  for (let i = 0; i < totalPx; i += 1) {
    const la = lineCov[i];
    if (la > 18) {
      indices[i] = 4 + Math.min(5, (la * 6) >> 8);
    }
    const da = decoyCov[i];
    if (da > 10) {
      indices[i] = 10 + Math.min(11, (da * 12) >> 8);
    }
    const ta = targetCov[i];
    if (ta > 10) {
      indices[i] = 22 + Math.min(15, (ta * 16) >> 8);
    }
  }

  // 2 subtle hairlines crossing foreground edges lightly (breaks simple connected-component OCR)
  const overCov = new Uint8Array(W * H);
  for (let k = 0; k < 2; k += 1) {
    const y0 = randFloat(28, H - 28);
    const y1 = randFloat(28, H - 28);
    drawSmoothLine(overCov, W, H, 0, y0, W, y1, 145);
  }
  for (let i = 0; i < totalPx; i += 1) {
    if (overCov[i] > 45 && targetCov[i] < 170 && decoyCov[i] < 150) {
      indices[i] = 4 + Math.min(5, (overCov[i] * 6) >> 8);
    }
  }

  const pngBytes = await encodeIndexedPngBytes(W, H, indices, palette);

  return {
    code,
    pngBytes,
    width: W,
    height: H,
    slots,
    ...(options?.debug ? { paletteSize: palette.length } : {}),
  };
}

/**
 * Normalizes a visitor's text reply to check whether it is a digit-captcha submission.
 * Converts full-width digits (`０-９`) to ASCII (`0-9`) and ignores spaces/hyphens.
 * Returns the clean digit string (e.g. `"01624"`) if the message is purely a numeric attempt
 * (1–12 digits), or `null` if it looks like regular chat text.
 */
export function normalizeDigitCaptchaAnswer(rawText = '') {
  const s = String(rawText || '').trim();
  if (!s || s.length > 32) return null;
  const ascii = s
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[\s\-_·,，]+/g, '');
  if (!/^\d{1,12}$/.test(ascii)) return null;
  return ascii;
}
