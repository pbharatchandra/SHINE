import React, { useEffect, useRef } from 'react';

const MAX_PARTICLES = 90;
const SPEED_THRESHOLD = 0.85; // px/ms — emits only on fast cursor flicks
const MOVE_COOLDOWN_MS = 42;

const PALETTE = [
  { fill: '#0a0a0a', stroke: 'rgba(255,255,255,0.55)' }, // deep black with subtle rim
  { fill: '#ffffff', stroke: 'rgba(23,23,23,0.7)' },    // crisp white visible on light bg
  { fill: '#a3a3a3', stroke: 'rgba(23,23,23,0.35)' },   // cool silver
];

const LIKED_PALETTE = [
  { fill: '#ef4444', stroke: 'rgba(255,215,0,0.7)' },   // bright crimson with gold glint
  { fill: '#dc2626', stroke: 'rgba(255,255,255,0.55)' }, // ruby red with crisp highlight
  { fill: '#facc15', stroke: 'rgba(220,38,38,0.6)' },   // bright gold with red rim
  { fill: '#fbbf24', stroke: 'rgba(255,255,255,0.65)' }, // warm champagne gold
  { fill: '#f59e0b', stroke: 'rgba(185,28,28,0.5)' },   // rich amber gold
];

function isLikedTarget(target) {
  return target instanceof Element && Boolean(target.closest('[data-cursor-theme="liked"]'));
}

function isTextInputTarget(target) {
  if (!(target instanceof Element)) return false;
  if (target.isContentEditable) return true;
  if (target.closest('textarea, [contenteditable="true"]')) return true;
  const input = target.closest('input');
  if (!input) return false;
  const type = (input.getAttribute('type') || 'text').toLowerCase();
  return ['text', 'search', 'email', 'tel', 'password', 'number', 'url'].includes(type);
}

function drawFourPointStar(ctx, radius) {
  const inner = radius * 0.28;
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const angle = (i * Math.PI) / 4;
    const r = i % 2 === 0 ? radius : inner;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawHeart(ctx, radius) {
  const s = radius * 0.85;
  ctx.translate(0, -s * 0.55);
  ctx.beginPath();
  ctx.moveTo(0, s * 0.35);
  ctx.bezierCurveTo(0, -s * 0.35, -s * 1.15, -s * 0.35, -s * 1.15, s * 0.35);
  ctx.bezierCurveTo(-s * 1.15, s * 0.95, 0, s * 1.35, 0, s * 1.65);
  ctx.bezierCurveTo(0, s * 1.35, s * 1.15, s * 0.95, s * 1.15, s * 0.35);
  ctx.bezierCurveTo(s * 1.15, -s * 0.35, 0, -s * 0.35, 0, s * 0.35);
  ctx.closePath();
}

export default function GlitterCursorOverlay() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const finePointer = window.matchMedia?.('(pointer: fine)')?.matches ?? true;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;
    if (!finePointer || reducedMotion) return undefined;

    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const particles = [];
    let rafId = null;
    let lastTime = 0;
    let lastMoveX = null;
    let lastMoveY = null;
    let lastMoveAt = 0;
    let lastEmitAt = 0;

    const spawnParticle = (x, y, burst, isLiked) => {
      const palette = isLiked ? LIKED_PALETTE : PALETTE;
      const tone = palette[Math.floor(Math.random() * palette.length)];
      const angle = Math.random() * Math.PI * 2;
      const speed = burst ? 0.8 + Math.random() * 2.1 : 0.25 + Math.random() * 0.9;
      const isStar = !isLiked && Math.random() < 0.65;
      const shape = isLiked ? 'heart' : isStar ? 'star' : 'dot';
      particles.push({
        x: x + (Math.random() - 0.5) * (burst ? 4 : 6),
        y: y + (Math.random() - 0.5) * (burst ? 4 : 6),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (burst ? 0.35 : 0.15),
        size: isLiked
          ? (burst ? 3.0 + Math.random() * 2.2 : 2.3 + Math.random() * 1.6)
          : isStar
            ? (burst ? 4.2 + Math.random() * 3.8 : 3.2 + Math.random() * 2.8)
            : 1.3 + Math.random() * 1.4,
        shape,
        rotation: isLiked ? (Math.random() - 0.5) * 0.6 : Math.random() * Math.PI,
        vRot: isLiked ? (Math.random() - 0.5) * 0.05 : (Math.random() - 0.5) * 0.16,
        age: 0,
        life: burst ? 380 + Math.random() * 190 : 300 + Math.random() * 160,
        fill: tone.fill,
        stroke: tone.stroke,
      });
      if (particles.length > MAX_PARTICLES) {
        particles.splice(0, particles.length - MAX_PARTICLES);
      }
    };

    const tick = (now) => {
      const dt = Math.min(34, Math.max(8, lastTime ? now - lastTime : 16));
      lastTime = now;
      ctx.clearRect(0, 0, width, height);

      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const p = particles[i];
        p.age += dt;
        if (p.age >= p.life) {
          particles.splice(i, 1);
          continue;
        }
        const progress = p.age / p.life;
        const alpha = progress < 0.2 ? progress / 0.2 : Math.max(0, 1 - (progress - 0.2) / 0.8);
        const scale = 1 - progress * 0.45;
        const frameScale = dt / 16;

        p.vx *= 0.96;
        p.vy = p.vy * 0.96 + 0.03 * frameScale;
        p.x += p.vx * frameScale;
        p.y += p.vy * frameScale;
        p.rotation += p.vRot * frameScale;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.fill;
        ctx.strokeStyle = p.stroke;
        ctx.lineWidth = 0.7;

        if (p.shape === 'heart') {
          drawHeart(ctx, p.size * scale);
          ctx.fill();
          ctx.stroke();
        } else if (p.shape === 'star') {
          drawFourPointStar(ctx, p.size * scale);
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, Math.max(0.8, p.size * scale), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }

      if (particles.length > 0) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = null;
        lastTime = 0;
      }
    };

    const ensureLoop = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const handleMove = (e) => {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      const now = performance.now();
      if (lastMoveX !== null && lastMoveY !== null && !isTextInputTarget(e.target)) {
        const dt = Math.max(1, now - lastMoveAt);
        const dist = Math.hypot(e.clientX - lastMoveX, e.clientY - lastMoveY);
        const speed = dist / dt;
        if (speed >= SPEED_THRESHOLD && now - lastEmitAt >= MOVE_COOLDOWN_MS) {
          const count = speed > 1.8 ? 2 : 1;
          const isLiked = isLikedTarget(e.target);
          for (let i = 0; i < count; i += 1) {
            spawnParticle(e.clientX, e.clientY, false, isLiked);
          }
          lastEmitAt = now;
          ensureLoop();
        }
      }
      lastMoveX = e.clientX;
      lastMoveY = e.clientY;
      lastMoveAt = now;
    };

    const handleDown = (e) => {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      if (isTextInputTarget(e.target)) return;
      const isLiked = isLikedTarget(e.target);
      const count = 7 + Math.floor(Math.random() * 3); // 7-9 crisp sparkles
      for (let i = 0; i < count; i += 1) {
        spawnParticle(e.clientX, e.clientY, true, isLiked);
      }
      ensureLoop();
    };

    const handleLeave = () => {
      lastMoveX = null;
      lastMoveY = null;
    };

    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('pointermove', handleMove, { passive: true });
    window.addEventListener('pointerdown', handleDown, { passive: true });
    document.addEventListener('mouseleave', handleLeave);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerdown', handleDown);
      document.removeEventListener('mouseleave', handleLeave);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 z-[200] pointer-events-none"
    />
  );
}
