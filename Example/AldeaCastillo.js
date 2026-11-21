//@ts-check
// --------------------------------------------------
// Aldea medieval rodeada por murallas de castillo.
//
//  - Keep al noroeste, torres en las 4 esquinas interiores.
//  - Muralla cerrada con puerta principal (CastleGate) al sur.
//  - Plaza central con pozo → caminos de tierra hacia keep y portón.
//  - Casas a lo largo de los caminos (puertas orientadas).
//  - Mercado en la plaza, props medievales por toda la aldea.
// --------------------------------------------------

import { GameMap } from "../Core/OppenWorld/OpenWordModules/Models.js";
import { CastleBanner, CastleCorner, CastleKeep, CastleRoundTower, CastleWall, CastleGate } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Structures/CastleMaterials.js";
import { House } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Structures/House.js";
import { DirtPath } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Structures/Streets.js";
import { GrassPatch } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Structures/Streets.js";
import { WoodenCrate, WoodenBarrel, MarketStall, StoneWell, WoodenBench, Awning, HangingSign, GrainSack, FirewoodPile, VillageTorch } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Miscellaneous/VillageObject.js";
import { Tree } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Vegetation/Tree.js";
import { Bush } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Vegetation/Bush.js";
import { CharacterModel } from "../Core/Common/CharacterModel.js";

const SIZE = 70;

/** true = el portal se activa solo al acercarse. */
const AUTO_PORTALS = false;

/** Punto de entrada: centro, lejos del portón sur (y=56). */
export const ALDEA_SPAWN = { x: 38, y: 42 };

// ============================================================
// CONSTANTES DE DISEÑO
// ============================================================
const KEEP_SIZE   = 17;          // Keep footprint ≈ 17×17 (size=8.5)
const TOWER_R     = 2;           // Radio de torres redondas
const WALL_H      = 4.5;         // Altura muralla estándar
const GATE_W      = 3;           // Ancho del portón principal

// ============================================================
// HELPER: colocar y devolver para encadenar
// ============================================================
function place(map, obj) { map.place(obj); return obj; }

// ============================================================
// NPCS — definidos fuera de build() para poder reasignar MapData
// ============================================================
class AldeanoModel extends CharacterModel {
    Name = "aldeano";
    model3d = { url: "Media/assets/models/aldeano.glb", animations: { idle: "Idle", walk: "Run" } };
    WithNormalData = false;
}

class GuardiaModel extends CharacterModel {
    Name = "guardia";
    model3d = { url: "Media/assets/models/guard.glb", animations: { idle: "Idle", walk: "Run" } };
    WithNormalData = false;
}

class MercaderModel extends CharacterModel {
    Name = "mercader";
    model3d = { url: "Media/assets/models/merchant.glb", animations: { idle: "Idle" } };
    WithNormalData = false;
}

// ============================================================
// MAPA PRINCIPAL
// ============================================================
/**
 * Aldea medieval rodeada por murallas de castillo.
 * @param {GameMap} map
 */
export function buildAldeaCastillo(map) {
    // === SUELO: césped base y caminos principales ===

    // Césped como fondo (parches grandes para rendimiento)
    for (let x = 0; x < SIZE - 12; x += 14) {
        for (let y = 0; y < SIZE - 16; y += 14) {
            map.place(new GrassPatch(x, y + 8, { width: 12, depth: 12, density: 350 }));
        }
    }

    // Camino principal desde la plaza hacia el portón sur (hacia spawn)
    place(map, new DirtPath(40, 36, { width: 4, depth: 18, stoneDensity: 25 }));

    // Camino que cruza de este a oeste por la aldea
    place(map, new DirtPath(20, 28, { width: 4, depth: 30, rotation: Math.PI / 2, stoneDensity: 25 }));

    // === ESTRUCTURAS DE CASTILLO (murallas y torres) ===

    // --- Keep al noroeste del castillo interior ---
    place(map, new CastleKeep(18 - KEEP_SIZE / 2, 16 - KEEP_SIZE / 2, {
        size: KEEP_SIZE / 2, height: 14, floors: 3, seed: 5001
    }));

    // --- Torres en las 4 esquinas (radio=2 → footprint ≈ 4×4) ---
    place(map, new CastleRoundTower(8 + TOWER_R * 2, 8 + TOWER_R * 2, { radius: TOWER_R, height: WALL_H * 1.6, seed: 5010 })); // SW interior
    place(map, new CastleRoundTower(SIZE - 4 - TOWER_R * 2, 8 + TOWER_R * 2, { radius: TOWER_R, height: WALL_H * 1.6, seed: 5011 })); // SE interior
    place(map, new CastleRoundTower(8 + TOWER_R * 2, SIZE - 4 - TOWER_R * 2, { radius: TOWER_R, height: WALL_H * 1.6, seed: 5012 })); // NW exterior (fuera de la aldea)
    place(map, new CastleRoundTower(SIZE - 4 - TOWER_R * 2, SIZE - 4 - TOWER_R * 2, { radius: TOWER_R, height: WALL_H * 1.6, seed: 5013 })); // NE exterior

    // --- Esquinas de muralla (conectan torres exteriores) ---
    place(map, new CastleCorner(8 + TOWER_R * 2 - 1, SIZE - 4 - TOWER_R * 2 - 1, { size: 2, height: WALL_H })); // NW exterior
    place(map, new CastleCorner(SIZE - 4 - TOWER_R * 2 - 1, SIZE - 4 - TOWER_R * 2 - 1, { size: 2, height: WALL_H })); // NE exterior

    // --- Muralla NORTE (entre torre SW interior y esquina NW exterior) ---
    place(map, new CastleWall(8 + TOWER_R * 2 + KEEP_SIZE / 2 + 4, 8 + TOWER_R * 2 - 1, { length: SIZE - 36, height: WALL_H }));

    // --- Muralla ESTE (entre esquina NE exterior y torre SE interior) ---
    place(map, new CastleWall(SIZE - 4 - TOWER_R * 2 - 1, 8 + TOWER_R * 2 + KEEP_SIZE / 2 + 4, { length: SIZE - 36, height: WALL_H, rotation: Math.PI / 2 }));

    // --- Muralla OESTE (entre torre SW interior y esquina NW exterior) ---
    place(map, new CastleWall(8 + TOWER_R * 2 - 1, 8 + TOWER_R * 2 + KEEP_SIZE / 2 + 4, { length: SIZE - 36, height: WALL_H, rotation: Math.PI / 2 }));

    // --- Muralla SUR (dividida en dos tramos por el portón) ---
    const wallSouthLen = (SIZE - 8 - TOWER_R * 4 - GATE_W) / 2;
    place(map, new CastleWall(8 + TOWER_R * 2 + KEEP_SIZE / 2 + 4, SIZE - 4 - TOWER_R * 2 - 1, { length: wallSouthLen, height: WALL_H })); // tramo izquierdo del sur
    place(map, new CastleWall(SIZE - 4 - TOWER_R * 2 - GATE_W / 2 + KEEP_SIZE / 2 + 4, SIZE - 4 - TOWER_R * 2 - 1, { length: wallSouthLen, height: WALL_H })); // tramo derecho del sur

    // --- Portón principal (CastleGate) al sur ---
    const gateX = SIZE / 2;
    place(map, new CastleGate(gateX - GATE_W / 2, SIZE - 4 - TOWER_R * 2 + KEEP_SIZE / 2 + 1.5, { width: GATE_W, height: WALL_H }));

    // --- Estandartes en las torres del castillo interior ---
    place(map, new CastleBanner(8 + TOWER_R * 2 - 0.5, SIZE - 4 - TOWER_R * 2 - 1.5, { bannerColor: 0xc03030 })); // SW exterior
    place(map, new CastleBanner(SIZE - 4 - TOWER_R * 2 + 0.5, SIZE - 4 - TOWER_R * 2 - 1.5, { bannerColor: 0x2a6ab8 })); // SE exterior

    // --- Antorchas junto al portón y entrada del keep ---
    place(map, new VillageTorch(gateX - GATE_W / 2 - 1.5, SIZE - 4 - TOWER_R * 2 + KEEP_SIZE / 2 + 0.5, { seed: 6001 }));
    place(map, new VillageTorch(gateX + GATE_W / 2 + 1.5, SIZE - 4 - TOWER_R * 2 + KEEP_SIZE / 2 + 0.5, { seed: 6002 }));
    place(map, new VillageTorch(8 + TOWER_R * 2 + KEEP_SIZE / 2 - 1, 14, { seed: 6003 }));

    // === ALDEA INTERIOR (dentro de las murallas) ===

    // --- Plaza central con pozo como punto focal ---
    const plazaX = 42, plazaY = 28;
    place(map, new StoneWell(plazaX + 1.5, plazaY - 0.5));

    // Camino de tierra ancho (plaza) alrededor del pozo
    place(map, new DirtPath(plazaX - 3, plazaY - 4, { width: 8, depth: 6, stoneDensity: 25 }));

    // --- Mercado en la plaza ---
    const marketX = plazaX + 7;
    place(map, new MarketStall(marketX, plazaY - 3, { fabricColor: "red", seed: 4001 }));
    place(map, new MarketStall(marketX + 5, plazaY - 3, { fabricColor: "blue", seed: 4002 }));

    // Toldos sobre los puestos de mercado
    place(map, new Awning(marketX, plazaY - 6.5, { width: 3.5, depth: 1.8, height: 3.2, fabricColor: "red", seed: 4011 }));
    place(map, new Awning(marketX + 5, plazaY - 6.5, { width: 3.5, depth: 1.8, height: 3.2, fabricColor: "blue", seed: 4012 }));

    // --- Bancos en la plaza (mirando al pozo) ---
    place(map, new WoodenBench(plazaX - 6, plazaY + 1, { length: 2, rotation: Math.PI / 2, seed: 3001 }));
    place(map, new WoodenBench(plazaX + 8.5, plazaY + 1, { length: 2, rotation: -Math.PI / 2, seed: 3002 }));

    // --- Casas a lo largo de los caminos (puertas orientadas hacia el camino) ---
    const palettes = [
        { wallsColor: 0xd4c8a8, roofColor: 0x9a5a3a },   // crema/teja
        { wallsColor: 0xc8bfa0, roofColor: 0xb06020 },    // salvia/marrón rojizo
        { wallsColor: 0xe0d4c0, roofColor: 0x7a3a1a },    // beige/teja oscura
        { wallsColor: 0xd8ccb8, roofColor: 0xa05020 },    // arena/marrón claro
    ];

    // Casa al norte del camino este (puerta mira sur → rotation=0)
    place(map, new House(36, 14, { width: 7, depth: 8, height: 6.5, ...palettes[0], seed: 2001 }));

    // Casa al norte del camino este (puerta mira sur → rotation=0)
    place(map, new House(36, 4, { width: 9, depth: 7, height: 8, ...palettes[1], smoke: true, seed: 2002 }));

    // Casa al sur del camino este (puerta mira norte → rotation=Math.PI)
    place(map, new House(36, 44, { width: 8, depth: 7, height: 5.5, ...palettes[2], seed: 2003 }));

    // Casa al sur del camino este (puerta mira norte → rotation=Math.PI)
    place(map, new House(36, 54, { width: 7, depth: 8, height: 7, ...palettes[3], smoke: true, seed: 2004 }));

    // Casa al este del camino oeste (puerta mira oeste → rotation=Math.PI/2)
    place(map, new House(56, 18, { width: 9, depth: 7, height: 6.5, ...palettes[3], seed: 2005 }));

    // Casa al este del camino oeste (puerta mira oeste → rotation=Math.PI/2)
    place(map, new House(58, 40, { width: 8, depth: 7, height: 6, ...palettes[1], seed: 2006 }));

    // Casa al norte del camino sur (puerta mira sur → rotation=0)
    place(map, new House(50, 48, { width: 7, depth: 9, height: 7.5, ...palettes[0], smoke: true, seed: 2007 }));

    // Casa al norte del camino sur (puerta mira sur → rotation=0)
    place(map, new House(48, 36, { width: 9, depth: 8, height: 5.5, ...palettes[2], seed: 2008 }));

    // --- Decoración exterior de casas (barriles y cajas junto a puertas) ---
    place(map, new WoodenBarrel(34, 16, { content: "wine", seed: 7001 }));
    place(map, new WoodenCrate(35.2, 16.5, { size: 0.8, open: true, seed: 7002 }));

    place(map, new WoodenBarrel(44, 46, { content: "grain", seed: 7003 }));
    place(map, new WoodenCrate(45, 46.5, { size: 0.8, open: false, seed: 7004 }));

    // --- Pila de leña en la plaza ---
    place(map, new FirewoodPile(plazaX - 12, plazaY + 3, { width: 1.5, height: 0.8, seed: 8001 }));

    // --- Saco de grano junto al mercado ---
    place(map, new GrainSack(marketX + 9, plazaY - 4, { seed: 7010 }));

    // === VEGETACIÓN (al final, rellenando huecos y bordes) ===

    // Árboles en el borde interior de las murallas
    place(map, new Tree(8 + TOWER_R * 2 + KEEP_SIZE / 2 - 3, SIZE - 4 - TOWER_R * 2 - 1.5, { seed: 9001 })); // SW aldea
    place(map, new Tree(SIZE - 4 - TOWER_R * 2 - 1.5, plazaY + 6, { seed: 9002 })); // SE aldea

    // Árboles dispersos en la zona norte (cerca del keep)
    for (let i = 0; i < 4; i++) {
        place(map, new Tree(18 - KEEP_SIZE / 2 + 3 + i * 5, 6 + TOWER_R * 2 + 2, { seed: 9010 + i }));
    }

    // Arbustos decorativos junto a plaza y casas
    place(map, new Bush(plazaX - 8.5, plazaY - 3, { shape: "cone", height: 0.6, radius: 0.4, flowerColor: 0xc84a4a, blocks: false, seed: 9101 }));
    place(map, new Bush(plazaX + 5, plazaY - 3, { shape: "cone", height: 0.6, radius: 0.4, flowerColor: 0x8a2ab8, blocks: false, seed: 9102 }));
    place(map, new Bush(34, 56, { shape: "box", height: 0.7, radius: 0.5, leafColor: 0x3a6a2a, flowerColor: 0xe8c840, blocks: false, seed: 9103 }));
    place(map, new Bush(58, 38, { shape: "cone", height: 0.5, radius: 0.3, flowerColor: 0xc8a820, blocks: false, seed: 9104 }));

    // Arbustos a lo largo de las murallas interiores (setos)
    for (let i = 0; i < 6; i++) {
        place(map, new Bush(30 + i * 5.5, SIZE - 4 - TOWER_R * 2 - 1.5, { shape: "box", height: 0.8, radius: 0.4, leafColor: 0x3a6a2a, blocks: false, seed: 9200 + i }));
    }

    // Árboles en el borde exterior del castillo (fuera de las murallas) — anillo circular
    for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        const r = SIZE - 6 + TOWER_R * 3;
        place(map, new Tree(
            SIZE / 2 + Math.cos(angle) * r,
            SIZE / 2 + Math.sin(angle) * r,
            { seed: 9300 + i }
        ));
    }

    // Árboles al norte del castillo (bosque exterior)
    for (let x = -4; x < 16; x += 5) {
        place(map, new Tree(x * 2.5, -3, { seed: 9400 + Math.abs(x) }));
    }

    // Árboles al este del castillo (bosque exterior)
    for (let y = 8; y < SIZE - 16; y += 7) {
        place(map, new Tree(SIZE - 2, y, { seed: 9500 + Math.abs(y) }));
    }

    // Árboles al sur del castillo (bosque exterior)
    for (let x = SIZE / 4; x < SIZE * 3 / 4; x += 6) {
        place(map, new Tree(x, SIZE - 2, { seed: 9600 + Math.abs(x) }));
    }

    // Árboles al oeste del castillo (bosque exterior)
    for (let y = 8; y < SIZE - 16; y += 7) {
        place(map, new Tree(-3, y, { seed: 9700 + Math.abs(y) }));
    }

    // === NPCS — asignar MapData al mapa actual ---
    const aldeano = new AldeanoModel({ WithNormalData: false });
    const guardia = new GuardiaModel({ WithNormalData: false });
    const mercader = new MercaderModel({ WithNormalData: false });

    aldeano.MapData = [{ name: "AldeaCastillo", posX: 42, posY: 28, ActionQuestion: () => true, action: (npc) => npc.SayIW?.("Bienvenido a la aldea."), interactionLabel: "Hablar", isFollower: false }];
    guardia.MapData = [{ name: "AldeaCastillo", posX: 40, posY: 52, ActionQuestion: () => true, action: (npc) => npc.SayIW?.("La puerta está cerrada."), interactionLabel: "Hablar", isFollower: false }];
    mercader.MapData = [{ name: "AldeaCastillo", posX: marketX + 2.5, posY: plazaY - 1, ActionQuestion: () => true, action: (npc) => npc.SayIW?.("¿Qué le gustaría comprar?"), interactionLabel: "Hablar", isFollower: false }];

    // Registrar NPCs en el mapa
    map.NPCs = [aldeano, guardia, mercader];
}

// ============================================================
// REGISTRO DE MAPAS — modificar EXAMPLE_MAPS de ExampleMap.js
// (se comparte la misma referencia mutable entre módulos ES)
// ============================================================
import { EXAMPLE_MAPS as _MAPS } from "./ExampleMap.js";

/** Añadir este mapa al registro global. */
export function registerAldeaCastillo() {
    _MAPS.push({ id: "AldeaCastillo", label: "Aldea Castillo", color: 0x6a6a78, bg: "#4c9a3a", build: (m) => buildAldeaCastillo(m) });
}

// Registrar automáticamente al importar el módulo
registerAldeaCastillo();
