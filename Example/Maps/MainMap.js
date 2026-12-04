//@ts-check

import { CharacterModel } from "../../Core/Common/CharacterModel.js";
import { CharacterRegistry } from "../../Core/Common/CharacterRegistry.js";
import { SkillModel, SkillsType } from "../../Core/Common/SkillModel.js";
import { GameMenu } from "../../Core/Common/UIComponents/GameMenu.js";
import { GameStartScreen } from "../../Core/Common/UIComponents/GameStartScreen.js";
import { BlockObject, GameMap } from "../../Core/OppenWorld/OpenWordModules/Models.js";
import { OpenWorldEngineView } from "../../Core/OppenWorld/OpenWorldEngineView.js";
import { saveSystem, vnEngine } from "../../Core/VisualNovel/VisualNovelEngine.js";
import { Dialogue, Flow, Scene } from "../../Core/VisualNovel/VisualNovelModules.js";
import { DanaCharacter } from "../Characters/DanaCharacter.js";

const getAsset = (/** @type {string} */ asset) => "./Media/assets/" + asset;

// REGISTRAR SINGLETONS (prioridad sobre clases)

// Dana ya existen en memoria, se hidratarán en lugar de recrearse
CharacterRegistry.registerSingleton(DanaCharacter);

class WarriorModel extends CharacterModel {
    /**
    * @param {Partial<CharacterModel>} props
    */
    constructor(props) {
        props.SpritesFrames = { attack: 25 }
        props.Stats = {
            hp: 30,
            maxHp: 30,
            strength: 10,
            speed: 3000,
        }
        super(props)
        this.Skills = [
            new SkillModel({ numberTargets: 100 })
        ]
    }
}

export const Warrior = new WarriorModel({});

//en este caso solo debera haber una instancia de warrior al momento de restaurar la memoria
CharacterRegistry.registerSingleton(Warrior);

const npc1 = new CharacterModel({
    Name: "Mage",
    SpritesFrames: {
        //idle: 33,
        battle: 25,
        attack: 89,
        death: 25
    }, Skills: [
        new SkillModel({ numberTargets: 100 , skillType: SkillsType.LONG_RANGE})
    ],
    MapData: [
        {
            name: "Ciudad1", posX: 24, posY: 14, action: () => {
                vnEngine.startScene("npc1Chat");
            }
        }
    ]
});

DanaCharacter.MapData.push({
    name: "Ciudad1", posX: 27, posY: 14, action: () => {
        vnEngine.startScene("danaJoinHistory");
    }
})

//#region SCENEAS DE HISTORIA EN MODO NOVELA VISUAL

vnEngine.defineScene("danaJoinHistory", [
    Scene.Show("assets/Maps/City1/scene1.png"),
    DanaCharacter.Show(),
    Flow.Choice([
        Flow.Action("Saludar", [
            Warrior.Say("Hola"),
            DanaCharacter.Say("Hola"),
            () => vnEngine.Disconnect()
        ]),
        Flow.Action("Solicitar que se una al equipo", [
            Warrior.Say("Hola, escuche que necesitas un equipo"),
            DanaCharacter.Say("Si yo estoy buscando equipo"),
            Warrior.Say("Excelente, unete ami"),
            DanaCharacter.Say("Claro"),
            DanaCharacter.SetVar("Join", true),
            () => {
                oppenWorldEngine.RegisterCharacter(DanaCharacter);
                DanaCharacter.partyPosition = 1;
                vnEngine.Disconnect()
            }
        ], { render: Flow.Var("DanaJoin", "==", false) }),
        Flow.Action("Solicitar que te siga", [
            Warrior.Say("Sigueme"),
            DanaCharacter.Say("Claro"),
            () => {
                DanaCharacter.follow(Warrior);
                //ciudad1.removeNpc(DanaCharacter);
                vnEngine.Disconnect()
            }
        ], { render: Flow.Var("DanaJoin", "!=", true) }),

    ])
]);

vnEngine.defineScene("npc1Chat", [
    Scene.Show("assets/Maps/City1/scene1.png"),
    Warrior.Say("..."),
    npc1.Show(),
    Flow.Choice([
        Flow.Action("Sigueme", [
            async () => {

                npc1.follow(Warrior);
                vnEngine.Disconnect();
            }
        ]), Flow.Action("Saludar", [
            DanaCharacter.Say("Hola"),
            Dialogue.Say("Mage", "Hola"),
            () => vnEngine.Disconnect()
        ]),
        Flow.Action("Entrenar", [
            DanaCharacter.Say("Hola entrenemos"),
            () => battle(),
            () => vnEngine.Disconnect()
        ])
    ])
]);

vnEngine.defineScene("start_game", [
    Scene.Show("assets/Maps/City1/scene1.png"),
    DanaCharacter.Say("..."),
    npc1.ShowR(),
    npc1.Say("....."),
    Warrior.ShowL(),
    Warrior.Say("Inicie la aventura"),
    () => {
        vnEngine.Disconnect();
        oppenWorldEngine.GoToMap("Ciudad1");
        new GameMenu().Connect();
    }
]);
//#endregion

const oppenWorldEngine = new OpenWorldEngineView({
    character: Warrior
});

// --- Crear el mapa Ciudad1 ---
const ciudad1 = new GameMap('Ciudad1', 64, 36, {
    //const ciudad1 = new GameMap('Ciudad1', 46, 27, {
    //const ciudad1 = new GameMap('Ciudad1', 46, 27, {
    spawnX: 23,   // Punto de inicio del jugador
    spawnY: 256,
    battleBackgrond: getAsset("Maps/City1/battleBg.png"),
    bgColor: '#666', // Calle gris
    NPCs: [npc1, DanaCharacter], // <-- Aquí se pasan los NPCs desde la creación
    backgroundImage: getAsset("Maps/City1/map1.png")
});




//#endregion

// --- Añadir el mapa al motor ---
// se pueden agregar multiples mapas y navegar entre ellos usando **oppenWorldEngine.GoToMap("nombre_mapa")**
oppenWorldEngine.AddMap(ciudad1);
// --- Ir al mapa ---
//oppenWorld.GoToMap("Ciudad1");

//#region SIMULADOR DE BATALLA
const battle = () => {
    // Crear enemigos de prueba
    const enemies = [
        new CharacterModel({
            Name: "goblin",
            Stats: {
                hp: 15,
                maxHp: 15,
                strength: 3,
                speed: 3,
            },
            isEnemy: true,
            SpritesFrames: { attack: 25 },
            Skills: [oppenWorldEngine.GameEngine.battleSystem.createBasicAttack()]
        }),
        new CharacterModel({
            Name: "goblin",
            Stats: {
                hp: 20,
                maxHp: 20,
                strength: 4,
                speed: 2,
            },
            SpritesFrames: { attack: 25 },
            isEnemy: true,
            Skills: [oppenWorldEngine.GameEngine.battleSystem.createBasicAttack()]
        }),
        new CharacterModel({
            Name: "goblin",
            Stats: {
                hp: 20,
                maxHp: 20,
                strength: 4,
                speed: 2,
            },
            SpritesFrames: { attack: 25 },
            isEnemy: true,
            Skills: [oppenWorldEngine.GameEngine.battleSystem.createBasicAttack()]
        })
    ];

    // Crear grupo de prueba
    /*ejemplo: const party = [
        DanaCharacter,
        npc1,
        Warrior
    ]; */
    npc1.partyPosition = 0;
    Warrior.partyPosition = 3;
    const partyDePrueba = oppenWorldEngine.GetParty(npc1);
    console.log(partyDePrueba);

    // Iniciar batalla
    /** es posible iniciar la batalla sin especificar el equipo de combate 
     * de esta forma "oppenWorldEngine.StartBattle(enemies);" esto tomara por defecto el
     * los personajes que tengan asignado posicion en el equipo y que esten registrados
     * "oppenWorldEngine.RegisterCharacter(DanaCharacter);" con la propiedad "partyPosition = n" */
    oppenWorldEngine.StartBattle(enemies, partyDePrueba);

}

//#endregion
const screenOptions = [
    {
        name: "New Game", startGame: true, action: () => {
            oppenWorldEngine.GoToMap("Ciudad1", 15, 15)
            new GameMenu().Connect()
        }
    }, {
        name: "Continuar", startGame: false, action: (/** @type {GameStartScreen} */ screenView) => {
            saveSystem.showSaveLoadScreen(true, () => { new GameMenu(screenView).Connect() });
        }
    }, {
        name: "Test 2", startGame: true, action: () => {
            vnEngine.startScene("start_game");
        }
    }
]
/* 
GameStartScreen es un webcomponent creado para ser la pantalla principal, sin embargo puede ser cualquier interfaz
que tenga opciones para activar las funciones del motor, ejemplo: **oppenWorldEngine.GoToMap("Ciudad1")** o **vnEngine.startScene("start_game")**
asi mismo **GameMenu** tambien es un webcomponent que sirve como menu flotante, pero puede ser remplazado por otros menus o simplemente agregar 
todos los componentes que se requieran  
 */
const screenView = new GameStartScreen({
    screenOptions: screenOptions
})
oppenWorldEngine.screenView = screenView;
document.body.append(screenView)


/**podrias disparar el evento que quieras al cargar el sitio o simplemente ejecutar el motor de forma directa*/
window.onload = () => {
    //document.body.append(screenView)
    //oppenWorldEngine.Start();// lo envia al primer mapa registrado
}
