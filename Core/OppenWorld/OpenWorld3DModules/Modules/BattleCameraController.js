//@ts-check

/** Presets de cámara disponibles en combate (tecla de acceso rápido entre paréntesis). */
/**@type {Object.<string, any>} */
export const BATTLE_CAMERA_PRESETS = Object.freeze({
    third: { label: "Tercera persona", key: "1" },
    isometric: { label: "Isométrica", key: "2" },
    topdown: { label: "Cenital", key: "3" }
});

/**
 * Cámara de combate independiente de la cámara de exploración.
 *
 * Los presets NO fijan la cámara: solo la llevan (con una transición suave) a una
 * pose inicial. Después, el usuario puede rotar, inclinar y hacer zoom libremente
 * con mouse o teclado. Cualquier input manual cancela la transición en curso y
 * marca `userControlled = true` (el sistema deja de reencuadrar solo).
 */
export class BattleCameraController {
    constructor(renderer, THREE) {
        this.renderer = renderer;
        this.THREE = THREE;
        const rect = renderer.canvas.getBoundingClientRect();
        this.camera = new THREE.PerspectiveCamera(50, Math.max(1, rect.width) / Math.max(1, rect.height), 0.1, 2000);
        /** Preset activo ("third" | "isometric" | "topdown") o "free" tras mover la cámara a mano. */
        this.mode = "third";
        /** Último preset aplicado (se conserva aunque el usuario mueva la cámara). */
        this.preset = "third";
        this.active = false;
        /** true cuando el usuario movió la cámara manualmente desde el último preset. */
        this.userControlled = false;
        this.focus = new THREE.Vector3();
        this.yaw = 0;
        this.pitch = THREE.MathUtils.degToRad(35);
        this.distance = 12;
        this.fov = 50;
        this.minPitch = THREE.MathUtils.degToRad(8);
        this.maxPitch = THREE.MathUtils.degToRad(88); // 88° evita el gimbal de lookAt a 90°
        this.minDistance = 3;
        this.maxDistance = 40;
        /** @type {null | {from: any, to: any, t: number, duration: number}} */
        this._tween = null;
        this._saved = null;
    }

    /**
     * @param {import("three").Vector3} center
     * @param {{yaw?:number,pitch?:number,distance?:number,fov?:number,mode?:string}} [options]
     */
    begin(center, options = {}) {
        const r = this.renderer;
        this._saved = { target: r.target?.clone?.() ?? new this.THREE.Vector3() };
        this.focus.copy(center);
        this.yaw = options.yaw ?? this.yaw;
        this.pitch = options.pitch ?? this.pitch;
        this.distance = options.distance ?? this.distance;
        this.fov = options.fov ?? this.fov;
        this.mode = options.mode ?? "third";
        this.userControlled = false;
        this._tween = null;
        this.active = true;
        this.apply();
    }

    /**
     * Lleva la cámara a una pose. Con `instant` salta directamente; si no, interpola.
     * @param {{focus:import("three").Vector3, yaw:number, pitch:number, distance:number, fov?:number}} pose
     * @param {{instant?:boolean, duration?:number, mode?:string, userControlled?:boolean}} [options]
     */
    moveTo(pose, options = {}) {
        const T = this.THREE;
        const to = {
            focus: pose.focus.clone(),
            yaw: pose.yaw,
            pitch: T.MathUtils.clamp(pose.pitch, this.minPitch, this.maxPitch),
            distance: T.MathUtils.clamp(pose.distance, this.minDistance, this.maxDistance),
            fov: pose.fov ?? this.fov
        };
        if (options.mode) { this.mode = options.mode; this.preset = options.mode; }
        this.userControlled = options.userControlled ?? false;
        if (options.instant || !this.active) {
            this._tween = null;
            this.focus.copy(to.focus);
            this.yaw = to.yaw; this.pitch = to.pitch; this.distance = to.distance; this.fov = to.fov;
            this.apply();
            return;
        }
        // Yaw por el camino más corto.
        const delta = Math.atan2(Math.sin(to.yaw - this.yaw), Math.cos(to.yaw - this.yaw));
        to.yaw = this.yaw + delta;
        this._tween = {
            from: { focus: this.focus.clone(), yaw: this.yaw, pitch: this.pitch, distance: this.distance, fov: this.fov },
            to, t: 0, duration: options.duration ?? 0.6
        };
    }

    /** Cancela la transición y marca la cámara como controlada por el usuario. */
    _userInput() {
        this._tween = null;
        this.userControlled = true;
        this.mode = "free";
    }

    rotate(yaw, pitch = 0) {
        this._userInput();
        this.yaw += yaw;
        this.pitch = this.THREE.MathUtils.clamp(this.pitch + pitch, this.minPitch, this.maxPitch);
    }

    zoom(factor) {
        this._userInput();
        this.distance = this.THREE.MathUtils.clamp(this.distance / factor, this.minDistance, this.maxDistance);
    }

    setFocus(position) { this.focus.copy(position); }

    /** @param {number} dt */
    update(dt) {
        if (!this.active) return;
        const tw = this._tween;
        if (tw) {
            tw.t = Math.min(1, tw.t + dt / Math.max(0.01, tw.duration));
            const k = 1 - Math.pow(1 - tw.t, 3); // easeOutCubic
            this.focus.lerpVectors(tw.from.focus, tw.to.focus, k);
            this.yaw = tw.from.yaw + (tw.to.yaw - tw.from.yaw) * k;
            this.pitch = tw.from.pitch + (tw.to.pitch - tw.from.pitch) * k;
            this.distance = tw.from.distance + (tw.to.distance - tw.from.distance) * k;
            this.fov = tw.from.fov + (tw.to.fov - tw.from.fov) * k;
            if (tw.t >= 1) this._tween = null;
        }
        this.apply();
    }

    apply() {
        if (!this.active) return;
        if (Math.abs(this.camera.fov - this.fov) > 1e-3) {
            this.camera.fov = this.fov;
            this.camera.updateProjectionMatrix();
        }
        const horizontal = Math.cos(this.pitch) * this.distance;
        this.camera.position.set(
            this.focus.x + Math.sin(this.yaw) * horizontal,
            this.focus.y + Math.sin(this.pitch) * this.distance,
            this.focus.z + Math.cos(this.yaw) * horizontal
        );
        this.camera.up.set(0, 1, 0);
        this.camera.lookAt(this.focus);
        this.camera.updateMatrixWorld(true);
    }

    end(restore = true) {
        if (!this.active) return;
        this.active = false;
        this._tween = null;
        if (restore && this._saved) {
            const s = this._saved, r = this.renderer;
            if (r.target?.copy) r.target.copy(s.target);
        }
        this._saved = null;
    }
}
