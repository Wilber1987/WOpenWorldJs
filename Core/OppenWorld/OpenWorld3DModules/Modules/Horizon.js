// Horizonte estilizado: cielo con nubes, cordilleras con bruma, bosque o ciudad.
// Misma API que antes: getHorizonLayout, createOpenWorldGroundGeometry, buildHorizon.

function createRandom(seed) {
    let state = 2166136261;
    for (const ch of String(seed ?? "horizon")) state = Math.imul(state ^ ch.charCodeAt(0), 16777619);
    return () => {
        state = (state + 0x6D2B79F5) | 0;
        let t = Math.imul(state ^ (state >>> 15), state | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function getHorizonLayout(extension, distance) {
    const d = Math.min(Number(distance ?? extension * 0.3) || 0, extension * 0.65);
    return { distance: d, mountainDistance: extension * 2, terrainExtension: extension * 3 };
}

/** Pendiente suave: plano dentro del mapa y sube poco a poco fuera. */
function groundHeight(x, z, width, height, extension, reliefHeight) {
    const rise = Math.min(Number(reliefHeight ?? extension * 0.1), extension * 0.15);
    const outside = Math.max(0, -x, x - width, -z, z - height);
    const t = Math.min(1, Math.max(0, (outside - 4) / (extension * 2.5)));
    return rise * t * t * (3 - 2 * t);
}

export function createOpenWorldGroundGeometry(THREE, o = {}) {
    const width = Number(o.width ?? 1), height = Number(o.height ?? 1);
    const extension = Math.max(1, Number(o.extension ?? 64));
    const e = getHorizonLayout(extension, o.distance).terrainExtension;
    const w = width + e * 2, h = height + e * 2;
    const geo = new THREE.PlaneGeometry(w, h, 96, 96);
    geo.rotateX(-Math.PI / 2);
    geo.translate(width / 2, 0, height / 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
        p.setY(i, groundHeight(p.getX(i), p.getZ(i), width, height, extension, o.reliefHeight));
    }
    geo.computeVertexNormals();
    return geo;
}

/** El color de la niebla manda: así el ciclo día/noche afecta al horizonte. */
function followSky(mesh) {
    mesh.frustumCulled = false;
    mesh.onBeforeRender = (renderer, scene) => {
        if (scene.fog) mesh.material.uniforms.uSky.value.copy(scene.fog.color);
        mesh.material.uniformsNeedUpdate = true;
    };
    return mesh;
}

const LIGHT = "float light = clamp(dot(uSky, vec3(.21,.72,.07)) * 2.4, .1, 1.);";

function createSky(THREE) {
    const material = new THREE.ShaderMaterial({
        uniforms: { uSky: { value: new THREE.Color(0x87a9bd) } },
        side: THREE.BackSide,
        depthTest: false,
        depthWrite: false,
        vertexShader: `
            varying vec3 vDir;
            void main() {
                vDir = position;
                gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
            }`,
        fragmentShader: `
            uniform vec3 uSky;
            varying vec3 vDir;
            float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
            float noise(vec2 p) {
                vec2 i = floor(p), f = fract(p);
                f = f * f * (3. - 2. * f);
                return mix(mix(hash(i), hash(i + vec2(1,0)), f.x),
                           mix(hash(i + vec2(0,1)), hash(i + 1.), f.x), f.y);
            }
            void main() {
                vec3 d = normalize(vDir);
                ${LIGHT}
                vec3 col = mix(uSky, uSky * vec3(.35,.55,.85), smoothstep(.03, .45, d.y));
                vec2 p = d.xz / (max(d.y, 0.) + .16) * 1.6;
                float n = 0., a = .55;
                for (int i = 0; i < 5; i++) { n += a * noise(p); p *= 2.1; a *= .5; }
                float cloud = smoothstep(.5, .68, n) * smoothstep(.02, .14, d.y);
                col = mix(col, mix(uSky, vec3(1.), .8 * light), cloud);
                gl_FragColor = vec4(col, 1.);
            }`
    });
    const sky = followSky(new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), material));
    sky.renderOrder = -1000;
    return sky;
}

/** Anillo de montañas. El pie se funde con la bruma. */
function createRidge(THREE, random, cx, cz, radius, maxH, color, haze, peaks) {
    const segments = 360;
    const pos = [], level = [], shade = [], index = [];
    const phase = [random() * 6.28, random() * 6.28, random() * 6.28];
    const centers = Array.from({ length: peaks }, (_, i) => (i + random() * 0.4) / peaks * Math.PI * 2);

    const profile = (a) => {
        const rough = Math.sin(a * 7 + phase[0]) * 0.5 + Math.sin(a * 17 + phase[1]) * 0.3
            + Math.sin(a * 41 + phase[2]) * 0.12;
        if (!peaks) return maxH * (0.6 + 0.4 * rough);
        let peak = 0;
        for (const c of centers) {
            const d = Math.atan2(Math.sin(a - c), Math.cos(a - c));
            const q = d / (d < 0 ? 0.24 : 0.36);
            peak = Math.max(peak, Math.exp(-Math.pow(Math.abs(q), 1.4)));
        }
        return maxH * Math.max(0.05, 0.18 + 0.82 * peak + 0.09 * rough);
    };

    for (let i = 0; i <= segments; i++) {
        const a = i / segments * Math.PI * 2;
        const x = cx + Math.cos(a) * radius, z = cz + Math.sin(a) * radius;
        const h = profile(a);
        const s = profile(a + 0.02) > h ? 0.88 : 1.08; // ladera en sombra / con luz
        pos.push(x, -20, z, x, h, z);
        level.push(0, h / maxH);
        shade.push(s, s);
        if (i < segments) {
            const k = i * 2;
            index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
        }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("level", new THREE.Float32BufferAttribute(level, 1));
    geo.setAttribute("shade", new THREE.Float32BufferAttribute(shade, 1));
    geo.setIndex(index);

    const material = new THREE.ShaderMaterial({
        uniforms: {
            uSky: { value: new THREE.Color(0x87a9bd) },
            uColor: { value: new THREE.Color(color) },
            uHaze: { value: haze }
        },
        side: THREE.DoubleSide,
        vertexShader: `
            attribute float level; attribute float shade;
            varying float vLevel; varying float vShade;
            void main() {
                vLevel = level; vShade = shade;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
            }`,
        fragmentShader: `
            uniform vec3 uSky; uniform vec3 uColor; uniform float uHaze;
            varying float vLevel; varying float vShade;
            void main() {
                ${LIGHT}
                float mist = mix(.95, uHaze, smoothstep(0., .75, vLevel));
                gl_FragColor = vec4(mix(uColor * vShade * light, uSky, mist), 1.);
            }`
    });
    return followSky(new THREE.Mesh(geo, material));
}

function instanced(THREE, geometry, material, items) {
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    items.forEach((it, i) => {
        m.compose(new THREE.Vector3(it.x, it.y, it.z), q, new THREE.Vector3(it.sx, it.sy, it.sz));
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, new THREE.Color(it.color));
    });
    mesh.frustumCulled = false;
    mesh.userData._shadowSet = true;
    return mesh;
}

/** Punto aleatorio fuera del mapa, entre `min` y `max` unidades del borde. */
function outsidePoint(random, width, height, min, max) {
    let x, z, out;
    do {
        x = -max + random() * (width + max * 2);
        z = -max + random() * (height + max * 2);
        out = Math.max(-x, x - width, -z, z - height);
    } while (out < min);
    return { x, z };
}

export function buildHorizon(THREE, o = {}) {
    const width = Number(o.width ?? 1), height = Number(o.height ?? 1);
    const biome = String(o.biome ?? "nature").toLowerCase();
    const extension = Math.max(1, Number(o.extension ?? 64));
    const random = createRandom(o.seed ?? `${width}x${height}:${biome}`);
    const pick = (list) => list[Math.floor(random() * list.length)];
    const ground = (x, z) => groundHeight(x, z, width, height, extension, o.reliefHeight);
    const group = new THREE.Group();
    group.name = `Horizon_${biome}`;
    group.userData.isHorizon = true;
    group.add(createSky(THREE));

    const cx = width / 2, cz = height / 2;
    const R = Math.hypot(cx, cz) + extension * 1.6;
    const scale = (o.mountainHeight ? o.mountainHeight / (extension * 0.68) : 1)
        * (biome === "mountains" ? 1.25 : 1);
    // radio, altura, color, bruma, número de picos
    const layers = [
        [R * 3, R * 3 * 0.09, 0x5f7f9e, 0.7, 0],
        [R * 2.2, R * 2.2 * 0.17 * scale, 0x466583, 0.45, 5],
        [R * 1.5, R * 1.5 * 0.06, 0x47705f, 0.35, 0],
        [R, R * 0.045, 0x3f6b40, 0.2, 0]
    ];
    for (const [r, h, color, haze, peaks] of layers) {
        group.add(createRidge(THREE, random, cx, cz, r, h, color, haze, peaks));
    }

    // if (biome === "city") {
    //     const items = [];
    //     for (let i = 0; i < 160; i++) {
    //         const { x, z } = outsidePoint(random, width, height, extension * 0.4, extension * 1.6);
    //         const h = 4 + random() * random() * 14;
    //         items.push({
    //             x, z, y: ground(x, z) + h / 2 - 0.5,
    //             sx: 4 + random() * 5, sy: h, sz: 4 + random() * 5,
    //             color: pick([0x8f6a5c, 0xb0a48f, 0x77879a, 0x9a8f86, 0x6f7c85])
    //         });
    //     }
    //     const material = new THREE.MeshLambertMaterial();
    //     material.onBeforeCompile = (shader) => {
    //         shader.vertexShader = "varying vec3 vW;\n" + shader.vertexShader.replace(
    //             "#include <project_vertex>",
    //             "#include <project_vertex>\nvW = (instanceMatrix * vec4(transformed, 1.)).xyz;"
    //         );
    //         shader.fragmentShader = "varying vec3 vW;\n" + shader.fragmentShader.replace(
    //             "#include <color_fragment>",
    //             `#include <color_fragment>
    //             diffuseColor.rgb *= 1. - .45 * step(.4, fract((vW.x + vW.z) / 1.4))
    //                 * step(.45, fract(vW.y / 1.8));`
    //         );
    //     };
    //     group.add(instanced(THREE, new THREE.BoxGeometry(1, 1, 1), material, items));
    // } else {
    //     const items = [];
    //     const addTree = (x, z) => {
    //         const out = Math.max(-x, x - width, -z, z - height);
    //         if (out < 5) return;
    //         const h = 3 + random() * 3.5;
    //         const r = h * (0.25 + random() * 0.12);
    //         items.push({
    //             x, z, y: ground(x, z) + h / 2 - 0.2, sx: r, sy: h, sz: r,
    //             color: pick([0x2f5d34, 0x3b6e3a, 0x4a7c3f, 0x567f45])
    //         });
    //     };
    //     for (let c = 0; c < 110; c++) {
    //         const p = outsidePoint(random, width, height, 8, extension * 1.5);
    //         for (let i = 0; i < 12; i++) {
    //             addTree(p.x + (random() - 0.5) * 16, p.z + (random() - 0.5) * 16);
    //         }
    //     }
    //     group.add(instanced(
    //         THREE, new THREE.ConeGeometry(1, 1, 7),
    //         new THREE.MeshLambertMaterial({ flatShading: true }), items
    //     ));
    // }
    return group;
}
