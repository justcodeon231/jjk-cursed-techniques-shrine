import * as THREE from 'three';
import { getFabricNormalMap, getSkinRoughnessMap } from './PbrTextureFactory';

export interface HumanoidPalette {
  skinColor: number;
  coatColor: number;
  pantsColor: number;
  bootColor: number;
  sashColor: number;
  hairColor: number;
  emissiveAccent?: number;
  scale?: number;
  headless?: boolean;
}

export interface ArticulatedHumanoid {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  headGroup: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  coatHem: THREE.Mesh;
  materials: {
    coat: THREE.MeshStandardMaterial;
    pants: THREE.MeshStandardMaterial;
    skin: THREE.MeshStandardMaterial;
    sash: THREE.MeshStandardMaterial;
    hair: THREE.MeshStandardMaterial;
    silver: THREE.MeshStandardMaterial;
  };
}

/**
 * Builds a smooth, anatomically proportioned, articulated humanoid rig using
 * LatheGeometry (sculpted chest/waist/pelvis/coat hem/head) and CapsuleGeometry
 * (upper/lower limbs with elbow & knee joints) — completely eliminating the
 * blocky Roblox/Minecraft BoxGeometry aesthetic.
 */
export function buildAnatomicalHumanoid(palette: HumanoidPalette): ArticulatedHumanoid {
  const headless = Boolean(palette.headless);
  const fabricNormal = getFabricNormalMap(headless);
  const skinRough = getSkinRoughnessMap(headless);

  const coatMat = new THREE.MeshStandardMaterial({
    color: palette.coatColor,
    roughness: 0.72,
    metalness: 0.08,
    normalMap: fabricNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: palette.pantsColor,
    roughness: 0.78,
    metalness: 0.06,
    normalMap: fabricNormal,
    normalScale: new THREE.Vector2(0.35, 0.35),
  });
  const bootMat = new THREE.MeshStandardMaterial({
    color: palette.bootColor,
    roughness: 0.42,
    metalness: 0.18,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: palette.skinColor,
    roughness: 0.54,
    roughnessMap: skinRough,
    metalness: 0.02,
  });
  const sashMat = new THREE.MeshStandardMaterial({
    color: palette.sashColor,
    roughness: 0.5,
    metalness: 0.15,
    emissive: new THREE.Color(palette.emissiveAccent ?? 0x000000),
    emissiveIntensity: palette.emissiveAccent ? 0.35 : 0,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: palette.hairColor,
    roughness: 0.46,
    metalness: 0.14,
  });
  const silverMat = new THREE.MeshStandardMaterial({
    color: 0xdbe4f0,
    metalness: 0.92,
    roughness: 0.18,
  });

  const root = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = 0.94;
  root.add(hips);

  // Pelvis (smooth sculpted Lathe)
  const pelvisPts = [
    new THREE.Vector2(0.01, -0.1),
    new THREE.Vector2(0.15, -0.08),
    new THREE.Vector2(0.18, 0.02),
    new THREE.Vector2(0.16, 0.11),
    new THREE.Vector2(0.01, 0.12),
  ];
  const pelvis = new THREE.Mesh(new THREE.LatheGeometry(pelvisPts, 14), pantsMat);
  pelvis.scale.set(1.08, 1, 0.74);
  pelvis.castShadow = !headless;
  hips.add(pelvis);

  // Sculpted Torso (V-tapered athletic chest, ribs, waist, collar)
  const torso = new THREE.Group();
  torso.position.y = 0.06;
  hips.add(torso);

  const torsoPts = [
    new THREE.Vector2(0.15, 0.0),
    new THREE.Vector2(0.155, 0.14),
    new THREE.Vector2(0.19, 0.32),
    new THREE.Vector2(0.225, 0.48),
    new THREE.Vector2(0.205, 0.56),
    new THREE.Vector2(0.11, 0.61),
    new THREE.Vector2(0.08, 0.63),
  ];
  const torsoMesh = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 16), coatMat);
  torsoMesh.scale.set(1.12, 1, 0.72);
  torsoMesh.castShadow = !headless;
  torso.add(torsoMesh);

  // High collar + metallic silver fastener
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.125, 0.11, 14, 1, true), coatMat);
  collar.position.y = 0.62;
  const collarPin = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 10), silverMat);
  collarPin.position.set(0, 0.61, 0.11);
  torso.add(collar, collarPin);

  // Sculpted obi / belt sash around waist
  const sash = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.042, 10, 20), sashMat);
  sash.rotation.x = Math.PI / 2;
  sash.scale.set(1.1, 0.78, 1);
  sash.position.y = 0.08;
  torso.add(sash);

  // Flowing lower coat / haori skirt (Lathe flare)
  const hemPts = [
    new THREE.Vector2(0.24, -0.34),
    new THREE.Vector2(0.21, -0.16),
    new THREE.Vector2(0.175, 0.02),
  ];
  const coatHem = new THREE.Mesh(new THREE.LatheGeometry(hemPts, 16), coatMat);
  coatHem.scale.set(1.08, 1, 0.78);
  coatHem.position.y = 0.04;
  coatHem.castShadow = !headless;
  torso.add(coatHem);

  // Sculpted Neck & Anatomical Head (smooth cranium + tapered jawline)
  const headGroup = new THREE.Group();
  headGroup.position.y = 0.65;
  torso.add(headGroup);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.068, 0.12, 12), skinMat);
  neck.position.y = 0.04;
  headGroup.add(neck);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.138, 18, 16), skinMat);
  head.scale.set(0.88, 1.08, 0.96);
  head.position.set(0, 0.19, 0.01);
  head.castShadow = !headless;
  headGroup.add(head);

  // Subtle sculpted chin / jaw contour
  const jaw = new THREE.Mesh(new THREE.ConeGeometry(0.088, 0.12, 12), skinMat);
  jaw.rotation.x = Math.PI;
  jaw.scale.set(0.95, 1, 0.82);
  jaw.position.set(0, 0.095, 0.028);
  headGroup.add(jaw);

  // Helper to build articulated arms (deltoid -> upper arm -> elbow -> forearm -> hand)
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.255, 0.51, 0);
    torso.add(shoulder);

    const deltoid = new THREE.Mesh(new THREE.SphereGeometry(0.072, 12, 10), coatMat);
    shoulder.add(deltoid);

    const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.21, 6, 12), coatMat);
    upperArm.position.y = -0.14;
    upperArm.castShadow = !headless;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.y = -0.28;
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.2, 6, 12), coatMat);
    forearm.position.y = -0.12;
    forearm.castShadow = !headless;
    elbow.add(forearm);

    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.009, 8, 14), silverMat);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -0.22;
    elbow.add(cuff);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.046, 10, 10), skinMat);
    hand.scale.set(0.85, 1.15, 0.68);
    hand.position.y = -0.27;
    elbow.add(hand);

    return { shoulder, elbow };
  };

  // Helper to build articulated legs (hip -> thigh -> knee -> shin -> boot)
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.115, -0.06, 0);
    hips.add(hip);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.074, 0.3, 6, 12), pantsMat);
    thigh.position.y = -0.2;
    thigh.castShadow = !headless;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.42;
    hip.add(knee);

    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.3, 6, 12), pantsMat);
    shin.position.y = -0.2;
    shin.castShadow = !headless;
    knee.add(shin);

    const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.12, 6, 10), bootMat);
    boot.rotation.x = Math.PI / 2;
    boot.position.set(0, -0.41, 0.045);
    boot.castShadow = !headless;
    knee.add(boot);

    return { hip, knee };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);
  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  if (palette.scale && palette.scale !== 1) {
    root.scale.setScalar(palette.scale);
  }

  return {
    root,
    hips,
    torso,
    headGroup,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    coatHem,
    materials: {
      coat: coatMat,
      pants: pantsMat,
      skin: skinMat,
      sash: sashMat,
      hair: hairMat,
      silver: silverMat,
    },
  };
}
