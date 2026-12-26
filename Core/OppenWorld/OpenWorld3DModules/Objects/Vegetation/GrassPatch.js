import { WorldObject } from "../WorldObjectModels.js";
import {
    seededRng,
    createFoliageMaterial,
    releaseFoliageMaterial,
    noRaycast
} from "./VegetationShared.js";

/**
 * Parche de césped HD: briznas instanciadas con viento por shader.
 * Complementa a Tree y Bush en la biblioteca de vegetación.
 *
 * @typedef {Object} GrassPatchOptions
 * @property {number} [width=4]        - Anchura del parche en tiles.
 * @property {number} [depth=4]        - Profundidad del parche en tiles.
 * @property {number} [density=220]    - Briznas por unidad cuadrada.
 * @property {number} [minHeight=0.18] - Altura mínima de brizna.
 * @property {number} [maxHeight=0.5]  - Altura máxima de brizna.
 * @property {number} [baseColor=0x2d4c1e]  - Color de la base (sombra).
 * @property {number} [tipColor=0x7bae52]   - Color de la punta (sol).
 * @property {number} [windStrength=0.3]    - Amplitud del viento.
 * @property {boolean} [ground=true]        - Suelo de tierra bajo el césped.
 * @property {boolean} [blocks=false]       - El césped no bloquea movimiento.
 */

export class GrassPatch extends WorldObject {
    constructor(x, y, options = {}) {
        super(x, y, options.width ?? 4, options.depth ?? 4, { blocks: false, ...options });

        this.name = options.name ?? "GrassPatch";
        this.width = options.width ?? 4;
        this.depth = options.depth ?? 4;

        this.density = options.density ?? 220;
        this.minHeight = options.minHeight ?? 0.18;
        this.maxHeight = options.maxHeight ?? 0.5;

        this.baseColorHex = options.baseColor ?? 0x2d4c1e;
        this.tipColorHex = options.tipColor ?? 0x7bae52;

        this.windStrength = options.windStrength ?? 0.3;
        this.ground = options.ground ?? true;

        this.seed = options.seed ?? Math.floor(Math.random() * 1e9);

        this._foliageMat = null;
        this._groundMat = null;
    }

    // El césped no ocupa tiles (decorativo)
    occupies() { return false; }

    _rng() {
        return seededRng(this.seed);
    }

    /**
     * Geometría de brizna: plano segmentado, estrechado hacia la punta
     * y curvado. Con vertex colors (base oscura → punta clara).
     */
    _createBladeGeometry(THREE) {
        const geo = new THREE.PlaneGeometry(0.09, 1.0, 1, 4);
        const pos = geo.attributes.position;
        const colors = [];

        const baseColor = new THREE.Color(this.baseColorHex);
        const tipColor = new THREE.Color(this.tipColorHex);
        const tmp = new THREE.Color();

        for (let i = 0; i < pos.count; i++) {
            const y = pos.getY(i);
            const t = y + 0.5; // 0 base → 1 punta

            // Estrechado hacia la punta
            const taper = Math.pow(1 - t, 1.4);
            pos.setX(i, pos.getX(i) * Math.max(taper, 0.08));

            // Curvatura de la brizna
            pos.setZ(i, t * t * 0.25 + Math.sin(t * Math.PI) * 0.04);

            // Degradado de color base→punta
            tmp.copy(baseColor).lerp(tipColor, t * t);
            colors.push(tmp.r, tmp.g, tmp.b);
        }

        geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
        pos.needsUpdate = true;
        geo.computeVertexNormals();

        // Origen en la base
        geo.translate(0, 0.5, 0);
        return geo;
    }

    /** Suelo de tierra procedural bajo el césped. */
    _createGroundTexture(THREE) {
        const size = 256;
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext("2d");

        ctx.fillStyle = "#3a4a25";
        ctx.fillRect(0, 0, size, size);

        // Ruido de tierra
        for (let i = 0; i < 4000; i++) {
            const x = Math.random() * size;
            const y = Math.random() * size;
            const g = 30 + Math.floor(Math.random() * 40);
            ctx.fillStyle = `rgba(${g + 20},${g + 40},${g},${Math.random() * 0.5})`;
            ctx.beginPath();
            ctx.arc(x, y, Math.random() * 1.5, 0, Math.PI * 2);
            ctx.fill();
        }

        // Parches de hierba más clara
        for (let i = 0; i < 20; i++) {
            const x = Math.random() * size, y = Math.random() * size;
            const r = 15 + Math.random() * 45;
            const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
            grad.addColorStop(0, "rgba(90,130,50,0.35)");
            grad.addColorStop(1, "rgba(50,80,30,0)");
            ctx.fillStyle = grad;
            ctx.fillRect(x - r, y - r, r * 2, r * 2);
        }

        const tex = new THREE.CanvasTexture(canvas);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(this.width / 4, this.depth / 4);
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    render(engine) {
        if (this.rendered) return;

        const THREE = engine.THREE;
        const rnd = this._rng();
        const group = new THREE.Group();
        group.name = `GrassPatch_${this.x}_${this.y}`;
        group.userData.worldObject = this;

        // ---- Suelo base ----
        if (this.ground) {
            this._groundMat = new THREE.MeshStandardMaterial({
                map: this._createGroundTexture(THREE),
                roughness: 1.0,
                metalness: 0.0
            });
            const groundMesh = new THREE.Mesh(
                new THREE.PlaneGeometry(this.width, this.depth),
                this._groundMat
            );
            groundMesh.rotation.x = -Math.PI / 2;
            groundMesh.position.y = 0.01;
            groundMesh.receiveShadow = true;
            WorldObject.markWalkable(groundMesh, true);
            group.add(groundMesh);
        }

        // ---- Briznas instanciadas ----
        const bladeGeo = this._createBladeGeometry(THREE);

        // Material con vertex colors + viento por shader
        this._foliageMat = createFoliageMaterial(THREE, {
            windStrength: this.windStrength,
            swaySpeed: 1.8,
            gustScale: 0.45,
            flexHeight: this.maxHeight
        });
        this._foliageMat.vertexColors = true;

        const totalBlades = Math.floor(this.width * this.depth * this.density);
        const blades = new THREE.InstancedMesh(bladeGeo, this._foliageMat, totalBlades);
        blades.castShadow = false;   // el césped no proyecta sombra (rendimiento)
        blades.receiveShadow = true;
        noRaycast(blades);

        const dummy = new THREE.Object3D();
        const tmpColor = new THREE.Color();
        const baseColor = new THREE.Color(this.baseColorHex);

        for (let i = 0; i < totalBlades; i++) {
            dummy.position.set(
                (rnd() - 0.5) * this.width,
                0,
                (rnd() - 0.5) * this.depth
            );
            dummy.rotation.y = rnd() * Math.PI * 2;
            dummy.rotation.x = (rnd() - 0.5) * 0.25;

            const h = this.minHeight + rnd() * (this.maxHeight - this.minHeight);
            const w = 0.7 + rnd() * 0.6;
            dummy.scale.set(w, h, w);
            dummy.updateMatrix();
            blades.setMatrixAt(i, dummy.matrix);

            // Variación sutil por brizna
            tmpColor.copy(baseColor).offsetHSL(
                (rnd() - 0.5) * 0.04,
                (rnd() - 0.5) * 0.12,
                (rnd() - 0.5) * 0.1
            );
            blades.setColorAt(i, tmpColor);
        }

        blades.instanceMatrix.needsUpdate = true;
        if (blades.instanceColor) blades.instanceColor.needsUpdate = true;
        group.add(blades);

        // ---- POSICIÓN FINAL ----
        group.position.set(this.x + this.width / 2, 0, this.y + this.depth / 2);
        group.rotation.y = this.rotation ?? 0;

        engine.renderer.scene.add(group);
        engine.renderer.registerWalkable?.(group);

        this.AsingProps(group, engine, true);
    }

    update(engine, delta = 0.016) {
        super.update(engine, delta);
        // El viento lo gestiona el shader; no hay balanceo extra aquí.
    }

    destroy() {
        if (this.visual) {
            this.visual.removeFromParent();
            this.visual.traverse(child => {
                if (child.isMesh) {
                    child.geometry.dispose();
                    const mats = Array.isArray(child.material)
                        ? child.material : [child.material];
                    mats.forEach(m => {
                        if (m !== this._foliageMat && m !== this._groundMat) m.dispose?.();
                    });
                }
            });
            this.visual = null;
        }
        if (this._foliageMat) {
            releaseFoliageMaterial(this._foliageMat);
            this._foliageMat.dispose();
            this._foliageMat = null;
        }
        if (this._groundMat) {
            this._groundMat.map?.dispose();
            this._groundMat.dispose();
            this._groundMat = null;
        }
        this.rendered = false;
        this.engine = null;
        super.destroy();
    }
}