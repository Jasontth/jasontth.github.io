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
// GEOMETRY MERGING & SMOOTH BEVELED PRIMITIVES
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
    const g = raw.index ? raw : raw;
    const pos = g.attributes.position;
    if (!pos) continue;
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
    }
    clean.push(g);
    totalVerts += pos.count;
    totalIdx += g.index ? g.index.count : pos.count;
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
    curveSegments: 12
  });
  geo.center();
  applyBoxUVs(geo, uvScale);
  return geo;
}

// ============================================================================
// SPACE STUDIO & NEON CYBER PMREM ENVIRONMENT MAP
// ============================================================================

export function createSpaceStudioEnvMap(renderer) {
  const envScene = new THREE.Scene();
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0.0, '#040814');
  g.addColorStop(0.35, '#0b1830');
  g.addColorStop(0.5, '#1e3c62');
  g.addColorStop(0.58, '#4e6788');
  g.addColorStop(0.78, '#283348');
  g.addColorStop(1.0, '#0c101a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 128);

  const domeTex = new THREE.CanvasTexture(c);
  domeTex.colorSpace = THREE.SRGBColorSpace;
  const domeGeo = new THREE.SphereGeometry(20, 24, 16);
  const domeMat = new THREE.MeshBasicMaterial({ map: domeTex, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  const cardGeo = new THREE.PlaneGeometry(9, 6);
  const whiteBoxMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  const keyCard = new THREE.Mesh(cardGeo, whiteBoxMat);
  keyCard.position.set(11, 11, 10);
  keyCard.lookAt(0, 0, 0);
  envScene.add(keyCard);

  const cyanStripMat = new THREE.MeshBasicMaterial({ color: 0x54f0ff, side: THREE.DoubleSide });
  const cyanStrip = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.2), cyanStripMat);
  cyanStrip.position.set(-12, 5, -10);
  cyanStrip.lookAt(0, 0, 0);
  envScene.add(cyanStrip);

  const emeraldStripMat = new THREE.MeshBasicMaterial({ color: 0x4cffb0, side: THREE.DoubleSide });
  const emStrip = new THREE.Mesh(new THREE.PlaneGeometry(10, 2.0), emeraldStripMat);
  emStrip.position.set(8, 3, -12);
  emStrip.lookAt(0, 0, 0);
  envScene.add(emStrip);

  const moonBounceMat = new THREE.MeshBasicMaterial({ color: 0xd8e4f5, side: THREE.DoubleSide });
  const bounceCard = new THREE.Mesh(new THREE.PlaneGeometry(12, 6), moonBounceMat);
  bounceCard.position.set(0, -8, 6);
  bounceCard.lookAt(0, 0, 0);
  envScene.add(bounceCard);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(envScene, 0.035);

  domeGeo.dispose();
  domeMat.dispose();
  domeTex.dispose();
  cardGeo.dispose();
  whiteBoxMat.dispose();
  cyanStripMat.dispose();
  cyanStrip.geometry.dispose();
  emeraldStripMat.dispose();
  emStrip.geometry.dispose();
  moonBounceMat.dispose();
  bounceCard.geometry.dispose();
  pmrem.dispose();

  return rt.texture;
}

// ============================================================================
// FAST SOBEL NORMAL ENGINE & LEAN PROCEDURAL PBR TEXTURES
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

function addFastGrain(ctx, w, h, rand, amplitude = 14) {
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

function makeWhiteLunarRegolithPBR() {
  const size = 512;
  const cA = document.createElement('canvas');
  const cH = document.createElement('canvas');
  cA.width = cH.width = size;
  cA.height = cH.height = size;
  const ctxA = cA.getContext('2d', { willReadFrequently: true });
  const ctxH = cH.getContext('2d', { willReadFrequently: true });
  const rand = mulberry32(202612);

  // Crisp luminous white-platinum moon regolith
  ctxA.fillStyle = '#d4dbe8';
  ctxA.fillRect(0, 0, size, size);
  ctxH.fillStyle = '#808080';
  ctxH.fillRect(0, 0, size, size);

  // Organic pale albedo clouds & wind-like solar dust drifts
  for (let i = 0; i < 110; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 28 + rand() * 88;
    const light = rand() > 0.45;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const cx = x + ox;
        const cy = y + oy;
        if (cx < -r || cx > size + r || cy < -r || cy > size + r) continue;
        const ga = ctxA.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
        ga.addColorStop(0, light ? 'rgba(246, 250, 255, 0.25)' : 'rgba(155, 168, 190, 0.22)');
        ga.addColorStop(1, 'rgba(212, 219, 232, 0)');
        ctxA.fillStyle = ga;
        ctxA.beginPath();
        ctxA.arc(cx, cy, r, 0, Math.PI * 2);
        ctxA.fill();

        const gh = ctxH.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
        gh.addColorStop(0, light ? 'rgba(175, 175, 175, 0.22)' : 'rgba(85, 85, 85, 0.22)');
        gh.addColorStop(1, 'rgba(128, 128, 128, 0)');
        ctxH.fillStyle = gh;
        ctxH.beginPath();
        ctxH.arc(cx, cy, r, 0, Math.PI * 2);
        ctxH.fill();
      }
    }
  }

  // Soft low-contrast eroded micro-craters
  for (let i = 0; i < 14; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 10 + rand() * 24;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const cx = x + ox;
        const cy = y + oy;
        if (cx < -r * 1.4 || cx > size + r * 1.4 || cy < -r * 1.4 || cy > size + r * 1.4) continue;
        const hg = ctxH.createRadialGradient(cx, cy, r * 0.1, cx, cy, r * 1.3);
        hg.addColorStop(0, 'rgba(82, 82, 82, 0.34)');
        hg.addColorStop(0.75, 'rgba(170, 170, 170, 0.22)');
        hg.addColorStop(1, 'rgba(128, 128, 128, 0)');
        ctxH.fillStyle = hg;
        ctxH.beginPath();
        ctxH.arc(cx, cy, r * 1.3, 0, Math.PI * 2);
        ctxH.fill();
      }
    }
  }

  // Fine bright quartz & silver basalt grains
  for (let i = 0; i < 950; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const s = 0.7 + rand() * 1.4;
    ctxA.fillStyle = rand() > 0.4 ? 'rgba(255,255,255,0.32)' : 'rgba(120,132,154,0.24)';
    ctxA.fillRect(px, py, s, s);
  }

  addFastGrain(ctxA, size, size, rand, 14);
  addFastGrain(ctxH, size, size, rand, 20);

  const map = new THREE.CanvasTexture(cA);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(5, 5);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = heightToNormalTexture(cH, 2.0, 5, 5);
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

  ctxA.fillStyle = '#111620';
  ctxA.fillRect(0, 0, size, size);
  ctxH.fillStyle = '#909090';
  ctxH.fillRect(0, 0, size, size);

  // Sleek interlocking hex-tile carbon deck seams
  const r = 24;
  const dx = r * 1.5;
  const dy = r * Math.sqrt(3);
  ctxA.strokeStyle = 'rgba(72, 92, 124, 0.35)';
  ctxA.lineWidth = 1.6;
  ctxH.strokeStyle = '#3c3c3c';
  ctxH.lineWidth = 2.0;
  for (let col = -1; col < 18; col++) {
    for (let row = -1; row < 16; row++) {
      const cx = col * dx;
      const cy = row * dy + (col & 1 ? dy * 0.5 : 0);
      if (Math.hypot(cx - 256, cy - 256) > 250) continue;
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

  // Aerospace SpaceX landing zone concentric rings & compass ticks
  const cx = 256;
  const cy = 256;
  ctxA.strokeStyle = 'rgba(235, 245, 255, 0.65)';
  ctxA.lineWidth = 4;
  ctxA.beginPath();
  ctxA.arc(cx, cy, 224, 0, Math.PI * 2);
  ctxA.stroke();

  ctxA.strokeStyle = 'rgba(56, 242, 255, 0.72)';
  ctxA.lineWidth = 2.5;
  ctxA.setLineDash([20, 14]);
  ctxA.beginPath();
  ctxA.arc(cx, cy, 178, 0, Math.PI * 2);
  ctxA.stroke();
  ctxA.setLineDash([]);

  // Center brushed steel/cyan landing X + circle
  ctxA.fillStyle = '#182030';
  ctxA.strokeStyle = '#38f2ff';
  ctxA.lineWidth = 3;
  ctxA.beginPath();
  ctxA.arc(cx, cy, 56, 0, Math.PI * 2);
  ctxA.fill();
  ctxA.stroke();

  ctxA.strokeStyle = 'rgba(255, 255, 255, 0.8)';
  ctxA.lineWidth = 5;
  ctxA.beginPath();
  ctxA.moveTo(cx - 26, cy - 26);
  ctxA.lineTo(cx + 26, cy + 26);
  ctxA.moveTo(cx + 26, cy - 26);
  ctxA.lineTo(cx - 26, cy + 26);
  ctxA.stroke();

  addFastGrain(ctxA, size, size, rand, 10);
  const map = new THREE.CanvasTexture(cA);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const normalMap = heightToNormalTexture(cH, 1.8, 1, 1);
  return { map, normalMap };
}

function makeStarshipHullPBR() {
  const size = 256;
  const cA = document.createElement('canvas');
  const cH = document.createElement('canvas');
  cA.width = cH.width = size;
  cA.height = cH.height = size;
  const ctxA = cA.getContext('2d', { willReadFrequently: true });
  const ctxH = cH.getContext('2d', { willReadFrequently: true });
  const rand = mulberry32(309);

  const grad = ctxA.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0.0, '#d8e0ec');
  grad.addColorStop(0.35, '#f2f6fc');
  grad.addColorStop(0.7, '#cfd8e6');
  grad.addColorStop(1.0, '#e5ecf5');
  ctxA.fillStyle = grad;
  ctxA.fillRect(0, 0, size, size);

  ctxH.fillStyle = '#b4b4b4';
  ctxH.fillRect(0, 0, size, size);

  // Horizontal stainless steel ring welds
  ctxA.strokeStyle = 'rgba(50, 60, 78, 0.35)';
  ctxA.lineWidth = 2;
  ctxH.strokeStyle = '#686868';
  ctxH.lineWidth = 2;
  for (let y = 24; y < size; y += 28) {
    ctxA.beginPath();
    ctxA.moveTo(0, y);
    ctxA.lineTo(size, y);
    ctxA.stroke();
    ctxH.beginPath();
    ctxH.moveTo(0, y);
    ctxH.lineTo(size, y);
    ctxH.stroke();
  }
  addFastGrain(ctxA, size, size, rand, 8);
  const map = new THREE.CanvasTexture(cA);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = heightToNormalTexture(cH, 1.4, 1, 1);
  return { map, normalMap };
}

function makeSolarPanelTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#091b3e';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(130, 224, 255, 0.42)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= size; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBitcoinTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');

  const g = ctx.createRadialGradient(96, 86, 12, 128, 128, 128);
  g.addColorStop(0, '#fff0a8');
  g.addColorStop(0.55, '#f7b228');
  g.addColorStop(1, '#c47b08');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  // Subtle circuit traces around rim
  ctx.strokeStyle = 'rgba(125, 70, 0, 0.45)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(128, 128, 108, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(128, 128, 92, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 95, 128 + Math.sin(a) * 95);
    ctx.lineTo(128 + Math.cos(a) * 107, 128 + Math.sin(a) * 107);
    ctx.stroke();
  }

  // Crisp Bitcoin ₿ emblem
  ctx.fillStyle = '#fff9d6';
  ctx.strokeStyle = '#8b5100';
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

function makeHackerScreenTexture(header, lines, accent = '#38f2ff') {
  const w = 256;
  const h = 160;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#070e1c';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  ctx.fillStyle = accent;
  ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(header, 14, 24);

  ctx.fillStyle = 'rgba(218, 244, 255, 0.88)';
  ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], 14, 48 + i * 20);
  }

  // Mini telemetry bar sparkline
  for (let i = 0; i < 16; i++) {
    const bh = 8 + ((Math.sin(i * 1.4) + 1) * 0.5) * 20;
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.65;
    ctx.fillRect(14 + i * 14, h - 14 - bh, 8, bh);
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeHKFlagTexture() {
  const w = 512;
  const h = 340;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#de241c';
  ctx.fillRect(0, 0, w, h);

  const cx = w * 0.5;
  const cy = h * 0.5;
  const r = h * 0.3;

  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 5; i++) {
    ctx.save();
    ctx.rotate((i * 2 * Math.PI) / 5);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-r * 0.44, -r * 0.24, -r * 0.5, -r * 0.88, -r * 0.05, -r * 0.98);
    ctx.bezierCurveTo(r * 0.16, -r * 0.92, r * 0.36, -r * 0.64, r * 0.22, -r * 0.34);
    ctx.bezierCurveTo(r * 0.12, -r * 0.14, r * 0.08, -r * 0.05, 0, 0);
    ctx.fill();

    ctx.strokeStyle = '#de241c';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.09);
    ctx.quadraticCurveTo(r * 0.04, -r * 0.38, -r * 0.04, -r * 0.55);
    ctx.stroke();

    ctx.fillStyle = '#de241c';
    const sx = -r * 0.045;
    const sy = -r * 0.64;
    ctx.beginPath();
    for (let s = 0; s < 10; s++) {
      const sr = s % 2 === 0 ? r * 0.068 : r * 0.028;
      const sa = -Math.PI / 2 + (s * Math.PI) / 5;
      const px = sx + Math.cos(sa) * sr;
      const py = sy + Math.sin(sa) * sr;
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSpaceSkyTexture() {
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const rand = mulberry32(4242);

  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0.0, '#010308');
  sky.addColorStop(0.45, '#040916');
  sky.addColorStop(0.75, '#071226');
  sky.addColorStop(1.0, '#02050d');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Subtle futuristic cyan-indigo cosmic nebula / Milky Way band
  ctx.save();
  ctx.translate(w * 0.5, h * 0.42);
  ctx.rotate(-0.24);
  const mw = ctx.createLinearGradient(0, -90, 0, 90);
  mw.addColorStop(0.0, 'rgba(18, 45, 92, 0)');
  mw.addColorStop(0.5, 'rgba(38, 128, 198, 0.16)');
  mw.addColorStop(1.0, 'rgba(18, 45, 92, 0)');
  ctx.fillStyle = mw;
  ctx.fillRect(-w, -90, w * 2, 180);
  for (let i = 0; i < 65; i++) {
    const px = (rand() - 0.5) * w * 1.1;
    const py = (rand() - 0.5) * 90;
    const rad = 24 + rand() * 58;
    const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
    const tint = rand() > 0.5 ? 'rgba(56, 210, 255, 0.07)' : 'rgba(105, 130, 255, 0.06)';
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
  og.addColorStop(0.0, '#9bd0ec');
  og.addColorStop(0.14, '#184b86');
  og.addColorStop(0.5, '#0c376d');
  og.addColorStop(0.86, '#184b86');
  og.addColorStop(1.0, '#9bd0ec');
  ctxD.fillStyle = og;
  ctxD.fillRect(0, 0, w, h);

  ctxN.fillStyle = '#000000';
  ctxN.fillRect(0, 0, w, h);

  const continents = [
    [125, 105, 48, 32, 0.3, '#3c6b47'],
    [160, 142, 32, 40, -0.2, '#4a7a50'],
    [260, 96, 58, 34, 0.15, '#527849'],
    [278, 138, 38, 44, 0.1, '#988860'],
    [355, 102, 65, 38, -0.15, '#496d46'],
    [410, 160, 34, 24, 0.25, '#8f7452']
  ];
  for (const [cx, cy, rx, ry, rot, col] of continents) {
    ctxD.save();
    ctxD.translate(cx, cy);
    ctxD.rotate(rot);
    ctxD.fillStyle = 'rgba(42, 132, 170, 0.55)';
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
      ctxN.fillStyle = `rgba(255, 206, 118, ${0.45 + rand() * 0.5})`;
      ctxN.beginPath();
      ctxN.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * (ry / rx), 0.9 + rand() * 1.1, 0, Math.PI * 2);
      ctxN.fill();
    }
  }

  ctxD.fillStyle = '#eef4fa';
  ctxD.fillRect(0, 0, w, 16);
  ctxD.fillRect(0, h - 15, w, 15);

  ctxC.clearRect(0, 0, w, h);
  for (let i = 0; i < 160; i++) {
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
      g.addColorStop(0, `rgba(255, 255, 255, ${0.35 + rand() * 0.4})`);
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

function makeContactShadowTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  g.addColorStop(0, 'rgba(4, 10, 22, 0.65)');
  g.addColorStop(0.55, 'rgba(6, 12, 26, 0.28)');
  g.addColorStop(1, 'rgba(6, 12, 26, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ============================================================================
// MATERIAL LIBRARY (HIGH CONTRAST WHITE MOON + SPACEX BLACK + CYBER NEON)
// ============================================================================

export function createMaterialLibrary(envTex = null) {
  const regolith = makeWhiteLunarRegolithPBR();
  const plaza = makeCyberPlazaPBR();
  const starshipHull = makeStarshipHullPBR();
  const solarTex = makeSolarPanelTexture();
  const btcTex = makeBitcoinTexture();
  const contactTex = makeContactShadowTexture();

  const mats = {
    lunarGround: new THREE.MeshStandardMaterial({
      map: regolith.map,
      normalMap: regolith.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.88,
      metalness: 0.02
    }),
    cyberPlaza: new THREE.MeshStandardMaterial({
      map: plaza.map,
      normalMap: plaza.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.42,
      metalness: 0.35,
      envMap: envTex,
      envMapIntensity: 0.55
    }),
    obsidianCarbon: new THREE.MeshStandardMaterial({
      color: 0x121620,
      roughness: 0.34,
      metalness: 0.48,
      envMap: envTex,
      envMapIntensity: 0.75
    }),
    spaceWhite: new THREE.MeshPhysicalMaterial({
      color: 0xf4f7fc,
      roughness: 0.24,
      metalness: 0.1,
      clearcoat: 0.42,
      envMap: envTex,
      envMapIntensity: 0.65
    }),
    starshipSteel: new THREE.MeshPhysicalMaterial({
      map: starshipHull.map,
      normalMap: starshipHull.normalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      color: 0xeaf0f8,
      roughness: 0.16,
      metalness: 0.9,
      clearcoat: 0.85,
      clearcoatRoughness: 0.08,
      envMap: envTex,
      envMapIntensity: 1.35
    }),
    cyberSteel: new THREE.MeshPhysicalMaterial({
      color: 0xdbe3ee,
      roughness: 0.22,
      metalness: 0.88,
      clearcoat: 0.45,
      clearcoatRoughness: 0.14,
      envMap: envTex,
      envMapIntensity: 1.3
    }),
    model3Paint: new THREE.MeshPhysicalMaterial({
      color: 0xf7f9fc,
      roughness: 0.12,
      metalness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMap: envTex,
      envMapIntensity: 1.25
    }),
    armorGlass: new THREE.MeshPhysicalMaterial({
      color: 0x0b1628,
      roughness: 0.05,
      metalness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMap: envTex,
      envMapIntensity: 1.5
    }),
    domeGlass: new THREE.MeshPhysicalMaterial({
      color: 0xbef2ff,
      roughness: 0.04,
      metalness: 0.08,
      transparent: true,
      opacity: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      depthWrite: false,
      envMap: envTex,
      envMapIntensity: 1.5
    }),
    goldVisor: new THREE.MeshPhysicalMaterial({
      color: 0xf5c452,
      roughness: 0.06,
      metalness: 0.96,
      clearcoat: 1.0,
      envMap: envTex,
      envMapIntensity: 1.6
    }),
    bitcoinGold: new THREE.MeshPhysicalMaterial({
      map: btcTex,
      color: 0xffd15c,
      emissive: 0x5c3700,
      emissiveIntensity: 0.35,
      roughness: 0.18,
      metalness: 0.92,
      clearcoat: 1.0,
      envMap: envTex,
      envMapIntensity: 1.4
    }),
    bitcoinRim: new THREE.MeshPhysicalMaterial({
      color: 0xf5b126,
      emissive: 0x5c3700,
      emissiveIntensity: 0.28,
      roughness: 0.16,
      metalness: 0.94,
      clearcoat: 1.0,
      envMap: envTex,
      envMapIntensity: 1.4
    }),
    jadeRabbitMat: new THREE.MeshPhysicalMaterial({
      color: 0xf2fbff,
      emissive: 0x0c3440,
      emissiveIntensity: 0.22,
      roughness: 0.2,
      metalness: 0.05,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
      envMap: envTex,
      envMapIntensity: 0.85
    }),
    tireRubber: new THREE.MeshStandardMaterial({
      color: 0x151820,
      roughness: 0.86,
      metalness: 0.06
    }),
    titanium: new THREE.MeshStandardMaterial({
      color: 0x9aa6b8,
      roughness: 0.26,
      metalness: 0.85,
      envMap: envTex,
      envMapIntensity: 1.0
    }),
    solarPanel: new THREE.MeshPhysicalMaterial({
      map: solarTex,
      roughness: 0.14,
      metalness: 0.45,
      clearcoat: 0.9,
      envMap: envTex,
      envMapIntensity: 1.15
    }),
    glowCyan: new THREE.MeshStandardMaterial({
      color: 0x9ef8ff,
      emissive: 0x38f2ff,
      emissiveIntensity: 2.2,
      roughness: 0.15
    }),
    glowEmerald: new THREE.MeshStandardMaterial({
      color: 0xafffd4,
      emissive: 0x38ff9c,
      emissiveIntensity: 2.0,
      roughness: 0.15
    }),
    glowWhite: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xdff6ff,
      emissiveIntensity: 2.4,
      roughness: 0.12
    }),
    glowCrimson: new THREE.MeshStandardMaterial({
      color: 0xff98aa,
      emissive: 0xff284d,
      emissiveIntensity: 2.2,
      roughness: 0.15
    }),
    glowAmber: new THREE.MeshStandardMaterial({
      color: 0xffe49e,
      emissive: 0xf7a81b,
      emissiveIntensity: 2.0,
      roughness: 0.15
    }),
    glowPurple: new THREE.MeshStandardMaterial({
      color: 0xdfd0ff,
      emissive: 0xa678ff,
      emissiveIntensity: 2.1,
      roughness: 0.15
    }),
    hkFlagMat: new THREE.MeshStandardMaterial({
      map: makeHKFlagTexture(),
      roughness: 0.62,
      metalness: 0.05,
      side: THREE.DoubleSide
    }),
    screenWork: new THREE.MeshStandardMaterial({
      map: makeHackerScreenTexture('STARSHIP // WORK', ['AAHK · IT TRAINEE 25', 'SYS: DATA & DELIVERY', 'PROPULSION: NOMINAL', 'BURN: LOCKED'], '#38f2ff'),
      emissiveMap: makeHackerScreenTexture('STARSHIP // WORK', ['AAHK · IT TRAINEE 25', 'SYS: DATA & DELIVERY', 'PROPULSION: NOMINAL', 'BURN: LOCKED'], '#38f2ff'),
      emissive: 0xffffff,
      emissiveIntensity: 1.15,
      roughness: 0.18
    }),
    screenEdu: new THREE.MeshStandardMaterial({
      map: makeHackerScreenTexture('CUHK // DATA LAB', ['BSC DATA SCIENCE', 'HONOURS: FIRST CLASS', 'NEURAL GRID: ACTIVE', 'TELEMETRY: CLEAN'], '#38ff9c'),
      emissiveMap: makeHackerScreenTexture('CUHK // DATA LAB', ['BSC DATA SCIENCE', 'HONOURS: FIRST CLASS', 'NEURAL GRID: ACTIVE', 'TELEMETRY: CLEAN'], '#38ff9c'),
      emissive: 0xffffff,
      emissiveIntensity: 1.15,
      roughness: 0.18
    }),
    screenProjects: new THREE.MeshStandardMaterial({
      map: makeHackerScreenTexture('CYBER LAB // BUILDS', ['APPLIED NLP MODELS', 'DATA HACKATHONS', 'INTERACTIVE WEBGL', 'STATUS: DEPLOYED'], '#ff4d6d'),
      emissiveMap: makeHackerScreenTexture('CYBER LAB // BUILDS', ['APPLIED NLP MODELS', 'DATA HACKATHONS', 'INTERACTIVE WEBGL', 'STATUS: DEPLOYED'], '#ff4d6d'),
      emissive: 0xffffff,
      emissiveIntensity: 1.15,
      roughness: 0.18
    }),
    screenContact: new THREE.MeshStandardMaterial({
      map: makeHackerScreenTexture('STARLINK // UPLINK', ['SIGNAL: 99.8% LOCK', 'PM · DATA · TECH', 'MAIL · IN · GITHUB', 'CHANNEL: OPEN'], '#b48cff'),
      emissiveMap: makeHackerScreenTexture('STARLINK // UPLINK', ['SIGNAL: 99.8% LOCK', 'PM · DATA · TECH', 'MAIL · IN · GITHUB', 'CHANNEL: OPEN'], '#b48cff'),
      emissive: 0xffffff,
      emissiveIntensity: 1.15,
      roughness: 0.18
    }),
    contactShadowMat: new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1
    })
  };

  return mats;
}

function addContactShadow(parent, rx, rz = rx, y = 0.014) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(rx * 2, rz * 2), null);
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  parent.add(m);
  return m;
}

function addTriggerRing(group, r, colorHex) {
  const ringMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.34,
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
    opacity: 0.14,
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
// 1. BRIGHT WHITE LUNAR TERRAIN + OBSIDIAN CYBER LANDING PLAZA + LED AVENUES
// ============================================================================

export function createLunarBaseTerrain(mats) {
  const group = new THREE.Group();

  // Compact high-efficiency sculpted lunar surface (76x76 at 64x64 segs)
  const groundGeo = new THREE.PlaneGeometry(76, 76, 64, 64);
  groundGeo.rotateX(-Math.PI / 2);

  const pos = groundGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const ang = Math.atan2(z, x);
    let y = 0;

    if (r > 13.8) {
      if (r <= 24.0) {
        const t = (r - 13.8) / 10.2;
        const smooth = t * t * (3 - 2 * t);
        y -= smooth * 2.5;
      } else {
        const mT = Math.min(1, (r - 24.0) / 13.0);
        const ridgeNoise =
          Math.abs(Math.sin(ang * 6.0 + 0.5)) * 1.9 +
          Math.sin(ang * 11.0) * 0.75 +
          Math.cos(ang * 3.0) * 0.65;
        y += -2.5 + Math.sin(mT * Math.PI * 0.74) * (3.1 + ridgeNoise);
      }
    } else if (r > 4.2) {
      // Gentle natural dust ripple + seamless soft lunar craters outside central pads
      const distStations = Math.min(
        Math.hypot(x - 7.6, z + 6.2),
        Math.hypot(x + 7.6, z + 6.2),
        Math.hypot(x + 7.6, z - 5.6),
        Math.hypot(x - 7.6, z - 5.6),
        Math.hypot(x + 4.8, z - 3.6),
        Math.hypot(x - 4.6, z - 2.4)
      );
      if (distStations > 3.2) {
        y += Math.sin(x * 0.55 + z * 0.35) * 0.024;
        for (const [cx, cz, cr, depth] of [
          [0, -9.8, 2.2, 0.34],
          [-11.8, -0.4, 2.4, 0.38],
          [11.6, -0.4, 2.3, 0.36],
          [0, 9.4, 2.6, 0.4]
        ]) {
          const d = Math.hypot(x - cx, z - cz) / cr;
          if (d < 1.35) {
            const bowl = Math.max(0, 1 - d * d);
            const rim = Math.exp(-Math.pow((d - 0.92) * 3.8, 2));
            y += rim * depth * 0.42 - bowl * bowl * depth;
          }
        }
      }
    }
    pos.setY(i, y);
  }
  groundGeo.computeVertexNormals();

  const groundMesh = new THREE.Mesh(groundGeo, mats.lunarGround);
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  // Central Obsidian Hex Landing Plaza (r = 3.65)
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(3.65, 3.74, 0.08, 64), mats.cyberPlaza);
  plaza.position.y = 0.02;
  plaza.receiveShadow = true;
  group.add(plaza);

  const plazaRim = new THREE.Mesh(new THREE.TorusGeometry(3.72, 0.08, 14, 64), mats.obsidianCarbon);
  plazaRim.rotation.x = Math.PI / 2;
  plazaRim.position.y = 0.03;
  plazaRim.castShadow = true;
  plazaRim.receiveShadow = true;
  group.add(plazaRim);

  const plazaLed = new THREE.Mesh(new THREE.TorusGeometry(3.64, 0.022, 10, 64), mats.glowCyan);
  plazaLed.rotation.x = Math.PI / 2;
  plazaLed.position.y = 0.07;
  group.add(plazaLed);

  // 4 Sleek Cyber Light Pylons on cardinal/diagonal plaza rim
  for (const ang of [Math.PI * 0.25, Math.PI * 0.75, -Math.PI * 0.25, -Math.PI * 0.75]) {
    const px = Math.cos(ang) * 3.85;
    const pz = Math.sin(ang) * 3.85;
    const pylon = new THREE.Group();
    pylon.position.set(px, 0, pz);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.45, 24), mats.obsidianCarbon);
    base.position.y = 0.22;
    base.castShadow = true;
    const led = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.14, 24), mats.glowCyan);
    led.position.y = 0.51;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.06, 24), mats.titanium);
    cap.position.y = 0.61;
    pylon.add(base, led, cap);
    group.add(pylon);
  }

  // 4 Sleek Carbon & Cyan-LED Walkways radiating cleanly from plaza to all 4 stations
  const lanes = [
    [2.6, -2.1, 6.2, -5.0, mats.glowCyan],
    [-2.6, -2.1, -6.2, -5.0, mats.glowEmerald],
    [-2.6, 1.9, -6.0, 4.4, mats.glowCrimson],
    [2.6, 1.9, 6.0, 4.4, mats.glowPurple]
  ];
  for (const [ax, az, bx, bz, ledMat] of lanes) {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    const angle = Math.atan2(dx, dz);

    const runner = new THREE.Mesh(createRoundedBoxGeo(0.95, 0.045, len, 0.015, 3), mats.obsidianCarbon);
    runner.position.set((ax + bx) * 0.5, 0.02, (az + bz) * 0.5);
    runner.rotation.y = angle;
    runner.receiveShadow = true;
    group.add(runner);

    for (const s of [-0.42, 0.42]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.02, len - 0.1), ledMat);
      strip.position.set(
        (ax + bx) * 0.5 + Math.cos(angle) * s,
        0.046,
        (az + bz) * 0.5 - Math.sin(angle) * s
      );
      strip.rotation.y = angle;
      group.add(strip);
    }
  }

  return { group };
}

// ============================================================================
// 2. REALISTIC HUMAN SPACEX EVA ASTRONAUT (GOLD REFLECTIVE VISOR)
// ============================================================================

export function createSpaceXAstronaut(mats) {
  const root = new THREE.Group();
  const rig = new THREE.Group();
  root.add(rig);

  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 0.88), mats.contactShadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;
  root.add(shadow);

  // Realistic human proportions (~1.84m total height)
  function makeLeg(side) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.13, 0.82, 0);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.088, 0.26, 12, 24), mats.spaceWhite);
    thigh.position.y = -0.18;
    const kneePad = new THREE.Mesh(createRoundedBoxGeo(0.15, 0.1, 0.15, 0.03, 3), mats.obsidianCarbon);
    kneePad.position.set(0, -0.37, 0.01);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.076, 0.24, 12, 24), mats.spaceWhite);
    shin.position.y = -0.56;

    const bootBase = new THREE.Mesh(createRoundedBoxGeo(0.17, 0.11, 0.27, 0.035, 3), mats.obsidianCarbon);
    bootBase.position.set(0, -0.76, 0.045);
    const bootUpper = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.09, 0.11, 24), mats.spaceWhite);
    bootUpper.position.set(0, -0.69, 0.01);

    hip.add(thigh, kneePad, shin, bootUpper, bootBase);
    return hip;
  }
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);
  rig.add(leftLeg, rightLeg);

  // Sculpted Pelvis & White SpaceX EVA Torso
  const torso = new THREE.Group();
  torso.position.y = 1.08;
  rig.add(torso);

  const pelvis = new THREE.Mesh(createRoundedBoxGeo(0.38, 0.17, 0.24, 0.055, 4), mats.obsidianCarbon);
  pelvis.position.y = -0.22;
  torso.add(pelvis);

  const chestPts = [
    new THREE.Vector2(0.01, -0.19),
    new THREE.Vector2(0.185, -0.17),
    new THREE.Vector2(0.225, 0.02),
    new THREE.Vector2(0.235, 0.19),
    new THREE.Vector2(0.145, 0.3),
    new THREE.Vector2(0.01, 0.32)
  ];
  const chest = new THREE.Mesh(new THREE.LatheGeometry(chestPts, 32), mats.spaceWhite);
  chest.scale.set(1.08, 1.0, 0.72);
  torso.add(chest);

  // Black carbon shoulder seams & spine trim
  for (const s of [-1, 1]) {
    const seam = new THREE.Mesh(createRoundedBoxGeo(0.055, 0.36, 0.21, 0.015, 3), mats.obsidianCarbon);
    seam.position.set(s * 0.15, 0.08, 0.01);
    seam.rotation.z = s * -0.16;
    torso.add(seam);
  }

  // Chest Telemetry Plate + Glowing Cyan Status Strip
  const chestPanel = new THREE.Mesh(createRoundedBoxGeo(0.18, 0.14, 0.04, 0.018, 3), mats.obsidianCarbon);
  chestPanel.position.set(0, 0.11, 0.16);
  const chestLed = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.022, 0.01), mats.glowCyan);
  chestLed.position.set(0, 0.11, 0.182);
  torso.add(chestPanel, chestLed);

  // Slim SpaceX Life-Support Backpack + Twin Micro-Thruster Nozzles
  const pack = new THREE.Group();
  pack.position.set(0, 0.08, -0.18);
  torso.add(pack);
  pack.add(new THREE.Mesh(createRoundedBoxGeo(0.32, 0.42, 0.14, 0.045, 4), mats.spaceWhite));
  pack.add(new THREE.Mesh(createRoundedBoxGeo(0.22, 0.24, 0.04, 0.015, 3), mats.obsidianCarbon).translateZ(-0.075));
  pack.add(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.018, 0.015), mats.glowCyan).translateY(0.13).translateZ(-0.095));
  for (const s of [-0.08, 0.08]) {
    const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.036, 0.08, 18), mats.titanium);
    noz.position.set(s, -0.23, -0.02);
    pack.add(noz);
  }

  // Articulated Arms + Black Tactical Gloves
  function makeArm(side) {
    const sh = new THREE.Group();
    sh.position.set(side * 0.265, 0.21, 0);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.076, 20, 16), mats.obsidianCarbon);
    sh.add(cap);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.3, 12, 24), mats.spaceWhite);
    arm.position.set(side * 0.025, -0.19, 0);
    arm.rotation.z = side * 0.14;
    sh.add(arm);
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.014, 10, 20), mats.obsidianCarbon);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.set(side * 0.05, -0.35, 0.01);
    sh.add(cuff);
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.068, 20, 16), mats.obsidianCarbon);
    glove.scale.set(0.88, 1.15, 1.0);
    glove.position.set(side * 0.058, -0.41, 0.02);
    sh.add(glove);
    return sh;
  }
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  torso.add(leftArm, rightArm);

  // Sleek 3D-Printed SpaceX EVA Helmet with Mirror-Gold Curved Visor
  const head = new THREE.Group();
  head.position.set(0, 0.49, 0);
  torso.add(head);

  const neckCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.155, 0.08, 28), mats.obsidianCarbon);
  neckCollar.position.y = -0.14;
  head.add(neckCollar);

  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.205, 36, 28), mats.spaceWhite);
  shell.scale.set(0.95, 1.06, 1.06);
  head.add(shell);

  // Sculpted Curved Mirror-Gold Reflective Visor embedded cleanly on the front face
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.196, 36, 28), mats.goldVisor);
  visor.scale.set(0.88, 0.8, 0.94);
  visor.position.set(0, 0.01, 0.048);
  head.add(visor);

  // Sleek full black visor bezel frame & bright white LED brow strip
  const brow = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.017, 12, 36), mats.obsidianCarbon);
  brow.scale.set(0.95, 0.84, 1.0);
  brow.position.set(0, 0.015, 0.13);
  brow.rotation.x = 0.08;
  head.add(brow);

  const headlamp = new THREE.Mesh(createRoundedBoxGeo(0.12, 0.022, 0.03, 0.008, 2), mats.glowWhite);
  headlamp.position.set(0, 0.165, 0.165);
  head.add(headlamp);

  setShadows(root, true, true);
  shadow.castShadow = false;
  shadow.receiveShadow = false;

  let walkPhase = 0;
  function animate(dt, speedRatio) {
    const moving = speedRatio > 0.04;
    if (moving) {
      walkPhase += dt * (7.5 + speedRatio * 5.0);
    } else {
      walkPhase += dt * 1.8;
    }
    const swing = moving ? Math.min(0.62, speedRatio * 0.56) : 0;
    const s = Math.sin(walkPhase);
    leftLeg.rotation.x = s * swing;
    rightLeg.rotation.x = -s * swing;
    leftArm.rotation.x = -s * swing * 0.8;
    rightArm.rotation.x = s * swing * 0.8;
    rig.position.y = moving ? Math.abs(Math.cos(walkPhase)) * 0.07 : Math.sin(walkPhase) * 0.015;
    torso.rotation.y = moving ? -s * 0.08 : 0;
    head.rotation.y = moving ? s * 0.05 : Math.sin(walkPhase * 0.45) * 0.08;
  }

  return { group: root, animate };
}

// ============================================================================
// 3. CHINESE JADE MOON RABBIT (玉兔) WITH HOPPING LUNAR PATROL
// ============================================================================

export function createMoonRabbit(mats) {
  const root = new THREE.Group();
  const rig = new THREE.Group();
  root.add(rig);

  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), mats.contactShadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.014;
  root.add(shadow);

  // Expanding cyan low-G dust ring on touchdown
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x38f2ff,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const dustRing = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.25, 32), ringMat);
  dustRing.rotation.x = -Math.PI / 2;
  dustRing.position.y = 0.02;
  root.add(dustRing);

  // Plump silky-smooth porcelain jade body
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 32, 24), mats.jadeRabbitMat);
  body.scale.set(0.92, 0.98, 1.18);
  body.position.set(0, 0.22, -0.02);
  rig.add(body);

  // Glowing slim cyber collar
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.016, 12, 28), mats.glowCyan);
  collar.rotation.x = Math.PI * 0.4;
  collar.position.set(0, 0.34, 0.11);
  rig.add(collar);

  // Smooth sculpted cute head
  const head = new THREE.Group();
  head.position.set(0, 0.42, 0.15);
  rig.add(head);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.16, 32, 24), mats.jadeRabbitMat);
  cranium.scale.set(1.0, 0.92, 1.06);
  head.add(cranium);

  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 16, 12), mats.obsidianCarbon);
    eye.position.set(s * 0.072, 0.03, 0.138);
    head.add(eye);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 8), mats.glowCyan);
    glint.position.set(s * 0.078, 0.038, 0.156);
    head.add(glint);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.018, 14, 10), mats.glowCrimson);
  nose.position.set(0, 0.0, 0.162);
  head.add(nose);

  // Long graceful Jade Ears with glowing cyan inner channel
  const ears = [];
  for (const s of [-1, 1]) {
    const earPivot = new THREE.Group();
    earPivot.position.set(s * 0.065, 0.12, -0.02);
    earPivot.rotation.set(-0.22, 0, s * -0.18);
    const outerEar = new THREE.Mesh(new THREE.CapsuleGeometry(0.034, 0.2, 12, 20), mats.jadeRabbitMat);
    outerEar.scale.set(0.95, 1.0, 0.55);
    outerEar.position.y = 0.12;
    const innerGlow = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.15, 8, 14), mats.glowCyan);
    innerGlow.position.set(0, 0.12, 0.016);
    earPivot.add(outerEar, innerGlow);
    head.add(earPivot);
    ears.push(earPivot);
  }

  // Fluffy rounded tail + springy haunches & front paws
  const tail = new THREE.Mesh(new THREE.SphereGeometry(0.085, 22, 16), mats.jadeRabbitMat);
  tail.position.set(0, 0.18, -0.25);
  rig.add(tail);

  for (const s of [-1, 1]) {
    const haunch = new THREE.Mesh(new THREE.SphereGeometry(0.11, 22, 16), mats.jadeRabbitMat);
    haunch.scale.set(0.75, 1.0, 1.25);
    haunch.position.set(s * 0.16, 0.13, -0.06);
    const hindFoot = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.1, 10, 16), mats.jadeRabbitMat);
    hindFoot.rotation.x = Math.PI / 2;
    hindFoot.position.set(s * 0.15, 0.035, 0.03);
    const frontPaw = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.07, 10, 16), mats.jadeRabbitMat);
    frontPaw.position.set(s * 0.085, 0.08, 0.18);
    rig.add(haunch, hindFoot, frontPaw);
  }

  setShadows(root, true, true);
  shadow.castShadow = false;
  shadow.receiveShadow = false;
  dustRing.castShadow = false;
  dustRing.receiveShadow = false;

  const tmpNext = new THREE.Vector3();
  const rabbitAvoid = [
    [-2.35, -1.85, 1.05],
    [2.35, -1.85, 1.05],
    [-4.8, 3.6, 2.15],
    [4.6, 2.4, 2.05],
    [0, 1.2, 0.95]
  ];
  function orbitPoint(theta, out) {
    let x = Math.cos(theta) * 3.15;
    let z = 0.25 + Math.sin(theta) * 2.55;
    for (const [ax, az, minR] of rabbitAvoid) {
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

  function update(t) {
    const speed = 0.24;
    const theta = t * speed;
    orbitPoint(theta, root.position);
    orbitPoint(theta + 0.05, tmpNext);
    root.lookAt(tmpNext.x, 0, tmpNext.z);

    // Parabolic low-gravity lunar hop cycle (~1.35 Hz)
    const hopCycle = (t * 1.35) % 1;
    const hopHeight = 4 * hopCycle * (1 - hopCycle) * 0.72;
    rig.position.y = hopHeight;
    rig.rotation.x = (0.5 - hopCycle) * 0.36;
    shadow.scale.setScalar(Math.max(0.55, 1.0 - hopHeight * 0.45));

    for (let i = 0; i < ears.length; i++) {
      ears[i].rotation.x = -0.22 - Math.sin(hopCycle * Math.PI) * 0.28;
    }

    // Touchdown cyan ring burst right at landing phase (hopCycle < 0.28)
    if (hopCycle < 0.28) {
      const p = hopCycle / 0.28;
      dustRing.scale.setScalar(0.85 + p * 1.65);
      ringMat.opacity = (1 - p) * 0.55;
    } else {
      ringMat.opacity = 0;
    }
  }

  return { group: root, update };
}

// ============================================================================
// 4. TESLA CYBERTRUCK (SMOOTH MICRO-BEVELED STAINLESS STEEL EXOSKELETON)
// ============================================================================

export function createTeslaCybertruck(mats) {
  const g = new THREE.Group();

  // Illuminated Cyber Parking Bay Border
  const bayMat = new THREE.MeshBasicMaterial({ color: 0x38f2ff, transparent: true, opacity: 0.45, side: THREE.DoubleSide });
  const bayFrame = new THREE.Mesh(new THREE.RingGeometry(1.72, 1.78, 48), bayMat);
  bayFrame.rotation.x = -Math.PI / 2;
  bayFrame.position.y = 0.02;
  g.add(bayFrame);

  // Side silhouette extruded cleanly along X (width 1.44m, length 3.24m along Z)
  const truckGroup = new THREE.Group();
  g.add(truckGroup);

  const L = 1.62;
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-L, 0.42);
  bodyShape.lineTo(-L * 0.96, 0.96); // sharp tailgate top
  bodyShape.lineTo(-0.08, 1.24); // apex peak
  bodyShape.lineTo(L * 0.62, 0.84); // sloped windshield hood base
  bodyShape.lineTo(L, 0.66); // crisp Cybertruck nose
  bodyShape.lineTo(L * 0.98, 0.36);
  bodyShape.lineTo(L * 0.72, 0.34);
  bodyShape.lineTo(L * 0.65, 0.56); // front wheel arch
  bodyShape.lineTo(L * 0.35, 0.56);
  bodyShape.lineTo(L * 0.28, 0.34);
  bodyShape.lineTo(-L * 0.32, 0.34);
  bodyShape.lineTo(-L * 0.39, 0.56); // rear wheel arch
  bodyShape.lineTo(-L * 0.69, 0.56);
  bodyShape.lineTo(-L * 0.76, 0.34);
  bodyShape.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
    depth: 1.32,
    bevelEnabled: true,
    bevelThickness: 0.032,
    bevelSize: 0.024,
    bevelSegments: 4
  });
  bodyGeo.center();
  // Rotate so length is along +Z (nose at +Z) and extrusion width along X
  bodyGeo.rotateY(-Math.PI / 2);
  applyBoxUVs(bodyGeo, 0.6);

  const hull = new THREE.Mesh(bodyGeo, mats.cyberSteel);
  hull.position.y = 0.76;
  truckGroup.add(hull);

  // Lower matte-black obsidian rocker skid plate & flared wheel fenders
  const lowerChassis = new THREE.Mesh(createRoundedBoxGeo(1.42, 0.16, 3.16, 0.025, 3), mats.obsidianCarbon);
  lowerChassis.position.y = 0.36;
  truckGroup.add(lowerChassis);

  // Dark tinted side cabin windows protruding cleanly flush outside steel bevel
  const glassShape = new THREE.Shape();
  glassShape.moveTo(-0.88, 0.89);
  glassShape.lineTo(-0.08, 1.18);
  glassShape.lineTo(0.76, 0.86);
  glassShape.lineTo(-0.86, 0.86);
  glassShape.closePath();
  const glassGeo = new THREE.ExtrudeGeometry(glassShape, {
    depth: 1.38,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.01,
    bevelSegments: 2
  });
  glassGeo.center();
  glassGeo.rotateY(-Math.PI / 2);
  const cabinGlass = new THREE.Mesh(glassGeo, mats.armorGlass);
  cabinGlass.position.set(0, 1.0, -0.05);
  truckGroup.add(cabinGlass);

  // Sloped Dark Armored Front Windshield & Sloped Tonneau Glass Panel
  const windshield = new THREE.Mesh(createRoundedBoxGeo(1.22, 0.03, 1.06, 0.01, 2), mats.armorGlass);
  windshield.position.set(0, 1.06, 0.48);
  windshield.rotation.x = 0.34;
  const tonneau = new THREE.Mesh(createRoundedBoxGeo(1.24, 0.03, 1.32, 0.01, 2), mats.obsidianCarbon);
  tonneau.position.set(0, 1.11, -0.78);
  tonneau.rotation.x = -0.19;
  truckGroup.add(windshield, tonneau);

  // Iconic Trapezoidal Matte-Black Wheel Fender Flares
  for (const sx of [-0.71, 0.71]) {
    for (const wz of [-0.94, 0.92]) {
      const flare = new THREE.Mesh(createRoundedBoxGeo(0.14, 0.1, 0.72, 0.02, 2), mats.obsidianCarbon);
      flare.position.set(sx, 0.56, wz);
      truckGroup.add(flare);
    }
  }

  // Blazing White Full-Width Front LED Lightbar (+Z) & Crimson Rear Lightbar (-Z)
  const frontBar = new THREE.Mesh(createRoundedBoxGeo(1.36, 0.055, 0.04, 0.01, 2), mats.glowWhite);
  frontBar.position.set(0, 0.68, 1.63);
  const rearBar = new THREE.Mesh(createRoundedBoxGeo(1.34, 0.055, 0.04, 0.01, 2), mats.glowCrimson);
  rearBar.position.set(0, 0.92, -1.61);
  const underGlow = new THREE.Mesh(createRoundedBoxGeo(1.18, 0.02, 2.4, 0.005, 1), mats.glowCyan);
  underGlow.position.y = 0.25;
  truckGroup.add(frontBar, rearBar, underGlow);

  // 4 Smooth 32-Seg Tires + Geometric Cyber Aero Hub Covers
  const tireGeos = [];
  const capGeos = [];
  const tCyl = new THREE.CylinderGeometry(0.32, 0.32, 0.26, 32).rotateZ(Math.PI / 2);
  const cCyl = new THREE.CylinderGeometry(0.21, 0.21, 0.28, 7).rotateZ(Math.PI / 2);
  for (const sx of [-0.66, 0.66]) {
    for (const wz of [-0.94, 0.92]) {
      tireGeos.push(bakeGeo(tCyl.clone(), sx, 0.32, wz));
      capGeos.push(bakeGeo(cCyl.clone(), sx, 0.32, wz));
    }
  }
  tCyl.dispose();
  cCyl.dispose();
  truckGroup.add(new THREE.Mesh(mergeGeos(tireGeos), mats.tireRubber));
  truckGroup.add(new THREE.Mesh(mergeGeos(capGeos), mats.obsidianCarbon));

  setShadows(g, true, true);
  bayFrame.castShadow = false;
  return g;
}

// ============================================================================
// 5. TESLA MODEL 3 HIGHLAND + TESLA V4 SUPERCHARGER MONOLITH
// ============================================================================

export function createTeslaModel3(mats) {
  const g = new THREE.Group();

  // Illuminated white-cyan charging bay pad
  const pad = new THREE.Mesh(createRoundedBoxGeo(2.55, 0.04, 3.55, 0.02, 3), mats.obsidianCarbon);
  pad.position.set(0.2, 0.02, 0);
  const padTrim = new THREE.Mesh(new THREE.BoxGeometry(2.64, 0.014, 3.64), mats.glowCyan);
  padTrim.position.set(0.2, 0.009, 0);
  g.add(pad, padTrim);

  // Silky-smooth Bezier-curved Model 3 Highland Body (+Z is front nose)
  const car = new THREE.Group();
  car.position.x = -0.15;
  g.add(car);

  const carShape = new THREE.Shape();
  carShape.moveTo(-1.42, 0.24);
  carShape.quadraticCurveTo(-1.46, 0.46, -1.36, 0.6); // crisp rear diffuser & ducktail deck
  carShape.lineTo(-0.92, 0.62); // trunk lid
  carShape.lineTo(0.48, 0.59); // smooth side shoulder beltline
  carShape.bezierCurveTo(0.92, 0.56, 1.36, 0.46, 1.44, 0.34); // sculpted sloping Highland hood & nose
  carShape.lineTo(1.38, 0.22);
  carShape.lineTo(-1.34, 0.22);
  carShape.closePath();

  const carGeo = new THREE.ExtrudeGeometry(carShape, {
    depth: 1.12,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 5,
    curveSegments: 28
  });
  carGeo.center();
  carGeo.rotateY(-Math.PI / 2);
  applyBoxUVs(carGeo, 0.6);

  const body = new THREE.Mesh(carGeo, mats.model3Paint);
  body.position.y = 0.44;
  car.add(body);

  // Full Panoramic Dark Tinted Glass Cabin sitting cleanly ABOVE beltline
  const glassShape = new THREE.Shape();
  glassShape.moveTo(-1.08, 0.6);
  glassShape.bezierCurveTo(-0.78, 0.94, -0.32, 1.03, 0.06, 1.01); // fastback glass roof
  glassShape.bezierCurveTo(0.36, 0.99, 0.6, 0.72, 0.78, 0.59); // raked front windshield
  glassShape.lineTo(-1.08, 0.58);
  glassShape.closePath();

  const cabinGeo = new THREE.ExtrudeGeometry(glassShape, {
    depth: 0.94,
    bevelEnabled: true,
    bevelThickness: 0.065,
    bevelSize: 0.055,
    bevelSegments: 5,
    curveSegments: 24
  });
  cabinGeo.center();
  cabinGeo.rotateY(-Math.PI / 2);
  const cabinGlass = new THREE.Mesh(cabinGeo, mats.armorGlass);
  cabinGlass.position.set(0, 0.8, -0.14);
  car.add(cabinGlass);

  // Sleek White Roof Arch Side Rails framing the dark glass roof
  const railShape = new THREE.Shape();
  railShape.moveTo(-1.12, 0.59);
  railShape.bezierCurveTo(-0.78, 0.97, -0.32, 1.06, 0.06, 1.04);
  railShape.bezierCurveTo(0.36, 1.02, 0.62, 0.74, 0.8, 0.6);
  railShape.lineTo(0.7, 0.6);
  railShape.bezierCurveTo(0.55, 0.73, 0.34, 0.95, 0.06, 0.97);
  railShape.bezierCurveTo(-0.32, 0.99, -0.74, 0.9, -1.0, 0.59);
  railShape.closePath();
  for (const sx of [-0.52, 0.52]) {
    const railGeo = new THREE.ExtrudeGeometry(railShape, { depth: 0.055, bevelEnabled: false, curveSegments: 20 });
    railGeo.center();
    railGeo.rotateY(-Math.PI / 2);
    const rail = new THREE.Mesh(railGeo, mats.model3Paint);
    rail.position.set(sx, 0.81, -0.14);
    car.add(rail);
  }

  // Slim Highland LED headlights (+Z) & Rear Crimson Lightblades (-Z)
  for (const s of [-0.42, 0.42]) {
    const drl = new THREE.Mesh(createRoundedBoxGeo(0.24, 0.032, 0.04, 0.01, 2), mats.glowWhite);
    drl.position.set(s, 0.48, 1.43);
    drl.rotation.y = s * -0.25;
    car.add(drl);

    const tail = new THREE.Mesh(createRoundedBoxGeo(0.28, 0.038, 0.04, 0.01, 2), mats.glowCrimson);
    tail.position.set(s, 0.62, -1.4);
    car.add(tail);

    const mirror = new THREE.Mesh(createRoundedBoxGeo(0.11, 0.055, 0.08, 0.02, 2), mats.obsidianCarbon);
    mirror.position.set(s * 1.56, 0.68, 0.42);
    car.add(mirror);
  }

  // 4 Smooth 32-Seg Wheels + Brushed Titanium Turbine Rims
  const tireGeos = [];
  const rimGeos = [];
  const tCyl = new THREE.CylinderGeometry(0.25, 0.25, 0.21, 32).rotateZ(Math.PI / 2);
  const rCyl = new THREE.CylinderGeometry(0.165, 0.165, 0.225, 24).rotateZ(Math.PI / 2);
  for (const sx of [-0.58, 0.58]) {
    for (const wz of [-0.88, 0.88]) {
      tireGeos.push(bakeGeo(tCyl.clone(), sx, 0.25, wz));
      rimGeos.push(bakeGeo(rCyl.clone(), sx, 0.25, wz));
    }
  }
  tCyl.dispose();
  rCyl.dispose();
  car.add(new THREE.Mesh(mergeGeos(tireGeos), mats.tireRubber));
  car.add(new THREE.Mesh(mergeGeos(rimGeos), mats.titanium));

  // Sleek Tesla V4 Supercharger Monolith beside car
  const sc = new THREE.Group();
  sc.position.set(1.06, 0, -0.75);
  g.add(sc);
  sc.add(new THREE.Mesh(createRoundedBoxGeo(0.36, 1.62, 0.24, 0.045, 4), mats.spaceWhite).translateY(0.82));
  sc.add(new THREE.Mesh(createRoundedBoxGeo(0.22, 1.24, 0.26, 0.03, 3), mats.obsidianCarbon).translateY(0.84));
  sc.add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.72, 0.02), mats.glowCrimson).translateY(1.0).translateZ(0.132));
  const cableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.1, 1.15, 0.08),
    new THREE.Vector3(-0.36, 0.62, 0.04),
    new THREE.Vector3(-0.62, 0.56, -0.1)
  ]);
  sc.add(new THREE.Mesh(new THREE.TubeGeometry(cableCurve, 16, 0.018, 8, false), mats.obsidianCarbon));

  setShadows(g, true, true);
  return g;
}

// ============================================================================
// 6. TESLA OPTIMUS GEN 2 HUMANOID ROBOT
// ============================================================================

export function createTeslaOptimus(mats) {
  const g = new THREE.Group();

  const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.5, 0.04, 32), mats.obsidianCarbon);
  pad.position.y = 0.02;
  const padLed = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.014, 8, 36), mats.glowCyan);
  padLed.rotation.x = Math.PI / 2;
  padLed.position.y = 0.042;
  g.add(pad, padLed);

  const rig = new THREE.Group();
  rig.position.y = 0.04;
  g.add(rig);

  // Articulated Robotic Legs (white armor over matte-black actuators)
  for (const s of [-1, 1]) {
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.24, 10, 20), mats.spaceWhite);
    thigh.position.set(s * 0.11, 0.64, 0);
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.052, 16, 12), mats.obsidianCarbon);
    knee.position.set(s * 0.11, 0.45, 0);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.25, 10, 20), mats.spaceWhite);
    shin.position.set(s * 0.11, 0.26, 0);
    const foot = new THREE.Mesh(createRoundedBoxGeo(0.11, 0.06, 0.2, 0.02, 3), mats.obsidianCarbon);
    foot.position.set(s * 0.11, 0.04, 0.03);
    rig.add(thigh, knee, shin, foot);
  }

  // Carbon Waist + Sculpted White Optimus Torso Shell
  const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.125, 0.2, 24), mats.obsidianCarbon);
  waist.position.y = 0.9;
  rig.add(waist);

  const upperBody = new THREE.Group();
  upperBody.position.y = 1.02;
  rig.add(upperBody);

  const chest = new THREE.Mesh(createRoundedBoxGeo(0.36, 0.32, 0.21, 0.06, 4), mats.spaceWhite);
  chest.position.y = 0.16;
  const sternum = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.02), mats.glowCyan);
  sternum.position.set(0, 0.16, 0.105);
  upperBody.add(chest, sternum);

  // Head + Glossy Curved Obsidian Face Visor
  const head = new THREE.Group();
  head.position.set(0, 0.44, 0);
  upperBody.add(head);
  head.add(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.052, 0.09, 16), mats.obsidianCarbon).translateY(-0.08));
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.115, 28, 22), mats.spaceWhite);
  skull.scale.set(0.88, 1.08, 0.96);
  const faceVisor = new THREE.Mesh(new THREE.SphereGeometry(0.108, 28, 22), mats.armorGlass);
  faceVisor.scale.set(0.86, 0.96, 0.88);
  faceVisor.position.z = 0.026;
  const eyeLine = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.014, 0.015), mats.glowWhite);
  eyeLine.position.set(0, 0.015, 0.115);
  head.add(skull, faceVisor, eyeLine);

  // Left arm idle + Right arm articulated for friendly wave
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.23, 0.25, 0);
  leftArm.add(new THREE.Mesh(new THREE.SphereGeometry(0.052, 16, 12), mats.obsidianCarbon));
  leftArm.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.22, 10, 16), mats.spaceWhite).translateY(-0.15));
  leftArm.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.18, 10, 16), mats.obsidianCarbon).translateY(-0.38));
  upperBody.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.23, 0.25, 0);
  rightArm.add(new THREE.Mesh(new THREE.SphereGeometry(0.052, 16, 12), mats.obsidianCarbon));
  rightArm.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.2, 10, 16), mats.spaceWhite).translateY(-0.13));
  const forearm = new THREE.Group();
  forearm.position.y = -0.26;
  forearm.add(new THREE.Mesh(new THREE.SphereGeometry(0.038, 14, 10), mats.obsidianCarbon));
  forearm.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.18, 10, 16), mats.spaceWhite).translateY(-0.12));
  forearm.add(new THREE.Mesh(new THREE.SphereGeometry(0.042, 14, 10), mats.obsidianCarbon).translateY(-0.24));
  rightArm.add(forearm);
  upperBody.add(rightArm);

  setShadows(g, true, true);

  function update(t) {
    head.rotation.y = Math.sin(t * 0.9) * 0.24;
    upperBody.position.y = 1.02 + Math.sin(t * 2.2) * 0.01;
    // Friendly subtle Optimus wave
    rightArm.rotation.z = -0.35 + Math.sin(t * 2.6) * 0.12;
    rightArm.rotation.x = -0.45;
    forearm.rotation.z = -0.75 + Math.sin(t * 3.8) * 0.28;
  }

  return { group: g, update };
}

// ============================================================================
// 7. 3D METALLIC GOLD BITCOIN COLLECTIBLE
// ============================================================================

export function createBitcoinCoin(mats, phase = 0) {
  const g = new THREE.Group();

  const floorGlowMat = new THREE.MeshBasicMaterial({
    color: 0xf7a81b,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const pad = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.36, 36), floorGlowMat);
  pad.rotation.x = -Math.PI / 2;
  pad.position.y = 0.02;
  g.add(pad);

  const coin = new THREE.Group();
  coin.position.y = 0.64;
  g.add(coin);

  // Smooth 36-seg Bitcoin coin cylinder + raised metallic rim torus
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.075, 36), mats.bitcoinGold);
  disc.rotation.x = Math.PI / 2;
  disc.rotation.y = Math.PI / 2;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.028, 12, 36), mats.bitcoinRim);
  coin.add(disc, rim);

  setShadows(g, true, true);
  pad.castShadow = false;

  function update(t) {
    coin.rotation.y = t * 1.95 + phase;
    coin.position.y = 0.64 + Math.sin(t * 2.5 + phase) * 0.1;
    floorGlowMat.opacity = 0.3 + Math.sin(t * 2.5 + phase) * 0.14;
  }

  return { group: g, update };
}

// ============================================================================
// 8. FUTURISTIC HONG KONG BAUHINIA FLAG
// ============================================================================

export function createHKFlag(mats) {
  const g = new THREE.Group();

  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.12, 32), mats.obsidianCarbon);
  ped.position.y = 0.06;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.022, 10, 36), mats.glowCyan);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.12;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.052, 3.65, 24), mats.titanium);
  pole.position.y = 1.9;
  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.085, 20, 16), mats.glowCyan);
  finial.position.y = 3.76;
  g.add(ped, ring, pole, finial);

  const clothGeo = new THREE.PlaneGeometry(1.65, 1.08, 22, 12);
  clothGeo.translate(0.84, 0, 0);
  const cloth = new THREE.Mesh(clothGeo, mats.hkFlagMat);
  cloth.position.set(0.04, 3.12, 0);
  g.add(cloth);

  setShadows(g, true, true);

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
// STATION 1: WORK — SPACEX STARSHIP LAUNCH COMPLEX & LIVE PROPUSIVE LANDING
// ============================================================================

export function createStarshipStation(mats) {
  const group = new THREE.Group();
  const trigger = addTriggerRing(group, 3.1, 0x38f2ff);

  // Orbital Launch Pad Base (obsidian carbon + glowing cyan blast deflector)
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.35, 0.18, 48), mats.obsidianCarbon);
  pad.position.set(0.55, 0.09, -0.35);
  const blastRing = new THREE.Mesh(new THREE.TorusGeometry(1.88, 0.04, 12, 48), mats.glowCyan);
  blastRing.rotation.x = Math.PI / 2;
  blastRing.position.set(0.55, 0.19, -0.35);
  group.add(pad, blastRing);

  // Mechazilla Steel Truss Tower + Catch Arms
  const tower = new THREE.Group();
  tower.position.set(1.75, 0, -1.05);
  group.add(tower);
  tower.add(new THREE.Mesh(createRoundedBoxGeo(0.75, 0.22, 0.75, 0.03, 3), mats.obsidianCarbon).translateY(0.11));
  const mast = new THREE.Mesh(createRoundedBoxGeo(0.46, 5.4, 0.46, 0.03, 3), mats.titanium);
  mast.position.y = 2.8;
  tower.add(mast);
  for (const s of [-0.28, 0.28]) {
    const chopstick = new THREE.Mesh(createRoundedBoxGeo(1.15, 0.12, 0.1, 0.02, 2), mats.obsidianCarbon);
    chopstick.position.set(-0.62, 4.45, s);
    tower.add(chopstick);
  }
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), mats.glowCrimson);
  beacon.position.y = 5.58;
  tower.add(beacon);

  // Sleek Glass & Black-Titanium Mission Control Pod alongside pad
  const pod = new THREE.Group();
  pod.position.set(-1.3, 0, 0.5);
  group.add(pod);
  pod.add(new THREE.Mesh(createRoundedBoxGeo(1.65, 1.35, 1.45, 0.08, 4), mats.obsidianCarbon).translateY(0.68));
  pod.add(new THREE.Mesh(createRoundedBoxGeo(1.72, 0.14, 1.52, 0.04, 3), mats.spaceWhite).translateY(1.38));
  pod.add(new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.72), mats.screenWork).translateY(0.74).translateZ(0.735));
  pod.add(new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.04, 0.04), mats.glowCyan).translateY(1.32).translateZ(0.76));

  // HERO STARSHIP (44-seg smooth stainless-steel hull + heatshield + Raptor nozzles + Landing Plume!)
  const starship = new THREE.Group();
  starship.position.set(0.55, 0.38, -0.35);
  group.add(starship);

  const shipPts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.68, 0.05),
    new THREE.Vector2(0.7, 2.75),
    new THREE.Vector2(0.66, 3.25),
    new THREE.Vector2(0.5, 3.85),
    new THREE.Vector2(0.24, 4.38),
    new THREE.Vector2(0.01, 4.68)
  ];
  const shipBody = new THREE.Mesh(new THREE.LatheGeometry(shipPts, 44), mats.starshipSteel);
  starship.add(shipBody);

  // Matte-black carbon heatshield vertical panel & forward/aft aero flaps
  const heatShield = new THREE.Mesh(new THREE.CylinderGeometry(0.708, 0.708, 2.7, 32, 1, true, -Math.PI * 0.42, Math.PI * 0.84), mats.obsidianCarbon);
  heatShield.position.y = 1.45;
  starship.add(heatShield);

  for (const s of [-1, 1]) {
    const aftFlap = new THREE.Mesh(createRoundedBoxGeo(0.42, 1.05, 0.08, 0.025, 3), mats.obsidianCarbon);
    aftFlap.position.set(s * 0.82, 0.62, 0);
    aftFlap.rotation.z = s * -0.18;
    const fwdFlap = new THREE.Mesh(createRoundedBoxGeo(0.28, 0.62, 0.06, 0.02, 3), mats.obsidianCarbon);
    fwdFlap.position.set(s * 0.56, 3.65, 0);
    fwdFlap.rotation.z = s * -0.38;
    starship.add(aftFlap, fwdFlap);
  }

  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 0.24, 24), mats.obsidianCarbon);
    noz.position.set(Math.cos(a) * 0.26, -0.06, Math.sin(a) * 0.26);
    starship.add(noz);
  }

  // Animated Volumetric Raptor Landing Exhaust Plume (soft plasma fade + additive glow!)
  const plumeGroup = new THREE.Group();
  plumeGroup.position.y = -0.14;
  starship.add(plumeGroup);

  const pCanv = document.createElement('canvas');
  pCanv.width = 64;
  pCanv.height = 256;
  const pCtx = pCanv.getContext('2d');
  const pGrad = pCtx.createLinearGradient(0, 0, 0, 256);
  pGrad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  pGrad.addColorStop(0.28, 'rgba(130, 245, 255, 0.85)');
  pGrad.addColorStop(0.68, 'rgba(255, 178, 64, 0.45)');
  pGrad.addColorStop(1.0, 'rgba(255, 120, 20, 0.0)');
  pCtx.fillStyle = pGrad;
  pCtx.fillRect(0, 0, 64, 256);
  const plumeTex = new THREE.CanvasTexture(pCanv);
  plumeTex.colorSpace = THREE.SRGBColorSpace;

  const innerCoreMat = new THREE.MeshBasicMaterial({
    map: plumeTex,
    color: 0xdffbff,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const outerFlameMat = new THREE.MeshBasicMaterial({
    map: plumeTex,
    color: 0xffb347,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  // Invert cone with tip pointing UP inside nozzles or cylinder-tapered exhaust expanding downward!
  const innerPlume = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.34, 2.3, 24, 1, true), innerCoreMat);
  innerPlume.position.y = -1.12;
  const outerPlume = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.62, 3.2, 24, 1, true), outerFlameMat);
  outerPlume.position.y = -1.58;
  plumeGroup.add(innerPlume, outerPlume);

  const burnDustMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
  const burnDust = new THREE.Mesh(new THREE.RingGeometry(0.9, 2.25, 48), burnDustMat);
  burnDust.rotation.x = -Math.PI / 2;
  burnDust.position.set(0.55, 0.22, -0.35);
  group.add(burnDust);

  setShadows(group, true, true);
  trigger.ring.castShadow = false;
  trigger.outerMat.castShadow = false;
  innerPlume.castShadow = false;
  outerPlume.castShadow = false;
  burnDust.castShadow = false;

  let landingP = 1;
  function setLandingProgress(p) {
    landingP = THREE.MathUtils.clamp(p, 0, 1);
    const ease = 1 - Math.pow(1 - landingP, 3);
    starship.position.y = THREE.MathUtils.lerp(24.0, 0.38, ease);
    // Subtle aerodynamic belly-flop pitch leveling right before touchdown
    starship.rotation.z = (1 - ease) * 0.22;

    if (landingP < 0.985) {
      plumeGroup.visible = true;
      const throttle = landingP < 0.85 ? 1.0 : 1.0 - (landingP - 0.85) / 0.135;
      plumeGroup.scale.set(0.85 + throttle * 0.35, 0.65 + throttle * 0.6, 0.85 + throttle * 0.35);
      innerCoreMat.opacity = 0.85 * throttle;
      outerFlameMat.opacity = 0.55 * throttle;

      if (landingP > 0.55) {
        const dp = (landingP - 0.55) / 0.435;
        burnDust.scale.setScalar(0.8 + dp * 1.45);
        burnDustMat.opacity = Math.sin(dp * Math.PI) * 0.52;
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
    trigger.ringMat.opacity = active ? 0.62 : 0.3 + Math.sin(t * 2.2) * 0.08;
  }

  return { group, update, setLandingProgress };
}

// ============================================================================
// 9. STATION 2: EDUCATION — NASA / CYBER GEODESIC DATA OBSERVATORY
// ============================================================================

export function createObservatoryStation(mats) {
  const group = new THREE.Group();
  const trigger = addTriggerRing(group, 3.05, 0x38ff9c);

  const deck = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.28, 0.24, 48), mats.obsidianCarbon);
  deck.position.y = 0.12;
  const trim = new THREE.Mesh(new THREE.TorusGeometry(2.14, 0.032, 10, 48), mats.glowEmerald);
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 0.25;
  group.add(deck, trim);

  const baseWall = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.72, 1.05, 48), mats.spaceWhite);
  baseWall.position.y = 0.76;
  group.add(baseWall);

  // Curved Ultra-Smooth Clear Glass Geodesic Observatory Dome
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1.62, 48, 32, 0, Math.PI * 2, 0, Math.PI * 0.5), mats.domeGlass);
  dome.position.y = 1.28;
  group.add(dome);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(1.64, 0.06, 12, 48), mats.obsidianCarbon);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.28;
  group.add(collar);

  for (let i = 0; i < 6; i++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(1.63, 0.025, 10, 44, Math.PI), mats.titanium);
    rib.rotation.y = (i * Math.PI) / 6;
    rib.position.y = 1.28;
    group.add(rib);
  }

  // Holographic Neural Data Sphere & Gyroscopic Data Rings inside dome
  const dataCore = new THREE.Group();
  dataCore.position.y = 1.75;
  group.add(dataCore);
  dataCore.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 2), mats.glowEmerald));
  const orbitRing1 = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.02, 10, 40), mats.glowCyan);
  orbitRing1.rotation.x = 0.9;
  const orbitRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.018, 10, 40), mats.glowEmerald);
  orbitRing2.rotation.y = 1.1;
  dataCore.add(orbitRing1, orbitRing2);

  // Sleek Articulated Telemetry Laser Telescope
  const scope = new THREE.Group();
  scope.position.set(0.62, 1.68, -0.35);
  scope.rotation.set(-0.55, 0.35, 0);
  group.add(scope);
  scope.add(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 1.28, 28), mats.spaceWhite).translateY(0.38));
  scope.add(new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.2, 24), mats.obsidianCarbon).translateY(0.96));
  scope.add(new THREE.Mesh(new THREE.CircleGeometry(0.105, 24), mats.glowCyan).rotateX(-Math.PI / 2).translateZ(1.07));

  // Front Terminal Lectern with Hacker Display
  const lectern = new THREE.Group();
  lectern.position.set(0, 0.24, 1.88);
  group.add(lectern);
  lectern.add(new THREE.Mesh(createRoundedBoxGeo(1.18, 0.78, 0.26, 0.04, 3), mats.obsidianCarbon).translateY(0.42));
  lectern.add(new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.56), mats.screenEdu).translateY(0.45).translateZ(0.135));

  setShadows(group, true, true);
  trigger.ring.castShadow = false;
  dome.castShadow = false;

  function update(t, active) {
    dataCore.rotation.y = t * 0.65;
    orbitRing1.rotation.z = t * 0.85;
    orbitRing2.rotation.x = -t * 0.7;
    trigger.ringMat.opacity = active ? 0.62 : 0.3 + Math.sin(t * 2.1 + 1.0) * 0.08;
  }

  return { group, update };
}

// ============================================================================
// 10. STATION 3: PROJECTS — TESLA CYBER GARAGE & HACKER LAB
// ============================================================================

export function createCyberGarageStation(mats) {
  const group = new THREE.Group();
  const trigger = addTriggerRing(group, 3.2, 0xff3355);

  const pad = new THREE.Mesh(createRoundedBoxGeo(4.4, 0.14, 3.6, 0.05, 4), mats.obsidianCarbon);
  pad.position.y = 0.07;
  group.add(pad);

  // Architectural Cantilevered Matte-Black & White Roof Canopy + Glowing Crimson Rim
  const rearWall = new THREE.Mesh(createRoundedBoxGeo(3.9, 2.35, 0.38, 0.06, 4), mats.obsidianCarbon);
  rearWall.position.set(0, 1.25, -1.25);
  group.add(rearWall);

  for (const s of [-1.75, 1.75]) {
    const pillar = new THREE.Mesh(createRoundedBoxGeo(0.24, 2.4, 0.24, 0.04, 3), mats.spaceWhite);
    pillar.position.set(s, 1.25, 1.1);
    group.add(pillar);
  }

  const roof = new THREE.Mesh(createRoundedBoxGeo(4.5, 0.24, 3.3, 0.07, 4), mats.spaceWhite);
  roof.position.set(0, 2.52, -0.05);
  const roofTrim = new THREE.Mesh(createRoundedBoxGeo(4.54, 0.05, 3.34, 0.02, 2), mats.glowCrimson);
  roofTrim.position.set(0, 2.46, -0.05);
  group.add(roof, roofTrim);

  // Dual Glowing Hacker Workstation Screens Mounted on Rear Glass Wall
  for (const sx of [-1.02, 1.02]) {
    const frame = new THREE.Mesh(createRoundedBoxGeo(1.65, 1.08, 0.1, 0.03, 3), mats.titanium);
    frame.position.set(sx, 1.38, -1.03);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 0.92), mats.screenProjects);
    scr.position.set(sx, 1.38, -0.97);
    group.add(frame, scr);
  }

  // Central Glowing Holographic Project Pedestal
  const holoPed = new THREE.Group();
  holoPed.position.set(0, 0.14, 0.35);
  group.add(holoPed);
  holoPed.add(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.68, 32), mats.obsidianCarbon).translateY(0.34));
  holoPed.add(new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.04, 32), mats.glowCrimson).translateY(0.7));
  const holoGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 1), mats.glowCyan);
  holoGem.position.y = 1.28;
  holoPed.add(holoGem);

  setShadows(group, true, true);
  trigger.ring.castShadow = false;

  function update(t, active) {
    holoGem.rotation.y = t * 1.4;
    holoGem.rotation.x = Math.sin(t * 1.1) * 0.35;
    holoGem.position.y = 1.28 + Math.sin(t * 2.4) * 0.09;
    trigger.ringMat.opacity = active ? 0.62 : 0.3 + Math.sin(t * 2.2 + 2.0) * 0.08;
  }

  return { group, update };
}

// ============================================================================
// 11. STATION 4: CONTACT — SPACEX STARLINK & DEEP-SPACE UPLINK ARRAY
// ============================================================================

export function createStarlinkStation(mats) {
  const group = new THREE.Group();
  const trigger = addTriggerRing(group, 3.05, 0xb48cff);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.32, 0.22, 48), mats.obsidianCarbon);
  base.position.y = 0.11;
  const trim = new THREE.Mesh(new THREE.TorusGeometry(2.18, 0.032, 10, 48), mats.glowPurple);
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 0.23;
  group.add(base, trim);

  // Hexagonal Black-and-White Comms Pod + Starlink Rooftop Phased-Array Terminal
  const pod = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.32, 1.55, 6), mats.spaceWhite);
  pod.position.set(0.35, 0.98, -0.35);
  const roofCap = new THREE.Mesh(new THREE.CylinderGeometry(1.36, 1.28, 0.18, 6), mats.obsidianCarbon);
  roofCap.position.set(0.35, 1.84, -0.35);
  group.add(pod, roofCap);

  // Sleek rectangular flat white Starlink dish tilted skyward on roof
  const starlinkDish = new THREE.Group();
  starlinkDish.position.set(0.35, 2.22, -0.35);
  starlinkDish.rotation.set(-0.48, 0.35, 0);
  starlinkDish.add(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.44, 16), mats.titanium).translateY(-0.18));
  starlinkDish.add(new THREE.Mesh(createRoundedBoxGeo(0.92, 0.05, 0.64, 0.02, 3), mats.spaceWhite));
  group.add(starlinkDish);

  // Front Comms Screen
  const scrMount = new THREE.Mesh(createRoundedBoxGeo(1.18, 0.78, 0.14, 0.03, 3), mats.obsidianCarbon);
  scrMount.position.set(0.35, 0.92, 0.92);
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 0.62), mats.screenContact);
  scr.position.set(0.35, 0.92, 1.0);
  group.add(scrMount, scr);

  // Precision Parabolic Deep-Space Dish + Pulsing Laser Uplink Beam
  const ped = new THREE.Group();
  ped.position.set(-1.15, 0.22, 0.35);
  group.add(ped);
  ped.add(new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 0.9, 28), mats.obsidianCarbon).translateY(0.45));

  const dishPivot = new THREE.Group();
  dishPivot.position.y = 1.05;
  dishPivot.rotation.set(-0.62, -0.35, 0);
  ped.add(dishPivot);

  const dishPts = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    dishPts.push(new THREE.Vector2(t * 0.92, t * t * 0.38));
  }
  const dishMat = mats.spaceWhite.clone();
  dishMat.side = THREE.DoubleSide;
  dishPivot.add(new THREE.Mesh(new THREE.LatheGeometry(dishPts, 44), dishMat));
  dishPivot.add(new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.028, 12, 44), mats.glowPurple).rotateX(Math.PI / 2).translateZ(-0.38));

  const feed = new THREE.Mesh(new THREE.SphereGeometry(0.085, 20, 16), mats.glowPurple);
  feed.position.y = 0.65;
  dishPivot.add(feed);

  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.72, 10), mats.titanium);
    strut.position.set(Math.cos(a) * 0.35, 0.44, Math.sin(a) * 0.35);
    strut.rotation.z = Math.cos(a) * 0.56;
    strut.rotation.x = -Math.sin(a) * 0.56;
    dishPivot.add(strut);
  }

  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xa678ff,
    transparent: true,
    opacity: 0.35,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.06, 6.2, 16), beamMat);
  beam.position.y = 3.75;
  dishPivot.add(beam);

  setShadows(group, true, true);
  trigger.ring.castShadow = false;
  beam.castShadow = false;

  function update(t, active) {
    dishPivot.rotation.y = -0.35 + Math.sin(t * 0.55) * 0.25;
    beamMat.opacity = (active ? 0.52 : 0.24) + Math.sin(t * 4.2) * 0.1;
    trigger.ringMat.opacity = active ? 0.62 : 0.3 + Math.sin(t * 2.2 + 3.0) * 0.08;
  }

  return { group, update };
}

// ============================================================================
// 12. DEEP SPACE SKY + ORBITING SPACE STATION (ISS / LUNAR GATEWAY) + EARTHRISE
// ============================================================================

export function createSpaceSky() {
  const group = new THREE.Group();

  // Deep cosmic sky dome (fog: false)
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(220, 36, 24),
    new THREE.MeshBasicMaterial({ map: makeSpaceSkyTexture(), side: THREE.BackSide, fog: false })
  );
  group.add(sky);

  // 2,800 Spectral Stars
  const starRand = mulberry32(2026);
  const STAR_COUNT = 2800;
  const pos = new Float32Array(STAR_COUNT * 3);
  const cols = new Float32Array(STAR_COUNT * 3);
  const sizes = new Float32Array(STAR_COUNT);
  const phases = new Float32Array(STAR_COUNT);

  const palette = [
    new THREE.Color(0xffffff),
    new THREE.Color(0xc8eeff),
    new THREE.Color(0x88f4ff),
    new THREE.Color(0xffefc8)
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
    sizes[i] = starRand() > 0.9 ? 2.4 + starRand() * 1.4 : 0.9 + starRand() * 1.3;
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
        vTwinkle = 0.8 + 0.2 * sin(uTime * (1.2 + aPhase * 1.5) + aPhase * 18.0);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp(aSize * uPixelRatio * (155.0 / max(24.0, -mvPos.z)), 1.2, 6.2);
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float d = length(p);
        if (d > 1.0) discard;
        float core = exp(-d * d * 9.0) * (1.0 - smoothstep(0.62, 1.0, d));
        gl_FragColor = vec4(vColor, min(1.0, core * vTwinkle * 1.18));
      }
    `
  });
  group.add(new THREE.Points(starGeo, starMat));

  const sunDir = new THREE.Vector3(0.68, 0.56, 0.48).normalize();

  // Apollo Earthrise (Day/Night terminator + Cloud sphere + Rayleigh Fresnel rim)
  const earthGroup = new THREE.Group();
  earthGroup.position.set(19, 1.1, -100);
  group.add(earthGroup);

  const eTex = makeEarthTextures();
  const earth = new THREE.Mesh(
    new THREE.SphereGeometry(4.6, 40, 30),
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
          vec3 dayCol = texture2D(uDay, vUv).rgb * (0.28 + 1.05 * max(0.0, ndotl));
          vec3 nightCol = texture2D(uNight, vUv).rgb * 1.45 + vec3(0.014, 0.028, 0.065);
          vec3 base = mix(nightCol, dayCol, dayMask);
          float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.2);
          vec3 atmo = vec3(0.32, 0.72, 1.0) * fresnel * (0.3 + 0.85 * dayMask);
          gl_FragColor = vec4(base + atmo, 1.0);
        }
      `
    })
  );
  earthGroup.add(earth);

  const clouds = new THREE.Mesh(
    new THREE.SphereGeometry(4.72, 36, 26),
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
          gl_FragColor = vec4(c.rgb * (0.3 + 0.9 * ndotl), c.a * 0.85);
        }
      `
    })
  );
  earthGroup.add(clouds);

  // Orbiting Lunar Gateway / Space Station (cleanly framed in black space below top-left HUD!)
  const station = new THREE.Group();
  station.position.set(-16, 1.5, -84);
  station.scale.setScalar(0.75);
  station.rotation.set(0.28, 0.55, -0.22);
  group.add(station);

  const sWhiteMat = new THREE.MeshBasicMaterial({ color: 0xf4f8ff, fog: false });
  const sMetalMat = new THREE.MeshBasicMaterial({ color: 0x9aa9be, fog: false });
  const sSolarMat = new THREE.MeshBasicMaterial({ map: makeSolarPanelTexture(), fog: false });
  const sCyanMat = new THREE.MeshBasicMaterial({ color: 0x38f2ff, fog: false });
  const sRedMat = new THREE.MeshBasicMaterial({ color: 0xff3355, fog: false });

  // Central pressurized habitation modules & docking nodes
  station.add(new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 7.2, 24).rotateZ(Math.PI / 2), sWhiteMat));
  station.add(new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 4.4, 24), sWhiteMat).translateY(0.6));
  station.add(new THREE.Mesh(new THREE.SphereGeometry(1.1, 20, 16), sMetalMat));
  // Long integrated truss backbone
  station.add(new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.42, 0.42), sMetalMat).translateZ(-0.6));

  // 4 Giant Twin Solar Wings
  for (const sx of [-5.8, -3.8, 3.8, 5.8]) {
    for (const sz of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.06, 5.2), sSolarMat);
      wing.position.set(sx, 0, -0.6 + sz * 3.1);
      station.add(wing);
    }
  }

  const navCyan = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), sCyanMat);
  navCyan.position.set(4.1, 0.8, 0);
  const navRed = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), sRedMat);
  navRed.position.set(-4.1, 0.8, 0);
  station.add(navCyan, navRed);

  function update(t) {
    starMat.uniforms.uTime.value = t;
    earth.rotation.y = t * 0.015;
    clouds.rotation.y = t * 0.021;
    station.position.x = -16 + Math.sin(t * 0.09) * 2.4;
    station.position.y = 1.5 + Math.cos(t * 0.14) * 0.32;
    station.rotation.z = -0.22 + Math.sin(t * 0.12) * 0.04;
    navRed.visible = Math.sin(t * 4.5) > 0;
  }

  return { group, update };
}
