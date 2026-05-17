/**
 * effects.js
 *
 * The particle & effects engine. Handles:
 *   - Glowing trails following the fingertip
 *   - Fireball particles with gravity + orange glow
 *   - Lightning bolts (branching random segments)
 *   - Magic circles (rotating rune rings)
 *   - Energy blast (cyan expanding rings + fast particles)
 *   - Sakura storm (pink rotating petals drifting down)
 *
 * All rendering happens on the canvas that sits on top of the webcam video.
 */

import { gestureToBehaviour } from './gestures.js';

// ─── Utility ─────────────────────────────────────────────────────────────────

function rand(min, max) { return min + Math.random() * (max - min); }
function randInt(min, max) { return Math.floor(rand(min, max + 1)); }

// ─── Effect configurations per power ─────────────────────────────────────────

const POWER_CONFIG = {
  fireball: {
    trailColor: (a) => `rgba(255,120,40,${a})`,
    particleColors: ['#ff4400','#ff7700','#ffaa00','#ffdd88'],
    glowColor: 'rgba(255,100,20,0.25)',
    particleSize: () => rand(4, 12),
    gravity: 0.12,
    spawnRate: 3,   // particles per frame when tracking
    life: () => rand(40, 90),
    speed: () => rand(1.5, 5),
  },
  lightning: {
    trailColor: (a) => `rgba(140,200,255,${a})`,
    particleColors: ['#aaddff','#ffffff','#88ccff','#cceeFF'],
    glowColor: 'rgba(100,180,255,0.2)',
    particleSize: () => rand(2, 6),
    gravity: 0,
    spawnRate: 4,
    life: () => rand(20, 50),
    speed: () => rand(3, 8),
  },
  magic: {
    trailColor: (a) => `rgba(180,100,255,${a})`,
    particleColors: ['#cc88ff','#aa44ff','#ee99ff','#ffffff'],
    glowColor: 'rgba(150,80,255,0.2)',
    particleSize: () => rand(2, 7),
    gravity: -0.03,
    spawnRate: 2,
    life: () => rand(50, 100),
    speed: () => rand(1, 4),
  },
  energy: {
    trailColor: (a) => `rgba(0,255,180,${a})`,
    particleColors: ['#00ffcc','#44ffaa','#88ffee','#ffffff'],
    glowColor: 'rgba(0,220,160,0.2)',
    particleSize: () => rand(3, 9),
    gravity: -0.02,
    spawnRate: 4,
    life: () => rand(30, 70),
    speed: () => rand(2, 6),
  },
  sakura: {
    trailColor: (a) => `rgba(255,160,180,${a})`,
    particleColors: ['#ffccdd','#ff99bb','#ffddee','#ffbbcc'],
    glowColor: 'rgba(255,140,170,0.15)',
    particleSize: () => rand(5, 12),
    gravity: 0.04,
    spawnRate: 2,
    life: () => rand(80, 160),
    speed: () => rand(0.5, 2.5),
  },
};

// ─── Particle class ───────────────────────────────────────────────────────────

class Particle {
  constructor(x, y, config, angle, speedMult = 1) {
    this.x = x;
    this.y = y;
    const spd = config.speed() * speedMult;
    this.vx = Math.cos(angle) * spd + rand(-0.5, 0.5);
    this.vy = Math.sin(angle) * spd + rand(-0.5, 0.5);
    this.color = config.particleColors[randInt(0, config.particleColors.length - 1)];
    this.size  = config.particleSize();
    this.maxLife = config.life();
    this.life  = this.maxLife;
    this.gravity = config.gravity;
    this.power = null; // set externally for special draw behaviour
  }

  update() {
    this.x  += this.vx;
    this.y  += this.vy;
    this.vy += this.gravity;
    this.vx *= 0.97;
    this.vy *= 0.97;
    this.life--;
  }

  get alive() { return this.life > 0; }
  get lifeRatio() { return this.life / this.maxLife; }
}

// ─── Magic Circle class ───────────────────────────────────────────────────────

class MagicCircle {
  constructor(x, y, big = false) {
    this.x    = x;
    this.y    = y;
    this.maxR = big ? rand(90, 150) : rand(40, 80);
    this.r    = 0;
    this.maxLife = 140;
    this.life = this.maxLife;
    this.rot  = rand(0, Math.PI * 2);
    this.spin = rand(-0.035, 0.035);
    this.rings = big ? 3 : 2;
    this.color = ['#cc88ff','#aa44ff','#ee99ff'][randInt(0, 2)];
  }
  get alive() { return this.life > 0; }
}

// ─── Lightning bolt data ──────────────────────────────────────────────────────

class LightningBolt {
  constructor(x, y) {
    this.segs = [];
    let cx = x, cy = y;
    const steps = randInt(6, 12);
    for (let i = 0; i < steps; i++) {
      const nx = cx + rand(-100, 100);
      const ny = cy + rand(-60, 40);
      this.segs.push([cx, cy, nx, ny]);
      cx = nx; cy = ny;
    }
    this.maxLife = randInt(8, 20);
    this.life    = this.maxLife;
  }
  get alive() { return this.life > 0; }
}

// ─── Energy Ring class ────────────────────────────────────────────────────────

class EnergyRing {
  constructor(x, y) {
    this.x = x; this.y = y;
    this.r = 10;
    this.maxR = rand(60, 120);
    this.maxLife = 35;
    this.life = this.maxLife;
  }
  get alive() { return this.life > 0; }
}

// ─── EffectsEngine ────────────────────────────────────────────────────────────

export class EffectsEngine {
  constructor(canvas, ctx) {
    this.canvas = canvas;
    this.ctx    = ctx;

    this.particles   = [];
    this.magicCircles = [];
    this.bolts       = [];
    this.rings       = [];

    // Rolling trail of recent fingertip positions
    this.trail       = [];
    this.MAX_TRAIL   = 40;

    this.frame       = 0;
    this.lastGesture = null;
  }

  /**
   * Called every frame from the unified renderLoop in index.html.
   * Drives physics + drawing directly — no internal rAF loop needed.
   */
  update(tip, gesture, power) {
    this.frame++;
    this._tick(tip, gesture, power);
  }

  _tick(tip, gesture, power) {
    power = power || 'fireball';
    const cfg     = POWER_CONFIG[power];

    if (!cfg) return;

    // ── Update trail ───────────────────────────────────────────────────────
    if (tip) {
      this.trail.push({ x: tip.x, y: tip.y });
      if (this.trail.length > this.MAX_TRAIL) this.trail.shift();
    } else {
      // Fade trail out gradually when hand is lost
      if (this.trail.length > 0) this.trail.shift();
    }

    // ── Gesture-driven spawning ────────────────────────────────────────────
    if (tip && gesture) {
      const behaviour = gestureToBehaviour(gesture);

      if (behaviour.burst && gesture !== this.lastGesture) {
        // One-shot burst on new gesture
        this._spawnBurst(tip, cfg, behaviour.intensity, power);
        if (power === 'lightning') this._spawnBolt(tip);
        if (power === 'magic')     this.magicCircles.push(new MagicCircle(tip.x, tip.y, true));
        if (power === 'energy')    this.rings.push(new EnergyRing(tip.x, tip.y));
      }
    }

    this.lastGesture = gesture;

    // ── Continuous spawning while tracking ────────────────────────────────
    if (tip) {
      const rate = cfg.spawnRate;
      for (let i = 0; i < rate; i++) {
        const angle = rand(0, Math.PI * 2);
        const p = new Particle(
          tip.x + rand(-8, 8),
          tip.y + rand(-8, 8),
          cfg, angle, 0.7
        );
        p.power = power;
        this.particles.push(p);
      }

      // Periodic extra effects
      if (power === 'lightning' && this.frame % 10 === 0) this._spawnBolt(tip);
      if (power === 'magic'     && this.frame % 40 === 0) this.magicCircles.push(new MagicCircle(tip.x, tip.y));
      if (power === 'energy'    && this.frame % 25 === 0) this.rings.push(new EnergyRing(tip.x, tip.y));
    }

    // ── Update physics ────────────────────────────────────────────────────
    for (let i = this.particles.length - 1; i >= 0; i--) {
      this.particles[i].update();
      if (!this.particles[i].alive) this.particles.splice(i, 1);
    }
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      this.bolts[i].life--;
      if (!this.bolts[i].alive) this.bolts.splice(i, 1);
    }
    for (let i = this.magicCircles.length - 1; i >= 0; i--) {
      const mc = this.magicCircles[i];
      mc.life--;
      mc.rot += mc.spin;
      const growT = Math.min(1, (mc.maxLife - mc.life) / (mc.maxLife * 0.25));
      mc.r = mc.maxR * growT;
      if (!mc.alive) this.magicCircles.splice(i, 1);
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const rng = this.rings[i];
      rng.life--;
      rng.r = rng.maxR * (1 - rng.life / rng.maxLife);
      if (!rng.alive) this.rings.splice(i, 1);
    }

    // ── Draw everything ────────────────────────────────────────────────────
    this._draw(tip, cfg, power);
  }



  // ─── Spawn helpers ────────────────────────────────────────────────────────

  _spawnBurst(tip, cfg, intensityMult, power) {
    const count = Math.floor(50 * intensityMult);
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const p = new Particle(tip.x, tip.y, cfg, angle, intensityMult);
      p.power = power;
      this.particles.push(p);
    }
  }

  _spawnBolt(tip) {
    this.bolts.push(new LightningBolt(tip.x, tip.y));
  }

  // ─── Rendering ────────────────────────────────────────────────────────────

  _draw(tip, cfg, power) {
    const ctx = this.ctx;

    // Trail
    this._drawTrail(cfg);

    // Aura glow around fingertip
    if (tip) this._drawAura(tip, cfg);

    // Particles
    this.particles.forEach(p => this._drawParticle(p, power));

    // Special effects per power
    this.bolts.forEach(b       => this._drawBolt(b));
    this.magicCircles.forEach(mc => this._drawMagicCircle(mc));
    this.rings.forEach(rng    => this._drawEnergyRing(rng, cfg));
  }

  _drawTrail(cfg) {
    const ctx = this.ctx;
    for (let i = 1; i < this.trail.length; i++) {
      const a   = i / this.trail.length;
      const p0  = this.trail[i - 1];
      const p1  = this.trail[i];
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.strokeStyle = cfg.trailColor(a * 0.8);
      ctx.lineWidth   = a * 8;
      ctx.lineCap     = 'round';
      ctx.shadowColor = cfg.trailColor(0.6);
      ctx.shadowBlur  = 14;
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawAura(tip, cfg) {
    const ctx  = this.ctx;
    const pulse = 1 + 0.15 * Math.sin(this.frame * 0.12);
    const grad  = ctx.createRadialGradient(tip.x, tip.y, 0, tip.x, tip.y, 50 * pulse);
    grad.addColorStop(0, cfg.glowColor);
    grad.addColorStop(1, 'transparent');
    ctx.save();
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, 50 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawParticle(p, power) {
    const ctx = this.ctx;
    const lr  = p.lifeRatio;
    ctx.save();
    ctx.globalAlpha = lr * 0.9;

    if (power === 'sakura') {
      // Sakura petals: rotating ellipses
      ctx.translate(p.x, p.y);
      ctx.rotate(this.frame * 0.06 + p.x * 0.01);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.size, p.size * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (power === 'lightning') {
      // Lightning sparks: small squares
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur  = 8;
      const s = p.size * lr;
      ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
    } else {
      // Default: glowing circles
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur  = 14;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(0.5, p.size * lr), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawBolt(bolt) {
    const ctx = this.ctx;
    const a   = bolt.life / bolt.maxLife;
    ctx.save();
    ctx.globalAlpha  = a;
    ctx.strokeStyle  = '#aaddff';
    ctx.lineWidth    = 1.5;
    ctx.shadowColor  = '#88ccff';
    ctx.shadowBlur   = 12;
    ctx.beginPath();
    bolt.segs.forEach(([x1, y1, x2, y2]) => {
      ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    });
    ctx.stroke();
    // White core
    ctx.lineWidth    = 0.5;
    ctx.strokeStyle  = '#ffffff';
    ctx.shadowBlur   = 0;
    ctx.beginPath();
    bolt.segs.forEach(([x1, y1, x2, y2]) => {
      ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    });
    ctx.stroke();
    ctx.restore();
  }

  _drawMagicCircle(mc) {
    const ctx = this.ctx;
    const t   = mc.life / mc.maxLife;
    // Fade in then out
    const alpha = t < 0.15 ? t / 0.15 : t > 0.85 ? (t - 0.85) / 0.15 : 1;
    if (mc.r < 2) return;

    ctx.save();
    ctx.translate(mc.x, mc.y);
    ctx.rotate(mc.rot);
    ctx.globalAlpha = alpha * 0.9;

    // Draw concentric rings
    for (let ring = 0; ring < mc.rings; ring++) {
      const rr  = mc.r * (0.45 + ring * 0.28);
      ctx.beginPath();
      ctx.arc(0, 0, rr, 0, Math.PI * 2);
      ctx.strokeStyle = mc.color;
      ctx.lineWidth   = ring === 0 ? 1.5 : 0.8;
      ctx.shadowColor = mc.color;
      ctx.shadowBlur  = 10;
      ctx.stroke();

      // Tick marks on the ring
      const ticks = 6 + ring * 4;
      for (let i = 0; i < ticks; i++) {
        const a1 = (i / ticks) * Math.PI * 2;
        const a2 = ((i + 0.35) / ticks) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a1) * rr, Math.sin(a1) * rr);
        ctx.lineTo(Math.cos(a2) * rr, Math.sin(a2) * rr);
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }

    // Inner pentagram
    const pts5 = 5;
    ctx.beginPath();
    for (let i = 0; i < pts5; i++) {
      const a = (i / pts5) * Math.PI * 2 - Math.PI / 2;
      const b = ((i + 2) / pts5) * Math.PI * 2 - Math.PI / 2;
      if (i === 0) ctx.moveTo(Math.cos(a) * mc.r * 0.38, Math.sin(a) * mc.r * 0.38);
      ctx.lineTo(Math.cos(b) * mc.r * 0.38, Math.sin(b) * mc.r * 0.38);
    }
    ctx.closePath();
    ctx.strokeStyle = mc.color;
    ctx.lineWidth   = 0.8;
    ctx.stroke();

    ctx.restore();
  }

  _drawEnergyRing(rng, cfg) {
    const ctx = this.ctx;
    const a   = rng.life / rng.maxLife;
    ctx.save();
    ctx.globalAlpha = a * 0.8;
    ctx.beginPath();
    ctx.arc(rng.x, rng.y, rng.r, 0, Math.PI * 2);
    ctx.strokeStyle = cfg.trailColor(1);
    ctx.lineWidth   = 3 * a;
    ctx.shadowColor = cfg.trailColor(0.8);
    ctx.shadowBlur  = 16;
    ctx.stroke();
    ctx.restore();
  }
}
