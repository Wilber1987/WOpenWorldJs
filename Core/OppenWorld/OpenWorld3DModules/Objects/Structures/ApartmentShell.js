//@ts-check
import { addFactory, interiorMaterials } from "../Miscellaneous/ModernInteriors.js";
import { mergeConfig } from "../Structures/config.js";
import { ModernProp, WorldObject } from "../WorldObjectModels.js";
// @ts-ignore
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
// ============================================================
// APARTMENT SHELL (CLASE ABSTRACTA) — PUERTAS EN ESQUINA,
// APERTURA Y COLISIÓN
// Implementación base de los shells de apartamento/interiores.
// NO se instancia directamente: se extiende (PlanoApartmentShell,
// SchoolApartmentShell, LoungeClubShell, ...).
// Guía completa de implementación: ApartmentShell.GUIDE.md
// (en este mismo directorio).
// ============================================================

// ============================================================
// APARTMENT SHELL - ACCIÓN POR DEFECTO + DOOR EVENTS POR doorKeyId
// ============================================================

function makeSurfaceTexture(THREE, kind, hexColor, repeatX = 2, repeatY = 2) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext("2d");

    const col = new THREE.Color(hexColor);
    const r = Math.round(col.r * 255);
    const g = Math.round(col.g * 255);
    const b = Math.round(col.b * 255);
    const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));

    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    ctx.fillRect(0, 0, 256, 256);

    if (kind === "wood") {
        const rows = 8;
        const rh = 256 / rows;
        for (let i = 0; i < rows; i++) {
            const shift = ((i * 29) % 17) - 8;
            ctx.fillStyle = `rgb(${clamp(r + shift)}, ${clamp(g + shift * 0.75)}, ${clamp(b + shift * 0.5)})`;
            ctx.fillRect(0, i * rh, 256, rh - 2);
            ctx.fillStyle = "rgba(20, 12, 6, 0.35)";
            ctx.fillRect(0, i * rh + rh - 2, 256, 2);
        }
    } else if (kind === "concrete") {
        for (let i = 0; i < 1500; i++) {
            const px = (i * 71) % 256;
            const py = (i * 131) % 256;
            const n = ((i * 23) % 21) - 10;
            ctx.fillStyle = `rgba(${clamp(r + n)}, ${clamp(g + n)}, ${clamp(b + n)}, 0.25)`;
            ctx.fillRect(px, py, 2, 2);
        }
        ctx.strokeStyle = "rgba(35, 35, 40, 0.3)";
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, 254, 126);
        ctx.strokeRect(1, 129, 254, 126);
    } else if (kind === "carpet") {
        for (let i = 0; i < 2800; i++) {
            const px = (i * 89) % 256;
            const py = (i * 47) % 256;
            const n = ((i * 19) % 19) - 9;
            ctx.fillStyle = `rgb(${clamp(r + n)}, ${clamp(g + n)}, ${clamp(b + n)})`;
            ctx.fillRect(px, py, 2, 2);
        }
    } else {
        for (let i = 0; i < 700; i++) {
            const px = (i * 59) % 256;
            const py = (i * 83) % 256;
            const n = ((i * 11) % 9) - 4;
            ctx.fillStyle = `rgba(${clamp(r + n)}, ${clamp(g + n)}, ${clamp(b + n)}, 0.15)`;
            ctx.fillRect(px, py, 3, 3);
        }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(Math.max(1, repeatX), Math.max(1, repeatY));
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
}

/**
 * CLASE ABSTRACTA — implementación base de shells de apartamento/interiores.
 *
 * No se instancia directamente: `new ApartmentShell(...)` lanza TypeError.
 * Se crea una subclase con su propio `static config` (dimensiones, estilo,
 * puertas, eventos) que llama a `super(x, y, { ...options, ...cfg })`.
 *
 * Qué provee la base:
 *  - Muros con vanos cortados automáticamente por las puertas (+ dinteles).
 *  - Puertas con pivote animado, indicador de interacción y colisión
 *    (solo las puertas cerradas bloquean el paso).
 *  - Interacción por proximidad (tecla E) y apertura automática (autoOpen).
 *  - Sistema de eventos por puerta: doorEvents[{ doorKeyId, action, label,
 *    once, autoTrigger }] con fallback doorAction.
 *  - Iluminación por mood, zonas de suelo por style.floorZones.
 *  - Render idempotente en Three.js y limpieza segura en destroy().
 *
 * Guía completa (referencia de config, modelo de puerta, semántica de
 * eventos, ciclo de vida, errores comunes y plantilla): ver
 * ApartmentShell.GUIDE.md en este mismo directorio.
 */
export class ApartmentShell extends ModernProp {
    static config = {
        width: 14, depth: 10,
        wallHeight: 2.75, doorHeight: 2.1, hasCeiling: false,
        wallThickness: 0.3,
        doorInteractionRadius: 1.8,
        doorAction: null,
        doorEvents: [],           // Array de { doorKeyId, action/handler, label, once, autoTrigger }
        lighting: { mood: "warm", intensity: 1.0 },
        style: {
            wallType: "plaster", wallColor: "#efeae2",
            accentType: "concrete", accentColor: "#7d828a",
            doorColor: "#6b442a", frameColor: "#f5f2eb",
            floorZones: null
        },
        doors: null,
        autoOpen: true,           // apertura visual de la puerta al acercarse
        // autoTrigger: modo de disparo de doorEvents/doorAction.
        //   true  (default): el evento se dispara automáticamente al acercarse.
        //   false: el evento se dispara SOLO manualmente (tecla de interacción).
        // Se puede fijar por evento, con prioridad sobre el shell:
        //   { doorKeyId: "entrance", autoTrigger: false, action, label }
        autoTrigger: true,
    };

    constructor(x, y, options = { scale: 1 }) {
        // Clase abstracta: falla pronto con un mensaje claro si alguien
        // intenta instanciarla directamente. Debe hacerse vía subclase
        // (ver ApartmentShell.GUIDE.md).
        if (new.target === ApartmentShell) {
            throw new TypeError(
                "ApartmentShell es una clase abstracta: instancia una subclase " +
                "(p. ej. PlanoApartmentShell, SchoolApartmentShell o LoungeClubShell) " +
                "o crea la tuya siguiendo ApartmentShell.GUIDE.md"
            );
        }
        const cfg = mergeConfig(ApartmentShell.config, options);
        const { width: w, depth: d } = cfg;
        options.scale = 1
        super(x, y, w, d, { ...options, ...cfg });

        this.cfg = cfg;
        this.wallHeight = cfg.wallHeight;
        this.doorHeight = cfg.doorHeight;
        this.hasCeiling = cfg.hasCeiling;
        this.doorInteractionRadius = cfg.doorInteractionRadius;
        this.doorAction = cfg.doorAction ?? null;
        this.autoTrigger = cfg.autoTrigger ?? true;

        // Normalizamos doorEvents en un Map por doorKeyId
        const rawEvents = Array.isArray(options.doorEvents)
            ? options.doorEvents
            : (Array.isArray(cfg.doorEvents) ? cfg.doorEvents : []);

        this.doorEvents = rawEvents;
        this._doorEventMap = new Map();
        for (const ev of rawEvents) {
            if (ev?.doorKeyId) {
                this._doorEventMap.set(ev.doorKeyId, {
                    ...ev,
                    _firedCount: 0
                });
            }
        }

        this.lighting = { ...cfg.lighting };
        this.style = {
            ...cfg.style,
            floorZones: cfg.style.floorZones ?? [
                [0, 0, w * 0.5, d * 0.5, "wood", "#b58255"],
                [w * 0.5, 0, w, d * 0.5, "porcelain", "#e6e2da"],
                [0, d * 0.5, w * 0.5, d, "carpet", "#778296"],
                [w * 0.5, d * 0.5, w, d, "wood", "#9b6a42"]
            ]
        };

        const t = cfg.wallThickness;
        const px = w * 0.5, py = d * 0.5;
        const norm = (v) => Math.max(0.85, Math.min(1.3, v ?? 1.0));

        this.doors = (cfg.doors ?? [
            {
                doorKeyId: "entrance",
                isExterior: true,
                x: t + 0.9,
                z: t * 0.5,
                width: 1.15,
                rotY: 0,
                open: false,
                openAngle: 1.45,
                _curAngle: 0
            },
            {
                doorKeyId: "room_a",
                isExterior: false,
                x: px,
                z: d * 0.22,
                width: 1.05,
                rotY: Math.PI / 2,
                open: false,
                openAngle: -1.45,
                _curAngle: 0
            },
            {
                doorKeyId: "room_b",
                isExterior: false,
                x: px,
                z: d * 0.74,
                width: 1.05,
                rotY: Math.PI / 2,
                open: false,
                openAngle: 1.45,
                _curAngle: 0
            },
            {
                doorKeyId: "hall_left",
                isExterior: false,
                x: w * 0.22,
                z: py,
                width: 1.1,
                rotY: 0,
                open: false,
                openAngle: 1.45,
                _curAngle: 0
            },
            {
                doorKeyId: "hall_right",
                isExterior: false,
                x: w * 0.74,
                z: py,
                width: 1.1,
                rotY: 0,
                open: false,
                openAngle: -1.45,
                _curAngle: 0
            }
        ]).map((dr, idx) => {
            const key = dr.doorKeyId ?? dr.id ?? `door_${idx}`;
            return {
                ...dr,
                doorKeyId: key,
                id: key,
                width: norm(dr.width),
                open: Boolean(dr.open ?? false),
                openAngle: dr.openAngle ?? 1.45,
                _curAngle: dr.open ? (dr.openAngle ?? 1.45) : 0,
                _pivot: null,
                _indicator: null
            };
        });

        this._wallT = t;
        this._buildWalls(w, d, t);
        this._lightGroup = null;
        this._activeDoor = null;
        this.autoOpen = cfg.autoOpen ?? true;
        this.usesPreciseCollision = true;
    }

    getCollisionRects() {
        return [...this._wallRects, ...this._getClosedDoorRects()];
    }

    /** Permite registrar o reemplazar un evento por doorKeyId en caliente. */
    setDoorEvent(doorKeyId, eventDef) {
        if (!doorKeyId) return;
        if (!eventDef) {
            this._doorEventMap.delete(doorKeyId);
            return;
        }
        this._doorEventMap.set(doorKeyId, {
            ...eventDef,
            doorKeyId,
            _firedCount: 0
        });
    }

    _getDoorEvent(door) {
        if (!door) return null;
        return this._doorEventMap.get(door.doorKeyId) ?? this._doorEventMap.get(door.id) ?? null;
    }

    _buildWalls(w, d, t) {
        const px = w * 0.5, py = d * 0.5, h = t / 2;

        const runs = [
            ["x", 0, t, 0, w, false],
            ["x", d - t, d, 0, w, false],
            ["z", 0, t, t, d - t, false],
            ["z", w - t, w, t, d - t, false],
            ["z", px - h, px + h, t, d - t, true],
            ["x", py - h, py + h, t, px - h, true],
            ["x", py - h, py + h, px + h, w - t, true]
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

        for (const dr of this.doors) {
            if (!used.has(dr)) {
                console.warn("ApartmentShell: puerta sin muro donde cortar", dr);
            }
        }
    }

    /** Solo las puertas cerradas bloquean el paso; al abrirse se deja cruzar. */
    _getClosedDoorRects() {
        const rects = [];
        const leafThick = 0.14;
        for (const dr of this.doors) {
            if (dr.open) continue;
            const halfW = dr.width * 0.5;
            const isX = Math.abs(dr.rotY ?? 0) < 0.1;
            if (isX) {
                rects.push([dr.x - halfW, dr.z - leafThick, dr.x + halfW, dr.z + leafThick]);
            } else {
                rects.push([dr.x - leafThick, dr.z - halfW, dr.x + leafThick, dr.z + halfW]);
            }
        }
        return rects;
    }

    setMood(mood, intensity = this.lighting.intensity) {
        this.lighting.mood = mood;
        this.lighting.intensity = intensity;
        this._updateLighting();
    }

    _getLightingParams() {
        const k = this.lighting.intensity;
        switch (this.lighting.mood) {
            case "dark":
                return { sky: 0x262d3d, ground: 0x141210, hemi: 0.35 * k, point: 0xff9b42, pointInt: 1.3 * k, tint: 0x9ca3b0 };
            case "night":
                return { sky: 0x18223b, ground: 0x0c0e14, hemi: 0.22 * k, point: 0xffb45e, pointInt: 1.8 * k, tint: 0x7e879e };
            case "bright":
                return { sky: 0xffffff, ground: 0xd9d2c5, hemi: 1.15 * k, point: 0xfff8eb, pointInt: 1.1 * k, tint: 0xffffff };
            case "warm":
            default:
                return { sky: 0xfff0db, ground: 0x8a7256, hemi: 0.75 * k, point: 0xffbe73, pointInt: 1.5 * k, tint: 0xf7efe4 };
        }
    }

    _updateLighting() {
        if (!this._lightGroup) return;
        const p = this._getLightingParams();
        for (const child of this._lightGroup.children) {
            if (child.isHemisphereLight) {
                child.color.setHex(p.sky);
                child.groundColor.setHex(p.ground);
                child.intensity = p.hemi;
            } else if (child.isPointLight) {
                child.color.setHex(p.point);
                child.intensity = p.pointInt;
            }
        }
    }

    _toLocal(wx, wy) {
        const scale = this.scale || 1.2;
        const cos = Math.cos(this.rotation ?? 0), sin = Math.sin(this.rotation ?? 0);
        const dx = (wx - this.centerX) / scale;
        const dy = (wy - this.centerY) / scale;
        return {
            lx: dx * cos - dy * sin + this.baseW * 0.5,
            ly: dx * sin + dy * cos + this.baseH * 0.5,
            scale
        };
    }

    _localToWorld(lx, ly) {
        const scale = this.scale || 1;
        const cos = Math.cos(this.rotation ?? 0), sin = Math.sin(this.rotation ?? 0);
        const rx = lx - this.baseW * 0.5;
        const rz = ly - this.baseH * 0.5;
        const wx = this.centerX + (rx * cos + rz * sin) * scale;
        const wz = this.centerY + (-rx * sin + rz * cos) * scale;
        return { x: wx, z: wz };
    }

    occupies(tx, ty) {
        if (!this.blocksMovement) return false;
        const { lx, ly, scale } = this._toLocal(tx + 0.5, ty + 0.5);
        const cos = Math.cos(this.rotation ?? 0);
        const sin = Math.sin(this.rotation ?? 0);

        // Tamaño de media celda en metros locales, ligeramente recortado para no invadir vanos
        const cellHalfLocal = (0.5 / scale) * 0.7;
        const hx = cellHalfLocal * (Math.abs(cos) + Math.abs(sin));
        const hy = cellHalfLocal * (Math.abs(sin) + Math.abs(cos));

        const colliders = [...this._wallRects, ...this._getClosedDoorRects()];
        for (const r of colliders) {
            if (
                lx + hx >= r[0] &&
                lx - hx <= r[2] &&
                ly + hy >= r[1] &&
                ly - hy <= r[3]
            ) {
                return true;
            }
        }
        //console.log("Doors:", this.doors.map(d => ({ id: d.doorKeyId, x: d.x, z: d.z, w: d.width, open: d.open })));
        // console.log("WallRects:", this._wallRects);
        return false;
    }

    

    _createDoorMesh(THREE, door, doorMat, frameMat, handleMat, indTex) {
        const doorGroup = new THREE.Group();
        const dw = door.width;
        const dh = this.doorHeight;
        const jambW = 0.06;
        const leafW = dw - jambW * 2;
        const leafH = dh - 0.03;
        const depth = this._wallT + 0.02;

        const leftPost = new THREE.Mesh(new THREE.BoxGeometry(jambW, dh, depth), frameMat);
        const rightPost = new THREE.Mesh(new THREE.BoxGeometry(jambW, dh, depth), frameMat);
        const topHeader = new THREE.Mesh(new THREE.BoxGeometry(dw + jambW * 2, jambW, depth), frameMat);

        leftPost.position.set(-dw * 0.5, dh * 0.5, 0);
        rightPost.position.set(dw * 0.5, dh * 0.5, 0);
        topHeader.position.set(0, dh + jambW * 0.5, 0);

        const pivot = new THREE.Group();
        pivot.position.set(-dw * 0.5 + jambW * 0.5, 0, 0);
        pivot.rotation.y = door._curAngle;
        door._pivot = pivot;

        const leaf = new THREE.Mesh(new THREE.BoxGeometry(leafW, leafH, 0.05), doorMat);
        leaf.position.set(leafW * 0.5, leafH * 0.5, 0);

        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.09), handleMat);
        handle.position.set(leafW - 0.12, 1.0, 0);

        pivot.add(leaf, handle);

        const sp = new THREE.Sprite(new THREE.SpriteMaterial({
            map: indTex, transparent: true, depthWrite: false, opacity: 0
        }));
        sp.scale.set(0.45, 0.45, 1);
        sp.position.set(0, dh + 0.42, 0);
        sp.userData.baseY = dh + 0.42;
        sp.visible = false;
        door._indicator = sp;

        doorGroup.add(leftPost, rightPost, topHeader, pivot, sp);
        doorGroup.position.set(door.x, 0.12, door.z);
        doorGroup.rotation.y = door.rotY ?? 0;
        return doorGroup;
    }

    _findNearestDoor(worldPos) {
        if (!worldPos) return null;
        let best = null;
        let bestDist = Infinity;
        const radius = this.doorInteractionRadius * (this.scale || 1);

        for (const dr of this.doors) {
            const wp = this._localToWorld(dr.x, dr.z);
            const dist = Math.hypot(worldPos.x - wp.x, worldPos.z - wp.z);
            if (dist <= radius && dist < bestDist) {
                best = dr;
                bestDist = dist;
            }
        }
        // Distancia a la puerta más cercana. El motor (_updateInteractions)
        // compara interactionDistance para elegir candidatos; sin este valor
        // queda Infinity (del constructor de ModernProp) y el objeto nunca
        // es seleccionable → doorAction/doorEvents jamás se disparan.
        this._nearestDoorDist = best ? bestDist : Infinity;
        return best;
    }
    _stepDoors(engine, delta = 0.016) {
        const dt = Math.min(delta || 0.016, 0.1);
        const playerPos = engine ? this._getPlayerPosition(engine) : null;
        const nearest = playerPos ? this._findNearestDoor(playerPos) : null;
        this._activeDoor = nearest;
        this.isNear = Boolean(nearest);
        this.interactionDistance = nearest ? this._nearestDoorDist : Infinity;

        // Apertura automática al acercarse (visual — la controla autoOpen)
        if (this.autoOpen && nearest && !nearest.open) {
            nearest.open = true;
            const ev = this._getDoorEvent(nearest);
            const handler = ev?.action ?? ev?.handler ?? ev?.callback ?? null;
            // autoTrigger decide el disparo automático del evento al acercarse
            // (default: sí). Con autoTrigger:false —fijado por evento o por
            // shell— el evento se dispara SOLO manualmente (tecla de
            // interacción → interact()). La puerta aún se abre sola si
            // autoOpen está activo; solo el evento espera tecla.
            if (ev?.autoTrigger ?? this.autoTrigger) {
                if (typeof handler === "function" && (!ev.once || ev._firedCount === 0)) {
                    ev._firedCount += 1;
                    handler(this, nearest, {
                        doorKeyId: nearest.doorKeyId,
                        id: nearest.id,
                        isExterior: Boolean(nearest.isExterior),
                        open: nearest.open,
                        door: nearest
                    });
                } else if (typeof this.doorAction === "function") {
                    this.doorAction(this, {
                        doorKeyId: nearest.doorKeyId,
                        id: nearest.id,
                        isExterior: Boolean(nearest.isExterior),
                        open: nearest.open,
                        door: nearest
                    });
                }
            }
        }

        // Animar pivote de cada puerta y su indicador
        const now = performance.now() / 1000;
        for (const dr of this.doors) {
            const target = dr.open ? dr.openAngle : 0;
            if (dr._pivot) {
                dr._curAngle += (target - dr._curAngle) * Math.min(1, dt * 10);
                dr._pivot.rotation.y = dr._curAngle;
            }
            if (dr._indicator) {
                const isThisNear = dr === this._activeDoor;
                dr._indicator.visible = isThisNear;
                if (isThisNear) {
                    dr._indicator.material.opacity = 0.75 + Math.sin(now * 5) * 0.25;
                    dr._indicator.position.y = dr._indicator.userData.baseY + Math.sin(now * 3) * 0.05;
                }
            }
        }
    }

    update(engine, delta = 0.016) {
        const p = engine ? this._getPlayerPosition(engine) : null;
        this._activeDoor = p ? this._findNearestDoor(p) : null;
        this.isNear = Boolean(this._activeDoor);
        this.interactionDistance = this._activeDoor ? this._nearestDoorDist : Infinity;

        const now = performance.now() / 1000;
        for (const dr of this.doors) {
            const target = dr.open ? dr.openAngle : 0;
            if (dr._pivot) {
                dr._curAngle += (target - dr._curAngle) * Math.min(1, delta * 10);
                dr._pivot.rotation.y = dr._curAngle;
            }
            if (dr._indicator) {
                const isThisNear = dr === this._activeDoor;
                dr._indicator.visible = isThisNear;
                if (isThisNear) {
                    dr._indicator.material.opacity = 0.75 + Math.sin(now * 5) * 0.25;
                    dr._indicator.position.y = dr._indicator.userData.baseY + Math.sin(now * 3) * 0.05;
                }
            }
        }
        if (this._updateWallTransparency) {
            this._updateWallTransparency(engine, delta);
        }

        if (this.action) {
            super.update(engine, delta);
        }
        // Después de super.update (si hay action): la proximidad por puerta
        // debe mandar sobre la del footprint, así que _stepDoors va al final.
        this._stepDoors(engine, delta);
    }

    async interact() {
        if (this._activeDoor) {
            const door = this._activeDoor;
            // Acción por defecto: abrir/cerrar para permitir o bloquear el paso
            door.open = !door.open;

            const payload = {
                doorKeyId: door.doorKeyId,
                id: door.id,
                isExterior: Boolean(door.isExterior),
                open: door.open,
                door
            };

            // Evento independiente asignado por doorKeyId en options.doorEvents
            const ev = this._getDoorEvent(door);
            const handler = ev?.action ?? ev?.handler ?? ev?.callback ?? null;
            if (typeof handler === "function" && (!ev.once || ev._firedCount === 0)) {
                ev._firedCount += 1;
                await handler(this, door, payload);
            } else if (typeof this.doorAction === "function") {
                await this.doorAction(this, payload);
            }

            return door.open ? "Puerta abierta" : "Puerta cerrada";
        }
        if (this.action && this.isNear) {
            return this._execute("manual");
        }
        return false;
    }

    getInteractionHint() {
        if (this._activeDoor) {
            const ev = this._getDoorEvent(this._activeDoor);
            if (ev?.label) {
                return `${this.interactionKey}: ${ev.label}`;
            }
            const verb = this._activeDoor.open ? "Cerrar" : "Abrir";
            const place = this._activeDoor.isExterior ? "puerta principal" : "puerta";
            return `${this.interactionKey}: ${verb} ${place}`;
        }
        return super.getInteractionHint();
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
            const tex = makeSurfaceTexture(THREE, floorKind, hexCol ?? "#d8c3a5", zw / 2.5, zd / 2.5);
            const zoneMat = new THREE.MeshStandardMaterial({
                map: tex,
                roughness: floorKind === "carpet" ? 0.95 : floorKind === "porcelain" ? 0.25 : 0.55,
                metalness: floorKind === "porcelain" ? 0.1 : 0.04
            });
            const hZone = floorKind === "carpet" ? 0.03 : 0.02;
            add(new THREE.BoxGeometry(zw, hZone, zd), zoneMat,
                x0 + zw * 0.5, 0.12 + hZone * 0.5, y0 + zd * 0.5);
        }

        for (const c of group.children) WorldObject.markWalkable(c);

        const mainWallMat = new THREE.MeshStandardMaterial({
            map: makeSurfaceTexture(THREE, this.style.wallType, this.style.wallColor, w / 3, H / 2.5),
            color: lp.tint,
            roughness: this.style.wallType === "wood" ? 0.65 : 0.85,
            metalness: 0.05
        });
        const accentWallMat = new THREE.MeshStandardMaterial({
            map: makeSurfaceTexture(THREE, this.style.accentType, this.style.accentColor, w / 3, H / 2.5),
            color: lp.tint,
            roughness: this.style.accentType === "concrete" ? 0.9 : 0.65,
            metalness: this.style.accentType === "concrete" ? 0.08 : 0.05
        });

        for (const r of this._wallRects) {
            const rw = r[2] - r[0], rd = r[3] - r[1];
            add(new THREE.BoxGeometry(rw, H, rd), r[4] ? accentWallMat : mainWallMat,
                r[0] + rw / 2, 0.12 + H / 2, r[1] + rd / 2);
        }

        const lintelBottom = this.doorHeight + 0.06;
        const lintelH = H - lintelBottom;
        if (lintelH > 0.01) {
            for (const l of this._lintels) {
                add(new THREE.BoxGeometry(l.sx, lintelH, l.sz), l.accent ? accentWallMat : mainWallMat,
                    l.cx, 0.12 + lintelBottom + lintelH / 2, l.cz);
            }
        }

        const doorMat = new THREE.MeshStandardMaterial({ color: this.style.doorColor, roughness: 0.55 });
        const frameMat = new THREE.MeshStandardMaterial({ color: this.style.frameColor, roughness: 0.6 });
        const handleMat = new THREE.MeshStandardMaterial({ color: 0xc8ae68, roughness: 0.3, metalness: 0.85 });
        const indTex = ModernProp._indicatorTex(THREE, this.interactionKey);

        for (const door of this.doors) {
            group.add(this._createDoorMesh(THREE, door, doorMat, frameMat, handleMat, indTex));
        }

        this._ceilingMesh = null;
        this._ceilingY = 0.12 + H + 0.07;

      

        const lightGroup = new THREE.Group();
        const hemi = new THREE.HemisphereLight(lp.sky, lp.ground, lp.hemi);
        hemi.position.set(w * 0.5, H + 1.5, d * 0.5);
        lightGroup.add(hemi);

        for (const [lx, lz] of [[w * 0.25, d * 0.25], [w * 0.75, d * 0.75]]) {
            const pt = new THREE.PointLight(lp.point, lp.pointInt, Math.max(w, d) * 0.75, 1.5);
            pt.position.set(lx, 0.12 + H - 0.3, lz);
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

        this._finishGroup(engine, group, "ApartmentShell");
    }

    animate(delta, engine) {
        this._stepDoors(engine, delta);
        if (this._updateWallTransparency) {
            this._updateWallTransparency(engine, delta);
        }
    }


}