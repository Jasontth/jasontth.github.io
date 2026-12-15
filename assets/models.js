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

// ============================================================================
// ANIMAL CROSSING "ROLLING LOG" CURVED HORIZON SHADER INJECTION
// ============================================================================

export const WORLD_CURVE_UNIFORMS = {
  uCurveCenter: { value: new THREE.Vector3(0, 0, 0) },
  uCurveStrength: { value: 0.0115 }
};

export function applyACWorldCurve(material) {
  if (!material || material.userData._acCurved) return material;
  material.userData._acCurved = true;
  const prevCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);
    shader.uniforms.uCurveCenter = WORLD_CURVE_UNIFORMS.uCurveCenter;
    shader.uniforms.uCurveStrength = WORLD_CURVE_UNIFORMS.uCurveStrength;

    shader.vertexShader =
      `uniform vec3 uCurveCenter;\nuniform float uCurveStrength;\n` + shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `
      vec4 acWorldPos = modelMatrix * vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        acWorldPos = modelMatrix * instanceMatrix * vec4( transformed, 1.0 );
      #endif
      vec2 acDelta = acWorldPos.xz - uCurveCenter.xz;
      float acDist2 = dot( acDelta, acDelta );
      acWorldPos.y -= acDist2 * uCurveStrength;
      vec4 mvPosition = viewMatrix * acWorldPos;
      gl_Position = projectionMatrix * mvPosition;
      `
    );
  };
  material.customProgramCacheKey = () => 'ac_rolling_world_v1';
  return material;
}

export function curveObjectMaterials(obj) {
  obj.traverse((child) => {
    if (child.isMesh && child.material) {
      if (Array.isArray(child.material)) {
        child.material.forEach((m) => applyACWorldCurve(m));
      } else {
        applyACWorldCurve(child.material);
      }
    }
  });
  return obj;
}

export function bendWorldPoint(vec, out = new THREE.Vector3()) {
  const center = WORLD_CURVE_UNIFORMS.uCurveCenter.value;
  const dx = vec.x - center.x;
  const dz = vec.z - center.z;
  out.set(vec.x, vec.y - (dx * dx + dz * dz) * WORLD_CURVE_UNIFORMS.uCurveStrength.value, vec.z);
  return out;
}

// ============================================================================
// PROCEDURAL PMREM COZY TWILIGHT ENVIRONMENT MAP (SOFT SPECULAR & GLASS)
// ============================================================================

export function createCozyEnvMap(renderer) {
  const envScene = new THREE.Scene();
  const domeGeo = new THREE.SphereGeometry(20, 24, 16);
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0.0, '#142452');
  g.addColorStop(0.35, '#2b4b88');
  g.addColorStop(0.55, '#5979a8');
  g.addColorStop(0.72, '#3d4c78');
  g.addColorStop(1.0, '#182040');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 128);
  const domeTex = new THREE.CanvasTexture(c);
  domeTex.colorSpace = THREE.SRGBColorSpace;
  const domeMat = new THREE.MeshBasicMaterial({ map: domeTex, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // Soft studio highlight cards for crisp helmet/glass/brass reflections
  const cardGeo = new THREE.PlaneGeometry(7, 7);
  const warmMat = new THREE.MeshBasicMaterial({ color: 0xffe4b8, side: THREE.DoubleSide });
  const keyCard = new THREE.Mesh(cardGeo, warmMat);
  keyCard.position.set(10, 12, 9);
  keyCard.lookAt(0, 0, 0);
  envScene.add(keyCard);

  const coolMat = new THREE.MeshBasicMaterial({ color: 0x9ce2ff, side: THREE.DoubleSide });
  const rimCard = new THREE.Mesh(cardGeo, coolMat);
  rimCard.position.set(-11, 7, -10);
  rimCard.lookAt(0, 0, 0);
  envScene.add(rimCard);

  const lanternMat = new THREE.MeshBasicMaterial({ color: 0xffc882, side: THREE.DoubleSide });
  const bounceCard = new THREE.Mesh(new THREE.PlaneGeometry(8, 4), lanternMat);
  bounceCard.position.set(0, -6, 8);
  bounceCard.lookAt(0, 0, 0);
  envScene.add(bounceCard);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(envScene, 0.04);

  domeGeo.dispose();
  domeMat.dispose();
  domeTex.dispose();
  cardGeo.dispose();
  warmMat.dispose();
  coolMat.dispose();
  lanternMat.dispose();
  bounceCard.geometry.dispose();
  pmrem.dispose();

  return rt.texture;
}

// ============================================================================
// BEVELED GEOMETRY & BOX-UV HELPERS (NO HARSH PRIMITIVE EDGES!)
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
    const nx = Math.abs(nrm.getX(i));
    const ny = Math.abs(nrm.getY(i));
    const nz = Math.abs(nrm.getZ(i));
    if (ny >= nx && ny >= nz) {
      uv.setXY(i, x * uvScale + 0.5, z * uvScale + 0.5);
    } else if (nx >= ny && nx >= nz) {
      uv.setXY(i, z * uvScale + 0.5, y * uvScale + 0.5);
    } else {
      uv.setXY(i, x * uvScale + 0.5, y * uvScale + 0.5);
    }
  }
  uv.needsUpdate = true;
}

function mergeGeos(geos) {
  const list = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  for (const g of list) totalVerts += g.attributes.position.count;

  const posArr = new Float32Array(totalVerts * 3);
  const nrmArr = new Float32Array(totalVerts * 3);
  const uvArr = new Float32Array(totalVerts * 2);
  let offset = 0;

  for (const g of list) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position.array;
    const n = g.attributes.normal.array;
    posArr.set(p, offset * 3);
    nrmArr.set(n, offset * 3);
    if (g.attributes.uv) {
      uvArr.set(g.attributes.uv.array, offset * 2);
    }
    offset += g.attributes.position.count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrmArr, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  return out;
}

function bakeGeo(geo, tx = 0, ty = 0, tz = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
  if (sx !== 1 || sy !== 1 || sz !== 1) geo.scale(sx, sy, sz);
  if (rx !== 0) geo.rotateX(rx);
  if (ry !== 0) geo.rotateY(ry);
  if (rz !== 0) geo.rotateZ(rz);
  if (tx !== 0 || ty !== 0 || tz !== 0) geo.translate(tx, ty, tz);
  return geo;
}

export function createRoundedBoxGeo(w, h, d, radius = 0.06, bevelSegs = 2, uvScale = 0.65) {
  const r = Math.min(radius, w * 0.35, h * 0.35, d * 0.35);
  const iw = Math.max(0.01, w - r * 2);
  const ih = Math.max(0.01, h - r * 2);
  const shape = new THREE.Shape();
  const hw = iw * 0.5;
  const hh = ih * 0.5;
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.01, d - r * 2),
    bevelEnabled: true,
    bevelThickness: r,
    bevelSize: r,
    bevelSegments: bevelSegs,
    curveSegments: 2
  });
  geo.center();
  geo.computeVertexNormals();
  applyBoxUVs(geo, uvScale);
  return geo;
}

export function createGabledRoofGeo(spanX, riseY, lengthZ, overhang = 0.28, thickness = 0.14) {
  const hw = spanX * 0.5 + overhang;
  const shape = new THREE.Shape();
  // Iconic Animal Crossing softly flared gable roof silhouette
  shape.moveTo(-hw - 0.05, 0.02);
  shape.quadraticCurveTo(-hw * 0.56, riseY * 0.36, 0, riseY + 0.03);
  shape.quadraticCurveTo(hw * 0.56, riseY * 0.36, hw + 0.05, 0.02);
  shape.lineTo(hw, -thickness * 0.35);
  shape.quadraticCurveTo(hw * 0.52, riseY * 0.36 - thickness * 0.75, 0, riseY - thickness);
  shape.quadraticCurveTo(-hw * 0.52, riseY * 0.36 - thickness * 0.75, -hw, -thickness * 0.35);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: lengthZ,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.035,
    bevelSegments: 2,
    curveSegments: 8
  });
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  geo.translate(-(bb.min.x + bb.max.x) * 0.5, 0, -(bb.min.z + bb.max.z) * 0.5);
  geo.computeVertexNormals();

  // Slope-aligned UVs so scalloped roof shingles run down both pitches evenly
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const pz = pos.getZ(i);
    uv.setXY(i, pz / 1.15 + 0.5, Math.abs(px) / 0.95);
  }
  uv.needsUpdate = true;
  return geo;
}

export function createArchGeo(w, h, d, bevel = 0.028) {
  const rw = Math.max(0.04, w - bevel * 2);
  const rad = rw * 0.5;
  const straightH = Math.max(0.02, h - rad - bevel * 2);
  const shape = new THREE.Shape();
  shape.moveTo(-rad, 0);
  shape.lineTo(rad, 0);
  shape.lineTo(rad, straightH);
  shape.absarc(0, straightH, rad, 0, Math.PI, false);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.01, d - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 14
  });
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  geo.translate(-(bb.min.x + bb.max.x) * 0.5, -bb.min.y, -(bb.min.z + bb.max.z) * 0.5);
  geo.computeVertexNormals();
  applyBoxUVs(geo, 0.9);
  return geo;
}

// ============================================================================
// HAND-PAINTED PROCEDURAL TEXTURES (ALL SRGB CANVAS TEXTURES)
// ============================================================================

function makeContactShadowTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  g.addColorStop(0, 'rgba(14, 20, 48, 0.72)');
  g.addColorStop(0.52, 'rgba(16, 24, 56, 0.36)');
  g.addColorStop(1, 'rgba(16, 24, 56, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWarmGlowPoolTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255, 236, 185, 0.92)');
  g.addColorStop(0.45, 'rgba(255, 204, 118, 0.42)');
  g.addColorStop(1, 'rgba(255, 190, 96, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeACMoonGroundTexture() {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rand = mulberry32(202509);

  // Soft moonlit periwinkle-lavender turf (cozy twilight AC base)
  ctx.fillStyle = '#8b9ac2';
  ctx.fillRect(0, 0, size, size);

  // Soft painterly tonal clouds for organic ground feel
  for (let i = 0; i < 120; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 45 + rand() * 95;
    const light = rand() > 0.48;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const cx = x + ox * size;
        const cy = y + oy * size;
        const g = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
        g.addColorStop(0, light ? 'rgba(182, 196, 228, 0.22)' : 'rgba(104, 118, 160, 0.20)');
        g.addColorStop(1, 'rgba(139, 154, 194, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Iconic Animal Crossing rounded-triangle grass pattern (clear staggered mosaic!)
  function drawRoundedTri(cx, cy, r, rot) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a0 = (i * Math.PI * 2) / 3 - Math.PI / 2;
      const a1 = ((i + 1) * Math.PI * 2) / 3 - Math.PI / 2;
      const x0 = Math.cos(a0) * r;
      const y0 = Math.sin(a0) * r;
      const x1 = Math.cos(a1) * r;
      const y1 = Math.sin(a1) * r;
      const mx = (x0 + x1) * 0.5;
      const my = (y0 + y1) * 0.5;
      if (i === 0) ctx.moveTo(mx, my);
      ctx.quadraticCurveTo(x1, y1, (x1 + Math.cos(((i + 2) * Math.PI * 2) / 3 - Math.PI / 2) * r) * 0.5, (y1 + Math.sin(((i + 2) * Math.PI * 2) / 3 - Math.PI / 2) * r) * 0.5);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  const step = 64;
  for (let gx = 0; gx < size; gx += step) {
    for (let gy = 0; gy < size; gy += step) {
      const ox = (gy / step) % 2 === 0 ? 0 : step * 0.5;
      const cx = (gx + ox + (rand() - 0.5) * 4 + size) % size;
      const cy = (gy + (rand() - 0.5) * 4 + size) % size;
      const r = 13 + rand() * 3.0;
      const triCol = rand() > 0.42 ? 'rgba(104, 120, 166, 0.34)' : 'rgba(182, 198, 232, 0.30)';

      for (const tx of [-size, 0, size]) {
        for (const ty of [-size, 0, size]) {
          if (Math.abs(cx + tx - size * 0.5) > size * 0.7 || Math.abs(cy + ty - size * 0.5) > size * 0.7) continue;
          ctx.fillStyle = triCol;
          drawRoundedTri(cx + tx, cy + ty, r, ((gx + gy) % 128 === 0) ? 0.08 : -0.08);
        }
      }

      // Occasional tiny 4-petal moon clover motif
      if (rand() > 0.7) {
        ctx.fillStyle = 'rgba(218, 232, 248, 0.32)';
        const fx = (cx + 28) % size;
        const fy = (cy + 18) % size;
        for (let k = 0; k < 4; k++) {
          const ka = (k * Math.PI) / 2;
          ctx.beginPath();
          ctx.arc(fx + Math.cos(ka) * 2.6, fy + Math.sin(ka) * 2.6, 2.0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 10);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCobblePlazaTexture() {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rand = mulberry32(4141);

  ctx.fillStyle = '#cfc5bc';
  ctx.fillRect(0, 0, size, size);

  const cx = size / 2;
  const cy = size / 2;
  const stoneCols = ['#ebe2d6', '#e0d6c8', '#d5cdc4', '#f0e7da', '#dad1d8'];

  // Outer carved curb border band
  ctx.strokeStyle = '#b4a9a2';
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.arc(cx, cy, 488, 0, Math.PI * 2);
  ctx.stroke();

  const rings = [108, 178, 252, 326, 400, 468];
  for (let ri = 0; ri < rings.length; ri++) {
    const r = rings[ri];
    const count = Math.floor((Math.PI * 2 * r) / 56);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + ri * 0.18;
      const sx = cx + Math.cos(a) * r;
      const sy = cy + Math.sin(a) * r;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(a);
      ctx.fillStyle = stoneCols[Math.floor(rand() * stoneCols.length)];
      ctx.strokeStyle = 'rgba(118, 108, 104, 0.42)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.roundRect(-24, -22, 48, 44, 11);
      ctx.fill();
      ctx.stroke();

      // Subtle top stone highlight
      ctx.fillStyle = 'rgba(255, 250, 240, 0.25)';
      ctx.beginPath();
      ctx.roundRect(-18, -17, 36, 12, 6);
      ctx.fill();
      ctx.restore();
    }
  }

  // Central stone medallion + crisp 8-point golden star-compass mosaic
  ctx.fillStyle = '#e5dccf';
  ctx.strokeStyle = '#b5a898';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, 78, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#d6b66f';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 62, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#efd07e';
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 8;
    const rad = i % 2 === 0 ? (i % 4 === 0 ? 54 : 38) : 18;
    const px = cx + Math.cos(a) * rad;
    const py = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#b99342';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeStoneTileTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rand = mulberry32(9012);

  ctx.fillStyle = '#e3d9cc';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,250,242,0.22)' : 'rgba(148,136,126,0.16)';
    ctx.beginPath();
    ctx.arc(rand() * size, rand() * size, 1.5 + rand() * 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(128, 118, 110, 0.35)';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, size - 10, size - 10);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeShingleRoofTexture(baseHex, darkHex, hiHex) {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rand = mulberry32(baseHex.length * 917 + baseHex.charCodeAt(1) * 31);

  ctx.fillStyle = darkHex;
  ctx.fillRect(0, 0, size, size);

  const rows = 8;
  const cols = 8;
  const rw = size / cols;
  const rh = size / rows;

  for (let row = -1; row <= rows; row++) {
    const offset = (row % 2) * (rw * 0.5);
    for (let col = -1; col <= cols + 1; col++) {
      const x = col * rw + offset;
      const y = row * rh;
      const rMix = rand();

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + rw, y);
      ctx.lineTo(x + rw, y + rh * 0.72);
      ctx.arc(x + rw * 0.5, y + rh * 0.72, rw * 0.5, 0, Math.PI, false);
      ctx.closePath();

      ctx.fillStyle = rMix > 0.65 ? hiHex : rMix < 0.25 ? darkHex : baseHex;
      ctx.fill();

      // Subtle shingle top edge highlight & shadow rim
      ctx.strokeStyle = 'rgba(18, 22, 42, 0.34)';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 250, 244, 0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x + rw * 0.5, y + rh * 0.68, rw * 0.44, 0.15, Math.PI - 0.15, false);
      ctx.stroke();
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeStuccoWallTexture() {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rand = mulberry32(3311);

  const g = ctx.createLinearGradient(0, 0, 0, size);
  g.addColorStop(0, '#fcf4e8');
  g.addColorStop(0.75, '#f6ead9');
  g.addColorStop(1, '#e6d7c4');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 650; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,252,245,0.22)' : 'rgba(196,174,148,0.14)';
    ctx.beginPath();
    ctx.arc(rand() * size, rand() * size, 2 + rand() * 7, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWoodPlankTexture(baseHex, darkHex) {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rand = mulberry32(baseHex.charCodeAt(2) * 77 + 55);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  const planks = 6;
  const ph = size / planks;
  for (let i = 0; i < planks; i++) {
    const y = i * ph;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255, 240, 210, 0.08)' : 'rgba(60, 30, 14, 0.08)';
    ctx.fillRect(0, y, size, ph);

    // Subtle wood grain waves
    ctx.strokeStyle = darkHex;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 2;
    for (let g = 0; g < 6; g++) {
      const gy = y + 8 + rand() * (ph - 16);
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(size * 0.33, gy + (rand() - 0.5) * 8, size * 0.66, gy + (rand() - 0.5) * 8, size, gy);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Plank seam
    ctx.fillStyle = 'rgba(54, 28, 12, 0.42)';
    ctx.fillRect(0, y, size, 3);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBarkTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rand = mulberry32(7101);

  ctx.fillStyle = '#9c623d';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 42; i++) {
    const x = rand() * size;
    ctx.strokeStyle = rand() > 0.45 ? 'rgba(78, 44, 24, 0.38)' : 'rgba(205, 148, 102, 0.24)';
    ctx.lineWidth = 2 + rand() * 4;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + (rand() - 0.5) * 16, size * 0.33, x + (rand() - 0.5) * 16, size * 0.66, x, size);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFoliageTexture(hiHex, midHex, darkHex) {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rand = mulberry32(hiHex.charCodeAt(1) * 97 + midHex.charCodeAt(2) * 33);

  const bg = ctx.createLinearGradient(0, 0, 0, size);
  bg.addColorStop(0, hiHex);
  bg.addColorStop(0.65, midHex);
  bg.addColorStop(1, darkHex);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Soft silky Animal Crossing overlapping small scalloped leaf clusters
  const cols = [midHex, hiHex, midHex, darkHex];
  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 8 + rand() * 11;
    const pick = y < size * 0.42 ? (rand() > 0.35 ? 1 : 0) : y > size * 0.78 ? (rand() > 0.45 ? 3 : 0) : Math.floor(rand() * 3);
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox < -30 || x + ox > size + 30 || y + oy < -30 || y + oy > size + 30) continue;
        ctx.save();
        ctx.globalAlpha = 0.42;
        ctx.fillStyle = cols[pick];
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = 0.22;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r * 0.82, Math.PI * 1.18, Math.PI * 1.82);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWarmWindowTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');

  const g = ctx.createRadialGradient(128, 128, 10, 128, 128, 140);
  g.addColorStop(0, '#fff9db');
  g.addColorStop(0.55, '#ffd478');
  g.addColorStop(1, '#e89648');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  // Cute cozy cream curtain silhouettes on both sides
  ctx.fillStyle = 'rgba(255, 240, 212, 0.58)';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(74, 0);
  ctx.quadraticCurveTo(42, 120, 62, 256);
  ctx.lineTo(0, 256);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(size - 74, 0);
  ctx.quadraticCurveTo(size - 42, 120, size - 62, 256);
  ctx.lineTo(size, 256);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeAwningTexture(colA, colB) {
  const w = 256;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const stripes = 8;
  const sw = w / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? colA : colB;
    ctx.fillRect(i * sw, 0, sw + 1, h);
  }
  ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
  ctx.fillRect(0, h - 16, w, 16);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSignIconTexture(kind) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');

  // Carved warm timber plaque
  ctx.fillStyle = '#b97b49';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#7b4c28';
  ctx.lineWidth = 18;
  ctx.strokeRect(12, 12, size - 24, size - 24);
  ctx.fillStyle = '#f8ecd8';
  ctx.beginPath();
  ctx.roundRect(28, 28, size - 56, size - 56, 22);
  ctx.fill();

  ctx.save();
  ctx.translate(128, 128);
  if (kind === 'WORK') {
    // Cute Rocket + Sparkle Star
    ctx.rotate(-0.45);
    ctx.fillStyle = '#48a4b4';
    ctx.beginPath();
    ctx.ellipse(0, 0, 28, 56, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e57762';
    ctx.beginPath();
    ctx.moveTo(0, -64);
    ctx.lineTo(-22, -26);
    ctx.lineTo(22, -26);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffe07a';
    ctx.beginPath();
    ctx.arc(0, -4, 14, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'EDUCATION') {
    // Golden Star & Crescent Emblem
    ctx.fillStyle = '#e2a83e';
    ctx.beginPath();
    ctx.arc(-8, 0, 52, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f8ecd8';
    ctx.beginPath();
    ctx.arc(14, -8, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#536aa4';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? 22 : 10;
      ctx.lineTo(30 + Math.cos(a) * r, -16 + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'PROJECTS') {
    // Gear + Sparkle
    ctx.fillStyle = '#df6f58';
    for (let i = 0; i < 8; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 4);
      ctx.fillRect(-12, -56, 24, 24);
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(0, 0, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f8ecd8';
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#62d0e6';
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Winged Mail Envelope
    ctx.fillStyle = '#586ba4';
    ctx.beginPath();
    ctx.roundRect(-58, -38, 116, 76, 12);
    ctx.fill();
    ctx.strokeStyle = '#f8ecd8';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-54, -34);
    ctx.lineTo(0, 8);
    ctx.lineTo(54, -34);
    ctx.stroke();
    ctx.fillStyle = '#ff8bb8';
    ctx.beginPath();
    ctx.arc(0, 10, 15, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCuteFaceTexture() {
  // Equirectangular aspect correction: 512x512 sphere UV maps 1 rad X = 81.5 px, 1 rad Y = 163 px (1:2 ratio!).
  // Scaling horizontal radii by ~0.55 on canvas keeps eyes, cheeks & smile perfectly proportioned on the 3D head!
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#ffe0c4';
  ctx.fillRect(0, 0, size, size);

  // Soft warm forehead/chin blush shading
  const gFace = ctx.createRadialGradient(256, 282, 16, 256, 282, 110);
  gFace.addColorStop(0, 'rgba(255, 240, 224, 0.35)');
  gFace.addColorStop(1, 'rgba(240, 190, 160, 0.08)');
  ctx.fillStyle = gFace;
  ctx.fillRect(0, 0, size, size);

  // Rosy AC watercolor cheek ovals (sitting cleanly under eyes)
  for (const cx of [200, 312]) {
    ctx.save();
    ctx.translate(cx, 304);
    ctx.scale(0.62, 1.0);
    const g = ctx.createRadialGradient(0, 0, 3, 0, 0, 28);
    g.addColorStop(0, 'rgba(255, 128, 146, 0.62)');
    g.addColorStop(1, 'rgba(255, 128, 146, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Friendly arched eyebrows
  ctx.strokeStyle = '#3b2e3a';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(256 + s * 31, 228, 12, Math.PI * 1.18, Math.PI * 1.82);
    ctx.stroke();
  }

  // Classic glossy Animal Crossing large oval button eyes + dual sparkle catchlights!
  for (const ex of [225, 287]) {
    ctx.fillStyle = '#181a28';
    ctx.beginPath();
    ctx.ellipse(ex, 268, 13, 30, 0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle iris warm slate crescent at bottom
    ctx.fillStyle = '#3c4368';
    ctx.beginPath();
    ctx.ellipse(ex, 282, 8, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    // Crisp white specular highlights
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(ex - 4, 255, 4.5, 9, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(ex + 3.5, 277, 2.2, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Cute coral-rose rounded AC triangle nose
  ctx.fillStyle = '#e06b58';
  ctx.beginPath();
  ctx.moveTo(256, 281);
  ctx.lineTo(248, 298);
  ctx.quadraticCurveTo(256, 303, 264, 298);
  ctx.closePath();
  ctx.fill();

  // Happy crisp smile
  ctx.strokeStyle = '#682c26';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(256, 307, 14, 0.16 * Math.PI, 0.84 * Math.PI);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSolarPanelTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1a366c';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#d4b86a';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 4; i++) {
    const p = (i * size) / 4;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(130, 210, 255, 0.35)';
  ctx.lineWidth = 1.5;
  for (let i = 1; i < 16; i++) {
    const p = (i * size) / 16;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeLaunchPadTexture() {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#2b364d';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#47597a';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.arc(256, 256, 224, 0, Math.PI * 2);
  ctx.stroke();

  // Dashed yellow safety ring
  ctx.strokeStyle = '#f2c864';
  ctx.lineWidth = 12;
  ctx.setLineDash([28, 22]);
  ctx.beginPath();
  ctx.arc(256, 256, 178, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Central cyan star emblem
  ctx.fillStyle = 'rgba(114, 230, 255, 0.36)';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? 74 : 34;
    ctx.lineTo(256 + Math.cos(a) * r, 256 + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePondWaterTexture() {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rand = mulberry32(8192);

  ctx.fillStyle = '#45b8de';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 70; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 18 + rand() * 34;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const g = ctx.createRadialGradient(x + ox, y + oy, r * 0.2, x + ox, y + oy, r);
        g.addColorStop(0, 'rgba(130, 240, 255, 0.16)');
        g.addColorStop(0.7, 'rgba(195, 252, 255, 0.24)');
        g.addColorStop(1, 'rgba(69, 184, 222, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = 'rgba(255, 252, 232, 0.55)';
    ctx.beginPath();
    ctx.arc(rand() * size, rand() * size, 1.5 + rand() * 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeHKFlagTexture() {
  const w = 640;
  const h = 426;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#e03122';
  ctx.fillRect(0, 0, w, h);

  const sheen = ctx.createLinearGradient(0, 0, w, h);
  sheen.addColorStop(0, 'rgba(255,255,255,0.12)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  const cx = w * 0.5;
  const cy = h * 0.5;
  const scale = h * 0.32;

  function drawStar(sx, sy, outerR, innerR) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? outerR : innerR;
      const px = sx + Math.cos(ang) * rad;
      const py = sy + Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  for (let i = 0; i < 5; i++) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((i * Math.PI * 2) / 5);

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-scale * 0.38, -scale * 0.24, -scale * 0.44, -scale * 0.78, scale * 0.08, -scale * 1.0);
    ctx.bezierCurveTo(scale * 0.42, -scale * 0.92, scale * 0.34, -scale * 0.48, scale * 0.12, -scale * 0.34);
    ctx.bezierCurveTo(scale * 0.22, -scale * 0.16, scale * 0.1, -scale * 0.04, 0, 0);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#e03122';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-scale * 0.02, -scale * 0.06);
    ctx.quadraticCurveTo(-scale * 0.16, -scale * 0.36, -scale * 0.02, -scale * 0.54);
    ctx.stroke();

    ctx.fillStyle = '#e03122';
    drawStar(-scale * 0.04, -scale * 0.62, scale * 0.105, scale * 0.044);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeACNightSkyTexture() {
  const w = 1536;
  const h = 768;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Smooth velvety midnight-indigo sky (all crisp stars rendered cleanly via 3D star shader!)
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#040818');
  grad.addColorStop(0.28, '#0a1434');
  grad.addColorStop(0.48, '#122250');
  grad.addColorStop(0.58, '#203870');
  grad.addColorStop(0.65, '#344e85');
  grad.addColorStop(0.76, '#17254a');
  grad.addColorStop(1.0, '#060c1f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Soft pastel nebula / Milky Way wisps visible right above the moon horizon
  const wisps = [
    { x: 0.24, y: 0.48, rx: 0.28, ry: 0.11, col: 'rgba(116, 232, 224, 0.20)' },
    { x: 0.52, y: 0.46, rx: 0.32, ry: 0.12, col: 'rgba(148, 198, 255, 0.20)' },
    { x: 0.78, y: 0.50, rx: 0.26, ry: 0.11, col: 'rgba(202, 174, 255, 0.16)' },
    { x: 0.38, y: 0.58, rx: 0.28, ry: 0.08, col: 'rgba(255, 206, 184, 0.12)' },
    { x: 0.68, y: 0.59, rx: 0.25, ry: 0.08, col: 'rgba(255, 196, 210, 0.11)' }
  ];
  for (const c of wisps) {
    for (const ox of [-w, 0, w]) {
      const cx = c.x * w + ox;
      const cy = c.y * h;
      const r = c.rx * w;
      const g = ctx.createRadialGradient(cx, cy, r * 0.05, cx, cy, r);
      g.addColorStop(0, c.col);
      g.addColorStop(1, 'rgba(20, 40, 80, 0)');
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, c.ry / c.rx);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeStarMapFloorTexture() {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = 256;
  const cy = 256;

  const bg = ctx.createRadialGradient(cx, cy, 12, cx, cy, 256);
  bg.addColorStop(0, '#2a4178');
  bg.addColorStop(0.65, '#1d2d58');
  bg.addColorStop(1, '#152042');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Brass zodiac compass circles & radial lines
  ctx.strokeStyle = 'rgba(242, 197, 98, 0.72)';
  for (const [r, lw] of [[228, 8], [190, 3], [130, 3], [70, 4]]) {
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.lineWidth = 2.5;
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 70, cy + Math.sin(a) * 70);
    ctx.lineTo(cx + Math.cos(a) * 228, cy + Math.sin(a) * 228);
    ctx.stroke();
  }
  ctx.fillStyle = '#ffe794';
  const rand = mulberry32(4242);
  for (let i = 0; i < 40; i++) {
    const a = rand() * Math.PI * 2;
    const rr = 80 + rand() * 140;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 2 + rand() * 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGasGiantTexture() {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#496da2');
  grad.addColorStop(0.18, '#7fb5dc');
  grad.addColorStop(0.35, '#f6e4c8');
  grad.addColorStop(0.49, '#eab898');
  grad.addColorStop(0.62, '#f4ddc0');
  grad.addColorStop(0.78, '#95cbe0');
  grad.addColorStop(1.0, '#3d5f90');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Soft painterly cloud swirl spot
  ctx.fillStyle = 'rgba(255, 214, 186, 0.52)';
  ctx.beginPath();
  ctx.ellipse(210, 146, 36, 16, 0, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRingTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = 16;
  const ctx = canvas.getContext('2d');
  for (let x = 0; x < size; x++) {
    const t = x / size;
    let a = Math.sin(t * Math.PI) * (0.58 + 0.42 * Math.sin(t * 28));
    if (t > 0.56 && t < 0.64) a *= 0.1;
    const warm = Math.floor(236 + 18 * Math.sin(t * 14));
    ctx.fillStyle = `rgba(${warm}, 235, 224, ${Math.max(0, Math.min(0.92, a)).toFixed(3)})`;
    ctx.fillRect(x, 0, 1, 16);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeEarthTexture() {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#a6e4fa');
  bg.addColorStop(0.5, '#58bde8');
  bg.addColorStop(1, '#3b95c8');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Pastel sage continents
  ctx.fillStyle = '#8ee0ad';
  const blobs = [
    [130, 108, 48, 30], [175, 134, 34, 42], [310, 96, 62, 34], [348, 138, 42, 30], [430, 152, 30, 22]
  ];
  for (const [bx, by, rx, ry] of blobs) {
    ctx.beginPath();
    ctx.ellipse(bx, by, rx, ry, 0.25, 0, Math.PI * 2);
    ctx.fill();
  }

  // Polar ice caps
  ctx.fillStyle = '#f2f9ff';
  ctx.fillRect(0, 0, w, 24);
  ctx.fillRect(0, h - 20, w, 20);

  // Soft swirling cream clouds
  ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
  for (const [cx, cy, rx, ry] of [[100, 72, 46, 10], [220, 118, 56, 12], [375, 86, 52, 11], [290, 178, 60, 10]]) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, -0.1, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ============================================================================
// MATERIAL LIBRARY (ALL WORLD-CURVED, COHESIVE ANIMAL CROSSING PALETTE!)
// ============================================================================

export function createMaterialLibrary(envTex = null) {
  const groundTex = makeACMoonGroundTexture();
  const plazaTex = makeCobblePlazaTexture();
  const stoneTileTex = makeStoneTileTexture();
  const stuccoTex = makeStuccoWallTexture();
  const woodWarmTex = makeWoodPlankTexture('#c2824f', '#824b24');
  const woodDarkTex = makeWoodPlankTexture('#7b4c2b', '#4d2b15');
  const barkTex = makeBarkTexture();
  const pondTex = makePondWaterTexture();
  const contactShadowTex = makeContactShadowTexture();
  const glowPoolTex = makeWarmGlowPoolTexture();
  const starMapTex = makeStarMapFloorTexture();

  const mats = {
    ground: new THREE.MeshStandardMaterial({
      map: groundTex,
      roughness: 0.9,
      metalness: 0.02
    }),
    plaza: new THREE.MeshStandardMaterial({
      map: plazaTex,
      roughness: 0.82,
      metalness: 0.02
    }),
    pathStone: new THREE.MeshStandardMaterial({
      map: stoneTileTex,
      color: 0xf7efe4,
      roughness: 0.84,
      metalness: 0.02
    }),
    pathStoneAlt: new THREE.MeshStandardMaterial({
      map: stoneTileTex,
      color: 0xe8dfd5,
      roughness: 0.86,
      metalness: 0.02
    }),
    pathStoneWarm: new THREE.MeshStandardMaterial({
      map: stoneTileTex,
      color: 0xf0dfc8,
      roughness: 0.86,
      metalness: 0.02
    }),
    cliffMoon: new THREE.MeshStandardMaterial({
      color: 0x8995b8,
      roughness: 0.88,
      metalness: 0.02
    }),
    woodWarm: new THREE.MeshStandardMaterial({
      map: woodWarmTex,
      roughness: 0.76,
      metalness: 0.03
    }),
    woodDark: new THREE.MeshStandardMaterial({
      map: woodDarkTex,
      roughness: 0.8,
      metalness: 0.03
    }),
    bark: new THREE.MeshStandardMaterial({
      map: barkTex,
      roughness: 0.88,
      metalness: 0.02
    }),
    creamWall: new THREE.MeshStandardMaterial({
      map: stuccoTex,
      roughness: 0.78,
      metalness: 0.02
    }),
    indigoStone: new THREE.MeshStandardMaterial({
      color: 0x45629a,
      roughness: 0.56,
      metalness: 0.08
    }),
    starMapFloor: new THREE.MeshStandardMaterial({
      map: starMapTex,
      roughness: 0.42,
      metalness: 0.12
    }),
    roofTeal: new THREE.MeshStandardMaterial({
      map: makeShingleRoofTexture('#4ba7b8', '#347d8c', '#6ec3d2'),
      roughness: 0.48,
      metalness: 0.06
    }),
    roofCoral: new THREE.MeshStandardMaterial({
      map: makeShingleRoofTexture('#e17b66', '#c86552', '#ee937f'),
      roughness: 0.52,
      metalness: 0.04
    }),
    roofIndigo: new THREE.MeshStandardMaterial({
      map: makeShingleRoofTexture('#48669e', '#324a78', '#6888c2'),
      roughness: 0.48,
      metalness: 0.08
    }),
    roofMustard: new THREE.MeshStandardMaterial({
      color: 0xeab652,
      roughness: 0.46,
      metalness: 0.08
    }),
    awningCoral: new THREE.MeshStandardMaterial({
      map: makeAwningTexture('#eb7d68', '#fcf3e6'),
      roughness: 0.72
    }),
    awningTeal: new THREE.MeshStandardMaterial({
      map: makeAwningTexture('#4aaab8', '#fcf3e6'),
      roughness: 0.72
    }),
    suitCream: new THREE.MeshPhysicalMaterial({
      color: 0xfbf8f2,
      roughness: 0.3,
      metalness: 0.03,
      clearcoat: 0.45,
      clearcoatRoughness: 0.25,
      envMap: envTex,
      envMapIntensity: 0.45
    }),
    scarfSky: new THREE.MeshStandardMaterial({
      color: 0x6dd0ea,
      roughness: 0.78
    }),
    metalSoft: new THREE.MeshStandardMaterial({
      color: 0xbcc9dc,
      roughness: 0.32,
      metalness: 0.62,
      envMap: envTex,
      envMapIntensity: 0.7
    }),
    brassGold: new THREE.MeshPhysicalMaterial({
      color: 0xf2c562,
      roughness: 0.24,
      metalness: 0.78,
      clearcoat: 0.45,
      envMap: envTex,
      envMapIntensity: 0.85
    }),
    darkSlate: new THREE.MeshStandardMaterial({
      color: 0x2c374e,
      roughness: 0.48,
      metalness: 0.42
    }),
    bubbleGlass: new THREE.MeshPhysicalMaterial({
      color: 0xe6f8ff,
      roughness: 0.04,
      metalness: 0.04,
      transparent: true,
      opacity: 0.2,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      depthWrite: false,
      envMap: envTex,
      envMapIntensity: 1.1
    }),
    observatoryGlass: new THREE.MeshPhysicalMaterial({
      color: 0xdaf2ff,
      roughness: 0.05,
      metalness: 0.05,
      transparent: true,
      opacity: 0.28,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      depthWrite: false,
      envMap: envTex,
      envMapIntensity: 1.15
    }),
    frostedGlass: new THREE.MeshPhysicalMaterial({
      color: 0xf2f9ff,
      roughness: 0.22,
      metalness: 0.03,
      transparent: true,
      opacity: 0.56,
      clearcoat: 0.85,
      depthWrite: false,
      envMap: envTex,
      envMapIntensity: 0.7
    }),
    crystalShellAqua: new THREE.MeshPhysicalMaterial({
      color: 0x8ef3ff,
      emissive: 0x2caac8,
      emissiveIntensity: 0.55,
      roughness: 0.08,
      metalness: 0.1,
      transparent: true,
      opacity: 0.72,
      clearcoat: 1.0,
      envMap: envTex,
      envMapIntensity: 1.0
    }),
    crystalShellPink: new THREE.MeshPhysicalMaterial({
      color: 0xffb2d6,
      emissive: 0xd45292,
      emissiveIntensity: 0.5,
      roughness: 0.08,
      metalness: 0.1,
      transparent: true,
      opacity: 0.74,
      clearcoat: 1.0,
      envMap: envTex,
      envMapIntensity: 1.0
    }),
    crystalShellGold: new THREE.MeshPhysicalMaterial({
      color: 0xffe89e,
      emissive: 0xd9a038,
      emissiveIntensity: 0.52,
      roughness: 0.08,
      metalness: 0.1,
      transparent: true,
      opacity: 0.74,
      clearcoat: 1.0,
      envMap: envTex,
      envMapIntensity: 1.0
    }),
    windowWarm: new THREE.MeshStandardMaterial({
      map: makeWarmWindowTexture(),
      emissiveMap: makeWarmWindowTexture(),
      emissive: new THREE.Color(0xffc96b),
      emissiveIntensity: 1.35,
      roughness: 0.2
    }),
    glowStar: new THREE.MeshStandardMaterial({
      color: 0xfff6c2,
      emissive: 0xffd968,
      emissiveIntensity: 1.35,
      roughness: 0.2
    }),
    glowAqua: new THREE.MeshStandardMaterial({
      color: 0xd0fcff,
      emissive: 0x62e8f5,
      emissiveIntensity: 1.25,
      roughness: 0.22
    }),
    glowPink: new THREE.MeshStandardMaterial({
      color: 0xffdae8,
      emissive: 0xff8bb8,
      emissiveIntensity: 1.15,
      roughness: 0.24
    }),
    leafMint: new THREE.MeshStandardMaterial({
      map: makeFoliageTexture('#76d8c3', '#52b5a4', '#398b80'),
      roughness: 0.82
    }),
    leafTeal: new THREE.MeshStandardMaterial({
      map: makeFoliageTexture('#63c2b0', '#419991', '#2c6d6c'),
      roughness: 0.84
    }),
    leafBlossom: new THREE.MeshStandardMaterial({
      map: makeFoliageTexture('#ffd4df', '#f4a4be', '#d47c99'),
      roughness: 0.8
    }),
    leafLavender: new THREE.MeshStandardMaterial({
      map: makeFoliageTexture('#c8c8fa', '#9b9ce0', '#7374b8'),
      roughness: 0.82
    }),
    pondWater: new THREE.MeshPhysicalMaterial({
      map: pondTex,
      color: 0x6cd6f0,
      emissive: 0x1b668f,
      emissiveIntensity: 0.45,
      roughness: 0.08,
      metalness: 0.12,
      transparent: true,
      opacity: 0.86,
      clearcoat: 1.0,
      envMap: envTex,
      envMapIntensity: 0.85
    }),
    pondTex,
    rockMoon: new THREE.MeshStandardMaterial({
      map: stoneTileTex,
      color: 0x9aa6c4,
      roughness: 0.86,
      metalness: 0.02
    }),
    faceMat: new THREE.MeshStandardMaterial({
      map: makeCuteFaceTexture(),
      roughness: 0.62
    }),
    skinPeach: new THREE.MeshStandardMaterial({
      color: 0xffe0c4,
      roughness: 0.65
    }),
    hairDark: new THREE.MeshStandardMaterial({
      color: 0x2d293b,
      roughness: 0.68
    }),
    solarPanel: new THREE.MeshPhysicalMaterial({
      map: makeSolarPanelTexture(),
      roughness: 0.18,
      metalness: 0.35,
      clearcoat: 0.8,
      envMap: envTex,
      envMapIntensity: 0.8
    }),
    launchPad: new THREE.MeshStandardMaterial({
      map: makeLaunchPadTexture(),
      roughness: 0.45,
      metalness: 0.35
    }),
    crescentMat: new THREE.MeshStandardMaterial({
      color: 0xfff0be,
      emissive: 0xffd278,
      emissiveIntensity: 0.45,
      roughness: 0.42
    }),
    flowerCoral: new THREE.MeshStandardMaterial({ color: 0xff948a, roughness: 0.55 }),
    flowerYellow: new THREE.MeshStandardMaterial({ color: 0xffe37e, roughness: 0.55 }),
    flowerBlue: new THREE.MeshStandardMaterial({ color: 0x8ed6ff, roughness: 0.55 }),
    flowerWhite: new THREE.MeshStandardMaterial({ color: 0xfff8ee, roughness: 0.55 }),
    flowerPink: new THREE.MeshStandardMaterial({ color: 0xffb2d2, roughness: 0.55 }),
    contactShadowMat: new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1
    }),
    glowPoolTex
  };

  Object.values(mats).forEach((v) => {
    if (v && v.isMaterial) applyACWorldCurve(v);
  });
  return mats;
}

function createContactShadow(mats, rx, rz = rx, opacity = 0.52, y = 0.018) {
  const mat =
    opacity === 0.58
      ? mats.contactShadowMat
      : applyACWorldCurve(
          new THREE.MeshBasicMaterial({
            map: mats.contactShadowMat.map,
            transparent: true,
            opacity,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1
          })
        );
  const m = new THREE.Mesh(new THREE.PlaneGeometry(rx * 2, rz * 2), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  return m;
}

function createLightPool(mats, radius, colorHex = 0xffcf78, opacity = 0.32, y = 0.025) {
  const mat = applyACWorldCurve(
    new THREE.MeshBasicMaterial({
      map: mats.glowPoolTex,
      color: colorHex,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2
    })
  );
  const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  return m;
}

// Shared reusable AC window + flower box builder (merged bars for speed!)
function createMullionedWindow(w, h, mats, withFlowerBox = true, flowerMat = null) {
  const win = new THREE.Group();
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mats.windowWarm);
  pane.position.z = 0.02;
  win.add(pane);

  const fThick = 0.045;
  const fDepth = 0.055;
  const creamBars = mergeGeos([
    bakeGeo(createRoundedBoxGeo(w + 0.09, fThick, fDepth, 0.014), 0, h * 0.5 + fThick * 0.3, 0.025),
    bakeGeo(createRoundedBoxGeo(fThick, h + 0.04, fDepth, 0.014), -w * 0.5 - fThick * 0.3, 0, 0.025),
    bakeGeo(createRoundedBoxGeo(fThick, h + 0.04, fDepth, 0.014), w * 0.5 + fThick * 0.3, 0, 0.025)
  ]);
  win.add(new THREE.Mesh(creamBars, mats.creamWall));

  const woodBars = mergeGeos([
    bakeGeo(createRoundedBoxGeo(w + 0.11, fThick * 1.2, fDepth + 0.02, 0.015), 0, -h * 0.5 - fThick * 0.3, 0.035),
    bakeGeo(new THREE.BoxGeometry(0.028, h, 0.03), 0, 0, 0.028),
    bakeGeo(new THREE.BoxGeometry(w, 0.028, 0.03), 0, 0, 0.028)
  ]);
  win.add(new THREE.Mesh(woodBars, mats.woodWarm));

  if (withFlowerBox) {
    const box = new THREE.Mesh(createRoundedBoxGeo(w + 0.14, 0.14, 0.18, 0.025), mats.woodDark);
    box.position.set(0, -h * 0.5 - 0.11, 0.11);
    win.add(box);
    const bushStrip = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, w * 0.72, 4, 8), mats.leafMint);
    bushStrip.rotation.z = Math.PI / 2;
    bushStrip.position.set(0, -h * 0.5 - 0.03, 0.11);
    win.add(bushStrip);

    const flMat = flowerMat || mats.flowerCoral;
    const flGeo = mergeGeos([-w * 0.3, 0, w * 0.3].map((fx) => bakeGeo(new THREE.SphereGeometry(0.052, 8, 6), fx, -h * 0.5 + 0.015, 0.14)));
    win.add(new THREE.Mesh(flGeo, flMat));
  }

  return win;
}

// ============================================================================
// COZY MOON VILLAGE TERRAIN + STARDUST POND + STORYBOOK ARCHED BRIDGE
// ============================================================================

export function createMoonVillageTerrain(mats) {
  const group = new THREE.Group();

  // Wide walkable moon ground (78x78 subdivided for clean AC rolling-horizon curve)
  const groundGeo = new THREE.PlaneGeometry(78, 78, 78, 78);
  groundGeo.rotateX(-Math.PI / 2);

  const pos = groundGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    let y = 0;

    // Gentle outer lunar crater rim framing the village beyond walkable radius
    if (r > 20.5) {
      const t = Math.min(1, (r - 20.5) / 14);
      const ridge = Math.sin(Math.atan2(z, x) * 7) * 0.42 + Math.cos(Math.atan2(z, x) * 4) * 0.32;
      y += t * t * (3.1 + ridge);
    }

    // Smooth Stardust Pond basin at (0, 7.8) matching collision math in index.html
    const pd = Math.hypot(x * 0.68, z - 7.8);
    if (pd < 3.6) {
      const k = 1 - pd / 3.6;
      y -= k * k * 0.68;
    }

    pos.setY(i, y);
  }
  groundGeo.computeVertexNormals();

  const groundMesh = new THREE.Mesh(groundGeo, mats.ground);
  group.add(groundMesh);

  // Central Cobblestone Moon Plaza (two-tier beveled stone rim + mosaic disc)
  const plazaCurb = new THREE.Mesh(new THREE.CylinderGeometry(4.42, 4.52, 0.07, 48), mats.pathStoneAlt);
  plazaCurb.position.y = 0.005;
  group.add(plazaCurb);

  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(4.24, 4.3, 0.085, 48), mats.plaza);
  plaza.position.y = 0.012;
  group.add(plaza);

  // 4 cute stone corner bollards around plaza diagonals (clear of paths!)
  for (const ang of [Math.PI * 0.14, Math.PI * 0.86, -Math.PI * 0.14, -Math.PI * 0.86]) {
    const px = Math.cos(ang) * 4.32;
    const pz = Math.sin(ang) * 4.32;
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.24, 10), mats.pathStone);
    pot.position.set(px, 0.12, pz);
    group.add(pot);
    const bush = new THREE.Mesh(new THREE.SphereGeometry(0.21, 10, 8), mats.leafMint);
    bush.position.set(px, 0.28, pz);
    group.add(bush);
    const fl = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), mats.flowerYellow);
    fl.position.set(px, 0.44, pz);
    group.add(fl);
  }

  // Dreamy Stardust Pond water + pale stone shoreline + boulders + reeds
  const pondShore = new THREE.Mesh(new THREE.RingGeometry(3.15, 3.62, 44), mats.pathStoneWarm);
  pondShore.rotation.x = -Math.PI / 2;
  pondShore.scale.set(1.42, 1.0, 1);
  pondShore.position.set(0, -0.02, 7.8);
  group.add(pondShore);

  const pond = new THREE.Mesh(new THREE.CircleGeometry(3.4, 40), mats.pondWater);
  pond.scale.set(1.42, 1.0, 1);
  pond.rotation.x = -Math.PI / 2;
  pond.position.set(0, -0.17, 7.8);
  group.add(pond);

  // Smooth shoreline pebbles & reed tufts framing pond edges (outside bridge lane!)
  const pondRand = mulberry32(319);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.18;
    const sx = Math.cos(a) * 3.45 * 1.42;
    const sz = 7.8 + Math.sin(a) * 3.45;
    if (Math.abs(sx) < 1.35) continue;
    const peb = new THREE.Mesh(new THREE.SphereGeometry(0.22 + pondRand() * 0.18, 10, 8), i % 2 === 0 ? mats.rockMoon : mats.pathStoneAlt);
    peb.scale.set(1.25, 0.55, 0.95);
    peb.rotation.y = pondRand() * Math.PI;
    peb.position.set(sx, 0.02, sz);
    group.add(peb);

    if (i % 3 === 0) {
      const reed = new THREE.Group();
      reed.position.set(sx * 0.96, -0.04, sz + (sz < 7.8 ? 0.15 : -0.15));
      for (let r = 0; r < 3; r++) {
        const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.025, 0.42 + r * 0.1, 6), mats.leafTeal);
        stalk.position.set((r - 1) * 0.08, 0.2, (r % 2) * 0.06);
        stalk.rotation.z = (r - 1) * 0.18;
        reed.add(stalk);
        if (r === 1) {
          const tip = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), mats.glowStar);
          tip.position.set(0, 0.48, 0);
          reed.add(tip);
        }
      }
      group.add(reed);
    }
  }

  // Floating lily pads + glowing lotus blossoms & paper-glass wish lanterns
  const pondLanterns = [];
  for (const [lx, lz, hasPad] of [[-2.5, 7.2, true], [2.6, 8.2, true], [-1.5, 8.85, false], [2.1, 6.95, true], [-3.1, 8.4, true]]) {
    const l = new THREE.Group();
    l.position.set(lx, -0.14, lz);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.04, 16, 1, false, 0, Math.PI * 1.75), mats.leafMint);
    pad.rotation.y = lx;
    l.add(pad);
    if (hasPad) {
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), mats.glowStar);
      orb.position.set(0.05, 0.1, 0);
      l.add(orb);
      const petalRing = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.11, 6, 1, true), mats.flowerPink);
      petalRing.rotation.x = Math.PI;
      petalRing.position.set(0.05, 0.08, 0);
      l.add(petalRing);
    } else {
      const lanternBody = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.11, 0.22, 6), mats.glowPink);
      lanternBody.position.y = 0.14;
      l.add(lanternBody);
    }
    group.add(l);
    pondLanterns.push({ mesh: l, baseY: -0.14, phase: lx * 1.7 + lz });
  }

  // Storybook Arched Animal Crossing Wooden Bridge with true curved rails!
  const bridge = new THREE.Group();
  bridge.position.set(0, 0, 7.8);
  group.add(bridge);

  const plankCount = 13;
  for (let i = 0; i < plankCount; i++) {
    const t = i / (plankCount - 1) - 0.5;
    const z = t * 5.1;
    const archY = Math.cos(t * Math.PI) * 0.44 + 0.04;
    const plank = new THREE.Mesh(
      createRoundedBoxGeo(2.14, 0.11, 0.36, 0.025, 2, 0.5),
      i % 2 === 0 ? mats.woodWarm : mats.woodDark
    );
    plank.position.set(0, archY, z);
    plank.rotation.x = Math.sin(t * Math.PI) * 0.23;
    bridge.add(plank);
  }

  // Curved arched wooden handrails & lower arch stringers via TubeGeometry!
  for (const sx of [-1.06, 1.06]) {
    const railPts = [];
    const stringerPts = [];
    for (let s = 0; s <= 12; s++) {
      const t = s / 12 - 0.5;
      const z = t * 5.0;
      const y = Math.cos(t * Math.PI) * 0.44 + 0.04;
      railPts.push(new THREE.Vector3(sx, y + 0.78, z));
      stringerPts.push(new THREE.Vector3(sx, y - 0.06, z));
    }
    const railGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), 24, 0.055, 8, false);
    bridge.add(new THREE.Mesh(railGeo, mats.woodWarm));

    const stringerGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(stringerPts), 24, 0.075, 8, false);
    bridge.add(new THREE.Mesh(stringerGeo, mats.woodDark));

    for (const sz of [-2.45, -1.2, 0, 1.2, 2.45]) {
      const t = sz / 5.1;
      const archY = Math.cos(t * Math.PI) * 0.44 + 0.04;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.088, 0.86, 10), mats.woodDark);
      post.position.set(sx, archY + 0.4, sz);
      bridge.add(post);

      if (Math.abs(sz) > 2.2) {
        // Turned post collar + frosted mini-pagoda lantern on all 4 bridge corners!
        const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.11, 0.06, 10), mats.brassGold);
        collar.position.set(sx, archY + 0.85, sz);
        bridge.add(collar);

        const glowBulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), mats.glowStar);
        glowBulb.position.set(sx, archY + 0.99, sz);
        bridge.add(glowBulb);

        const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.22, 6), mats.frostedGlass);
        cage.position.set(sx, archY + 0.99, sz);
        bridge.add(cage);

        const pagRoof = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.14, 6), mats.roofIndigo);
        pagRoof.position.set(sx, archY + 1.15, sz);
        bridge.add(pagRoof);
      }
    }
  }
  bridge.add(createLightPool(mats, 1.65, 0xffd282, 0.28, 0.026).translateZ(-2.55));
  bridge.add(createLightPool(mats, 1.65, 0xffd282, 0.28, 0.026).translateZ(2.55));

  // Naturally spaced rounded stepping-stone paths radiating cleanly from Plaza!
  const stoneMats = [mats.pathStone, mats.pathStoneAlt, mats.pathStoneWarm];
  function layCobblePath(x0, z0, x1, z1, count) {
    const rand = mulberry32(Math.abs(Math.round(x1 * 97 + z1 * 31)) + 5);
    for (let i = 1; i < count; i++) {
      const t = i / count;
      const cx = THREE.MathUtils.lerp(x0, x1, t) + Math.sin(t * Math.PI * 2) * 0.32;
      const cz = THREE.MathUtils.lerp(z0, z1, t);
      const mainR = 0.34 + rand() * 0.09;
      const stone = new THREE.Mesh(
        new THREE.CylinderGeometry(mainR * 0.9, mainR, 0.055, 12),
        stoneMats[i % stoneMats.length]
      );
      stone.scale.set(1.18, 1, 0.86);
      stone.rotation.y = rand() * Math.PI;
      stone.position.set(cx + (rand() - 0.5) * 0.14, 0.012, cz + (rand() - 0.5) * 0.14);
      group.add(stone);

      // Cute smaller companion accent pebble beside path stone
      if (i % 2 === 0) {
        const ang = rand() * Math.PI * 2;
        const small = new THREE.Mesh(
          new THREE.CylinderGeometry(0.15, 0.18, 0.045, 10),
          stoneMats[(i + 1) % stoneMats.length]
        );
        small.position.set(cx + Math.cos(ang) * 0.52, 0.01, cz + Math.sin(ang) * 0.52);
        small.rotation.y = rand() * Math.PI;
        group.add(small);
      }
    }
  }

  layCobblePath(-2.9, -2.7, -9.8, -9.0, 9); // Plaza -> EDUCATION (NW)
  layCobblePath(2.9, -2.7, 9.8, -9.0, 9);   // Plaza -> WORK (NE)
  layCobblePath(-3.3, 2.3, -10.5, 7.5, 9);  // Plaza -> PROJECTS (SW)
  layCobblePath(3.3, 2.3, 10.5, 7.5, 9);    // Plaza -> CONTACT (SE)
  layCobblePath(0, 3.8, 0, 5.15, 3);        // Plaza -> Bridge

  function update(t) {
    mats.pondTex.offset.x = t * 0.022;
    mats.pondTex.offset.y = Math.sin(t * 0.35) * 0.02;
    for (const pl of pondLanterns) {
      pl.mesh.position.y = pl.baseY + Math.sin(t * 2.1 + pl.phase) * 0.032;
      pl.mesh.rotation.y = t * 0.25 + pl.phase;
    }
  }

  curveObjectMaterials(group);
  return { group, update };
}

// ============================================================================
// PLAYABLE CHIBI ANIMAL CROSSING LUNAR VILLAGER + BABY STAR-LUMA COMPANION
// ============================================================================

export function createACVillagerAstronaut(mats) {
  const root = new THREE.Group();

  // Soft gradient oval contact shadow
  root.add(createContactShadow(mats, 0.56, 0.5, 0.54, 0.018));

  const rig = new THREE.Group();
  root.add(rig);

  // Chunky cute space-boots & stubby AC legs
  function makeFoot(side) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.16, 0.38, 0);
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.15, 8, 12), mats.suitCream);
    leg.position.y = -0.14;
    hip.add(leg);

    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.024, 8, 16), mats.brassGold);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -0.22;
    hip.add(cuff);

    const boot = new THREE.Mesh(new THREE.SphereGeometry(0.145, 16, 12), mats.roofCoral);
    boot.scale.set(0.95, 0.72, 1.32);
    boot.position.set(0, -0.29, 0.045);
    hip.add(boot);

    const sole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.05, 14), mats.creamWall);
    sole.scale.set(0.96, 1, 1.32);
    sole.position.set(0, -0.35, 0.045);
    hip.add(sole);
    return hip;
  }
  const leftLeg = makeFoot(-1);
  const rightLeg = makeFoot(1);
  rig.add(leftLeg, rightLeg);

  // Pear-shaped sculpted spacesuit torso via LatheGeometry!
  const torso = new THREE.Group();
  torso.position.y = 0.56;
  rig.add(torso);

  const tPts = [
    new THREE.Vector2(0.01, -0.22),
    new THREE.Vector2(0.28, -0.20),
    new THREE.Vector2(0.32, -0.02),
    new THREE.Vector2(0.28, 0.18),
    new THREE.Vector2(0.22, 0.30),
    new THREE.Vector2(0.01, 0.33)
  ];
  const body = new THREE.Mesh(new THREE.LatheGeometry(tPts, 24), mats.suitCream);
  body.scale.set(1.06, 1.0, 0.94);
  torso.add(body);

  // Cozy leather explorer belt + gold star buckle
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.036, 8, 24), mats.woodDark);
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(1.05, 0.94, 1);
  belt.position.y = -0.06;
  torso.add(belt);

  const buckle = createStarFragmentMesh(mats.brassGold, 0.075);
  buckle.position.set(0, -0.06, 0.30);
  torso.add(buckle);

  // Cute chest badge & micro life-support buttons
  const chestBox = new THREE.Mesh(createRoundedBoxGeo(0.2, 0.12, 0.06, 0.02), mats.creamWall);
  chestBox.position.set(0, 0.11, 0.28);
  torso.add(chestBox);
  const btnA = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 6), mats.glowAqua);
  btnA.position.set(-0.045, 0.11, 0.315);
  const btnB = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 6), mats.glowPink);
  btnB.position.set(0.045, 0.11, 0.315);
  torso.add(btnA, btnB);

  // Knitted pastel-sky scarf collar + trailing tails
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.255, 0.078, 12, 24), mats.scarfSky);
  scarf.rotation.x = Math.PI / 2;
  scarf.position.y = 0.28;
  torso.add(scarf);

  const scarfTail1 = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.19, 6, 10), mats.scarfSky);
  scarfTail1.position.set(0.18, 0.14, 0.23);
  scarfTail1.rotation.set(0.25, 0, -0.38);
  const scarfTail2 = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.15, 6, 10), mats.scarfSky);
  scarfTail2.position.set(0.12, 0.13, 0.26);
  scarfTail2.rotation.set(0.2, 0, -0.18);
  torso.add(scarfTail1, scarfTail2);

  // Rounded Explorer Backpack + twin thruster canisters + bedroll + glowing star gauge!
  const packGroup = new THREE.Group();
  packGroup.position.set(0, 0.1, -0.27);
  torso.add(packGroup);

  const packMain = new THREE.Mesh(createRoundedBoxGeo(0.38, 0.4, 0.22, 0.06), mats.woodWarm);
  packGroup.add(packMain);
  const bedroll = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.38, 12), mats.roofTeal);
  bedroll.rotation.z = Math.PI / 2;
  bedroll.position.set(0, 0.22, 0.0);
  packGroup.add(bedroll);
  for (const sx of [-0.12, 0.12]) {
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.28, 10), mats.metalSoft);
    can.position.set(sx, -0.02, -0.11);
    packGroup.add(can);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), mats.roofCoral);
    cap.position.set(sx, 0.12, -0.11);
    packGroup.add(cap);
  }
  const starCharm = createStarFragmentMesh(mats.glowStar, 0.125);
  starCharm.position.set(0, 0.02, -0.14);
  packGroup.add(starCharm);

  // Stubby AC arms with brass wrist rings & coral mittens
  function makeArm(side) {
    const sh = new THREE.Group();
    sh.position.set(side * 0.33, 0.19, 0);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.086, 0.16, 8, 12), mats.suitCream);
    arm.position.set(side * 0.04, -0.11, 0);
    arm.rotation.z = side * 0.3;
    sh.add(arm);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.018, 6, 14), mats.brassGold);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(side * 0.07, -0.2, 0.01);
    sh.add(ring);
    const mitten = new THREE.Mesh(new THREE.SphereGeometry(0.098, 12, 10), mats.roofCoral);
    mitten.position.set(side * 0.085, -0.25, 0.02);
    sh.add(mitten);
    return sh;
  }
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  torso.add(leftArm, rightArm);

  // BIG Chibi AC Head (r = 0.40, aligned cleanly so smiling face points +Z & hair sits above brows!)
  const head = new THREE.Group();
  head.position.set(0, 0.74, 0);
  torso.add(head);

  const faceSphere = new THREE.Mesh(new THREE.SphereGeometry(0.4, 30, 24), mats.faceMat);
  faceSphere.scale.set(1.06, 0.98, 1.0);
  faceSphere.rotation.y = -Math.PI / 2; // u = 0.5 aligns cleanly to +Z!
  head.add(faceSphere);

  // Cute round peach ears
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), mats.skinPeach);
    ear.scale.set(0.55, 0.9, 0.75);
    ear.position.set(s * 0.41, -0.02, -0.02);
    head.add(ear);
  }

  // Sculpted hair cap tilted back cleanly ABOVE eyes/brows + cute swooping bangs tufts!
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.42, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.56),
    mats.hairDark
  );
  hairCap.scale.set(1.06, 1.0, 1.02);
  hairCap.rotation.x = -0.72; // tilted far back so face is 100% clear!
  head.add(hairCap);

  // Cute rounded front bang tufts perched high above forehead
  for (const [bx, by, bz, sc, rz] of [
    [-0.14, 0.27, 0.25, 1.0, 0.35],
    [0.02, 0.29, 0.27, 1.08, 0.08],
    [0.16, 0.26, 0.24, 0.92, -0.35]
  ]) {
    const bang = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), mats.hairDark);
    bang.scale.set(1.25 * sc, 0.72 * sc, 0.85 * sc);
    bang.position.set(bx, by, bz);
    bang.rotation.z = rz;
    head.add(bang);
  }
  for (const s of [-1, 1]) {
    const sideLock = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.14, 6, 8), mats.hairDark);
    sideLock.position.set(s * 0.34, 0.06, 0.14);
    sideLock.rotation.z = -s * 0.25;
    head.add(sideLock);
  }
  // Cute ahoge hair curl on crown
  const ahoge = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 10), mats.hairDark);
  ahoge.position.set(0.03, 0.43, -0.04);
  ahoge.rotation.set(-0.2, 0, -0.35);
  head.add(ahoge);

  // Crystal-Clear Glossy Bubble Helmet + Brass Neck Collar + Spring Star Antenna
  const helmetGlass = new THREE.Mesh(new THREE.SphereGeometry(0.52, 28, 22), mats.bubbleGlass);
  helmetGlass.position.y = 0.03;
  head.add(helmetGlass);

  const helmetRing = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.04, 12, 28), mats.brassGold);
  helmetRing.rotation.x = Math.PI / 2;
  helmetRing.position.y = -0.31;
  head.add(helmetRing);

  const antPivot = new THREE.Group();
  antPivot.position.set(0, 0.54, -0.04);
  head.add(antPivot);
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.26, 8), mats.brassGold);
  ant.position.y = 0.13;
  antPivot.add(ant);
  const antStar = createStarFragmentMesh(mats.glowStar, 0.105);
  antStar.position.y = 0.29;
  antPivot.add(antStar);

  // Adorable Floating Baby Star-Luma Pet (Plump Star with Cute Eyes & Cheeks!)
  const starPet = new THREE.Group();
  starPet.position.set(0.76, 1.35, -0.22);
  root.add(starPet);
  const petBody = createStarFragmentMesh(mats.glowStar, 0.23);
  starPet.add(petBody);
  const petEyeMat = applyACWorldCurve(new THREE.MeshBasicMaterial({ color: 0x1e2030 }));
  for (const sx of [-0.055, 0.055]) {
    const pEye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), petEyeMat);
    pEye.scale.set(0.85, 1.35, 0.7);
    pEye.position.set(sx, 0.02, 0.075);
    starPet.add(pEye);
  }
  const petHalo = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.014, 6, 24), mats.glowAqua);
  petHalo.rotation.x = Math.PI * 0.36;
  starPet.add(petHalo);

  let walkPhase = 0;
  let totalT = 0;

  function animate(dt, speedRatio) {
    totalT += dt;
    const moving = speedRatio > 0.04;
    walkPhase += dt * (moving ? 8.8 + speedRatio * 5.2 : 2.0);

    const swing = moving ? Math.sin(walkPhase) * 0.76 * Math.min(1.2, speedRatio * 1.3) : 0;
    const bounce = moving
      ? Math.abs(Math.sin(walkPhase)) * 0.13 * Math.min(1.15, speedRatio)
      : Math.sin(totalT * 2.2) * 0.024;

    leftLeg.rotation.x = THREE.MathUtils.lerp(leftLeg.rotation.x, swing, Math.min(1, dt * 18));
    rightLeg.rotation.x = THREE.MathUtils.lerp(rightLeg.rotation.x, -swing, Math.min(1, dt * 18));
    leftArm.rotation.x = THREE.MathUtils.lerp(leftArm.rotation.x, -swing * 0.88, Math.min(1, dt * 18));
    rightArm.rotation.x = THREE.MathUtils.lerp(rightArm.rotation.x, swing * 0.88, Math.min(1, dt * 18));

    rig.position.y = THREE.MathUtils.lerp(rig.position.y, bounce, Math.min(1, dt * 16));
    torso.rotation.x = THREE.MathUtils.lerp(torso.rotation.x, moving ? 0.14 * Math.min(1.2, speedRatio) : 0, Math.min(1, dt * 12));
    torso.rotation.z = THREE.MathUtils.lerp(torso.rotation.z, moving ? Math.cos(walkPhase) * 0.075 * speedRatio : 0, Math.min(1, dt * 14));
    head.rotation.z = moving ? -Math.cos(walkPhase) * 0.055 : Math.sin(totalT * 1.4) * 0.035;
    antPivot.rotation.z = moving ? -Math.sin(walkPhase * 1.5) * 0.16 : Math.sin(totalT * 2.2) * 0.06;
    scarfTail1.rotation.z = -0.38 + (moving ? Math.sin(walkPhase) * 0.15 : Math.sin(totalT * 2.0) * 0.04);

    starCharm.rotation.y = totalT * 2.2;
    antStar.rotation.y = -totalT * 2.6;

    starPet.position.x = 0.74 + Math.sin(totalT * 1.8) * 0.11;
    starPet.position.y = 1.35 + Math.sin(totalT * 3.0) * 0.14;
    starPet.position.z = -0.22 + Math.cos(totalT * 1.5) * 0.1;
    starPet.rotation.y = Math.sin(totalT * 1.2) * 0.3;
    petHalo.rotation.z = totalT * 1.1;
  }

  curveObjectMaterials(root);
  return { group: root, animate };
}

// ============================================================================
// BEVELED ANIMAL CROSSING 5-POINTED STAR FRAGMENT GEOMETRY
// ============================================================================

export function createStarFragmentMesh(material, radius = 0.26) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? radius : radius * 0.5;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: radius * 0.22,
    bevelEnabled: true,
    bevelSize: radius * 0.14,
    bevelThickness: radius * 0.16,
    bevelSegments: 3
  });
  geo.center();
  return new THREE.Mesh(geo, material);
}

// ============================================================================
// SHARED ARCHITECTURAL BUILDERS (DOORS, CHIMNEYS, SIGNBOARDS, TRIGGERS)
// ============================================================================

function addGlowingTriggerRing(parent, radius, accentHex) {
  const ringMat = applyACWorldCurve(
    new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1
    })
  );
  const ring = new THREE.Mesh(new THREE.RingGeometry(radius - 0.1, radius, 48), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.025;
  parent.add(ring);
  return { ring, ringMat };
}

function addCuteWoodenSign(parent, x, z, mats, kind, accentMat) {
  const sign = new THREE.Group();
  sign.position.set(x, 0, z);
  sign.add(createContactShadow(mats, 0.32, 0.26, 0.38, 0.018));

  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.068, 1.05, 10), mats.woodDark);
  post.position.y = 0.52;
  sign.add(post);

  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), mats.brassGold);
  cap.position.y = 1.24;
  sign.add(cap);

  const board = new THREE.Mesh(createRoundedBoxGeo(0.76, 0.54, 0.1, 0.028), mats.woodWarm);
  board.position.set(0, 0.96, 0.01);
  sign.add(board);

  const plaqueMat = applyACWorldCurve(
    new THREE.MeshStandardMaterial({
      map: makeSignIconTexture(kind),
      roughness: 0.65
    })
  );
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.44), plaqueMat);
  plaque.position.set(0, 0.96, 0.066);
  sign.add(plaque);

  const gem = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), accentMat);
  gem.position.set(0, 1.24, 0.02);
  sign.add(gem);

  parent.add(sign);
  return sign;
}

function addArchedDoorAssembly(parent, x, y, z, w, h, doorMat, mats, withSteps = true) {
  const doorG = new THREE.Group();
  doorG.position.set(x, y, z);

  // Cream frame molding
  const frame = new THREE.Mesh(createArchGeo(w + 0.12, h + 0.08, 0.1, 0.025), mats.creamWall);
  doorG.add(frame);

  // Inner wood arched door leaf
  const leaf = new THREE.Mesh(createArchGeo(w, h, 0.09, 0.02), doorMat);
  leaf.position.set(0, 0, 0.025);
  doorG.add(leaf);

  // Warm porthole window inside door + brass ring + brass knob
  const port = new THREE.Mesh(new THREE.CircleGeometry(w * 0.24, 16), mats.windowWarm);
  port.position.set(0, h * 0.66, 0.078);
  doorG.add(port);
  const portTrim = new THREE.Mesh(new THREE.TorusGeometry(w * 0.24, 0.02, 8, 18), mats.brassGold);
  portTrim.position.set(0, h * 0.66, 0.08);
  doorG.add(portTrim);

  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.038, 10, 8), mats.brassGold);
  knob.position.set(w * 0.3, h * 0.44, 0.088);
  doorG.add(knob);

  if (withSteps) {
    const mat = new THREE.Mesh(createRoundedBoxGeo(w + 0.16, 0.035, 0.34, 0.012), mats.roofCoral);
    mat.position.set(0, 0.015, 0.28);
    doorG.add(mat);
  }

  parent.add(doorG);
  return doorG;
}

function addPorchLantern(parent, x, y, z, mats) {
  const lg = new THREE.Group();
  lg.position.set(x, y, z);
  const arm = new THREE.Mesh(createRoundedBoxGeo(0.05, 0.05, 0.16, 0.01), mats.darkSlate);
  arm.position.z = 0.06;
  lg.add(arm);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), mats.glowStar);
  bulb.position.set(0, -0.08, 0.12);
  lg.add(bulb);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.08, 6), mats.darkSlate);
  cap.position.set(0, 0.0, 0.12);
  lg.add(cap);
  parent.add(lg);
}

// ============================================================================
// 1. WORK — "Dodo-Style Moon Skyport Terminal & Retro-Chubby Rocket" (AAHK)
// ============================================================================

export function createACSkyportStation(mats) {
  const group = new THREE.Group();
  const trigger = addGlowingTriggerRing(group, 3.25, 0x72e6ff);

  const warmLight = new THREE.PointLight(0xffd284, 2.3, 10.5, 1.6);
  warmLight.position.set(-0.6, 2.5, 1.5);
  group.add(warmLight);

  // --- Left: Dodo-Style Moon Terminal Cottage ---
  const cabin = new THREE.Group();
  cabin.position.set(-1.12, 0, -0.45);
  group.add(cabin);
  cabin.add(createContactShadow(mats, 2.15, 1.85, 0.56, 0.018));
  cabin.add(createLightPool(mats, 1.9, 0xffd27a, 0.34, 0.025).translateZ(1.35));

  // Stone foundation curb + beveled wooden deck + front steps
  const stonePlinth = new THREE.Mesh(createRoundedBoxGeo(2.96, 0.18, 2.5, 0.05), mats.pathStoneAlt);
  stonePlinth.position.y = 0.09;
  cabin.add(stonePlinth);

  const woodDeck = new THREE.Mesh(createRoundedBoxGeo(2.8, 0.16, 2.34, 0.05), mats.woodWarm);
  woodDeck.position.y = 0.22;
  cabin.add(woodDeck);

  const step1 = new THREE.Mesh(createRoundedBoxGeo(1.1, 0.12, 0.34, 0.03), mats.pathStone);
  step1.position.set(-0.36, 0.12, 1.32);
  cabin.add(step1);

  // Cream stucco walls + wood corner posts + stone wainscot trim
  const body = new THREE.Mesh(createRoundedBoxGeo(2.36, 1.46, 1.84, 0.06), mats.creamWall);
  body.position.y = 0.99;
  cabin.add(body);

  const wainscot = new THREE.Mesh(createRoundedBoxGeo(2.42, 0.32, 1.9, 0.04), mats.pathStoneAlt);
  wainscot.position.y = 0.42;
  cabin.add(wainscot);

  for (const sx of [-1.14, 1.14]) {
    for (const sz of [-0.88, 0.88]) {
      const post = new THREE.Mesh(createRoundedBoxGeo(0.14, 1.5, 0.14, 0.03), mats.woodDark);
      post.position.set(sx, 1.0, sz);
      cabin.add(post);
    }
  }

  // Sweeping Teal-Mint Shingle Gabled Roof + Cream Gable Triangles + Ridge Cap!
  const roof = new THREE.Mesh(createGabledRoofGeo(2.54, 1.15, 2.28, 0.26, 0.13), mats.roofTeal);
  roof.position.y = 1.66;
  cabin.add(roof);

  // Gable end triangles (cream stucco front & back) + roof ridge beam
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-1.14, 0);
  gableShape.lineTo(1.14, 0);
  gableShape.lineTo(0, 1.04);
  gableShape.closePath();
  const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 1.76, bevelEnabled: false });
  gableGeo.translate(0, 0, -0.88);
  applyBoxUVs(gableGeo, 0.65);
  const gables = new THREE.Mesh(gableGeo, mats.creamWall);
  gables.position.y = 1.68;
  cabin.add(gables);

  const ridgeCap = new THREE.Mesh(createRoundedBoxGeo(0.16, 0.14, 2.38, 0.04), mats.creamWall);
  ridgeCap.position.y = 2.78;
  cabin.add(ridgeCap);

  // Attic circular brass porthole window on front & back gable!
  for (const gz of [0.9, -0.9]) {
    const pDir = gz > 0 ? 1 : -1;
    const atticGlass = new THREE.Mesh(new THREE.CircleGeometry(0.21, 16), mats.windowWarm);
    atticGlass.position.set(0, 2.12, gz);
    if (pDir < 0) atticGlass.rotation.y = Math.PI;
    cabin.add(atticGlass);
    const atticRim = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.032, 8, 18), mats.brassGold);
    atticRim.position.set(0, 2.12, gz);
    cabin.add(atticRim);
  }

  // Arched front door + striped coral awning + glowing brass porch lanterns!
  addArchedDoorAssembly(cabin, -0.44, 0.3, 0.9, 0.56, 0.98, mats.woodDark, mats, true);

  const awning = new THREE.Mesh(createRoundedBoxGeo(1.06, 0.08, 0.54, 0.025, 2, 0.8), mats.awningCoral);
  awning.position.set(-0.44, 1.44, 1.15);
  awning.rotation.x = 0.28;
  cabin.add(awning);

  addPorchLantern(cabin, -0.86, 1.18, 0.93, mats);
  addPorchLantern(cabin, 0.0, 1.18, 0.93, mats);

  // Warm glowing mullioned windows on front, right & back walls (looks lovely from 360°!)
  const frontWin = createMullionedWindow(0.68, 0.54, mats, true, mats.flowerYellow);
  frontWin.position.set(0.56, 1.08, 0.91);
  cabin.add(frontWin);

  const backWin = createMullionedWindow(0.86, 0.56, mats, true, mats.flowerCoral);
  backWin.rotation.y = Math.PI;
  backWin.position.set(0.0, 1.08, -0.91);
  cabin.add(backWin);

  const leftWin = createMullionedWindow(0.64, 0.52, mats, false);
  leftWin.rotation.y = -Math.PI / 2;
  leftWin.position.set(-1.19, 1.08, 0.0);
  cabin.add(leftWin);

  // Stone terminal chimney
  const chimney = new THREE.Mesh(createRoundedBoxGeo(0.36, 0.85, 0.36, 0.04), mats.pathStoneAlt);
  chimney.position.set(0.75, 2.6, -0.45);
  cabin.add(chimney);
  const chimCap = new THREE.Mesh(createRoundedBoxGeo(0.44, 0.1, 0.44, 0.03), mats.roofCoral);
  chimCap.position.set(0.75, 3.04, -0.45);
  cabin.add(chimCap);

  // ATC Control Tower rising behind the terminal with glass cab & spinning aqua radar!
  const towerG = new THREE.Group();
  towerG.position.set(-0.78, 1.7, -0.35);
  cabin.add(towerG);

  const towerShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.44, 1.15, 8), mats.creamWall);
  towerShaft.position.y = 0.55;
  towerG.add(towerShaft);
  const towerBand = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.38, 0.1, 8), mats.woodWarm);
  towerBand.position.y = 1.12;
  towerG.add(towerBand);

  const cabGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.25, 0.36, 12), mats.windowWarm);
  cabGlow.position.y = 1.38;
  towerG.add(cabGlow);
  const cabGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.38, 0.46, 10), mats.bubbleGlass);
  cabGlass.position.y = 1.39;
  towerG.add(cabGlass);

  // Window mullions on ATC cab
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.48, 6), mats.darkSlate);
    strut.position.set(Math.sin(a) * 0.4, 1.39, Math.cos(a) * 0.4);
    strut.rotation.x = Math.cos(a) * -0.14;
    strut.rotation.z = Math.sin(a) * 0.14;
    towerG.add(strut);
  }

  const cabRoof = new THREE.Mesh(new THREE.ConeGeometry(0.58, 0.38, 10), mats.roofTeal);
  cabRoof.position.y = 1.78;
  towerG.add(cabRoof);

  const radarPivot = new THREE.Group();
  radarPivot.position.y = 2.08;
  towerG.add(radarPivot);
  radarPivot.add(new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.2, 8), mats.brassGold).translateY(-0.08));
  const radarBar = new THREE.Mesh(createRoundedBoxGeo(0.72, 0.1, 0.09, 0.025), mats.glowAqua);
  radarPivot.add(radarBar);
  const beaconTip = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), mats.glowPink);
  beaconTip.position.y = 0.14;
  radarPivot.add(beaconTip);

  // --- Right: Launch Pad & Retro-Chubby Moon Rocket ---
  const padGroup = new THREE.Group();
  padGroup.position.set(1.62, 0, 0.36);
  group.add(padGroup);
  padGroup.add(createContactShadow(mats, 1.72, 1.72, 0.54, 0.018));

  const padBase = new THREE.Mesh(new THREE.CylinderGeometry(1.48, 1.62, 0.14, 32), mats.launchPad);
  padBase.position.y = 0.07;
  padGroup.add(padBase);

  const padRim = new THREE.Mesh(new THREE.TorusGeometry(1.48, 0.045, 10, 36), mats.glowAqua);
  padRim.rotation.x = Math.PI / 2;
  padRim.position.y = 0.12;
  padGroup.add(padRim);

  // 4 mini launch pad corner bollards
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const bx = Math.cos(a) * 1.44;
    const bz = Math.sin(a) * 1.44;
    const bol = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.26, 8), mats.darkSlate);
    bol.position.set(bx, 0.18, bz);
    padGroup.add(bol);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), mats.glowStar);
    tip.position.set(bx, 0.32, bz);
    padGroup.add(tip);
  }

  const rocket = new THREE.Group();
  rocket.position.set(0, 0.24, 0);
  padGroup.add(rocket);

  // Sculpted bulbous rocket hull
  const rPts = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.5, 0.1),
    new THREE.Vector2(0.78, 0.65),
    new THREE.Vector2(0.84, 1.38),
    new THREE.Vector2(0.68, 2.2),
    new THREE.Vector2(0.42, 2.72),
    new THREE.Vector2(0.01, 3.08)
  ];
  const rHull = new THREE.Mesh(new THREE.LatheGeometry(rPts, 28), mats.suitCream);
  rHull.position.y = 0.38;
  rocket.add(rHull);

  // Coral nose cone + brass nose tip needle
  const nosePts = [
    new THREE.Vector2(0.45, 0),
    new THREE.Vector2(0.28, 0.35),
    new THREE.Vector2(0.08, 0.66),
    new THREE.Vector2(0.0, 0.72)
  ];
  const noseCap = new THREE.Mesh(new THREE.LatheGeometry(nosePts, 24), mats.roofCoral);
  noseCap.position.y = 2.95;
  rocket.add(noseCap);

  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.035, 0.26, 8), mats.brassGold);
  spire.position.y = 3.74;
  rocket.add(spire);
  const spireOrb = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), mats.glowStar);
  spireOrb.position.y = 3.88;
  rocket.add(spireOrb);

  // Twin accent rings & rivet dots
  const bandTeal = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.058, 10, 28), mats.roofTeal);
  bandTeal.rotation.x = Math.PI / 2;
  bandTeal.position.y = 1.62;
  rocket.add(bandTeal);
  const bandGold = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.032, 8, 28), mats.brassGold);
  bandGold.rotation.x = Math.PI / 2;
  bandGold.position.y = 2.48;
  rocket.add(bandGold);

  // Cozy front & back portholes
  for (const dir of [1, -1]) {
    const portRing = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.052, 10, 24), mats.brassGold);
    portRing.position.set(0, 2.08, dir * 0.72);
    rocket.add(portRing);
    const portGlow = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), mats.windowWarm);
    portGlow.scale.set(1, 1, 0.35);
    portGlow.position.set(0, 2.08, dir * 0.7);
    rocket.add(portGlow);
    const portGlass = new THREE.Mesh(new THREE.SphereGeometry(0.27, 16, 12), mats.bubbleGlass);
    portGlass.scale.set(1, 1, 0.45);
    portGlass.position.set(0, 2.08, dir * 0.74);
    rocket.add(portGlass);
  }

  // Swept Curved Aerodynamic Rocket Fins (3x via ExtrudeGeometry) + rounded footpads!
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0.15);
  finShape.quadraticCurveTo(0.45, 0.1, 0.56, -0.42);
  finShape.lineTo(0.32, -0.48);
  finShape.quadraticCurveTo(0.22, -0.15, 0, -0.05);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.1,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 2
  });
  finGeo.translate(0, 0, -0.05);

  for (let i = 0; i < 3; i++) {
    const fw = new THREE.Group();
    fw.rotation.y = (i * Math.PI * 2) / 3 + 0.38;
    const fin = new THREE.Mesh(finGeo, mats.roofCoral);
    fin.position.set(0.62, 0.65, 0);
    fw.add(fin);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.08, 12), mats.brassGold);
    foot.position.set(1.06, 0.18, 0);
    fw.add(foot);
    rocket.add(fw);
  }

  // Dark nozzle & warm glowing exhaust thruster plume
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, 0.28, 16), mats.darkSlate);
  nozzle.position.y = 0.28;
  rocket.add(nozzle);
  const engine = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.42, 14), mats.glowAqua);
  engine.rotation.x = Math.PI;
  engine.position.y = 0.06;
  rocket.add(engine);

  addCuteWoodenSign(group, -2.6, 1.55, mats, 'WORK', mats.glowAqua);

  function update(t, active) {
    radarPivot.rotation.y = t * 2.0;
    beaconTip.scale.setScalar(0.85 + Math.sin(t * 5.0) * 0.2);
    rocket.position.y = 0.24 + Math.sin(t * 2.3) * 0.055;
    engine.scale.setScalar(0.85 + Math.sin(t * 7.0) * 0.16 + (active ? 0.18 : 0));
    trigger.ringMat.opacity = active ? 0.72 : 0.26 + Math.sin(t * 2.4) * 0.08;
  }

  curveObjectMaterials(group);
  return { group, update };
}

// ============================================================================
// 2. EDUCATION — "Blathers-Style Classical Moon Observatory & Orrery" (CUHK)
// ============================================================================

export function createACObservatoryStation(mats) {
  const group = new THREE.Group();
  const trigger = addGlowingTriggerRing(group, 3.25, 0xffe07a);
  group.add(createContactShadow(mats, 2.75, 2.75, 0.56, 0.018));
  group.add(createLightPool(mats, 2.1, 0xffd482, 0.36, 0.025).translateZ(2.2));

  const warmLight = new THREE.PointLight(0xffd488, 2.4, 10, 1.6);
  warmLight.position.set(0, 2.4, 0.8);
  group.add(warmLight);

  // Two-tier carved limestone plinth + front grand steps
  const plinth1 = new THREE.Mesh(new THREE.CylinderGeometry(2.42, 2.58, 0.22, 36), mats.pathStoneAlt);
  plinth1.position.y = 0.11;
  group.add(plinth1);
  const plinth2 = new THREE.Mesh(new THREE.CylinderGeometry(2.14, 2.24, 0.16, 36), mats.pathStone);
  plinth2.position.y = 0.28;
  group.add(plinth2);

  // Entry stairs with flanking glowing stone lantern pedestals!
  const stepA = new THREE.Mesh(createRoundedBoxGeo(1.65, 0.14, 0.68, 0.03), mats.pathStoneAlt);
  stepA.position.set(0, 0.08, 2.35);
  const stepB = new THREE.Mesh(createRoundedBoxGeo(1.42, 0.26, 0.44, 0.03), mats.pathStone);
  stepB.position.set(0, 0.15, 2.16);
  group.add(stepA, stepB);

  for (const sx of [-0.94, 0.94]) {
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.42, 12), mats.pathStone);
    ped.position.set(sx, 0.26, 2.38);
    group.add(ped);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), mats.glowStar);
    orb.position.set(sx, 0.56, 2.38);
    group.add(orb);
  }

  // Rotunda Cream Plaster Drum + Cornice Ring + 8 Fluted Perimeter Pilasters!
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(1.94, 2.0, 1.48, 36), mats.creamWall);
  drum.position.y = 1.08;
  group.add(drum);

  const baseTrim = new THREE.Mesh(new THREE.TorusGeometry(2.0, 0.06, 10, 36), mats.pathStoneAlt);
  baseTrim.rotation.x = Math.PI / 2;
  baseTrim.position.y = 0.4;
  group.add(baseTrim);

  const friezeBand = new THREE.Mesh(new THREE.CylinderGeometry(2.02, 1.98, 0.18, 36, 1, true), mats.indigoStone);
  friezeBand.position.y = 1.76;
  group.add(friezeBand);

  // Starry zodiac floor inside the crystal observatory dome (eliminates shingle checkerboard cap!)
  const starFloor = new THREE.Mesh(new THREE.CylinderGeometry(1.94, 1.94, 0.05, 36), mats.starMapFloor);
  starFloor.position.y = 1.84;
  group.add(starFloor);

  const corniceRing = new THREE.Mesh(new THREE.TorusGeometry(2.04, 0.065, 10, 36), mats.brassGold);
  corniceRing.rotation.x = Math.PI / 2;
  corniceRing.position.y = 1.85;
  group.add(corniceRing);

  // 8 Fluted pilasters & 4 Arched Illuminated Museum Windows around rotunda
  const pilGeos = [];
  const capGeos = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    pilGeos.push(bakeGeo(new THREE.CylinderGeometry(0.095, 0.11, 1.42, 10), Math.sin(a) * 1.97, 1.08, Math.cos(a) * 1.97));
    capGeos.push(bakeGeo(new THREE.BoxGeometry(0.24, 0.09, 0.24), Math.sin(a) * 1.97, 1.72, Math.cos(a) * 1.97, 1, 1, 1, 0, a, 0));
  }
  group.add(new THREE.Mesh(mergeGeos(pilGeos), mats.creamWall));
  group.add(new THREE.Mesh(mergeGeos(capGeos), mats.pathStoneAlt));

  // Arched glowing windows on left, right, and rear walls!
  for (const ang of [Math.PI * 0.5, Math.PI, -Math.PI * 0.5]) {
    const wg = new THREE.Group();
    wg.rotation.y = ang;
    const archTrim = new THREE.Mesh(createArchGeo(0.76, 1.0, 0.14, 0.025), mats.pathStone);
    archTrim.position.set(0, 0.62, 1.97);
    wg.add(archTrim);
    const archGlow = new THREE.Mesh(createArchGeo(0.62, 0.88, 0.12, 0.015), mats.windowWarm);
    archGlow.position.set(0, 0.66, 2.0);
    wg.add(archGlow);
    const bars = mergeGeos([
      bakeGeo(new THREE.BoxGeometry(0.035, 0.84, 0.04), 0, 1.06, 2.06),
      bakeGeo(new THREE.BoxGeometry(0.6, 0.035, 0.04), 0, 1.02, 2.06)
    ]);
    wg.add(new THREE.Mesh(bars, mats.brassGold));
    group.add(wg);
  }

  // CLEANLY ALIGNED CLASSICAL PORTICO (No clipping! True extruded triangular pediment!)
  const portico = new THREE.Group();
  portico.position.set(0, 0.34, 1.92);
  group.add(portico);

  const porticoDeck = new THREE.Mesh(createRoundedBoxGeo(1.78, 0.12, 0.86, 0.03), mats.pathStone);
  porticoDeck.position.set(0, 0.04, 0.18);
  portico.add(porticoDeck);

  // Portico back vestibule housing arched double doors cleanly flush in front of rotunda
  const vestibule = new THREE.Mesh(createRoundedBoxGeo(1.56, 1.38, 0.56, 0.04), mats.creamWall);
  vestibule.position.set(0, 0.72, -0.08);
  portico.add(vestibule);

  addArchedDoorAssembly(portico, 0, 0.08, 0.19, 0.76, 1.12, mats.woodDark, mats, false);

  for (const sx of [-0.68, 0.68]) {
    const cBase = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.12, 12), mats.pathStoneAlt);
    cBase.position.set(sx, 0.12, 0.45);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.115, 1.24, 14), mats.creamWall);
    col.position.set(sx, 0.76, 0.45);
    const cCap = new THREE.Mesh(createRoundedBoxGeo(0.28, 0.1, 0.28, 0.025), mats.pathStoneAlt);
    cCap.position.set(sx, 1.36, 0.45);
    portico.add(cBase, col, cCap);
  }

  // Clean Architrave + Smooth Indigo Pediment + Cream Stone Raking Cornices!
  const architrave = new THREE.Mesh(createRoundedBoxGeo(1.88, 0.14, 0.96, 0.03), mats.creamWall);
  architrave.position.set(0, 1.44, 0.18);
  portico.add(architrave);

  const pedShape = new THREE.Shape();
  pedShape.moveTo(-0.92, 0);
  pedShape.lineTo(0.92, 0);
  pedShape.lineTo(0, 0.5);
  pedShape.closePath();
  const pedGeo = new THREE.ExtrudeGeometry(pedShape, {
    depth: 0.88,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 2
  });
  pedGeo.translate(0, 0, -0.44);
  applyBoxUVs(pedGeo, 0.75);
  const pediment = new THREE.Mesh(pedGeo, mats.indigoStone);
  pediment.position.set(0, 1.5, 0.18);
  portico.add(pediment);

  // Cream raking cornice slabs capping the triangular gable cleanly
  const rakingCornices = mergeGeos([
    bakeGeo(createRoundedBoxGeo(1.16, 0.09, 1.02, 0.025), -0.5, 1.78, 0.18, 1, 1, 1, 0, 0, 0.5),
    bakeGeo(createRoundedBoxGeo(1.16, 0.09, 1.02, 0.025), 0.5, 1.78, 0.18, 1, 1, 1, 0, 0, -0.5)
  ]);
  portico.add(new THREE.Mesh(rakingCornices, mats.creamWall));

  // Gold crescent & star medallion centered on the clean portico pediment!
  const emblem = createStarFragmentMesh(mats.glowStar, 0.14);
  emblem.position.set(0, 1.72, 0.67);
  portico.add(emblem);

  // Crystal Conservatory Glass Dome + Brass Meridian Ribs + Cupola Finial!
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1.9, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.5),
    mats.observatoryGlass
  );
  dome.position.y = 1.85;
  group.add(dome);

  for (let i = 0; i < 6; i++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(1.92, 0.038, 8, 30, Math.PI), mats.brassGold);
    rib.position.y = 1.85;
    rib.rotation.y = (i * Math.PI) / 6;
    group.add(rib);
  }
  const midBand = new THREE.Mesh(new THREE.TorusGeometry(1.52, 0.028, 8, 32), mats.brassGold);
  midBand.rotation.x = Math.PI / 2;
  midBand.position.y = 2.98;
  group.add(midBand);

  const cupola = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 0.22, 16), mats.brassGold);
  cupola.position.y = 3.74;
  group.add(cupola);
  const spireTop = createStarFragmentMesh(mats.glowStar, 0.16);
  spireTop.position.y = 4.02;
  group.add(spireTop);

  // Glowing Golden Celestial Orrery with Tiny Pastel Mini-Planets Spinning Inside!
  const orrery = new THREE.Group();
  orrery.position.y = 2.52;
  group.add(orrery);
  const sunCore = createStarFragmentMesh(mats.glowStar, 0.32);
  orrery.add(sunCore);

  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.024, 8, 32), mats.glowAqua);
  ring1.rotation.x = Math.PI / 3;
  const planet1 = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), mats.roofCoral);
  planet1.position.x = 0.76;
  ring1.add(planet1);
  orrery.add(ring1);

  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.022, 8, 32), mats.brassGold);
  ring2.rotation.x = -Math.PI / 4;
  const planet2 = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), mats.glowAqua);
  planet2.position.y = 1.12;
  ring2.add(planet2);
  orrery.add(ring2);

  // Stepped Vintage Brass & Indigo Refracting Telescope
  const telePivot = new THREE.Group();
  telePivot.position.set(0.68, 3.05, 0.35);
  group.add(telePivot);
  const teleBody = new THREE.Group();
  teleBody.rotation.set(-0.52, 0.25, -0.22);
  telePivot.add(teleBody);

  const t1 = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 0.65, 16), mats.brassGold);
  t1.position.y = 0.15;
  const t2 = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.17, 0.58, 16), mats.roofIndigo);
  t2.position.y = 0.65;
  const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.21, 0.22, 16), mats.brassGold);
  hood.position.y = 1.02;
  const lens = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 10), mats.glowAqua);
  lens.scale.set(1, 0.25, 1);
  lens.position.y = 1.12;
  const finder = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.42, 10), mats.brassGold);
  finder.position.set(-0.22, 0.55, 0);
  teleBody.add(t1, t2, hood, lens, finder);

  addCuteWoodenSign(group, 2.55, 1.75, mats, 'EDUCATION', mats.glowStar);

  function update(t, active) {
    sunCore.rotation.y = t * 1.15;
    spireTop.rotation.y = -t * 0.8;
    ring1.rotation.z = t * 1.05;
    ring2.rotation.z = -t * 0.72;
    ring2.rotation.y = t * 0.35;
    telePivot.rotation.y = Math.sin(t * 0.42) * 0.32;
    trigger.ringMat.opacity = active ? 0.72 : 0.26 + Math.sin(t * 2.2 + 1.0) * 0.08;
  }

  curveObjectMaterials(group);
  return { group, update };
}

// ============================================================================
// 3. PROJECTS — "Makers' Workshop Cottage & 6-Wheel Solar Rover"
// ============================================================================

export function createACWorkshopStation(mats) {
  const group = new THREE.Group();
  const trigger = addGlowingTriggerRing(group, 3.25, 0xffa688);

  const warmLight = new THREE.PointLight(0xffbe76, 2.3, 10, 1.6);
  warmLight.position.set(-0.4, 2.2, 1.4);
  group.add(warmLight);

  // --- Left/South-West: Makers' Coral-Roof Cottage ---
  const cottage = new THREE.Group();
  cottage.position.set(-1.02, 0, -0.42);
  group.add(cottage);
  cottage.add(createContactShadow(mats, 2.1, 1.85, 0.54, 0.018));
  cottage.add(createLightPool(mats, 1.85, 0xffc670, 0.32, 0.025).translateZ(1.3));

  const stoneBase = new THREE.Mesh(createRoundedBoxGeo(2.84, 0.16, 2.38, 0.05), mats.pathStoneAlt);
  stoneBase.position.y = 0.08;
  cottage.add(stoneBase);

  const deck = new THREE.Mesh(createRoundedBoxGeo(2.68, 0.14, 2.24, 0.045), mats.woodWarm);
  deck.position.y = 0.18;
  cottage.add(deck);

  // Two-tone timber wainscot + cream upper stucco walls + beams
  const lowerWall = new THREE.Mesh(createRoundedBoxGeo(2.38, 0.62, 1.94, 0.05), mats.woodWarm);
  lowerWall.position.y = 0.54;
  cottage.add(lowerWall);

  const upperWall = new THREE.Mesh(createRoundedBoxGeo(2.34, 0.94, 1.9, 0.05), mats.creamWall);
  upperWall.position.y = 1.24;
  cottage.add(upperWall);

  for (const sx of [-1.14, 1.14]) {
    for (const sz of [-0.92, 0.92]) {
      const post = new THREE.Mesh(createRoundedBoxGeo(0.14, 1.48, 0.14, 0.03), mats.woodDark);
      post.position.set(sx, 0.96, sz);
      cottage.add(post);
    }
  }

  // Warm Terracotta-Coral Shingle Gabled Roof + Gable Triangles + Ridge Cap!
  const roof = new THREE.Mesh(createGabledRoofGeo(2.48, 1.16, 2.26, 0.28, 0.13), mats.roofCoral);
  roof.position.y = 1.66;
  cottage.add(roof);

  const gableShape = new THREE.Shape();
  gableShape.moveTo(-1.12, 0);
  gableShape.lineTo(1.12, 0);
  gableShape.lineTo(0, 1.04);
  gableShape.closePath();
  const gGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 1.82, bevelEnabled: false });
  gGeo.translate(0, 0, -0.91);
  applyBoxUVs(gGeo, 0.65);
  const gables = new THREE.Mesh(gGeo, mats.creamWall);
  gables.position.y = 1.68;
  cottage.add(gables);

  const ridge = new THREE.Mesh(createRoundedBoxGeo(0.16, 0.14, 2.36, 0.04), mats.creamWall);
  ridge.position.y = 2.78;
  cottage.add(ridge);

  // Cute glowing round dormer/gable windows on BOTH back (-Z) and front (+Z) so camera sees warm light from North!
  for (const gz of [0.92, -0.92]) {
    const dir = gz > 0 ? 1 : -1;
    const gWin = new THREE.Mesh(new THREE.CircleGeometry(0.2, 16), mats.windowWarm);
    gWin.position.set(0, 2.1, gz);
    if (dir < 0) gWin.rotation.y = Math.PI;
    cottage.add(gWin);
    const gTrim = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.032, 8, 18), mats.woodDark);
    gTrim.position.set(0, 2.1, gz);
    cottage.add(gTrim);
  }

  // Front Door + Front Window + LARGE NORTH-FACING Back Window + Flower Boxes!
  addArchedDoorAssembly(cottage, -0.48, 0.24, 0.94, 0.56, 0.96, mats.woodDark, mats, true);

  const fWin = createMullionedWindow(0.68, 0.54, mats, true, mats.flowerPink);
  fWin.position.set(0.54, 1.12, 0.96);
  cottage.add(fWin);

  const bWin = createMullionedWindow(0.92, 0.58, mats, true, mats.flowerYellow);
  bWin.rotation.y = Math.PI;
  bWin.position.set(0.0, 1.12, -0.96);
  cottage.add(bWin);

  // Side striped teal awning over a mini outdoor Maker's Workbench!
  const benchG = new THREE.Group();
  benchG.position.set(-1.38, 0.25, -0.05);
  cottage.add(benchG);
  const sideAwning = new THREE.Mesh(createRoundedBoxGeo(0.58, 0.07, 1.25, 0.025, 2, 0.8), mats.awningTeal);
  sideAwning.position.set(0.05, 1.18, 0);
  sideAwning.rotation.z = 0.28;
  benchG.add(sideAwning);

  const wbTop = new THREE.Mesh(createRoundedBoxGeo(0.52, 0.08, 1.1, 0.025), mats.woodWarm);
  wbTop.position.y = 0.54;
  benchG.add(wbTop);
  for (const lz of [-0.44, 0.44]) {
    const leg = new THREE.Mesh(createRoundedBoxGeo(0.42, 0.52, 0.08, 0.02), mats.woodDark);
    leg.position.set(0, 0.26, lz);
    benchG.add(leg);
  }
  const tBox = new THREE.Mesh(createRoundedBoxGeo(0.24, 0.16, 0.34, 0.03), mats.roofCoral);
  tBox.position.set(0, 0.65, -0.25);
  const blueprint = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.36, 10), mats.suitCream);
  blueprint.rotation.x = Math.PI / 2;
  blueprint.rotation.z = 0.4;
  blueprint.position.set(0.04, 0.61, 0.26);
  benchG.add(tBox, blueprint);

  // Stone Chimney + Smooth Floating Translucent Cloud-Wisps (zero stiff sphere stack!)
  const chimney = new THREE.Mesh(createRoundedBoxGeo(0.4, 0.92, 0.4, 0.05), mats.pathStoneAlt);
  chimney.position.set(0.72, 2.54, -0.36);
  cottage.add(chimney);
  const chimRim = new THREE.Mesh(createRoundedBoxGeo(0.48, 0.1, 0.48, 0.03), mats.pathStone);
  chimRim.position.set(0.72, 3.02, -0.36);
  cottage.add(chimRim);

  const smokePuffs = [];
  for (let i = 0; i < 5; i++) {
    const puffMat = applyACWorldCurve(
      new THREE.MeshBasicMaterial({
        color: 0xf6f0ff,
        transparent: true,
        opacity: 0.4,
        depthWrite: false
      })
    );
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), puffMat);
    cottage.add(puff);
    smokePuffs.push({ mesh: puff, mat: puffMat, offset: i * 0.2 });
  }

  // --- North-East of Yard: Adorable 6-Wheel Solar Lunar Rover (visible above dialogue panel!) ---
  const rover = new THREE.Group();
  rover.position.set(1.55, 0, -0.78);
  rover.rotation.y = 0.55;
  group.add(rover);
  rover.add(createContactShadow(mats, 1.05, 1.15, 0.52, 0.018));

  const chassis = new THREE.Mesh(createRoundedBoxGeo(1.12, 0.38, 1.52, 0.08), mats.roofMustard);
  chassis.position.y = 0.56;
  rover.add(chassis);
  const creamTrim = new THREE.Mesh(createRoundedBoxGeo(1.16, 0.12, 1.56, 0.04), mats.suitCream);
  creamTrim.position.y = 0.48;
  rover.add(creamTrim);

  // Glass rover canopy dome + gold collar
  const rDomeRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.038, 8, 24), mats.brassGold);
  rDomeRing.rotation.x = Math.PI / 2;
  rDomeRing.position.set(0, 0.76, 0.15);
  rover.add(rDomeRing);
  const rDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.46, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.52),
    mats.bubbleGlass
  );
  rDome.scale.set(1.0, 0.85, 1.15);
  rDome.position.set(0, 0.76, 0.15);
  rover.add(rDome);

  // Gridded Solar Panels angled along flanks
  for (const s of [-1, 1]) {
    const panel = new THREE.Mesh(createRoundedBoxGeo(0.48, 0.04, 0.92, 0.015), mats.solarPanel);
    panel.position.set(s * 0.66, 0.86, -0.15);
    panel.rotation.z = s * -0.45;
    rover.add(panel);
  }

  // 6 Chunky Wheels + Suspension Struts + Gold Hubcaps
  const wheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.22, 18);
  wheelGeo.rotateZ(Math.PI / 2);
  for (const s of [-1, 1]) {
    for (const wz of [-0.52, 0, 0.52]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 6), mats.metalSoft);
      strut.position.set(s * 0.58, 0.36, wz);
      strut.rotation.z = s * -0.4;
      rover.add(strut);

      const w = new THREE.Mesh(wheelGeo, mats.darkSlate);
      w.position.set(s * 0.72, 0.24, wz);
      rover.add(w);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.25, 12).rotateZ(Math.PI / 2), mats.brassGold);
      hub.position.set(s * 0.72, 0.24, wz);
      rover.add(hub);
    }
  }

  // Friendly glowing headlights + Twin-Eye Camera Mast!
  for (const s of [-0.34, 0.34]) {
    const hl = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), mats.windowWarm);
    hl.position.set(s, 0.58, 0.78);
    rover.add(hl);
  }

  const mast = new THREE.Group();
  mast.position.set(0, 0.74, -0.44);
  rover.add(mast);
  mast.add(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.7, 8), mats.metalSoft).translateY(0.35));
  const headPivot = new THREE.Group();
  headPivot.position.y = 0.72;
  mast.add(headPivot);
  const headCam = new THREE.Mesh(createRoundedBoxGeo(0.46, 0.2, 0.24, 0.045), mats.creamWall);
  headPivot.add(headCam);
  for (const ex of [-0.11, 0.11]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), mats.glowAqua);
    eye.position.set(ex, 0, 0.12);
    headPivot.add(eye);
  }

  // Rear star-sample crate with glowing pink star fragment
  const sampleStar = createStarFragmentMesh(mats.glowPink, 0.14);
  sampleStar.position.set(0, 0.88, -0.64);
  rover.add(sampleStar);

  // Holographic Display Pedestal + Floating Aqua Star
  const holoPed = new THREE.Group();
  holoPed.position.set(1.5, 0, 1.05);
  group.add(holoPed);
  holoPed.add(createContactShadow(mats, 0.42, 0.42, 0.42, 0.018));
  const pCol = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.74, 14), mats.pathStoneAlt);
  pCol.position.y = 0.37;
  holoPed.add(pCol);
  const pPad = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.06, 16), mats.glowAqua);
  pPad.position.y = 0.76;
  holoPed.add(pPad);
  const holoStar = createStarFragmentMesh(mats.glowAqua, 0.25);
  holoStar.position.y = 1.38;
  holoPed.add(holoStar);

  addCuteWoodenSign(group, -2.55, 1.55, mats, 'PROJECTS', mats.glowPink);

  function update(t, active) {
    headPivot.rotation.y = Math.sin(t * 1.1) * 0.55;
    holoStar.rotation.y = t * 1.6;
    holoStar.position.y = 1.38 + Math.sin(t * 2.5) * 0.1;
    sampleStar.rotation.y = -t * 1.8;

    for (const sp of smokePuffs) {
      const p = (t * 0.35 + sp.offset) % 1;
      sp.mesh.position.set(0.72 + Math.sin(p * 4.5 + t) * 0.14, 3.12 + p * 1.35, -0.36 - p * 0.18);
      sp.mesh.scale.setScalar(0.55 + p * 1.3);
      sp.mat.opacity = Math.sin(p * Math.PI) * 0.46;
    }

    trigger.ringMat.opacity = active ? 0.72 : 0.26 + Math.sin(t * 2.1 + 2.0) * 0.08;
  }

  curveObjectMaterials(group);
  return { group, update };
}

// ============================================================================
// 4. CONTACT — "Storybook Octagonal Moon Post Office & Celestial Dish"
// ============================================================================

export function createACMoonPostStation(mats) {
  const group = new THREE.Group();
  const trigger = addGlowingTriggerRing(group, 3.25, 0xffa8d2);

  const warmLight = new THREE.PointLight(0xffcc94, 2.3, 10, 1.6);
  warmLight.position.set(-0.3, 2.2, 1.2);
  group.add(warmLight);

  // --- Center-Left: Octagonal Bell-Roofed Storybook Moon Post Office ---
  const cabin = new THREE.Group();
  cabin.position.set(-0.62, 0, -0.25);
  group.add(cabin);
  cabin.add(createContactShadow(mats, 1.95, 1.95, 0.54, 0.018));
  cabin.add(createLightPool(mats, 1.85, 0xffcc88, 0.32, 0.025).translateZ(1.65));

  const terrace = new THREE.Mesh(new THREE.CylinderGeometry(1.78, 1.92, 0.22, 8), mats.pathStone);
  terrace.rotation.y = Math.PI / 8;
  terrace.position.y = 0.11;
  cabin.add(terrace);

  const wallDrum = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.48, 1.44, 8), mats.creamWall);
  wallDrum.rotation.y = Math.PI / 8;
  wallDrum.position.y = 0.94;
  cabin.add(wallDrum);

  // 8 Timber corner framing posts & stone waist band on octagon vertices!
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.078, 1.48, 8), mats.woodDark);
    beam.position.set(Math.sin(a) * 1.43, 0.94, Math.cos(a) * 1.43);
    cabin.add(beam);
  }
  const eavesTrim = new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.48, 0.12, 8), mats.woodWarm);
  eavesTrim.rotation.y = Math.PI / 8;
  eavesTrim.position.y = 1.66;
  cabin.add(eavesTrim);

  // Graceful Flared Octagonal Bell Roof (LatheGeometry with 8 facets!)
  const bellPts = [
    new THREE.Vector2(1.94, 0),
    new THREE.Vector2(1.55, 0.24),
    new THREE.Vector2(1.12, 0.58),
    new THREE.Vector2(0.64, 1.02),
    new THREE.Vector2(0.18, 1.46),
    new THREE.Vector2(0.01, 1.58)
  ];
  const bellRoof = new THREE.Mesh(new THREE.LatheGeometry(bellPts, 8), mats.roofIndigo);
  bellRoof.rotation.y = Math.PI / 8;
  bellRoof.position.y = 1.68;
  cabin.add(bellRoof);

  // Golden star finial & weathervane on roof peak!
  const finialStem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.36, 8), mats.brassGold);
  finialStem.position.y = 3.38;
  cabin.add(finialStem);
  const weatherStar = createStarFragmentMesh(mats.glowStar, 0.17);
  weatherStar.position.y = 3.62;
  cabin.add(weatherStar);

  // Arched Door + Striped Coral Awning + Carved 3D Envelope Plaque above door!
  addArchedDoorAssembly(cabin, 0, 0.22, 1.33, 0.56, 0.94, mats.woodWarm, mats, true);

  const doorAwning = new THREE.Mesh(createRoundedBoxGeo(0.92, 0.08, 0.48, 0.025, 2, 0.8), mats.awningCoral);
  doorAwning.position.set(0, 1.32, 1.56);
  doorAwning.rotation.x = 0.3;
  cabin.add(doorAwning);

  // Cute 3D Envelope Plaque over door
  const envPlaque = new THREE.Mesh(createRoundedBoxGeo(0.46, 0.3, 0.06, 0.02), mats.suitCream);
  envPlaque.position.set(0, 1.52, 1.44);
  cabin.add(envPlaque);
  const envHeart = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), mats.glowPink);
  envHeart.position.set(0, 1.52, 1.48);
  cabin.add(envHeart);

  // Glowing round windows on left, right & north facets with flower boxes!
  for (const ang of [Math.PI * 0.25, -Math.PI * 0.25, Math.PI * 0.75, -Math.PI * 0.75, Math.PI]) {
    const wg = new THREE.Group();
    wg.rotation.y = ang;
    const pWin = createMullionedWindow(0.5, 0.46, mats, true, mats.flowerPink);
    pWin.position.set(0, 0.96, 1.36);
    wg.add(pWin);
    cabin.add(wg);
  }

  // Adorable Vaulted AC Mailbox outside the front-left steps!
  const mailbox = new THREE.Group();
  mailbox.position.set(-1.78, 0, 1.25);
  mailbox.rotation.y = 0.25;
  group.add(mailbox);
  mailbox.add(createContactShadow(mats, 0.35, 0.35, 0.4, 0.018));

  const mbPost = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.08, 0.88, 10), mats.woodDark);
  mbPost.position.y = 0.44;
  mailbox.add(mbPost);
  const mbArm = new THREE.Mesh(createRoundedBoxGeo(0.42, 0.06, 0.34, 0.02), mats.woodWarm);
  mbArm.position.y = 0.88;
  mailbox.add(mbArm);

  const mbVault = new THREE.Mesh(createArchGeo(0.36, 0.36, 0.56, 0.03), mats.roofCoral);
  mbVault.position.set(0, 0.9, 0);
  mailbox.add(mbVault);

  const mbDoor = new THREE.Mesh(createArchGeo(0.3, 0.28, 0.05, 0.015), mats.creamWall);
  mbDoor.position.set(0, 0.92, 0.28);
  mailbox.add(mbDoor);

  const letterPeek = new THREE.Mesh(createRoundedBoxGeo(0.18, 0.03, 0.14, 0.01), mats.suitCream);
  letterPeek.position.set(0, 1.0, 0.32);
  mailbox.add(letterPeek);

  const mbFlag = new THREE.Mesh(createRoundedBoxGeo(0.04, 0.34, 0.14, 0.012), mats.glowStar);
  mbFlag.position.set(0.21, 1.15, 0.04);
  mailbox.add(mbFlag);

  // --- North-East side: Sculpted Parabolic Wishing Dish (super visible & iconic!) ---
  const dishPed = new THREE.Group();
  dishPed.position.set(1.62, 0, -0.58);
  group.add(dishPed);
  dishPed.add(createContactShadow(mats, 0.85, 0.85, 0.46, 0.018));

  const dBase = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.62, 0.28, 16), mats.pathStoneAlt);
  dBase.position.y = 0.14;
  dishPed.add(dBase);

  // Wooden & brass tripod mount
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 0.85, 8), mats.woodDark);
    leg.position.set(Math.sin(a) * 0.24, 0.62, Math.cos(a) * 0.24);
    leg.rotation.x = Math.cos(a) * -0.28;
    leg.rotation.z = Math.sin(a) * 0.28;
    dishPed.add(leg);
  }
  const gimbal = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.24, 12), mats.brassGold);
  gimbal.position.y = 1.04;
  dishPed.add(gimbal);

  const dishPivot = new THREE.Group();
  dishPivot.position.set(0, 1.16, 0);
  dishPed.add(dishPivot);

  const dishTilt = new THREE.Group();
  dishTilt.rotation.x = -0.56;
  dishPivot.add(dishTilt);

  const dPts = [];
  for (let i = 0; i <= 14; i++) {
    const r = (i / 14) * 1.15;
    dPts.push(new THREE.Vector2(r, r * r * 0.34));
  }
  const dishMat = applyACWorldCurve(
    new THREE.MeshPhysicalMaterial({
      color: 0xfcf4e8,
      roughness: 0.28,
      metalness: 0.15,
      clearcoat: 0.4,
      side: THREE.DoubleSide
    })
  );
  const dish = new THREE.Mesh(new THREE.LatheGeometry(dPts, 32), dishMat);
  dishTilt.add(dish);

  // Backing ribs & gold rim
  const dishRim = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.048, 10, 36), mats.brassGold);
  dishRim.rotation.x = Math.PI / 2;
  dishRim.position.y = 1.15 * 1.15 * 0.34;
  dishTilt.add(dishRim);

  // 3 Tripod feed-horn struts converging on the pink star emitter!
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    const fStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 1.18, 8), mats.brassGold);
    fStrut.position.set(Math.sin(a) * 0.44, 0.72, Math.cos(a) * 0.44);
    fStrut.rotation.x = Math.cos(a) * 0.42;
    fStrut.rotation.z = Math.sin(a) * -0.42;
    dishTilt.add(fStrut);
  }
  const emitter = createStarFragmentMesh(mats.glowPink, 0.21);
  emitter.position.y = 1.24;
  dishTilt.add(emitter);

  // Delicate expanding rose-gold signal wave rings
  const waves = [];
  for (let i = 0; i < 3; i++) {
    const wMat = applyACWorldCurve(
      new THREE.MeshBasicMaterial({
        color: 0xffb8db,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    const wRing = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.27, 32), wMat);
    wRing.rotation.x = -Math.PI / 2;
    wRing.position.y = 1.3;
    dishTilt.add(wRing);
    waves.push({ mesh: wRing, mat: wMat, offset: i / 3 });
  }

  addCuteWoodenSign(group, 2.25, 1.75, mats, 'CONTACT', mats.glowPink);

  function update(t, active) {
    weatherStar.rotation.y = t * 1.2;
    mbFlag.rotation.z = Math.sin(t * 2.4) * 0.15;
    dishPivot.rotation.y = Math.sin(t * 0.45) * 0.62 + t * 0.14;
    emitter.rotation.y = t * 2.2;
    for (const w of waves) {
      const p = (t * 0.5 + w.offset) % 1;
      w.mesh.position.y = 1.28 + p * 1.4;
      const sc = 0.7 + p * 3.2;
      w.mesh.scale.set(sc, sc, 1);
      w.mat.opacity = (1 - p) * (active ? 0.65 : 0.36);
    }
    trigger.ringMat.opacity = active ? 0.72 : 0.26 + Math.sin(t * 2.0 + 3.0) * 0.08;
  }

  curveObjectMaterials(group);
  return { group, update };
}

// ============================================================================
// VILLAGE LANDMARKS & COZY PROPS (FLAG, TREES, BENCH, CRESCENT CHAIR, FENCES)
// ============================================================================

export function createACHKFlag(mats) {
  const group = new THREE.Group();
  group.add(createContactShadow(mats, 0.92, 0.92, 0.48, 0.018));

  // Two-tier carved cobblestone & marble planter plinth
  const base1 = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.84, 0.14, 20), mats.pathStoneAlt);
  base1.position.y = 0.07;
  const base2 = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.58, 0.18, 20), mats.pathStone);
  base2.position.y = 0.22;
  group.add(base1, base2);

  // Cute 5-petal star flowers in circular planter bed
  const flCols = [mats.flowerCoral, mats.flowerYellow, mats.flowerPink, mats.flowerWhite];
  for (let i = 0; i < 7; i++) {
    const a = (i * Math.PI * 2) / 7;
    const fl = new THREE.Group();
    fl.position.set(Math.cos(a) * 0.62, 0.18, Math.sin(a) * 0.62);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.1, 6), mats.leafMint);
    stem.position.y = 0.04;
    fl.add(stem);
    const bloom = new THREE.Mesh(new THREE.SphereGeometry(0.068, 8, 6), flCols[i % flCols.length]);
    bloom.scale.set(1.2, 0.6, 1.2);
    bloom.position.y = 0.1;
    fl.add(bloom);
    group.add(fl);
  }

  // Pearl flagpole + brass collar + waving Hong Kong Bauhinia flag + star finial
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.058, 3.25, 14), mats.suitCream);
  pole.position.y = 1.85;
  group.add(pole);

  const collar1 = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.07, 12), mats.brassGold);
  collar1.position.y = 0.35;
  const collar2 = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.06, 12), mats.brassGold);
  collar2.position.y = 3.38;
  group.add(collar1, collar2);

  const starTop = createStarFragmentMesh(mats.glowStar, 0.21);
  starTop.position.y = 3.62;
  group.add(starTop);

  const fw = 1.72;
  const fh = 1.14;
  const flagGeo = new THREE.PlaneGeometry(fw, fh, 18, 10);
  flagGeo.translate(fw / 2 + 0.045, 0, 0);
  const flagTex = makeHKFlagTexture();
  const flagMat = applyACWorldCurve(
    new THREE.MeshStandardMaterial({
      map: flagTex,
      emissiveMap: flagTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.2,
      roughness: 0.55,
      side: THREE.DoubleSide
    })
  );
  const flagMesh = new THREE.Mesh(flagGeo, flagMat);
  flagMesh.position.y = 2.82;
  group.add(flagMesh);

  const pos = flagGeo.attributes.position;
  const bx = new Float32Array(pos.count);
  const by = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    bx[i] = pos.getX(i);
    by[i] = pos.getY(i);
  }

  function update(t) {
    starTop.rotation.y = t * 1.4;
    for (let i = 0; i < pos.count; i++) {
      const dist = Math.max(0, bx[i] - 0.045) / fw;
      const wave =
        Math.sin(dist * 5.0 - t * 3.1) * 0.085 * dist +
        Math.cos(dist * 3.2 + by[i] * 2 - t * 2.2) * 0.028 * dist;
      pos.setZ(i, wave);
    }
    pos.needsUpdate = true;
    flagGeo.computeVertexNormals();
  }

  curveObjectMaterials(group);
  return { group, update };
}

// Lush Hand-Crafted AC Moon Trees (Merged Trunk & Canopy Draw Calls!)
export function createACMoonTree(mats, variant = 0, scale = 1.0) {
  const group = new THREE.Group();
  group.add(createContactShadow(mats, 1.05, 1.05, 0.45, 0.018));

  const trPts = [
    new THREE.Vector2(0.36, 0),
    new THREE.Vector2(0.24, 0.25),
    new THREE.Vector2(0.2, 0.72),
    new THREE.Vector2(0.16, 1.25),
    new THREE.Vector2(0.12, 1.65)
  ];
  const trunkGeos = [new THREE.LatheGeometry(trPts, 14)];
  for (const [bx, rz] of [[-0.14, 0.52], [0.16, -0.46]]) {
    trunkGeos.push(bakeGeo(new THREE.CylinderGeometry(0.06, 0.09, 0.55, 8), bx, 1.56, 0, 1, 1, 1, 0, 0, rz));
  }
  group.add(new THREE.Mesh(mergeGeos(trunkGeos), mats.bark));

  const canopy = new THREE.Group();
  canopy.position.y = 1.6;
  group.add(canopy);

  const v = variant % 4;
  if (v === 3) {
    const leafGeos = [];
    const goldBulbs = [];
    const pinkBulbs = [];
    for (let tier = 0; tier < 4; tier++) {
      const tR = 1.08 - tier * 0.2;
      const tY = tier * 0.48 + 0.22;
      leafGeos.push(bakeGeo(new THREE.ConeGeometry(tR, 0.72, 12), 0, tY, 0));

      const puffCount = 6 - Math.floor(tier / 2);
      for (let i = 0; i < puffCount; i++) {
        const a = (i * Math.PI * 2) / puffCount + tier * 0.4;
        leafGeos.push(
          bakeGeo(
            new THREE.SphereGeometry(tR * 0.32, 10, 8),
            Math.cos(a) * tR * 0.68,
            tY - 0.16,
            Math.sin(a) * tR * 0.68,
            1.15,
            0.72,
            1.15
          )
        );
        if (i % 2 === 0 && tier < 3) {
          const bGeo = bakeGeo(
            new THREE.SphereGeometry(0.055, 8, 6),
            Math.cos(a) * tR * 0.92,
            tY - 0.14,
            Math.sin(a) * tR * 0.92
          );
          if ((i + tier) % 2 === 0) goldBulbs.push(bGeo);
          else pinkBulbs.push(bGeo);
        }
      }
    }
    canopy.add(new THREE.Mesh(mergeGeos(leafGeos), mats.leafTeal));
    if (goldBulbs.length) canopy.add(new THREE.Mesh(mergeGeos(goldBulbs), mats.glowStar));
    if (pinkBulbs.length) canopy.add(new THREE.Mesh(mergeGeos(pinkBulbs), mats.glowPink));
    const peakStar = createStarFragmentMesh(mats.glowStar, 0.13);
    peakStar.position.y = 2.08;
    canopy.add(peakStar);
  } else {
    const leafMat = v === 0 ? mats.leafMint : v === 1 ? mats.leafBlossom : mats.leafLavender;
    const puffs = [
      [0, 0.85, 0, 0.72, 0.68, 0.72],
      [-0.56, 0.46, 0.28, 0.58, 0.52, 0.56],
      [0.56, 0.46, 0.26, 0.56, 0.52, 0.56],
      [0, 0.48, -0.54, 0.58, 0.52, 0.56],
      [-0.38, 0.92, -0.32, 0.5, 0.46, 0.5],
      [0.42, 0.92, -0.26, 0.48, 0.46, 0.48],
      [0, 0.94, 0.45, 0.52, 0.48, 0.52],
      [-0.55, 0.24, -0.26, 0.44, 0.38, 0.44],
      [0.52, 0.24, -0.24, 0.44, 0.38, 0.44],
      [0.02, 1.24, 0.02, 0.5, 0.42, 0.5]
    ];
    const leafGeos = puffs.map(([px, py, pz, sx, sy, sz]) =>
      bakeGeo(new THREE.SphereGeometry(1, 14, 12), px, py, pz, sx, sy, sz)
    );
    canopy.add(new THREE.Mesh(mergeGeos(leafGeos), leafMat));

    const accentMat = v === 0 ? mats.glowStar : v === 1 ? mats.flowerWhite : mats.glowPink;
    for (const [fx, fy, fz] of [[-0.54, 0.16, 0.46], [0.58, 0.22, 0.38], [0.05, 0.25, -0.62]]) {
      const fruit =
        v === 0 ? createStarFragmentMesh(accentMat, 0.115) : new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), accentMat);
      fruit.position.set(fx, fy, fz);
      canopy.add(fruit);
    }
  }

  group.scale.setScalar(scale);
  curveObjectMaterials(group);
  return { group, canopy };
}

export function createACStreetLamp(mats) {
  const g = new THREE.Group();
  g.add(createContactShadow(mats, 0.34, 0.34, 0.42, 0.018));
  g.add(createLightPool(mats, 1.45, 0xffd076, 0.3, 0.024).translateZ(0.28));

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.22, 0),
    new THREE.Vector3(0, 1.75, 0),
    new THREE.Vector3(0, 2.25, 0.16),
    new THREE.Vector3(0, 2.32, 0.38),
    new THREE.Vector3(0, 2.16, 0.44)
  ]);
  const slateGeos = [
    bakeGeo(new THREE.CylinderGeometry(0.12, 0.18, 0.24, 12), 0, 0.12, 0),
    new THREE.TubeGeometry(curve, 22, 0.042, 8, false),
    bakeGeo(new THREE.ConeGeometry(0.2, 0.15, 6), 0, 2.12, 0.44)
  ];
  g.add(new THREE.Mesh(mergeGeos(slateGeos), mats.darkSlate));

  const goldGeos = [
    bakeGeo(new THREE.TorusGeometry(0.11, 0.025, 8, 14), 0, 0.24, 0, 1, 1, 1, Math.PI / 2, 0, 0),
    bakeGeo(new THREE.SphereGeometry(0.035, 8, 6), 0, 2.21, 0.44)
  ];
  g.add(new THREE.Mesh(mergeGeos(goldGeos), mats.brassGold));

  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), mats.glowStar);
  bulb.position.set(0, 1.98, 0.44);
  const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.11, 0.22, 6), mats.frostedGlass);
  cage.position.set(0, 1.97, 0.44);
  g.add(bulb, cage);

  curveObjectMaterials(g);
  return g;
}

export function createACBench(mats) {
  const g = new THREE.Group();
  g.add(createContactShadow(mats, 0.92, 0.48, 0.46, 0.018));

  const slatGeos = [];
  for (const [sz, sy, rx] of [[0.14, 0.42, 0], [-0.04, 0.42, 0], [-0.22, 0.64, -0.22], [-0.27, 0.84, -0.22]]) {
    slatGeos.push(bakeGeo(createRoundedBoxGeo(1.42, 0.075, 0.15, 0.022), 0, sy, sz, 1, 1, 1, rx, 0, 0));
  }
  g.add(new THREE.Mesh(mergeGeos(slatGeos), mats.woodWarm));

  const legGeos = [];
  for (const sx of [-0.66, 0.66]) {
    legGeos.push(bakeGeo(new THREE.CylinderGeometry(0.038, 0.045, 0.58, 8), sx, 0.29, 0.16));
    legGeos.push(bakeGeo(new THREE.CylinderGeometry(0.038, 0.045, 0.92, 8), sx, 0.46, -0.22, 1, 1, 1, -0.14, 0, 0));
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx, 0.56, 0.18),
      new THREE.Vector3(sx, 0.62, 0.0),
      new THREE.Vector3(sx, 0.64, -0.2)
    ]);
    legGeos.push(new THREE.TubeGeometry(armCurve, 10, 0.034, 8, false));
  }
  g.add(new THREE.Mesh(mergeGeos(legGeos), mats.darkSlate));

  curveObjectMaterials(g);
  return g;
}

// Iconic Celeste-Style Plush Beveled Glowing Crescent-Moon Chair!
export function createACCrescentChair(mats) {
  const g = new THREE.Group();
  g.add(createContactShadow(mats, 0.85, 0.68, 0.46, 0.018));
  g.add(createLightPool(mats, 1.45, 0xffe49a, 0.36, 0.024));

  const shape = new THREE.Shape();
  const R = 0.74;
  const r = 0.54;
  const offset = 0.3;
  const steps = 28;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = THREE.MathUtils.lerp(Math.PI * 0.42, Math.PI * 1.58, t);
    const px = Math.cos(a) * R;
    const py = Math.sin(a) * R;
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  }
  for (let i = steps; i >= 0; i--) {
    const t = i / steps;
    const a = THREE.MathUtils.lerp(Math.PI * 0.36, Math.PI * 1.64, t);
    const px = offset + Math.cos(a) * r;
    const py = Math.sin(a) * r;
    shape.lineTo(px, py);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.44,
    bevelEnabled: true,
    bevelThickness: 0.11,
    bevelSize: 0.09,
    bevelSegments: 4
  });
  geo.center();
  const moonMesh = new THREE.Mesh(geo, mats.crescentMat);
  moonMesh.position.y = 0.78;
  moonMesh.rotation.z = -0.35;
  g.add(moonMesh);

  const pillow = new THREE.Mesh(createRoundedBoxGeo(0.34, 0.25, 0.36, 0.085), mats.scarfSky);
  pillow.position.set(-0.08, 0.48, 0.03);
  pillow.rotation.set(0.15, 0.2, -0.2);
  g.add(pillow);

  const charm = createStarFragmentMesh(mats.glowPink, 0.095);
  charm.position.set(0.4, 1.1, 0.0);
  g.add(charm);

  curveObjectMaterials(g);
  return g;
}

export function createACBush(mats, variant = 0) {
  const g = new THREE.Group();
  g.add(createContactShadow(mats, 0.62, 0.62, 0.44, 0.018));

  const leafMat = variant % 3 === 0 ? mats.leafMint : variant % 3 === 1 ? mats.leafTeal : mats.leafLavender;
  const lobes = [
    [0, 0.32, 0, 0.48, 0.4, 0.48],
    [-0.3, 0.24, 0.2, 0.32, 0.28, 0.32],
    [0.32, 0.24, 0.18, 0.32, 0.28, 0.32],
    [0, 0.25, -0.3, 0.34, 0.28, 0.32],
    [-0.18, 0.44, -0.1, 0.3, 0.26, 0.3],
    [0.2, 0.42, 0.08, 0.28, 0.25, 0.28]
  ];
  const lobeGeos = lobes.map(([lx, ly, lz, sx, sy, sz]) =>
    bakeGeo(new THREE.SphereGeometry(1, 12, 10), lx, ly, lz, sx, sy, sz)
  );
  g.add(new THREE.Mesh(mergeGeos(lobeGeos), leafMat));

  const flMat = variant % 2 === 0 ? mats.flowerPink : mats.flowerYellow;
  const fCoords = [
    [0.26, 0.56, 0.24],
    [-0.3, 0.48, 0.26],
    [0.02, 0.66, -0.05],
    [0.36, 0.38, -0.18],
    [-0.22, 0.42, -0.32]
  ];
  const petGeos = [];
  const coreGeos = [];
  for (const [fx, fy, fz] of fCoords) {
    for (let k = 0; k < 5; k++) {
      const a = (k * Math.PI * 2) / 5;
      petGeos.push(bakeGeo(new THREE.SphereGeometry(0.036, 6, 5), fx + Math.cos(a) * 0.036, fy, fz + Math.sin(a) * 0.036));
    }
    coreGeos.push(bakeGeo(new THREE.SphereGeometry(0.024, 6, 5), fx, fy, fz));
  }
  g.add(new THREE.Mesh(mergeGeos(petGeos), flMat));
  g.add(new THREE.Mesh(mergeGeos(coreGeos), mats.flowerWhite));

  curveObjectMaterials(g);
  return g;
}

export function createACCrystalCluster(mats, variant = 0, scale = 1.0) {
  const g = new THREE.Group();
  const shellMat =
    variant % 3 === 0 ? mats.crystalShellAqua : variant % 3 === 1 ? mats.crystalShellPink : mats.crystalShellGold;
  const coreMat = variant % 3 === 0 ? mats.glowAqua : variant % 3 === 1 ? mats.glowPink : mats.glowStar;
  const poolHex = variant % 3 === 0 ? 0x76ecff : variant % 3 === 1 ? 0xffa8d2 : 0xffe488;
  g.add(createContactShadow(mats, 0.42, 0.42, 0.38, 0.018));
  g.add(createLightPool(mats, 0.88, poolHex, 0.3, 0.024));

  const bed = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), mats.rockMoon);
  bed.scale.set(1.2, 0.42, 1.1);
  bed.position.y = 0.06;
  g.add(bed);

  const shellGeos = [];
  const coreGeos = [];
  for (let i = 0; i < 5; i++) {
    const h = 0.38 + ((i * 19 + variant * 11) % 5) * 0.14;
    const r = 0.1 + (i % 2) * 0.032;
    const a = (i * Math.PI * 2) / 5 + variant * 0.5;
    const cx = Math.cos(a) * 0.12;
    const cy = h * 0.45 + 0.06;
    const cz = Math.sin(a) * 0.12;
    const rx = Math.sin(a) * 0.28;
    const rz = -Math.cos(a) * 0.28;
    shellGeos.push(bakeGeo(new THREE.ConeGeometry(r, h, 6), cx, cy, cz, 1, 1, 1, rx, a, rz));
    coreGeos.push(bakeGeo(new THREE.ConeGeometry(r * 0.55, h * 0.72, 6), cx, cy - 0.02, cz, 1, 1, 1, rx, a, rz));
  }
  g.add(new THREE.Mesh(mergeGeos(coreGeos), coreMat));
  g.add(new THREE.Mesh(mergeGeos(shellGeos), shellMat));

  g.scale.setScalar(scale);
  curveObjectMaterials(g);
  return g;
}

// Cozy Smooth Rounded Animal Crossing Garden Boulders (NO crumpled tin foil!)
export function createACMoonRock(mats, seed, scale = 1.0) {
  const g = new THREE.Group();
  const rand = mulberry32(seed);
  g.add(createContactShadow(mats, 0.56, 0.48, 0.44, 0.018));

  const geo = new THREE.SphereGeometry(0.42, 16, 12);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const n = 1 + 0.08 * Math.sin(x * 4.5 + seed) * Math.cos(z * 4.2);
    p.setXYZ(i, x * 1.15 * n, Math.max(-0.18, y * 0.72 * n), z * 0.96 * n);
  }
  geo.computeVertexNormals();
  bakeGeo(geo, 0, 0.18, 0);

  const stoneGeos = [geo];
  for (let i = 0; i < 2; i++) {
    const a = rand() * Math.PI * 2;
    const peb = bakeGeo(
      new THREE.SphereGeometry(0.16 + rand() * 0.06, 10, 8),
      Math.cos(a) * 0.36,
      0.08,
      Math.sin(a) * 0.32,
      1.2,
      0.65,
      1.0
    );
    stoneGeos.push(peb);
  }
  g.add(new THREE.Mesh(mergeGeos(stoneGeos), mats.rockMoon));

  const moss = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), mats.leafMint);
  moss.scale.set(1.3, 0.55, 1.1);
  moss.position.set(0.22, 0.24, 0.18);
  g.add(moss);

  g.scale.setScalar(scale);
  curveObjectMaterials(g);
  return g;
}

export function createACFence(mats, segments = 2) {
  const g = new THREE.Group();
  const span = 0.95;
  const startX = -((segments * span) * 0.5);
  g.add(createContactShadow(mats, segments * 0.5 + 0.2, 0.28, 0.36, 0.018));

  const postGeos = [];
  const capGeos = [];
  const railGeos = [];
  for (let i = 0; i <= segments; i++) {
    const x = startX + i * span;
    postGeos.push(bakeGeo(createRoundedBoxGeo(0.12, 0.72, 0.12, 0.025), x, 0.36, 0));
    capGeos.push(bakeGeo(new THREE.SphereGeometry(0.082, 10, 8), x, 0.74, 0));

    if (i < segments) {
      for (const ry of [0.24, 0.54]) {
        railGeos.push(bakeGeo(createRoundedBoxGeo(span, 0.08, 0.055, 0.018), x + span * 0.5, ry, 0));
      }
    }
  }
  g.add(new THREE.Mesh(mergeGeos(postGeos), mats.woodWarm));
  g.add(new THREE.Mesh(mergeGeos(capGeos), mats.creamWall));
  if (railGeos.length) g.add(new THREE.Mesh(mergeGeos(railGeos), mats.woodDark));

  curveObjectMaterials(g);
  return g;
}

export function createACFlowerPatch(mats, variant = 0) {
  const g = new THREE.Group();
  const rand = mulberry32(variant * 137 + 91);
  const flCols = [mats.flowerCoral, mats.flowerYellow, mats.flowerPink, mats.flowerBlue, mats.flowerWhite];
  const primaryMat = flCols[variant % flCols.length];
  const altMat = flCols[(variant + 1) % flCols.length];

  const leafGeos = [];
  const petPrimaryGeos = [];
  const petAltGeos = [];
  const centerGeos = [];

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rand() * 0.5;
    const d = 0.08 + rand() * 0.34;
    const fx = Math.cos(a) * d;
    const fz = Math.sin(a) * d;
    const h = 0.14 + rand() * 0.1;

    leafGeos.push(bakeGeo(new THREE.CylinderGeometry(0.014, 0.018, h, 5), fx, h * 0.5, fz));
    for (const ls of [-1, 1]) {
      leafGeos.push(bakeGeo(new THREE.SphereGeometry(0.045, 6, 5), fx + ls * 0.04, 0.04, fz, 1.4, 0.35, 0.8));
    }

    const bucket = i % 3 === 0 ? petAltGeos : petPrimaryGeos;
    for (let k = 0; k < 5; k++) {
      const pa = (k * Math.PI * 2) / 5;
      bucket.push(
        bakeGeo(
          new THREE.SphereGeometry(0.042, 6, 5),
          fx + Math.cos(pa) * 0.042,
          h + 0.01,
          fz + Math.sin(pa) * 0.042,
          1.1,
          0.5,
          1.1
        )
      );
    }
    centerGeos.push(bakeGeo(new THREE.SphereGeometry(0.028, 6, 5), fx, h + 0.015, fz));
  }

  g.add(new THREE.Mesh(mergeGeos(leafGeos), mats.leafMint));
  if (petPrimaryGeos.length) g.add(new THREE.Mesh(mergeGeos(petPrimaryGeos), primaryMat));
  if (petAltGeos.length) g.add(new THREE.Mesh(mergeGeos(petAltGeos), altMat));
  g.add(new THREE.Mesh(mergeGeos(centerGeos), mats.glowStar));

  curveObjectMaterials(g);
  return g;
}

// ============================================================================
// DREAMY ANIMAL CROSSING METEOR-SHOWER SKY (CRISP SHADER STARS + FRAMED PLANETS!)
// ============================================================================

export function createACSpaceSky() {
  const group = new THREE.Group();

  // 1. Rich velvety twilight-indigo dome (no baked bitmap dots — 0 blurry square textures!)
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(220, 36, 24),
    new THREE.MeshBasicMaterial({ map: makeACNightSkyTexture(), side: THREE.BackSide, depthWrite: false, fog: false })
  );
  group.add(sky);

  // 2. Razor-Crisp Circular & 4-Point Cross Twinkling Stars via ShaderMaterial!
  const rand = mulberry32(9901);
  const starCount = 2600;
  const pos = new Float32Array(starCount * 3);
  const cols = new Float32Array(starCount * 3);
  const sizes = new Float32Array(starCount);
  const phases = new Float32Array(starCount);
  const kinds = new Float32Array(starCount);

  const pal = [
    new THREE.Color(0xfffdf2),
    new THREE.Color(0xffeaa6),
    new THREE.Color(0xbceaff),
    new THREE.Color(0xffd2eb)
  ];

  for (let i = 0; i < starCount; i++) {
    const phi = rand() * Math.PI * 2;
    const elev = -0.38 + rand() * 1.28;
    const r = 128 + rand() * 58;
    const horiz = Math.sqrt(Math.max(0.01, 1 - elev * elev));
    pos[i * 3] = Math.cos(phi) * horiz * r;
    pos[i * 3 + 1] = elev * r;
    pos[i * 3 + 2] = Math.sin(phi) * horiz * r;

    const c = pal[Math.floor(rand() * pal.length)];
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;

    const isSparkle = i < 200;
    kinds[i] = isSparkle ? 1.0 : 0.0;
    sizes[i] = isSparkle ? 4.4 + rand() * 3.0 : 1.7 + rand() * 1.8;
    phases[i] = rand();
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  starGeo.setAttribute('aColor', new THREE.BufferAttribute(cols, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  starGeo.setAttribute('aKind', new THREE.BufferAttribute(kinds, 1));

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
      attribute float aKind;
      uniform float uTime;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vTwinkle;
      varying float vKind;
      void main() {
        vColor = aColor;
        vKind = aKind;
        float tw = 0.72 + 0.28 * sin(uTime * (1.7 + aPhase * 1.4) + aPhase * 12.0);
        vTwinkle = tw;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp(aSize * uPixelRatio * (150.0 / max(24.0, -mvPos.z)) * (0.85 + 0.22 * tw), 1.5, 11.0);
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vTwinkle;
      varying float vKind;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float d = length(p);
        if (d > 1.0) discard;
        float mask = 1.0 - smoothstep(0.58, 1.0, d);
        float core = exp(-d * d * 15.0);
        float halo = exp(-d * d * 4.5) * 0.35;
        float crossShape = 0.0;
        if (vKind > 0.5) {
          float ax = exp(-abs(p.y) * 18.0) * exp(-abs(p.x) * 3.2);
          float ay = exp(-abs(p.x) * 18.0) * exp(-abs(p.y) * 3.2);
          crossShape = (ax + ay) * 0.75;
        }
        float alpha = clamp((core + halo + crossShape) * mask * vTwinkle, 0.0, 1.0);
        gl_FragColor = vec4(vColor * (0.9 + 0.3 * core), alpha);
      }
    `
  });
  const stars = new THREE.Points(starGeo, starMat);
  group.add(stars);

  // 3. Giant Dreamy Ringed Planet positioned comfortably BELOW top-left HUD bar!
  const planetGroup = new THREE.Group();
  planetGroup.position.set(-22, -19.2, -115);
  group.add(planetGroup);

  const gTex = makeGasGiantTexture();
  const giant = new THREE.Mesh(
    new THREE.SphereGeometry(6.2, 32, 24),
    new THREE.MeshStandardMaterial({
      map: gTex,
      emissiveMap: gTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.65,
      roughness: 0.9,
      fog: false
    })
  );
  planetGroup.add(giant);

  const rTex = makeRingTexture();
  const ringGeo = new THREE.RingGeometry(8.2, 13.8, 64);
  const rp = ringGeo.attributes.position;
  const ruv = ringGeo.attributes.uv;
  for (let i = 0; i < rp.count; i++) {
    const rad = Math.hypot(rp.getX(i), rp.getY(i));
    ruv.setXY(i, (rad - 8.2) / (13.8 - 8.2), 0.5);
  }
  const rings = new THREE.Mesh(
    ringGeo,
    new THREE.MeshBasicMaterial({
      map: rTex,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false
    })
  );
  rings.rotation.set(Math.PI * 0.36, 0.24, -0.22);
  planetGroup.add(rings);

  // 4. Storybook Painted Pastel Earth framed cleanly BELOW top-right nav bar!
  const earthGroup = new THREE.Group();
  earthGroup.position.set(22, -19.5, -118);
  group.add(earthGroup);

  const eTex = makeEarthTexture();
  const earth = new THREE.Mesh(
    new THREE.SphereGeometry(4.5, 28, 22),
    new THREE.MeshStandardMaterial({
      map: eTex,
      emissiveMap: eTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.65,
      roughness: 0.88,
      fog: false
    })
  );
  earthGroup.add(earth);
  const earthGlow = new THREE.Mesh(
    new THREE.SphereGeometry(4.85, 24, 18),
    new THREE.MeshBasicMaterial({
      color: 0x86dcff,
      transparent: true,
      opacity: 0.24,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false
    })
  );
  earthGroup.add(earthGlow);

  // 5. Shimmering Mint-Lavender Aurora Ribbon undulating gently right above horizon!
  const auroraGeo = new THREE.PlaneGeometry(148, 12, 36, 4);
  const auroraMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        p.z += sin(uv.x * 7.0 + uTime * 0.65) * 6.5;
        p.y += cos(uv.x * 5.0 - uTime * 0.45) * 2.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float hFade = sin(vUv.x * 3.14159);
        float vFade = pow(sin(vUv.y * 3.14159), 1.9);
        float shimmer = 0.65 + 0.35 * sin(vUv.x * 22.0 + uTime * 1.3);
        vec3 c1 = vec3(0.38, 0.96, 0.86);
        vec3 c2 = vec3(0.68, 0.72, 1.0);
        vec3 col = mix(c1, c2, 0.5 + 0.5 * sin(vUv.x * 4.5 + uTime * 0.4));
        gl_FragColor = vec4(col, hFade * vFade * shimmer * 0.30);
      }
    `
  });
  const aurora = new THREE.Mesh(auroraGeo, auroraMat);
  aurora.position.set(0, -18.0, -132);
  group.add(aurora);

  // 6. Celeste-Style Tapered Shooting Stars streaking gently across the visible sky strip!
  const meteors = [];
  const mGeo = new THREE.ConeGeometry(0.16, 9.0, 6).rotateZ(Math.PI / 2);
  for (let i = 0; i < 2; i++) {
    const mMat = new THREE.MeshBasicMaterial({
      color: 0xfff4c2,
      transparent: true,
      opacity: 0,
      fog: false,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const mesh = new THREE.Mesh(mGeo, mMat);
    group.add(mesh);
    meteors.push({ mesh, mat: mMat, offset: i * 3.4 });
  }

  function update(t) {
    giant.rotation.y = t * 0.03;
    earth.rotation.y = -t * 0.04;
    stars.rotation.y = t * 0.0018;
    starMat.uniforms.uTime.value = t;
    auroraMat.uniforms.uTime.value = t;

    for (const m of meteors) {
      const cycle = (t + m.offset) % 6.2;
      if (cycle < 1.0) {
        const p = cycle;
        m.mesh.position.set(-40 + p * 84, -14 - p * 11, -108);
        m.mesh.rotation.z = -0.22;
        m.mat.opacity = Math.sin(p * Math.PI) * 0.9;
      } else {
        m.mat.opacity = 0;
      }
    }
  }

  return { group, update };
}
