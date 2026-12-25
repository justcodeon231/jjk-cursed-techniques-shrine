import * as THREE from 'three';

export interface PbrTextureSet {
  map: THREE.CanvasTexture | null;
  normalMap: THREE.CanvasTexture | null;
  roughnessMap: THREE.CanvasTexture | null;
  emissiveMap?: THREE.CanvasTexture | null;
}

function canUseCanvas(): boolean {
  return typeof document !== 'undefined' && typeof document.createElement === 'function';
}

function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x: number, y: number): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < 4; i++) {
    val += smoothNoise(x * freq, y * freq) * amp;
    freq *= 2.02;
    amp *= 0.5;
  }
  return val;
}

/**
 * Generates Sobel normal map from a height buffer (0..1) into an RGBA CanvasTexture.
 */
function buildNormalFromHeight(height: Float32Array, size: number, strength: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const sample = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return height[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

let cachedAsphalt: PbrTextureSet | null = null;
let cachedTower: PbrTextureSet | null = null;
let cachedFabricNormal: THREE.CanvasTexture | null = null;
let cachedSkinRoughness: THREE.CanvasTexture | null = null;

/**
 * High-detail Tokyo Shibuya asphalt PBR set with micro-aggregate normal map,
 * crosswalk markings, raised curb borders, and organic wet puddle roughness masks.
 */
export function getAsphaltPbrSet(headless = false): PbrTextureSet {
  if (headless || !canUseCanvas()) return { map: null, normalMap: null, roughnessMap: null };
  if (cachedAsphalt) return cachedAsphalt;

  const size = 512;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const pIdx = idx * 4;
      const fine = hash2(x * 0.73, y * 0.73);
      const coarse = fbm(x / 52, y / 52);
      const puddleMask = fbm(x / 95 + 11.3, y / 95 + 4.7);
      const isSidewalk = x < 84 || x > size - 84 || y < 84 || y > size - 84;

      if (isSidewalk) {
        // Concrete Shibuya sidewalk tiles
        const tileLine = x % 32 < 2 || y % 32 < 2 ? 0.82 : 1.0;
        const base = (44 + fine * 14 + coarse * 10) * tileLine;
        aImg.data[pIdx] = base;
        aImg.data[pIdx + 1] = base + 2;
        aImg.data[pIdx + 2] = base + 6;
        aImg.data[pIdx + 3] = 255;

        const rough = Math.round((0.68 + fine * 0.16) * 255);
        rImg.data[pIdx] = rough;
        rImg.data[pIdx + 1] = rough;
        rImg.data[pIdx + 2] = rough;
        rImg.data[pIdx + 3] = 255;
        height[idx] = tileLine < 1 ? 0.25 : 0.65 + fine * 0.12;
      } else {
        // Dark Tokyo asphalt with organic low-roughness wet puddles
        const inPuddle = puddleMask > 0.6;
        const base = (inPuddle ? 14 : 22) + fine * 11 + coarse * 8;
        aImg.data[pIdx] = base;
        aImg.data[pIdx + 1] = base + 2;
        aImg.data[pIdx + 2] = base + 7;
        aImg.data[pIdx + 3] = 255;

        // Puddles are mirror-smooth (roughness ~0.07), dry asphalt is ~0.78
        const rVal = inPuddle ? 0.07 + (1 - puddleMask) * 0.12 : 0.72 + fine * 0.18;
        const rough = Math.max(12, Math.min(255, Math.round(rVal * 255)));
        rImg.data[pIdx] = rough;
        rImg.data[pIdx + 1] = rough;
        rImg.data[pIdx + 2] = rough;
        rImg.data[pIdx + 3] = 255;
        height[idx] = inPuddle ? 0.45 : 0.5 + fine * 0.28 + coarse * 0.14;
      }
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Crisp road markings & Shibuya zebra crosswalks
  aCtx.fillStyle = 'rgba(220, 226, 238, 0.72)';
  for (let i = 0; i < 6; i++) {
    aCtx.fillRect(108 + i * 50, 92, 26, 48);
    aCtx.fillRect(108 + i * 50, size - 140, 26, 48);
    aCtx.fillRect(92, 108 + i * 50, 48, 26);
    aCtx.fillRect(size - 140, 108 + i * 50, 48, 26);
  }
  // Yellow center lane dividers
  aCtx.strokeStyle = 'rgba(235, 185, 62, 0.78)';
  aCtx.lineWidth = 4;
  aCtx.setLineDash([20, 18]);
  aCtx.beginPath();
  aCtx.moveTo(size / 2, 0);
  aCtx.lineTo(size / 2, size);
  aCtx.moveTo(0, size / 2);
  aCtx.lineTo(size, size / 2);
  aCtx.stroke();

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = buildNormalFromHeight(height, size, 1.85);
  cachedAsphalt = { map, normalMap, roughnessMap };
  return cachedAsphalt;
}

/**
 * Architectural Tokyo glass curtain-wall skyscraper PBR set:
 * - Dark reflective glass panels (roughness 0.06)
 * - Concrete mullions & floor spandrels (roughness 0.84)
 * - Raised mullion normal map
 * - Realistic warm/cool interior office emissive map
 */
export function getGlassTowerPbrSet(headless = false): PbrTextureSet {
  if (headless || !canUseCanvas()) {
    return { map: null, normalMap: null, roughnessMap: null, emissiveMap: null };
  }
  if (cachedTower) return cachedTower;

  const size = 512;
  const aCanvas = document.createElement('canvas');
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  const eCanvas = document.createElement('canvas');
  eCanvas.width = size;
  eCanvas.height = size;
  const eCtx = eCanvas.getContext('2d')!;

  // Base brushed dark concrete frame
  aCtx.fillStyle = '#1b202b';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d4d4d4'; // ~0.83 roughness for concrete spandrels
  rCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  const height = new Float32Array(size * size);
  height.fill(0.8);

  const cols = 8;
  const rows = 14;
  const cellW = size / cols;
  const cellH = size / rows;

  for (let row = 0; row < rows; row++) {
    // Concrete floor slab band
    const sy = Math.floor(row * cellH);
    aCtx.fillStyle = '#252b38';
    aCtx.fillRect(0, sy, size, 6);

    for (let col = 0; col < cols; col++) {
      const gx = Math.floor(col * cellW + 5);
      const gy = Math.floor(row * cellH + 8);
      const gw = Math.floor(cellW - 10);
      const gh = Math.floor(cellH - 12);

      // Deep reflective blue-charcoal architectural glass
      const tint = hash2(col * 3.1, row * 7.7);
      aCtx.fillStyle = tint > 0.5 ? '#101826' : '#141e2e';
      aCtx.fillRect(gx, gy, gw, gh);

      // Mirror-smooth glass roughness (0.06..0.11)
      rCtx.fillStyle = '#141414';
      rCtx.fillRect(gx, gy, gw, gh);

      // Recess glass slightly in height map so mullions pop in normal map
      for (let py = gy; py < gy + gh && py < size; py++) {
        for (let px = gx; px < gx + gw && px < size; px++) {
          height[py * size + px] = 0.25;
        }
      }

      // Interior office lighting (realistic warm tungsten & cool fluorescent mix)
      const litRoll = hash2(col * 17.3 + 1.2, row * 29.1 + 3.4);
      if (litRoll > 0.62) {
        const grad = eCtx.createLinearGradient(gx, gy, gx, gy + gh);
        if (litRoll > 0.88) {
          // Cool cyan-white Shibuya office floor
          grad.addColorStop(0, '#c7e8ff');
          grad.addColorStop(0.55, '#6aa6d8');
          grad.addColorStop(1, '#1e324a');
        } else {
          // Warm Tokyo amber office floor
          grad.addColorStop(0, '#ffe4b5');
          grad.addColorStop(0.55, '#d49a5a');
          grad.addColorStop(1, '#3a2415');
        }
        eCtx.fillStyle = grad;
        eCtx.fillRect(gx + 2, gy + 2, gw - 4, gh - 4);
      }
    }
  }

  const map = new THREE.CanvasTexture(aCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const emissiveMap = new THREE.CanvasTexture(eCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;

  const normalMap = buildNormalFromHeight(height, size, 2.2);
  cachedTower = { map, normalMap, roughnessMap, emissiveMap };
  return cachedTower;
}

/**
 * Fine woven fabric normal map so Jujutsu High uniforms, Sukuna's kimono, and Geto's robes
 * catch realistic grazing specular light instead of looking like smooth plastic.
 */
export function getFabricNormalMap(headless = false): THREE.CanvasTexture | null {
  if (headless || !canUseCanvas()) return null;
  if (cachedFabricNormal) return cachedFabricNormal;

  const size = 128;
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const warp = Math.sin(x * 1.45) * 0.5 + 0.5;
      const weft = Math.sin(y * 1.45) * 0.5 + 0.5;
      const fold = fbm(x / 24, y / 24);
      height[y * size + x] = (warp * 0.35 + weft * 0.35 + fold * 0.3);
    }
  }
  cachedFabricNormal = buildNormalFromHeight(height, size, 0.9);
  cachedFabricNormal.repeat.set(4, 4);
  return cachedFabricNormal;
}

/**
 * Soft organic roughness map for skin and sculpted cursed spirit flesh.
 */
export function getSkinRoughnessMap(headless = false): THREE.CanvasTexture | null {
  if (headless || !canUseCanvas()) return null;
  if (cachedSkinRoughness) return cachedSkinRoughness;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbm(x / 18, y / 18);
      const val = Math.round((0.46 + n * 0.18) * 255);
      const idx = (y * size + x) * 4;
      img.data[idx] = val;
      img.data[idx + 1] = val;
      img.data[idx + 2] = val;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  cachedSkinRoughness = new THREE.CanvasTexture(canvas);
  cachedSkinRoughness.wrapS = THREE.RepeatWrapping;
  cachedSkinRoughness.wrapT = THREE.RepeatWrapping;
  return cachedSkinRoughness;
}
