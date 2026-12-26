import { WorldObject } from "../WorldObjectModels.js";
import {
    seededRng,
    createLeafGeometry,
    createFoliageMaterial,
    releaseFoliageMaterial,
    noRaycast
} from "./VegetationShared.js";

/**
 * Opciones de configuración para Bush.
 *
 * @typedef {Object} BushOptions
 * @property {number}  [height=1.1]                 - Altura del arbusto.
 * @property {number}  [radius=0]                   - Radio de la copa (0 = automático: height * 0.65).
 * @property {"round"|"cone"|"box"} [shape="round"] - Forma del arbusto (topiario).
 * @property {number}  [leafCount=0]                - Nº de hojas (0 = según quality).
 * @property {number}  [leafSize=0.14]              - Tamaño de cada hoja.
 * @property {"low"|"medium"|"high"} [quality="high"] - Preset de resolución.
 * @property {number}  [leafColor=0x3f7a33]         - Color base del follaje.
 * @property {number}  [colorVariation=0.18]        - Variación de tono entre hojas.
 * @property {number}  [flowerColor=null]           - Color de flores (null = sin flores).
 * @property {number}  [flowerCount=40]             - Nº de flores si flowerColor está definido.
 * @property {number}  [collisionRadius=0.3]        - Radio de colisión de la base.
 * @property {boolean} [blocks=true]                - Si bloquea movimiento (false = decorativo).
 * @property {boolean} [sway=true]                  - Balanceo suave con el viento.
 * @property {number}  [swayIntensity=1]            - Multiplicador del balanceo.
 * @property {number}  [seed]                       - Semilla fija para arbustos reproducibles.
 * @property {string}  [name="Bush"]
 */

const BUSH_QUALITY = {
    low:    { leaves: 420,  layers: 2 },
    medium: { leaves: 950,  layers: 3 },
    high:   { leaves: 1800, layers: 4 }
};

export class Bush extends WorldObject {
    constructor(x, y, options = {}) {
        // _bbox mínima: la colisión real la calcula occupies() de forma circular
        super(x, y, 1, 1, options);

        this.name = options.name ?? "Bush";

        this.height = options.height ?? 1.1;
        this.radius = options.radius || this.height * 0.65;
        this.shape = options.shape ?? "round";

        this.quality = options.quality ?? "high";
        const preset = BUSH_QUALITY[this.quality];
        this.leafCount = options.leafCount || preset.leaves;
        this.layers = preset.layers;
        this.leafSize = options.leafSize ?? 0.14;

        this.colors = {
            leaf: options.leafColor ?? 0x3f7a33,
            flower: options.flowerColor ?? null,
            stem: options.stemColor ?? 0x5d4028
        };
        this.colorVariation = options.colorVariation ?? 0.18;
        this.flowerCount = options.flowerCount ?? 40;

        // Colisión: solo la base del arbusto (misma lógica que Tree)
        this.collisionRadius = options.collisionRadius ?? 0.3;
        this._centerX = this.x + 0.5;
        this._centerY = this.y + 0.5;

        this.sway = options.sway ?? true;
        this.swayIntensity = options.swayIntensity ?? 1;

        this.seed = options.seed ?? Math.floor(Math.random() * 1e9);
        this._phase = (this.seed % 1000) / 1000 * Math.PI * 2;

        this._canopy = null;
        this._foliageMat = null;
    }

    // --------------------------------------------------
    // COLISIÓN CIRCULAR (solo la base, igual que Tree)
    // --------------------------------------------------
    occupies(tx, ty) {
        if (!this.blocksMovement) return false;

        const tileMinX = tx, tileMaxX = tx + 1;
        const tileMinY = ty, tileMaxY = ty + 1;

        const closestX = Math.max(tileMinX, Math.min(this._centerX, tileMaxX));
        const closestY = Math.max(tileMinY, Math.min(this._centerY, tileMaxY));

        const dx = closestX - this._centerX;
        const dy = closestY - this._centerY;

        return dx * dx + dy * dy <= this.collisionRadius * this.collisionRadius;
    }

    _rng() {
        return seededRng(this.seed);
    }

    // --------------------------------------------------
    // Muestreo de puntos según la forma del arbusto
    // --------------------------------------------------
    /**
     * Devuelve un punto sobre la superficie del arbusto.
     * @param {Function} rnd
     * @param {number} R - Radio.
     * @param {number} H - Altura.
     * @param {number} [shell=0] - 0 = superficie, >0 = hacia el interior (relleno).
     */
    _samplePoint(rnd, R, H, shell = 0) {
        if (this.shape === "cone") {
            const t = Math.pow(rnd(), 0.65);              // más denso en la base
            const y = 0.08 + t * (H - 0.08);
            const ringR = R * (1 - t * 0.88) * (0.85 + rnd() * 0.3) * (1 - shell * 0.5);
            const a = rnd() * Math.PI * 2;
            return [Math.cos(a) * ringR, y, Math.sin(a) * ringR];
        }

        if (this.shape === "box") {
            const hw = R * 0.85 * (1 - shell * 0.4);
            const y0 = 0.10, y1 = H;
            const face = Math.floor(rnd() * 5);          // 4 laterales + topo
            if (face === 4) {
                return [(rnd() * 2 - 1) * hw, y1 - rnd() * 0.08, (rnd() * 2 - 1) * hw];
            }
            const u = (rnd() * 2 - 1) * hw;
            const y = y0 + rnd() * (y1 - y0) * 0.96;
            if (face === 0) return [hw, y, u];
            if (face === 1) return [-hw, y, u];
            if (face === 2) return [u, y, hw];
            return [u, y, -hw];
        }

        // "round": cascarón elipsoidal (con opción de relleno interior)
        const theta = rnd() * Math.PI * 2;
        const phi = Math.acos(2 * rnd() - 1);
        const r = R * (0.72 + rnd() * 0.33) * (1 - shell * 0.45);
        const y = Math.max(H * 0.52 + r * Math.cos(phi) * 0.88, 0.08);
        return [
            r * Math.sin(phi) * Math.cos(theta),
            y,
            r * Math.sin(phi) * Math.sin(theta)
        ];
    }

    // --------------------------------------------------
    // TALLOS (forma redonda: varios tallos leñosos)
    // --------------------------------------------------
    _buildStems(THREE, rnd, stemMat) {
        const group = new THREE.Group();
        const H = this.height;

        if (this.shape === "round") {
            const stemCount = 4 + Math.floor(rnd() * 4);
            const up = new THREE.Vector3(0, 1, 0);

            for (let i = 0; i < stemCount; i++) {
                const a = (i / stemCount) * Math.PI * 2 + rnd() * 0.8;
                const len = H * (0.4 + rnd() * 0.3);
                const tilt = 0.22 + rnd() * 0.35;

                const dir = new THREE.Vector3(
                    Math.cos(a) * tilt, 1, Math.sin(a) * tilt
                ).normalize();

                // Tallo curvado con CatmullRom para aspecto orgánico
                const curve = new THREE.CatmullRomCurve3([
                    new THREE.Vector3(Math.cos(a) * 0.04, 0, Math.sin(a) * 0.04),
                    new THREE.Vector3(
                        Math.cos(a) * len * 0.25, len * 0.5, Math.sin(a) * len * 0.25
                    ),
                    new THREE.Vector3(
                        dir.x * len, dir.y * len, dir.z * len
                    )
                ]);

                const geo = new THREE.TubeGeometry(curve, 6, 0.028, 5, false);
                const stem = new THREE.Mesh(geo, stemMat);
                stem.castShadow = true;
                group.add(stem);
            }
        } else {
            // Base leñosa discreta para topiarios
            const base = new THREE.Mesh(
                new THREE.CylinderGeometry(this.radius * 0.16, this.radius * 0.26, 0.14, 8),
                stemMat
            );
            base.position.y = 0.07;
            base.castShadow = true;
            group.add(base);
        }

        return group;
    }

    // --------------------------------------------------
    // RENDER
    // --------------------------------------------------
    render(engine) {
        if (this.rendered) return;

        const THREE = engine.THREE;
        const rnd = this._rng();
        const group = new THREE.Group();

        const H = this.height;
        const R = this.radius;

        // ---- Materiales ----
        const stemMat = new THREE.MeshStandardMaterial({
            color: this.colors.stem,
            roughness: 0.95,
            metalness: 0.0
        });

        this._foliageMat = createFoliageMaterial(THREE, {
            windStrength: 0.22 * this.swayIntensity,
            swaySpeed: 1.6,
            gustScale: 0.5,
            flexHeight: Math.max(H, 0.3),
            leafLength: this.leafSize
        });

        // ---- Tallos ----
        group.add(this._buildStems(THREE, rnd, stemMat));

        // ---- Follaje por capas ----
        // Pivote de balanceo en la base (un arbusto se mece desde el suelo)
        const canopy = new THREE.Group();
        canopy.position.set(0, 0.05, 0);
        group.add(canopy);
        this._canopy = canopy;

        const leafGeo = createLeafGeometry(THREE, this.leafSize, 0.66, this.quality);
        const dummy = new THREE.Object3D();
        const baseColor = new THREE.Color(this.colors.leaf);
        const tmpColor = new THREE.Color();
        const leafUp = new THREE.Vector3(0, 1, 0);
        const outDir = new THREE.Vector3();
        const center = new THREE.Vector3(0, H * 0.5, 0);

        // Repartimos las hojas entre capas: superficie densa + relleno interior
        const surfaceCount = Math.floor(this.leafCount * 0.72);
        const fillCount = this.leafCount - surfaceCount;

        const leaves = new THREE.InstancedMesh(leafGeo, this._foliageMat, this.leafCount);
        leaves.castShadow = true;
        leaves.receiveShadow = true;
        noRaycast(leaves);

        let idx = 0;

        // Capa superficial (72% de las hojas)
        for (let i = 0; i < surfaceCount; i++) {
            const [px, py, pz] = this._samplePoint(rnd, R, H, 0);

            dummy.position.set(px, py - 0.05, pz);

            // La hoja sale hacia fuera pero su punta cae por gravedad.
            outDir.set(px, py, pz).sub(center);
            if (outDir.lengthSq() < 1e-6) outDir.set(0, 1, 0);
            else outDir.normalize();
            const droop = 0.35 + rnd() * 0.6;
            outDir.y -= droop;
            outDir.normalize();
            dummy.quaternion.setFromUnitVectors(leafUp, outDir);
            dummy.rotateX((rnd() - 0.5) * 0.35);
            dummy.rotateY((rnd() - 0.5) * Math.PI * 2);
            const leafScale = 0.8 + rnd() * 0.6;
            dummy.scale.set(leafScale * (0.9 + rnd() * 0.2), leafScale, leafScale);
            dummy.updateMatrix();
            leaves.setMatrixAt(idx, dummy.matrix);

            // AO sutil: las hojas más externas son más claras
            const dist = Math.sqrt(px * px + (py - H * 0.5) ** 2 + pz * pz) / R;
            tmpColor.copy(baseColor).offsetHSL(
                (rnd() - 0.5) * 0.05,
                (rnd() - 0.5) * this.colorVariation,
                (rnd() - 0.5) * this.colorVariation * 1.4 + (dist - 0.8) * 0.08
            );
            leaves.setColorAt(idx, tmpColor);
            idx++;
        }

        // Relleno interior (28%): hojas más oscuras que asoman entre la superficie
        for (let i = 0; i < fillCount; i++) {
            const [px, py, pz] = this._samplePoint(rnd, R, H, 0.5 + rnd() * 0.5);

            dummy.position.set(px, py - 0.05, pz);
            outDir.set(px, py - H * 0.5, pz);
            if (outDir.lengthSq() < 1e-6) outDir.set(0, 1, 0);
            else outDir.normalize();
            outDir.y -= 0.25 + rnd() * 0.45;
            outDir.normalize();
            dummy.quaternion.setFromUnitVectors(leafUp, outDir);
            dummy.rotateX((rnd() - 0.5) * 0.35);
            dummy.rotateY((rnd() - 0.5) * Math.PI * 2);
            const leafScale = 0.6 + rnd() * 0.5;
            dummy.scale.set(leafScale * (0.9 + rnd() * 0.2), leafScale, leafScale);
            dummy.updateMatrix();
            leaves.setMatrixAt(idx, dummy.matrix);

            tmpColor.copy(baseColor).offsetHSL(
                (rnd() - 0.5) * 0.04,
                -0.05,
                -0.12 - rnd() * 0.1          // interior más oscuro (sombra)
            );
            leaves.setColorAt(idx, tmpColor);
            idx++;
        }

        leaves.instanceMatrix.needsUpdate = true;
        if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
        canopy.add(leaves);

        // ---- FLORES OPCIONALES ----
        if (this.colors.flower) {
            // Flor compuesta: centro + pétalos instanciados (mejor que icosaedros)
            const petalGeo = new THREE.SphereGeometry(this.leafSize * 0.28, 6, 4);
            petalGeo.scale(1, 0.35, 1.6);   // pétalo alargado

            const flowerMat = new THREE.MeshStandardMaterial({
                color: 0xffffff,
                roughness: 0.55,
                metalness: 0.0,
                emissive: this.colors.flower,
                emissiveIntensity: 0.08
            });

            const petalsPerFlower = 5;
            const totalPetals = this.flowerCount * petalsPerFlower;
            const petals = new THREE.InstancedMesh(petalGeo, flowerMat, totalPetals);
            petals.castShadow = true;
            noRaycast(petals);

            const centerGeo = new THREE.SphereGeometry(this.leafSize * 0.16, 6, 4);
            const centerMat = new THREE.MeshStandardMaterial({
                color: 0xf5d76e,
                roughness: 0.6,
                emissive: 0x604010,
                emissiveIntensity: 0.15
            });
            const centers = new THREE.InstancedMesh(centerGeo, centerMat, this.flowerCount);
            noRaycast(centers);

            const flowerBase = new THREE.Color(this.colors.flower);
            let pIdx = 0;

            for (let f = 0; f < this.flowerCount; f++) {
                // Ligeramente por fuera del follaje para que sean visibles
                const [px, py, pz] = this._samplePoint(rnd, R, H, 0);
                const push = 1.08;
                const fx = px * push, fy = py - 0.03, fz = pz * push;

                // Centro de la flor
                dummy.position.set(fx, fy, fz);
                dummy.rotation.set(rnd() * Math.PI, rnd() * Math.PI, 0);
                dummy.scale.setScalar(0.8 + rnd() * 0.5);
                dummy.updateMatrix();
                centers.setMatrixAt(f, dummy.matrix);

                // Pétalos alrededor del centro
                const flowerScale = 0.8 + rnd() * 0.5;
                const tilt = rnd() * Math.PI;
                for (let p = 0; p < petalsPerFlower; p++) {
                    const a = (p / petalsPerFlower) * Math.PI * 2 + tilt;
                    const pr = this.leafSize * 0.3 * flowerScale;

                    dummy.position.set(
                        fx + Math.cos(a) * pr,
                        fy + 0.01,
                        fz + Math.sin(a) * pr
                    );
                    dummy.rotation.set(0, -a, 0.25);   // pétalo inclinado hacia fuera
                    dummy.scale.setScalar(flowerScale);
                    dummy.updateMatrix();
                    petals.setMatrixAt(pIdx, dummy.matrix);

                    tmpColor.copy(flowerBase).offsetHSL(
                        (rnd() - 0.5) * 0.04,
                        (rnd() - 0.5) * 0.12,
                        (rnd() - 0.5) * 0.16
                    );
                    petals.setColorAt(pIdx, tmpColor);
                    pIdx++;
                }
            }

            petals.instanceMatrix.needsUpdate = true;
            if (petals.instanceColor) petals.instanceColor.needsUpdate = true;
            centers.instanceMatrix.needsUpdate = true;
            canopy.add(petals, centers);
        }

        // ---- POSICIÓN FINAL ----
        // Centrado en su tile, coherente con occupies()
        group.position.set(this.x + 0.5, 0, this.y + 0.5);
        group.rotation.y = this.rotation ?? rnd() * Math.PI * 2;
        group.name = `Bush_${this.x}_${this.y}`;
        group.userData.worldObject = this;

        engine.renderer.scene.add(group);

        this.AsingProps(group, engine, true);
    }

    // --------------------------------------------------
    // UPDATE: proximidad/interacción + balanceo de respaldo
    // --------------------------------------------------
    update(engine, delta = 0.016) {
        super.update(engine, delta);

        if (!this.visual || !this.sway || !this._canopy) return;
        const t = performance.now() / 1000 + this._phase;
        const k = this.swayIntensity;
        this._canopy.rotation.z = Math.sin(t * 1.3) * 0.012 * k;
        this._canopy.rotation.x = Math.cos(t * 1.1) * 0.009 * k;
    }

    // --------------------------------------------------
    // DESTROY
    // --------------------------------------------------
    destroy() {
        if (this.visual) {
            this.visual.removeFromParent();
            this.visual.traverse(child => {
                if (child.isMesh) {
                    child.geometry.dispose();
                    const mats = Array.isArray(child.material)
                        ? child.material : [child.material];
                    mats.forEach(m => {
                        // Las texturas compartidas NO se descartan aquí
                        if (m !== this._foliageMat) m.dispose?.();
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
        this._canopy = null;
        this.rendered = false;
        this.engine = null;
        super.destroy();
    }
}