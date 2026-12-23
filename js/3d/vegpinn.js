// Inverse PINN vegetated-channel scene:
// A 2D shallow-water reach with a parabolic cross section and an emergent
// central vegetation patch (I = 1). The flow pools slightly upstream,
// decelerates inside the stems and wake, and accelerates around the lateral
// edges. Boundary-paired measurement gauges (open outside, vermilion inside)
// straddle the canopy perimeter to identify the canopy drag lambda = C_D a.
// Illustration only.
import * as THREE from 'three';
import { runWhenVisible, fitGL, isSmall, gauss, smooth, lerp, clamp, makeNoise } from './loop.js';

const L = 13.6, W = 6.4, D = 0.85;
const PATCH = { x0: -1.35, x1: 1.75, z0: -1.35, z1: 1.35 };

const RED = [0.894, 0.341, 0.180];
const COBALT = [0.149, 0.263, 0.722];
const OLIVE = [0.400, 0.467, 0.165];
const INK = [0.08, 0.08, 0.08];

// Analytic potential-like deflection + canopy wake velocity field (ux, uz)
function velocityAt(x, z) {
  const cx = 0.5 * (PATCH.x0 + PATCH.x1);
  const rx = 0.5 * (PATCH.x1 - PATCH.x0);
  const rz = 0.5 * (PATCH.z1 - PATCH.z0);
  const inX = smooth(PATCH.x0 - 0.35, PATCH.x0 + 0.35, x) * (1 - smooth(PATCH.x1 - 0.35, PATCH.x1 + 0.35, x));
  const inZ = 1 - smooth(rz - 0.25, rz + 0.3, Math.abs(z));
  const mask = inX * inZ;

  // Wake extending downstream of the patch
  const wakeX = smooth(PATCH.x0 + 0.2, PATCH.x1, x) * (1 - smooth(PATCH.x1 + 1.2, L / 2 + 1.0, x));
  const wakeZ = Math.exp(-Math.pow(z / (rz * 1.08), 2));
  const wake = wakeX * wakeZ;

  // Lateral bypass acceleration beside the patch
  const sideBand = Math.exp(-Math.pow((x - cx) / (rx * 1.35), 2)) * smooth(rz * 0.7, rz * 1.4, Math.abs(z));

  let ux = 1.35 * (1 - 0.68 * mask - 0.48 * wake * (1 - mask) + 0.32 * sideBand);
  // Parabolic bank slowdown near z = +-W/2
  ux *= (1 - 0.25 * Math.pow(z / (W / 2), 2));

  // Transverse deflection upstream of patch & subtle return downstream
  const upDist = Math.exp(-Math.pow((x - (PATCH.x0 - 0.45)) / 1.15, 2));
  const dnDist = Math.exp(-Math.pow((x - (PATCH.x1 + 0.9)) / 1.5, 2));
  const zShape = (z / (rz + 0.5)) * Math.exp(-Math.pow(z / (W * 0.42), 2));
  let uz = 0.92 * upDist * zShape - 0.26 * dnDist * zShape;
  // Wall confinement
  uz *= (1 - smooth(W / 2 - 0.5, W / 2 - 0.05, Math.abs(z)));

  return { ux: Math.max(0.22, ux), uz, mask, sideBand };
}

export function initVegPinn(canvas, opts = {}) {
  const small = isSmall();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const FOG = 0.019;
  scene.fog = new THREE.FogExp2(0xf2ede3, FOG);

  const camera = new THREE.PerspectiveCamera(small ? 46 : 33, 1, 0.1, 200);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xcdbf9f, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.15);
  sun.position.set(-8, 15, 7);
  scene.add(sun);

  // ---------- channel bed (parabolic cross section) & floodplain ----------
  const noise = makeNoise(7);
  const g = new THREE.PlaneGeometry(58, 42, small ? 116 : 176, small ? 80 : 120);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  const cBed = new THREE.Color(0xd2c4a2);
  const cBank = new THREE.Color(0xe2d8c2);
  const cPlain = new THREE.Color(0xefe9dc);
  const cGrass = new THREE.Color(0xdcd9c0);
  const c = new THREE.Color();

  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const dx = Math.max(0, Math.abs(x) - L / 2);
    const dz = Math.max(0, Math.abs(z) - W / 2);
    const d = Math.hypot(dx * 0.8, dz);
    const n = noise(x * 0.18, z * 0.18, 1);
    let y;
    if (d === 0) {
      const para = 0.18 * Math.pow(z / (W / 2), 2);
      y = -D + para + 0.02 * n;
      c.copy(cBed);
    } else {
      const t = smooth(0, 1.2, d);
      y = lerp(-D + 0.18, 0.3, t) + smooth(1.2, 8, d) * (0.5 + 0.85 * n);
      c.copy(cBank).lerp(cPlain, smooth(0.9, 4, d)).lerp(cGrass, Math.max(0, n) * 0.65);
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

  // ---------- water surface with subtle upstream backwater pool ----------
  const wGeo = new THREE.PlaneGeometry(L + 1.0, W + 0.6, 56, 28);
  wGeo.rotateX(-Math.PI / 2);
  const wp = wGeo.attributes.position;
  for (let i = 0; i < wp.count; i++) {
    const x = wp.getX(i), z = wp.getZ(i);
    const pool = 0.085 * Math.exp(-Math.pow((x - (PATCH.x0 - 0.55)) / 1.35, 2) - Math.pow(z / 1.75, 2));
    const drop = -0.045 * smooth(PATCH.x0, PATCH.x1 + 1.5, x) * Math.exp(-Math.pow(z / 1.8, 2));
    wp.setY(i, -0.09 + pool + drop);
  }
  wGeo.computeVertexNormals();
  const water = new THREE.Mesh(
    wGeo,
    new THREE.MeshStandardMaterial({ color: 0x6782c8, transparent: true, opacity: 0.34, roughness: 0.35, depthWrite: false })
  );
  water.renderOrder = 1;
  scene.add(water);

  // ---------- vegetation map patch I(x,y) = 1 & emergent stems ----------
  const patchW = PATCH.x1 - PATCH.x0, patchZ = PATCH.z1 - PATCH.z0;
  const cx = 0.5 * (PATCH.x0 + PATCH.x1);
  const patchPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(patchW, patchZ).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x66772a, transparent: true, opacity: 0.23, depthWrite: false })
  );
  patchPlane.position.set(cx, -0.055, 0);
  patchPlane.renderOrder = 2;
  scene.add(patchPlane);

  const inkMat = new THREE.LineBasicMaterial({ color: 0x141414 });
  const boundaryPts = [
    new THREE.Vector3(PATCH.x0, -0.04, PATCH.z0),
    new THREE.Vector3(PATCH.x1, -0.04, PATCH.z0),
    new THREE.Vector3(PATCH.x1, -0.04, PATCH.z1),
    new THREE.Vector3(PATCH.x0, -0.04, PATCH.z1),
    new THREE.Vector3(PATCH.x0, -0.04, PATCH.z0)
  ];
  const dashed = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(boundaryPts),
    new THREE.LineDashedMaterial({ color: 0x141414, dashSize: 0.14, gapSize: 0.09 })
  );
  dashed.computeLineDistances();
  scene.add(dashed);

  // Subtle information-density halo in upstream pool & lateral deflection corners
  const haloMat = new THREE.MeshBasicMaterial({ color: 0xe4572e, transparent: true, opacity: 0.11, depthWrite: false });
  const poolHalo = new THREE.Mesh(new THREE.CircleGeometry(1.15, 32).rotateX(-Math.PI / 2), haloMat);
  poolHalo.scale.set(0.75, 1, 1.25);
  poolHalo.position.set(PATCH.x0 - 0.35, -0.06, 0);
  scene.add(poolHalo);

  const NSTEM = small ? 150 : 250;
  const stems = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.015, 0.02, 1, 6),
    new THREE.MeshStandardMaterial({ color: 0x566722, roughness: 0.9 }),
    NSTEM
  );
  const tops = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(0.06, 0),
    new THREE.MeshStandardMaterial({ color: 0x7b8e38, roughness: 0.9, flatShading: true }),
    NSTEM
  );
  {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), v = new THREE.Vector3();
    for (let i = 0; i < NSTEM; i++) {
      const x = lerp(PATCH.x0 + 0.12, PATCH.x1 - 0.12, Math.random());
      const z = lerp(PATCH.z0 + 0.12, PATCH.z1 - 0.12, Math.random());
      const h = 0.78 + Math.random() * 0.24;
      const lean = 0.05 + Math.random() * 0.1;
      q.setFromEuler(e.set(0, 0, -lean));
      m4.compose(v.set(x, -D + 0.05 + h / 2, z), q, s.set(1, h, 1));
      stems.setMatrixAt(i, m4);
      const k = 0.5 + Math.random() * 0.45;
      m4.compose(v.set(x + lean * h * 0.45, -D + 0.06 + h, z), q, s.set(k, k * 0.75, k));
      tops.setMatrixAt(i, m4);
    }
  }
  scene.add(stems, tops);

  // ---------- boundary-paired measurement gauges (o---*) ----------
  const pairs = [
    // Upstream face pairs
    [PATCH.x0, -0.75, -1, 0],
    [PATCH.x0,  0.00, -1, 0],
    [PATCH.x0,  0.75, -1, 0],
    // Downstream face pairs
    [PATCH.x1, -0.60,  1, 0],
    [PATCH.x1,  0.60,  1, 0],
    // Lateral top & bottom shear-layer pairs
    [cx - 0.8, PATCH.z0, 0, -1],
    [cx + 0.1, PATCH.z0, 0, -1],
    [cx + 0.9, PATCH.z0, 0, -1],
    [cx - 0.8, PATCH.z1, 0,  1],
    [cx + 0.1, PATCH.z1, 0,  1],
    [cx + 0.9, PATCH.z1, 0,  1]
  ];
  const DELTA = 0.34;
  const gY = 0.16;
  const sphGeo = new THREE.SphereGeometry(0.085, 14, 10);
  const outMat = new THREE.MeshStandardMaterial({ color: 0xf7f3eb, roughness: 0.5 });
  const inMat = new THREE.MeshStandardMaterial({ color: 0xe4572e, roughness: 0.45 });
  const gaugeGroup = new THREE.Group();

  pairs.forEach(([bx, bz, nx, nz]) => {
    const ox = bx + nx * DELTA, oz = bz + nz * DELTA;
    const ix = bx - nx * DELTA, iz = bz - nz * DELTA;

    // Connecting pair bar
    const linkGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(ox, gY, oz),
      new THREE.Vector3(ix, gY, iz)
    ]);
    gaugeGroup.add(new THREE.Line(linkGeo, inkMat));

    // Vertical pins into water
    for (const [px0, pz0] of [[ox, oz], [ix, iz]]) {
      const pinGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(px0, gY, pz0),
        new THREE.Vector3(px0, -0.35, pz0)
      ]);
      gaugeGroup.add(new THREE.Line(pinGeo, inkMat));
    }

    const mOut = new THREE.Mesh(sphGeo, outMat);
    mOut.position.set(ox, gY, oz);
    mOut.add(new THREE.LineSegments(new THREE.EdgesGeometry(sphGeo, 35), inkMat));
    gaugeGroup.add(mOut);

    const mIn = new THREE.Mesh(sphGeo, inMat);
    mIn.position.set(ix, gY, iz);
    gaugeGroup.add(mIn);
  });
  gaugeGroup.renderOrder = 4;
  scene.add(gaugeGroup);

  // ---------- depth-averaged flow tracer particles ----------
  const NP = small ? 1100 : 2200;
  const px = new Float32Array(NP);
  const pz = new Float32Array(NP);
  const py = new Float32Array(NP);
  const POS = new Float32Array(NP * 3);
  const COL = new Float32Array(NP * 3);
  const SIZE = new Float32Array(NP);

  for (let i = 0; i < NP; i++) {
    px[i] = lerp(-L / 2, L / 2, Math.random());
    pz[i] = (Math.random() * 2 - 1) * (W / 2 - 0.25);
    py[i] = Math.random();
    SIZE[i] = 0.72 + Math.random() * 0.65;
  }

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
  pts.renderOrder = 3;
  scene.add(pts);

  function stepParticles(dt) {
    const sq = Math.sqrt(Math.max(0, dt));
    for (let i = 0; i < NP; i++) {
      const v = velocityAt(px[i], pz[i]);
      if (dt > 0) {
        px[i] += v.ux * dt + 0.04 * sq * gauss();
        pz[i] += v.uz * dt + 0.05 * sq * gauss();
        if (pz[i] > W / 2 - 0.2) pz[i] = W - 0.4 - pz[i];
        if (pz[i] < -W / 2 + 0.2) pz[i] = -W + 0.4 - pz[i];
        if (px[i] > L / 2) {
          px[i] = -L / 2 + Math.random() * 0.35;
          pz[i] = (Math.random() * 2 - 1) * (W / 2 - 0.25);
        }
      }
      const bedY = -D + 0.18 * Math.pow(pz[i] / (W / 2), 2);
      POS[3 * i] = px[i];
      POS[3 * i + 1] = lerp(bedY + 0.08, -0.14, py[i]);
      POS[3 * i + 2] = pz[i];

      // Color coding: accelerated deflection zones -> vermilion/cobalt; slow canopy & wake -> olive/ink
      const fast = clamp((v.ux - 1.15) / 0.55 + Math.abs(v.uz) * 0.8, 0, 1);
      const slow = clamp((1.05 - v.ux) / 0.65, 0, 1);
      for (let j = 0; j < 3; j++) {
        let cVal = lerp(COBALT[j], RED[j], fast * 0.85);
        cVal = lerp(cVal, OLIVE[j], v.mask * 0.75);
        cVal = lerp(cVal, INK[j], slow * (1 - v.mask) * 0.65);
        COL[3 * i + j] = cVal;
      }
    }
    pGeo.attributes.position.needsUpdate = true;
    pGeo.attributes.aColor.needsUpdate = true;
  }

  for (let k = 0; k < 60; k++) stepParticles(0.08);

  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  window.addEventListener('pointermove', e => {
    mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
  }, { passive: true });

  const target = new THREE.Vector3();
  const shift = small ? 0 : (opts.shift ?? 5.3);

  function frame(dt, t) {
    if (fitGL(renderer, camera, canvas)) {
      pMat.uniforms.uScale.value = renderer.domElement.height * 0.082;
    }
    if (dt > 0) stepParticles(dt);

    // Subtle pulse on paired gauges
    gaugeGroup.position.y = Math.sin(t * 1.8) * 0.015;

    mouse.sx += (mouse.x - mouse.sx) * 0.04;
    mouse.sy += (mouse.y - mouse.sy) * 0.04;
    const az = 0.40 + Math.sin(t * 0.045) * 0.14 + mouse.sx * 0.12;
    const el = 0.84 - mouse.sy * 0.04;
    const R = small ? 29 : 22;
    target.set(-Math.cos(az) * shift, -0.5, Math.sin(az) * shift);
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
