// Dam-break shock scene for RoePINN & PINNs hub:
// A variable-width (converging-diverging) trapezoidal channel in which a gate
// release sends a sharp hydraulic shock front downstream and a rarefaction wave
// upstream. Vermilion control-volume stencil markers track the moving shock
// front without artificial smoothing. Illustration only.
import * as THREE from 'three';
import { runWhenVisible, fitGL, isSmall, smooth, lerp, clamp, makeNoise } from './loop.js';

const L = 14.4;          // channel length (scene units)
const X_GATE = -2.2;     // gate position
const D_BED = 0.95;      // channel carve depth
const H_L = 0.78;        // upstream initial depth
const H_R = 0.24;        // downstream initial depth
const H_M = 0.47;        // intermediate shock plateau depth
const CYCLE = 9.5;       // seconds per dam-break loop

const RED = [0.894, 0.341, 0.180];
const COBALT = [0.149, 0.263, 0.722];
const INK = [0.08, 0.08, 0.08];

// Half-width profile B(x)/2: converging throat near the gate, expanding downstream
function halfWidth(x) {
  const throat = Math.exp(-Math.pow((x - (X_GATE + 0.7)) / 2.2, 2));
  const swell = Math.exp(-Math.pow((x - 3.2) / 2.4, 2));
  return 1.75 - 0.68 * throat + 0.32 * swell;
}

// Analytical-style dam-break profile (h, u) at elapsed time tau >= 0
function damBreakState(x, tau) {
  if (tau <= 0.02) {
    return { h: x < X_GATE ? H_L : H_R, u: 0, shockX: X_GATE };
  }
  const cL = 1.95;
  const sShock = 1.85;
  const cM = 1.45;
  const xHead = X_GATE - cL * tau;
  const xTail = X_GATE + (1.05 - cM) * tau;
  const xShock = X_GATE + sShock * tau;

  // Contraction modulation for visual fidelity in variable-width throat
  const hw = halfWidth(x);
  const wFactor = clamp(1.55 / hw, 0.88, 1.22);

  let h, u;
  if (x <= xHead) {
    h = H_L;
    u = 0;
  } else if (x < xTail) {
    const xi = (x - xHead) / Math.max(0.001, xTail - xHead);
    h = lerp(H_L, H_M, smooth(0, 1, xi));
    u = lerp(0, 1.25, xi) * wFactor;
  } else if (x < xShock) {
    // Crisp post-shock state with slight geometry-driven redistribution
    h = H_M * (0.94 + 0.08 * (hw / 1.75));
    u = 1.25 * wFactor;
  } else {
    // Sharp Rankine-Hugoniot transition over a tiny stencil width
    const blend = smooth(xShock - 0.09, xShock + 0.09, x);
    h = lerp(H_M * (0.94 + 0.08 * (hw / 1.75)), H_R, blend);
    u = lerp(1.25 * wFactor, 0, blend);
  }
  return { h, u, shockX: xShock };
}

export function initDamBreak(canvas, opts = {}) {
  const small = isSmall();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const FOG = 0.019;
  scene.fog = new THREE.FogExp2(0xf2ede3, FOG);

  const camera = new THREE.PerspectiveCamera(small ? 46 : 33, 1, 0.1, 200);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xcdbf9f, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.15);
  sun.position.set(-7, 15, 8);
  scene.add(sun);

  // ---------- carved trapezoidal variable-width terrain ----------
  const noise = makeNoise(11);
  const g = new THREE.PlaneGeometry(58, 40, small ? 120 : 180, small ? 80 : 120);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  const cBed = new THREE.Color(0xd2c4a2);
  const cBank = new THREE.Color(0xe3d9c4);
  const cPlain = new THREE.Color(0xefe9dc);
  const cGrass = new THREE.Color(0xdcd9c0);
  const c = new THREE.Color();

  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const hw = halfWidth(clamp(x, -L / 2, L / 2));
    const dx = Math.max(0, Math.abs(x) - L / 2);
    const dz = Math.max(0, Math.abs(z) - hw);
    const d = Math.hypot(dx * 0.85, dz);
    const n = noise(x * 0.17, z * 0.17, 2);
    let y;
    if (d === 0) {
      y = -D_BED + 0.02 * n;
      c.copy(cBed);
    } else {
      // Trapezoidal 1:1 side slope rising to bank plain
      const tSlope = smooth(0, 0.95, d);
      y = lerp(-D_BED, 0.22, tSlope) + smooth(1.0, 8.5, d) * (0.45 + 0.75 * n);
      c.copy(cBank).lerp(cPlain, smooth(0.8, 3.8, d)).lerp(cGrass, Math.max(0, n) * 0.55);
    }
    p.setY(i, y);
    const v = 0.96 + 0.05 * Math.random();
    col.set([c.r * v, c.g * v, c.b * v], 3 * i);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  scene.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 })));

  const wire = new THREE.LineSegments(
    new THREE.WireframeGeometry(g),
    new THREE.LineBasicMaterial({ color: 0x141414, transparent: true, opacity: 0.09, depthWrite: false })
  );
  wire.position.y = 0.008;
  scene.add(wire);

  // ---------- crisp ink bank lines & gate frame ----------
  const inkMat = new THREE.LineBasicMaterial({ color: 0x141414 });
  const redLineMat = new THREE.LineBasicMaterial({ color: 0xe4572e });
  for (const side of [-1, 1]) {
    const bankPts = [];
    for (let k = 0; k <= 120; k++) {
      const x = -L / 2 + (L * k) / 120;
      const hw = halfWidth(x) + 0.72;
      bankPts.push(new THREE.Vector3(x, 0.16, side * hw));
    }
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(bankPts), inkMat));
  }

  // Gate posts & lifting sluice plate at x = X_GATE
  const hwGate = halfWidth(X_GATE) + 0.45;
  const postGeo = new THREE.BoxGeometry(0.12, 1.45, 0.12);
  const postMat = new THREE.MeshStandardMaterial({ color: 0xf0eadc, roughness: 1 });
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(X_GATE, -0.18, side * hwGate);
    post.add(new THREE.LineSegments(new THREE.EdgesGeometry(postGeo), inkMat));
    scene.add(post);
  }
  const beamGeo = new THREE.BoxGeometry(0.1, 0.1, hwGate * 2 + 0.14);
  const beam = new THREE.Mesh(beamGeo, postMat);
  beam.position.set(X_GATE, 0.56, 0);
  beam.add(new THREE.LineSegments(new THREE.EdgesGeometry(beamGeo), inkMat));
  scene.add(beam);

  const gateGeo = new THREE.BoxGeometry(0.06, 0.88, (hwGate - 0.12) * 2);
  const gatePlate = new THREE.Mesh(
    gateGeo,
    new THREE.MeshStandardMaterial({ color: 0xe9e2d4, transparent: true, opacity: 0.82, roughness: 0.9 })
  );
  gatePlate.add(new THREE.LineSegments(new THREE.EdgesGeometry(gateGeo), inkMat));
  scene.add(gatePlate);

  // ---------- dynamic 3D water surface mesh ----------
  const NX = small ? 96 : 150;
  const NZ = 18;
  const wGeo = new THREE.PlaneGeometry(L, 2, NX, NZ);
  wGeo.rotateX(-Math.PI / 2);
  const wPos = wGeo.attributes.position;
  // Store normalized transverse coordinate s in [-1, 1]
  const wNormZ = new Float32Array(wPos.count);
  for (let i = 0; i < wPos.count; i++) wNormZ[i] = wPos.getZ(i);

  const waterMesh = new THREE.Mesh(
    wGeo,
    new THREE.MeshStandardMaterial({
      color: 0x5c78c4,
      transparent: true,
      opacity: 0.44,
      roughness: 0.35,
      depthWrite: false,
      flatShading: true
    })
  );
  waterMesh.renderOrder = 1;
  scene.add(waterMesh);

  // Longitudinal centerline profile & shock crest highlight lines
  const centerPts = new Float32Array((NX + 1) * 3);
  const centerGeo = new THREE.BufferGeometry();
  centerGeo.setAttribute('position', new THREE.BufferAttribute(centerPts, 3).setUsage(THREE.DynamicDrawUsage));
  const centerLine = new THREE.Line(centerGeo, new THREE.LineBasicMaterial({ color: 0x2643b8 }));
  centerLine.renderOrder = 3;
  scene.add(centerLine);

  // Moving shock-front ring / control-volume stencil frame
  const cvGroup = new THREE.Group();
  const cvBoxGeo = new THREE.BoxGeometry(0.55, 0.92, 2.5);
  const cvEdges = new THREE.LineSegments(new THREE.EdgesGeometry(cvBoxGeo), redLineMat);
  cvGroup.add(cvEdges);
  // Left and right Roe flux face planes
  const faceGeo = new THREE.PlaneGeometry(2.5, 0.92);
  faceGeo.rotateY(Math.PI / 2);
  const faceMat = new THREE.MeshBasicMaterial({ color: 0xe4572e, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false });
  const faceL = new THREE.Mesh(faceGeo, faceMat);
  faceL.position.x = -0.275;
  const faceR = new THREE.Mesh(faceGeo, faceMat);
  faceR.position.x = 0.275;
  cvGroup.add(faceL, faceR);
  cvGroup.renderOrder = 4;
  scene.add(cvGroup);

  // ---------- Lagrangian flow markers ----------
  const NP = small ? 900 : 1800;
  const px = new Float32Array(NP);
  const ps = new Float32Array(NP); // transverse fraction [-0.92, 0.92]
  const py = new Float32Array(NP); // vertical fraction [0.08, 0.92]
  const POS = new Float32Array(NP * 3);
  const COL = new Float32Array(NP * 3);
  const SIZE = new Float32Array(NP);

  function resetParticles() {
    for (let i = 0; i < NP; i++) {
      // Bias slightly more particles upstream so reservoir surge is dense
      const r = Math.random();
      px[i] = r < 0.58 ? lerp(-L / 2 + 0.2, X_GATE, Math.random()) : lerp(X_GATE, L / 2 - 0.2, Math.random());
      ps[i] = (Math.random() * 2 - 1) * 0.88;
      py[i] = 0.1 + Math.random() * 0.82;
      SIZE[i] = 0.75 + Math.random() * 0.65;
    }
  }
  resetParticles();

  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(POS, 3).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('aColor', new THREE.BufferAttribute(COL, 3).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('aSize', new THREE.BufferAttribute(SIZE, 1).setUsage(THREE.DynamicDrawUsage));
  const pMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uScale: { value: 280 }, uFog: { value: FOG } },
    vertexShader: `
      attribute vec3 aColor; attribute float aSize;
      varying vec3 vColor; varying float vFog;
      uniform float uScale, uFog;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = aSize * uScale / -mv.z;
        vColor = aColor;
        vFog = exp(-uFog * uFog * mv.z * mv.z);
      }`,
    fragmentShader: `
      varying vec3 vColor; varying float vFog;
      void main(){
        float r = length(gl_PointCoord - 0.5);
        if (r > 0.5) discard;
        gl_FragColor = vec4(mix(vec3(0.949, 0.929, 0.890), vColor, vFog), 1.0 - smoothstep(0.35, 0.5, r));
      }`
  });
  const pts = new THREE.Points(pGeo, pMat);
  pts.frustumCulled = false;
  pts.renderOrder = 2;
  scene.add(pts);

  let clock = 2.6; // start mid-propagation so the initial frame immediately shows the shock!

  function updateScene(dt) {
    const prevPhase = clock % CYCLE;
    clock += dt;
    const phase = clock % CYCLE;
    if (phase < prevPhase) resetParticles();

    // Hold closed for 0.75 s, then release wave
    const tau = Math.max(0, phase - 0.75);
    const lift = smooth(0, 0.35, tau);
    gatePlate.position.set(X_GATE, lerp(-0.46, 0.38, lift), 0);
    gatePlate.material.opacity = lerp(0.84, 0.25, lift);

    // Update water surface mesh
    let shockPos = X_GATE;
    for (let i = 0; i < wPos.count; i++) {
      const x = wPos.getX(i);
      const st = damBreakState(x, tau);
      shockPos = st.shockX;
      const ySurf = -D_BED + st.h;
      // Fit transverse width to trapezoidal slope at current depth
      const hwSurf = halfWidth(x) + st.h * 0.55;
      wPos.setY(i, ySurf);
      wPos.setZ(i, wNormZ[i] * hwSurf);
    }
    wPos.needsUpdate = true;
    wGeo.computeVertexNormals();

    for (let k = 0; k <= NX; k++) {
      const x = -L / 2 + (L * k) / NX;
      const st = damBreakState(x, tau);
      centerPts[3 * k] = x;
      centerPts[3 * k + 1] = -D_BED + st.h + 0.015;
      centerPts[3 * k + 2] = 0;
    }
    centerGeo.attributes.position.needsUpdate = true;

    // Update Roe--Harten control-volume stencil box around the shock front
    const inDomain = tau > 0.12 && shockPos < L / 2 - 0.6;
    cvGroup.visible = inDomain;
    if (inDomain) {
      const hwS = (halfWidth(shockPos) + 0.35) * 2;
      cvGroup.position.set(shockPos, -D_BED + 0.46, 0);
      cvGroup.scale.set(1, 1, hwS / 2.5);
    }

    // Advect and color particles
    for (let i = 0; i < NP; i++) {
      const st = damBreakState(px[i], tau);
      if (dt > 0 && tau > 0) {
        px[i] += st.u * dt * 1.15;
        if (px[i] > L / 2 - 0.15) {
          px[i] = -L / 2 + 0.2 + Math.random() * 1.2;
        }
      }
      const hwLocal = halfWidth(px[i]) + st.h * py[i] * 0.45;
      POS[3 * i] = px[i];
      POS[3 * i + 1] = -D_BED + 0.04 + py[i] * Math.max(0.08, st.h - 0.06);
      POS[3 * i + 2] = ps[i] * hwLocal;

      // Color by local hydraulic regime: vermilion near shock/high Froude, ink in reservoir, cobalt in calm downstream
      const nearShock = Math.exp(-Math.pow((px[i] - shockPos) / 0.75, 2)) * (tau > 0.05 ? 1 : 0);
      const speedT = clamp(st.u / 1.35, 0, 1);
      const wRed = clamp(Math.max(nearShock, speedT * 0.85), 0, 1);
      const base = px[i] > shockPos ? COBALT : INK;
      for (let j = 0; j < 3; j++) {
        COL[3 * i + j] = lerp(base[j], RED[j], wRed);
      }
    }
    pGeo.attributes.position.needsUpdate = true;
    pGeo.attributes.aColor.needsUpdate = true;
  }

  updateScene(0);

  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  window.addEventListener('pointermove', e => {
    mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
  }, { passive: true });

  const target = new THREE.Vector3();
  const shift = small ? 0 : (opts.shift ?? 5.2);

  function frame(dt, t) {
    if (fitGL(renderer, camera, canvas)) {
      pMat.uniforms.uScale.value = renderer.domElement.height * 0.082;
    }
    if (dt > 0) updateScene(dt);

    mouse.sx += (mouse.x - mouse.sx) * 0.04;
    mouse.sy += (mouse.y - mouse.sy) * 0.04;
    const az = 0.36 + Math.sin(t * 0.045) * 0.12 + mouse.sx * 0.12;
    const el = 0.72 - mouse.sy * 0.04;
    const R = small ? 28 : 21.5;
    target.set(-Math.cos(az) * shift, -0.45, Math.sin(az) * shift);
    camera.position.set(
      target.x + Math.sin(az) * R * Math.cos(el),
      target.y + R * Math.sin(el),
      target.z + Math.cos(az) * R * Math.cos(el)
    );
    camera.lookAt(target);
    renderer.render(scene, camera);
  }
  runWhenVisible(canvas, frame);
}
