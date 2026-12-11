//@ts-check

import { ApartmentShell } from "./ApartmentShell.js";



// ============================================================
// MEDIEVAL APARTMENT SHELL - INTERIOR RÚSTICO MEDIEVAL NAVEGABLE
// ============================================================

function makeMedievalTexture(THREE, kind, hexColor, repeatX = 2, repeatY = 2) {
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

    if (kind === "stone") {
        // Mampostería / piedra irregular con mortero oscuro
        const rows = 6;
        const rowH = 256 / rows;
        ctx.fillStyle = "rgba(22, 18, 15, 0.55)";
        ctx.fillRect(0, 0, 256, 256);

        let seed = 1337;
        const rand = () => {
            seed = (seed * 16807) % 2147483647;
            return (seed - 1) / 2147483646;
        };

        for (let row = 0; row < rows; row++) {
            const y0 = row * rowH + 2;
            const h = rowH - 4;
            let xCursor = (row % 2) * -28;
            while (xCursor < 256) {
                const bw = 42 + Math.floor(rand() * 38);
                const shift = Math.floor((rand() - 0.5) * 28);
                ctx.fillStyle = `rgb(${clamp(r + shift)}, ${clamp(g + shift * 0.9)}, ${clamp(b + shift * 0.8)})`;
                ctx.fillRect(xCursor + 2, y0, Math.max(12, bw - 4), h);

                // Bisel claro arriba y sombra abajo en cada piedra
                ctx.fillStyle = "rgba(255, 245, 225, 0.14)";
                ctx.fillRect(xCursor + 2, y0, Math.max(12, bw - 4), 2);
                ctx.fillStyle = "rgba(15, 10, 8, 0.28)";
                ctx.fillRect(xCursor + 2, y0 + h - 2, Math.max(12, bw - 4), 2);

                xCursor += bw;
            }
        }
    } else if (kind === "timber" || kind === "wood") {
        // Tablones rústicos de madera envejecida
        const planks = 7;
        const ph = 256 / planks;
        for (let i = 0; i < planks; i++) {
            const y0 = i * ph;
            const delta = ((i * 31) % 21) - 10;
            ctx.fillStyle = `rgb(${clamp(r + delta)}, ${clamp(g + delta * 0.75)}, ${clamp(b + delta * 0.45)})`;
            ctx.fillRect(0, y0, 256, ph - 2);

            ctx.fillStyle = "rgba(14, 9, 5, 0.55)";
            ctx.fillRect(0, y0 + ph - 2, 256, 2);

            ctx.strokeStyle = "rgba(25, 14, 6, 0.22)";
            ctx.lineWidth = 1.2;
            for (let v = 0; v < 3; v++) {
                const vy = y0 + 6 + v * (ph / 3.8);
                ctx.beginPath();
                ctx.moveTo(0, vy);
                ctx.bezierCurveTo(80, vy - 3, 175, vy + 3, 256, vy);
                ctx.stroke();
            }
        }
    } else if (kind === "flagstone") {
        // Losas de piso de piedra
        const cols = 4;
        const rows = 4;
        const cw = 256 / cols;
        const ch = 256 / rows;
        ctx.fillStyle = "rgba(24, 20, 16, 0.45)";
        ctx.fillRect(0, 0, 256, 256);

        for (let gy = 0; gy < rows; gy++) {
            for (let gx = 0; gx < cols; gx++) {
                const n = (((gx * 7 + gy * 13) % 19) - 9) * 2;
                ctx.fillStyle = `rgb(${clamp(r + n)}, ${clamp(g + n)}, ${clamp(b + n * 0.9)})`;
                ctx.fillRect(gx * cw + 2, gy * ch + 2, cw - 4, ch - 4);
            }
        }
    } else if (kind === "tapestry" || kind === "carpet") {
        // Tapiz / alfombra medieval tejida
        for (let i = 0; i < 2600; i++) {
            const px = (i * 79) % 256;
            const py = (i * 53) % 256;
            const n = ((i * 17) % 23) - 11;
            ctx.fillStyle = `rgb(${clamp(r + n)}, ${clamp(g + n * 0.85)}, ${clamp(b + n * 0.85)})`;
            ctx.fillRect(px, py, 2, 2);
        }
        ctx.strokeStyle = "rgba(212, 175, 55, 0.32)";
        ctx.lineWidth = 3;
        ctx.strokeRect(10, 10, 236, 236);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(Math.max(1, repeatX), Math.max(1, repeatY));
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
}

export class MedievalApartmentShell extends ApartmentShell {
    static config = {
        width: 14, depth: 10,
        wallHeight: 3.1, doorHeight: 2.15, hasCeiling: false,
        hasBeams: true,
        wallThickness: 0.36,
        doorInteractionRadius: 1.8,
        autoOpen: true,
        doorAction: null,
        doorEvents: [],
        lighting: { mood: "medievalWarm", intensity: 1.0 },
        style: {
            wallType: "stone",          // "stone" | "timber"
            wallColor: "#8c8275",         // piedra cálida envejecida
            accentType: "timber",         // "timber" | "stone"
            accentColor: "#4b301c",       // madera oscura de vigas/tabiques
            doorColor: "#3d2514",         // roble oscuro
            frameColor: "#2d1d12",        // marco de madera pesada
            ironColor: "#26282c",         // herrajes de hierro forjado
            floorZones: null
        },
        doors: null
    };

    constructor(x, y, options = {}) {
        const cfg = mergeConfig(MedievalApartmentShell.config, options);
        const { width: w, depth: d } = cfg;

        // Zonas de suelo rústicas por defecto si no se especifican
        const defaultFloorZones = [
            [0, 0, w * 0.5, d * 0.5, "timber", "#6e472b"],       // Salón principal en tablón rústico
            [w * 0.5, 0, w, d * 0.5, "flagstone", "#7a746b"],   // Entrada / cocina en losas de piedra
            [0, d * 0.5, w * 0.5, d, "tapestry", "#5e2b2b"],    // Sala/dormitorio con tapiz carmesí
            [w * 0.5, d * 0.5, w, d, "timber", "#593820"]       // Estancia lateral en madera oscura
        ];

        const mergedStyle = {
            ...cfg.style,
            floorZones: cfg.style.floorZones ?? defaultFloorZones
        };

        super(x, y, {
            ...options,
            ...cfg,
            style: mergedStyle
        });

        this.hasBeams = cfg.hasBeams ?? true;
        this.style.ironColor = mergedStyle.ironColor ?? "#26282c";
    }

    _getLightingParams() {
        const k = this.lighting.intensity;
        switch (this.lighting.mood) {
            case "cryptDark":
                return { sky: 0x242129, ground: 0x120e0b, hemi: 0.3 * k, point: 0xff8c2b, pointInt: 1.55 * k, tint: 0x8f887e };
            case "night":
                return { sky: 0x171b2b, ground: 0x0d0a08, hemi: 0.22 * k, point: 0xff9e3d, pointInt: 1.9 * k, tint: 0x767068 };
            case "daylightStone":
                return { sky: 0xfff5e4, ground: 0x8c7b65, hemi: 1.05 * k, point: 0xffcf87, pointInt: 1.15 * k, tint: 0xffffff };
            case "medievalWarm":
            default:
                return { sky: 0xffe8c2, ground: 0x5c432a, hemi: 0.72 * k, point: 0xffa640, pointInt: 1.65 * k, tint: 0xf5e8d3 };
        }
    }

    _createDoorMesh(THREE, door, doorMat, frameMat, handleMat, indTex) {
        const doorGroup = new THREE.Group();
        const dw = door.width;
        const dh = this.doorHeight;
        const jambW = 0.08;
        const leafW = dw - jambW * 2;
        const leafH = dh - 0.03;
        const depth = this._wallT + 0.04;

        // Marco grueso medieval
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

        // Hoja de puerta de madera
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(leafW, leafH, 0.065), doorMat);
        leaf.position.set(leafW * 0.5, leafH * 0.5, 0);

        // Bandas horizontales de hierro forjado y manija
        const strapGeo = new THREE.BoxGeometry(leafW * 0.88, 0.05, 0.085);
        const strapTop = new THREE.Mesh(strapGeo, handleMat);
        strapTop.position.set(leafW * 0.5, leafH * 0.78, 0);

        const strapBot = new THREE.Mesh(strapGeo, handleMat);
        strapBot.position.set(leafW * 0.5, leafH * 0.25, 0);

        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.11), handleMat);
        handle.position.set(leafW - 0.14, 1.0, 0);

        pivot.add(leaf, strapTop, strapBot, handle);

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

    render(engine) {
        if (this.rendered) return;
        const THREE = engine.THREE;
        this._threeRef = THREE;
        const group = new THREE.Group();
        const mat = interiorMaterials(THREE, this.colors);
        const add = addFactory()(group);

        const w = this.baseW, d = this.baseH, H = this.wallHeight;
        const lp = this._getLightingParams();

        // Base estructural
        add(new THREE.BoxGeometry(w, 0.12, d), mat.woodLight, w / 2, 0.06, d / 2);

        // Zonas de piso rústicas
        for (const [x0, y0, x1, y1, floorKind, hexCol] of this.style.floorZones) {
            const zw = Math.max(0.2, x1 - x0);
            const zd = Math.max(0.2, y1 - y0);
            const tex = makeMedievalTexture(THREE, floorKind, hexCol ?? "#6e472b", zw / 2.5, zd / 2.5);
            const zoneMat = new THREE.MeshStandardMaterial({
                map: tex,
                roughness: floorKind === "tapestry" || floorKind === "carpet" ? 0.94 : 0.78,
                metalness: 0.04
            });
            const hZone = floorKind === "tapestry" || floorKind === "carpet" ? 0.03 : 0.02;
            add(new THREE.BoxGeometry(zw, hZone, zd), zoneMat,
                x0 + zw * 0.5, 0.12 + hZone * 0.5, y0 + zd * 0.5);
        }

        for (const c of group.children) WorldObject.markWalkable(c);

        // Paredes de piedra y madera
        const mainWallMat = new THREE.MeshStandardMaterial({
            map: makeMedievalTexture(THREE, this.style.wallType, this.style.wallColor, w / 3.2, H / 2.6),
            color: lp.tint,
            roughness: 0.9,
            metalness: 0.05
        });
        const accentWallMat = new THREE.MeshStandardMaterial({
            map: makeMedievalTexture(THREE, this.style.accentType, this.style.accentColor, w / 3.2, H / 2.6),
            color: lp.tint,
            roughness: 0.78,
            metalness: 0.06
        });

        for (const r of this._wallRects) {
            const rw = r[2] - r[0], rd = r[3] - r[1];
            add(new THREE.BoxGeometry(rw, H, rd), r[4] ? accentWallMat : mainWallMat,
                r[0] + rw / 2, 0.12 + H / 2, r[1] + rd / 2);
        }

        // Dinteles sobre puertas
        const lintelBottom = this.doorHeight + 0.06;
        const lintelH = H - lintelBottom;
        if (lintelH > 0.01) {
            for (const l of this._lintels) {
                add(new THREE.BoxGeometry(l.sx, lintelH, l.sz), accentWallMat,
                    l.cx, 0.12 + lintelBottom + lintelH / 2, l.cz);
            }
        }

        // Vigas de techo rústicas (no bloquean navegación)
        if (this.hasBeams) {
            const beamMat = new THREE.MeshStandardMaterial({
                map: makeMedievalTexture(THREE, "timber", "#3b2313", 1, d / 3),
                color: lp.tint,
                roughness: 0.82
            });
            const beamCount = Math.max(3, Math.floor(w / 3.5));
            for (let i = 1; i < beamCount; i++) {
                const bx = (w / beamCount) * i;
                add(new THREE.BoxGeometry(0.18, 0.2, d - 0.4), beamMat,
                    bx, 0.12 + H - 0.1, d * 0.5);
            }
        }

        // Puertas con herrajes forjados
        const doorMat = new THREE.MeshStandardMaterial({
            map: makeMedievalTexture(THREE, "timber", this.style.doorColor, 1, 1),
            roughness: 0.75
        });
        const frameMat = new THREE.MeshStandardMaterial({ color: this.style.frameColor, roughness: 0.75 });
        const ironMat = new THREE.MeshStandardMaterial({ color: this.style.ironColor, roughness: 0.4, metalness: 0.8 });
        const indTex = ModernProp._indicatorTex(THREE, this.interactionKey);

        for (const door of this.doors) {
            group.add(this._createDoorMesh(THREE, door, doorMat, frameMat, ironMat, indTex));
        }

        if (this.hasCeiling) {
            add(new THREE.BoxGeometry(w, 0.12, d), frameMat, w / 2, 0.12 + H + 0.06, d / 2);
        }

        // Iluminación cálida estilo antorcha / hogar
        const lightGroup = new THREE.Group();
        const hemi = new THREE.HemisphereLight(lp.sky, lp.ground, lp.hemi);
        hemi.position.set(w * 0.5, H + 1.5, d * 0.5);
        lightGroup.add(hemi);

        for (const [lx, lz] of [[w * 0.25, d * 0.25], [w * 0.75, d * 0.75]]) {
            const pt = new THREE.PointLight(lp.point, lp.pointInt, Math.max(w, d) * 0.75, 1.5);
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

        this._finishGroup(engine, group, "MedievalApartmentShell");
    }
}