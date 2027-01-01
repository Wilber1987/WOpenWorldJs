//@ts-check
// @ts-ignore
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { ThreeWorldRenderer } from "./Modules/ThreeWorldRenderer.js";
import { OpenWorldEngineView } from "../OpenWorldEngineView.js";
import { CharacterWorldModule } from "./Characters/CharacterWorldModule.js";
import { CameraDirectionUtil } from "./Characters/CameraDirectionUtil.js";
import { ComponentsManager, html } from "../../WDevCore/WModules/WComponentsTools.js";
import { AssetPreloader } from "./Characters/AssetPreloader.js";
import { MinimapManager } from "./Modules/MinimapManager.js";
import { FloatingMessageManager } from "./Modules/FloatingMessageManager.js";
import { BattleSystem3D } from "./Modules/BattleSystem3D.js";
import { updateVegetationWind } from "./Objects/Vegetation/VegetationShared.js";



/**
 * Motor de mundo 3D mínimo. Mantiene las coordenadas lógicas X/Y de GameMap;
 * el renderer las transforma a X/Z de Three.js.
 */
export class GameEngine3D {
    /**
     * @param {OpenWorldEngineView} view OpenWorldEngineView anfitrión.
     * @param {{
     *   canvas?: HTMLCanvasElement,
     *   getCharacterTexture?: (character: any) => HTMLImageElement|HTMLCanvasElement|import("three").Texture|null,
     *   playerWidth?: number,
     *   playerHeight?: number,
     *   moveSpeed?: number,
     *   runSpeedMultiplier?: number,
     *   walkSpeedMultiplier?: number,
     *   collisionRadius?: number,
     *   cameraHeight?: number,
     *   cameraRotationSpeed?: number,
     *   cameraPitchSpeed?: number,
     *   cameraRollSpeed?: number,
     * collisionPadding?: number,
     * battleOptions?: import("./Modules/BattleSystem3D.js").BattleSystemOptions,
     * interactionHint?: Object.<string, any>,
     * mouseRotateSpeed?: number,
    * mousePitchEnabled?: number,
    * invertMouseX?: number,
    * npcHeight? : number,
    * followerSpacing? : number,
    * npcInteractionRadius? : number,
    * CharactersUtil? : number,
    * interactionKey? : string,
    * onInteractionHint?: any
    * maxFps? : number,
    * lighting?: object,
     * }} [options]
     */
    constructor(view, options = {}) {
        this.view = view;
        this.canvas = options.canvas ?? view.Canvas;
        this.options = options;
        this.maps = Object.create(null);
        this.currentMap = null;
        this.Characters = view.Characters ?? [];
        this.SelectedCharacter = view.character ?? this.Characters[0] ?? null;
        this.active = false;
        // Controles del jugador habilitados. Al desactivarlos (setInputEnabled)
        // se congelan teclado/cámara/interacciones SIN detener el loop ni las animaciones.
        this.inputEnabled = true;
        this.keys = new Set();
        // Modo de movimiento: la barra espaciadora alterna entre caminar y correr.
        // Se reinicia a "caminando" al entrar a un mapa nuevo (GoToMap).
        this.isRunning = false;
        // Flag del toggle: se consume en _update para no duplicar el toggle
        // cuando canvas y window reciben el mismo keydown (burbujeo).
        this._runTogglePressed = false;
        this.runSpeedMultiplier = options.runSpeedMultiplier ?? 2;
        this.lastTime = 0;
        this.rafId = 0;
        this.disposed = false;
        this.renderer = new ThreeWorldRenderer(this.canvas, {
            cameraHeight: options.cameraHeight ?? 16,
            lighting: options.lighting
        });
        // BattleSystem3D necesita THREE desde su constructor.
        this.THREE = THREE;
        // El combate comparte únicamente el WebGLRenderer y el caché GLB; tiene Scene y Camera propias.
        this.battleSystem = new BattleSystem3D(this, options.battleOptions ?? {});
        // Después de crear el renderer
        this.minimap = null;
        this._onKeyDown = this._onKeyDown.bind(this);
        this._onKeyUp = this._onKeyUp.bind(this);
        this._onBlur = () => this.keys.clear();
        this._onWheel = (/** @type {{ preventDefault: () => void; deltaY: number; }} */ event) => {
            if (!this.inputEnabled) return;
            event.preventDefault();
            // Rueda arriba acerca; rueda abajo aleja.
            const factor = Math.exp(-event.deltaY * 0.001);
            if (this.battleSystem?.isActive) this.battleSystem.zoomCamera(factor);
            else this.renderer.zoomCamera(factor);
        };
        this._onContextMenu = (/** @type {{ preventDefault: () => any; }} */ event) => event.preventDefault();

        this._rotating = false;
        this._lastMouse = { x: 0, y: 0 };
        this.mouseRotateSpeed = options.mouseRotateSpeed ?? 0.005;   // radianes por píxel
        this.mousePitchEnabled = options.mousePitchEnabled ?? true;
        this.invertMouseX = options.invertMouseX ?? false;

        this._onMouseDown = (/** @type {{ button: number; preventDefault: () => void; clientX: number; clientY: number; }} */ event) => {
            if (!this.inputEnabled) return;
            if (event.button !== 2) return;          // solo clic derecho
            event.preventDefault();
            this._rotating = true;
            this._lastMouse.x = event.clientX;
            this._lastMouse.y = event.clientY;
            this.canvas.style.cursor = "grabbing";
            this.canvas.focus?.({ preventScroll: true });
        };

        this._onMouseMove = (/** @type {{ clientX: number; clientY: number; }} */ event) => {
            if (!this.inputEnabled) return;
            if (!this._rotating) return;

            const dx = event.clientX - this._lastMouse.x;
            const dy = event.clientY - this._lastMouse.y;
            this._lastMouse.x = event.clientX;
            this._lastMouse.y = event.clientY;

            const dir = this.invertMouseX ? -1 : 1;

            const yaw = -dx * this.mouseRotateSpeed * dir;
            const pitch = this.mousePitchEnabled ? dy * this.mouseRotateSpeed : 0;
            if (this.battleSystem?.isActive) this.battleSystem.rotateCamera(yaw, pitch);
            else this.renderer.rotateCamera(yaw, pitch, 0);
        };

        this._onMouseUp = (/** @type {{ button: number; type: string; }} */ event) => {
            if (event.button !== 2 && event.type !== "blur") return;
            this._rotating = false;
            this.canvas.style.cursor = "";
        };

        this.canvas.tabIndex = this.canvas.tabIndex >= 0 ? this.canvas.tabIndex : 0;
        this.canvas.addEventListener("keydown", this._onKeyDown);
        this.canvas.addEventListener("keyup", this._onKeyUp);
        this.canvas.addEventListener("wheel", this._onWheel, { passive: false });
        this.canvas.addEventListener("contextmenu", this._onContextMenu);
        window.addEventListener("keydown", this._onKeyDown);
        window.addEventListener("keyup", this._onKeyUp);
        window.addEventListener("blur", this._onBlur);

        this.canvas.addEventListener("mousedown", this._onMouseDown);
        window.addEventListener("mousemove", this._onMouseMove);
        window.addEventListener("mouseup", this._onMouseUp);
        // @ts-ignore
        window.addEventListener("blur", this._onMouseUp);

        this.THREE = THREE
        this.TimeSystem = view.WorldTimeSystem
        this.characters = new CharacterWorldModule(this, {
            playerHeight: options.playerHeight ?? 1.8,
            npcHeight: options.npcHeight ?? 1.8,
            followerSpacing: options.followerSpacing ?? 1,
            npcInteractionRadius: options.npcInteractionRadius ?? 1,
            manageLeaderAnimation: false,
            managePlayerVisual: false,
            CharactersUtil: options.CharactersUtil
        });
        this._isActionExecuting = false;

        this.visualTimeHour = this.TimeSystem.getTime().hour;
        this.visualTimeSpeed = 2; // Horas de juego por segundo visual

        // Aplicar iluminación inicial de las 08:00.
        this.renderer.updateTimeLighting(
            this.TimeSystem.getTime().hour
        );
        this._interactPressed = false;
        this._interactionLock = null;
        this.activeVehicle = null;
        this.interactKey = (options.interactionKey ?? "E").toLowerCase();
        /**@type {Object.<string, any>?} */
        this.interactionHint = null; // { object, label, key } | null
        //TODDO
        this.onInteractionHint = (/** @type {{ textContent: string; key: any; label: any; }} */ hint) => {
            // hint = { object, label, key } o null
            if (hint) {
                hint.textContent = hint ? `[${hint.key}] ${hint.label}` : "";
            }
        }
        /** @type {FloatingMessageManager | null} */
        this.floatingMessages = null;

        this.maxFps = options.maxFps ?? 60;
        this._nextFrameAt = 0;
    }

    /** Configura la iluminación del mundo sin reiniciar el motor. */
    setLightingConfig(config) {
        this.renderer.setLightingConfig(config);
    }

    /** Obtiene la configuración de iluminación activa. */
    getLightingConfig() {
        return this.renderer.getLightingConfig();
    }

    /**
     * @param {import("../OpenWordModules/Models.js").GameMap} map
     */
    addMap(map) {
        if (!map?.name) throw new Error("GameMap debe tener una propiedad name.");
        if (!Number.isFinite(map.w) || !Number.isFinite(map.h) || map.w <= 0 || map.h <= 0) {
            throw new Error(`Dimensiones inválidas en el mapa "${map.name}". Se esperan w y h positivos.`);
        }
        this.maps[map.name] = map;
    }

    /**
     * @param {string} name
     * @param {{x:number,y:number}|number} [position]
     * @param {number} [yPos]
     */
    async GoToMap(name, position, yPos) {
        // Los portales llaman con (mapa, x, y); la vista también puede pasar {x, y}.
        if (Number.isFinite(position) && Number.isFinite(yPos)) {
            position = { x: position, y: yPos };
        }
        const map = this.maps[name];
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
        await AssetPreloader.preloadCharacters(map.NPCs, (done, total, name) => {
            const pct = Math.round((done / total) * 100);
            progressEl.textContent = `Cargando modelos... ${pct}% (${name})`;
            console.log(`[${done}/${total}] ${name} listo`);
        });

        // 4. Ocultar loading screen
        ComponentsManager.modalFunction(loadView)
        loadView.remove()

        if (!map) {
            console.warn(`Mapa no encontrado: ${name}`);
            return;
        }

        const oldMap = this.currentMap;
        const vehicle = this.activeVehicle;

        // Desacoplar el vehículo del mapa anterior sin destruirlo: su visual
        // se añade directamente a la escena y puede seguir usándose en el destino.
        if (vehicle && oldMap?.objects) {
            const objects = oldMap.objects;
            const directIndex = objects.indexOf(vehicle);
            if (directIndex >= 0) objects.splice(directIndex, 1);

            for (const object of objects) {
                if (!object.parkedCars?.includes(vehicle)) continue;
                if (typeof object.removeParkedCar === "function") {
                    object.removeParkedCar(vehicle);
                } else {
                    object.parkedCars.splice(object.parkedCars.indexOf(vehicle), 1);
                }
            }
        }

        // Retirar los demás objetos del mapa anterior.
        for (const object of oldMap?.objects ?? []) {
            if (object.rendered) {
                try {
                    object.destroy(this);
                } catch (error) {
                    console.warn("Error destruyendo objeto al cambiar mapa", error);
                }
            }
        }

        // El vehículo montado viaja con el piloto y queda como objeto del destino.
        if (vehicle) {
            map.objects ??= [];
            if (!map.objects.includes(vehicle)) map.objects.push(vehicle);
        }

        this.currentMap = map;

        this.characters.resolveLeader();

        if (!this.SelectedCharacter) {
            this.SelectedCharacter = this.Characters[0] ?? {
                x: map.spawnX ?? 1,
                y: map.spawnY ?? 1,
                speed: 3,
                direction: "down"
            };
        }

        const x = position?.x ?? map.spawnX ?? 1;
        const y = position?.y ?? map.spawnY ?? 1;

        this.SelectedCharacter.x = this._clampX(x);
        this.SelectedCharacter.y = this._clampY(y);

        if (vehicle) {
            const heading = vehicle._freeHeading ?? vehicle.rotation ?? 0;
            vehicle.setVehiclePosition?.(x, y, heading);
            vehicle._applyToVisual?.();
            this._syncRiderToVehicle();
        }

        this.renderer.setMap(map);

        this.characters.onMapEntered(map, {
            x: this.SelectedCharacter.x,
            y: this.SelectedCharacter.y
        });

        this.syncDeathStates();
        this._refreshPlayerTexture();
        this.renderer.updatePlayer(this.SelectedCharacter);
        this.renderer.render();

        this.keys.clear();
        this._interactPressed = false;
        this._isActionExecuting = false;
        // Al entrar a un mapa nuevo se vuelve a modo caminar.
        this.isRunning = false;
        this._runTogglePressed = false;

        this.renderMapObjects();
    }

    /**
     * @param {import("../../Common/CharacterModel.js").CharacterModel} character
     */

    async RegisterCharacter(character) {
        await this.characters.registerCharacter(
            character,
            this.view.Config?.isFullPerspective ?? false
        );
    }

    start() {
        if (this.disposed || this.active) return;
        this.active = true;
        this.lastTime = 0;
        this.canvas.focus?.({ preventScroll: true });
        this.rafId = requestAnimationFrame((time) => this._frame(time));
        this.renderMapObjects();
    }
    renderMapObjects() {
        if (!this.currentMap) return;

        for (const object of this.currentMap.objects ?? []) {
            if (object.rendered) continue;

            try {
                object.render(this);
            } catch (error) {
                // Un objeto con estado inválido (p. ej. arreglos null dejados
                // por destroy()) no debe tumbar la carga del mapa entero: se
                // registra el error con nombre/clase y se continúa el resto.
                const label = object.name ?? object.constructor?.name ?? "?";
                console.error(`[renderMapObjects] Error renderizando "${label}" en "${this.currentMap.name}":`, error);
            }
            // Se marca como procesado incluso si falló: evita reintentos que
            // duplicarían geometría a cada entrada al mapa.
            object.rendered = true;
            this.renderer.enableShadows();
        }
    }

    stop() {
        this.active = false;
        this.keys.clear();
        if (this.rafId) cancelAnimationFrame(this.rafId);
        this.rafId = 0;
    }

    pause() { this.stop(); }

    /**
     * Activa/desactiva los controles del jugador (movimiento por teclado, cámara
     * y interacciones) SIN detener el loop de render ni las animaciones del mundo.
     * Útil para congelar el control durante escenas de novela visual dejando el
     * mundo "vivo" detrás. Al desactivar se limpian las teclas presionadas para
     * evitar teclas pegadas.
     * @param {boolean} enabled
     */
    setInputEnabled(enabled) {
        this.inputEnabled = Boolean(enabled);
        if (!this.inputEnabled) {
            this.keys.clear();
            this._interactPressed = false;
            this._rotating = false;
            this._runTogglePressed = false;
        }
    }

    setSize() { this.renderer.resize(); }

    /**
     * @param {{ key: string; preventDefault: () => void; }} event
     */
    _onKeyDown(event) {
        if (!this.inputEnabled) return;
        const key = event.key.toLowerCase();

        // Barra espaciadora: alterna caminar/correr. Se registra como flag y se
        // consume en _update (canvas + window disparan el mismo keydown por
        // burbujeo; el flag evita que el toggle se aplique dos veces).
        if (key === " " || key === "spacebar") {
            // @ts-ignore
            const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName ?? "");
            if (typing) return;
            event.preventDefault(); // evita el scroll de página
            // En batalla _update no se ejecuta; no encolamos el toggle para
            // que no se aplique de forma inesperada al salir del combate.
            if (!this.battleSystem?.isActive && !event.repeat) this._runTogglePressed = true;
            return;
        }

        if (key === this.interactKey || key === "q") {
            // @ts-ignore
            const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName ?? "");
            // @ts-ignore
            if (!typing && !event.repeat) this._interactPressed = true;
            return;
        }

        // En combate el teclado controla la cámara: 1/2/3 = presets; flechas, Z/C, R/F = rotar/inclinar;
        // +/- = zoom. (El movimiento del mundo está bloqueado, así que no hay conflicto.)
        if (this.battleSystem?.isActive) {
            // @ts-ignore
            const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName ?? "");
            if (!typing) {
                /**@type {Object.<string, any>} */
                const presetByKey = { "1": "third", "2": "isometric", "3": "topdown" };
                if (presetByKey[key]) {
                    event.preventDefault();
                    // @ts-ignore
                    if (!event.repeat) this.battleSystem.setCameraPreset(presetByKey[key]);
                    return;
                }
                if (["r", "f", "+", "=", "-", "_"].includes(key)) {
                    event.preventDefault();
                    this.keys.add(key);
                    return;
                }
            }
        }

        if ([
            "w", "a", "s", "d",
            "arrowup", "arrowdown", "arrowleft", "arrowright",
            "q", "z", "c", "e"
            //, "r", "f", "t", "g"
        ].includes(key)) {
            event.preventDefault();
            this.keys.add(key);
        }
    }

    /**
     * Cámara de combate por teclado (se llama cada frame mientras hay batalla).
     * Cualquier tecla aquí cancela la transición del preset y deja la cámara libre.
     * @param {number} dt
     */
    _updateBattleCameraKeys(dt) {
        const k = this.keys;
        const yawDir = Number(k.has("c") || k.has("arrowright")) - Number(k.has("z") || k.has("arrowleft"));
        const pitchDir = Number(k.has("r") || k.has("arrowup")) - Number(k.has("f") || k.has("arrowdown"));
        const zoomDir = Number(k.has("+") || k.has("=")) - Number(k.has("-") || k.has("_"));
        const rotSpeed = this.options.cameraRotationSpeed ?? 1.8;
        const pitchSpeed = this.options.cameraPitchSpeed ?? 1.2;
        if (yawDir || pitchDir) this.battleSystem.rotateCamera(yawDir * rotSpeed * dt, pitchDir * pitchSpeed * dt);
        if (zoomDir) this.battleSystem.zoomCamera(Math.exp(zoomDir * 1.2 * dt));
    }

    /**
     * Mantiene sincronizado el estado "death" de los personajes del grupo:
     * con hp <= 0 quedan tumbados (animación "death" forzada); si vuelven a tener
     * hp > 0 (revivir/curar) se limpia y retoman idle/walk automáticamente.
     */
    syncDeathStates() {
        for (const character of this.Characters ?? []) {
            if (!character?.Stats) continue;
            const dead = Number(character.Stats.hp ?? 1) <= 0;
            if (dead) {
                if (character._forcedAnim !== "death") character.playAnimation?.("death", false);
            } else if (character._forcedAnim === "death") {
                character.clearForcedAnimation?.();
            }
        }
    }
    /**
     * @param {{ key: string; }} event
     */
    _onKeyUp(event) {
        this.keys.delete(event.key.toLowerCase());
    }

    _readInput() {
        const left = this.keys.has("a") || this.keys.has("arrowleft");
        const right = this.keys.has("d") || this.keys.has("arrowright");
        const up = this.keys.has("w") || this.keys.has("arrowup");
        const down = this.keys.has("s") || this.keys.has("arrowdown");
        let x = Number(right) - Number(left);
        let y = Number(down) - Number(up);
        const length = Math.hypot(x, y);
        if (length > 0) { x /= length; y /= length; }
        return { x, y, moving: length > 0 };
    }



    /**
     * Convierte el desplazamiento del mundo a una
     * de las ocho direcciones visibles de la cámara.
     *
     * @param {number} dx
     * @param {number} dz
     * @returns {string}
     */
    _getCameraRelativeDirection(dx, dz) {
        return CameraDirectionUtil.getRelativeDirection(
            THREE,
            this.renderer.camera,
            dx,
            dz,
            "down",
            this.view?.Config?.isFullPerspective ?? false
        );

    }


    /**
     * @param {number} dt
     * @param {number} timestamp Milisegundos del frame (requestAnimationFrame).
     */
    _update(dt, timestamp = 0) {
        const player = this.SelectedCharacter;
        this.renderer.sunRays.visible = false;

        // Consume el toggle de correr/caminar (Space). Se procesa aquí, no en
        // keydown, para que canvas + window no lo apliquen dos veces.
        if (this._runTogglePressed) {
            this._runTogglePressed = false;
            this.isRunning = !this.isRunning;
        }

        // Si hay una acción en ejecución o batalla activa,
        // bloqueamos movimiento del mundo.
        const blocked =
            this._isActionExecuting ||
            this.battleSystem?.isActive === true ||
            !this.inputEnabled;

        // Un personaje caído (hp <= 0) queda tumbado en el mapa y no puede moverse.
        this.syncDeathStates();
        const leaderDead = Number(player?.Stats?.hp ?? 1) <= 0;

        // Q/E giran la cámara de forma continua mientras se mantienen pulsadas.
        const rotationSpeed =
            this.options.cameraRotationSpeed ?? 1.8;

        const pitchSpeed =
            this.options.cameraPitchSpeed ?? 1.2;

        const rollSpeed =
            this.options.cameraRollSpeed ?? 1.5;

        // Giro horizontal.
        const yaw =
            Number(this.keys.has("c")) -
            Number(this.keys.has("z"));

        // Inclinación vertical.
        const pitch =
            Number(this.keys.has("r")) -
            Number(this.keys.has("f"));

        // Rotación sobre el eje frontal.
        const roll =
            Number(this.keys.has("t")) -
            Number(this.keys.has("g"));

        // Opción A: congelar también cámara durante acciones.
        // Si prefieres que el jugador pueda girar cámara mientras habla,
        // quita el !blocked de esta condición.
        if (!blocked && (yaw || pitch || roll)) {
            this.renderer.rotateCamera(
                yaw * rotationSpeed * dt,
                pitch * pitchSpeed * dt,
                roll * rollSpeed * dt
            );
        }

        const input = this._readInput();

        // Solo se mueve si:
        // 1. existe jugador,
        // 2. hay input de movimiento,
        // 3. no hay acción en ejecución,
        // 4. no hay batalla activa.
        const canMove =
            Boolean(player) &&
            input.moving &&
            !blocked &&
            !leaderDead;

        // Refleja el modo correr en el jugador para que la animación cambie
        // de "walk" a "run" (cuando el personaje tenga ese clip/sprite).
        if (player) player.isRunning = this.isRunning;

        if (canMove) {
            const camera = this.renderer.camera;
            camera.updateMatrixWorld(true);

            // Avance proyectado sobre el suelo según la orientación de cámara.
            const forward = new THREE.Vector3();
            camera.getWorldDirection(forward);
            forward.y = 0;
            if (forward.lengthSq() > 0) forward.normalize();

            const right = new THREE.Vector3()
                .crossVectors(forward, new THREE.Vector3(0, 1, 0))
                .normalize();

            const direction = new THREE.Vector3();
            direction.addScaledVector(forward, -input.y);
            direction.addScaledVector(right, input.x);
            if (direction.lengthSq() > 0) direction.normalize();

            if (this.activeVehicle) {
                this.activeVehicle.drive(dt, direction);
            } else {
                const baseSpeed = this.options.moveSpeed ?? player.speed ?? 3;
                // Caminar se reduce ~25%; correr multiplica esa velocidad.
                const walkSpeed = baseSpeed * (this.options.walkSpeedMultiplier ?? 0.75);
                const speed = this.isRunning ? walkSpeed * this.runSpeedMultiplier : walkSpeed;
                const distance = speed * dt;
                const dx = direction.x * distance;
                const dy = direction.z * distance;
                const nextX = player.x + dx;
                const nextY = player.y + dy;

                // Comprobación por ejes: permite deslizarse junto a paredes.
                if (this._canOccupy(nextX, player.y)) player.x = nextX;
                if (this._canOccupy(player.x, nextY)) player.y = nextY;

                player.facingYaw = Math.atan2(direction.x, direction.z);
                player.direction = this._getCameraRelativeDirection(dx, dy);
            }
        } else if (this.activeVehicle && !blocked && !leaderDead) {
            // Sin teclas de movimiento, frena y desacelera hasta detenerse.
            this.activeVehicle.drive(dt, null);
        }

        if (this.activeVehicle) this._syncRiderToVehicle();

        // Para animación:
        // Si está blocked, movingForAnimation será false.
        // Así el jugador no se queda animando "walk" durante una acción.
        const movingForAnimation = canMove && !this.activeVehicle;

        // La representación del jugador del mundo queda pausada durante batalla.
        // BattleSystem3D muestra su propia instancia GLB; actualizar aquí el player
        // volvería a hacer visible/mover el modelo original y produciría duplicados.
        if (player && !this.battleSystem?.isActive) {
            if (typeof player.updateAnimation === "function") {
                player.updateAnimation(dt, movingForAnimation);
            }

            this._refreshPlayerTexture();
            this.renderer.updatePlayer(player, undefined, dt);
        }

        // Durante el combate se congela la simulación de NPC/followers e interacciones.
        if (!this.battleSystem?.isActive) {
            this.characters.update(dt, movingForAnimation);
            this.characters.updateIndicators(dt);
            this._updateInteractions(dt);
        }

        // Viento de la vegetación (Tree/Bush/GrassPatch): se actualiza
        // una sola vez por frame para todos los shaders registrados.
        updateVegetationWind(timestamp / 1000);
    }

    /**
     * @param {number} x
     * @param {number} y
     */
    _canOccupy(x, y, ignoreObjects = []) {
        const map = this.currentMap;
        if (!map) return false;

        //distancia de seguridad

        const radius = this.options.collisionRadius ?? 0.0;
        const padding = this.options.collisionPadding ?? 0.0;
        const effectiveRadius = radius + padding;

        if (
            x - effectiveRadius < 0 ||
            y - effectiveRadius < 0 ||
            x + effectiveRadius >= map.w ||
            y + effectiveRadius >= map.h
        ) {
            return false;
        }

        try {
            // Paredes y puertas: geometría exacta.
            // Con radio 0 collidesCircle nunca detecta nada, por eso hay un mínimo.
            const bodyRadius = Math.max(effectiveRadius, 0.25);
            if (map.collidesPrecise?.(x, y, bodyRadius, ignoreObjects)) return false;

            // Resto de objetos y NPCs: rejilla, como antes.
            if (typeof map.isBlocked === "function") {
                const minX = Math.floor(x - effectiveRadius);
                const maxX = Math.floor(x + effectiveRadius);
                const minY = Math.floor(y - effectiveRadius);
                const maxY = Math.floor(y + effectiveRadius);

                for (let tx = minX; tx <= maxX; tx++) {
                    for (let ty = minY; ty <= maxY; ty++) {
                        if (map.isBlocked(tx, ty, 1, { skipPrecise: true, ignoreObjects })) return false;
                    }
                }
            }
        } catch (error) {
            console.warn("Fallo en la colisión; se aplica solo el límite del mapa.", error);
        }

        return true;
    }


    /**
     * @param {number} x
     */
    _clampX(x) { return Math.max(0.12, Math.min((this.currentMap?.w ?? 1) - 0.12, x)); }
    /**
     * @param {number} y
     */
    _clampY(y) { return Math.max(0.12, Math.min((this.currentMap?.h ?? 1) - 0.12, y)); }


    _refreshPlayerTexture() {
        const player = this.SelectedCharacter;
        if (!player) return;

        // 🧊 Si el personaje tiene modelo 3D de Blender, se carga en lugar del sprite.
        if (this._has3DModel(player)) {
            this._refreshPlayerModel(player);

            // Mientras el modelo carga, el sprite sigue funcionando como respaldo.
            if (this.renderer.playerModel) return;
        } else if (this._playerModelKey || this.renderer.playerModel) {
            // Sin modelo 3D: liberar cualquier modelo previo y volver a sprites.
            // @ts-ignore
            this._playerModelKey = null;
            // @ts-ignore
            this._playerModelFailedKey = null;
            this.renderer.clearPlayerModel();
        }

        const resolver = this.options.getCharacterTexture;

        const state = player.state ?? "idle";
        const direction = player.direction ?? "down";

        let source = typeof resolver === "function"
            ? resolver(player)
            : null;

        if (!source) {
            const directionalSprites =
                player.Sprites?.[state]?.[direction]
                ?? player.Sprites?.idle?.[direction]
                ?? player.Sprites?.[state]?.down
                ?? player.Sprites?.idle?.down;

            if (Array.isArray(directionalSprites)) {
                const frame = Math.max(
                    0,
                    Math.min(
                        directionalSprites.length - 1,
                        player.animFrame ?? 0
                    )
                );

                source = directionalSprites[frame];
            } else {
                source = directionalSprites;
            }
        }

        if (!source) return;

        // Solo reconstruimos la textura cuando cambia el frame.
        if (source !== this._lastTextureSource) {
            this.renderer.setPlayerSprite(
                source,
                this.options.playerWidth ?? 1,
                this.options.playerHeight ?? 1.8
            );
            // @ts-ignore
            this._lastTextureSource = source;
        }
    }

    /**
     * ¿El personaje tiene un modelo 3D (Blender) asociado?
     * Contrato: `character.Is3DModel() === true` cuando `model3d != null`.
     * @param {any} player
     * @returns {boolean}
     */
    _has3DModel(player) {
        if (!player) return false;

        if (typeof player.Is3DModel === "function") {
            try {
                return player.Is3DModel() === true;
            } catch {
                return false;
            }
        }

        return player.model3d != null && player.model3d !== "";
    }

    /**
     * Carga el modelo 3D del jugador (una sola vez por modelo/altura).
     * @param {any} player
     */
    _refreshPlayerModel(player) {
        const config = typeof player.getModel3DConfig === "function"
            ? player.getModel3DConfig()
            : (typeof player.model3d === "string" ? { url: player.model3d } : player.model3d);

        if (!config?.url) return;

        const height = player.height ?? config.height ?? this.options.playerHeight ?? 1.8;
        const key = `${config.url}|${height}`;

        if (this._playerModelKey === key) return;
        if (this._playerModelFailedKey === key) return;

        this._playerModelKey = key;

        this.renderer.loadPlayerModel(player, { height })
            .then((instance) => {
                if (!instance && this._playerModelKey === key) {
                    // Falló la carga: no reintentar en bucle y conservar el sprite.
                    this._playerModelFailedKey = key;
                    this._playerModelKey = null;
                }
            })
            .catch((error) => {
                console.warn("Error cargando el modelo 3D del jugador", error);
                if (this._playerModelKey === key) {
                    this._playerModelFailedKey = key;
                    this._playerModelKey = null;
                }
            });
    }


    /**
     * Registra un mapa de batalla por id: Object3D o factory async.
     * @param {any} id
     * @param {{ isObject3D: any; }} factory
     */
    registerBattleMap(id, factory) {
        this.battleSystem.registerMap(id, factory);
    }

    /**
     * Cambia el mapa usado por defecto cuando startBattle no recibe options.map.
     * @param {any} mapId
     */
    setDefaultBattleMap(mapId) {
        this.battleSystem.defaultMap = mapId;
    }

    /**
     * Inicia combate. options.map/mapId sobrescribe el mapa base configurado.
     * @param {any[] | undefined} party
     * @param {any[] | undefined} enemies
     */
    startBattle(party, enemies, options = {}) {
        return this.battleSystem.startBattle(party, enemies, options);
    }

    dispose() {
        this.stop();
        this.disposed = true;
        this.battleSystem?.dispose();
        this.characters?.dispose();
        this.canvas.removeEventListener("keydown", this._onKeyDown);
        this.canvas.removeEventListener("keyup", this._onKeyUp);
        this.canvas.removeEventListener("wheel", this._onWheel);
        this.canvas.removeEventListener("contextmenu", this._onContextMenu);
        window.removeEventListener("keydown", this._onKeyDown);
        window.removeEventListener("keyup", this._onKeyUp);
        window.removeEventListener("blur", this._onBlur);
        this.renderer.dispose();

        this.canvas.removeEventListener("mousedown", this._onMouseDown);
        window.removeEventListener("mousemove", this._onMouseMove);
        window.removeEventListener("mouseup", this._onMouseUp);
        // @ts-ignore
        window.removeEventListener("blur", this._onMouseUp);
    }
    /**
     * Adelanta el tiempo del mundo.
     * @param {number} hours
     */
    advanceTime(hours) {
        this.TimeSystem.advanceTime(hours);

        this.renderer.render();
    }

    /**
     * Obtiene el tiempo actual del mundo.
     */
    getGameTime() {
        return this.TimeSystem.getTime();
    }

    /**
     * @param {number} timestamp
     */
    _frame(timestamp) {
        if (!this.active || this.disposed) return;

        const interval = 1000 / this.maxFps;
        if (timestamp < this._nextFrameAt - 1) {
            this.rafId = requestAnimationFrame((t) => this._frame(t));
            return;
        }
        this._nextFrameAt = timestamp + interval - ((timestamp - this._nextFrameAt) % interval);

        const dt = this.lastTime
            ? Math.min((timestamp - this.lastTime) / 1000, 0.05)
            : 0;

        this.lastTime = timestamp;

        if (this.battleSystem?.isActive) {
            // La simulación de exploración queda suspendida; se renderiza EXCLUSIVAMENTE
            // la Scene de batalla. No se muta ni se oculta ningún objeto del mundo.
            this._updateBattleCameraKeys(dt);
            this.battleSystem.update(dt);
            if (this.battleSystem.isActive) {
                this.renderer.renderScene(this.battleSystem.scene, this.battleSystem.camera.camera);
            } else {
                // La batalla se cerró en este frame: se vuelve al mundo sin dibujar una escena vacía.
                this.keys.clear();
                this._interactPressed = false;
                this.renderer.render();
            }
        } else {
            this.TimeSystem.update(dt);
            this._updateVisualTime(dt);
            if (this.currentMap && this.SelectedCharacter) this._update(dt, timestamp);
            this.renderer.render();
            if (this.minimap) this.minimap.draw();
            if (this.floatingMessages) this.floatingMessages.draw();
        }


        this.rafId = requestAnimationFrame(
            (time) => this._frame(time)
        );
    }

    /**
     * @param {number} dt
     */
    _updateVisualTime(dt) {
        const targetHour = this.TimeSystem.getTime().hour;

        // Diferencia más corta entre dos horas de un reloj de 24 h.
        let difference =
            ((targetHour - this.visualTimeHour + 36) % 24) - 12;

        const maxStep = this.visualTimeSpeed * dt;

        const step = THREE.MathUtils.clamp(
            difference,
            -maxStep,
            maxStep
        );

        this.visualTimeHour =
            (this.visualTimeHour + step + 24) % 24;

        this.renderer.updateTimeLighting(this.visualTimeHour);
    }

    /** Posición del jugador en coordenadas de MUNDO (map.y -> z). */
    getPlayerWorldPosition() {
        const p = this.SelectedCharacter;
        return p ? { x: p.x, y: this.renderer.playerGroundY ?? 0, z: p.y } : null;
    }

    get isInteracting() { return this._interactionLock !== null; }

    /** Objektos que no deben bloquear al vehículo: él y su contenedor. */
    _vehicleCollisionExclusions(vehicle) {
        const ignored = [vehicle];
        for (const object of this.currentMap?.objects ?? []) {
            if (object.parkedCars?.includes(vehicle)) ignored.push(object);
        }
        return ignored;
    }

    _syncRiderToVehicle() {
        const vehicle = this.activeVehicle;
        const player = this.SelectedCharacter;
        if (!vehicle || !player) return;
        const p = vehicle.getVehiclePosition?.() ?? vehicle.worldPos?.();
        if (!p) return;
        player.x = p.x;
        player.y = p.z;
    }

    /** Velocidad de carrera del personaje, usada también como mínimo del vehículo. */
    _getRunningSpeed() {
        const player = this.SelectedCharacter;
        const baseSpeed = this.options.moveSpeed ?? player?.speed ?? 3;
        return baseSpeed * (this.options.walkSpeedMultiplier ?? 0.75) * this.runSpeedMultiplier;
    }

    /** Monta solo si action ausente o devuelve exactamente true. */
    async mountVehicle(vehicle) {

        const player = this.SelectedCharacter;
        if (!vehicle?.isVehicle || vehicle.rider || this.activeVehicle || !player) return false;

        if (vehicle.action) {
            vehicle.use?.();
            const allowed = await vehicle.action(vehicle, {
                type: "mount",
                state: vehicle.getState()
            });
            if (allowed !== true) return false;
        }

        vehicle.rider = player;
        this.activeVehicle = vehicle;
        vehicle.onMount?.(player, this);

        const runningSpeed = this._getRunningSpeed();
        const configuredMin = Number(vehicle.minVehicleSpeed ?? 0);
        const configuredMax = Number(vehicle.maxVehicleSpeed ?? vehicle.vehicleSpeed);
        vehicle.minVehicleSpeed = Math.max(
            Number.isFinite(configuredMin) ? configuredMin : 0,
            runningSpeed
        );
        vehicle.maxVehicleSpeed = Math.max(
            Number.isFinite(configuredMax) && configuredMax > 0
                ? configuredMax
                : runningSpeed + 1,
            vehicle.minVehicleSpeed + 1
        );
        vehicle.vehicleSpeed = vehicle.minVehicleSpeed;
        vehicle.speed = vehicle.vehicleSpeed;

        this._syncRiderToVehicle();

        // El PJ ya NO se oculta al montar (ocultarlo era comportamiento heredado):
        // se sienta en el punto de apoyo de la montura y adopta la animación que
        // ella define ("ride" en el caballo, "feel" en el carro...).
        player.riderSeatOffset =
            Number(vehicle.getRiderSeatOffset?.() ?? vehicle.riderSeatOffset ?? 0) || 0;
        const heading = Number(vehicle._vehicleHeading ?? vehicle.rotation ?? 0);
        if (Number.isFinite(heading)) player.facingYaw = heading + Math.PI / 2;
        this._applyRiderAnimation(vehicle, player);
        return true;
    }

    /**
     * Aplica al jugador la animación de jinete que define la montura
     * (getRiderAnimation()/riderAnimation). Registra en consola la animación
     * esperada y la encontrada; si el modelo del personaje no trae el clip,
     * emite un warning y el jugador queda en "idle" hasta que se implemente.
     * @param {any} vehicle
     * @param {any} player
     */
    _applyRiderAnimation(vehicle, player) {
        const expected = vehicle.getRiderAnimation?.() ?? vehicle.riderAnimation ?? null;
        const vehicleName = vehicle.name ?? vehicle.constructor?.name ?? "la montura";

        if (!expected) {
            console.log(
                `[Montura] ${vehicleName}: la montura no define animación de jinete → el jugador permanece en "idle".`
            );
            player.clearForcedAnimation?.();
            return;
        }

        // En sprites 2D solo se fuerza si el personaje tiene ese estado.
        const is3D = typeof player.Is3DModel === "function" && player.Is3DModel();
        if (!is3D && typeof player.canPose === "function" && !player.canPose(expected)) {
            console.warn(
                `[Montura] ${vehicleName} espera la animación "${expected}", pero el personaje no la implementa → se mantiene en "idle".`
            );
            player.clearForcedAnimation?.();
            return;
        }

        const manager = player._model3dInstance ?? null;
        const found = manager?.resolveAnimation?.(expected) ?? null;

        console.log(
            `[Montura] ${vehicleName} → animación de jinete esperada: "${expected}" | encontrada: ` +
            (found ? `"${found}"` : "ninguna (fallback: idle)")
        );
        if (!found && manager) {
            console.warn(
                `[Montura] Falta el clip "${expected}" que define ${vehicleName} en el modelo de ` +
                `${player.Name ?? "el jugador"}: el jugador usará "idle". Implementa ese clip para esta montura.`
            );
        }

        player.playAnimation?.(expected, true);
    }

    _findDismountPosition(vehicle) {
        const p = vehicle.getVehiclePosition?.() ?? vehicle.worldPos?.();
        if (!p) return null;

        // No usar el centro del coche: el piloto debe quedar fuera de su huella.
        const clearance = Math.hypot(vehicle.w ?? 0, vehicle.h ?? 0) * 0.5 + 0.75;
        const directions = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
        const radii = [clearance, clearance + 0.75, clearance + 1.5, clearance + 2.25, 8, 11];
        for (const radius of radii) {
            for (const [dx, dz] of directions) {
                const length = Math.hypot(dx, dz) || 1;
                const x = p.x + dx / length * radius;
                const z = p.z + dz / length * radius;
                // No excluir el vehículo: el destino final debe ser transitable para el piloto.
                if (this._canOccupy(x, z)) return { x, z };
            }
        }
        return null;
    }

    unmountVehicle(vehicle = this.activeVehicle) {
        if (!vehicle || vehicle.rider !== this.SelectedCharacter) return false;
        const destination = this._findDismountPosition(vehicle);
        if (!destination) return false;

        vehicle.rider = null;
        this.activeVehicle = null;
        vehicle.onDismount?.(this.SelectedCharacter, this);
        this.SelectedCharacter.x = destination.x;
        this.SelectedCharacter.y = destination.z;
        // Baja al suelo y recupera su ciclo normal de animación (idle/walk).
        this.SelectedCharacter.riderSeatOffset = 0;
        this.SelectedCharacter.clearForcedAnimation?.();
        this.renderer.setPlayerVisible?.(true);
        this.renderer.updatePlayer(this.SelectedCharacter);
        return true;
    }

    /**
     * Ejecuta una interacción de forma exclusiva; el candado se libera al terminar (aunque sea async).
     * Ejecuta una interacción de forma exclusiva; el candado se libera al terminar.
     * @param {any} source
     * @param {{ (): any; (): any; }} fn
     */
    async runInteraction(source, fn) {
        if (this._interactionLock) return false;

        this._interactionLock = source;
        this._isActionExecuting = true;
        this.keys.clear();

        try {
            const result = await fn();
            return result !== false;
        } catch (error) {
            console.error("Error en interacción:", error);
            return false;
        } finally {
            this._isActionExecuting = false;
            this._interactionLock = null;
        }
    }

    /**
     * @param {number} dt
     */
    _updateInteractions(dt) {
        const map = this.currentMap;
        if (!map) return;

        let best = null;
        let bestDist = Infinity;

        // Los portales siguen comprobando la posición del vehículo, pero no
        // participan en la selección de E: mientras conduce, E baja del vehículo.
        if (this.activeVehicle) {
            for (const object of map.objects ?? []) {
                if (!object.isPortal || !object.rendered) continue;
                object.update?.(this, dt);
                if (this.currentMap !== map) {
                    this._interactPressed = false;
                    return;
                }
            }
        }

        // Con un vehículo activo, E se reserva para bajarse.
        const objectCandidates = this.activeVehicle
            ? [this.activeVehicle]
            : [...(map.objects ?? [])];
        if (!this.activeVehicle) {
            for (const object of map.objects ?? []) {
                for (const car of object.parkedCars ?? []) objectCandidates.push(car);
            }
        }
        const characterCandidates = this.activeVehicle
            ? []
            : (this.characters?.getInteractionCandidates?.() ?? []);

        // 2. Iterar sobre TODOS los candidatos
        for (const obj of [...objectCandidates, ...characterCandidates]) {
            if (!obj.rendered || typeof obj.getInteractionHint !== "function") continue;

            if (objectCandidates.includes(obj)) {
                const isObject = true;
            }
            if (characterCandidates.includes(obj)) {
                const isPlayer = true;
                //console.log(isPlayer, obj);                
            }

            // Actualizar estado de proximidad del candidato
            obj.update?.(this, dt);

            // Si la interacción cambió de mapa, abortar
            if (this.currentMap !== map) {
                this._interactPressed = false;
                return;
            }

            // Si está cerca y tiene hint, evaluar distancia
            if (obj.isNear && obj.getInteractionHint()) {
                const d = obj.interactionDistance ?? 0;
                if (d < bestDist) {
                    bestDist = d;
                    best = obj;
                }
            }
        }

        // 3. Gestionar el hint visual
        this._setInteractionHint(best);

        // 4. Ejecutar interacción si se presionó la tecla
        const pressed = this._interactPressed;
        this._interactPressed = false; // Resetear inmediatamente

        if (pressed && best) {
            this.runInteraction(best, () => best.interact());
        }
    }

    /**
     * @param {{ getInteractionHint: () => null; interactionKey: any; }} obj
     */
    _setInteractionHint(obj) {
        const label = obj?.getInteractionHint() ?? null;
        const prev = this.interactionHint;
        if (prev?.object === obj && prev?.label === label) return;

        this.interactionHint = obj
            ? { object: obj, label, key: obj.interactionKey ?? "E" }
            : null;

        this.options.onInteractionHint?.(this.interactionHint);
    }

    /**
     * Inicializa el minimapa con un canvas.
     * @param {HTMLCanvasElement} canvas
     * @param {Object} [options]
     */
    initMinimap(canvas, options = {}) {
        if (this.minimap) {
            this.minimap.dispose();
        }
        this.minimap = new MinimapManager(this, canvas, options);
    }
    /**
     * Inicializa el gestor de mensajes flotantes.
     * @param {HTMLCanvasElement} canvas
     * @param {Object} [options]
     */
    initFloatingMessages(canvas, options = {}) {
        if (this.floatingMessages) {
            this.floatingMessages.dispose();
        }
        this.floatingMessages = new FloatingMessageManager(this, canvas, options);
    }

}
