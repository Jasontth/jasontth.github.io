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
// PROCEDURAL HIGH-RES TEXTURES
// ============================================================================

function makeRegolithTextures() {
  const size = 1024;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const actx = albedoCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d');

  const rand = mulberry32(8421);

  actx.fillStyle = '#aeb9c8';
  actx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#d6d6d6';
  rctx.fillRect(0, 0, size, size);

  // Broad basaltic maria & silver highland mottling (tile-wrapped)
  for (let i = 0; i < 220; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 24 + rand() * 96;
    const dark = rand() > 0.44;
    const alpha = 0.05 + rand() * 0.12;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const cx = x + ox * size;
        const cy = y + oy * size;
        const g = actx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
        g.addColorStop(0, dark ? `rgba(42,54,74,${alpha})` : `rgba(232,242,255,${alpha})`);
        g.addColorStop(1, 'rgba(160,174,192,0)');
        actx.fillStyle = g;
        actx.beginPath();
        actx.arc(cx, cy, r, 0, Math.PI * 2);
        actx.fill();
      }
    }
  }

  // Crisp micro-craters with bright ejecta rings & recessed dark bowls
  for (let i = 0; i < 520; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 2.5 + Math.pow(rand(), 2.2) * 24;
    const strength = 0.14 + rand() * 0.24;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const cx = x + ox * size;
        const cy = y + oy * size;
        if (cx < -r || cx > size + r || cy < -r || cy > size + r) continue;

        const bg = bctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        bg.addColorStop(0, `rgba(12,12,12,${strength})`);
        bg.addColorStop(0.68, `rgba(40,40,40,${strength * 0.8})`);
        bg.addColorStop(0.86, `rgba(248,248,248,${strength * 0.95})`);
        bg.addColorStop(1, 'rgba(128,128,128,0)');
        bctx.fillStyle = bg;
        bctx.beginPath();
        bctx.arc(cx, cy, r, 0, Math.PI * 2);
        bctx.fill();

        const ag = actx.createRadialGradient(cx, cy, 0, cx, cy, r * 1.15);
        ag.addColorStop(0, `rgba(46,56,74,${strength * 0.45})`);
        ag.addColorStop(0.75, `rgba(218,230,245,${strength * 0.3})`);
        ag.addColorStop(1, 'rgba(180,192,208,0)');
        actx.fillStyle = ag;
        actx.beginPath();
        actx.arc(cx, cy, r * 1.15, 0, Math.PI * 2);
        actx.fill();

        // Slight mineral glint in crater rims
        if (r > 9) {
          rctx.strokeStyle = `rgba(145,145,145,${strength * 0.5})`;
          rctx.lineWidth = 1.6;
          rctx.beginPath();
          rctx.arc(cx, cy, r * 0.84, 0, Math.PI * 2);
          rctx.stroke();
        }
      }
    }
  }

  // Fine regolith dust grain
  const img = bctx.getImageData(0, 0, size, size);
  const data = img.data;
  for (let i = 0; i < data.length; i += 4) {
    const n = (rand() - 0.5) * 32;
    const v = Math.max(0, Math.min(255, data[i] + n));
    data[i] = data[i + 1] = data[i + 2] = v;
  }
  bctx.putImageData(img, 0, 0);

  const albedoTex = new THREE.CanvasTexture(albedoCanvas);
  albedoTex.wrapS = albedoTex.wrapT = THREE.RepeatWrapping;
  albedoTex.repeat.set(3, 3);
  albedoTex.colorSpace = THREE.SRGBColorSpace;

  const bumpTex = new THREE.CanvasTexture(bumpCanvas);
  bumpTex.wrapS = bumpTex.wrapT = THREE.RepeatWrapping;
  bumpTex.repeat.set(3, 3);

  const roughTex = new THREE.CanvasTexture(roughCanvas);
  roughTex.wrapS = roughTex.wrapT = THREE.RepeatWrapping;
  roughTex.repeat.set(3, 3);

  return { albedoTex, bumpTex, roughTex };
}

function makeSolarGridTexture() {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#0a1f3c');
  g.addColorStop(0.5, '#13345e');
  g.addColorStop(1, '#0b1e38');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Photovoltaic cell grid with crisp gold/silver busbars
  ctx.strokeStyle = 'rgba(130, 210, 255, 0.35)';
  ctx.lineWidth = 1.5;
  for (let x = 0; x <= w; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(240, 200, 120, 0.52)';
  ctx.lineWidth = 2.4;
  for (let x = 64; x < w; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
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

  ctx.fillStyle = '#de2910';
  ctx.fillRect(0, 0, w, h);

  // Subtle woven silk-nylon micro-sheen
  const sheen = ctx.createLinearGradient(0, 0, w, h);
  sheen.addColorStop(0, 'rgba(255,255,255,0.11)');
  sheen.addColorStop(0.45, 'rgba(255,255,255,0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.14)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  // Five-petal white Bauhinia blakeana flower
  const cx = w * 0.5;
  const cy = h * 0.5;
  const scale = h * 0.315;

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

    ctx.strokeStyle = '#de2910';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-scale * 0.02, -scale * 0.06);
    ctx.quadraticCurveTo(-scale * 0.16, -scale * 0.36, -scale * 0.02, -scale * 0.54);
    ctx.stroke();

    ctx.fillStyle = '#de2910';
    drawStar(-scale * 0.04, -scale * 0.62, scale * 0.105, scale * 0.044);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeGasGiantTexture() {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(9912);

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#122033');
  grad.addColorStop(0.14, '#29425e');
  grad.addColorStop(0.24, '#7999b8');
  grad.addColorStop(0.34, '#d9d3c8');
  grad.addColorStop(0.45, '#b99678');
  grad.addColorStop(0.54, '#e3ded6');
  grad.addColorStop(0.64, '#92adc4');
  grad.addColorStop(0.76, '#486684');
  grad.addColorStop(0.89, '#1f334a');
  grad.addColorStop(1.0, '#0f1b2b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Swirling zonal jet-streams
  for (let i = 0; i < 85; i++) {
    const y = rand() * h;
    const bandH = 2 + rand() * 11;
    const bright = rand() > 0.48;
    ctx.fillStyle = bright
      ? `rgba(245, 250, 255, ${0.04 + rand() * 0.11})`
      : `rgba(14, 24, 42, ${0.06 + rand() * 0.13})`;
    ctx.fillRect(0, y, w, bandH);
  }

  // Wavy eddy streaks
  for (let i = 0; i < 36; i++) {
    const y0 = 60 + rand() * (h - 120);
    ctx.strokeStyle = rand() > 0.5 ? 'rgba(255,246,232,0.14)' : 'rgba(92,146,188,0.16)';
    ctx.lineWidth = 1.5 + rand() * 4;
    ctx.beginPath();
    const freq = 2 + Math.floor(rand() * 3);
    const amp = 3 + rand() * 8;
    const phase = rand() * Math.PI * 2;
    for (let x = 0; x <= w; x += 16) {
      const yy = y0 + Math.sin((x / w) * Math.PI * 2 * freq + phase) * amp;
      if (x === 0) ctx.moveTo(x, yy);
      else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }

  // Great amber-cream anticyclonic storm oval
  const sg = ctx.createRadialGradient(w * 0.62, h * 0.46, 5, w * 0.62, h * 0.46, 54);
  sg.addColorStop(0, 'rgba(248, 224, 198, 0.72)');
  sg.addColorStop(0.48, 'rgba(198, 150, 118, 0.42)');
  sg.addColorStop(1, 'rgba(198, 150, 118, 0)');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.ellipse(w * 0.62, h * 0.46, 58, 24, 0, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCraterMoonTexture(baseHex, darkHex, lightHex, seed) {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(seed);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 65; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = 6 + rand() * 36;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rand() > 0.5 ? darkHex : lightHex);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 90; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = 2 + rand() * 12;
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(12,20,34,0.22)';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.85, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRingTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = 16;
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(7337);

  for (let x = 0; x < size; x++) {
    const t = x / size;
    let alpha = Math.pow(Math.sin(t * Math.PI), 0.75);
    alpha *= 0.42 + 0.35 * Math.sin(t * 48.0) + 0.28 * Math.cos(t * 112.0);
    // Crisp Cassini & Encke gaps
    if (t > 0.56 && t < 0.64) alpha *= 0.06;
    if (t > 0.82 && t < 0.85) alpha *= 0.14;
    if (t < 0.05 || t > 0.96) alpha *= 0.1;
    alpha = Math.max(0, Math.min(0.92, alpha * (0.72 + rand() * 0.28)));

    const warmMix = Math.sin(t * 14) * 0.5 + 0.5;
    const r = Math.round(182 + t * 32 + warmMix * 26);
    const g = Math.round(202 + t * 24 + warmMix * 14);
    const b = Math.round(224 + t * 18 - warmMix * 10);
    ctx.fillStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
    ctx.fillRect(x, 0, 1, 16);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeStarSpriteTexture(flare = false) {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;

  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(235,248,255,0.92)');
  g.addColorStop(0.45, 'rgba(165,212,255,0.28)');
  g.addColorStop(1, 'rgba(165,212,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  if (flare) {
    // Crisp astronomical 4-point diffraction cross
    ctx.strokeStyle = 'rgba(235, 248, 255, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(4, c);
    ctx.lineTo(size - 4, c);
    ctx.moveTo(c, 4);
    ctx.lineTo(c, size - 4);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeNebulaSkyTexture() {
  const w = 1536;
  const h = 768;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(9042);

  // Rich obsidian-indigo cosmic void
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0.0, '#02050c');
  baseGrad.addColorStop(0.32, '#061022');
  baseGrad.addColorStop(0.54, '#08182d');
  baseGrad.addColorStop(0.76, '#050e1d');
  baseGrad.addColorStop(1.0, '#02040a');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Sweeping diagonal Milky Way galactic ribbon + volumetric nebula clouds
  const clouds = [
    { x: 0.18, y: 0.30, rx: 0.32, ry: 0.22, col: 'rgba(24, 96, 152, 0.36)' },
    { x: 0.42, y: 0.44, rx: 0.38, ry: 0.20, col: 'rgba(18, 76, 128, 0.38)' },
    { x: 0.68, y: 0.38, rx: 0.30, ry: 0.22, col: 'rgba(38, 128, 168, 0.30)' },
    { x: 0.86, y: 0.52, rx: 0.26, ry: 0.20, col: 'rgba(28, 86, 138, 0.32)' },
    { x: 0.28, y: 0.64, rx: 0.28, ry: 0.18, col: 'rgba(48, 118, 156, 0.24)' },
    { x: 0.56, y: 0.54, rx: 0.24, ry: 0.15, col: 'rgba(184, 146, 108, 0.18)' },
    { x: 0.14, y: 0.48, rx: 0.22, ry: 0.13, col: 'rgba(196, 162, 124, 0.15)' },
    { x: 0.74, y: 0.24, rx: 0.20, ry: 0.14, col: 'rgba(116, 198, 232, 0.18)' }
  ];

  for (const c of clouds) {
    for (const ox of [-w, 0, w]) {
      const cx = c.x * w + ox;
      const cy = c.y * h;
      const r = c.rx * w;
      const g = ctx.createRadialGradient(cx, cy, r * 0.04, cx, cy, r);
      g.addColorStop(0, c.col);
      g.addColorStop(0.55, c.col.replace(/[\d.]+\)$/, '0.09)'));
      g.addColorStop(1, 'rgba(4, 10, 22, 0)');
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

  // Fine distant milky-way stardust band
  for (let i = 0; i < 1600; i++) {
    const x = rand() * w;
    const bandY = h * (0.48 + Math.sin((x / w) * Math.PI * 2) * 0.16);
    const y = rand() > 0.35 ? bandY + (rand() - 0.5) * h * 0.36 : rand() * h;
    const rad = 0.45 + rand() * 1.15;
    const alpha = 0.14 + rand() * 0.46;
    const tint = rand();
    ctx.fillStyle =
      tint > 0.3
        ? `rgba(218, 238, 255, ${alpha})`
        : tint > 0.1
        ? `rgba(255, 236, 208, ${alpha})`
        : `rgba(155, 224, 255, ${alpha})`;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ============================================================================
// STUDIO / CELESTIAL GLASS REFLECTION ENVIRONMENT MAP
// ============================================================================

export function createGlassEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x060c18);

  const panels = [
    { pos: [14, 18, 14], scale: [16, 10, 1], color: 0xfff5e4, intensity: 3.6 },
    { pos: [-18, 12, -10], scale: [18, 9, 1], color: 0x7fd8ff, intensity: 2.8 },
    { pos: [0, -18, 10], scale: [20, 10, 1], color: 0x22466e, intensity: 1.5 },
    { pos: [15, -4, -16], scale: [12, 10, 1], color: 0xffd59c, intensity: 2.1 },
    { pos: [-12, 20, 15], scale: [14, 7, 1], color: 0xc2ecff, intensity: 2.8 }
  ];
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  for (const p of panels) {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(p.color).multiplyScalar(p.intensity),
      side: THREE.DoubleSide
    });
    const m = new THREE.Mesh(planeGeo, mat);
    m.position.set(...p.pos);
    m.scale.set(...p.scale);
    m.lookAt(0, 0, 0);
    envScene.add(m);
  }

  const rt = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  planeGeo.dispose();
  return rt.texture;
}

// ============================================================================
// SHARED ARCHITECTURAL GLASS & AEROSPACE MATERIALS
// ============================================================================

export function createMaterialLibrary() {
  const regolith = makeRegolithTextures();
  const solarTex = makeSolarGridTexture();

  return {
    regolithTextures: regolith,
    suitWhite: new THREE.MeshPhysicalMaterial({
      color: 0xf2f6fb,
      roughness: 0.28,
      metalness: 0.08,
      clearcoat: 0.6,
      clearcoatRoughness: 0.22
    }),
    ceramicLight: new THREE.MeshPhysicalMaterial({
      color: 0xd8e2ee,
      roughness: 0.34,
      metalness: 0.16,
      clearcoat: 0.35
    }),
    titanium: new THREE.MeshStandardMaterial({
      color: 0x9aa9bc,
      roughness: 0.28,
      metalness: 0.84
    }),
    brushedSteel: new THREE.MeshStandardMaterial({
      color: 0x6c7c92,
      roughness: 0.36,
      metalness: 0.78
    }),
    darkMetal: new THREE.MeshStandardMaterial({
      color: 0x1c2533,
      roughness: 0.38,
      metalness: 0.76
    }),
    carbon: new THREE.MeshStandardMaterial({
      color: 0x111722,
      roughness: 0.52,
      metalness: 0.42
    }),
    // Aerospace Kapton gold foil for authentic lunar luxury contrast!
    goldFoil: new THREE.MeshPhysicalMaterial({
      color: 0xe8b95c,
      roughness: 0.22,
      metalness: 0.92,
      clearcoat: 0.5
    }),
    solarPanel: new THREE.MeshPhysicalMaterial({
      map: solarTex,
      roughness: 0.12,
      metalness: 0.48,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06
    }),
    // Signature clear architectural glass
    domeGlass: new THREE.MeshPhysicalMaterial({
      color: 0xdbf3ff,
      roughness: 0.05,
      metalness: 0.08,
      transparent: true,
      opacity: 0.3,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      reflectivity: 1.0,
      depthWrite: false,
      side: THREE.FrontSide
    }),
    frostedGlass: new THREE.MeshPhysicalMaterial({
      color: 0xe6f4ff,
      roughness: 0.22,
      metalness: 0.06,
      transparent: true,
      opacity: 0.44,
      clearcoat: 0.95,
      clearcoatRoughness: 0.16,
      depthWrite: false
    }),
    visorGlass: new THREE.MeshPhysicalMaterial({
      color: 0x10233a,
      emissive: 0x184c78,
      emissiveIntensity: 0.42,
      roughness: 0.04,
      metalness: 0.88,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      reflectivity: 1.0
    }),
    glowCyan: new THREE.MeshStandardMaterial({
      color: 0xd0f6ff,
      emissive: 0x62d9ff,
      emissiveIntensity: 1.65,
      roughness: 0.15,
      metalness: 0.05
    }),
    glowWarm: new THREE.MeshStandardMaterial({
      color: 0xfff2da,
      emissive: 0xffbf69,
      emissiveIntensity: 1.55,
      roughness: 0.2,
      metalness: 0.05
    }),
    glowIce: new THREE.MeshStandardMaterial({
      color: 0xeaf9ff,
      emissive: 0x9ce6ff,
      emissiveIntensity: 1.35,
      roughness: 0.14,
      metalness: 0.05
    }),
    glowMint: new THREE.MeshStandardMaterial({
      color: 0xc2ffea,
      emissive: 0x45e6be,
      emissiveIntensity: 1.2,
      roughness: 0.2,
      metalness: 0.05
    }),
    glowCrimson: new THREE.MeshStandardMaterial({
      color: 0xff8a80,
      emissive: 0xff3b30,
      emissiveIntensity: 1.8,
      roughness: 0.2
    }),
    rock: new THREE.MeshStandardMaterial({
      color: 0x6d7a8e,
      roughness: 0.86,
      metalness: 0.09,
      flatShading: true
    }),
    rockLight: new THREE.MeshStandardMaterial({
      color: 0x95a4b8,
      roughness: 0.82,
      metalness: 0.06,
      flatShading: true
    })
  };
}

// ============================================================================
// SCULPTED SPHERICAL PLANETOID (TERRACED CRATERS, MARIA & LIMB ATMOSPHERE)
// ============================================================================

export function createPlanetoid(radius, flattenDirs, mats) {
  const rand = mulberry32(202512);

  // 34 sculpted impact craters (varied sizes, big hero craters with central rebound peaks!)
  const craters = [];
  let attempts = 0;
  while (craters.length < 34 && attempts < 700) {
    attempts++;
    const u = rand() * 2 - 1;
    const phi = rand() * Math.PI * 2;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    const dir = new THREE.Vector3(s * Math.cos(phi), u, s * Math.sin(phi)).normalize();
    const isHero = craters.length < 7;
    const angRadius = isHero ? 0.18 + rand() * 0.09 : 0.07 + rand() * 0.11;

    let blocked = false;
    for (const fz of flattenDirs) {
      if (dir.angleTo(fz.dir) < fz.radius + angRadius + 0.07) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    for (const c of craters) {
      if (dir.angleTo(c.dir) < (c.angRadius + angRadius) * 0.78) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    craters.push({
      dir,
      angRadius,
      depth: isHero ? 0.42 + angRadius * 1.25 : 0.16 + angRadius * 1.4,
      rimHeight: isHero ? 0.12 + angRadius * 0.42 : 0.045 + angRadius * 0.36,
      hasCentralPeak: isHero
    });
  }

  function getSurfaceRadius(dir) {
    const x = dir.x;
    const y = dir.y;
    const z = dir.z;

    // Multi-octave topographic ridges & lunar maria basins
    let h =
      0.16 * Math.sin(x * 3.4 + y * 2.2) * Math.cos(z * 3.1) +
      0.09 * Math.cos(x * 6.8 - z * 5.9 + y * 4.8) +
      0.042 * Math.sin(y * 12.2 + x * 10.4 - z * 9.6) +
      0.02 * Math.cos(x * 19.0 + z * 17.5);

    for (let i = 0; i < craters.length; i++) {
      const c = craters[i];
      const dot = Math.max(-1, Math.min(1, x * c.dir.x + y * c.dir.y + z * c.dir.z));
      const ang = Math.acos(dot);
      if (ang < c.angRadius * 1.5) {
        const t = ang / c.angRadius;
        if (t < 1.0) {
          // Flat-floored terraced lunar crater profile
          const bowl = (Math.pow(t, 2.6) - 1.0) * c.depth;
          const rim = Math.pow(t, 5.0) * c.rimHeight;
          // Central rebound peak in large hero craters
          const peak = c.hasCentralPeak ? Math.exp(-t * t * 18.0) * c.depth * 0.28 : 0;
          h += bowl + rim + peak;
        } else {
          const k = (t - 1.0) / 0.5;
          const ease = (1 - k) * (1 - k);
          h += ease * c.rimHeight;
        }
      }
    }

    // Smoothly level landing zones under stations & North Pole plaza
    let flattenWeight = 0;
    for (let i = 0; i < flattenDirs.length; i++) {
      const fz = flattenDirs[i];
      const dot = Math.max(-1, Math.min(1, x * fz.dir.x + y * fz.dir.y + z * fz.dir.z));
      const ang = Math.acos(dot);
      if (ang < fz.radius * 1.48) {
        const k = Math.max(0, Math.min(1, (ang - fz.radius * 0.58) / (fz.radius * 0.9)));
        const smooth = 1 - k * k * (3 - 2 * k);
        if (smooth > flattenWeight) flattenWeight = smooth;
      }
    }
    h *= 1 - flattenWeight * 0.94;

    return radius + h;
  }

  // Detail 4 (5,120 tris) + analytical smooth surface normals = crisp crater rims & blazing mobile FPS
  const geo = new THREE.IcosahedronGeometry(1, 5);
  const posAttr = geo.attributes.position;
  const normAttr = new THREE.BufferAttribute(new Float32Array(posAttr.count * 3), 3);
  const uvAttr = new THREE.BufferAttribute(new Float32Array(posAttr.count * 2), 2);
  const colors = new Float32Array(posAttr.count * 3);

  const v = new THREE.Vector3();
  const t1 = new THREE.Vector3();
  const t2 = new THREE.Vector3();
  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();
  const d1 = new THREE.Vector3();
  const d2 = new THREE.Vector3();
  const nOut = new THREE.Vector3();

  const cPeak = new THREE.Color(0xdce6f4);
  const cMid = new THREE.Color(0x95a4b9);
  const cBasin = new THREE.Color(0x4a586e);
  const cRimTint = new THREE.Color(0xc2dbf2);
  const tmpCol = new THREE.Color();
  const eps = 0.006;

  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i).normalize();
    const r = getSurfaceRadius(v);
    p0.copy(v).multiplyScalar(r);
    posAttr.setXYZ(i, p0.x, p0.y, p0.z);

    if (Math.abs(v.y) < 0.92) t1.set(-v.z, 0, v.x).normalize();
    else t1.set(1, 0, 0).cross(v).normalize();
    t2.crossVectors(v, t1).normalize();

    d1.copy(v).addScaledVector(t1, eps).normalize();
    p1.copy(d1).multiplyScalar(getSurfaceRadius(d1));
    d2.copy(v).addScaledVector(t2, eps).normalize();
    p2.copy(d2).multiplyScalar(getSurfaceRadius(d2));

    p1.sub(p0);
    p2.sub(p0);
    nOut.crossVectors(p1, p2).normalize();
    if (nOut.dot(v) < 0) nOut.negate();
    normAttr.setXYZ(i, nOut.x, nOut.y, nOut.z);

    const u = Math.atan2(v.z, v.x) / (Math.PI * 2) + 0.5;
    const vv = Math.asin(Math.max(-1, Math.min(1, v.y))) / Math.PI + 0.5;
    uvAttr.setXY(i, u, vv);

    const delta = r - radius;
    if (delta >= 0) {
      const t = Math.min(1, delta / 0.26);
      tmpCol.copy(cMid).lerp(cPeak, t);
      if (delta > 0.14) tmpCol.lerp(cRimTint, 0.25);
    } else {
      const t = Math.min(1, -delta / 0.42);
      tmpCol.copy(cMid).lerp(cBasin, Math.pow(t, 0.85));
    }
    colors[i * 3] = tmpCol.r;
    colors[i * 3 + 1] = tmpCol.g;
    colors[i * 3 + 2] = tmpCol.b;
  }

  // Eliminate equirectangular UV seam per triangle
  for (let i = 0; i < posAttr.count; i += 3) {
    const u0 = uvAttr.getX(i);
    const u1 = uvAttr.getX(i + 1);
    const u2 = uvAttr.getX(i + 2);
    if (Math.max(u0, u1, u2) - Math.min(u0, u1, u2) > 0.5) {
      if (u0 < 0.5) uvAttr.setX(i, u0 + 1.0);
      if (u1 < 0.5) uvAttr.setX(i + 1, u1 + 1.0);
      if (u2 < 0.5) uvAttr.setX(i + 2, u2 + 1.0);
    }
  }

  geo.setAttribute('normal', normAttr);
  geo.setAttribute('uv', uvAttr);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const planetMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: mats.regolithTextures.albedoTex,
    bumpMap: mats.regolithTextures.bumpTex,
    bumpScale: 0.085,
    roughnessMap: mats.regolithTextures.roughTex,
    roughness: 0.84,
    metalness: 0.08
  });

  const planetMesh = new THREE.Mesh(geo, planetMat);
  planetMesh.receiveShadow = true;

  // Seamless atmospheric Fresnel limb glow
  const haloGeo = new THREE.SphereGeometry(radius * 1.13, 48, 36);
  const haloMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
    uniforms: {
      uColor: { value: new THREE.Color(0x7fd4ff) }
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float ndv = max(0.0, dot(-vNormal, vViewDir));
        float glow = pow(ndv, 3.0) * 0.48;
        gl_FragColor = vec4(uColor, glow);
      }
    `
  });
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);

  const group = new THREE.Group();
  group.add(planetMesh);
  group.add(haloMesh);

  // Add subtle recessed glass skylights inside 3 hero craters for miniature sci-fi lunar-base wonder!
  for (let i = 0; i < Math.min(3, craters.length); i++) {
    const c = craters[i];
    const cr = getSurfaceRadius(c.dir);
    const skylight = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.045, 8, 24), mats.titanium);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.06;
    skylight.add(ring);
    const glass = new THREE.Mesh(
      new THREE.SphereGeometry(0.6, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.35),
      mats.domeGlass
    );
    glass.position.y = 0.02;
    skylight.add(glass);
    const coreGlow = new THREE.Mesh(new THREE.CircleGeometry(0.52, 18), i % 2 === 0 ? mats.glowWarm : mats.glowCyan);
    coreGlow.rotation.x = -Math.PI / 2;
    coreGlow.position.y = 0.03;
    skylight.add(coreGlow);
    placeOnSphere(skylight, c.dir, cr, 0, 0.02);
    group.add(skylight);
  }

  return { group, planetMesh, getSurfaceRadius, craters };
}

// ============================================================================
// LUMINOUS SURFACE PATHWAYS (GLOWING GLASS CONDUITS & STEPPING TILES)
// ============================================================================

export function createSurfacePathway(dirA, dirB, getSurfaceRadius, mats, count = 11) {
  const group = new THREE.Group();
  const tileGeo = new THREE.CylinderGeometry(0.18, 0.21, 0.04, 12);
  const dotGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.05, 10);

  for (let i = 1; i < count; i++) {
    const t = i / count;
    // Leave clean clearance around the station pads at endpoints
    if (t < 0.22 || t > 0.78) continue;
    const d = dirA.clone().lerp(dirB, t).normalize();
    const r = getSurfaceRadius(d);

    const tile = new THREE.Group();
    const base = new THREE.Mesh(tileGeo, mats.darkMetal);
    base.position.y = 0.02;
    tile.add(base);

    const glow = new THREE.Mesh(dotGeo, i % 2 === 0 ? mats.glowCyan : mats.glowIce);
    glow.position.y = 0.032;
    tile.add(glow);

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.025, 12), mats.frostedGlass);
    cap.position.y = 0.048;
    tile.add(cap);

    placeOnSphere(tile, d, r, 0, 0.01);
    group.add(tile);
  }
  return group;
}

// ============================================================================
// HERO ASTRONAUT + FLOATING GLASS COMPANION DRONE
// ============================================================================

export function createAstronaut(mats) {
  const root = new THREE.Group();

  // Soft grounded shadow disc + subtle cyan telemetry ring around feet
  const shadowDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.48, 24),
    new THREE.MeshBasicMaterial({ color: 0x04070e, transparent: true, opacity: 0.42, depthWrite: false })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.015;
  root.add(shadowDisc);

  const bodyRig = new THREE.Group();
  root.add(bodyRig);

  // Articulated Legs with knee armor, shin guards & glowing sole trim
  function buildLeg(side) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.145, 0.58, 0);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.22, 8, 14), mats.suitWhite);
    thigh.position.y = -0.17;
    thigh.castShadow = true;
    hip.add(thigh);

    const kneePad = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.11, 0.12), mats.titanium);
    kneePad.position.set(0, -0.28, 0.065);
    hip.add(kneePad);

    const kneeRing = new THREE.Mesh(new THREE.TorusGeometry(0.104, 0.016, 8, 16), mats.darkMetal);
    kneeRing.rotation.x = Math.PI / 2;
    kneeRing.position.y = -0.29;
    hip.add(kneeRing);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.15, 0.33), mats.darkMetal);
    boot.position.set(0, -0.49, 0.045);
    boot.castShadow = true;
    hip.add(boot);

    const bootTrim = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.032, 0.34), mats.glowCyan);
    bootTrim.position.set(0, -0.55, 0.045);
    hip.add(bootTrim);

    const toeCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.105, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      mats.titanium
    );
    toeCap.scale.set(0.95, 0.65, 1.35);
    toeCap.position.set(0, -0.44, 0.065);
    hip.add(toeCap);

    return hip;
  }

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);
  bodyRig.add(leftLeg, rightLeg);

  // Sculpted Torso with shoulder pauldrons, chest glass HUD & dual-jetpack
  const torso = new THREE.Group();
  torso.position.y = 0.74;
  bodyRig.add(torso);

  const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 0.28, 10, 20), mats.suitWhite);
  chest.scale.set(1.08, 1.0, 0.9);
  chest.position.y = 0.16;
  chest.castShadow = true;
  torso.add(chest);

  const waistBelt = new THREE.Mesh(new THREE.CylinderGeometry(0.254, 0.246, 0.085, 22), mats.darkMetal);
  waistBelt.position.y = -0.04;
  torso.add(waistBelt);

  const beltBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.06), mats.goldFoil);
  beltBuckle.position.set(0, -0.04, 0.235);
  torso.add(beltBuckle);

  // Illuminated chest glass telemetry panel
  const chestBox = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.16, 0.08), mats.darkMetal);
  chestBox.position.set(0, 0.2, 0.215);
  torso.add(chestBox);

  const chestGlass = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.115, 0.024), mats.frostedGlass);
  chestGlass.position.set(0, 0.2, 0.26);
  torso.add(chestGlass);

  const chestLed = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.025, 0.015), mats.glowCyan);
  chestLed.position.set(-0.02, 0.22, 0.263);
  torso.add(chestLed);

  const chestDot = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), mats.glowWarm);
  chestDot.position.set(0.065, 0.175, 0.265);
  torso.add(chestDot);

  // Detailed EVA Life-Support Jetpack with twin cryo-cylinders & thruster flares
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.46, 0.22), mats.suitWhite);
  pack.position.set(0, 0.22, -0.26);
  pack.castShadow = true;
  torso.add(pack);

  const packFrame = new THREE.Mesh(new THREE.BoxGeometry(0.41, 0.09, 0.25), mats.titanium);
  packFrame.position.set(0, 0.38, -0.26);
  torso.add(packFrame);

  const thrusterCones = [];
  for (const s of [-1, 1]) {
    const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.24, 8, 12), mats.goldFoil);
    tank.position.set(s * 0.12, 0.22, -0.37);
    torso.add(tank);

    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.052, 0.09, 10), mats.darkMetal);
    nozzle.position.set(s * 0.12, -0.02, -0.34);
    torso.add(nozzle);

    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.18, 10), mats.glowCyan);
    flame.rotation.x = Math.PI;
    flame.position.set(s * 0.12, -0.14, -0.34);
    flame.scale.setScalar(0.35);
    torso.add(flame);
    thrusterCones.push(flame);
  }

  // Comms whip antenna with glowing glass beacon tip
  const antPole = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.015, 0.46, 8), mats.titanium);
  antPole.position.set(-0.14, 0.64, -0.28);
  torso.add(antPole);
  const antTip = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 10), mats.glowCyan);
  antTip.position.set(-0.14, 0.88, -0.28);
  torso.add(antTip);

  // Gold-anodized neck collar
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.036, 10, 24), mats.goldFoil);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.44;
  torso.add(collar);

  // Helmet + Iridescent Glass Visor + Double-Glazed Specular Shield + Side Headlamps
  const head = new THREE.Group();
  head.position.set(0, 0.7, 0.01);
  torso.add(head);

  const helmetShell = new THREE.Mesh(new THREE.SphereGeometry(0.32, 24, 20), mats.suitWhite);
  helmetShell.castShadow = true;
  head.add(helmetShell);

  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(0.305, 24, 18, -Math.PI * 0.37, Math.PI * 0.74, Math.PI * 0.2, Math.PI * 0.58),
    mats.visorGlass
  );
  visor.position.set(0, 0.01, 0.048);
  visor.rotation.y = Math.PI / 2;
  head.add(visor);

  const visorGlaze = new THREE.Mesh(
    new THREE.SphereGeometry(0.318, 22, 16, -Math.PI * 0.36, Math.PI * 0.72, Math.PI * 0.21, Math.PI * 0.56),
    mats.domeGlass
  );
  visorGlaze.position.set(0, 0.01, 0.05);
  visorGlaze.rotation.y = Math.PI / 2;
  head.add(visorGlaze);

  // Side helmet pods + tiny warm EVA headlamps
  for (const s of [-1, 1]) {
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.07, 14), mats.titanium);
    pod.rotation.z = Math.PI / 2;
    pod.position.set(s * 0.315, 0, -0.02);
    head.add(pod);

    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), mats.glowWarm);
    lamp.position.set(s * 0.31, 0.04, 0.06);
    head.add(lamp);
  }

  // Arms with shoulder pauldrons & glowing wrist datapad
  function buildArm(side) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.32, 0.35, 0);

    const pauldron = new THREE.Mesh(
      new THREE.SphereGeometry(0.115, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
      mats.titanium
    );
    pauldron.position.set(side * 0.02, 0.04, 0);
    pauldron.rotation.z = -side * 0.4;
    shoulder.add(pauldron);

    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.082, 0.23, 8, 12), mats.suitWhite);
    upper.position.set(side * 0.035, -0.16, 0);
    upper.rotation.z = side * 0.14;
    upper.castShadow = true;
    shoulder.add(upper);

    if (side === -1) {
      const wristPad = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.07, 0.09), mats.glowCyan);
      wristPad.position.set(-0.08, -0.25, 0.05);
      shoulder.add(wristPad);
    }

    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.088, 12, 10), mats.darkMetal);
    glove.position.set(side * 0.065, -0.35, 0.035);
    shoulder.add(glove);

    return shoulder;
  }

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);
  torso.add(leftArm, rightArm);

  // Cute Floating Glass Companion Drone orbiting beside astronaut's shoulder!
  const drone = new THREE.Group();
  drone.position.set(0.68, 1.58, -0.24);
  root.add(drone);

  const droneGlass = new THREE.Mesh(new THREE.SphereGeometry(0.175, 18, 14), mats.domeGlass);
  drone.add(droneGlass);

  const droneCore = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12), mats.darkMetal);
  drone.add(droneCore);

  const droneEye = new THREE.Mesh(new THREE.SphereGeometry(0.058, 12, 10), mats.glowCyan);
  droneEye.position.z = 0.095;
  drone.add(droneEye);

  const droneHalo = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.012, 8, 28), mats.goldFoil);
  droneHalo.rotation.x = Math.PI * 0.42;
  drone.add(droneHalo);

  let walkPhase = 0;
  let totalT = 0;

  function animate(dt, speedRatio) {
    totalT += dt;
    const moving = speedRatio > 0.04;
    walkPhase += dt * (moving ? 7.2 + speedRatio * 5.0 : 1.5);

    const swing = moving ? Math.sin(walkPhase) * 0.72 * Math.min(1.2, speedRatio * 1.35) : 0;
    const bob = moving
      ? Math.abs(Math.sin(walkPhase)) * 0.085 * Math.min(1.1, speedRatio)
      : Math.sin(walkPhase) * 0.016;

    leftLeg.rotation.x = THREE.MathUtils.lerp(leftLeg.rotation.x, swing, Math.min(1, dt * 16));
    rightLeg.rotation.x = THREE.MathUtils.lerp(rightLeg.rotation.x, -swing, Math.min(1, dt * 16));
    leftArm.rotation.x = THREE.MathUtils.lerp(leftArm.rotation.x, -swing * 0.82, Math.min(1, dt * 16));
    rightArm.rotation.x = THREE.MathUtils.lerp(rightArm.rotation.x, swing * 0.82, Math.min(1, dt * 16));

    bodyRig.position.y = THREE.MathUtils.lerp(bodyRig.position.y, bob, Math.min(1, dt * 14));
    torso.rotation.x = THREE.MathUtils.lerp(torso.rotation.x, moving ? 0.14 * Math.min(1.2, speedRatio) : 0, Math.min(1, dt * 10));
    torso.rotation.z = THREE.MathUtils.lerp(torso.rotation.z, moving ? Math.cos(walkPhase) * 0.05 * speedRatio : 0, Math.min(1, dt * 12));
    head.rotation.y = Math.sin(totalT * 0.7) * (moving ? 0.05 : 0.12);

    // Thruster flare gently boosts when sprinting/walking
    const flameScale = moving ? 0.65 + speedRatio * 0.75 + Math.sin(totalT * 28) * 0.15 : 0.22;
    for (const f of thrusterCones) {
      f.scale.set(0.6 + speedRatio * 0.35, flameScale, 0.6 + speedRatio * 0.35);
    }

    // Companion drone smooth hover & curious scan
    drone.position.x = 0.66 + Math.sin(totalT * 1.6) * 0.08;
    drone.position.y = 1.56 + Math.sin(totalT * 2.4) * 0.11;
    drone.position.z = -0.22 + Math.cos(totalT * 1.3) * 0.08;
    drone.rotation.y = Math.sin(totalT * 0.9) * 0.35;
    droneHalo.rotation.z = totalT * 2.2;
  }

  return { group: root, animate };
}

// ============================================================================
// ARCHITECTURAL GLASS STATION PAD (MULTI-RING ILLUMINATED BASE)
// ============================================================================

export function createStationPad(mats, accentHex) {
  const group = new THREE.Group();

  // Chamfered dark-titanium foundation ring
  const outerBezel = new THREE.Mesh(new THREE.TorusGeometry(1.96, 0.11, 10, 48), mats.darkMetal);
  outerBezel.rotation.x = Math.PI / 2;
  outerBezel.position.y = 0.06;
  group.add(outerBezel);

  // Translucent frosted glass landing deck
  const glassDeck = new THREE.Mesh(new THREE.CylinderGeometry(1.92, 1.96, 0.06, 40), mats.domeGlass);
  glassDeck.position.y = 0.09;
  group.add(glassDeck);

  // Inner metallic structural ring + 8 radial light ribs
  const innerRing = new THREE.Mesh(new THREE.TorusGeometry(1.32, 0.026, 8, 40), mats.titanium);
  innerRing.rotation.x = Math.PI / 2;
  innerRing.position.y = 0.125;
  group.add(innerRing);

  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI * 2) / 8;
    const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 0.22, 8), mats.titanium);
    bollard.position.set(Math.cos(ang) * 1.94, 0.16, Math.sin(ang) * 1.94);
    group.add(bollard);

    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 8), i % 2 === 0 ? mats.glowCyan : mats.glowWarm);
    tip.position.set(Math.cos(ang) * 1.94, 0.28, Math.sin(ang) * 1.94);
    group.add(tip);
  }

  const ringMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 1.25,
    roughness: 0.16,
    metalness: 0.1,
    transparent: true,
    opacity: 0.92
  });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.94, 0.036, 10, 48), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.14;
  group.add(ring);

  const outerPulseMat = new THREE.MeshBasicMaterial({
    color: accentHex,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const outerPulse = new THREE.Mesh(new THREE.RingGeometry(2.08, 2.22, 48), outerPulseMat);
  outerPulse.rotation.x = -Math.PI / 2;
  outerPulse.position.y = 0.07;
  group.add(outerPulse);

  return { group, ringMat, outerPulse, outerPulseMat };
}

// ============================================================================
// 1. WORK STATION — AAHK ORBITAL LAUNCHPORT (ROCKET + GANTRY + ATC RADAR)
// ============================================================================

export function createRocketStation(mats) {
  const group = new THREE.Group();
  const pad = createStationPad(mats, 0x74d8ff);
  group.add(pad.group);

  // Subtle warm interior/pad glow light
  const padLight = new THREE.PointLight(0xffcb80, 1.35, 6.5, 1.8);
  padLight.position.set(0, 1.1, 0);
  group.add(padLight);

  // Hero Multi-Stage Luxury Orbital Rocket
  const rocket = new THREE.Group();
  rocket.position.set(-0.18, 0.26, -0.1);
  group.add(rocket);

  const pts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.42, 0.04),
    new THREE.Vector2(0.52, 0.42),
    new THREE.Vector2(0.60, 1.18),
    new THREE.Vector2(0.57, 2.05),
    new THREE.Vector2(0.42, 2.85),
    new THREE.Vector2(0.18, 3.42),
    new THREE.Vector2(0.0, 3.65)
  ];
  const hull = new THREE.Mesh(new THREE.LatheGeometry(pts, 32), mats.suitWhite);
  hull.position.y = 0.56;
  hull.castShadow = true;
  rocket.add(hull);

  // Stage separation rings & gold aerospace thermal band
  const band1 = new THREE.Mesh(new THREE.CylinderGeometry(0.585, 0.605, 0.26, 32), mats.darkMetal);
  band1.position.y = 1.72;
  rocket.add(band1);

  const goldRing = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.032, 10, 32), mats.goldFoil);
  goldRing.rotation.x = Math.PI / 2;
  goldRing.position.y = 2.48;
  rocket.add(goldRing);

  const noseTip = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 20), mats.titanium);
  noseTip.position.y = 4.02;
  rocket.add(noseTip);

  // Illuminated Multi-Pane Glass Cockpit Bridge (warm interior glow behind clear glass!)
  const cabinGlow = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 14), mats.glowWarm);
  cabinGlow.position.set(0, 2.82, 0.24);
  rocket.add(cabinGlow);

  const windowBezel = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.038, 10, 24), mats.titanium);
  windowBezel.position.set(0, 2.82, 0.44);
  windowBezel.rotation.x = -0.22;
  rocket.add(windowBezel);

  const windowGlass = new THREE.Mesh(new THREE.SphereGeometry(0.26, 18, 14), mats.domeGlass);
  windowGlass.scale.set(1, 1, 0.44);
  windowGlass.position.set(0, 2.82, 0.44);
  rocket.add(windowGlass);

  // Secondary side portholes
  for (const ang of [-0.75, 0.75]) {
    const port = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), mats.glowCyan);
    port.position.set(Math.sin(ang) * 0.48, 2.22, Math.cos(ang) * 0.48);
    rocket.add(port);
  }

  // 4 Swept Aero Fins + Articulated Hydraulic Landing Struts with Footpads
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(0.62, -0.48);
  finShape.lineTo(0.52, -0.66);
  finShape.lineTo(0.12, -0.36);
  finShape.lineTo(0, 0.65);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.075,
    bevelEnabled: true,
    bevelSize: 0.015,
    bevelThickness: 0.015,
    bevelSegments: 2
  });
  finGeo.translate(0, 0, -0.0375);

  for (let i = 0; i < 4; i++) {
    const w = new THREE.Group();
    w.rotation.y = (i * Math.PI) / 2 + Math.PI / 4;
    const fin = new THREE.Mesh(finGeo, mats.titanium);
    fin.position.set(0.42, 0.62, 0);
    fin.castShadow = true;
    w.add(fin);

    // Hydraulic footpad at base of fin
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.06, 12), mats.darkMetal);
    foot.position.set(0.95, 0.02, 0);
    w.add(foot);
    rocket.add(w);
  }

  // Triple Gimballed Engine Nozzles + Shimmering Ion Exhaust Plume
  const thrusterGlows = [];
  for (let i = 0; i < 3; i++) {
    const ang = (i * Math.PI * 2) / 3;
    const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.21, 0.36, 16), mats.darkMetal);
    noz.position.set(Math.cos(ang) * 0.22, 0.36, Math.sin(ang) * 0.22);
    rocket.add(noz);

    const glow = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.38, 14), mats.glowCyan);
    glow.rotation.x = Math.PI;
    glow.position.set(Math.cos(ang) * 0.22, 0.14, Math.sin(ang) * 0.22);
    rocket.add(glow);
    thrusterGlows.push(glow);
  }

  // Steel-and-Glass Launch Gantry Tower + Retractable Glass Skybridge + Blinking Aviation Beacon
  const gantry = new THREE.Group();
  gantry.position.set(1.08, 0.14, -0.35);
  group.add(gantry);

  for (const sx of [-0.16, 0.16]) {
    for (const sz of [-0.16, 0.16]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 2.95, 8), mats.brushedSteel);
      col.position.set(sx, 1.48, sz);
      gantry.add(col);
    }
  }
  for (let lv = 0.55; lv <= 2.6; lv += 0.65) {
    const brace = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.04, 0.36), mats.titanium);
    brace.position.y = lv;
    gantry.add(brace);
  }

  // Glass boarding arm connecting gantry to rocket
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.18, 0.22), mats.frostedGlass);
  bridge.position.set(-0.48, 2.25, 0.12);
  gantry.add(bridge);

  // Blinking aviation obstruction beacon (nod to HKIA Airport Authority!)
  const beaconMat = mats.glowCrimson.clone();
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), beaconMat);
  beacon.position.y = 3.04;
  gantry.add(beacon);

  // Miniature Glass Air Traffic Control Tower with Rotating Radar Bar!
  const atc = new THREE.Group();
  atc.position.set(1.02, 0.14, 0.96);
  group.add(atc);

  const atcStem = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 0.92, 16), mats.darkMetal);
  atcStem.position.y = 0.46;
  atc.add(atcStem);

  const atcCabGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.26, 0.34, 16), mats.domeGlass);
  atcCabGlass.position.y = 1.06;
  atc.add(atcCabGlass);

  const atcCabGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.16, 14), mats.glowWarm);
  atcCabGlow.position.y = 1.04;
  atc.add(atcCabGlow);

  const atcRoof = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.4, 0.07, 16), mats.titanium);
  atcRoof.position.y = 1.26;
  atc.add(atcRoof);

  const radarPivot = new THREE.Group();
  radarPivot.position.y = 1.38;
  atc.add(radarPivot);
  const radarBar = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 0.06), mats.glowCyan);
  radarPivot.add(radarBar);

  // Holographic orbital flight-path ring circling rocket
  const flightRing = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.014, 8, 48), mats.glowCyan);
  flightRing.position.set(-0.18, 1.9, -0.1);
  flightRing.rotation.x = Math.PI * 0.44;
  group.add(flightRing);

  function update(t, active) {
    radarPivot.rotation.y = t * 2.4;
    flightRing.rotation.z = t * 0.65;
    beaconMat.emissiveIntensity = Math.sin(t * 4.5) > 0.2 ? 2.4 : 0.25;
    const pulse = 0.9 + Math.sin(t * 6.0) * 0.12 + (active ? 0.16 : 0);
    for (const g of thrusterGlows) g.scale.set(pulse, pulse * 1.1, pulse);
    pad.ringMat.emissiveIntensity = active ? 2.2 : 1.0 + Math.sin(t * 2.2) * 0.22;
    pad.outerPulseMat.opacity = active ? 0.5 : 0.22 + Math.sin(t * 2.0) * 0.06;
  }

  return { group, update };
}

// ============================================================================
// 2. EDUCATION STATION — CRYSTAL GEODESIC OBSERVATORY & HOLO-ORRERY
// ============================================================================

export function createDomeStation(mats) {
  const group = new THREE.Group();
  const pad = createStationPad(mats, 0x9ce6ff);
  group.add(pad.group);

  // Warm observatory interior point light contrasting cool glass dome!
  const domeLight = new THREE.PointLight(0xffcf88, 1.8, 7.0, 1.7);
  domeLight.position.set(0, 1.15, 0);
  group.add(domeLight);

  // Multi-tiered architectural foundation plinth
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.56, 0.28, 28), mats.titanium);
  plinth.position.y = 0.24;
  plinth.castShadow = true;
  group.add(plinth);

  // Warm illuminated interior library/study mezzanine ring visible right through the glass!
  const mezzanine = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.12, 10, 32), mats.goldFoil);
  mezzanine.rotation.x = Math.PI / 2;
  mezzanine.position.y = 0.48;
  group.add(mezzanine);

  const floorGlow = new THREE.Mesh(new THREE.RingGeometry(0.45, 1.16, 32), mats.glowWarm);
  floorGlow.rotation.x = -Math.PI / 2;
  floorGlow.position.y = 0.39;
  group.add(floorGlow);

  // Main Grand Translucent Crystal-Glass Geodesic Dome
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1.38, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.52),
    mats.domeGlass
  );
  dome.position.y = 0.36;
  group.add(dome);

  // Architectural meridian ribs + latitude ring
  for (let i = 0; i < 8; i++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(1.395, 0.02, 8, 32, Math.PI), mats.titanium);
    rib.position.y = 0.36;
    rib.rotation.y = (i * Math.PI) / 8;
    group.add(rib);
  }
  const latRing = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.018, 8, 36), mats.goldFoil);
  latRing.rotation.x = Math.PI / 2;
  latRing.position.y = 1.18;
  group.add(latRing);

  // Precision Telescope Barrel emerging smoothly from dome observatory slit
  const telePivot = new THREE.Group();
  telePivot.position.set(0.18, 1.52, -0.15);
  telePivot.rotation.set(-0.52, 0.4, 0);
  group.add(telePivot);

  const teleTube = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.96, 16), mats.suitWhite);
  teleTube.position.y = 0.24;
  telePivot.add(teleTube);
  const teleRing = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.02, 8, 18), mats.goldFoil);
  teleRing.rotation.x = Math.PI / 2;
  teleRing.position.y = 0.7;
  telePivot.add(teleRing);
  const teleLens = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), mats.glowCyan);
  teleLens.scale.set(1, 0.35, 1);
  teleLens.position.y = 0.72;
  telePivot.add(teleLens);

  // Rotating Holographic Solar-System / Data Orrery inside the Glass Dome!
  const orrery = new THREE.Group();
  orrery.position.y = 0.92;
  group.add(orrery);

  const holoSun = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 2), mats.glowIce);
  orrery.add(holoSun);

  const orbitRing1 = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.016, 8, 36), mats.glowCyan);
  orbitRing1.rotation.x = Math.PI / 3;
  orrery.add(orbitRing1);

  const planetDot1 = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 10), mats.glowWarm);
  planetDot1.position.x = 0.48;
  orbitRing1.add(planetDot1);

  const orbitRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.013, 8, 36), mats.glowWarm);
  orbitRing2.rotation.x = -Math.PI / 4;
  orbitRing2.rotation.y = Math.PI / 5;
  orrery.add(orbitRing2);

  const planetDot2 = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), mats.glowCyan);
  planetDot2.position.y = 0.68;
  orbitRing2.add(planetDot2);

  // Connected Secondary Glass Botanical Bio-Pod + Ribbed Glass Tunnel!
  const tunnel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.32, 0.68, 16, 1, false, 0, Math.PI),
    mats.frostedGlass
  );
  tunnel.rotation.z = Math.PI / 2;
  tunnel.rotation.y = Math.PI / 2;
  tunnel.position.set(0, 0.34, 1.38);
  group.add(tunnel);

  const sidePod = new THREE.Group();
  sidePod.position.set(-1.32, 0.14, 0.92);
  const podBase = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.54, 0.16, 18), mats.darkMetal);
  podBase.position.y = 0.08;
  sidePod.add(podBase);
  const podDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.46, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
    mats.domeGlass
  );
  podDome.position.y = 0.16;
  sidePod.add(podDome);
  const flora = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.36, 7), mats.glowMint);
  flora.position.y = 0.34;
  sidePod.add(flora);
  group.add(sidePod);

  // Floating translucent crystal shards drifting gently around the observatory
  const floatShards = [];
  for (let i = 0; i < 4; i++) {
    const sh = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), mats.glowCyan);
    group.add(sh);
    floatShards.push({ mesh: sh, phase: (i * Math.PI) / 2 });
  }

  function update(t, active) {
    holoSun.rotation.y = t * 0.7;
    orbitRing1.rotation.z = t * 1.15;
    orbitRing2.rotation.z = -t * 0.82;
    orbitRing2.rotation.y = t * 0.45;
    telePivot.rotation.y = 0.4 + Math.sin(t * 0.35) * 0.45;

    for (const fs of floatShards) {
      const ang = t * 0.55 + fs.phase;
      fs.mesh.position.set(Math.cos(ang) * 1.62, 1.38 + Math.sin(t * 1.8 + fs.phase) * 0.18, Math.sin(ang) * 1.62);
      fs.mesh.rotation.y = t * 1.4;
    }

    pad.ringMat.emissiveIntensity = active ? 2.2 : 1.0 + Math.sin(t * 2.0 + 1.2) * 0.22;
    pad.outerPulseMat.opacity = active ? 0.5 : 0.22 + Math.sin(t * 1.9 + 1.2) * 0.06;
  }

  return { group, update };
}

// ============================================================================
// 3. PROJECTS STATION — 6-WHEEL SCIENCE ROVER + LASER ARM + HOLO DATA CORE
// ============================================================================

export function createRoverStation(mats) {
  const group = new THREE.Group();
  const pad = createStationPad(mats, 0x82e4ff);
  group.add(pad.group);

  const roverLight = new THREE.PointLight(0x88dcff, 1.4, 6.5, 1.8);
  roverLight.position.set(0.6, 1.2, -0.4);
  group.add(roverLight);

  const rover = new THREE.Group();
  rover.position.set(-0.28, 0.14, 0.14);
  rover.rotation.y = 0.52;
  group.add(rover);

  // Armored pearl-white + gold-foil aerospace rover hull
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.34, 1.64), mats.suitWhite);
  chassis.position.y = 0.54;
  chassis.castShadow = true;
  rover.add(chassis);

  const foilCore = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.22, 1.24), mats.goldFoil);
  foilCore.position.y = 0.36;
  rover.add(foilCore);

  // 6 Detailed Grooved Wheels with Rocker-Bogie Titanium Struts
  const wheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.2, 18);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.TorusGeometry(0.18, 0.022, 8, 16);
  rimGeo.rotateY(Math.PI / 2);

  for (const side of [-1, 1]) {
    const bogieBar = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, 1.18), mats.titanium);
    bogieBar.position.set(side * 0.62, 0.42, 0);
    rover.add(bogieBar);

    for (const zOff of [-0.58, 0, 0.58]) {
      const w = new THREE.Mesh(wheelGeo, mats.carbon);
      w.position.set(side * 0.74, 0.24, zOff);
      w.castShadow = true;
      rover.add(w);

      const rim = new THREE.Mesh(rimGeo, mats.goldFoil);
      rim.position.set(side * 0.84, 0.24, zOff);
      rover.add(rim);

      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.26, 8), mats.titanium);
      strut.position.set(side * 0.66, 0.34, zOff);
      strut.rotation.z = side * 0.42;
      rover.add(strut);
    }
  }

  // Forward Translucent Glass Instrument Canopy
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(0.46, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.52),
    mats.domeGlass
  );
  canopy.scale.set(1.04, 0.88, 1.28);
  canopy.position.set(0, 0.71, 0.2);
  rover.add(canopy);

  // Articulated Stereo Camera Mast
  const mast = new THREE.Group();
  mast.position.set(0, 0.72, -0.32);
  rover.add(mast);

  const mastPole = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.056, 0.72, 10), mats.titanium);
  mastPole.position.y = 0.36;
  mast.add(mastPole);

  const sensorHead = new THREE.Group();
  sensorHead.position.y = 0.76;
  mast.add(sensorHead);

  const sensorBox = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.17, 0.24), mats.darkMetal);
  sensorHead.add(sensorBox);

  const lensL = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.06, 14), mats.glowCyan);
  lensL.rotation.x = Math.PI / 2;
  lensL.position.set(-0.09, 0, 0.12);
  sensorHead.add(lensL);

  const lensR = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.06, 14), mats.glowWarm);
  lensR.rotation.x = Math.PI / 2;
  lensR.position.set(0.1, 0, 0.12);
  sensorHead.add(lensR);

  // Twin Angled Photovoltaic Solar Wings (textured!)
  for (const s of [-1, 1]) {
    const wing = new THREE.Group();
    wing.position.set(s * 0.74, 0.82, -0.62);
    wing.rotation.set(-0.34, 0, -s * 0.2);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.035, 0.56), mats.titanium);
    wing.add(frame);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.042, 0.5), mats.solarPanel);
    wing.add(panel);
    rover.add(wing);
  }

  // Front Articulated Robotic Laser-Scanning Arm examining a glowing crystal!
  const armPivot = new THREE.Group();
  armPivot.position.set(0.38, 0.52, 0.8);
  rover.add(armPivot);
  const armSeg = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.03, 0.58, 8), mats.titanium);
  armSeg.rotation.x = Math.PI * 0.36;
  armSeg.position.set(0, -0.1, 0.25);
  armPivot.add(armSeg);

  const laserBeamMat = new THREE.MeshBasicMaterial({
    color: 0x62e6ff,
    transparent: true,
    opacity: 0.58,
    depthWrite: false
  });
  const laserBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.06, 0.42, 8), laserBeamMat);
  laserBeam.position.set(0, -0.34, 0.5);
  armPivot.add(laserBeam);

  // Dual front warm headlights
  for (const s of [-0.36, 0.36]) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), mats.glowWarm);
    lamp.position.set(s, 0.54, 0.84);
    rover.add(lamp);
  }

  // Hero Floating Holographic AI / Data Core Monolith beside the Rover!
  const holoLab = new THREE.Group();
  holoLab.position.set(1.1, 0.14, -0.68);
  group.add(holoLab);

  const labBase = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.46, 0.2, 8), mats.darkMetal);
  labBase.position.y = 0.1;
  holoLab.add(labBase);

  const glassTube = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 1.48, 8), mats.domeGlass);
  glassTube.position.y = 0.92;
  holoLab.add(glassTube);

  const dataCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), mats.glowCyan);
  dataCore.position.y = 0.96;
  holoLab.add(dataCore);

  const holoRingA = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.014, 8, 32), mats.glowCyan);
  holoRingA.position.y = 0.96;
  holoLab.add(holoRingA);

  const holoRingB = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.012, 8, 32), mats.goldFoil);
  holoRingB.position.y = 0.96;
  holoLab.add(holoRingB);

  function update(t, active) {
    sensorHead.rotation.y = Math.sin(t * 0.95) * 0.65;
    armPivot.rotation.y = Math.sin(t * 1.4) * 0.22;
    laserBeamMat.opacity = 0.32 + Math.abs(Math.sin(t * 5.2)) * 0.45;
    dataCore.rotation.y = t * 1.3;
    dataCore.rotation.x = t * 0.8;
    dataCore.position.y = 0.96 + Math.sin(t * 2.2) * 0.08;
    holoRingA.rotation.x = t * 1.1;
    holoRingA.rotation.y = t * 0.7;
    holoRingB.rotation.x = -t * 0.75;
    holoRingB.rotation.z = t * 0.9;
    pad.ringMat.emissiveIntensity = active ? 2.2 : 1.0 + Math.sin(t * 2.1 + 2.4) * 0.22;
    pad.outerPulseMat.opacity = active ? 0.5 : 0.22 + Math.sin(t * 2.0 + 2.4) * 0.06;
  }

  return { group, update };
}

// ============================================================================
// 4. CONTACT STATION — DEEP-SPACE TRANSCEIVER ARRAY & GLASS COMMS PAVILION
// ============================================================================

export function createCommsStation(mats) {
  const group = new THREE.Group();
  const pad = createStationPad(mats, 0x86d8ff);
  group.add(pad.group);

  const commsLight = new THREE.PointLight(0x88dcff, 1.45, 7.0, 1.8);
  commsLight.position.set(0, 1.8, 0);
  group.add(commsLight);

  // Heavy articulated gimbal pedestal with gold thermal cladding
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.68, 0.66, 20), mats.darkMetal);
  ped.position.y = 0.44;
  ped.castShadow = true;
  group.add(ped);

  const pedGold = new THREE.Mesh(new THREE.CylinderGeometry(0.49, 0.52, 0.16, 20), mats.goldFoil);
  pedGold.position.y = 0.66;
  group.add(pedGold);

  const azGroup = new THREE.Group();
  azGroup.position.y = 1.04;
  group.add(azGroup);

  const yoke = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.24, 0.36), mats.titanium);
  yoke.position.y = 0.12;
  azGroup.add(yoke);

  const dishPivot = new THREE.Group();
  dishPivot.position.y = 0.42;
  dishPivot.rotation.x = -0.56;
  azGroup.add(dishPivot);

  // Parabolic reflector dish + radial structural truss ribs
  const dishPts = [];
  for (let i = 0; i <= 14; i++) {
    const r = (i / 14) * 1.32;
    dishPts.push(new THREE.Vector2(r, r * r * 0.33));
  }
  const dish = new THREE.Mesh(
    new THREE.LatheGeometry(dishPts, 36),
    new THREE.MeshPhysicalMaterial({
      color: 0xeaf1fa,
      roughness: 0.22,
      metalness: 0.52,
      clearcoat: 0.8,
      side: THREE.DoubleSide
    })
  );
  dish.castShadow = true;
  dishPivot.add(dish);

  const dishRim = new THREE.Mesh(new THREE.TorusGeometry(1.32, 0.036, 10, 44), mats.titanium);
  dishRim.rotation.x = Math.PI / 2;
  dishRim.position.y = 1.32 * 1.32 * 0.33;
  dishPivot.add(dishRim);

  const dishGlowRing = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.024, 8, 36), mats.glowCyan);
  dishGlowRing.rotation.x = Math.PI / 2;
  dishGlowRing.position.y = 0.78 * 0.78 * 0.33 + 0.025;
  dishPivot.add(dishGlowRing);

  // Gold receiver hub + tripod struts + glowing glass plasma orb
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.14, 16), mats.goldFoil);
  hub.position.y = 0.08;
  dishPivot.add(hub);

  for (let i = 0; i < 3; i++) {
    const ang = (i * Math.PI * 2) / 3;
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 1.28, 8), mats.titanium);
    strut.position.set(Math.cos(ang) * 0.45, 0.82, Math.sin(ang) * 0.45);
    strut.lookAt(0, 1.42, 0);
    strut.rotateX(Math.PI / 2);
    dishPivot.add(strut);
  }

  const emitterOrb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 14), mats.glowCyan);
  emitterOrb.position.y = 1.42;
  dishPivot.add(emitterOrb);

  const emitterGlass = new THREE.Mesh(new THREE.SphereGeometry(0.24, 18, 14), mats.domeGlass);
  emitterGlass.position.y = 1.42;
  dishPivot.add(emitterGlass);

  // 3 Concentric Expanding Translucent Glass Signal Waves
  const pulseRings = [];
  for (let i = 0; i < 3; i++) {
    const pMat = new THREE.MeshBasicMaterial({
      color: 0x86e2ff,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const pRing = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.23, 32), pMat);
    pRing.rotation.x = -Math.PI / 2;
    pRing.position.y = 1.48;
    dishPivot.add(pRing);
    pulseRings.push({ mesh: pRing, mat: pMat, offset: i / 3 });
  }

  // Secondary Glass Comms Pavilion + Warm UTC+8 Beacon Spire beside the Dish
  const pavilion = new THREE.Group();
  pavilion.position.set(-1.18, 0.14, 0.84);
  group.add(pavilion);

  const pavBase = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.16, 16), mats.darkMetal);
  pavBase.position.y = 0.08;
  pavilion.add(pavBase);

  const pavGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.72, 16), mats.frostedGlass);
  pavGlass.position.y = 0.52;
  pavilion.add(pavGlass);

  const pavCore = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.56, 12), mats.glowWarm);
  pavCore.position.y = 0.52;
  pavilion.add(pavCore);

  const pavAnt = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.65, 8), mats.titanium);
  pavAnt.position.y = 1.18;
  pavilion.add(pavAnt);

  // Subtle vertical light beam rising into space
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0x7fd8ff,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const skyBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.34, 3.8, 16, 1, true), beamMat);
  skyBeam.position.set(0, 2.2, 0);
  group.add(skyBeam);

  function update(t, active) {
    azGroup.rotation.y = Math.sin(t * 0.35) * 0.68 + t * 0.14;
    for (const pr of pulseRings) {
      const p = (t * 0.62 + pr.offset) % 1;
      pr.mesh.position.y = 1.46 + p * 1.45;
      const sc = 0.7 + p * 3.6;
      pr.mesh.scale.set(sc, sc, 1);
      pr.mat.opacity = (1 - p) * (active ? 0.68 : 0.4);
    }
    beamMat.opacity = active ? 0.24 : 0.11 + Math.sin(t * 2.2) * 0.03;
    pad.ringMat.emissiveIntensity = active ? 2.2 : 1.0 + Math.sin(t * 2.0 + 3.6) * 0.22;
    pad.outerPulseMat.opacity = active ? 0.5 : 0.22 + Math.sin(t * 2.0 + 3.6) * 0.06;
  }

  return { group, update };
}

// ============================================================================
// HONG KONG BAUHINIA FLAG MONUMENT (SPOTLIT PLAZA + WAVING SILK CLOTH)
// ============================================================================

export function createHKFlag(mats) {
  const group = new THREE.Group();

  // Multi-tier ceremonial titanium + frosted glass plinth
  const base1 = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.56, 0.12, 20), mats.darkMetal);
  base1.position.y = 0.06;
  group.add(base1);

  const baseGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.44, 0.05, 20), mats.frostedGlass);
  baseGlass.position.y = 0.14;
  group.add(baseGlass);

  const baseGlow = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.024, 8, 28), mats.glowWarm);
  baseGlow.rotation.x = Math.PI / 2;
  baseGlow.position.y = 0.16;
  group.add(baseGlow);

  // Subtle uplight illuminating the crimson Bauhinia flag!
  const flagLight = new THREE.PointLight(0xffe6cc, 1.15, 4.5, 1.8);
  flagLight.position.set(0.6, 1.5, 0.55);
  group.add(flagLight);

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.046, 2.52, 12), mats.titanium);
  pole.position.y = 1.32;
  pole.castShadow = true;
  group.add(pole);

  // Gold & frosted glass finial orb
  const finialRing = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.014, 8, 20), mats.goldFoil);
  finialRing.position.y = 2.62;
  finialRing.rotation.x = Math.PI / 3;
  group.add(finialRing);

  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 14), mats.frostedGlass);
  finial.position.y = 2.62;
  group.add(finial);
  const finialCore = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), mats.glowWarm);
  finialCore.position.y = 2.62;
  group.add(finialCore);

  // Horizontal lunar spar
  const spar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.46, 8), mats.titanium);
  spar.rotation.z = Math.PI / 2;
  spar.position.set(0.73, 2.44, 0);
  group.add(spar);

  // Subdivided waving Hong Kong Bauhinia Flag cloth
  const flagW = 1.38;
  const flagH = 0.92;
  const flagGeo = new THREE.PlaneGeometry(flagW, flagH, 18, 12);
  flagGeo.translate(flagW / 2 + 0.035, 0, 0);
  const flagTex = makeHKFlagTexture();
  const flagMat = new THREE.MeshStandardMaterial({
    map: flagTex,
    emissiveMap: flagTex,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.24,
    roughness: 0.46,
    metalness: 0.04,
    side: THREE.DoubleSide
  });
  const flagMesh = new THREE.Mesh(flagGeo, flagMat);
  flagMesh.position.y = 1.96;
  flagMesh.castShadow = true;
  group.add(flagMesh);

  const posAttr = flagGeo.attributes.position;
  const baseX = new Float32Array(posAttr.count);
  const baseY = new Float32Array(posAttr.count);
  for (let i = 0; i < posAttr.count; i++) {
    baseX[i] = posAttr.getX(i);
    baseY[i] = posAttr.getY(i);
  }

  function update(t) {
    finialRing.rotation.y = t * 1.1;
    for (let i = 0; i < posAttr.count; i++) {
      const x = baseX[i];
      const y = baseY[i];
      const dist = Math.max(0, x - 0.035) / flagW;
      const wave =
        Math.sin(dist * 5.4 - t * 3.0) * 0.072 * dist +
        Math.cos(dist * 3.2 + y * 2.5 - t * 2.2) * 0.028 * dist;
      posAttr.setZ(i, wave);
    }
    posAttr.needsUpdate = true;
    flagGeo.computeVertexNormals();
  }

  return { group, update };
}

// ============================================================================
// CRYSTALS, GLASS TERRARIUMS, PATH LAMPS, MOON ROCKS & ORBITAL SATELLITES
// ============================================================================

export function createCrystalCluster(mats, colorHex = 0x7ce2ff, scale = 1.0) {
  const group = new THREE.Group();
  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.42,
    roughness: 0.06,
    metalness: 0.1,
    transparent: true,
    opacity: 0.58,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04
  });

  const shards = [
    { x: 0, z: 0, r: 0.15, h: 0.96, rx: 0.06, rz: -0.05 },
    { x: 0.18, z: 0.09, r: 0.11, h: 0.68, rx: 0.24, rz: -0.3 },
    { x: -0.16, z: 0.12, r: 0.1, h: 0.58, rx: 0.26, rz: 0.28 },
    { x: -0.07, z: -0.17, r: 0.09, h: 0.5, rx: -0.3, rz: 0.14 },
    { x: 0.11, z: -0.14, r: 0.075, h: 0.4, rx: -0.22, rz: -0.26 }
  ];

  for (const s of shards) {
    const mesh = new THREE.Mesh(new THREE.ConeGeometry(s.r, s.h, 6), crystalMat);
    mesh.position.set(s.x, s.h * 0.44, s.z);
    mesh.rotation.set(s.rx, s.x * 4, s.rz);
    group.add(mesh);
  }

  const base = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), mats.darkMetal);
  base.scale.set(1.25, 0.42, 1.25);
  base.position.y = 0.05;
  group.add(base);

  group.scale.setScalar(scale);
  return group;
}

export function createGlassTerrarium(mats, scale = 1.0) {
  const group = new THREE.Group();

  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.42, 0.18, 18), mats.titanium);
  pot.position.y = 0.09;
  group.add(pot);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.02, 8, 22), mats.goldFoil);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.18;
  group.add(rim);

  const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.04, 16), mats.carbon);
  soil.position.y = 0.18;
  group.add(soil);

  // Bioluminescent stylized alien botanical fronds + glowing blossom buds
  for (let i = 0; i < 5; i++) {
    const ang = (i * Math.PI * 2) / 5 + 0.3;
    const h = 0.24 + (i % 2) * 0.12;
    const stem = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, h, 6, 8), mats.glowMint);
    stem.position.set(Math.cos(ang) * 0.09, 0.34 + (i % 2) * 0.05, Math.sin(ang) * 0.09);
    stem.rotation.set(Math.sin(ang) * 0.36, 0, -Math.cos(ang) * 0.36);
    group.add(stem);

    const bud = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 8), mats.glowIce);
    bud.position.set(Math.cos(ang) * 0.16, 0.46 + (i % 2) * 0.1, Math.sin(ang) * 0.16);
    group.add(bud);
  }

  const cloche = new THREE.Mesh(new THREE.CapsuleGeometry(0.33, 0.28, 12, 20), mats.domeGlass);
  cloche.position.y = 0.42;
  group.add(cloche);

  group.scale.setScalar(scale);
  return group;
}

export function createGlassLamp(mats, warm = false) {
  const group = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.17, 0.09, 12), mats.darkMetal);
  base.position.y = 0.045;
  group.add(base);

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.034, 0.84, 8), mats.titanium);
  stem.position.y = 0.48;
  group.add(stem);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.012, 8, 16), mats.goldFoil);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.86;
  group.add(collar);

  const core = new THREE.Mesh(new THREE.SphereGeometry(0.082, 12, 10), warm ? mats.glowWarm : mats.glowCyan);
  core.position.y = 0.98;
  group.add(core);

  const shade = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), mats.frostedGlass);
  shade.position.y = 0.98;
  group.add(shade);

  return group;
}

export function createMoonRock(mats, seed, scale = 1.0) {
  const rand = mulberry32(seed);
  const geo = new THREE.IcosahedronGeometry(0.46, 1);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = 0.72 + rand() * 0.52;
    v.multiplyScalar(n);
    if (v.y < 0) v.y *= 0.44;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, rand() > 0.42 ? mats.rock : mats.rockLight);
  mesh.scale.set(scale * (0.9 + rand() * 0.4), scale * (0.58 + rand() * 0.36), scale * (0.9 + rand() * 0.4));
  mesh.position.y = 0.08 * scale;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// ============================================================================
// ORBITING MINIATURE GLASS SATELLITES & LOW-ORBIT RING
// ============================================================================

export function createOrbitalRingSystem(planetRadius, mats) {
  const group = new THREE.Group();

  // Ultra-delicate tilted orbital telemetry ring & 2 miniature solar-winged glass satellites
  const orbitR = planetRadius + 4.2;

  const trackMat = new THREE.MeshBasicMaterial({
    color: 0x8cd8ff,
    transparent: true,
    opacity: 0.12,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const track = new THREE.Mesh(new THREE.RingGeometry(orbitR - 0.03, orbitR + 0.03, 96), trackMat);
  track.rotation.x = Math.PI * 0.44;
  track.rotation.y = 0.32;
  group.add(track);

  function makeSatellite() {
    const sat = new THREE.Group();
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), mats.goldFoil);
    sat.add(core);
    const glassShell = new THREE.Mesh(new THREE.SphereGeometry(0.29, 14, 10), mats.domeGlass);
    sat.add(glassShell);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), mats.glowCyan);
    beacon.position.y = 0.28;
    sat.add(beacon);

    for (const s of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.025, 0.28), mats.solarPanel);
      wing.position.x = s * 0.62;
      sat.add(wing);
    }
    return sat;
  }

  const sat1 = makeSatellite();
  const sat2 = makeSatellite();
  sat2.scale.setScalar(0.75);
  group.add(sat1, sat2);

  // Orbit plane basis matching `track`
  const qPlane = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI * 0.44, 0.32, 0));
  const qPlane2 = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI * 0.38, -0.5, 0.4));

  function update(t) {
    const a1 = t * 0.22;
    sat1.position.set(Math.cos(a1) * orbitR, Math.sin(a1) * orbitR, 0).applyQuaternion(qPlane);
    sat1.lookAt(0, 0, 0);

    const a2 = -t * 0.16 + 2.1;
    const r2 = planetRadius + 5.1;
    sat2.position.set(Math.cos(a2) * r2, Math.sin(a2) * r2, 0).applyQuaternion(qPlane2);
    sat2.lookAt(0, 0, 0);
  }

  return { group, update };
}

// ============================================================================
// DEEP SPACE COSMOS (MILKY WAY NEBULA, 3-TIER STARS, SHOOTING STARS, PLANETS)
// ============================================================================

export function createSpaceBackdrop() {
  const group = new THREE.Group();

  // 1. 360° Deep-Space Nebula & Milky Way Sky Dome
  const skyGeo = new THREE.SphereGeometry(200, 40, 28);
  const skyMat = new THREE.MeshBasicMaterial({
    map: makeNebulaSkyTexture(),
    side: THREE.BackSide,
    depthWrite: false
  });
  group.add(new THREE.Mesh(skyGeo, skyMat));

  // 2. Pin-Sharp 3D Starfield + Hero Flare Stars
  const rand = mulberry32(8889);
  function buildStarLayer(count, size, useFlare) {
    const pos = new Float32Array(count * 3);
    const cols = new Float32Array(count * 3);
    const palette = [
      new THREE.Color(0xffffff),
      new THREE.Color(0xd8eeff),
      new THREE.Color(0x9fd6ff),
      new THREE.Color(0xffe9c8)
    ];
    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const s = Math.sqrt(Math.max(0, 1 - u * u));
      const r = 98 + rand() * 78;
      pos[i * 3] = s * Math.cos(phi) * r;
      pos[i * 3 + 1] = u * r;
      pos[i * 3 + 2] = s * Math.sin(phi) * r;

      const c = palette[Math.floor(rand() * palette.length)];
      const lum = 0.6 + rand() * 0.4;
      cols[i * 3] = c.r * lum;
      cols[i * 3 + 1] = c.g * lum;
      cols[i * 3 + 2] = c.b * lum;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const m = new THREE.PointsMaterial({
      size,
      map: makeStarSpriteTexture(useFlare),
      vertexColors: true,
      transparent: true,
      opacity: useFlare ? 0.95 : 0.88,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true
    });
    return new THREE.Points(g, m);
  }

  const dustStars = buildStarLayer(2600, 1.5, false);
  const heroStars = buildStarLayer(220, 4.2, true);
  group.add(dustStars, heroStars);

  // 3. Animated Shooting Star / Meteor Streak in Deep Space
  const meteorGeo = new THREE.CylinderGeometry(0.02, 0.14, 7.5, 6);
  meteorGeo.rotateZ(Math.PI / 2);
  const meteorMat = new THREE.MeshBasicMaterial({
    color: 0xdaf4ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const meteor = new THREE.Mesh(meteorGeo, meteorMat);
  group.add(meteor);

  // 4. Hero Ringed Gas Giant with Atmospheric Rim Glow + Multi-Band Rings
  const ringedSystem = new THREE.Group();
  ringedSystem.position.set(-40, -25, -48);
  group.add(ringedSystem);

  const giantTex = makeGasGiantTexture();
  const giant = new THREE.Mesh(
    new THREE.SphereGeometry(8.2, 32, 24),
    new THREE.MeshStandardMaterial({
      map: giantTex,
      emissiveMap: giantTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.32,
      roughness: 0.68,
      metalness: 0.05
    })
  );
  ringedSystem.add(giant);

  // Subtle gas giant rim atmosphere halo
  const giantHalo = new THREE.Mesh(
    new THREE.SphereGeometry(9.0, 28, 20),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      uniforms: { uColor: { value: new THREE.Color(0x98d6ff) } },
      vertexShader: `
        varying vec3 vN; varying vec3 vV;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor; varying vec3 vN; varying vec3 vV;
        void main() {
          float g = pow(max(0.0, dot(-vN, vV)), 3.2) * 0.45;
          gl_FragColor = vec4(uColor, g);
        }
      `
    })
  );
  ringedSystem.add(giantHalo);

  // Multi-band translucent planetary rings
  const ringTex = makeRingTexture();
  const ringGeo = new THREE.RingGeometry(10.6, 19.2, 64);
  const rPos = ringGeo.attributes.position;
  const rUv = ringGeo.attributes.uv;
  for (let i = 0; i < rPos.count; i++) {
    const x = rPos.getX(i);
    const y = rPos.getY(i);
    const rad = Math.sqrt(x * x + y * y);
    rUv.setXY(i, (rad - 10.6) / (19.2 - 10.6), 0.5);
  }
  const rings = new THREE.Mesh(
    ringGeo,
    new THREE.MeshStandardMaterial({
      map: ringTex,
      emissiveMap: ringTex,
      emissive: new THREE.Color(0xe0f0ff),
      emissiveIntensity: 0.44,
      transparent: true,
      opacity: 0.94,
      roughness: 0.48,
      metalness: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  rings.rotation.set(Math.PI * 0.24, 0.28, -0.22);
  ringedSystem.add(rings);

  // 5. Cratered Distant Icy Moon (upper-right sky)
  const icyTex = makeCraterMoonTexture('#9cbdd9', 'rgba(34,58,86,0.45)', 'rgba(232,246,255,0.45)', 303);
  const icyMoon = new THREE.Mesh(
    new THREE.SphereGeometry(4.2, 26, 20),
    new THREE.MeshStandardMaterial({
      map: icyTex,
      emissiveMap: icyTex,
      emissive: new THREE.Color(0xb8dcff),
      emissiveIntensity: 0.28,
      roughness: 0.7
    })
  );
  icyMoon.position.set(27, -23, -55);
  group.add(icyMoon);

  // 6. Distant Golden-Amber Exoplanet (far hemisphere sky)
  const warmTex = makeCraterMoonTexture('#c98e6a', 'rgba(84,42,26,0.42)', 'rgba(255,222,188,0.38)', 707);
  const warmPlanet = new THREE.Mesh(
    new THREE.SphereGeometry(7.2, 28, 22),
    new THREE.MeshStandardMaterial({
      map: warmTex,
      emissiveMap: warmTex,
      emissive: new THREE.Color(0xffcca0),
      emissiveIntensity: 0.3,
      roughness: 0.74
    })
  );
  warmPlanet.position.set(42, 32, 48);
  group.add(warmPlanet);

  // Tiny shepherd moon orbiting the ringed gas giant
  const tinyMoon = new THREE.Mesh(
    new THREE.SphereGeometry(1.15, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0xe2f0ff, emissive: 0x6288a8, emissiveIntensity: 0.3, roughness: 0.6 })
  );
  ringedSystem.add(tinyMoon);

  function update(t) {
    giant.rotation.y = t * 0.032;
    icyMoon.rotation.y = -t * 0.045;
    warmPlanet.rotation.y = t * 0.028;
    tinyMoon.position.set(Math.cos(t * 0.2) * 15.2, Math.sin(t * 0.2) * 2.2, Math.sin(t * 0.2) * 15.2);
    dustStars.rotation.y = t * 0.0022;
    heroStars.rotation.y = t * 0.0022;

    // Periodic graceful meteor streak across deep space
    const cycle = t % 7.5;
    if (cycle < 1.1) {
      const p = cycle / 1.1;
      meteor.position.set(-48 + p * 86, 26 - p * 34, -74);
      meteor.rotation.z = -0.38;
      meteorMat.opacity = Math.sin(p * Math.PI) * 0.82;
    } else {
      meteorMat.opacity = 0;
    }
  }

  return { group, update };
}

// ============================================================================
// UTILITY: ORIENT OBJECT FLUSH ON SPHERE SURFACE
// ============================================================================

export function placeOnSphere(obj, dir, surfaceRadius, yaw = 0, sinkOffset = 0) {
  const n = dir.clone().normalize();
  obj.position.copy(n).multiplyScalar(surfaceRadius - sinkOffset);
  const qAlign = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
  const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  obj.quaternion.copy(qAlign).multiply(qYaw);
}
