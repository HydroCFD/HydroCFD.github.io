// Interactive 3D WebGL Seven-Canopy Benchmark & Fisher Information Lab:
// Allows switching among all seven 2D benchmark configurations of the study
// (Uniform, Bank strip, Central patch, Circular patch, Two bank strips,
// Three patches, Staggered groynes), toggling the 3D Fisher information
// density surface rho(x), toggling boundary-paired vs random gauges, and
// orbiting the 3D channel with pointer drag. Updates exact benchmark telemetry.
import * as THREE from 'three';
import { runWhenVisible, fitGL, isSmall, clamp, lerp, smooth, gauss, makeNoise } from '../../js/3d/loop.js';

const L = 14.0, W = 4.6, D = 0.78; // Scaled 2000m x 400m aspect (stretched slightly in width for 3D clarity)

// Exact manuscript metrics from Table 1 (tab:datasets) and Table G (tab:gerrors)
export const LAYOUTS = {
  uniform: {
    name: 'Uniform canopy (2000 × 400 m)',
    c: '1.00', phi: '0.960', vmax: '0.03 m/s',
    errRnd: '0.62% (5 pts)', errPair: '0.42% (50 pts)',
    note: 'Uniform emergent stems across the entire reach. Only 5 noise-free stations anywhere in the channel identify λ = C_D a to 0.62%.',
    pieces: [{ type: 'rect', x0: -6.7, x1: 6.7, z0: -2.15, z1: 2.15, edges: [] }]
  },
  strip: {
    name: 'Bank strip (1000 × 100 m)',
    c: '0.12', phi: '0.856', vmax: '0.47 m/s',
    errRnd: '44.5% ± 12.5%', errPair: '4.0% ± 3.9%',
    note: 'Lateral canopy strip along one bank deflects discharge toward the open side. 50 paired stations cut drag error eleven-fold vs. random points.',
    pieces: [{ type: 'rect', x0: -3.5, x1: 3.5, z0: -2.22, z1: -1.08, edges: ['L', 'R', 'B'] }]
  },
  patch: {
    name: 'Central patch (400 × 200 m)',
    c: '0.10', phi: '0.914', vmax: '0.51 m/s',
    errRnd: '44.2% ± 25.9%', errPair: '3.8% ± 2.2%',
    note: 'Finite rectangular island in mid-channel creates an upstream backwater pool and twin lateral acceleration jets carrying 75% of Fisher information outside the canopy.',
    pieces: [{ type: 'rect', x0: -1.4, x1: 1.4, z0: -1.12, z1: 1.12, edges: ['L', 'R', 'T', 'B'] }]
  },
  circle: {
    name: 'Circular patch (r = 150 m)',
    c: '0.09', phi: '0.919', vmax: '0.45 m/s',
    errRnd: '34.4% ± 19.7%', errPair: '3.0% ± 1.9%',
    note: 'Smooth circular canopy perimeter. 50 paired stations around the circumference reach 3.0% error (and 5.0% even at 25 paired stations).',
    pieces: [{ type: 'circle', cx: 0.0, cz: 0.0, r: 1.35 }]
  },
  twostrips: {
    name: 'Two bank strips (2 × 1000 × 100 m)',
    c: '0.24', phi: '0.878', vmax: '0.39 m/s',
    errRnd: '47.6% ± 14.3%', errPair: '11.0% (50) / 5.3% (designed)',
    note: 'Symmetric riparian corridors funneling flow into a fast central core (69% of Fisher information outside the two strips; 4.1% error at 250 paired points).',
    pieces: [
      { type: 'rect', x0: -3.5, x1: 3.5, z0: -2.22, z1: -1.12, edges: ['L', 'R', 'B'] },
      { type: 'rect', x0: -3.5, x1: 3.5, z0:  1.12, z1:  2.22, edges: ['L', 'R', 'T'] }
    ]
  },
  threepatches: {
    name: 'Three patches in series (3 × 200 × 200 m)',
    c: '0.15', phi: '0.911', vmax: '0.51 m/s',
    errRnd: '54.4% ± 16.9%', errPair: '11.7% (50 PINN-map) / 4.6% (100 paired)',
    note: 'Downstream patches sit in the wake of upstream canopies; solver-free PINN sensitivity design places half its stations inside the pieces.',
    pieces: [
      { type: 'rect', x0: -3.6, x1: -2.2, z0: -1.08, z1: 1.08, edges: ['L', 'R', 'T', 'B'] },
      { type: 'rect', x0: -0.7, x1:  0.7, z0: -1.08, z1: 1.08, edges: ['L', 'R', 'T', 'B'] },
      { type: 'rect', x0:  2.2, x1:  3.6, z0: -1.08, z1: 1.08, edges: ['L', 'R', 'T', 'B'] }
    ]
  },
  groynes: {
    name: 'Staggered groynes (4 alternating bank patches)',
    c: '0.10', phi: '0.893', vmax: '0.79 m/s',
    errRnd: '69.7% ± 9.0%', errPair: '15.3% (100) / 6.5% (250 paired)',
    note: 'Alternating bank-attached vegetation groynes force strong meandering slalom flow (|v|_max = 0.79 m/s; 86% of Fisher information outside the canopy).',
    pieces: [
      { type: 'rect', x0: -4.2, x1: -3.4, z0: -2.22, z1: -0.1, edges: ['L', 'R', 'B'] },
      { type: 'rect', x0: -1.6, x1: -0.8, z0:  0.1,  z1:  2.22, edges: ['L', 'R', 'T'] },
      { type: 'rect', x0:  1.0, x1:  1.8, z0: -2.22, z1: -0.1, edges: ['L', 'R', 'B'] },
      { type: 'rect', x0:  3.6, x1:  4.4, z0:  0.1,  z1:  2.22, edges: ['L', 'R', 'T'] }
    ]
  }
};

function pieceMask(pc, x, z) {
  if (pc.type === 'circle') {
    const d = Math.hypot(x - pc.cx, z - pc.cz);
    return 1 - smooth(pc.r - 0.18, pc.r + 0.18, d);
  }
  const ix = smooth(pc.x0 - 0.18, pc.x0 + 0.18, x) * (1 - smooth(pc.x1 - 0.18, pc.x1 + 0.18, x));
  const iz = smooth(pc.z0 - 0.18, pc.z0 + 0.18, z) * (1 - smooth(pc.z1 - 0.18, pc.z1 + 0.18, z));
  return ix * iz;
}

function layoutMask(key, x, z) {
  let m = 0;
  for (const pc of LAYOUTS[key].pieces) m = Math.max(m, pieceMask(pc, x, z));
  return m;
}

function layoutFisher(key, x, z) {
  if (key === 'uniform') {
    return 0.48 * (1 - 0.15 * Math.pow(z / (W / 2), 2));
  }
  let rho = 0;
  for (const pc of LAYOUTS[key].pieces) {
    if (pc.type === 'circle') {
      const d = Math.hypot(x - pc.cx, z - pc.cz);
      const up = Math.exp(-Math.pow((x - (pc.cx - pc.r - 0.35)) / 0.75, 2) - Math.pow((z - pc.cz) / (pc.r * 0.9), 2));
      const rim = Math.exp(-Math.pow((d - (pc.r + 0.2)) / 0.42, 2)) * smooth(pc.cx - pc.r, pc.cx + 0.4, x);
      rho += 0.95 * up + 0.85 * rim;
    } else {
      const cx = 0.5 * (pc.x0 + pc.x1), cz = 0.5 * (pc.z0 + pc.z1);
      const hw = 0.5 * (pc.x1 - pc.x0), hz = 0.5 * (pc.z1 - pc.z0);
      const up = Math.exp(-Math.pow((x - (pc.x0 - 0.4)) / 0.7, 2) - Math.pow((z - cz) / (hz * 1.05), 2));
      let lat = 0;
      if (pc.edges.includes('T')) lat += Math.exp(-Math.pow((x - cx) / (hw * 1.15), 2) - Math.pow((z - (pc.z1 + 0.24)) / 0.42, 2));
      if (pc.edges.includes('B')) lat += Math.exp(-Math.pow((x - cx) / (hw * 1.15), 2) - Math.pow((z - (pc.z0 - 0.24)) / 0.42, 2));
      const ins = 0.28 * pieceMask(pc, x, z);
      rho += 0.95 * up + 0.88 * lat + ins;
    }
  }
  return clamp(rho, 0, 1.15);
}

function layoutVel(key, x, z) {
  const m = layoutMask(key, x, z);
  if (key === 'uniform') {
    return { ux: 0.75 * (1 - 0.18 * Math.pow(z / (W / 2), 2)), uz: 0, m };
  }
  let ux = 1.32 * (1 - 0.66 * m);
  let uz = 0;
  for (const pc of LAYOUTS[key].pieces) {
    const cx = pc.type === 'circle' ? pc.cx : 0.5 * (pc.x0 + pc.x1);
    const cz = pc.type === 'circle' ? pc.cz : 0.5 * (pc.z0 + pc.z1);
    const xFront = pc.type === 'circle' ? pc.cx - pc.r : pc.x0;
    const xBack = pc.type === 'circle' ? pc.cx + pc.r : pc.x1;
    const hz = pc.type === 'circle' ? pc.r : 0.5 * (pc.z1 - pc.z0);

    // Wake behind piece
    const wake = smooth(xFront + 0.2, xBack, x) * (1 - smooth(xBack + 0.8, xBack + 4.2, x)) * Math.exp(-Math.pow((z - cz) / (hz * 1.05), 2));
    ux -= 0.42 * wake * (1 - m);

    // Deflection away from piece upstream
    const up = Math.exp(-Math.pow((x - (xFront - 0.35)) / 0.95, 2));
    let dir = z - cz;
    if (pc.edges && !pc.edges.includes('B')) dir = Math.abs(hz) + (z - cz); // attached to -W/2 bank -> push +z
    if (pc.edges && !pc.edges.includes('T')) dir = -(Math.abs(hz) - (z - cz)); // attached to +W/2 bank -> push -z
    uz += 0.75 * up * clamp(dir / (hz + 0.4), -1.3, 1.3) * Math.exp(-Math.pow((z - cz) / (hz * 2.1), 2));

    // Bypass speedup
    const bypass = Math.exp(-Math.pow((x - cx) / 1.6, 2)) * (1 - Math.exp(-Math.pow((z - cz) / (hz * 1.15), 2)));
    ux += 0.26 * bypass;
  }
  uz *= (1 - smooth(W / 2 - 0.45, W / 2 - 0.05, Math.abs(z)));
  return { ux: clamp(ux, 0.22, 1.95), uz: clamp(uz, -1.1, 1.1), m };
}

export function initLayouts3D(rootEl) {
  if (!rootEl) return;
  const canvas = rootEl.querySelector('#layouts-gl');
  if (!canvas) return;

  const small = isSmall();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setClearColor(0xf7f3eb, 1);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xf7f3eb, 0.015);
  const camera = new THREE.PerspectiveCamera(small ? 46 : 34, 1, 0.1, 160);

  scene.add(new THREE.HemisphereLight(0xffffff, 0xcdbf9f, 1.55));
  const sun = new THREE.DirectionalLight(0xffffff, 1.15);
  sun.position.set(-6, 15, 8);
  scene.add(sun);

  const inkMat = new THREE.LineBasicMaterial({ color: 0x141414 });

  // ---------- Parabolic bed & plain ----------
  const noise = makeNoise(23);
  const g = new THREE.PlaneGeometry(30, 18, small ? 84 : 124, small ? 48 : 72);
  g.rotateX(-Math.PI / 2);
  const gp = g.attributes.position, gCol = new Float32Array(gp.count * 3);
  const cBed = new THREE.Color(0xd5c7a6), cBank = new THREE.Color(0xe6decb), cPlain = new THREE.Color(0xf3eee3), c = new THREE.Color();
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i), z = gp.getZ(i);
    const dx = Math.max(0, Math.abs(x) - L / 2), dz = Math.max(0, Math.abs(z) - W / 2);
    const d = Math.hypot(dx * 0.7, dz);
    const n = noise(x * 0.2, z * 0.2, 2);
    if (d === 0) {
      gp.setY(i, -D + 0.16 * Math.pow(z / (W / 2), 2) + 0.012 * n);
      c.copy(cBed);
    } else {
      gp.setY(i, lerp(-D + 0.16, 0.22, smooth(0, 0.9, d)) + smooth(1.0, 5.5, d) * (0.2 + 0.35 * n));
      c.copy(cBank).lerp(cPlain, smooth(0.7, 2.8, d));
    }
    gCol.set([c.r, c.g, c.b], 3 * i);
  }
  g.setAttribute('color', new THREE.BufferAttribute(gCol, 3));
  g.computeVertexNormals();
  scene.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 })));

  for (const s of [-1, 1]) {
    const bPts = [new THREE.Vector3(-L / 2, 0.06, s * W / 2), new THREE.Vector3(L / 2, 0.06, s * W / 2)];
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(bPts), inkMat));
  }

  // Water plane
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(L, W).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x6782c8, transparent: true, opacity: 0.26, depthWrite: false })
  );
  water.position.y = -0.09;
  water.renderOrder = 1;
  scene.add(water);

  // ---------- Dynamic groups rebuilt on layout change ----------
  const canopyGroup = new THREE.Group();
  const gaugeGroup = new THREE.Group();
  scene.add(canopyGroup, gaugeGroup);

  // 3D Fisher Information surface mesh
  const infoGeo = new THREE.PlaneGeometry(L - 0.2, W - 0.15, 76, 34);
  infoGeo.rotateX(-Math.PI / 2);
  const ip = infoGeo.attributes.position;
  const iCol = new Float32Array(ip.count * 3);
  infoGeo.setAttribute('color', new THREE.BufferAttribute(iCol, 3));
  const infoMesh = new THREE.Mesh(
    infoGeo,
    new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.68, roughness: 0.45, depthWrite: false, side: THREE.DoubleSide })
  );
  infoMesh.renderOrder = 3;
  const infoWire = new THREE.LineSegments(
    new THREE.WireframeGeometry(infoGeo),
    new THREE.LineBasicMaterial({ color: 0xe4572e, transparent: true, opacity: 0.22, depthWrite: false })
  );
  infoWire.renderOrder = 3;
  scene.add(infoMesh, infoWire);

  let activeKey = 'patch';
  let showFisher = false;
  let gaugeMode = 'paired'; // 'paired' | 'random' | 'none'

  const stemGeo = new THREE.CylinderGeometry(0.015, 0.02, 1, 5);
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x556622, roughness: 0.9 });
  const floorMat = new THREE.MeshBasicMaterial({ color: 0x66772a, transparent: true, opacity: 0.24, depthWrite: false });
  const oliveEdge = new THREE.LineBasicMaterial({ color: 0x4f5d20 });
  const sphGeo = new THREE.SphereGeometry(0.072, 12, 10);
  const outMat = new THREE.MeshStandardMaterial({ color: 0xf7f3eb, roughness: 0.4 });
  const inMat = new THREE.MeshStandardMaterial({ color: 0xe4572e, roughness: 0.4 });
  const rndMat = new THREE.MeshStandardMaterial({ color: 0x2643b8, roughness: 0.4 });

  function clearGroup(grp) {
    while (grp.children.length) grp.remove(grp.children[0]);
  }

  function rebuildCanopyAndFisher() {
    clearGroup(canopyGroup);
    const cfg = LAYOUTS[activeKey];
    let seed = 53;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

    // Draw canopy footprints and stems
    let totalStems = activeKey === 'uniform' ? (small ? 220 : 380) : (small ? 160 : 280);
    const perPiece = Math.floor(totalStems / cfg.pieces.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3();

    cfg.pieces.forEach(pc => {
      if (pc.type === 'circle') {
        const cGeo = new THREE.CircleGeometry(pc.r, 42).rotateX(-Math.PI / 2);
        const cm = new THREE.Mesh(cGeo, floorMat);
        cm.position.set(pc.cx, -0.05, pc.cz);
        canopyGroup.add(cm);
        const pts = [];
        for (let k = 0; k <= 48; k++) {
          const a = (k / 48) * Math.PI * 2;
          pts.push(new THREE.Vector3(pc.cx + Math.cos(a) * pc.r, -0.03, pc.cz + Math.sin(a) * pc.r));
        }
        canopyGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), oliveEdge));

        const inst = new THREE.InstancedMesh(stemGeo, stemMat, perPiece);
        let placed = 0;
        while (placed < perPiece) {
          const rx = (rnd() * 2 - 1) * (pc.r - 0.1), rz = (rnd() * 2 - 1) * (pc.r - 0.1);
          if (Math.hypot(rx, rz) > pc.r - 0.1) continue;
          const h = 0.72 + rnd() * 0.2;
          m4.compose(v.set(pc.cx + rx, -D + 0.08 + h / 2, pc.cz + rz), q, s.set(1, h, 1));
          inst.setMatrixAt(placed++, m4);
        }
        canopyGroup.add(inst);
      } else {
        const pw = pc.x1 - pc.x0, pz = pc.z1 - pc.z0;
        const cx = 0.5 * (pc.x0 + pc.x1), cz = 0.5 * (pc.z0 + pc.z1);
        const pm = new THREE.Mesh(new THREE.PlaneGeometry(pw, pz).rotateX(-Math.PI / 2), floorMat);
        pm.position.set(cx, -0.05, cz);
        canopyGroup.add(pm);
        const rPts = [
          new THREE.Vector3(pc.x0, -0.03, pc.z0), new THREE.Vector3(pc.x1, -0.03, pc.z0),
          new THREE.Vector3(pc.x1, -0.03, pc.z1), new THREE.Vector3(pc.x0, -0.03, pc.z1),
          new THREE.Vector3(pc.x0, -0.03, pc.z0)
        ];
        canopyGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(rPts), oliveEdge));

        const inst = new THREE.InstancedMesh(stemGeo, stemMat, perPiece);
        for (let i = 0; i < perPiece; i++) {
          const sx = lerp(pc.x0 + 0.1, pc.x1 - 0.1, rnd());
          const sz = lerp(pc.z0 + 0.1, pc.z1 - 0.1, rnd());
          const h = 0.72 + rnd() * 0.2;
          m4.compose(v.set(sx, -D + 0.08 + h / 2, sz), q, s.set(1, h, 1));
          inst.setMatrixAt(i, m4);
        }
        canopyGroup.add(inst);
      }
    });

    // Update 3D Fisher surface geometry
    const cLow = new THREE.Color(0xf2ede3), cMid = new THREE.Color(0xe99a5c), cHigh = new THREE.Color(0xe4572e);
    for (let i = 0; i < ip.count; i++) {
      const x = ip.getX(i), z = ip.getZ(i);
      const rho = layoutFisher(activeKey, x, z);
      ip.setY(i, -0.05 + rho * 1.15);
      const cc = cLow.clone().lerp(cMid, smooth(0.05, 0.45, rho)).lerp(cHigh, smooth(0.45, 0.95, rho));
      iCol.set([cc.r, cc.g, cc.b], 3 * i);
    }
    ip.needsUpdate = true;
    infoGeo.attributes.color.needsUpdate = true;
    infoGeo.computeVertexNormals();
    infoMesh.visible = infoWire.visible = showFisher;

    rebuildGauges();
    updateHUD();
  }

  function addPair(ox, oz, ix, iz) {
    const gY = 0.22;
    gaugeGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(ox, gY, oz), new THREE.Vector3(ix, gY, iz)]), inkMat));
    for (const [px0, pz0] of [[ox, oz], [ix, iz]]) {
      gaugeGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(px0, gY, pz0), new THREE.Vector3(px0, -0.35, pz0)]), inkMat));
    }
    const mo = new THREE.Mesh(sphGeo, outMat); mo.position.set(ox, gY, oz);
    mo.add(new THREE.LineSegments(new THREE.EdgesGeometry(sphGeo, 35), inkMat));
    gaugeGroup.add(mo);
    const mi = new THREE.Mesh(sphGeo, inMat); mi.position.set(ix, gY, iz);
    gaugeGroup.add(mi);
  }

  function rebuildGauges() {
    clearGroup(gaugeGroup);
    if (gaugeMode === 'none') return;
    let seed = 131;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

    if (gaugeMode === 'random' || activeKey === 'uniform') {
      const count = activeKey === 'uniform' ? 8 : 36;
      for (let i = 0; i < count; i++) {
        const rx = lerp(-L / 2 + 0.5, L / 2 - 0.5, rnd());
        const rz = lerp(-W / 2 + 0.3, W / 2 - 0.3, rnd());
        const m = new THREE.Mesh(sphGeo, activeKey === 'uniform' ? inMat : rndMat);
        m.position.set(rx, 0.2, rz);
        gaugeGroup.add(m);
        gaugeGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(rx, 0.2, rz), new THREE.Vector3(rx, -0.35, rz)]), inkMat));
      }
      return;
    }

    // Paired rule on partial layouts
    const d = 0.28;
    LAYOUTS[activeKey].pieces.forEach(pc => {
      if (pc.type === 'circle') {
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2;
          addPair(pc.cx + Math.cos(a) * (pc.r + d), pc.cz + Math.sin(a) * (pc.r + d),
                  pc.cx + Math.cos(a) * (pc.r - d), pc.cz + Math.sin(a) * (pc.r - d));
        }
      } else {
        if (pc.edges.includes('L')) {
          for (const f of [0.25, 0.5, 0.75]) {
            const z = lerp(pc.z0, pc.z1, f);
            addPair(pc.x0 - d, z, pc.x0 + d, z);
          }
        }
        if (pc.edges.includes('R')) {
          for (const f of [0.3, 0.7]) {
            const z = lerp(pc.z0, pc.z1, f);
            addPair(pc.x1 + d, z, pc.x1 - d, z);
          }
        }
        if (pc.edges.includes('B')) {
          for (const f of [0.25, 0.5, 0.75]) {
            const x = lerp(pc.x0, pc.x1, f);
            addPair(x, pc.z0 - d, x, pc.z0 + d);
          }
        }
        if (pc.edges.includes('T')) {
          for (const f of [0.25, 0.5, 0.75]) {
            const x = lerp(pc.x0, pc.x1, f);
            addPair(x, pc.z1 + d, x, pc.z1 - d);
          }
        }
      }
    });
  }

  function updateHUD() {
    const cfg = LAYOUTS[activeKey];
    const set = (id, v) => { const el = rootEl.querySelector(id); if (el) el.textContent = v; };
    set('#m-c', cfg.c);
    set('#m-phi', cfg.phi);
    set('#m-vmax', cfg.vmax);
    set('#m-rnd', cfg.errRnd);
    set('#m-pair', cfg.errPair);
    set('#layout-note', cfg.note);
  }

  // ---------- Flow particles ----------
  const NP = small ? 900 : 1700;
  const px = new Float32Array(NP), pzA = new Float32Array(NP), pyA = new Float32Array(NP);
  const POS = new Float32Array(NP * 3), PCOL = new Float32Array(NP * 3), PSIZE = new Float32Array(NP);
  for (let i = 0; i < NP; i++) {
    px[i] = lerp(-L / 2, L / 2, Math.random());
    pzA[i] = (Math.random() * 2 - 1) * (W / 2 - 0.2);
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
      varying vec3 vColor; uniform float uScale;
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

  function stepParticles(dt) {
    const sq = Math.sqrt(Math.max(0, dt));
    for (let i = 0; i < NP; i++) {
      const v = layoutVel(activeKey, px[i], pzA[i]);
      if (dt > 0) {
        px[i] += v.ux * dt + 0.03 * sq * gauss();
        pzA[i] += v.uz * dt + 0.035 * sq * gauss();
        if (Math.abs(pzA[i]) > W / 2 - 0.16) pzA[i] = Math.sign(pzA[i]) * (W / 2 - 0.18);
        if (px[i] > L / 2) { px[i] = -L / 2 + Math.random() * 0.25; pzA[i] = (Math.random() * 2 - 1) * (W / 2 - 0.2); }
      }
      const bedY = -D + 0.16 * Math.pow(pzA[i] / (W / 2), 2);
      POS[3 * i] = px[i];
      POS[3 * i + 1] = lerp(bedY + 0.07, -0.14, pyA[i]);
      POS[3 * i + 2] = pzA[i];
      const fast = clamp((v.ux - 1.15) / 0.55 + Math.abs(v.uz) * 0.75, 0, 1);
      PCOL[3 * i]     = lerp(0.15, 0.89, fast) * (1 - 0.45 * v.m);
      PCOL[3 * i + 1] = lerp(0.26, 0.34, fast) * (1 - 0.2 * v.m) + 0.22 * v.m;
      PCOL[3 * i + 2] = lerp(0.72, 0.18, fast) * (1 - 0.65 * v.m);
    }
    pGeo.attributes.position.needsUpdate = true;
    pGeo.attributes.aColor.needsUpdate = true;
  }

  // ---------- UI Controls & Mouse Orbit ----------
  rootEl.querySelectorAll('[data-layout]').forEach(btn => {
    btn.addEventListener('click', () => {
      rootEl.querySelectorAll('[data-layout]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      activeKey = btn.dataset.layout;
      rebuildCanopyAndFisher();
    });
  });

  rootEl.querySelectorAll('[data-fisher]').forEach(btn => {
    btn.addEventListener('click', () => {
      showFisher = !showFisher;
      btn.setAttribute('aria-pressed', String(showFisher));
      infoMesh.visible = infoWire.visible = showFisher;
    });
  });

  rootEl.querySelectorAll('[data-gshow]').forEach(btn => {
    btn.addEventListener('click', () => {
      rootEl.querySelectorAll('[data-gshow]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      gaugeMode = btn.dataset.gshow;
      rebuildGauges();
    });
  });

  let drag = false, lastX = 0, lastY = 0;
  let azUser = 0.28, elUser = 0.78;
  canvas.style.cursor = 'grab';
  canvas.addEventListener('pointerdown', e => {
    drag = true; lastX = e.clientX; lastY = e.clientY;
    canvas.style.cursor = 'grabbing';
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    azUser = clamp(azUser - (e.clientX - lastX) * 0.006, -1.1, 1.1);
    elUser = clamp(elUser + (e.clientY - lastY) * 0.005, 0.28, 1.35);
    lastX = e.clientX; lastY = e.clientY;
  });
  const endDrag = () => { drag = false; canvas.style.cursor = 'grab'; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  rebuildCanopyAndFisher();
  for (let k = 0; k < 40; k++) stepParticles(0.08);

  function frame(dt, t) {
    if (fitGL(renderer, camera, canvas)) {
      pMat.uniforms.uScale.value = renderer.domElement.height * 0.08;
    }
    if (dt > 0) stepParticles(dt);

    const az = azUser + (drag ? 0 : Math.sin(t * 0.12) * 0.05);
    const el = elUser;
    const R = small ? 22 : 17.2;
    camera.position.set(Math.sin(az) * R * Math.cos(el), R * Math.sin(el), Math.cos(az) * R * Math.cos(el));
    camera.lookAt(0, -0.25, 0);
    renderer.render(scene, camera);
  }
  runWhenVisible(canvas, frame);
}
