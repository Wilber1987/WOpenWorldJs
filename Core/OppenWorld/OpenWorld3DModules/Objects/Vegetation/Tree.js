import { WorldObject } from "../WorldObjectModels.js";
import {
    seededRng,
    getBarkTextures,
    createLeafGeometry,
    createFoliageMaterial,
    releaseFoliageMaterial,
    noRaycast
} from "./VegetationShared.js";

/**
 * Opciones de configuración para Tree.
 *
 * @typedef {Object} TreeOptions
 * @property {number}  [height=6]                  - Altura total del árbol.
 * @property {number}  [trunkRadius=0.26]          - Radio del tronco en la base.
 * @property {number}  [trunkCollisionRadius=0.35] - Radio efectivo de colisión del tronco.
 * @property {number}  [canopyRadius=0]            - Radio de la copa (0 = height * 0.4).
 * @property {number}  [branchCount=6]             - Ramas principales del tronco.
 * @property {number}  [depth=4]                   - Niveles de ramificación recursiva.
 * @property {number}  [leafCount=0]               - Nº de hojas (0 = según quality).
 * @property {number}  [leafSize=0.16]             - Tamaño base de cada hoja.
 * @property {"low"|"medium"|"high"} [quality="high"] - Preset de resolución.
 * @property {number}  [leafColor=0x356b35]        - Color base del follaje.
 * @property {number}  [colorVariation=0.16]       - Variación de tono entre hojas (0-1).
 * @property {number}  [autumnTint=0]              - Tinte otoñal (0 = verano, 1 = pleno otoño).
 * @property {number}  [barkColor=0x6b4a2f]        - Color de la corteza.
 * @property {number}  [groundLeafCount=70]        - Hojas caídas alrededor de la base.
 * @property {boolean} [roots=true]                - Raíces a flor de tierra en la base.
 * @property {boolean} [fallenLeaves=true]         - Hojas caídas (alias de groundLeafCount > 0).
 * @property {boolean} [sway=true]                 - Balanceo suave con el viento.
 * @property {number}  [swayIntensity=1]           - Multiplicador del balanceo.
 * @property {number}  [seed]                      - Semilla fija para árboles reproducibles.
 * @property {string}  [name="Tree"]
 */

const QUALITY_PRESETS = {
    low:    { leaves: 1500, depth: 3, radial: 7,  leafSegs: 2 },
    medium: { leaves: 4500, depth: 4, radial: 10, leafSegs: 3 },
    high:   { leaves: 9000, depth: 4, radial: 12, leafSegs: 4 }
};

export class Tree extends WorldObject {
    constructor(x, y, options = {}) {
        // Pasamos w=1, h=1 al super. La colisión real se calcula en occupies()
        // verificando si el círculo del tronco intersecta con el tile.
        super(x, y, 1, 1, options);

        this.name = options.name ?? "Tree";

        this.height = options.height ?? 6;
        this.trunkRadius = options.trunkRadius ?? 0.26;
        this.canopyRadius = options.canopyRadius || this.height * 0.4;
        this.branchCount = options.branchCount ?? 6;
        this.depth = options.depth ?? QUALITY_PRESETS[options.quality ?? "high"].depth;

        // Radio de colisión del tronco en unidades de mundo.
        this.trunkCollisionRadius = options.trunkCollisionRadius ?? 0.35;

        this.quality = options.quality ?? "high";
        this.leafCount = options.leafCount || QUALITY_PRESETS[this.quality].leaves;
        this.leafSize = options.leafSize ?? 0.16;

        this.colors = {
            leaf: options.leafColor ?? 0x356b35,
            bark: options.barkColor ?? 0x6b4a2f
        };
        // `leafVariation` es el nombre histórico usado en los mapas de ejemplo;
        // se acepta como alias de colorVariation.
        this.colorVariation = options.colorVariation ?? options.leafVariation ?? 0.16;
        this.autumnTint = options.autumnTint ?? 0;

        const groundLeafCount = options.groundLeafCount ?? (options.fallenLeaves === false ? 0 : 70);
        this.groundLeafCount = groundLeafCount;

        this.roots = options.roots ?? true;
        this.sway = options.sway ?? true;
        this.swayIntensity = options.swayIntensity ?? 1;

        this.seed = options.seed ?? Math.floor(Math.random() * 1e9);
        this._phase = (this.seed % 1000) / 1000 * Math.PI * 2;

        // Centro del tronco en coordenadas de mundo.
        this._trunkCenterX = this.x + 0.5;
        this._trunkCenterY = this.y + 0.5;

        this._canopy = null;
        this._foliageMat = null;
    }

    // --------------------------------------------------
    // OVERRIDE DE COLISIÓN: detección circular del tronco
    // --------------------------------------------------
    occupies(tx, ty) {
        if (!this.blocksMovement) return false;

        const tileMinX = tx, tileMaxX = tx + 1;
        const tileMinY = ty, tileMaxY = ty + 1;

        const closestX = Math.max(tileMinX, Math.min(this._trunkCenterX, tileMaxX));
        const closestY = Math.max(tileMinY, Math.min(this._trunkCenterY, tileMaxY));

        const dx = closestX - this._trunkCenterX;
        const dy = closestY - this._trunkCenterY;
        const distSq = dx * dx + dy * dy;

        return distSq <= this.trunkCollisionRadius * this.trunkCollisionRadius;
    }

    _rng() {
        return seededRng(this.seed);
    }

    // --------------------------------------------------
    // ESQUELETO: generación recursiva de ramas
    // --------------------------------------------------
    /**
     * Construye la estructura del árbol como una lista de segmentos
     * (tubos cónicos) y puntas donde colgarán las hojas.
     *
     * @returns {{ segments: Array, tips: Array<{pos, radius}> }}
     */
    _buildSkeleton(THREE, rnd) {
        const H = this.height;
        const CR = this.canopyRadius;
        const preset = QUALITY_PRESETS[this.quality];

        const segments = [];   // { from, to, r0, r1, level? }
        const tips = [];       // { pos: Vector3, leafWeight }

        const up = new THREE.Vector3(0, 1, 0);

        // Sesgo de fototropismo: las ramas finas tienden a buscar la luz (arriba)
        const lightDir = new THREE.Vector3(0.25, 1, 0.15).normalize();

        /**
         * Ramifica recursivamente desde `from` en dirección `dir`.
         */
        const growBranch = (from, dir, length, radius, level) => {
            // La rama se curva: interpolamos entre la dirección inicial
            // y una dirección ligeramente rotada/gravedad a lo largo de la rama.
            const segCount = Math.max(2, 4 - level);
            let pos = from.clone();
            let curDir = dir.clone().normalize();
            let r0 = radius;

            for (let s = 0; s < segCount; s++) {
                const t = s / segCount;
                const segLen = length / segCount;

                // Curvatura: las ramas gruesas se enderezan hacia arriba,
                // las finas caen por gravedad y buscan luz.
                const gravity = level >= 2 ? 0.18 * (1 - t) : 0.05;
                curDir.y -= gravity * segLen;
                if (level >= 2) {
                    curDir.lerp(lightDir, 0.06).normalize();
                }

                const to = pos.clone().addScaledVector(curDir, segLen);
                const r1 = Math.max(r0 * (1 - (s + 1) / segCount) ** 0.85, radius * 0.25);

                segments.push({ from: pos.clone(), to: to.clone(), r0, r1, level });
                pos = to;
                r0 = r1;
            }

            // ¿Punta foliar o seguir ramificando?
            if (level >= this.depth || radius < 0.02) {
                tips.push({ pos: pos.clone(), leafWeight: 1 });
                return;
            }

            const childCount = level === 0 ? this.branchCount : (rnd() > 0.35 ? 2 : 3);
            for (let i = 0; i < childCount; i++) {
                // Distribución angular: espiral + jitter para evitar patrones
                const angle = (i / childCount) * Math.PI * 2
                    + level * 1.9                      // desfase por nivel (espiral áurea aprox.)
                    + (rnd() - 0.5) * 0.9;

                // Apertura: las ramas se abren respecto a la dirección padre
                const spread = 0.55 + rnd() * 0.5 + level * 0.12;

                const childDir = curDir.clone();
                // Vector perpendicular arbitrario
                const perp = new THREE.Vector3(
                    Math.cos(angle), 0, Math.sin(angle)
                );
                childDir.addScaledVector(perp, spread).normalize();
                // Mantener una componente ascendente mínima
                childDir.y = Math.max(childDir.y, 0.25);
                childDir.normalize();

                const childLen = length * (0.62 + rnd() * 0.22);
                const childRadius = radius * (0.55 + rnd() * 0.15);

                // Pequeño offset para que nazcan dentro de la madre
                const start = pos.clone().addScaledVector(curDir, -length * 0.08);
                growBranch(start, childDir, childLen, childRadius, level + 1);
            }
        };

        // ---- Tronco ----
        const trunkH = H * 0.52;
        const bendX = (rnd() - 0.5) * 0.5;
        const bendZ = (rnd() - 0.5) * 0.5;

        let trunkPos = new THREE.Vector3(0, 0, 0);
        let trunkDir = new THREE.Vector3(bendX * 0.4, 1, bendZ * 0.4).normalize();
        const trunkSegs = 5;

        for (let s = 0; s < trunkSegs; s++) {
            const t = s / trunkSegs;
            const segLen = trunkH / trunkSegs;

            // El tronco se endereza hacia arriba con la altura
            trunkDir.lerp(new THREE.Vector3(0, 1, 0), 0.25).normalize();
            trunkDir.x += bendX * 0.06;
            trunkDir.z += bendZ * 0.06;
            trunkDir.normalize();

            const to = trunkPos.clone().addScaledVector(trunkDir, segLen);
            const r0 = this.trunkRadius * (1 - t * 0.55) * (1 + 0.35 * Math.exp(-t * 6));
            const r1 = this.trunkRadius * (1 - (t + 1 / trunkSegs) * 0.55);

            segments.push({ from: trunkPos.clone(), to: to.clone(), r0, r1 });
            trunkPos = to;
        }

        // ---- Ramas principales desde la corona del tronco ----
        const crownStart = trunkH * 0.62;
        for (let i = 0; i < this.branchCount; i++) {
            const angle = (i / this.branchCount) * Math.PI * 2 + rnd() * 0.8;
            const startY = crownStart + rnd() * (trunkH - crownStart) * 0.9;

            // Punto de nacimiento sobre el tronco (aproximado en eje)
            const from = new THREE.Vector3(
                Math.cos(angle) * this.trunkRadius * 0.4,
                startY,
                Math.sin(angle) * this.trunkRadius * 0.4
            );

            // Dirección: hacia fuera y arriba, con apertura variable
            const spread = 0.7 + rnd() * 0.5;
            const dir = new THREE.Vector3(
                Math.cos(angle) * spread,
                0.75 + rnd() * 0.45,
                Math.sin(angle) * spread
            ).normalize();

            const len = CR * (0.5 + rnd() * 0.4);
            growBranch(from, dir, len, this.trunkRadius * 0.42, 1);
        }

        return { segments, tips };
    }

    // --------------------------------------------------
    // MALLA DEL ESQUELETO (unifica tubos en pocas draw calls)
    // --------------------------------------------------
    _buildSkeletonMesh(THREE, segments, barkMat) {
        // Agrupamos los tubos por radio aproximado para reutilizar geometrías
        // y usamos una sola malla fusionada construida manualmente.
        const positions = [];
        const normals = [];
        const uvs = [];

        const radialSegs = QUALITY_PRESETS[this.quality].radial;

        for (const { from, to, r0, r1 } of segments) {
            const dir = to.clone().sub(from);
            const len = dir.length();
            if (len < 1e-5) continue;
            dir.normalize();

            // Base ortogonal a la dirección
            const up = Math.abs(dir.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
            const side = new THREE.Vector3().crossVectors(dir, up).normalize();
            const up2 = new THREE.Vector3().crossVectors(side, dir).normalize();

            const ringA = [], ringB = [];
            for (let i = 0; i <= radialSegs; i++) {
                const a = (i / radialSegs) * Math.PI * 2;
                const cos = Math.cos(a), sin = Math.sin(a);
                const offsetA = side.clone().multiplyScalar(cos * r0).addScaledVector(up2, sin * r0);
                const offsetB = side.clone().multiplyScalar(cos * r1).addScaledVector(up2, sin * r1);
                ringA.push(from.clone().add(offsetA));
                ringB.push(from.clone().addScaledVector(dir, len).add(offsetB));
            }

            for (let i = 0; i < radialSegs; i++) {
                const a0 = ringA[i], a1 = ringA[i + 1];
                const b0 = ringB[i], b1 = ringB[i + 1];

                // Dos triángulos por segmento del tubo
                positions.push(a0.x, a0.y, a0.z, b0.x, b0.y, b0.z, a1.x, a1.y, a1.z);
                positions.push(a1.x, a1.y, a1.z, b0.x, b0.y, b0.z, b1.x, b1.y, b1.z);

                const u0 = i / radialSegs, u1 = (i + 1) / radialSegs;
                uvs.push(u0, 0, u0, 1, u1, 0);
                uvs.push(u1, 0, u0, 1, u1, 1);

                // Normales aproximadas (radiales)
                for (const p of [a0, b0, a1, a1, b0, b1]) {
                    const n = p.clone().sub(from).normalize();
                    normals.push(n.x, n.y, n.z);
                }
            }
        }

        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
        geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));

        const mesh = new THREE.Mesh(geo, barkMat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        return mesh;
    }

    // --------------------------------------------------
    // RAÍCES A FLOR DE TIERRA
    // --------------------------------------------------
    _buildRoots(THREE, rnd, barkMat) {
        const group = new THREE.Group();
        const rootCount = 4 + Math.floor(rnd() * 3);

        for (let i = 0; i < rootCount; i++) {
            const angle = (i / rootCount) * Math.PI * 2 + rnd() * 0.7;
            const len = this.trunkRadius * (2.2 + rnd() * 2.0);
            const r0 = this.trunkRadius * (0.45 + rnd() * 0.2);

            // Tubo curvado: sale del tronco y se hunde en la tierra
            const curve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(
                    Math.cos(angle) * this.trunkRadius * 0.6,
                    this.trunkRadius * 0.9,
                    Math.sin(angle) * this.trunkRadius * 0.6
                ),
                new THREE.Vector3(
                    Math.cos(angle) * len * 0.5,
                    this.trunkRadius * 0.28,
                    Math.sin(angle) * len * 0.5
                ),
                new THREE.Vector3(
                    Math.cos(angle + 0.3) * len,
                    -this.trunkRadius * 0.12,
                    Math.sin(angle + 0.3) * len
                )
            ]);

            const geo = new THREE.TubeGeometry(curve, 6, r0, 6, false);
            // Aplanamos el radio a lo largo de la raíz
            const pos = geo.attributes.position;
            for (let v = 0; v < pos.count; v++) {
                const y = pos.getY(v);
                if (y < 0) pos.setY(v, y * 0.4);
            }
            pos.needsUpdate = true;
            geo.computeVertexNormals();

            const root = new THREE.Mesh(geo, barkMat);
            root.castShadow = true;
            root.receiveShadow = true;
            group.add(root);
        }

        // Montículo de tierra en la base
        const moundGeo = new THREE.SphereGeometry(this.trunkRadius * 2.6, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
        moundGeo.scale(1, 0.22, 1);
        const moundMat = new THREE.MeshStandardMaterial({
            color: 0x4a3826,
            roughness: 1.0
        });
        const mound = new THREE.Mesh(moundGeo, moundMat);
        mound.position.y = 0.01;
        mound.receiveShadow = true;
        group.add(mound);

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
        const preset = QUALITY_PRESETS[this.quality];

        const H = this.height;
        const CR = this.canopyRadius;

        // ---- Materiales ----
        const barkTex = getBarkTextures(THREE, "#" + this.colors.bark.toString(16).padStart(6, "0"));
        const barkMat = new THREE.MeshStandardMaterial({
            map: barkTex.map,
            bumpMap: barkTex.bumpMap,
            bumpScale: 1.6,
            // La textura ya está teñida con barkColor; multiplicar de nuevo
            // produciría un tronco demasiado oscuro y artificial.
            color: 0xffffff,
            roughness: 0.92,
            metalness:0.0
        });

        // Material de follaje con viento por shader
        this._foliageMat = createFoliageMaterial(THREE, {
            windStrength: 0.32 * this.swayIntensity,
            swaySpeed: 1.35,
            gustScale: 0.3,
            flexHeight: H * 0.9,
            leafLength: this.leafSize
        });

        // ---- Esqueleto ----
        const { segments, tips } = this._buildSkeleton(THREE, rnd);
        // Todas las ramas tienen nivel; el tronco no. Así las ramas principales
        // también sostienen hojas y no quedan ramas largas y desnudas.
        const foliageSegments = segments.filter(segment =>
            segment.level >= 1 &&
            segment.from.distanceTo(segment.to) > 0.001
        );
        const skeletonMesh = this._buildSkeletonMesh(THREE, segments, barkMat);
        group.add(skeletonMesh);

        // ---- Raíces ----
        if (this.roots) {
            group.add(this._buildRoots(THREE, rnd, barkMat));
        }

        // ---- Copa: centros de cluster ----
        const canopyCenterY = H * 0.68;
        const clusters = tips.map(t => t.pos);

        // Relleno adicional de la copa para que sea fuller
        const clusterCount = 8 + Math.floor(CR * 2.5);
        for (let i = 0; i < clusterCount; i++) {
            const theta = rnd() * Math.PI * 2;
            const phi = Math.acos(2 * rnd() - 1);
            const r = CR * (0.6 + rnd() * 0.45);
            clusters.push(new THREE.Vector3(
                r * Math.sin(phi) * Math.cos(theta),
                canopyCenterY + r * Math.cos(phi) * 0.8,
                r * Math.sin(phi) * Math.sin(theta)
            ));
        }

        // ---- Hojas instanciadas ----
        const canopy = new THREE.Group();
        canopy.position.set(0, 0, 0);
        group.add(canopy);
        this._canopy = canopy;

        const leafGeo = createLeafGeometry(THREE, this.leafSize, 0.64, this.quality);
        const leaves = new THREE.InstancedMesh(leafGeo, this._foliageMat, this.leafCount);
        leaves.castShadow = true;
        leaves.receiveShadow = true;
        noRaycast(leaves);

        const dummy = new THREE.Object3D();
        const baseColor = new THREE.Color(this.colors.leaf);

        // Tinte otoñal: desplazamos el tono hacia ámbar/rojo
        if (this.autumnTint > 0) {
            baseColor.offsetHSL(-0.08 * this.autumnTint, 0.15 * this.autumnTint, 0.02);
        }

        const tmpColor = new THREE.Color();
        const outDir = new THREE.Vector3();
        const branchDirection = new THREE.Vector3();
        const leafNormal = new THREE.Vector3();
        const leafSide = new THREE.Vector3();
        const leafMatrix = new THREE.Matrix4();
        const branchEnd = foliageSegments.length ? Math.floor(this.leafCount * 0.55) : 0;
        const clusterEnd = foliageSegments.length
            ? Math.floor(this.leafCount * 0.75)
            : Math.floor(this.leafCount * 0.78);

        for (let i = 0; i < this.leafCount; i++) {
            let px, py, pz;
            const onBranch = i < branchEnd;

            if (onBranch) {
                // Anclaje sobre una rama fina, con una pequeña variación
                // perpendicular para no duplicar hojas sobre la misma línea.
                const segment = foliageSegments[Math.floor(rnd() * foliageSegments.length)];
                const p = segment.from.clone().lerp(segment.to, rnd());
                const jitter = this.leafSize * (0.5 + rnd() * 1.1);
                const angle = rnd() * Math.PI * 2;
                px = p.x + Math.cos(angle) * jitter;
                py = p.y + (rnd() - 0.5) * jitter;
                pz = p.z + Math.sin(angle) * jitter;
                branchDirection.copy(segment.to).sub(segment.from).normalize();
            } else if (i < clusterEnd) {
                // Racimos en las puntas y relleno interior de la copa.
                const c = clusters[Math.floor(rnd() * clusters.length)];
                const gr = () => (rnd() + rnd() + rnd() - 1.5) * 0.6;
                px = c.x + gr() * CR * 0.42;
                py = c.y + gr() * CR * 0.38;
                pz = c.z + gr() * CR * 0.42;
            } else {
                // Capa exterior: mantiene una silueta completa y continua.
                const theta = rnd() * Math.PI * 2;
                const phi = Math.acos(2 * rnd() - 1);
                const r = CR * (0.82 + rnd() * 0.28);
                px = r * Math.sin(phi) * Math.cos(theta);
                py = canopyCenterY + r * Math.cos(phi) * 0.8;
                pz = r * Math.sin(phi) * Math.sin(theta);
            }

            dummy.position.set(px, py, pz);

            // La dirección parte de la rama o de la copa, pero se rompe con
            // azar y cae por gravedad: ninguna hoja queda clavada hacia fuera.
            if (onBranch) {
                outDir.copy(branchDirection);
            } else {
                outDir.set(px, py - canopyCenterY, pz);
                if (outDir.lengthSq() < 1e-6) outDir.set(0, 1, 0);
                else outDir.normalize();
            }
            outDir.x += (rnd() - 0.5) * 0.55;
            outDir.y += (rnd() - 0.5) * 0.30;
            outDir.z += (rnd() - 0.5) * 0.55;
            outDir.y -= 0.30 + rnd() * 0.65;
            outDir.normalize();

            // Construir la base de la hoja hace que la lámina mire hacia
            // arriba en vez de quedar aleatoriamente de canto. El giro
            // alrededor del eje conserva inclinaciones y versos variables.
            leafNormal.set((rnd() - 0.5) * 0.65, 1, (rnd() - 0.5) * 0.65);
            leafNormal.addScaledVector(outDir, -leafNormal.dot(outDir));
            if (leafNormal.lengthSq() < 1e-6) {
                leafNormal.set(1, 0, 0);
                leafNormal.addScaledVector(outDir, -leafNormal.dot(outDir));
            }
            leafNormal.normalize();
            leafNormal.applyAxisAngle(outDir, (rnd() - 0.5) * 0.65);
            if (rnd() < 0.12) leafNormal.negate();
            leafSide.crossVectors(outDir, leafNormal).normalize();
            leafMatrix.makeBasis(leafSide, outDir, leafNormal);
            dummy.quaternion.setFromRotationMatrix(leafMatrix);
            const leafScale = 0.75 + rnd() * 0.55;
            dummy.scale.set(leafScale * (0.9 + rnd() * 0.2), leafScale, leafScale);
            dummy.updateMatrix();
            leaves.setMatrixAt(i, dummy.matrix);

            // Variación de color: más oscuro hacia el interior (fake AO)
            const distFromCenter = Math.sqrt(px * px + (py - canopyCenterY) ** 2 + pz * pz) / CR;
            const ao = 0.62 + Math.min(distFromCenter, 1) * 0.38;
            const sunlit = Math.max(0, (py - canopyCenterY) / CR) * 0.08;

            tmpColor.copy(baseColor).offsetHSL(
                (rnd() - 0.5) * 0.04,
                (rnd() - 0.5) * this.colorVariation,
                (rnd() - 0.5) * this.colorVariation * 0.9 + (ao - 1) * 0.30 + sunlit
            );
            leaves.setColorAt(i, tmpColor);
        }

        leaves.instanceMatrix.needsUpdate = true;
        if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
        canopy.add(leaves);

        // ---- Hojas caídas ----
        if (this.groundLeafCount > 0) {
            const fallenGeo = createLeafGeometry(THREE, this.leafSize * 1.1, 0.62, this.quality);
            const fallenMat = new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: this._foliageMat.map,
                side: THREE.DoubleSide,
                roughness: 0.95,
                metalness: 0.0
            });

            const fallen = new THREE.InstancedMesh(fallenGeo, fallenMat, this.groundLeafCount);
            fallen.receiveShadow = true;
            noRaycast(fallen);

            for (let i = 0; i < this.groundLeafCount; i++) {
                const a = rnd() * Math.PI * 2;
                const r = CR * (0.25 + rnd() * 1.0);
                dummy.position.set(Math.cos(a) * r, 0.02 + rnd() * 0.03, Math.sin(a) * r);
                dummy.rotation.set(-Math.PI / 2 + (rnd() - 0.5) * 0.35, 0, rnd() * Math.PI * 2);
                dummy.scale.setScalar(0.75 + rnd() * 0.5);
                dummy.updateMatrix();
                fallen.setMatrixAt(i, dummy.matrix);

                // Hojas caídas: más marrones/ocres
                tmpColor.copy(baseColor).offsetHSL(-0.04, -0.2, -0.18 - rnd() * 0.12);
                fallen.setColorAt(i, tmpColor);
            }
            fallen.instanceMatrix.needsUpdate = true;
            if (fallen.instanceColor) fallen.instanceColor.needsUpdate = true;
            group.add(fallen);
        }

        // ---- POSICIÓN FINAL ----
        group.position.set(this.x + 0.5, 0, this.y + 0.5);
        group.rotation.y = this.rotation ?? rnd() * Math.PI * 2;
        group.name = `Tree_${this.x}_${this.y}`;
        group.userData.worldObject = this;

        engine.renderer.scene.add(group);

        this.AsingProps(group, engine, true);
    }

    // --------------------------------------------------
    // UPDATE: proximidad/interacción + balanceo de respaldo
    // --------------------------------------------------
    update(engine, delta = 0.016) {
        super.update(engine, delta);

        // El viento fino ya lo hace el shader; esto añade un balanceo
        // global de la copa para árboles sin shader (fallback).
        if (!this.visual || !this.sway || !this._canopy) return;
        const t = performance.now() / 1000 + this._phase;
        const k = this.swayIntensity;
        this._canopy.rotation.z = Math.sin(t * 0.9) * 0.012 * k;
        this._canopy.rotation.x = Math.cos(t * 0.7) * 0.009 * k;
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