import * as THREE from '../vendor/three.module.js';

// Deterministic PRNG (Mulberry32)
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function setShadows(obj, cast = true, receive = true) {
  obj.traverse((child) => {
    if (!child.isMesh) return;
    const mat = Array.isArray(child.material) ? child.material[0] : child.material;
    const isTransparent = mat && mat.transparent;
    child.castShadow = cast && !isTransparent;
    child.receiveShadow = receive && !isTransparent;
  });
  return obj;
}

// ============================================================================
// SMOOTH 3D LOFTED SHELL & BEVELED GEOMETRY TOOLKIT
// ============================================================================

function applyBoxUVs(geo, uvScale = 0.7) {
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  let uv = geo.attributes.uv;
  if (!uv) {
    uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
    geo.setAttribute('uv', uv);
  }
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = nrm ? Math.abs(nrm.getX(i)) : 0;
    const ny = nrm ? Math.abs(nrm.getY(i)) : 1;
    const nz = nrm ? Math.abs(nrm.getZ(i)) : 0;
    if (ny >= nx && ny >= nz) uv.setXY(i, x * uvScale + 0.5, z * uvScale + 0.5);
    else if (nx >= ny && nx >= nz) uv.setXY(i, z * uvScale + 0.5, y * uvScale + 0.5);
    else uv.setXY(i, x * uvScale + 0.5, y * uvScale + 0.5);
  }
  return geo;
}

const _tmpMat4 = new THREE.Matrix4();
const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler();
const _tmpPos = new THREE.Vector3();
const _tmpScale = new THREE.Vector3();

function bakeGeo(geo, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
  _tmpPos.set(x, y, z);
  _tmpEuler.set(rx, ry, rz);
  _tmpQuat.setFromEuler(_tmpEuler);
  _tmpScale.set(sx, sy, sz);
  _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
  geo.applyMatrix4(_tmpMat4);
  return geo;
}

function mergeGeos(list) {
  const clean = [];
  let totalVerts = 0;
  let totalIdx = 0;
  for (const raw of list) {
    if (!raw) continue;
    const pos = raw.attributes.position;
    if (!pos) continue;
    if (!raw.attributes.normal) raw.computeVertexNormals();
    if (!raw.attributes.uv) {
      raw.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
    }
    clean.push(raw);
    totalVerts += pos.count;
    totalIdx += raw.index ? raw.index.count : pos.count;
  }

  const posArr = new Float32Array(totalVerts * 3);
  const nrmArr = new Float32Array(totalVerts * 3);
  const uvArr = new Float32Array(totalVerts * 2);
  const idxArr = new Uint32Array(totalIdx);

  let vOff = 0;
  let iOff = 0;
  for (const g of clean) {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const u = g.attributes.uv;
    posArr.set(p.array.subarray(0, p.count * 3), vOff * 3);
    nrmArr.set(n.array.subarray(0, p.count * 3), vOff * 3);
    uvArr.set(u.array.subarray(0, p.count * 2), vOff * 2);

    if (g.index) {
      const ia = g.index.array;
      for (let i = 0; i < g.index.count; i++) idxArr[iOff + i] = ia[i] + vOff;
      iOff += g.index.count;
    } else {
      for (let i = 0; i < p.count; i++) idxArr[iOff + i] = vOff + i;
      iOff += p.count;
    }
    vOff += p.count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrmArr, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  out.setIndex(new THREE.BufferAttribute(idxArr, 1));
  return out;
}

export function createRoundedBoxGeo(w, h, d, radius = 0.04, bevelSegs = 4, uvScale = 0.65) {
  const hw = Math.max(0.01, w * 0.5 - radius);
  const hh = Math.max(0.01, h * 0.5 - radius);
  const hd = Math.max(0.01, d * 0.5 - radius);
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: hd * 2,
    bevelEnabled: true,
    bevelThickness: radius,
    bevelSize: radius,
    bevelSegments: bevelSegs,
    curveSegments: 14
  });
  geo.center();
  applyBoxUVs(geo, uvScale);
  return geo;
}

/**
 * True 3D multi-station lofted hull builder (curves simultaneously in width, height, and length!).
 * Each ring is an array of [x, y] points ordered counter-clockwise around the cross-section at station z.
 */
function createLoftedMeshGeo(stations, flatShaded = false) {
  const ringLen = stations[0].pts.length;
  const numStations = stations.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let s = 0; s < numStations; s++) {
    const st = stations[s];
    const vCoord = s / Math.max(1, numStations - 1);
    for (let i = 0; i < ringLen; i++) {
      const [px, py] = st.pts[i];
      positions.push(px, py, st.z);
      uvs.push(i / ringLen, vCoord);
    }
  }

  for (let s = 0; s < numStations - 1; s++) {
    const rowA = s * ringLen;
    const rowB = (s + 1) * ringLen;
    for (let i = 0; i < ringLen; i++) {
      const next = (i + 1) % ringLen;
      const a = rowA + i;
      const b = rowA + next;
      const c = rowB + next;
      const d = rowB + i;
      // Stations progress from -Z to +Z with CCW XY rings: (a,b,c) & (a,c,d) face outward!
      indices.push(a, b, c, a, c, d);
    }
  }

  // Cap front & back ends cleanly around station centroid
  const addCap = (stationIdx, flip) => {
    const st = stations[stationIdx];
    let cx = 0;
    let cy = 0;
    for (const [px, py] of st.pts) {
      cx += px;
      cy += py;
    }
    cx /= ringLen;
    cy /= ringLen;
    const centerIdx = positions.length / 3;
    positions.push(cx, cy, st.z);
    uvs.push(0.5, 0.5);
    const row = stationIdx * ringLen;
    for (let i = 0; i < ringLen; i++) {
      const next = (i + 1) % ringLen;
      if (flip) indices.push(centerIdx, row + next, row + i);
      else indices.push(centerIdx, row + i, row + next);
    }
  };
  addCap(0, true);
  addCap(numStations - 1, false);

  let geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  if (flatShaded) {
    const nonIdx = geo.toNonIndexed();
    geo.dispose();
    geo = nonIdx;
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a rounded cross-section ring with independent bottom width, waist/belt width, and top roof width (real car tumblehome!).
 */
function makeCarRing(yBot, yBelt, yTop, wBot, wBelt, wTop, segsPerCorner = 4) {
  const pts = [];
  const half = (w) => w;
  // Control points right side bottom -> belt -> top, then mirrored left side
  const raw = [
    [0, yBot],
    [half(wBot) * 0.78, yBot],
    [half(wBot), yBot + (yBelt - yBot) * 0.25],
    [half(wBelt), yBelt],
    [half(wTop) * 1.06, yBelt + (yTop - yBelt) * 0.65],
    [half(wTop) * 0.72, yTop],
    [0, yTop + 0.015]
  ];
  const full = [...raw];
  for (let i = raw.length - 2; i >= 1; i--) {
    full.push([-raw[i][0], raw[i][1]]);
  }
  // Subdivide smoothly with Chaikin corner-cutting for plush toy-car curves
  let cur = full;
  for (let pass = 0; pass < Math.min(2, segsPerCorner); pass++) {
    const next = [];
    const n = cur.length;
    for (let i = 0; i < n; i++) {
      const p0 = cur[i];
      const p1 = cur[(i + 1) % n];
      next.push([p0[0] * 0.75 + p1[0] * 0.25, p0[1] * 0.75 + p1[1] * 0.25]);
      next.push([p0[0] * 0.25 + p1[0] * 0.75, p0[1] * 0.25 + p1[1] * 0.75]);
    }
    cur = next;
  }
  return cur;
}

// ============================================================================
// DREAMY STUDIO + COSMIC GLASSMORPHISM PMREM ENVIRONMENT MAP
// ============================================================================

export function createSpaceStudioEnvMap(renderer) {
  const envScene = new THREE.Scene();
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0.0, '#09132e');
  g.addColorStop(0.32, '#172952');
  g.addColorStop(0.5, '#3b588c');
  g.addColorStop(0.62, '#7d92ba');
  g.addColorStop(0.82, '#3d4868');
  g.addColorStop(1.0, '#181e30');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 128);

  const domeTex = new THREE.CanvasTexture(c);
  domeTex.colorSpace = THREE.SRGBColorSpace;
  const domeGeo = new THREE.SphereGeometry(20, 24, 16);
  const domeMat = new THREE.MeshBasicMaterial({ map: domeTex, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // Warm-cream top-right studio softbox (gives ceramic, glass & cars gorgeous Blender highlights!)
  const warmMat = new THREE.MeshBasicMaterial({ color: 0xfff5e4, side: THREE.DoubleSide });
  const warmCard = new THREE.Mesh(new THREE.PlaneGeometry(11, 8), warmMat);
  warmCard.position.set(11, 12, 9);
  warmCard.lookAt(0, 0, 0);
  envScene.add(warmCard);

  // Dreamy cyan-mint edge strip
  const cyanMat = new THREE.MeshBasicMaterial({ color: 0x76f4ff, side: THREE.DoubleSide });
  const cyanCard = new THREE.Mesh(new THREE.PlaneGeometry(14, 3.2), cyanMat);
  cyanCard.position.set(-12, 6, -10);
  cyanCard.lookAt(0, 0, 0);
  envScene.add(cyanCard);

  // Soft pastel lavender accent fill
  const lavMat = new THREE.MeshBasicMaterial({ color: 0xcbb8ff, side: THREE.DoubleSide });
  const lavCard = new THREE.Mesh(new THREE.PlaneGeometry(10, 4), lavMat);
  lavCard.position.set(10, 4, -12);
  lavCard.lookAt(0, 0, 0);
  envScene.add(lavCard);

  // Soft moonstone floor bounce
  const bounceMat = new THREE.MeshBasicMaterial({ color: 0xc2cde4, side: THREE.DoubleSide });
  const bounceCard = new THREE.Mesh(new THREE.PlaneGeometry(14, 8), bounceMat);
  bounceCard.position.set(0, -9, 5);
  bounceCard.lookAt(0, 0, 0);
  envScene.add(bounceCard);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(envScene, 0.04);

  domeGeo.dispose();
  domeMat.dispose();
  domeTex.dispose();
  warmCard.geometry.dispose();
  warmMat.dispose();
  cyanCard.geometry.dispose();
  cyanMat.dispose();
  lavCard.geometry.dispose();
  lavMat.dispose();
  bounceCard.geometry.dispose();
  bounceMat.dispose();
  pmrem.dispose();

  return rt.texture;
}

// ============================================================================
// FAST SOBEL NORMAL ENGINE & CRAFTED PROCEDURAL TEXTURES
// ============================================================================

function heightToNormalTexture(heightCanvas, strength = 2.2, repeatX = 1, repeatY = 1) {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext('2d', { willReadFrequently: true });
  const src = hCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const oCtx = outCanvas.getContext('2d');
  const outImg = oCtx.createImageData(w, h);
  const dst = outImg.data;
  const inv255 = 1 / 255;

  for (let y = 0; y < h; y++) {
    const ym = (y === 0 ? h - 1 : y - 1) * w;
    const yc = y * w;
    const yp = (y === h - 1 ? 0 : y + 1) * w;
    for (let x = 0; x < w; x++) {
      const xm = x === 0 ? w - 1 : x - 1;
      const xp = x === w - 1 ? 0 : x + 1;

      const tl = src[(ym + xm) << 2] * inv255;
      const t = src[(ym + x) << 2] * inv255;
      const tr = src[(ym + xp) << 2] * inv255;
      const l = src[(yc + xm) << 2] * inv255;
      const r = src[(yc + xp) << 2] * inv255;
      const bl = src[(yp + xm) << 2] * inv255;
      const b = src[(yp + x) << 2] * inv255;
      const br = src[(yp + xp) << 2] * inv255;

      const nx = -(tr + 2 * r + br - tl - 2 * l - bl) * strength;
      const ny = (bl + 2 * b + br - tl - 2 * t - tr) * strength;
      const invLen = 1 / Math.hypot(nx, ny, 1.0);

      const idx = (yc + x) << 2;
      dst[idx] = ((nx * invLen * 0.5 + 0.5) * 255 + 0.5) | 0;
      dst[idx + 1] = ((ny * invLen * 0.5 + 0.5) * 255 + 0.5) | 0;
      dst[idx + 2] = ((invLen * 0.5 + 0.5) * 255 + 0.5) | 0;
      dst[idx + 3] = 255;
    }
  }
  oCtx.putImageData(outImg, 0, 0);

  const tex = new THREE.CanvasTexture(outCanvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  if (repeatX > 1 || repeatY > 1) tex.repeat.set(repeatX, repeatY);
  return tex;
}

function addFastGrain(ctx, w, h, rand, amplitude = 12) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  let s = (Math.floor(rand() * 0xffffffff) | 1) >>> 0;
  const invNorm = amplitude / 4294967296;
  const halfAmp = amplitude * 0.5;
  for (let i = 0; i < d.length; i += 4) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    const g = (s >>> 0) * invNorm - halfAmp;
    const r = d[i] + g;
    const gr = d[i + 1] + g;
    const b = d[i + 2] + g;
    d[i] = r < 0 ? 0 : r > 255 ? 255 : r;
    d[i + 1] = gr < 0 ? 0 : gr > 255 ? 255 : gr;
    d[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }
  ctx.putImageData(img, 0, 0);
}

// Genuine Sculpted Moonstone Regolith (unmistakable cute lunar craters + tactile dust texture!)
function makeMoonRegolithPBR() {
  const size = 512;
  const cA = document.createElement('canvas');
  const cH = document.createElement('canvas');
  cA.width = cH.width = size;
  cA.height = cH.height = size;
  const ctxA = cA.getContext('2d', { willReadFrequently: true });
  const ctxH = cH.getContext('2d', { willReadFrequently: true });
  const rand = mulberry32(202688);

  // Soft tactile silver-cream moonstone base (NOT blinding snow!)
  ctxA.fillStyle = '#aeb8cc';
  ctxA.fillRect(0, 0, size, size);
  ctxH.fillStyle = '#808080';
  ctxH.fillRect(0, 0, size, size);

  // Soft mare tonal shading
  for (let i = 0; i < 85; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 34 + rand() * 84;
    const light = rand() > 0.48;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const cx = x + ox;
        const cy = y + oy;
        if (cx < -r || cx > size + r || cy < -r || cy > size + r) continue;
        const ga = ctxA.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
        ga.addColorStop(0, light ? 'rgba(226, 232, 246, 0.24)' : 'rgba(116, 128, 158, 0.24)');
        ga.addColorStop(1, 'rgba(174, 184, 204, 0)');
        ctxA.fillStyle = ga;
        ctxA.beginPath();
        ctxA.arc(cx, cy, r, 0, Math.PI * 2);
        ctxA.fill();

        const gh = ctxH.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
        gh.addColorStop(0, light ? 'rgba(176, 176, 176, 0.2)' : 'rgba(84, 84, 84, 0.2)');
        gh.addColorStop(1, 'rgba(128, 128, 128, 0)');
        ctxH.fillStyle = gh;
        ctxH.beginPath();
        ctxH.arc(cx, cy, r, 0, Math.PI * 2);
        ctxH.fill();
      }
    }
  }

  // Distinct, tactile, softly sculpted miniature moon craters (varied sizes!)
  const craterList = [
    [95, 110, 34], [275, 85, 24], [420, 145, 42], [170, 265, 28],
    [350, 290, 36], [85, 395, 32], [255, 435, 22], [440, 405, 30],
    [45, 235, 16], [205, 165, 14], [325, 180, 15], [140, 345, 13],
    [390, 225, 12], [475, 275, 16], [290, 375, 14], [190, 48, 15]
  ];
  for (const [x, y, r] of craterList) {
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const cx = x + ox;
        const cy = y + oy;
        if (cx < -r * 1.6 || cx > size + r * 1.6 || cy < -r * 1.6 || cy > size + r * 1.6) continue;

        // Crater height bowl + raised lip
        const hg = ctxH.createRadialGradient(cx, cy, r * 0.1, cx, cy, r * 1.38);
        hg.addColorStop(0.0, 'rgba(38, 38, 38, 0.65)');
        hg.addColorStop(0.56, 'rgba(78, 78, 78, 0.48)');
        hg.addColorStop(0.82, 'rgba(218, 218, 218, 0.56)');
        hg.addColorStop(1.0, 'rgba(128, 128, 128, 0)');
        ctxH.fillStyle = hg;
        ctxH.beginPath();
        ctxH.arc(cx, cy, r * 1.38, 0, Math.PI * 2);
        ctxH.fill();

        // Subtle shaded slate-lavender crater bowl + creamy moonstone rim
        const ag = ctxA.createRadialGradient(cx, cy, r * 0.1, cx, cy, r * 1.34);
        ag.addColorStop(0.0, 'rgba(104, 114, 146, 0.46)');
        ag.addColorStop(0.62, 'rgba(142, 152, 178, 0.24)');
        ag.addColorStop(0.84, 'rgba(232, 238, 250, 0.36)');
        ag.addColorStop(1.0, 'rgba(174, 184, 204, 0)');
        ctxA.fillStyle = ag;
        ctxA.beginPath();
        ctxA.arc(cx, cy, r * 1.34, 0, Math.PI * 2);
        ctxA.fill();
      }
    }
  }

  // Fine silvery-quartz regolith grit
  for (let i = 0; i < 900; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const s = 0.7 + rand() * 1.4;
    ctxA.fillStyle = rand() > 0.45 ? 'rgba(242,246,255,0.34)' : 'rgba(92,102,128,0.28)';
    ctxA.fillRect(px, py, s, s);
  }

  addFastGrain(ctxA, size, size, rand, 13);
  addFastGrain(ctxH, size, size, rand, 18);

  const map = new THREE.CanvasTexture(cA);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(5, 5);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = heightToNormalTexture(cH, 2.8, 5, 5);
  return { map, normalMap };
}

function makeCyberPlazaPBR() {
  const size = 512;
  const cA = document.createElement('canvas');
  const cH = document.createElement('canvas');
  cA.width = cH.width = size;
  cA.height = cH.height = size;
  const ctxA = cA.getContext('2d', { willReadFrequently: true });
  const ctxH = cH.getContext('2d', { willReadFrequently: true });
  const rand = mulberry32(9901);

  // Refined deep space-navy slate tile (NOT dead black!)
  const bg = ctxA.createRadialGradient(256, 256, 18, 256, 256, 256);
  bg.addColorStop(0, '#222d46');
  bg.addColorStop(0.7, '#182136');
  bg.addColorStop(1, '#12192a');
  ctxA.fillStyle = bg;
  ctxA.fillRect(0, 0, size, size);
  ctxH.fillStyle = '#929292';
  ctxH.fillRect(0, 0, size, size);

  // Sleek interlocking ceramic-hex tile grid
  const r = 24;
  const dx = r * 1.5;
  const dy = r * Math.sqrt(3);
  ctxA.strokeStyle = 'rgba(130, 195, 255, 0.24)';
  ctxA.lineWidth = 1.6;
  ctxH.strokeStyle = '#383838';
  ctxH.lineWidth = 2.0;
  for (let col = -1; col < 18; col++) {
    for (let row = -1; row < 16; row++) {
      const cx = col * dx;
      const cy = row * dy + (col & 1 ? dy * 0.5 : 0);
      if (Math.hypot(cx - 256, cy - 256) > 246) continue;
      for (const targetCtx of [ctxA, ctxH]) {
        targetCtx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          const px = cx + Math.cos(a) * (r - 1.5);
          const py = cy + Math.sin(a) * (r - 1.5);
          if (i === 0) targetCtx.moveTo(px, py);
          else targetCtx.lineTo(px, py);
        }
        targetCtx.closePath();
        targetCtx.stroke();
      }
    }
  }

  // Frosted white-cyan concentric aerospace rings
  const cx = 256;
  const cy = 256;
  ctxA.strokeStyle = 'rgba(235, 248, 255, 0.72)';
  ctxA.lineWidth = 4;
  ctxA.beginPath();
  ctxA.arc(cx, cy, 224, 0, Math.PI * 2);
  ctxA.stroke();

  ctxA.strokeStyle = 'rgba(84, 240, 255, 0.72)';
  ctxA.lineWidth = 2.5;
  ctxA.setLineDash([18, 12]);
  ctxA.beginPath();
  ctxA.arc(cx, cy, 174, 0, Math.PI * 2);
  ctxA.stroke();
  ctxA.setLineDash([]);

  // Central frosted-glass medallion emblem
  const med = ctxA.createRadialGradient(cx, cy, 8, cx, cy, 58);
  med.addColorStop(0, '#2a4168');
  med.addColorStop(1, '#1a2742');
  ctxA.fillStyle = med;
  ctxA.strokeStyle = '#6cf6ff';
  ctxA.lineWidth = 3.5;
  ctxA.beginPath();
  ctxA.arc(cx, cy, 58, 0, Math.PI * 2);
  ctxA.fill();
  ctxA.stroke();

  // Stylish minimal landing compass cross
  ctxA.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctxA.lineWidth = 4.5;
  ctxA.lineCap = 'round';
  ctxA.beginPath();
  ctxA.moveTo(cx - 22, cy - 22);
  ctxA.lineTo(cx + 22, cy + 22);
  ctxA.moveTo(cx + 22, cy - 22);
  ctxA.lineTo(cx - 22, cy + 22);
  ctxA.stroke();

  addFastGrain(ctxA, size, size, rand, 8);
  const map = new THREE.CanvasTexture(cA);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const normalMap = heightToNormalTexture(cH, 1.8, 1, 1);
  return { map, normalMap };
}

function makeGlowHaloTexture(innerRgba = 'rgba(255,255,255,0.9)', midRgba = 'rgba(86,242,255,0.4)') {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, innerRgba);
  g.addColorStop(0.35, midRgba);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeContactShadowTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  g.addColorStop(0, 'rgba(18, 26, 52, 0.56)');
  g.addColorStop(0.58, 'rgba(22, 32, 62, 0.22)');
  g.addColorStop(1, 'rgba(22, 32, 62, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBitcoinTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');

  const g = ctx.createRadialGradient(92, 82, 12, 128, 128, 128);
  g.addColorStop(0, '#fff7c4');
  g.addColorStop(0.52, '#ffbe38');
  g.addColorStop(1, '#d6820a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(138, 76, 0, 0.42)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(128, 128, 106, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(128, 128, 90, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 93, 128 + Math.sin(a) * 93);
    ctx.lineTo(128 + Math.cos(a) * 105, 128 + Math.sin(a) * 105);
    ctx.stroke();
  }

  ctx.fillStyle = '#fffbe0';
  ctx.strokeStyle = '#995800';
  ctx.lineWidth = 4;
  ctx.font = 'bold 138px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeText('₿', 128, 134);
  ctx.fillText('₿', 128, 134);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCuteTerminalTexture(header, lines, accent = '#5ef4ff') {
  const w = 256;
  const h = 160;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#101d38');
  bg.addColorStop(1, '#091124');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(6, 6, w - 12, h - 12, 12);
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(header, 18, 28);

  ctx.fillStyle = 'rgba(232, 246, 255, 0.92)';
  ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], 18, 52 + i * 20);
  }

  for (let i = 0; i < 14; i++) {
    const bh = 8 + ((Math.sin(i * 1.35) + 1) * 0.5) * 20;
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    ctx.roundRect(18 + i * 16, h - 16 - bh, 9, bh, 3);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeHKFlagTexture() {
  // Official HKSAR Flag 3:2 aspect ratio at high resolution (900x600)
  const w = 900;
  const h = 600;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Official Hong Kong Regional Flag Crimson Red (#DE2910)
  const hkRed = '#de2910';
  ctx.fillStyle = hkRed;
  ctx.fillRect(0, 0, w, h);

  // Subtle woven ceremonial fabric micro-grain
  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 1);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.025)';
  for (let x = 0; x < w; x += 6) ctx.fillRect(x, 0, 1, h);

  // Subtle hoist-side fabric hem gradient
  const hem = ctx.createLinearGradient(0, 0, 28, 0);
  hem.addColorStop(0, 'rgba(0, 0, 0, 0.16)');
  hem.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = hem;
  ctx.fillRect(0, 0, 28, h);

  const cx = w * 0.5;
  const cy = h * 0.5;
  // Official Bauhinia diameter is 60% of flag height
  const r = h * 0.335;

  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 5; i++) {
    ctx.save();
    ctx.rotate((i * 2 * Math.PI) / 5);

    // 1. Official Clockwise-Swirling Separated Bauhinia blakeana Petal (clear red gaps between petals!)
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.03);
    ctx.bezierCurveTo(-r * 0.28, -r * 0.22, -r * 0.54, -r * 0.72, -r * 0.14, -r * 0.96);
    ctx.bezierCurveTo(r * 0.08, -r * 1.04, r * 0.26, -r * 0.94, r * 0.24, -r * 0.76);
    ctx.bezierCurveTo(r * 0.21, -r * 0.65, r * 0.07, -r * 0.62, r * 0.09, -r * 0.54);
    ctx.bezierCurveTo(r * 0.24, -r * 0.44, r * 0.2, -r * 0.18, 0, -r * 0.03);
    ctx.closePath();
    ctx.fill();

    // 2. Crisp Official Red Curved Stamen sweeping clockwise inside each petal
    ctx.strokeStyle = hkRed;
    ctx.lineWidth = r * 0.04;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.01, -r * 0.07);
    ctx.quadraticCurveTo(-r * 0.22, -r * 0.36, -r * 0.11, -r * 0.58);
    ctx.stroke();

    // 3. Crisp Official Red 5-Pointed Star nestled in each petal
    ctx.save();
    ctx.translate(-r * 0.08, -r * 0.7);
    ctx.rotate(0.32);
    ctx.fillStyle = hkRed;
    ctx.beginPath();
    const outerR = r * 0.115;
    const innerR = r * 0.046;
    for (let s = 0; s < 10; s++) {
      const sr = s % 2 === 0 ? outerR : innerR;
      const sa = -Math.PI / 2 + (s * Math.PI) / 5;
      const px = Math.cos(sa) * sr;
      const py = Math.sin(sa) * sr;
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeDreamySpaceSkyTexture() {
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const rand = mulberry32(4242);

  // Rich midnight-sapphire & lavender cosmic gradient (cozy & luminous!)
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0.0, '#050a1a');
  sky.addColorStop(0.38, '#0b1634');
  sky.addColorStop(0.68, '#15244d');
  sky.addColorStop(1.0, '#070e22');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Dreamy soft aurora-cyan & pastel-violet Milky Way ribbon
  ctx.save();
  ctx.translate(w * 0.5, h * 0.42);
  ctx.rotate(-0.2);
  const mw = ctx.createLinearGradient(0, -100, 0, 100);
  mw.addColorStop(0.0, 'rgba(30, 62, 130, 0)');
  mw.addColorStop(0.5, 'rgba(72, 178, 240, 0.22)');
  mw.addColorStop(1.0, 'rgba(30, 62, 130, 0)');
  ctx.fillStyle = mw;
  ctx.fillRect(-w, -100, w * 2, 200);
  for (let i = 0; i < 72; i++) {
    const px = (rand() - 0.5) * w * 1.1;
    const py = (rand() - 0.5) * 96;
    const rad = 28 + rand() * 64;
    const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
    const tint = rand() > 0.5 ? 'rgba(92, 224, 255, 0.09)' : 'rgba(178, 136, 255, 0.09)';
    g.addColorStop(0, tint);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeEarthTextures() {
  const w = 512;
  const h = 256;
  const cDay = document.createElement('canvas');
  const cNight = document.createElement('canvas');
  const cClouds = document.createElement('canvas');
  cDay.width = cNight.width = cClouds.width = w;
  cDay.height = cNight.height = cClouds.height = h;

  const ctxD = cDay.getContext('2d');
  const ctxN = cNight.getContext('2d');
  const ctxC = cClouds.getContext('2d');
  const rand = mulberry32(19690720);

  const og = ctxD.createLinearGradient(0, 0, 0, h);
  og.addColorStop(0.0, '#a6dcf4');
  og.addColorStop(0.16, '#2366ad');
  og.addColorStop(0.5, '#155096');
  og.addColorStop(0.84, '#2366ad');
  og.addColorStop(1.0, '#a6dcf4');
  ctxD.fillStyle = og;
  ctxD.fillRect(0, 0, w, h);

  ctxN.fillStyle = '#000000';
  ctxN.fillRect(0, 0, w, h);

  const continents = [
    [125, 105, 48, 32, 0.3, '#4e9666'],
    [160, 142, 32, 40, -0.2, '#5ca870'],
    [260, 96, 58, 34, 0.15, '#5ca066'],
    [278, 138, 38, 44, 0.1, '#bfa672'],
    [355, 102, 65, 38, -0.15, '#549460'],
    [410, 160, 34, 24, 0.25, '#b69062']
  ];
  for (const [cx, cy, rx, ry, rot, col] of continents) {
    ctxD.save();
    ctxD.translate(cx, cy);
    ctxD.rotate(rot);
    ctxD.fillStyle = 'rgba(62, 166, 206, 0.55)';
    ctxD.beginPath();
    ctxD.ellipse(0, 0, rx * 1.12, ry * 1.12, 0, 0, Math.PI * 2);
    ctxD.fill();
    ctxD.fillStyle = col;
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const sx = Math.cos(a) * rx * (0.28 + rand() * 0.42);
      const sy = Math.sin(a) * ry * (0.28 + rand() * 0.42);
      ctxD.beginPath();
      ctxD.ellipse(sx, sy, rx * (0.32 + rand() * 0.32), ry * (0.32 + rand() * 0.32), rand(), 0, Math.PI * 2);
      ctxD.fill();
    }
    ctxD.restore();

    for (let k = 0; k < 20; k++) {
      const a = rand() * Math.PI * 2;
      const rr = (0.28 + rand() * 0.58) * rx;
      ctxN.fillStyle = `rgba(255, 212, 128, ${0.5 + rand() * 0.5})`;
      ctxN.beginPath();
      ctxN.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * (ry / rx), 0.9 + rand() * 1.1, 0, Math.PI * 2);
      ctxN.fill();
    }
  }

  ctxD.fillStyle = '#f2f7fc';
  ctxD.fillRect(0, 0, w, 16);
  ctxD.fillRect(0, h - 15, w, 15);

  ctxC.clearRect(0, 0, w, h);
  for (let i = 0; i < 150; i++) {
    const cx = rand() * w;
    const cy = 22 + rand() * (h - 44);
    const rx = 6 + rand() * 14;
    const rot = (rand() - 0.5) * 1.1;
    ctxC.save();
    ctxC.translate(cx, cy);
    ctxC.rotate(rot);
    for (let p = 0; p < 3; p++) {
      const px = (p - 1) * rx * 0.42;
      const py = (rand() - 0.5) * rx * 0.4;
      const rad = rx * (0.45 + rand() * 0.35);
      const g = ctxC.createRadialGradient(px, py, 0.5, px, py, rad);
      g.addColorStop(0, `rgba(255, 255, 255, ${0.38 + rand() * 0.42})`);
      g.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctxC.fillStyle = g;
      ctxC.beginPath();
      ctxC.arc(px, py, rad, 0, Math.PI * 2);
      ctxC.fill();
    }
    ctxC.restore();
  }

  const dayTex = new THREE.CanvasTexture(cDay);
  const nightTex = new THREE.CanvasTexture(cNight);
  const cloudTex = new THREE.CanvasTexture(cClouds);
  dayTex.colorSpace = nightTex.colorSpace = cloudTex.colorSpace = THREE.SRGBColorSpace;
  return { dayTex, nightTex, cloudTex };
}

// ============================================================================
// MATERIAL LIBRARY (BLENDER VINYL/CERAMIC + 3D FROSTED GLASSMORPHISM)
// ============================================================================

export function createMaterialLibrary(envTex = null) {
  const regolith = makeMoonRegolithPBR();
  const plaza = makeCyberPlazaPBR();
  const btcTex = makeBitcoinTexture();
  const contactTex = makeContactShadowTexture();

  const mats = {
    lunarGround: new THREE.MeshStandardMaterial({
      map: regolith.map,
      normalMap: regolith.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.02
    }),
    moonStone: new THREE.MeshStandardMaterial({
      color: 0x9aa4bc,
      normalMap: regolith.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.84,
      metalness: 0.04
    }),
    cyberPlaza: new THREE.MeshStandardMaterial({
      map: plaza.map,
      normalMap: plaza.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 0.38,
      metalness: 0.28,
      envMap: envTex,
      envMapIntensity: 0.65
    }),
    spaceSlate: new THREE.MeshStandardMaterial({
      color: 0x222a3e,
      roughness: 0.3,
      metalness: 0.38,
      envMap: envTex,
      envMapIntensity: 0.85
    }),
    clayWhite: new THREE.MeshStandardMaterial({
      color: 0xf6f8fe,
      roughness: 0.24,
      metalness: 0.08,
      envMap: envTex,
      envMapIntensity: 0.72
    }),
    suitPuffer: new THREE.MeshStandardMaterial({
      color: 0xf7f9ff,
      roughness: 0.3,
      metalness: 0.06,
      envMap: envTex,
      envMapIntensity: 0.68
    }),
    cobaltAccent: new THREE.MeshStandardMaterial({
      color: 0x2d4878,
      roughness: 0.28,
      metalness: 0.24,
      envMap: envTex,
      envMapIntensity: 0.82
    }),
    brushedAlloy: new THREE.MeshStandardMaterial({
      color: 0xd8e2f2,
      roughness: 0.16,
      metalness: 0.88,
      envMap: envTex,
      envMapIntensity: 1.35
    }),
    cyberSteel: new THREE.MeshStandardMaterial({
      color: 0xe6eefc,
      roughness: 0.22,
      metalness: 0.72,
      envMap: envTex,
      envMapIntensity: 1.55
    }),
    model3Paint: new THREE.MeshStandardMaterial({
      color: 0xfbfcff,
      roughness: 0.12,
      metalness: 0.2,
      envMap: envTex,
      envMapIntensity: 1.25
    }),
    // Signature 3D Frosted Glassmorphism!
    frostedGlass: new THREE.MeshPhysicalMaterial({
      color: 0xd6f3ff,
      emissive: 0x1b4c68,
      emissiveIntensity: 0.24,
      roughness: 0.16,
      metalness: 0.08,
      transparent: true,
      opacity: 0.38,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      depthWrite: false,
      side: THREE.DoubleSide,
      envMap: envTex,
      envMapIntensity: 1.55
    }),
    domeGlass: new THREE.MeshPhysicalMaterial({
      color: 0xc8f0ff,
      emissive: 0x123850,
      emissiveIntensity: 0.16,
      roughness: 0.05,
      metalness: 0.06,
      transparent: true,
      opacity: 0.28,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      depthWrite: false,
      envMap: envTex,
      envMapIntensity: 1.5
    }),
    carGlass: new THREE.MeshPhysicalMaterial({
      color: 0x132440,
      roughness: 0.06,
      metalness: 0.16,
      transparent: true,
      opacity: 0.78,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMap: envTex,
      envMapIntensity: 1.55
    }),
    visorGlass: new THREE.MeshPhysicalMaterial({
      color: 0x0c1932,
      roughness: 0.04,
      metalness: 0.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMap: envTex,
      envMapIntensity: 1.65
    }),
    creamInterior: new THREE.MeshStandardMaterial({
      color: 0xeae5db,
      roughness: 0.62
    }),
    bitcoinGold: new THREE.MeshStandardMaterial({
      map: btcTex,
      color: 0xffd564,
      emissive: 0x6b3e00,
      emissiveIntensity: 0.38,
      roughness: 0.15,
      metalness: 0.92,
      envMap: envTex,
      envMapIntensity: 1.45
    }),
    bitcoinRim: new THREE.MeshStandardMaterial({
      color: 0xffba2e,
      emissive: 0x6b3e00,
      emissiveIntensity: 0.3,
      roughness: 0.14,
      metalness: 0.94,
      envMap: envTex,
      envMapIntensity: 1.45
    }),
    jadeRabbitMat: new THREE.MeshStandardMaterial({
      color: 0xf7fcff,
      emissive: 0x123e4e,
      emissiveIntensity: 0.2,
      roughness: 0.2,
      metalness: 0.06,
      envMap: envTex,
      envMapIntensity: 0.85
    }),
    blushPink: new THREE.MeshStandardMaterial({
      color: 0xff9db4,
      emissive: 0x8a2c44,
      emissiveIntensity: 0.3,
      roughness: 0.55
    }),
    tireRubber: new THREE.MeshStandardMaterial({
      color: 0x1c212c,
      roughness: 0.84,
      metalness: 0.06
    }),
    brakeRed: new THREE.MeshStandardMaterial({
      color: 0xff304f,
      roughness: 0.3,
      metalness: 0.3
    }),
    glowCyan: new THREE.MeshStandardMaterial({
      color: 0xb8fbff,
      emissive: 0x4af4ff,
      emissiveIntensity: 2.1,
      roughness: 0.14
    }),
    glowMint: new THREE.MeshStandardMaterial({
      color: 0xc2ffe0,
      emissive: 0x4effa6,
      emissiveIntensity: 1.95,
      roughness: 0.14
    }),
    glowWarm: new THREE.MeshStandardMaterial({
      color: 0xfff0c8,
      emissive: 0xffc666,
      emissiveIntensity: 1.9,
      roughness: 0.16
    }),
    glowWhite: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xe6f8ff,
      emissiveIntensity: 2.3,
      roughness: 0.12
    }),
    glowCrimson: new THREE.MeshStandardMaterial({
      color: 0xffa6b8,
      emissive: 0xff365d,
      emissiveIntensity: 2.1,
      roughness: 0.14
    }),
    glowLavender: new THREE.MeshStandardMaterial({
      color: 0xe8dcff,
      emissive: 0xb48cff,
      emissiveIntensity: 2.0,
      roughness: 0.14
    }),
    crystalAqua: new THREE.MeshStandardMaterial({
      color: 0x7ef2ff,
      emissive: 0x227894,
      emissiveIntensity: 0.45,
      roughness: 0.08,
      metalness: 0.14,
      transparent: true,
      opacity: 0.78,
      envMap: envTex,
      envMapIntensity: 1.5
    }),
    crystalPink: new THREE.MeshStandardMaterial({
      color: 0xffa8d4,
      emissive: 0x7c2d5c,
      emissiveIntensity: 0.42,
      roughness: 0.08,
      metalness: 0.14,
      transparent: true,
      opacity: 0.78,
      envMap: envTex,
      envMapIntensity: 1.5
    }),
    hkFlagMat: new THREE.MeshStandardMaterial({
      map: makeHKFlagTexture(),
      roughness: 0.58,
      metalness: 0.04,
      side: THREE.DoubleSide
    }),
    contactShadowMat: new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1
    }),
    haloCyanTex: makeGlowHaloTexture('rgba(235,254,255,0.9)', 'rgba(72,242,255,0.35)'),
    haloGoldTex: makeGlowHaloTexture('rgba(255,250,215,0.92)', 'rgba(255,186,46,0.38)'),
    haloWarmTex: makeGlowHaloTexture('rgba(255,248,224,0.88)', 'rgba(255,196,102,0.32)')
  };

  const scrWorkTex = makeCuteTerminalTexture('STARSHIP // WORK', ['AAHK · IT TRAINEE 25', 'PROJECT MGMT & DATA', 'ORBITAL PAD: READY', 'STATUS: NOMINAL'], '#58f4ff');
  const scrEduTex = makeCuteTerminalTexture('CUHK // DATA LAB', ['BSC DATA SCIENCE', 'FIRST CLASS HONOURS', 'NEURAL DOME: ONLINE', 'RESEARCH: ACTIVE'], '#58ffa8');
  const scrProjTex = makeCuteTerminalTexture('CYBER LAB // BUILDS', ['APPLIED NLP & DATA', 'HACKATHON BUILDS', 'INTERACTIVE 3D WEB', 'MODE: DEPLOYED'], '#ff6884');
  const scrContTex = makeCuteTerminalTexture('STARLINK // UPLINK', ['SIGNAL LOCK: 99.9%', 'PM · DATA · PRODUCT', 'EMAIL · IN · GITHUB', 'CHANNEL: OPEN'], '#c49cff');
  mats.screenWork = new THREE.MeshStandardMaterial({ map: scrWorkTex, emissiveMap: scrWorkTex, emissive: 0xffffff, emissiveIntensity: 1.1, roughness: 0.18 });
  mats.screenEdu = new THREE.MeshStandardMaterial({ map: scrEduTex, emissiveMap: scrEduTex, emissive: 0xffffff, emissiveIntensity: 1.1, roughness: 0.18 });
  mats.screenProjects = new THREE.MeshStandardMaterial({ map: scrProjTex, emissiveMap: scrProjTex, emissive: 0xffffff, emissiveIntensity: 1.1, roughness: 0.18 });
  mats.screenContact = new THREE.MeshStandardMaterial({ map: scrContTex, emissiveMap: scrContTex, emissive: 0xffffff, emissiveIntensity: 1.1, roughness: 0.18 });

  return mats;
}

function createSoftHaloSprite(tex, scale = 1.2, opacity = 0.72) {
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(scale, scale, 1);
  return sp;
}

function addTriggerRing(group, r, colorHex) {
  const ringMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.36,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.1, r, 64), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.025;
  group.add(ring);

  const outerMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.15,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const outer = new THREE.Mesh(new THREE.RingGeometry(r + 0.08, r + 0.14, 64), outerMat);
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = 0.022;
  group.add(outer);

  return { ring, ringMat, outerMat };
}

// ============================================================================
// 1. REALISTIC-CUTE SCULPTED CRATER MOON + FROSTED GLASS & HEX PLAZA
// ============================================================================

export function createLunarBaseTerrain(mats) {
  const group = new THREE.Group();

  // Vertex-colored sculpted lunar plateau with genuine smooth craters + distant cratered mountain ring
  const groundGeo = new THREE.PlaneGeometry(78, 78, 72, 72);
  groundGeo.rotateX(-Math.PI / 2);

  const craters = [
    [0.2, -9.8, 2.35, 0.42],
    [-11.8, -0.6, 2.6, 0.46],
    [11.6, -0.5, 2.45, 0.44],
    [-0.4, 9.4, 2.7, 0.48],
    [-4.8, -11.6, 1.55, 0.28],
    [5.2, -11.2, 1.65, 0.3],
    [-11.2, 9.8, 2.1, 0.36],
    [11.0, 9.6, 2.0, 0.34],
    [-5.8, 9.8, 1.4, 0.24],
    [5.6, 9.6, 1.45, 0.25],
    [-18.0, -14.0, 4.2, 0.7],
    [18.5, -13.5, 4.0, 0.65]
  ];

  const pos = groundGeo.attributes.position;
  const vColors = new Float32Array(pos.count * 3);
  const cBase = new THREE.Color(0xd8e0f0);
  const cBowl = new THREE.Color(0x8894b6);
  const cRim = new THREE.Color(0xf2f6ff);
  const cMount = new THREE.Color(0x9ca8c6);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const ang = Math.atan2(z, x);
    let y = 0;
    tmpCol.copy(cBase);

    if (r > 13.8) {
      if (r <= 24.5) {
        const t = (r - 13.8) / 10.7;
        const smooth = t * t * (3 - 2 * t);
        y -= smooth * 2.5;
        tmpCol.lerp(cBowl, smooth * 0.45);
      } else {
        const mT = Math.min(1, (r - 24.5) / 13.5);
        const ridgeNoise =
          Math.abs(Math.sin(ang * 6.0 + 0.5)) * 2.1 +
          Math.sin(ang * 11.0) * 0.8 +
          Math.cos(ang * 3.0) * 0.65;
        y += -2.5 + Math.sin(mT * Math.PI * 0.74) * (3.3 + ridgeNoise);
        tmpCol.lerp(cMount, Math.min(1, mT * 0.7));
      }
    }

    // Check clear zones around central plaza, stations, and parked Tesla pads
    const nearPad =
      r < 4.5 ||
      Math.hypot(x - 7.6, z + 6.2) < 3.4 ||
      Math.hypot(x + 7.6, z + 6.2) < 3.4 ||
      Math.hypot(x + 7.6, z - 5.6) < 3.5 ||
      Math.hypot(x - 7.6, z - 5.6) < 3.4 ||
      Math.hypot(x + 4.8, z - 3.2) < 2.2 ||
      Math.hypot(x - 4.8, z - 2.5) < 2.2;

    if (!nearPad) {
      y += Math.sin(x * 0.48 + z * 0.34) * 0.028;
      for (const [cx, cz, cr, depth] of craters) {
        const d = Math.hypot(x - cx, z - cz) / cr;
        if (d < 1.38) {
          const bowl = Math.max(0, 1 - d * d);
          const rim = Math.exp(-Math.pow((d - 0.94) * 3.8, 2));
          y += rim * depth * 0.48 - bowl * bowl * depth;
          tmpCol.lerp(cBowl, bowl * bowl * 0.62);
          tmpCol.lerp(cRim, rim * 0.55);
        }
      }
    }

    pos.setY(i, y);
    vColors[i * 3] = tmpCol.r;
    vColors[i * 3 + 1] = tmpCol.g;
    vColors[i * 3 + 2] = tmpCol.b;
  }
  groundGeo.setAttribute('color', new THREE.BufferAttribute(vColors, 3));
  groundGeo.computeVertexNormals();

  const groundMesh = new THREE.Mesh(groundGeo, mats.lunarGround);
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  // Smooth rounded tactile lunar pebbles & translucent glass moon-crystals decorating the perimeter
  const decorRand = mulberry32(7731);
  const stoneSpots = [
    [-4.8, -8.8, 0.34], [4.6, -9.0, 0.38], [-10.2, -1.8, 0.42], [10.4, -1.6, 0.36],
    [-3.6, 8.6, 0.32], [3.8, 8.4, 0.36], [-9.4, 1.8, 0.3], [9.6, 1.6, 0.32]
  ];
  for (const [sx, sz, sr] of stoneSpots) {
    const pebble = new THREE.Mesh(new THREE.SphereGeometry(sr, 20, 14), mats.moonStone);
    pebble.scale.set(1.25, 0.58, 0.95);
    pebble.position.set(sx, sr * 0.28, sz);
    pebble.rotation.y = decorRand() * Math.PI;
    pebble.castShadow = true;
    pebble.receiveShadow = true;
    group.add(pebble);
  }

  // Glowing translucent frosted-glass moon crystals scattered near craters
  const crystalSpots = [
    [-4.0, -7.8, 0], [4.2, -7.9, 1], [-10.0, 0.8, 0], [10.1, 0.6, 1], [-3.2, 7.6, 1], [3.4, 7.6, 0]
  ];
  for (const [cx, cz, kind] of crystalSpots) {
    const cl = new THREE.Group();
    cl.position.set(cx, 0, cz);
    const mat = kind === 0 ? mats.crystalAqua : mats.crystalPink;
    for (let k = 0; k < 3; k++) {
      const h = 0.42 + k * 0.16;
      const prism = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.1 + k * 0.02, h, 6), mat);
      prism.position.set((k - 1) * 0.14, h * 0.45, (k % 2 === 0 ? 1 : -1) * 0.08);
      prism.rotation.set((k - 1) * 0.18, k * 1.1, (k - 1) * -0.22);
      cl.add(prism);
    }
    group.add(cl);
  }

  // Central Obsidian-Slate Hex Landing Plaza (r = 3.65) + Glowing Frosted Glass Rim!
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(3.65, 3.78, 0.1, 64), mats.cyberPlaza);
  plaza.position.y = 0.03;
  plaza.receiveShadow = true;
  group.add(plaza);

  const plazaRim = new THREE.Mesh(new THREE.TorusGeometry(3.74, 0.09, 16, 64), mats.clayWhite);
  plazaRim.rotation.x = Math.PI / 2;
  plazaRim.position.y = 0.04;
  plazaRim.castShadow = true;
  plazaRim.receiveShadow = true;
  group.add(plazaRim);

  const plazaGlassRing = new THREE.Mesh(new THREE.TorusGeometry(3.62, 0.038, 12, 64), mats.glowCyan);
  plazaGlassRing.rotation.x = Math.PI / 2;
  plazaGlassRing.position.y = 0.085;
  group.add(plazaGlassRing);

  // 4 Cute Rounded Glass-Lantern Cyber Bollards on plaza rim
  for (const ang of [Math.PI * 0.25, Math.PI * 0.75, -Math.PI * 0.25, -Math.PI * 0.75]) {
    const px = Math.cos(ang) * 3.88;
    const pz = Math.sin(ang) * 3.88;
    const pylon = new THREE.Group();
    pylon.position.set(px, 0, pz);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 0.36, 24), mats.spaceSlate);
    base.position.y = 0.18;
    base.castShadow = true;
    const glassBody = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.22, 24), mats.frostedGlass);
    glassBody.position.y = 0.46;
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), mats.glowWarm);
    core.position.y = 0.46;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), mats.clayWhite);
    cap.position.y = 0.56;
    pylon.add(base, glassBody, core, cap);
    group.add(pylon);
  }

  // 4 Smooth Rounded Lunar Stepping/LED Walkways radiating cleanly to all 4 stations
  const lanes = [
    [2.6, -2.1, 6.2, -5.0, mats.glowCyan],
    [-2.6, -2.1, -6.2, -5.0, mats.glowMint],
    [-2.6, 1.9, -6.0, 4.4, mats.glowCrimson],
    [2.6, 1.9, 6.0, 4.4, mats.glowLavender]
  ];
  for (const [ax, az, bx, bz, ledMat] of lanes) {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    const angle = Math.atan2(dx, dz);

    const runner = new THREE.Mesh(createRoundedBoxGeo(0.96, 0.05, len, 0.02, 3), mats.spaceSlate);
    runner.position.set((ax + bx) * 0.5, 0.022, (az + bz) * 0.5);
    runner.rotation.y = angle;
    runner.receiveShadow = true;
    group.add(runner);

    for (const s of [-0.43, 0.43]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.022, len - 0.08), ledMat);
      strip.position.set(
        (ax + bx) * 0.5 + Math.cos(angle) * s,
        0.048,
        (az + bz) * 0.5 - Math.sin(angle) * s
      );
      strip.rotation.y = angle;
      group.add(strip);
    }
  }

  return { group };
}

// ============================================================================
// 2. CUTE CHUBBY CHIBI SPACEX ASTRONAUT (ASTRO BOT × ANIMAL CROSSING VIBES!)
// ============================================================================

export function createSpaceXAstronaut(mats) {
  const root = new THREE.Group();
  const rig = new THREE.Group();
  root.add(rig);

  // Grounded soft ambient contact shadow
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), mats.contactShadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.016;
  root.add(shadow);

  // Cute chubby legs + chunky rounded lunar moon boots (~1.38m chibi total height!)
  function makeChubbyLeg(side) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.14, 0.36, 0);

    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.13, 12, 24), mats.suitPuffer);
    leg.position.y = -0.11;
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.022, 10, 24), mats.cobaltAccent);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -0.22;
    const boot = new THREE.Mesh(createRoundedBoxGeo(0.22, 0.13, 0.28, 0.055, 4), mats.spaceSlate);
    boot.position.set(0, -0.29, 0.045);
    const soleGlow = new THREE.Mesh(createRoundedBoxGeo(0.2, 0.025, 0.25, 0.01, 2), mats.glowCyan);
    soleGlow.position.set(0, -0.345, 0.045);

    hip.add(leg, cuff, boot, soleGlow);
    return hip;
  }
  const leftLeg = makeChubbyLeg(-1);
  const rightLeg = makeChubbyLeg(1);
  rig.add(leftLeg, rightLeg);

  // Plump, Chubby Quilted Puffer Space Suit Torso (ZERO ugly thin black straps!)
  const torso = new THREE.Group();
  torso.position.y = 0.56;
  rig.add(torso);

  const bodyPts = [
    new THREE.Vector2(0.01, -0.24),
    new THREE.Vector2(0.24, -0.21),
    new THREE.Vector2(0.31, -0.05),
    new THREE.Vector2(0.3, 0.11),
    new THREE.Vector2(0.23, 0.24),
    new THREE.Vector2(0.01, 0.27)
  ];
  const pufferBody = new THREE.Mesh(new THREE.LatheGeometry(bodyPts, 32), mats.suitPuffer);
  pufferBody.scale.set(1.04, 1.0, 0.94);
  torso.add(pufferBody);

  // Sleek soft cobalt-blue collar ring + rounded utility waist ring with tiny gold buckle
  const collarRing = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.045, 14, 32), mats.cobaltAccent);
  collarRing.rotation.x = Math.PI / 2;
  collarRing.position.y = 0.24;
  torso.add(collarRing);

  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.285, 0.032, 12, 32), mats.spaceSlate);
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(1.04, 0.94, 1);
  belt.position.y = -0.11;
  const buckle = new THREE.Mesh(createRoundedBoxGeo(0.095, 0.07, 0.045, 0.02, 3), mats.bitcoinRim);
  buckle.position.set(0, -0.11, 0.275);
  torso.add(belt, buckle);

  // Glowing Frosted-Glass Cyan Chest Core Medallion (clean, sleek, futuristic!)
  const coreRing = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.022, 12, 28), mats.brushedAlloy);
  coreRing.position.set(0, 0.06, 0.285);
  const coreGlass = new THREE.Mesh(new THREE.SphereGeometry(0.075, 24, 18), mats.glowCyan);
  coreGlass.scale.set(1, 1, 0.45);
  coreGlass.position.set(0, 0.06, 0.285);
  torso.add(coreRing, coreGlass);

  // Cute Pill-Shaped SpaceX Jetpack with Frosted Glass Core, Twin Nozzles & Live Cyan Thruster Flames!
  const pack = new THREE.Group();
  pack.position.set(0, 0.05, -0.28);
  torso.add(pack);
  pack.add(new THREE.Mesh(createRoundedBoxGeo(0.36, 0.38, 0.2, 0.085, 4), mats.clayWhite));
  pack.add(new THREE.Mesh(createRoundedBoxGeo(0.2, 0.2, 0.06, 0.025, 3), mats.frostedGlass).translateZ(-0.1));
  pack.add(new THREE.Mesh(new THREE.SphereGeometry(0.065, 16, 12), mats.glowCyan).translateZ(-0.08));

  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x72f8ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const flameCoreMat = new THREE.MeshBasicMaterial({
    color: 0xfff4cc,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const thrusterFlames = [];
  for (const s of [-0.1, 0.1]) {
    const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.052, 0.1, 20), mats.brushedAlloy);
    noz.position.set(s, -0.21, -0.02);
    pack.add(noz);

    const fGroup = new THREE.Group();
    fGroup.position.set(s, -0.26, -0.02);
    const outerCone = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.42, 12), flameMat);
    outerCone.rotation.x = Math.PI;
    outerCone.position.y = -0.2;
    const innerCone = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.26, 10), flameCoreMat);
    innerCone.rotation.x = Math.PI;
    innerCone.position.y = -0.13;
    fGroup.add(outerCone, innerCone);
    fGroup.visible = false;
    pack.add(fGroup);
    thrusterFlames.push(fGroup);
  }

  // Adorable Chubby Stubby Arms & Rounded Mittens
  function makeChubbyArm(side) {
    const sh = new THREE.Group();
    sh.position.set(side * 0.31, 0.14, 0);
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.084, 0.16, 12, 24), mats.suitPuffer);
    sleeve.position.set(side * 0.03, -0.1, 0);
    sleeve.rotation.z = side * 0.28;
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.02, 10, 20), mats.cobaltAccent);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.set(side * 0.068, -0.19, 0.01);
    const mitten = new THREE.Mesh(new THREE.SphereGeometry(0.092, 22, 16), mats.spaceSlate);
    mitten.scale.set(0.95, 1.0, 1.05);
    mitten.position.set(side * 0.082, -0.25, 0.02);
    sh.add(sleeve, cuff, mitten);
    return sh;
  }
  const leftArm = makeChubbyArm(-1);
  const rightArm = makeChubbyArm(1);
  torso.add(leftArm, rightArm);

  // Oversized Cute Rounded Helmet (Astro Bot × SpaceX Chibi Head!)
  const head = new THREE.Group();
  head.position.set(0, 0.56, 0);
  torso.add(head);

  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.355, 36, 28), mats.clayWhite);
  shell.scale.set(1.06, 0.98, 1.02);
  head.add(shell);

  // Wide Glossy Curved Dark-Sapphire Glass Visor Screen!
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.335, 36, 28), mats.visorGlass);
  visor.scale.set(0.96, 0.82, 0.92);
  visor.position.set(0, -0.01, 0.088);
  head.add(visor);

  // Cute Glowing Cyan Expressive Eyes (Blink + Happy Arc!)
  const eyeGroup = new THREE.Group();
  eyeGroup.position.set(0, 0.01, 0.39);
  head.add(eyeGroup);

  const leftEye = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.042, 8, 16), mats.glowCyan);
  leftEye.position.set(-0.11, 0.01, -0.015);
  leftEye.rotation.y = -0.24;
  const rightEye = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.042, 8, 16), mats.glowCyan);
  rightEye.position.set(0.11, 0.01, -0.015);
  rightEye.rotation.y = 0.24;
  // Subtle cute blush LED dots below eyes
  const leftBlush = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 10), mats.blushPink);
  leftBlush.scale.set(1.4, 0.65, 0.4);
  leftBlush.position.set(-0.17, -0.048, -0.035);
  const rightBlush = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 10), mats.blushPink);
  rightBlush.scale.set(1.4, 0.65, 0.4);
  rightBlush.position.set(0.17, -0.048, -0.035);
  eyeGroup.add(leftEye, rightEye, leftBlush, rightBlush);

  // Cute Rounded Ear-Comms Pods with Glowing Cyan Rings + Little Antenna!
  for (const s of [-1, 1]) {
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.115, 0.085, 24), mats.cobaltAccent);
    pod.rotation.z = Math.PI / 2;
    pod.position.set(s * 0.365, -0.01, -0.01);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.015, 10, 24), mats.glowCyan);
    ring.rotation.y = Math.PI / 2;
    ring.position.set(s * 0.408, -0.01, -0.01);
    head.add(pod, ring);
  }
  const antStem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.18, 12), mats.brushedAlloy);
  antStem.position.set(0, 0.4, -0.04);
  const antBall = new THREE.Mesh(new THREE.SphereGeometry(0.048, 18, 14), mats.glowCyan);
  antBall.position.set(0, 0.51, -0.04);
  head.add(antStem, antBall);

  setShadows(root, true, true);
  shadow.castShadow = false;
  shadow.receiveShadow = false;
  for (const fg of thrusterFlames) {
    fg.traverse((c) => { c.castShadow = false; c.receiveShadow = false; });
  }

  let walkPhase = 0;
  let totalT = 0;
  function animate(dt, speedRatio, jumpY = 0, jetBoost = 0) {
    totalT += dt;
    const airborne = jumpY > 0.03;
    const moving = speedRatio > 0.04;
    if (moving) {
      walkPhase += dt * (8.5 + speedRatio * 5.2);
    } else {
      walkPhase += dt * 2.1;
    }
    const swing = !airborne && moving ? Math.min(0.75, speedRatio * 0.65) : 0;
    const s = Math.sin(walkPhase);

    if (airborne) {
      // Adorable floaty Astro-Bot Moon Jump pose!
      leftLeg.rotation.x = THREE.MathUtils.lerp(leftLeg.rotation.x, -0.42, Math.min(1, dt * 12));
      rightLeg.rotation.x = THREE.MathUtils.lerp(rightLeg.rotation.x, 0.35, Math.min(1, dt * 12));
      leftArm.rotation.z = THREE.MathUtils.lerp(leftArm.rotation.z, -1.05, Math.min(1, dt * 12));
      rightArm.rotation.z = THREE.MathUtils.lerp(rightArm.rotation.z, 1.05, Math.min(1, dt * 12));
      leftArm.rotation.x = THREE.MathUtils.lerp(leftArm.rotation.x, -0.35, Math.min(1, dt * 12));
      rightArm.rotation.x = THREE.MathUtils.lerp(rightArm.rotation.x, -0.35, Math.min(1, dt * 12));
      rig.position.y = jumpY;
      rig.rotation.z = THREE.MathUtils.lerp(rig.rotation.z, 0, Math.min(1, dt * 10));
      rig.rotation.x = THREE.MathUtils.lerp(rig.rotation.x, moving ? 0.14 : -0.05, Math.min(1, dt * 10));
    } else {
      leftLeg.rotation.x = s * swing;
      rightLeg.rotation.x = -s * swing;
      leftArm.rotation.x = -s * swing * 0.85;
      rightArm.rotation.x = s * swing * 0.85;
      leftArm.rotation.z = THREE.MathUtils.lerp(leftArm.rotation.z, 0, Math.min(1, dt * 14));
      rightArm.rotation.z = THREE.MathUtils.lerp(rightArm.rotation.z, 0, Math.min(1, dt * 14));
      // Adorable Animal Crossing / Astro Bot waddle bounce!
      rig.position.y = moving ? Math.abs(Math.cos(walkPhase)) * 0.095 : Math.sin(walkPhase) * 0.02;
      rig.rotation.z = moving ? s * 0.075 : Math.sin(walkPhase * 0.5) * 0.015;
      rig.rotation.x = THREE.MathUtils.lerp(rig.rotation.x, speedRatio > 1.15 ? 0.14 : 0, Math.min(1, dt * 10));
    }

    // Contact shadow stays grounded and softens nicely with jump altitude
    shadow.scale.setScalar(Math.max(0.45, 1.0 - jumpY * 0.28));
    head.rotation.y = moving ? s * 0.08 : Math.sin(totalT * 0.85) * 0.14;

    // Live Twin Jetpack Thruster Flames on Jump or Shift Dash!
    const thrust = Math.max(jetBoost, airborne ? 0.95 : speedRatio > 1.18 ? 0.55 : 0);
    const activeFlame = thrust > 0.05;
    flameMat.opacity = activeFlame ? Math.min(0.92, thrust * 0.88) : 0;
    flameCoreMat.opacity = activeFlame ? Math.min(0.98, thrust * 0.95) : 0;
    const flicker = 0.86 + Math.sin(totalT * 46) * 0.18;
    for (const fg of thrusterFlames) {
      fg.visible = activeFlame;
      if (activeFlame) {
        fg.scale.set(0.75 + thrust * 0.35, (0.45 + thrust * 0.95) * flicker, 0.75 + thrust * 0.35);
      }
    }

    // Periodic cute blink!
    const blinkCycle = totalT % 3.8;
    const blinkScale = blinkCycle > 3.64 ? 0.14 : 1.0;
    leftEye.scale.y = rightEye.scale.y = blinkScale;
  }

  return { group: root, animate };
}

// ============================================================================
// 3. ULTRA-CUTE CHINESE JADE MOON RABBIT (玉兔) WITH LOW-G HOPS
// ============================================================================

export function createMoonRabbit(mats) {
  const root = new THREE.Group();
  const rig = new THREE.Group();
  root.add(rig);

  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.84), mats.contactShadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;
  root.add(shadow);

  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x58f4ff,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const dustRing = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.29, 32), ringMat);
  dustRing.rotation.x = -Math.PI / 2;
  dustRing.position.y = 0.022;
  root.add(dustRing);

  // Plump chubby bunny body
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.26, 32, 24), mats.jadeRabbitMat);
  body.scale.set(0.98, 0.96, 1.15);
  body.position.set(0, 0.25, -0.02);
  rig.add(body);

  // Translucent frosted-glass jade collar + tiny gold charm
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.02, 12, 28), mats.glowCyan);
  collar.rotation.x = Math.PI * 0.38;
  collar.position.set(0, 0.38, 0.12);
  const bell = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 12), mats.bitcoinRim);
  bell.position.set(0, 0.31, 0.27);
  rig.add(collar, bell);

  // Oversized cute chubby bunny head with blush cheeks & sparkle eyes
  const head = new THREE.Group();
  head.position.set(0, 0.49, 0.16);
  rig.add(head);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.21, 32, 24), mats.jadeRabbitMat);
  cranium.scale.set(1.08, 0.96, 1.02);
  head.add(cranium);

  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 18, 14), mats.visorGlass);
    eye.position.set(s * 0.092, 0.035, 0.178);
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.011, 12, 8), mats.glowWhite);
    spark.position.set(s * 0.099, 0.046, 0.205);
    const blush = new THREE.Mesh(new THREE.SphereGeometry(0.032, 14, 10), mats.blushPink);
    blush.scale.set(1.3, 0.65, 0.45);
    blush.position.set(s * 0.135, -0.022, 0.155);
    head.add(eye, spark, blush);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.022, 14, 10), mats.blushPink);
  nose.scale.set(1.2, 0.85, 0.8);
  nose.position.set(0, 0.0, 0.212);
  head.add(nose);

  // Tall velvety bunny ears with glowing translucent cyan inner aura
  const ears = [];
  for (const s of [-1, 1]) {
    const earPivot = new THREE.Group();
    earPivot.position.set(s * 0.085, 0.15, -0.02);
    earPivot.rotation.set(-0.2, 0, s * -0.22);
    const outerEar = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.26, 12, 20), mats.jadeRabbitMat);
    outerEar.scale.set(1.0, 1.0, 0.58);
    outerEar.position.y = 0.15;
    const innerEar = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.19, 8, 16), mats.glowCyan);
    innerEar.position.set(0, 0.15, 0.024);
    earPivot.add(outerEar, innerEar);
    head.add(earPivot);
    ears.push(earPivot);
  }

  // Fluffy cotton tail + chubby paws
  const tail = new THREE.Mesh(new THREE.SphereGeometry(0.105, 22, 16), mats.jadeRabbitMat);
  tail.position.set(0, 0.2, -0.28);
  rig.add(tail);

  for (const s of [-1, 1]) {
    const haunch = new THREE.Mesh(new THREE.SphereGeometry(0.13, 22, 16), mats.jadeRabbitMat);
    haunch.scale.set(0.8, 1.0, 1.25);
    haunch.position.set(s * 0.19, 0.15, -0.06);
    const foot = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.11, 10, 16), mats.jadeRabbitMat);
    foot.rotation.x = Math.PI / 2;
    foot.position.set(s * 0.18, 0.045, 0.04);
    const paw = new THREE.Mesh(new THREE.SphereGeometry(0.052, 16, 12), mats.jadeRabbitMat);
    paw.position.set(s * 0.1, 0.12, 0.21);
    rig.add(haunch, foot, paw);
  }

  setShadows(root, true, true);
  shadow.castShadow = false;
  shadow.receiveShadow = false;
  dustRing.castShadow = false;
  dustRing.receiveShadow = false;

  const tmpNext = new THREE.Vector3();
  const avoidList = [
    [-2.45, -1.8, 1.38],
    [2.45, -1.75, 1.38],
    [-4.55, 2.25, 2.15],
    [4.65, 2.15, 2.15],
    [0, 1.1, 1.05]
  ];
  function orbitPoint(theta, out) {
    let x = Math.cos(theta) * 2.25;
    let z = 0.05 + Math.sin(theta) * 1.9;
    for (const [ax, az, minR] of avoidList) {
      const dx = x - ax;
      const dz = z - az;
      const d = Math.hypot(dx, dz);
      if (d < minR && d > 0.001) {
        const push = (minR - d) / d;
        x += dx * push;
        z += dz * push;
      }
    }
    out.set(x, 0, z);
  }

  let flipTimer = 0;
  function triggerFlip() {
    flipTimer = 1.15;
  }

  function update(t, dt = 0.016) {
    const theta = t * 0.26;
    orbitPoint(theta, root.position);
    orbitPoint(theta + 0.05, tmpNext);
    root.lookAt(tmpNext.x, 0, tmpNext.z);

    if (flipTimer > 0) {
      flipTimer = Math.max(0, flipTimer - dt);
      const fp = 1 - flipTimer / 1.15;
      const flipH = Math.sin(fp * Math.PI) * 1.65;
      rig.position.y = flipH;
      rig.rotation.x = fp * Math.PI * 2;
      shadow.scale.setScalar(Math.max(0.35, 1.0 - flipH * 0.35));
      for (const ear of ears) ear.rotation.x = -0.2 - Math.sin(fp * Math.PI) * 0.55;
      dustRing.scale.setScalar(1.0 + fp * 2.2);
      ringMat.opacity = Math.sin(fp * Math.PI) * 0.72;
      return;
    }

    const hopCycle = (t * 1.45) % 1;
    const hopHeight = 4 * hopCycle * (1 - hopCycle) * 0.78;
    rig.position.y = hopHeight;
    rig.rotation.x = (0.5 - hopCycle) * 0.34;
    shadow.scale.setScalar(Math.max(0.55, 1.0 - hopHeight * 0.42));

    for (const ear of ears) {
      ear.rotation.x = -0.2 - Math.sin(hopCycle * Math.PI) * 0.34;
    }

    if (hopCycle < 0.28) {
      const p = hopCycle / 0.28;
      dustRing.scale.setScalar(0.85 + p * 1.65);
      ringMat.opacity = (1 - p) * 0.58;
    } else {
      ringMat.opacity = 0;
    }
  }

  return { group: root, update, triggerFlip };
}

// ============================================================================
// 4. CUTE STYLIZED TESLA MODEL 3 (TRUE 3D DOUBLE-CURVED CHORO-Q LOFTED BODY!)
// ============================================================================

export function createTeslaModel3(mats) {
  const g = new THREE.Group();

  // Frosted-Glass Rim Charging Bay Pad
  const pad = new THREE.Mesh(createRoundedBoxGeo(2.65, 0.055, 3.45, 0.025, 3), mats.spaceSlate);
  pad.position.set(0.22, 0.028, 0);
  const padGlow = new THREE.Mesh(createRoundedBoxGeo(2.74, 0.02, 3.54, 0.015, 2), mats.glowCyan);
  padGlow.position.set(0.22, 0.012, 0);
  g.add(pad, padGlow);

  const car = new THREE.Group();
  car.position.x = -0.18;
  g.add(car);

  const carShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 3.0), mats.contactShadowMat);
  carShadow.rotation.x = -Math.PI / 2;
  carShadow.position.y = 0.06;
  car.add(carShadow);

  // True 3D double-curved sculpted lower body (real tapered nose, plump fenders, pinched cabin waist!)
  const bodyStations = [
    { z: -1.32, pts: makeCarRing(0.32, 0.56, 0.66, 0.54, 0.62, 0.52, 2) }, // rear bumper
    { z: -1.16, pts: makeCarRing(0.24, 0.58, 0.72, 0.68, 0.78, 0.68, 2) }, // rear ducktail trunk
    { z: -0.78, pts: makeCarRing(0.22, 0.56, 0.72, 0.74, 0.84, 0.74, 2) }, // rear fender haunch
    { z: -0.05, pts: makeCarRing(0.22, 0.54, 0.68, 0.72, 0.81, 0.73, 2) }, // sculpted door waist
    { z: 0.68, pts: makeCarRing(0.22, 0.54, 0.67, 0.73, 0.82, 0.72, 2) },  // front fender
    { z: 1.15, pts: makeCarRing(0.25, 0.48, 0.57, 0.64, 0.74, 0.62, 2) },  // sloping Highland hood
    { z: 1.38, pts: makeCarRing(0.29, 0.42, 0.47, 0.46, 0.54, 0.42, 2) }   // sleek curved front nose
  ];
  const bodyMesh = new THREE.Mesh(createLoftedMeshGeo(bodyStations, false), mats.model3Paint);
  car.add(bodyMesh);

  // True 3D Tapered Panoramic Glass Greenhouse (inward tumblehome — NOT flat walls!)
  const cabinStations = [
    { z: -0.96, pts: makeCarRing(0.66, 0.73, 0.77, 0.56, 0.52, 0.44, 2) },
    { z: -0.58, pts: makeCarRing(0.64, 0.86, 1.06, 0.68, 0.62, 0.48, 2) },
    { z: 0.08, pts: makeCarRing(0.62, 0.88, 1.11, 0.7, 0.63, 0.5, 2) },
    { z: 0.54, pts: makeCarRing(0.61, 0.8, 0.96, 0.67, 0.6, 0.48, 2) },
    { z: 0.82, pts: makeCarRing(0.6, 0.65, 0.68, 0.58, 0.54, 0.46, 2) }
  ];
  const cabinGlass = new THREE.Mesh(createLoftedMeshGeo(cabinStations, false), mats.carGlass);
  car.add(cabinGlass);

  // Visible Cozy Interior (Sleek Rounded Cream Seats + Glowing Mini Tesla Center Screen!)
  for (const sx of [-0.22, 0.22]) {
    const seat = new THREE.Mesh(createRoundedBoxGeo(0.24, 0.24, 0.14, 0.06, 3), mats.creamInterior);
    seat.position.set(sx, 0.73, -0.08);
    seat.rotation.x = -0.22;
    car.add(seat);
  }
  const miniScreen = new THREE.Mesh(createRoundedBoxGeo(0.2, 0.12, 0.03, 0.01, 2), mats.glowCyan);
  miniScreen.position.set(0, 0.72, 0.42);
  car.add(miniScreen);

  // Sleek Curved White Side Roof Arches
  for (const s of [-1, 1]) {
    const archCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.62, 0.66, 0.76),
      new THREE.Vector3(s * 0.53, 1.04, 0.16),
      new THREE.Vector3(s * 0.52, 1.04, -0.5),
      new THREE.Vector3(s * 0.58, 0.69, -0.94)
    ]);
    car.add(new THREE.Mesh(new THREE.TubeGeometry(archCurve, 22, 0.032, 10, false), mats.model3Paint));

    // Cute rounded side mirrors
    const mirror = new THREE.Mesh(new THREE.SphereGeometry(0.072, 16, 12), mats.model3Paint);
    mirror.scale.set(1.25, 0.72, 0.9);
    mirror.position.set(s * 0.82, 0.72, 0.46);
    car.add(mirror);
  }

  // Cute Highland LED Headlights + Soft Glow Halos (+Z) & Rear Crimson Tailbar (-Z)
  const m3HeadMat = mats.glowWhite.clone();
  const m3TailMat = mats.glowCrimson.clone();
  const m3Halos = [];
  for (const s of [-0.46, 0.46]) {
    const hl = new THREE.Mesh(createRoundedBoxGeo(0.28, 0.06, 0.06, 0.02, 2), m3HeadMat);
    hl.position.set(s, 0.48, 1.32);
    hl.rotation.y = s * -0.35;
    car.add(hl);
    const halo = createSoftHaloSprite(mats.haloCyanTex, 0.68, 0.55);
    halo.position.set(s, 0.48, 1.39);
    car.add(halo);
    m3Halos.push(halo);

    const tl = new THREE.Mesh(createRoundedBoxGeo(0.32, 0.065, 0.05, 0.02, 2), m3TailMat);
    tl.position.set(s, 0.62, -1.28);
    car.add(tl);
  }

  // 4 Chunky Cute Rounded Tires + Multi-Spoke Alloy Wheels + Red Brake Calipers
  for (const sx of [-0.74, 0.74]) {
    for (const wz of [-0.82, 0.82]) {
      const wheel = new THREE.Group();
      wheel.position.set(sx, 0.28, wz);
      const tire = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.095, 16, 32), mats.tireRubber);
      tire.rotation.y = Math.PI / 2;
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.175, 0.14, 24).rotateZ(Math.PI / 2), mats.brushedAlloy);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.165, 16).rotateZ(Math.PI / 2), mats.spaceSlate);
      const caliper = new THREE.Mesh(createRoundedBoxGeo(0.08, 0.11, 0.09, 0.02, 2), mats.brakeRed);
      caliper.position.set(sx > 0 ? 0.03 : -0.03, 0.03, -0.06);
      wheel.add(tire, rim, hub, caliper);
      car.add(wheel);
    }
  }

  // Cute Rounded Glass-Trimmed Tesla V4 Supercharger Pod!
  const sc = new THREE.Group();
  sc.position.set(1.12, 0.05, -0.68);
  g.add(sc);
  sc.add(new THREE.Mesh(createRoundedBoxGeo(0.42, 1.48, 0.28, 0.09, 4), mats.clayWhite).translateY(0.74));
  sc.add(new THREE.Mesh(createRoundedBoxGeo(0.26, 1.08, 0.3, 0.05, 3), mats.spaceSlate).translateY(0.76));
  sc.add(new THREE.Mesh(createRoundedBoxGeo(0.08, 0.62, 0.03, 0.02, 2), m3TailMat).translateY(0.92).translateZ(0.155));
  const cable = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.14, 1.05, 0.08),
    new THREE.Vector3(-0.4, 0.56, 0.04),
    new THREE.Vector3(-0.62, 0.52, -0.08)
  ]);
  sc.add(new THREE.Mesh(new THREE.TubeGeometry(cable, 16, 0.022, 10, false), mats.spaceSlate));

  let m3ShowT = 0;
  g.userData.triggerLightShow = () => { m3ShowT = 2.4; };
  g.userData.updateLightShow = (dt, t) => {
    if (m3ShowT > 0) {
      m3ShowT = Math.max(0, m3ShowT - dt);
      const pulse = 0.5 + 0.5 * Math.sin(t * 22);
      m3HeadMat.emissiveIntensity = 1.6 + pulse * 3.2;
      m3TailMat.emissiveIntensity = 1.5 + (1 - pulse) * 3.0;
      for (const h of m3Halos) h.scale.setScalar(0.68 + pulse * 0.55);
    } else {
      m3HeadMat.emissiveIntensity = 2.3;
      m3TailMat.emissiveIntensity = 2.1;
      for (const h of m3Halos) h.scale.setScalar(0.68);
    }
  };

  setShadows(g, true, true);
  carShadow.castShadow = false;
  carShadow.receiveShadow = false;
  return g;
}

// ============================================================================
// 5. CUTE STYLIZED TESLA CYBERTRUCK (TAPERED 3D LOFTED STAINLESS EXOSKELETON!)
// ============================================================================

export function createTeslaCybertruck(mats) {
  const g = new THREE.Group();

  const bayMat = new THREE.MeshBasicMaterial({ color: 0x54f2ff, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });
  const bay = new THREE.Mesh(new THREE.RingGeometry(1.68, 1.76, 48), bayMat);
  bay.rotation.x = -Math.PI / 2;
  bay.position.y = 0.022;
  g.add(bay);

  const carShadow = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 3.3), mats.contactShadowMat);
  carShadow.rotation.x = -Math.PI / 2;
  carShadow.position.y = 0.016;
  g.add(carShadow);

  // True 3D Trapezoidal Cross-Section Helper (wider body tapering cleanly to sleek cyber apex!)
  function makeCyberRing(yBot, yBelt, yTop, wBot, wBelt, wTop) {
    return [
      [-wBot, yBot],
      [wBot, yBot],
      [wBelt, yBelt],
      [wTop, yTop],
      [-wTop, yTop],
      [-wBelt, yBelt]
    ];
  }

  // Sculpted Cybertruck Stainless Exoskeleton (flat-shaded gleaming origami planes!)
  const truckStations = [
    { z: -1.48, pts: makeCyberRing(0.38, 0.88, 0.96, 0.68, 0.78, 0.66) }, // tailgate
    { z: -0.92, pts: makeCyberRing(0.32, 0.9, 1.12, 0.72, 0.82, 0.62) },  // sloped vault bed
    { z: -0.06, pts: makeCyberRing(0.3, 0.88, 1.32, 0.73, 0.83, 0.58) },  // iconic triangular roof apex!
    { z: 0.76, pts: makeCyberRing(0.31, 0.82, 0.96, 0.72, 0.81, 0.64) },  // base of raked windshield
    { z: 1.44, pts: makeCyberRing(0.35, 0.68, 0.74, 0.64, 0.74, 0.64) }   // sharp cyber nose
  ];
  const hull = new THREE.Mesh(createLoftedMeshGeo(truckStations, true), mats.cyberSteel);
  g.add(hull);

  // Matte-Slate Lower Skid Bumper & Iconic Trapezoidal Wheel Arch Flares
  g.add(new THREE.Mesh(createRoundedBoxGeo(1.5, 0.16, 2.94, 0.03, 3), mats.spaceSlate).translateY(0.34));
  for (const sx of [-0.79, 0.79]) {
    for (const wz of [-0.88, 0.86]) {
      const flare = new THREE.Mesh(createRoundedBoxGeo(0.18, 0.13, 0.78, 0.025, 3), mats.spaceSlate);
      flare.position.set(sx, 0.58, wz);
      g.add(flare);
    }
  }

  // Flush Armored Tinted Cabin Glass Canopy (sits cleanly over upper cab slope & panoramic windshield!)
  const winStations = [
    { z: -0.84, pts: makeCyberRing(0.92, 0.96, 1.125, 0.8, 0.815, 0.625) },
    { z: -0.06, pts: makeCyberRing(0.89, 0.94, 1.335, 0.82, 0.845, 0.595) },
    { z: 0.76, pts: makeCyberRing(0.83, 0.86, 0.975, 0.8, 0.825, 0.65) }
  ];
  const cabinGlass = new THREE.Mesh(createLoftedMeshGeo(winStations, true), mats.carGlass);
  g.add(cabinGlass);

  // Blazing Full-Width White Front Lightbar (+Z) with Soft Halo + Crimson Rear Bar (-Z)
  const ctHeadMat = mats.glowWhite.clone();
  const ctUnderMat = mats.glowCyan.clone();
  const frontBar = new THREE.Mesh(createRoundedBoxGeo(1.44, 0.065, 0.05, 0.015, 2), ctHeadMat);
  frontBar.position.set(0, 0.71, 1.46);
  const rearBar = new THREE.Mesh(createRoundedBoxGeo(1.4, 0.06, 0.05, 0.015, 2), mats.glowCrimson);
  rearBar.position.set(0, 0.92, -1.49);
  const underGlow = new THREE.Mesh(createRoundedBoxGeo(1.24, 0.024, 2.35, 0.008, 2), ctUnderMat);
  underGlow.position.y = 0.24;
  g.add(frontBar, rearBar, underGlow);

  const ctHalos = [];
  for (const sx of [-0.52, 0.52]) {
    const h = createSoftHaloSprite(mats.haloCyanTex, 0.75, 0.5);
    h.position.set(sx, 0.71, 1.54);
    g.add(h);
    ctHalos.push(h);
  }

  // 4 Chunky Oversized Off-Road Cyber Wheels + Geometric 7-Spoke Aero Covers
  for (const sx of [-0.78, 0.78]) {
    for (const wz of [-0.88, 0.86]) {
      const wheel = new THREE.Group();
      wheel.position.set(sx, 0.34, wz);
      const tire = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.115, 16, 32), mats.tireRubber);
      tire.rotation.y = Math.PI / 2;
      const cover = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.18, 7).rotateZ(Math.PI / 2), mats.spaceSlate);
      const centerCap = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.21, 7).rotateZ(Math.PI / 2), mats.brushedAlloy);
      wheel.add(tire, cover, centerCap);
      g.add(wheel);
    }
  }

  let ctShowT = 0;
  g.userData.triggerLightShow = () => { ctShowT = 2.4; };
  g.userData.updateLightShow = (dt, t) => {
    if (ctShowT > 0) {
      ctShowT = Math.max(0, ctShowT - dt);
      const pulse = 0.5 + 0.5 * Math.sin(t * 24);
      ctHeadMat.emissiveIntensity = 1.6 + pulse * 3.6;
      ctUnderMat.emissiveIntensity = 1.8 + (1 - pulse) * 3.0;
      bayMat.opacity = 0.45 + pulse * 0.48;
      bay.scale.setScalar(1.0 + pulse * 0.08);
      for (const h of ctHalos) h.scale.setScalar(0.75 + pulse * 0.65);
    } else {
      ctHeadMat.emissiveIntensity = 2.3;
      ctUnderMat.emissiveIntensity = 2.1;
      bayMat.opacity = 0.45;
      bay.scale.setScalar(1.0);
      for (const h of ctHalos) h.scale.setScalar(0.75);
    }
  };

  setShadows(g, true, true);
  bay.castShadow = false;
  carShadow.castShadow = false;
  carShadow.receiveShadow = false;
  return g;
}

// ============================================================================
// 6. HERO TESLA OPTIMUS GEN 2 (SHOWPIECE HUMANOID ROBOT + FLOATING HOLOGRAM!)
// ============================================================================

export function createTeslaOptimus(mats) {
  const g = new THREE.Group();

  // Illuminated Frosted-Glass Cyber Showcase Pedestal
  const stageBase = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.78, 0.11, 44), mats.spaceSlate);
  stageBase.position.y = 0.055;
  const stageTop = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.64, 0.03, 44), mats.brushedAlloy);
  stageTop.position.y = 0.115;
  const outerLedMat = mats.glowCyan.clone();
  const outerLed = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.024, 12, 48), outerLedMat);
  outerLed.rotation.x = Math.PI / 2;
  outerLed.position.y = 0.115;
  const innerLed = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.015, 10, 44), mats.glowWhite);
  innerLed.rotation.x = Math.PI / 2;
  innerLed.position.y = 0.132;
  const glassCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.65, 0.65, 0.22, 44, 1, true),
    mats.frostedGlass
  );
  glassCollar.position.y = 0.21;
  const stageHalo = createSoftHaloSprite(mats.haloCyanTex, 2.2, 0.42);
  stageHalo.position.y = 0.18;
  g.add(stageBase, stageTop, outerLed, innerLed, glassCollar, stageHalo);

  // Main Articulated Optimus Gen 2 Rig (~1.72m hero showcase scale above stage!)
  const rig = new THREE.Group();
  rig.position.y = 0.13;
  g.add(rig);

  // Helper: Articulated 5-Finger Gen-2 Cybernetic Hand
  function makeOptimusHand(side) {
    const hand = new THREE.Group();
    const palm = new THREE.Mesh(createRoundedBoxGeo(0.088, 0.11, 0.048, 0.018, 3), mats.spaceSlate);
    palm.position.y = -0.045;
    const backPlate = new THREE.Mesh(createRoundedBoxGeo(0.082, 0.085, 0.024, 0.012, 2), mats.clayWhite);
    backPlate.position.set(0, -0.042, -0.02);
    const wristServo = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.045, 16), mats.brushedAlloy);
    hand.add(wristServo, palm, backPlate);

    // 4 sculpted articulated fingers with gold/alloy knuckle joints
    for (let f = 0; f < 4; f++) {
      const fx = (-0.03 + f * 0.02) * side;
      const len = f === 1 || f === 2 ? 0.072 : 0.06;
      const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.0085, len, 6, 10), mats.spaceSlate);
      finger.position.set(fx, -0.115 - len * 0.25, 0.006);
      finger.rotation.x = 0.16;
      const knuckle = new THREE.Mesh(new THREE.SphereGeometry(0.01, 8, 8), mats.bitcoinRim);
      knuckle.position.set(fx, -0.095, 0.004);
      hand.add(finger, knuckle);
    }
    // Opposable thumb
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.0095, 0.048, 6, 10), mats.spaceSlate);
    thumb.position.set(-side * 0.052, -0.068, 0.022);
    thumb.rotation.set(0.28, 0, side * 0.62);
    hand.add(thumb);
    return hand;
  }

  // Sculpted Optimus Gen-2 Humanoid Legs (Pearl-White Armor Shells over Obsidian Mechanical Joints!)
  for (const s of [-1, 1]) {
    const legGroup = new THREE.Group();
    legGroup.position.set(s * 0.155, 0, 0);
    rig.add(legGroup);

    // Gen-2 Flat Articulated Sensor Foot + White Toe Cap + Glowing Cyan Sole Accent
    const footSole = new THREE.Mesh(createRoundedBoxGeo(0.145, 0.055, 0.25, 0.022, 3), mats.spaceSlate);
    footSole.position.set(0, 0.03, 0.045);
    const toeArmor = new THREE.Mesh(createRoundedBoxGeo(0.132, 0.048, 0.14, 0.02, 3), mats.clayWhite);
    toeArmor.position.set(0, 0.065, 0.08);
    const soleGlow = new THREE.Mesh(createRoundedBoxGeo(0.12, 0.016, 0.21, 0.006, 2), mats.glowCyan);
    soleGlow.position.set(0, 0.009, 0.045);
    const anklePiston = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.1, 16), mats.brushedAlloy);
    anklePiston.position.set(0, 0.105, -0.01);

    // Lower Shin (Obsidian inner shaft + Sleek tapered pearl-white front shin armor)
    const shinCore = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.038, 0.34, 18), mats.spaceSlate);
    shinCore.position.set(0, 0.28, -0.005);
    const shinPlate = new THREE.Mesh(new THREE.CapsuleGeometry(0.064, 0.23, 12, 22), mats.clayWhite);
    shinPlate.scale.set(0.95, 1.0, 1.08);
    shinPlate.position.set(0, 0.29, 0.015);

    // Exposed Obsidian Mechanical Knee Joint + Brushed-Alloy Rotary Cap
    const kneeJoint = new THREE.Mesh(new THREE.SphereGeometry(0.064, 18, 14), mats.spaceSlate);
    kneeJoint.position.set(0, 0.46, 0.005);
    const kneeCap = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.135, 16).rotateZ(Math.PI / 2), mats.brushedAlloy);
    kneeCap.position.set(0, 0.46, 0.005);

    // Sculpted Athletic Upper Thigh Armor (Broad white quad shell over black inner core)
    const thighCore = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.054, 0.34, 18), mats.spaceSlate);
    thighCore.position.set(0, 0.65, 0);
    const thighArmor = new THREE.Mesh(new THREE.CapsuleGeometry(0.082, 0.23, 12, 24), mats.clayWhite);
    thighArmor.scale.set(1.02, 1.0, 1.1);
    thighArmor.position.set(0, 0.66, 0.012);

    legGroup.add(footSole, toeArmor, soleGlow, anklePiston, shinCore, shinPlate, kneeJoint, kneeCap, thighCore, thighArmor);
  }

  // Pelvis & Iconic Tapered Matte-Obsidian Mechanical Wasp-Waist + Twin Spine Pistons!
  const pelvis = new THREE.Mesh(createRoundedBoxGeo(0.38, 0.14, 0.24, 0.05, 4), mats.spaceSlate);
  pelvis.position.y = 0.84;
  const hipTrim = new THREE.Mesh(createRoundedBoxGeo(0.32, 0.085, 0.255, 0.035, 3), mats.clayWhite);
  hipTrim.position.set(0, 0.85, 0.01);
  rig.add(pelvis, hipTrim);

  const upperBody = new THREE.Group();
  upperBody.position.y = 0.94;
  rig.add(upperBody);

  // Tapered Mechanical Obsidian Waist Core + Twin Hydraulic Alloy Pistons
  const waistCore = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.125, 0.22, 24), mats.spaceSlate);
  waistCore.scale.set(1.12, 1.0, 0.85);
  waistCore.position.y = 0.07;
  upperBody.add(waistCore);
  for (const s of [-0.11, 0.11]) {
    const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.22, 12), mats.brushedAlloy);
    piston.position.set(s, 0.08, 0.06);
    piston.rotation.z = s * -0.45;
    upperBody.add(piston);
  }

  // Sculpted Athletic Tesla Optimus Gen-2 Pearl-White Chest Carapace + Obsidian Inner V-Yoke!
  const chestCore = new THREE.Mesh(createRoundedBoxGeo(0.46, 0.38, 0.26, 0.085, 4), mats.spaceSlate);
  chestCore.position.y = 0.32;
  // Sleek white sculptural left & right pectoral armor shells + upper collarbone cowl
  const chestPlate = new THREE.Mesh(createRoundedBoxGeo(0.5, 0.34, 0.275, 0.095, 4), mats.clayWhite);
  chestPlate.position.set(0, 0.34, 0.012);
  const chestVInset = new THREE.Mesh(createRoundedBoxGeo(0.22, 0.26, 0.06, 0.025, 3), mats.spaceSlate);
  chestVInset.position.set(0, 0.35, 0.13);
  const backPackFin = new THREE.Mesh(createRoundedBoxGeo(0.34, 0.32, 0.12, 0.05, 3), mats.clayWhite);
  backPackFin.position.set(0, 0.35, -0.14);
  upperBody.add(chestCore, chestPlate, chestVInset, backPackFin);

  // Iconic Glowing Cyan Tesla "T" Light Emblem right on Optimus's Chest!
  const chestTMat = mats.glowCyan.clone();
  const tTop = new THREE.Mesh(createRoundedBoxGeo(0.155, 0.022, 0.022, 0.008, 2), chestTMat);
  tTop.position.set(0, 0.42, 0.162);
  const tArch = new THREE.Mesh(createRoundedBoxGeo(0.115, 0.016, 0.02, 0.006, 2), chestTMat);
  tArch.position.set(0, 0.39, 0.162);
  const tStem = new THREE.Mesh(createRoundedBoxGeo(0.028, 0.115, 0.022, 0.008, 2), chestTMat);
  tStem.position.set(0, 0.335, 0.162);
  upperBody.add(tTop, tArch, tStem);

  // Sleek Matte-Obsidian Mechanical Neck + Brushed-Alloy Collar Ring
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.068, 0.14, 20), mats.spaceSlate);
  neck.position.y = 0.56;
  const neckCollar = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.02, 10, 28), mats.brushedAlloy);
  neckCollar.rotation.x = Math.PI / 2;
  neckCollar.position.y = 0.525;
  upperBody.add(neck, neckCollar);

  // ICONIC TESLA OPTIMUS GEN-2 HEAD (Sculpted Pearl-White Hood + Curved Jet-Black Glass Teardrop Visor!)
  const head = new THREE.Group();
  head.position.set(0, 0.72, 0.015);
  upperBody.add(head);

  // Sculpted slightly elongated humanoid head cowl (distinct from round astronaut helmet!)
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.195, 36, 28), mats.clayWhite);
  skull.scale.set(0.92, 1.14, 1.02);
  // Sleek glossy obsidian-black curved Optimus face-screen visor
  const visorFace = new THREE.Mesh(new THREE.SphereGeometry(0.184, 36, 28), mats.visorGlass);
  visorFace.scale.set(0.84, 1.04, 0.88);
  visorFace.position.set(0, -0.012, 0.054);
  // Subtle sleek matte-black chin guard + side temple accents
  const templeBand = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.015, 10, 32), mats.spaceSlate);
  templeBand.rotation.x = Math.PI / 2;
  templeBand.scale.set(1.02, 1.1, 1.0);
  templeBand.position.set(0, 0.02, -0.01);
  head.add(skull, visorFace, templeBand);

  // Expressive Glowing Cyan Optical Visor Strip + Cute Animated Blinking Eyes inside the Black Face!
  const visorBarMat = mats.glowCyan.clone();
  const visorStrip = new THREE.Mesh(createRoundedBoxGeo(0.19, 0.014, 0.02, 0.005, 2), visorBarMat);
  visorStrip.position.set(0, 0.045, 0.212);
  head.add(visorStrip);

  const optEyes = [];
  for (const s of [-0.056, 0.056]) {
    const eye = new THREE.Mesh(new THREE.CapsuleGeometry(0.017, 0.026, 8, 14), visorBarMat);
    eye.position.set(s, 0.0, 0.214);
    eye.rotation.y = s > 0 ? 0.22 : -0.22;
    head.add(eye);
    optEyes.push(eye);
  }

  // LEFT ARM: Articulated White/Black Arm Presenting a FLOATING GLOWING HOLOGRAPHIC DATA CORE!
  const leftShoulder = new THREE.Group();
  leftShoulder.position.set(-0.31, 0.43, 0);
  upperBody.add(leftShoulder);

  const lJoint = new THREE.Mesh(new THREE.SphereGeometry(0.072, 18, 14), mats.spaceSlate);
  const lPauldron = new THREE.Mesh(new THREE.SphereGeometry(0.088, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), mats.clayWhite);
  lPauldron.rotation.z = 0.42;
  lPauldron.position.set(-0.015, 0.015, 0);
  const lUpperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.2, 10, 18), mats.clayWhite);
  lUpperArm.position.y = -0.14;
  const lElbow = new THREE.Mesh(new THREE.SphereGeometry(0.048, 16, 12), mats.spaceSlate);
  lElbow.position.y = -0.27;
  leftShoulder.add(lJoint, lPauldron, lUpperArm, lElbow);

  const leftForearm = new THREE.Group();
  leftForearm.position.set(0, -0.27, 0);
  leftForearm.rotation.set(-1.18, 0.18, 0.14);
  leftShoulder.add(leftForearm);

  const lForeMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.19, 10, 18), mats.clayWhite);
  lForeMesh.position.y = -0.13;
  const lHand = makeOptimusHand(-1);
  lHand.position.y = -0.26;
  lHand.rotation.x = -0.6;
  leftForearm.add(lForeMesh, lHand);

  // FLOATING FROSTED-GLASS & CYAN HOLOGRAPHIC DATA CUBE ABOVE OPTIMUS'S LEFT PALM!
  const holoGroup = new THREE.Group();
  holoGroup.position.set(-0.33, 0.24, 0.34);
  upperBody.add(holoGroup);

  const holoCoreMat = mats.glowCyan.clone();
  const holoCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), holoCoreMat);
  const holoGlassShell = new THREE.Mesh(createRoundedBoxGeo(0.19, 0.19, 0.19, 0.03, 2), mats.frostedGlass);
  const holoRingA = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.009, 8, 32), holoCoreMat);
  const holoRingB = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.007, 8, 32), mats.glowWarm);
  holoRingB.rotation.x = Math.PI / 2.4;
  const holoGlow = createSoftHaloSprite(mats.haloCyanTex, 0.85, 0.65);
  holoGroup.add(holoCore, holoGlassShell, holoRingA, holoRingB, holoGlow);

  // RIGHT ARM: Articulated Gen-2 Waving Arm with 5-Finger Hand!
  const rightShoulder = new THREE.Group();
  rightShoulder.position.set(0.31, 0.43, 0);
  upperBody.add(rightShoulder);

  const rJoint = new THREE.Mesh(new THREE.SphereGeometry(0.072, 18, 14), mats.spaceSlate);
  const rPauldron = new THREE.Mesh(new THREE.SphereGeometry(0.088, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), mats.clayWhite);
  rPauldron.rotation.z = -0.42;
  rPauldron.position.set(0.015, 0.015, 0);
  const rUpperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.2, 10, 18), mats.clayWhite);
  rUpperArm.position.y = -0.14;
  const rElbow = new THREE.Mesh(new THREE.SphereGeometry(0.048, 16, 12), mats.spaceSlate);
  rElbow.position.y = -0.27;
  rightShoulder.add(rJoint, rPauldron, rUpperArm, rElbow);

  const rightForearm = new THREE.Group();
  rightForearm.position.set(0, -0.27, 0);
  rightShoulder.add(rightForearm);

  const rForeMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.19, 10, 18), mats.clayWhite);
  rForeMesh.position.y = -0.13;
  const rHand = makeOptimusHand(1);
  rHand.position.y = -0.26;
  rightForearm.add(rForeMesh, rHand);

  setShadows(g, true, true);
  glassCollar.castShadow = false;
  holoGlassShell.castShadow = false;

  let greetTimer = 0;
  let currentHeadYaw = 0;
  const tmpWorld = new THREE.Vector3();

  function greet() {
    greetTimer = 2.6;
  }

  function update(t, dt = 0.016, lookTargetPos = null) {
    if (greetTimer > 0) greetTimer = Math.max(0, greetTimer - dt);
    const excited = greetTimer > 0 ? Math.min(1, greetTimer * 1.2) : 0;

    // Subtle servo breathing float
    upperBody.position.y = 0.94 + Math.sin(t * 2.4) * 0.012;

    // Smooth live head-tracking toward astronaut when nearby!
    let targetHeadYaw = Math.sin(t * 0.95) * 0.22;
    if (lookTargetPos) {
      g.getWorldPosition(tmpWorld);
      const dx = lookTargetPos.x - tmpWorld.x;
      const dz = lookTargetPos.z - tmpWorld.z;
      const d = Math.hypot(dx, dz);
      if (d < 6.5 && d > 0.2) {
        const worldAngle = Math.atan2(dx, dz);
        let rel = (worldAngle - g.rotation.y) % (Math.PI * 2);
        if (rel > Math.PI) rel -= Math.PI * 2;
        if (rel < -Math.PI) rel += Math.PI * 2;
        targetHeadYaw = THREE.MathUtils.clamp(rel, -0.68, 0.68);
      }
    }
    currentHeadYaw = THREE.MathUtils.lerp(currentHeadYaw, targetHeadYaw, Math.min(1, dt * 6));
    head.rotation.y = currentHeadYaw;
    head.rotation.z = Math.sin(t * 0.75) * 0.05 + excited * Math.sin(t * 7) * 0.08;
    upperBody.rotation.y = currentHeadYaw * 0.26;

    // Friendly articulated Optimus wave (extra enthusiastic during greet!)
    const waveFreq = excited > 0.05 ? 9.5 : 3.8;
    const waveAmp = excited > 0.05 ? 0.34 : 0.2;
    rightShoulder.rotation.z = 2.15 + excited * 0.25 + Math.sin(t * waveFreq) * waveAmp * 0.45;
    rightShoulder.rotation.x = -0.35;
    rightForearm.rotation.z = 0.35 + Math.sin(t * waveFreq + 0.5) * waveAmp;
    rightForearm.rotation.x = -0.25;

    // Left arm gently cradles the floating hologram
    leftShoulder.rotation.x = -0.28 + Math.sin(t * 1.9) * 0.05;
    leftShoulder.rotation.z = -0.14 - excited * 0.14;

    // Spinning holographic cube & glowing orbital rings!
    const spinMul = 1.0 + excited * 2.8;
    holoGroup.position.y = 0.28 + Math.sin(t * 2.8) * 0.032 + excited * 0.06;
    holoCore.rotation.y = t * 1.8 * spinMul;
    holoCore.rotation.x = t * 1.2 * spinMul;
    holoGlassShell.rotation.y = -t * 1.1 * spinMul;
    holoGlassShell.rotation.z = Math.sin(t * 1.4) * 0.35;
    holoRingA.rotation.z = t * 1.6 * spinMul;
    holoRingA.rotation.x = 0.9 + Math.sin(t * 1.1) * 0.25;
    holoRingB.rotation.y = -t * 2.1 * spinMul;
    const hScale = 1.0 + excited * 0.26;
    holoGroup.scale.setScalar(hScale);

    // Subtle emissive surge on greet
    const glowBoost = 2.1 + excited * 1.5;
    chestTMat.emissiveIntensity = glowBoost;
    outerLedMat.emissiveIntensity = glowBoost;
    holoCoreMat.emissiveIntensity = glowBoost;

    // Cute periodic blink on Optimus face screen
    const blinkCycle = (t + 1.4) % 4.2;
    const eyeSy = blinkCycle > 4.04 ? 0.14 : 1.0 + excited * 0.22;
    for (const eye of optEyes) eye.scale.y = eyeSy;
  }

  return { group: g, update, greet };
}

// ============================================================================
// 7. 3D METALLIC GOLD BITCOIN WITH FROSTED-GLASS RING AURA
// ============================================================================

export function createBitcoinCoin(mats, phase = 0) {
  const g = new THREE.Group();

  const padMat = new THREE.MeshBasicMaterial({
    color: 0xffc038,
    transparent: true,
    opacity: 0.48,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const pad = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.38, 36), padMat);
  pad.rotation.x = -Math.PI / 2;
  pad.position.y = 0.022;
  g.add(pad);

  const coin = new THREE.Group();
  coin.position.y = 0.66;
  g.add(coin);

  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.088, 36), mats.bitcoinGold);
  disc.rotation.x = Math.PI / 2;
  disc.rotation.y = Math.PI / 2;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.315, 0.032, 12, 36), mats.bitcoinRim);
  const glassOrb = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.018, 10, 36), mats.frostedGlass);
  glassOrb.rotation.x = 0.55;
  const halo = createSoftHaloSprite(mats.haloGoldTex, 1.05, 0.55);
  coin.add(disc, rim, glassOrb, halo);

  setShadows(g, true, true);
  pad.castShadow = false;
  glassOrb.castShadow = false;

  function update(t) {
    coin.rotation.y = t * 1.9 + phase;
    glassOrb.rotation.z = -t * 1.3;
    coin.position.y = 0.66 + Math.sin(t * 2.6 + phase) * 0.1;
    padMat.opacity = 0.32 + Math.sin(t * 2.6 + phase) * 0.15;
  }

  return { group: g, update };
}

// ============================================================================
// 8. CUTE FUTURISTIC HONG KONG BAUHINIA FLAG
// ============================================================================

export function createHKFlag(mats) {
  const g = new THREE.Group();

  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.5, 0.14, 32), mats.clayWhite);
  ped.position.y = 0.07;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.028, 12, 36), mats.glowCyan);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.14;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.055, 3.55, 24), mats.brushedAlloy);
  pole.position.y = 1.85;
  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 18), mats.frostedGlass);
  finial.position.y = 3.68;
  const finialCore = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), mats.glowWarm);
  finialCore.position.y = 3.68;
  g.add(ped, ring, pole, finial, finialCore);

  const clothGeo = new THREE.PlaneGeometry(1.68, 1.12, 24, 14);
  clothGeo.translate(0.86, 0, 0);
  const cloth = new THREE.Mesh(clothGeo, mats.hkFlagMat);
  cloth.position.set(0.03, 3.02, 0);
  g.add(cloth);

  setShadows(g, true, true);
  finial.castShadow = false;

  const posAttr = clothGeo.attributes.position;
  const baseZ = new Float32Array(posAttr.count);
  function update(t) {
    for (let i = 0; i < posAttr.count; i++) {
      const px = posAttr.getX(i);
      const py = posAttr.getY(i);
      const amp = Math.min(1, px / 1.45) * 0.11;
      const w = Math.sin(px * 3.4 - t * 4.2) * amp + Math.cos(py * 2.4 - t * 2.8) * amp * 0.35;
      posAttr.setZ(i, baseZ[i] + w);
    }
    posAttr.needsUpdate = true;
    clothGeo.computeVertexNormals();
  }

  return { group: g, update };
}

// ============================================================================
// STATION 1: WORK — CUTE CHUBBY STARSHIP & FROSTED GLASS LAUNCH COMPLEX
// ============================================================================

export function createStarshipStation(mats) {
  const group = new THREE.Group();
  const trigger = addTriggerRing(group, 3.1, 0x4af4ff);

  // Rounded Launch Pad Deck + Glowing Cyan Blast Ring
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.38, 0.2, 48), mats.spaceSlate);
  pad.position.set(0.55, 0.1, -0.32);
  const padTrim = new THREE.Mesh(new THREE.TorusGeometry(2.16, 0.045, 12, 48), mats.clayWhite);
  padTrim.rotation.x = Math.PI / 2;
  padTrim.position.set(0.55, 0.2, -0.32);
  const blastRing = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.036, 12, 48), mats.glowCyan);
  blastRing.rotation.x = Math.PI / 2;
  blastRing.position.set(0.55, 0.21, -0.32);
  group.add(pad, padTrim, blastRing);

  // Cute Rounded Mechazilla Tower with Frosted-Glass Observation Pod & Glowing Truss Rings!
  const tower = new THREE.Group();
  tower.position.set(1.85, 0, -0.95);
  group.add(tower);
  tower.add(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 4.95, 24), mats.brushedAlloy).translateY(2.5));
  for (const ry of [1.15, 2.25, 3.35]) {
    const tRing = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.032, 10, 28), mats.spaceSlate);
    tRing.rotation.x = Math.PI / 2;
    tRing.position.y = ry;
    const gRing = new THREE.Mesh(new THREE.TorusGeometry(0.375, 0.015, 8, 28), mats.glowCyan);
    gRing.rotation.x = Math.PI / 2;
    gRing.position.y = ry;
    tower.add(tRing, gRing);
  }
  tower.add(new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.56, 24), mats.frostedGlass).translateY(4.45));
  tower.add(new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.36, 20), mats.glowWarm).translateY(4.45));
  tower.add(new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), mats.clayWhite).translateY(4.72));
  for (const s of [-0.26, 0.26]) {
    const arm = new THREE.Mesh(createRoundedBoxGeo(1.1, 0.12, 0.11, 0.035, 3), mats.spaceSlate);
    arm.position.set(-0.62, 3.85, s);
    tower.add(arm);
  }
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 18, 14), mats.glowCrimson);
  beacon.position.y = 5.22;
  tower.add(beacon);

  // Adorable Rounded Frosted-Glass Mission Control Capsule!
  const pod = new THREE.Group();
  pod.position.set(-1.32, 0, 0.55);
  group.add(pod);
  pod.add(new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.2, 36), mats.spaceSlate).translateY(0.1));
  pod.add(new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.88, 0.88, 36), mats.clayWhite).translateY(0.62));
  const podDome = new THREE.Mesh(new THREE.SphereGeometry(0.84, 36, 24, 0, Math.PI * 2, 0, Math.PI * 0.5), mats.frostedGlass);
  podDome.position.y = 1.05;
  const podCore = new THREE.Mesh(new THREE.SphereGeometry(0.32, 20, 14), mats.glowWarm);
  podCore.position.y = 1.16;
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.62), mats.screenWork);
  scr.position.set(0, 0.64, 0.89);
  pod.add(podDome, podCore, scr);

  // CUTE CHUBBY COLLECTIBLE-STYLE SPACEX STARSHIP (Rounded Toy Rocket × Mirror Steel!)
  const starship = new THREE.Group();
  starship.position.set(0.55, 0.42, -0.32);
  group.add(starship);

  const shipPts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.76, 0.08),
    new THREE.Vector2(0.82, 1.45),
    new THREE.Vector2(0.78, 2.55),
    new THREE.Vector2(0.6, 3.32),
    new THREE.Vector2(0.3, 3.85),
    new THREE.Vector2(0.01, 4.05)
  ];
  starship.add(new THREE.Mesh(new THREE.LatheGeometry(shipPts, 44), mats.brushedAlloy));

  // Sleek Rounded Slate Heat-Shield Panel + Glowing Frosted-Glass Fuel Collar + Cute Porthole Window!
  const shield = new THREE.Mesh(
    new THREE.CylinderGeometry(0.825, 0.815, 2.15, 32, 1, true, -Math.PI * 0.36, Math.PI * 0.72),
    mats.spaceSlate
  );
  shield.position.y = 1.42;
  starship.add(shield);

  const fuelRing = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.04, 12, 44), mats.glowCyan);
  fuelRing.rotation.x = Math.PI / 2;
  fuelRing.position.y = 2.56;
  starship.add(fuelRing);

  // Cute Glowing Circular Starship Cabin Porthole!
  const portRim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.045, 14, 32), mats.clayWhite);
  portRim.position.set(0, 2.95, 0.66);
  portRim.rotation.x = -0.22;
  const portGlass = new THREE.Mesh(new THREE.SphereGeometry(0.22, 24, 18), mats.glowWarm);
  portGlass.scale.set(1, 1, 0.38);
  portGlass.position.set(0, 2.95, 0.63);
  starship.add(portRim, portGlass);

  // Chunky Rounded Aero Fins
  for (const s of [-1, 1]) {
    const aftFin = new THREE.Mesh(createRoundedBoxGeo(0.46, 0.96, 0.12, 0.05, 4), mats.spaceSlate);
    aftFin.position.set(s * 0.94, 0.56, 0);
    aftFin.rotation.z = s * -0.2;
    const fwdFin = new THREE.Mesh(createRoundedBoxGeo(0.3, 0.54, 0.09, 0.04, 3), mats.spaceSlate);
    fwdFin.position.set(s * 0.64, 3.22, 0);
    fwdFin.rotation.z = s * -0.4;
    starship.add(aftFin, fwdFin);
  }

  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.17, 0.24, 24), mats.spaceSlate);
    noz.position.set(Math.cos(a) * 0.28, -0.06, Math.sin(a) * 0.28);
    starship.add(noz);
  }

  // Soft Additive Volumetric Raptor Plasma Plume + Touchdown Halo
  const plumeGroup = new THREE.Group();
  plumeGroup.position.y = -0.14;
  starship.add(plumeGroup);

  const pCanv = document.createElement('canvas');
  pCanv.width = 64;
  pCanv.height = 256;
  const pCtx = pCanv.getContext('2d');
  const pGrad = pCtx.createLinearGradient(0, 0, 0, 256);
  pGrad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  pGrad.addColorStop(0.3, 'rgba(130, 245, 255, 0.85)');
  pGrad.addColorStop(0.7, 'rgba(255, 186, 72, 0.42)');
  pGrad.addColorStop(1.0, 'rgba(255, 130, 30, 0.0)');
  pCtx.fillStyle = pGrad;
  pCtx.fillRect(0, 0, 64, 256);
  const plumeTex = new THREE.CanvasTexture(pCanv);
  plumeTex.colorSpace = THREE.SRGBColorSpace;

  const innerCoreMat = new THREE.MeshBasicMaterial({
    map: plumeTex,
    color: 0xe6fcff,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const outerFlameMat = new THREE.MeshBasicMaterial({
    map: plumeTex,
    color: 0xffb84d,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const innerPlume = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.38, 2.3, 24, 1, true), innerCoreMat);
  innerPlume.position.y = -1.12;
  const outerPlume = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.68, 3.2, 24, 1, true), outerFlameMat);
  outerPlume.position.y = -1.58;
  const plumeHalo = createSoftHaloSprite(mats.haloWarmTex, 2.8, 0.72);
  plumeHalo.position.y = -0.8;
  plumeGroup.add(innerPlume, outerPlume, plumeHalo);

  const burnDustMat = new THREE.MeshBasicMaterial({
    color: 0xccf8ff,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const burnDust = new THREE.Mesh(new THREE.RingGeometry(0.95, 2.3, 48), burnDustMat);
  burnDust.rotation.x = -Math.PI / 2;
  burnDust.position.set(0.55, 0.24, -0.32);
  group.add(burnDust);

  setShadows(group, true, true);
  trigger.ring.castShadow = false;
  podDome.castShadow = false;
  innerPlume.castShadow = false;
  outerPlume.castShadow = false;
  burnDust.castShadow = false;

  let landingP = 1;
  function setLandingProgress(p) {
    landingP = THREE.MathUtils.clamp(p, 0, 1);
    const ease = 1 - Math.pow(1 - landingP, 3);
    starship.position.y = THREE.MathUtils.lerp(20.0, 0.42, ease);
    starship.rotation.z = (1 - ease) * 0.18;

    if (landingP < 0.985) {
      plumeGroup.visible = true;
      const throttle = landingP < 0.84 ? 1.0 : 1.0 - (landingP - 0.84) / 0.145;
      plumeGroup.scale.set(0.85 + throttle * 0.32, 0.65 + throttle * 0.55, 0.85 + throttle * 0.32);
      innerCoreMat.opacity = 0.9 * throttle;
      outerFlameMat.opacity = 0.6 * throttle;
      if (landingP > 0.55) {
        const dp = (landingP - 0.55) / 0.435;
        burnDust.scale.setScalar(0.85 + dp * 1.4);
        burnDustMat.opacity = Math.sin(dp * Math.PI) * 0.55;
      } else {
        burnDustMat.opacity = 0;
      }
    } else {
      plumeGroup.visible = false;
      burnDustMat.opacity = 0;
    }
  }

  function update(t, active) {
    if (landingP < 0.985) {
      innerPlume.scale.x = innerPlume.scale.z = 0.92 + Math.sin(t * 42) * 0.12;
      outerPlume.scale.y = 0.92 + Math.cos(t * 36) * 0.14;
    }
    beacon.scale.setScalar(0.88 + Math.sin(t * 5.0) * 0.22);
    trigger.ringMat.opacity = active ? 0.65 : 0.34 + Math.sin(t * 2.2) * 0.08;
  }

  return { group, update, setLandingProgress };
}

// ============================================================================
// STATION 2: EDUCATION — CRYSTAL FROSTED-GLASS DATA OBSERVATORY
// ============================================================================

export function createObservatoryStation(mats) {
  const group = new THREE.Group();
  const trigger = addTriggerRing(group, 3.05, 0x4effa6);

  const deck = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.34, 0.24, 48), mats.spaceSlate);
  deck.position.y = 0.12;
  const trim = new THREE.Mesh(new THREE.TorusGeometry(2.18, 0.04, 12, 48), mats.glowMint);
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 0.25;
  group.add(deck, trim);

  const baseWall = new THREE.Mesh(new THREE.CylinderGeometry(1.66, 1.74, 1.06, 48), mats.clayWhite);
  baseWall.position.y = 0.76;
  group.add(baseWall);

  // Cute Frosted-Glass Dome + Warm Cozy Glowing Arch Porch!
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1.64, 48, 32, 0, Math.PI * 2, 0, Math.PI * 0.5), mats.domeGlass);
  dome.position.y = 1.28;
  group.add(dome);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(1.66, 0.065, 14, 48), mats.clayWhite);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.28;
  group.add(collar);

  for (let i = 0; i < 6; i++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(1.65, 0.028, 10, 44, Math.PI), mats.brushedAlloy);
    rib.rotation.y = (i * Math.PI) / 6;
    rib.position.y = 1.28;
    group.add(rib);
  }

  // Spinning Holographic Data Planetarium Core inside dome
  const dataCore = new THREE.Group();
  dataCore.position.y = 1.82;
  group.add(dataCore);
  dataCore.add(new THREE.Mesh(new THREE.SphereGeometry(0.32, 24, 18), mats.glowMint));
  dataCore.add(createSoftHaloSprite(mats.haloCyanTex, 1.35, 0.48));
  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.026, 12, 44), mats.glowCyan);
  ring1.rotation.x = 0.9;
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.024, 12, 44), mats.bitcoinRim);
  ring2.rotation.y = 1.1;
  dataCore.add(ring1, ring2);

  // Cute Chunky Pearl-and-Gold Telescope
  const scope = new THREE.Group();
  scope.position.set(0.62, 1.68, -0.34);
  scope.rotation.set(-0.52, 0.35, 0);
  group.add(scope);
  scope.add(new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 1.25, 28), mats.clayWhite).translateY(0.38));
  scope.add(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.2, 24), mats.bitcoinRim).translateY(0.96));
  scope.add(new THREE.Mesh(new THREE.CircleGeometry(0.135, 24), mats.glowCyan).rotateX(-Math.PI / 2).translateZ(1.07));

  // Curved Front Terminal Display
  const lectern = new THREE.Group();
  lectern.position.set(0, 0.24, 1.84);
  group.add(lectern);
  lectern.add(new THREE.Mesh(createRoundedBoxGeo(1.24, 0.84, 0.3, 0.08, 4), mats.spaceSlate).translateY(0.45));
  lectern.add(new THREE.Mesh(new THREE.PlaneGeometry(1.02, 0.58), mats.screenEdu).translateY(0.47).translateZ(0.155));

  setShadows(group, true, true);
  trigger.ring.castShadow = false;
  dome.castShadow = false;

  function update(t, active) {
    dataCore.rotation.y = t * 0.65;
    ring1.rotation.z = t * 0.85;
    ring2.rotation.x = -t * 0.7;
    trigger.ringMat.opacity = active ? 0.65 : 0.34 + Math.sin(t * 2.1 + 1.0) * 0.08;
  }

  return { group, update };
}

// ============================================================================
// STATION 3: PROJECTS — CURVED FROSTED-GLASS CYBER BIODOME LAB (NO FLAT SLAB!)
// ============================================================================

export function createCyberGarageStation(mats) {
  const group = new THREE.Group();
  const trigger = addTriggerRing(group, 3.2, 0xff365d);

  // Rounded Circular Platform Base
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.48, 0.2, 48), mats.spaceSlate);
  pad.position.y = 0.1;
  const trim = new THREE.Mesh(new THREE.TorusGeometry(2.32, 0.04, 12, 48), mats.glowCrimson);
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 0.21;
  group.add(pad, trim);

  // Sleek Curved Barrel-Vaulted Frosted-Glass Greenhouse Arch (NO flat table roof!)
  const vaultGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(1.88, 1.88, 2.9, 36, 1, true, 0, Math.PI),
    mats.frostedGlass
  );
  vaultGlass.rotation.z = Math.PI / 2;
  vaultGlass.rotation.y = Math.PI / 2;
  vaultGlass.position.set(0, 0.22, -0.15);
  group.add(vaultGlass);

  // 4 Sculpted Pearl-White Curved Rib Arches + Glowing Coral Inner Strips
  for (const rz of [-1.45, -0.5, 0.45, 1.25]) {
    const arch = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.075, 14, 44, Math.PI), mats.clayWhite);
    arch.position.set(0, 0.22, rz);
    group.add(arch);
  }
  const frontNeonArch = new THREE.Mesh(new THREE.TorusGeometry(1.82, 0.03, 10, 44, Math.PI), mats.glowCrimson);
  frontNeonArch.position.set(0, 0.22, 1.25);
  group.add(frontNeonArch);

  // Cozy Curved Rear Glass-Tech Wall + Dual Glowing Hacker Screens
  const backWall = new THREE.Mesh(new THREE.CircleGeometry(1.88, 36, 0, Math.PI), mats.spaceSlate);
  backWall.position.set(0, 0.22, -1.45);
  group.add(backWall);

  for (const sx of [-0.72, 0.72]) {
    const scrMount = new THREE.Mesh(createRoundedBoxGeo(1.25, 0.84, 0.12, 0.04, 3), mats.clayWhite);
    scrMount.position.set(sx, 1.02, -1.25);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.68), mats.screenProjects);
    scr.position.set(sx, 1.02, -1.18);
    group.add(scrMount, scr);
  }

  // Cute Floating Translucent Glass Hologram Pedestal
  const holoPed = new THREE.Group();
  holoPed.position.set(0, 0.2, 0.22);
  group.add(holoPed);
  holoPed.add(new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.44, 0.56, 32), mats.clayWhite).translateY(0.28));
  holoPed.add(new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.025, 10, 32), mats.glowCrimson).rotateX(Math.PI / 2).translateZ(-0.57));
  const holoGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 1), mats.crystalAqua);
  holoGem.position.y = 1.18;
  const holoInner = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), mats.glowWarm);
  holoInner.position.y = 1.18;
  holoPed.add(holoGem, holoInner, createSoftHaloSprite(mats.haloCyanTex, 1.15, 0.55).translateY(1.18));

  setShadows(group, true, true);
  trigger.ring.castShadow = false;
  vaultGlass.castShadow = false;
  holoGem.castShadow = false;

  function update(t, active) {
    holoGem.rotation.y = t * 1.4;
    holoGem.rotation.x = Math.sin(t * 1.1) * 0.3;
    holoGem.position.y = holoInner.position.y = 1.18 + Math.sin(t * 2.4) * 0.09;
    trigger.ringMat.opacity = active ? 0.65 : 0.34 + Math.sin(t * 2.2 + 2.0) * 0.08;
  }

  return { group, update };
}

// ============================================================================
// STATION 4: CONTACT — FROSTED-GLASS STARLINK COMMS CAPSULE & SIGNAL RINGS
// ============================================================================

export function createStarlinkStation(mats) {
  const group = new THREE.Group();
  const trigger = addTriggerRing(group, 3.05, 0xb48cff);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.34, 0.22, 48), mats.spaceSlate);
  base.position.y = 0.11;
  const trim = new THREE.Mesh(new THREE.TorusGeometry(2.18, 0.04, 12, 48), mats.glowLavender);
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 0.23;
  group.add(base, trim);

  // Cute Rounded Pearl & Frosted-Glass Capsule Outpost!
  const podWall = new THREE.Mesh(new THREE.CylinderGeometry(1.16, 1.24, 1.12, 40), mats.clayWhite);
  podWall.position.set(0.36, 0.78, -0.32);
  const podGlassDome = new THREE.Mesh(
    new THREE.SphereGeometry(1.16, 40, 26, 0, Math.PI * 2, 0, Math.PI * 0.5),
    mats.frostedGlass
  );
  podGlassDome.position.set(0.36, 1.34, -0.32);
  const podGlowCore = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 14), mats.glowWarm);
  podGlowCore.position.set(0.36, 1.48, -0.32);
  group.add(podWall, podGlassDome, podGlowCore);

  // Cute Rooftop Starlink Phased-Array Terminal
  const starlink = new THREE.Group();
  starlink.position.set(0.36, 2.68, -0.32);
  starlink.rotation.set(-0.46, 0.32, 0);
  starlink.add(new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.064, 0.36, 16), mats.brushedAlloy).translateY(-0.14));
  starlink.add(new THREE.Mesh(createRoundedBoxGeo(0.92, 0.075, 0.64, 0.035, 3), mats.clayWhite));
  starlink.add(new THREE.Mesh(createRoundedBoxGeo(0.96, 0.025, 0.68, 0.01, 2), mats.glowLavender).translateY(-0.02));
  group.add(starlink);

  // Front Comms Terminal Screen
  const scrMount = new THREE.Mesh(createRoundedBoxGeo(1.22, 0.82, 0.18, 0.06, 3), mats.spaceSlate);
  scrMount.position.set(0.36, 0.82, 0.9);
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 0.62), mats.screenContact);
  scr.position.set(0.36, 0.82, 1.0);
  group.add(scrMount, scr);

  // Cute Chunky Glossy Parabolic Satellite Dish + Rising Translucent Glass Signal Rings!
  const ped = new THREE.Group();
  ped.position.set(-1.14, 0.22, 0.34);
  group.add(ped);
  ped.add(new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 0.88, 28), mats.clayWhite).translateY(0.44));

  const dishPivot = new THREE.Group();
  dishPivot.position.y = 1.02;
  dishPivot.rotation.set(-0.56, -0.35, 0);
  ped.add(dishPivot);

  const dishPts = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    dishPts.push(new THREE.Vector2(t * 0.94, t * t * 0.4));
  }
  const dishMat = mats.clayWhite.clone();
  dishMat.side = THREE.DoubleSide;
  dishPivot.add(new THREE.Mesh(new THREE.LatheGeometry(dishPts, 44), dishMat));
  dishPivot.add(new THREE.Mesh(new THREE.TorusGeometry(0.94, 0.04, 12, 44), mats.glowLavender).rotateX(Math.PI / 2).translateZ(-0.4));

  const feed = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 16), mats.glowLavender);
  feed.position.y = 0.64;
  dishPivot.add(feed);

  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.72, 10), mats.brushedAlloy);
    strut.position.set(Math.cos(a) * 0.36, 0.44, Math.sin(a) * 0.36);
    strut.rotation.z = Math.cos(a) * 0.56;
    strut.rotation.x = -Math.sin(a) * 0.56;
    dishPivot.add(strut);
  }

  // Rising Translucent Frosted-Glass Signal Pulse Rings (replaces harsh solid laser rod!)
  const pulseRings = [];
  for (let i = 0; i < 3; i++) {
    const rMat = new THREE.MeshBasicMaterial({
      color: 0xc49cff,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const pr = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.025, 10, 32), rMat);
    pr.rotation.x = Math.PI / 2;
    dishPivot.add(pr);
    pulseRings.push({ mesh: pr, mat: rMat, phase: i / 3 });
  }

  setShadows(group, true, true);
  trigger.ring.castShadow = false;
  podGlassDome.castShadow = false;

  function update(t, active) {
    dishPivot.rotation.y = -0.35 + Math.sin(t * 0.55) * 0.25;
    for (const pr of pulseRings) {
      const p = (t * 0.55 + pr.phase) % 1;
      pr.mesh.position.y = 0.78 + p * 2.6;
      pr.mesh.scale.setScalar(0.65 + p * 1.45);
      pr.mat.opacity = Math.sin(p * Math.PI) * (active ? 0.65 : 0.42);
    }
    trigger.ringMat.opacity = active ? 0.65 : 0.34 + Math.sin(t * 2.2 + 3.0) * 0.08;
  }

  return { group, update };
}

// ============================================================================
// 12. DREAMY COSMIC SKY + FROSTED-GLASS ORBITAL RING STATION + APOLLO EARTHRISE
// ============================================================================

export function createSpaceSky(mats) {
  const group = new THREE.Group();

  // Dreamy Midnight-Sapphire Nebula Sky Dome (fog: false)
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(220, 36, 24),
    new THREE.MeshBasicMaterial({ map: makeDreamySpaceSkyTexture(), side: THREE.BackSide, fog: false })
  );
  group.add(sky);

  // 2,600 Sparkling Spectral Stars
  const starRand = mulberry32(2026);
  const STAR_COUNT = 2600;
  const pos = new Float32Array(STAR_COUNT * 3);
  const cols = new Float32Array(STAR_COUNT * 3);
  const sizes = new Float32Array(STAR_COUNT);
  const phases = new Float32Array(STAR_COUNT);

  const palette = [
    new THREE.Color(0xffffff),
    new THREE.Color(0xc8f2ff),
    new THREE.Color(0x98f6ff),
    new THREE.Color(0xffeec8),
    new THREE.Color(0xe0ccff)
  ];
  for (let i = 0; i < STAR_COUNT; i++) {
    const r = 140 + starRand() * 60;
    const th = starRand() * Math.PI * 2;
    const ph = Math.acos(2 * starRand() - 1);
    pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
    pos[i * 3 + 1] = r * Math.cos(ph);
    pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
    const col = palette[Math.floor(starRand() * palette.length)];
    cols[i * 3] = col.r;
    cols[i * 3 + 1] = col.g;
    cols[i * 3 + 2] = col.b;
    sizes[i] = starRand() > 0.88 ? 2.5 + starRand() * 1.5 : 0.95 + starRand() * 1.3;
    phases[i] = starRand() * Math.PI * 2;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  starGeo.setAttribute('aColor', new THREE.BufferAttribute(cols, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

  const starMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2.0) }
    },
    vertexShader: `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;
      uniform float uTime;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vColor = aColor;
        vTwinkle = 0.78 + 0.22 * sin(uTime * (1.2 + aPhase * 1.5) + aPhase * 18.0);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp(aSize * uPixelRatio * (162.0 / max(24.0, -mvPos.z)), 1.25, 6.4);
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float d = length(p);
        if (d > 1.0) discard;
        float core = exp(-d * d * 8.5) * (1.0 - smoothstep(0.62, 1.0, d));
        gl_FragColor = vec4(vColor, min(1.0, core * vTwinkle * 1.22));
      }
    `
  });
  group.add(new THREE.Points(starGeo, starMat));

  const sunDir = new THREE.Vector3(0.68, 0.56, 0.48).normalize();

  // Glowing Apollo Earthrise (upper-right sky cleanly below nav HUD!)
  const earthGroup = new THREE.Group();
  earthGroup.position.set(17.2, 1.3, -98);
  group.add(earthGroup);

  const eTex = makeEarthTextures();
  const earth = new THREE.Mesh(
    new THREE.SphereGeometry(4.7, 40, 30),
    new THREE.ShaderMaterial({
      fog: false,
      uniforms: { uDay: { value: eTex.dayTex }, uNight: { value: eTex.nightTex }, uSunDir: { value: sunDir } },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform sampler2D uDay;
        uniform sampler2D uNight;
        uniform vec3 uSunDir;
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndotl = dot(N, normalize(uSunDir));
          float dayMask = smoothstep(-0.14, 0.24, ndotl);
          vec3 dayCol = texture2D(uDay, vUv).rgb * (0.34 + 1.05 * max(0.0, ndotl));
          vec3 nightCol = texture2D(uNight, vUv).rgb * 1.45 + vec3(0.02, 0.04, 0.09);
          vec3 base = mix(nightCol, dayCol, dayMask);
          float fresnel = pow(1.0 - max(0.0, dot(N, V)), 2.8);
          vec3 atmo = vec3(0.38, 0.78, 1.0) * fresnel * (0.35 + 0.85 * dayMask);
          gl_FragColor = vec4(base + atmo, 1.0);
        }
      `
    })
  );
  earthGroup.add(earth);

  const clouds = new THREE.Mesh(
    new THREE.SphereGeometry(4.82, 36, 26),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: { uClouds: { value: eTex.cloudTex }, uSunDir: { value: sunDir } },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        void main() {
          vUv = uv;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uClouds;
        uniform vec3 uSunDir;
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        void main() {
          vec4 c = texture2D(uClouds, vUv);
          float ndotl = smoothstep(-0.1, 0.35, dot(normalize(vWorldNormal), normalize(uSunDir)));
          gl_FragColor = vec4(c.rgb * (0.34 + 0.9 * ndotl), c.a * 0.86);
        }
      `
    })
  );
  earthGroup.add(clouds);

  // DREAMY FROSTED-GLASS ORBITAL RING SPACE STATION (matches glassmorphism theme, zero airplane look!)
  const glassStation = new THREE.Group();
  glassStation.position.set(-14.8, 2.0, -86);
  glassStation.rotation.set(0.68, 0.25, -0.26);
  group.add(glassStation);

  // Custom Fresnel Glassmorphism Shader for the Orbital Habitat Ring!
  const orbitalGlassMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
    uniforms: {
      uColorA: { value: new THREE.Color(0x9cf4ff) },
      uColorB: { value: new THREE.Color(0xd2b8ff) }
    },
    vertexShader: `
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.75);
        vec3 col = mix(uColorB, uColorA, 0.45 + 0.55 * fres);
        float alpha = 0.28 + 0.64 * fres;
        gl_FragColor = vec4(col + vec3(0.25) * fres, alpha);
      }
    `
  });

  const pearlRingMat = new THREE.MeshBasicMaterial({ color: 0xeef6ff, fog: false });
  const glowRingMat = new THREE.MeshBasicMaterial({ color: 0x72f6ff, fog: false });

  // Outer Frosted-Glass Habitat Torus + Pearl Trim + 4 Glass Spoke Tunnels + Glowing Central Glass Sphere
  const outerTorus = new THREE.Mesh(new THREE.TorusGeometry(4.1, 0.62, 24, 56), orbitalGlassMat);
  const innerTrim = new THREE.Mesh(new THREE.TorusGeometry(3.52, 0.08, 12, 48), glowRingMat);
  const outerTrim = new THREE.Mesh(new THREE.TorusGeometry(4.68, 0.07, 12, 48), pearlRingMat);
  const hubGlass = new THREE.Mesh(new THREE.SphereGeometry(1.35, 32, 24), orbitalGlassMat);
  const hubCore = new THREE.Mesh(new THREE.SphereGeometry(0.62, 20, 16), glowRingMat);
  glassStation.add(outerTorus, innerTrim, outerTrim, hubGlass, hubCore);

  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 7.6, 16), orbitalGlassMat);
    spoke.rotation.z = a;
    glassStation.add(spoke);
  }
  const stationHalo = createSoftHaloSprite(mats.haloCyanTex, 11.5, 0.34);
  glassStation.add(stationHalo);

  // DREAMY TRANSLUCENT COSMIC GLASS AURORA RIBBONS (sweeping softly behind Earthrise & Orbital Station!)
  const auroraMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color(0x4cf4ff) },
      uColorB: { value: new THREE.Color(0x62ffb8) },
      uColorC: { value: new THREE.Color(0xb88cff) }
    },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        float wave = sin(uv.x * 8.5 + uTime * 0.55) * 2.2 + cos(uv.x * 4.2 - uTime * 0.38) * 1.4;
        p.y += wave * (0.4 + uv.y * 0.8);
        p.z += cos(uv.x * 6.0 + uTime * 0.42) * 3.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform vec3 uColorC;
      varying vec2 vUv;
      void main() {
        float edgeX = smoothstep(0.0, 0.18, vUv.x) * (1.0 - smoothstep(0.82, 1.0, vUv.x));
        float edgeY = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
        float curtain = 0.55 + 0.45 * sin(vUv.x * 26.0 - uTime * 0.9 + sin(vUv.x * 7.0) * 2.0);
        vec3 c1 = mix(uColorA, uColorB, smoothstep(0.15, 0.72, vUv.x));
        vec3 col = mix(c1, uColorC, smoothstep(0.35, 0.95, vUv.y));
        float alpha = edgeX * edgeY * curtain * 0.28;
        gl_FragColor = vec4(col, alpha);
      }
    `
  });

  const auroraRibbonA = new THREE.Mesh(new THREE.PlaneGeometry(132, 18, 48, 8), auroraMat);
  auroraRibbonA.position.set(0, 14, -124);
  auroraRibbonA.rotation.z = 0.06;
  const auroraRibbonB = new THREE.Mesh(new THREE.PlaneGeometry(118, 15, 42, 6), auroraMat);
  auroraRibbonB.position.set(8, 22, -138);
  auroraRibbonB.rotation.z = -0.08;
  group.add(auroraRibbonA, auroraRibbonB);

  // ANIMATED SHOOTING STARS / COSMIC METEORS STREAKING ACROSS THE NIGHT SKY!
  const meteorCanv = document.createElement('canvas');
  meteorCanv.width = 128;
  meteorCanv.height = 16;
  const mCtx = meteorCanv.getContext('2d');
  const mGrad = mCtx.createLinearGradient(0, 8, 128, 8);
  mGrad.addColorStop(0.0, 'rgba(130, 244, 255, 0.0)');
  mGrad.addColorStop(0.62, 'rgba(140, 245, 255, 0.45)');
  mGrad.addColorStop(0.92, 'rgba(255, 250, 220, 0.95)');
  mGrad.addColorStop(1.0, 'rgba(255, 255, 255, 1.0)');
  mCtx.fillStyle = mGrad;
  mCtx.fillRect(0, 5, 128, 6);
  const meteorTex = new THREE.CanvasTexture(meteorCanv);
  meteorTex.colorSpace = THREE.SRGBColorSpace;

  const meteors = [];
  const meteorSpecs = [
    { start: new THREE.Vector3(-48, 24, -110), dir: new THREE.Vector3(1.0, -0.34, 0.05).normalize(), speed: 34, period: 6.8, offset: 0.4 },
    { start: new THREE.Vector3(44, 28, -116), dir: new THREE.Vector3(-1.0, -0.28, 0.04).normalize(), speed: 38, period: 8.5, offset: 3.1 },
    { start: new THREE.Vector3(-22, 34, -122), dir: new THREE.Vector3(0.92, -0.42, 0.03).normalize(), speed: 42, period: 10.4, offset: 5.7 },
    { start: new THREE.Vector3(18, 30, -108), dir: new THREE.Vector3(-0.88, -0.46, 0.05).normalize(), speed: 36, period: 7.9, offset: 1.9 }
  ];
  for (const ms of meteorSpecs) {
    const mat = new THREE.MeshBasicMaterial({
      map: meteorTex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(9.5, 0.52), mat);
    mesh.rotation.z = Math.atan2(ms.dir.y, ms.dir.x);
    group.add(mesh);
    meteors.push({ mesh, mat, ...ms });
  }

  function update(t) {
    starMat.uniforms.uTime.value = t;
    auroraMat.uniforms.uTime.value = t;
    earth.rotation.y = t * 0.015;
    clouds.rotation.y = t * 0.022;
    glassStation.rotation.z = -0.26 + t * 0.14;
    glassStation.position.y = 2.0 + Math.sin(t * 0.4) * 0.32;

    for (const m of meteors) {
      const cyc = (t + m.offset) % m.period;
      if (cyc < 1.35) {
        const p = cyc / 1.35;
        m.mesh.visible = true;
        m.mesh.position.copy(m.start).addScaledVector(m.dir, cyc * m.speed);
        m.mat.opacity = Math.sin(p * Math.PI) * 0.92;
      } else {
        m.mesh.visible = false;
      }
    }
  }

  return { group, update };
}

// ============================================================================
// 13. ZERO-G LUNAR MOTES, 3D SPARK BURSTS, FIREWORKS & TOUCHDOWN SHOCKWAVES
// ============================================================================

export function createAmbientLunarMagic(mats) {
  const group = new THREE.Group();

  // 140 Gentle Zero-G Bioluminescent Lunar Dust Motes floating across the diorama
  const MOTE_COUNT = 140;
  const mRand = mulberry32(8888);
  const mPos = new Float32Array(MOTE_COUNT * 3);
  const mCol = new Float32Array(MOTE_COUNT * 3);
  const mPhase = new Float32Array(MOTE_COUNT);
  const mBase = new Float32Array(MOTE_COUNT * 3);
  const moteColors = [
    new THREE.Color(0x6cf6ff),
    new THREE.Color(0x88ffca),
    new THREE.Color(0xffe18a),
    new THREE.Color(0xd2b4ff)
  ];
  for (let i = 0; i < MOTE_COUNT; i++) {
    const r = 1.2 + Math.sqrt(mRand()) * 13.5;
    const a = mRand() * Math.PI * 2;
    const y = 0.25 + mRand() * 3.8;
    mBase[i * 3] = Math.cos(a) * r;
    mBase[i * 3 + 1] = y;
    mBase[i * 3 + 2] = Math.sin(a) * r;
    mPos[i * 3] = mBase[i * 3];
    mPos[i * 3 + 1] = y;
    mPos[i * 3 + 2] = mBase[i * 3 + 2];
    const c = moteColors[Math.floor(mRand() * moteColors.length)];
    mCol[i * 3] = c.r;
    mCol[i * 3 + 1] = c.g;
    mCol[i * 3 + 2] = c.b;
    mPhase[i] = mRand() * Math.PI * 2;
  }
  const moteGeo = new THREE.BufferGeometry();
  const motePosAttr = new THREE.BufferAttribute(mPos, 3);
  moteGeo.setAttribute('position', motePosAttr);
  moteGeo.setAttribute('color', new THREE.BufferAttribute(mCol, 3));
  const moteMat = new THREE.PointsMaterial({
    size: 0.24,
    map: mats.haloCyanTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const motePoints = new THREE.Points(moteGeo, moteMat);
  group.add(motePoints);

  // Reusable 160-Particle 3D Spark Burst / Fireworks Pool
  const BURST_MAX = 160;
  const bPos = new Float32Array(BURST_MAX * 3);
  const bCol = new Float32Array(BURST_MAX * 3);
  const bVel = new Float32Array(BURST_MAX * 3);
  const bLife = new Float32Array(BURST_MAX);
  const bMaxLife = new Float32Array(BURST_MAX);
  for (let i = 0; i < BURST_MAX; i++) {
    bPos[i * 3 + 1] = -999;
    bLife[i] = 0;
  }
  const burstGeo = new THREE.BufferGeometry();
  const burstPosAttr = new THREE.BufferAttribute(bPos, 3);
  const burstColAttr = new THREE.BufferAttribute(bCol, 3);
  burstGeo.setAttribute('position', burstPosAttr);
  burstGeo.setAttribute('color', burstColAttr);
  const burstMat = new THREE.PointsMaterial({
    size: 0.36,
    map: mats.haloWarmTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const burstPoints = new THREE.Points(burstGeo, burstMat);
  burstPoints.frustumCulled = false;
  group.add(burstPoints);

  let cursor = 0;
  const tmpColor = new THREE.Color();
  function burst(x, y, z, colorHex = 0x58f4ff, count = 22, speed = 3.2) {
    tmpColor.setHex(colorHex);
    for (let k = 0; k < count; k++) {
      const idx = cursor;
      cursor = (cursor + 1) % BURST_MAX;
      bPos[idx * 3] = x;
      bPos[idx * 3 + 1] = y;
      bPos[idx * 3 + 2] = z;
      const theta = Math.random() * Math.PI * 2;
      const up = 0.35 + Math.random() * 0.95;
      const spd = speed * (0.45 + Math.random() * 0.85);
      bVel[idx * 3] = Math.cos(theta) * spd * 0.72;
      bVel[idx * 3 + 1] = up * spd;
      bVel[idx * 3 + 2] = Math.sin(theta) * spd * 0.72;
      bCol[idx * 3] = tmpColor.r;
      bCol[idx * 3 + 1] = tmpColor.g;
      bCol[idx * 3 + 2] = tmpColor.b;
      const life = 0.75 + Math.random() * 0.65;
      bLife[idx] = life;
      bMaxLife[idx] = life;
    }
    burstPosAttr.needsUpdate = true;
    burstColAttr.needsUpdate = true;
  }

  // Reusable Pool of 5 Luminous Expanding 3D Ground Shockwave Rings
  const waves = [];
  for (let i = 0; i < 5; i++) {
    const wMat = new THREE.MeshBasicMaterial({
      color: 0x58f4ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const wMesh = new THREE.Mesh(new THREE.RingGeometry(0.74, 1.0, 48), wMat);
    wMesh.rotation.x = -Math.PI / 2;
    wMesh.visible = false;
    group.add(wMesh);
    waves.push({ mesh: wMesh, mat: wMat, t: 0, dur: 1, maxR: 4, active: false });
  }
  let waveCursor = 0;

  function shockwave(x, z, colorHex = 0x58f4ff, maxR = 6.5, dur = 1.05) {
    const w = waves[waveCursor];
    waveCursor = (waveCursor + 1) % waves.length;
    w.mesh.position.set(x, 0.045, z);
    w.mat.color.setHex(colorHex);
    w.t = 0;
    w.dur = dur;
    w.maxR = maxR;
    w.active = true;
    w.mesh.visible = true;
    w.mesh.scale.setScalar(0.4);
    w.mat.opacity = 0.85;
  }

  function update(t, dt) {
    // Drift zero-G lunar motes gently upward
    for (let i = 0; i < MOTE_COUNT; i++) {
      const ph = mPhase[i];
      const bx = mBase[i * 3];
      const by = mBase[i * 3 + 1];
      const bz = mBase[i * 3 + 2];
      mPos[i * 3] = bx + Math.sin(t * 0.45 + ph) * 0.38;
      mPos[i * 3 + 1] = 0.25 + ((by + t * 0.22) % 4.0);
      mPos[i * 3 + 2] = bz + Math.cos(t * 0.4 + ph * 1.3) * 0.38;
    }
    motePosAttr.needsUpdate = true;

    // Update 3D spark bursts with gentle lunar gravity
    let anyBurst = false;
    for (let i = 0; i < BURST_MAX; i++) {
      if (bLife[i] <= 0) continue;
      anyBurst = true;
      bLife[i] -= dt;
      if (bLife[i] <= 0) {
        bPos[i * 3 + 1] = -999;
        continue;
      }
      bVel[i * 3 + 1] -= 4.2 * dt; // Low-G lunar gravity!
      bPos[i * 3] += bVel[i * 3] * dt;
      bPos[i * 3 + 1] = Math.max(0.05, bPos[i * 3 + 1] + bVel[i * 3 + 1] * dt);
      bPos[i * 3 + 2] += bVel[i * 3 + 2] * dt;
      const fade = Math.max(0, bLife[i] / bMaxLife[i]);
      bCol[i * 3] *= 0.992 + fade * 0.006;
      bCol[i * 3 + 1] *= 0.992 + fade * 0.006;
      bCol[i * 3 + 2] *= 0.992 + fade * 0.006;
    }
    if (anyBurst) {
      burstPosAttr.needsUpdate = true;
      burstColAttr.needsUpdate = true;
    }

    // Expand luminous ground shockwave rings
    for (const w of waves) {
      if (!w.active) continue;
      w.t += dt;
      const p = w.t / w.dur;
      if (p >= 1) {
        w.active = false;
        w.mesh.visible = false;
        continue;
      }
      const ease = 1 - Math.pow(1 - p, 3);
      w.mesh.scale.setScalar(0.45 + ease * w.maxR);
      w.mat.opacity = (1 - p) * (1 - p) * 0.85;
    }
  }

  return { group, burst, shockwave, update };
}
