//@ts-check
import { CharacterModel } from "../Common/CharacterModel.js";
import { GameMap } from "./OpenWordModules/Models.js";
import { ComponentsManager, html, WRender } from "../WDevCore/WModules/WComponentsTools.js";
import { css } from "../WDevCore/WModules/WStyledRender.js";
import { GameStartScreen } from "../Common/UIComponents/GameStartScreen.js";
import { LoadScreen } from "../Common/UIComponents/LoadScreen.js";
import { CharactersUtil } from "../Common/CharactersUtil.js";
//new
import { GameEngine3D } from "./OpenWorld3DModules/GameEngine3D.js";
import { AssetPreloader } from "./OpenWorld3DModules/Characters/AssetPreloader.js";
import { WorldTimeSystem } from "./OpenWorld3DModules/Modules/WorldTimeSystem.js";
import { CharacterManagerView } from "../Common/UIComponents/CharacterManagerView.js";
import { GameMenu } from "../Common/UIComponents/GameMenu.js";
import { SaveSystem } from "../Common/SaveSystem.js";
import { VisualNovelEngine } from "../VisualNovel/VisualNovelEngine.js";

class OpenWorldEngineView extends HTMLElement {
    /**
     * @typedef {Object} ComponentsConfig 
        * @property {CharacterModel} character
        * @property {CharacterModel[]} [Characters]
        * @property {boolean} [isFullPerspective]
        * @property {GameMenu} [GameMenu]
        * @property {HTMLElement} screenView
    **/
    /**
    * @param {ComponentsConfig} Config 
    */
    constructor(Config) {
        super();
        this.Config = Config;
        if (Config?.character) {
            Config?.character.RegisterWordMapCharacter(this.Config?.isFullPerspective)
        }
        this.attachShadow({ mode: 'open' });
        this.shadowRoot?.append(this.CustomStyle);
        WRender.SetStyle(this, {
            position: "absolute",
            top: "0",
            left: "0",
            right: "0",
            bottom: "0",
            opacity: "0",
            pointerEvents: "none",
            height: "100vh"
        });
        /**@type {HTMLCanvasElement} */
        // @ts-ignore
        this.Canvas = html`<canvas id="view"></canvas>`;
        /**@type {HTMLCanvasElement} */
        // @ts-ignore
        this.CanvasMinimap = html`<canvas id="minimap"></canvas>`;
        /**@type {HTMLCanvasElement} */
        // @ts-ignore
        this.BattleCanvas = html`<canvas id="battle-canvas"></canvas>`;
        // Crear mensajes antes de Draw().

        this.CharacterManager = new CharacterManagerView([], { oppenWord: this, vnEngine: this.vnEngine });

        this.character = Config?.character;
        if (this.character) {
            this.character.CharacterActive = true;
        }
        this.RegisterCharacters(this.character)

        /** @type {CharacterModel[]} */
        this.Characters = [];

        // @ts-ignore
        this.RegisterCharacters(Config?.Characters ?? this.Characters);

        if (this.character && !this.Characters.includes(this.character)) {
            this.Characters.push(this.character)
        } else if (!this.character && this.Characters.length > 0) {
            this.character = this.Characters[0];
        }
        if (this.character) {
            CharactersUtil.assignLeader(this.character, this.Characters)
        }

        // Dentro del constructor, DESPUÉS de this.GameEngine = new GameEngine(this):
        // Crear canvas del minimapa (puede estar en el DOM o shadow DOM)
        this.WorldTimeSystem = new WorldTimeSystem({
            initialHour: 8,
            day: 1,
            gameHoursPerRealSecond: 1 / 60,
            enabled: true
        });

        this.World3DEngine = new GameEngine3D(this, {
            canvas: this.Canvas,
            battleCanvas: this.BattleCanvas,
            //maneja la altura del personaje
            playerWidth: 1,
            playerHeight: 1.8,
            // Ajustar al formato real de CharacterModel.Sprites:
            getCharacterTexture: (character) =>
                character.Sprites?.[character.state ?? "idle"]?.[character.direction ?? "down"]?.[character.animFrame ?? 0]
                ?? character.Sprites?.idle?.down?.[0]
                ?? null
        });


        // Inicializar minimapa
        this.World3DEngine.initMinimap(this.CanvasMinimap, {
            width: 200,
            height: 200,
            backgroundColor: 'rgba(0, 0, 0, 0.7)'
        });

        
        // Crear canvas overlay para mensajes flotantes
        this.CanvasFloatingMessages = html`<canvas id="floating-messages"></canvas>`;

        // Estilos para posicionarlo sobre el canvas 3D
        WRender.SetStyle(this.CanvasFloatingMessages, {
            position: "absolute",
            top: "0",
            left: "0",
            width: "100%",
            height: "100%",
            pointerEvents: "none" // No intercepta clicks
        });

        // Agregar al DOM (dentro de #game)
        const gameDiv = this.shadowRoot?.querySelector('#game');
        if (gameDiv) {
            gameDiv.appendChild(this.CanvasFloatingMessages);
        }

        // Inicializar gestor de mensajes flotantes
        // @ts-ignore
        this.World3DEngine.initFloatingMessages(this.CanvasFloatingMessages, {
            defaultFontSize: 14,
            verticalOffset: 2.5 // Altura sobre el personaje
        });


        /**@type { GameStartScreen } */
        // @ts-ignore
        this.screenView = Config?.screenView;
        this.LoadScreen = this.LoadScreen ?? new LoadScreen();
        this.vnEngine = new VisualNovelEngine();
        this.saveSystem =  new SaveSystem(this.vnEngine, this);
        this.vnEngine.saveSystem = this.saveSystem;

        this.vnEngine.SetWorldTimeSystem(this.WorldTimeSystem);

        this.GameMenu = Config?.GameMenu ?? new GameMenu(this.screenView, this.CharacterManager, this);

        this.Draw();
    }
    connectedCallback() {
        //this.StartEngine();
        ComponentsManager.modalFunction(this);
    }
    Draw = async () => {
        const layout = html`<div id="stage-wrap">
            <div id="game">
                ${this.Canvas}
                ${this.BattleCanvas}
                ${this.CanvasFloatingMessages}
                <div id="hud"
                    style="position:absolute;left:8px;top:8px;color:#fff;font-family:monospace;background:rgba(0,0,0,0.35);padding:6px;border-radius:6px;font-size:13px">
                </div>
                <div id="battle-overlay">
                  
                </div>
            </div>
            <div id="ui">                
                <div class="panel">
                    <div class="row">
                        <label>Minimap</label>
                    </div>
                    ${this.CanvasMinimap}
                </div>
                <div class="panel" id="statePanel">                   
                    <div id="stateBox" class="small stat">Cargando...</div>
                </div>
            </div>
        </div>`;
        this.shadowRoot?.append(layout);
    }

    /**
     * Actualiza el panel de estado con información del mundo 3D:
     * ciudad (mapa), hora, día, estación y posición del jugador.
     * Se llama desde un loop de UI independiente (throttleado).
     */
    updateStatePanel() {
        const stateBox = this.shadowRoot?.querySelector('#stateBox');
        if (!stateBox || !this.World3DEngine) return;

        const engine = this.World3DEngine;
        const player = engine.SelectedCharacter;
        const map = engine.currentMap;

        // Leer hora desde WorldTimeSystem (fuente única de verdad)
        const time = engine.TimeSystem?.getTime?.() ?? {
            hour: 0, day: 1, weekDay: '?', season: '?'
        };

        // Formato AM/PM
        const h = Math.floor(time.hour);
        const hour12 = h % 12 || 12;
        const period = h < 12 ? 'AM' : 'PM';
        const min = Math.floor((time.hour - h) * 60).toString().padStart(2, '0');
        const hourStr = `${hour12}:${min} ${period}`;

        // Emoji por período del día
        const periodIcon =
            h >= 5 && h < 12 ? '🌅' :
                h >= 12 && h < 18 ? '☀️' :
                    h >= 18 && h < 21 ? '🌇' : '🌙';

        // Emoji por estación
        const seasonIcon =
            time.season === 'Spring' ? '🌸' :
                time.season === 'Summer' ? '🌞' :
                    time.season === 'Autumn' ? '🍂' :
                        time.season === 'Winter' ? '❄️' : '🌿';

        const lines = [
            `<div class="stat-line"><span class="stat-icon">📍</span><b>${map?.name ?? '---'}</b></div>`,
            `<div class="stat-line"><span class="stat-icon">${periodIcon}</span>${hourStr}</div>`,
            `<div class="stat-line"><span class="stat-icon">📅</span>Día ${time.day} · ${time.weekDay ?? '?'}</div>`,
            `<div class="stat-line"><span class="stat-icon">${seasonIcon}</span>${time.season ?? '?'}</div>`
        ];

        if (player) {
            lines.push(
                `<div class="stat-line muted"><span class="stat-icon">🧍</span>${player.Name ?? 'Jugador'} <span class="muted">(${player.x.toFixed(1)}, ${player.y.toFixed(1)})</span></div>`
            );
        }

        stateBox.innerHTML = lines.join('');
    }

    // VERSION 3D
    async StartEngine() {

        // No arrancar GameEngine.update(): el loop Canvas antiguo queda inactivo.
        // Conservamos active=true para evitar que su listener de window-focus
        // llame resume() y reactive accidentalmente el renderer 2D.
        this.World3DEngine.setSize();
        this.World3DEngine.start();
        // 🔁 Loop de UI independiente, throttleado a ~10 fps (cada 100 ms)
        if (this._uiRafId) cancelAnimationFrame(this._uiRafId);

        let lastUI = 0;
        const uiLoop = (ts) => {
            if (!this.isConnected) return;

            if (ts - lastUI >= 100) {
                try {
                    this.updateStatePanel();
                    this.SetTimeClass();
                } catch (err) {
                    console.warn('UI update error:', err);
                }
                lastUI = ts;
            }

            this._uiRafId = requestAnimationFrame(uiLoop);
        };
        this._uiRafId = requestAnimationFrame(uiLoop);
    }
    /** 
     * @param {CharacterModel[]} aditionalMembers
     * @returns {CharacterModel[]} 
     * */
    GetParty(...aditionalMembers) {
        // const party = this.GameEngine.Characters.filter(
        //     character => character.partyPosition != undefined
        // )
        // if (party.length == 0) {
        //     this.GameEngine.SelectedCharacter.partyPosition = 0;
        //     return this.GetParty(...aditionalMembers);
        // }
        // party.push(...aditionalMembers)
        // // @ts-ignore
        // return party.sort((a, b) => a.partyPosition - b.partyPosition);;
    }
    /**
    * @param {CharacterModel[]} characters 
    */
    async RegisterCharacters(...characters) {
        if (this.World3DEngine || this.vnEngine) {
            for (const char of characters) {
                if (this.Characters.some(chara => chara == char)) {
                    continue;
                }
                this.CharacterManager.Characters.push(char);
                await char.RegisterWordMapCharacter()
                this.Characters.push(char);
                await this.World3DEngine?.RegisterCharacter(char)
            }
        }
        this.CharacterManager.update();
    }

    update() {
        this.Draw();
    }
    close = () => {
        this.World3DEngine.stop();
        if (this._uiRafId) cancelAnimationFrame(this._uiRafId);
        this._uiRafId = null;
        //return
        ComponentsManager.modalFunction(this);
        setTimeout(() => {
            // @ts-ignore
            this.style.opacity = 0;
            this.style.pointerEvents = "none"
            //this.GameEngine.active = false
        }, 500);
    }
    connectToDom = () => {
        ComponentsManager.modalFunction(this);
    }
    disconnectedCallback() {
        if (this._uiRafId) cancelAnimationFrame(this._uiRafId);
        this._uiRafId = null;

        this.World3DEngine?.dispose();

        // Detener el motor
        if (this.GameEngine) {
            //this.GameEngine.active = false;
        }

        // Opcional: limpiar listeners (aunque window listeners persisten)
        // Si quieres ser estricto, guarda referencias a los handlers y remuévelos.
    }
    /**
     * @param {GameMap} map
     */
    AddMap(map) {
        //TODO OLD
        //this.GameEngine.addMap(map);
        this.World3DEngine.addMap(map);
    }
    /**
     * @param {string} mapName
     * @param {number} [xPos]
     * @param {number} [yPos]
     */
    async GoToMap(mapName, xPos, yPos) {
        if (!this.isConnected) {
            document.body.append(this);
        }
        await this.Start(false);
        await this.World3DEngine.GoToMap(
            mapName,
            Number.isFinite(xPos) && Number.isFinite(yPos) ? { x: xPos, y: yPos } : undefined
        );
        this.StartEngine()
        // @ts-ignore
        //this.GameEngine.GoToMap(mapName,
        //   xPos && yPos ? { x: xPos, y: yPos } : undefined);
    }
    async Start(autoConnectMap = true) {

        const progressEl = html`<p id="loading-progress">Preparando...</p>`
        const loadView = html`<div id="loading-screen" style="
            position: fixed; inset: 0;
            display: flex; align-items: center; justify-content: center;
            background: #000; color: #fff; z-index: 9999;
            font-family: system-ui;">
            <div style="text-align: center;">
                <h2>Cargando mundo...</h2>
                ${progressEl}
            </div>
        </div>`
        document.body.append(loadView)
        // 3. Precargar TODOS los modelos 3D en paralelo
        await AssetPreloader.preloadCharacters(this.Characters, (done, total, name) => {
            const pct = Math.round((done / total) * 100);
            progressEl.textContent = `Cargando modelos... ${pct}% (${name})`;
            console.log(`[${done}/${total}] ${name} listo`);
        });

        // 4. Ocultar loading screen
        ComponentsManager.modalFunction(loadView)
        loadView.remove()
        if (autoConnectMap) {
            //await this.GoToMap(Object.keys(this.GameEngine.maps)[0])
        }
    }
    /**
     * @param {CharacterModel[]} enemies
     * @param {CharacterModel[]} [party]    
     */
    StartBattle = async (enemies, party = this.GetParty()) => {
        this.shadowRoot?.append(this.LoadScreen);
        try {
            for (const member of party) {
                await member.ChargeBattleSprites();
            }
            for (const member of enemies) {
                await member.ChargeBattleSprites();
            }
            setTimeout(() => {
                this.LoadScreen.hide();
            }, 1000);
            //this.GameEngine.battleSystem.startBattle(party, enemies);
        } catch (error) {
            console.error('❌ Error cargando sprites de batalla:', error);
            this.LoadScreen.hide();
            // Fallback: iniciar batalla aunque los sprites no estén completos
            //this.GameEngine.battleSystem.startBattle(party, enemies);
        }
    }

    VnStartScene =(/** @type {string | null} */ sceneName)=> {
        // Soft-pause: solo se congelan los controles (teclado, cámara e interacciones).
        // El loop de render y las animaciones del mundo siguen vivos detrás de la escena VN.
        this.World3DEngine.setInputEnabled(false);
        this.vnEngine.startScene(sceneName);
    }

    VnDisconnect = ()=> {
        // Re-habilita los controles del motor 3D (el loop nunca se detuvo).
        this.World3DEngine.setInputEnabled(true);
        this.vnEngine.Disconnect();
    }


    SetTimeClass = () => {
        const hour = this.vnEngine.TimeSystem.getCurrentTime().hour;
        let time = "time-morning"
        if (hour >= 5 && hour < 15) time = "time-morning";
        else if (hour >= 15 && hour < 20) time = "time-afternoon";
        else if (hour >= 20 || hour < 1) time = "time-night";
        else if (hour >= 1 || hour < 5) time = "time-late-night";
        this.Canvas.className = time;
    }

    CustomStyle = css`
        :root {
            --ui-h: 48px
        }
        :host {
            font-family: system-ui;
        }

        html,
        body {
            height: 100%;
            margin: 0;            
        }

        .app {
            display: grid;
            grid-template-rows: var(--ui-h) 1fr;
            height: 100vh
        }

        header {
            height: var(--ui-h);
            display: flex;
            align-items: center;
            padding: 6px 12px;
            gap: 12px;
            background: #111;
            color: #fff
        }

        header label {
            font-size: 13px
        }

        #stage-wrap {
            display: flex;
            gap: 12px;
            overflow: hidden;
            background-color: #fff;
            height: 100%;
            box-sizing: border-box;
            width: 100%;
            margin: 0;
            padding: 0;
        }

        #game {
            flex: 1;
            position: relative;
            background: #222;
            border-radius: 8px;
            box-shadow: 0 6px 18px rgba(0, 0, 0, .6)
        }

        canvas {
            display: block;
            width: 100%;
            height: 100%;
            border-radius: 6px;
            transition: all 1s;
        }

        #ui {
            width: 280px;
            flex: 0 0 280px;
            display: flex;
            flex-direction: column;
            gap: 12px;
            position: absolute;
            right: 120px;
            top: 10px;
        }
        /* En OpenWorldEngineView.js - CustomStyle */


        .panel {
            background: rgba(0, 0, 0, .3);
            padding: 10px;
            border-radius: 8px;
            color: #ddd
        }

        .small {
            font-size: 13px
        }

        .controls {
            display: flex;
            gap: 6px;
            flex-wrap: wrap
        }

        button,
        input,
        select {
            font-size: 13px;
            padding: 6px;
            border-radius: 6px;
            border: 1px solid #333;
            background: #0f0f0f;
            color: #eee
        }

        #minimap {
            width: 100%;
            height: 160px;
            background: rgba(0, 0, 0, .3);
            border-radius: 6px
        }

        .row {
            display: flex;
            gap: 8px
        }

        .muted {
            color: #9aa
        }

        .stat {
            font-size: 12px
        }

                /* Estado base (mañana - sin cambios) */
        .time-morning {
          filter: none;
        }

        /* Tarde - un poco más cálido y suave */
        .time-afternoon {
          filter: 
            brightness(0.95)
            contrast(1.05)
            sepia(0.15)
            hue-rotate(-10deg);
        }

        /* Noche - más oscuro y ligeramente azulado */
        .time-night {
          filter: 
            brightness(0.6)
            contrast(1.1)
            saturate(0.8)
            hue-rotate(10deg);
        }

        /* Muy noche - oscuro profundo con tinte azul */
        .time-late-night {
          filter: 
            brightness(0.4)
            contrast(1.2)
            saturate(0.6)
            hue-rotate(20deg);
        }
        #stateBox {
            display: grid;
            gap: 4px;
            line-height: 1.5;
            grid-template-columns: repeat(2, 1fr);
        }

        .stat-line {
            display: flex;
            align-items: center;
            gap: 6px;
            font-size: 13px;
        }

        .stat-icon {
            width: 18px;
            text-align: center;
            flex-shrink: 0;
        }

        .stat-line b {
            color: #fff;
            font-weight: 600;
        }

        .stat-line.muted {
            opacity: 0.75;
            font-size: 12px;
        }

        #game > #battle-canvas {
            position: absolute;
            inset: 0;
            width: 100%;
            height: 100%;
            display: block;
        }


        #game > #battle-canvas {
            z-index: 2;
            display: none;
        }




                
     `
}
customElements.define('w-oppenworld-component', OpenWorldEngineView);
export { OpenWorldEngineView }


// --------------------------------------------------
// Config & Helpers
// --------------------------------------------------
export const DPR = Math.max(1, window.devicePixelRatio || 1);
export let TILE_SIZE = 32;
/**
 * @param {number} v
 * @param {number} a
 * @param {number} b
 */
export function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
/**
 * @param {number} a
 * @param {number} b
 * @param {number} t
 */
export function lerp(a, b, t) { return a + (b - a) * t; }

//export const oppenWorldEngine = new OpenWorldEngineView();


