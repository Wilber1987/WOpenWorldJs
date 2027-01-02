//@ts-check
// @ts-ignore
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { CameraDirectionUtil } from "./CameraDirectionUtil.js";
import { getGltfPromise } from "./GLTFSharedCache.js";

// Los addons de Three.js se cargan de forma diferida (solo si se usa un modelo 3D).
// Así, si el CDN o el import map fallan, el sistema de sprites sigue funcionando.
const GLTF_LOADER_URL = "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/loaders/GLTFLoader.js";
const SKELETON_UTILS_URL = "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/utils/SkeletonUtils.js";

/** @type {Promise<any> | null} */
let gltfLoaderPromise = null;
/** @type {Promise<Function | null> | null} */
let skeletonClonePromise = null;

function loadGLTFLoader() {
    if (!gltfLoaderPromise) {
        gltfLoaderPromise = import(GLTF_LOADER_URL)
            .then((module) => module.GLTFLoader)
            .catch((error) => {
                gltfLoaderPromise = null;
                throw error;
            });
    }
    return gltfLoaderPromise;
}

function loadSkeletonClone() {
    if (!skeletonClonePromise) {
        skeletonClonePromise = import(SKELETON_UTILS_URL)
            .then((module) => module.clone ?? null)
            .catch(() => null);
    }
    return skeletonClonePromise;
}

/**
 * Configuración de un modelo 3D exportado desde Blender (.glb / .gltf).
 *
 * @typedef {Object} Model3DConfig
 * @property {string} url Ruta pública del archivo (ej: "Media/assets/models/hero.glb").
 * @property {number} [height] Altura final en unidades del mundo (por defecto la altura del personaje).
 * @property {number} [scale] Multiplicador extra de escala aplicado después del ajuste de altura.
 * @property {number} [yOffset] Desplazamiento vertical en unidades del mundo (para hundir/flotar el modelo).
 * @property {number} [rotationY] Giro correctivo en radianes si el modelo no mira hacia +Z.
 * @property {Object.<string, string>} [animations] Mapa estado -> nombre exacto del clip.
 * @property {boolean} [castShadow] Si el modelo proyecta sombra (true por defecto).
 */

/**
 * Nombres alternativos de clips usados por los estados del CharacterModel.
 * @type {Object.<string, string[]>}
 */
const ANIMATION_ALIASES = {
    idle: ["idle", "stand", "standing", "breathing", "wait", "quieto", "espera"],
    walk: ["walk", "walking", "run", "running", "move", "move_forward", "caminar", "correr"],
    run: ["run", "running", "jog", "sprint", "correr"],
    attack: ["attack", "attack_1", "hit", "slash", "swing", "atacar"],
    battle: ["battle", "combat", "fight", "battle_idle", "combat_idle"],
    death: ["death", "die", "dying", "dead", "morir"],
    cast: ["cast", "spell", "magic", "casting", "hechizo"],
    hit: ["hit_react", "hurt", "damage", "damaged", "get_hit", "gethit", "impact"]
};

/** Estados que por defecto se reproducen UNA vez y se quedan en el último frame. */
const ONE_SHOT_STATES = new Set(["death"]);

/**
 * Instancia viva de un modelo 3D (una por personaje).
 */
export class Model3DInstance {
    /**
     * @param {Model3DManager} manager
     * @param {any} root
     * @param {any} model
     * @param {any} mixer
     * @param {Map<string, any>} actions
     * @param {Model3DConfig} config
     * @param {{width:number,height:number,depth:number}} size
     */
    constructor(manager, root, model, mixer, actions, config, size) {
        this.manager = manager;
        this.THREE = manager.THREE;
        this.root = root;
        this.model = model;
        this.mixer = mixer;
        this.actions = actions;
        this.config = config;
        this.width = size.width;
        this.height = size.height;
        this.depth = size.depth;
        /** @type {string | null} */
        this.currentClip = null;
        this.disposed = false;
        /**
         * Clips FX incrustados por la herramienta (opción "FX en GLB"): un set
         * por animación de combate. Cada set = { name, action, meshes }:
         * "fx_<clip>" es el FX exportado junto a esa animación; el clásico
         * "fx" (GLB antiguos) sirve de fallback para ataques/magias.
         * @type {{ name: string, action: any, meshes: any[] }[]}
         */
        this.fxSets = [];
    }

    /**
     * Reproduce el clip asociado al estado del personaje (idle, walk, attack...).
     *
     * @param {string} [state]
     * @param {{ loop?: boolean, restart?: boolean }} [options]
     *   - loop: false => se reproduce una vez y se queda en el último frame
     *     (por defecto solo "death" es de una sola pasada).
     *   - restart: reinicia el clip aunque ya sea el actual (ataques repetidos).
     */
    setState(state = "idle", options = {}) {
        if (!this.mixer || this.actions.size === 0) return;

        let clipName = this._resolveClipName(state);

        // Si el modelo no trae clip para este estado (p. ej. no tiene "attack"),
        // se usa el de reposo ("idle") en lugar de dejar el anterior en bucle.
        if (!clipName && state !== "idle") {
            clipName = this._resolveClipName("idle");
            this._warnMissingAnimation(state, clipName);
        }

        if (!clipName) {
            // Sin ningún clip válido: se apaga el actual para volver a la
            // pose de reposo del modelo (evita caminar en el sitio al pararse).
            this._releaseCurrentClip();
            return;
        }

        if (clipName === this.currentClip && !options.restart) return;

        const next = this.actions.get(clipName);
        if (!next) return;

        const previous = this.currentClip
            ? this.actions.get(this.currentClip)
            : null;

        const once = options.loop === undefined
            ? ONE_SHOT_STATES.has(state)
            : options.loop === false;

        next.reset();
        next.enabled = true;
        next.setEffectiveTimeScale(1);
        next.setEffectiveWeight(1);
        if (once) {
            next.setLoop(this.THREE.LoopOnce, 1);
            next.clampWhenFinished = true;
        } else {
            next.setLoop(this.THREE.LoopRepeat, Infinity);
            next.clampWhenFinished = false;
        }
        next.play();

        if (previous && previous !== next) {
            // crossFadeTo también apaga el clip anterior si ya estaba "clamped"/pausado
            // (un clip LoopOnce terminado seguiría aportando peso y mezclaría poses).
            previous.crossFadeTo(next, 0.18, false);
        } else {
            next.fadeIn(0.15);
        }

        this.currentClip = clipName;
        this._syncFX(clipName);
    }

    /**
     * Sincroniza los FX con el clip que acaba de sonar: si la herramienta
     * exportó un FX para ESA animación (set "fx_<clip>"), suena a la vez; si
     * no, cae al "fx" clásico (GLB antiguos) cuando el clip es un ataque o una
     * magia (mismo criterio que la herramienta: "attack"/"magic", sin "gun").
     * En cualquier otro estado se apagan todos los FX.
     * @param {string} clipName nombre del clip resuelto que acaba de sonar
     */
    _syncFX(clipName) {
        if (!this.fxSets.length) return;

        const wantsFX = /attack|magic/i.test(clipName) && !/gun/i.test(clipName);
        const chosen = this.fxSets.find(s => s.name === "fx_" + clipName)
            ?? (wantsFX ? this.fxSets.find(s => s.name === "fx") ?? null : null);

        this._stopFX();
        if (!chosen) return;

        for (const mesh of chosen.meshes) mesh.visible = true;

        const fx = chosen.action;
        fx.reset();
        fx.enabled = true;
        fx.setEffectiveTimeScale(1);
        fx.setEffectiveWeight(1);
        fx.setLoop(this.THREE.LoopOnce, 1);
        fx.clampWhenFinished = true;
        fx.play();
    }

    /** Apaga todos los clips FX y oculta sus mallas (también al terminar un clip). */
    _stopFX() {
        for (const set of this.fxSets) {
            set.action.stop();
            for (const mesh of set.meshes) mesh.visible = false;
        }
    }

    /** ¿El modelo trae un clip real para este estado (sin contar el fallback a idle)? */
    hasState(state) {
        return this._resolveClipName(state) != null;
    }

    /**
     * Resuelve el clip real que sonaría el estado pedido (mapping → aliases →
     * nombre exacto → coincidencia parcial) SIN reproducirlo. Lo usa el motor
     * al montar para registrar la animación esperada vs. la encontrada.
     * @param {string} state
     * @returns {string | null} nombre del clip, o null si el modelo no lo trae
     */
    resolveAnimation(state) {
        return this._resolveClipName(state);
    }

    /** Duración en segundos del clip asociado al estado (0 si no existe). */
    getStateDuration(state) {
        const name = this._resolveClipName(state);
        const action = name ? this.actions.get(name) : null;
        return action?.getClip?.().duration ?? 0;
    }

    /**
     * Registra una sola vez por estado que el modelo no trae el clip pedido y
     * se usará el de reposo como fallback, para saber qué animaciones faltan
     * por implementar (p. ej. "ride" al montar un caballo).
     * @param {string} state
     * @param {string | null} fallbackClip
     */
    _warnMissingAnimation(state, fallbackClip) {
        this._missingAnimationWarned ??= new Set();
        if (this._missingAnimationWarned.has(state)) return;
        this._missingAnimationWarned.add(state);
        console.warn(
            `[Model3D] El modelo no tiene animación "${state}"` +
            (fallbackClip ? `: se usará "${fallbackClip}" (idle) como fallback.` : ".") +
            ` Implementa el clip "${state}" para este estado.`
        );
    }

    /**
     * Apaga suavemente el clip actual para volver a la pose de reposo.
     * Se usa cuando el modelo no tiene animación para el estado pedido.
     */
    _releaseCurrentClip() {
        if (!this.currentClip) return;

        const previous = this.actions.get(this.currentClip);
        if (previous) {
            previous.fadeOut(0.2);
        }

        this.currentClip = null;
        this._stopFX();
    }

    /**
     * @param {number} dt
     */
    update(dt) {
        if (!this.mixer || this.disposed) return;
        this.mixer.update(dt);
    }

    /**
     * @param {boolean} visible
     */
    setVisible(visible) {
        if (this.root) this.root.visible = visible !== false;
    }

    /**
     * Coloca el modelo en coordenadas de mundo (map.x -> world.x, map.y -> world.z).
     * @param {number} x
     * @param {number} z
     */
    setPosition(x, z, y = 0) {
        if (!this.root) return;
        this.root.position.set(x ?? 0, y ?? 0, z ?? 0);
    }

    /**
     * Orienta el modelo hacia una dirección teniendo en cuenta la cámara.
     * @param {number} yaw
     * @param {number} [dt] Si es mayor que 0, interpola suavemente.
     */
    setYaw(yaw, dt = 0) {
        if (!this.root) return;

        if (dt > 0) {
            let delta = yaw - this.root.rotation.y;
            delta = Math.atan2(Math.sin(delta), Math.cos(delta));
            this.root.rotation.y += delta * Math.min(1, dt * 12);
        } else {
            this.root.rotation.y = yaw;
        }
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;

        if (this.mixer) {
            this.mixer.stopAllAction();
            this.mixer.uncacheRoot(this.model);
        }

        this.root?.removeFromParent();
        this.manager.instances.delete(this);
    }

    /**
     * @param {string} state
     * @returns {string | null}
     */
    _resolveClipName(state) {
        const mapping = this.config?.animations ?? {};

        if (mapping[state]) {
            const explicit = this._findClipName(mapping[state]);
            if (explicit) return explicit;
        }

        const aliases = ANIMATION_ALIASES[state] ?? [state];
        for (const alias of aliases) {
            const found = this._findClipName(alias);
            if (found) return found;
        }

        return this._findClipName(state);
    }

    /**
     * @param {string | undefined | null} name
     * @returns {string | null}
     */
    _findClipName(name) {
        if (!name) return null;
        if (this.actions.has(name) && !/^fx_/i.test(name)) return name;

        const lower = String(name).toLowerCase();

        for (const key of this.actions.keys()) {
            if (/^fx_/i.test(key)) continue; // los clips FX no son animaciones de estado
            if (key.toLowerCase() === lower) return key;
        }
        for (const key of this.actions.keys()) {
            if (/^fx_/i.test(key)) continue;
            if (key.toLowerCase().includes(lower)) return key;
        }

        return null;
    }

    /**
 * Muestra u oculta piezas cuyo nombre coincida con el patrón.
 * @param {string | RegExp} pattern
 * @param {boolean} visible
 * @returns {number} cuántas mallas se modificaron
 */
    setPartVisible(pattern, visible) {
        const regex = pattern instanceof RegExp
            ? pattern
            : new RegExp(String(pattern), "i");

        let count = 0;
        this.model.traverse((/** @type {any} */ object) => {
            if (!object.isMesh) return;
            if (regex.test(object.name)) {
                object.visible = visible;
                count++;
            }
        });
        return count;
    }

    /** Lista los nombres de todas las piezas (útil para depurar o armar un menú). */
    getPartNames() {
        /** @type {string[]} */
        const names = [];
        this.model.traverse((/** @type {any} */ o) => {
            if (o.isMesh) names.push(o.name);
        });
        return names;
    }
}

/**
 * Carga, cachea y clona modelos glTF/GLB exportados desde Blender.
 * Cada personaje recibe una instancia independiente con su propio AnimationMixer.
 */
export class Model3DManager {
    /**
     * @param {any} engine
     */
    constructor(engine) {
        this.engine = engine;
        this.THREE = engine?.THREE ?? THREE;

        /** @type {any | null} */
        this.loader = null;

        /** @type {Map<string, Promise<any>>} */
        this.cache = new Map();
        /** @type {Set<Model3DInstance>} */
        this.instances = new Set();
    }

    /**
     * Normaliza la propiedad `model3d` del CharacterModel.
     * Acepta un string (ruta) o un objeto de configuración.
     * @param {string | Model3DConfig | null | undefined} model3d
     * @returns {Model3DConfig | null}
     */
    normalizeConfig(model3d) {
        if (!model3d) return null;

        if (typeof model3d === "string") {
            return model3d.trim().length > 0 ? { url: model3d } : null;
        }

        if (typeof model3d === "object" && typeof model3d.url === "string" && model3d.url.length > 0) {
            return { ...model3d };
        }

        return null;
    }

    // En el constructor: ELIMINA this.cache = new Map();

    /**
     * Carga el glTF/GLB desde la caché GLOBAL compartida.
     * Nunca dispara una segunda petición si otro módulo ya la pidió.
     * @param {string} url
     * @returns {Promise<any>}
     */
    load(url) {
        if (!url) {
            throw new Error("Model3DManager: URL de modelo vacía.");
        }

        return getGltfPromise(url, async () => {
            if (!this.loader) {
                const GLTFLoader = await loadGLTFLoader();
                this.loader = new GLTFLoader();
            }
            return this.loader;
        });
    }

    /**
     * Crea una instancia del modelo del personaje.
     * @param {any} character
     * @param {{ height?: number }} [options]
     * @returns {Promise<Model3DInstance>}
     */
    async create(character, options = {}) {
        const config = this.normalizeConfig(
            character?.getModel3DConfig?.() ?? character?.model3d
        );

        if (!config) {
            throw new Error("Model3DManager: el personaje no tiene un modelo 3D válido.");
        }

        const height = config.height ?? options.height ?? 1.8;

        const [gltf, cloneFn] = await Promise.all([
            this.load(config.url),
            loadSkeletonClone()
        ]);
        //AJUSTAMOS UN POCO EL TAMA;O PORQUE LOS MODELOS NO TIENEN MARGENES

        return this.createInstance(gltf, config, height * 0.92, cloneFn);
    }

    /**
     * @param {any} gltf
     * @param {Model3DConfig} config
     * @param {number} targetHeight
     * @param {Function | null} [cloneFn] Clonador con esqueleto (SkeletonUtils.clone)
     * @returns {Model3DInstance}
     */
    createInstance(gltf, config, targetHeight, cloneFn = null) {
        const THREE = this.THREE;

        const root = new THREE.Group();
        root.name = `Model3D_${String(config.url).split("/").pop()}`;

        // Clonamos para que varios NPCs puedan usar el mismo .glb.
        const model = cloneFn
            ? cloneFn(gltf.scene)
            : gltf.scene.clone(true);

        root.add(model);

        // ⚠️ Los SkinnedMesh (rigs de Mixamo/Blender con Armature a escala 0.01)
        // necesitan matrixWorld y bindMatrixInverse actualizados ANTES de medir.
        // Si no, Box3 mide la malla sin skinning (0.0168 en vez de 1.68) y el
        // modelo termina escalado ~100 veces de más.
        model.updateMatrixWorld(true);
        // 0) Apartar las mallas FX para que no cuenten en la altura ni en el centrado.
        model.traverse((/** @type {any} */ object) => {
            if (!object.isMesh) return;

            let isFX = !!object.material?.userData?.additive;
            for (let node = object; !isFX && node && node !== model; node = node.parent) {
                isFX = /^fx(_|$)/i.test(node.name);
            }
            if (!isFX) return;

            object.userData.isFX = true;
            object.geometry.boundingBox = new THREE.Box3(); // caja vacía: no suma tamaño
            object.frustumCulled = false;
            object.raycast = () => { };                      // no estorba a clics ni rayos
            if (object.material.userData.additive) {
                object.material.blending = THREE.AdditiveBlending;
            }
        });

        // 1) Ajuste de escala según la altura pedida.
        const rawBox = new THREE.Box3().setFromObject(model);
        const rawSize = rawBox.getSize(new THREE.Vector3());
        const rawHeight = rawSize.y > 0 ? rawSize.y : 1;
        const fitScale = (targetHeight / rawHeight) * (config.scale ?? 1);
        model.scale.multiplyScalar(fitScale);

        // 2) Apoyar los pies en y = 0 y centrar el modelo en X/Z.
        model.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(model);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());

        model.position.set(
            model.position.x - center.x,
            model.position.y - box.min.y + (config.yOffset ?? 0),
            model.position.z - center.z
        );

        // 3) Sombras y ajustes de malla.
        const fixedMaterials = new Set();

        model.traverse((/** @type {any} */ object) => {
            if (!object.isMesh) return;
            // Las mallas FX (fx_*_p*/fx_*_s*, exportadas por la herramienta con
            // "FX en GLB") son aditivas y transparentes: no deben proyectar
            // sombra ni ser recortadas por frustum (se mueven con su clip).
           // const isFXMesh = /^fx_/.test(object.name);
            const isFXMesh = !!object.userData.isFX;
            object.castShadow = config.castShadow !== false && !isFXMesh;
            object.receiveShadow = false;
            if (object.isSkinnedMesh || isFXMesh) object.frustumCulled = false;

            const materials = Array.isArray(object.material) ? object.material : [object.material];

            for (const material of materials) {
                // Evitar procesar dos veces el mismo material compartido entre mallas
                if (fixedMaterials.has(material)) continue;

                const matName = `${object.name} ${material.name}`.toLowerCase();
                const isHair = /hair|cabello|pelo/i.test(matName);
                const isSkin = /skin|piel|body|cuerpo|face|rostro|head|cabeza|arm|hand|leg/i.test(matName);

                if (isHair) {
                    fixedMaterials.add(material);
                    //material.transparent = false;
                    material.alphaTest = 0.12; // un poco más permisivo para puntas finas
                    material.alphaToCoverage = true;
                    material.depthWrite = true;
                    material.side = this.THREE.DoubleSide;
                    //if ("metalness" in material) material.metalness = 0;W
                    //if ("roughness" in material && !material.roughnessMap) material.roughness = 0.65;
                    //if ("envMapIntensity" in material) material.envMapIntensity = 0.5;
                    material.needsUpdate = true;
                } else if ("metalness" in material) {
                    fixedMaterials.add(material);
                    // Si no es una pieza metálica explícita, evita efecto sobremetálico
                    const isExplicitMetal = /metal|armor|armadura|sword|espada|coin|gold|oro|silver|plata/i.test(matName);
                    if (!isExplicitMetal) {
                        material.metalness = 0;
                    }
                    if (isSkin && "roughness" in material && !material.roughnessMap) {
                        material.roughness = 0.55;
                    }
                    if ("envMapIntensity" in material) {
                        material.envMapIntensity = isSkin ? 0.65 : 0.45;
                    }
                    material.needsUpdate = true;
                }
            }
        });

        // 4) Animaciones.
        const mixer = new THREE.AnimationMixer(model);
        /** @type {Map<string, any>} */
        const actions = new Map();

        for (const clip of gltf.animations ?? []) {
            actions.set(clip.name, mixer.clipAction(clip));
        }
        console.log("Animaciones disponibles en el GLB:", root.name, gltf.animations.map(a => a.name));

        const instance = new Model3DInstance(
            this,
            root,
            model,
            mixer,
            actions,
            config,
            {
                width: size.x || 1,
                height: size.y || targetHeight,
                depth: size.z || 1
            }
        );

        // FX incrustados por la herramienta (opción "FX en GLB"): por cada
        // animación de ataque/magia exporta un clip "fx_<animación>" con sus
        // mallas "fx_<animación>_p*/_s*" (los GLB antiguos traen un "fx" único).
        // Cada set se sincroniza con su animación en _syncFX.
        for (const [name, fxAction] of actions) {
            if (name !== "fx" && !name.startsWith("fx_")) continue;
            // Los nombres de las mallas salen de los propios tracks del clip
            // ("fx_<an>_p0.position" → "fx_<an>_p0").
            const meshes = [];
            for (const track of fxAction.getClip().tracks) {
                const dot = track.name.lastIndexOf(".");
                const mesh = model.getObjectByName(dot > 0 ? track.name.slice(0, dot) : track.name);
                if (mesh && !meshes.includes(mesh)) meshes.push(mesh);
            }
            instance.fxSets.push({ name, action: fxAction, meshes });
        }
        if (instance.fxSets.length) {
            // Sin su clip sonando, las mallas FX se quedarían visibles en el
            // origen (quads de luz sobre el personaje); se ocultan hasta que
            // suene su animación (_syncFX las vuelve a mostrar).
            for (const set of instance.fxSets) {
                for (const mesh of set.meshes) mesh.visible = false;
            }
            mixer.addEventListener("finished", (/** @type {any} */ e) => {
                const set = instance.fxSets.find(s => s.action === e.action);
                if (set) for (const mesh of set.meshes) mesh.visible = false;
            });
        }

        this.instances.add(instance);

        return instance;
    }

    /**
     * Calcula el giro (radianes) del modelo a partir de la dirección del personaje.
     * La dirección del CharacterModel es relativa a la cámara, por lo que se
     * proyecta al mundo antes de orientar el modelo.
     *
     * @param {any} character
     * @param {any} [camera]
     * @returns {number}
     */
    resolveYaw(character, camera) {
        const raw = character?.model3d;
        const offset =
            raw && typeof raw === "object" && typeof raw.rotationY === "number"
                ? raw.rotationY
                : 0;

        // 🧭 Orientación en MUNDO (según el movimiento real del personaje).
        // No depende de la cámara: girar la cámara no gira al modelo.
        if (Number.isFinite(character?.facingYaw)) {
            return character.facingYaw + offset;
        }

        const direction = character?.direction ?? "down";

        if (camera && this.THREE) {
            try {
                const advance = CameraDirectionUtil.getWorldAdvance(
                    this.THREE,
                    camera,
                    direction
                );
                if (Math.abs(advance.x) > 1e-6 || Math.abs(advance.z) > 1e-6) {
                    return Math.atan2(advance.x, advance.z) + offset;
                }
            } catch (error) {
                // Sin cámara válida usamos la tabla cardinal.
            }
        }

        const fallback = {
            up: Math.PI,
            up_right: Math.PI * 0.75,
            right: Math.PI / 2,
            down_right: Math.PI / 4,
            down: 0,
            down_left: -Math.PI / 4,
            left: -Math.PI / 2,
            up_left: -Math.PI * 0.75
        };

        // @ts-ignore
        return (fallback[direction] ?? 0) + offset;
    }

    /**
     * Orientación original del modelo: el giro con el que fue exportado
     * desde Blender, más el ajuste `rotationY` de la configuración.
     *
     * Los NPC con modelo 3D permanecen así (no siguen a la cámara)
     * hasta que el jugador interactúa con ellos.
     *
     * @param {any} character
     * @returns {number} radianes
     */
    resolveOriginalYaw(character) {
        const offset = this._modelOffset(character);

        // Si el personaje ya se movió (o se le ordenó mirar a un lado),
        // conserva su último rumbo en mundo en lugar de volver al original.
        if (Number.isFinite(character?.facingYaw)) {
            return character.facingYaw + offset;
        }

        return offset;
    }

    /**
     * Giro correctivo (`rotationY`) de la configuración del modelo.
     * @param {any} character
     * @returns {number}
     */
    _modelOffset(character) {
        const raw = character?.model3d;

        return raw && typeof raw === "object" && typeof raw.rotationY === "number"
            ? raw.rotationY
            : 0;
    }

    /**
     * Actualiza `character.facingYaw` a partir del desplazamiento REAL del
     * personaje entre dos llamadas. Funciona sin importar quién lo mueva
     * (IA, escenas, scripts, followers), porque solo mira x/y.
     *
     * Convención: yaw = atan2(dx, dz), igual que el resto del motor
     * (map.x -> world.x, map.y -> world.z).
     *
     * @param {any} character
     * @param {number} [minStep]  Desplazamiento mínimo para considerarlo movimiento.
     * @param {number} [maxJump]  Saltos mayores se tratan como teletransporte.
     * @returns {boolean} true si se actualizó el rumbo
     */
    trackMovementFacing(character, minStep = 0.002, maxJump = 4) {
        if (!character) return false;

        const x = character.x ?? 0;
        const y = character.y ?? 0;
        const last = character._facePos;

        if (!last) {
            character._facePos = { x, y };
            return false;
        }

        const dx = x - last.x;
        const dy = y - last.y;
        const dist = Math.hypot(dx, dy);

        // Teletransporte / cambio de mapa: no cuenta como giro.
        if (dist > maxJump) {
            last.x = x;
            last.y = y;
            return false;
        }

        // Ignora micro-movimientos (evita temblor al estar quieto o rozar paredes).
        if (dist < minStep) return false;

        last.x = x;
        last.y = y;
        character.facingYaw = Math.atan2(dx, dy);
        return true;
    }

    /**
     * Fija el rumbo en MUNDO mirando hacia un punto del mapa.
     * @param {any} character
     * @param {number} tx
     * @param {number} ty
     */
    faceToward(character, tx, ty) {
        if (!character) return;
        const dx = tx - (character.x ?? 0);
        const dy = ty - (character.y ?? 0);
        if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return;
        character.facingYaw = Math.atan2(dx, dy);
    }

    /**
     * Fija el rumbo en MUNDO a partir de una dirección relativa a cámara
     * ("up", "down_left"...). Se convierte UNA vez, con la cámara actual;
     * después el modelo ya no depende de ella.
     * @param {any} character
     * @param {string} direction
     * @param {any} [camera]
     */
    faceDirection(character, direction, camera) {
        if (!character || !direction || !camera || !this.THREE) return;
        try {
            const a = CameraDirectionUtil.getWorldAdvance(this.THREE, camera, direction);
            if (Math.abs(a.x) > 1e-6 || Math.abs(a.z) > 1e-6) {
                character.facingYaw = Math.atan2(a.x, a.z);
            }
        } catch (error) {
            /* sin cámara válida: se conserva el rumbo previo */
        }
    }

    /**
     * Olvida el rumbo (cambio de mapa, reinicio de NPC).
     * @param {any} character
     */
    resetFacing(character) {
        if (!character) return;
        character.facingYaw = undefined;
        character._facePos = undefined;
    }

    /**
     * Giro del modelo para mirar hacia un punto del mapa.
     * Se usa cuando un NPC interactúa con el jugador.
     *
     * @param {any} character
     * @param {{x:number, y:number}} target Punto en coordenadas lógicas del mapa (x/y)
     * @returns {number} radianes
     */
    resolveYawTowards(character, target) {
        const offset = this._modelOffset(character);

        const x = character?.x ?? 0;
        const z = character?.y ?? 0;

        const dx = (target?.x ?? x) - x;
        const dz = (target?.y ?? z) - z;

        if (Math.abs(dx) < 1e-6 && Math.abs(dz) < 1e-6) {
            return offset;
        }

        return Math.atan2(dx, dz) + offset;
    }

    dispose() {
        for (const instance of [...this.instances]) {
            instance.dispose();
        }
        this.instances.clear();

        for (const gltfPromise of this.cache.values()) {
            gltfPromise
                .then((gltf) => this._disposeGltf(gltf))
                .catch(() => { /* la carga ya falló */ });
        }
        this.cache.clear();
    }

    /**
     * @param {any} gltf
     */
    _disposeGltf(gltf) {
        gltf?.scene?.traverse((/** @type {any} */ object) => {
            if (!object.isMesh) return;
            object.geometry?.dispose?.();
            const materials = Array.isArray(object.material)
                ? object.material
                : [object.material];
            for (const material of materials) {
                if (!material) continue;
                material.map?.dispose?.();
                material.normalMap?.dispose?.();
                material.dispose?.();
            }
        });
    }

}
