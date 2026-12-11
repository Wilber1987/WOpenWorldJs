//@ts-check

import { AssetPreloader } from "../OppenWorld/OpenWorld3DModules/Characters/AssetPreloader.js";
import { Character, Dialogue, Flow } from "../VisualNovel/VisualNovelModules.js";
import { CharacterRegistry } from "./CharacterRegistry.js";
import { SkillModel } from "./SkillModel.js";

const translate = JSON.parse(localStorage.getItem("translate") ?? "[]");

/**
 * @typedef {Object} MapData 
    * @property {()=> false} [rendered] objeto
    * @property {Function} [action] objeto
    * @property {Function} [ActionQuestion] objeto
    * @property {String} [name] objeto
    * @property {Number} posX objeto
    * @property {Number} posY objeto
**/

let TILE_SIZE = 32;
export class CharacterModel {

    static _registeredClasses = new Set();
    /**
     * @param {Partial<CharacterModel>} [props]
     */
    constructor(props) {
        /**
         * @type {MapData[]}
         */
        this.MapData = props?.MapData ?? []
        /**@type {String} */
        this.CharacterIcon = props?.CharacterIcon ?? "./avatar.png";
        //Object.assign(this, props);
        // @ts-ignore
        /**@type {String} */
        this.Name = props?.Name ?? this.constructor.name.replace("Model", "").replace("Character", "");
        this.SpritesDataAssets = this.Name + "/normal";
        // dentro del constructor, después de asignar this.SpritesDataAssets = this.Name;
        this._makeObservable('SpritesDataAssets', this.SpritesDataAssets);

        this.onChange('SpritesDataAssets', async (newVal, oldVal) => {
            console.log(`🔄 SpritesDataAssets cambió: ${oldVal} → ${newVal}, recargando sprites...`);

            // resetea los flags de carga para forzar recarga
            this.isBasicRegistered = false;
            this.isWordMapRegistered = false;
            this.isBattleRegistered = false;

            await this.RegisterWordMapCharacter(this.isFullPerspective);
        });
        //esta propiedad refleja la ruta imagen que debe usar segun cada estado
        /**@type {Object.<string, any>} */
        this.Sprites = {
            Angry: [],
            Fear: [],
            Happy: [],
            Normal: [],
            idle: {
                down: [], up: [], left: [], right: [],
                up_left: [], up_right: [], down_left: [], down_right: [],
            },
            walk: {
                down: [], up: [], left: [], right: [],
                up_left: [], up_right: [], down_left: [], down_right: [],
            },
            battle: { down: [], up: [], left: [], right: [] },
            attack: { down: [], up: [], left: [], right: [] },
            death: { down: [], up: [], left: [], right: [] },
        };

        /**@type {Object.<string, any>} */
        this.SpritesFrames = {
            normal: props?.SpritesFrames?.normal ?? 25,
            idle: props?.SpritesFrames?.idle ?? 25,
            walk: props?.SpritesFrames?.walk ?? 22,
            battle: props?.SpritesFrames?.battle ?? 25,
            attack: props?.SpritesFrames?.attack ?? 25,
            death: props?.SpritesFrames?.death ?? 1,
            mainSprite: props?.SpritesFrames?.mainSprite ?? 100
        }
        //estado del personaje
        /**@type {Number} */
        this.x = props?.x ?? 2;
        /**@type {Number} */
        this.y = props?.y ?? 2;
        /**@type {Number} */
        this.speed = props?.speed ?? 6;
        /**@type {String} */
        this.state = props?.state ?? 'idle'; // idle, walk, attack, etc.
        /**@type {String} */
        this.direction = props?.direction ?? 'down'; // up, down, left, right
        //**@type {Number} */
        //this.scale = props?.scale ?? 1.8; // factor de tamaño (1 = 1 bloque)
        //estadisticas del persaonaje
        /**@type {Object.<string, any>} */
        this.Stats = props?.Stats ?? {
            hp: 30,
            maxHp: 30,
            strength: 5,
            speed: 5 // Para batalla
        }
        /**
         * @type {SkillModel[]}
         */
        this.Skills = props?.Skills ?? []
        /**@type {Number} */
        this.animFrame = props?.animFrame ?? 0;
        /**@type {Number} */
        this.animTimer = props?.animTimer ?? 0;

        // Habilidades del personaje
        /*this.Skills = [
            { name: "Ataque Fuerte", description: "Un ataque poderoso que inflige daño extra", level: Math.floor(Math.random() * 5) + 1 },
            { name: "Defensa", description: "Aumenta la defensa temporalmente", level: Math.floor(Math.random() * 5) + 1 },
            { name: "Curación", description: "Restaura puntos de vida", level: Math.floor(Math.random() * 5) + 1 }
        ];*/

        // Historia del personaje
        /**@type {String} */
        this.Backstory = props?.Backstory ??
            `Este es ${name}, un ${this.isFemale ? 'valiente heroína' : 'valiente héroe'} ...`;
        // Estado actual
        /**@type {String} */
        this.currentState = props?.currentState ?? "Normal";
        // Nivel y experiencia
        this.Level = Math.floor(Math.random() * 50) + 1;
        this.Experience = Math.floor(Math.random() * 1000);
        // Inventario simulado
        /**@type {Array<{name: string, type: string, rarity: string}>} */
        this.Inventory = props?.Inventory ?? [
            //{ name: "Espada", type: "Arma", rarity: "Común" },
            //{ name: "Poción de Vida", type: "Consumible", rarity: "Común" },
            //{ name: "Amuleto Mágico", type: "Accesorio", rarity: "Raro" }
        ];

        /**@type {Boolean} */
        this.isNPC = props?.isNPC ?? false;
        /**@type {Function} */
        this.Action = props?.Action ?? (() => { }) //TODO action de mapa;

        this.isFemale = props?.isFemale ?? false;

        /**@type {Number} */
        this.width = props?.width ?? 1;

        /**@type {Number} */
        this.height = props?.height ?? (this.isFemale ? 1.9 : 2);

        //** @type {number | undefined} */
        //this.tileHeight = props?.height ?? (this.isFemale ? 2.9 : 3);

        /**@type {Boolean} */
        this.isEnemy = props?.isEnemy ?? false
        /**
         * @type {string | undefined}
         */
        this.BattleState = undefined;

        /**@type {number | undefined} */
        this.partyPosition = undefined;

        // 🔥 Auto-registro UNA VEZ por tipo de clase
        const className = this.constructor.name;
        if (!CharacterModel._registeredClasses.has(className)) {
            // @ts-ignore
            CharacterRegistry.register(className, this.constructor);
            CharacterModel._registeredClasses.add(className);
        };
        /** @type {Boolean|undefined} */
        this.collision = undefined;
        /** @type {Boolean|undefined} */
        this.isFollower = false;
        /** @type {Boolean|undefined} */
        this.partyLeader = undefined;
        /** @type {Boolean} */
        this.isFullPerspective = false;
        /**
         * @type {string[]}
         */
        this.Outfits = props?.Outfits ?? ["Normal"];
        /**
         * @type {boolean | undefined}
         */
        this.CharacterActive = undefined;

        /**
         * Modelo 3D opcional exportado desde Blender (.glb / .gltf).
         *
         * Puede ser una ruta simple:
         *   model3d = "Media/assets/models/heero.glb"
         *
         * O un objeto de configuración:
         *   model3d = {
         *       url: "Media/assets/models/heero.glb",
         *       height: 3,          // altura final en el mundo
         *       scale: 1,           // multiplicador extra
         *       yOffset: 0,         // desplazamiento vertical
         *       rotationY: 0,       // giro correctivo (radianes) si no mira a +Z
         *       animations: { idle: "Idle", walk: "Walk", attack: "Attack" }
         *   }
         *
         * Si está definido, el motor 3D lo usa en lugar del sprite.
         * @type {string | {url: string, height?: number, scale?: number, yOffset?: number, rotationY?: number, animations?: Object.<string, string>, castShadow?: boolean} | null}
         */
        this.model3d = props?.model3d ?? null;

        this.floatingMessage = null;
        this.battle_direction = "left";

        /**
         * Animación forzada manualmente (por encima del automático idle/walk).
         * @type {string | null}
         */
        this._forcedAnim = null;
        /** Si la animación forzada hace loop. */
        this._forcedAnimLoop = true;
        /** Callback cuando termina una animación no-loopeada. */
        this.onAnimationEnd = null;

        // Cache del GLB cargado (referencia al entry de AssetPreloader)
        /** @type {{scene: any, animations: any[]} | null} */
        this._model3dCache = null;
        /** @type {boolean} */
        this._model3dResolved = false;

        /**
         * @type {boolean }
         */
        this.WithNormalData = props?.WithNormalData ?? true;

        /**
         * Patrones de piezas 3D ocultas. Se aplican a la Model3DInstance cuando existe.
         * @type {Set<string>}
         */
        this.hiddenParts = new Set(props?.hiddenParts ?? []);

        /**
         * Referencia a la instancia 3D viva (la asigna el visual manager).
         * @type {import("../OppenWorld/OpenWorld3DModules/Characters/Model3DManager.js").Model3DInstance | null}
         */
        this._model3dInstance = null;
        this.active3dShow = false;
        this.facingYaw = undefined;

        /** @type {{pose: string, yaw: number, height: number} | null} */
        this.seatPose = null;
        /** @type {any} mueble que está usando */
        this.seatedOn = null;
    }

    /**
     * ¿Este personaje tiene un modelo 3D (Blender) cargado?
     * Si devuelve `true`, los renderizadores 3D cargan el modelo en lugar del sprite.
     * @returns {boolean}
     */
    Is3DModel() {
        return this.model3d != null && this.model3d !== "";
    }

    /**
     * Devuelve la configuración normalizada del modelo 3D.
     * @returns {{url: string, height?: number, scale?: number, yOffset?: number, rotationY?: number, animations?: Object.<string, string>, castShadow?: boolean} | null}
     */
    getModel3DConfig() {
        const model = this.model3d;
        if (!model) return null;

        if (typeof model === "string") {
            const url = model.trim();
            return url.length > 0 ? { url } : null;
        }

        if (typeof model === "object" && typeof model.url === "string" && model.url.length > 0) {
            return { ...model };
        }

        return null;
    }

    /**
     * Asigna (o quita, pasando null) el modelo 3D en tiempo de ejecución.
     * @param {string | {url: string, height?: number, scale?: number, yOffset?: number, rotationY?: number, animations?: Object.<string, string>, castShadow?: boolean} | null} model3d
     */
    SetModel3D(model3d) {
        this.model3d = model3d;
    }

    RegisterWordMapCharacter = async (isFullPerspective = this.isFullPerspective) => {
        if (this.isWordMapRegistered) return;

        this.isFullPerspective = isFullPerspective;
        this.isNPC = false;
        this.isBasicRegistered = false;

        // 🔑 Si es modelo 3D, solo cargar el sprite normal (para Visual Novel).
        // NO cargar los sprites de movimiento (walk/idle) porque no se usan.
        if (this.Is3DModel()) {
            await this.ChargeBasicSpritesForVN();
            this.isWordMapRegistered = true;
            return;
        }

        await this.ChargeBasicSprites(isFullPerspective);

        this.Sprites.walk = {
            down: await this.loadSpriteSequence(`Media/assets/sprites/${this.SpritesDataAssets}/wd/`, this.SpritesFrames.walk),
            up: await this.loadSpriteSequence(`Media/assets/sprites/${this.SpritesDataAssets}/wu/`, this.SpritesFrames.walk),
            left: await this.loadSpriteSequence(`Media/assets/sprites/${this.SpritesDataAssets}/wl/`, this.SpritesFrames.walk),
            right: await this.loadSpriteSequence(`Media/assets/sprites/${this.SpritesDataAssets}/wr/`, this.SpritesFrames.walk),
        };

        if (isFullPerspective) {
            this.Sprites.walk.up_left = await this.loadSpriteSequence(`Media/assets/sprites/${this.SpritesDataAssets}/wul/`, this.SpritesFrames.walk);
            this.Sprites.walk.up_right = await this.loadSpriteSequence(`Media/assets/sprites/${this.SpritesDataAssets}/wur/`, this.SpritesFrames.walk);
            this.Sprites.walk.down_left = await this.loadSpriteSequence(`Media/assets/sprites/${this.SpritesDataAssets}/wdl/`, this.SpritesFrames.walk);
            this.Sprites.walk.down_right = await this.loadSpriteSequence(`Media/assets/sprites/${this.SpritesDataAssets}/wdr/`, this.SpritesFrames.walk);
        }

        this.isWordMapRegistered = true;
    }

    /**
     * Carga SOLO el sprite Normal (usado por Visual Novel: Show/ShowL/ShowR).
     * No carga idle/walk/directionals.
     */
    ChargeBasicSpritesForVN = async () => {
        if (this.SpritesDataAssets === this.Name) {
            this.SpritesDataAssets = this.Name + "/normal";
        }
        if (this.isBasicRegistered) return;
        this.Sprites.Normal = await this.loadSpriteSequence(
            `Media/assets/sprites/${this.SpritesDataAssets}/Normal/`,
            this.SpritesFrames.normal
        );

        this.isBasicRegistered = true;
    }

    ChargeBasicSprites = async (isFullPerspective = false) => {
        if (this.SpritesDataAssets === this.Name) {
            this.SpritesDataAssets = this.Name + "/normal";
        }
        if (this.isBasicRegistered) return;

        if (this.isNPC !== true) {
            this.Sprites.Normal = await this.loadSpriteSequence(
                `Media/assets/sprites/${this.SpritesDataAssets}/Normal/`, this.SpritesFrames.normal
            );
            this.Sprites.idle = {
                down: await this.loadSpriteSequence(`Media/assets/sprites/${this.SpritesDataAssets}/id/`, this.SpritesFrames.idle),
                up: await this.loadSpriteSequence(`Media/assets/sprites/${this.SpritesDataAssets}/iu/`, this.SpritesFrames.idle),
                left: await this.loadSpriteSequence(`Media/assets/sprites/${this.SpritesDataAssets}/il/`, this.SpritesFrames.idle),
                right: await this.loadSpriteSequence(`Media/assets/sprites/${this.SpritesDataAssets}/ir/`, this.SpritesFrames.idle),
            };
            if (isFullPerspective) {
                this.Sprites.idle.up_left = await this.loadSpriteSequence(`Media/assets/sprites/${this.SpritesDataAssets}/iul/`, this.SpritesFrames.idle);
                this.Sprites.idle.up_right = await this.loadSpriteSequence(`Media/assets/sprites/${this.SpritesDataAssets}/iur/`, this.SpritesFrames.idle);
                this.Sprites.idle.down_left = await this.loadSpriteSequence(`Media/assets/sprites/${this.SpritesDataAssets}/idl/`, this.SpritesFrames.idle);
                this.Sprites.idle.down_right = await this.loadSpriteSequence(`Media/assets/sprites/${this.SpritesDataAssets}/idr/`, this.SpritesFrames.idle);
            }
        } else {
            this.Sprites.idle = {
                down: await this.loadSpriteSequence(`Media/assets/sprites/${this.SpritesDataAssets}/id/`, this.SpritesFrames.idle),
                up: undefined, left: undefined, right: undefined,
            };
        }
        this.isBasicRegistered = true;
    }

    isFemale = false

    //#region FLUJOS DE VNENGINE ----------------------------------
    /**
     * Carga una secuencia de sprites numerados automáticamente
     * Espera a que TODAS las imágenes se carguen antes de retornar
     * Usa cache para evitar recargas innecesarias
     *
     * @param {string} basePath   Ruta SIN el número final
     * @param {number} frameCount Número de frames
     * @param {string} ext Extensión (png, webp, etc)
     * @param {number} startIndex Índice inicial (default = 1)
     * @returns {Promise<HTMLImageElement[]>}
     */
    async loadSpriteSequence(basePath, frameCount, ext = 'png', startIndex = 0) {
        if (!this.WithNormalData && basePath.toLowerCase().includes("/normal/")) {
            return [];
        }
        const frames = [];
        const loadPromises = [];

        for (let i = 0; i < frameCount; i++) {
            const src = `${basePath}${startIndex + i}.${ext}`;
            if (CharacterModel.SpriteCache.has(src)) {
                const cachedImg = CharacterModel.SpriteCache.get(src);
                if (cachedImg.complete && cachedImg.naturalWidth !== 0) {
                    frames.push(cachedImg);
                    continue;
                }
                if (!cachedImg.complete) {
                    const waitPromise = new Promise((resolve) => {
                        if (cachedImg.complete) {
                            resolve(cachedImg);
                        } else {
                            cachedImg.onload = () => resolve(cachedImg);
                            cachedImg.onerror = () => resolve(cachedImg);
                        }
                    });
                    loadPromises.push(waitPromise);
                    continue;
                }
            }
            const img = new Image();
            const loadPromise = new Promise((resolve) => {
                img.onload = () => {
                    CharacterModel.SpriteCache.set(src, img);
                    resolve(img);
                };
                img.onerror = (err) => {
                    console.warn(`❌ Failed to load sprite: ${src}`, err);
                    CharacterModel.SpriteCache.set(src, img);
                    resolve(img);
                };
                img.src = src;
            });
            CharacterModel.SpriteCache.set(src, img);
            loadPromises.push(loadPromise);
        }
        if (loadPromises.length > 0) {
            const loadedFrames = await Promise.all(loadPromises);
            return [...frames, ...loadedFrames];
        }
        return frames;
    }
    /**
     * @param {any} text
     * @param {any|undefined} audio
     */
    Say(text, audio = undefined) {
        const translated = translate.filter((/** @type {null | undefined} */ x) => x != null && x != undefined).find((/** @type {{ old: any; }} */ x) => x.old == text)?.new;
        return Dialogue.Say(this.Name, translated ?? text, audio, this.isFemale);
    }
    /**
     * @param {string | number} name
     */
    GetVar(name) {
        //this.Stats[name] = vnEngine.variables[name];
        return this.Stats[name];
    }
    /**
     * @param {string | number} name
    * @param {any} value
     */
    SetVar(name, value) {
        return Flow.Set(this.Name + name, value);
    }

    /**
     * @param {string} name
     */
    SetLocation(name) {
        this.Stats[this.Name + "_In_Location"] = name
        //vnEngine.variables[this.Name + "_In_Location"] = name
        //return Flow.Set(this.Name + "_In_Location", name);
    }
    /**
     * @param {string} name
     */
    isLocation = (name) => {
        console.log(this.GetVar(this.Name + "_In_Location") == name);
        return this.GetVar(this.Name + "_In_Location") == name;
    }

    Show(state = "Normal", position = "center") {
        return Character.Show(this.Name, this.Sprites[state] ?? this.Sprites["Normal"], position)
    }
    /**
     * @param {string | undefined} state
     */
    ShowR(state = "Normal") {
        return this.Show(state, "right");
    }
    /**
     * @param {string | undefined} state
     */
    ShowL(state = "Normal") {
        return this.Show(state, "left");
    }
    Hide() {
        return Character.Hide(this.Name);
    }

    //#endregion FLUJOS DE VNENGINE ----------------------------------

    //acciones de openworl
    static SpriteCache = new Map();
    /**
     * @param {string} src
    */
    _loadSprite(src) {
        if (CharacterModel.SpriteCache.has(src)) {
            return CharacterModel.SpriteCache.get(src);
        }
        const img = new Image();
        img.src = src;
        CharacterModel.SpriteCache.set(src, img);
        return img;
    }
    animFPS = {
        idle: 25,
        walk: 25,
        attack: 25,
        battle: 25
    };
    /**
     * @param {number} dt
     * @param {boolean} moving
     * @param {boolean} [isBattle]
     */
    updateAnimation(dt, moving, isBattle = false) {
        // Registro de personajes en escena, para que los muebles encuentren al grupo
        (globalThis.__liveCharacters ??= new Map()).set(this, performance.now());

        const nextState = this.getActiveAnimationName(moving, isBattle);
        const stateChanged = this.state !== nextState;

        if (stateChanged) {
            this.state = nextState;
            this.animFrame = 0;
            this.animTimer = 0;
        }

        // 🧊 Modelo 3D: la animación la resuelve el AnimationMixer del visual manager.
        // Aquí solo se mantiene sincronizado `this.state` con el nombre del clip.
        if (typeof this.Is3DModel === "function" && this.Is3DModel()) {
            this.animTimer = 0;
            return;
        }

        // Sprites 2D: avance por frame
        const fps = this.animFPS[this.state] ?? 25;
        const frameTime = 1 / fps;
        this.animTimer += dt;

        try {
            while (this.animTimer >= frameTime) {
                this.animTimer -= frameTime;

                const frames = isBattle
                    ? this.Sprites[this.state]?.[this.battle_direction]
                    : this.Sprites[this.state]?.[this.direction];

                if (!frames || frames.length === 0) break;

                if (this._forcedAnim && !this._forcedAnimLoop) {
                    // Animación no-loopeada: se queda en el último frame y dispara onEnd
                    if (this.animFrame < frames.length - 1) {
                        this.animFrame++;
                    } else {
                        this.animTimer = 0;
                        const cb = this.onAnimationEnd;
                        this.clearForcedAnimation();
                        cb?.();
                        break;
                    }
                } else {
                    this.animFrame = (this.animFrame + 1) % frames.length;
                }
            }
        } catch (error) {
            console.error("Error en updateAnimation", error, this.Name);
        }
    }


    /**
     * @param {{ drawImage: (arg0: any, arg1: number, arg2: number, arg3: number, arg4: number) => void; }} ctx
     * @param {{ x: number; zoom: number; screenW: number; y: number; screenH: number; }} cam
    * @param {number} [scaleOverride] - 🔧 NUEVO: Escala manual para perspectiva
    */
    draw(ctx, cam, scaleOverride = 1) {
        const validDirection = this._getValidDirection();
        const spriteList = this.Sprites[this.state][validDirection];
        const img = spriteList[this.animFrame];
        if (!img || !img.complete || img.naturalWidth === 0) return;

        const px = (this.x - cam.x) * TILE_SIZE * cam.zoom + cam.screenW / 2;
        const py = (this.y - cam.y) * TILE_SIZE * cam.zoom + cam.screenH / 2;

        const tileHeight = this.tileHeight ?? 1.5;

        // 🔧 NUEVO: Aplicar escala a las dimensiones de dibujo
        const baseDrawH = TILE_SIZE * cam.zoom * tileHeight;
        const drawH = baseDrawH * scaleOverride;
        const aspect = img.naturalWidth / img.naturalHeight;
        const drawW = drawH * aspect;

        ctx.drawImage(
            img,
            px - drawW / 2,
            py - drawH + (drawH * 0.15),
            drawW,
            drawH
        );
    }

    /**
     * Verifica si el NPC ocupa un tile específico.
     *
     * IMPORTANTE:
     * - No usa `height` visual.
     * - No usa `scale` visual.
     * - Usa footprint lógico de colisión.
 */
    /**
     * Rectángulo de colisión CENTRADO en los pies del personaje.
     * Es la única fuente de verdad para colisión, debug y minimapa.
     * @param {{posX?: number, posY?: number}} [mapData]
     */
    getCollisionRect(mapData) {
        const posX = Number.isFinite(mapData?.posX) ? mapData.posX : this.x;
        const posY = Number.isFinite(mapData?.posY) ? mapData.posY : this.y;

        const w = Math.max(0.1, this.collisionWidth ?? this.width ?? 1);
        const d = Math.max(0.1, this.collisionDepth ?? 1);

        return {
            centerX: posX,
            centerY: posY,
            w,
            d,
            minX: posX - w / 2,
            maxX: posX + w / 2,
            minY: posY - d / 2,
            maxY: posY + d / 2
        };
    }

    /**
     * ¿El tile (tx,ty) intersecta el rectángulo de colisión centrado?
     * El tile cubre [tx, tx+1) × [ty, ty+1).
     * @param {number} tx
     * @param {number} ty
     * @param {{posX?: number, posY?: number}} [mapData]
     */
    occupies(tx, ty, mapData) {
        const r = this.getCollisionRect(mapData);

        // El tile bajo los pies siempre bloquea (evita fugas con rectángulos pequeños)
        if (Math.floor(r.centerX) === tx && Math.floor(r.centerY) === ty) return true;

        const cx = tx + 0.5, cy = ty + 0.5;
        return cx >= r.minX && cx <= r.maxX && cy >= r.minY && cy <= r.maxY;
    }
    isDeath = () => {
        return this.Stats.hp == 0;
    }
    /** @param {CharacterModel} character */
    follow = (character) => {
        if (this.seatPose) return; // sentado: no sigue al líder hasta levantarse
        this.isFollower = true;
        this.direction = character.direction;
        switch (character.direction) {
            case "up":
                this.x = character.x;
                this.y = character.y + 1;
                break;
            case "down":
                this.x = character.x;
                this.y = character.y - 1;
                break;
            case "left":
                this.x = character.x + 1;
                this.y = character.y;
                break;
            case "right":
                this.x = character.x - 1;
                this.y = character.y;
                break;
            default:
                this.x = character.x + 1;
                this.y = character.y + 1;
                break;
        }
        this.RegisterWordMapCharacter();
    }
    /**
     * 🔥 MÉTODO: Restaura estado desde datos guardados
     * CharacterRegistry lo llamará automáticamente si este singleton está registrado
     * @param {import("./SaveSystem.js").SerializedCharacter} savedData - Props serializados del guardado
     */
    restoreState(savedData) {
        // Restaurar posición
        if (savedData.position) {
            this.x = savedData.position.x ?? this.x;
            this.y = savedData.position.y ?? this.y;
        }

        // 🔥 FUSIONAR ESTADO DINÁMICO (mantiene métodos del prototipo)
        Object.assign(this, {
            x: savedData.position?.x ?? this.x,
            y: savedData.position?.y ?? this.y,
            direction: savedData.direction ?? this.direction,
            state: savedData.state ?? this.state,
            animFrame: savedData.animFrame ?? this.animFrame,
            Level: savedData.Level ?? this.Level,
            Experience: savedData.Experience ?? this.Experience
        });

        // Stats: fusión
        if (savedData.Stats && this.Stats) {
            Object.assign(this.Stats, savedData.Stats);
        }

        // Nivel/experiencia
        if (typeof savedData.Level === 'number') this.Level = savedData.Level;
        if (typeof savedData.Experience === 'number') this.Experience = savedData.Experience;

        // Colecciones
        if (Array.isArray(savedData.Inventory)) {
            this.Inventory = JSON.parse(JSON.stringify(savedData.Inventory));
        }
        if (Array.isArray(savedData.MapData)) {
            this.MapData = JSON.parse(JSON.stringify(savedData.MapData));
        }

        // Props personalizadas
        if (savedData.customProps) {
            Object.assign(this, savedData.customProps);
        }

        console.log(`✨ Alexandra restaurada: pos=(${this.x},${this.y}), hp=${this.Stats.hp}`);
    }



    // En CharacterModel.js - método auxiliar
    /**
     * Obtiene la dirección de sprite válida (con fallback a cardinal si diagonal no existe)
     * @returns {string}
     */
    _getValidDirection() {
        const dir = this.direction;
        const stateSprites = this.Sprites[this.state];

        // Si el sprite para esta dirección existe y tiene frames, usarlo
        if (stateSprites[dir] && stateSprites[dir].length > 0 && stateSprites[dir][0]?.complete) {
            return dir;
        }

        // 🔧 Fallback: convertir diagonal a cardinal más cercano
        const fallbackMap = {
            'up_left': 'up',
            'up_right': 'up',
            'down_left': 'down',
            'down_right': 'down'
        };

        // @ts-ignore
        return fallbackMap[dir] || dir;
    }

    /**
     * @param {import("../OppenWorld/OpenWordModules/Models.js").GameMap} map
     * @param {MapData} mapData
     */
    RegistrerNpcMapData(map, mapData) {
        const actualMapData = this.MapData.find(mapData => mapData.name == map.name);
        if (actualMapData) {
            actualMapData.posX = mapData.posX;
            actualMapData.posY = mapData.posY;
            actualMapData.action = mapData.action;
            actualMapData.ActionQuestion = mapData.ActionQuestion;
            actualMapData.rendered = mapData.rendered;
        } else {
            mapData.name = map.name;
            this.MapData.push(mapData);
        }
        if (!map.NPCs.includes(this)) {
            map.addNPC(this);
        }
    }
    /**
     * @param {any} arg0
     * @param {any} arg1
     */
    setLocation(arg0, arg1) {
        return "TODO";
    }
    /**
     * @param {any} arg0
     */
    SetNeedItem(arg0) {
        return "TODO";
    }
    /**
     * @param {any} arg0
     */
    GetNeedItem(arg0) {
        return "TODO";
    }

    GetLocation() {
        return "TODO";
    }

    /**
 * Muestra un mensaje flotante sobre el personaje en el mundo 2D (In-World)
 * @param {string} text - El texto a mostrar
 * @param {number} [duration=3000] - Duración en milisegundos
 * @param {{ color?: String, bgColor?: String, fontSize?: Number}} [options] - Opciones de estilo (color, bgColor, fontSize)
 */
    SayIW(text, duration = 3000, options = {}) {
        this.floatingMessage = {
            text: text,
            startTime: performance.now(),
            duration: duration,
            color: options.color || "#FFFFFF",
            bgColor: options.bgColor || "rgba(0, 0, 0, 0.85)",
            fontSize: options.fontSize || 14
        };
    }


    // --- Sistema de observación de propiedades ---

    /**
     * Convierte una propiedad plana en una accessor property observable.
     * @param {string} prop
     * @param {*} initialValue
     */
    _makeObservable(prop, initialValue) {
        let value = initialValue;
        Object.defineProperty(this, prop, {
            get: () => value,
            set: (newVal) => {
                const oldVal = value;
                if (newVal === oldVal) return; // evita disparos innecesarios
                value = newVal;
                this._triggerWatchers(prop, newVal, oldVal);
            },
            configurable: true,
            enumerable: true
        });
    }
    /**@type {Object.<string, any>} */
    _watchers = {}

    /**
     * Registra un callback para cuando `prop` cambie.
     * @param {string} prop
     * @param {(newVal:any, oldVal:any, self:CharacterModel)=>void} callback
     */
    onChange(prop, callback) {
        if (!this._watchers) this._watchers = {};
        if (!this._watchers[prop]) this._watchers[prop] = [];
        this._watchers[prop].push(callback);
    }

    /**
     * @param {string} prop
     * @param {*} newVal
     * @param {*} oldVal
     */
    _triggerWatchers(prop, newVal, oldVal) {
        (this._watchers?.[prop]).forEach((/** @type {(arg0: any, arg1: any, arg2: this) => any} */ cb) => cb(newVal, oldVal, this));
    }



    /**
     * Restaura el ciclo normal de animación (idle/walk) después de una acción forzada.
     */
    resetToNormalAnimation() {
        this._isForcedAnimation = false;
        // El próximo updateAnimation() lo evaluará y pondrá en 'idle' o 'walk' automáticamente
    }

    /**
 * Fuerza una animación específica del modelo 3D (o estado de sprite).
 * Útil para emotes, cutscenes, ataques, etc.
 *
 * @param {string} animName  - Nombre del clip en el GLB (ej: "Attack", "Victory").
 *                              O estado de sprite ("idle", "walk", "attack"...)
 * @param {boolean} [loop=true] - Si debe repetirse.
 * @param {{onEnd?: () => void}} [options] - Callback cuando termina (solo si !loop).
 */
    playAnimation(animName, loop = true, options = {}) {
        this._forcedAnim = animName;
        this._forcedAnimLoop = loop;
        if (options.onEnd) this.onAnimationEnd = options.onEnd;

        // Si es modelo 3D, lo resuelve el mixer en el visual manager
        // Si es sprite, lo fuerza el estado
        if (!this.Is3DModel()) {
            this.state = animName;
            this.animFrame = 0;
            this.animTimer = 0;
        }
    }

    /**
     * Vuelve al comportamiento automático (idle si quieto, walk si se mueve).
     */
    clearForcedAnimation() {
        this._forcedAnim = null;
        this._forcedAnimLoop = true;
        this.onAnimationEnd = null;
    }

    /** ¿El personaje tiene implementado este estado (sitting, lieDown...)? */
    canPose(/** @type {string} */ pose) {
        if (this.Is3DModel()) return Boolean(this.getModel3DConfig()?.animations?.[pose]);
        return Boolean(this.Sprites[pose]?.[this.direction]?.length);
    }

    /**
     * Fija la pose sentado/acostado mirando hacia donde indica el mueble.
     * @param {string} pose
     * @param {{yaw: number, height: number}} spot
     */
    sitDown(pose, spot) {
        this.seatPose = { pose, yaw: spot.yaw, height: spot.height };
        this.facingYaw = spot.yaw;
        const quadrant = ((Math.round(spot.yaw / (Math.PI / 2)) % 4) + 4) % 4;
        this.direction = ["down", "right", "up", "left"][quadrant];
        this.playAnimation(pose, true);
    }

    standUp() {
        if (!this.seatPose) return;
        this.seatPose = null;
        this.facingYaw = undefined;
        this.clearForcedAnimation();
        if (!this.Is3DModel()) this.state = "idle";
    }

    /**
     * Devuelve el nombre del clip/estado que debe reproducirse ahora mismo.
     * Prioriza animación forzada, luego BattleState, luego idle/walk.
     * @param {boolean} moving
     * @param {boolean} isBattle
     * @returns {string}
     */
    getActiveAnimationName(moving, isBattle = false) {
        if (this._forcedAnim) return this._forcedAnim;
        if (isBattle && this.BattleState) return this.BattleState;
        return moving ? 'walk' : 'idle';
    }

    /**
     * Devuelve el clip de animación del GLB por nombre.
     * @param {string} name
     * @returns {any} AnimationClip o null
     */
    getAnimationClip(name) {
        if (!this._model3dCache) return null;
        return this._model3dCache.animations.find(c => c.name === name) ?? null;
    }

    /**
     * Devuelve el modelo 3D precargado desde la caché.
     * Si no está, lo carga en caliente (pero idealmente debe estar precargado).
     * @returns {Promise<{scene: any, animations: any[]} | null>}
     */
    async getLoadedModel3D() {
        const cfg = this.getModel3DConfig();
        if (!cfg) return null;

        // Ya resuelto: devolver inmediatamente
        if (this._model3dResolved && this._model3dCache) {
            return this._model3dCache;
        }

        // Intentar desde caché global (sin recargar la red)
        let entry = AssetPreloader.get(cfg.url);

        if (!entry) {
            // Fallback: cargar en caliente (causaría el cuadro negro que querías evitar)
            console.warn(`⚠️ Modelo 3D no precargado: ${cfg.url}. Cargando en caliente.`);
            entry = await AssetPreloader.load(cfg.url);
        }

        this._model3dCache = entry;
        this._model3dResolved = true;
        return entry;
    }

    /**
     * Lo llama el visual manager justo después de crear la instancia 3D.
     * @param {any} instance
     */
    AttachModel3DInstance(instance) {
        this._model3dInstance = instance;
        this._applyPartVisibility();
    }

    DetachModel3DInstance() {
        this._model3dInstance = null;
    }

    /**
     * Oculta piezas del modelo 3D (por nombre o fragmento de nombre).
     * @param {...string} parts
     */
    HidePart(...parts) {
        parts.forEach(p => this.hiddenParts.add(p));
        this._applyPartVisibility();
    }

    /**
     * Vuelve a mostrar piezas del modelo 3D.
     * @param {...string} parts
     */
    ShowPart(...parts) {
        parts.forEach(p => this.hiddenParts.delete(p));
        // Hay que mostrar explícitamente las que se acaban de revelar
        parts.forEach(p => this._model3dInstance?.setPartVisible(p, true));
        this._applyPartVisibility();
    }

    /** @param {string} part */
    TogglePart(part) {
        if (this.hiddenParts.has(part)) this.ShowPart(part);
        else this.HidePart(part);
    }

    /** Muestra todas las piezas. */
    ShowAllParts() {
        const all = [...this.hiddenParts];
        this.hiddenParts.clear();
        all.forEach(p => this._model3dInstance?.setPartVisible(p, true));
    }

    _applyPartVisibility() {
        if (!this._model3dInstance) return;
        for (const part of this.hiddenParts) {
            this._model3dInstance.setPartVisible(part, false);
        }
    }

    getPartsData() {
        if (!this._model3dInstance) return;
        console.log(this._model3dInstance.getPartNames());
        return this._model3dInstance.getPartNames();
    }

    // Fuera de la clase, arriba del archivo:
    escapeRegExp = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    // Dentro de la clase:

    /** ¿Alguna regla de hiddenParts oculta esta pieza? */
    IsPartHidden(/** @type {string} */ name) {
        for (const pattern of this.hiddenParts) {
            if (new RegExp(pattern, "i").test(name)) return true;
        }
        return false;
    }

    /**
     * Equipa o desequipa una pieza por nombre (incluye sus submallas _1, _2...).
     * @param {string} partName
     * @param {boolean} equipped
     */
    SetPartEquipped(partName, equipped) {
        if (equipped) {
            const blocking = [...this.hiddenParts].filter(p => new RegExp(p, "i").test(partName));
            if (blocking.length) this.ShowPart(...blocking);
        } else {
            this.HidePart(`^${this.escapeRegExp(partName)}(_\\d+)?$`);
        }
    }

    /**
     * @param {number} x
     * @param {number} y
     */
    IsNear(x, y, distance = 2) {
        const dx = this.x - x;
        const dy = this.y - y;

        return (dx * dx + dy * dy) <= (distance * distance);
    }

}
