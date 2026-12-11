//@ts-check
// @ts-ignore
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { TextureManager } from "../Characters/TextureManager.js";
import { Model3DManager } from "../Characters/Model3DManager.js";
import { CharacterModel } from "../../../Common/CharacterModel.js";
import { GameMap } from "../../OpenWordModules/Models.js";
import { RoomEnvironment } from "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/environments/RoomEnvironment.js";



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
     * @param {{ cameraHeight?: number; background?: any; cameraPitchDegrees?: any; cameraDistance?: any; cameraFov?: any; minCameraZoom?: any; maxCameraZoom?: any; cameraZoom?: any; }} options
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
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;



        this.renderer.autoClear = true;
        this.renderer.sortObjects = true;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
        this.renderer.setPixelRatio(dpr);
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;

        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        //this.renderer.shadowMap.type = THREE.PCFShadowMap;
        //this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMapping = THREE.NeutralToneMapping;
        this.scene.environmentIntensity = 0.4;
        this.renderer.toneMappingExposure = 0.9;

        // Luces con un poco más de separación entre sombra y luz directa
        this.ambientLight = new THREE.HemisphereLight(
            0xfff6ea,
            0x4a5540,
            1.15
        );
        this.sunLight = new THREE.DirectionalLight(
            0xfff1d6,
            2.6
        );

        //  this.ambientLight = new THREE.HemisphereLight(
        //     0xffffff,
        //     0x59634b,
        //     1.8
        // );

        // this.sunLight = new THREE.DirectionalLight(
        //     0xffffff,
        //     2.2
        // );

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
        //SE COMENTA PORQUE NO TIENE SENTIDO POR EL MOEMTNO
        //this._createPlayerShadow();
        this.scene.fog = new THREE.Fog(0x87a9bd, 35, 140);

        this.sunLight.position.set(10, 20, 8);

        this.scene.add(
            this.ambientLight,
            this.sunLight
        );

        this.lightingKeys = [
            {
                hour: 8, ambient: 1.15, sun: 2.6,
                ambientColor: "#cfe4ff", groundColor: "#8fa860",
                sunColor: "#ffe6bf", skyColor: "#8cc8f0", skyMix: 0
            },
            {
                hour: 12, ambient: 1.15, sun: 3.0,
                ambientColor: "#d6e8ff", groundColor: "#9bb668",
                sunColor: "#fff6e0", skyColor: "#6dbcf5", skyMix: 0
            },
            {
                hour: 15, ambient: 1.05, sun: 2.8,
                ambientColor: "#d6e4f5", groundColor: "#92a862",
                sunColor: "#ffeac2", skyColor: "#78b8e8", skyMix: 0.05
            },
            {
                hour: 17, ambient: 0.85, sun: 1.9,
                ambientColor: "#f2c9b0", groundColor: "#7d6a4a",
                sunColor: "#ffab6b", skyColor: "#e0a27a", skyMix: 0.45
            }, {
                hour: 19, ambient: 0.35, sun: 0.05, ambientColor: "#596b91", groundColor: "#202c48", sunColor: "#7186c2", skyColor: "#17233e", skyMix: 1
            },
            {
                hour: 21, ambient: 0.22, sun: 0, ambientColor: "#34415e", groundColor: "#141e34", sunColor: "#465a86", skyColor: "#0b1428", skyMix: 1
            },
            {
                hour: 24, ambient: 0.18, sun: 0, ambientColor: "#24304b", groundColor: "#10182b", sunColor: "#34466c", skyColor: "#07101f", skyMix: 1
            }
        ];


        // Convertir los colores a THREE.Color una sola vez
        for (const key of this.lightingKeys) {
            key.ambientColor = new THREE.Color(key.ambientColor);
            key.groundColor = new THREE.Color(key.groundColor);
            key.sunColor = new THREE.Color(key.sunColor);
            key.skyColor = new THREE.Color(key.skyColor);
        }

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

        // 2. Configurar el Bloom
        const bloomPassOld = new UnrealBloomPass(
            new THREE.Vector2(window.innerWidth, window.innerHeight),
            0.8,  // strength (intensidad del halo)
            0.4,  // radius (qué tanto se expande el brillo)
            1.0   // threshold (umbral: 1.0 = solo brilla lo que tenga emisión > 1)
        );
        this.bloomPass = new UnrealBloomPass(
            new THREE.Vector2(window.innerWidth, window.innerHeight),
            0.3,  // strength: más contenido para no lavar ni inflar brillos
            0.35, // radius
            1.05  // threshold
        );
        this.composer.addPass(this.bloomPass);

        // 3. OutputPass (mantiene los colores y el tone mapping correctos)
        const outputPass = new OutputPass();
        this.composer.addPass(outputPass);

        this.resize();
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
                environment: {}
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
        if (true
            //type === "room" || type === "dungeon" || type === "battle"
        ) {
            const m = this.cameraBoundsMargin;
            const wallHeight = environment.walls?.height ?? 10;

            this.cameraBounds = {
                minX: m,
                maxX: width - m,
                minZ: m,
                maxZ: height - m,
                minY: 1.3,
                maxY: Math.max(0.5, wallHeight - m) // techo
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

        group.name = "OpenWorld3D";

        const geometry = new THREE.PlaneGeometry(width, height);

        const groundTex = this._createGroundTexture();
        groundTex.repeat.set(width / 8, height / 8);

        const material = new THREE.MeshStandardMaterial({
            map: groundTex,
            color: 0xffffff,
            roughness: 1,
            metalness: 0
        });

        const ground = new THREE.Mesh(geometry, material);

        ground.rotation.x = -Math.PI / 2;
        ground.position.set(width / 2, 0, height / 2);
        ground.receiveShadow = true;
        ground.userData.walkable = true;

        group.add(ground);

        this.ground = ground;

        // Mantener el cuerpo sólido original.
        this._buildWorldBody({
            w: width,
            h: height,
            bodyDepth: map.bodyDepth
        }, group);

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
        this.playerSprite.visible = true;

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

    updatePlayer(position, cameraTarget, dt = 1 / 60) {
        // ⛰️ Altura del terreno bajo los pies del jugador.
        const groundY = this._updatePlayerGround(position.x, position.y, dt);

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
            this.playerModel.setVisible(true);
            this.playerModel.update(dt);
        }

        if (this.playerSprite) {
            this.playerSprite.position.set(
                position.x,
                groundY,
                position.y
            );

            // El modelo 3D sustituye al sprite del jugador.
            if (this.playerModel) {
                this.playerSprite.visible = false;
            }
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

        if (this.playerShadow) {
            const k = 0.5 / Math.max(this._sunDir.y, 0.25); // más larga con sol bajo
            this.playerShadow.position.set(
                position.x - this._sunDir.x * k * 0.5,
                groundY + 0.03,
                position.y - this._sunDir.z * k * 0.5
            );
        }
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

        // El punto que mira la cámara también debe quedar dentro del recinto.
        if (b) {
            focus.x = clamp(focus.x, b.minX, b.maxX);
            focus.y = clamp(focus.y, b.minY, b.maxY);
            focus.z = clamp(focus.z, b.minZ, b.maxZ);
        }

        const horizontal = Math.cos(this.cameraPitch) * this.cameraDistance;

        const offset = new THREE.Vector3(
            Math.sin(this.cameraYaw) * horizontal,
            Math.sin(this.cameraPitch) * this.cameraDistance,
            Math.cos(this.cameraYaw) * horizontal
        );

        if (b) {
            // Acorta el vector de órbita hasta el primer límite que toque.
            let t = 1;
            const limit = (origin, delta, min, max) => {
                if (delta > 1e-6) t = Math.min(t, (max - origin) / delta);
                else if (delta < -1e-6) t = Math.min(t, (min - origin) / delta);
            };

            limit(focus.x, offset.x, b.minX, b.maxX);
            limit(focus.y, offset.y, b.minY, b.maxY);
            limit(focus.z, offset.z, b.minZ, b.maxZ);

            // Nunca más cerca que cameraMinDistance (si cabe).
            const len = offset.length();
            const minT = Math.min(1, this.cameraMinDistance / Math.max(len, 1e-6));
            t = clamp(Math.max(t, minT), 0, 1);

            offset.multiplyScalar(t);
        }

        this.camera.position.copy(focus).add(offset);

        // Seguro final por si el mínimo de distancia empujó la cámara fuera.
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
        //this.renderer.render(this.scene, this.camera);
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
        if (this.playerShadow) {
            this.scene.remove(this.playerShadow);
            this.playerShadow.material.map.dispose();
            this.playerShadow.material.dispose();
            this.playerShadow.geometry.dispose();
        }
    }

    debugDepth() {
        if (!this.playerSprite) return;

        console.log("PLAYER:", {
            position: this.playerSprite.position.toArray(),
            depthTest: this.playerSprite.material.depthTest,
            depthWrite: this.playerSprite.material.depthWrite,
            renderOrder: this.playerSprite.renderOrder,
            visible: this.playerSprite.visible
        });
        console.log("PLAYER:", {
            position: this.playerSprite.position.toArray(),
            distanceToCamera: this.playerSprite.position.distanceTo(
                this.camera.position
            ),
            depthTest: this.playerSprite.material.depthTest,
            depthWrite: this.playerSprite.material.depthWrite
        });

        console.log("SCENE OBJECTS:");

        this.scene.traverse((/** @type {{ isMesh: any; isSprite: any; name: any; type: any; getWorldPosition: (arg0: any) => { (): any; new (): any; toArray: { (): any; new (): any; }; distanceTo: { (arg0: any): any; new (): any; }; }; renderOrder: any; material: { depthTest: any; depthWrite: any; }; visible: any; parent: { name: any; }; }} */ object) => {
            if (object.isMesh || object.isSprite) {
                console.log({
                    name: object.name,
                    type: object.type,
                    position: object.getWorldPosition(
                        new THREE.Vector3()
                    ).toArray(),
                    renderOrder: object.renderOrder,
                    depthTest: object.material?.depthTest,
                    depthWrite: object.material?.depthWrite
                });
                const material = object.material;
                console.log({
                    name: object.name,
                    type: object.type,
                    position: object.getWorldPosition(
                        new THREE.Vector3()
                    ).toArray(),
                    distanceToCamera: object.getWorldPosition(
                        new THREE.Vector3()
                    ).distanceTo(this.camera.position),
                    renderOrder: object.renderOrder,
                    depthTest: material?.depthTest,
                    depthWrite: material?.depthWrite,
                    visible: object.visible,
                    parent: object.parent?.name
                });
            }
        });

    }
    debugCameraDepth() {
        if (!this.playerSprite) return;

        this.camera.updateMatrixWorld(true);

        const playerPosition = this.playerSprite.position.clone();
        playerPosition.y += this.playerSprite.scale.y / 2;

        const playerView = playerPosition.clone()
            .applyMatrix4(this.camera.matrixWorldInverse);

        console.log("PLAYER DEPTH:", -playerView.z);

        this.scene.traverse((/** @type {{ isMesh: any; parent: any; getWorldPosition: (arg0: any) => any; }} */ object) => {
            if (!object.isMesh) return;

            const parent = object.parent;
            const worldObject = parent?.userData?.worldObject;

            if (!worldObject) return;

            const position = object.getWorldPosition(
                new THREE.Vector3()
            );

            const viewPosition = position.clone()
                .applyMatrix4(this.camera.matrixWorldInverse);

            console.log({
                house: parent.name,
                position: position.toArray(),
                depth: -viewPosition.z,
                playerDepth: -playerView.z,
                closerThanPlayer: -viewPosition.z < -playerView.z
            });
        });
    }
    getWorldMeshes() {
        /**
         * @type {any[]}
         */
        const meshes = [];

        this.scene.traverse((/** @type {{ isMesh: any; }} */ object) => {
            if (object.isMesh) {
                meshes.push(object);
            }
        });

        return meshes;
    }


    /**
     * Actualiza la iluminación según el ciclo día/noche.
     * @param {number} hour Valor entre 0 y 1.
     */
    updateTimeLighting(hour) {
        const THREE = this.THREE;

        hour = ((hour % 24) + 24) % 24;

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

        // Intensidad de las luces
        this.ambientLight.intensity = lerp(a.ambient, b.ambient);
        this.sunLight.intensity = lerp(a.sun, b.sun);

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

        // Intensidad de la iluminación cercana al personaje
        const nightFactor = 1 - THREE.MathUtils.clamp(
            (this.ambientLight.intensity - 0.18) / (0.9 - 0.18),
            0, 1
        );

        this.characterAreaLight.intensity = lerp(0.15, 1.0);
        this.characterAreaLight.distance = lerp(5, 7);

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
        if (this.playerShadow) {
            this.playerShadow.material.opacity =
                0.35 + 0.65 * THREE.MathUtils.clamp(this.sunLight.intensity / 2.5, 0, 1);
        }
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
        s.shadow.mapSize.set(1024, 1024); // 1024 si necesitas rendimiento
        s.shadow.bias = -0.0004;
        s.shadow.normalBias = 0.03;
        s.shadow.radius = 3;

        const r = 30; // área cubierta alrededor del jugador
        const cam = s.shadow.camera;
        cam.left = -r; cam.right = r;
        cam.top = r; cam.bottom = -r;
        cam.near = 1; cam.far = 140;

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
    }

    /** Activa sombras en los objetos del mundo (casas, árboles, etc.). */
    enableShadows(root = this.scene) {
        root.traverse((/** @type {{ isMesh: any; userData: { _shadowSet: boolean; }; castShadow: boolean; receiveShadow: boolean; }} */ o) => {
            if (!o.isMesh || o === this.ground || o === this.playerSprite) return;
            if (o === this.playerShadow || o.userData._shadowSet) return;
            o.castShadow = true;
            o.receiveShadow = true;
            o.userData._shadowSet = true;
        });
    }

    /** El personaje es un plano billboard, así que usa una sombra falsa en el suelo. */
    _createPlayerShadow() {

        const THREE = this.THREE;
        const shadowCanvas = document.createElement("canvas");
        shadowCanvas.width = shadowCanvas.height = 128;
        const ctx = shadowCanvas.getContext("2d");
        if (ctx == null) {
            return
        }
        const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
        g.addColorStop(0, "rgba(0,0,0,0.55)");
        g.addColorStop(0.6, "rgba(0,0,0,0.25)");
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 128, 128);

        this.playerShadow = new THREE.Mesh(
            new THREE.PlaneGeometry(1.1, 1.1),
            new THREE.MeshBasicMaterial({
                map: new THREE.CanvasTexture(shadowCanvas),
                transparent: true,
                depthWrite: false,
                toneMapped: false
            })
        );
        this.playerShadow.rotation.x = -Math.PI / 2;
        this.playerShadow.renderOrder = 1;
        this.scene.add(this.playerShadow);
    }

    /** Textura procedural para romper la uniformidad del suelo. */
    /**
     * Construye el "cuerpo" del mundo: cuatro paredes de tierra y una base,
     * de modo que el mapa sea un bloque sólido (no una hoja plana) y no se
     * pueda ver por debajo ni por los lados, sea cual sea el pitch.
     * @param {{w:number,h:number,bodyDepth?:number}} map
     * @param {any} group
     */
    _buildWorldBody(map, group) {
        const THREE = this.THREE;
        const w = map.w;
        const h = map.h;
        const d = map.bodyDepth ?? 14;

        const earthTex = this._createEarthTexture();
        const body = new THREE.Group();
        body.name = "WorldBody";

        /**
         * @param {number} width  ancho del plano
         * @param {number} height alto del plano
         * @param {any} mat
         * @param {number} repeatU repeticiones horizontales de la textura
         */
        const makePlane = (width, height, mat, repeatU) => {
            const geo = new THREE.PlaneGeometry(width, height);
            const uv = geo.attributes.uv;
            for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * repeatU);
            return new THREE.Mesh(geo, mat);
        };

        const wallMat = new THREE.MeshStandardMaterial({
            map: earthTex,
            roughness: 1,
            metalness: 0,
            side: THREE.FrontSide
        });
        // La textura cubre d/2 unidades de ancho para mantener la proporción.
        const rep = (/** @type {number} */ len) => Math.max(1, len / (d / 2));

        // Norte (z = 0), mira hacia -Z.
        const north = makePlane(w, d, wallMat, rep(w));
        north.position.set(w / 2, -d / 2, 0);
        north.rotation.y = Math.PI;

        // Sur (z = h), mira hacia +Z.
        const south = makePlane(w, d, wallMat, rep(w));
        south.position.set(w / 2, -d / 2, h);

        // Oeste (x = 0), mira hacia -X.
        const west = makePlane(h, d, wallMat, rep(h));
        west.position.set(0, -d / 2, h / 2);
        west.rotation.y = -Math.PI / 2;

        // Este (x = w), mira hacia +X.
        const east = makePlane(h, d, wallMat, rep(h));
        east.position.set(w, -d / 2, h / 2);
        east.rotation.y = Math.PI / 2;

        // Base (mira hacia abajo).
        const bottomMat = new THREE.MeshStandardMaterial({
            color: 0x1c1410,
            roughness: 1,
            metalness: 0
        });
        const bottom = new THREE.Mesh(new THREE.PlaneGeometry(w, h), bottomMat);
        bottom.rotation.x = Math.PI / 2;
        bottom.position.set(w / 2, -d, h / 2);

        for (const m of [north, south, west, east, bottom]) {
            m.castShadow = false;
            m.receiveShadow = false;
            body.add(m);
        }

        group.add(body);
        this.worldBody = body;
    }

    /**
     * Textura vertical de estratos: labio de hierba arriba, tierra en el
     * medio y roca oscura al fondo. Es tileable en horizontal.
     */
    _createEarthTexture() {
        const THREE = this.THREE;
        const W = 256;
        const H = 512;
        const c = document.createElement("canvas");
        c.width = W;
        c.height = H;
        const ctx = c.getContext("2d");
        if (ctx == null) return null;

        // Degradado vertical: hierba -> tierra -> roca.
        const grad = ctx.createLinearGradient(0, 0, 0, H);
        grad.addColorStop(0.00, "#5f8a47");
        grad.addColorStop(0.04, "#5f8a47");
        grad.addColorStop(0.05, "#6b4f35");
        grad.addColorStop(0.35, "#5a4130");
        grad.addColorStop(0.70, "#3f3026");
        grad.addColorStop(1.00, "#1f1813");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);

        // Estratos horizontales suaves.
        for (let i = 0; i < 14; i++) {
            const y = H * 0.08 + Math.random() * H * 0.9;
            const th = 2 + Math.random() * 7;
            ctx.fillStyle = Math.random() > 0.5
                ? `rgba(0,0,0,${0.06 + Math.random() * 0.1})`
                : `rgba(255,220,180,${0.03 + Math.random() * 0.05})`;
            ctx.fillRect(0, y, W, th);
        }

        // Manchas y piedrecitas (con wrap horizontal para que no se note el corte).
        for (let i = 0; i < 500; i++) {
            const x = Math.random() * W;
            const y = H * 0.06 + Math.random() * H * 0.94;
            const r = 1 + Math.random() * 6;
            ctx.fillStyle = Math.random() > 0.5
                ? `rgba(20,12,8,${0.08 + Math.random() * 0.15})`
                : `rgba(190,160,130,${0.05 + Math.random() * 0.1})`;
            for (const ox of [-W, 0, W]) {
                ctx.beginPath();
                ctx.arc(x + ox, y, r, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
        return tex;
    }

    _createGroundTexture() {
        const THREE = this.THREE;
        const size = 512;
        const c = document.createElement("canvas");
        c.width = c.height = size;
        const ctx = c.getContext("2d");
        if (ctx == null) return;

        ctx.fillStyle = "#6fb84a";
        ctx.fillRect(0, 0, size, size);

        for (let i = 0; i < 1100; i++) {
            const x = Math.random() * size;
            const y = Math.random() * size;
            const r = 5 + Math.random() * 20;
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

        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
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
