//@ts-check
// @ts-ignore
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { TextureManager } from "../Characters/TextureManager.js";
import { Model3DManager } from "../Characters/Model3DManager.js";
import { CharacterModel } from "../../../Common/CharacterModel.js";
import { GameMap } from "../../OpenWordModules/Models.js";
import { Sky } from "three/addons/objects/Sky.js";
import { resolveLightingConfig } from "./LightingConfig.js";
import {
    buildHorizon,
    createOpenWorldGroundGeometry,
    getHorizonLayout
} from "./Horizon.js";



import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/**
 * Renderer 3D inicial. El plano del mapa usa X/Z:
 * - map.x -> world.x
 * - map.y -> world.z
 * - world.y -> altura
 */
export class ThreeWorldRenderer {
    /**
     * @param {HTMLCanvasElement} canvas
     * @param {{ cameraHeight?: number; background?: any; cameraPitchDegrees?: any; cameraDistance?: any; cameraFov?: any; minCameraZoom?: any; maxCameraZoom?: any; cameraZoom?: any; lighting?: object }} options
     */
    constructor(canvas, options) {
        this.THREE = THREE
        // --- Altura del terreno (ground follow) ---
        /** @type {any[]} Mallas sobre las que se puede caminar. */
        this._walkables = [];
        this._groundRaycaster = new THREE.Raycaster();
        this._groundRayOrigin = new THREE.Vector3();
        this._groundRayDir = new THREE.Vector3(0, -1, 0);
        /** Altura suavizada bajo los pies del jugador. */
        this.playerGroundY = 0;
        this._groundInitialized = false;
        /** Máximo escalón que el jugador puede subir (evita "saltar" a techos/puentes). */
        this.maxStepUp = 1.0;
        /** Velocidad de suavizado vertical (mayor = más rígido). */
        this.groundFollowSpeed = 18;
        this.canvas = canvas;
        this.options = options;
        this.lightingConfig = resolveLightingConfig(options.lighting);
        this.objectVisuals = new Map();
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(options.background ?? "#87a9bd");
        this.textureManager = new TextureManager();

        // 🧊 Gestor de modelos 3D exportados desde Blender (glTF/GLB).
        this.model3d = new Model3DManager(this);

        /** @type {import("../Characters/Model3DManager.js").Model3DInstance | null} */
        this.playerModel = null;
        /** @type {string | null} */
        this._playerModelKey = null;
        this._playerModelToken = 0;
        this.renderer = new THREE.WebGLRenderer({
            canvas,
            antialias: true,
            alpha: false,
            depth: true,
            powerPreference: "high-performance"
        });
        // Entorno exterior generado con el cielo físico de Three.js. Esto da
        // reflejos y luz indirecta coherentes con el sol, en vez del ambiente
        // de una habitación que antes iluminaba el mundo abierto.
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        const skyEnvironment = new THREE.Scene();
        const environmentSky = new Sky();
        environmentSky.scale.setScalar(100);
        environmentSky.material.uniforms.turbidity.value = 6;
        environmentSky.material.uniforms.rayleigh.value = 2.2;
        environmentSky.material.uniforms.mieCoefficient.value = 0.005;
        environmentSky.material.uniforms.mieDirectionalG.value = 0.8;
        environmentSky.material.uniforms.sunPosition.value
            .set(0.4, 0.8, 0.45).normalize();
        skyEnvironment.add(environmentSky);
        this.scene.environment = pmrem.fromScene(
            skyEnvironment, 0.04, 0.1, 1000
        ).texture;
        skyEnvironment.remove(environmentSky);
        environmentSky.geometry.dispose();
        environmentSky.material.dispose();
        pmrem.dispose();



        this.renderer.autoClear = true;
        this.renderer.sortObjects = true;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
        this.renderer.setPixelRatio(dpr);
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;

        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        //this.renderer.shadowMap.type = THREE.PCFShadowMap;
        //this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        //this.renderer.toneMapping = THREE.NeutralToneMapping;
        // Tone mapping configurable desde el motor.
        this._setToneMapping(this.lightingConfig.toneMapping);
        this.scene.environmentIntensity = this.lightingConfig.environmentIntensity;
        this.renderer.toneMappingExposure = this.lightingConfig.exposure;

        // Luz diurna con sombra directa y relleno configurable.
        this.ambientLight = new THREE.HemisphereLight(
            this.lightingConfig.ambientColor ?? 0xfff6ea,
            this.lightingConfig.groundColor ?? 0x4a5540,
            this.lightingConfig.ambientIntensity
        );
        this.sunLight = new THREE.DirectionalLight(
            this.lightingConfig.sunColor ?? 0xfff1d6,
            this.lightingConfig.sunIntensity
        );
        this.fillLight = new THREE.DirectionalLight(
            this.lightingConfig.fillColor ?? 0xc4dcff,
            this.lightingConfig.fillIntensity
        );
        this.fillLight.castShadow = false;

        //  this.ambientLight = new THREE.HemisphereLight(
        //     0xffffff,
        //     0x59634b,
        //     1.8
        // );

        // this.sunLight = new THREE.DirectionalLight(
        //     0xffffff,
        //     2.2
        // );
        
        this.limitCamera = true;

        // Rotación orbital completa.
        this.cameraYaw = Math.PI / 4;

        // Inclinación respecto al plano del suelo.
        // 58 grados = vista elevada.
        // 10 grados = vista cercana al horizonte.
        this.cameraPitch = THREE.MathUtils.degToRad(
            options.cameraPitchDegrees ?? 58
        );

        // Rotación sobre el eje frontal de la cámara.
        this.cameraRoll = 0;

        this.cameraDistance = options.cameraDistance ?? 24;

        /** Caja dentro de la cual debe quedar la cámara (null = sin límites, mundo abierto). */
        this.cameraBounds = null;
        /** Margen respecto a paredes/suelo/techo. */
        this.cameraBoundsMargin = 0.35;
        /** Distancia mínima al foco cuando la cámara está pegada a un límite. */
        this.cameraMinDistance = 1.5;

        // Cámara de perspectiva real.
        this.camera = new THREE.PerspectiveCamera(
            options.cameraFov ?? 55,
            1,
            0.1,
            3000
        );

        // Rotación orbital completa.
        this.cameraYaw = Math.PI / 4;

        // Inclinación respecto al plano del suelo.
        // 58 grados = vista elevada.
        // 10 grados = vista cercana al horizonte.
        this.cameraPitch = THREE.MathUtils.degToRad(
            options.cameraPitchDegrees ?? 58
        );

        // Rotación sobre el eje frontal de la cámara.
        this.cameraRoll = 0;

        // Altura a la que enfoca la cámara cuando el zoom es máximo.
        // Debe ser aprox. la mitad de la altura del sprite (playerHeight / 2).
        this.focusHeightAtMaxZoom = options.focusHeightAtMaxZoom ?? 1.4;

        // Desde qué zoom empieza a subir el foco (1 = zoom por defecto).
        this.focusStartZoom = options.focusStartZoom ?? 1.5;

        // Altura actual suavizada del foco.

        this._focusHeight = 0;
        this.minCameraZoom = options.minCameraZoom ?? 2.5;
        this.maxCameraZoom = options.maxCameraZoom ?? 20;

        this.camera.zoom = options.cameraZoom ?? this.minCameraZoom;

        // Orbita esférica alrededor del objetivo: yaw controla el giro horizontal.
        // Orientación inicial de la cámara.
        // Inclinación desde el horizonte.
        // 58 grados ofrece una vista 3/4 más clara.
        this.cameraYaw = THREE.MathUtils.degToRad(0);
        this.cameraPitch = THREE.MathUtils.degToRad(25);
        this.cameraRoll = THREE.MathUtils.degToRad(0);

        this.cameraDistance = options.cameraDistance ?? 24;



        this.camera.updateProjectionMatrix();
        // Iluminación principal del mundo.


        this._sunDir = new THREE.Vector3(0, 1, 0);
        this._setupSunShadows();
        this.scene.fog = new THREE.Fog(0x87a9bd, 60, 220);

        this.sunLight.position.set(10, 20, 8);

        this.scene.add(
            this.ambientLight,
            this.sunLight,
            this.fillLight,
            this.fillLight.target
        );

        this._setLightingKeys(this.lightingConfig.keys);
        this.currentHour = 12;

        this._tempSkyColor = new THREE.Color();

        // Luz localizada alrededor del personaje.
        // Ilumina los objetos cercanos que utilizan materiales
        // compatibles con iluminación.
        this.characterAreaLight = new THREE.PointLight(
            0xffffff, 0, 7, 2
        );

        this.characterAreaLight.position.set(0, 2.5, 0);

        this.scene.add(this.characterAreaLight);


        //#region Objeto visible del sol TODO OCULTAR DESPUES SI NO HAY SOL ACTIVO
        this.sunDistance = 45;
        this._createSunObjects();
        //#endregion

        // Colores base para interpolación día/noche.
        this.daySkyColor = new THREE.Color("#87a9bd");
        this.nightSkyColor = new THREE.Color("#101b35");

        this.dayAmbientColor = new THREE.Color("#ffffff");
        this.nightAmbientColor = new THREE.Color("#8296c4");

        this.dayGroundColor = new THREE.Color("#59634b");
        this.nightGroundColor = new THREE.Color("#202c48");

        this.daySunColor = new THREE.Color("#fff3d6");
        this.nightSunColor = new THREE.Color("#7186c2");

        this.nightFactor = 0;

        /** @type {THREE.Group | null} */
        this.worldGroup = null;
        /** @type {THREE.Mesh | null} */
        this.ground = null;
        /** @type {THREE.Sprite | null} */
        this.playerSprite = null;
        this.playerVisible = true;
        /** @type {THREE.Texture | null} */

        this.playerTexture = null;
        this.mapSize = { width: 1, height: 1 };
        this.target = new THREE.Vector3();

        this._resizeObserver = new ResizeObserver(() => this.resize());
        this._resizeObserver.observe(canvas.parentElement ?? canvas);





        //PRUEBA DE ILUMINACION
        // 1. Configurar el Composer
        this.composer = new EffectComposer(this.renderer);
        this.composer.addPass(new RenderPass(this.scene, this.camera));
        this.composer.setPixelRatio(dpr);
        this.composer.setSize(window.innerWidth, window.innerHeight);

        // 2. Bloom DESACTIVADO: en pruebas en vivo (WebGL de software) el
        //    UnrealBloomPass producía fotogramas negros en toda la cadena del
        //    composer. La calidad se mantiene con tone mapping ACES + sombras
        //    + niebla. Si se quiere reactivar en hardware real, volver a crear
        //    el pass y añadirlo entre RenderPass y OutputPass.
        this.bloomPass = null;

        // 3. OutputPass (mantiene los colores y el tone mapping correctos)
        const outputPass = new OutputPass();
        this.composer.addPass(outputPass);
        this.resize();
    }

    /** Aplica el tono de imagen configurado, conservando ACES como fallback. */
    _setToneMapping(name = "aces") {
        const THREE = this.THREE;
        const modes = {
            aces: THREE.ACESFilmicToneMapping,
            neutral: THREE.NeutralToneMapping ?? THREE.ACESFilmicToneMapping,
            linear: THREE.LinearToneMapping,
            reinhard: THREE.ReinhardToneMapping
        };
        this.renderer.toneMapping = modes[name] ?? THREE.ACESFilmicToneMapping;
    }

    /** Convierte los perfiles de hora a colores de Three.js. */
    _setLightingKeys(keys) {
        this.lightingKeys = keys.map((key) => ({
            ...key,
            ambientColor: new THREE.Color(key.ambientColor),
            groundColor: new THREE.Color(key.groundColor),
            sunColor: new THREE.Color(key.sunColor),
            skyColor: new THREE.Color(key.skyColor)
        }));
    }

    /**
     * Cambia la iluminación sin recrear el renderer ni el mapa.
     * @param {object} [config] Preset, valores sueltos o perfiles `keys`.
     */
    setLightingConfig(config = {}) {
        const source = config ?? {};
        this.lightingConfig = source.preset
            ? resolveLightingConfig(source)
            : resolveLightingConfig({ ...this.lightingConfig, ...source });

        this._setLightingKeys(this.lightingConfig.keys);
        this._setToneMapping(this.lightingConfig.toneMapping);
        this.renderer.toneMappingExposure = this.lightingConfig.exposure;
        this.scene.environmentIntensity = this.lightingConfig.environmentIntensity;
        this.fillLight.color.set(this.lightingConfig.fillColor ?? 0xc4dcff);
        this.updateTimeLighting(this.currentHour ?? 12);
    }

    /** Devuelve una copia de la configuración actual. */
    getLightingConfig() {
        return {
            ...this.lightingConfig,
            keys: this.lightingConfig.keys.map((key) => ({ ...key }))
        };
    }

    resize() {
        const rect = (
            this.canvas.parentElement ?? this.canvas
        ).getBoundingClientRect();

        const width = Math.max(1, Math.floor(rect.width));
        const height = Math.max(1, Math.floor(rect.height));

        this.renderer.setSize(width, height, false);
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        this.renderer.setPixelRatio(dpr);
        this.renderer.setSize(width, height, false);

        if (this.composer) {
            this.composer.setPixelRatio(dpr);
            this.composer.setSize(width, height);
        }
        if (this.bloomPass) {
            this.bloomPass.resolution.set(width, height);
        }
        this.composer.setSize(width, height);

        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
        this.onResize?.(width, height);
    }

    /**
     * Construye el escenario 3D a partir de un GameMap.
     *
     * Compatible con:
     * - GameMap nuevo, con getRenderConfig()
     * - GameMap antiguo, con w, h y bgColor
     *
     * @param {GameMap} map
     */
    setMap(map) {
        if (!map) {
            throw new TypeError("ThreeWorldRenderer.setMap() requiere un mapa");
        }

        // 1. Obtener configuración normalizada.
        const config = typeof map.getRenderConfig === "function"
            ? map.getRenderConfig()
            : {
                type: map.type ?? "open-world",
                width: map.w,
                height: map.h,
                background: {
                    color: map.bgColor ?? "#87a9bd",
                    image: map.backgroundImage ?? null
                },
                environment: {},
                horizon: map.horizon ?? null
            };

        const width = Number(config.width ?? map.w);
        const height = Number(config.height ?? map.h);

        if (
            !Number.isFinite(width) ||
            !Number.isFinite(height) ||
            width <= 0 ||
            height <= 0
        ) {
            throw new TypeError("Las dimensiones del mapa no son válidas");
        }

        const type = config.type ?? "open-world";
        const environment = config.environment ?? {};

        // 2. Limpiar el escenario anterior.
        this.clearWorld();

        this._walkables.length = 0;
        this._groundInitialized = false;
        this.playerGroundY = 0;

        // 3. Actualizar dimensiones.
        this.mapSize = {
            width,
            height
        };

        // Límites de cámara según el tipo de mapa.
        if (this.limitCamera) {
            const m = this.cameraBoundsMargin + 0.2;
            const wallHeight = environment.walls?.height ?? 5;
            const ceilingY = environment.ceiling?.enabled && environment.ceiling?.y != null
                ? environment.ceiling.y
                : wallHeight;

            this.cameraBounds = {
                minX: m,
                maxX: width - m,
                minZ: m,
                maxZ: height - m,
                minY: 1.3,
                maxY: Math.max(0.5, ceilingY - m) // techo real si existe
            };
        } else {
            this.cameraBounds = null;
        }

        // 4. Actualizar fondo.
        const backgroundColor =
            config.background?.color ??
            map.bgColor ??
            "#87a9bd";

        this._currentMapBackground = new THREE.Color(backgroundColor);
        this.scene.background.copy(this._currentMapBackground);
        // Reinicia la niebla al cambiar de mapa para no heredar la de un
        // escenario abierto anterior. _buildOpenWorld la ajusta si hay horizonte.
        this.scene.fog = new THREE.Fog(this._currentMapBackground.clone(), 60, 220);

        // 5. Crear contenedor del escenario.
        const group = new THREE.Group();

        group.name = `${type}_${map.name ?? "Map"}`;

        // 6. Construir según el tipo.
        switch (type) {

            case "room":
                this._buildRoom(config, group);
                break;

            case "dungeon":
                // Por ahora comparte la estructura básica de habitación.
                this._buildRoom(config, group);
                break;

            case "battle":
                this._buildRoom(config, group);
                break;

            case "open-world":
            default:
                this._buildOpenWorld(map, config, group);
                break;
        }

        // 7. Agregar el escenario a la escena.
        this.worldGroup = group;
        this.scene.add(group);

        // 8. Registrar las superficies caminables.
        this.registerWalkable(group);

        // 9. Centrar la cámara.
        this.target.set(width / 2, 0, height / 2);

        this.updateCameraPose();

        return group;
    }

    /**
     * Construye un mapa abierto.
     *
     * @param {any} map
     * @param {any} config
     * @param {THREE.Group} group
     */
    _buildOpenWorld(map, config, group) {
        const THREE = this.THREE;

        const width = config.width;
        const height = config.height;
        const horizon = config.horizon ?? map.horizon ?? null;
        const hasHorizon = horizon && horizon.enabled !== false;
        const extension = hasHorizon
            ? Math.max(8, Number(horizon.extension ?? 64))
            : 0;
        const layout = hasHorizon ? getHorizonLayout(extension, horizon.distance) : null;
        const terrainExtension = layout?.terrainExtension ?? extension;
        const visualWidth = width + terrainExtension * 2;
        const visualHeight = height + terrainExtension * 2;

        group.name = "OpenWorld3D";

        // El suelo visual se prolonga más allá del límite de colisión. Con
        // horizonte se convierte en una malla que asciende hacia el fondo;
        // dentro del mapa permanece plano y los portales no cambian.
        const geometry = hasHorizon
            ? createOpenWorldGroundGeometry(THREE, {
                width,
                height,
                extension,
                distance: horizon.distance,
                reliefHeight: horizon.reliefHeight,
                biome: horizon.biome
            })
            : new THREE.PlaneGeometry(visualWidth, visualHeight);

        const groundTex = this._createGroundTexture();
        groundTex.repeat.set(visualWidth / 8, visualHeight / 8);

        // Relieve sutil del terreno: el bump usa la misma textura de color
        // (repetida más veces) para dar micro-variedad sin estirar las manchas.
        const groundBump = groundTex;

        const material = new THREE.MeshStandardMaterial({
            map: groundTex,
            bumpMap: groundBump,
            bumpScale: 0.35,
            color: 0xffffff,
            roughness: 1,
            metalness: 0
        });

        const ground = new THREE.Mesh(geometry, material);

        if (hasHorizon) {
            // La malla ya está en coordenadas X/Z del mundo.
            ground.position.set(0, 0, 0);
        } else {
            ground.rotation.x = -Math.PI / 2;
            ground.position.set(width / 2, 0, height / 2);
        }
        ground.receiveShadow = true;
        ground.userData.walkable = true;

        group.add(ground);

        if (hasHorizon) {
            const fogNear = Math.max(1, Number(horizon.fogNear ?? Math.max(40, extension * 0.9)));
            const fogFar = Math.max(
                fogNear + 1,
                Number(horizon.fogFar ?? Math.max(160, extension * 3))
            );
            this.scene.fog = new THREE.Fog(this.scene.background.clone(), fogNear, fogFar);
            group.add(buildHorizon(THREE, {
                width,
                height,
                biome: horizon.biome ?? "nature",
                extension,
                distance: horizon.distance,
                reliefHeight: horizon.reliefHeight,
                mountainHeight: horizon.mountainHeight,
                seed: horizon.seed ?? map.name
            }));
        }

        this.ground = ground;

        // Cuadrícula de referencia.
        this._buildMapGrid(width, height, group);
    }

    /**
     * Construye una habitación rectangular.
     *
     * Coordenadas:
     * X = ancho
     * Z = profundidad
     * Y = altura
     *
     * @param {any} config
     * @param {THREE.Group} group
     */
    _buildRoom(config, group) {
        const THREE = this.THREE;

        const width = config.width;
        const depth = config.height;

        const environment = config.environment ?? {};

        const floorConfig = environment.floor ?? {};
        const wallConfig = environment.walls ?? {};
        const ceilingConfig = environment.ceiling ?? {};

        const wallHeight = wallConfig.height ?? 4;
        const wallThickness = wallConfig.thickness ?? 0.3;

        group.name = "Room3D";

        // --------------------------------------------------
        // SUELO
        // --------------------------------------------------

        if (floorConfig.enabled !== false) {

            const floorGeometry = new THREE.PlaneGeometry(
                width,
                depth
            );

            const floorMaterial = new THREE.MeshStandardMaterial({
                color: floorConfig.color ?? "#777777",
                roughness: 0.95,
                metalness: 0
            });

            const floor = new THREE.Mesh(
                floorGeometry,
                floorMaterial
            );

            floor.rotation.x = -Math.PI / 2;

            floor.position.set(
                width / 2,
                0,
                depth / 2
            );

            floor.receiveShadow = true;
            floor.userData.walkable = true;
            floor.name = "RoomFloor";

            group.add(floor);

            this.ground = floor;
        }

        // --------------------------------------------------
        // PAREDES
        // --------------------------------------------------

        if (wallConfig.enabled !== false) {

            const wallMaterial = new THREE.MeshStandardMaterial({
                color: wallConfig.color ?? "#777777",
                roughness: 0.9,
                metalness: 0
            });

            const sides = {
                north: true,
                south: true,
                east: true,
                west: true,
                ...wallConfig.sides
            };

            /**
             * Crea una pared.
             */
            const createWall = (
                name,
                wallWidth,
                wallHeight,
                wallDepth,
                x,
                y,
                z
            ) => {

                const geometry = new THREE.BoxGeometry(
                    wallWidth,
                    wallHeight,
                    wallDepth
                );

                const wall = new THREE.Mesh(
                    geometry,
                    wallMaterial
                );

                wall.name = name;

                wall.position.set(x, y, z);

                wall.castShadow = true;
                wall.receiveShadow = true;

                group.add(wall);

                return wall;
            };

            const centerY = wallHeight / 2;

            // Norte: Z = 0.
            if (sides.north) {
                createWall(
                    "WallNorth",
                    width + wallThickness * 2,
                    wallHeight,
                    wallThickness,
                    width / 2,
                    centerY,
                    -wallThickness / 2
                );
            }

            // Sur: Z = depth.
            if (sides.south) {
                createWall(
                    "WallSouth",
                    width + wallThickness * 2,
                    wallHeight,
                    wallThickness,
                    width / 2,
                    centerY,
                    depth + wallThickness / 2
                );
            }

            // Oeste: X = 0.
            if (sides.west) {
                createWall(
                    "WallWest",
                    wallThickness,
                    wallHeight,
                    depth,
                    -wallThickness / 2,
                    centerY,
                    depth / 2
                );
            }

            // Este: X = width.
            if (sides.east) {
                createWall(
                    "WallEast",
                    wallThickness,
                    wallHeight,
                    depth,
                    width + wallThickness / 2,
                    centerY,
                    depth / 2
                );
            }
        }

        // --------------------------------------------------
        // TECHO
        // --------------------------------------------------

        if (ceilingConfig.enabled === true) {

            const ceilingGeometry = new THREE.PlaneGeometry(
                width,
                depth
            );

            const ceilingMaterial = new THREE.MeshStandardMaterial({
                color: ceilingConfig.color ?? "#333333",
                roughness: 1,
                metalness: 0,
                side: THREE.DoubleSide
            });

            const ceiling = new THREE.Mesh(
                ceilingGeometry,
                ceilingMaterial
            );

            ceiling.rotation.x = -Math.PI / 2;

            ceiling.position.set(
                width / 2,
                wallHeight,
                depth / 2
            );

            ceiling.name = "RoomCeiling";

            group.add(ceiling);
        }
    }
    /**
     * Construye una cuadrícula de referencia.
     *
     * @param {number} width
     * @param {number} depth
     * @param {THREE.Group} group
     */
    _buildMapGrid(width, depth, group) {
        const THREE = this.THREE;

        const gridPoints = [];
        const tileSize = 1;

        for (let x = 0; x <= width; x += tileSize) {
            gridPoints.push(
                new THREE.Vector3(x, 0.018, 0),
                new THREE.Vector3(x, 0.018, depth)
            );
        }

        for (let z = 0; z <= depth; z += tileSize) {
            gridPoints.push(
                new THREE.Vector3(0, 0.018, z),
                new THREE.Vector3(width, 0.018, z)
            );
        }

        const geometry = new THREE.BufferGeometry()
            .setFromPoints(gridPoints);

        const material = new THREE.LineBasicMaterial({
            color: 0x40583a,
            transparent: true,
            opacity: 0.55
        });

        const grid = new THREE.LineSegments(
            geometry,
            material
        );

        grid.name = "WorldGrid";
        grid.visible = false;

        group.add(grid);

        return grid;
    }

    /**
     * Acepta HTMLImageElement, HTMLCanvasElement o THREE.Texture.(el any es la texture)
     * @param {HTMLImageElement|HTMLCanvasElement|any|null|undefined} source
     * @param {number} width
     * @param {number} height
     */

    setPlayerSprite(source, width = 2, height = 3) {
        const THREE = this.THREE;

        const texture = this.textureManager.get(source);
        if (!texture) return;

        const image = texture.image;
        const imageWidth = image?.naturalWidth || image?.width || 1;
        const imageHeight = image?.naturalHeight || image?.height || 1;

        const aspectRatio = imageWidth / imageHeight;
        const spriteHeight = height;
        const spriteWidth = spriteHeight * aspectRatio;

        if (!this.playerSprite) {
            const material = new THREE.MeshBasicMaterial({
                map: texture,
                transparent: true,
                alphaTest: 0.01,
                depthTest: true,
                depthWrite: false,
                side: THREE.DoubleSide,
                toneMapped: false
            });

            const geometry = new THREE.PlaneGeometry(
                spriteWidth,
                spriteHeight
            );

            // El origen del plano queda en los pies.
            geometry.translate(0, spriteHeight / 2, 0);

            this.playerSprite = new THREE.Mesh(geometry, material);
            this.playerSprite.name = "PlayerVisual";

            this.scene.add(this.playerSprite);
        } else {
            this.playerSprite.geometry.dispose();

            const geometry = new THREE.PlaneGeometry(
                spriteWidth,
                spriteHeight
            );

            geometry.translate(0, spriteHeight / 2, 0);

            this.playerSprite.geometry = geometry;
            this.playerSprite.material.map = texture;
            this.playerSprite.material.needsUpdate = true;
        }

        this.playerSprite.position.y = 0;
        this.playerSprite.visible = this.playerVisible;

        this.updatePlayerBillboard();
    }


    updatePlayerBillboard() {
        if (!this.playerSprite) return;

        const dx = this.camera.position.x - this.playerSprite.position.x;
        const dz = this.camera.position.z - this.playerSprite.position.z;

        // Solo gira horizontalmente.
        // El personaje permanece siempre vertical.
        this.playerSprite.rotation.set(
            0,
            Math.atan2(dx, dz),
            0
        );
    }

    /**
     * Carga (o reutiliza) el modelo 3D del jugador y oculta el sprite.
     * Si la carga falla, el sprite sigue mostrándose.
     *
     * @param {CharacterModel} character
     * @param {{ height?: number }} [options]
     * @returns {Promise<import("../Characters/Model3DManager.js").Model3DInstance | null>}
     */
    async loadPlayerModel(character, options = {}) {
        const config = this.model3d.normalizeConfig(
            character?.getModel3DConfig?.() ?? character?.model3d
        );

        if (!config?.url) return null;

        const height = config.height ?? options.height ?? 1.8;
        const key = `${config.url}|${height}`;

        if (this.playerModel && this._playerModelKey === key) {
            return this.playerModel;
        }

        this._playerModelKey = key;
        const token = ++this._playerModelToken;

        this._disposePlayerModel();

        try {
            const instance = await this.model3d.create(character, { height });
            character.AttachModel3DInstance(instance);

            // Otra carga (o un cambio a sprite) ocurrió mientras se descargaba.
            if (token !== this._playerModelToken) {
                instance.dispose();
                return null;
            }

            this.playerModel = instance;
            this.scene.add(instance.root);

            if (this.playerSprite) {
                this.playerSprite.visible = false;
            }

            return instance;
        } catch (error) {
            console.warn(
                "⚠️ No se pudo cargar el modelo 3D del jugador; se usará el sprite.",
                error
            );

            if (token === this._playerModelToken) {
                this._playerModelKey = null;
            }

            return null;
        }
    }

    /**
     * Elimina el modelo 3D actual del jugador y vuelve a permitir el sprite.
     */
    clearPlayerModel() {
        this._playerModelToken++;
        this._playerModelKey = null;
        this._disposePlayerModel();
    }

    _disposePlayerModel() {
        if (!this.playerModel) return;
        this.playerModel.dispose();
        this.playerModel = null;
    }

    // ------------------------------------------------------------------
    // TERRENO: altura del suelo bajo un punto (x, z)
    // ------------------------------------------------------------------

    /**
     * Registra las mallas de `root` marcadas con userData.walkable = true
     * como superficies sobre las que los personajes pueden caminar.
     * @param {any} root
     */
    registerWalkable(root) {
        if (!root) return;
        root.updateMatrixWorld(true);
        root.traverse((/** @type {any} */ o) => {
            if (o.isMesh && o.userData?.walkable === true && !this._walkables.includes(o)) {
                this._walkables.push(o);
            }
        });
    }

    /** @param {any} root */
    unregisterWalkable(root) {
        if (!root) return;
        const set = new Set();
        root.traverse((/** @type {any} */ o) => set.add(o));
        this._walkables = this._walkables.filter((m) => !set.has(m));
    }

    /**
     * Devuelve la altura (world Y) de la superficie caminable más alta bajo (x, z)
     * que no esté por encima de `maxY`. Si no hay nada, devuelve 0 (suelo base).
     * Para NPCs usar: renderer.getGroundHeight(x, z).
     * @param {number} x
     * @param {number} z
     * @param {number} [maxY]
     */
    getGroundHeight(x, z, maxY = 50) {
        if (this._walkables.length === 0) return 0;
        this._groundRayOrigin.set(x, maxY, z);
        this._groundRaycaster.set(this._groundRayOrigin, this._groundRayDir);
        this._groundRaycaster.near = 0;
        this._groundRaycaster.far = maxY + 10;
        const hits = this._groundRaycaster.intersectObjects(this._walkables, false);
        // La primera intersección es la más cercana al origen (la más alta bajo maxY).
        return hits.length > 0 ? Math.max(0, hits[0].point.y) : 0;
    }

    /**
     * Calcula la altura suavizada del jugador y la guarda en this.playerGroundY.
     * @param {number} x
     * @param {number} z
     * @param {number} dt
     */
    _updatePlayerGround(x, z, dt) {
        const limit = this._groundInitialized
            ? this.playerGroundY + this.maxStepUp
            : 50;
        const targetY = this.getGroundHeight(x, z, limit);

        if (!this._groundInitialized) {
            this.playerGroundY = targetY;
            this._groundInitialized = true;
        } else {
            const k = 1 - Math.exp(-this.groundFollowSpeed * Math.max(dt, 0));
            this.playerGroundY += (targetY - this.playerGroundY) * k;
            if (Math.abs(targetY - this.playerGroundY) < 0.0005) {
                this.playerGroundY = targetY;
            }
        }
        return this.playerGroundY;
    }

    /**
     * @param {{x:number,y:number,direction?:string,state?:string,Stats?:any}} position
     * @param {{x:number,y:number,z?:number}} [cameraTarget]
     * @param {number} [dt]
     */

    /** Oculta al piloto mientras conduce; el coche sigue visible. */
    setPlayerVisible(visible) {
        this.playerVisible = Boolean(visible);
        if (this.playerSprite) {
            this.playerSprite.visible = this.playerVisible && !this.playerModel;
        }
        this.playerModel?.setVisible?.(this.playerVisible);
    }

    updatePlayer(position, cameraTarget, dt = 1 / 60) {
        if (!this.playerVisible) {
            if (this.playerSprite) this.playerSprite.visible = false;
            if (this.playerModel) this.playerModel.setVisible(false);
        }
        // ⛰️ Altura del terreno bajo los pies del jugador. Montado, se le suma
        // el punto de asiento de la montura (riderSeatOffset lo fija el motor
        // al montar y lo resetea a 0 al desmontar).

        const groundY = this._updatePlayerGround(position.x, position.y, dt)
            + (Number(position.riderSeatOffset) || 0);

        // 🧊 Modelo 3D del jugador (si existe).
        if (this.playerModel) {
            this.playerModel.setPosition(position.x, position.y, groundY);
            // Respeta movimientos externos (escenas/scripts) del jugador.
            this.model3d.trackMovementFacing?.(position);
            this.playerModel.setYaw(
                this.model3d.resolveYaw(position, this.camera),
                dt
            );
            this.playerModel.setState(position.state ?? "idle");
            // Un personaje con hp <= 0 NO se oculta: queda tumbado con la animación "death".
            this.playerModel.setVisible(this.playerVisible);
            this.playerModel.update(dt);
        }

        if (this.playerSprite) {
            this.playerSprite.position.set(
                position.x,
                groundY,
                position.y
            );

            // El modelo 3D sustituye al sprite; el piloto puede estar oculto al montar.
            this.playerSprite.visible = this.playerVisible && !this.playerModel;
        }

        const target = cameraTarget
            ? new THREE.Vector3(
                cameraTarget.x,
                cameraTarget.y,
                cameraTarget.z ?? cameraTarget.y
            )
            : new THREE.Vector3(position.x, groundY, position.y);

        this.target.lerp(target, 0.14);

        this.updateCameraPose();

        // Importante: orientar después de actualizar la cámara.
        this.updatePlayerBillboard();
        this.updateCharacterAreaLight(position, groundY);
    }


    /**
 * Modifica los tres ejes de orientación.
 *
 * yaw: giro horizontal.
 * pitch: inclinación vertical.
 * roll: rotación sobre el eje frontal.
 */
    rotateCamera(deltaYaw = 0, deltaPitch = 0, deltaRoll = 0) {
        this.cameraYaw += deltaYaw;

        // Evitamos atravesar los polos de la cámara.
        this.cameraPitch = THREE.MathUtils.clamp(
            this.cameraPitch + deltaPitch,
            THREE.MathUtils.degToRad(2),
            THREE.MathUtils.degToRad(88)
        );
        // console.log(
        //     "Camera Pitch:",
        //     THREE.MathUtils.radToDeg(this.cameraPitch).toFixed(2),
        //     "Camera Yaw:",
        //     THREE.MathUtils.radToDeg(this.cameraYaw).toFixed(2),
        //     "Camera Roll:",
        //     THREE.MathUtils.radToDeg(this.cameraRoll).toFixed(2)
        // );

        this.cameraRoll += deltaRoll;

        this.updateCameraPose();
    }

    /**
     * Zoom óptico de cámara ortográfica, con límites configurables.
     * @param {number} factor
     */
    zoomCamera(factor) {
        this.camera.zoom = THREE.MathUtils.clamp(
            this.camera.zoom * factor,
            this.minCameraZoom,
            this.maxCameraZoom
        );

        this.camera.updateProjectionMatrix();
    }

    /** Reconstruye la posición de la cámara a partir de yaw, pitch y . */
    updateCameraPose() {
        this._focusHeight = THREE.MathUtils.lerp(
            this._focusHeight,
            this._getFocusHeight(),
            0.15
        );

        const focus = this.target.clone();
        focus.y += this._focusHeight;

        const b = this.cameraBounds;
        const clamp = THREE.MathUtils.clamp;

        if (b) {
            focus.x = clamp(focus.x, b.minX, b.maxX);
            focus.y = clamp(focus.y, b.minY, b.maxY);
            focus.z = clamp(focus.z, b.minZ, b.maxZ);
        }

        // --- NUEVO: distancia efectiva acotada al cajón ---
        let distance = this.cameraDistance;
        if (b) {
            const sinP = Math.sin(this.cameraPitch);
            const cosP = Math.cos(this.cameraPitch);
            const sinY = Math.sin(this.cameraYaw);
            const cosY = Math.cos(this.cameraYaw);

            const maxDistY = sinP > 1e-6
                ? (b.maxY - focus.y) / sinP
                : Infinity;
            const maxDistX = Math.abs(sinY * cosP) > 1e-6
                ? (sinY > 0 ? b.maxX - focus.x : focus.x - b.minX) / Math.abs(sinY * cosP)
                : Infinity;
            const maxDistZ = Math.abs(cosY * cosP) > 1e-6
                ? (cosY > 0 ? b.maxZ - focus.z : focus.z - b.minZ) / Math.abs(cosY * cosP)
                : Infinity;

            distance = Math.min(distance, maxDistY, maxDistX, maxDistZ);
            distance = Math.max(distance, this.cameraMinDistance);
        }

        const horizontal = Math.cos(this.cameraPitch) * distance;

        const offset = new THREE.Vector3(
            Math.sin(this.cameraYaw) * horizontal,
            Math.sin(this.cameraPitch) * distance,
            Math.cos(this.cameraYaw) * horizontal
        );

        if (b) {
            let t = 1;
            const limit = (origin, delta, min, max) => {
                if (delta > 1e-6) t = Math.min(t, (max - origin) / delta);
                else if (delta < -1e-6) t = Math.min(t, (min - origin) / delta);
            };

            limit(focus.x, offset.x, b.minX, b.maxX);
            limit(focus.y, offset.y, b.minY, b.maxY);
            limit(focus.z, offset.z, b.minZ, b.maxZ);

            const len = offset.length();
            const minT = Math.min(1, this.cameraMinDistance / Math.max(len, 1e-6));
            t = clamp(Math.max(t, minT), 0, 1);

            offset.multiplyScalar(t);
        }

        this.camera.position.copy(focus).add(offset);

        if (b) {
            const p = this.camera.position;
            p.x = clamp(p.x, b.minX, b.maxX);
            p.y = clamp(p.y, b.minY, b.maxY);
            p.z = clamp(p.z, b.minZ, b.maxZ);
        }

        this.camera.up.set(0, 1, 0);
        this.camera.lookAt(focus);
        this.camera.rotateZ(this.cameraRoll);

        this.camera.updateMatrixWorld(true);
    }
    render() {
        this.composer.render();
    }

    /** Renderiza una escena externa usando el mismo WebGLRenderer/canvas. */
    renderScene(scene, camera) {
        if (!scene || !camera) return;
        const rect = (this.canvas.parentElement ?? this.canvas).getBoundingClientRect();
        camera.aspect = Math.max(1, rect.width) / Math.max(1, rect.height);
        camera.updateProjectionMatrix();
        this.renderer.render(scene, camera);
    }

    clearWorld() {
        if (this.worldGroup) {
            this.scene.remove(this.worldGroup);
            this.worldGroup.traverse((/** @type {{ geometry: { dispose: () => void; }; material: { forEach: (arg0: (m: any) => any) => void; dispose: () => void; }; }} */ object) => {
                if (object instanceof THREE.Mesh) {
                    object.geometry.dispose();
                    if (Array.isArray(object.material)) object.material.forEach(m => m.dispose());
                    else object.material.dispose();
                }
            });
            this.worldGroup = null;
        }
        this.ground = null;
        this.worldBody = null;
    }

    dispose() {
        this._resizeObserver.disconnect();
        this.clearWorld();
        if (this.playerSprite) {
            this.scene.remove(this.playerSprite);
            this.playerSprite.material.dispose();
            this.playerSprite = null;
        }
        this.playerTexture?.dispose();
        this.playerTexture = null;

        // 🧊 Liberar modelos 3D (jugador y NPCs).
        this.clearPlayerModel();
        this.model3d?.dispose();

        this.renderer.dispose();
        this.textureManager.dispose();

        for (const s of [this.sunMesh, this.sunGlow, this.sunRays]) {
            if (!s) continue;
            this.scene.remove(s);
            s.material.map?.dispose();
            s.material.dispose();
        }
        this.sunMesh?.material.map?.dispose();
    }

    /**
     * Actualiza la iluminación según el ciclo día/noche.
     * @param {number} hour Hora entre 0 y 24.
     */
    updateTimeLighting(hour) {
        const THREE = this.THREE;

        hour = ((hour % 24) + 24) % 24;
        this.currentHour = hour;

        const keys = this.lightingKeys;

        // Encontrar los dos perfiles que rodean la hora actual
        let a = keys[0];
        let b = keys[keys.length - 1];

        for (let i = 0; i < keys.length - 1; i++) {
            if (hour >= keys[i].hour && hour <= keys[i + 1].hour) {
                a = keys[i];
                b = keys[i + 1];
                break;
            }
        }

        const range = b.hour - a.hour;

        let t = range > 0
            ? (hour - a.hour) / range
            : 0;

        // Suavizar la interpolación
        t = t * t * (3 - 2 * t);

        const lerp = (/** @type {number} */ x, /** @type {number} */ y) => THREE.MathUtils.lerp(x, y, t);

        // Los valores globales escalan los perfiles día/noche configurados.
        const config = this.lightingConfig;
        const ambientScale = config.ambientIntensity
            / Math.max(0.001, config.baseAmbientIntensity);
        const sunScale = config.sunIntensity
            / Math.max(0.001, config.baseSunIntensity);

        this.ambientLight.intensity = lerp(a.ambient, b.ambient) * ambientScale;
        this.sunLight.intensity = lerp(a.sun, b.sun) * sunScale;

        // Colores ambientales
        this.ambientLight.color.copy(a.ambientColor)
            .lerp(b.ambientColor, t);

        this.ambientLight.groundColor.copy(a.groundColor)
            .lerp(b.groundColor, t);

        this.sunLight.color.copy(a.sunColor)
            .lerp(b.sunColor, t);

        // Color del cielo, respetando el color original del mapa
        const skyMix = lerp(a.skyMix, b.skyMix);

        this._tempSkyColor.copy(a.skyColor)
            .lerp(b.skyColor, t);

        this.skyColor = new THREE.Color("#87ceeb");

        // if (this._currentMapBackground) {
        //     this.scene.background.copy(this._currentMapBackground)
        //         .lerp(this._tempSkyColor, skyMix);
        // }

        this.skyColor.copy(a.skyColor)
            .lerp(b.skyColor, t);

        this.scene.background.copy(this.skyColor);


        // Si el mundo tiene niebla, sincronizarla con el cielo.
        if (this.scene.fog?.color) {
            this.scene.fog.color.copy(this.skyColor);
        }

        // Movimiento del sol de este a oeste.
        // 06:00 = horizonte, 12:00 = punto más alto,
        // 18:00 = horizonte.
        const sunAngle = ((hour - 6) / 12) * Math.PI;
        const sunDistance = 30;

        this.updateSunLight(hour);

        // La referencia diurna se deriva de los perfiles configurados.
        const daySunIntensity = Math.max(
            0.001,
            ...keys.map((key) => key.sun * sunScale)
        );
        const nightFactor = 1 - THREE.MathUtils.clamp(
            this.sunLight.intensity / daySunIntensity,
            0, 1
        );

        this.characterAreaLight.intensity = THREE.MathUtils.lerp(
            config.characterDayIntensity,
            config.characterNightIntensity,
            nightFactor
        );
        this.characterAreaLight.distance = THREE.MathUtils.lerp(
            config.characterDayDistance,
            config.characterNightDistance,
            nightFactor
        );
        this.fillLight.intensity = THREE.MathUtils.lerp(
            config.fillIntensity,
            config.nightFillIntensity,
            nightFactor
        );
        this.scene.environmentIntensity = THREE.MathUtils.lerp(
            config.environmentIntensity,
            config.nightEnvironmentIntensity,
            nightFactor
        );

        // El sprite utiliza MeshBasicMaterial, así que ajustamos
        // su brillo independientemente de las luces de Three.js.
        if (this.playerSprite?.material) {
            const brightness = lerp(1.0, 1.10);

            this.playerSprite.material.color.setRGB(
                brightness,
                brightness,
                brightness
            );
        }

        this.updateSun(hour);
    }

    /**
     * Actualiza la posición de la iluminación local.
     * @param {{ x: any; y: any; }} position
     */
    updateCharacterAreaLight(position, groundY = 0) {
        if (!position) return;

        this.characterAreaLight.position.set(
            position.x,
            groundY + 2.5,
            position.y
        );
    }
    /**
     * Crea una CanvasTexture a partir de una función por píxel.
     * @param {number} size
     * @param {{ (r: any): number[]; (r: any): number[]; (r: any, angle: any): number[]; (arg0: number, arg1: number): [any, any, any, any]; }} fn
     */
    _makeSunTexture(size, fn) {
        const THREE = this.THREE;
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (ctx == null) {
            return;
        }
        const img = ctx.createImageData(size, size);
        const d = img.data;

        for (let py = 0; py < size; py++) {
            for (let px = 0; px < size; px++) {
                // Coordenadas normalizadas: -1..1, r = 1 en el borde.
                const nx = (px + 0.5) / size * 2 - 1;
                const ny = (py + 0.5) / size * 2 - 1;
                const r = Math.hypot(nx, ny);
                const angle = Math.atan2(ny, nx);

                const [cr, cg, cb, ca] = fn(r, angle);

                // Dithering leve para evitar bandas en los degradados.
                const n = (Math.random() - 0.5) / 255 * 2;
                const i = (py * size + px) * 4;
                d[i] = Math.max(0, Math.min(255, (cr + n) * 255));
                d[i + 1] = Math.max(0, Math.min(255, (cg + n) * 255));
                d[i + 2] = Math.max(0, Math.min(255, (cb + n) * 255));
                d[i + 3] = Math.max(0, Math.min(255, (ca + n) * 255));
            }
        }

        ctx.putImageData(img, 0, 0);

        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.generateMipmaps = true;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
        texture.needsUpdate = true;
        return texture;
    }

    /**
     * @param {number} e0
     * @param {number} e1
     * @param {number} x
     */
    _smooth(e0, e1, x) {
        const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
        return t * t * (3 - 2 * t);
    }

    /** Halo amplio y suave. */
    _createSunGlowTexture() {
        return this._makeSunTexture(512, (r) => {
            const falloff =
                0.85 * Math.exp(-r * r * 7) +
                0.25 * Math.exp(-r * 2.4);
            const edge = 1 - this._smooth(0.75, 1, r); // muere antes del borde
            return [1, 0.78, 0.5, falloff * edge];
        });
    }

    /** Disco con borde definido, oscurecimiento de limbo y corona corta. */
    _createSunDiscTexture() {
        const discR = 0.3;

        return this._makeSunTexture(512, (r) => {
            // Disco
            const discAlpha = 1 - this._smooth(discR - 0.012, discR, r);
            const k = Math.min(r / discR, 1);
            const limb = 1 - 0.28 * k * k; // más oscuro hacia el borde

            // Del blanco cálido al amarillo-naranja
            const cr = 1;
            const cg = (0.98 - 0.12 * k * k) * limb + (1 - limb) * 0.2;
            const cb = (0.90 - 0.30 * k * k) * limb;

            // Corona justo fuera del disco
            const corona =
                r > discR
                    ? 0.55 * Math.exp(-(r - discR) * 10) * (1 - this._smooth(0.8, 1, r))
                    : 0;

            const alpha = Math.max(discAlpha, corona);
            return [cr, cg, cb, alpha];
        });
    }

    /** Rayos de luz sutiles alrededor del sol. */
    _createSunRaysTexture() {
        const rays = 14;

        // @ts-ignore
        return this._makeSunTexture(512, (r, angle) => {
            const a = Math.pow(Math.abs(Math.cos(angle * rays / 2)), 18);
            const b = Math.pow(Math.abs(Math.cos(angle * 5 / 2 + 0.7)), 30);
            const pattern = a * 0.7 + b * 0.4;

            const radial =
                Math.exp(-r * 3.2) *
                this._smooth(0.12, 0.3, r) *     // no tapar el disco
                (1 - this._smooth(0.8, 1, r));

            return [1, 0.88, 0.65, pattern * radial * 0.6];
        });
    }


    /**
     * @param {number} hour
     */
    updateSun(hour) {
        const THREE = this.THREE;

        hour = ((hour % 24) + 24) % 24;

        // Movimiento del sol:
        // 06:00 amanecer
        // 12:00 mediodía
        // 18:00 ocaso
        const angle = ((hour - 6) / 12) * Math.PI;

        const x = Math.cos(angle) * this.sunDistance;
        const y = Math.sin(angle) * this.sunDistance;
        const z = 8;

        const position = new THREE.Vector3(x, y, z);

        this.sunMesh.position.copy(position);
        this.sunGlow.position.copy(position);



        // El sol desaparece gradualmente al acercarse al horizonte.
        const height = y / this.sunDistance;

        const fade = THREE.MathUtils.smoothstep(
            height,
            0.02,
            0.20
        );

        this.sunMesh.material.opacity = fade;
        this.sunGlow.material.opacity = fade * 0.75;

        this.sunMesh.visible = fade > 0.001;
        this.sunGlow.visible = fade > 0.001;


        this.sunRays.position.copy(position);
        this.sunRays.material.opacity = fade * 0.45;
        this.sunRays.visible = fade > 0.001;
        // El tamaño del halo aumenta ligeramente cerca del horizonte.
        const glowSize = THREE.MathUtils.lerp(12, 19, 1 - fade);

        this.sunGlow.scale.set(glowSize, glowSize, 1);

        // Color del disco según su altura.
        const sunsetColor = new THREE.Color("#ff914d");
        const middayColor = new THREE.Color("#fff5d6");

        this.sunMesh.material.color.copy(sunsetColor)
            .lerp(middayColor, fade);

        this.sunGlow.material.color.copy(sunsetColor)
            .lerp(middayColor, fade);
    }

    _createSunObjects() {
        const THREE = this.THREE;

        const makeSprite = (/** @type {any} */ texture, /** @type {number} */ scale, /** @type {number} */ opacity, /** @type {number} */ order) => {
            const sprite = new THREE.Sprite(
                new THREE.SpriteMaterial({
                    map: texture,
                    transparent: true,
                    opacity,
                    blending: THREE.AdditiveBlending,
                    depthWrite: false,
                    depthTest: false,
                    fog: false,
                    toneMapped: false
                })
            );
            sprite.scale.set(scale, scale, 1);
            sprite.renderOrder = order;
            sprite.frustumCulled = false;
            return sprite;
        };

        this.sunGlow = makeSprite(this._createSunGlowTexture(), 30, 0.55, 10);
        this.sunRays = makeSprite(this._createSunRaysTexture(), 26, 0.45, 11);
        this.sunMesh = makeSprite(this._createSunDiscTexture(), 9, 1.0, 12);


        this.scene.add(this.sunGlow, this.sunRays, this.sunMesh);
        this.sunGlow.visible = this.sunMesh.visible = this.sunRays.visible = false;
    }

    _setupSunShadows() {
        const s = this.sunLight;
        s.castShadow = true;
        // Sombras AAA: mapa de 2048² y área amplia alrededor del jugador.
        s.shadow.mapSize.set(2048, 2048);
        s.shadow.bias = -0.00025;
        s.shadow.normalBias = 0.045;
        s.shadow.radius = 3;

        const r = 45; // área cubierta alrededor del jugador
        const cam = s.shadow.camera;
        cam.left = -r; cam.right = r;
        cam.top = r; cam.bottom = -r;
        cam.near = 1; cam.far = 200;
        cam.updateProjectionMatrix();

        this.scene.add(s.target);
    }

    /**
     * Posiciona el sol siguiendo la cámara, con una elevación que deja sombras visibles.
     * @param {number} hour
     */
    updateSunLight(hour) {
        const angle = ((hour - 6) / 12) * Math.PI;

        // La componente z fija evita que al mediodía el sol quede vertical.
        this._sunDir.set(
            Math.cos(angle),
            Math.sin(angle) * 0.85,
            0.55
        ).normalize();

        // Redondeo para que la sombra no "tiemble" al moverse.
        const snap = 0.25;
        const tx = Math.round(this.target.x / snap) * snap;
        const tz = Math.round(this.target.z / snap) * snap;

        const ty = this.target.y;
        this.sunLight.target.position.set(tx, ty, tz);
        this.sunLight.position.set(
            tx + this._sunDir.x * 60,
            ty + this._sunDir.y * 60,
            tz + this._sunDir.z * 60
        );
        this.sunLight.target.updateMatrixWorld();

        // El relleno viene del lado contrario al sol y no genera otro mapa
        // de sombras; solo recupera detalle en las zonas omitidas.
        this.fillLight.target.position.set(tx, ty, tz);
        this.fillLight.position.set(
            tx - this._sunDir.x * 35,
            ty + 25,
            tz - this._sunDir.z * 35
        );
        this.fillLight.target.updateMatrixWorld();
    }

    /** Activa sombras en los objetos del mundo (casas, árboles, etc.). */
    enableShadows(root = this.scene) {
        root.traverse((/** @type {{ isMesh: any; userData: { _shadowSet: boolean; }; castShadow: boolean; receiveShadow: boolean; }} */ o) => {
            if (!o.isMesh || o === this.ground || o === this.playerSprite) return;
            if (o.userData._shadowSet) return;
            o.castShadow = true;
            o.receiveShadow = true;
            o.userData._shadowSet = true;
        });
    }

    _createGroundTexture() {
        const THREE = this.THREE;
        const size = 1024;
        const c = document.createElement("canvas");
        c.width = c.height = size;
        const ctx = c.getContext("2d");
        if (ctx == null) return;

        // Base de césped con gradiente sutil para evitar planos monocromos.
        const base = ctx.createLinearGradient(0, 0, size, size);
        base.addColorStop(0, "#74bd4f");
        base.addColorStop(0.5, "#6fb84a");
        base.addColorStop(1, "#67ae45");
        ctx.fillStyle = base;
        ctx.fillRect(0, 0, size, size);

        // Manchas grandes de vegetación (variación a escala de mapa).
        for (let i = 0; i < 220; i++) {
            const x = Math.random() * size;
            const y = Math.random() * size;
            const r = 30 + Math.random() * 90;
            const light = Math.random() > 0.5;
            ctx.fillStyle = light
                ? `rgba(180,225,105,${0.04 + Math.random() * 0.06})`
                : `rgba(70,130,60,${0.04 + Math.random() * 0.05})`;

            for (const ox of [-size, 0, size]) {
                for (const oy of [-size, 0, size]) {
                    ctx.beginPath();
                    ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
        }

        // Manchas medianas.
        for (let i = 0; i < 900; i++) {
            const x = Math.random() * size;
            const y = Math.random() * size;
            const r = 8 + Math.random() * 26;
            const light = Math.random() > 0.45;
            ctx.fillStyle = light
                ? `rgba(190,235,110,${0.05 + Math.random() * 0.07})`
                : `rgba(60,140,60,${0.03 + Math.random() * 0.04})`;

            for (const ox of [-size, 0, size]) {
                for (const oy of [-size, 0, size]) {
                    ctx.beginPath();
                    ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
        }

        // Briznas de hierba: trazos finos para detalle a corta distancia.
        for (let i = 0; i < 5200; i++) {
            const x = Math.random() * size;
            const y = Math.random() * size;
            const len = 3 + Math.random() * 7;
            const lean = (Math.random() - 0.5) * 4;
            const light = Math.random() > 0.5;
            ctx.strokeStyle = light
                ? `rgba(205,240,130,${0.25 + Math.random() * 0.3})`
                : `rgba(70,140,60,${0.2 + Math.random() * 0.25})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + lean, y - len);
            ctx.stroke();
        }

        // Puntos de tierra/flores dispersas para romper la uniformidad.
        for (let i = 0; i < 260; i++) {
            const x = Math.random() * size;
            const y = Math.random() * size;
            const r = 1 + Math.random() * 2.5;
            const dirt = Math.random() > 0.6;
            ctx.fillStyle = dirt
                ? `rgba(120,100,70,${0.15 + Math.random() * 0.2})`
                : `rgba(230,230,180,${0.1 + Math.random() * 0.15})`;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
        }

        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
        return tex;
    }

    /** Altura del punto de enfoque según el zoom actual. */
    _getFocusHeight() {
        const THREE = this.THREE;

        const t = THREE.MathUtils.clamp(
            (this.camera.zoom - this.focusStartZoom) /
            (this.maxCameraZoom - this.focusStartZoom),
            0,
            1
        );

        // smoothstep para que la transición no sea brusca
        const eased = t * t * (3 - 2 * t);

        return this.focusHeightAtMaxZoom * eased;
    }

}