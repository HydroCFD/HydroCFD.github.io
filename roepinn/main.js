// Interactive Stoker dam-break shock vs. smoothed strong-form PINN schematic,
// plus copy buttons for the How-to-cite cards and 3D hero startup.
import { startHero } from '../js/3d/page.js';
import { fit2d, runWhenVisible, motion, clamp } from '../js/3d/loop.js';

startHero(() => import('../js/3d/dambreak.js?v=20261223a').then(m => m.initDamBreak), 'hero-gl', { shift: 5.2 });

// ---------- Exact Stoker (1957) dam-break solver for h_R = 0.101 m ----------
const G = 9.81;
const X_GATE = 8.5;
const L_DOM = 20.7;
const H_R = 0.101;

function solveStokerMiddle(hL, hR) {
  const cL = Math.sqrt(G * hL);
  const cR = Math.sqrt(G * hR);
  // Bisection on intermediate depth h_m in (hR, hL)
  let lo = hR + 1e-6, hi = hL - 1e-6;
  for (let it = 0; it < 50; it++) {
    const hm = 0.5 * (lo + hi);
    const cm = Math.sqrt(G * hm);
    const uRare = 2 * (cL - cm);
    const s = Math.sqrt(0.5 * G * (hm / hR) * (hm + hR));
    const uShock = s * (1 - hR / hm);
    if (uRare > uShock) lo = hm; else hi = hm;
  }
  const hm = 0.5 * (lo + hi);
  const cm = Math.sqrt(G * hm);
  const um = 2 * (cL - cm);
  const s = Math.sqrt(0.5 * G * (hm / hR) * (hm + hR));
  return { hm, cm, um, s, cL };
}

function exactProfile(x, t, st, hL) {
  if (t <= 0.01) return x < X_GATE ? hL : H_R;
  const xA = X_GATE - st.cL * t;
  const xB = X_GATE + (st.um - st.cm) * t;
  const xS = X_GATE + st.s * t;
  if (x <= xA) return hL;
  if (x <= xB) {
    const c = (2 * st.cL - (x - X_GATE) / t) / 3;
    return (c * c) / G;
  }
  if (x <= xS) return st.hm;
  return H_R;
}

// ---------- 2D interactive shock canvas ----------
const cv = document.getElementById('shock-cv');
if (cv) {
  const ctx = cv.getContext('2d');
  let hL = 0.30;
  let st = solveStokerMiddle(hL, H_R);
  let simT = 2.2;
  let manualScrub = false;

  const slider = document.getElementById('shock-time');
  const tOut = document.getElementById('shock-time-val');
  const playBtn = document.getElementById('shock-play');
  let playing = true;

  document.querySelectorAll('[data-hl]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-hl]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      hL = parseFloat(btn.dataset.hl);
      st = solveStokerMiddle(hL, H_R);
      draw();
    });
  });

  if (slider) {
    slider.addEventListener('input', () => {
      playing = false;
      if (playBtn) playBtn.textContent = 'Play';
      simT = parseFloat(slider.value);
      if (tOut) tOut.textContent = simT.toFixed(1) + ' s';
      draw();
    });
  }
  if (playBtn) {
    playBtn.addEventListener('click', () => {
      playing = !playing;
      playBtn.textContent = playing ? 'Pause' : 'Play';
    });
  }

  function draw() {
    const { w, h } = fit2d(cv, ctx);
    ctx.clearRect(0, 0, w, h);

    const padL = 56, padR = 24, padT = 34, padB = 42;
    const pw = w - padL - padR, ph = h - padT - padB;
    const X2P = x => padL + (x / L_DOM) * pw;
    const HMAX = 0.36;
    const Y2P = y => padT + ph - (y / HMAX) * ph;

    // Gridlines
    ctx.strokeStyle = '#ddd5c5';
    ctx.lineWidth = 1;
    for (const gy of [0.1, 0.2, 0.3]) {
      const py = Y2P(gy);
      ctx.beginPath(); ctx.moveTo(padL, py); ctx.lineTo(padL + pw, py); ctx.stroke();
    }

    // Gate dashed line
    const gx = X2P(X_GATE);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = '#7a746a';
    ctx.beginPath(); ctx.moveTo(gx, padT); ctx.lineTo(gx, padT + ph); ctx.stroke();
    ctx.restore();

    const N = 320;
    const xs = new Float32Array(N + 1);
    const hExact = new Float32Array(N + 1);
    for (let i = 0; i <= N; i++) {
      xs[i] = (L_DOM * i) / N;
      hExact[i] = exactProfile(xs[i], simT, st, hL);
    }

    // Water fill under exact/RoePINN curve
    ctx.fillStyle = 'rgba(223, 229, 243, 0.65)';
    ctx.beginPath();
    ctx.moveTo(X2P(0), Y2P(0));
    for (let i = 0; i <= N; i++) ctx.lineTo(X2P(xs[i]), Y2P(hExact[i]));
    ctx.lineTo(X2P(L_DOM), Y2P(0));
    ctx.closePath();
    ctx.fill();

    // 1. Standard strong-form PINN (diffused front + slight phase lag)
    const sigmaStrong = 0.55 + 0.35 * (hL - 0.15) * (1 + 0.12 * simT);
    const lag = 0.16 * (hL / 0.30);
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#2643b8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      // Gaussian smoothing kernel with slight shock lag to illustrate strong-form diffusion
      let acc = 0, wSum = 0;
      for (let k = -14; k <= 14; k++) {
        const xSample = clamp(xs[i] + lag + k * (sigmaStrong / 6), 0, L_DOM);
        const wt = Math.exp(-0.5 * Math.pow(k / 4.5, 2));
        acc += exactProfile(xSample, simT, st, hL) * wt;
        wSum += wt;
      }
      const py = Y2P(acc / wSum);
      if (i === 0) ctx.moveTo(X2P(xs[i]), py); else ctx.lineTo(X2P(xs[i]), py);
    }
    ctx.stroke();
    ctx.restore();

    // 2. Exact Stoker solution (crisp ink hairline)
    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const px = X2P(xs[i]), py = Y2P(hExact[i]);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // 3. Control-volume RoePINN (vermilion, sharp front over tiny CV stencil)
    const sigmaCV = 0.045;
    ctx.strokeStyle = '#e4572e';
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      let acc = 0, wSum = 0;
      for (let k = -4; k <= 4; k++) {
        const xSample = clamp(xs[i] + k * (sigmaCV / 2), 0, L_DOM);
        const wt = Math.exp(-0.5 * Math.pow(k / 1.8, 2));
        acc += exactProfile(xSample, simT, st, hL) * wt;
        wSum += wt;
      }
      const px = X2P(xs[i]), py = Y2P(acc / wSum);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Moving CV stencil callout box centered on shock front x_s
    const xShock = X_GATE + st.s * simT;
    if (xShock < L_DOM - 0.5) {
      const sxL = X2P(xShock - 0.28), sxR = X2P(xShock + 0.28);
      const syT = Y2P(st.hm + 0.035), syB = Y2P(H_R - 0.035);
      ctx.fillStyle = 'rgba(228, 87, 46, 0.10)';
      ctx.fillRect(sxL, syT, sxR - sxL, syB - syT);
      ctx.strokeStyle = '#e4572e';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(sxL, syT, sxR - sxL, syB - syT);

      ctx.fillStyle = '#e4572e';
      ctx.font = '600 11px "Public Sans", sans-serif';
      ctx.fillText('CV Roe–Harten stencil', Math.min(w - 155, sxL - 10), syT - 7);
    }

    // Axes & labels
    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(padL, padT);
    ctx.lineTo(padL, padT + ph);
    ctx.lineTo(padL + pw, padT + ph);
    ctx.stroke();

    ctx.fillStyle = '#45413b';
    ctx.font = '12px "Public Sans", sans-serif';
    for (const gy of [0, 0.1, 0.2, 0.3]) {
      ctx.fillText(gy.toFixed(1) + ' m', 10, Y2P(gy) + 4);
    }
    for (const gxVal of [0, 5, 8.5, 15, 20]) {
      const px = X2P(gxVal);
      ctx.fillText(gxVal === 8.5 ? '8.5 m (gate)' : gxVal + ' m', px - (gxVal === 8.5 ? 28 : 10), padT + ph + 22);
    }

    // Legend top-right
    const lx = w - (w < 540 ? 220 : 285), ly = padT + 6;
    ctx.fillStyle = 'rgba(247, 243, 235, 0.92)';
    ctx.strokeStyle = '#cbc2b2';
    ctx.lineWidth = 1;
    ctx.fillRect(lx, ly, w < 540 ? 205 : 265, 66);
    ctx.strokeRect(lx, ly, w < 540 ? 205 : 265, 66);

    const legRow = (yOff, color, dash, label) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.2;
      if (dash) ctx.setLineDash([5, 3]);
      ctx.beginPath(); ctx.moveTo(lx + 10, ly + yOff); ctx.lineTo(lx + 34, ly + yOff); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#141414';
      ctx.font = '12px "Public Sans", sans-serif';
      ctx.fillText(label, lx + 42, ly + yOff + 4);
    };
    legRow(16, '#141414', false, 'Exact Stoker Riemann solution');
    legRow(34, '#e4572e', false, 'Control-volume RoePINN (sharp jump)');
    legRow(52, '#2643b8', true, 'Standard strong-form PINN (smoothed)');
  }

  runWhenVisible(cv, (dt) => {
    if (playing && !motion.paused && dt > 0) {
      simT += dt * 0.85;
      if (simT > 4.8) simT = 0.35;
      if (slider) slider.value = simT.toFixed(2);
      if (tOut) tOut.textContent = simT.toFixed(1) + ' s';
    }
    draw();
  });
  window.addEventListener('resize', draw);
}

// ---------- Copy buttons in How-to-cite ----------
document.querySelectorAll('.copy[data-copy]').forEach(btn => {
  btn.addEventListener('click', () => {
    const el = document.getElementById(btn.dataset.copy);
    if (!el) return;
    const old = btn.textContent;
    navigator.clipboard.writeText(el.textContent.trim()).then(() => {
      btn.textContent = 'Copied';
      btn.classList.add('done');
      setTimeout(() => { btn.textContent = old; btn.classList.remove('done'); }, 1600);
    });
  });
});
