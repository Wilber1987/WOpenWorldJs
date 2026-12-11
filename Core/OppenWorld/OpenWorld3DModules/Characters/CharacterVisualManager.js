//@ts-check

/**
 * Gestiona la representación visual 3D de personajes.
 * Usa coordenadas lógicas x/y del mapa y las proyecta a world x/z.
 */
export class CharacterVisualManager {
    /**
     * @param {any} engine
     */
    constructor(engine) {
        this.engine = engine;
        this.THREE = engine.THREE;
        /** @type {Map<any, {mesh: any, lastSource: any, width: number, height: number}>} */
        this.visuals = new Map();

        this.group = new this.THREE.Group();
        this.group.name = "CharacterWorldVisuals";
        engine.renderer.scene.add(this.group);
    }

    /**
     * @param {any} character
     */
    has(character) {
        return this.visuals.has(character);
    }

    /**
     * @param {any} character
     */
    ensure(character) {
        if (!character) return null;

        const existing = this.visuals.get(character);
        if (existing) return existing;

        const material = new this.THREE.MeshBasicMaterial({
            transparent: true,
            alphaTest: 0.01,
            depthWrite: false,
            side: this.THREE.DoubleSide,
            toneMapped: false
        });

        const geometry = new this.THREE.PlaneGeometry(1, 1);
        geometry.translate(0, 0.5, 0);

        const mesh = new this.THREE.Mesh(geometry, material);
        mesh.visible = false; // no se muestra hasta tener textura y posición

        mesh.userData.character = character;
        mesh.name = `Char_${character.Name ?? "unknown"}`;

        this.group.add(mesh);

        const entry = {
            mesh,
            lastSource: null,
            width: 1,
            height: 1,
            indicator: null, // 👈 NUEVO: Referencia al sprite indicador
            // 🧊 Soporte opcional de modelos 3D (Blender)
            model: null,
            modelKey: null,
            modelFailedKey: null,
            lastTick: 0
        };

        this.visuals.set(character, entry);
        return entry;
    }
    /**
     * Muestra u oculta el indicador de interacción (ej: "[E]") sobre el personaje.
     * @param {any} character
     * @param {boolean} visible
     * @param {string} key - La tecla a mostrar (ej: "E")
     */
    setIndicator(character, visible, key = "E") {
        const entry = this.visuals.get(character);
        if (!entry) return;

        // Crear el indicador la primera vez que se necesita
        if (!entry.indicator) {
            const THREE = this.THREE;
            const c = document.createElement("canvas");
            c.width = c.height = 64;
            const ctx = c.getContext("2d");

            // Fondo oscuro redondeado
            ctx.fillStyle = "rgba(10,10,14,0.85)";
            ctx.beginPath(); ctx.roundRect(6, 6, 52, 52, 12); ctx.fill();

            // Borde blanco
            ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = 3; ctx.stroke();

            // Texto de la tecla
            ctx.fillStyle = "#fff";
            ctx.font = "bold 32px sans-serif";
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.fillText(key, 32, 34);

            const tex = new THREE.CanvasTexture(c);
            tex.colorSpace = THREE.SRGBColorSpace;

            const sp = new THREE.Sprite(new THREE.SpriteMaterial({
                map: tex,
                transparent: true,
                depthWrite: false,
                opacity: 0
            }));

            // Posición: centrado en X/Z, y justo por encima de la altura del personaje
            sp.scale.set(0.6, 0.6, 1);
            sp.position.set(0, entry.height + 0.4, 0);
            sp.userData.baseY = entry.height + 0.4;
            sp.visible = false;

            // Se añade al sprite del personaje, o al modelo 3D si ya está activo,
            // para que el indicador siga visible cuando se oculta el sprite.
            const parent = entry.model?.root ?? entry.mesh;
            parent.add(sp);
            entry.indicator = sp;
        }

        entry.indicator.visible = visible;
    }
    /**
    * Actualiza la animación de pulso de los indicadores visibles.
    * @param {number} dt
    */
    updateIndicators(dt) {
        const t = performance.now() / 1e3;
        for (const entry of this.visuals.values()) {
            if (entry.indicator && entry.indicator.visible) {
                // Efecto de pulso de opacidad y flotación suave
                entry.indicator.material.opacity = 0.7 + Math.sin(t * 5) * 0.3;
                entry.indicator.position.y = entry.indicator.userData.baseY + Math.sin(t * 3) * 0.05;
            }
        }
    }

    /**
     * Resuelve la imagen/frame actual del personaje.
     * @param {any} character
     */
    resolveSource(character) {
        if (!character) return null;

        const resolver = this.engine.options?.getCharacterTexture;
        let source = typeof resolver === "function"
            ? resolver(character)
            : null;

        if (source) return source;

        const state = character.state ?? "idle";

        let direction = character.direction ?? "down";

        if (typeof character._getValidDirection === "function") {
            try {
                direction = character._getValidDirection();
            } catch {
                direction = character.direction ?? "down";
            }
        }

        const frames =
            character.Sprites?.[state]?.[direction] ??
            character.Sprites?.idle?.[direction] ??
            character.Sprites?.[state]?.down ??
            character.Sprites?.idle?.down;

        if (Array.isArray(frames)) {
            const frame = Math.max(
                0,
                Math.min(
                    frames.length - 1,
                    character.animFrame ?? 0
                )
            );

            const img = frames[frame];

            if (img instanceof HTMLImageElement) {
                if (!img.complete || img.naturalWidth === 0) {
                    return null;
                }
            }

            return img ?? null;
        }

        if (frames instanceof HTMLImageElement) {
            if (!frames.complete || frames.naturalWidth === 0) {
                return null;
            }
        }

        return frames ?? null;
    }

    /**
     * ¿El personaje usa un modelo 3D en lugar del sprite?
     * Contrato: `character.Is3DModel() === true` cuando `model3d != null`.
     * @param {any} character
     */
    _is3DModel(character) {
        if (!character) return false;

        if (typeof character.Is3DModel === "function") {
            try {
                return character.Is3DModel() === true;
            } catch {
                return false;
            }
        }

        return character.model3d != null && character.model3d !== "";
    }

    /**
     * Configuración normalizada del modelo 3D del personaje.
     * @param {any} character
     * @returns {{url: string, height?: number, scale?: number, yOffset?: number, rotationY?: number, animations?: Object.<string, string>, castShadow?: boolean} | null}
     */
    _getModelConfig(character) {
        if (!character) return null;

        if (typeof character.getModel3DConfig === "function") {
            return character.getModel3DConfig();
        }

        const model = character.model3d;
        if (!model) return null;
        if (typeof model === "string") return { url: model };
        return model.url ? model : null;
    }

    /**
     * Giro del modelo 3D según la dirección (relativa a cámara) del personaje.
     * @param {any} character
     */
    _resolveYaw(character) {
        const manager = this.engine.renderer?.model3d;
        if (manager?.resolveYaw) {
            return manager.resolveYaw(character, this.engine.renderer?.camera);
        }
        return 0;
    }

    /**
     * Orientación del modelo 3D según el contexto de uso:
     *
     * - `modelOrientation === "original"`: giro de exportación, o el último
     *   rumbo en mundo si el personaje ya se movió (`facingYaw`).
     *   Es el caso de los NPC (no siguen a la cámara).
     * - `modelOrientation = {x, y}`: mira hacia ese punto del mapa.
     *   Es el caso de un NPC interactuando con el jugador.
     * - Sin la opción: sigue la dirección relativa a la cámara
     *   (jugador y followers, comportamiento ya existente).
     *
     * Los personajes con sprite ignoran esta opción.
     *
     * @param {any} character
     * @param {any} options
     * @returns {number} radianes
     */
    _resolveModelYaw(character, options = {}) {
        const target = options.modelOrientation;
        const manager = this.engine.renderer?.model3d;

        // 🧭 Rumbo según el movimiento real (IA, escenas, scripts, followers).
        manager?.trackMovementFacing?.(character);

        if (target === "original") {
            return manager?.resolveOriginalYaw
                ? manager.resolveOriginalYaw(character)
                : 0;
        }

        if (target && typeof target === "object") {
            return manager?.resolveYawTowards
                ? manager.resolveYawTowards(character, target)
                : 0;
        }

        return this._resolveYaw(character);
    }

    /**
     * Delta de tiempo para animar el modelo (no altera la animación de sprites).
     * @param {any} entry
     */
    _autoDt(entry) {
        const now = performance.now();
        const last = entry.lastTick || now;
        entry.lastTick = now;
        return Math.min(Math.max((now - last) / 1000, 0), 0.1);
    }

    /**
     * Ajusta el indicador por encima de la altura real del personaje.
     * @param {any} entry
     */
    _syncIndicator(entry) {
        if (!entry?.indicator) return;
        const baseY = entry.height + 0.4;
        entry.indicator.userData.baseY = baseY;
        entry.indicator.position.y = baseY;
    }

    _getCharacterHeight(character, options = {}, config = {}) {
        return (
            character.height ??
            character.Height ??
            config.height ??
            options.height ??
            this.engine.options?.npcHeight ??
            1.8
        );
    }

    /**
     * Libera la instancia de modelo 3D y devuelve el indicador al sprite.
     * @param {any} entry
     */
    _releaseModel(entry) {
        if (entry.model) {
            if (entry.indicator) {
                entry.mesh.add(entry.indicator);
            }

            entry.model.dispose();
            entry.model = null;
        }

        entry.modelKey = null;
        entry.modelFailedKey = null;
        entry.lastSource = null;
    }

    /**
     * Carga y actualiza el modelo 3D del personaje.
     * El sprite se mantiene como respaldo hasta que el modelo esté listo.
     * @param {any} character
     * @param {any} entry
     * @param {{ visible?: boolean, height?: number, width?: number, modelOrientation?: "original" | {x:number, y:number} }} options
     */
    _updateModel(character, entry, options = {}) {
        const config = this._getModelConfig(character);
        if (!config?.url) return;

        const height =
            config.height ??
            options.height ??
            this.engine.options?.npcHeight ??
            3;

        const key = `${config.url}|${height}`;

        if (entry.modelKey !== key) {
            // Un modelo que ya falló no se reintenta en bucle.
            if (entry.modelFailedKey === key) return;

            this._releaseModel(entry);
            entry.modelKey = key;

            const manager = this.engine.renderer?.model3d;

            if (!manager) {
                entry.modelKey = null;
                return;
            }

            manager.create(character, { height })
                .then((instance) => {
                    // El personaje cambió de modelo o salió del mapa mientras cargaba.
                    if (entry.modelKey !== key || this.visuals.get(character) !== entry) {
                        instance.dispose();
                        return;
                    }

                    entry.model = instance;
                    this.group.add(instance.root);

                    entry.width = instance.width;
                    entry.height = instance.height;

                    // El indicador debe seguir visible con el sprite oculto.
                    if (entry.indicator) {
                        instance.root.add(entry.indicator);
                    }

                    this._syncIndicator(entry);

                    //instance.setPosition(character.x ?? 0, character.y ?? 0);
                    instance.setPosition(character.x ?? 0, character.y ?? 0, this._groundY(entry, character));

                    instance.setYaw(this._resolveModelYaw(character, options));
                    instance.setState(character.state ?? "idle");
                    instance.setVisible(options.visible !== false);
                })
                .catch((error) => {
                    console.warn(
                        `⚠️ No se pudo cargar el modelo 3D de ${character?.Name ?? "NPC"}; se usará el sprite.`,
                        error
                    );
                    entry.modelFailedKey = key;
                    if (entry.modelKey === key) entry.modelKey = null;
                });
        }

        const model = entry.model;
        if (!model) return;

        const visible = options.visible !== false;
        const dt = this._autoDt(entry);

        model.setVisible(visible);
        if (!visible) return;

        entry.height = model.height;

        model.setPosition(character.x ?? 0, character.y ?? 0, this._groundY(entry, character));

        model.setYaw(this._resolveModelYaw(character, options), dt);
        model.setState(character.state ?? "idle");
        model.update(dt);
    }

    /**
     * Actualiza posición, textura y orientación del personaje.
     * @param {any} character
     * @param {{ visible?: boolean, height?: number, width?: number, modelOrientation?: "original" | {x:number, y:number} }} [options]
     */
    update(character, options = {}) {
        const entry = this.ensure(character);
        if (!entry) return;

        if (this._is3DModel(character)) {
            this._ensureModelLoaded(character, entry, options);
            this._updateModelInstance(character, entry, options);

            if (entry.model) {
                entry.mesh.visible = false;               // el modelo reemplaza al sprite
            } else {
                this._updateSprite(character, entry, options); // respaldo mientras carga
            }
        } else {
            if (entry.model || entry.modelKey) {
                this._releaseModel(entry);
            }
            this._updateSprite(character, entry, options);
        }
    }

    /**
     * Carga el modelo 3D si es necesario (una sola vez por personaje + configuración).
     * @param {any} character
     * @param {any} entry
     * @param {any} options
     */
    _ensureModelLoaded(character, entry, options) {
        const config = this._getModelConfig(character);
        if (!config?.url) return;

        //const height = config.height ?? options.height ?? this.engine.options?.npcHeight ?? 1.8;
        const height = this._getCharacterHeight(character, options, config);
        const key = `${config.url}|${height}`;

        // Ya está cargado o falló previamente
        if (entry.modelKey === key) return;
        if (entry.modelFailedKey === key) return;

        // Limpiar modelo anterior si existe
        this._releaseModel(entry);
        entry.modelKey = key;

        const manager = this.engine.renderer?.model3d;
        if (!manager) {
            entry.modelKey = null;
            return;
        }

        // Carga asíncrona
        manager.create(character, { height })
            .then((instance) => {
                // Verificar que el personaje no cambió de modelo mientras cargaba
                if (entry.modelKey !== key || this.visuals.get(character) !== entry) {
                    instance.dispose();
                    return;
                }

                entry.model = instance;
                this.group.add(instance.root);
                entry.width = instance.width;
                entry.height = instance.height;

                // Mover el indicador al modelo 3D
                if (entry.indicator) {
                    instance.root.add(entry.indicator);
                }
                this._syncIndicator(entry);
            })
            .catch((error) => {
                console.warn(`⚠️ No se pudo cargar el modelo 3D de ${character?.Name ?? "NPC"}; se usará el sprite.`, error);
                entry.modelFailedKey = key;
                if (entry.modelKey === key) entry.modelKey = null;
            });
    }

    /**
     * Actualiza la instancia del modelo 3D (posición, rotación, estado, animación).
     * Solo se ejecuta si el modelo ya está cargado.
     * @param {any} character
     * @param {any} entry
     * @param {any} options
     */
    _updateModelInstance(character, entry, options) {
        const model = entry.model;
        if (!model) return;

        const visible = options.visible !== false;
        model.setVisible(visible);
        if (!visible) return;

        const dt = this._autoDt(entry);

        entry.height = model.height;
        //model.setPosition(character.x ?? 0, character.y ?? 0);
        model.setPosition(character.x ?? 0, character.y ?? 0, this._groundY(entry, character));
        model.setYaw(this._resolveModelYaw(character, options), dt);
        model.setState(character.state ?? "idle");
        model.update(dt);
    }

    /**
     * Actualiza el sprite 2D (fallback cuando no hay modelo 3D).
     * @param {any} character
     * @param {any} entry
     * @param {any} options
     */
    _updateSprite(character, entry, options) {
        const visible = options.visible !== false;
        const source = visible ? this.resolveSource(character) : null;

        entry.mesh.visible = !!source;
        if (!source) return;

        // Actualizar textura si cambió
        if (source !== entry.lastSource) {
            const texture = this.engine.renderer.textureManager?.get(source);
            if (!texture) return;

            const image = texture.image;
            const imageWidth = image?.naturalWidth || image?.width || 1.8;
            const imageHeight = image?.naturalHeight || image?.height || 1;
            const aspect = imageWidth / imageHeight;

            const height = this._getCharacterHeight(character, options);
            const width = options.width ?? character.width ?? height * aspect;

            entry.mesh.geometry.dispose();
            const geometry = new this.THREE.PlaneGeometry(width, height);
            geometry.translate(0, height / 2, 0);

            entry.mesh.geometry = geometry;
            entry.mesh.material.map = texture;
            entry.mesh.material.needsUpdate = true;

            entry.lastSource = source;
            entry.width = width;
            entry.height = height;
        }

        // Actualizar posición y rotación del sprite
        entry.mesh.position.set(character.x ?? 0, this._groundY(entry, character), character.y ?? 0);

        const camera = this.engine.renderer.camera;
        const dx = camera.position.x - entry.mesh.position.x;
        const dz = camera.position.z - entry.mesh.position.z;

        entry.mesh.rotation.set(0, Math.atan2(dx, dz), 0);
    }

    _groundY(entry, character) {
        const r = this.engine.renderer;
        if (!r?.getGroundHeight) return 0;

        const x = character.x ?? 0, z = character.y ?? 0;
        const now = performance.now();
        const count = r._walkables?.length ?? 0;

        // Primera vez: sin suavizado, sin límite de escalón
        if (entry.groundY === undefined) {
            entry.groundY = entry.gTarget = r.getGroundHeight(x, z, 50);
            entry.gx = x; entry.gz = z; entry.gT = now; entry.gCount = count;
            return entry.groundY;
        }

        const dt = Math.min((now - entry.gT) / 1000, 0.1);
        entry.gT = now;

        // Re-muestrea solo si se movió o si cambió el conjunto de superficies
        // (p. ej. el apartamento se registró después de aparecer el personaje)
        if (Math.abs(x - entry.gx) > 0.02 || Math.abs(z - entry.gz) > 0.02 ||
            count !== entry.gCount) {
            entry.gx = x; entry.gz = z; entry.gCount = count;
            entry.gTarget = r.getGroundHeight(x, z, entry.groundY + (r.maxStepUp ?? 1));
        }

        const k = 1 - Math.exp(-(r.groundFollowSpeed ?? 12) * dt);
        entry.groundY += (entry.gTarget - entry.groundY) * k;
        if (Math.abs(entry.gTarget - entry.groundY) < 0.0005) entry.groundY = entry.gTarget;
        return entry.groundY;
    }

    /** Llamar al teletransportar o cambiar de mapa. */
    resetGround(character) {
        const e = this.visuals.get(character);
        if (e) e.groundY = undefined;
    }

    /**
     * @param {any} character
     */
    remove(character) {
        const entry = this.visuals.get(character);
        if (!entry) return;

        this._releaseModel(entry);

        entry.mesh.removeFromParent();
        entry.mesh.geometry.dispose();
        entry.mesh.material.map?.dispose();
        entry.mesh.material.dispose();

        this.visuals.delete(character);
    }

    /**
     * Conserva solo los personajes indicados.
     * @param {Set<any>} keep
     */
    retainOnly(keep) {
        for (const [character] of [...this.visuals.entries()]) {
            if (!keep.has(character)) {
                this.remove(character);
            }
        }
    }

    clear() {
        for (const character of [...this.visuals.keys()]) {
            this.remove(character);
        }
    }

    dispose() {
        this.clear();
        this.group.removeFromParent();
    }
}
