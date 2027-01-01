//@ts-check
// Humanoide con esqueleto generado por código. Mira a +Z, pies en y=0, ~1.82 de alto.
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

export const PROCEDURAL_URL = "procedural:humanoid";

export const HUMANOID_ANIMATIONS = Object.freeze({
    idle: "idle", walk: "walk", run: "run", feel: "feel", sitting: "sitting",
    lieDown: "lieDown", attack: "attack", battle: "battle", death: "death"
});

/** [nombre, padre, x, y, z] relativo al padre. L = +X */
const BONES = /** @type {[string, string|null, number, number, number][]} */ ([
    ["hips", null, 0, 0.95, 0],
    ["spine", "hips", 0, 0.10, 0],
    ["chest", "spine", 0, 0.22, 0],
    ["neck", "chest", 0, 0.25, 0],
    ["head", "neck", 0, 0.08, 0],
    ...[["L", 1], ["R", -1]].flatMap(([s, k]) => [
        [`upperArm${s}`, "chest", 0.22 * Number(k), 0.18, 0],
        [`foreArm${s}`, `upperArm${s}`, 0, -0.29, 0],
        [`hand${s}`, `foreArm${s}`, 0, -0.26, 0],
        [`thigh${s}`, "hips", 0.10 * Number(k), -0.03, 0],
        [`shin${s}`, `thigh${s}`, 0, -0.43, 0],
        [`foot${s}`, `shin${s}`, 0, -0.43, 0]
    ])
]);

/**
 * @typedef {{skin?: string, shirt?: string, pants?: string, shoes?: string, hair?: string, female?: boolean}} RigOptions
 */

/** @param {RigOptions} [options] */
export function createProceduralHumanoid(options = {}) {
    const {
        skin = "#e0ac84", shirt = "#3b6ea8", pants = "#2f3440",
        shoes = "#1c1c1c", hair = "#3a2416", female = false
    } = options;

    const root = new THREE.Group();
    root.name = "ProceduralHumanoid";

    // Los huesos llevan prefijo "b_" para no chocar con los nombres de las piezas
    /** @type {Object.<string, THREE.Bone>} */
    const bones = {};
    for (const [name, parent, x, y, z] of BONES) {
        const bone = new THREE.Bone();
        bone.name = `b_${name}`;
        bone.position.set(x, y, z);
        (parent ? bones[parent] : root).add(bone);
        bones[name] = bone;
    }
    root.updateMatrixWorld(true);

    const list = Object.values(bones);
    const skeleton = new THREE.Skeleton(list);
    /** @type {Object.<string, THREE.Material>} */
    const materials = {};

    /**
     * Crea una pieza pegada rígidamente a un hueso.
     * @param {string} name @param {string} boneName
     * @param {THREE.BufferGeometry} geo @param {string} color
     * @param {number[]} offset desplazamiento respecto al hueso
     */
    const part = (name, boneName, geo, color, offset = [0, 0, 0]) => {
        const p = bones[boneName].getWorldPosition(new THREE.Vector3());
        geo.translate(p.x + offset[0], p.y + offset[1], p.z + offset[2]);

        const count = geo.attributes.position.count;
        const index = list.indexOf(bones[boneName]);
        const indices = new Uint16Array(count * 4);
        const weights = new Float32Array(count * 4);
        for (let i = 0; i < count; i++) {
            indices[i * 4] = index;
            weights[i * 4] = 1;
        }
        geo.setAttribute("skinIndex", new THREE.BufferAttribute(indices, 4));
        geo.setAttribute("skinWeight", new THREE.BufferAttribute(weights, 4));

        materials[color] ??= new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
        const mesh = new THREE.SkinnedMesh(geo, materials[color]);
        mesh.name = name; // usable con HidePart / ShowPart
        mesh.castShadow = true;
        mesh.frustumCulled = false;
        root.add(mesh);
        mesh.bind(skeleton);
    };

    const capsule = (/** @type {number} */ r, /** @type {number} */ len) =>
        new THREE.CapsuleGeometry(r, len, 4, 10);
    const box = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) =>
        new THREE.BoxGeometry(x, y, z);

    part("pelvis", "hips", box(female ? 0.32 : 0.29, 0.16, 0.18), pants);
    part("abdomen", "spine", box(female ? 0.24 : 0.28, 0.24, 0.16), shirt, [0, 0.09, 0]);
    part("torso", "chest", box(female ? 0.31 : 0.36, 0.26, 0.20), shirt, [0, 0.11, 0]);
    part("neck", "neck", capsule(0.045, 0.06), skin, [0, 0.03, 0]);
    part("head", "head", new THREE.SphereGeometry(0.12, 20, 16), skin, [0, 0.10, 0]);
    part("hair", "head",
        new THREE.SphereGeometry(0.132, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.45),
        hair, [0, 0.11, -0.008]);
    if (female) part("hairBack", "head", box(0.22, 0.26, 0.07), hair, [0, 0.02, -0.11]);
    for (const [s, k] of /** @type {[string, number][]} */ ([["L", 1], ["R", -1]])) {
        part(`eye${s}`, "head", new THREE.SphereGeometry(0.016, 8, 8), shoes, [0.042 * k, 0.11, 0.112]);
        part(`upperArm${s}`, `upperArm${s}`, capsule(0.055, 0.20), shirt, [0, -0.135, 0]);
        part(`foreArm${s}`, `foreArm${s}`, capsule(0.044, 0.19), skin, [0, -0.13, 0]);
        part(`hand${s}`, `hand${s}`, box(0.06, 0.10, 0.04), skin, [0, -0.04, 0]);
        part(`thigh${s}`, `thigh${s}`, capsule(0.078, 0.30), pants, [0, -0.215, 0]);
        part(`shin${s}`, `shin${s}`, capsule(0.058, 0.32), pants, [0, -0.215, 0]);
        part(`foot${s}`, `foot${s}`, box(0.11, 0.07, 0.22), shoes, [0, -0.025, 0.05]);
    }

    return { scene: root, animations: createAnimations() };
}

/** @typedef {Object.<string, any>} Pose  { hueso: [x,y,z] en grados, y: altura cadera } */

/**
 * Todas las animaciones incluyen todos los huesos, así el crossfade no deja restos.
 * @param {string} name @param {number} duration @param {number} steps
 * @param {(t: number) => Pose} fn  t va de 0 a 1
 */
function clip(name, duration, steps, fn) {
    const times = Array.from({ length: steps + 1 }, (_, i) => (i / steps) * duration);
    const poses = times.map((_, i) => fn(i / steps));
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const tracks = BONES.map(([bone]) => new THREE.QuaternionKeyframeTrack(
        `b_${bone}.quaternion`, times,
        poses.flatMap(p => {
            const [x, y, z] = (p[bone] ?? [0, 0, 0]).map(THREE.MathUtils.degToRad);
            return q.setFromEuler(e.set(x, y, z)).toArray();
        })
    ));
    tracks.push(new THREE.VectorKeyframeTrack(
        "b_hips.position", times, poses.flatMap(p => [p.x ?? 0, p.y ?? 0.95, p.z ?? 0])
    ));
    return new THREE.AnimationClip(name, duration, tracks);
}

const REST = { upperArmL: [0, 0, 8], upperArmR: [0, 0, -8], foreArmL: [-10, 0, 0], foreArmR: [-10, 0, 0] };

/**
 * Ciclo de locomoción. X negativo = hacia delante (rodilla: positivo = doblar).
 * La cadera gira, cae del lado que avanza y se desplaza hacia la pierna de apoyo;
 * el pecho gira al revés y la cabeza se mantiene mirando al frente.
 * @param {number} t
 * @param {{leg: number, knee: number, arm: number, elbow: number, swing: number, lean: number,
 *          yaw: number, roll: number, sway: number, base: number, bounce: number}} g
 */
function gait(t, g) {
    const a = t * Math.PI * 2;
    const s = Math.sin(a), c = Math.cos(a);
    const thighL = -s * g.leg, thighR = s * g.leg;
    const shinL = 6 + Math.max(0, c) ** 1.5 * g.knee + Math.max(0, s) * 6;
    const shinR = 6 + Math.max(0, -c) ** 1.5 * g.knee + Math.max(0, -s) * 6;
    // El pie se mantiene casi paralelo al suelo y empuja con la punta al quedar atrás
    const foot = (/** @type {number} */ thigh, /** @type {number} */ shin, /** @type {number} */ back) =>
        -(thigh + shin) * 0.7 + Math.max(0, back) * 18;
    return {
        x: -c * g.sway,
        y: g.base + Math.abs(c) * g.bounce,
        hips: [0, -s * g.yaw, -c * g.roll],
        spine: [g.lean, s * g.yaw * 0.8, c * g.roll * 0.7],
        chest: [Math.abs(s) * 2, s * g.yaw * 1.2, c * g.roll * 0.4],
        neck: [-g.lean * 0.4, -s * g.yaw * 0.5, 0],
        head: [-g.lean * 0.3, -s * g.yaw * 0.5, -c * g.roll * 0.1],
        thighL: [thighL, s * g.yaw, c * g.roll], thighR: [thighR, s * g.yaw, c * g.roll],
        shinL: [shinL, 0, 0], shinR: [shinR, 0, 0],
        footL: [foot(thighL, shinL, -s), 0, 0], footR: [foot(thighR, shinR, s), 0, 0],
        upperArmL: [s * g.arm, 0, 9 + Math.abs(c) * 2], upperArmR: [-s * g.arm, 0, -9 - Math.abs(c) * 2],
        foreArmL: [-g.elbow - Math.max(0, -s) * g.swing, 0, 0],
        foreArmR: [-g.elbow - Math.max(0, s) * g.swing, 0, 0],
        handL: [-c * 6, 0, 0], handR: [c * 6, 0, 0]
    };
}

const WALK = { leg: 26, knee: 52, arm: 20, elbow: 12, swing: 20, lean: 3, yaw: 8, roll: 5, sway: 0.035, base: 0.915, bounce: 0.035 };
const RUN = { leg: 40, knee: 90, arm: 38, elbow: 55, swing: 18, lean: 11, yaw: 11, roll: 5, sway: 0.02, base: 0.88, bounce: 0.07 };

/** Respiración y cambio de peso de una pierna a otra */
function idle(/** @type {number} */ t) {
    const w = Math.sin(t * Math.PI * 2), breath = Math.sin(t * Math.PI * 4);
    const x = w * 0.028, legZ = -w * 3 - THREE.MathUtils.radToDeg(x / 0.86);
    return {
        x, y: 0.945 - Math.abs(w) * 0.004,
        hips: [0, w * 3, w * 3],
        spine: [0, -w * 1.5, -w * 2],
        chest: [breath * 1.6, -w * 2, -w * 1.5],
        head: [-breath, w * 3, w * 1.5],
        thighL: [0, -w * 3, legZ], thighR: [-Math.max(0, w) * 6, -w * 3, legZ],
        shinR: [Math.max(0, w) * 11, 0, 0],
        footL: [0, 0, -legZ - w * 3], footR: [-Math.max(0, w) * 5, 0, -legZ - w * 3],
        upperArmL: [w * 2, 0, 8 + breath], upperArmR: [-w * 2, 0, -8 - breath],
        foreArmL: [-10 - breath * 2, 0, 0], foreArmR: [-10 - breath * 2, 0, 0]
    };
}

const SIT = {
    ...REST, y: 0.52,
    thighL: [-90, 0, 3], thighR: [-90, 0, -3],
    shinL: [90, 0, 0], shinR: [90, 0, 0],
    upperArmL: [-25, 0, 8], upperArmR: [-25, 0, -8],
    foreArmL: [-50, 0, 0], foreArmR: [-50, 0, 0]
};

const GUARD = {
    y: 0.89, hips: [0, -12, 0], spine: [8, -4, 0], chest: [0, -10, 0], head: [-4, 24, 0],
    thighL: [-26, 12, 7], shinL: [32, 0, 0], thighR: [6, 12, -7], shinR: [24, 0, 0],
    footL: [-6, 0, 0], footR: [-28, 0, 0],
    upperArmL: [-38, 0, 12], foreArmL: [-85, 0, 0],
    upperArmR: [-22, 0, -13], foreArmR: [-95, 0, 0]
};
const WINDUP = { ...GUARD, x: -0.03, hips: [0, -22, 0], chest: [0, -24, 0], upperArmR: [5, 0, -18], foreArmR: [-100, 0, 0] };
const PUNCH = {
    ...GUARD, y: 0.87, z: 0.09, hips: [0, 14, 0], spine: [12, 6, 0], chest: [0, 24, 0], head: [-6, -38, 0],
    thighL: [-38, -10, 7], shinL: [44, 0, 0], thighR: [16, -10, -7],
    upperArmR: [-88, 0, -6], foreArmR: [-8, 0, 0], upperArmL: [-15, 0, 18], foreArmL: [-100, 0, 0]
};

const KNEEL = {
    y: 0.55, spine: [12, 0, 0], head: [-20, 0, 0],
    thighL: [-30, 0, 4], thighR: [-20, 0, -4], shinL: [105, 0, 0], shinR: [100, 0, 0],
    upperArmL: [0, 0, 20], upperArmR: [0, 0, -20]
};
const FALL = { y: 0.3, hips: [-45, 0, 0], thighL: [-40, 0, 5], thighR: [-32, 0, -5], shinL: [15, 0, 0], shinR: [25, 0, 0], upperArmL: [-20, 0, 35], upperArmR: [-20, 0, -35] };
const LIE = { y: 0.14, hips: [-90, 0, 0], head: [0, 12, 0], upperArmL: [0, 0, 22], upperArmR: [0, 0, -18], shinL: [8, 0, 0] };

/** Mezcla dos poses (k de 0 a 1) */
function mix(/** @type {Pose} */ a, /** @type {Pose} */ b, /** @type {number} */ k) {
    const lerp = THREE.MathUtils.lerp;
    /** @type {Pose} */
    const out = { x: lerp(a.x ?? 0, b.x ?? 0, k), y: lerp(a.y ?? 0.95, b.y ?? 0.95, k), z: lerp(a.z ?? 0, b.z ?? 0, k) };
    for (const [bone] of BONES) {
        const from = a[bone] ?? [0, 0, 0], to = b[bone] ?? [0, 0, 0];
        out[bone] = from.map((/** @type {number} */ v, /** @type {number} */ i) => lerp(v, to[i], k));
    }
    return out;
}

/** Recorre poses clave [momento 0..1, pose] con arranque y frenada suaves */
function keys(/** @type {[number, Pose][]} */ list) {
    return (/** @type {number} */ t) => {
        const i = Math.max(1, list.findIndex(k => k[0] >= t));
        const [t0, a] = list[i - 1], [t1, b] = list[i];
        return mix(a, b, THREE.MathUtils.smoothstep(t, t0, t1));
    };
}

/** Pose fija con respiración */
const breathing = (/** @type {Pose} */ pose) => (/** @type {number} */ t) => {
    const s = Math.sin(t * Math.PI * 2);
    return { ...pose, chest: [s * 1.5, 0, 0] };
};

/** Ajusta la altura de la cadera para que el punto más bajo apoye en el suelo */
function grounded(/** @type {(t: number) => Pose} */ fn) {
    /** @type {Object.<string, THREE.Object3D>} */
    const rig = {};
    for (const [name, parent, x, y, z] of BONES) {
        rig[name] = new THREE.Object3D();
        rig[name].position.set(x, y, z);
        if (parent) rig[parent].add(rig[name]);
    }
    // grosor del cuerpo alrededor de cada articulación
    const radius = { hips: 0.1, chest: 0.11, head: 0.05, handL: 0.03, handR: 0.03, shinL: 0.06, shinR: 0.06, footL: 0.06, footR: 0.06 };
    return (/** @type {number} */ t) => {
        const pose = fn(t);
        for (const [name] of BONES) {
            const [x, y, z] = (pose[name] ?? [0, 0, 0]).map(THREE.MathUtils.degToRad);
            rig[name].rotation.set(x, y, z);
        }
        rig.hips.position.set(0, pose.y ?? 0.95, 0);
        rig.hips.updateMatrixWorld(true);
        const v = new THREE.Vector3();
        const low = Math.min(...Object.entries(radius).map(([n, r]) => rig[n].getWorldPosition(v).y - r));
        return { ...pose, y: (pose.y ?? 0.95) - low };
    };
}

function createAnimations() {
    return [
        clip("idle", 6, 48, idle),
        clip("walk", 1.1, 32, t => gait(t, WALK)),
        clip("run", 0.7, 28, t => gait(t, RUN)),
        clip("sitting", 4, 16, breathing(SIT)),
        clip("feel", 4, 16, breathing(SIT)),
        clip("lieDown", 4, 16, breathing(LIE)),
        clip("battle", 1.2, 24, t => {
            const s = Math.sin(t * Math.PI * 2);
            return { ...GUARD, x: s * 0.025, y: 0.89 + Math.abs(s) * 0.015, chest: [0, -10 + s * 4, 0] };
        }),
        clip("attack", 0.8, 32, keys([[0, GUARD], [0.3, WINDUP], [0.52, PUNCH], [0.65, PUNCH], [1, GUARD]])),
        // death: reproducir sin loop y con clampWhenFinished
        clip("death", 1.6, 32, grounded(keys([[0, REST], [0.4, KNEEL], [0.7, FALL], [1, LIE]])))
    ];
}

/** @type {Map<string, Promise<any>>} */
const proceduralCache = new Map();

/**
 * Sustituto de GLTFLoader.loadAsync para las URL "procedural:".
 * @param {string} url
 */
export function loadProceduralGltf(url) {
    let promise = proceduralCache.get(url);
    if (!promise) {
        const options = JSON.parse(decodeURIComponent(url.split("?")[1] ?? "%7B%7D"));
        const { scene, animations } = createProceduralHumanoid(options);
        promise = Promise.resolve({ scene, scenes: [scene], animations, cameras: [], userData: {} });
        proceduralCache.set(url, promise);
    }
    return promise;
}
