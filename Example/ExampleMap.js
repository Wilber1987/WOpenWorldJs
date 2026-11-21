//@ts-check
// --------------------------------------------------
// ExampleMaps: un mapa de 60x60 por biblioteca.
//
//  1. Estructuras   -> House, ModernHouse, ModernVilla, Box
//  2. Vegetación    -> Tree, Bush
//  3. Castillo      -> CastleMaterials
//  4. Pueblo        -> VillageObject (mercado, pozo, barriles...)
//  5. Moderno       -> ModernObjects (exteriores)
//  6. Interiores    -> ModernInteriors (piso amueblado + demo de interacciones)
//
// Cada mapa tiene una fila de portales (alfombras de colores) en el borde sur.
// Se usan con la tecla de interacción (o automáticamente si AUTO_PORTALS = true).
// --------------------------------------------------
import { GameMap } from "../Core/OppenWorld/OpenWordModules/Models.js";
import { Box } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Structures/Box.js";
import { CastleBanner, CastleCorner, CastleKeep, CastlePortcullis, CastleRoundTower, CastleWall } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Structures/CastleMaterials.js";
import { House } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Structures/House.js";
import { ModernHouse } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Structures/ModernHouse.js";
import { ModernVilla } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Structures/ModernVilla.js";
import { Awning, buildMarketScene, HangingSign, MarketStall, StoneWell, WoodenBarrel, WoodenBench, WoodenCrate } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Miscellaneous/VillageObject.js";
import { Bush } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Vegetation/Bush.js";
import { Tree } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Vegetation/Tree.js";
import { ACUnit, BBQGrill, Bicycle, EVCharger, FenceModernPanel, FirePitModern, HouseNumberSign, MailboxModern, ModernCar, ParasolModern, PathBollard, PergolaModern, PlanterModern, PoolModern, SecurityCamera, SolarPanel, StreetLampModern, SunLounger, TrashBinSet } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Miscellaneous/ModernExteriors.js";
import { ApartmentShell, BedModern, BookshelfModern, ChairModern, DeskComputer, DiningTableModern, FloorLampModern, FridgeModern, HousePlantIndoor, KitchenCounter, PendantLamp, RugModern, ShowerCabin, SofaModern, ToiletModern, TVModern, WardrobeModern, WashingMachine } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Miscellaneous/ModernInteriors.js";
import { Crosswalk, DirtPath, GrassPatch, PavedStreet } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Structures/Streets.js";
import { Manhole, StreetSign, TrafficLight } from "../Core/OppenWorld/OpenWorld3DModules/Objects/Miscellaneous/StreetObjects.js";
import {
    ParkBench, PicnicTable, ParkFountain, PlaygroundSlide, ParkSwing,
    Gazebo, FlowerBed, ParkLamp, ParkTrashCan, Statue, ParkPath
} from "../Core/OppenWorld/OpenWorld3DModules/Objects/Miscellaneous/ParkElements.js";
import { Alexandra } from "../../App/Characters/AlexandraCharacter.js";
import { Alisa } from "../../App/Characters/AlisaCharacter.js";
import { vnEngine } from "../Core/VisualNovel/VisualNovelEngine.js";
import { CharacterModel } from "../Core/Common/CharacterModel.js";
import { Lila } from "../../App/Characters/LilaCharacter.js";
const SIZE = 70;

/** true = el portal se activa solo al acercarse; false = hay que pulsar la tecla de interacción. */
const AUTO_PORTALS = false;

/** Punto de entrada común: centro, lejos de la fila de portales (y = 56). */
export const EXAMPLE_SPAWN = { x: 30, y: 50 };

const log = (name) => (obj, evt) => console.log(`[${name}]`, evt.type, evt.state ?? "");


class WitchModel extends CharacterModel {
    Name = "witch";
    model3d = {
        url: "Media/assets/models/witch/walk.glb",
        animations: { // estado del CharacterModel -> nombre del clip
            idle: "basic4",
            walk: "run1",
            attack: "Attack",
            battle: "BattleIdle",
            death: "Death"
        }
    }
    WithNormalData = false
    MapData = [
        {
            name: "Estructuras",
            posX: 20,
            posY: 62,
            ActionQuestion: () => true,
            action: (npc, engine) => {
                console.log(`${npc.Name} saluda.`);
                npc.SayIW?.("Hola, viajero.");
            },
            interactionLabel: "Hablar con el guardia",
            isFollower: true
        }
    ]

}

export const Witch = new WitchModel({ WithNormalData: false });

class DanaModel extends CharacterModel {
    Name = "witch";
    model3d = {
        url: "Media/assets/models/dana.glb",
        animations: { // estado del CharacterModel -> nombre del clip
            idle: "Basic 11 (Studio)",
            walk: "Running 1 (Studio)",
            attack: "Attack",
            battle: "BattleIdle",
            death: "Death"
        }
    }
    WithNormalData = false
    MapData = [
        {
            name: "Estructuras",
            posX: 30,
            posY: 62,
            ActionQuestion: () => true,
            action: (npc, engine) => {
                console.log(`${npc.Name} saluda.`);
                npc.SayIW?.("Hola, viajero.");
            },
            interactionLabel: "Hablar con el guardia",
            isFollower: true
        }
    ]

}

export const dana = new DanaModel({ WithNormalData: false });
// ============================================================
// 1. ESTRUCTURAS - Barrio Residencial Organizado
// ============================================================
function buildStructures(map) {

    //#region CONSTRUCCION DE OBJETOS
    const houseHeight = 7;
    const houseWidth = 7;
    // --- Paleta de colores para variar las casas ---
    const palettes = [
        { walls: 0xd8c3a5, roof: 0x713c32, door: 0x593b2b }, // Crema/Teja
        { walls: 0xc9d4c0, roof: 0x3d4a5c, door: 0x4a3326 }, // Salvia/Azul
        { walls: 0xe8d9b8, roof: 0x5c3a2a, door: 0x3a2818 }, // Beige/Marrón
        { walls: 0xd4a574, roof: 0x4a3828, door: 0x2a1808 }, // Melocotón
        { walls: 0xb8b0a8, roof: 0x2a2a35, door: 0x1a1a25 }, // Gris moderno
        { walls: 0xf0e8d8, roof: 0x8a4a2a, door: 0x4a2a1a }, // Blanco roto
    ];

    // Helpers para colocar casas con rotación y paleta
    const house = (x, y, rot, pIdx, name) => {
        const p = palettes[pIdx % palettes.length];
        map.place(new House(x, y, {
            name, width: 8, depth: 8, rotation: rot, height: houseHeight,
            wallsColor: p.walls, roofColor: p.roof, doorColor: p.door,
            smoke: Math.random() > 0.6 // Algunas casas tienen humo en la chimenea
        }));
    };

    const modernHouse = (x, y, rot, pIdx, name) => {
        const p = palettes[pIdx % palettes.length];
        map.place(new ModernHouse(x, y, {
            name, width: 10, depth: 10, rotation: rot,
            height: 4.8,
            wallsColor: p.walls, roofColor: p.roof,
            doorAction: (house, { open }) => console.log("Puerta", open ? "abierta" : "cerrada"),
            windowAction: (house, { lightOn }) => console.log("Luz", lightOn)
        }));
    };



    let id = 0;

    // 📐 ESTRUCTURA DEL BARRIO (Calles de 4 unidades de ancho)
    // Calles Horizontales: y=12..15, y=26..29, y=41..44
    // Calles Verticales: x=12..15, x=26..29, x=40..43

    // --- FILA 1 (Norte, y=2..11) ---
    house(3, 5, 0, id++, `Casa ${id}`);   // Mira al Sur
    //h(7, 5,  0, id++, `Casa ${id}`);

    house(17, 5, 0, id++, `Casa ${id}`);
    //h(21, 5,  0, id++, `Casa ${id}`);

    modernHouse(32, 4, 0, id++, `Moderna ${id}`); // Casa moderna grande

    // Villa 1 (Esquina Noreste, controlada para no tapar calles)
    const villa1 = new ModernVilla(45, 3, {
        wallsColor: 0xf5f4f0,
        height: 12,
        concreteColor: 0xb7b0a6, accentColor: 0xb0245e,
        interactionKey: "E"
    });
    villa1.createGardenVegetation({ tree: { quality: "low" }, bush: { swayIntensity: 0.4 } }).forEach(v => map.place(v));
    map.place(villa1);

    // --- FILA 2 (Centro-Norte, y=16..25) ---
    house(6, 17, -Math.PI / 2, id++, `Casa ${id}`); // Mira al Este
    //h(6, 21,  -Math.PI/2, id++, `Casa ${id}`);

    // Manzana densa (houseWidth casas mirando al norte y sur de su calle interna)
    house(17, 17, Math.PI, id++, `Casa ${id}`);  // Mira al Norte
    //h(21, 17,  Math.PI, id++, `Casa ${id}`);
    house(17, 20, 0, id++, `Casa ${id}`);        // Mira al Sur
    //h(21, 20,  0, id++, `Casa ${id}`);

    house(31, 17, Math.PI, id++, `Casa ${id}`);
    //h(35, 17,  Math.PI, id++, `Casa ${id}`);
    house(31, 20, 0, id++, `Casa ${id}`);
    //h(35, 20,  0, id++, `Casa ${id}`);

    house(46, 17, Math.PI / 2, id++, `Casa ${id}`); // Mira al Oeste
    //h(46, 21,  Math.PI/2, id++, `Casa ${id}`);

    // --- FILA 3 (Centro-Sur, y=31..40) ---
    house(6, 32, -Math.PI / 2, id++, `Casa ${id}`);
    //h(6, 36,  -Math.PI/2, id++, `Casa ${id}`);

    // Plaza del barrio (Respiro visual y mobiliaro urbano)
    map.place(new WoodenBench(18, 33, { length: 2, rotation: 0 }));
    map.place(new WoodenBench(22, 33, { length: 2, rotation: 0 }));
    map.place(new StoneWell(20, 36));
    map.place(new Tree(18, 37, { height: 6, canopyRadius: 2.5 }));
    map.place(new Tree(22, 37, { height: 7, canopyRadius: 3 }));

    modernHouse(32, 33, Math.PI, id++, `Moderna ${id}`);

    // Villa 2
    const villa2 = new ModernVilla(45, 32, {
        wallsColor: 0xe8e8e8, concreteColor: 0x909090, accentColor: 0x2a7ab5,
        interactionKey: "E"
    });
    villa2.createGardenVegetation({ tree: { quality: "low" }, bush: { swayIntensity: 0.4 } }).forEach(v => map.place(v));
    map.place(villa2);

    // --- FILA 4 (Sur, y=45..52) - DESPEJADA PARA PORTALES ---
    house(6, 46, -Math.PI / 2, id++, `Casa ${id}`);
    //h(6, 50,  -Math.PI/2, id++, `Casa ${id}`);

    house(46, 46, Math.PI / 2, id++, `Casa ${id}`);
    //h(46, 50,  Math.PI/2, id++, `Casa ${id}`);

    // --- MOBILIARIO URBANO (Farolas en la avenida central) ---
    for (let x = 18; x < 40; x += 6) {
        map.place(new StreetLampModern(x, 27.5, { seed: 8000 + x }));
        map.place(new StreetLampModern(x, 42.5, { seed: 8100 + x }));
    }

    // Contenedores / Cajas en callejones
    map.place(new Box({ x: 13.5, y: 13.5, width: 1.5, height: 1.5, depth: 1.5, color: 0x6688aa }));
    map.place(new Box({ x: 27.5, y: 27.5, width: 1.5, height: 1.5, depth: 1.5, color: 0x88aa66 }));

    // ===== CALLES HORIZONTALES (avenidas) =====
    // Avenidas principales (ancho 4, con 2 carriles y marcas discontinuas)
    //map.place(new PavedStreet(0, 12, { width: 60, depth: 8, rotation: Math.PI / 2 }));
    //map.place(new PavedStreet(0, 26, { width: 60, depth: 8, rotation: Math.PI / 2 }));
    //map.place(new PavedStreet(0, 41, { width: 60, depth: 8, rotation: Math.PI / 2 }));

    // ===== CALLES VERTICALES =====
    map.place(new PavedStreet(12, 0, { width: 8, depth: 60, laneCount: 1 }));
    map.place(new PavedStreet(26, 0, { width: 8, depth: 60, laneCount: 1 }));
    map.place(new PavedStreet(40, 0, { width: 8, depth: 60, laneCount: 1 }));

    // ===== CALLE CON ACERAS Y BORDILLOS (avenida principal) =====
    map.place(new PavedStreet(0, 26, {
        width: 60, depth: 5,
        rotation: Math.PI / 2,
        hasSidewalks: true,
        sidewalkWidth: 2,
        hasCurbs: true,
        laneStyle: "double",
        laneCount: 2
    }));
    // 🌿 RELLENAR MANZANAS CON CÉSPED HD
    // Manzanas superiores (Norte)
    map.place(new GrassPatch(0, 0, { width: 60, depth: 12, density: 250 }));

    // Manzanas intermedias (Izquierda y Derecha de la avenida central)
    map.place(new GrassPatch(0, 16, { width: 12, depth: 10, density: 350 }));
    map.place(new GrassPatch(48, 16, { width: 12, depth: 10, density: 350 }));

    // Manzana de la plaza central (alrededor del pozo)
    map.place(new GrassPatch(16, 30, { width: 24, depth: 10, density: 400, windStrength: 0.1 }));

    // Dentro de buildStructures(map) { ... }

    // 1. CAMINOS HACIA LAS CASAS (Conectando puertas con la calle)
    // Casas de la Fila 1 (miran al Sur, calle en y=12..15)
    map.place(new DirtPath(4, 10, { width: 1.5, depth: 4 }));  // Casa 1
    map.place(new DirtPath(8, 10, { width: 1.5, depth: 4 }));  // Casa 2
    map.place(new DirtPath(18, 10, { width: 1.5, depth: 4 })); // Casa 3
    map.place(new DirtPath(22, 10, { width: 1.5, depth: 4 })); // Casa 4

    // 2. CAMINO CENTRAL HACIA LOS PORTALES (Avenida sur)
    // Un camino ancho que guía al jugador desde la plaza hasta los portales
    map.place(new DirtPath(28, 45, { width: 4, depth: 12, stoneDensity: 5 }));

    // 3. PLAZA DE TIERRA (Alrededor del pozo)
    map.place(new DirtPath(16, 32, { width: 10, depth: 8, stoneDensity: 25 }));
    // Intersección 1: Calle V1 (x=12..15) con Avenida H1 (y=12..15)
    // Paso que cruza la avenida horizontal (de norte a sur)
    map.place(new Crosswalk(12.5, 11, {
        width: 3, depth: 5,
        rotation: 0,           // Franjas paralelas al eje X
        stripeCount: 4,
        wearLevel: 0.4
    }));

    // Paso que cruza la calle vertical (de este a oeste)
    map.place(new Crosswalk(10, 12.5, {
        width: 3, depth: 5,
        rotation: Math.PI / 2, // Franjas paralelas al eje Y
        stripeCount: 4,
        wearLevel: 0.3
    }));

    // Intersección 2: Calle V2 (x=26..29) con Avenida H1 (y=12..15)
    map.place(new Crosswalk(26.5, 11, {
        width: 3, depth: 5,
        stripeCount: 4,
        wearLevel: 0.5
    }));
    map.place(new Crosswalk(24, 12.5, {
        width: 3, depth: 5,
        rotation: Math.PI / 2,
        stripeCount: 4,
        wearLevel: 0.4
    }));

    // Intersección 3: Calle V3 (x=40..43) con Avenida H1 (y=12..15)
    map.place(new Crosswalk(40.5, 11, {
        width: 3, depth: 5,
        stripeCount: 4,
        wearLevel: 0.35
    }));
    map.place(new Crosswalk(38, 12.5, {
        width: 3, depth: 5,
        rotation: Math.PI / 2,
        stripeCount: 4,
        wearLevel: 0.45
    }));

    // Intersección 4: Avenida H2 (y=26..29) con Calle V1 (x=12..15)
    map.place(new Crosswalk(12.5, 25, {
        width: 3, depth: 5,
        stripeCount: 4,
        wearLevel: 0.3
    }));
    map.place(new Crosswalk(10, 26.5, {
        width: 3, depth: 5,
        rotation: Math.PI / 2,
        stripeCount: 4,
        wearLevel: 0.4
    }));

    // Intersección 5: Avenida H2 (y=26..29) con Calle V2 (x=26..29)
    map.place(new Crosswalk(26.5, 25, {
        width: 3, depth: 5,
        stripeCount: 4,
        wearLevel: 0.5
    }));
    map.place(new Crosswalk(24, 26.5, {
        width: 3, depth: 5,
        rotation: Math.PI / 2,
        stripeCount: 4,
        wearLevel: 0.35
    }));

    // Intersección 6: Avenida H2 (y=26..29) con Calle V3 (x=40..43)
    map.place(new Crosswalk(40.5, 25, {
        width: 3, depth: 5,
        stripeCount: 4,
        wearLevel: 0.4
    }));
    map.place(new Crosswalk(38, 26.5, {
        width: 3, depth: 5,
        rotation: Math.PI / 2,
        stripeCount: 4,
        wearLevel: 0.3
    }));
    // Intersección 7: Avenida H3 (y=41..44) con Calle V1 (x=12..15)
    map.place(new Crosswalk(12.5, 40, {
        width: 3, depth: 5,
        stripeCount: 4,
        wearLevel: 0.45
    }));
    map.place(new Crosswalk(10, 41.5, {
        width: 3, depth: 5,
        rotation: Math.PI / 2,
        stripeCount: 4,
        wearLevel: 0.35
    }));

    // Intersección 8: Avenida H3 (y=41..44) con Calle V2 (x=26..29)
    map.place(new Crosswalk(26.5, 40, {
        width: 3, depth: 5,
        stripeCount: 4,
        wearLevel: 0.3
    }));
    map.place(new Crosswalk(24, 41.5, {
        width: 3, depth: 5,
        rotation: Math.PI / 2,
        stripeCount: 4,
        wearLevel: 0.4
    }));

    // Intersección 9: Avenida H3 (y=41..44) con Calle V3 (x=40..43)
    map.place(new Crosswalk(40.5, 40, {
        width: 3, depth: 5,
        stripeCount: 4,
        wearLevel: 0.5
    }));
    map.place(new Crosswalk(38, 41.5, {
        width: 3, depth: 5,
        rotation: Math.PI / 2,
        stripeCount: 4,
        wearLevel: 0.35
    }));

    // ============================================================
    // 🚦 SEMÁFOROS en las intersecciones principales
    // ============================================================
    map.place(new TrafficLight(12, 12, { startPhase: "green", hasPedestrian: true }));
    map.place(new TrafficLight(26, 26, { startPhase: "red", rotation: Math.PI }));
    map.place(new TrafficLight(40, 12, { startPhase: "yellow", rotation: -Math.PI / 2 }));

    // ============================================================
    // 🛑 SEÑALES DE TRÁFICO
    // ============================================================
    // STOP en una esquina
    map.place(new StreetSign(11.5, 11.5, { signType: "stop", rotation: Math.PI }));
    // Límite de velocidad en la avenida
    map.place(new StreetSign(30, 11.5, { signType: "speed", speedLimit: 30 }));
    // Dirección única
    map.place(new StreetSign(26.5, 30, { signType: "one_way", rotation: Math.PI / 2 }));
    // Aviso de paso de peatones cerca de los crosswalk
    map.place(new StreetSign(14.5, 10.5, { signType: "crosswalk" }));
    // Prohibido el acceso
    map.place(new StreetSign(40.5, 30, { signType: "no_entry", rotation: Math.PI / 2 }));
    // Parking cerca de las casas modernas
    map.place(new StreetSign(35, 40, { signType: "parking" }));

    // ============================================================
    // ⚫ TAPAS DE ALCANTARILLA repartidas por las calles
    // ============================================================
    map.place(new Manhole(14, 14, { worn: 0.5 }));
    map.place(new Manhole(28, 20, { worn: 0.3 }));
    map.place(new Manhole(21, 28, { style: "square", worn: 0.7 }));
    map.place(new Manhole(35, 43, { worn: 0.4 }));
    map.place(new Manhole(42, 30, { worn: 0.6 }));
    map.place(new Manhole(14, 43, { style: "square", worn: 0.35 }));

    //#endregion


    //#region CONFIGURACION DE PERSONAJES
    //Alexandra.isNPC = true;

    Alexandra.MapData = [
        {
            name: "Estructuras",
            posX: 32,
            posY: 62,
            //direction: "down",
            //interactionLabel: "Hablar con Lamia",
            ActionQuestion: () => true,
            /*action: (npc, engine) => {
                console.log(`${npc.Name} saluda.`);
                npc.SayIW?.("Hola, viajero.");
            },*/
            // behavior: scene1, 
            interactionLabel: "Hablar con el guardia",
            action: (npc) => {
                vnEngine.startScene("Prologue");
            }

        }
    ];

    Alisa.MapData = [
        {
            name: "Estructuras", posX: 29, posY: 62,
            action: (npc) => {
                Lila.getPartsData();
                Lila.HidePart('o_bra_a', 'o_shorts_a', 'o_tang',
                    'o_shield_rune1', 'o_sword1', 'o_top_h2main_2_b_a',
                    'o_top_h2main_2_t_a', 'cf_bot_dancer_a_op01',
                    'cf_bot_dancer_a_op02', 'cf_bot_dancer_base')
            }
        }
    ];


    //Heero.isFollower = true;

    Alexandra.isFollower = true;
    map.NPCs = [Alisa, Witch, Alexandra, dana]


    //#endregion

}

//EJEMPLOS DE COMPORTAMIENTOS

/**
 * 
*/
const scene1 = {
    type: "schedule",
    schedule: [
        // 🕗 8:00–12:00 → patrulla CON pausas en cada punto
        //    y paradas aleatorias en pleno trayecto
        {
            from: 8, to: 12,
            run: {
                type: "patrol",
                speed: 2,
                path: [
                    { x: 12, y: 22 }, { x: 20, y: 22 },
                    { x: 20, y: 30 }, { x: 12, y: 30 }
                ],
                pauseAtWaypoints: [1, 3],        // se detiene 1–3 s al llegar
                randomPause: {                   // y a veces en medio del camino
                    chancePerSec: 0.06,
                    min: 0.8, max: 2.2
                }
            }
        },

        // 🕛 12:00–14:00 → va al banco y descansa
        {
            from: 12, to: 14,
            run: {
                type: "sequence",
                loop: false,
                steps: [
                    { type: "goto", x: 18, y: 33, speed: 2 },
                    { type: "face", direction: "down" },
                    { type: "say", text: "Hora del descanso...", duration: 2.5 },
                    { type: "wait", seconds: Infinity }   // se queda quieto
                ]
            }
        },

        // 🕑 14:00–20:00 → deambula por la plaza
        {
            from: 14, to: 20,
            run: { type: "wander", range: 5, speed: 1.2, pauseMin: 1, pauseMax: 4 }
        }
    ],

    // 🌙 Fuera de horario (20:00–8:00) → quieto en su puesto
    fallback: { type: "wait", seconds: Infinity, direction: "down" }
}

/*
* Rutina en bucle: 2 rondas → anuncia → espera → repite
* */

const scene2 = {
    type: "sequence",
    loop: true,
    steps: [
        {
            type: "patrol",
            rounds: 4,                      // ← termina tras 2 vueltas
            speed: 1.8,
            path: [{ x: 30, y: 40 }, { x: 36, y: 40 }, { x: 36, y: 46 }, { x: 30, y: 46 }],
            pauseAtWaypoints: [0.5, 1.5]
        },
        { type: "say", text: "¡Paso, paso!", duration: 2 },
        { type: "wait", seconds: 4 },
        { type: "goto", x: 30, y: 40, speed: 2.4 }
    ]
}
/* Reactivo: si el jugador se acerca, deja lo que haga
*/
const scene3 = {
    type: "selector",
    conditions: [
        {
            when: (ctx) => ctx.distToPlayer < 2.5,
            run: {
                type: "sequence",
                loop: false,
                steps: [
                    { type: "face", direction: "down" },
                    { type: "say", text: "¿Necesitas algo?", duration: 2 },
                    { type: "wait", seconds: 1 }
                ]
            }
        }
    ],
    // Si no hay jugador cerca, sigue su horario normal:
    fallback: {
        type: "schedule",
        schedule: [],
        fallback: { type: "wait", seconds: Infinity }
    }
}



// 
// ============================================================
// 2. VEGETACIÓN
// ============================================================
function buildVegetation(map) {
    // Árboles
    map.place(new Tree(8, 8));
    map.place(new Tree(18, 8, { height: 8, canopyRadius: 3, leafCount: 1500, leafSize: 0.38 }));
    map.place(new Tree(30, 8, { leafColor: 0xb06020, groundLeafCount: 250, leafVariation: 0.7 }));
    map.place(new Tree(42, 8, { trunkCollisionRadius: 0.45 }));
    map.place(new Tree(50, 8, { trunkRadius: 0.15, trunkCollisionRadius: 0.30 }));
    map.place(new Tree(55, 8, { trunkCollisionRadius: 0.70 }));

    // Arbustos
    map.place(new Bush(8, 22, { flowerColor: 0xd94060, seed: 501 }));
    map.place(new Bush(11, 22, { shape: "cone", height: 1.8, radius: 0.5, leafColor: 0x2e5a24, seed: 502 }));
    map.place(new Bush(14, 22, { shape: "box", height: 0.9, radius: 0.6, seed: 503 }));

    // Decorativo: se puede atravesar
    map.place(new Bush(18, 22, { blocks: false, height: 0.6, flowerColor: 0xe6a840, seed: 504 }));

    // Seto que bloquea el paso
    for (let i = 0; i < 6; i++) {
        map.place(new Bush(24 + i, 22, {
            shape: "box", height: 1.2, radius: 0.55, leafColor: 0x35682a, seed: 600 + i
        }));
    }

    // Pequeño bosque para probar rendimiento y transparencia de copas
    for (let i = 0; i < 12; i++) {
        map.place(new Tree(10 + (i % 4) * 8, 32 + Math.floor(i / 4) * 5, { seed: 700 + i }));
    }
}

// ============================================================
// 3. CASTILLO
// ============================================================
function buildCastle(map) {
    // Muralla en L
    map.place(new CastleWall(10, 20, { length: 8, height: 4.5 }));
    map.place(new CastleCorner(17, 20, { size: 2, height: 4.5 }));
    map.place(new CastleWall(18, 20, { length: 6, height: 4.5, rotation: Math.PI / 2 }));

    map.place(new CastleRoundTower(10, 20, { radius: 2, height: 9 }));
    map.place(new CastleBanner(11, 14, { bannerColor: 0x2050c0 }));

    // Muralla de piedra oscura
    map.place(new CastleWall(30, 20, {
        length: 10, height: 6,
        colors: { stone: 0x4a4440, stoneDark: 0x2a2825 }
    }));

    map.place(new CastleKeep(30, 24, { size: 5, height: 15, floors: 4 }));

    map.place(new CastlePortcullis(15, 19, {
        onInteract: (obj, state) => console.log("Rastrillo:", state)
    }));
}

// ============================================================
// 4. PUEBLO
// ============================================================
function buildVillage(map) {
    map.place(new WoodenCrate(6, 6, { size: 0.8, open: true }));
    map.place(new WoodenBarrel(8, 6, { content: "wine" }));
    map.place(new MarketStall(12, 4, { fabricColor: "red" }));
    map.place(new StoneWell(20, 10));

    // Escena de mercado completa
    buildMarketScene(map, 36, 6);

    // Casa con decoración exterior (offset relativo a la casa)
    const ox = 8, oy = 14;
    map.place(new House(1 + ox, 10 + oy));
    map.place(new Awning(10 + ox, 14 + oy, { width: 3, fabricColor: "red" }));
    map.place(new WoodenBarrel(8 + ox, 12 + oy));
    map.place(new WoodenBarrel(8.8 + ox, 12.2 + oy));
    map.place(new WoodenBench(11 + ox, 15 + oy, { length: 1.8 }));
    map.place(new HangingSign(12 + ox, 14 + oy, { signText: "INN" }));
    map.place(new StoneWell(14 + ox, 13 + oy));
}

// ============================================================
// 5. MODERNO (EXTERIORES)
// ============================================================
function buildModernExteriors(map, baseX = 12, baseY = 6) {
    const place = (p) => map.place(p);
    const X = (dx) => baseX + dx, Y = (dy) => baseY + dy;

    // Movilidad y mobiliario urbano
    place(new StreetLampModern(X(0), Y(0), { seed: 9001 }));
    place(new ModernCar(X(2), Y(0), { carColor: 0x2a3a5a, seed: 9002 }));
    place(new EVCharger(X(7), Y(0), { seed: 9003 }));
    place(new Bicycle(X(9), Y(0), {
        frameColor: 0xc8502a, seed: 9004,
        interactionLabel: "Montar bicicleta",
        action: log("Bici")
    }));
    place(new TrashBinSet(X(11), Y(0), { count: 3, seed: 9005 }));
    place(new MailboxModern(X(14), Y(0), { seed: 9006 }));
    place(new HouseNumberSign(X(16), Y(0), { number: 150, seed: 9007 }));
    place(new SecurityCamera(X(18), Y(0), { seed: 9008 }));
    place(new ModernCar(X(18), Y(6), { carColor: 0x8a1a1a, rotation: Math.PI / 2, seed: 9009 }));

    // Camino peatonal
    for (let i = 0; i < 6; i++) place(new PathBollard(X(1 + i * 2), Y(4), { seed: 9010 + i }));
    place(new PlanterModern(X(14), Y(4), { seed: 9020 }));
    place(new PlanterModern(X(16), Y(4), { plantHeight: 1.2, seed: 9021 }));

    // Piscina y zona de estar
    place(new PoolModern(X(2), Y(8), { width: 6, depth: 3, seed: 9030 }));
    place(new SunLounger(X(9), Y(9), { rotation: Math.PI / 2, seed: 9031 }));
    place(new SunLounger(X(3), Y(12), { seed: 9032 }));
    place(new SunLounger(X(5), Y(12), { seed: 9033 }));
    place(new ParasolModern(X(7), Y(13), { canopyColor: 0xe8e4dc, seed: 9034 }));
    place(new PergolaModern(X(11), Y(12), { width: 4, depth: 3, seed: 9035 }));
    place(new BBQGrill(X(12), Y(13), { seed: 9036 }));
    place(new FirePitModern(X(16), Y(13), { seed: 9037 }));

    // Servicios de casa
    place(new ACUnit(X(2), Y(18), { seed: 9040 }));
    place(new SolarPanel(X(4), Y(18), { seed: 9041 }));
    place(new SolarPanel(X(7), Y(18), { rotation: Math.PI / 2, seed: 9042 }));
    place(new PlanterModern(X(10), Y(18), { size: 1.2, seed: 9043 }));

    // Cerramiento
    for (let i = 0; i < 4; i++) {
        place(new FenceModernPanel(X(i * 3), Y(21), { length: 3, seed: 9050 + i }));
    }
    for (let i = 0; i < 2; i++) {
        place(new FenceModernPanel(X(13), Y(21 + i * 3), { length: 3, rotation: Math.PI / 2, seed: 9060 + i }));
    }
}
//PARQUESS

function buildPark(map) {
    // 🟫 Senderos principales (cruz)
    map.place(new ParkPath(25, 0, { width: 3, depth: 40 }));
    map.place(new ParkPath(10, 20, { width: 30, depth: 3, rotation: 0 }));

    // ⛲ Fuente central (punto focal del parque)
    map.place(new ParkFountain(23, 18, { radius: 2.2 }));

    // 🏛️ Glorieta en una esquina
    map.place(new Gazebo(5, 5, { radius: 2.5, roofColor: 0x8a2a2a }));

    // 🗿 Estatua en la otra esquina
    map.place(new Statue(50, 5, { style: "figure" }));

    // 🍽️ Zona de picnic
    map.place(new PicnicTable(10, 30));
    map.place(new PicnicTable(15, 30));
    map.place(new PicnicTable(10, 35, { rotation: Math.PI / 2 }));

    // 🪑 Bancos a lo largo del sendero
    for (let y = 5; y < 40; y += 8) {
        map.place(new ParkBench(20, y, { rotation: Math.PI / 2 }));
        map.place(new ParkBench(30, y, { rotation: -Math.PI / 2 }));
    }

    // 🌷 Macizos de flores rodeando la fuente
    map.place(new FlowerBed(20, 16, { width: 2, depth: 1.5 }));
    map.place(new FlowerBed(28, 16, { width: 2, depth: 1.5 }));
    map.place(new FlowerBed(20, 22, { width: 2, depth: 1.5 }));
    map.place(new FlowerBed(28, 22, { width: 2, depth: 1.5 }));

    // 🎢 Zona infantil
    map.place(new PlaygroundSlide(40, 30, { slideColor: 0xe84040 }));
    map.place(new ParkSwing(45, 35, { seatCount: 2 }));

    // 💡 Farolas en el sendero
    for (let y = 0; y < 40; y += 10) {
        map.place(new ParkLamp(21, y));
        map.place(new ParkLamp(31, y));
    }

    // 🗑️ Papeleras dispersas
    map.place(new ParkTrashCan(22, 8));
    map.place(new ParkTrashCan(28, 15));
    map.place(new ParkTrashCan(18, 32));
}

// ============================================================
// 6. INTERIORES
// ============================================================
function buildInteriors(map) {
    // ---------- Piso amueblado (24 x 20) ----------
    const baseX = 18, baseY = 8;
    const place = (p) => map.place(p);
    const X = (dx) => baseX + dx, Y = (dy) => baseY + dy;

    place(new ApartmentShell(baseX, baseY, {
        width: 24, depth: 20, cols: 4, rows: 3,
        humanHeight: 1.8, wallHeight: 3.0, wallThickness: 0.22,
        doorWidth: 1.8, doorHeight: 2.4, seed: 7000
    }));

    // Dormitorio
    place(new BedModern(X(1.2), Y(7.8), { seed: 7001, interactionLabel: "Dormir (8 horas)", action: log("Cama") }));
    place(new WardrobeModern(X(4.6), Y(9.0), { rotation: Math.PI, seed: 7002, interactionLabel: "Abrir armario", action: log("Armario") }));
    place(new FloorLampModern(X(1.0), Y(6.0), { seed: 7003, interactionLabel: "Luz de lectura", action: log("Lámpara pie") }));
    place(new RugModern(X(3.4), Y(6.0), { width: 2.4, depth: 1.7, rugColor: 0xa88868, seed: 7004 }));
    place(new HousePlantIndoor(X(5.6), Y(5.4), { seed: 7005 }));

    // Salón
    place(new TVModern(X(9.3), Y(9.2), { seed: 7010, interactionLabel: "Encender/apagar TV", action: log("TV") }));
    place(new SofaModern(X(9.4), Y(6.0), { rotation: Math.PI, seed: 7011, interactionLabel: "Sentarse", action: log("Sofá") }));
    place(new RugModern(X(9.4), Y(7.2), {
        width: 2.4, depth: 1.7, rugColor: 0xb8a888, seed: 7012,
        automaticTrigger: true, showIndicator: false,
        interactionRadius: 1.6, interactionCooldown: 6,
        action: log("Zona salón")
    }));
    place(new BookshelfModern(X(13.2), Y(7.0), { rotation: Math.PI / 2, seed: 7013, interactionLabel: "Buscar libro", action: log("Estantería") }));
    place(new PendantLamp(X(10.2), Y(7.9), { seed: 7014, interactionLabel: "Luz de salón", action: log("Colgante salón") }));
    place(new HousePlantIndoor(X(7.5), Y(8.6), { seed: 7015 }));

    // Cocina-comedor
    place(new KitchenCounter(X(0.5), Y(4.1), { length: 2.4, seed: 7020, interactionLabel: "Cocinar", action: log("Encimera") }));
    place(new FridgeModern(X(3.2), Y(4.0), { seed: 7021, interactionLabel: "Abrir nevera", action: log("Nevera") }));
    place(new WashingMachine(X(4.2), Y(4.0), { seed: 7022, interactionLabel: "Poner lavadora", action: log("Lavadora") }));
    place(new DiningTableModern(X(1.6), Y(1.2), { seed: 7023 }));
    place(new ChairModern(X(2.0), Y(0.5), { rotation: Math.PI, seed: 7024, interactionLabel: "Sentarse", action: log("Silla") }));
    place(new ChairModern(X(2.6), Y(2.3), { seed: 7025 }));
    place(new PendantLamp(X(2.4), Y(1.6), { seed: 7026, interactionLabel: "Luz de comedor", action: log("Colgante comedor") }));

    // Baño + oficina
    place(new ShowerCabin(X(12.6), Y(3.8), { seed: 7030 }));
    place(new ToiletModern(X(11.2), Y(4.0), { seed: 7031, interactionLabel: "Usar baño", action: log("Inodoro") }));
    place(new DeskComputer(X(7.6), Y(0.5), { seed: 7032, interactionLabel: "Encender ordenador", action: log("PC") }));
    place(new ChairModern(X(8.1), Y(1.5), { seed: 7033 }));
    place(new HousePlantIndoor(X(12.6), Y(0.6), { plantHeight: 1.1, seed: 7034 }));

    // ---------- Zona de demo de interacciones (fuera del piso) ----------
    const dx = 8, dy = 34;

    // Manuales (tecla de interacción)
    place(new TVModern(dx + 5, dy + 5, {
        rotation: Math.PI,
        interactionLabel: "Encender/apagar TV",
        action: (o, e) => console.log(`TV ${e.state.on ? "encendida" : "apagada"} (${e.type})`)
    }));
    place(new FridgeModern(dx + 2, dy + 2, { interactionLabel: "Abrir nevera", action: log("Nevera demo") }));
    place(new BedModern(dx + 10, dy + 2, { interactionLabel: "Dormir (8h)", action: log("Cama demo") }));

    // Automáticas (por proximidad, un solo disparo por entrada)
    place(new RugModern(dx + 6, dy + 7, {
        automaticTrigger: true, showIndicator: false,
        interactionRadius: 1.8, interactionCooldown: 5,
        action: log("Alfombra zona")
    }));
    place(new FloorLampModern(dx + 8, dy + 4, {
        automaticTrigger: true, interactionRadius: 2.5,
        action: log("Lámpara auto")
    }));

    // Mixta: manual
    place(new WashingMachine(dx, dy + 3, { interactionLabel: "Lavar ropa", action: log("Lavadora demo") }));
}

// ============================================================
// REGISTRO DE MAPAS + PORTALES
// ============================================================
export const EXAMPLE_MAPS = [
    { id: "Estructuras", label: "Estructuras", color: 0xc9a36b, bg: "#4c9a3a", build: buildStructures },
    { id: "Vegetacion", label: "Vegetación", color: 0x4f9a3a, bg: "#4c9a3a", build: buildVegetation },
    { id: "Castillo", label: "Castillo", color: 0x8a8a96, bg: "#5b8a4a", build: buildCastle },
    { id: "Pueblo", label: "Pueblo", color: 0xb5542a, bg: "#4c9a3a", build: buildVillage },
    { id: "Moderno", label: "Moderno", color: 0x2a7ab5, bg: "#6a8f5a", build: (m) => buildModernExteriors(m) },
    { id: "Interiores", label: "Interiores", color: 0xb52a7a, bg: "#6a8f5a", build: buildInteriors },
    { id: "Park", label: "Park", color: 0xb52a7a, bg: "#6a8f5a", build: buildPark }
];

export const EXAMPLE_MAP_NAME = EXAMPLE_MAPS[0].id;

/** Fila de portales hacia el resto de mapas, en el borde sur. */
/** Fila de portales hacia el resto de mapas, en el borde sur. */
function addPortals(map, currentId) {
    const targets = EXAMPLE_MAPS.filter(m => m.id !== currentId);
    const spacing = 5;
    const startX = SIZE / 2 - ((targets.length - 1) * spacing) / 2 - 1.2;

    targets.forEach((t, i) => {
        const x = startX + i * spacing;

        // Alfombra portal
        map.place(new RugModern(x, 66, {
            width: 2.4, depth: 1.7,
            rugColor: t.color,
            interactionLabel: `Ir a: ${t.label}`,
            automaticTrigger: AUTO_PORTALS,
            showIndicator: !AUTO_PORTALS,
            interactionRadius: 1.8,
            interactionCooldown: 2,
            action: (obj) => obj.engine?.GoToMap(t.id, EXAMPLE_SPAWN)
        }));

        // Rótulo indicador del destino (justo detrás de la alfombra)
        // map.place(new HangingSign(x, 54.6, {
        //     signText: t.label,
        //     rotation: 0
        // }));
        map.place(new HouseNumberSign(x, 64.6, { number: t.label, seed: 9007 }));
    });
}

/**
 * Crea un mapa concreto.
 * @param {string} id
 * @param {{ NPCsByMap?: Record<string, any[]> }} [opts]
 * @returns {GameMap}
 */
export function createExampleMap(id = EXAMPLE_MAP_NAME, opts = {}) {
    const def = EXAMPLE_MAPS.find(m => m.id === id);
    if (!def) throw new Error(`Mapa de ejemplo desconocido: ${id}`);

    const map = new GameMap(def.id, SIZE, SIZE, {
        spawnX: EXAMPLE_SPAWN.x,
        spawnY: EXAMPLE_SPAWN.y,
        bgColor: def.bg,
        NPCs: opts.NPCsByMap?.[def.id] ?? []
    });

    def.build(map);
    addPortals(map, def.id);
    return map;
}

/** Crea todos los mapas (los objetos 3D solo se construyen al entrar en cada uno). */
export function createExampleMaps(opts = {}) {
    return EXAMPLE_MAPS.map(m => createExampleMap(m.id, opts));
}

/**
 * Registra todos los mapas en el motor.
 * @param {{ addMap: (map: any) => void }} engine
 */
export function registerExampleMaps(engine, opts = {}) {
    for (const map of createExampleMaps(opts)) engine.addMap(map);
}
