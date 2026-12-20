//@ts-check
import { ApartmentShell } from "./ApartmentShell.js";
import { mergeConfig } from "../Structures/config.js";
import { addFactory, interiorMaterials } from "../Miscellaneous/ModernInteriors.js";
import { ModernProp, WorldObject } from "../WorldObjectModels.js";
import { SeatObject } from "../Miscellaneous/SeatObject.js";

const PLAN_W = 17.5;
const PLAN_D = 13;

// Generador pseudoaleatorio con semilla: la textura sale igual en cada carga
function seededRandom(seed) {
    return () => {
        seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Pinta madera en un lienzo que se repite sin costuras.
 * floor = true: tablas con juntas alternadas. false: chapa continua para muebles.
 */
function paintWood(ctx, size, r, g, b, floor) {
    const rand = seededRandom(floor ? 11 : 29);
    const tone = (f, warm = 0, a = 1) => {
        const c = (v) => Math.max(0, Math.min(255, Math.round(v)));
        return `rgba(${c(r * f + warm)}, ${c(g * f)}, ${c(b * f - warm)}, ${a})`;
    };

    // Una tabla con su veta. Las ondas tienen periodo = size para que el borde case.
    const grain = (x, y, len, height, lines) => {
        const phase = rand() * Math.PI * 2;
        const amp = height * (floor ? 0.07 : 0.007);
        const wave = 1 + Math.floor(rand() * 2);
        for (let i = 0; i < lines; i++) {
            const gy = y + rand() * height;
            const dark = rand() > 0.3;
            ctx.strokeStyle = dark
                ? tone(0.66, 6, 0.1 + rand() * 0.22)
                : tone(1.18, 4, 0.1 + rand() * 0.2);
            ctx.lineWidth = 0.6 + rand() * (dark ? 2.4 : 4);
            ctx.beginPath();
            for (let px = x; px <= x + len + 16; px += 16) {
                const py = gy + Math.sin((px / size) * Math.PI * 2 * wave + phase) * amp
                    + Math.sin((px / size) * Math.PI * 10 + i) * 1.2;
                px === x ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
            }
            ctx.stroke();
        }
        // Poros
        for (let i = 0; i < lines * 5; i++) {
            ctx.fillStyle = tone(0.55, 4, 0.25);
            ctx.fillRect(x + rand() * len, y + rand() * height, 2 + rand() * 7, 1);
        }
    };

    if (!floor) {
        ctx.fillStyle = tone(1);
        ctx.fillRect(0, 0, size, size);
        // Franjas anchas de tono
        for (let i = 0; i < 14; i++) {
            const y = rand() * size, h = 20 + rand() * 90;
            ctx.fillStyle = tone(rand() > 0.5 ? 1.09 : 0.9, 5, 0.35);
            for (const oy of [-size, 0, size]) ctx.fillRect(0, y + oy, size, h);
        }
        grain(0, 0, size, size, 230);
        return;
    }

    const rows = 10;
    const rowH = size / rows;
    for (let row = 0; row < rows; row++) {
        const y = Math.round(row * rowH);
        const h = Math.round((row + 1) * rowH) - y;
        const start = rand() * size;
        const cut = size * (0.35 + rand() * 0.3);
        for (const [x0, len] of [[start, cut], [start + cut, size - cut]]) {
            const f = 0.88 + rand() * 0.24;
            const warm = (rand() - 0.5) * 14;
            const seed = Math.floor(rand() * 1e9);
            // Se dibuja dos veces (x y x - size) para que la tabla dé la vuelta
            for (const x of [x0, x0 - size]) {
                ctx.save();
                ctx.beginPath();
                ctx.rect(x, y, len, h);
                ctx.clip();
                ctx.fillStyle = tone(f, warm);
                ctx.fillRect(x, y, len, h);
                const keep = seededRandom(seed);
                for (let i = 0; i < 4; i++) {
                    ctx.fillStyle = tone(f * (keep() > 0.5 ? 1.1 : 0.9), warm, 0.4);
                    ctx.fillRect(x, y + keep() * h, len, 6 + keep() * 22);
                }
                grain(x, y, len, h, 20);
                if (keep() > 0.72) { // nudo
                    const kx = x + len * (0.2 + keep() * 0.6), ky = y + h * (0.3 + keep() * 0.4);
                    for (let ring = 4; ring >= 1; ring--) {
                        ctx.fillStyle = tone(0.5 + ring * 0.07, 8, 0.35);
                        ctx.beginPath();
                        ctx.ellipse(kx, ky, ring * 7, ring * 2.6, 0, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
                // Junta: sombra oscura y filo iluminado
                ctx.fillStyle = tone(0.5, 4, 0.8);
                ctx.fillRect(x, y, len, 2);
                ctx.fillRect(x, y, 2, h);
                ctx.fillStyle = tone(1.3, 0, 0.45);
                ctx.fillRect(x, y + 2, len, 1);
                ctx.restore();
            }
        }
    }
}

const canvasCache = new Map();

function makePlanCanvas(THREE, kind, hexColor) {
    const key = `${kind}|${hexColor}`;
    if (canvasCache.has(key)) return canvasCache.get(key);

    const isWood = kind === "wood" || kind === "veneer";
    const size = isWood ? 1024 : 512;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");

    // getHex() devuelve el color en sRGB; col.r/g/b son lineales y oscurecían la textura.
    const hex = new THREE.Color(hexColor).getHex();
    const r = (hex >> 16) & 255;
    const g = (hex >> 8) & 255;
    const b = hex & 255;
    const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));

    if (!isWood) ctx.scale(size / 256, size / 256); // el resto se dibuja en 256 x 256
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    ctx.fillRect(0, 0, size, size);

    if (isWood) {
        paintWood(ctx, size, r, g, b, kind === "wood");
    } else if (kind === "tile_geo") {
        const cells = 4;
        const cs = 256 / cells;
        for (let gy = 0; gy < cells; gy++) {
            for (let gx = 0; gx < cells; gx++) {
                const x0 = gx * cs;
                const y0 = gy * cs;
                ctx.fillStyle = "#e8e5de";
                ctx.fillRect(x0, y0, cs, cs);

                ctx.fillStyle = "#1f3a5c";
                ctx.beginPath();
                ctx.moveTo(x0 + cs * 0.5, y0);
                ctx.lineTo(x0 + cs, y0 + cs * 0.5);
                ctx.lineTo(x0 + cs * 0.5, y0 + cs);
                ctx.lineTo(x0, y0 + cs * 0.5);
                ctx.closePath();
                ctx.fill();

                ctx.fillStyle = "#e8e5de";
                ctx.beginPath();
                ctx.arc(x0 + cs * 0.5, y0 + cs * 0.5, cs * 0.16, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = "#c9773f";
                ctx.beginPath();
                ctx.arc(x0 + cs * 0.5, y0 + cs * 0.5, cs * 0.07, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = "#b9b4aa"; // junta
                ctx.fillRect(x0, y0, cs, 1);
                ctx.fillRect(x0, y0, 1, cs);
            }
        }
    } else if (kind === "fabric") {
        for (let p = 0; p < 256; p += 3) {
            ctx.fillStyle = p % 2 ? "rgba(255, 255, 255, 0.09)" : "rgba(0, 0, 0, 0.08)";
            ctx.fillRect(p, 0, 1, 256);
            ctx.fillRect(0, p, 256, 1);
        }
    } else if (kind === "rug") {
        for (let i = 0; i < 2000; i++) {
            const px = (i * 73) % 256;
            const py = (i * 41) % 256;
            const n = ((i * 13) % 15) - 7;
            ctx.fillStyle = `rgb(${clamp(r + n)}, ${clamp(g + n)}, ${clamp(b + n)})`;
            ctx.fillRect(px, py, 2, 2);
        }
        ctx.fillStyle = "rgba(120, 138, 145, 0.35)";
        ctx.fillRect(20, 20, 95, 85);
        ctx.fillStyle = "rgba(190, 168, 135, 0.35)";
        ctx.fillRect(130, 125, 100, 100);
    } else {
        for (let i = 0; i < 600; i++) {
            const px = (i * 61) % 256;
            const py = (i * 97) % 256;
            const n = ((i * 7) % 9) - 4;
            ctx.fillStyle = `rgba(${clamp(r + n)}, ${clamp(g + n)}, ${clamp(b + n)}, 0.14)`;
            ctx.fillRect(px, py, 2, 2);
        }
    }

    canvasCache.set(key, canvas);
    return canvas;
}

function makePlanTexture(THREE, kind, hexColor, repeatX = 2, repeatY = 2) {
    const tex = new THREE.CanvasTexture(makePlanCanvas(THREE, kind, hexColor));
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(Math.max(0.05, repeatX), Math.max(0.05, repeatY));
    tex.anisotropy = 8; // evita que el suelo se vea borroso en ángulo
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
}

/**
 * Caja con esquinas y aristas redondeadas, CENTRADA en el origen.
 * UVs en metros, para que la veta y la tela no se estiren según el tamaño de la pieza.
 */
function makeRoundedBox(THREE, width, height, depth, radius = 0.02, seg = 3) {
    const r = Math.max(0.001, Math.min(radius, width / 2, height / 2, depth / 2));
    const n = seg * 2 + 1;
    const geo = new THREE.BoxGeometry(width, height, depth, n, n, n);
    const pos = geo.attributes.position;
    const nor = geo.attributes.normal;
    const uv = geo.attributes.uv;
    const half = [width / 2, height / 2, depth / 2];

    for (let i = 0; i < pos.count; i++) {
        const face = [nor.getX(i), nor.getY(i), nor.getZ(i)];
        // Concentrar las subdivisiones en las esquinas
        const p = [pos.getX(i), pos.getY(i), pos.getZ(i)].map((v, a) => {
            const k = Math.round((v / half[a] + 1) * 0.5 * n);
            return k <= seg ? -half[a] + r * (k / seg) : half[a] - r * ((n - k) / seg);
        });
        const inner = p.map((v, a) => Math.max(-half[a] + r, Math.min(half[a] - r, v)));
        const dir = p.map((v, a) => v - inner[a]);
        const len = Math.hypot(...dir) || 1;
        const q = inner.map((v, a) => v + (dir[a] / len) * r);
        pos.setXYZ(i, q[0], q[1], q[2]);
        nor.setXYZ(i, dir[0] / len, dir[1] / len, dir[2] / len);

        if (Math.abs(face[0]) > 0.5) uv.setXY(i, q[2], q[1]);
        else if (Math.abs(face[1]) > 0.5) uv.setXY(i, q[0], q[2]);
        else uv.setXY(i, q[0], q[1]);
    }
    return geo;
}

function makeContactShadowTexture(THREE) {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    for (let i = 0; i < 20; i++) {
        ctx.fillStyle = "rgba(0, 0, 0, 0.045)";
        ctx.fillRect(i * 1.6, i * 1.6, 128 - i * 3.2, 128 - i * 3.2);
    }
    return new THREE.CanvasTexture(canvas);
}

function makeOvalTubGeo(THREE) {
    const pts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.58, 0.0),
        new THREE.Vector2(0.76, 0.14),
        new THREE.Vector2(0.82, 0.48),
        new THREE.Vector2(0.76, 0.56),
        new THREE.Vector2(0.64, 0.54),
        new THREE.Vector2(0.56, 0.24),
        new THREE.Vector2(0.0, 0.22)
    ];
    const geo = new THREE.LatheGeometry(pts, 28);
    geo.scale(1.12, 1.0, 0.68);
    return geo;
}

export class PlanoApartmentShell extends ApartmentShell {
    static config = {
        width: PLAN_W,
        depth: PLAN_D,
        wallHeight: 3.1,
        doorHeight: 2.3,
        hasCeiling: true,
        hasFurnishings: true,
        furnitureScale: 1.3,      // 1 = medidas reales en metros
        interiorLight: 0.6,       // multiplica las luces propias del apartamento
        wallThickness: 0.34,
        doorInteractionRadius: 2.0,
        wallFadeEnabled: true,
        wallFadeDistance: 1.8,   // Distancia en metros locales a la que empieza a hacerse transparente
        wallMinOpacity: 0.22,     // Opacidad mínima cuando la cámara está pegada al muro
        autoOpen: true,
        doorAction: null,
        doorEvents: [],
        lighting: { mood: "warm", intensity: 0.72 },
        style: {
            wallType: "plaster",
            wallColor: "#e6e0d6",
            accentType: "plaster",
            accentColor: "#d3cec5",
            doorColor: "#d6d1c7",
            frameColor: "#f2efe9",
            floorZones: null
        },
        doors: null
    };

    constructor(x, y, options = {}) {
        const cfg = mergeConfig(PlanoApartmentShell.config, options);
        const { width: w, depth: d } = cfg;

        const sx = w / PLAN_W;
        const sz = d / PLAN_D;

        const defaultFloorZones = [
            [0, 0, 5.55 * sx, 5.64 * sz, "wood", "#c4813f"],
            [5.55 * sx, 0, 9.25 * sx, 5.64 * sz, "tile_geo", "#e6e4df"],
            [9.25 * sx, 0, 14.55 * sx, 5.64 * sz, "wood", "#c4813f"],
            [14.55 * sx, 0, w, 4.23 * sz, "concrete", "#8fa3b3"],
            [14.55 * sx, 4.23 * sz, w, 10.81 * sz, "tile_geo", "#e6e4df"],
            [0, 5.64 * sz, 14.55 * sx, d, "wood", "#d2a266"],
            [14.55 * sx, 10.81 * sz, w, d, "wood", "#d2a266"]
        ];

        const t = cfg.wallThickness;
        const defaultDoors = [
            {
                doorKeyId: "entrance",
                isExterior: true,
                x: 15.53 * sx,
                z: d - t * 0.5,
                width: 1.3,
                rotY: 0,
                open: false,
                openAngle: 1.45
            },
            {
                doorKeyId: "bed_left_door",
                isExterior: false,
                x: 5.55 * sx,
                z: 4.23 * sz,
                width: 1.15,
                rotY: Math.PI / 2,
                open: false,
                openAngle: -1.45
            },
            {
                doorKeyId: "bath_door",
                isExterior: false,
                x: 7.4 * sx,
                z: 5.64 * sz,
                width: 1.1,
                rotY: 0,
                open: false,
                openAngle: 1.45
            },
            {
                doorKeyId: "bed_right_door",
                isExterior: false,
                x: 9.25 * sx,
                z: 4.23 * sz,
                width: 1.15,
                rotY: Math.PI / 2,
                open: false,
                openAngle: 1.45
            },
            {
                doorKeyId: "kitchen_door",
                isExterior: false,
                x: 14.55 * sx,
                z: 7.28 * sz,
                width: 1.2,
                rotY: Math.PI / 2,
                open: false,
                openAngle: -1.45
            }
        ];

        super(x, y, {
            ...options,
            ...cfg,
            hasCeiling: options.hasCeiling ?? cfg.hasCeiling ?? true,
            style: {
                ...cfg.style,
                floorZones: cfg.style.floorZones ?? defaultFloorZones
            },
            doors: cfg.doors ?? defaultDoors
        });

        this.hasCeiling = options.hasCeiling ?? cfg.hasCeiling ?? true;
        this._sx = sx;
        this._sz = sz;
        this._wallThickness = cfg.wallThickness;
        this.furnitureScale = cfg.furnitureScale ?? 1.3;
        this.interiorLight = cfg.interiorLight ?? 0.6;
        this.hasFurnishings = cfg.hasFurnishings ?? true;
        this.wallFadeEnabled = cfg.wallFadeEnabled ?? true;
        this.wallFadeDistance = cfg.wallFadeDistance ?? 1.8;
        this.wallMinOpacity = cfg.wallMinOpacity ?? 0.22;
        this._wallMeshes = [];
    }

    _getCameraPosition(engine) {
        const cam = engine?.renderer?.camera ?? engine?.camera ?? engine?.activeCamera ?? null;
        return cam?.position && typeof cam.position.x === "number" ? cam.position : null;
    }

    _updateWallTransparency(engine, delta = 0.016) {
        if (!this._wallMeshes?.length) return;
        const dt = Math.min(delta || 0.016, 0.1);
        const camPos = this.wallFadeEnabled ? this._getCameraPosition(engine) : null;

        let localCam = null;
        if (camPos) {
            // _toLocal espera (wx, wy) donde wy corresponde a wz en el mundo
            const loc = this._toLocal(camPos.x, camPos.z);
            localCam = {
                x: loc.lx,
                y: (camPos.y - 0.12) / (loc.scale || 1),
                z: loc.ly
            };
        }

        for (const mesh of this._wallMeshes) {
            if (!mesh.material) continue;
            let targetOpacity = 1.0;

            if (localCam) {
                const halfX = (mesh.geometry.parameters?.width ?? 0.3) * 0.5;
                const halfY = (mesh.geometry.parameters?.height ?? this.wallHeight) * 0.5;
                const halfZ = (mesh.geometry.parameters?.depth ?? 0.3) * 0.5;

                // mesh.position ya está desplazado en -w/2 y -d/2 en el grupo local
                const cx = mesh.position.x + this.baseW * 0.5;
                const cy = mesh.position.y - 0.12;
                const cz = mesh.position.z + this.baseH * 0.5;

                const dx = Math.max(0, Math.abs(localCam.x - cx) - halfX);
                const dy = Math.max(0, Math.abs(localCam.y - cy) - halfY);
                const dz = Math.max(0, Math.abs(localCam.z - cz) - halfZ);
                const dist = Math.hypot(dx, dy, dz);

                if (dist < this.wallFadeDistance) {
                    const t = Math.max(0, Math.min(1, dist / this.wallFadeDistance));
                    targetOpacity = this.wallMinOpacity + (1.0 - this.wallMinOpacity) * t;
                }
            }

            mesh.material.opacity += (targetOpacity - mesh.material.opacity) * Math.min(1, dt * 12);
            mesh.material.depthWrite = mesh.material.opacity > 0.85;
            mesh.visible = mesh.material.opacity > 0.02;
        }
    }

    /**
     * Construye muros de contención perimetrales completos + divisiones internas
     * para evitar fugas hacia el exterior o vacíos en el contorno.
     */
    _buildWalls(w, d, t) {
        const h = t / 2;
        const sx = w / PLAN_W;
        const sz = d / PLAN_D;

        const runs = [
            // Contención perimetral continua (4 lados cerrados)
            ["x", 0, t, 0, w, false],
            ["x", d - t, d, 0, w, false],
            ["z", 0, t, 0, d, false],
            ["z", w - t, w, 0, d, false],

            // División horizontal principal entre zona superior y zona inferior
            ["x", 5.64 * sz - h, 5.64 * sz + h, 0, 5.55 * sx, true],
            ["x", 5.64 * sz - h, 5.64 * sz + h, 5.55 * sx, 9.25 * sx, false],
            ["x", 5.64 * sz - h, 5.64 * sz + h, 9.25 * sx, 14.55 * sx, true],

            // Tabiques verticales superiores (dormitorio izq | baño | dormitorio der | cocina/balcón)
            ["z", 5.55 * sx - h, 5.55 * sx + h, 0, 5.64 * sz, false],
            ["z", 9.25 * sx - h, 9.25 * sx + h, 0, 5.64 * sz, false],
            ["z", 14.55 * sx - h, 14.55 * sx + h, 0, 10.81 * sz, false],

            // Cierre horizontal bajo cocina/balcón
            ["x", 10.81 * sz - h, 10.81 * sz + h, 14.55 * sx, w, true]
        ];

        this._wallRects = [];
        this._lintels = [];
        const used = new Set();
        const EPS = 1e-3;

        for (const [axis, b0, b1, from, to, accent] of runs) {
            const wantRot = axis === "x" ? 0 : Math.PI / 2;
            const cuts = [];

            for (const dr of this.doors) {
                if (Math.abs((dr.rotY ?? 0) - wantRot) > EPS) continue;
                const band = axis === "x" ? dr.z : dr.x;
                const along = axis === "x" ? dr.x : dr.z;
                if (band < b0 - EPS || band > b1 + EPS) continue;
                if (along < from - EPS || along > to + EPS) continue;
                used.add(dr);
                cuts.push([along - dr.width / 2, along + dr.width / 2]);
            }
            cuts.sort((a, b) => a[0] - b[0]);

            let cursor = from;
            for (const [c0, c1] of [...cuts, [to, to]]) {
                if (c0 - cursor > 0.01) {
                    this._wallRects.push(axis === "x"
                        ? [cursor, b0, c0, b1, accent]
                        : [b0, cursor, b1, c0, accent]);
                }
                if (c1 > c0) {
                    this._lintels.push(axis === "x"
                        ? { cx: (c0 + c1) / 2, cz: (b0 + b1) / 2, sx: c1 - c0, sz: b1 - b0, accent }
                        : { cx: (b0 + b1) / 2, cz: (c0 + c1) / 2, sx: b1 - b0, sz: c1 - c0, accent });
                }
                cursor = Math.max(cursor, c1);
            }
        }
    }

    /** Posición [x, z, giro] de los muebles usables, en coordenadas del plano. */
    _seatLayout() {
        const w = this.baseW, d = this.baseH;
        const h = (this._wallThickness ?? 0.34) / 2;
        const t = h * 2;
        const sx = this._sx, sz = this._sz;
        const s = Math.min(sx, sz) * (this.furnitureScale ?? 1);

        const loungeX = Math.max(2.75 * sx, t + (1.75 + 0.47) * s);
        const tableZ = 9.55 * sz;
        const diningX = 11.4 * sx;
        const diningZ = 8.9 * sz;

        return {
            s, loungeX, tableZ, diningX, diningZ,
            pieces: {
                sofa: [loungeX, d - t - 0.52 * s, 0],
                chairLeft: [loungeX - 1.75 * s, tableZ, Math.PI / 2],
                chairRight: [loungeX + 1.75 * s, tableZ, -Math.PI / 2],
                diningChairA: [diningX - 0.48 * s, diningZ - 0.66 * s, 0],
                diningChairB: [diningX + 0.48 * s, diningZ - 0.66 * s, 0],
                diningChairC: [diningX - 0.48 * s, diningZ + 0.66 * s, Math.PI],
                diningChairD: [diningX + 0.48 * s, diningZ + 0.66 * s, Math.PI],
                bedLeft: [3.05 * sx, t + 1.2 * s, 0],
                bedRight: [14.55 * sx - h - 1.2 * s, 3.45 * sz, -Math.PI / 2]
            }
        };
    }

    /** Activa sillas, sofá y camas: el propio apartamento las gestiona. */
    _activateSeats(engine) {
        this._seats = this.createSeats();
        for (const seat of this._seats) seat.render(engine);

        this._onSeatKey = (/** @type {KeyboardEvent} */ e) => {
            if (e.repeat || e.code !== `Key${this.interactionKey.toUpperCase()}` || engine.isInteracting) return;
            // Primero el mueble ocupado (para levantarse); si no, el más cercano
            const seat = this._seats.find(s => s._partySeated.length)
                ?? this._seats.filter(s => s.isNear)
                    .sort((a, b) => a.interactionDistance - b.interactionDistance)[0];
            seat?.toggle();
        };
        window.addEventListener("keydown", this._onSeatKey);
    }

    update(engine, delta = 0.016) {
        super.update(engine, delta);
        for (const seat of this._seats ?? []) seat.update(engine, delta);
    }

    destroy() {
        if (this._onSeatKey) window.removeEventListener("keydown", this._onSeatKey);
        for (const seat of this._seats ?? []) seat.destroy();
        this._seats = [];
        super.destroy();
    }

    /** Crea las zonas interactivas sobre sillas, sofá y camas. */
    createSeats() {
        if (!this.hasFurnishings) return [];
        const { s, pieces } = this._seatLayout();
        const scale = this.scale || 1;
        const rot = this.rotation ?? 0;

        // Punto del plano (x, z) -> tiles del mundo
        const toWorld = (px, pz) => {
            const dx = (px - this.baseW / 2) * scale, dz = (pz - this.baseH / 2) * scale;
            return {
                x: this.centerX + dx * Math.cos(rot) + dz * Math.sin(rot),
                y: this.centerY - dx * Math.sin(rot) + dz * Math.cos(rot)
            };
        };

        // Medidas locales de cada mueble. spots: [x, z] por plaza; face: hacia dónde mira
        const types = {
            sofa: { size: [2.7, 1.0], spots: [[0, -0.15], [-0.75, -0.15], [0.75, -0.15]], face: Math.PI, height: 0 },
            lounge: { size: [0.9, 0.9], spots: [[0, 0.05]], face: 0, height: 0 },
            dining: { size: [0.55, 0.55], spots: [[0, 0.02]], face: 0, height: 0 },
            bed: { size: [1.95, 2.3], spots: [[-0.43, 0.1], [0.43, 0.1]], face: 0, height: 0.57, pose: "lieDown" }
        };
        const typeOf = (name) => name === "sofa" ? types.sofa
            : name.startsWith("bed") ? types.bed
                : name.startsWith("dining") ? types.dining : types.lounge;

        return Object.entries(pieces).map(([name, [px, pz, ry]]) => {
            const type = typeOf(name);
            const cos = Math.cos(ry), sin = Math.sin(ry);
            const at = ([lx, lz]) => toWorld(px + (lx * cos + lz * sin) * s, pz + (-lx * sin + lz * cos) * s);

            const [hw, hd] = [type.size[0] / 2, type.size[1] / 2];
            const corners = [[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd]].map(at);
            const xs = corners.map(c => c.x), ys = corners.map(c => c.y);

            const spots = type.spots.map(p => ({
                ...at(p),
                yaw: ry + rot + type.face,
                height: type.height * s * scale
            }));
            return new SeatObject(
                { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) },
                spots,
                { pose: type.pose ?? "sitting" }
            );
        });
    }

    _buildFurnishings(THREE, group, w, d, H) {
        const floorY = 0.14;
        const t = this._wallThickness ?? 0.34;
        const h = t / 2;
        const sx = this._sx ?? (w / PLAN_W);
        const sz = this._sz ?? (d / PLAN_D);
        const s = Math.min(sx, sz) * (this.furnitureScale ?? 1);

        const walkable = (grupo) => grupo.traverse((o) => {
            if (o.isMesh) WorldObject.markWalkable(o);
        });

        // Caras interiores de los muros: los muebles se apoyan contra ellas
        const WALL = {
            left: t,
            right: w - t,
            back: t,
            front: d - t,
            livingBack: 5.64 * sz + h,
            bathLeft: 5.55 * sx + h,
            bathRight: 9.25 * sx - h,
            bedRight: 14.55 * sx - h,
            kitchenFront: 10.81 * sz - h
        };

        // ---------- Materiales ----------
        const std = (color, roughness = 0.8, metalness = 0.0, extra = {}) =>
            new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
        const textured = (kind, hex, roughness, repeat = 1.5) => {
            const map = makePlanTexture(THREE, kind, hex, 1, 1);
            map.repeat.set(repeat, repeat);
            return new THREE.MeshStandardMaterial({ map, roughness, metalness: 0.0 });
        };

        const oakMat = textured("veneer", "#c8945a", 0.48, 0.9);
        const darkWoodMat = textured("veneer", "#6b4028", 0.55, 0.9);
        const panelMat = textured("veneer", "#d9ac73", 0.6, 0.6);
        panelMat.map.rotation = Math.PI / 2; // veta vertical en el panel de la TV
        const sofaMat = textured("fabric", "#ddd0b8", 0.95, 3);
        const linenMat = textured("fabric", "#c9b79c", 0.95, 3);
        const sageMat = textured("fabric", "#3f8262", 0.95, 3);
        const slateMat = textured("fabric", "#2f5f8f", 0.95, 3);
        const mustardMat = textured("fabric", "#e0aa24", 0.95, 3);
        const pinkMat = textured("fabric", "#e08a86", 0.95, 3);
        const rugMat = textured("rug", "#ddd0bc", 0.98, 1 / 3);
        const cabinetMat = std(0x4a8068, 0.5);
        const whiteMat = std(0xe9e6df, 0.45);
        const ceramicMat = std(0xf1efea, 0.18, 0.02);
        const stoneMat = std(0xd9d6cf, 0.3, 0.05);
        const blueWallMat = std(0x4f8291, 0.9);
        const blackMat = std(0x23252a, 0.45, 0.6);
        const brassMat = std(0xb89748, 0.3, 0.85);
        const steelMat = std(0xb4bac0, 0.3, 0.8);
        const screenMat = std(0x0d0f13, 0.12, 0.4);
        const mirrorMat = std(0xcfd8dc, 0.05, 0.95);
        const leafMat = std(0x4c9a2e, 0.75, 0.0, { side: THREE.DoubleSide });
        const soilMat = std(0x3a2a1d, 1.0);
        const shadeMat = std(0xe8dcc0, 0.9, 0.0, { emissive: 0x5a4420, side: THREE.DoubleSide });
        const shadowMat = new THREE.MeshBasicMaterial({
            map: makeContactShadowTexture(THREE),
            transparent: true,
            depthWrite: false
        });

        // ---------- Helpers ----------
        const mesh = (parent, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
            const m = new THREE.Mesh(geo, mat);
            m.position.set(x, y, z);
            m.rotation.set(rx, ry, rz);
            m.castShadow = true;
            m.receiveShadow = true;
            parent.add(m);
            return m;
        };
        // Caja redondeada: baseY es SIEMPRE la cara inferior de la pieza
        const box = (parent, mat, bw, bh, bd, x, baseY, z, r = 0.02, rx = 0, ry = 0, rz = 0) =>
            mesh(parent, makeRoundedBox(THREE, bw, bh, bd, r), mat, x, baseY + bh / 2, z, rx, ry, rz);
        const cyl = (parent, mat, rTop, rBottom, ch, x, baseY, z, seg = 24) =>
            mesh(parent, new THREE.CylinderGeometry(rTop, rBottom, ch, seg), mat, x, baseY + ch / 2, z);
        // Barra cilíndrica entre dos puntos (patas inclinadas, grifos, cables)
        const rod = (parent, mat, a, b, rA = 0.02, rB = rA) => {
            const from = new THREE.Vector3(...a);
            const dir = new THREE.Vector3(...b).sub(from);
            const len = dir.length();
            const m = mesh(parent, new THREE.CylinderGeometry(rB, rA, len, 12), mat, 0, 0, 0);
            m.position.copy(from).addScaledVector(dir, 0.5);
            m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
            return m;
        };
        const lathe = (parent, mat, profile, x, y, z, seg = 40, phiStart = 0, phiLength = Math.PI * 2) =>
            mesh(parent, new THREE.LatheGeometry(profile.map(([px, py]) => new THREE.Vector2(px, py)),
                seg, phiStart, phiLength), mat, x, y, z);
        const contactShadow = (parent, sw, sd, y = 0.004, x = 0, z = 0) => {
            const m = mesh(parent, new THREE.PlaneGeometry(sw, sd), shadowMat, x, y, z, -Math.PI / 2);
            m.castShadow = false;
            m.receiveShadow = false;
        };
        const place = (name, px, pz, ry, build) => {
            const g = new THREE.Group();
            g.name = name;
            build(g);
            g.scale.setScalar(s);
            g.position.set(px, floorY, pz);
            g.rotation.y = ry;
            group.add(g);
            return g;
        };
        // Elementos colgados de un muro: se desvanecen junto con él
        const onWall = (mat, bw, bh, bd, x, y, z, r = 0.008) => {
            const m = mesh(group, makeRoundedBox(THREE, bw, bh, bd, r), mat.clone(), x, y, z);
            m.material.transparent = true;
            this._wallMeshes?.push(m);
            return m;
        };

        // ---------- Modelos ----------
        const loungeChair = (g) => {
            contactShadow(g, 0.95, 0.95, 0.024);
            for (const [ix, iz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
                rod(g, blackMat, [ix * 0.31, 0, iz * 0.31], [ix * 0.2, 0.2, iz * 0.2], 0.013, 0.022);
            }
            lathe(g, sageMat, [[0, 0.18], [0.34, 0.18], [0.41, 0.23], [0.42, 0.32], [0.38, 0.36], [0, 0.36]], 0, 0, 0);
            lathe(g, sageMat, [[0, 0.35], [0.3, 0.35], [0.34, 0.39], [0.31, 0.44], [0, 0.46]], 0, 0, 0.01);
            // Respaldo envolvente centrado en -z
            const from = Math.PI * 0.55, len = Math.PI * 0.9;
            lathe(g, sageMat, [[0.34, 0.3], [0.43, 0.3], [0.45, 0.68], [0.43, 0.73], [0.38, 0.74], [0.35, 0.7], [0.34, 0.3]],
                0, 0, 0, 36, from, len);
            for (const a of [from, from + len]) {
                const ex = Math.sin(a) * 0.395, ez = Math.cos(a) * 0.395;
                cyl(g, sageMat, 0.052, 0.052, 0.4, ex, 0.3, ez, 16);
                mesh(g, new THREE.SphereGeometry(0.052, 16, 10), sageMat, ex, 0.7, ez);
            }
            box(g, linenMat, 0.36, 0.26, 0.11, 0, 0.45, -0.22, 0.05, -0.2);
        };

        const diningChair = (g) => {
            contactShadow(g, 0.62, 0.62);
            for (const [ix, iz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
                rod(g, oakMat, [ix * 0.25, 0, iz * 0.24], [ix * 0.2, 0.4, iz * 0.18], 0.016, 0.028);
            }
            box(g, oakMat, 0.5, 0.05, 0.48, 0, 0.38, 0, 0.02);
            box(g, sofaMat, 0.5, 0.09, 0.48, 0, 0.42, 0.01, 0.04);
            box(g, sofaMat, 0.52, 0.42, 0.08, 0, 0.47, -0.23, 0.04, -0.12);
            for (const ax of [-0.25, 0.25]) {
                box(g, sofaMat, 0.07, 0.2, 0.4, ax, 0.46, -0.04, 0.035);
            }
        };

        const bed = (blanketMat, accentMat) => (g) => {
            contactShadow(g, 2.1, 2.45);
            for (const lx of [-0.85, 0.85]) {
                for (const lz of [-1.0, 1.0]) cyl(g, darkWoodMat, 0.04, 0.03, 0.1, lx, 0, lz, 12);
            }
            box(g, oakMat, 1.86, 0.2, 2.2, 0, 0.1, 0, 0.03);
            box(g, whiteMat, 1.76, 0.24, 2.08, 0, 0.28, 0.03, 0.09);
            box(g, linenMat, 1.94, 0.95, 0.12, 0, 0.1, -1.14, 0.05);           // cabecero
            box(g, blanketMat, 1.84, 0.12, 1.45, 0, 0.45, 0.35, 0.055);
            box(g, whiteMat, 1.85, 0.05, 0.22, 0, 0.55, -0.36, 0.025);         // embozo
            box(g, accentMat, 1.88, 0.07, 0.5, 0, 0.54, 0.75, 0.033);
            for (const px of [-0.43, 0.43]) {
                box(g, whiteMat, 0.68, 0.17, 0.42, px, 0.5, -0.74, 0.085, 0.22);
            }
        };

        const nightstand = (g) => {
            contactShadow(g, 0.6, 0.55);
            for (const [ix, iz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
                rod(g, oakMat, [ix * 0.21, 0, iz * 0.18], [ix * 0.18, 0.16, iz * 0.15], 0.012, 0.022);
            }
            box(g, oakMat, 0.48, 0.38, 0.42, 0, 0.16, 0, 0.025);
            box(g, whiteMat, 0.42, 0.14, 0.02, 0, 0.35, 0.215, 0.008);
            cyl(g, brassMat, 0.016, 0.016, 0.03, 0, 0.405, 0.23, 12);
            cyl(g, ceramicMat, 0.05, 0.08, 0.17, 0, 0.54, 0);
            cyl(g, shadeMat, 0.11, 0.15, 0.18, 0, 0.71, 0);
        };

        // Escritorio: cajonera a un lado, pata al otro, frente en +z
        const desk = (width) => (g) => {
            contactShadow(g, width + 0.1, 0.75);
            box(g, oakMat, width, 0.045, 0.62, 0, 0.73, 0, 0.015);
            box(g, whiteMat, 0.46, 0.7, 0.56, -width / 2 + 0.25, 0.03, 0, 0.02);
            for (const dy of [0.12, 0.34, 0.56]) {
                box(g, whiteMat, 0.42, 0.18, 0.02, -width / 2 + 0.25, dy - 0.03, 0.29, 0.008);
                box(g, brassMat, 0.14, 0.014, 0.018, -width / 2 + 0.25, dy + 0.09, 0.307, 0.006);
            }
            for (const lz of [-0.25, 0.25]) {
                rod(g, blackMat, [width / 2 - 0.06, 0, lz], [width / 2 - 0.06, 0.73, lz], 0.022);
            }
            box(g, blackMat, 0.52, 0.32, 0.03, 0.1, 0.9, -0.18, 0.01);        // monitor
            box(g, screenMat, 0.49, 0.29, 0.005, 0.1, 0.915, -0.162, 0.002);
            box(g, blackMat, 0.05, 0.15, 0.03, 0.1, 0.775, -0.2, 0.008);
            box(g, blackMat, 0.22, 0.012, 0.15, 0.1, 0.775, -0.19, 0.005);
            box(g, whiteMat, 0.38, 0.015, 0.13, 0.1, 0.775, 0.08, 0.006);
        };

        const plant = (g) => {
            contactShadow(g, 0.55, 0.55);
            lathe(g, ceramicMat, [[0, 0], [0.15, 0], [0.22, 0.14], [0.21, 0.36], [0.18, 0.42], [0.16, 0.4], [0, 0.39]], 0, 0, 0);
            cyl(g, soilMat, 0.165, 0.165, 0.01, 0, 0.39, 0);
            const leafGeo = new THREE.SphereGeometry(1, 10, 8);
            for (let i = 0; i < 22; i++) {
                const a = i * 2.4;
                const reach = 0.1 + (i % 4) * 0.045;
                const top = 0.65 + (i % 7) * 0.12;
                const x = Math.cos(a) * reach, z = Math.sin(a) * reach;
                rod(g, leafMat, [x * 0.2, 0.39, z * 0.2], [x, top, z], 0.007, 0.004);
                const leaf = mesh(g, leafGeo, leafMat, x * 1.15, top, z * 1.15, 0, -a, -0.45);
                leaf.scale.set(0.14, 0.012, 0.055);
            }
        };

        // ============================================================
        // 1. SALÓN: alfombra, sofá, mesa de centro y TV
        // ============================================================
        const { loungeX, tableZ, diningX, diningZ, pieces } = this._seatLayout();

        const rug = mesh(group, makeRoundedBox(THREE, 3.5 * s, 0.02, 2.7 * s, 0.008), rugMat, loungeX, floorY + 0.01, tableZ + 0.2 * s);
        rug.castShadow = false;

        place("sofa", ...pieces.sofa, (g) => {
            contactShadow(g, 2.85, 1.1);
            for (const [px, pz] of [[-1.2, -0.37], [1.2, -0.37], [-1.2, 0.37], [1.2, 0.37]]) {
                cyl(g, darkWoodMat, 0.032, 0.02, 0.12, px, 0, pz, 12);
            }
            box(g, linenMat, 2.68, 0.22, 0.96, 0, 0.11, 0, 0.05);
            box(g, linenMat, 2.68, 0.56, 0.2, 0, 0.25, 0.38, 0.09);
            for (const ax of [-1.23, 1.23]) box(g, linenMat, 0.22, 0.34, 0.96, ax, 0.27, 0, 0.1);
            for (const cx of [-0.746, 0, 0.746]) {
                box(g, sofaMat, 0.74, 0.17, 0.72, cx, 0.31, -0.1, 0.075);
                box(g, sofaMat, 0.73, 0.4, 0.18, cx, 0.46, 0.22, 0.085, 0.14);
            }
            box(g, mustardMat, 0.4, 0.34, 0.12, -0.9, 0.48, 0.06, 0.058, 0.2, -0.3);
            box(g, sageMat, 0.38, 0.32, 0.12, -0.52, 0.48, 0.08, 0.058, 0.2, 0.2);
            box(g, slateMat, 0.4, 0.34, 0.12, 0.9, 0.48, 0.06, 0.058, 0.2, 0.3);
        });

        place("coffeeTable", loungeX, tableZ, 0, (g) => {
            contactShadow(g, 1.55, 0.9, 0.024);
            for (const lx of [-0.62, 0.62]) {
                for (const lz of [-0.3, 0.3]) cyl(g, oakMat, 0.035, 0.025, 0.08, lx, 0.02, lz, 12);
            }
            box(g, whiteMat, 1.44, 0.26, 0.76, 0, 0.1, 0, 0.025);
            box(g, oakMat, 1.54, 0.055, 0.84, 0, 0.36, 0, 0.022);
            box(g, brassMat, 0.4, 0.015, 0.018, 0, 0.27, -0.385, 0.007);
            box(g, slateMat, 0.3, 0.035, 0.22, -0.35, 0.415, 0.05, 0.008);
            box(g, whiteMat, 0.27, 0.03, 0.2, -0.34, 0.45, 0.05, 0.008, 0, 0.2);
            cyl(g, ceramicMat, 0.07, 0.055, 0.11, 0.35, 0.415, -0.05);
            mesh(g, new THREE.SphereGeometry(0.085, 16, 12), leafMat, 0.35, 0.57, -0.05);
        });

        place("chairLeft", ...pieces.chairLeft, loungeChair);
        place("chairRight", ...pieces.chairRight, loungeChair);

        place("sideTable", loungeX + 1.68 * s, WALL.front - 0.3 * s, Math.PI, nightstand);

        place("tvConsole", loungeX, WALL.livingBack + 0.26 * s, 0, (g) => {
            contactShadow(g, 2.8, 0.6);
            for (const lx of [-1.22, 1.22]) {
                for (const lz of [-0.18, 0.18]) cyl(g, oakMat, 0.035, 0.022, 0.12, lx, 0, lz, 12);
            }
            box(g, oakMat, 2.7, 0.4, 0.48, 0, 0.12, 0, 0.025);
            for (const dx of [-0.9, 0.9]) {
                box(g, whiteMat, 0.84, 0.32, 0.025, dx, 0.16, 0.238, 0.01);
            }
            box(g, darkWoodMat, 0.86, 0.3, 0.02, 0, 0.17, 0.235, 0.008);
            box(g, blackMat, 0.5, 0.08, 0.06, 0, 0.2, 0.24, 0.012);
            cyl(g, slateMat, 0.05, 0.07, 0.22, -1.05, 0.52, 0);
            cyl(g, mustardMat, 0.06, 0.05, 0.14, -0.85, 0.52, 0.04);
        });

        // Panel de madera, TV (con marco centrado en la pantalla) pegados al muro
        onWall(panelMat, 3.7 * s, H - 0.1, 0.025, loungeX, 0.14 + (H - 0.1) / 2, WALL.livingBack + 0.012);
        onWall(blackMat, 1.74 * s, 1.0 * s, 0.05, loungeX, floorY + 1.4 * s, WALL.livingBack + 0.052, 0.012);
        onWall(screenMat, 1.68 * s, 0.94 * s, 0.008, loungeX, floorY + 1.4 * s, WALL.livingBack + 0.081, 0.003);

        place("plant", WALL.left + 0.4 * s, WALL.livingBack + 0.42 * s, 0, plant);

        place("floorLamp", loungeX + 2.2 * s, WALL.livingBack + 0.4 * s, 0, (g) => {
            for (let i = 0; i < 3; i++) {
                const a = i * Math.PI * 2 / 3;
                rod(g, blackMat, [Math.cos(a) * 0.3, 0, Math.sin(a) * 0.3], [0, 1.38, 0], 0.014);
            }
            cyl(g, shadeMat, 0.21, 0.24, 0.3, 0, 1.33, 0);
        });

        // ============================================================
        // 2. COMEDOR
        // ============================================================
        place("diningTable", diningX, diningZ, 0, (g) => {
            contactShadow(g, 2.1, 1.1);
            box(g, oakMat, 2.0, 0.05, 1.0, 0, 0.71, 0, 0.018);
            // Patas metálicas en U, apoyadas en el suelo
            for (const lx of [-0.74, 0.74]) {
                for (const lz of [-0.38, 0.38]) box(g, steelMat, 0.05, 0.71, 0.05, lx, 0, lz, 0.01);
                box(g, steelMat, 0.05, 0.035, 0.81, lx, 0, 0, 0.008);
            }
            box(g, linenMat, 2.03, 0.008, 0.32, 0, 0.76, 0, 0.003);
            for (const ex of [-1.012, 1.012]) box(g, linenMat, 0.01, 0.22, 0.32, ex, 0.548, 0, 0.004);
            cyl(g, ceramicMat, 0.05, 0.08, 0.24, 0, 0.768, 0);
            for (const px of [-0.5, 0.5]) {
                for (const pz of [-0.3, 0.3]) cyl(g, ceramicMat, 0.13, 0.1, 0.018, px, 0.76, pz, 32);
            }
        });

        for (const id of ["A", "B", "C", "D"]) {
            place("diningChair" + id, ...pieces["diningChair" + id], diningChair);
        }

        // Lámparas colgantes (cable hasta el techo)
        for (const dx of [-0.55, 0, 0.55]) {
            const lamp = new THREE.Group();
            const shadeY = 1.85;
            rod(lamp, blackMat, [0, shadeY + 0.2, 0], [0, H - 0.02, 0], 0.006);
            cyl(lamp, dx === 0 ? whiteMat : blackMat, 0.07, 0.13, 0.2, 0, shadeY, 0);
            mesh(lamp, new THREE.SphereGeometry(0.055, 16, 12), shadeMat, 0, shadeY + 0.02, 0);
            lamp.position.set(diningX + dx * s, floorY, diningZ);
            group.add(lamp);
        }

        // Pared azul grisácea con cuadros
        onWall(blueWallMat, 3.4 * s, H - 0.1, 0.02, diningX, 0.14 + (H - 0.1) / 2, WALL.livingBack + 0.01);
        const arts = [sageMat, mustardMat, slateMat, pinkMat, sageMat, slateMat];
        arts.forEach((art, i) => {
            const fx = diningX + ((i % 3) - 1) * 0.72 * s;
            const fy = floorY + (i < 3 ? 1.95 : 1.35) * s;
            onWall(whiteMat, 0.42 * s, 0.5 * s, 0.035, fx, fy, WALL.livingBack + 0.038);
            onWall(art, 0.26 * s, 0.34 * s, 0.006, fx, fy, WALL.livingBack + 0.058, 0.002);
        });

        place("sideboard", diningX, WALL.front - 0.25 * s, Math.PI, (g) => {
            contactShadow(g, 2.1, 0.6);
            for (const lx of [-0.9, 0.9]) {
                for (const lz of [-0.17, 0.17]) cyl(g, oakMat, 0.035, 0.022, 0.14, lx, 0, lz, 12);
            }
            box(g, oakMat, 2.04, 0.62, 0.46, 0, 0.14, 0, 0.025);
            for (const dx of [-0.66, 0, 0.66]) {
                box(g, whiteMat, 0.62, 0.52, 0.025, dx, 0.19, 0.23, 0.01);
                box(g, brassMat, 0.018, 0.16, 0.018, dx + 0.22, 0.37, 0.25, 0.007);
            }
            cyl(g, stoneMat, 0.07, 0.1, 0.34, -0.7, 0.76, 0);
            box(g, pinkMat, 0.32, 0.14, 0.22, 0.6, 0.76, 0, 0.02);
        });

        // ============================================================
        // 3. DORMITORIOS
        // ============================================================
        // Izquierdo: cabecero contra el muro del fondo, escritorio contra el muro izquierdo
        const bedLX = pieces.bedLeft[0];
        walkable(place("bedLeft", ...pieces.bedLeft, bed(pinkMat, linenMat)));
        place("nightstandL", bedLX + 1.27 * s, WALL.back + 0.23 * s, 0, nightstand);
        place("deskLeft", WALL.left + 0.32 * s, 3.3 * sz, Math.PI / 2, desk(1.4));

        // Derecho: escritorio largo al fondo, cabecero contra el muro derecho
        const bedRZ = 3.45 * sz;
        walkable(place("deskRight", 11.9 * sx, WALL.back + 0.32 * s, 0, desk(3.2)));
        walkable(place("bedRight", ...pieces.bedRight, bed(linenMat, slateMat)));
        place("nightstandR", WALL.bedRight - 0.23 * s, bedRZ + 1.27 * s, -Math.PI / 2, nightstand);

        // ============================================================
        // 4. COCINA (fondo de todos los módulos contra el muro derecho)
        // ============================================================
        place("kitchen", WALL.right - 0.35 * s, Math.min(6.55 * sz, WALL.kitchenFront - 3.24 * s), 0, (g) => {
            box(g, darkWoodMat, 0.56, 0.1, 3.3, 0.07, 0, 0, 0.008);
            box(g, cabinetMat, 0.66, 0.78, 3.3, 0.02, 0.1, 0, 0.012);
            for (let i = 0; i < 5; i++) {
                const z = -1.32 + i * 0.66;
                box(g, cabinetMat, 0.025, 0.54, 0.62, -0.315, 0.12, z, 0.008);
                box(g, cabinetMat, 0.025, 0.18, 0.62, -0.315, 0.68, z, 0.008);
                box(g, brassMat, 0.02, 0.015, 0.2, -0.34, 0.77, z, 0.007);
                box(g, brassMat, 0.02, 0.015, 0.2, -0.34, 0.59, z, 0.007);
            }
            box(g, stoneMat, 0.72, 0.05, 3.36, -0.01, 0.88, 0, 0.012);
            // Placa de cocción
            box(g, screenMat, 0.5, 0.012, 0.62, -0.02, 0.93, -0.95, 0.005);
            for (const [qx, qz] of [[-0.12, -0.15], [0.12, -0.15], [-0.12, 0.15], [0.12, 0.15]]) {
                mesh(g, new THREE.TorusGeometry(0.07, 0.008, 8, 28), steelMat, -0.02 + qx, 0.945, -0.95 + qz, Math.PI / 2);
            }
            // Fregadero y grifo
            box(g, steelMat, 0.46, 0.012, 0.64, -0.04, 0.93, 0.65, 0.005);
            box(g, blackMat, 0.34, 0.006, 0.52, -0.06, 0.94, 0.65, 0.003);
            rod(g, steelMat, [0.24, 0.93, 0.65], [0.24, 1.22, 0.65], 0.022);
            rod(g, steelMat, [0.24, 1.22, 0.65], [0.02, 1.22, 0.65], 0.018);
            rod(g, steelMat, [0.02, 1.22, 0.65], [0.02, 1.15, 0.65], 0.018);
            // Azulejo, muebles altos y campana
            box(g, whiteMat, 0.012, 0.62, 3.36, 0.344, 0.93, 0, 0.004);
            for (const z of [0, 0.66, 1.32]) {
                box(g, cabinetMat, 0.36, 0.7, 0.65, 0.17, 1.55, z, 0.012);
                box(g, brassMat, 0.018, 0.2, 0.018, -0.02, 1.62, z - 0.24, 0.007);
            }
            box(g, steelMat, 0.44, 0.08, 0.66, 0.13, 1.6, -0.95, 0.015);
            box(g, steelMat, 0.26, 0.62, 0.26, 0.22, 1.68, -0.95, 0.012);
            // Nevera de acero
            box(g, steelMat, 0.72, 1.98, 0.9, -0.01, 0.02, 2.16, 0.03);
            for (const dz of [-0.224, 0.224]) box(g, steelMat, 0.025, 1.12, 0.43, -0.378, 0.84, 2.16 + dz, 0.01);
            for (const dy of [0.08, 0.46]) box(g, steelMat, 0.025, 0.35, 0.88, -0.378, dy, 2.16, 0.01);
            for (const dz of [-0.06, 0.06]) rod(g, blackMat, [-0.405, 1.0, 2.16 + dz], [-0.405, 1.7, 2.16 + dz], 0.012);
            for (const dy of [0.37, 0.75]) rod(g, blackMat, [-0.405, dy, 1.86], [-0.405, dy, 2.46], 0.012);
        });

        place("pantry", Math.max(15.85 * sx, 14.55 * sx + this._wallThickness / 2 + 0.9 * s), WALL.kitchenFront - 0.31 * s, Math.PI, (g) => {
            box(g, darkWoodMat, 1.7, 0.08, 0.52, 0, 0, -0.02, 0.008);
            box(g, oakMat, 1.76, 0.82, 0.58, 0, 0.08, -0.01, 0.02);
            for (const dx of [-0.58, 0, 0.58]) {
                box(g, whiteMat, 0.55, 0.74, 0.022, dx, 0.12, 0.285, 0.009);
                box(g, brassMat, 0.016, 0.18, 0.016, dx + 0.2, 0.55, 0.302, 0.006);
            }
        });

        // ============================================================
        // 5. BAÑO (se dejan libres las dos puertas laterales)
        // ============================================================
        const bathMidX = (WALL.bathLeft + WALL.bathRight) / 2;

        place("tub", bathMidX, WALL.back + 0.6 * s, 0, (g) => {
            contactShadow(g, 1.95, 1.15);
            mesh(g, makeOvalTubGeo(THREE), ceramicMat, 0, 0, 0);
            rod(g, brassMat, [0, 0.52, -0.49], [0, 0.76, -0.49], 0.022);
            rod(g, brassMat, [0, 0.76, -0.49], [0, 0.76, -0.31], 0.018);
            rod(g, brassMat, [0, 0.76, -0.31], [0, 0.7, -0.31], 0.018);
            for (const hx of [-0.13, 0.13]) cyl(g, brassMat, 0.022, 0.022, 0.1, hx, 0.52, -0.5, 12);
        });

        place("toilet", WALL.bathLeft + 0.36 * s, 2.45 * sz, Math.PI / 2, (g) => {
            contactShadow(g, 0.55, 0.75);
            const base = lathe(g, ceramicMat, [[0, 0], [0.15, 0], [0.13, 0.18], [0.2, 0.34], [0.21, 0.4], [0, 0.4]], 0, 0, 0.07);
            base.scale.set(1, 1, 1.25);
            const seat = mesh(g, new THREE.TorusGeometry(0.16, 0.038, 12, 36), ceramicMat, 0, 0.42, 0.07, Math.PI / 2);
            seat.scale.set(1, 1.28, 0.55);
            box(g, ceramicMat, 0.46, 0.42, 0.18, 0, 0.36, -0.26, 0.04);
            box(g, ceramicMat, 0.48, 0.04, 0.2, 0, 0.78, -0.26, 0.015);
            cyl(g, steelMat, 0.025, 0.025, 0.012, 0, 0.82, -0.26, 16);
        });

        const vanityZ = Math.max(2.55 * sz, WALL.back + 1.8 * s);
        place("vanity", WALL.bathRight - 0.29 * s, vanityZ, -Math.PI / 2, (g) => {
            box(g, oakMat, 1.16, 0.5, 0.54, 0, 0.32, -0.01, 0.02);
            for (const dx of [-0.29, 0.29]) {
                box(g, whiteMat, 0.55, 0.42, 0.022, dx, 0.36, 0.262, 0.009);
                box(g, brassMat, 0.16, 0.016, 0.018, dx, 0.7, 0.28, 0.007);
            }
            box(g, stoneMat, 1.22, 0.05, 0.58, 0, 0.82, 0, 0.015);
            lathe(g, ceramicMat, [[0, 0], [0.16, 0], [0.24, 0.12], [0.22, 0.13], [0.14, 0.035], [0, 0.03]], 0, 0.87, 0.03);
            rod(g, brassMat, [0, 0.87, -0.23], [0, 1.1, -0.23], 0.02);
            rod(g, brassMat, [0, 1.1, -0.23], [0, 1.1, -0.07], 0.016);
        });
        onWall(brassMat, 0.025, 0.9 * s, 0.82 * s, WALL.bathRight - 0.014, floorY + 1.6 * s, vanityZ);
        onWall(mirrorMat, 0.006, 0.84 * s, 0.76 * s, WALL.bathRight - 0.03, floorY + 1.6 * s, vanityZ, 0.002);
    }

    render(engine) {
        if (this.rendered) return;
        const THREE = engine.THREE;
        this._threeRef = THREE;
        const group = new THREE.Group();
        const mat = interiorMaterials(THREE, this.colors);
        const add = addFactory()(group);

        const w = this.baseW, d = this.baseH, H = this.wallHeight;
        const lp = this._getLightingParams();

        add(new THREE.BoxGeometry(w, 0.12, d), mat.woodLight, w / 2, 0.06, d / 2);

        for (const [x0, y0, x1, y1, floorKind, hexCol] of this.style.floorZones) {
            const zw = Math.max(0.2, x1 - x0);
            const zd = Math.max(0.2, y1 - y0);
            const tex = makePlanTexture(THREE, floorKind, hexCol ?? "#d8a86c", zw / 2.4, zd / 2.4);
            const zoneMat = new THREE.MeshStandardMaterial({
                map: tex,
                roughness: floorKind === "concrete" ? 0.85 : floorKind === "tile_geo" ? 0.35 : 0.55,
                metalness: floorKind === "tile_geo" ? 0.05 : 0.02
            });
            add(new THREE.BoxGeometry(zw, 0.02, zd), zoneMat,
                x0 + zw * 0.5, 0.13, y0 + zd * 0.5);
        }

        for (const c of group.children) {
            c.receiveShadow = true;
            WorldObject.markWalkable(c);
        }

        const mainWallMat = new THREE.MeshStandardMaterial({
            map: makePlanTexture(THREE, this.style.wallType, this.style.wallColor, w / 3, H / 2.5),
            color: lp.tint,
            roughness: 0.88,
            metalness: 0.02
        });
        const accentWallMat = new THREE.MeshStandardMaterial({
            map: makePlanTexture(THREE, this.style.accentType, this.style.accentColor, w / 3, H / 2.5),
            color: lp.tint,
            roughness: 0.72,
            metalness: 0.06
        });

        this._wallMeshes = [];

        const registerWallMesh = (mesh) => {
            mesh.userData.isShellWall = true;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            mesh.material = mesh.material.clone();
            mesh.material.transparent = true;
            mesh.material.opacity = 1.0;
            this._wallMeshes.push(mesh);
            return mesh;
        };

        for (const r of this._wallRects) {
            const rw = r[2] - r[0], rd = r[3] - r[1];
            const m = add(new THREE.BoxGeometry(rw, H, rd), r[4] ? accentWallMat : mainWallMat,
                r[0] + rw / 2, 0.12 + H / 2, r[1] + rd / 2);
            registerWallMesh(m);
        }

        const lintelBottom = this.doorHeight + 0.06;
        const lintelH = H - lintelBottom;
        if (lintelH > 0.01) {
            for (const l of this._lintels) {
                const m = add(new THREE.BoxGeometry(l.sx, lintelH, l.sz), l.accent ? accentWallMat : mainWallMat,
                    l.cx, 0.12 + lintelBottom + lintelH / 2, l.cz);
                registerWallMesh(m);
            }
        }

        const doorMat = new THREE.MeshStandardMaterial({ color: this.style.doorColor, roughness: 0.65 });
        const frameMat = new THREE.MeshStandardMaterial({ color: this.style.frameColor, roughness: 0.7 });
        const handleMat = new THREE.MeshStandardMaterial({ color: 0xc8ae68, roughness: 0.35, metalness: 0.85 });
        const indTex = ModernProp._indicatorTex(THREE, this.interactionKey);

        for (const door of this.doors) {
            group.add(this._createDoorMesh(THREE, door, doorMat, frameMat, handleMat, indTex));
        }

        if (this.hasFurnishings) {
            this._buildFurnishings(THREE, group, w, d, H);
        }

        if (this.hasCeiling) {
            const ceilingMat = new THREE.MeshStandardMaterial({
                color: 0xe8e4dc,
                roughness: 0.9,
                metalness: 0.02,
                transparent: false,
                opacity: 1.0
            });
            const ceilMesh = add(new THREE.BoxGeometry(w, 0.14, d), ceilingMat, w / 2, this._ceilingY, d / 2);
            ceilMesh.userData.isShellCeiling = true;
            this._ceilingMesh = ceilMesh;

            // Bloquea el sol aunque el techo visible esté oculto o transparente.
            // No escribe color ni profundidad: la cámara ve a través de ella.
            const roofShadowMat = new THREE.MeshBasicMaterial({
                colorWrite: true,//LE DA COLOR AL TECHO
                depthWrite: true,//LE DA COLOR AL TECHO
                side: THREE.DoubleSide
            });
            const roofShadow = add(new THREE.BoxGeometry(w, 0.1, d), roofShadowMat, w / 2, 0.12 + H + 0.05, d / 2);
            roofShadow.castShadow = true;
            roofShadow.raycast = () => { };
        }

        const lightGroup = new THREE.Group();
        const hemi = new THREE.HemisphereLight(lp.sky, lp.ground, lp.hemi * this.interiorLight);
        hemi.position.set(w * 0.5, H + 1.5, d * 0.5);
        lightGroup.add(hemi);

        const ptFactor = (this.hasCeiling ? 0.55 : 1.0) * this.interiorLight;
        for (const [lx, lz] of [[w * 0.25, d * 0.25], [w * 0.75, d * 0.25], [w * 0.25, d * 0.75], [w * 0.75, d * 0.75]]) {
            const pt = new THREE.PointLight(lp.point, lp.pointInt * ptFactor, Math.max(w, d) * 0.75, 1.5);
            pt.position.set(lx, 0.12 + H - 0.35, lz);
            lightGroup.add(pt);
        }
        this._lightGroup = lightGroup;
        group.add(lightGroup);

        for (const child of group.children) {
            if (child === lightGroup) {
                for (const lChild of lightGroup.children) {
                    lChild.position.x -= w / 2;
                    lChild.position.z -= d / 2;
                }
            } else {
                child.position.x -= w / 2;
                child.position.z -= d / 2;
            }
        }


        this._finishGroup(engine, group, "PlanoApartmentShell");
        this._activateSeats(engine);

    }
}