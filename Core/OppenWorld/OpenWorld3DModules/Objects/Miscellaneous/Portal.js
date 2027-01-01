import { WorldObject } from "../WorldObjectModels.js";

/**
 * PORTAL DE MAPA — objeto core, reutilizable e instanciable.
 *
 * Transporta al jugador a otro mapa (motor `GoToMap`) al cruzar un área.
 * Diseñado para calles lineales que conectan mapas contiguos: el portal se
 * extiende como un rectángulo plano (w × h en tiles) que puede abarcar una
 * calle de extremo a extremo (calzada + aceras), y el disparo es por ÁREA
 * (el jugador dentro de la huella), no por radio.
 *
 * Opciones:
 *  - targetMap:    id del mapa destino (obligatorio).
 *  - targetPos:    { x, y } fijo, o función (playerPos, portal) => { x, y }
 *                  para conservar el eje X al cruzar (calles paralelas).
 *  - invisible:    true (por defecto) = sin malla; false = alfombra de neón
 *                  pulsante que cubre toda la huella.
 *  - automaticTrigger: true (por defecto) = cruza y transporta sin tecla,
 *                  usando el sistema universal de WorldObject.
 *  - triggerMargin: márgenes extra alrededor de la huella para el disparo.
 *  - portalColor:  color de la alfombra visible.
 *  - action:       callback custom; por defecto hace el GoToMap.
 *
 * Anti-bucle: el punto de llegada debe quedar FUERA de la huella del portal
 * de destino (p. ej. 2-3 tiles hacia adentro del mapa), así el jugador no
 * re-dispara el portal de regreso al aterrizar.
 *
 * Uso:
 *   map.place(new Portal(52, 0, 96, 2, {
 *       name: "Portal_city1_norte",
 *       targetMap: "city_m2",
 *       targetPos: (p) => ({ x: p.x, y: 197 }),
 *       invisible: true
 *   }));
 */
export class Portal extends WorldObject {
    constructor(x, y, w, h, options = {}) {
        super(x, y, w, h, {
            ...options,
            blocks: options.blocks ?? false,          // nunca bloquea movimiento
            automaticTrigger: options.automaticTrigger ?? true,
            showIndicator: options.showIndicator ?? (options.invisible === false),
            interactionCooldown: options.interactionCooldown ?? 1.0
        });

        this.name = options.name ?? "Portal";
        this.isPortal = true;
        this.targetMap = options.targetMap ?? null;
        this.targetPos = options.targetPos ?? null;   // {x,y} | (playerPos, portal) => {x,y}
        this.invisible = options.invisible ?? true;
        this.triggerMargin = options.triggerMargin ?? 0;
        this.portalColor = options.portalColor ?? 0x66ccff;

        // Acción por defecto: teletransporte al destino resuelto.
        this.action = options.action ?? ((b) => b._teleport());

        this._lastPlayerPos = null;
        this._plane = null;
    }

    /**
     * Proximidad por ÁREA: dispara sólo si el jugador está dentro de la
     * huella (con triggerMargin opcional). Sobrescribe el radio del padre.
     */
    checkProximity(p) {
        this._lastPlayerPos = p;
        const m = this.triggerMargin;
        const minX = this.x - m, maxX = this.x + this.w + m;
        const minZ = this.y - m, maxZ = this.y + this.h + m;
        const inside = p.x >= minX && p.x <= maxX && p.z >= minZ && p.z <= maxZ;
        this.interactionDistance = inside ? 0 : Math.hypot(
            Math.max(minX - p.x, 0, p.x - maxX),
            Math.max(minZ - p.z, 0, p.z - maxZ)
        );
        this.isNear = inside;
        return this.isNear;
    }

    getInteractionAnchor() {
        return { x: this.centerX, z: this.centerY };
    }

    /** Los portales invisibles no muestran hint: se cruzan y ya transporta. */
    getInteractionHint() {
        return this.invisible ? null : super.getInteractionHint();
    }

    /** Resuelve el destino: targetMap + targetPos (objeto o función). */
    _resolveTarget() {
        if (!this.targetMap) return null;
        const t = typeof this.targetPos === "function"
            ? this.targetPos(this._lastPlayerPos, this)
            : this.targetPos;
        if (!t || t.x == null || t.y == null) return null;
        return { map: this.targetMap, x: t.x, y: t.y };
    }

    /** Ejecuta el transporte usando el engine almacenado en AsingProps. */
    _teleport() {
        const t = this._resolveTarget();
        const engine = this.engine;
        if (!t || !engine || typeof engine.GoToMap !== "function") {
            console.warn(`Portal "${this.name}": falta targetMap/targetPos o engine.GoToMap.`);
            return false;
        }
        engine.GoToMap(t.map, t.x, t.y);
        return true;
    }

    render(engine) {
        const THREE = engine.THREE;
        const group = new THREE.Group();

        if (!this.invisible) {
            // Alfombra brillante a ras de suelo cubriendo toda la huella
            // (calle de extremo a extremo), con pulso en animate().
            const mat = new THREE.MeshBasicMaterial({
                color: this.portalColor, transparent: true, opacity: 0.16,
                side: THREE.DoubleSide, depthWrite: false,
                blending: THREE.AdditiveBlending
            });
            this._plane = new THREE.Mesh(new THREE.PlaneGeometry(this.w, this.h), mat);
            this._plane.rotation.x = -Math.PI / 2;
            this._plane.position.y = 0.06;
            group.add(this._plane);
        }

        this._applyTransform(group, "center");
        group.name = `${this.name}_${this.x}_${this.y}`;
        group.userData.worldObject = this;
        engine.renderer.scene.add(group);
        this.AsingProps(group, engine, true);
        this._finishGroup(engine, group, "Portal");
    }

    animate(delta = 0.016) {
        if (this._plane) {
            const t = performance.now() / 1e3;
            this._plane.material.opacity = 0.12 + Math.abs(Math.sin(t * 1.6)) * 0.14;
        }
    }
}