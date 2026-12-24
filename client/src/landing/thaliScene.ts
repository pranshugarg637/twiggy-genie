import {
  ACESFilmicToneMapping, BoxGeometry, BufferGeometry, CanvasTexture, CatmullRomCurve3, CircleGeometry, CylinderGeometry, DirectionalLight, DoubleSide,
  Float32BufferAttribute, Group, HemisphereLight, InstancedMesh, LatheGeometry, MathUtils, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, Object3D, PCFShadowMap,
  PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, SphereGeometry, SRGBColorSpace, TubeGeometry, Vector2, Vector3, WebGLRenderer, type Material,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

/**
 * The landing page's thali. Everything is built from simple shapes in code, so
 * there are no model files to download. `progress` runs from 0 to 4, one step
 * per part of the story, and every pose is worked out from it. Scrolling back
 * simply plays the story backwards.
 */
const { clamp, lerp, degToRad } = MathUtils;
const smooth = (x: number, from: number, to: number) => {
  const t = clamp((x - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Same "random" numbers every time, so the food always looks the same. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

const steel = new MeshStandardMaterial({ color: "#e3eaec", metalness: 1, roughness: 0.2, side: DoubleSide });
const food = (color: string, roughness = 0.55) => new MeshStandardMaterial({ color, roughness });

function paint(size: number, draw: (g: CanvasRenderingContext2D, random: () => number) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  draw(canvas.getContext("2d")!, seeded(7));
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function lathe(points: [number, number][], segments = 72) {
  return new LatheGeometry(points.map(([x, y]) => new Vector2(x, y)), segments);
}

function plate() {
  const mesh = new Mesh(lathe([[0, 0], [2.1, 0], [2.24, 0.04], [2.34, 0.2], [2.38, 0.24], [2.42, 0.23], [2.4, 0.18], [2.28, 0], [2.14, -0.05], [0, -0.05]], 128), steel);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** A rolled dosa: a thin golden sheet wound into a spiral. */
function dosa() {
  const turns = 2.2 * Math.PI * 2;
  const [around, along] = [120, 40];
  const [positions, uvs, index]: number[][] = [[], [], []];
  for (let i = 0; i <= along; i++) {
    for (let j = 0; j <= around; j++) {
      const v = i / along;
      const angle = (j / around) * turns;
      const wobble = 1 + 0.03 * Math.sin(v * 19 + angle * 2);
      const radius = (0.17 + 0.024 * angle) * wobble;
      positions!.push((v - 0.5) * 3.3 + 0.03 * Math.sin(angle * 5), Math.sin(angle) * radius * 0.8, Math.cos(angle) * radius);
      uvs!.push(v, j / around);
      if (i < along && j < around) {
        const a = i * (around + 1) + j;
        index!.push(a, a + around + 1, a + 1, a + 1, a + around + 1, a + around + 2);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions!, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs!, 2));
  geometry.setIndex(index!);
  geometry.computeVertexNormals();
  const map = paint(1024, (g, random) => {
    g.fillStyle = "#dd9a3e";
    g.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 1500; i++) {
      const r = 4 + random() * 34;
      const [x, y] = [random() * 1024, random() * 1024];
      const blot = g.createRadialGradient(x, y, 0, x, y, r);
      blot.addColorStop(0, random() > 0.45 ? "rgba(150,72,18,.30)" : "rgba(252,211,130,.32)");
      blot.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = blot;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ map, roughness: 0.62, side: DoubleSide }));
  mesh.position.set(0, 0.4, 0.82);
  mesh.rotation.y = -0.07;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

interface Bits { mesh: InstancedMesh; home: Vector3[]; spin: Vector3[]; fling: Vector3[] }

/** Many small pieces of one shape: peanuts, paneer, herbs. */
function scatter(geometry: BufferGeometry, material: Material, count: number, seed: number, place: (random: () => number, i: number) => Vector3): Bits {
  const random = seeded(seed);
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.castShadow = true;
  const bits: Bits = { mesh, home: [], spin: [], fling: [] };
  for (let i = 0; i < count; i++) {
    bits.home.push(place(random, i));
    bits.spin.push(new Vector3(random() * 6, random() * 6, random() * 6));
    bits.fling.push(new Vector3(random() - 0.5, random() * 0.9 + 0.1, random() - 0.5));
  }
  arrange(bits, 0);
  return bits;
}

const helper = new Object3D();
/** `apart` 0 keeps the pieces in the bowl, 1 throws them into the air. */
function arrange(bits: Bits, apart: number) {
  bits.home.forEach((home, i) => {
    helper.position.copy(home).addScaledVector(bits.fling[i]!, apart * 2.4);
    const spin = bits.spin[i]!;
    helper.rotation.set(spin.x + apart * 5, spin.y + apart * 4, spin.z);
    helper.updateMatrix();
    bits.mesh.setMatrixAt(i, helper.matrix);
  });
  bits.mesh.instanceMatrix.needsUpdate = true;
}

const bowlShape = lathe([[0, 0.02], [0.27, 0.02], [0.4, 0.14], [0.45, 0.4], [0.48, 0.42], [0.47, 0.44], [0.44, 0.43], [0.38, 0.17], [0.26, 0.06], [0, 0.06]]);
/** Two round halves with a waist between them. */
const peanut = lathe(Array.from({ length: 21 }, (_, i): [number, number] => {
  const t = (i / 20) * 2 - 1;
  return [0.07 * Math.sqrt(Math.max(0, 1 - t ** 6)) * (0.72 + 0.28 * Math.cos(t * 2 * Math.PI + Math.PI)), t * 0.12];
}), 14);
const inBowl = (random: () => number, height: number, spread = 0.33) => {
  const angle = random() * Math.PI * 2;
  const r = Math.sqrt(random()) * spread;
  return new Vector3(Math.cos(angle) * r, height, Math.sin(angle) * r);
};

function bowl(...contents: Object3D[]) {
  const group = new Group();
  const shell = new Mesh(bowlShape, steel);
  shell.castShadow = shell.receiveShadow = true;
  group.add(shell, ...contents);
  return group;
}

function curry(color: string, spots: string[], shine = 0.4) {
  const map = paint(256, (g, random) => {
    g.fillStyle = color;
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = spots[Math.floor(random() * spots.length)]!;
      g.globalAlpha = 0.25 + random() * 0.5;
      g.beginPath();
      g.arc(random() * 256, random() * 256, 1 + random() * 6, 0, 7);
      g.fill();
    }
  });
  const surface = new Mesh(new CircleGeometry(0.435, 40), new MeshPhysicalMaterial({ map, roughness: 0.5, clearcoat: shine, clearcoatRoughness: 0.35, envMapIntensity: 0.45 }));
  surface.rotation.x = -Math.PI / 2;
  surface.position.y = 0.34;
  surface.receiveShadow = true;
  return surface;
}

const herbs = (seed: number) => scatter(new BoxGeometry(0.05, 0.008, 0.028), food("#3f8f3a"), 16, seed, (random) => inBowl(random, 0.355, 0.3)).mesh;

function halfEgg(x: number, z: number, turn: number) {
  const egg = new Group();
  const white = new Mesh(new SphereGeometry(0.17, 28, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), food("#fffaf0", 0.35));
  const face = new Mesh(new CircleGeometry(0.17, 28), food("#fffaf0", 0.35));
  const yolk = new Mesh(new SphereGeometry(0.085, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), food("#f2a516", 0.4));
  face.rotation.x = -Math.PI / 2;
  yolk.scale.y = 0.45;
  egg.add(white, face, yolk);
  egg.scale.x = 1.28;
  egg.position.set(x, 0.42, z);
  egg.rotation.set(0.15, turn, 0.12);
  egg.traverse((part) => (part.castShadow = true));
  return egg;
}

function chilli() {
  const curve = new CatmullRomCurve3([new Vector3(-0.42, 0.04, 0), new Vector3(-0.15, 0, 0.05), new Vector3(0.18, 0.05, 0.05), new Vector3(0.45, 0.2, 0)]);
  const geometry = new TubeGeometry(curve, 28, 0.075, 12);
  const position = geometry.getAttribute("position");
  const point = new Vector3();
  for (let i = 0; i < position.count; i++) {
    const t = Math.floor(i / 13) / 28; // thinner towards the tip
    const middle = curve.getPoint(t);
    point.fromBufferAttribute(position, i).sub(middle).multiplyScalar(t < 0.08 ? 0.6 + t * 5 : 1.04 - t * 0.98).add(middle);
    position.setXYZ(i, point.x, point.y, point.z);
  }
  geometry.computeVertexNormals();
  const group = new Group();
  const stem = new Mesh(new CylinderGeometry(0.018, 0.03, 0.17, 8), food("#3d7a2f"));
  stem.position.set(-0.49, 0.055, 0);
  stem.rotation.z = 1.35;
  group.add(new Mesh(geometry, new MeshPhysicalMaterial({ color: "#c3221a", roughness: 0.28, clearcoat: 0.8 })), stem);
  return group;
}

function curryLeaf() {
  const geometry = new PlaneGeometry(0.62, 0.24, 14, 6);
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) / 0.31;
    const width = Math.pow(Math.max(0, 1 - x * x), 0.75);
    position.setY(i, position.getY(i) * width);
    position.setZ(i, 0.05 * Math.cos(x * 1.6) + Math.abs(position.getY(i)) * 0.35);
  }
  geometry.computeVertexNormals();
  return new Mesh(geometry, new MeshStandardMaterial({ color: "#4c9a3f", roughness: 0.5, side: DoubleSide }));
}

function lid() {
  const group = new Group();
  const profile: [number, number][] = Array.from({ length: 25 }, (_, i) => {
    const angle = (i / 24) * (Math.PI / 2);
    return [Math.cos(angle) * 2.22, Math.sin(angle) * 1.6];
  });
  const dome = new Mesh(lathe([[2.32, -0.02], [2.32, 0.03], ...profile], 128), new MeshStandardMaterial({ color: "#e8eef0", metalness: 1, roughness: 0.13, side: DoubleSide }));
  const knob = new Mesh(lathe([[0, 0.34], [0.13, 0.31], [0.17, 0.22], [0.12, 0.13], [0.07, 0.07], [0.12, 0]], 40), new MeshStandardMaterial({ color: "#f4b91f", metalness: 1, roughness: 0.25 }));
  knob.position.y = 1.59;
  dome.castShadow = true;
  group.add(dome, knob);
  return group;
}

export interface ThaliScene {
  resize: (width: number, height: number) => void;
  render: (progress: number, seconds: number, pointer: { x: number; y: number }) => void;
  dispose: () => void;
}

export function createThaliScene(canvas: HTMLCanvasElement): ThaliScene {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  const room = pmrem.fromScene(new RoomEnvironment(), 0.03);
  scene.environment = room.texture;
  scene.environmentIntensity = 0.6;

  const sun = new DirectionalLight("#fff1d6", 2.6);
  sun.position.set(-3.5, 7, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 16 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, new HemisphereLight("#fff8e8", "#0e5a3a", 0.7));

  const camera = new PerspectiveCamera(32, 1, 0.1, 60);
  const stage = new Group(); // moves for the screen shape and the pointer
  const thali = new Group(); // the plate and everything on it
  scene.add(stage);
  stage.add(thali);
  thali.add(plate(), dosa());

  // A soft dark patch under the plate, so it does not float in nothing.
  const shade = new Mesh(
    new PlaneGeometry(8, 8),
    new MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      map: paint(256, (g) => {
        const gradient = g.createRadialGradient(128, 128, 20, 128, 128, 126);
        gradient.addColorStop(0, "rgba(3,28,17,.62)");
        gradient.addColorStop(1, "rgba(3,28,17,0)");
        g.fillStyle = gradient;
        g.fillRect(0, 0, 256, 256);
      }),
    }),
  );
  shade.rotation.x = -Math.PI / 2;
  shade.position.set(0.3, -0.3, -0.2);
  stage.add(shade);

  const nuts = scatter(peanut, food("#c98b4e", 0.6), 46, 11, (random, i) => inBowl(random, 0.3 + (i / 46) * 0.17, 0.33 - (i / 46) * 0.12));
  const paneer = scatter(new BoxGeometry(0.15, 0.12, 0.15), food("#fff3d9", 0.5), 9, 5, (random, i) => new Vector3(Math.cos(i * 2.4) * 0.09 * Math.sqrt(i), 0.36 + random() * 0.03, Math.sin(i * 2.4) * 0.09 * Math.sqrt(i)));

  // [bowl, place on the full plate, place once the unsafe bowls have gone]
  const bowls: { group: Group; from: number; to: number; unsafe?: 1 | -1; bits?: Bits }[] = [
    { group: bowl(curry("#e3a11c", ["#f6c653", "#b9770d", "#7d4a08"]), herbs(3)), from: 196, to: 222 },
    { group: bowl(nuts.mesh), from: 233, to: 233, unsafe: -1, bits: nuts },
    { group: bowl(curry("#2f6b2c", ["#4d8c3b", "#1d4a1e", "#6fa552"]), paneer.mesh), from: 270, to: 270 },
    { group: bowl(curry("#b4531f", ["#d8752b", "#80310f"]), halfEgg(-0.13, 0.08, 0.5), halfEgg(0.15, -0.09, 2.2)), from: 307, to: 307, unsafe: 1 },
    { group: bowl(curry("#b3261e", ["#e0532f", "#7d130c", "#f08a3c"]), herbs(9)), from: 344, to: 318 },
  ];
  bowls.forEach(({ group }) => thali.add(group));

  const cover = lid();
  thali.add(cover);

  const random = seeded(23);
  const floaters = Array.from({ length: 11 }, (_, i) => {
    const mesh = i % 3 === 0 ? chilli() : curryLeaf();
    const angle = degToRad(228 + (i / 10) * 145); // behind and right of the plate, away from the text
    const base = new Vector3(Math.cos(angle) * (3 + random() * 1.1), 0.6 + random() * 2.2, Math.sin(angle) * (2.4 + random()) - 0.4);
    stage.add(mesh);
    return { mesh, base, angle, speed: 0.25 + random() * 0.35, size: 0.75 + random() * 0.5 };
  });

  let portrait = false;
  let far = 10.4;
  const eye = new Vector3();
  const target = new Vector3();

  const pose = (p: number, seconds: number, pointer: { x: number; y: number }) => {
    const lift = smooth(p, 0.25, 0.95) * (1 - smooth(p, 1.25, 1.75)); // bowls rise while Genie "looks"
    const away = smooth(p, 1.65, 2.35); // unsafe bowls leave
    const topView = smooth(p, 2.45, 3.0) * (1 - smooth(p, 3.2, 3.8));
    const covered = smooth(p, 3.25, 3.85);

    for (const [i, { group, from, to, unsafe, bits }] of bowls.entries()) {
      const angle = degToRad(lerp(from, to, smooth(p, 1.95, 2.55)));
      const reach = 1.56 + lift * 0.75;
      const bob = Math.sin(seconds * 1.4 + i * 1.3) * 0.06 * lift;
      group.position.set(Math.cos(angle) * reach, 0.02 + lift * (0.75 + 0.18 * (i % 2)) + bob, Math.sin(angle) * reach);
      group.rotation.set(0, 0, 0);
      group.visible = true;
      if (unsafe) {
        const out = away * away;
        // Both fly off to the right and back, away from the text on the left.
        group.position.x += out * (unsafe === 1 ? 7.5 : 5);
        group.position.y += Math.sin(away * Math.PI * 0.62) * (unsafe === 1 ? 2.7 : 3.6);
        group.position.z += out * (unsafe === 1 ? 1.6 : -6);
        group.rotation.set(away * 1.1, 0, -away * 2.6);
        group.visible = away < 0.995;
        if (bits) arrange(bits, smooth(away, 0.18, 1));
      }
    }

    cover.position.y = lerp(6.5, 0.2, covered);
    cover.rotation.y = (1 - covered) * 0.6;
    cover.visible = covered > 0.001;

    thali.rotation.y = Math.sin(seconds * 0.28) * 0.16 + p * 0.22 - topView * 0.5;
    thali.position.y = Math.sin(seconds * 0.9) * 0.035;

    for (const { mesh, base, angle, speed, size } of floaters) {
      const turn = seconds * speed * 0.35 + p * 0.5;
      mesh.position.set(base.x * (1 + lift * 0.18) + Math.sin(turn + angle) * 0.25, base.y + Math.sin(seconds * speed + angle * 3) * 0.16 + p * 0.25, base.z + Math.cos(turn + angle) * 0.25);
      mesh.rotation.set(angle + turn, angle * 2 + turn * 1.3, turn * 0.6);
      mesh.scale.setScalar(size * (1 - covered * 0.999));
    }

    // Wide screens: text on the left, plate on the right. Phones: plate above, text below.
    const distance = far - topView * (portrait ? 0 : 0.6);
    const height = lerp(portrait ? 0.62 : 0.5, 1.22, topView); // camera angle in radians
    eye.set(pointer.x * 0.5, Math.sin(height) * distance, Math.cos(height) * distance);
    target.set(0, 0.35, 0);
    camera.position.copy(eye);
    camera.lookAt(target);
    stage.rotation.set(pointer.y * 0.05, pointer.x * 0.12, 0);
  };

  return {
    resize(width, height) {
      const shape = width / height;
      portrait = shape < 0.95;
      far = portrait ? 9.6 / shape : Math.max(10.4, 15.8 / shape); // always fits the whole plate
      renderer.setPixelRatio(Math.min(devicePixelRatio, width < 700 ? 1.75 : 2));
      renderer.setSize(width, height, false);
      camera.aspect = shape;
      // Shift the picture instead of the objects, so the perspective stays natural.
      if (portrait) camera.setViewOffset(width, height, 0, height * 0.2, width, height);
      else camera.setViewOffset(width, height, -width * 0.2, 0, width, height);
      camera.updateProjectionMatrix();
    },
    render(progress, seconds, pointer) {
      pose(progress, seconds, pointer);
      renderer.render(scene, camera);
    },
    dispose() {
      scene.traverse((item) => {
        if (!(item instanceof Mesh)) return;
        item.geometry.dispose();
        const materials: Material[] = Array.isArray(item.material) ? item.material : [item.material];
        for (const material of materials) {
          (material as MeshStandardMaterial).map?.dispose();
          material.dispose();
        }
      });
      room.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
