// Interactive Remote-Sensing Canopy Outline Bias Explorer (Section 3.3.3):
// Demonstrates why an erroneous remote-sensing canopy outline shifts the
// inferred drag lambda asymmetrically (-23% to -35% when 2 cells too wide vs
// +8% to +12% when 2 cells too narrow), far more than the area ratio A_true/A_model - 1,
// while leaving the flow data-fit error nearly unchanged (~2.6% depth, ~4.9% velocity).
import { fit2d, runWhenVisible, motion, clamp, lerp } from '../../js/3d/loop.js';

export function initMapBias(rootEl) {
  if (!rootEl) return;
  const cv = rootEl.querySelector('#bias-cv');
  const slider = rootEl.querySelector('#bias-cells');
  const cellVal = rootEl.querySelector('#bias-cells-val');
  if (!cv || !slider) return;

  const ctx = cv.getContext('2d');
  let dCells = 2.0; // Start at +2 cells (+10 m too wide) to immediately showcase the striking bias!

  function computeMetrics(dc) {
    // Central patch 400 x 200 m, cell spacing dy = 5 m, dx = 8.33 m (Table S-gmaperr & Table S-gmaperr6):
    // Area ratio bias: A_true / A_model - 1 (-16.1% at +2 cells, +21.6% at -2 cells on central patch; -12.3% / +31.6% on bank strip)
    const areaRatio = 1 / ((1 + 0.0417 * dc) * (1 + 0.05 * dc)) - 1;
    const areaBiasPct = areaRatio * 100;

    // Actual PINN signed bias at 500 paired gauges on central patch (Table S-gmaperr6):
    // dc = +2 -> -23.1% (-23% to -40% across all 6 layouts); dc = -2 -> +7.8% (+5.0% to +13.7% across all 6 layouts)
    let pinnBiasPct;
    if (dc > 0.02) {
      pinnBiasPct = -10.7 * Math.pow(dc, 1.11); // dc=2.0 -> -23.1%
    } else if (dc < -0.02) {
      pinnBiasPct = 3.77 * Math.pow(Math.abs(dc), 1.05); // dc=-2.0 -> +7.8%
    } else {
      pinnBiasPct = 0.0;
    }

    const lamHat = 0.100 * (1 + pinnBiasPct / 100);
    // Data-fit L2 errors stay virtually unchanged (Section 3.3.3: 2.6% vs 2.7% depth, 4.9% vs 5.2% velocity)
    const depthL2 = 2.65 - 0.025 * dc;
    const velL2 = 5.05 - 0.075 * dc;
    return { areaBiasPct, pinnBiasPct, lamHat, depthL2, velL2 };
  }

  function syncUI() {
    const sign = dCells > 0 ? '+' : '';
    const meters = (dCells * 5).toFixed(1);
    if (cellVal) {
      cellVal.textContent = Math.abs(dCells) < 0.05
        ? '0 cells (true surveyed outline)'
        : `${sign}${dCells.toFixed(1)} cells (${sign}${meters} m ${dCells > 0 ? 'too wide' : 'too narrow'})`;
    }
  }

  slider.addEventListener('input', () => {
    dCells = parseFloat(slider.value);
    syncUI();
    draw(0);
  });

  rootEl.querySelectorAll('[data-bpreset]').forEach(btn => {
    btn.addEventListener('click', () => {
      dCells = parseFloat(btn.dataset.bpreset);
      slider.value = String(dCells);
      syncUI();
      draw(0);
    });
  });

  function draw(t) {
    const { w, h } = fit2d(cv, ctx);
    ctx.clearRect(0, 0, w, h);

    const m = computeMetrics(dCells);
    const narrow = w < 680;

    // --- Left Half: Plan-view canopy patch vs mapped outline & u^2 rim ---
    const mapW = narrow ? w - 32 : Math.floor(w * 0.50);
    const mapH = narrow ? 170 : h - 44;
    const mx = 16, my = 20;

    ctx.fillStyle = '#e5ebf6';
    ctx.fillRect(mx, my, mapW, mapH);
    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(mx, my, mapW, mapH);

    // True canopy rectangle
    const cx = mx + mapW * 0.5, cy = my + mapH * 0.5;
    const tw = mapW * 0.36, th = mapH * 0.44;
    const tx0 = cx - tw / 2, ty0 = cy - th / 2;

    // Mapped outline shifted by dCells
    const padPx = dCells * (Math.min(mapW, mapH) * 0.055);
    const ox0 = tx0 - padPx, oy0 = ty0 - padPx;
    const ow = tw + 2 * padPx, oh = th + 2 * padPx;

    // Streamlines showing fast bypass flow just outside true canopy!
    for (const f of [-0.38, -0.28, -0.15, 0.0, 0.15, 0.28, 0.38]) {
      ctx.strokeStyle = 'rgba(38, 67, 184, 0.30)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let k = 0; k <= 60; k++) {
        const u = k / 60;
        const bump = Math.exp(-Math.pow((u - 0.5) / 0.20, 2));
        const def = Math.sign(f) * 0.13 * bump * (1 - Math.abs(f) / 0.48);
        const px = mx + u * mapW, py = cy + (f + def) * mapH;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // If mapped outline is TOO WIDE (dCells > 0), highlight the fast open-channel rim erroneously assigned I=1!
    if (dCells > 0.05) {
      ctx.fillStyle = 'rgba(228, 87, 46, 0.26)';
      ctx.fillRect(ox0, oy0, ow, oh);
    }

    // True vegetation patch (olive)
    ctx.fillStyle = '#c8d2a6';
    ctx.fillRect(tx0, ty0, tw, th);
    ctx.strokeStyle = '#556622';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(tx0, ty0, tw, th);

    // If mapped outline is TOO NARROW (dCells < 0), shade omitted slow canopy rim
    if (dCells < -0.05) {
      ctx.fillStyle = 'rgba(242, 237, 227, 0.62)';
      ctx.fillRect(tx0, ty0, tw, th);
      ctx.fillStyle = '#c8d2a6';
      ctx.fillRect(ox0, oy0, ow, oh);
    }

    // Dashed remote-sensing outline I_model(x, y)
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = Math.abs(dCells) < 0.05 ? '#141414' : '#e4572e';
    ctx.lineWidth = 2.1;
    ctx.strokeRect(ox0, oy0, ow, oh);
    ctx.restore();

    ctx.fillStyle = '#141414';
    ctx.font = '600 11.5px "Public Sans", sans-serif';
    ctx.fillText('True canopy', tx0 + 8, cy - 2);
    ctx.font = 'italic 12px "Newsreader", Georgia, serif';
    ctx.fillText('slow flow (small u²)', tx0 + 8, cy + 14);

    if (dCells > 0.25) {
      ctx.fillStyle = '#b93815';
      ctx.font = '600 11px "Public Sans", sans-serif';
      ctx.fillText('Erroneous fast-water rim (large u²!)', mx + 10, my + 16);
    } else if (dCells < -0.25) {
      ctx.fillStyle = '#45413b';
      ctx.font = '600 11px "Public Sans", sans-serif';
      ctx.fillText('Omitted slow-stem rim (small u²)', mx + 10, my + 16);
    }

    // --- Right Half: Quantitative Comparison Bars ---
    const rx = narrow ? 16 : mx + mapW + 28;
    const ry = narrow ? my + mapH + 22 : my + 4;
    const rw = narrow ? w - 32 : w - rx - 18;

    ctx.fillStyle = '#141414';
    ctx.font = '600 11.5px "Public Sans", sans-serif';
    ctx.fillText('CENTRAL PATCH AT 500 GAUGES (6 LAYOUTS: −23% TO −40% AT +2)', rx, ry + 10);

    const midX = rx + rw * 0.52;
    const scale = (rw * 0.44) / 40; // +-40% full scale

    const drawSignedBar = (y, label, valPct, color) => {
      ctx.fillStyle = '#45413b';
      ctx.font = '12px "Public Sans", sans-serif';
      ctx.fillText(label, rx, y - 6);

      ctx.fillStyle = '#e9e2d4';
      ctx.fillRect(midX - 40 * scale, y, 80 * scale, 14);
      ctx.strokeStyle = '#cbc2b2';
      ctx.strokeRect(midX - 40 * scale, y, 80 * scale, 14);

      const bw = clamp(valPct, -40, 40) * scale;
      ctx.fillStyle = color;
      ctx.fillRect(bw >= 0 ? midX : midX + bw, y, Math.abs(bw), 14);

      // Zero line
      ctx.strokeStyle = '#141414';
      ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(midX, y - 3); ctx.lineTo(midX, y + 17); ctx.stroke();

      const sgn = valPct > 0.05 ? '+' : '';
      ctx.fillStyle = '#141414';
      ctx.font = 'italic 13.5px "Newsreader", Georgia, serif';
      ctx.fillText(`${sgn}${valPct.toFixed(1)}%`, rx + rw - 52, y - 5);
    };

    drawSignedBar(ry + 36, 'Naive area scaling (A_true / A_model − 1)', m.areaBiasPct, '#7a746a');
    drawSignedBar(ry + 80, 'Actual inverse PINN bias in λ̂ (u² rim weighting)', m.pinnBiasPct, '#e4572e');

    // Bottom readout: fit to flow stays nearly identical!
    const boxY = ry + 116;
    ctx.fillStyle = '#f7f3eb';
    ctx.strokeStyle = '#cbc2b2';
    ctx.lineWidth = 1;
    ctx.fillRect(rx, boxY, rw, 74);
    ctx.strokeRect(rx, boxY, rw, 74);

    ctx.fillStyle = '#141414';
    ctx.font = '600 11px "Public Sans", sans-serif';
    ctx.fillText('WHY DATA FIT CANNOT DETECT A BAD VEGETATION MAP', rx + 12, boxY + 18);
    ctx.font = 'italic 14.5px "Newsreader", Georgia, serif';
    ctx.fillStyle = '#e4572e';
    ctx.fillText(`Inferred λ̂ = ${m.lamHat.toFixed(3)} m⁻¹`, rx + 12, boxY + 40);
    ctx.fillStyle = '#2643b8';
    ctx.fillText(`Flow fit: depth L₂ = ${m.depthL2.toFixed(1)}%,  velocity L₂ = ${m.velL2.toFixed(1)}%`, rx + 12, boxY + 61);
  }

  syncUI();
  let anim = 0;
  runWhenVisible(cv, (dt) => {
    if (!motion.paused && dt > 0) anim += dt;
    draw(anim);
  });
  window.addEventListener('resize', () => draw(anim));
}
