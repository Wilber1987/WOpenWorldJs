//@ts-check
// ============================================================
// Pueblo amurallado medieval — motor OppenWorld
// ============================================================

//#region IMPORTS
import { GameMap } from "../Core/OppenWorld/OpenWordModules/Models.js";
import { CastleBanner, CastleCorner, CastleKeep, CastlePortcullis, CastleRoundTower, CastleWall } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Structures/CastleMaterials.js";
import { House } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Structures/House.js";
import { DirtPath, GrassPatch } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Structures/Streets.js";
import { Awning, buildMarketScene, HangingSign, MarketStall, StoneWell, WoodenBarrel, WoodenBench, WoodenCrate } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Miscellaneous/VillageObject.js";
import { Tree } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Vegetation/Tree.js";
import { Bush } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Vegetation/Bush.js";
import { RugModern } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Miscellaneous/ModernInteriors.js";

// ============================================================
// PLAN ASCII (70x70) — cada celda ≈ 7 unidades
// ┌──────────────────────────────┐
// │   BOSQUE      .  CASAS FUERA │ Norte exterior: bosque + casas satélite
// │     .         PLAZA+POZO    .│ PLAZA = pozo central + bancos + mercado
// │ MURALLA NORTER ──────────    │ Muralla norte (y≈14) con torre esquina
// │   posada  .  camino   . huerto│ Posada al oeste, huerto al este de la plaza
// │ MURALLA OESTE CAMINO MAYOR   │ Camino mayor entra por el sur → plaza
// │   .  casa     .    puerta     │ Puerta en muralla sur (x≈34) con rastrillo
// │ S(spawn) ──── CastlePortcullis│ Spawn al sur, camino recto a la puerta
// │ P P P P P MURALLA SUR        │ Franja de portales en el borde inferior
// └──────────────────────────────┘

//#endregion

//#region CONFIGURACIÓN Y HELPERS (del template)
const SIZE = 70;
const SEED = 42;                       // semilla determinista para este pueblo
const AUTO_PORTALS = false;            // true = portales por proximidad
export const WORLD_SPAWN = { x: 30, y: 50 };
const PORTAL_STRIP = 9;                // franja sur reservada (y > SIZE - PORTAL_STRIP)

/** RNG determinista (mulberry32). Nada de Math.random() en el mapa. */
function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

let rng = mulberry32(SEED);
function resetRng(seed = SEED) { rng = mulberry32(seed); }
const jit = (amp) => (rng() - 0.5) * 2 * amp;

/** Rotación para que un edificio en (x,y) mire a (tx,ty). */
const faceTowards = (x, y, tx, ty) => Math.atan2(x - tx, ty - y);

/** Punto justo delante de la puerta de un edificio centrado en (x,y) con frente `rot`. */
const doorPoint = (x, y, rot, depth) => ({
    x: x - Math.sin(rot) * (depth / 2 + 0.6),
    y: y + Math.cos(rot) * (depth / 2 + 0.6)
});

/** Registro de ocupación con dos capas: suelo (reserve) y sólido (place). */
class Occupancy {
    constructor(size, edgeMargin = 3) { this.size = size; this.edge = edgeMargin; this.rects = []; }
    _rect(x, y, w, h, label, anchor, solid) {
        const r = anchor === "center"
            ? { x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2, label }
            : { x0: x, y0: y, x1: x + w, y1: y + h, label };
        r.solid = solid; return r;
    }
    _hits(r, pad, solidsOnly = false) {
        return this.rects.filter(o => (!solidsOnly || o.solid) &&
            r.x0 < o.x1 + pad && r.x1 > o.x0 - pad && r.y0 < o.y1 + pad && r.y1 > o.y0 - pad);
    }
    reserve(x, y, w, h, label, anchor = "corner") {
        const r = this._rect(x, y, w, h, label, anchor, false); this.rects.push(r); return r;
    }
    fits(x, y, w, h, anchor = "center", pad = 0.5) {
        const r = this._rect(x, y, w, h, "?", anchor, true);
        if (r.x0 < this.edge || r.y0 < this.edge || r.x1 > this.size - this.edge || r.y1 > this.size - this.edge) return false;
        return this._hits(r, pad).length === 0;
    }
    place(map, obj, x, y, w, h, label, opts = {}) {
        const { anchor = "center", pad = 0.5, ignoreGround = false } = opts;
        const r = this._rect(x, y, w, h, label, anchor, true);
        if (anchor === "center" && (r.x0 < this.edge || r.y0 < this.edge || r.x1 > this.size - this.edge || r.y1 > this.size - this.edge))
            console.warn(`[mapa] "${label}" fuera del área construible`);
        const hits = this._hits(r, pad, ignoreGround);
        if (hits.length) console.warn(`[mapa] "${label}" solapa con: ${hits.map(o => o.label).join(", ")}`);
        this.rects.push(r); map.place(obj); return obj;
    }
}

/** Scatter con semilla y distancia mínima. */
function scatter(occ, count, area, minDist, make) {
    const pts = []; let attempts = count * 40;
    while (pts.length < count && attempts-- > 0) {
        const x = area.x0 + rng() * (area.x1 - area.x0);
        const y = area.y0 + rng() * (area.y1 - area.y0);
        if (pts.some(p => (p.x - x) ** 2 + (p.y - y) ** 2 < minDist * minDist)) continue;
        if (!occ.fits(x, y, 1.6, 1.6, "center", 0.5)) continue;
        pts.push({ x, y }); make(x, y, pts.length);
    }
    return pts;
}

/** Camino de tierra en L (2 tramos rectos) desde `from` hasta `to`. */
function dirtPathL(map, occ, from, to, width = 1.6) {
    const midX = to.x + jit(1.2);
    const segs = [
        { x: Math.min(from.x, midX), y: from.y - width / 2, w: Math.abs(midX - from.x), h: width },
        { x: midX - width / 2, y: Math.min(from.y, to.y), w: width, h: Math.abs(to.y - from.y) }
    ];
    for (const s of segs) {
        if (s.w < 0.5 || s.h < 0.5) continue;
        occ.reserve(s.x, s.y, s.w, s.h, "camino");
        map.place(new DirtPath(s.x, s.y, { width: s.w, depth: s.h, stoneDensity: 8 }));
    }
}

//#endregion

//#region PALETAS Y CONSTRUCCIÓN DEL MAPA
const PALETTES = [
    { walls: 0xd8c3a5, roof: 0x713c32, door: 0x593b2b }, // crema / teja
    { walls: 0xe8d9b8, roof: 0x5c3a2a, door: 0x3a2818 }, // beige / marrón
    { walls: 0xd4a574, roof: 0x4a3828, door: 0x2a1808 }, // melocotón
    { walls: 0xc9d4c0, roof: 0x3d4a5c, door: 0x4a3326 }, // salvia / azul pizarra
    { walls: 0xf0e8d8, roof: 0x8a4a2a, door: 0x4a2a1a }  // blanco roto
];

/** Construye el pueblo amurallado medieval. */
function buildPuebloAmurallado(map) {
    resetRng(SEED);                    // determinismo: misma semilla → mismo pueblo
    const occ = new Occupancy(SIZE, 3);
    
    // --- Reserva de franjas protegidas ---
    occ.reserve(0, SIZE - PORTAL_STRIP, SIZE, PORTAL_STRIP, "franja portales");
    occ.reserve(WORLD_SPAWN.x - 3, WORLD_SPAWN.y - 3, 6, 6, "spawn");

    // ============================================================
    // #region 1. SUELO Y CIRCULACIÓN BASE
    // ============================================================
    
    // Césped de fondo en todo el mapa (fuera del perímetro amurallado)
    map.place(new GrassPatch(0, 0, { width: SIZE, depth: SIZE, density: 350, windStrength: 0.1 }));

    // --- Camino mayor: desde spawn hasta la puerta de entrada ---
    const CAMINO_MAYOR_X = 34;          // centrado en la puerta del pueblo
    map.place(new DirtPath(CAMINO_MAYOR_X - 2, WORLD_SPAWN.y + 5, { width: 4, depth: SIZE - PORTAL_STRIP - WORLD_SPAWN.y - 8, stoneDensity: 10 }));
    occ.reserve(CAMINO_MAYOR_X - 2, WORLD_SPAWN.y + 5, 4, SIZE - PORTAL_STRIP - WORLD_SPAWN.y - 8, "camino mayor");

    // --- Plaza central (focal del pueblo) ---
    const CX = 34, CY = 26;            // centro ligeramente descentrado hacia el norte
    map.place(new DirtPath(CX - 5.5, CY - 4.5, { width: 11, depth: 9, stoneDensity: 20 }));
    occ.reserve(CX - 5.5, CY - 4.5, 11, 9, "plaza");

    // --- Pozo en el centro de la plaza (focal) ---
    occ.place(map, new StoneWell(CX, CY), CX, CY, 3, 3, "pozo", { ignoreGround: true });
    
    // --- Bancos mirando al pozo ---
    occ.place(map, new WoodenBench(CX - 4, CY + 2.5, { length: 2, rotation: 0 }), CX - 4, CY + 2.5, 2, 1, "banco plaza", { ignoreGround: true, pad: 0.2 });
    occ.place(map, new WoodenBench(CX + 3, CY - 2.5, { length: 2, rotation: Math.PI }), CX + 3, CY - 2.5, 2, 1, "banco plaza", { ignoreGround: true, pad: 0.2 });

    // ============================================================
    // #region 2. MURALLA DEL CASTILLO (perímetro amurallado)
    // ============================================================
    
    // Perímetro interior del pueblo amurallado: esquinas aproximadas
    const WALL_N = { x0: 14, y: 16 };   // muralla norte
    const WALL_S = { x0: 14, y: SIZE - PORTAL_STRIP - 8 }; // muralla sur (con hueco para puerta)
    const WALL_E = { x: 52, y0: 16 };   // muralla este
    const WALL_W = { x: 14, y0: 16 };   // muralla oeste
    
    // --- Muralla norte (horizontal, patrón verificado) ---
    occ.reserve(WALL_N.x0 - 2, WALL_N.y - 3, SIZE - 8, 5, "muralla norte");
    map.place(new CastleWall(WALL_N.x0 + 1.5, WALL_N.y, { length: 46, height: 4.5, rotation: Math.PI / 2 }));
    
    // --- Muralla sur (horizontal) con hueco para puerta en x≈34 ---
    occ.reserve(WALL_S.x0 - 2, WALL_S.y - 3, SIZE - 8, 5, "muralla sur");
    map.place(new CastleWall(WALL_S.x0 + 1.5, WALL_S.y, { length: 16, height: 4.5, rotation: Math.PI / 2 })); // izquierda de la puerta
    occ.reserve(30 - 2, WALL_S.y - 3, 8, 5, "puerta hueco");
    map.place(new CastleWall(49 + 1.5, WALL_S.y, { length: 16, height: 4.5, rotation: Math.PI / 2 })); // derecha de la puerta
    
    // --- Rastrillo en el hueco de la puerta (interactivo) ---
    occ.place(map, new CastlePortcullis(34, WALL_S.y + 0.5), 34, WALL_S.y + 0.5, 2, 1, "rastrillo", { ignoreGround: true });

    // --- Muralla este (vertical) ---
    occ.reserve(WALL_E.x - 3, WALL_E.y0 - 2, 5, SIZE - PORTAL_STRIP - 8, "muralla este");
    map.place(new CastleWall(WALL_E.x + 1.5, WALL_E.y0 + 1.5, { length: SIZE - PORTAL_STRIP - 9, height: 4.5 }));

    // --- Muralla oeste (vertical) ---
    occ.reserve(WALL_W.x - 3, WALL_W.y0 - 2, 5, SIZE - PORTAL_STRIP - 8, "muralla oeste");
    map.place(new CastleWall(WALL_W.x + 1.5, WALL_W.y0 + 1.5, { length: SIZE - PORTAL_STRIP - 9, height: 4.5 }));

    // --- Esquinas del perímetro amurallado (torres redondas) ---
    occ.place(map, new CastleRoundTower(16, 18), 16, 18, 3, 3, "torre esquina NO", { anchor: "center" });
    occ.place(map, new CastleRoundTower(WALL_E.x + 2.5, WALL_E.y0 + 1.5), WALL_E.x + 2.5, WALL_E.y0 + 1.5, 3, 3, "torre esquina NE", { anchor: "center" });
    occ.place(map, new CastleRoundTower(WALL_W.x + 2.5, WALL_S.y - 1), WALL_W.x + 2.5, WALL_S.y - 1, 3, 3, "torre esquina SO", { anchor: "center" });

    // --- Banderas en las torres de la puerta ---
    map.place(new CastleBanner(30, WALL_S.y - 4));
    map.place(new CastleBanner(38, WALL_S.y - 4));

    // ============================================================
    // #region 3. CASAS DENTRO DEL PERÍMETRO AMURALLADO (anillo orgánico)
    // ============================================================
    
    const N_CASAS = 9;                   // casas alrededor de la plaza dentro del muro
    
    for (let i = 0; i < N_CASAS; i++) {
        const a = (i / N_CASAS) * Math.PI * 2 + jit(0.3);
        const r = 14 + jit(3);           // distancia irregular a la plaza
        const x = CX + Math.cos(a) * r, y = CY + Math.sin(a) * r * 0.85;
        
        // Rechazar posiciones fuera del perímetro amurallado o ocupadas
        if (x < WALL_W.x + 4 || x > WALL_E.x - 4 || y < WALL_N.y + 3 || y > SIZE - PORTAL_STRIP - 6) continue;
        if (!occ.fits(x, y, 9.5, 9.5, "center", 0.8)) continue;
        
        const rot = faceTowards(x, y, CX, CY) + jit(0.12); // mira a la plaza con jitter
        const p = PALETTES[i % PALETTES.length];
        const depth = 8;
        
        occ.place(map, new House(x, y, {
            name: `Casa ${i + 1}`, width: 8, depth, height: 6 + rng() * 2.5, rotation: rot,
            wallsColor: p.walls, roofColor: p.roof, doorColor: p.door, smoke: rng() > 0.45
        }), x, y, 9.5, 9.5, `casa ${i + 1}`);

        // --- Camino puerta → plaza (L con jitter) ---
        dirtPathL(map, occ, doorPoint(x, y, rot, depth), { x: CX + jit(3), y: CY + jit(2) });
        
        // --- Props junto a la casa (cluster funcional) ---
        const py = y + jit(1);
        if (rng() > 0.5) occ.place(map, new WoodenBarrel(x + 5.5, py), x + 5.5, py, 1, 1, "barril casa", { ignoreGround: true, pad: 0.2 });
        else occ.place(map, new WoodenCrate(x - 5.5, py, { size: 0.8, open: rng() > 0.4 }), x - 5.5, py, 1, 1, "caja casa", { ignoreGround: true, pad: 0.2 });
    }

    // ============================================================
    // #region 4. POSADA (al oeste de la plaza) — cluster funcional completo
    // ============================================================
    
    const posadaX = CX - 18, posadaY = CY + 6;
    if (!occ.fits(posadaX, posadaY, 9.5, 9.5, "center", 0.8)) {
        console.warn("[mapa] Posada solapa con otra estructura");
    } else {
        occ.place(map, new House(posadaX, posadaY, {
            name: "Posada del Camino Real", width: 10, depth: 9, height: 7.5, rotation: Math.PI / 2, // mira al este (hacia la plaza)
            wallsColor: PALETTES[3].walls, roofColor: PALETTES[3].roof, doorColor: PALETTES[3].door, smoke: true
        }), posadaX, posadaY, 10.5, 9.5, "posada");

        // Toldo sobre la puerta (mirando a la plaza)
        occ.place(map, new Awning(posadaX + 4.8, posadaY - 2), posadaX + 4.8, posadaY - 2, 3, 1, "toldo posada", { ignoreGround: true });

        // Cartel colgante junto a la puerta
        occ.place(map, new HangingSign(posadaX + 5.5, posadaY - 4), posadaX + 5.5, posadaY - 4, 1, 2, "cartel posada", { ignoreGround: true });

        // Barriles apilados en esquina
        occ.place(map, new WoodenBarrel(posadaX - 6, posadaY + 3), posadaX - 6, posadaY + 3), posadaX - 6, posadaY + 3, 1, 1, "barril posada", { ignoreGround: true });

        // Banco fuera de la posada
        occ.place(map, new WoodenBench(posadaX - 5.5, posadaY), posadaX - 5.5, posadaY, 2, 1, "banco posada", { ignoreGround: true });

        // Camino puerta → plaza
        dirtPathL(map, occ, doorPoint(posadaX, posadaY, Math.PI / 2, 9), { x: CX - 5, y: CY + 3 });
    }


    // ============================================================
    // #region 5. MERCADO (borde este de la plaza) — cluster funcional completo
    // ============================================================
    
    const mercadoX = CX + 8, mercadoY = CY;
    if (!occ.fits(mercadoX, mercadoY, 12, 10, "center", 1)) {
        console.warn("[mapa] Mercado solapa con otra estructura");
    } else {
        occ.reserve(mercadoX - 5.5, mercadoY - 4.5, 12, 9, "mercado");

        // Stands individuales en fila suelta
        for (let i = 0; i < 3; i++) {
            const sx = mercadoX + jit(2) - 2 + i * 3.5;
            const sy = mercadoY + jit(1);
            occ.place(map, new MarketStall(sx, sy, { fabricColor: ["red", "green", "blue"][i] }), 
                sx, sy, 4, 3, `puesto ${i}`, { ignoreGround: true });
        }

        // Barriles y cajas junto a los puestos
        occ.place(map, new WoodenBarrel(mercadoX + 5.5, mercadoY - 2), mercadoX + 5.5, mercadoY - 2, 1, 1, "barril mercado", { ignoreGround: true });
        occ.place(map, new WoodenCrate(mercadoX - 6, mercadoY + 3, { size: 0.8, open: true }), mercadoX - 6, mercadoY + 3, 1, 1, "caja mercado", { ignoreGround: true });
        occ.place(map, new WoodenCrate(mercadoX - 5, mercadoY + 4, { size: 0.8, open: false }), mercadoX - 5, mercadoY + 4, 1, 1, "caja mercado", { ignoreGround: true });

        // Camino puesto → plaza
        dirtPathL(map, occ, doorPoint(mercadoX, mercadoY, Math.PI / 2, 3), { x: CX + 5.5, y: CY - 4 });
    }


    // ============================================================
    // #region 6. HUERTO (periferia interior noreste) — cluster funcional
    // ============================================================
    
    const huertoX = WALL_E.x - 10, huertoY = WALL_N.y + 8;
    if (!occ.fits(huertoX, huertoY, 12, 10, "center", 1)) {
        console.warn("[mapa] Huerto solapa con otra estructura");
    } else {
        occ.reserve(huertoX - 5.5, huertoY - 4.5, 11, 9, "huerto");

        // Fila de arbustos bajos (shape:"box") como seto del huerto — lado norte
        for (let i = 0; i < 6; i++) {
            const bx = huertoX - 4 + i * 2.5;
            occ.place(map, new Bush(bx, huertoY - 3, { shape: "box", height: 0.7, radius: 0.4 }), 
                bx, huertoY - 3, 1.5, 1, `seto ${i}`, { ignoreGround: true });
        }

        // Fila de arbustos bajos (shape:"box") como seto del huerto — lado sur
        for (let i = 0; i < 6; i++) {
            const bx = huertoX - 4 + i * 2.5;
            occ.place(map, new Bush(bx, huertoY + 3, { shape: "box", height: 0.7, radius: 0.4 }), 
                bx, huertoY + 3, 1.5, 1, `seto ${i}`, { ignoreGround: true });
        }

        // Barril de agua para el huerto
        occ.place(map, new WoodenBarrel(huertoX - 6, huertoY), huertoX - 6, huertoY, 1, 1, "barril agua", { ignoreGround: true });

        // Camino del huerto → plaza (a través de la muralla este)
        dirtPathL(map, occ, doorPoint(huertoX + 5.5, huertoY, Math.PI / 2, 3), { x: CX + 4, y: CY - 1 });
    }


    // ============================================================
    // #region 7. CASAS SATÉLITE (fuera del perímetro amurallado)
    // ============================================================
    
    const casasAfueras = [
        { x: WALL_E.x + 8, y: WALL_N.y + 5 },   // al este de la muralla norte
        { x: WALL_W.x - 10, y: WALL_S.y - 2 }     // al oeste de la muralla sur
    ];

    for (let i = 0; i < casasAfueras.length; i++) {
        const ax = casasAfueras[i].x + jit(3), ay = casasAfueras[i].y + jit(3);
        if (!occ.fits(ax, ay, 9.5, 9.5, "center", 0.8)) continue;

        // Miran hacia el pueblo (hacia la plaza)
        const rot = faceTowards(ax, ay, CX, CY) + jit(0.12);
        const p = PALETTES[(N_CASAS + i) % PALETTES.length];
        
        occ.place(map, new House(ax, ay, {
            name: `Casa satélite ${i + 1}`, width: 8, depth: 8, height: 6 + rng() * 2.5, rotation: rot,
            wallsColor: p.walls, roofColor: p.roof, doorColor: p.door, smoke: rng() > 0.4
        }), ax, ay, 9.5, 9.5, `casa satélite ${i + 1}`);

        // Camino puerta → camino mayor (hacia la entrada)
        dirtPathL(map, occ, doorPoint(ax, ay, rot, 8), { x: CAMINO_MAYOR_X + jit(2), y: WALL_S.y - 4 });
    }


    // ============================================================
    // #region 8. VEGETACIÓN (scatter con semilla dentro y fuera del perímetro)
    // ============================================================
    
    // Árboles DENTRO del perímetro amurallado (bosque claro interior)
    scatter(occ, 6, { x0: WALL_W.x + 5, y0: WALL_N.y + 4, x1: WALL_E.x - 3, y1: SIZE - PORTAL_STRIP - 7 }, 5.5,
        (x, y, i) => occ.place(map, new Tree(x, y, {
            height: 6 + rng() * 3, canopyRadius: 2.5 + rng(), leafColor: [0xb06020, 0x4a7a30][i % 2], seed: 1000 + i
        }), x, y, 1.6, 1.6, `árbol interior ${i}`));

    // Árboles FUERA del perímetro amurallado (bosque exterior) — más densos al norte/este
    scatter(occ, 8, { x0: WALL_E.x + 3, y0: WALL_N.y - 5, x1: SIZE - 4, y1: WALL_S.y }, 6,
        (x, y, i) => occ.place(map, new Tree(x, y, {
            height: 7 + rng() * 2.5, canopyRadius: 3 + rng(), leafColor: [0xb06020, 0x4a7a30][i % 2], seed: 1100 + i
        }), x, y, 1.6, 1.6, `árbol exterior ${i}`));

    // Árboles al norte del pueblo (fuera de la muralla)
    scatter(occ, 5, { x0: WALL_W.x - 8, y0: WALL_N.y - 7, x1: WALL_E.x + 3, y1: WALL_N.y }, 6.5,
        (x, y, i) => occ.place(map, new Tree(x, y, {
            height: 7 + rng() * 2.5, canopyRadius: 3 + rng(), leafColor: [0xb06020, 0x4a7a30][i % 2], seed: 1200 + i
        }), x, y, 1.6, 1.6, `árbol norte ${i}`));

    // Arbustos con flor (dentro del perímetro) — junto a casas y plaza
    scatter(occ, 8, { x0: WALL_W.x + 5, y0: WALL_N.y + 4, x1: WALL_E.x - 3, y1: SIZE - PORTAL_STRIP - 7 }, 2.5,
        (x, y, i) => occ.place(map, new Bush(x, y, {
            height: 0.6 + rng() * 0.8, radius: 0.55, flowerColor: [0xd94060, 0xe6a840][i % 2], seed: 2000 + i
        }), x, y, 1.6, 1.6, `arbusto ${i}`));


    // ============================================================
    // #region 9. PORTALES (fila de alfombras en el borde sur)
    // ============================================================
    
    const targets = WORLD_MAPS.filter(m => m.id !== "PuebloAmurallado");
    if (!targets.length) return;
    
    const spacing = 5;
    const startX = SIZE / 2 - ((targets.length - 1) * spacing) / 2 - 1.2;

    targets.forEach((t, i) => {
        const x = startX + i * spacing;
        
        // Alfombra portal (interacción por proximidad o tecla E)
        map.place(new RugModern(x, SIZE - 4, {
            width: 2.4, depth: 1.7, rugColor: t.color,
            interactionLabel: `Ir a: ${t.label}`,
            automaticTrigger: AUTO_PORTALS, showIndicator: !AUTO_PORTALS,
            interactionRadius: 1.8, interactionCooldown: 2,
            action: (obj) => obj.engine?.GoToMap(t.id, WORLD_SPAWN)
        }));

        // Rótulo indicador del destino
        //map.place(new HouseNumberSign(x, SIZE - 5.4, { number: t.label, seed: 9007 }));
    });
}


//#endregion
//#region REGISTRO DE MAPAS + PORTALES (patrón verificado del motor)
export const WORLD_MAPS = [
    { id: "PuebloAmurallado", label: "Pueblo Amurallado", color: 0x8a7a62, bg: "#5b8a4a", build: buildPuebloAmurallado, horizon: { biome: "medieval" } }
];

export const WORLD_MAP_NAME = WORLD_MAPS[0].id;

function addPortals(map, currentId) {
    const targets = WORLD_MAPS.filter(m => m.id !== currentId);
    if (!targets.length) return;
    
    const spacing = 5;
    const startX = SIZE / 2 - ((targets.length - 1) * spacing) / 2 - 1.2;

    targets.forEach((t, i) => {
        const x = startX + i * spacing;
        
        map.place(new RugModern(x, SIZE - 4, {
            width: 2.4, depth: 1.7, rugColor: t.color,
            interactionLabel: `Ir a: ${t.label}`,
            automaticTrigger: AUTO_PORTALS, showIndicator: !AUTO_PORTALS,
            interactionRadius: 1.8, interactionCooldown: 2,
            action: (obj) => obj.engine?.GoToMap(t.id, WORLD_SPAWN)
        }));

        map.place(new HouseNumberSign(x, SIZE - 5.4, { number: t.label, seed: 9007 }));
    });
}

/** Crea un mapa concreto. @param {string} id @param {{ NPCsByMap?: Record<string, any[]> }} [opts] */
export function createWorldMap(id = WORLD_MAP_NAME, opts = {}) {
    const def = WORLD_MAPS.find(m => m.id === id);
    if (!def) throw new Error(`Mapa desconocido: ${id}`);

    const map = new GameMap(def.id, SIZE, SIZE, {
        spawnX: WORLD_SPAWN.x, spawnY: WORLD_SPAWN.y,
        bgColor: def.bg, NPCs: opts.NPCsByMap?.[def.id] ?? [],
        horizon: def.horizon ?? null
    });

    def.build(map);
    addPortals(map, def.id);
    return map;
}

/** Crea todos los mapas (los objetos 3D solo se construyen al entrar en cada uno). */
export function createWorldMaps(opts = {}) { return WORLD_MAPS.map(m => createWorldMap(m.id, opts)); }

/** Registra todos los mapas en el motor. @param {{ addMap: (map: any) => void }} engine */
export function registerWorldMaps(engine, opts = {}) {
    for (const map of createWorldMaps(opts)) engine.addMap(map);
}

//#endregion
