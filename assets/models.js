import * as THREE from '../vendor/three.module.js';

// Deterministic PRNG (Mulberry32) so planet, craters, rocks, and stars are reproducible.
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

// ---------- Procedural Textures ----------

function makeRegolithTextures() {
  const size = 512;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const actx = albedoCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d');

  const rand = mulberry32(4207);

  actx.fillStyle = '#c9d2de';
  actx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  // Broad tonal maria mottling (tile-wrapped)
  for (let i = 0; i < 140; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 18 + rand() * 58;
    const dark = rand() > 0.45;
    const alpha = 0.04 + rand() * 0.08;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const cx = x + ox * size;
        const cy = y + oy * size;
        const g = actx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
        g.addColorStop(0, dark ? `rgba(72,82,98,${alpha})` : `rgba(235,242,250,${alpha})`);
        g.addColorStop(1, 'rgba(180,190,204,0)');
        actx.fillStyle = g;
        actx.beginPath();
        actx.arc(cx, cy, r, 0, Math.PI * 2);
        actx.fill();
      }
    }
  }

  // Micro impact dimples for tactile lunar dust
  for (let i = 0; i < 240; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 2 + rand() * 11;
    const strength = 0.08 + rand() * 0.16;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const cx = x + ox * size;
        const cy = y + oy * size;
        const bg = bctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        bg.addColorStop(0, `rgba(20,20,20,${strength})`);
        bg.addColorStop(0.7, `rgba(45,45,45,${strength * 0.7})`);
        bg.addColorStop(0.88, `rgba(235,235,235,${strength * 0.85})`);
        bg.addColorStop(1, 'rgba(128,128,128,0)');
        bctx.fillStyle = bg;
        bctx.beginPath();
        bctx.arc(cx, cy, r, 0, Math.PI * 2);
        bctx.fill();
      }
    }
  }

  // Fine mineral grain
  const img = bctx.getImageData(0, 0, size, size);
  const data = img.data;
  for (let i = 0; i < data.length; i += 4) {
    const n = (rand() - 0.5) * 26;
    const v = Math.max(0, Math.min(255, data[i] + n));
    data[i] = data[i + 1] = data[i + 2] = v;
  }
  bctx.putImageData(img, 0, 0);

  const albedoTex = new THREE.CanvasTexture(albedoCanvas);
  albedoTex.wrapS = albedoTex.wrapT = THREE.RepeatWrapping;
  albedoTex.repeat.set(4, 4);
  albedoTex.colorSpace = THREE.SRGBColorSpace;

  const bumpTex = new THREE.CanvasTexture(bumpCanvas);
  bumpTex.wrapS = bumpTex.wrapT = THREE.RepeatWrapping;
  bumpTex.repeat.set(4, 4);

  return { albedoTex, bumpTex };
}

function makeHKFlagTexture() {
  const w = 512;
  const h = 342;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Official Hong Kong crimson red field
  ctx.fillStyle = '#de2910';
  ctx.fillRect(0, 0, w, h);

  // Subtle woven fabric sheen
  const sheen = ctx.createLinearGradient(0, 0, w, h);
  sheen.addColorStop(0, 'rgba(255,255,255,0.08)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  // Five-petal white Bauhinia blakeana flower centered at (w/2, h/2)
  const cx = w * 0.5;
  const cy = h * 0.5;
  const scale = h * 0.305;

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

    // Graceful curved Bauhinia petal
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(
      -scale * 0.38, -scale * 0.24,
      -scale * 0.44, -scale * 0.78,
      scale * 0.08, -scale * 1.0
    );
    ctx.bezierCurveTo(
      scale * 0.42, -scale * 0.92,
      scale * 0.34, -scale * 0.48,
      scale * 0.12, -scale * 0.34
    );
    ctx.bezierCurveTo(
      scale * 0.22, -scale * 0.16,
      scale * 0.1, -scale * 0.04,
      0, 0
    );
    ctx.closePath();
    ctx.fill();

    // Red curved stamen midrib
    ctx.strokeStyle = '#de2910';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-scale * 0.02, -scale * 0.06);
    ctx.quadraticCurveTo(-scale * 0.16, -scale * 0.36, -scale * 0.02, -scale * 0.54);
    ctx.stroke();

    // Red 5-pointed star inside petal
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
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(991);

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#1f2e42');
  grad.addColorStop(0.16, '#39516b');
  grad.addColorStop(0.28, '#8fa6bd');
  grad.addColorStop(0.42, '#c8c4bc');
  grad.addColorStop(0.52, '#a78f7b');
  grad.addColorStop(0.64, '#d3d7de');
  grad.addColorStop(0.78, '#536c87');
  grad.addColorStop(0.9, '#2b3d54');
  grad.addColorStop(1.0, '#182436');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle zonal atmospheric bands
  for (let i = 0; i < 42; i++) {
    const y = rand() * h;
    const bandH = 2 + rand() * 8;
    const bright = rand() > 0.5;
    ctx.fillStyle = bright
      ? `rgba(235, 244, 255, ${0.04 + rand() * 0.09})`
      : `rgba(18, 28, 44, ${0.05 + rand() * 0.11})`;
    ctx.fillRect(0, y, w, bandH);
  }

  // Soft storm oval
  const sg = ctx.createRadialGradient(w * 0.64, h * 0.56, 3, w * 0.64, h * 0.56, 26);
  sg.addColorStop(0, 'rgba(236, 206, 180, 0.55)');
  sg.addColorStop(0.6, 'rgba(184, 146, 122, 0.25)');
  sg.addColorStop(1, 'rgba(184, 146, 122, 0)');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.ellipse(w * 0.64, h * 0.56, 28, 12, 0, 0, Math.PI * 2);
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
  const rand = mulberry32(733);

  for (let x = 0; x < size; x++) {
    const t = x / size;
    // Fade inner and outer edges + Cassini-style gap
    let alpha = Math.sin(t * Math.PI);
    alpha *= 0.45 + 0.55 * Math.sin(t * 28.0) * 0.5 + 0.35;
    if (t > 0.58 && t < 0.66) alpha *= 0.12;
    if (t < 0.08 || t > 0.94) alpha *= 0.15;
    alpha = Math.max(0, Math.min(0.85, alpha * (0.65 + rand() * 0.35)));

    const r = Math.round(188 + t * 32);
    const g = Math.round(205 + t * 24);
    const b = Math.round(224 + t * 20);
    ctx.fillStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
    ctx.fillRect(x, 0, 1, 16);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeStarSpriteTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, 'rgba(235,246,255,0.88)');
  g.addColorStop(0.52, 'rgba(180,215,255,0.24)');
  g.addColorStop(1, 'rgba(180,215,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------- Procedural Glass/Studio Environment Map ----------

export function createGlassEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x070d18);

  // Soft studio/celestial light cards for crisp reflections on glass domes, visor & crystals
  const panels = [
    { pos: [14, 16, 12], scale: [14, 9, 1], color: 0xffffff, intensity: 3.2 },
    { pos: [-16, 10, -10], scale: [16, 8, 1], color: 0x7fd2ff, intensity: 2.2 },
    { pos: [0, -16, 8], scale: [18, 10, 1], color: 0x264466, intensity: 1.3 },
    { pos: [12, -4, -15], scale: [10, 10, 1], color: 0xffe4c4, intensity: 1.6 },
    { pos: [-10, 18, 14], scale: [12, 6, 1], color: 0xb8e6ff, intensity: 2.4 }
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

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  planeGeo.dispose();
  return rt.texture;
}

// ---------- Shared Material Library ----------

export function createMaterialLibrary() {
  const regolith = makeRegolithTextures();

  return {
    regolithTextures: regolith,
    // Sleek pearl-ceramic & aerospace metals
    suitWhite: new THREE.MeshPhysicalMaterial({
      color: 0xeef3f9,
      roughness: 0.34,
      metalness: 0.08,
      clearcoat: 0.45,
      clearcoatRoughness: 0.28
    }),
    titanium: new THREE.MeshStandardMaterial({
      color: 0x9aa8ba,
      roughness: 0.32,
      metalness: 0.78
    }),
    darkMetal: new THREE.MeshStandardMaterial({
      color: 0x222c3b,
      roughness: 0.42,
      metalness: 0.72
    }),
    carbon: new THREE.MeshStandardMaterial({
      color: 0x151c27,
      roughness: 0.56,
      metalness: 0.35
    }),
    solarPanel: new THREE.MeshPhysicalMaterial({
      color: 0x132b48,
      roughness: 0.14,
      metalness: 0.55,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08
    }),
    // Signature translucent architectural glass
    domeGlass: new THREE.MeshPhysicalMaterial({
      color: 0xd6f0ff,
      roughness: 0.07,
      metalness: 0.08,
      transparent: true,
      opacity: 0.32,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      reflectivity: 1.0,
      depthWrite: false,
      side: THREE.FrontSide
    }),
    frostedGlass: new THREE.MeshPhysicalMaterial({
      color: 0xe4f3ff,
      roughness: 0.26,
      metalness: 0.06,
      transparent: true,
      opacity: 0.48,
      clearcoat: 0.9,
      clearcoatRoughness: 0.18,
      depthWrite: false
    }),
    visorGlass: new THREE.MeshPhysicalMaterial({
      color: 0x15273d,
      emissive: 0x164468,
      emissiveIntensity: 0.35,
      roughness: 0.05,
      metalness: 0.75,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      reflectivity: 1.0
    }),
    glowCyan: new THREE.MeshStandardMaterial({
      color: 0xc2f2ff,
      emissive: 0x67d8ff,
      emissiveIntensity: 1.35,
      roughness: 0.18,
      metalness: 0.1
    }),
    glowWarm: new THREE.MeshStandardMaterial({
      color: 0xfff0d8,
      emissive: 0xffc67d,
      emissiveIntensity: 1.25,
      roughness: 0.22,
      metalness: 0.1
    }),
    glowIce: new THREE.MeshStandardMaterial({
      color: 0xe2f7ff,
      emissive: 0x9ce2ff,
      emissiveIntensity: 1.15,
      roughness: 0.15,
      metalness: 0.1
    }),
    rock: new THREE.MeshStandardMaterial({
      color: 0x7c8798,
      roughness: 0.88,
      metalness: 0.08,
      flatShading: true
    }),
    rockLight: new THREE.MeshStandardMaterial({
      color: 0x98a4b5,
      roughness: 0.84,
      metalness: 0.06,
      flatShading: true
    })
  };
}

// ---------- Spherical Planetoid with Craters & Terrain ----------

export function createPlanetoid(radius, flattenDirs, mats) {
  const rand = mulberry32(202507);

  // Generate 26 impact craters well away from flattened station pads & spawn pole
  const craters = [];
  let attempts = 0;
  while (craters.length < 26 && attempts < 500) {
    attempts++;
    const u = rand() * 2 - 1;
    const phi = rand() * Math.PI * 2;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    const dir = new THREE.Vector3(s * Math.cos(phi), u, s * Math.sin(phi)).normalize();
    const angRadius = 0.09 + rand() * 0.18;

    let blocked = false;
    for (const fz of flattenDirs) {
      if (dir.angleTo(fz.dir) < fz.radius + angRadius + 0.08) {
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
      depth: 0.18 + angRadius * 1.45,
      rimHeight: 0.055 + angRadius * 0.42
    });
  }

  function getSurfaceRadius(dir) {
    const x = dir.x;
    const y = dir.y;
    const z = dir.z;

    // Gentle multi-harmonic planetary undulation
    let h =
      0.11 * Math.sin(x * 3.8 + y * 2.1) * Math.cos(z * 3.4) +
      0.065 * Math.cos(x * 7.2 - z * 6.4 + y * 5.1) +
      0.032 * Math.sin(y * 11.5 + x * 9.3 - z * 8.2);

    // Sculpt impact craters (smooth bowl + raised ejecta rim)
    for (let i = 0; i < craters.length; i++) {
      const c = craters[i];
      const dot = Math.max(-1, Math.min(1, x * c.dir.x + y * c.dir.y + z * c.dir.z));
      const ang = Math.acos(dot);
      if (ang < c.angRadius * 1.45) {
        const t = ang / c.angRadius;
        if (t < 1.0) {
          // Parabolic crater bowl
          const bowl = (t * t - 1.0) * c.depth;
          // Smooth inner rim blend
          const rim = Math.pow(t, 4) * c.rimHeight;
          h += bowl + rim;
        } else {
          // Outer ejecta slope decaying to 0 at t = 1.45
          const k = (t - 1.0) / 0.45;
          const ease = (1 - k) * (1 - k);
          h += ease * c.rimHeight;
        }
      }
    }

    // Smoothly level pads under stations and spawn plaza
    let flattenWeight = 0;
    for (let i = 0; i < flattenDirs.length; i++) {
      const fz = flattenDirs[i];
      const dot = Math.max(-1, Math.min(1, x * fz.dir.x + y * fz.dir.y + z * fz.dir.z));
      const ang = Math.acos(dot);
      if (ang < fz.radius * 1.5) {
        const k = Math.max(0, Math.min(1, (ang - fz.radius * 0.55) / (fz.radius * 0.95)));
        const smooth = 1 - k * k * (3 - 2 * k);
        if (smooth > flattenWeight) flattenWeight = smooth;
      }
    }
    h *= 1 - flattenWeight * 0.92;

    return radius + h;
  }

  // Uniform icosahedron mesh (no polar pinching!) with analytical smooth vertex normals
  const geo = new THREE.IcosahedronGeometry(1, 4);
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

  const cHigh = new THREE.Color(0xc8d3e2);
  const cMid = new THREE.Color(0x95a3b6);
  const cLow = new THREE.Color(0x5a6679);
  const tmpCol = new THREE.Color();
  const eps = 0.008;

  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i).normalize();
    const r = getSurfaceRadius(v);
    p0.copy(v).multiplyScalar(r);
    posAttr.setXYZ(i, p0.x, p0.y, p0.z);

    // Compute smooth analytical normal via two tangent finite differences
    if (Math.abs(v.y) < 0.92) {
      t1.set(-v.z, 0, v.x).normalize();
    } else {
      t1.set(1, 0, 0).cross(v).normalize();
    }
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

    // Clean equirectangular UV
    const u = Math.atan2(v.z, v.x) / (Math.PI * 2) + 0.5;
    const vv = Math.asin(Math.max(-1, Math.min(1, v.y))) / Math.PI + 0.5;
    uvAttr.setXY(i, u, vv);

    const delta = r - radius;
    if (delta >= 0) {
      const t = Math.min(1, delta / 0.24);
      tmpCol.copy(cMid).lerp(cHigh, t);
    } else {
      const t = Math.min(1, -delta / 0.34);
      tmpCol.copy(cMid).lerp(cLow, t);
    }
    colors[i * 3] = tmpCol.r;
    colors[i * 3 + 1] = tmpCol.g;
    colors[i * 3 + 2] = tmpCol.b;
  }

  // Fix equirectangular UV seam per triangle (IcosahedronGeometry is non-indexed: 3 verts per tri)
  for (let i = 0; i < posAttr.count; i += 3) {
    const u0 = uvAttr.getX(i);
    const u1 = uvAttr.getX(i + 1);
    const u2 = uvAttr.getX(i + 2);
    const maxU = Math.max(u0, u1, u2);
    const minU = Math.min(u0, u1, u2);
    if (maxU - minU > 0.5) {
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
    bumpScale: 0.06,
    roughness: 0.86,
    metalness: 0.06
  });

  const planetMesh = new THREE.Mesh(geo, planetMat);
  planetMesh.receiveShadow = true;
  planetMesh.castShadow = false;

  // Seamless soft atmospheric limb glow (fades smoothly to 0 at outer edge — no hard ring!)
  const haloGeo = new THREE.SphereGeometry(radius * 1.11, 48, 36);
  const haloMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
    uniforms: {
      uColor: { value: new THREE.Color(0x88d4ff) }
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
        // Soft radial falloff peaking just past the planet limb and decaying cleanly to 0 at outer edge
        float glow = pow(ndv, 3.2) * 0.42;
        gl_FragColor = vec4(uColor, glow);
      }
    `
  });
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);

  const group = new THREE.Group();
  group.add(planetMesh);
  group.add(haloMesh);

  return { group, planetMesh, getSurfaceRadius, craters };
}

// ---------- Custom Astronaut (with Walk Animation) ----------

export function createAstronaut(mats) {
  const root = new THREE.Group();

  // Soft contact shadow disc on lunar ground
  const shadowGeo = new THREE.CircleGeometry(0.46, 24);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x05080f,
    transparent: true,
    opacity: 0.36,
    depthWrite: false
  });
  const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.015;
  root.add(shadowDisc);

  const bodyRig = new THREE.Group();
  root.add(bodyRig);

  // Legs (hip pivots)
  function buildLeg(side) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.145, 0.56, 0);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.22, 8, 12), mats.suitWhite);
    thigh.position.y = -0.17;
    thigh.castShadow = true;
    hip.add(thigh);

    const kneeRing = new THREE.Mesh(new THREE.TorusGeometry(0.102, 0.018, 8, 16), mats.darkMetal);
    kneeRing.rotation.x = Math.PI / 2;
    kneeRing.position.y = -0.29;
    hip.add(kneeRing);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.15, 0.32), mats.darkMetal);
    boot.position.set(0, -0.47, 0.045);
    boot.castShadow = true;
    hip.add(boot);

    const bootCap = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mats.titanium);
    bootCap.scale.set(0.95, 0.65, 1.35);
    bootCap.position.set(0, -0.42, 0.06);
    hip.add(bootCap);

    return hip;
  }

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);
  bodyRig.add(leftLeg, rightLeg);

  // Torso
  const torso = new THREE.Group();
  torso.position.y = 0.72;
  bodyRig.add(torso);

  const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.245, 0.28, 10, 18), mats.suitWhite);
  chest.scale.set(1.06, 1.0, 0.88);
  chest.position.y = 0.16;
  chest.castShadow = true;
  torso.add(chest);

  const waistBelt = new THREE.Mesh(new THREE.CylinderGeometry(0.248, 0.242, 0.08, 20), mats.darkMetal);
  waistBelt.position.y = -0.04;
  torso.add(waistBelt);

  // Front glass telemetry module on chest
  const chestBox = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.08), mats.darkMetal);
  chestBox.position.set(0, 0.2, 0.21);
  torso.add(chestBox);

  const chestGlass = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.095, 0.02), mats.frostedGlass);
  chestGlass.position.set(0, 0.2, 0.252);
  torso.add(chestGlass);

  const chestLed = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.025, 0.015), mats.glowCyan);
  chestLed.position.set(0, 0.21, 0.255);
  torso.add(chestLed);

  // Life-support backpack
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.44, 0.22), mats.suitWhite);
  pack.position.set(0, 0.22, -0.25);
  pack.castShadow = true;
  torso.add(pack);

  const packFrame = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.09, 0.24), mats.titanium);
  packFrame.position.set(0, 0.37, -0.25);
  torso.add(packFrame);

  const packStatus = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.02), mats.glowCyan);
  packStatus.position.set(0.11, 0.2, -0.362);
  torso.add(packStatus);

  // Whip antenna with glass tip
  const antPole = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.014, 0.42, 8), mats.titanium);
  antPole.position.set(-0.12, 0.62, -0.28);
  torso.add(antPole);
  const antTip = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), mats.glowCyan);
  antTip.position.set(-0.12, 0.84, -0.28);
  torso.add(antTip);

  // Neck collar
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.035, 10, 24), mats.titanium);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.43;
  torso.add(collar);

  // Helmet + curved reflective glass visor
  const head = new THREE.Group();
  head.position.set(0, 0.68, 0.01);
  torso.add(head);

  const helmetShell = new THREE.Mesh(new THREE.SphereGeometry(0.31, 24, 20), mats.suitWhite);
  helmetShell.castShadow = true;
  head.add(helmetShell);

  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(0.298, 24, 18, -Math.PI * 0.36, Math.PI * 0.72, Math.PI * 0.22, Math.PI * 0.56),
    mats.visorGlass
  );
  visor.position.set(0, 0.01, 0.045);
  visor.rotation.y = Math.PI / 2;
  head.add(visor);

  // Thin specular glass shield over visor for extra depth
  const visorGlaze = new THREE.Mesh(
    new THREE.SphereGeometry(0.308, 22, 16, -Math.PI * 0.35, Math.PI * 0.7, Math.PI * 0.23, Math.PI * 0.54),
    mats.domeGlass
  );
  visorGlaze.position.set(0, 0.01, 0.046);
  visorGlaze.rotation.y = Math.PI / 2;
  head.add(visorGlaze);

  // Subtle side ear-pod beacons
  for (const s of [-1, 1]) {
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 14), mats.titanium);
    pod.rotation.z = Math.PI / 2;
    pod.position.set(s * 0.305, 0, -0.02);
    head.add(pod);
  }

  // Arms (shoulder pivots)
  function buildArm(side) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.31, 0.34, 0);

    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.082, 0.22, 8, 12), mats.suitWhite);
    upper.position.set(side * 0.03, -0.16, 0);
    upper.rotation.z = side * 0.14;
    upper.castShadow = true;
    shoulder.add(upper);

    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.088, 12, 10), mats.darkMetal);
    glove.position.set(side * 0.06, -0.34, 0.03);
    shoulder.add(glove);

    return shoulder;
  }

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);
  torso.add(leftArm, rightArm);

  let walkPhase = 0;

  function animate(dt, speedRatio) {
    const moving = speedRatio > 0.04;
    if (moving) {
      walkPhase += dt * (6.8 + speedRatio * 4.4);
    } else {
      // Gently decay phase toward neutral standing pose
      walkPhase += dt * 1.4;
    }

    const swing = moving ? Math.sin(walkPhase) * 0.68 * Math.min(1, speedRatio * 1.35) : 0;
    const bob = moving ? Math.abs(Math.sin(walkPhase)) * 0.075 * Math.min(1, speedRatio) : Math.sin(walkPhase) * 0.014;

    leftLeg.rotation.x = THREE.MathUtils.lerp(leftLeg.rotation.x, swing, Math.min(1, dt * 16));
    rightLeg.rotation.x = THREE.MathUtils.lerp(rightLeg.rotation.x, -swing, Math.min(1, dt * 16));
    leftArm.rotation.x = THREE.MathUtils.lerp(leftArm.rotation.x, -swing * 0.78, Math.min(1, dt * 16));
    rightArm.rotation.x = THREE.MathUtils.lerp(rightArm.rotation.x, swing * 0.78, Math.min(1, dt * 16));

    bodyRig.position.y = THREE.MathUtils.lerp(bodyRig.position.y, bob, Math.min(1, dt * 14));
    torso.rotation.x = THREE.MathUtils.lerp(torso.rotation.x, moving ? 0.12 * speedRatio : 0, Math.min(1, dt * 10));
    torso.rotation.z = THREE.MathUtils.lerp(torso.rotation.z, moving ? Math.cos(walkPhase) * 0.045 * speedRatio : 0, Math.min(1, dt * 12));
    head.rotation.y = Math.sin(walkPhase * 0.45) * (moving ? 0.05 : 0.09);
  }

  return { group: root, animate };
}

// ---------- Station Landing Pad (Sleek Translucent Glass Ring) ----------

export function createStationPad(mats, accentHex) {
  const group = new THREE.Group();

  const rimBase = new THREE.Mesh(new THREE.TorusGeometry(1.78, 0.09, 10, 40), mats.darkMetal);
  rimBase.rotation.x = Math.PI / 2;
  rimBase.position.y = 0.06;
  group.add(rimBase);

  const glassDeck = new THREE.Mesh(new THREE.CylinderGeometry(1.74, 1.78, 0.05, 36), mats.domeGlass);
  glassDeck.position.y = 0.08;
  group.add(glassDeck);

  const ringMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 1.05,
    roughness: 0.18,
    metalness: 0.1,
    transparent: true,
    opacity: 0.9
  });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.78, 0.036, 10, 48), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.125;
  group.add(ring);

  const innerRing = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.016, 8, 40), mats.titanium);
  innerRing.rotation.x = Math.PI / 2;
  innerRing.position.y = 0.11;
  group.add(innerRing);

  const outerPulseMat = new THREE.MeshBasicMaterial({
    color: accentHex,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const outerPulse = new THREE.Mesh(new THREE.RingGeometry(1.94, 2.06, 48), outerPulseMat);
  outerPulse.rotation.x = -Math.PI / 2;
  outerPulse.position.y = 0.07;
  group.add(outerPulse);

  return { group, ringMat, outerPulse, outerPulseMat };
}

// ---------- 1. WORK Station: Sleek Rocket + Glass Launch Control ----------

export function createRocketStation(mats) {
  const group = new THREE.Group();
  const pad = createStationPad(mats, 0x7fd8ff);
  group.add(pad.group);

  // Rocket centered slightly offset so glass kiosk fits harmoniously
  const rocket = new THREE.Group();
  rocket.position.set(0, 0.24, -0.15);
  group.add(rocket);

  // Sleek aerodynamic rocket fuselage via LatheGeometry
  const pts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.36, 0.02),
    new THREE.Vector2(0.46, 0.35),
    new THREE.Vector2(0.56, 1.05),
    new THREE.Vector2(0.52, 1.85),
    new THREE.Vector2(0.36, 2.55),
    new THREE.Vector2(0.14, 3.05),
    new THREE.Vector2(0.0, 3.22)
  ];
  const hullGeo = new THREE.LatheGeometry(pts, 28);
  const hull = new THREE.Mesh(hullGeo, mats.suitWhite);
  hull.position.y = 0.52;
  hull.castShadow = true;
  rocket.add(hull);

  // Dark titanium structural band
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.545, 0.568, 0.28, 28), mats.darkMetal);
  band.position.y = 1.65;
  rocket.add(band);

  // Translucent curved glass viewport + glowing cabin interior
  const cabinBack = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 14), mats.glowCyan);
  cabinBack.position.set(0, 2.38, 0.26);
  rocket.add(cabinBack);

  const windowRing = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.036, 10, 24), mats.titanium);
  windowRing.position.set(0, 2.38, 0.43);
  windowRing.rotation.x = -0.18;
  rocket.add(windowRing);

  const windowGlass = new THREE.Mesh(new THREE.SphereGeometry(0.23, 18, 14), mats.domeGlass);
  windowGlass.scale.set(1, 1, 0.45);
  windowGlass.position.set(0, 2.38, 0.43);
  rocket.add(windowGlass);

  // 4 swept aerospace fins + landing pads
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(0.54, -0.45);
  finShape.lineTo(0.44, -0.58);
  finShape.lineTo(0.08, -0.35);
  finShape.lineTo(0, 0.55);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.07,
    bevelEnabled: true,
    bevelSize: 0.015,
    bevelThickness: 0.015,
    bevelSegments: 2
  });
  finGeo.translate(0, 0, -0.035);

  for (let i = 0; i < 4; i++) {
    const finWrap = new THREE.Group();
    finWrap.rotation.y = (i * Math.PI) / 2 + Math.PI / 4;
    const fin = new THREE.Mesh(finGeo, mats.titanium);
    fin.position.set(0.38, 0.58, 0);
    fin.castShadow = true;
    finWrap.add(fin);
    rocket.add(finWrap);
  }

  // Thruster nozzle + soft glowing engine core
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.36, 0.42, 20), mats.darkMetal);
  nozzle.position.y = 0.35;
  rocket.add(nozzle);

  const engineGlow = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.36, 18), mats.glowCyan);
  engineGlow.rotation.x = Math.PI;
  engineGlow.position.y = 0.16;
  rocket.add(engineGlow);

  // Mini glass control beacon beside the rocket
  const kiosk = new THREE.Group();
  kiosk.position.set(1.22, 0.14, 0.82);
  const kioskBase = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.24, 16), mats.darkMetal);
  kioskBase.position.y = 0.12;
  kiosk.add(kioskBase);
  const kioskDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    mats.domeGlass
  );
  kioskDome.position.y = 0.24;
  kiosk.add(kioskDome);
  const holoRing = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.016, 8, 24), mats.glowCyan);
  holoRing.position.y = 0.36;
  kiosk.add(holoRing);
  group.add(kiosk);

  function update(t, active) {
    holoRing.rotation.x = t * 1.1;
    holoRing.rotation.y = t * 1.6;
    engineGlow.scale.setScalar(0.92 + Math.sin(t * 5.2) * 0.08 + (active ? 0.12 : 0));
    pad.ringMat.emissiveIntensity = active ? 2.1 : 0.85 + Math.sin(t * 2.2) * 0.2;
    pad.outerPulseMat.opacity = active ? 0.46 : 0.18 + Math.sin(t * 2.0) * 0.06;
  }

  return { group, update };
}

// ---------- 2. EDUCATION Station: Architectural Glass Biodome Observatory ----------

export function createDomeStation(mats) {
  const group = new THREE.Group();
  const pad = createStationPad(mats, 0x9ce2ff);
  group.add(pad.group);

  // Sleek circular foundation plinth
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.56, 0.28, 24), mats.titanium);
  plinth.position.y = 0.24;
  plinth.castShadow = true;
  group.add(plinth);

  // Translucent signature glass dome
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1.38, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.52),
    mats.domeGlass
  );
  dome.position.y = 0.36;
  group.add(dome);

  // Structural anodized meridian ribs wrapping the glass dome
  for (let i = 0; i < 6; i++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(1.39, 0.022, 8, 32, Math.PI), mats.titanium);
    rib.position.y = 0.36;
    rib.rotation.y = (i * Math.PI) / 6;
    group.add(rib);
  }

  // Crown ring on top of dome
  const crown = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.025, 10, 24), mats.titanium);
  crown.rotation.x = Math.PI / 2;
  crown.position.y = 1.72;
  group.add(crown);

  // Interior glowing holographic planetary orrery visible right through the glass!
  const orrery = new THREE.Group();
  orrery.position.y = 0.88;
  group.add(orrery);

  const corePedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 0.42, 16), mats.darkMetal);
  corePedestal.position.y = -0.35;
  orrery.add(corePedestal);

  const holoGlobe = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 2), mats.glowIce);
  orrery.add(holoGlobe);

  const orbitRing1 = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.015, 8, 36), mats.glowCyan);
  orbitRing1.rotation.x = Math.PI / 3;
  orrery.add(orbitRing1);

  const orbitRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.012, 8, 36), mats.glowWarm);
  orbitRing2.rotation.x = -Math.PI / 4;
  orbitRing2.rotation.y = Math.PI / 5;
  orrery.add(orbitRing2);

  // Sleek arched glass airlock tunnel
  const airlock = new THREE.Group();
  airlock.position.set(0, 0.36, 1.38);
  const tunnel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.42, 0.72, 18, 1, false, 0, Math.PI),
    mats.frostedGlass
  );
  tunnel.rotation.z = Math.PI / 2;
  tunnel.rotation.y = Math.PI / 2;
  tunnel.position.y = 0.02;
  airlock.add(tunnel);

  const doorFrame = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.04, 10, 20, Math.PI), mats.titanium);
  doorFrame.position.z = 0.35;
  airlock.add(doorFrame);
  group.add(airlock);

  // Small translucent crystal accent beside dome
  const miniCrystal = createCrystalCluster(mats, 0x8be2ff, 0.55);
  miniCrystal.position.set(-1.35, 0.14, 0.95);
  group.add(miniCrystal);

  function update(t, active) {
    holoGlobe.rotation.y = t * 0.7;
    orbitRing1.rotation.z = t * 1.1;
    orbitRing2.rotation.z = -t * 0.75;
    orbitRing2.rotation.y = t * 0.45;
    pad.ringMat.emissiveIntensity = active ? 2.1 : 0.85 + Math.sin(t * 2.0 + 1.2) * 0.2;
    pad.outerPulseMat.opacity = active ? 0.46 : 0.18 + Math.sin(t * 1.9 + 1.2) * 0.06;
  }

  return { group, update };
}

// ---------- 3. PROJECTS Station: 6-Wheel Lunar Rover + Glass Data Pylon ----------

export function createRoverStation(mats) {
  const group = new THREE.Group();
  const pad = createStationPad(mats, 0xa8e0ff);
  group.add(pad.group);

  const rover = new THREE.Group();
  rover.position.set(-0.18, 0.14, 0.1);
  rover.rotation.y = 0.48;
  group.add(rover);

  // Chassis body
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.34, 1.58), mats.suitWhite);
  chassis.position.y = 0.52;
  chassis.castShadow = true;
  rover.add(chassis);

  const undertray = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.14, 1.44), mats.darkMetal);
  undertray.position.y = 0.32;
  rover.add(undertray);

  // 6 wheels with suspension struts
  const wheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.19, 18);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.21, 12);
  hubGeo.rotateZ(Math.PI / 2);

  for (const side of [-1, 1]) {
    for (const zOff of [-0.56, 0, 0.56]) {
      const w = new THREE.Mesh(wheelGeo, mats.carbon);
      w.position.set(side * 0.72, 0.24, zOff);
      w.castShadow = true;
      rover.add(w);

      const hub = new THREE.Mesh(hubGeo, mats.titanium);
      hub.position.set(side * 0.72, 0.24, zOff);
      rover.add(hub);

      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.32, 8), mats.titanium);
      strut.position.set(side * 0.58, 0.36, zOff);
      strut.rotation.z = side * 0.48;
      rover.add(strut);
    }
  }

  // Forward glass cockpit / sensor canopy
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(0.46, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.52),
    mats.domeGlass
  );
  canopy.scale.set(1.0, 0.86, 1.28);
  canopy.position.set(0, 0.68, 0.2);
  rover.add(canopy);

  // Scanning optical mast inside/above rear deck
  const mast = new THREE.Group();
  mast.position.set(0, 0.7, -0.35);
  rover.add(mast);

  const mastPole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 0.65, 10), mats.titanium);
  mastPole.position.y = 0.32;
  mast.add(mastPole);

  const sensorHead = new THREE.Group();
  sensorHead.position.y = 0.68;
  mast.add(sensorHead);

  const sensorBox = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 0.22), mats.darkMetal);
  sensorHead.add(sensorBox);

  const lensLeft = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 14), mats.glowCyan);
  lensLeft.rotation.x = Math.PI / 2;
  lensLeft.position.set(-0.08, 0, 0.11);
  sensorHead.add(lensLeft);

  const lensRight = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.06, 14), mats.glowWarm);
  lensRight.rotation.x = Math.PI / 2;
  lensRight.position.set(0.09, 0, 0.11);
  sensorHead.add(lensRight);

  // Angled sleek solar wing at back
  const solarFrame = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.04, 0.64), mats.titanium);
  solarFrame.position.set(0, 0.84, -0.68);
  solarFrame.rotation.x = -0.36;
  rover.add(solarFrame);

  const solarGlass = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.045, 0.56), mats.solarPanel);
  solarGlass.position.set(0, 0.85, -0.68);
  solarGlass.rotation.x = -0.36;
  rover.add(solarGlass);

  // Dual front glass headlights
  for (const s of [-0.34, 0.34]) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), mats.glowWarm);
    lamp.position.set(s, 0.52, 0.79);
    rover.add(lamp);
  }

  // Translucent glass data monolith beside rover
  const pylon = new THREE.Group();
  pylon.position.set(1.18, 0.14, -0.78);
  const pylonBase = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.18, 8), mats.darkMetal);
  pylonBase.position.y = 0.09;
  pylon.add(pylonBase);
  const pylonGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 1.38, 6), mats.frostedGlass);
  pylonGlass.position.y = 0.86;
  pylon.add(pylonGlass);
  const pylonCore = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.12, 8), mats.glowCyan);
  pylonCore.position.y = 0.86;
  pylon.add(pylonCore);
  group.add(pylon);

  function update(t, active) {
    sensorHead.rotation.y = Math.sin(t * 0.9) * 0.62;
    pylonCore.scale.y = 0.9 + Math.sin(t * 3.1) * 0.08;
    pad.ringMat.emissiveIntensity = active ? 2.1 : 0.85 + Math.sin(t * 2.1 + 2.4) * 0.2;
    pad.outerPulseMat.opacity = active ? 0.46 : 0.18 + Math.sin(t * 2.0 + 2.4) * 0.06;
  }

  return { group, update };
}

// ---------- 4. CONTACT Station: Deep-Space Radio Dish + Glass Comms Hub ----------

export function createCommsStation(mats) {
  const group = new THREE.Group();
  const pad = createStationPad(mats, 0x8ad4ff);
  group.add(pad.group);

  // Pedestal base
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.68, 0.62, 20), mats.darkMetal);
  ped.position.y = 0.42;
  ped.castShadow = true;
  group.add(ped);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.44, 0.34, 16), mats.titanium);
  collar.position.y = 0.86;
  group.add(collar);

  // Rotating azimuth assembly
  const azGroup = new THREE.Group();
  azGroup.position.y = 1.05;
  group.add(azGroup);

  const yoke = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.24, 0.34), mats.darkMetal);
  yoke.position.y = 0.12;
  azGroup.add(yoke);

  // Tilted parabolic dish
  const dishPivot = new THREE.Group();
  dishPivot.position.y = 0.38;
  dishPivot.rotation.x = -0.58;
  azGroup.add(dishPivot);

  const dishPts = [];
  for (let i = 0; i <= 14; i++) {
    const r = (i / 14) * 1.24;
    const y = r * r * 0.34;
    dishPts.push(new THREE.Vector2(r, y));
  }
  const dishGeo = new THREE.LatheGeometry(dishPts, 32);
  const dishMat = new THREE.MeshPhysicalMaterial({
    color: 0xe6edf6,
    roughness: 0.26,
    metalness: 0.45,
    clearcoat: 0.65,
    side: THREE.DoubleSide
  });
  const dish = new THREE.Mesh(dishGeo, dishMat);
  dish.castShadow = true;
  dishPivot.add(dish);

  const dishRim = new THREE.Mesh(new THREE.TorusGeometry(1.24, 0.032, 10, 40), mats.titanium);
  dishRim.rotation.x = Math.PI / 2;
  dishRim.position.y = 1.24 * 1.24 * 0.34;
  dishPivot.add(dishRim);

  // Translucent glass dish overlay ring
  const dishGlassRing = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.022, 8, 32), mats.glowCyan);
  dishGlassRing.rotation.x = Math.PI / 2;
  dishGlassRing.position.y = 0.72 * 0.72 * 0.34 + 0.02;
  dishPivot.add(dishGlassRing);

  // Tripod feed horn + glowing glass transmitter sphere
  for (let i = 0; i < 3; i++) {
    const ang = (i * Math.PI * 2) / 3;
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 1.18, 8), mats.titanium);
    strut.position.set(Math.cos(ang) * 0.42, 0.78, Math.sin(ang) * 0.42);
    strut.lookAt(0, 1.32, 0);
    strut.rotateX(Math.PI / 2);
    dishPivot.add(strut);
  }

  const emitterOrb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 14), mats.glowCyan);
  emitterOrb.position.y = 1.32;
  dishPivot.add(emitterOrb);

  const emitterGlass = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 14), mats.domeGlass);
  emitterGlass.position.y = 1.32;
  dishPivot.add(emitterGlass);

  // Animated expanding translucent glass signal rings
  const pulseRings = [];
  for (let i = 0; i < 2; i++) {
    const pMat = new THREE.MeshBasicMaterial({
      color: 0x8be2ff,
      transparent: true,
      opacity: 0.4,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const pRing = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.22, 28), pMat);
    pRing.rotation.x = -Math.PI / 2;
    pRing.position.y = 1.4;
    dishPivot.add(pRing);
    pulseRings.push({ mesh: pRing, mat: pMat, offset: i * 0.5 });
  }

  // Mini glass comms terminal at edge of pad
  const term = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.32, 0.44, 16), mats.frostedGlass);
  term.position.set(-1.26, 0.34, 0.85);
  group.add(term);

  function update(t, active) {
    azGroup.rotation.y = Math.sin(t * 0.35) * 0.65 + t * 0.12;
    for (const pr of pulseRings) {
      const p = (t * 0.55 + pr.offset) % 1;
      pr.mesh.position.y = 1.38 + p * 1.15;
      const sc = 0.7 + p * 3.2;
      pr.mesh.scale.set(sc, sc, 1);
      pr.mat.opacity = (1 - p) * (active ? 0.62 : 0.35);
    }
    pad.ringMat.emissiveIntensity = active ? 2.1 : 0.85 + Math.sin(t * 2.0 + 3.6) * 0.2;
    pad.outerPulseMat.opacity = active ? 0.46 : 0.18 + Math.sin(t * 2.0 + 3.6) * 0.06;
  }

  return { group, update };
}

// ---------- Hong Kong Bauhinia Flag (Procedural Waving Cloth) ----------

export function createHKFlag(mats) {
  const group = new THREE.Group();

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.12, 16), mats.darkMetal);
  base.position.y = 0.06;
  group.add(base);

  const baseGlassRing = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.02, 8, 24), mats.glowWarm);
  baseGlassRing.rotation.x = Math.PI / 2;
  baseGlassRing.position.y = 0.12;
  group.add(baseGlassRing);

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, 2.35, 12), mats.titanium);
  pole.position.y = 1.22;
  pole.castShadow = true;
  group.add(pole);

  // Glass finial orb on top of flagpole
  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 14), mats.frostedGlass);
  finial.position.y = 2.44;
  group.add(finial);
  const finialCore = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), mats.glowWarm);
  finialCore.position.y = 2.44;
  group.add(finialCore);

  // Horizontal support spar (lunar flag style)
  const spar = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.38, 8), mats.titanium);
  spar.rotation.z = Math.PI / 2;
  spar.position.set(0.69, 2.28, 0);
  group.add(spar);

  // Subdivided flag cloth with procedural Hong Kong Bauhinia texture
  const flagW = 1.32;
  const flagH = 0.88;
  const flagGeo = new THREE.PlaneGeometry(flagW, flagH, 16, 10);
  flagGeo.translate(flagW / 2 + 0.03, 0, 0);
  const flagTex = makeHKFlagTexture();
  const flagMat = new THREE.MeshStandardMaterial({
    map: flagTex,
    roughness: 0.52,
    metalness: 0.04,
    side: THREE.DoubleSide
  });
  const flagMesh = new THREE.Mesh(flagGeo, flagMat);
  flagMesh.position.y = 1.82;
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
    for (let i = 0; i < posAttr.count; i++) {
      const x = baseX[i];
      const y = baseY[i];
      const dist = Math.max(0, x - 0.03) / flagW;
      const wave =
        Math.sin(dist * 5.2 - t * 2.8) * 0.065 * dist +
        Math.cos(dist * 3.1 + y * 2.4 - t * 2.1) * 0.025 * dist;
      posAttr.setZ(i, wave);
    }
    posAttr.needsUpdate = true;
    flagGeo.computeVertexNormals();
  }

  return { group, update };
}

// ---------- Translucent Glass Crystals, Lunar Terrarium Plants, Lamps, Rocks ----------

export function createCrystalCluster(mats, colorHex = 0x7fd8ff, scale = 1.0) {
  const group = new THREE.Group();
  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.28,
    roughness: 0.08,
    metalness: 0.1,
    transparent: true,
    opacity: 0.56,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05
  });

  const shards = [
    { x: 0, z: 0, r: 0.14, h: 0.85, rx: 0.06, rz: -0.05 },
    { x: 0.16, z: 0.08, r: 0.1, h: 0.58, rx: 0.22, rz: -0.28 },
    { x: -0.14, z: 0.11, r: 0.09, h: 0.5, rx: 0.24, rz: 0.26 },
    { x: -0.06, z: -0.15, r: 0.08, h: 0.44, rx: -0.28, rz: 0.12 }
  ];

  for (const s of shards) {
    const geo = new THREE.ConeGeometry(s.r, s.h, 6);
    const mesh = new THREE.Mesh(geo, crystalMat);
    mesh.position.set(s.x, s.h * 0.44, s.z);
    mesh.rotation.set(s.rx, s.x * 4, s.rz);
    group.add(mesh);
  }

  const rockBase = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), mats.darkMetal);
  rockBase.scale.set(1.2, 0.45, 1.2);
  rockBase.position.y = 0.05;
  group.add(rockBase);

  group.scale.setScalar(scale);
  return group;
}

export function createGlassTerrarium(mats, scale = 1.0) {
  const group = new THREE.Group();

  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.16, 16), mats.titanium);
  pot.position.y = 0.08;
  group.add(pot);

  const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.04, 16), mats.carbon);
  soil.position.y = 0.16;
  group.add(soil);

  // Minimalist bioluminescent lunar botanical shoots inside glass cloche
  const frondMat = new THREE.MeshStandardMaterial({
    color: 0x8ef5d4,
    emissive: 0x3ecfb2,
    emissiveIntensity: 0.55,
    roughness: 0.28
  });

  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI * 2) / 4 + 0.3;
    const stem = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.22 + (i % 2) * 0.1, 6, 8), frondMat);
    stem.position.set(Math.cos(ang) * 0.08, 0.32 + (i % 2) * 0.04, Math.sin(ang) * 0.08);
    stem.rotation.set(Math.sin(ang) * 0.34, 0, -Math.cos(ang) * 0.34);
    group.add(stem);
  }

  // Translucent glass cloche dome
  const cloche = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.26, 12, 18), mats.domeGlass);
  cloche.position.y = 0.38;
  group.add(cloche);

  group.scale.setScalar(scale);
  return group;
}

export function createGlassLamp(mats, warm = false) {
  const group = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 0.08, 12), mats.darkMetal);
  base.position.y = 0.04;
  group.add(base);

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.032, 0.78, 8), mats.titanium);
  stem.position.y = 0.45;
  group.add(stem);

  const core = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 10), warm ? mats.glowWarm : mats.glowIce);
  core.position.y = 0.92;
  group.add(core);

  const shade = new THREE.Mesh(new THREE.SphereGeometry(0.145, 16, 12), mats.frostedGlass);
  shade.position.y = 0.92;
  group.add(shade);

  return group;
}

export function createMoonRock(mats, seed, scale = 1.0) {
  const rand = mulberry32(seed);
  const geo = new THREE.IcosahedronGeometry(0.45, 1);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = 0.76 + rand() * 0.46;
    v.multiplyScalar(n);
    if (v.y < 0) v.y *= 0.48;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, rand() > 0.45 ? mats.rock : mats.rockLight);
  mesh.scale.set(scale * (0.9 + rand() * 0.35), scale * (0.62 + rand() * 0.32), scale * (0.9 + rand() * 0.35));
  mesh.position.y = 0.08 * scale;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// ---------- Deep Space Backdrop (Pre-baked Nebula, 3D Stars, Ringed Planet, Moons) ----------

function makeNebulaSkyTexture() {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(6042);

  // Deep obsidian cosmic base
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0.0, '#040812');
  baseGrad.addColorStop(0.35, '#071122');
  baseGrad.addColorStop(0.62, '#06101e');
  baseGrad.addColorStop(1.0, '#03060d');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Layered luminous nebula clouds (glacier cyan, steel blue, faint champagne stardust — zero purple cliché)
  const clouds = [
    { x: 0.22, y: 0.34, rx: 0.30, ry: 0.22, col: 'rgba(26, 86, 134, 0.34)' },
    { x: 0.54, y: 0.48, rx: 0.36, ry: 0.20, col: 'rgba(22, 68, 114, 0.32)' },
    { x: 0.78, y: 0.30, rx: 0.28, ry: 0.24, col: 'rgba(36, 108, 148, 0.26)' },
    { x: 0.38, y: 0.66, rx: 0.32, ry: 0.20, col: 'rgba(42, 92, 128, 0.22)' },
    { x: 0.66, y: 0.56, rx: 0.24, ry: 0.16, col: 'rgba(138, 114, 92, 0.15)' },
    { x: 0.14, y: 0.58, rx: 0.22, ry: 0.15, col: 'rgba(120, 146, 168, 0.14)' }
  ];

  for (const c of clouds) {
    for (const ox of [-w, 0, w]) {
      const cx = c.x * w + ox;
      const cy = c.y * h;
      const r = c.rx * w;
      const g = ctx.createRadialGradient(cx, cy, r * 0.05, cx, cy, r);
      g.addColorStop(0, c.col);
      g.addColorStop(1, 'rgba(6, 12, 24, 0)');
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

  // Subtle soft stardust speckles baked into sky dome
  for (let i = 0; i < 650; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const rad = 0.5 + rand() * 1.1;
    const alpha = 0.12 + rand() * 0.38;
    ctx.fillStyle = rand() > 0.25 ? `rgba(215, 236, 255, ${alpha})` : `rgba(255, 236, 214, ${alpha})`;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSpaceBackdrop() {
  const group = new THREE.Group();

  // 1. 360° Deep-Space Nebula Sky Dome (pre-baked procedural texture — ultra-fast on mobile & WebGL!)
  const skyGeo = new THREE.SphereGeometry(195, 36, 24);
  const skyMat = new THREE.MeshBasicMaterial({
    map: makeNebulaSkyTexture(),
    side: THREE.BackSide,
    depthWrite: false
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  group.add(skyDome);

  // 2. Multi-layered 3D Starfield (all around the sphere)
  const rand = mulberry32(8881);
  const starCount = 2400;
  const starPos = new Float32Array(starCount * 3);
  const starColors = new Float32Array(starCount * 3);
  const palette = [
    new THREE.Color(0xffffff),
    new THREE.Color(0xdbeeff),
    new THREE.Color(0xb4dcff),
    new THREE.Color(0xfff1dc)
  ];

  for (let i = 0; i < starCount; i++) {
    const u = rand() * 2 - 1;
    const phi = rand() * Math.PI * 2;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    const r = 95 + rand() * 72;
    starPos[i * 3] = s * Math.cos(phi) * r;
    starPos[i * 3 + 1] = u * r;
    starPos[i * 3 + 2] = s * Math.sin(phi) * r;

    const c = palette[Math.floor(rand() * palette.length)];
    const lum = 0.55 + rand() * 0.45;
    starColors[i * 3] = c.r * lum;
    starColors[i * 3 + 1] = c.g * lum;
    starColors[i * 3 + 2] = c.b * lum;
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));

  const starTex = makeStarSpriteTexture();
  const starMat = new THREE.PointsMaterial({
    size: 1.75,
    map: starTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true
  });
  const stars = new THREE.Points(starGeo, starMat);
  group.add(stars);

  // 3. Decorative Ringed Gas Giant (upper-left deep space sky behind the planetoid's curve)
  const ringedSystem = new THREE.Group();
  ringedSystem.position.set(-40, -25, -48);
  group.add(ringedSystem);

  const giantTex = makeGasGiantTexture();
  const giant = new THREE.Mesh(
    new THREE.SphereGeometry(7.6, 28, 20),
    new THREE.MeshStandardMaterial({
      map: giantTex,
      emissiveMap: giantTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.26,
      roughness: 0.72,
      metalness: 0.05
    })
  );
  ringedSystem.add(giant);

  // Translucent planetary ring system
  const ringTex = makeRingTexture();
  const ringGeo = new THREE.RingGeometry(10.0, 17.8, 56);
  const rPos = ringGeo.attributes.position;
  const rUv = ringGeo.attributes.uv;
  for (let i = 0; i < rPos.count; i++) {
    const x = rPos.getX(i);
    const y = rPos.getY(i);
    const rad = Math.sqrt(x * x + y * y);
    const u = (rad - 10.0) / (17.8 - 10.0);
    rUv.setXY(i, u, 0.5);
  }
  const rings = new THREE.Mesh(
    ringGeo,
    new THREE.MeshStandardMaterial({
      map: ringTex,
      emissiveMap: ringTex,
      emissive: new THREE.Color(0xd8eeff),
      emissiveIntensity: 0.38,
      transparent: true,
      opacity: 0.92,
      roughness: 0.52,
      metalness: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  rings.rotation.x = Math.PI * 0.24;
  rings.rotation.y = 0.28;
  rings.rotation.z = -0.22;
  ringedSystem.add(rings);

  // 4. Distant Icy Moon (upper-right sky)
  const icyMoon = new THREE.Mesh(
    new THREE.SphereGeometry(3.8, 22, 16),
    new THREE.MeshStandardMaterial({
      color: 0xc2ddf5,
      emissive: 0x3b5c7a,
      emissiveIntensity: 0.3,
      roughness: 0.68,
      metalness: 0.08
    })
  );
  icyMoon.position.set(26, -24, -56);
  group.add(icyMoon);

  // 5. Distant Warm Terracotta Exoplanet (far hemisphere sky when walking around the sphere)
  const warmPlanet = new THREE.Mesh(
    new THREE.SphereGeometry(6.6, 24, 18),
    new THREE.MeshStandardMaterial({
      color: 0xd09676,
      emissive: 0x5c3624,
      emissiveIntensity: 0.28,
      roughness: 0.76,
      metalness: 0.05
    })
  );
  warmPlanet.position.set(40, 32, 48);
  group.add(warmPlanet);

  // Tiny satellite orbiting the ringed planet
  const tinyMoon = new THREE.Mesh(
    new THREE.SphereGeometry(1.1, 14, 12),
    new THREE.MeshStandardMaterial({ color: 0xdceafb, roughness: 0.65 })
  );
  ringedSystem.add(tinyMoon);

  function update(t) {
    giant.rotation.y = t * 0.03;
    icyMoon.rotation.y = -t * 0.04;
    warmPlanet.rotation.y = t * 0.025;
    tinyMoon.position.set(Math.cos(t * 0.18) * 14.2, Math.sin(t * 0.18) * 2.1, Math.sin(t * 0.18) * 14.2);
    stars.rotation.y = t * 0.0025;
  }

  return { group, update };
}

// Helper: orient an Object3D so its local +Y aligns with outward sphere normal `dir`
export function placeOnSphere(obj, dir, surfaceRadius, yaw = 0, sinkOffset = 0) {
  const n = dir.clone().normalize();
  obj.position.copy(n).multiplyScalar(surfaceRadius - sinkOffset);
  const qAlign = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
  const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  obj.quaternion.copy(qAlign).multiply(qYaw);
}
