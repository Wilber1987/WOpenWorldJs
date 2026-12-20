//@ts-check
// --------------------------------------------------
// Models
import { CharacterModel } from "../../Common/CharacterModel.js";
import { WorldObject } from "../OpenWorld3DModules/Objects/WorldObjectModels.js";



export class GameMap {

    /**
     * @param {string} name
     * @param {any} w 64/48/32
     * @param {any} h 36/27/18
     * @param {Object<string, any>} opts
     */
    constructor(name, w, h, opts = {}) {
        this.name = name;
        this.w = w;
        this.h = h;

        // Tipo de escenario que ThreeWorldRenderer debe construir.
        this.type = opts.type ?? opts.mapType ?? 'open-world';
        this.battleMap = opts.battleMap
        const validTypes = [
            'open-world',
            'room',
            'dungeon',
            'battle'
        ];

        if (!validTypes.includes(this.type)) {
            console.warn(
                `Tipo de mapa "${this.type}" no reconocido. Se utilizará open-world.`
            );

            this.type = 'open-world';
        }

        // Configuración visual y física del escenario.
        const isEnclosed = this.type === 'room' ||
            this.type === 'dungeon' ||
            this.type === 'battle';

        const environment = opts.environment ?? {};

        this.environment = {
            floor: {
                enabled: true,
                color: '#777777',
                texture: null,
                ...environment.floor
            },

            walls: {
                ...{
                    enabled: isEnclosed,
                    height: 7,
                    thickness: 0.3,
                    color: '#777777'
                },
                ...environment.walls,

                sides: {
                    north: true,
                    south: true,
                    east: true,
                    west: true,
                    ...environment.walls?.sides
                }
            },

            ceiling: {
                enabled: false,
                color: '#333333',
                ...environment.ceiling
            },

            lighting: {
                ambient: 0.8,
                ...environment.lighting
            }
        };
        /**
         * @type {WorldObject[]}
         */
        this.objects = [];

        this.bgColor = opts.bgColor || '#4aa3ff';
        this.bgImage = null;
        this.spawnX = opts.spawnX ?? 2;
        this.spawnY = opts.spawnY ?? 2;
        this.enemies = opts.enemies || []; // Enemigos disponibles en este mapa

        /**@type {Array<CharacterModel>} */
        this.NPCs = opts.NPCs ?? []; // Nuevo array independiente para NPCs agregado en options si no esta disponible cra un array vacio
        this.NPCs.forEach(npc => {
            npc.ChargeBasicSprites()
        });
        this.backgroundImage = null
        if (opts.backgroundImage) {
            this.backgroundImage = this.getBackgroundImage(opts.backgroundImage)
        }
        this.battleBackgrond = null
        if (opts.battleBackgrond) {
            this.battleBackgrond = this.getBackgroundImage(opts.battleBackgrond)
        }

        this.factorPerspectiva = opts.factorPerspectiva ?? 0.5;
        this.usarPerspectiva = opts.factorPerspectiva > 0;
        this.minScalePerspectiva = opts.minScalePerspectiva ?? this.getMinScale();
        this.NPCs.forEach(npc => {
            npc.ChargeBasicSprites()
        });
        this.mapOverlay = null
        if (opts.mapOverlay) {
            this.mapOverlay = this.getBackgroundImage(opts.mapOverlay)
        }
    }
    getMinScale() {
        console.log(this.minScalePerspectiva);

        return 0.3 //-1 / (this.factorPerspectiva + 1)/TODO
    }
    /**
     * Devuelve la configuración que ThreeWorldRenderer
     * necesita para construir el escenario.
     */
    getRenderConfig() {
        return {
            type: this.type,

            width: this.w,
            height: this.h,

            background: {
                color: this.bgColor,
                image: this.backgroundImage
            },

            environment: {
                floor: { ...this.environment.floor },
                walls: {
                    ...this.environment.walls,
                    sides: { ...this.environment.walls.sides }
                },
                ceiling: {
                    ...this.environment.ceiling,
                    y: this.environment.ceiling.y ?? null
                },
                lighting: { ...this.environment.lighting },
            },
            spawn: {
                x: this.spawnX,
                y: this.spawnY
            },

        };
    }
    /**
     * @param {WorldObject} object
     */
    place(object) {
        if (!(object instanceof WorldObject)) {
            throw new TypeError("GameMap.place() requiere una instancia de WorldObject");
        }
        this.objects ??= [];
        this.objects.push(object);
        this.refreshEnvironmentFromObjects();   // ← actualiza entorno
        return object;
    }
    /**
     * Recalcula el entorno (altura de muros y techo) a partir de los objetos
     * colocados con place(). Llama a esto después de place() si añades
     * estructuras que definen su propia altura.
     */
    refreshEnvironmentFromObjects() {
        let maxWallHeight = this.environment.walls.height ?? 4;
        let hasCeiling = this.environment.ceiling.enabled === true;
        let ceilingY = null;

        for (const o of this.objects) {
            const cfg = o?.config ?? o?.constructor?.config ?? null;
            if (!cfg) continue;

            if (typeof cfg.wallHeight === "number") {
                maxWallHeight = Math.max(maxWallHeight, cfg.wallHeight);
            }
            if (cfg.hasCeiling) {
                hasCeiling = true;
                // Convención: techo = 0.12 + wallHeight + 0.07 (como en los shells)
                const y = (o._ceilingY ?? (0.12 + (cfg.wallHeight ?? 2.7) + 0.07));
                ceilingY = ceilingY === null ? y : Math.max(ceilingY, y);
            }
        }

        this.environment.walls.height = maxWallHeight;
        this.environment.ceiling.enabled = hasCeiling;
        if (ceilingY !== null) this.environment.ceiling.y = ceilingY;
    }

    /**
     * @param {WorldObject} mapObject
     */
    addObject(mapObject) {
        this.objects.push(mapObject);
    }
    /**
     * @param {number} tx
     * @param {number} ty
     */
    // En Models.js - método isBlocked() actualizado
    /**
     * @param {number} tx
     * @param {number} ty
     * @param {number} scale
     */
    isBlocked(tx, ty, scale = 1, { skipPrecise = false } = {}) {
        if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) return true;

        // 1. Objetos bloqueantes.
        for (const o of this.objects) {
            if (skipPrecise && o.usesPreciseCollision) continue;
            if (o.occupies(tx, ty)) return true;
        }

        // 2. NPCs con colisión.
        if (this.NPCs) {
            // 2. NPCs con colisión
            for (const npc of this.NPCs ?? []) {
                // Followers no bloquean como NPCs normales
                if (npc.isFollower) continue;

                // Muertos no bloquean
                if ((npc.Stats?.hp ?? 1) <= 0) continue;

                // NPCs configurados sin colisión
                if (npc.collision === false) continue;

                const mapData = npc.MapData?.find(d => d.name === this.name) ?? null;

                // Si el NPC está oculto en este mapa, tampoco bloquea
                if (
                    mapData?.rendered instanceof Function &&
                    mapData.rendered() === false
                ) {
                    continue;
                }

                const posX = Number.isFinite(mapData?.posX) ? mapData?.posX : npc.x;
                const posY = Number.isFinite(mapData?.posY) ? mapData?.posY : npc.y;

                if (
                    typeof npc.occupies === "function" &&
                    npc.occupies(tx, ty, { posX, posY })
                ) {
                    return true;
                }
            }

        }

        return false;
    }

    collidesPrecise(x, y, radius) {
        return this.objects.some(
            o => o.usesPreciseCollision && o.collidesCircle(x, y, radius)
        );
    }


    /**
    * @param {CharacterModel} npc
    */
    addNPC(npc) {
        // Crear una copia del NPC para este mapa (evitar modificar el original)
        //const npcInstance = { ...npc };
        npc.isNPC = true;

        // Buscar datos del mapa para este NPC
        let mapData = null;
        if (npc.MapData) {
            mapData = npc.MapData.find(data => data.name === this.name);
        }

        if (mapData) {
            // Intentar colocar en la posición especificada
            let finalX = mapData.posX;
            let finalY = mapData.posY;

            // Verificar si la posición está bloqueada y recalcular si es necesario
            if (this._isPositionBlocked(finalX, finalY)) {
                const finalPost = this._findAlternativePosition(finalX, finalY);
                finalX = finalPost.x;
                finalY = finalPost.y

            }

            npc.x = finalX;
            npc.y = finalY;

            // Asignar la acción si existe
            if (mapData.action) {
                npc.Action = mapData.action;
            }
        } else {
            // Sin MapData, colocar en posición aleatoria
            const randomPos = this._findRandomUnblockedPosition();
            npc.x = randomPos.x;
            npc.y = randomPos.y;
        }
        npc.ChargeBasicSprites()
        this.NPCs.push(npc);
    }

    /**
     * Verifica si una posición está bloqueada (incluyendo otros NPCs)
     * @param {number} x 
     * @param {number} y 
     * @param {number} [scale] 
     * @returns {boolean}
     */
    _isPositionBlocked(x, y, scale = 1) {
        const tileX = Math.floor(x);
        const tileY = Math.floor(y);

        // Verificar límites del mapa
        if (tileX < 0 || tileY < 0 || tileX >= this.w || tileY >= this.h) {
            return true;
        }

        // Verificar objetos bloqueantes
        if (this.isBlocked(tileX, tileY, scale)) {
            return true;
        }

        return false;
    }

    /**
     * Encuentra una posición alternativa cerca de la posición original
     * @param {number} originalX 
     * @param {number} originalY 
     * @returns {{x: number, y: number}}
     */
    _findAlternativePosition(originalX, originalY) {
        const offsets = [
            [0, -1], [0, 1], [-1, 0], [1, 0], // direcciones cardinales
            [-1, -1], [-1, 1], [1, -1], [1, 1] // diagonales
        ];

        // Probar posiciones adyacentes
        for (const [dx, dy] of offsets) {
            const testX = originalX + dx;
            const testY = originalY + dy;

            if (!this._isPositionBlocked(testX, testY)) {
                return { x: testX, y: testY };
            }
        }

        // Si no se encuentra posición adyacente, usar posición aleatoria
        return this._findRandomUnblockedPosition();
    }

    /**
     * Encuentra una posición aleatoria no bloqueada en el mapa
     * @returns {{x: number, y: number}}
     */
    _findRandomUnblockedPosition() {
        let attempts = 0;
        const maxAttempts = 100;

        while (attempts < maxAttempts) {
            const x = Math.random() * this.w;
            const y = Math.random() * this.h;

            if (!this._isPositionBlocked(x, y)) {
                return { x, y };
            }
            attempts++;
        }

        // Si todo falla, retornar posición por defecto
        return { x: this.spawnX, y: this.spawnY };
    }

    /**
     * Función pública para verificar si un NPC se puede colocar correctamente
     * @param {number} x 
     * @param {number} y 
     * @returns {boolean}
     */
    canPlaceNPCAt(x, y) {
        return !this._isPositionBlocked(x, y);
    }

    /**
     * @param {string|HTMLImageElement} imgOrUrl
     * @returns {HTMLImageElement?}
     */
    getBackgroundImage(imgOrUrl) {
        if (imgOrUrl instanceof HTMLImageElement) {
            return imgOrUrl;
        }
        if (typeof imgOrUrl === 'string') {
            const img = new Image();
            img.src = imgOrUrl;
            return img;
        }
        return null;
    }

    /**
     * Obtiene la posición real del NPC desde MapData
     * @param {CharacterModel} npc
     * @param {GameMap} map
     * @returns {{ x: number, y: number, action: Function|null, ActionQuestion: Function|null }}
     */
    // En GameEngine.js - método _getNPCPosition() actualizado
    _getNPCPosition(npc, map) {
        // Buscar datos del mapa para este NPC
        let mapData = null;
        if (npc.MapData) {
            mapData = npc.MapData.find(data => data.name === map.name);
        }

        if (mapData && typeof mapData.posX === 'number' && typeof mapData.posY === 'number') {
            // 👉 ELIMINAR verificación de posición bloqueada para evitar recursión
            // Simplemente usar la posición del MapData
            return {
                x: mapData.posX,
                y: mapData.posY,
                action: mapData.action || null,
                ActionQuestion: mapData.ActionQuestion || null,
            };
        } else {
            // Sin MapData válido, colocar en posición aleatoria
            const randomPos = map._findRandomUnblockedPosition();
            return {
                x: randomPos.x,
                y: randomPos.y,
                action: null,
                ActionQuestion: null
            };
        }
    }

    /**
     * @param {CharacterModel} DanaCharacter
     */
    removeNpc(DanaCharacter) {
        console.log(this.NPCs.indexOf(DanaCharacter));
        this.NPCs.splice(this.NPCs.indexOf(DanaCharacter), 1);
    }

}
