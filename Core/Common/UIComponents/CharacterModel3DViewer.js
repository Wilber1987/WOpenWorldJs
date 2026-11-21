//@ts-check
// @ts-ignore
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { Model3DManager } from "../../OppenWorld/OpenWorld3DModules/Characters/Model3DManager.js";

const ORBIT_CONTROLS_URL = "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/controls/OrbitControls.js";

/**
 * Partes que NO se pueden quitar (regex, sin distinguir mayúsculas).
 * Ajústalas con los nombres reales que imprime getPartNames().
 */
export const DEFAULT_LOCKED_PARTS = [
    "^o_body", "body_cf", "hairfront", "hairback", "eye", "lash", "brow", "neck", "namida"
];

const toRegExp = (/** @type {string|RegExp} */ p) => p instanceof RegExp ? p : new RegExp(p, "i");
const escapeRegExp = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * @param {string} tag
 * @param {string} [className]
 * @param {string} [text]
 */
function el(tag, className = "", text = "") {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

export class CharacterModel3DViewer extends HTMLElement {
    /**
     * @param {{ lockedParts?: (string|RegExp)[], animate?: boolean }} [options]
     */
    constructor(options = {}) {
        super();
        this.lockedParts = (options.lockedParts ?? DEFAULT_LOCKED_PARTS).map(toRegExp);
        this.animate = options.animate !== false;

        /** @type {any} */ this.character = null;
        /** @type {any} */ this.instance = null;
        /** @type {any} */ this.renderer = null;
        /** @type {any} */ this.scene = null;
        /** @type {any} */ this.camera = null;
        /** @type {any} */ this.controls = null;
        /** @type {Promise<void> | null} */ this._rendererPromise = null;
        /** @type {any[]} */ this.meshes = [];
        /** @type {Map<string, any[]>} */ this.groups = new Map();
        /** @type {string | null} */ this.isolated = null;
        /** @type {string | null} */ this._url = null;
        /** @type {RegExp[]} */ this._locked = this.lockedParts;

        this._loadToken = 0;
        this._raf = 0;
        this._clock = new THREE.Clock();
        this.manager = new Model3DManager(null);
        this._ro = new ResizeObserver(() => this._resize());

        const style = document.createElement("style");
        style.textContent = `
        w-character-model-viewer { display:block; position:relative; width:100%; height:100%; min-height:320px; overflow:hidden; }
        w-character-model-viewer .m3d-canvas { position:absolute; inset:0; }
        w-character-model-viewer .m3d-canvas canvas { width:100%; height:100%; display:block; outline:none; }
        w-character-model-viewer .m3d-panel { position:absolute; top:16px; left:16px; width:230px; max-height:calc(100% - 32px);
            overflow:auto; padding:12px; border-radius:14px; background:rgba(20,28,40,.72); backdrop-filter:blur(6px);
            color:#fff; font-size:13px; z-index:2; }
        w-character-model-viewer .m3d-panel[hidden] { display:none; }
        w-character-model-viewer .m3d-panel h4 { margin:0 0 8px; font-size:14px; }
        w-character-model-viewer .m3d-row { display:flex; align-items:center; gap:8px; padding:4px 0; }
        w-character-model-viewer .m3d-row label { flex:1; display:flex; gap:6px; align-items:center; cursor:pointer;
            overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        w-character-model-viewer .m3d-btn { background:rgba(255,255,255,.15); border:1px solid rgba(255,255,255,.25);
            color:#fff; border-radius:8px; padding:2px 8px; cursor:pointer; font-size:12px; }
        w-character-model-viewer .m3d-btn:hover, w-character-model-viewer .m3d-btn.active { background:rgba(74,175,255,.5); }
        w-character-model-viewer .m3d-back { width:100%; margin-bottom:8px; padding:6px; }
        w-character-model-viewer .m3d-status { position:absolute; left:0; right:0; bottom:12px; text-align:center;
            color:#fff; opacity:.85; pointer-events:none; text-shadow:0 1px 4px rgba(0,0,0,.6); }`;

        this.host = el("div", "m3d-canvas");
        this.panel = el("div", "m3d-panel");
        this.panel.hidden = true;
        this.status = el("div", "m3d-status");
        this.append(style, this.host, this.panel, this.status);
    }

    // El manager recrea su contenido a menudo (innerHTML = ''), lo que
    // desconecta y reconecta este elemento. Por eso aquí solo se pausa/reanuda;
    // la liberación real es dispose().
    connectedCallback() {
        this._ro.observe(this);
        this._resize();
        if (this.renderer) this._start();
    }

    disconnectedCallback() {
        this._ro.disconnect();
        this._stop();
    }

    // ───────────── API pública ─────────────

    /**
     * Muestra el modelo 3D del personaje. Si ya es el mismo, solo refresca.
     * @param {any} character
     * @returns {Promise<boolean>}
     */
    async setCharacter(character) {
        const cfg = /** @type {any} */ (character?.getModel3DConfig?.());
        if (!cfg) return false;

        if (this.character === character && this.instance && this._url === cfg.url) {
            this.refresh();
            return true;
        }

        const token = ++this._loadToken;
        this.character = character;
        this._url = cfg.url;
        this._locked = [...this.lockedParts, ...(cfg.lockedParts ?? []).map(toRegExp)];
        this.isolated = null;
        this.status.textContent = "Cargando modelo…";

        try {
            await this._ensureRenderer();

            // Objeto "falso" con solo la config: así create() no llama a
            // character.AttachModel3DInstance y no pisa la instancia del mundo.
            const instance = await this.manager.create({ getModel3DConfig: () => cfg }, { height: 1.8 });

            if (token !== this._loadToken) { instance.dispose(); return false; }

            this._disposeInstance();
            this.instance = instance;
            this.scene.add(instance.root);
            instance.setYaw(this.manager.resolveOriginalYaw(character));
            if (this.animate) instance.setState("idle");

            this._collectParts();
            this.syncVisibility();
            this._renderPanel();
            this.frame();
            this.status.textContent = "";
            if (this.isConnected) this._start();
            return true;
        } catch (error) {
            console.error("CharacterModel3DViewer:", error);
            if (token === this._loadToken) this.status.textContent = "No se pudo cargar el modelo 3D";
            return false;
        }
    }

    /** Reaplica hiddenParts del personaje (llámalo si cambian desde fuera, p. ej. en un diálogo). */
    refresh() {
        if (!this.instance) return;
        if (!this.isolated) this.syncVisibility();
        this._renderPanel();
    }

    syncVisibility() {
        if (!this.character) return;
        for (const mesh of this.meshes) {
            const locked = this._isLocked(mesh.name);
            mesh.visible = locked || !this.character.IsPartHidden(mesh.name);
        }
    }

    /**
     * Muestra SOLO una pieza (aunque esté desequipada) y la encuadra.
     * @param {string} base
     */
    isolate(base) {
        const targets = this.groups.get(base);
        if (!targets || !this.instance) return;

        this.isolated = base;
        // Pose de reposo para ver la pieza limpia
        this.instance.mixer?.stopAllAction();
        this.instance.currentClip = null;
        this.instance.model.traverse((/** @type {any} */ o) => o.isSkinnedMesh && o.skeleton?.pose());

        for (const mesh of this.meshes) mesh.visible = targets.includes(mesh);
        this.frame(targets);
        this._renderPanel();
    }

    clearIsolation() {
        this.isolated = null;
        this.syncVisibility();
        if (this.animate) this.instance?.setState("idle");
        this.frame();
        this._renderPanel();
    }

    /** Encuadra la cámara en el modelo completo o en un grupo de mallas. */
    frame(/** @type {any[] | null} */ targets = null) {
        if (!this.instance || !this.camera) return;

        this.instance.root.updateMatrixWorld(true);
        const box = new THREE.Box3();
        if (targets) targets.forEach(m => box.expandByObject(m));
        else box.setFromObject(this.instance.root);
        if (box.isEmpty()) return;

        const center = box.getCenter(new THREE.Vector3());
        const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.05);
        const fov = THREE.MathUtils.degToRad(this.camera.fov);
        const dist = (radius / Math.sin(fov / 2)) * 1.1;

        this.camera.position.set(center.x, center.y + radius * 0.1, center.z + dist);
        this.camera.near = dist / 100;
        this.camera.far = dist * 20;
        this.camera.updateProjectionMatrix();

        this.controls.target.copy(center);
        this.controls.minDistance = dist * 0.3;
        this.controls.maxDistance = dist * 3;
        this.controls.update();
    }

    /** Libera renderer, controles e instancia. Llamar al cerrar el menú. */
    dispose() {
        this._stop();
        this._loadToken++;
        this._disposeInstance();
        this.controls?.dispose();
        this.renderer?.forceContextLoss?.();
        this.renderer?.dispose();
        this.renderer?.domElement.remove();
        this.renderer = this.scene = this.camera = this.controls = null;
        this._rendererPromise = null;
        this.character = null;
        this._url = null;
        this.isolated = null;
        this.panel.innerHTML = "";
        this.panel.hidden = true;
    }

    // ───────────── Internos ─────────────

    /** @param {string} name */
    _isLocked(name) {
        return this._locked.some(r => r.test(name));
    }

    _disposeInstance() {
        if (!this.instance) return;
        this.instance.dispose(); // no libera geometrías/materiales: son compartidos con la caché
        this.instance = null;
        this.meshes = [];
        this.groups.clear();
    }

    _collectParts() {
        this.meshes = [];
        this.groups.clear();
        this.instance.model.traverse((/** @type {any} */ o) => { if (o.isMesh) this.meshes.push(o); });

        for (const mesh of this.meshes) {
            if (!mesh.name) continue;
            const base = mesh.name.replace(/_\d+$/, ""); // o_shield_1, o_shield_2 → o_shield
            if (this._isLocked(base) || this._isLocked(mesh.name)) continue;
            if (!this.groups.has(base)) this.groups.set(base, []);
            this.groups.get(base)?.push(mesh);
        }
    }

    _renderPanel() {
        this.panel.innerHTML = "";
        this.panel.hidden = this.groups.size === 0;
        if (this.groups.size === 0) return;

        this.panel.append(el("h4", "", "Equipamiento"));

        if (this.isolated) {
            const back = el("button", "m3d-btn m3d-back", "← Ver modelo completo");
            back.onclick = () => this.clearIsolation();
            this.panel.append(back);
        }

        for (const base of this.groups.keys()) {
            const row = el("div", "m3d-row");

            const label = document.createElement("label");
            const check = document.createElement("input");
            check.type = "checkbox";
            check.checked = !this.character.IsPartHidden(base);
            check.onchange = () => {
                this.character.SetPartEquipped(base, check.checked);
                if (!this.isolated) this.syncVisibility();
            };
            label.append(check, base.replace(/^(cf_)?o_/i, "").replace(/_/g, " "));
            label.title = base;

            const view = el("button", "m3d-btn" + (this.isolated === base ? " active" : ""), "👁");
            view.title = "Ver solo esta pieza";
            view.onclick = () => this.isolated === base ? this.clearIsolation() : this.isolate(base);

            row.append(label, view);
            this.panel.append(row);
        }
    }

    _ensureRenderer() {
        if (!this._rendererPromise) this._rendererPromise = this._createRenderer();
        return this._rendererPromise;
    }

    async _createRenderer() {
        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.setClearColor(0x000000, 0);
        this.host.append(renderer.domElement);

        const scene = new THREE.Scene();
        scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.1));
        const key = new THREE.DirectionalLight(0xffffff, 2.2);
        key.position.set(2, 4, 3);
        const rim = new THREE.DirectionalLight(0xaaccff, 1.0);
        rim.position.set(-3, 2, -3);
        scene.add(key, rim);

        const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
        const { OrbitControls } = await import(ORBIT_CONTROLS_URL);
        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.enablePan = false;

        this.renderer = renderer;
        this.scene = scene;
        this.camera = camera;
        this.controls = controls;
        this._resize();
    }

    _resize() {
        if (!this.renderer) return;
        const w = this.clientWidth, h = this.clientHeight;
        if (!w || !h) return;
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
    }

    _start() {
        if (this._raf || !this.renderer) return;
        this._clock.getDelta(); // descarta el tiempo acumulado mientras estuvo pausado
        this._loop();
    }

    _stop() {
        cancelAnimationFrame(this._raf);
        this._raf = 0;
    }

    _loop = () => {
        this._raf = requestAnimationFrame(this._loop);
        const dt = Math.min(this._clock.getDelta(), 0.1);
        if (this.instance && this.animate && !this.isolated) this.instance.update(dt);
        this.controls?.update();
        this.renderer?.render(this.scene, this.camera);
    };
}

customElements.define("w-character-model-viewer", CharacterModel3DViewer);