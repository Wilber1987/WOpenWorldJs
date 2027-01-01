
// ============================================================
// FACTOR DE ESCALA GLOBAL: metros del modelo → tiles del mundo
// Personaje mide 3 tiles de alto ≈ 1.8 m → 1 tile ≈ 0.6 m
// Cambia este valor si tu jugador tiene otra escala.
// ============================================================
export const METERS_TO_TILES = 1.5

export class WorldObject {
    constructor(x, y, w, h, options = {}) {
        this.x = x;
        this.y = y;

        // ============ UNIDADES Y ESCALA ============
        // w/h = huella EN MUNDO (tiles). scale convierte unidades locales al
        // mundo: 1 = tiles (WorldObject/VillageObject), METERS_TO_TILES =
        // metros→tiles (ModernProp). baseW/baseH = dims locales SIN escalar.
        this.scale = options.scale ?? 1;
        this.w = w;
        this.h = h;
        this.baseW = options.baseW ?? w / this.scale;
        this.baseH = options.baseH ?? h / this.scale;
        this.rotQuadrant = ((Math.round((options.rotation ?? 0) / (Math.PI / 2)) % 4) + 4) % 4;

        this.blocksMovement = options.blocks ?? true;
        this.rotation = options.rotation ?? 0;

        // Procedural: semilla + paleta (antes duplicados en ModernProp/VillageObject).
        this.seed = options.seed ?? Math.floor(Math.random() * 1e9);
        this.colors = options.colors ?? {};

        this.visual = null;
        this.rendered = false;

        // ============ INTERACCIÓN UNIVERSAL / VEHÍCULOS ============
        this.action = options.action ?? null;
        this.isVehicle = options.isVehicle === true;
        const configuredMaxSpeed = Number(options.maxVehicleSpeed ?? options.vehicleSpeed ?? options.speed ?? 6);
        this.maxVehicleSpeed = Number.isFinite(configuredMaxSpeed) && configuredMaxSpeed > 0 ? configuredMaxSpeed : 6;
        const configuredMinSpeed = Number(options.minVehicleSpeed ?? this.maxVehicleSpeed * 0.75);
        this.minVehicleSpeed = Number.isFinite(configuredMinSpeed) && configuredMinSpeed >= 0
            ? Math.min(configuredMinSpeed, this.maxVehicleSpeed)
            : this.maxVehicleSpeed * 0.75;
        this.vehicleSpeed = this.maxVehicleSpeed;
        this.speed = this.vehicleSpeed;
        this.acceleration = Number(options.acceleration ?? options.accelRate ?? 3);
        this.deceleration = Number(options.deceleration ?? options.decelRate ?? 6);
        if (!Number.isFinite(this.acceleration) || this.acceleration < 0) this.acceleration = 3;
        if (!Number.isFinite(this.deceleration) || this.deceleration < 0) this.deceleration = 6;
        this._vehicleHeading = this.rotation ?? 0;
        this.rider = null;
        // Animación (estado) que el jinete adopta al montar: la define cada
        // montura (p. ej. "ride" en el caballo, "feel" en el carro).
        // null => el jinete conserva su animación normal (idle).
        this.riderAnimation = options.riderAnimation ?? null;
        // Punto de asiento del jinete sobre el suelo (unidades de mundo);
        // el renderer lo suma a la altura del terreno al representar al jinete.
        this.riderSeatOffset = Number(options.riderSeatOffset ?? 0) || 0;
        this.automaticTrigger = options.automaticTrigger ?? false;
        this.interactionRadius = (options.interactionRadius ?? 1.6) * this.scale;
        this.interactionKey = options.interactionKey ?? "E";
        this.interactionLabel = options.interactionLabel ?? (this.isVehicle ? "Montar vehículo" : null);
        this.interactionCooldown = options.interactionCooldown ?? 1.5;
        this.showIndicator = options.showIndicator ?? (this.action != null || this.isVehicle);
        this.indicatorHeight = options.indicatorHeight ?? 1.4;

        this.isNear = false;
        this.interactionDistance = Infinity;
        this._armed = false;       // se arma cuando el jugador está fuera del radio
        this._lastTrigger = -999;
        this._indicator = this._indicator ?? null;
    }

    render(engine) {
        throw new Error(
            `${this.constructor.name} debe implementar render(engine)`
        );
    }

    /** Huella rotada (AABB en mundo). El pivote es siempre el centro real: (x + w/2, y + h/2). */
    getBounds() {
        const r = this.rotation ?? 0, c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r));
        const hw = (this.w * c + this.h * s) / 2, hh = (this.w * s + this.h * c) / 2;
        return { minX: this.centerX - hw, maxX: this.centerX + hw, minY: this.centerY - hh, maxY: this.centerY + hh };
    }
    /**
     * Coloca y rota el visual alrededor del centro de la huella.
     * origin "center": el grupo está construido centrado en su origen (lo más común).
     * origin "corner": el grupo está construido desde su esquina (hijos en 0..w, 0..h).
     */
    _applyTransform(group, origin = "center") {
        const th = this.rotation ?? 0, cx = this.centerX, cz = this.centerY;
        group.rotation.y = th;
        if (origin === "corner") {
            const lx = this.w / 2, lz = this.h / 2, c = Math.cos(th), s = Math.sin(th);
            group.position.x = cx - (lx * c + lz * s);
            group.position.z = cz - (-lx * s + lz * c);
        } else {
            group.position.x = cx;
            group.position.z = cz;
        }
    }

    // Marca/desmarca superficies caminables (para usar desde cualquier render)
    static markWalkable(obj, value = true) {
        obj.userData.walkable = value;
        return obj;
    }

    /** RNG determinista basado en this.seed (antes duplicado en ModernProp,
     *  VillageObject y CastlePiece). */
    _rng() {
        let a = this.seed >>> 0;
        return () => {
            a |= 0; a = (a + 0x6D2B79F5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    /** Textura del indicador de interacción (sprite con la tecla), cacheada.
     *  Antes era ModernProp._indicatorTex; WorldObject._updateIndicator ya la
     *  usaba, así que sube a la base. ModernProp._indicatorTex sigue
     *  resolviéndose por herencia estática (los 8 llamadores no cambian). */
    static _indicatorTex(THREE, key) {
        WorldObject._texCache ??= new Map();
        if (WorldObject._texCache.has(key)) return WorldObject._texCache.get(key);
        const c = document.createElement("canvas");
        c.width = c.height = 64;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "rgba(10,10,14,0.85)";
        ctx.beginPath(); ctx.roundRect(6, 6, 52, 52, 12); ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = 3; ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.font = "bold 32px sans-serif";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(key, 32, 34);
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        WorldObject._texCache.set(key, t);
        return t;
    }

    AsingProps(visual, engine, isRendered) {
        // OJO: NO asignes _indicator aquí. Ese campo pertenece al sprite de
        // interacción que crea _updateIndicator (null = aún no creado).
        // Asignarle el visual rompía a cualquier objeto CON action: la base
        // lo posicionaba como sprite (userData.baseY undefined → NaN).
        this.visual = visual;
        this.engine = engine;
        this.rendered = isRendered;
        // Solo se registran las mallas con userData.walkable === true.
        // El renderer evita duplicados, así que llamarlo varias veces es inocuo.
        engine?.renderer?.registerWalkable?.(visual);
    }
    /**
     * OBB rotado en coords locales (baseW × baseH), consciente de la escala.
     * Equivale al test de rejilla para props sin rotar en coords enteras;
     * para rotaciones 90° es exacto (antes: AABB conservador de getBounds).
     */
    occupies(tx, ty) {
        if (!this.blocksMovement) return false;
        const theta = this.rotation ?? 0;
        const s = this.scale || 1;
        const dx = (tx + 0.5 - this.centerX) / s;
        const dy = (ty + 0.5 - this.centerY) / s;
        const cos = Math.cos(theta), sin = Math.sin(theta);
        const lx = dx * cos - dy * sin;
        const lz = dx * sin + dy * cos;
        return Math.abs(lx) <= this.baseW / 2 + 1e-9
            && Math.abs(lz) <= this.baseH / 2 + 1e-9;
    }

    update(engine, delta = 0.016) {
        const p = engine ? this._getPlayerPosition(engine) : null;
        if (p) {
            this.checkProximity(p);

            if (!this.isNear) {
                this._armed = true;                      // salió del radio: se rearma
            } else if (
                this.automaticTrigger && this.action && this._armed &&
                !engine.isInteracting
            ) {
                const now = performance.now() / 1e3;
                if (now - this._lastTrigger > this.interactionCooldown) {
                    this._armed = false;                 // no vuelve a disparar hasta salir
                    this._lastTrigger = now;
                    engine.runInteraction(this, () => this._execute("auto"));
                }
            }
        }
        this._updateIndicator();
        this.animate?.(delta, engine);
    }
    _THREE() { return this._threeRef ?? this.engine?.THREE ?? null; }

    /**
     * Tail unificado de render: escala el grupo (metros→tiles), lo centra
     * en la huella, aplica la rotación, lo registra y lo añade a la escena
     * principal. Sustituye el bloque final de CADA render().
     */
    _finishGroup(engine, group, prefix) {
        this._threeRef = engine.THREE;
        group.scale.setScalar(this.scale ?? 1);
        group.position.set(this.centerX, 0, this.centerY);
        this._applyTransform(group);
        group.name = `${prefix}_${this.x}_${this.y}`;
        group.userData.worldObject = this;
        engine.renderer.scene.add(group);
        this.AsingProps(group, engine, true);
        this._armed = false; // si el jugador aparece ya dentro del radio, no dispara
    }

    _updateIndicator() {
        if ((!this.action && !this.isVehicle) || !this.showIndicator || !this.engine) return;

        const THREE = this._THREE();
        if (!THREE) return;

        if (!this._indicator) {
            // Crear textura del indicador (con fallback seguro)
            const texture = WorldObject._indicatorTex(THREE, this.interactionKey);
            if (!texture) return; // Si no hay textura, no crear el indicador

            const sp = new THREE.Sprite(new THREE.SpriteMaterial({
                map: texture,
                transparent: true,
                depthWrite: false,
                depthTest: false,
                opacity: 0,
                sizeAttenuation: true
            }));

            // Tamaño en unidades del mundo (NO hereda escala del padre)
            sp.scale.set(0.45, 0.45, 1);
            sp.userData.baseY = this.indicatorHeight ?? 1.4;
            sp.visible = false;
            sp.renderOrder = 9999;
            sp.frustumCulled = false;

            // 🔑 AGREGAR A LA ESCENA PRINCIPAL, no al visual del objeto
            const scene = this.engine.renderer?.scene;
            if (scene) {
                scene.add(sp);
                this._indicator = sp;
                this._indicatorInScene = true;
            } else {
                return;
            }
        }

        if (!this._indicator) return;

        // Posicionar en coordenadas del mundo (centro del objeto + altura)
        const anchor = this.getInteractionAnchor?.();
        if (anchor) {
            this._indicator.position.set(
                anchor.x,
                this._indicator.userData.baseY,
                anchor.z
            );
        }

        // Controlar visibilidad
        this._indicator.visible = this.isNear;

        if (this.isNear) {
            const t = performance.now() / 1e3;
            this._indicator.material.opacity = 0.7 + Math.sin(t * 5) * 0.3;
            this._indicator.position.y =
                this._indicator.userData.baseY + Math.sin(t * 3) * 0.05;
        }
    }
    /** Distancia horizontal del jugador al borde de la huella (no al centro).
     *  w/h ya incluyen el swap de cuadrante (huella alineada a los ejes del
     *  mundo), igual que hacía ModernProp; para props rotados a mano es
     *  aproximado (occupies/getBounds siguen siendo exactos). */
    _distanceToFootprint(p) {
        const dx = Math.max(this.x - p.x, 0, p.x - (this.x + this.w));
        const dz = Math.max(this.y - p.z, 0, p.z - (this.y + this.h));
        return Math.hypot(dx, dz);
    }

    _getPlayerPosition(engine) {
        const p = engine.getPlayerWorldPosition?.();
        if (p) return p;
        const c = [
            engine.player?.position, engine.character?.position,
            engine.playerController?.position, engine.getPlayer?.()?.position
        ];
        return c.find(q => q && typeof q.x === "number") ?? null;
    }
    /** Devuelve una Promise para que el motor mantenga el candado mientras dura la acción. */
    _execute(source) {
        this.use?.();
        return Promise.resolve(
            this.action?.(this, { type: source, state: this.getState() })
        ).then(() => true);
    }
    interact() {
        if (!this.isNear) return false;
        if (this.isVehicle) {
            if (this.rider) return this.engine?.unmountVehicle?.(this) ?? false;
            return this.engine?.mountVehicle?.(this) ?? false;
        }
        if (!this.action) return false;
        return this._execute("manual");
    }
    getState() { return null; }

    /** Posición central del vehículo en coordenadas del mundo. */
    getVehiclePosition() {
        const anchor = this.getInteractionAnchor();
        return { x: anchor.x, z: anchor.z };
    }

    /** Actualiza la posición lógica y, si existe, la representación visual. */
    setVehiclePosition(x, z, heading = null) {
        // CityCar usa _freePosition como fuente de su posición mientras conduce.
        if (this.freeDriving) this._freePosition = { x, z };
        this.x = x - this.w / 2;
        this.y = z - this.h / 2;
        if (this.visual) {
            this.visual.position.x = x;
            this.visual.position.z = z;
            if (heading !== null) this.visual.rotation.y = heading;
        }
        if (heading !== null) {
            this.rotation = heading;
            this._vehicleHeading = heading;
        }
    }

    /** Acelera con entrada y frena/desacelera al soltar las teclas. */
    _updateVehicleSpeed(dt, accelerating) {
        if (accelerating) {
            if (this.vehicleSpeed <= 0) this.vehicleSpeed = this.minVehicleSpeed;
            this.vehicleSpeed = Math.min(this.maxVehicleSpeed, this.vehicleSpeed + this.acceleration * dt);
        } else {
            this.vehicleSpeed = Math.max(0, this.vehicleSpeed - this.deceleration * dt);
        }
        this.speed = this.vehicleSpeed;
        return this.vehicleSpeed;
    }

    /** Conducción genérica; CityCar puede sobreescribirla con su física. */
    drive(dt, direction) {
        if (!this.isVehicle || !this.rider) return false;
        const accelerating = Boolean(direction && (direction.x !== 0 || direction.z !== 0));
        const speed = this._updateVehicleSpeed(dt, accelerating);
        if (speed <= 0) return false;

        const heading = accelerating
            ? Math.atan2(-direction.z, direction.x)
            : (this._vehicleHeading ?? this.rotation ?? 0);
        const moveDirection = accelerating
            ? direction
            : { x: Math.cos(heading), z: -Math.sin(heading) };
        const p = this.getVehiclePosition();
        const distance = speed * dt;
        const nextX = p.x + moveDirection.x * distance;
        const nextZ = p.z + moveDirection.z * distance;
        const ignored = this.engine?._vehicleCollisionExclusions?.(this) ?? [this];
        if (this.engine?._canOccupy && !this.engine._canOccupy(nextX, nextZ, ignored)) {
            this.vehicleSpeed = 0;
            this.speed = 0;
            return false;
        }
        this.setVehiclePosition(nextX, nextZ, heading);
        return true;
    }
    /**
     * Elimina la representación visual y el indicador.
     */
    destroy() {
        if (this.visual) this.engine?.renderer?.unregisterWalkable?.(this.visual);
        if (this._smokeRAF) cancelAnimationFrame(this._smokeRAF);
        if (this._smoke) {
            this._smoke.tex.dispose();
            this._smoke = null;
        }

        // Limpiar indicador (defensivo: debe ser null o un Object3D; una
        // asignación espuria no debe impedir la limpieza del visual)
        if (this._indicator) {
            this._indicator.removeFromParent?.();
            this._indicator.material?.map?.dispose();
            this._indicator.material?.dispose();
            this._indicator = null;
        }

        if (this.visual) {
            this.visual.removeFromParent();
            this.visual.traverse(child => {
                if (child.isMesh || child.isSprite) {
                    child.geometry?.dispose();
                    const mats = Array.isArray(child.material) ? child.material : [child.material];
                    mats.forEach(m => {
                        if (m.map) m.map.dispose();
                        m.dispose();
                    });
                }
            });
            this.visual = null;
        }

        this.rendered = false;
        this.engine = null;
    }
    // ─── NUEVOS MÉTODOS BASE ───────────────────────────────

    /** Centro del objeto en coordenadas de mundo (para interacción). */
    get centerX() { return this.x + (this.w ?? 1) / 2; }
    get centerY() { return this.y + (this.h ?? 1) / 2; }

    /** Punto de anclaje para medir proximidad (centro del footprint). */
    getInteractionAnchor() {
        return { x: this.centerX, z: this.centerY };
    }

    /** Distancia al ancla (centro), útil para objetos sin footprint claro. */
    _distanceToAnchor(p) {
        const a = this.getInteractionAnchor();
        return Math.hypot(p.x - a.x, p.z - a.z);
    }

    /**
     * Verifica proximidad del jugador.
     * Usa distancia al footprint por defecto; subclases pueden sobreescribir.
     */
    checkProximity(worldPos) {
        this.interactionDistance = this._distanceToFootprint(worldPos);
        this.isNear = this.interactionDistance <= this.interactionRadius;
        return this.isNear;
    }

    /** Devuelve una acción disponible; los vehículos admiten montar y bajarse. */
    getInteractionHint() {
        if (!this.isNear) return null;
        if (this.isVehicle) {
            return this.rider
                ? "Bajarse del vehículo"
                : (this.interactionLabel ?? "Montar vehículo");
        }
        return (this.isNear && this.action)
            ? (this.interactionLabel ?? this.name ?? 'Interactuar')
            : null;
    }

    /**
     * Rectángulos de colisión [x0, y0, x1, y1, ...] en el espacio LOCAL del objeto:
     * origen en su esquina superior izquierda, unidades propias del objeto
     * (metros en ModernProp, tiles en WorldObject/ModernVilla).
     * Devuelve null para usar la colisión por rejilla de siempre.
     */
    getCollisionRects() { return null; }

    /** El mapa usa esto para decidir si el objeto usa colisión exacta. */
    isPreciseCollider() {
        return this.blocksMovement && this.getCollisionRects() !== null;
    }

    _toLocal(wx, wy) {
        const scale = this.scale || 1;
        const bw = this.baseW ?? this.w / scale;
        const bh = this.baseH ?? this.h / scale;
        const cos = Math.cos(this.rotation ?? 0), sin = Math.sin(this.rotation ?? 0);
        const dx = (wx - this.centerX) / scale;
        const dy = (wy - this.centerY) / scale;
        return {
            lx: dx * cos - dy * sin + bw * 0.5,
            ly: dx * sin + dy * cos + bh * 0.5,
            scale
        };
    }

    /** Círculo (mundo, en tiles) contra los rectángulos locales. */
    collidesCircle(wx, wy, radius) {
        const rects = this.getCollisionRects();
        if (!rects || !this.blocksMovement) return false;
        const { lx, ly, scale } = this._toLocal(wx, wy);
        const r = radius / scale;
        for (const q of rects) {
            const nx = Math.max(q[0], Math.min(lx, q[2]));
            const ny = Math.max(q[1], Math.min(ly, q[3]));
            if ((lx - nx) ** 2 + (ly - ny) ** 2 < r * r) return true;
        }
        return false;
    }
}

// ============================================================
// ALIAS DE COMPATIBILIDAD (DEPRECADOS)
// ============================================================
// Toda la lógica común vive ahora en WorldObject (más arriba):
// constructor con scale/baseW/baseH/rotQuadrant/seed/colors,
// occupies rotado (OBB), _distanceToFootprint, _finishGroup
// real, _rng y el static _indicatorTex (con caché).
//
// Estas dos clases se conservan SOLO como alias finos para no
// romper a las subclases existentes (~34 ModernProp y ~14
// VillageObject). NO agregar lógica aquí: el destino es WorldObject.
// Cuando una subclase migre a extender WorldObject directamente,
// estos alias podrán eliminarse.
// ============================================================

/**
 * @deprecated Alias fino de WorldObject — no agregar lógica aquí.
 * Aporta el default metros→tiles (METERS_TO_TILES = 1.5) y el swap de
 * huella por rotación en cuadrantes (90°/270° intercambian w/h).
 * scale/baseW(metros)/baseH/rotQuadrant/seed/colors los setea el
 * constructor unificado de WorldObject vía options.
 */
export class ModernProp extends WorldObject {
    constructor(x, y, w, h, options = {}) {
        const s = options.scale ?? METERS_TO_TILES;
        const rotation = options.rotation ?? 0;
        const q = ((Math.round(rotation / (Math.PI / 2)) % 4) + 4) % 4;
        const swap = q % 2 === 1;
        // Huella en tiles (mundo) + dims locales en metros (baseW/baseH).
        super(x, y, swap ? h * s : w * s, swap ? w * s : h * s,
              { ...options, scale: s, baseW: w, baseH: h });
    }
}

/**
 * @deprecated Alias fino de WorldObject en unidades de TILES (scale 1) —
 * no agregar lógica aquí. Mismo swap de huella por cuadrante que
 * ModernProp, sin conversión metros→tiles. localW/localH (antes seteados
 * aquí) equivalen a baseW/baseH; ninguna subclase los usaba directamente.
 */
export class VillageObject extends WorldObject {
    constructor(x, y, w, h, options = {}) {
        const rotation = options.rotation ?? 0;
        const q = ((Math.round(rotation / (Math.PI / 2)) % 4) + 4) % 4;
        const swap = q % 2 === 1;
        super(x, y, swap ? h : w, swap ? w : h,
              { ...options, scale: 1, baseW: w, baseH: h });
    }
}
