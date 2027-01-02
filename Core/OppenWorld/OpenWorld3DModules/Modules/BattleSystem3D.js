//@ts-check
import { CharacterModel } from "../../../Common/CharacterModel.js";
import { SkillModel } from "../../../Common/SkillModel.js";
import { GameMap } from "../../OpenWordModules/Models.js";
import { GameEngine3D } from "../GameEngine3D.js";
import { BattleCameraController, BATTLE_CAMERA_PRESETS } from "./BattleCameraController.js";
import { BattleMenu3D } from "./BattleMenu3D.js";

/** Velocidad de carrera (unidades/seg) al acercarse al enemigo o volver a su sitio. */
const SKILL_SUPPORT = "SUPPORT";
const RUN_SPEED = 9;
/** Distancia a la que se detiene un atacante MELE respecto al objetivo. */
const MELEE_STOP_DISTANCE = 1.35;
/** Pausa (seg) tras el golpe final para ver la animación de muerte antes de volver al mapa. */
const END_DELAY = 1.4;
/** Retardo (seg) antes de que un enemigo actúe (legibilidad + tiempo para la cámara). */
const ENEMY_THINK_TIME = 0.7;
/** Estados que se reproducen en bucle; el resto (attack, death...) se reproducen una vez. */
const LOOPING_STATES = new Set(["battle", "idle", "walk", "victory"]);

/** @param {any} c */
const isDead = (c) => Number(c?.Stats?.hp ?? 1) <= 0;

/**
 * Combate RPG por turnos para GameEngine3D. Los datos RPG permanecen en los
 * CharacterModel originales; esta clase administra únicamente presentación,
 * turnos y clones visuales GLB del campo de batalla.
 *
 * Escenario de combate (orden de prioridad):
 *   1. `options.map`      -> id registrado, ruta .glb/.gltf, Object3D o factory.
 *   2. `options.gameMap`  -> GameMap a mostrar. Por defecto `engine.currentMap`.
 *   3. `defaultMap`       -> id registrado / ruta GLB (si se configuró con setDefaultBattleMap).
 *   4. Arena neutral (plano) solo si no hay ningún mapa.
 */
export class BattleSystem3D {
    /**
     * @param {GameEngine3D} engine
     * @param {BattleSystemOptions}  options
     */
    constructor(engine, options = {}) {
        this.engine = engine;
        this.options = options;
        /** Opciones efectivas de la batalla en curso (constructor + startBattle). */
        this.battleOptions = options;
        this.THREE = engine.THREE;
        this.renderer = engine.renderer;
        this.scene = new this.THREE.Scene();
        this.scene.name = "BattleScene";
        this._defaultBackground = new this.THREE.Color(options.backgroundColor ?? "#111827");
        this.scene.background = this._defaultBackground;
        this.scene.add(new this.THREE.HemisphereLight(0xffffff, 0x303040, 2.0));
        this._keyLight = new this.THREE.DirectionalLight(0xffffff, 2.2);
        this._keyLight.position.set(-6, 12, 8);
        this._keyLight.castShadow = true;
        const sc = this._keyLight.shadow.camera;
        sc.left = -14; sc.right = 14; sc.top = 14; sc.bottom = -14; sc.near = 1; sc.far = 60;
        this.scene.add(this._keyLight);
        this.scene.add(this._keyLight.target);
        this.camera = new BattleCameraController(this.renderer, this.THREE);
        this.cameraPreset = "third";
        this.isActive = false;
        this.mapRegistry = new Map();
        this.defaultMap = options.defaultMap ?? "default";
        this.phase = "idle";
        /**
         * @type {any[]}
         */
        this.combatants = [];
        /**
         * @type {CharacterModel[]}
         */
        this.turnOrder = [];
        /**
         * @type {any[]}
         */
        this._roundQueue = [];
        this.currentTurnIndex = 0;
        this.currentCombatant = null;
        this.selectedTarget = null;
        /**
         * @type {any[]}
         */
        this.log = [];
        this.actors = new Map();
        this.pendingAction = null;
        this.elapsed = 0;
        this.center = new this.THREE.Vector3();
        this.group = new this.THREE.Group();
        this.group.name = "Battle3DActors";
        this.scene.add(this.group);
        this._activeMapResource = null;
        this._arenaStage = null;
        this._ownsArenaStage = false;
        /** @type {BattleMenu3D | null} */
        this._menu = null;
        this._cameraUI = null;
        this._uiUserControlled = false;
        this._previousBattleStates = new Map();
        /** @type {string | null} */
        this._result = null;
        /** @type {number | null} */
        this._endTimer = null;
        /** @type {{actor:any, delay:number} | null} */
        this._enemyThink = null;
        /** @type {{character:any, t:number}[]} */
        this._reactions = [];
        /** Efectos visuales de impacto activos (destello, chispas, daño flotante, parpadeo...). */
        /** @type {{update:(dt:number)=>boolean, dispose:()=>void}[]} */
        this._fx = [];
        /** Se incrementa en cada startBattle/endBattle: descarta cargas asíncronas obsoletas. */
        this._battleToken = 0;
        this._flashTexture = null;
        /**
         * Selección de objetivos en curso (turno de un aliado): habilidad elegida, combatientes
         * válidos (`pool`), cuántos hacen falta (`need`) y los ya marcados (`picked`).
         * @type {{user:any, skill:any, pool:any[], need:number, area:boolean, picked:any[]} | null}
         */
        this._targeting = null;
        /** Anillos/flecha de selección por combatiente. */
        this._markers = new Map();
        /** Cilindros invisibles usados como zona de clic de cada combatiente. */
        this._hitProxies = new Map();
        this._hover = null;
        this._markerTime = 0;
        this._pickBindings = null;
    }

    // ------------------------------------------------------------------ inicio
    /**
    * @param {CharacterModel[]} party 
    * @param {CharacterModel[]} enemies 
    * @param {BattleSystemOptions} options 
    */    

    async startBattle(party = [], enemies = [], options = {}) {
        if (this.isActive) this.endBattle({ restore: false });
        if (!party.length || !enemies.length) throw new Error("La batalla requiere al menos un aliado y un enemigo.");
        this.battleOptions = { ...this.options, ...options };
        const token = ++this._battleToken;
        this.isActive = true;
        this._result = null;
        this._endTimer = null;
        this._enemyThink = null;
        this._reactions = [];
        this._roundQueue = [];
        this._createInteractionMenu();
        this._createCameraControls();
        this._bindPicking();
        this._previousTimeEnabled = this.engine.TimeSystem?.enabled;
        if (this.engine.TimeSystem) this.engine.TimeSystem.enabled = false;
        this.phase = "loading";
        // Sin duplicados: un mismo personaje en dos listas (o repetido) crearía dos actores y
        // dos turnos por ronda (un "fantasma" estático en la posición inicial + ataque doble).
        const seen = new Set();
        const unique = (/** @type {any[]} */ list, /** @type {boolean} */ isEnemy) => list.filter(c => {
            if (!c || seen.has(c)) return false;
            seen.add(c);
            c.isEnemy = isEnemy;
            return true;
        });
        this.combatants = [...unique(party, false), ...unique(enemies, true)];
        this.turnOrder = [];
        this.currentTurnIndex = 0;
        this.log = [];
        this.pendingAction = null;
        this.elapsed = 0;
        this._previousBattleStates = new Map(this.combatants.map(c => [c, c.BattleState]));
        this._prepareStats();
        const gameMap = options.gameMap ?? this.engine.currentMap ?? null;
        try {
            this._resolveCenter(options, gameMap);
            await this._loadBattleMap(options, gameMap);
            if (typeof options.arenaFactory === "function") {
                this._arenaResource = await options.arenaFactory({ engine: this.engine, scene: this.scene, center: this.center.clone() });
                if (this._arenaResource?.isObject3D) this.scene.add(this._arenaResource);
            }
            this._positionCombatants();
            this._placeKeyLight();
            this.camera.begin(this.center.clone().add(new this.THREE.Vector3(0, 0.8, 0)));
            await Promise.all(this.combatants.map(c => this._createActor(c, token)));
        } catch (error) {
            if (token === this._battleToken) this.endBattle();
            throw error;
        }
        // Otra llamada a startBattle/endBattle ocurrió mientras se cargaba: esta ya no vale.
        if (!this.isActive || token !== this._battleToken) return this;
        // Pose inicial de cámara (el usuario puede moverla libremente después).
        const initial = this._initialCameraPreset(options);
        this.cameraPreset = initial;
        const pose = this._computeCameraPose(initial);
        const o = options.camera ?? {};
        if (o.yaw !== undefined) pose.yaw = o.yaw;
        if (o.pitch !== undefined) pose.pitch = o.pitch;
        if (o.distance !== undefined) pose.distance = o.distance;
        this.camera.moveTo(pose, { instant: true, mode: initial });
        this._updateCameraUI();

        this._log("¡La batalla ha comenzado!");
        this.calculateTurnOrder();
        this.phase = "turn";
        this.startNextTurn();
        this._emit("onStart", { combatants: this.combatants });
        return this;
    }

    /**
     * @param {{ cameraPreset?: any; camera?: any; }} options
     */
    _initialCameraPreset(options) {
        /**@type {Object.<string, any>} */
        const legacy = { follow: "third", battle: "isometric", cinematic: "isometric" };
        const wanted = options.cameraPreset ?? options.camera?.mode;
        const preset = legacy[wanted] ?? wanted;
        return BATTLE_CAMERA_PRESETS[preset] ? preset : "third";
    }

    _prepareStats() {
        for (const c of this.combatants) {
            c.Stats ??= {};
            const hp = Number(c.Stats.hp ?? c.Stats.maxHp ?? 100);
            c.Stats.maxHp = Number(c.Stats.maxHp ?? hp);
            c.Stats.hp = Math.max(0, Math.min(c.Stats.maxHp, hp));
            c.Stats.strength = Number(c.Stats.strength ?? c.Stats.attack ?? 10);
            c.Stats.speed = Number(c.Stats.speed ?? 1);
            c.Skills ??= [];
            // Solo se agrega el ataque de compatibilidad si el combatiente no tiene NINGUNA habilidad
            // (antes se inyectaba un duplicado a quien ya tenía "Basic"/"BasicLong").
            if (c.Skills.length === 0) c.Skills.unshift({
                name: "Ataque básico", skillType: "MELE", isMelee: true,
                isBasicAttack: true, numberTargets: 1, actualCooldown: 0,
                excute: (/** @type {{ Stats: { strength: any; }; }} */ user, /** @type {{ Stats: { defense: any; }; }} */ target) => Math.max(1,
                    Number(user?.Stats?.strength ?? 10) -
                    Math.floor(Number(target?.Stats?.defense ?? 0) * 0.35))
            });
            // Un combatiente que entra muerto empieza en el suelo y no actúa.
            c.BattleState = isDead(c) ? "death" : "battle";
        }
    }

    // ------------------------------------------------------------------- mapas

    /**
     * Registra mapas de batalla reutilizables. El factory debe devolver un THREE.Object3D.
     * @param {any} id
     * @param {{ isObject3D: any; }} factory
     */
    registerMap(id, factory) {
        if (!id || (!factory?.isObject3D && typeof factory !== "function")) {
            throw new TypeError("registerMap requiere un id y un Object3D o factory.");
        }
        this.mapRegistry.set(id, factory);
        return this;
    }

    /**
     * @param {any} options
     * @param {GameMap} gameMap GameMap (normalmente engine.currentMap)
     */
    async _loadBattleMap(options, gameMap) {
        const explicit = options.map ?? options.mapId;
        let map = null;

        if (explicit !== undefined && explicit !== null) {
            map = await this._resolveMapReference(explicit.battleMap ?? explicit);
        } else if (gameMap && options.useGameMap !== false) {
            map = this._buildMapFromGameMap(gameMap.battleMap ?? gameMap);
        } else if (this.defaultMap && this.defaultMap !== "default") {
            map = await this._resolveMapReference(this.defaultMap);
        }
        if (
            map &&
            !map.isObject3D &&
            Number.isFinite(Number(map.w)) &&
            Number.isFinite(Number(map.h))
        ) {
            map = this._buildMapFromGameMap(map);
        }

        if (map?.isObject3D) {
            this._activeMapResource = map;
            this.scene.add(map);
            this._arenaStage = map;
            this._ownsArenaStage = false;
            return map;
        }
        // Último recurso (sin mapa disponible): arena neutral autónoma.
        this._createArenaStage();
        return this._arenaStage;
    }

    /** @param {any} mapRef */
    async _resolveMapReference(mapRef) {
        let map = mapRef;
        if (typeof mapRef === "string") {
            map = this.mapRegistry.get(mapRef);
            if (!map && /\.(glb|gltf)(\?.*)?$/i.test(mapRef)) {
                const gltf = await this.renderer.model3d.load(mapRef);
                map = gltf.scene.clone(true);
            } else if (!map && mapRef !== "default") {
                throw new Error(`Mapa de batalla no registrado: ${mapRef}. Usa registerBattleMap() o una ruta .glb/.gltf.`);
            }
        }
        if (typeof map === "function") map = await map({ engine: this.engine, THREE: this.THREE, scene: this.scene });
        return map ?? null;
    }

    /**
     * Construye el escenario de combate a partir de un GameMap ya cargado en el
     * mundo (GoToMap): clona el terreno (renderer.worldGroup) y el visual de cada
     * objeto del mapa. La geometría y los materiales se comparten con el mundo, por
     * eso al cerrar la batalla solo se desmonta (nunca se hace dispose).
     * @param {any} gameMap
     */
    _buildMapFromGameMap(gameMap) {
        const T = this.THREE;
        const r = this.renderer;
        const root = new T.Group();
        root.name = `BattleMap_${gameMap?.name ?? "GameMap"}`;

        const isLoadedWorld = gameMap === this.engine.currentMap;
        if (isLoadedWorld && r.worldGroup) {
            root.add(this._cloneVisual(r.worldGroup));
        } else {
            // El mapa no está montado en el mundo: se dibuja al menos su suelo.
            const ground = new T.Mesh(
                new T.PlaneGeometry(gameMap.w, gameMap.h),
                new T.MeshStandardMaterial({ color: 0x5b7d4a, roughness: 1, metalness: 0 })
            );
            ground.rotation.x = -Math.PI / 2;
            ground.position.set(gameMap.w / 2, 0, gameMap.h / 2);
            ground.receiveShadow = true;
            ground.userData.ownedByBattle = true;
            root.add(ground);
            if (!isLoadedWorld) {
                console.warn(`[BattleSystem3D] "${gameMap?.name}" no es el mapa cargado (engine.currentMap); solo se muestra su suelo.`);
            }
        }

        for (const object of gameMap.objects ?? []) {
            if (object?.visual) root.add(this._cloneVisual(object.visual));
        }

        // Cielo/niebla del mundo (hora del día actual) para que el combate "pertenezca" al mapa.
        const worldScene = r.scene;
        if (worldScene?.background?.isColor) this.scene.background = worldScene.background.clone();
        if (worldScene?.fog?.clone) this.scene.fog = worldScene.fog.clone();
        return root;
    }

    /**
     * Clona un visual del mundo sin duplicar geometrías/materiales y sin indicadores UI.
     * @param {{ clone: (arg0: boolean) => any; }} source
     */
    _cloneVisual(source) {
        const copy = source.clone(true);
        copy.visible = true;
        /**
         * @type {any[]}
         */
        const ghosts = [];
        copy.traverse((/** @type {any} */ o) => {
            // Iconos flotantes de interacción ("E") del mundo: no pertenecen al combate.
            if (o.isSprite && o.userData?.baseY !== undefined) o.visible = false;
            // Modelos de personajes del mundo (aliados/NPC): el combate crea sus propias instancias;
            // una copia congelada aparecería como un "fantasma" en la posición del mundo.
            if (o !== copy && (/^Model3D_/.test(o.name ?? "") || o.userData?.battleCharacter || o.userData?.isCharacterModel)) ghosts.push(o);
        });
        for (const g of ghosts) g.removeFromParent();
        return copy;
    }

    _createArenaStage() {
        const T = this.THREE;
        const arena = new T.Group();
        arena.name = "BattleArenaStage";
        arena.position.set(this.center.x, 0, this.center.z);

        const floor = new T.Mesh(
            new T.PlaneGeometry(40, 40),
            new T.MeshStandardMaterial({ color: 0x526b48, roughness: 0.92, metalness: 0 })
        );
        floor.rotation.x = -Math.PI / 2;
        floor.position.y = -0.05;
        floor.receiveShadow = true;
        arena.add(floor);
        arena.add(new T.AmbientLight(0xffffff, 1.2));

        this.scene.add(arena);
        this._arenaStage = arena;
        this._ownsArenaStage = true;
        return arena;
    }

    // ------------------------------------------------------------- posiciones

    /**
     * El centro del campo de batalla es donde está el jugador en el mapa (coordenadas
     * del mundo: map.x -> world.x, map.y -> world.z), desplazado a una zona libre de
     * objetos que bloqueen. Con `options.x / options.z` se fuerza un centro manual.
     * @param {any} options
     * @param {any} gameMap
     */

    _resolveCenter(options, gameMap) {
        const manual = options.x !== undefined || options.z !== undefined;

        // Si options.map contiene un GameMap, también debe servir como
        // referencia para calcular el centro del combate.
        const explicitGameMap =
            options.map &&
                !options.map.isObject3D &&
                Number.isFinite(Number(options.map.w)) &&
                Number.isFinite(Number(options.map.h))
                ? options.map
                : null;

        const map = explicitGameMap ?? gameMap;

        // Un mapa visual externo no tiene coordenadas lógicas de GameMap.
        const hasExternalVisualMap =
            options.map != null && !explicitGameMap;

        if (
            manual ||
            !map ||
            options.useGameMap === false ||
            hasExternalVisualMap
        ) {
            this.center.set(
                Number(options.x ?? 0),
                0,
                Number(options.z ?? options.y ?? 0)
            );
            return;
        }

        const leader =
            options.leader ??
            this.engine.SelectedCharacter ??
            this.combatants.find(c => !c.isEnemy);

        const start = {
            x: Number(leader?.x ?? map.spawnX ?? map.w / 2),
            z: Number(leader?.y ?? map.spawnY ?? map.h / 2)
        };

        const allies = this.combatants.filter(c => !c.isEnemy).length;
        const foes = this.combatants.filter(c => c.isEnemy).length;
        const spacing = Number(this.battleOptions.spacing ?? 2.2);

        const halfX = 3.2 + 1.5;
        const halfZ = Math.max(allies, foes, 1) * spacing / 2 + 1;

        const free = this._findOpenCenter(map, start, halfX, halfZ);

        this.center.set(free.x, 0, free.z);
        this.center.y = this._groundY(free.x, free.z);
    }


    /**
     * Busca (en anillos alrededor de `start`) la primera zona sin objetos bloqueantes.
     * @param {{ objects: any; w: number; h: number; }} map
     * @param {{ x: any; z: any; }} start
     * @param {number} halfX
     * @param {number} halfZ
     */
    _findOpenCenter(map, start, halfX, halfZ) {
        const clamp = (/** @type {number} */ v, /** @type {number} */ half, /** @type {number} */ max) => max <= half * 2 ? max / 2 : Math.max(half, Math.min(max - half, v));
        const objects = (map.objects ?? []).filter((/** @type {any} */ o) => o?.blocksMovement && typeof o.occupies === "function");
        const blockedAt = (/** @type {number} */ cx, /** @type {number} */ cz) => {
            if (cx - halfX < 0 || cz - halfZ < 0 || cx + halfX >= map.w || cz + halfZ >= map.h) return true;
            for (let x = Math.floor(cx - halfX); x <= Math.floor(cx + halfX); x++) {
                for (let z = Math.floor(cz - halfZ); z <= Math.floor(cz + halfZ); z++) {
                    for (const o of objects) if (o.occupies(x, z)) return true;
                }
            }
            return false;
        };
        const first = { x: clamp(start.x, halfX, map.w), z: clamp(start.z, halfZ, map.h) };
        try {
            if (!blockedAt(first.x, first.z)) return first;
            for (let radius = 1.5; radius <= 16; radius += 1.5) {
                for (let i = 0; i < 16; i++) {
                    const a = (i / 16) * Math.PI * 2;
                    const cx = clamp(start.x + Math.cos(a) * radius, halfX, map.w);
                    const cz = clamp(start.z + Math.sin(a) * radius, halfZ, map.h);
                    if (!blockedAt(cx, cz)) return { x: cx, z: cz };
                }
            }
        } catch (error) {
            console.warn("[BattleSystem3D] No se pudo buscar una zona libre; se usa la posición del jugador.", error);
        }
        return first;
    }

    /**
     * Altura del terreno caminable en (x, z) del mundo; 0 si no hay.
     * @param {number} x
     * @param {number} z
     */
    _groundY(x, z) {
        try { return Number(this.renderer.getGroundHeight?.(x, z) ?? 0) || 0; } catch { return 0; }
    }

    _positionCombatants() {
        const allies = this.combatants.filter(c => !c.isEnemy);
        const enemies = this.combatants.filter(c => c.isEnemy);
        const spacing = Number(this.battleOptions.spacing ?? 2.2);
        const place = (/** @type {any[]} */ list, /** @type {number} */ side) => list.forEach((c, i) => {
            const row = i - (list.length - 1) / 2;
            const x = this.center.x + side * 3.2;
            const z = this.center.z + row * spacing;
            c._battlePosition = new this.THREE.Vector3(x, this._groundY(x, z), z);
            // Los aliados (x negativa) miran a +X; los enemigos a -X. + giro correctivo del modelo.
            c._battleYaw = (side > 0 ? -Math.PI / 2 : Math.PI / 2) + this._modelOffset(c);
        });
        place(allies, -1);
        place(enemies, 1);
    }

    _placeKeyLight() {
        this._keyLight.position.set(this.center.x - 6, this.center.y + 12, this.center.z + 8);
        this._keyLight.target.position.copy(this.center);
        this._keyLight.target.updateMatrixWorld();
    }

    /**
     * Giro correctivo (`model3d.rotationY`) del modelo, igual que en el mundo.
     * @param {{ model3d: any; }} character
     */
    _modelOffset(character) {
        const raw = character?.model3d;
        return raw && typeof raw === "object" && typeof raw.rotationY === "number" ? raw.rotationY : 0;
    }

    /**
     * Yaw (radianes) para que un modelo mire de `from` a `to`.
     * @param {{ x: number; z: number; }} from
     * @param {{ x: number; z: number; }} to
     * @param {any} character
     */
    _yawTo(from, to, character) {
        return Math.atan2(to.x - from.x, to.z - from.z) + this._modelOffset(character);
    }

    /**
     * Los clips de Mixamo/Blender suelen traer movimiento en la cadera (root motion). Como aquí el
     * desplazamiento lo controla el combate, ese movimiento hace que el modelo se "teletransporte"
     * al repetir el clip ("parpadea y reaparece") o que el golpe se vea doble. Se bloquea X/Z de la
     * cadera/raíz (la altura se conserva) en una COPIA del clip: los clips cacheados del mundo no se tocan.
     * @param {any} instance
     */
    _lockRootMotion(instance) {
        const rootBone = /(^|[^a-z])(hips|pelvis|root|armature)([^a-z]|$)|mixamorig.?hips/i;
        for (const [name, action] of [...instance.actions]) {
            if (/death|die|dead/i.test(name)) continue; // la caída puede desplazar el cuerpo
            const clip = action.getClip?.();
            if (!clip) continue;
            const hit = clip.tracks.some((/** @type {any} */ t) => t.name.endsWith(".position") && rootBone.test(t.name.slice(0, -9)));
            if (!hit) continue;
            const copy = clip.clone();
            for (const track of copy.tracks) {
                if (!track.name.endsWith(".position") || !rootBone.test(track.name.slice(0, -9))) continue;
                const v = track.values;
                for (let i = 0; i + 2 < v.length; i += 3) { v[i] = v[0]; v[i + 2] = v[2]; }
            }
            instance.mixer.uncacheAction(clip, instance.model);
            instance.actions.set(name, instance.mixer.clipAction(copy));
        }
    }

    /**
     * @param {{ model3d: any; Name: any; _battlePosition: any; _battleYaw: any; }} character
     */
    async _createActor(character, token = this._battleToken) {
        const manager = this.renderer.model3d;
        // getModel3DConfig() incluye el rig procedural (si no hay GLB) y la altura
        // del personaje; normalizar character.model3d crudo la omitiría.
        const config = manager.normalizeConfig(character.getModel3DConfig?.() ?? character.model3d);
        if (!config?.url) {
            this._emit("onMissingModel", { character, reason: "missing-model3d-url" });
            return null;
        }
        let instance;
        try {
            // Mismo criterio que el mundo abierto: altura explícita del modelo >
            // altura del personaje (1.8 mujeres / 2 hombres / custom) > opción de
            // batalla > 1.8. Antes se usaba siempre 1.8 y hombres y mujeres
            // se veían del mismo tamaño.
            const height = config.height ?? character.height ?? character.Height ?? this.battleOptions.characterHeight ?? 1.8;
            instance = await manager.create(character, { height });
        } catch (error) {
            console.warn(`[BattleSystem3D] No se pudo cargar el modelo de ${character?.Name}:`, error);
            this._emit("onMissingModel", { character, reason: "load-failed", error });
            return null;
        }
        if (!this.isActive || token !== this._battleToken) { instance.dispose(); return null; }
        // Nunca dos instancias para el mismo personaje (la vieja quedaría como fantasma estático).
        const previous = this.actors.get(character);
        if (previous) previous.dispose();
        if (this.battleOptions.lockRootMotion !== false) {
            try { this._lockRootMotion(instance); } catch (e) { console.warn("[BattleSystem3D] lockRootMotion:", e); }
        }
        instance.root.position.copy(character._battlePosition);
        instance.root.rotation.y = character._battleYaw;
        instance.root.userData.battleCharacter = character;
        // Zona de clic invisible (más fiable que rayar contra mallas con esqueleto).
        {
            const T = this.THREE;
            const h = instance.height ?? 1.8;
            const radius = Math.max(0.5, h * 0.25);
            const proxy = new T.Mesh(new T.CylinderGeometry(radius, radius, h, 12), new T.MeshBasicMaterial({ visible: false }));
            proxy.position.y = h / 2;
            proxy.userData.battleHit = character;
            instance.root.add(proxy);
            this._hitProxies.get(character)?.geometry?.dispose?.();
            this._hitProxies.set(character, proxy);
        }
        this.group.add(instance.root);
        this.actors.set(character, instance);
        this._setActorState(character, isDead(character) ? "death" : "battle");
        return instance;
    }

    // ------------------------------------------------------------------ turnos

    calculateTurnOrder() {
        this.turnOrder = this.combatants
            .filter(c => !isDead(c))
            .sort((a, b) => Number(b.Stats.speed) - Number(a.Stats.speed));
        return this.turnOrder;
    }

    /** Siguiente combatiente vivo de la ronda (los muertos en mitad de ronda se saltan). */
    _nextActor() {
        for (let guard = 0; guard < this.combatants.length + 2; guard++) {
            if (!this._roundQueue.length) this._roundQueue = this.calculateTurnOrder().slice();
            if (!this._roundQueue.length) return null;
            const next = this._roundQueue.shift();
            if (!isDead(next)) return next;
        }
        return null;
    }

    startNextTurn() {
        if (!this.isActive || this.pendingAction || this._result) return;
        if (!this._checkBattleEnd()) return;
        const actor = this._nextActor();
        if (!actor) return;
        this.currentCombatant = actor;
        this.currentTurnIndex = this.turnOrder.indexOf(actor);
        this.phase = actor.isEnemy ? "enemy-turn" : "player-turn";
        // Cada turno empieza sin objetivo: el de ataques anteriores (incluidos los de los enemigos)
        // NO se hereda. Era el bug por el que el aliado acababa golpeándose a sí mismo.
        this._clearTargeting();
        this.selectedTarget = null;
        this._snapToHome(actor);
        this._setActorState(actor, "battle");
        this._log(`Turno de ${actor.Name ?? "Combatiente"}`);
        this._emit("onTurn", { actor, turnOrder: this.turnOrder, index: this.currentTurnIndex });

        // Tercera persona sin tocar por el usuario: acompaña al combatiente activo.
        if (this.cameraPreset === "third" && !this.camera.userControlled) {
            this.camera.moveTo(this._computeCameraPose("third"), { mode: "third" });
        }

        if (actor.isEnemy) {
            this._enemyThink = { actor, delay: ENEMY_THINK_TIME };
            this._renderInteractionMenu();
        } else {
            const detail = {
                actor, skills: actor.Skills,
                targets: this.combatants.filter(c => c.isEnemy && !isDead(c)),
                allies: this.combatants.filter(c => !c.isEnemy && !isDead(c))
            };
            this._emit("onPlayerTurn", detail);
            this._renderInteractionMenu(detail);
        }
    }

    /**
     * Deja al combatiente exactamente en su sitio y orientación de formación (sin deriva entre turnos).
     * @param {{ _battlePosition: any; _battleYaw: any; }} character
     */
    _snapToHome(character) {
        const root = this.actors.get(character)?.root;
        if (!root || !character._battlePosition) return;
        root.position.copy(character._battlePosition);
        root.rotation.y = character._battleYaw;
    }

    /**
     * @param {CharacterModel} actor
     */
    _runEnemyTurn(actor) {
        const ready = actor.Skills.filter((/** @type {any} */ s) => !(s.actualCooldown > 0));
        // Cura solo si algún compañero está por debajo del 50 % de vida y existe una skill de soporte; si no, ataca.
        const supportSkill = actor.Skills.filter( skill => skill.skillType == SKILL_SUPPORT)
        let hurt = []
        if (supportSkill.length > 0) {
            hurt = this._poolFor(actor,supportSkill[0]).filter(c => c.Stats.hp / Math.max(1, c.Stats.maxHp) < 0.5);
        }
       
        const skill = (hurt.length ? ready.find((/** @type {any} */ s) => this._isSupport(s)) : null)
            ?? ready.find((/** @type {any} */ s) => !this._isSupport(s)) ?? actor.Skills[0];
        const pool = skill ? this._poolFor(actor, skill) : [];
        if (!skill || !pool.length) { this.endTurn(); return; }
        const need = this._requiredTargets(skill, pool);
        const ordered = this._isSupport(skill)
            ? [...pool].sort((a, b) => a.Stats.hp / Math.max(1, a.Stats.maxHp) - b.Stats.hp / Math.max(1, b.Stats.maxHp))
            : [...pool].sort(() => Math.random() - 0.5);
        if (!this.useSkill(actor, skill, ordered.slice(0, need))) this.endTurn();
    }

    endTurn() {
        if (!this.isActive) return;
        // Una acción en curso (correr, golpear, volver) no se puede cortar desde fuera: si algún
        // código externo llamaba endTurn() tras useSkill(), el aliado se quedaba a medias y el
        // siguiente turno arrancaba desde una posición/orientación equivocada.
        if (this.pendingAction) return;
        for (const skill of this.currentCombatant?.Skills ?? []) {
            if (typeof skill.reduceCooldDown === "function") skill.reduceCooldDown();
        }
        this.startNextTurn();
    }

    // ----------------------------------------------------------------- acciones

    /**
     * @param {SkillModel} skill
     */
    _isMelee(skill) {
        return skill.skillType === "MELE" || skill.skillType === "melee" || skill.isMelee === true;
    }

    /**
     * SUPPORT: solo afecta a aliados del usuario (curas, buffs). Cualquier otro tipo ataca a enemigos.
     * @param {SkillModel} skill
     */
    _isSupport(skill) {
        return String(skill?.skillType ?? "").toUpperCase() === SKILL_SUPPORT;
    }

    /**
     * `numberTargets` negativo (-1) = habilidad en área: se señala a uno y afecta a todo el grupo válido.
     * @param {{ numberTargets: any; }} skill
     */
    _isAreaSkill(skill) {
        return Number(skill?.numberTargets) < 0;
    }

    /**
     * Combatientes vivos que la habilidad puede alcanzar: SUPPORT → aliados (incluido el usuario); resto → enemigos.
     * @param {{ isEnemy: any; }} user
     * @param {SkillModel} skill
     */
    _poolFor(user, skill) {
        const support = this._isSupport(skill);
        return this.combatants.filter(c => !isDead(c) && (support ? c.isEnemy === user.isEnemy : c.isEnemy !== user.isEnemy));
    }

    /**
     * Cuántos objetivos hay que marcar: `numberTargets` limitado a los que existen
     * (75 con dos enemigos = 2). En área basta con señalar uno.
     * @param {{ numberTargets: any; }} skill
     * @param {string | any[]} pool
     */
    _requiredTargets(skill, pool) {
        if (!pool.length) return 0;
        if (this._isAreaSkill(skill)) return 1;
        const n = Math.floor(Number(skill?.numberTargets ?? 1)) || 1;
        return Math.min(Math.max(1, n), pool.length);
    }

    /**
     * Estado/clip 3D de la habilidad: `animationState` (override) > `Animation3DName`
     * (SkillModel) > "attack". Las de soporte prueban antes support/cast/heal si el modelo los tiene.
     * Si el GLB no trae ese clip se intenta "attack".
     * @param {{ animationState: any; Animation3DName: any; }} skill
     * @param {{ hasState: (arg0: string) => unknown; }} actor
     */
    _resolveSkillState(skill, actor) {
        let wanted = skill.animationState ?? skill.Animation3DName ?? "attack";
        if (actor && this._isSupport(skill) && !skill.animationState && wanted === "attack") {
            wanted = ["support", "cast", "heal", "buff"].find(s => actor.hasState(s)) ?? "attack";
        }
        if (!actor || actor.hasState(wanted)) return wanted;
        return actor.hasState("attack") ? "attack" : wanted;
    }

    /**
     * Ejecuta una habilidad. `target` puede ser un combatiente o una lista (la selección hecha por el
     * jugador). Los objetivos se validan contra el pool de la habilidad (SUPPORT→aliados, resto→enemigos).
     * Con un solo objetivo y `numberTargets > 1` se completa automáticamente (IA / llamadas externas).
     * @param {CharacterModel} user
     * @param {SkillModel} skill
     * @param {any[]} target
     */
    useSkill(user, skill, target) {
        if (!this.isActive || this._result || this.pendingAction || user !== this.currentCombatant || !skill || !target) return false;
        if (skill.actualCooldown > 0) return false;
        const pool = this._poolFor(user, skill);
        if (!pool.length) return false;
        const given = (Array.isArray(target) ? target : [target]).filter((c, i, list) => pool.includes(c) && list.indexOf(c) === i);
        if (!given.length) return false;

        /**
         * @type {any[]}
         */
        let targets;
        if (this._isAreaSkill(skill)) {
            targets = [...given, ...pool.filter(c => !given.includes(c))];
        } else {
            const need = this._requiredTargets(skill, pool);
            targets = [...given];
            if (targets.length < need) targets.push(...pool.filter(c => !targets.includes(c)).slice(0, need - targets.length));
            targets = targets.slice(0, need);
        }
        const support = this._isSupport(skill);
        const primary = targets[0];
        this._clearTargeting();
        this.phase = "action";
        this._enemyThink = null;

        const actor = this.actors.get(user) ?? null;
        // Hacia quién se orienta/corre: el primero que no sea el propio usuario.
        const faceTarget = targets.find(c => c !== user) ?? null;
        const targetActor = faceTarget ? this.actors.get(faceTarget) ?? null : null;
        const stateName = this._resolveSkillState(skill, actor);
        const melee = this._isMelee(skill) && !support && !!faceTarget;
        const clipDuration = actor?.getStateDuration(stateName) ?? 0;
        const attackDuration = Number(skill.animationDuration ?? (clipDuration > 0 ? clipDuration : 0.8));
        // Multi-hit: el daño se divide en `hits` impactos que aparecen cada attackDuration/hits segundos.
        const hits = Math.max(1, Math.floor(Number(skill.hits ?? 1)) || 1);

        this.pendingAction = {
            user, skill, targets, target: faceTarget ?? primary, actor, targetActor, stateName, melee, support,
            phase: melee ? "approach" : "attack",
            elapsed: 0, attackElapsed: 0, recoverElapsed: 0,
            attackDuration: Math.max(0.2, attackDuration),
            hitAt: Math.min(0.95, Math.max(0.05, Number(skill.hitTime ?? 0.5))),
            hits, hitsDone: 0, hitInterval: Math.max(0.05, attackDuration / hits), hitTotals: [],
            applied: false, attackStarted: false,
            home: (user._battlePosition ?? actor?.root.position ?? new this.THREE.Vector3()).clone()
        };
        if (melee) this._setActorState(user, "run");
        this._log(`${user.Name ?? "Combatiente"} usa ${skill.name ?? "un ataque"}.`);
        this._emit("onAction", { user, skill, targets });
        this._renderInteractionMenu();
        return true;
    }

    /** @param {number} dt */
    _updateAction(dt) {
        const a = this.pendingAction;
        if (!a) return;
        const root = a.actor?.root;
        const targetPos = a.targetActor?.root.position ?? a.target._battlePosition;
        a.elapsed += dt;

        const face = (/** @type {any} */ to) => {
            // Sin orientarse hacia sí mismo (curas propias): evitaría un giro brusco a yaw 0.
            if (root && Math.hypot(to.x - root.position.x, to.z - root.position.z) > 0.05) root.rotation.y = this._yawTo(root.position, to, a.user);
        };
        /** Avanza `root` hacia `to`; devuelve la distancia que queda (sin recorrer). */
        const runToward = (/** @type {any} */ to, /** @type {number} */ stopDistance) => {
            const dx = to.x - root.position.x, dz = to.z - root.position.z;
            const dist = Math.hypot(dx, dz);
            const remaining = dist - stopDistance;
            if (remaining > 0.02 && dist > 1e-6) {
                const step = Math.min(RUN_SPEED * dt, remaining);
                root.position.x += (dx / dist) * step;
                root.position.z += (dz / dist) * step;
                root.position.y = this._groundY(root.position.x, root.position.z);
            }
            return Math.max(0, remaining - Math.min(RUN_SPEED * dt, Math.max(0, remaining)));
        };
        const beginAttack = () => {
            a.phase = "attack";
            a.attackStarted = true;
            if (root && targetPos) face(targetPos);
            this._setActorState(a.user, a.stateName);
        };

        switch (a.phase) {
            case "approach": {
                if (!root || !targetPos) { beginAttack(); break; }
                face(targetPos);
                const left = runToward(targetPos, MELEE_STOP_DISTANCE);
                // Seguridad: si algo bloquea la carrera no se queda corriendo para siempre.
                if (left <= 0.02 || a.elapsed > 5) beginAttack();
                break;
            }
            case "attack": {
                if (!a.attackStarted) beginAttack();
                a.attackElapsed += dt;
                if (root && targetPos) face(targetPos);
                // El primer golpe cae en attackDuration*hitAt (como antes); cada golpe
                // siguiente aparece cada hitInterval = attackDuration/hits.
                const firstHitAt = a.attackDuration * a.hitAt;
                if (a.hitsDone < a.hits && a.attackElapsed >= firstHitAt + a.hitsDone * a.hitInterval) this._applyDamage(a);
                const lastHitAt = firstHitAt + (a.hits - 1) * a.hitInterval;
                if (a.hitsDone >= a.hits && a.attackElapsed >= Math.max(a.attackDuration, lastHitAt)) {
                    if (a.melee && root) {
                        a.phase = "return";
                        this._setActorState(a.user, "walk");
                    } else {
                        a.phase = "recover";
                        this._setActorState(a.user, "battle");
                    }
                }
                break;
            }
            case "return": {
                if (!root) { a.phase = "recover"; break; }
                face(a.home);
                const left = runToward(a.home, 0);
                if (left <= 0.02 || a.elapsed > 8) {
                    root.position.copy(a.home);
                    root.rotation.y = a.user._battleYaw;
                    this._setActorState(a.user, "battle");
                    a.phase = "recover";
                }
                break;
            }
            case "recover": {
                a.recoverElapsed += dt;
                if (root) root.rotation.y = a.user._battleYaw;
                if (a.recoverElapsed >= 0.3) this._finishAction();
                break;
            }
        }
    }

    _finishAction() {
        const a = this.pendingAction;
        this.pendingAction = null;
        if (a) this._snapToHome(a.user);
        if (a && !isDead(a.user)) this._setActorState(a.user, "battle");
        if (this._checkBattleEnd()) this.endTurn();
    }

    /**
     * Habilidades SUPPORT: `skill.SupportSkill(...targets)` modifica a los aliados (curas, buffs).
     * La vida se limita a `maxHp` y se muestra el número de curación real sobre cada aliado.
     * @param {{ applied?: any; user?: any; skill?: any; targets?: any; }} action
     */
    _applySupport(action) {
        const { user, skill, targets } = action;
        action.applied = true;
        if (Number(skill.actualCooldown ?? 0) > 0) return;
        const before = new Map(targets.map((/** @type {any} */ t) => [t, Number(t.Stats.hp)]));
        try {
            if (typeof skill.SupportSkill === "function") skill.SupportSkill(...targets);
            else this._log(`${skill.name ?? "La habilidad"} no define SupportSkill.`);
        } catch (error) {
            this._log(`No se pudo ejecutar ${skill.name ?? "la habilidad"}: ${error.message}`);
            return;
        }
        skill.actualCooldown = Number(skill.cooldown ?? 0);
        for (const target of targets) {
            target.Stats.hp = Math.min(Number(target.Stats.maxHp ?? target.Stats.hp), Number(target.Stats.hp));
            const amount = target.Stats.hp - (before.get(target) ?? target.Stats.hp);
            if (amount > 0) {
                this._spawnImpact(target, amount, false, "heal");
                this._log(`${user.Name ?? "Combatiente"} usa ${skill.name ?? "una habilidad"} sobre ${target.Name ?? "aliado"}: +${amount} de vida.`);
            }
            this._emit("onSupport", { user, target, skill, amount, hp: target.Stats.hp });
        }
        this._renderInteractionMenu();
    }

    /**
     * Aplica UN golpe de la habilidad a todos los objetivos. Con `hits > 1` el daño total
     * (calculado una sola vez en el primer golpe) se reparte en trozos enteros que suman el total;
     * cada llamada muestra un impacto con su número.
     * @param {{ user?: any; skill?: any; targets?: any; target?: any; actor?: any; targetActor?: any; stateName?: any; melee?: boolean; support?: any; phase?: string; elapsed?: number; attackElapsed?: number; recoverElapsed?: number; attackDuration?: number; hitAt?: number; hits?: number; hitsDone?: number; hitInterval?: number; hitTotals?: any[]; applied?: any; attackStarted?: boolean; home?: any; }} action
     */
    _applyDamage(action) {
        // Soporte: se aplica una sola vez (no reparte daño) y se cierran los hits de una.
        if (action.support) {
            action.hitsDone = action.hits ?? 1;
            return this._applySupport(action);
        }
        const { user, skill, targets } = action;
        const hits = Math.max(1, Number(action.hits ?? 1));
        const hitIndex = action.hitsDone;
        const isLastHit = hitIndex + 1 >= hits;
        targets.forEach((/** @type {any} */ target, /** @type {number} */ index) => {
            if (isDead(target)) return;
            // El daño total se calcula UNA vez (en el primer golpe); los siguientes hits solo lo reparten.
            let total = Number(action.hitTotals[index] ?? 0);
            if (hitIndex === 0) {
                try {
                    // `excute` aplica el cooldown de la habilidad: solo se llama una vez; el resto de
                    // objetivos usan la fórmula directa para que no reciban 0 por el cooldown.
                    if (index > 0 && typeof skill.calculateDamage === "function") total = Number(skill.calculateDamage(user, target) || 0);
                    else if (typeof skill.excute === "function") total = Number(skill.excute(user, target) || 0);
                    else if (typeof skill.execute === "function") total = Number(skill.execute(user, target) || 0);
                    else total = Math.max(1, Number(user.Stats.strength || 1));
                } catch (error) {
                    this._log(`No se pudo ejecutar ${skill.name ?? "la habilidad"}: ${error.message}`);
                    return;
                }
                action.hitTotals[index] = total;
            }
            if (total <= 0) return;
            // Trozo entero de este golpe: la suma de todos los trozos es exactamente el total.
            const chunk = Math.round(total * (hitIndex + 1) / hits) - Math.round(total * hitIndex / hits);
            if (chunk <= 0) return;
            target.Stats.hp = Math.max(0, target.Stats.hp - chunk);
            this._spawnImpact(target, chunk, target.Stats.hp <= 0);
            if (isLastHit) {
                this._log(`${user.Name ?? "Combatiente"} usa ${skill.name ?? "una habilidad"} contra ${target.Name ?? "objetivo"}: ${total} de daño${hits > 1 ? ` en ${hits} golpes` : ""}.`);
            }
            if (target.Stats.hp <= 0) {
                target.BattleState = "death";
                this._setActorState(target, "death");
                this._log(`${target.Name ?? "Combatiente"} ha sido derrotado.`);
            } else {
                // Reacción al golpe solo si el modelo tiene un clip propio (si no, sigue en "battle").
                const inst = this.actors.get(target);
                if (inst?.hasState("hit")) {
                    this._setActorState(target, "hit");
                    this._reactions.push({ character: target, t: Math.max(0.35, inst.getStateDuration("hit")) });
                }
            }
            this._emit("onDamage", { user, target, skill, damage: chunk, hp: target.Stats.hp });
        });
        action.hitsDone++;
        this._renderInteractionMenu();
    }

    // ------------------------------------------------------------ efectos de impacto

    /** Textura radial suave (destello del golpe). */
    _getFlashTexture() {
        if (this._flashTexture) return this._flashTexture;
        const flashCanvas = document.createElement("canvas");
        flashCanvas.width = flashCanvas.height = 128;
        const g = flashCanvas.getContext("2d");
        const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
        grad.addColorStop(0, "rgba(255,255,255,1)");
        grad.addColorStop(0.25, "rgba(255,220,150,0.85)");
        grad.addColorStop(1, "rgba(255,120,40,0)");
        g.fillStyle = grad;
        g.fillRect(0, 0, 128, 128);
        this._flashTexture = new this.THREE.CanvasTexture(flashCanvas);
        return this._flashTexture;
    }

    /**
     * Sprite con el número de daño.
     * @param {string} text
     * @param {string | CanvasGradient | CanvasPattern} color
     */
    _makeDamageSprite(text, color) {
        const T = this.THREE;
        const damageCanvas = document.createElement("canvas");
        damageCanvas.width = 256; damageCanvas.height = 128;
        const g = damageCanvas.getContext("2d");
        g.font = "900 88px system-ui, Arial, sans-serif";
        g.textAlign = "center"; g.textBaseline = "middle";
        g.lineJoin = "round";
        g.lineWidth = 14; g.strokeStyle = "rgba(20,0,0,0.95)";
        g.strokeText(text, 128, 66);
        g.fillStyle = color;
        g.fillText(text, 128, 66);
        const texture = new T.CanvasTexture(damageCanvas);
        texture.colorSpace = T.SRGBColorSpace ?? texture.colorSpace;
        const material = new T.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false });
        const sprite = new T.Sprite(material);
        sprite.renderOrder = 1000;
        return sprite;
    }

    /**
     * Clona (una vez) los materiales del actor para poder teñirlos sin afectar a otros modelos.
     * @param {{ _battleFlash: any[]; model: { traverse: (arg0: (o: any) => void) => void; }; }} instance
     */
    _prepareFlash(instance) {
        if (instance._battleFlash) return instance._battleFlash;
        /**
         * @type {{ mat: any; color: any; intensity: any; }[]}
         */
        const list = [];
        instance.model.traverse((/** @type {any} */ o) => {
            if (!o.isMesh) return;
            const own = (/** @type {any} */ m) => {
                if (!m || !m.emissive) return m;
                const clone = m.clone();
                list.push({ mat: clone, color: clone.emissive.clone(), intensity: clone.emissiveIntensity ?? 1 });
                return clone;
            };
            o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material);
        });
        instance._battleFlash = list;
        return list;
    }

    /**
     * Impacto visible sobre el objetivo: destello, chispas, parpadeo rojo, sacudida y daño flotante.
     * @param {any} target
     * @param {number} damage
     * @param {boolean} killed
     * @param {"damage"|"heal"} [kind]
     */
    _spawnImpact(target, damage, killed, kind = "damage") {
        if (typeof document === "undefined") return;
        try {
            const T = this.THREE;
            const heal = kind === "heal";
            const instance = this.actors.get(target);
            const base = (instance?.root.position ?? target._battlePosition)?.clone();
            if (!base) return;
            const h = instance?.height ?? 1.6;
            const point = base.clone(); point.y += h * 0.6;
            const group = new T.Group();
            group.position.copy(point);
            this.group.add(group);

            // Destello additivo.
            const flashMat = new T.SpriteMaterial({ map: this._getFlashTexture(), transparent: true, depthTest: false, depthWrite: false, blending: T.AdditiveBlending, color: heal ? 0x7dffb0 : 0xffffff });
            const flash = new T.Sprite(flashMat);
            flash.renderOrder = 999;
            group.add(flash);

            // Chispas.
            const sparkGeo = new T.SphereGeometry(0.045 * Math.max(0.8, h / 1.6), 6, 6);
            /**
             * @type {{ mesh: any; mat: any; v: any; }[]}
             */
            const sparks = [];
            const count = killed ? 18 : 12;
            for (let i = 0; i < count; i++) {
                const mat = new T.MeshBasicMaterial({ color: heal ? (i % 2 ? 0xb8ffd0 : 0x38e07a) : (i % 2 ? 0xffd27a : 0xff6a3c), transparent: true, depthTest: false });
                const mesh = new T.Mesh(sparkGeo, mat);
                mesh.renderOrder = 998;
                const a = Math.random() * Math.PI * 2, up = 0.3 + Math.random() * 0.9, sp = 1.6 + Math.random() * 2.2;
                sparks.push({ mesh, mat, v: new T.Vector3(Math.cos(a) * sp * (heal ? 0.45 : 1), up * sp * (heal ? 1.1 : 1), Math.sin(a) * sp * (heal ? 0.45 : 1)) });
                group.add(mesh);
            }

            // Número de daño (sube y se desvanece).
            const sprite = this._makeDamageSprite(heal ? `+${Math.round(damage)}` : `-${Math.round(damage)}`, heal ? "#8dffb4" : killed ? "#ff4d4d" : "#fff1c2");
            sprite.position.set(0, h * 0.5, 0);
            group.add(sprite);
            const spriteScale = Math.max(1, h / 1.8);

            // Parpadeo rojo + sacudida del modelo.
            const flashList = instance ? this._prepareFlash(instance) : [];
            const baseX = instance ? instance.model.position.x : 0;
            const baseZ = instance ? instance.model.position.z : 0;

            let t = 0;
            const FLASH = 0.22, SPARKS = 0.55, TEXT = 1.15;
            const fx = {
                update: (/** @type {number} */ dt) => {
                    t += dt;
                    // destello
                    const fk = Math.min(1, t / 0.2);
                    flash.scale.setScalar((0.5 + fk * 1.6) * spriteScale);
                    flashMat.opacity = Math.max(0, 1 - fk);
                    // chispas con gravedad
                    const sk = Math.min(1, t / SPARKS);
                    for (const s of sparks) {
                        s.v.y -= (heal ? 2.5 : 9) * dt;
                        s.mesh.position.addScaledVector(s.v, dt);
                        s.mat.opacity = 1 - sk;
                    }
                    // número
                    const tk = Math.min(1, t / TEXT);
                    const pop = t < 0.15 ? 0.4 + (t / 0.15) * 0.95 : 1.35 - Math.min(0.35, (t - 0.15) * 2);
                    sprite.scale.set(1.5 * pop * spriteScale, 0.75 * pop * spriteScale, 1);
                    sprite.position.y = h * 0.5 + tk * 0.9 * spriteScale;
                    sprite.material.opacity = tk < 0.6 ? 1 : Math.max(0, 1 - (tk - 0.6) / 0.4);
                    // parpadeo rojo y sacudida
                    const hk = Math.max(0, 1 - t / FLASH);
                    for (const f of flashList) {
                        if (heal) f.mat.emissive.setRGB(f.color.r + hk * 0.1, f.color.g + hk * 0.7, f.color.b + hk * 0.25);
                        else f.mat.emissive.setRGB(f.color.r + hk, f.color.g + hk * 0.08, f.color.b + hk * 0.08);
                        f.mat.emissiveIntensity = f.intensity + hk * 0.8;
                    }
                    if (instance && !instance.disposed && !heal) {
                        const shake = hk * 0.07;
                        instance.model.position.x = baseX + Math.sin(t * 70) * shake;
                        instance.model.position.z = baseZ + Math.cos(t * 83) * shake * 0.6;
                    }
                    return t < TEXT;
                },
                dispose: () => {
                    group.removeFromParent();
                    flashMat.dispose();
                    sparkGeo.dispose();
                    for (const s of sparks) s.mat.dispose();
                    sprite.material.map?.dispose();
                    sprite.material.dispose();
                    for (const f of flashList) {
                        f.mat.emissive.copy(f.color);
                        f.mat.emissiveIntensity = f.intensity;
                    }
                    if (instance && !instance.disposed) { instance.model.position.x = baseX; instance.model.position.z = baseZ; }
                }
            };
            this._fx.push(fx);
        } catch (error) {
            console.warn("[BattleSystem3D] No se pudo mostrar el impacto:", error);
        }
    }

    /** @param {number} dt */
    _updateFx(dt) {
        if (!this._fx.length) return;
        this._fx = this._fx.filter(fx => {
            if (fx.update(dt)) return true;
            fx.dispose();
            return false;
        });
    }

    _checkBattleEnd() {
        if (this._result) return false;
        const allies = this.combatants.some(c => !c.isEnemy && !isDead(c));
        const enemies = this.combatants.some(c => c.isEnemy && !isDead(c));
        if (allies && enemies) return true;
        const result = allies ? "victory" : enemies ? "defeat" : "draw";
        this._result = result;
        this.phase = result;
        this._enemyThink = null;
        this._log(result === "victory" ? "¡Victoria!" : result === "defeat" ? "Derrota." : "Empate.");
        if (result === "victory") {
            for (const c of this.combatants) {
                if (!c.isEnemy && !isDead(c) && this.actors.get(c)?.hasState("victory")) this._setActorState(c, "victory");
            }
        }
        this._emit("onEnd", { result, combatants: this.combatants });
        // Se deja ver la animación de muerte antes de volver al mapa.
        if (this.battleOptions.autoClose !== false) this._endTimer = END_DELAY;
        return false;
    }

    /**
     * @param {any} character
     * @param {string} state
     */
    _setActorState(character, state) {
        character.BattleState = state;
        const instance = this.actors.get(character);
        if (!instance) return;
        const loop = LOOPING_STATES.has(state);
        instance.setState(state, { loop, restart: !loop && state !== "death" });
    }

    // --------------------------------------------------------------------- cámara

    /**
     * Calcula la pose (focus, yaw, pitch, distance, fov) de un preset para el estado actual.
     * @param {string} preset
     */
    _computeCameraPose(preset) {
        const T = this.THREE;
        const deg = T.MathUtils.degToRad;
        const alive = this.combatants.filter(c => !isDead(c) && c._battlePosition);
        const all = this.combatants.filter(c => c._battlePosition);
        const center = this.center.clone().add(new T.Vector3(0, 0.8, 0));
        // Radio del campo: para encuadrar a todos en isométrica/cenital.
        let radius = 4;
        for (const c of all) radius = Math.max(radius, Math.hypot(c._battlePosition.x - this.center.x, c._battlePosition.z - this.center.z));

        if (preset === "isometric") {
            return { focus: center, yaw: deg(-45), pitch: deg(35.264), distance: Math.max(14, radius * 3.4), fov: 35 };
        }
        if (preset === "topdown") {
            return { focus: center, yaw: 0, pitch: deg(87), distance: Math.max(14, radius * 3.2), fov: 45 };
        }
        // Tercera persona: detrás del combiente activo, mirando hacia el bando contrario.
        const actor = this.currentCombatant && !isDead(this.currentCombatant) && this.currentCombatant._battlePosition
            ? this.currentCombatant
            : (alive.find(c => !c.isEnemy) ?? alive[0] ?? all[0]);
        if (!actor?._battlePosition) {
            return { focus: center, yaw: deg(-20), pitch: deg(20), distance: 9, fov: 55 };
        }
        const opponents = alive.filter(c => c.isEnemy !== actor.isEnemy);
        const aim = new T.Vector3();
        if (opponents.length) {
            for (const o of opponents) aim.add(o._battlePosition);
            aim.multiplyScalar(1 / opponents.length);
        } else {
            aim.copy(this.center);
        }
        const dir = new T.Vector3(aim.x - actor._battlePosition.x, 0, aim.z - actor._battlePosition.z);
        if (dir.lengthSq() < 1e-6) dir.set(actor.isEnemy ? -1 : 1, 0, 0);
        dir.normalize();
        const focus = actor._battlePosition.clone().addScaledVector(dir, 3).add(new T.Vector3(0, 1.3, 0));
        return { focus, yaw: Math.atan2(-dir.x, -dir.z), pitch: deg(16), distance: 6.5, fov: 55 };
    }

    /**
     * Reinicia la cámara a un preset. NO la fija: el usuario puede seguir rotando,
     * inclinando y haciendo zoom libremente después.
     * @param {"third"|"isometric"|"topdown"} name
     * @param {{instant?: boolean}} [options]
     */
    setCameraPreset(name, options = {}) {
        if (!BATTLE_CAMERA_PRESETS[name]) return false;
        this.cameraPreset = name;
        this.camera.moveTo(this._computeCameraPose(name), { mode: name, instant: options.instant });
        this._updateCameraUI();
        return true;
    }

    /**
     * @param {number} yaw
     */
    rotateCamera(yaw, pitch = 0) { this.camera.rotate(yaw, pitch); }
    /**
     * @param {number} factor
     */
    zoomCamera(factor) { this.camera.zoom(factor); }

    _createCameraControls() {
        const host = this.engine.canvas?.parentElement ?? this.engine.canvas;
        if (!host || typeof document === "undefined") return;
        const root = document.createElement("div");
        root.dataset.battleCamera = "true";
        root.style.cssText = "position:absolute;z-index:20;top:16px;right:16px;display:flex;flex-direction:column;gap:6px;align-items:flex-end;font:13px system-ui;color:#fff;pointer-events:none";
        const row = document.createElement("div");
        row.style.cssText = "display:flex;gap:6px;padding:6px;border:1px solid #ffffff55;border-radius:10px;background:#10131bea;pointer-events:auto";
        for (const [id, info] of Object.entries(BATTLE_CAMERA_PRESETS)) {
            const b = document.createElement("button");
            b.type = "button";
            b.dataset.preset = id;
            b.title = `${info.label} (tecla ${info.key})`;
            b.textContent = `${info.key} · ${info.label}`;
            b.style.cssText = "border:1px solid transparent;border-radius:7px;padding:6px 10px;background:#334155;color:#fff;cursor:pointer;font:inherit";
            b.addEventListener("click", () => { this.setCameraPreset(/** @type {any} */(id)); b.blur(); });
            row.appendChild(b);
        }
        const hint = document.createElement("div");
        hint.style.cssText = "padding:4px 8px;border-radius:8px;background:#10131bb0;color:#cbd5e1;font-size:11px;text-align:right";
        hint.textContent = "Clic der.: rotar · Rueda / +/-: zoom · Flechas, Z/C, R/F: mover cámara";
        root.append(row, hint);
        if (getComputedStyle(host).position === "static") host.style.position = "relative";
        host.appendChild(root);
        this._cameraUI = root;
        this._updateCameraUI();
    }

    _updateCameraUI() {
        const root = this._cameraUI;
        if (!root) return;
        this._uiUserControlled = this.camera.userControlled;
        for (const b of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll("button[data-preset]"))) {
            const current = b.dataset.preset === this.cameraPreset;
            b.style.background = current && !this.camera.userControlled ? "#2563eb" : "#334155";
            b.style.borderColor = current ? "#93c5fd" : "transparent";
        }
    }

    // ------------------------------------------------------------------------- UI

    _createInteractionMenu() {
        const host = this.engine.canvas?.parentElement ?? this.engine.canvas;
        if (!host || typeof document === "undefined") return;
        if (getComputedStyle(host).position === "static") host.style.position = "relative";
        this._menu?.destroy();
        this._menu = new BattleMenu3D(this, host);
    }

    _renderInteractionMenu(detail = {}) {
        this._menu?.render(detail);
    }

    /**
     * @param {string} message
     */
    _log(message) {
        this.log.push(message);
        this._emit("onLog", { message, log: this.log });
        this._renderInteractionMenu();
    }

    /**
     * @param {string} name
     * @param {{ combatants?: any[]; character?: any; reason?: string; error?: unknown; actor?: any; turnOrder?: CharacterModel[]; index?: number; skills?: any; targets?: any[]; allies?: any[]; user?: any; skill?: any; target?: any; amount?: number; hp?: any; damage?: number; result?: string; message?: any; log?: any[]; pool?: any[]; need?: number; }} detail
     */
    _emit(name, detail) {
        const callback = this.battleOptions?.[name];
        if (typeof callback === "function") callback(detail, this);
        this.engine.view?.dispatchEvent?.(new CustomEvent(`battle3d:${name.slice(2).toLowerCase()}`, { detail }));
    }

    // ------------------------------------------------------------------ targeteo

    /**
     * El jugador eligió una habilidad: empieza la selección de objetivos. Se dispara sola al
     * completar `numberTargets` (o todos los válidos si hay menos). En área basta señalar uno.
     * @param {SkillModel} skill
     */
    beginTargeting(skill, user = this.currentCombatant) {
        if (!this.isActive || this._result || this.pendingAction || this.phase !== "player-turn") return false;
        if (!user || user !== this.currentCombatant || user.isEnemy || !skill) return false;
        if (Number(skill.actualCooldown ?? 0) > 0) return false;
        const pool = this._poolFor(user, skill);
        const need = this._requiredTargets(skill, pool);
        if (!need) return false;
        this._clearTargeting();
        this.selectedTarget = null;
        this._targeting = { user, skill, pool, need, area: this._isAreaSkill(skill), picked: [] };
        this._showMarkers();
        this._emit("onTargeting", { user, skill, pool, need });
        this._renderInteractionMenu();
        return true;
    }

    /**
     * Marca o desmarca un objetivo; al completar la selección lanza la habilidad.
     * @param {any} character
     */
    toggleTarget(character) {
        const t = this._targeting;
        if (!t || !t.pool.includes(character) || isDead(character)) return false;
        const index = t.picked.indexOf(character);
        if (index >= 0) t.picked.splice(index, 1);
        else {
            t.picked.push(character);
            this.selectedTarget = character;
            this._emit("onTarget", { target: character });
        }
        if (t.picked.length >= t.need) {
            const { user, skill, picked } = t;
            this._clearTargeting();
            this.useSkill(user, skill, picked);
        } else {
            this._refreshMarkers();
            this._renderInteractionMenu();
        }
        return true;
    }

    cancelTargeting() {
        if (!this._targeting) return false;
        this._clearTargeting();
        this.selectedTarget = null;
        this._renderInteractionMenu();
        return true;
    }

    _clearTargeting() {
        this._targeting = null;
        this._hover = null;
        this._disposeMarkers();
        const canvas = this.engine.canvas;
        if (canvas?.style) canvas.style.cursor = "";
    }

    // --- indicadores gráficos

    _showMarkers() {
        const t = this._targeting;
        if (!t) return;
        for (const c of t.pool) this._ensureMarker(c);
        this._refreshMarkers();
    }

    /**
     * @param {{ isEnemy: any; }} character
     */
    _ensureMarker(character) {
        let marker = this._markers.get(character);
        if (marker) return marker;
        const instance = this.actors.get(character);
        if (!instance) return null;
        const T = this.THREE;
        const h = instance.height ?? 1.8;
        const r = Math.max(0.55, Math.min(1.2, h * 0.32));
        const color = character.isEnemy ? 0xff5a4d : 0x4dff9a;
        const mk = (/** @type {number} */ c, /** @type {number} */ opacity, /** @type {boolean} */ depthTest = true) =>
            new T.MeshBasicMaterial({ color: c, transparent: true, opacity, depthWrite: false, depthTest, side: T.DoubleSide });
        const flat = (/** @type {any} */ geo) => { geo.rotateX(-Math.PI / 2); return geo; };
        const ringGeo = flat(new T.RingGeometry(r * 0.82, r, 48));
        const ring2Geo = flat(new T.RingGeometry(r * 1.08, r * 1.24, 48));
        const discGeo = flat(new T.CircleGeometry(r * 0.82, 40));
        const arrowGeo = new T.ConeGeometry(0.17, 0.38, 14); arrowGeo.rotateX(Math.PI);
        const ring = new T.Mesh(ringGeo, mk(color, 0.7));
        const ring2 = new T.Mesh(ring2Geo, mk(0xffd23f, 1));
        const disc = new T.Mesh(discGeo, mk(color, 0.08));
        const arrow = new T.Mesh(arrowGeo, mk(0xffd23f, 1, false));
        ring.renderOrder = disc.renderOrder = ring2.renderOrder = 5;
        arrow.renderOrder = 996;
        ring2.visible = arrow.visible = false;
        const arrowBase = h + 0.55;
        arrow.position.y = arrowBase;
        const group = new T.Group();
        group.position.y = 0.04;
        group.add(disc, ring, ring2, arrow);
        instance.root.add(group);
        marker = { group, ring, ring2, disc, arrow, arrowBase, color, selected: false, phase: Math.random() * 6.28, geos: [ringGeo, ring2Geo, discGeo, arrowGeo] };
        this._markers.set(character, marker);
        return marker;
    }

    _refreshMarkers() {
        const t = this._targeting;
        for (const [character, marker] of this._markers) marker.selected = !!t && t.picked.includes(character);
    }

    _disposeMarkers() {
        for (const marker of this._markers.values()) {
            marker.group.removeFromParent();
            for (const g of marker.geos) g.dispose?.();
            for (const m of [marker.ring, marker.ring2, marker.disc, marker.arrow]) m.material.dispose?.();
        }
        this._markers.clear();
    }

    /** @param {number} dt */
    _updateMarkers(dt) {
        if (!this._markers.size) return;
        this._markerTime += dt;
        for (const [character, marker] of this._markers) {
            const pulse = 0.5 + 0.5 * Math.sin(this._markerTime * 4 + marker.phase);
            const hover = this._hover === character;
            if (marker.selected) {
                marker.ring.material.color.setHex(0xffd23f);
                marker.ring.material.opacity = 1;
                marker.ring.scale.setScalar(1.1 + 0.05 * pulse);
                marker.ring2.visible = true;
                marker.ring2.scale.setScalar(1 + 0.06 * (1 - pulse));
                marker.disc.material.color.setHex(0xffd23f);
                marker.disc.material.opacity = 0.3;
                marker.arrow.visible = true;
                marker.arrow.material.color.setHex(0xffd23f);
                marker.arrow.position.y = marker.arrowBase + 0.12 * Math.sin(this._markerTime * 5 + marker.phase);
            } else {
                marker.ring.material.color.setHex(marker.color);
                marker.ring.material.opacity = hover ? 1 : 0.4 + 0.35 * pulse;
                marker.ring.scale.setScalar(hover ? 1.14 : 1 + 0.04 * pulse);
                marker.ring2.visible = false;
                marker.disc.material.color.setHex(marker.color);
                marker.disc.material.opacity = hover ? 0.25 : 0.08;
                marker.arrow.visible = hover;
                marker.arrow.material.color.setHex(0xffffff);
                marker.arrow.position.y = marker.arrowBase + 0.1 * Math.sin(this._markerTime * 5);
            }
        }
    }

    // --- selección con el mouse (clic izquierdo; el derecho sigue rotando la cámara)

    _bindPicking() {
        this._unbindPicking();
        const canvas = this.engine.canvas;
        if (!canvas?.addEventListener) return;
        const T = this.THREE;
        const raycaster = new T.Raycaster();
        const ndc = new T.Vector2();
        /** @type {{x:number,y:number}|null} */
        let down = null;
        const pick = (/** @type {PointerEvent} */ event) => {
            const t = this._targeting;
            if (!t) return null;
            const rect = canvas.getBoundingClientRect();
            ndc.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
            raycaster.setFromCamera(ndc, this.camera.camera);
            const proxies = t.pool.map(c => this._hitProxies.get(c)).filter(Boolean);
            const hit = raycaster.intersectObjects(/** @type {any[]} */(proxies), false)[0];
            return hit?.object.userData.battleHit ?? null;
        };
        const onDown = (/** @type {PointerEvent} */ e) => { if (e.button === 0) down = { x: e.clientX, y: e.clientY }; };
        const onUp = (/** @type {PointerEvent} */ e) => {
            if (e.button !== 0 || !down) return;
            const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
            down = null;
            if (moved > 6 || !this._targeting) return;
            const character = pick(e);
            if (character) this.toggleTarget(character);
        };
        const onMove = (/** @type {PointerEvent} */ e) => {
            if (!this._targeting) return;
            const character = pick(e);
            if (character !== this._hover) {
                this._hover = character;
                canvas.style.cursor = character ? "pointer" : "";
            }
        };
        const onKey = (/** @type {KeyboardEvent} */ e) => {
            if (e.key === "Escape" && this._targeting) { e.preventDefault(); this.cancelTargeting(); }
        };
        canvas.addEventListener("pointerdown", onDown);
        canvas.addEventListener("pointerup", onUp);
        canvas.addEventListener("pointermove", onMove);
        window.addEventListener("keydown", onKey);
        this._pickBindings = { canvas, onDown, onUp, onMove, onKey };
    }

    _unbindPicking() {
        const b = this._pickBindings;
        if (!b) return;
        b.canvas.removeEventListener("pointerdown", b.onDown);
        b.canvas.removeEventListener("pointerup", b.onUp);
        b.canvas.removeEventListener("pointermove", b.onMove);
        window.removeEventListener("keydown", b.onKey);
        this._pickBindings = null;
    }

    // --------------------------------------------------------------------- update

    /**
     * @param {number} dt
     */
    update(dt) {
        if (!this.isActive) return;
        for (const instance of this.actors.values()) instance.update(dt);

        // Reacciones de golpe (vuelta a "battle" si siguen vivos).
        if (this._reactions.length) {
            this._reactions = this._reactions.filter(r => {
                r.t -= dt;
                if (r.t > 0) return true;
                if (!isDead(r.character) && r.character.BattleState === "hit") this._setActorState(r.character, "battle");
                return false;
            });
        }

        if (this._enemyThink && !this.pendingAction && !this._result) {
            this._enemyThink.delay -= dt;
            if (this._enemyThink.delay <= 0) {
                const { actor } = this._enemyThink;
                this._enemyThink = null;
                this._runEnemyTurn(actor);
            }
        }

        this._updateAction(dt);
        this._updateFx(dt);
        this._updateMarkers(dt);

        // Fin de combate: tras ver la muerte/victoria se cierra y se vuelve al mapa.
        if (this._endTimer !== null) {
            this._endTimer -= dt;
            if (this._endTimer <= 0) {
                this._endTimer = null;
                this.endBattle({ restore: true });
                return;
            }
        }

        this.camera.update(dt);
        if (this._uiUserControlled !== this.camera.userControlled) this._updateCameraUI();
    }

    // ------------------------------------------------------------------------ fin

    endBattle({ restore = true } = {}) {
        this._battleToken++;
        this._unbindPicking();
        this._clearTargeting();
        for (const proxy of this._hitProxies.values()) { proxy.removeFromParent(); proxy.geometry?.dispose?.(); proxy.material?.dispose?.(); }
        this._hitProxies.clear();
        for (const fx of this._fx) fx.dispose();
        this._fx = [];
        for (const instance of this.actors.values()) {
            for (const f of instance._battleFlash ?? []) f.mat.dispose();
            instance._battleFlash = null;
        }
        this.pendingAction = null;
        this._enemyThink = null;
        this._endTimer = null;
        this._result = null;
        this._reactions = [];
        for (const [character, instance] of this.actors) {
            instance.dispose();
            delete character._battlePosition;
            delete character._battleYaw;
        }
        this.actors.clear();
        const finished = this.combatants;
        for (const character of finished) {
            if (this._previousBattleStates.has(character)) {
                character.BattleState = this._previousBattleStates.get(character);
            }
            delete character._battlePosition;
            delete character._battleYaw;
        }
        this._previousBattleStates.clear();
        if (this._ownsArenaStage && this._arenaStage) {
            this._arenaStage.traverse((/** @type {any} */ object) => {
                if (object.geometry) object.geometry.dispose();
                if (object.material) {
                    const materials = Array.isArray(object.material) ? object.material : [object.material];
                    for (const material of materials) material?.dispose?.();
                }
            });
        }
        // Mapas clonados del mundo: solo se desmontan y se liberan lo que creó la batalla.
        this._activeMapResource?.traverse?.((/** @type {any} */ object) => {
            if (object.userData?.ownedByBattle) {
                object.geometry?.dispose?.();
                object.material?.dispose?.();
            }
        });
        this._arenaStage?.removeFromParent?.();
        this._arenaStage = null;
        this._ownsArenaStage = false;
        this.group.clear();
        if (this._arenaResource) {
            this._arenaResource.removeFromParent?.();
            this._arenaResource.dispose?.();
            this._arenaResource = null;
        }
        if (this._activeMapResource) {
            this._activeMapResource.removeFromParent?.();
            this._activeMapResource = null;
        }
        // La escena de batalla se reutiliza: se restauran fondo y niebla.
        this.scene.background = this._defaultBackground;
        this.scene.fog = null;
        this.camera.end(restore);
        this._menu?.destroy();
        this._menu = null;
        this._cameraUI?.remove();
        this._cameraUI = null;
        if (this.engine.TimeSystem && this._previousTimeEnabled !== undefined) {
            this.engine.TimeSystem.enabled = this._previousTimeEnabled;
            this._previousTimeEnabled = undefined;
        }
        this.isActive = false;
        this.phase = "idle";
        this.currentCombatant = null;
        this.selectedTarget = null;
        this.combatants = [];
        this.turnOrder = [];
        this._roundQueue = [];
        // Los caídos quedan en estado "death" en el mapa (y no pueden moverse).
        this.engine.syncDeathStates?.();
        this._emit("onClose", { combatants: finished });
    }

    dispose() {
        this.endBattle();
        this.scene.remove(this.group);
    }
}


/**
 * @typedef {Object} BattleCameraOptions
 * @property {"third" | "isometric" | "topdown" | "follow" | "battle" | "cinematic"} [mode] Modo inicial de cámara (se normaliza a un preset válido).
 * @property {number} [yaw] Ángulo horizontal inicial en radianes.
 * @property {number} [pitch] Ángulo de inclinación inicial en radianes.
 * @property {number} [distance] Distancia inicial de la cámara.
 */

/**
 * @typedef {Object} BattleArenaFactoryContext
 * @property {GameEngine3D} engine Instancia del motor 3D.
 * @property {any} scene Escena de batalla (`THREE.Scene`).
 * @property {any} center Centro calculado del escenario (`THREE.Vector3`).
 */

/**
 * @typedef {Object} BattleMapFactoryContext
 * @property {GameEngine3D} engine Instancia del motor 3D.
 * @property {any} THREE Espacio de nombres de Three.js.
 * @property {any} scene Escena de batalla (`THREE.Scene`).
 */

/**
 * @typedef {Object} BattleSystemOptions
 * @property {string | number | any | ((ctx: BattleMapFactoryContext) => any | Promise<any>)} [map] Mapa de batalla: id registrado, ruta `.glb`/`.gltf`, `Object3D`, `GameMap` o función factory.
 * @property {string | number} [mapId] Id alternativo de mapa registrado en `mapRegistry`.
 * @property {GameMap | any} [gameMap] Mapa lógico/del mundo de referencia (por defecto `engine.currentMap`).
 * @property {boolean} [useGameMap=true] Si es `false`, ignora `gameMap` al resolver el escenario y el centro.
 * @property {string} [defaultMap="default"] Id registrado o ruta GLB por defecto cuando no hay mapa explícito ni `gameMap`.
 * @property {(ctx: BattleArenaFactoryContext) => any | Promise<any>} [arenaFactory] Factory opcional para añadir elementos extra a la escena de batalla.
 * @property {string | number} [backgroundColor="#111827"] Color de fondo por defecto de la escena de batalla.
 * @property {number} [x] Coordenada X manual para forzar el centro del campo de batalla.
 * @property {number} [y] Coordenada Y usada como fallback para Z cuando se fuerza un centro manual.
 * @property {number} [z] Coordenada Z manual para forzar el centro del campo de batalla.
 * @property {number} [spacing=2.2] Separación vertical/en fila entre combatientes del mismo bando.
 * @property {number} [characterHeight=1.8] Altura por defecto aplicada al crear modelos 3D de combatientes si no define una propia.
 * @property {boolean} [lockRootMotion=true] Si es `false`, no bloquea el desplazamiento X/Z de raíz en las animaciones.
 * @property {boolean} [autoClose=true] Si es `false`, no cierra automáticamente la batalla tras terminar (`_endTimer`).
 * @property {boolean} [debug=false] Habilita logs de depuración en consola (`_debug`).
 * @property {"third" | "isometric" | "topdown" | "follow" | "battle" | "cinematic"} [cameraPreset] Preset inicial de cámara (tiene prioridad sobre `camera.mode`).
 * @property {BattleCameraOptions} [camera] Ajustes iniciales de cámara.
 * @property {any} [leader] Combatiente de referencia para calcular el centro cuando no se especifica `x`/`z`.
 * @property {(detail: { combatants: any[] }, battle: BattleSystem3D) => void} [onStart] Callback al iniciar la batalla.
 * @property {(detail: { character: any, reason: "missing-model3d-url" | "load-failed", error?: unknown }, battle: BattleSystem3D) => void} [onMissingModel] Callback cuando falta o falla la carga del modelo 3D de un combatiente.
 * @property {(detail: { actor: any, turnOrder: any[], index: number }, battle: BattleSystem3D) => void} [onTurn] Callback al comenzar el turno de un combatiente.
 * @property {(detail: { actor: any, skills: any[], targets: any[], allies: any[] }, battle: BattleSystem3D) => void} [onPlayerTurn] Callback al iniciar el turno de un aliado.
 * @property {(detail: { user: any, skill: any, targets: any[] }, battle: BattleSystem3D) => void} [onAction] Callback al lanzar una habilidad.
 * @property {(detail: { user: any, target: any, skill: any, amount: number, hp: number }, battle: BattleSystem3D) => void} [onSupport] Callback al aplicar una habilidad de soporte/curación.
 * @property {(detail: { user: any, target: any, skill: any, damage: number, hp: number }, battle: BattleSystem3D) => void} [onDamage] Callback al aplicar daño a un objetivo.
 * @property {(detail: { result: string, combatants: any[] }, battle: BattleSystem3D) => void} [onEnd] Callback al resolverse el resultado de la batalla (`victory`, `defeat` o `draw`).
 * @property {(detail: { message: string, log: string[] }, battle: BattleSystem3D) => void} [onLog] Callback cada vez que se añade una entrada al registro de combate.
 * @property {(detail: { target: any }, battle: BattleSystem3D) => void} [onTarget] Callback al seleccionar o marcar un objetivo.
 * @property {(detail: { user: any, skill: any, pool: any[], need: number }, battle: BattleSystem3D) => void} [onTargeting] Callback al entrar en modo de selección de objetivos.
 * @property {(detail: { combatants: any[] }, battle: BattleSystem3D) => void} [onClose] Callback al cerrar y limpiar la batalla.
 */