// Uso: node migrar.mjs --html in.html --out out.html --fbx anim.fbx --nombre battle_x [--skin ref.fbx] [--reemplazar]
import fs from 'node:fs';
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
globalThis.self = globalThis.window = globalThis;
globalThis.document = { createElementNS: () => ({ addEventListener() { }, removeEventListener() { }, style: {} }) };
console.warn = () => { };

const fail = m => { console.log('ERROR: ' + m); process.exit(1); };
const argv = process.argv.slice(2), opt = k => { const i = argv.indexOf('--' + k); return i < 0 ? null : argv[i + 1]; };
const [html, out, fbx, name, skin] = ['html', 'out', 'fbx', 'nombre', 'skin'].map(opt);
if (!html || !out || !fbx || !name) fail('faltan argumentos: --html --out --fbx --nombre');
if (html === out) fail('--out debe ser un archivo distinto de --html');
if (fs.existsSync(out)) fail('ya existe ' + out);
for (const f of [html, fbx, skin].filter(Boolean)) if (!fs.existsSync(f)) fail('no existe ' + f);
if (!/^[A-Za-z0-9_-]+$/.test(name)) fail('el nombre solo admite letras, números, _ y -');


const page = fs.readFileSync(html, 'utf8');
const mark = 'const MOCAP = ', start = page.indexOf(mark) + mark.length;
if (start < mark.length) fail('el HTML no contiene MOCAP (usa la versión 13 o posterior)');
const end = page.indexOf(';\n', start);
const data = JSON.parse(page.slice(start, end));
if (data.clips[name] && !argv.includes('--reemplazar')) fail('ya existe la animación ' + name);

const load = f => { const b = fs.readFileSync(f); return new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), ''); };
const short = n => n.replace(/^mixamorig\d*:?/, '');
const source = { hips: 'Hips', spine: 'Spine', chest: 'Spine2', neck: 'Neck', head: 'Head' };
for (const [s, side] of [['L', 'Left'], ['R', 'Right']])
    for (const [a, b] of [['clavicle', 'Shoulder'], ['upperArm', 'Arm'], ['foreArm', 'ForeArm'], ['hand', 'Hand'], ['thigh', 'UpLeg'], ['shin', 'Leg'], ['foot', 'Foot']])
        source[a + s] = side + b;

const root = load(fbx), nodes = {}, tpose = {};
root.traverse(o => { nodes[short(o.name)] ??= o; });
(skin ? load(skin) : root).traverse(o => o.skeleton?.bones.forEach((b, i) => { tpose[short(b.name)] = o.skeleton.boneInverses[i].clone().invert(); }));
if (!tpose.Hips) fail('SIN_POSE_T: el FBX no trae malla; añade --skin con un FBX «With Skin» del mismo personaje');
const missing = data.bones.map(b => source[b]).filter(n => !nodes[n] || !tpose[n]);
if (missing.length) fail('faltan huesos de Mixamo: ' + missing.join(', '));
const clip = [...root.animations].sort((a, b) => b.duration - a.duration)[0];
if (!clip || clip.duration < 0.1) fail('el FBX no contiene animación');

const rest = n => { const p = new THREE.Vector3(), q = new THREE.Quaternion(); tpose[n].decompose(p, q, new THREE.Vector3()); return { p, q }; };
const from = rest('Hips').p, height = from.y - Math.min(rest('LeftToeBase').p.y, rest('RightToeBase').p.y);
const mixer = new THREE.AnimationMixer(root);
mixer.clipAction(clip).play();
const count = Math.round(clip.duration * 30) + 1, q = [], p = [];
for (let f = 0; f < count; f++) {
    mixer.setTime(Math.min(clip.duration * f / (count - 1), clip.duration - 1e-4));
    root.updateMatrixWorld(true);
    for (const b of data.bones)
        q.push(...nodes[source[b]].getWorldQuaternion(new THREE.Quaternion()).multiply(rest(source[b]).q.invert()).toArray().map(x => Math.round(x * 32767)));
    p.push(nodes.Hips.getWorldPosition(new THREE.Vector3()).sub(from).divideScalar(height));
}
// En las muertes se conserva el desplazamiento; en el resto se resta el avance
const death = /(^|_)death/.test(name), a = p[0], b = death ? p[0] : p[count - 1];
const move = p.flatMap((v, f) => { const t = f / (count - 1); return [v.x - (a.x + (b.x - a.x) * t), v.y, v.z - (a.z + (b.z - a.z) * t)]; }).map(x => +x.toFixed(4));
if (![...q, ...move].every(Number.isFinite)) fail('la conversión produjo valores no numéricos');

data.clips[name] = { d: +clip.duration.toFixed(4), q: Buffer.from(new Int16Array(q).buffer).toString('base64'), p: move };
fs.writeFileSync(out, page.slice(0, start) + JSON.stringify(data) + page.slice(end));
console.log(`OK ${name} duracion=${clip.duration.toFixed(2)}s cuadros=${count} clips=${Object.keys(data.clips).length} salida=${out}`);
