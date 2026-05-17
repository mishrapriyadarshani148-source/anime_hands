/**
 * gestures.js
 *
 * Takes the 21 MediaPipe hand landmark points and returns a gesture string.
 *
 * MediaPipe landmark indices (the ones we use most):
 *   0  = wrist
 *   4  = thumb tip
 *   8  = index tip
 *   12 = middle tip
 *   16 = ring tip
 *   20 = pinky tip
 *
 *   5,9,13,17 = finger base knuckles (MCP joints)
 *   6,10,14,18 = middle knuckles (PIP joints)
 *
 * All coords are already in canvas pixels when they arrive here.
 */

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Euclidean distance between two landmarks */
function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Is a finger "extended"?
 * We compare the fingertip distance from the wrist vs the middle-knuckle
 * distance from the wrist. If the tip is farther, the finger is open.
 */
function isFingerExtended(tip, pip, wrist) {
  return dist(tip, wrist) > dist(pip, wrist) * 1.1;
}

// ─── Main classifier ─────────────────────────────────────────────────────────

/**
 * @param {Array} pts - 21 landmark objects {x, y, z}
 * @param {number} W  - canvas width
 * @param {number} H  - canvas height
 * @returns {string|null} - gesture name or null
 */
export function detectGesture(pts, W, H) {
  if (!pts || pts.length < 21) return null;

  const wrist  = pts[0];
  const thumbTip  = pts[4];
  const indexTip  = pts[8];
  const middleTip = pts[12];
  const ringTip   = pts[16];
  const pinkyTip  = pts[20];

  // Middle knuckles (PIP) — used to judge if finger is bent
  const indexPip  = pts[6];
  const middlePip = pts[10];
  const ringPip   = pts[14];
  const pinkyPip  = pts[18];

  // Which fingers are extended?
  const indexExt  = isFingerExtended(indexTip,  indexPip,  wrist);
  const middleExt = isFingerExtended(middleTip, middlePip, wrist);
  const ringExt   = isFingerExtended(ringTip,   ringPip,   wrist);
  const pinkyExt  = isFingerExtended(pinkyTip,  pinkyPip,  wrist);

  const extendedCount = [indexExt, middleExt, ringExt, pinkyExt].filter(Boolean).length;

  // ── Gesture 1: PINCH ─────────────────────────────────────────────────────
  // Thumb tip and index tip are close together
  const pinchDist = dist(thumbTip, indexTip);
  const handSize  = dist(wrist, pts[9]); // wrist to middle-base = rough hand scale
  if (pinchDist < handSize * 0.35) {
    return 'pinch';
  }

  // ── Gesture 2: OPEN PALM ─────────────────────────────────────────────────
  // All 4 fingers extended
  if (extendedCount === 4) {
    return 'open_palm';
  }

  // ── Gesture 3: FIST ──────────────────────────────────────────────────────
  // No fingers extended
  if (extendedCount === 0) {
    return 'fist';
  }

  // ── Gesture 4: POINT (index only) ────────────────────────────────────────
  if (indexExt && !middleExt && !ringExt && !pinkyExt) {
    return 'point';
  }

  // ── Gesture 5: PEACE / V-SIGN (index + middle) ───────────────────────────
  if (indexExt && middleExt && !ringExt && !pinkyExt) {
    return 'peace';
  }

  // ── Gesture 6: SPREAD (index + pinky, others closed) ─────────────────────
  if (indexExt && pinkyExt && !middleExt && !ringExt) {
    return 'spread';
  }

  // ── Gesture 7: THREE FINGERS ─────────────────────────────────────────────
  if (indexExt && middleExt && ringExt && !pinkyExt) {
    return 'three';
  }

  return null;
}

/**
 * Maps a detected gesture to an effect behaviour hint.
 * The effects engine uses this to decide burst strength, spawn rate, etc.
 */
export function gestureToBehaviour(gesture) {
  switch (gesture) {
    case 'open_palm': return { burst: false, intensity: 1.5, trail: true };
    case 'fist':      return { burst: true,  intensity: 2.5, trail: false };
    case 'pinch':     return { burst: false, intensity: 0.5, trail: true };
    case 'point':     return { burst: false, intensity: 1.0, trail: true };
    case 'peace':     return { burst: false, intensity: 1.2, trail: true };
    case 'spread':    return { burst: true,  intensity: 2.0, trail: true };
    case 'three':     return { burst: false, intensity: 1.3, trail: true };
    default:          return { burst: false, intensity: 1.0, trail: true };
  }
}
