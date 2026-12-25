import * as THREE from 'three';

function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) m.dispose();
      } else {
        obj.material.dispose();
      }
    }
  });
}

/**
 * Megumi Fushiguro — Divine Dog: Totality (玉犬・渾)
 * Sleek lunging black-and-white shadow wolf with glowing eyes, pointed ears, and ink-shadow claws.
 */
export function createDivineDogMesh(): THREE.Group {
  const g = new THREE.Group();
  const blackFur = new THREE.MeshStandardMaterial({ color: 0x0e1018, roughness: 0.72, metalness: 0.15 });
  const whiteFur = new THREE.MeshStandardMaterial({ color: 0xe9edf5, roughness: 0.65 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff2a4b });
  const auraMat = new THREE.MeshBasicMaterial({
    color: 0x6366f1,
    transparent: true,
    opacity: 0.45,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // Muscular torso + white chest tuft
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.56, 1.55), blackFur);
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.48, 0.52), whiteFur);
  chest.position.set(0, -0.05, 0.58);

  // Wolf head, snout, pointed ears, glowing crimson eyes
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.46, 0.58), blackFur);
  head.position.set(0, 0.24, 0.96);
  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.42), blackFur);
  snout.position.set(0, 0.15, 1.38);
  const earL = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 4), blackFur);
  earL.position.set(-0.18, 0.58, 0.92);
  const earR = earL.clone();
  earR.position.x = 0.18;
  const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.06), eyeMat);
  eyeL.position.set(-0.14, 0.3, 1.24);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.14;

  // Lunging forelegs & hind legs
  const legGeo = new THREE.BoxGeometry(0.18, 0.62, 0.2);
  const fl = new THREE.Mesh(legGeo, blackFur);
  fl.position.set(-0.28, -0.28, 0.64);
  fl.rotation.x = -0.65;
  const fr = new THREE.Mesh(legGeo, whiteFur);
  fr.position.set(0.28, -0.28, 0.64);
  fr.rotation.x = -0.65;
  const bl = new THREE.Mesh(legGeo, blackFur);
  bl.position.set(-0.28, -0.26, -0.58);
  bl.rotation.x = 0.55;
  const br = bl.clone();
  br.position.x = 0.28;

  // Streaming shadow tail + aura streak
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.18, 1.05, 6), blackFur);
  tail.rotation.x = -Math.PI / 2 - 0.25;
  tail.position.set(0, 0.18, -1.15);

  const clawArc = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.72, 16, 1, -0.8, 1.6), auraMat);
  clawArc.position.set(0, 0.05, 1.32);

  g.add(torso, chest, head, snout, earL, earR, eyeL, eyeR, fl, fr, bl, br, tail, clawArc);
  return g;
}

/**
 * Megumi Fushiguro — Max Elephant (満象)
 * Towering dark-indigo shadow elephant head & torso with curving tusks and raised water-jet trunk.
 */
export function createMaxElephantMesh(): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1e253d, roughness: 0.78, metalness: 0.15 });
  const earMat = new THREE.MeshStandardMaterial({ color: 0x2b3556, roughness: 0.82 });
  const tuskMat = new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.4 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.3, 3.2), bodyMat);
  body.position.set(0, 0.3, -0.5);

  const head = new THREE.Mesh(new THREE.BoxGeometry(1.85, 1.85, 1.65), bodyMat);
  head.position.set(0, 0.85, 1.25);

  // Broad shadow ears
  const earL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.65, 1.45), earMat);
  earL.position.set(-1.15, 0.85, 0.95);
  earL.rotation.y = 0.35;
  const earR = earL.clone();
  earR.position.x = 1.15;
  earR.rotation.y = -0.35;

  // Raised trunk
  const trunk1 = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.44, 1.45, 8), bodyMat);
  trunk1.position.set(0, 0.42, 2.25);
  trunk1.rotation.x = Math.PI * 0.38;
  const trunk2 = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 1.1, 8), bodyMat);
  trunk2.position.set(0, 0.05, 3.15);
  trunk2.rotation.x = Math.PI * 0.52;

  // Curving ivory tusks
  const tuskL = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1.55, 7), tuskMat);
  tuskL.position.set(-0.56, 0.25, 2.45);
  tuskL.rotation.x = Math.PI * 0.42;
  tuskL.rotation.z = 0.18;
  const tuskR = tuskL.clone();
  tuskR.position.x = 0.56;
  tuskR.rotation.z = -0.18;

  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), eyeMat);
  eyeL.position.set(-0.62, 1.12, 2.02);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.62;

  g.add(body, head, earL, earR, trunk1, trunk2, tuskL, tuskR, eyeL, eyeR);
  return g;
}

/**
 * Megumi Fushiguro — Nue (鵺)
 * Winged owl-masked shadow shikigami with white bone mask and broad electric wings.
 */
export function createNueMesh(): THREE.Group {
  const g = new THREE.Group();
  const featherMat = new THREE.MeshStandardMaterial({ color: 0x3b2318, roughness: 0.78 });
  const wingEdgeMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const maskMat = new THREE.MeshStandardMaterial({ color: 0xf2ede4, roughness: 0.42 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffb703 });

  const body = new THREE.Mesh(new THREE.ConeGeometry(0.68, 2.1, 7), featherMat);
  body.rotation.x = Math.PI * 0.42;

  const mask = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.72, 0.56), maskMat);
  mask.position.set(0, 0.22, 0.85);
  const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.08), eyeMat);
  eyeL.position.set(-0.24, 0.26, 1.14);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.24;

  // Sweeping wings
  const wingL = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.14, 1.35), featherMat);
  wingL.position.set(-1.85, 0.35, 0.1);
  wingL.rotation.z = 0.28;
  wingL.rotation.y = -0.18;
  const wingR = wingL.clone();
  wingR.position.x = 1.85;
  wingR.rotation.z = -0.28;
  wingR.rotation.y = 0.18;

  const sparkL = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.06, 0.28), wingEdgeMat);
  sparkL.position.set(-1.85, 0.36, -0.45);
  sparkL.rotation.z = 0.28;
  const sparkR = sparkL.clone();
  sparkR.position.x = 1.85;
  sparkR.rotation.z = -0.28;

  g.add(body, mask, eyeL, eyeR, wingL, wingR, sparkL, sparkR);
  return g;
}

/**
 * Megumi Fushiguro — Divine General Mahoraga (八握剣異戒神将魔虚羅)
 * Pale muscular towering shikigami with wing-like head fins, Sword of Extermination,
 * and a rotating golden Eight-Handled Dharma Wheel floating behind its head.
 */
export interface MahoragaRigHandle {
  group: THREE.Group;
  update(pos: THREE.Vector3, facingYaw: number, dt: number, swinging: boolean): void;
  remove(scene: THREE.Scene): void;
}

export function createMahoragaRig(scene: THREE.Scene, origin: THREE.Vector3): MahoragaRigHandle {
  const group = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe6e4dc, roughness: 0.58, metalness: 0.08 });
  const clothMat = new THREE.MeshStandardMaterial({ color: 0x16161d, roughness: 0.85 });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xdfb15b,
    emissive: 0x8a5d14,
    emissiveIntensity: 0.55,
    metalness: 0.78,
    roughness: 0.25,
  });
  const bladeMat = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });

  // Muscular torso & waist wrap
  const torso = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.45, 0.78), skinMat);
  torso.position.y = 2.05;
  torso.castShadow = true;
  const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.72, 0.95, 8), clothMat);
  waist.position.y = 1.1;

  // Legs
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.38, 1.2, 0.42), skinMat);
  legL.position.set(-0.32, 0.55, 0);
  const legR = legL.clone();
  legR.position.x = 0.32;

  // Iconic winged-fin head + long crest tail
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.64, 0.58), skinMat);
  head.position.set(0, 3.05, 0.04);
  const finL = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.16, 0.22), skinMat);
  finL.position.set(-0.52, 3.12, 0.08);
  finL.rotation.z = 0.35;
  const finR = finL.clone();
  finR.position.x = 0.52;
  finR.rotation.z = -0.35;
  const crest = new THREE.Mesh(new THREE.ConeGeometry(0.24, 1.35, 6), skinMat);
  crest.position.set(0, 2.85, -0.62);
  crest.rotation.x = -Math.PI * 0.42;

  // Arms + Right-Arm Sword of Extermination (退魔の剣)
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.85, 2.55, 0);
  const lMesh = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.35, 0.36), skinMat);
  lMesh.position.y = -0.55;
  leftArm.add(lMesh);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.85, 2.55, 0);
  const rMesh = new THREE.Mesh(new THREE.BoxGeometry(0.38, 1.35, 0.38), skinMat);
  rMesh.position.y = -0.55;
  const sword = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.95, 0.32), bladeMat);
  sword.position.set(0.16, -1.15, 0.45);
  sword.rotation.x = Math.PI * 0.32;
  const guard = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.18, 8), goldMat);
  guard.position.set(0.1, -0.68, 0.16);
  rightArm.add(rMesh, sword, guard);

  // Rotating Golden Eight-Handled Dharma Wheel (法輪)
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(0, 3.85, -0.18);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.08, 8, 24), goldMat);
  ring.rotation.x = Math.PI / 2;
  wheelGroup.add(ring);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.92, 6), goldMat);
    spoke.rotation.z = Math.PI / 2;
    spoke.rotation.y = a;
    spoke.position.set(Math.cos(a) * 0.46, 0, Math.sin(a) * 0.46);
    const handle = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), goldMat);
    handle.position.set(Math.cos(a) * 0.98, 0, Math.sin(a) * 0.98);
    wheelGroup.add(spoke, handle);
  }

  group.add(torso, waist, legL, legR, head, finL, finR, crest, leftArm, rightArm, wheelGroup);
  group.position.copy(origin);
  scene.add(group);

  let animTime = 0;
  let swingTimer = 0;

  return {
    group,
    update: (pos: THREE.Vector3, facingYaw: number, dt: number, swinging: boolean) => {
      animTime += dt;
      if (swinging) swingTimer = 0.28;
      swingTimer = Math.max(0, swingTimer - dt);

      group.position.set(pos.x, pos.y + Math.sin(animTime * 4) * 0.1, pos.z);
      group.rotation.y = facingYaw;
      wheelGroup.rotation.y += dt * (swingTimer > 0 ? 4.8 : 1.15);

      const swingArc = swingTimer > 0 ? Math.sin((swingTimer / 0.28) * Math.PI) * 1.65 : 0;
      rightArm.rotation.x = -0.35 - swingArc;
      leftArm.rotation.x = Math.sin(animTime * 5) * 0.35;
      legL.rotation.x = Math.sin(animTime * 6) * 0.35;
      legR.rotation.x = -Math.sin(animTime * 6) * 0.35;
    },
    remove: (s: THREE.Scene) => {
      s.remove(group);
      disposeObjectTree(group);
    },
  };
}

/**
 * Suguru Geto — Cursed Swarm Spirit (呪霊群)
 * Grotesque floating multi-eyed cursed skull spirit with writhing shadow tendrils.
 */
export function createCursedSwarmSpiritMesh(): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x181422, roughness: 0.72 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  const tendrilMat = new THREE.MeshBasicMaterial({
    color: 0x6b21a8,
    transparent: true,
    opacity: 0.72,
  });

  const skull = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), bodyMat);
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.3), bodyMat);
  jaw.position.set(0, -0.24, 0.08);

  // 3 eerie glowing yellow eyes
  const eye1 = new THREE.Mesh(new THREE.SphereGeometry(0.065, 6, 6), eyeMat);
  eye1.position.set(-0.14, 0.08, 0.3);
  const eye2 = eye1.clone();
  eye2.position.set(0.14, 0.08, 0.3);
  const eye3 = eye1.clone();
  eye3.position.set(0, 0.22, 0.28);

  // Trailing shadow tendrils
  const tail1 = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.95, 5), tendrilMat);
  tail1.rotation.x = -Math.PI / 2;
  tail1.position.set(0, 0, -0.62);
  const tail2 = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.75, 5), tendrilMat);
  tail2.rotation.x = -Math.PI / 2;
  tail2.position.set(0.16, -0.08, -0.52);

  g.add(skull, jaw, eye1, eye2, eye3, tail1, tail2);
  return g;
}

/**
 * Suguru Geto — Rainbow Dragon (虹龍)
 * Long undulating serpentine Eastern dragon with horned head and iridescent cyan/gold/violet segments.
 */
export function createRainbowDragonMesh(length: number): THREE.Group {
  const g = new THREE.Group();
  const colors = [0x38bdf8, 0x818cf8, 0xeab308, 0x2dd4bf, 0xc084fc];

  // Horned Dragon Head at front (+z)
  const headMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0e7490,
    emissiveIntensity: 0.6,
    roughness: 0.35,
  });
  const head = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.82, 1.6), headMat);
  head.position.set(0, 0, length * 0.5);
  const hornMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.12, 1.05, 6), hornMat);
  hornL.position.set(-0.36, 0.68, length * 0.5 - 0.35);
  hornL.rotation.x = -0.55;
  hornL.rotation.z = 0.25;
  const hornR = hornL.clone();
  hornR.position.x = 0.36;
  hornR.rotation.z = -0.25;

  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 6), eyeMat);
  eyeL.position.set(-0.46, 0.16, length * 0.5 + 0.52);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.46;

  g.add(head, hornL, hornR, eyeL, eyeR);

  // Segmented undulating iridescent serpentine body
  const segCount = 14;
  for (let i = 0; i < segCount; i++) {
    const t = i / (segCount - 1);
    const z = length * 0.5 - 1.2 - t * (length * 0.85);
    const xWave = Math.sin(t * Math.PI * 3.2) * 0.72;
    const yWave = Math.cos(t * Math.PI * 2.4) * 0.42;
    const r = (0.58 - t * 0.34) * 1.15;
    const segMat = new THREE.MeshStandardMaterial({
      color: colors[i % colors.length],
      emissive: colors[(i + 2) % colors.length],
      emissiveIntensity: 0.48,
      roughness: 0.3,
    });
    const seg = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), segMat);
    seg.position.set(xWave, yWave, z);
    g.add(seg);
  }
  return g;
}

/**
 * Suguru Geto — Maximum: Uzumaki (極ノ番・うずまき)
 * Swirling dark-violet & gold compressed spiral vortex of cursed spirits.
 */
export function createUzumakiVortexMesh(radius: number): THREE.Group {
  const g = new THREE.Group();
  const coreMat = new THREE.MeshBasicMaterial({ color: 0x0b0714 });
  const ringGoldMat = new THREE.MeshBasicMaterial({
    color: 0xeab308,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ringVioletMat = new THREE.MeshBasicMaterial({
    color: 0x9333ea,
    transparent: true,
    opacity: 0.82,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const core = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.55, 14, 14), coreMat);
  g.add(core);

  for (let i = 0; i < 4; i++) {
    const r = radius * (0.65 + i * 0.24);
    const torus = new THREE.Mesh(
      new THREE.TorusGeometry(r, radius * 0.085, 8, 22),
      i % 2 === 0 ? ringGoldMat : ringVioletMat,
    );
    torus.rotation.set(i * 0.65, i * 0.9, i * 0.4);
    g.add(torus);
  }
  return g;
}
