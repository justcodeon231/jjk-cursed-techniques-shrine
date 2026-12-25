import * as THREE from 'three';

const SHARED_NOISE_GLSL = /* glsl */ `
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p *= 2.05;
    a *= 0.5;
  }
  return v;
}
`;

/**
 * Live-action glowing FBM plasma / thermobaric flame shader that drives UnrealBloomPass
 * with HDR (>1.0) incandescent cores and turbulent swirling edges.
 */
export function createCursedPlasmaMaterial(
  coreHex: number,
  edgeHex: number,
  intensity = 1.9,
  opacity = 0.92,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(coreHex) },
      uEdgeColor: { value: new THREE.Color(edgeHex) },
      uIntensity: { value: intensity },
      uOpacity: { value: opacity },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uEdgeColor;
      uniform float uIntensity;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      ${SHARED_NOISE_GLSL}
      void main() {
        vec2 flowUv = vUv * vec2(4.0, 6.0) - vec2(0.0, uTime * 3.4);
        float n = fbm(flowUv + vec2(fbm(flowUv * 1.4 + uTime * 1.2)));
        float fresnel = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 2.2);
        float core = smoothstep(0.25, 0.85, n);
        vec3 col = mix(uEdgeColor, uCoreColor, core) * (uIntensity + fresnel * 1.2);
        float alpha = clamp((n * 0.75 + fresnel * 0.55) * uOpacity, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Rim-lit Fresnel energy barrier shader for Simple Domain, Gojo's Infinity,
 * and Domain Expansion / Domain Clash translucent split-sky domes.
 */
export function createFresnelBarrierMaterial(
  colorHex: number,
  opacity = 0.42,
  rimPower = 2.6,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uRimPower: { value: rimPower },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uRimPower;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      ${SHARED_NOISE_GLSL}
      void main() {
        float fresnel = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), uRimPower);
        float ripple = fbm(vUv * 8.0 + vec2(uTime * 0.9, -uTime * 1.3));
        float scan = sin(vUv.y * 42.0 - uTime * 6.0) * 0.12 + 0.88;
        vec3 col = uColor * (1.1 + fresnel * 2.1) * scan;
        float alpha = clamp((0.18 + fresnel * 0.82) * (0.7 + ripple * 0.45) * uOpacity, 0.0, 0.92);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}
