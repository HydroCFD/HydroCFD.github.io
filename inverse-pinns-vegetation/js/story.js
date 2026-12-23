// Sticky 6-step 3D WebGL scroll story for Inverse PINNs in Vegetated Flows:
// Camera glides across a 2D vegetated river reach as the reader scrolls through:
//   0. Unrated vegetated reach (unknown Q_in, unknown BCs, unknown lambda)
//   1. Why 50 random gauges fail (smooth interior fit -> 44.2% drag error)
//   2. 3D Fisher information density rho(x) rising outside the stems (69-86%)
//   3. Boundary-paired gauges (1.5 cells out & in) dropping onto canopy edges
//   4. Map-aware two-phase training (Phase A warm-up -> Phase B drag convergence)
//   5. Reconstructing the unmeasured wake & truth-free residual diagnostic
// Illustration of the physical and methodological mechanisms of the paper.
import * as THREE from 'three';
import { runWhenVisible, fitGL, isSmall, clamp, lerp, smooth, gauss, makeNoise } from '../../js/3d/loop.js';

const L = 14.0, W = 6.2, D = 0.85;
const P = { x0: -1.4, x1: 1.7, z0: -1.35, z1: 1.35 };

const COL = {
  paper: 0xf2ede3,
  paper3: 0xf7f3eb,
  ink: 0x141414,
  ink3: 0x7a746a,
  red: 0xe4572e,
  cobalt: 0x2643b8,
  olive: 0x66772a,
  ochre: 0xb07d2b
};

// Camera keyframes for the 6 narrative steps
const CAM = [
  { pos: [-5.4, 7.6, 10.2], look: [0.2, -0.35, 0.0] },   // 0: Wide unrated reach
  { pos: [0.0, 9.8, 6.2],   look: [0.1, -0.40, 0.0] },   // 1: Top-down 50 random gauges
  { pos: [-4.6, 5.2, 6.8],  look: [-0.8, -0.15, 0.0] },  // 2: Upstream pool & lateral Fisher info mounds
  { pos: [-2.9, 3.6, 4.5],  look: [-0.3, -0.12, 0.1] },  // 3: Close-up on boundary-paired gauges
  { pos: [2.2, 5.8, 7.8],   look: [0.2, -0.25, 0.0] },   // 4: Map-aware sharp edge + convergence
  { pos: [5.6, 4.2, 5.8],   look: [2.5, -0.30, 0.0] }    // 5: Downstream unmeasured wake & diagnostic
];

const HUD_STATES = [
  { stage: 'Unrated reach',       lam: '0.200 /m', note: 'initial guess 2 λ_true', err: '100%', pct: 95, diag: 'untrained' },
  { stage: '50 random gauges',    lam: '0.056 /m', note: 'coord-only PINN',        err: '44.2%', pct: 22, diag: 'ratio 1.8 (flagged)' },
  { stage: 'Fisher info ρ(x)',    lam: '69–86%',   note: 'outside canopy',         err: 'design', pct: 50, diag: 'upstream + corners' },
  { stage: 'Paired rule (o—•)',   lam: '15 pairs', note: '1.5 cells out & in',     err: 'sampled', pct: 50, diag: 'edge Δh & v captured' },
  { stage: 'Map-aware Phase B',   lam: '0.104 /m', note: 'true λ = 0.100 /m',      err: '3.8%', pct: 52, diag: 'converged (w_eq = 1)' },
  { stage: 'Wake & diagnostic',   lam: '0.104 /m', note: 'wake L₂ = 7.6%',         err: '3.8%', pct: 52, diag: 'ratio 0.24 (trusted)' }
];

function flowVel(x, z) {
  const cx = 0.5 * (P.x0 + P.x1);
  const rx = 0.5 * (P.x1 - P.x0), rz = 0.5 * (P.z1 - P.z0);
  const inX = smooth(P.x0 - 0.3, P.x0 + 0.3, x) * (1 - smooth(P.x1 - 0.3, P.x1 + 0.3, x));
  const inZ = 1 - smooth(rz - 0.2, rz + 0.25, Math.abs(z));
  const mask = inX * inZ;
  const wake = smooth(P.x0 + 0.2, P.x1, x) * (1 - smooth(P.x1 + 1.5, L / 2 + 0.8, x)) * Math.exp(-Math.pow(z / (rz * 1.05), 2));
  const side = Math.exp(-Math.pow((x - cx) / (rx * 1.3), 2)) * smooth(rz * 0.7, rz * 1.4, Math.abs(z));
  let ux = 1.35 * (1 - 0.68 * mask - 0.50 * wake * (1 - mask) + 0.34 * side) * (1 - 0.22 * Math.pow(z / (W / 2), 2));
  const up = Math.exp(-Math.pow((x - (P.x0 - 0.45)) / 1.1, 2));
  const dn = Math.exp(-Math.pow((x - (P.x1 + 0.9)) / 1.5, 2));
  let uz = (0.9 * up - 0.25 * dn) * (z / (rz + 0.5)) * Math.exp(-Math.pow(z / (W * 0.42), 2));
  uz *= (1 - smooth(W / 2 - 0.5, W / 2 - 0.05, Math.abs(z)));
  return { ux: Math.max(0.2, ux), uz, mask, wake };
}

// Fisher information density rho(x, z): peaks in upstream pool & lateral deflection corners
function fisherDensity(x, z) {
  const upPool = 1.0 * Math.exp(-Math.pow((x - (P.x0 - 0.45)) / 0.85, 2) - Math.pow(z / 1.25, 2));
  const cornerT = 0.92 * Math.exp(-Math.pow((x - (P.x0 + 0.45)) / 1.35, 2) - Math.pow((z - (P.z0 - 0.28)) / 0.52, 2));
  const cornerB = 0.92 * Math.exp(-Math.pow((x - (P.x0 + 0.45)) / 1.35, 2) - Math.pow((z - (P.z1 + 0.28)) / 0.52, 2));
  const inside = 0.35 * smooth(P.x0, P.x0 + 0.4, x) * (1 - smooth(P.x1 - 0.4, P.x1, x)) * (1 - smooth(1.0, 1.4, Math.abs(z)));
  return clamp(upPool + cornerT + cornerB + inside, 0, 1.15);
}

export function initStory(canvas, stepsEl) {
  if (!canvas || !stepsEl) return;
  const small = isSmall();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setClearColor(0xf7f3eb, 1);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xf7f3eb, 0.016);
  const camera = new THREE.PerspectiveCamera(small ? 48 : 36, 1, 0.1, 160);

  scene.add(new THREE.HemisphereLight(0xffffff, 0xcdbf9f, 1.55));
  const sun = new THREE.DirectionalLight(0xffffff, 1.15);
  sun.position.set(-7, 14, 8);
  scene.add(sun);

  const inkLine = new THREE.LineBasicMaterial({ color: COL.ink });

  // ---------- channel bed ----------
  const noise = makeNoise(19);
  const g = new THREE.PlaneGeometry(34, 22, small ? 88 : 132, small ? 56 : 84);
  g.rotateX(-Math.PI / 2);
  const gp = g.attributes.position, gCol = new Float32Array(gp.count * 3);
  const cBed = new THREE.Color(0xd5c7a6), cBank = new THREE.Color(0xe6decb), cPlain = new THREE.Color(0xf3eee3), c = new THREE.Color();
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i), z = gp.getZ(i);
    const dx = Math.max(0, Math.abs(x) - L / 2), dz = Math.max(0, Math.abs(z) - W / 2);
    const d = Math.hypot(dx * 0.7, dz);
    const n = noise(x * 0.2, z * 0.2, 1);
    if (d === 0) {
      gp.setY(i, -D + 0.16 * Math.pow(z / (W / 2), 2) + 0.015 * n);
      c.copy(cBed);
    } else {
      gp.setY(i, lerp(-D + 0.16, 0.24, smooth(0, 1.1, d)) + smooth(1.1, 6, d) * (0.25 + 0.4 * n));
      c.copy(cBank).lerp(cPlain, smooth(0.8, 3.2, d));
    }
    gCol.set([c.r, c.g, c.b], 3 * i);
  }
  g.setAttribute('color', new THREE.BufferAttribute(gCol, 3));
  g.computeVertexNormals();
  scene.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 })));
  const wire = new THREE.LineSegments(new THREE.WireframeGeometry(g), new THREE.LineBasicMaterial({ color: COL.ink, transparent: true, opacity: 0.07, depthWrite: false }));
  wire.position.y = 0.006;
  scene.add(wire);

  // Crisp bank edge rules
  for (const s of [-1, 1]) {
    const pts = [new THREE.Vector3(-L / 2, 0.08, s * W / 2), new THREE.Vector3(L / 2, 0.08, s * W / 2)];
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), inkLine));
  }

  // ---------- water surface ----------
  const wGeo = new THREE.PlaneGeometry(L, W, 52, 26);
  wGeo.rotateX(-Math.PI / 2);
  const wp = wGeo.attributes.position;
  for (let i = 0; i < wp.count; i++) {
    const x = wp.getX(i), z = wp.getZ(i);
    const pool = 0.09 * Math.exp(-Math.pow((x - (P.x0 - 0.5)) / 1.3, 2) - Math.pow(z / 1.7, 2));
    wp.setY(i, -0.10 + pool);
  }
  wGeo.computeVertexNormals();
  const water = new THREE.Mesh(wGeo, new THREE.MeshStandardMaterial({ color: 0x6782c8, transparent: true, opacity: 0.30, roughness: 0.35, depthWrite: false }));
  water.renderOrder = 1;
  scene.add(water);

  // ---------- emergent vegetation patch I(x, y) = 1 ----------
  const cx = 0.5 * (P.x0 + P.x1), pw = P.x1 - P.x0, pz = P.z1 - P.z0;
  const patchMat = new THREE.MeshBasicMaterial({ color: COL.olive, transparent: true, opacity: 0.24, depthWrite: false });
  const patchFloor = new THREE.Mesh(new THREE.PlaneGeometry(pw, pz).rotateX(-Math.PI / 2), patchMat);
  patchFloor.position.set(cx, -0.05, 0);
  patchFloor.renderOrder = 2;
  scene.add(patchFloor);

  const edgeRect = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(P.x0, -0.03, P.z0), new THREE.Vector3(P.x1, -0.03, P.z0),
      new THREE.Vector3(P.x1, -0.03, P.z1), new THREE.Vector3(P.x0, -0.03, P.z1),
      new THREE.Vector3(P.x0, -0.03, P.z0)
    ]),
    new THREE.LineBasicMaterial({ color: COL.olive })
  );
  scene.add(edgeRect);

  const NSTEM = small ? 130 : 210;
  const stems = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.015, 0.02, 1, 6),
    new THREE.MeshStandardMaterial({ color: 0x556622, roughness: 0.9 }),
    NSTEM
  );
  {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3();
    let seed = 31;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < NSTEM; i++) {
      const x = lerp(P.x0 + 0.12, P.x1 - 0.12, rnd());
      const z = lerp(P.z0 + 0.12, P.z1 - 0.12, rnd());
      const h = 0.76 + rnd() * 0.22;
      m4.compose(v.set(x, -D + 0.06 + h / 2, z), q, s.set(1, h, 1));
      stems.setMatrixAt(i, m4);
    }
  }
  scene.add(stems);

  // ---------- Layer A: 50 Random Gauges (Step 1) ----------
  const randomGroup = new THREE.Group();
  const sphSmall = new THREE.SphereGeometry(0.075, 12, 10);
  const rndMat = new THREE.MeshStandardMaterial({ color: 0x7a746a, transparent: true, opacity: 0, roughness: 0.5 });
  const rndPinMat = new THREE.LineBasicMaterial({ color: 0x7a746a, transparent: true, opacity: 0 });
  {
    let s = 99;
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 42; i++) {
      const rx = lerp(-L / 2 + 0.6, L / 2 - 0.6, rnd());
      const rz = lerp(-W / 2 + 0.4, W / 2 - 0.4, rnd());
      const m = new THREE.Mesh(sphSmall, rndMat);
      m.position.set(rx, 0.18, rz);
      randomGroup.add(m);
      const pg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(rx, 0.18, rz), new THREE.Vector3(rx, -0.35, rz)]);
      randomGroup.add(new THREE.Line(pg, rndPinMat));
    }
  }
  scene.add(randomGroup);

  // ---------- Layer B: 3D Fisher Information Surface rho(x) (Step 2) ----------
  const infoGeo = new THREE.PlaneGeometry(L - 0.6, W - 0.4, 72, 36);
  infoGeo.rotateX(-Math.PI / 2);
  const ip = infoGeo.attributes.position;
  const iCol = new Float32Array(ip.count * 3);
  const iHeights = new Float32Array(ip.count);
  const cLow = new THREE.Color(0xf2ede3), cMid = new THREE.Color(0xe99a5c), cHigh = new THREE.Color(0xe4572e);
  for (let i = 0; i < ip.count; i++) {
    const x = ip.getX(i), z = ip.getZ(i);
    const rho = fisherDensity(x, z);
    iHeights[i] = rho;
    const cc = cLow.clone().lerp(cMid, smooth(0.05, 0.45, rho)).lerp(cHigh, smooth(0.45, 0.95, rho));
    iCol.set([cc.r, cc.g, cc.b], 3 * i);
  }
  infoGeo.setAttribute('color', new THREE.BufferAttribute(iCol, 3));
  const infoMat = new THREE.MeshStandardMaterial({
    vertexColors: true, transparent: true, opacity: 0, roughness: 0.5, depthWrite: false, side: THREE.DoubleSide
  });
  const infoMesh = new THREE.Mesh(infoGeo, infoMat);
  infoMesh.renderOrder = 3;
  scene.add(infoMesh);

  const infoWireMat = new THREE.MeshBasicMaterial({ color: COL.red, wireframe: true, transparent: true, opacity: 0, depthWrite: false });
  const infoWire = new THREE.Mesh(infoGeo, infoWireMat);
  infoWire.renderOrder = 3;
  scene.add(infoWire);

  // ---------- Layer C: Boundary-Paired Gauges (Steps 3, 4, 5) ----------
  const pairedGroup = new THREE.Group();
  const outMat = new THREE.MeshStandardMaterial({ color: COL.paper3, transparent: true, opacity: 0, roughness: 0.4 });
  const inMat = new THREE.MeshStandardMaterial({ color: COL.red, transparent: true, opacity: 0, roughness: 0.4 });
  const pairLineMat = new THREE.LineBasicMaterial({ color: COL.ink, transparent: true, opacity: 0 });
  const PAIRS = [
    [P.x0, -0.82, -1, 0], [P.x0, 0.0, -1, 0], [P.x0, 0.82, -1, 0],
    [P.x1, -0.65,  1, 0], [P.x1, 0.65, 1, 0],
    [cx - 0.85, P.z0, 0, -1], [cx, P.z0, 0, -1], [cx + 0.85, P.z0, 0, -1],
    [cx - 0.85, P.z1, 0,  1], [cx, P.z1, 0,  1], [cx + 0.85, P.z1, 0,  1]
  ];
  PAIRS.forEach(([bx, bz, nx, nz]) => {
    const d = 0.34;
    const ox = bx + nx * d, oz = bz + nz * d;
    const ix = bx - nx * d, iz = bz - nz * d;
    const bar = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(ox, 0.22, oz), new THREE.Vector3(ix, 0.22, iz)]);
    pairedGroup.add(new THREE.Line(bar, pairLineMat));
    for (const [px0, pz0] of [[ox, oz], [ix, iz]]) {
      const pin = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(px0, 0.22, pz0), new THREE.Vector3(px0, -0.35, pz0)]);
      pairedGroup.add(new THREE.Line(pin, pairLineMat));
    }
    const mo = new THREE.Mesh(sphSmall, outMat); mo.position.set(ox, 0.22, oz); pairedGroup.add(mo);
    const mi = new THREE.Mesh(sphSmall, inMat);  mi.position.set(ix, 0.22, iz); pairedGroup.add(mi);
  });
  pairedGroup.renderOrder = 4;
  scene.add(pairedGroup);

  // ---------- Layer D: Downstream Wake Reconstruction Zone (Step 5) ----------
  const wakeLen = L / 2 - P.x1 - 0.4;
  const wakeBoxGeo = new THREE.BoxGeometry(wakeLen, 0.72, pz + 0.2);
  const wakeFillMat = new THREE.MeshBasicMaterial({ color: COL.cobalt, transparent: true, opacity: 0, depthWrite: false });
  const wakeEdgeMat = new THREE.LineBasicMaterial({ color: COL.cobalt, transparent: true, opacity: 0 });
  const wakeBox = new THREE.Mesh(wakeBoxGeo, wakeFillMat);
  wakeBox.position.set(P.x1 + wakeLen / 2 + 0.1, -0.32, 0);
  wakeBox.add(new THREE.LineSegments(new THREE.EdgesGeometry(wakeBoxGeo), wakeEdgeMat));
  wakeBox.renderOrder = 3;
  scene.add(wakeBox);

  // ---------- Flow particles ----------
  const NP = small ? 850 : 1600;
  const px = new Float32Array(NP), pzA = new Float32Array(NP), pyA = new Float32Array(NP);
  const POS = new Float32Array(NP * 3), PCOL = new Float32Array(NP * 3), PSIZE = new Float32Array(NP);
  for (let i = 0; i < NP; i++) {
    px[i] = lerp(-L / 2, L / 2, Math.random());
    pzA[i] = (Math.random() * 2 - 1) * (W / 2 - 0.25);
    pyA[i] = Math.random();
    PSIZE[i] = 0.7 + Math.random() * 0.55;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(POS, 3).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('aColor', new THREE.BufferAttribute(PCOL, 3).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('aSize', new THREE.BufferAttribute(PSIZE, 1).setUsage(THREE.DynamicDrawUsage));
  const pMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uScale: { value: 250 } },
    vertexShader: `
      attribute vec3 aColor; attribute float aSize;
      varying vec3 vColor;
      uniform float uScale;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = aSize * uScale / -mv.z;
        vColor = aColor;
      }`,
    fragmentShader: `
      varying vec3 vColor;
      void main(){
        float r = length(gl_PointCoord - 0.5);
        if (r > 0.5) discard;
        gl_FragColor = vec4(vColor, 1.0 - smoothstep(0.32, 0.5, r));
      }`
  });
  const pts = new THREE.Points(pGeo, pMat);
  pts.frustumCulled = false;
  pts.renderOrder = 2;
  scene.add(pts);

  function stepFlow(dt) {
    const sq = Math.sqrt(Math.max(0, dt));
    for (let i = 0; i < NP; i++) {
      const v = flowVel(px[i], pzA[i]);
      if (dt > 0) {
        px[i] += v.ux * dt + 0.03 * sq * gauss();
        pzA[i] += v.uz * dt + 0.04 * sq * gauss();
        if (Math.abs(pzA[i]) > W / 2 - 0.2) pzA[i] = Math.sign(pzA[i]) * (W / 2 - 0.22);
        if (px[i] > L / 2) { px[i] = -L / 2 + Math.random() * 0.3; pzA[i] = (Math.random() * 2 - 1) * (W / 2 - 0.25); }
      }
      const bedY = -D + 0.16 * Math.pow(pzA[i] / (W / 2), 2);
      POS[3 * i] = px[i];
      POS[3 * i + 1] = lerp(bedY + 0.07, -0.15, pyA[i]);
      POS[3 * i + 2] = pzA[i];
      const fast = clamp((v.ux - 1.15) / 0.55 + Math.abs(v.uz) * 0.8, 0, 1);
      PCOL[3 * i]     = lerp(0.15, 0.89, fast) * (1 - 0.5 * v.mask);
      PCOL[3 * i + 1] = lerp(0.26, 0.34, fast) * (1 - 0.2 * v.mask) + 0.22 * v.mask;
      PCOL[3 * i + 2] = lerp(0.72, 0.18, fast) * (1 - 0.65 * v.mask);
    }
    pGeo.attributes.position.needsUpdate = true;
    pGeo.attributes.aColor.needsUpdate = true;
  }
  for (let k = 0; k < 45; k++) stepFlow(0.08);

  // ---------- Pinned 3D scene labels ----------
  const labelHost = document.createElement('div');
  labelHost.className = 'scene-labels';
  canvas.parentElement.appendChild(labelHost);

  const labelDefs = [
    { text: 'canopy patch I(x, y) = 1', pos: [cx, 0.45, 0], cls: 'lb-olive', show: s => s < 1.2 || s > 3.6 },
    { text: 'sparse random gauges (ε_λ = 44%)', pos: [-2.2, 0.55, 1.4], cls: 'lb-ink', show: s => s > 0.55 && s < 1.55 },
    { text: 'upstream pool · high Fisher info ρ(x)', pos: [P.x0 - 0.65, 0.95, 0], cls: 'lb-red', show: s => s > 1.55 && s < 2.65 },
    { text: 'lateral deflection · max ρ(x)', pos: [cx - 0.2, 0.78, P.z1 + 0.4], cls: 'lb-red', show: s => s > 1.55 && s < 2.65 },
    { text: 'paired gauges (1.5 cells out & in)', pos: [P.x0, 0.58, 0.82], cls: 'lb-red', show: s => s > 2.55 && s < 4.55 },
    { text: 'unmeasured wake reconstructed by SWEs (7.6%)', pos: [P.x1 + 2.3, 0.42, 0], cls: 'lb-blue', show: s => s > 4.45 }
  ];
  const labelEls = labelDefs.map(d => {
    const el = document.createElement('span');
    el.className = 'scene-label ' + d.cls;
    el.textContent = d.text;
    labelHost.appendChild(el);
    return el;
  });

  // ---------- Scroll progress tracking ----------
  const steps = [...stepsEl.querySelectorAll('.step')];
  const dots = [...document.querySelectorAll('#story-dots li')];
  const hudStage = document.getElementById('hud-stage');
  const hudLam = document.getElementById('hud-lam');
  const hudNote = document.getElementById('hud-note');
  const hudErr = document.getElementById('hud-err');
  const hudDiag = document.getElementById('hud-diag');
  const hudMark = document.getElementById('hud-mark');

  let scrollP = 0;
  function readScroll() {
    const mid = window.innerHeight * (small ? 0.72 : 0.5);
    const centers = steps.map(s => { const r = s.getBoundingClientRect(); return r.top + r.height / 2; });
    const n = centers.length;
    let p = 0;
    if (mid <= centers[0]) p = 0;
    else if (mid >= centers[n - 1]) p = n - 1;
    else {
      for (let i = 0; i < n - 1; i++) {
        if (mid >= centers[i] && mid < centers[i + 1]) {
          p = i + (mid - centers[i]) / Math.max(1, centers[i + 1] - centers[i]);
          break;
        }
      }
    }
    scrollP = clamp(p, 0, n - 1);
    const active = Math.round(scrollP);
    steps.forEach((s, i) => s.classList.toggle('on', i === active));
    dots.forEach((d, i) => d.classList.toggle('on', i === active));

    const hs = HUD_STATES[active] || HUD_STATES[0];
    if (hudStage) hudStage.textContent = hs.stage;
    if (hudLam) hudLam.textContent = hs.lam;
    if (hudNote) hudNote.textContent = hs.note;
    if (hudErr) hudErr.textContent = hs.err;
    if (hudDiag) hudDiag.textContent = hs.diag;
    if (hudMark) hudMark.style.left = hs.pct + '%';
  }
  let ticking = false;
  window.addEventListener('scroll', () => {
    if (!ticking) { ticking = true; requestAnimationFrame(() => { ticking = false; readScroll(); }); }
  }, { passive: true });
  window.addEventListener('resize', readScroll);
  readScroll();

  let Ps = scrollP;
  const bump = (x, c, w = 0.85) => clamp(1 - Math.abs(x - c) / w, 0, 1);
  const proj = new THREE.Vector3();

  function frame(dt, t) {
    if (fitGL(renderer, camera, canvas)) {
      pMat.uniforms.uScale.value = renderer.domElement.height * 0.078;
    }
    if (dt > 0) stepFlow(dt);

    Ps += (scrollP - Ps) * 0.10;

    // Interpolate camera position & target smoothly across keyframes
    const i0 = Math.min(CAM.length - 2, Math.max(0, Math.floor(Ps)));
    const f = smooth(0, 1, Ps - i0);
    const c0 = CAM[i0], c1 = CAM[i0 + 1];
    camera.position.set(
      lerp(c0.pos[0], c1.pos[0], f) + Math.sin(t * 0.35) * 0.18,
      lerp(c0.pos[1], c1.pos[1], f),
      lerp(c0.pos[2], c1.pos[2], f) + Math.cos(t * 0.3) * 0.15
    );
    camera.lookAt(
      lerp(c0.look[0], c1.look[0], f),
      lerp(c0.look[1], c1.look[1], f),
      lerp(c0.look[2], c1.look[2], f)
    );

    // Layer A: Random gauges visible around step 1
    const wRnd = bump(Ps, 1.0, 0.9);
    randomGroup.visible = wRnd > 0.02;
    rndMat.opacity = wRnd * 0.92;
    rndPinMat.opacity = wRnd * 0.55;

    // Layer B: 3D Fisher info surface rises dramatically at step 2
    const wInfo = bump(Ps, 2.0, 0.95);
    infoMesh.visible = infoWire.visible = wInfo > 0.02;
    if (infoMesh.visible) {
      for (let i = 0; i < ip.count; i++) {
        ip.setY(i, -0.06 + iHeights[i] * 1.15 * wInfo);
      }
      ip.needsUpdate = true;
      infoGeo.computeVertexNormals();
      infoMat.opacity = wInfo * 0.62;
      infoWireMat.opacity = wInfo * 0.22;
    }

    // Layer C: Boundary-paired gauges drop in from step 3 onward
    const wPair = smooth(2.35, 3.0, Ps);
    pairedGroup.visible = wPair > 0.02;
    pairedGroup.position.y = (1 - wPair) * 1.1;
    outMat.opacity = inMat.opacity = wPair * 0.96;
    pairLineMat.opacity = wPair * 0.85;

    // Layer D: Downstream wake highlight box at step 5
    const wWake = smooth(4.3, 4.9, Ps);
    wakeBox.visible = wWake > 0.02;
    wakeFillMat.opacity = wWake * 0.12;
    wakeEdgeMat.opacity = wWake * 0.78;

    renderer.render(scene, camera);

    // Update pinned 2D HTML labels
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    labelDefs.forEach((d, idx) => {
      const el = labelEls[idx];
      if (!d.show(Ps)) { el.style.opacity = '0'; return; }
      proj.set(d.pos[0], d.pos[1], d.pos[2]).project(camera);
      if (proj.z > 1) { el.style.opacity = '0'; return; }
      const x = (proj.x * 0.5 + 0.5) * cw;
      const y = (-proj.y * 0.5 + 0.5) * ch;
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -50%)`;
      el.style.opacity = '1';
    });
  }

  runWhenVisible(canvas, frame);
}
