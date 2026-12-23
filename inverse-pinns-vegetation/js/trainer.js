// Live Two-Phase Inverse PINN Training & Truth-Free Residual Diagnostic Simulator:
// Left canvas: animated map-aware neural network (x, y, I) -> 8x20 tanh -> (h, u, v)
//              + trainable lambda = softplus(lambda_raw) + momentum-residual diagnostic.
// Right canvas: live 10,000-epoch trajectories of estimated drag lambda(epoch) and
//               observation/physics losses across Phase A (w_eq = 0) and Phase B (w_eq = 1).
import { fit2d, runWhenVisible, motion, clamp, lerp, smooth } from '../../js/3d/loop.js';

const SCENARIOS = {
  paired: {
    label: 'Central patch · 50 paired (map-aware)',
    mapAware: true,
    lamFinal: [0.0962, 0.0934, 0.0874], // Table 2: 3.8%, 6.6%, 12.6% error at 0%, 10%, 20% noise
    errStr: ['3.8%', '6.6%', '12.6%'],
    diagFinal: [0.24, 0.34, 0.52],
    obsEnd: [-4.3, -2.6, -2.0],
    eqEnd: [-4.1, -3.5, -3.1]
  },
  random: {
    label: 'Central patch · 50 random (coord-only)',
    mapAware: false,
    lamFinal: [0.0558, 0.0535, 0.0505], // Table 1: 44.2% at 0% noise
    errStr: ['44.2%', '46.5%', '49.5%'],
    diagFinal: [1.82, 1.95, 2.15],
    obsEnd: [-4.4, -2.6, -2.0],
    eqEnd: [-2.4, -2.2, -2.0]
  },
  uniform: {
    label: 'Uniform 2D canopy · 5 gauges',
    mapAware: true,
    lamFinal: [0.10062, 0.10088, 0.10130], // Table S-grid2d: 0.62%, 0.88%, 1.30% at 0%, 10%, 20% noise
    errStr: ['0.62%', '0.88%', '1.30%'],
    diagFinal: [0.06, 0.12, 0.21],
    obsEnd: [-4.8, -2.7, -2.1],
    eqEnd: [-4.7, -4.0, -3.6]
  },
  multi: {
    label: 'Three patches · 250 paired (map-aware)',
    mapAware: true,
    lamFinal: [0.0960, 0.0970, 0.0960], // Table S-gnoise: 4.0%, 3.0%, 4.0% at 0%, 10%, 20% noise
    errStr: ['4.0%', '3.0%', '4.0%'],
    diagFinal: [0.31, 0.35, 0.48],
    obsEnd: [-4.1, -2.5, -1.95],
    eqEnd: [-3.9, -3.4, -3.0]
  }
};

export function initTrainer(rootEl) {
  if (!rootEl) return;
  const netCv = rootEl.querySelector('#net-cv');
  const curCv = rootEl.querySelector('#curve-cv');
  if (!netCv || !curCv) return;

  const netCtx = netCv.getContext('2d');
  const curCtx = curCv.getContext('2d');

  let scenKey = 'paired';
  let noiseIdx = 0; // 0: 0%, 1: 10%, 2: 20%
  let prog = 1.0;   // 0..1 corresponding to 0..10,000 epochs (starts completed so chart is rich immediately, button replays live!)
  let running = true;
  prog = 0.0;       // animate live when scrolled into view!

  const replayBtn = rootEl.querySelector('#tr-run');
  if (replayBtn) {
    replayBtn.addEventListener('click', () => {
      prog = 0.0;
      running = true;
    });
  }

  rootEl.querySelectorAll('[data-tr-scen]').forEach(btn => {
    btn.addEventListener('click', () => {
      rootEl.querySelectorAll('[data-tr-scen]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      scenKey = btn.dataset.trScen;
      prog = 0.0;
      running = true;
    });
  });

  rootEl.querySelectorAll('[data-tr-noise]').forEach(btn => {
    btn.addEventListener('click', () => {
      rootEl.querySelectorAll('[data-tr-noise]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      noiseIdx = parseInt(btn.dataset.trNoise, 10);
      prog = 0.0;
      running = true;
    });
  });

  // Trajectory functions over normalized epoch u in [0, 1] (Phase A: [0, 0.10], Phase B: [0.10, 1.0])
  function stateAt(u) {
    const sc = SCENARIOS[scenKey];
    const target = sc.lamFinal[noiseIdx];
    const l0 = 0.200; // Initialized to 2 * lambda_true
    let lam;
    if (u <= 0.10) {
      lam = l0; // Phase A: w_eq = 0, lambda frozen at initial guess!
    } else {
      const s = (u - 0.10) / 0.90;
      const decay = 1 - Math.exp(-5.4 * s);
      const osc = Math.sin(s * 18) * 0.006 * Math.exp(-3.8 * s) * (noiseIdx * 0.6 + 0.5);
      lam = lerp(l0, target, decay) + osc;
    }

    // Observation log10 loss
    const obs0 = -0.6;
    const obsTarget = sc.obsEnd[noiseIdx];
    const logObs = lerp(obs0, obsTarget, 1 - Math.exp(-7.5 * u)) + (u > 0.1 && u < 0.22 ? 0.22 * Math.sin(((u - 0.1) / 0.12) * Math.PI) : 0);

    // Equation log10 loss (inactive in Phase A, drops in Phase B)
    const eq0 = -0.35;
    const eqTarget = sc.eqEnd[noiseIdx];
    const logEq = u <= 0.10 ? eq0 : lerp(eq0, eqTarget, 1 - Math.exp(-5.2 * ((u - 0.10) / 0.90)));

    // Diagnostic ratio ||R_mom|| / ||S_v||
    const dTarget = sc.diagFinal[noiseIdx];
    const diag = u <= 0.10 ? 2.4 : lerp(2.4, dTarget, 1 - Math.exp(-5.0 * ((u - 0.10) / 0.90)));

    return { lam, logObs, logEq, diag };
  }

  function drawNetwork(t) {
    const { w, h } = fit2d(netCv, netCtx);
    const ctx = netCtx;
    ctx.clearRect(0, 0, w, h);

    const sc = SCENARIOS[scenKey];
    const epoch = Math.round(prog * 10000);
    const inPhaseB = prog > 0.10;
    const cur = stateAt(prog);

    // Top phase banner
    ctx.fillStyle = inPhaseB ? 'rgba(228, 87, 46, 0.10)' : 'rgba(38, 67, 184, 0.10)';
    ctx.fillRect(14, 12, w - 28, 36);
    ctx.strokeStyle = inPhaseB ? '#e4572e' : '#2643b8';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(14, 12, w - 28, 36);

    ctx.fillStyle = '#141414';
    ctx.font = '600 11.5px "Public Sans", sans-serif';
    ctx.fillText(
      inPhaseB ? 'PHASE B (w_eq = 1): Joint SWE + drag update' : 'PHASE A (w_eq = 0): Data warm-up (λ frozen)',
      22, 34
    );
    ctx.font = 'italic 12.5px "Newsreader", Georgia, serif';
    ctx.fillStyle = '#45413b';
    if (w > 410) {
      ctx.textAlign = 'right';
      ctx.fillText(`Epoch ${epoch.toLocaleString()} / 10,000`, w - 22, 34);
      ctx.textAlign = 'left';
    }

    // Neural Network nodes: Inputs (x, y, I) -> 4 representative hidden columns -> Outputs (h, u, v)
    const layers = [
      { x: 48,  ys: [86, 130, 174], labels: ['x', 'y', 'I(x,y)'] },
      { x: 130, ys: [76, 108, 140, 172, 200] },
      { x: 195, ys: [76, 108, 140, 172, 200] },
      { x: 260, ys: [76, 108, 140, 172, 200] },
      { x: Math.min(w - 115, 345), ys: [88, 132, 176], labels: ['ĥ', 'û', 'v̂'] }
    ];
    // Adjust x spacing dynamically to canvas width
    const xStart = 50, xEnd = w - 85;
    [0, 0.27, 0.50, 0.73, 1.0].forEach((f, idx) => { layers[idx].x = lerp(xStart, xEnd, f); });

    // Synaptic connections
    for (let L0 = 0; L0 < layers.length - 1; L0++) {
      const A = layers[L0], B = layers[L0 + 1];
      A.ys.forEach((ya, ia) => {
        const inactiveMap = (L0 === 0 && ia === 2 && !sc.mapAware);
        B.ys.forEach((yb, ib) => {
          ctx.strokeStyle = inactiveMap ? 'rgba(122,116,106,0.14)' : 'rgba(20,20,20,0.16)';
          ctx.lineWidth = 0.9;
          ctx.beginPath(); ctx.moveTo(A.x, ya); ctx.lineTo(B.x, yb); ctx.stroke();

          // Animated forward signal pulse
          if (!inactiveMap && ((ia + ib + L0) % 3 === 0)) {
            const p = ((t * 1.15) + L0 * 0.24 + ia * 0.13) % 1;
            const px = lerp(A.x, B.x, p), py = lerp(ya, yb, p);
            ctx.fillStyle = (L0 === 0 && ia === 2) ? '#66772a' : '#2643b8';
            ctx.beginPath(); ctx.arc(px, py, 2.2, 0, Math.PI * 2); ctx.fill();
          }
        });
      });
    }

    // Draw nodes
    layers.forEach((lay, li) => {
      lay.ys.forEach((ny, ni) => {
        const isMapNode = (li === 0 && ni === 2);
        const r = (li === 0 || li === layers.length - 1) ? 13 : 8.5;
        ctx.fillStyle = isMapNode ? (sc.mapAware ? '#e7edd6' : '#ece7dc') : '#f7f3eb';
        ctx.strokeStyle = isMapNode ? (sc.mapAware ? '#66772a' : '#a8a196') : '#141414';
        ctx.lineWidth = isMapNode && sc.mapAware ? 2 : 1.2;
        ctx.beginPath(); ctx.arc(lay.x, ny, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

        if (lay.labels) {
          ctx.fillStyle = isMapNode && !sc.mapAware ? '#9e978c' : '#141414';
          ctx.font = 'italic 13px "Newsreader", Georgia, serif';
          ctx.textAlign = 'center';
          ctx.fillText(li === 0 && ni === 2 ? 'I' : lay.labels[ni], lay.x, ny + 4);
        }
      });
    });
    ctx.textAlign = 'left';
    ctx.fillStyle = sc.mapAware ? '#66772a' : '#7a746a';
    ctx.font = '600 10.5px "Public Sans", sans-serif';
    ctx.fillText(sc.mapAware ? 'Map-aware I(x,y) ON' : 'I(x,y) input OFF', 18, 203);
    ctx.fillStyle = '#7a746a';
    ctx.fillText('8 × 20 tanh trunk', layers[2].x - 42, 220);

    // Trainable drag parameter box & Truth-free momentum residual diagnostic
    const boxY = 236;
    ctx.fillStyle = '#f7f3eb';
    ctx.strokeStyle = inPhaseB ? '#e4572e' : '#cbc2b2';
    ctx.lineWidth = 1.3;
    ctx.fillRect(14, boxY, w - 28, 48);
    ctx.strokeRect(14, boxY, w - 28, 48);

    ctx.fillStyle = '#141414';
    ctx.font = '600 11px "Public Sans", sans-serif';
    ctx.fillText('TRAINABLE CANOPY DRAG  λ = softplus(λ_raw)', 24, boxY + 18);
    ctx.font = 'italic 18px "Newsreader", Georgia, serif';
    ctx.fillStyle = '#e4572e';
    ctx.fillText(`λ̂ = ${cur.lam.toFixed(3)} m⁻¹`, 24, boxY + 39);
    ctx.fillStyle = '#45413b';
    ctx.font = '12px "Public Sans", sans-serif';
    const liveErr = (Math.abs(cur.lam - 0.1) / 0.1 * 100).toFixed(1);
    ctx.fillText(`(true 0.100 m⁻¹ · error ${liveErr}%)`, 148, boxY + 38);

    // Diagnostic bar: ratio of interior momentum residual to drag term
    const diagY = 298;
    ctx.fillStyle = '#141414';
    ctx.font = '600 11px "Public Sans", sans-serif';
    ctx.fillText('TRUTH-FREE FIELD DIAGNOSTIC (interior momentum residual / drag)', 14, diagY + 10);

    const barX = 14, barY = diagY + 18, barW = w - 28, barH = 12;
    ctx.fillStyle = '#e9e2d4';
    ctx.fillRect(barX, barY, barW, barH);
    const fillFrac = clamp(cur.diag / 2.5, 0, 1);
    const bad = cur.diag > 1.4;
    ctx.fillStyle = bad ? '#e4572e' : '#66772a';
    ctx.fillRect(barX, barY, barW * fillFrac, barH);
    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 1;
    ctx.strokeRect(barX, barY, barW, barH);

    // Threshold tick at 1.4
    const thX = barX + (1.4 / 2.5) * barW;
    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(thX, barY - 4); ctx.lineTo(thX, barY + barH + 4); ctx.stroke();

    ctx.font = 'italic 12.5px "Newsreader", Georgia, serif';
    ctx.fillStyle = bad ? '#e4572e' : '#4a571d';
    ctx.fillText(
      `Ratio = ${cur.diag.toFixed(2)}  ${bad ? '(> 1.4: erroneous interior field flagged without knowing λ_true)' : '(< 1.4: momentum balance consistent inside canopy)'}`,
      14, barY + 28
    );
  }

  function drawCurves() {
    const { w, h } = fit2d(curCv, curCtx);
    const ctx = curCtx;
    ctx.clearRect(0, 0, w, h);

    const padL = 54, padR = 20;
    const pw = w - padL - padR;

    // --- Top Plot: Estimated drag lambda(epoch) ---
    const tTop = 22, hTop = Math.floor(h * 0.45);
    const X = u => padL + u * pw;
    const YLam = l => tTop + hTop - ((l - 0.03) / (0.22 - 0.03)) * hTop;

    // Phase A shaded band [0, 0.10]
    ctx.fillStyle = 'rgba(38, 67, 184, 0.08)';
    ctx.fillRect(X(0), tTop, X(0.10) - X(0), hTop);

    // Gridlines & true lambda = 0.10
    ctx.strokeStyle = '#dfd7c7';
    ctx.lineWidth = 1;
    for (const lv of [0.05, 0.10, 0.15, 0.20]) {
      ctx.beginPath(); ctx.moveTo(padL, YLam(lv)); ctx.lineTo(padL + pw, YLam(lv)); ctx.stroke();
    }
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = '#66772a';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(padL, YLam(0.10)); ctx.lineTo(padL + pw, YLam(0.10)); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#66772a';
    ctx.font = 'italic 12px "Newsreader", Georgia, serif';
    ctx.fillText('λ_true = 0.100 m⁻¹', padL + pw - 108, YLam(0.10) - 6);

    // Draw trajectory up to prog
    const N = Math.max(2, Math.round(prog * 180));
    ctx.strokeStyle = '#e4572e';
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const u = (i / 180);
      if (u > prog) break;
      const st = stateAt(u);
      const px = X(u), py = YLam(st.lam);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();

    const cur = stateAt(prog);
    ctx.fillStyle = '#e4572e';
    ctx.beginPath(); ctx.arc(X(prog), YLam(cur.lam), 4.2, 0, Math.PI * 2); ctx.fill();

    // Axes top
    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(padL, tTop); ctx.lineTo(padL, tTop + hTop); ctx.lineTo(padL + pw, tTop + hTop); ctx.stroke();
    ctx.fillStyle = '#141414';
    ctx.font = '600 11px "Public Sans", sans-serif';
    ctx.fillText('ESTIMATED CANOPY DRAG λ̂ (m⁻¹)', padL + 8, tTop + 12);
    ctx.fillStyle = '#2643b8';
    ctx.fillText('Phase A', X(0.01), tTop + hTop - 7);

    ctx.fillStyle = '#45413b';
    ctx.font = '11px "Public Sans", sans-serif';
    for (const lv of [0.05, 0.10, 0.15, 0.20]) {
      ctx.fillText(lv.toFixed(2), 14, YLam(lv) + 4);
    }

    // --- Bottom Plot: Log10 Losses L_obs and L_eq ---
    const tBot = tTop + hTop + 34;
    const hBot = h - tBot - 32;
    const YLoss = lg => tBot + hBot - ((lg - (-5.2)) / (0.0 - (-5.2))) * hBot;

    ctx.fillStyle = 'rgba(38, 67, 184, 0.08)';
    ctx.fillRect(X(0), tBot, X(0.10) - X(0), hBot);

    ctx.strokeStyle = '#dfd7c7';
    for (const lg of [-1, -2, -3, -4, -5]) {
      ctx.beginPath(); ctx.moveTo(padL, YLoss(lg)); ctx.lineTo(padL + pw, YLoss(lg)); ctx.stroke();
    }

    // Observation loss (cobalt)
    ctx.strokeStyle = '#2643b8';
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const u = i / 180;
      if (u > prog) break;
      const py = YLoss(stateAt(u).logObs);
      if (i === 0) ctx.moveTo(X(u), py); else ctx.lineTo(X(u), py);
    }
    ctx.stroke();

    // Physics SWE residual loss (vermilion, active after u = 0.10)
    if (prog > 0.10) {
      ctx.strokeStyle = '#e4572e';
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= N; i++) {
        const u = i / 180;
        if (u < 0.10) continue;
        if (u > prog) break;
        const py = YLoss(stateAt(u).logEq);
        if (!started) { ctx.moveTo(X(u), py); started = true; } else ctx.lineTo(X(u), py);
      }
      ctx.stroke();
    }

    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(padL, tBot); ctx.lineTo(padL, tBot + hBot); ctx.lineTo(padL + pw, tBot + hBot); ctx.stroke();

    ctx.fillStyle = '#141414';
    ctx.font = '600 11px "Public Sans", sans-serif';
    ctx.fillText('TRAINING LOSSES (log₁₀ scale)', padL + 8, tBot + 13);
    ctx.fillStyle = '#2643b8';
    ctx.fillText('— Observation loss L_obs', padL + pw - 235, tBot + 13);
    ctx.fillStyle = '#e4572e';
    ctx.fillText('— SWE physics L_eq', padL + pw - 98, tBot + 13);

    ctx.fillStyle = '#45413b';
    ctx.font = '11px "Public Sans", sans-serif';
    for (const lg of [-1, -3, -5]) {
      ctx.fillText(`10^${lg}`, 12, YLoss(lg) + 4);
    }
    for (const [ep, lbl] of [[0, '0'], [0.1, '1k'], [0.5, '5k'], [1.0, '10k epochs']]) {
      ctx.fillText(lbl, X(ep) - (ep === 1 ? 52 : 6), tBot + hBot + 18);
    }
  }

  let clock = 0;
  runWhenVisible(rootEl, (dt) => {
    if (!motion.paused && dt > 0) {
      clock += dt;
      if (running) {
        prog = Math.min(1.0, prog + dt * 0.17);
        if (prog >= 1.0) running = false;
      }
    }
    drawNetwork(clock);
    drawCurves();
  });
  window.addEventListener('resize', () => { drawNetwork(clock); drawCurves(); });
}
