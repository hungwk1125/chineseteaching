/**
 * 賜豪「閲」遊記 — 全屏飄落金色靈點、青翠靈葉與櫻花花瓣粒子層
 * 純 Canvas 2D 輕量實作，不阻擋任何點擊事件（pointer-events: none）
 */

const PARTICLE_THEMES = {
  celestial: {
    colors: ["#ffe699", "#fbbf24", "#74f2ce", "#fff4d6"],
    leafMode: true
  },
  sakura: {
    colors: ["#fbcfe8", "#f9a8d4", "#ffe4ec", "#fde68a"],
    leafMode: true
  },
  jade: {
    colors: ["#99f6e4", "#5eead4", "#d1fae5", "#fde68a"],
    leafMode: true
  },
  starlight: {
    colors: ["#ddd6fe", "#93c5fd", "#fde68a", "#ffffff"],
    leafMode: false
  }
};

export class AmbientParticles {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext("2d") : null;
    this.theme = "celestial";
    this.particles = [];
    this.rafId = null;
    this.running = false;

    if (this.canvas && this.ctx) {
      this._resize();
      window.addEventListener("resize", () => this._resize());
      this._seed(34);
      this.start();
    }
  }

  setTheme(theme) {
    this.theme = PARTICLE_THEMES[theme] ? theme : "celestial";
    this._seed(34);
  }

  _resize() {
    if (!this.canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.floor(this.w * dpr);
    this.canvas.height = Math.floor(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  _seed(count) {
    const cfg = PARTICLE_THEMES[this.theme] || PARTICLE_THEMES.celestial;
    this.particles = Array.from({ length: count }, () => ({
      x: Math.random() * (this.w || 1280),
      y: Math.random() * (this.h || 800),
      r: 2 + Math.random() * 4.2,
      vx: -0.25 + Math.random() * 0.55,
      vy: 0.25 + Math.random() * 0.65,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.03,
      alpha: 0.32 + Math.random() * 0.55,
      isPetal: cfg.leafMode && Math.random() > 0.55,
      color: cfg.colors[Math.floor(Math.random() * cfg.colors.length)]
    }));
  }

  start() {
    if (this.running || !this.ctx) return;
    this.running = true;
    const tick = () => {
      if (!this.running) return;
      this.rafId = requestAnimationFrame(tick);
      this._draw();
    };
    tick();
  }

  _draw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.w, this.h);

    for (const p of this.particles) {
      p.x += p.vx + Math.sin(p.y * 0.012) * 0.28;
      p.y += p.vy;
      p.rot += p.vrot;

      if (p.y > this.h + 14) {
        p.y = -12;
        p.x = Math.random() * this.w;
      }
      if (p.x < -14) p.x = this.w + 12;
      if (p.x > this.w + 14) p.x = -12;

      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);

      if (p.isPetal) {
        ctx.beginPath();
        ctx.ellipse(0, 0, p.r * 1.45, p.r * 0.68, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.r * 0.72, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}
