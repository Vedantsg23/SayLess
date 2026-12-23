// signer.js
// A 3D person who fingerspells. Everything is built from simple shapes in code,
// and the hands use the same 21-point model the recognizer is tested against.

import { buildHand, HAND_CONNECTIONS, mixPoses, POSES } from "./hand-model.js";

const THREE_URL = "https://cdn.jsdelivr.net/npm/three@0.188.0/build/three.module.js";
export const PALM = 0.205;
const UPPER_ARM = 0.52;
const FOREARM = 0.5;
const JOINT_RADIUS = [0.15, 0.15, 0.135, 0.12, 0.1, 0.125, 0.112, 0.1, 0.088, 0.128, 0.115, 0.102, 0.09, 0.122, 0.11, 0.098, 0.086, 0.112, 0.098, 0.088, 0.078];
const FINGER_BONES = HAND_CONNECTIONS.filter(([a, b]) => b === a + 1 && a % 4 !== 0);
const METACARPALS = [[0, 5], [0, 9], [0, 13], [0, 17], [1, 5], [5, 9], [9, 13], [13, 17], [1, 9]];

export const LOOKS = {
  sky: { shirt: "#38bdf8", trim: "#e0f4ff" },
  navy: { shirt: "#0f3b63", trim: "#38bdf8" },
  white: { shirt: "#eef8ff", trim: "#38bdf8" }
};

const smooth = (t) => t * t * (3 - 2 * t);

export async function createSigner({ look = "sky", pixelRatio = Math.min(2, devicePixelRatio || 1), preserve = false } = {}) {
  const T = await import(THREE_URL);
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: preserve });
  renderer.setPixelRatio(pixelRatio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(26, 1, 0.1, 30);
  const person = new T.Group();
  scene.add(person);

  /* ---------- Light: soft studio front, sky-blue rim ---------- */
  scene.add(new T.HemisphereLight("#d8f0ff", "#0b2a45", 1.25));
  const key = new T.DirectionalLight("#fff4e8", 2.6);
  key.position.set(-2.2, 3.6, 4.2);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -1.6, right: 1.6, top: 2.6, bottom: -0.6, near: 1, far: 9 });
  key.shadow.bias = -0.0008;
  key.shadow.normalBias = 0.035;
  key.shadow.radius = 6;
  scene.add(key);
  const rim = new T.DirectionalLight("#38bdf8", 5);
  rim.position.set(3, 2.4, -3);
  scene.add(rim);
  const rimLeft = new T.DirectionalLight("#7dd3fc", 2.6);
  rimLeft.position.set(-3.4, 1.6, -2.4);
  scene.add(rimLeft);

  /* ---------- Materials ---------- */
  const paint = (color, roughness = 0.62, extra = {}) => new T.MeshPhysicalMaterial({ color, roughness, ...extra });
  const skin = paint("#d99a78", 0.55, { sheen: 0.4, sheenColor: new T.Color("#ffb59a"), sheenRoughness: 0.5 });
  const lip = paint("#b4604f", 0.5);
  const hair = paint("#14202e", 0.42, { clearcoat: 0.25, clearcoatRoughness: 0.5 });
  const shirt = paint(LOOKS[look].shirt, 0.85, { sheen: 0.35, sheenColor: new T.Color("#ffffff"), sheenRoughness: 0.5 });
  const trim = paint(LOOKS[look].trim, 0.8);
  const white = paint("#ffffff", 0.25);
  const iris = paint("#1b2a38", 0.15, { clearcoat: 1 });

  const add = (geometry, material, parent = person, shadow = true) => {
    const mesh = new T.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = shadow;
    parent.add(mesh);
    return mesh;
  };

  /* ---------- Torso ---------- */
  const outline = [[0.0, -0.1], [0.36, -0.1], [0.37, 0.15], [0.35, 0.42], [0.365, 0.7], [0.392, 0.92], [0.395, 1.04], [0.365, 1.15], [0.285, 1.235], [0.17, 1.305], [0.135, 1.33]];
  const profile = new T.SplineCurve(outline.map(([x, y]) => new T.Vector2(x, y))).getPoints(60);
  const torso = add(new T.LatheGeometry(profile, 64), shirt);
  torso.scale.z = 0.6;
  const collar = add(new T.TorusGeometry(0.142, 0.026, 16, 48), trim);
  collar.rotation.x = Math.PI / 2 - 0.12;
  collar.position.set(0, 1.325, 0.008);
  collar.scale.y = 0.82;
  const neck = add(new T.CylinderGeometry(0.098, 0.118, 0.3, 32), skin);
  neck.position.set(0, 1.39, -0.005);

  /* ---------- Head ---------- */
  const head = new T.Group();
  head.position.set(0, 1.47, 0.02);
  person.add(head);
  const skullShape = (geometry, scale, shape) => {
    const p = geometry.attributes.position;
    const v = new T.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      const r = shape ? shape(v) : 1;
      // Narrower towards the chin, fuller at the crown.
      const taper = v.y < 0 ? 1 + v.y * 0.26 : 1 + v.y * 0.02;
      p.setXYZ(i, v.x * 0.222 * taper * r * scale, v.y * 0.285 * r * scale, v.z * 0.245 * (v.y < 0 ? 1 + v.y * 0.1 : 1) * r * scale);
    }
    geometry.computeVertexNormals();
    return geometry;
  };
  const skull = add(skullShape(new T.SphereGeometry(1, 64, 64), 1), skin, head);
  skull.position.y = 0.21;

  // Hair is a second, larger skull that dips inside the first wherever the face is.
  const hairGeometry = skullShape(new T.SphereGeometry(1, 128, 128), 1, (v) => {
    const side = Math.abs(v.x);
    const fringe = 0.42 - v.x * 0.22 + 0.05 * Math.sin(v.x * 9);
    const faceLine = v.z > -0.05 ? fringe - Math.max(0, side - 0.55) * 2.1 : -0.62;
    const cover = Math.max(0, Math.min(1, (v.y - faceLine) / 0.16 + 0.5));
    const back = v.z < -0.05 ? Math.max(0, Math.min(1, (v.y + 0.75) / 0.12)) : 1;
    const strands = 0.007 * Math.sin(Math.atan2(v.x, v.z) * 22 + v.y * 5);
    const volume = 1.1 + 0.07 * Math.max(0, v.y) + 0.05 * Math.max(0, -v.z) + strands;
    return 0.9 + (volume - 0.9) * smooth(cover) * back;
  });
  const hairMesh = add(hairGeometry, hair, head);
  hairMesh.position.y = 0.215;
  const bun = add(new T.SphereGeometry(0.1, 32, 32), hair, head);
  bun.position.set(0.02, 0.5, -0.12);

  for (const s of [-1, 1]) {
    const ear = add(new T.SphereGeometry(0.045, 24, 24), skin, head);
    ear.scale.set(0.5, 1, 0.75);
    ear.position.set(s * 0.215, 0.19, -0.005);
  }
  const nose = add(new T.SphereGeometry(0.03, 24, 24), skin, head);
  nose.scale.set(0.72, 0.82, 0.8);
  nose.position.set(0, 0.16, 0.245);

  const eyes = [];
  const brows = [];
  for (const s of [-1, 1]) {
    const eye = new T.Group();
    eye.position.set(s * 0.083, 0.222, 0.212);
    eye.rotation.y = s * 0.3;
    head.add(eye);
    const ball = add(new T.SphereGeometry(0.036, 32, 32), white, eye, false);
    ball.scale.set(1, 1.02, 0.45);
    const pupil = add(new T.SphereGeometry(0.0225, 32, 32), iris, eye, false);
    pupil.scale.set(1, 1.1, 0.5);
    pupil.position.z = 0.0105;
    const glint = add(new T.SphereGeometry(0.006, 12, 12), white, eye, false);
    glint.position.set(-0.008, 0.011, 0.023);
    glint.material = new T.MeshBasicMaterial({ color: "#ffffff" });
    eyes.push({ eye, pupil });
    const brow = add(new T.TorusGeometry(0.05, 0.0075, 10, 24, Math.PI * 0.62), hair, head, false);
    brow.position.set(s * 0.085, 0.247, 0.222);
    brow.rotation.set(-0.1, s * 0.32, Math.PI * 0.19);
    brows.push(brow);
  }
  const mouth = add(new T.TorusGeometry(0.052, 0.0088, 12, 32, Math.PI * 0.72), lip, head, false);
  mouth.position.set(0, 0.105, 0.219);
  mouth.rotation.set(0.12, 0, Math.PI * 1.14);

  /* ---------- Arms and hands ---------- */
  const ball = new T.SphereGeometry(1, 28, 20);
  const rod = new T.CylinderGeometry(1, 1, 1, 24, 1, true);
  const up = new T.Vector3(0, 1, 0);
  const span = new T.Vector3();
  const middle = new T.Vector3();
  const turn = new T.Quaternion();
  const size = new T.Vector3();
  const matrix = new T.Matrix4();
  const rodMatrix = (a, b, radius) => {
    span.subVectors(b, a);
    const length = span.length() || 1e-6;
    turn.setFromUnitVectors(up, span.divideScalar(length));
    middle.addVectors(a, b).multiplyScalar(0.5);
    return matrix.compose(middle, turn, size.set(radius, length, radius));
  };

  function makeArm(side) {
    const s = side === "Right" ? -1 : 1;
    const shoulder = new T.Vector3(s * 0.352, 1.085, 0);
    const parts = {
      shoulder: add(ball, shirt), elbow: add(ball, shirt),
      upper: add(new T.CylinderGeometry(0.1, 0.13, 1, 32, 1, true), shirt),
      fore: add(new T.CylinderGeometry(0.078, 0.1, 1, 32, 1, true), shirt),
      cuff: add(new T.CylinderGeometry(0.082, 0.082, 1, 32), trim),
      wrist: add(rod, skin),
      heel: add(ball, skin)
    };
    parts.shoulder.position.copy(shoulder);
    parts.shoulder.scale.setScalar(0.131);
    parts.elbow.scale.setScalar(0.101);
    parts.heel.scale.setScalar(0.046);
    const joints = new T.InstancedMesh(ball, skin, 21);
    const bones = new T.InstancedMesh(rod, skin, METACARPALS.length);
    const fingers = FINGER_BONES.map(([a, b]) => add(new T.CylinderGeometry(JOINT_RADIUS[b] * PALM, JOINT_RADIUS[a] * PALM, 1, 24, 1, true), skin));
    const palm = add(ball, skin);
    joints.castShadow = bones.castShadow = joints.receiveShadow = bones.receiveShadow = true;
    joints.frustumCulled = bones.frustumCulled = false;
    person.add(joints, bones);
    const points = Array.from({ length: 21 }, () => new T.Vector3());
    return { side, s, shoulder, parts, joints, bones, fingers, palm, points };
  }
  const arms = { Right: makeArm("Right"), Left: makeArm("Left") };

  // Tracked points, drawn over the hand while the pointer is on the figure.
  const dotGeometry = new T.BufferGeometry().setAttribute("position", new T.BufferAttribute(new Float32Array(63), 3));
  const dots = new T.Points(dotGeometry, new T.PointsMaterial({ color: "#ffffff", size: 7 * pixelRatio, sizeAttenuation: false, depthTest: false, transparent: true, opacity: 0 }));
  const lineGeometry = new T.BufferGeometry().setAttribute("position", new T.BufferAttribute(new Float32Array(HAND_CONNECTIONS.length * 6), 3));
  const lines = new T.LineSegments(lineGeometry, new T.LineBasicMaterial({ color: "#e0f4ff", depthTest: false, transparent: true, opacity: 0 }));
  dots.renderOrder = 3;
  lines.renderOrder = 2;
  dots.frustumCulled = lines.frustumCulled = false;
  person.add(lines, dots);

  const elbow = new T.Vector3();
  const reach = new T.Vector3();
  const pole = new T.Vector3();
  const cuffEnd = new T.Vector3();
  const euler = new T.Euler();
  const spin = new T.Quaternion();
  const [alongPalm, acrossPalm, outOfPalm] = [new T.Vector3(), new T.Vector3(), new T.Vector3()];

  function placeArm(arm, { wrist, pose, rotation = [0, 0, 0] }) {
    const { s, shoulder, parts, joints, bones, fingers, palm, points } = arm;
    const target = reach.fromArray(wrist).clone();
    const toWrist = target.clone().sub(shoulder);
    const distance = Math.min(toWrist.length(), (UPPER_ARM + FOREARM) * 0.995);
    toWrist.normalize();
    target.copy(shoulder).addScaledVector(toWrist, distance);
    // Two-bone IK with the elbow pointing down and slightly out.
    const along = (UPPER_ARM ** 2 - FOREARM ** 2 + distance ** 2) / (2 * distance);
    const height = Math.sqrt(Math.max(0, UPPER_ARM ** 2 - along ** 2));
    pole.set(s * 0.42, -1, -0.2);
    pole.addScaledVector(toWrist, -pole.dot(toWrist)).normalize();
    elbow.copy(shoulder).addScaledVector(toWrist, along).addScaledVector(pole, height);

    const lay = (mesh, a, b, radius = 1) => {
      rodMatrix(a, b, radius);
      mesh.position.copy(middle);
      mesh.quaternion.copy(turn);
      mesh.scale.copy(size);
    };
    const forward = target.clone().sub(elbow).normalize();
    lay(parts.upper, shoulder, elbow);
    parts.elbow.position.copy(elbow);
    cuffEnd.copy(target).addScaledVector(forward, -0.07);
    lay(parts.fore, elbow, cuffEnd);
    lay(parts.cuff, cuffEnd.clone().addScaledVector(forward, -0.045), cuffEnd.clone().addScaledVector(forward, 0.012));
    lay(parts.wrist, cuffEnd, target, 0.048);
    parts.heel.position.copy(target);

    // The model's right hand has its thumb on +x when the palm faces the viewer,
    // which is also true of a right hand held up on this person's right side.
    spin.setFromEuler(euler.set(rotation[0], rotation[1] * -s, rotation[2] * -s));
    buildHand(pose).forEach(([x, y, z], i) => {
      points[i].set(x * -s, y, z).multiplyScalar(PALM).applyQuaternion(spin).add(target);
    });
    points.forEach((p, i) => joints.setMatrixAt(i, matrix.compose(p, turn.identity(), size.setScalar(JOINT_RADIUS[i] * PALM))));
    let n = 0;
    for (const [a, b] of METACARPALS) bones.setMatrixAt(n++, rodMatrix(points[a], points[b], 0.128 * PALM));
    FINGER_BONES.forEach(([a, b], i) => lay(fingers[i], points[a], points[b]));
    lay(palm, points[0], points[9]);
    palm.position.lerp(points[13], 0.12);
    // The palm faces wherever its knuckles do, which matters for hands held sideways.
    alongPalm.subVectors(points[9], points[0]).normalize();
    acrossPalm.subVectors(points[5], points[17]);
    acrossPalm.addScaledVector(alongPalm, -acrossPalm.dot(alongPalm)).normalize();
    palm.quaternion.setFromRotationMatrix(matrix.makeBasis(acrossPalm, alongPalm, outOfPalm.crossVectors(acrossPalm, alongPalm)));
    palm.scale.set(0.34 * PALM, 0.58 * PALM, 0.155 * PALM);
    joints.instanceMatrix.needsUpdate = bones.instanceMatrix.needsUpdate = true;
  }

  function placeDots(arm, opacity) {
    dots.material.opacity = opacity;
    lines.material.opacity = opacity * 0.8;
    dots.visible = lines.visible = opacity > 0.01;
    if (!dots.visible) return;
    arm.points.forEach((p, i) => dotGeometry.attributes.position.setXYZ(i, p.x, p.y, p.z));
    HAND_CONNECTIONS.forEach(([a, b], i) => {
      lineGeometry.attributes.position.setXYZ(i * 2, ...arm.points[a].toArray());
      lineGeometry.attributes.position.setXYZ(i * 2 + 1, ...arm.points[b].toArray());
    });
    dotGeometry.attributes.position.needsUpdate = lineGeometry.attributes.position.needsUpdate = true;
  }

  const REST = { wrist: [0.52, 0.16, 0.1], pose: POSES["OPEN PALM"], rotation: [Math.PI, 1.2, 0] };
  const focus = new T.Vector3();
  const viewport = { width: 0, height: 0 };

  return {
    canvas: renderer.domElement,
    arms,
    setLook(name) {
      shirt.color.set(LOOKS[name].shirt);
      trim.color.set(LOOKS[name].trim);
    },
    resize(width, height) {
      if (viewport.width === width && viewport.height === height) return;
      Object.assign(viewport, { width, height });
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
    },
    /**
     * Draws one frame.
     * `view` is { x, y, z, distance, yaw, pitch, shiftX, shiftY } for the camera.
     * `face` is { yaw, pitch, tilt, brow, blink, smile } for the head.
     */
    render({ right = {}, left = {}, view = {}, face = {}, time = 0, dotsOpacity = 0, turn: bodyTurn = 0 }) {
      const breath = Math.sin(time / 1100) * 0.006;
      torso.scale.set(1 + breath, 1, 0.6 + breath);
      person.rotation.y = bodyTurn;
      placeArm(arms.Right, { wrist: [-0.47, 1.17, 0.43], pose: POSES["OPEN PALM"], ...right });
      placeArm(arms.Left, { ...REST, ...left });
      placeDots(arms.Right, dotsOpacity);

      head.rotation.set(face.pitch ?? 0, face.yaw ?? 0, face.tilt ?? 0);
      const blink = face.blink ?? 0;
      eyes.forEach(({ eye, pupil }) => {
        eye.scale.y = 1 - blink * 0.92;
        pupil.position.x = (face.yaw ?? 0) * 0.02;
      });
      brows.forEach((b) => { b.position.y = 0.247 + (face.brow ?? 0) * 0.03; });
      mouth.scale.set(1, face.smile ?? 1, 1);

      const { x = 0, y = 1.2, z = 0, distance = 4.2, yaw = 0, pitch = 0, shiftX = 0, shiftY = 0 } = view;
      focus.set(x, y, z);
      camera.position.set(
        x + Math.sin(yaw) * Math.cos(pitch) * distance, y + Math.sin(pitch) * distance, z + Math.cos(yaw) * Math.cos(pitch) * distance
      );
      camera.lookAt(focus);
      if (shiftX || shiftY) camera.setViewOffset(viewport.width, viewport.height, -shiftX * viewport.width, shiftY * viewport.height, viewport.width, viewport.height);
      else camera.clearViewOffset();
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    },
    dispose: () => renderer.dispose()
  };
}

/** Steps through a word, holding each handshape and easing to the next. */
export class Speller {
  constructor(word, { hold = 1500, move = 420 } = {}) {
    Object.assign(this, { word, hold, move, offset: 0 });
  }

  get step() {
    return this.hold + this.move;
  }

  at(time) {
    const clock = time + this.offset;
    const index = Math.floor(clock / this.step);
    const within = clock % this.step;
    const t = smooth(Math.max(0, within - this.hold) / this.move);
    const from = this.word[index % this.word.length];
    const to = this.word[(index + 1) % this.word.length];
    return {
      pose: mixPoses(POSES[from], POSES[to], t), index: index % this.word.length,
      letter: t < 0.5 ? from : to, progress: Math.min(1, within / 800), moving: t
    };
  }

  /** Jumps to the start of the next handshape. */
  skip(time) {
    this.offset += this.hold - ((time + this.offset) % this.step);
  }
}
