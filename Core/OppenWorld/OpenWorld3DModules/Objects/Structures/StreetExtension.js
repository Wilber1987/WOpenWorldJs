
//@ts-check
// Prolonga visualmente (sin colisión) las calles que tocan el borde del mapa.

/**
 * @param {any} engine
 * @param {any} group  Grupo de la calle, ya posicionado y rotado. Su largo es el eje Z local.
 * @param {number} depth
 */
export function extendToHorizon(engine, group, depth, { length = 192, tolerance = 0.6, step = 3 } = {}) {
    const THREE = engine.THREE;
    const { mapSize, worldGroup, ground } = engine.renderer;
    if (worldGroup?.name !== "OpenWorld3D" || !ground) return;
    group.updateMatrixWorld(true);
    ground.updateMatrixWorld(true);

    // Las franjas largas (asfalto, líneas, bordillos, aceras) se copian; las cortas son guiones.
    const strips = [];
    const dashes = new Map();
    for (const m of group.children) {
        if (!m.isMesh || m.isInstancedMesh) continue;
        const p = m.geometry.parameters;
        const isBox = m.geometry.type === "BoxGeometry";
        const long = isBox ? p.depth : p.height;
        const strip = {
            x: m.position.x, w: p.width, material: m.material,
            top: m.position.y + (isBox ? p.height / 2 : 0)
        };
        if (long >= depth - 0.6) strips.push(strip);
        else if (long <= 1.5) dashes.set(m.position.x.toFixed(2), strip);
    }
    if (!strips.length) return;
    const halfWidth = Math.max(...strips.map((s) => Math.abs(s.x) + s.w / 2));
    const raycaster = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);

    for (const end of [-1, 1]) {
        const tip = group.localToWorld(new THREE.Vector3(0, 0, end * depth / 2));
        const dir = new THREE.Vector3(0, 0, end).transformDirection(group.matrixWorld);
        const touches =
            (dir.x > 0.5 && tip.x >= mapSize.width - tolerance) ||
            (dir.x < -0.5 && tip.x <= tolerance) ||
            (dir.z > 0.5 && tip.z >= mapSize.height - tolerance) ||
            (dir.z < -0.5 && tip.z <= tolerance);
        if (!touches) continue;

        // Altura del terreno a lo largo de la prolongación.
        const heights = [];
        for (let d = 0; d <= length; d += step) {
            const p = tip.clone().addScaledVector(dir, d);
            raycaster.set(p.setY(500), down);
            const hit = raycaster.intersectObject(ground, false)[0];
            if (!hit) break;
            heights.push(Math.max(0, hit.point.y));
        }
        const max = (heights.length - 1) * step;
        const heightAt = (d) => {
            const i = Math.min(Math.floor(d / step), heights.length - 2);
            return THREE.MathUtils.lerp(heights[i], heights[i + 1], d / step - i);
        };

        const addRibbon = (s, from, to) => {
            const ds = [from];
            for (let d = (Math.floor(from / step) + 1) * step; d < to; d += step) ds.push(d);
            ds.push(to);
            if (end < 0) ds.reverse(); // Z ascendente para que la cara mire hacia arriba

            const pos = [], uv = [], index = [];
            ds.forEach((d, i) => {
                const z = end * (depth / 2 + d);
                const y = s.top + heightAt(d) + Math.min(d, 10) * 0.004;
                pos.push(s.x - s.w / 2, y, z, s.x + s.w / 2, y, z);
                uv.push(0, z / depth + 0.5, 1, z / depth + 0.5);
                const a = i * 2;
                if (i < ds.length - 1) index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
            });
            const geo = new THREE.BufferGeometry();
            geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
            geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
            geo.setIndex(index);
            geo.computeVertexNormals();
            const mesh = new THREE.Mesh(geo, s.material);
            mesh.receiveShadow = true;
            mesh.userData._shadowSet = true;
            group.add(mesh);
        };

        if (max <= 0) continue;
        strips.forEach((s) => addRibbon(s, 0, max));
        dashes.forEach((s) => {
            for (let d = 1.5; d + 1.5 < max; d += 3) addRibbon(s, d, d + 1.5);
        });

        // Quita árboles y edificios del horizonte que quedarían sobre la calle.
        const m = new THREE.Matrix4(), p = new THREE.Vector3();
        const q = new THREE.Quaternion(), size = new THREE.Vector3();
        worldGroup.traverse((o) => {
            if (!o.isInstancedMesh) return;
            for (let i = 0; i < o.count; i++) {
                o.getMatrixAt(i, m);
                m.decompose(p, q, size);
                const rx = p.x - tip.x, rz = p.z - tip.z;
                const along = rx * dir.x + rz * dir.z;
                const side = Math.abs(rx * dir.z - rz * dir.x);
                if (along > -2 && side < halfWidth + Math.max(size.x, size.z) + 1) {
                    o.setMatrixAt(i, m.makeScale(0, 0, 0));
                    o.instanceMatrix.needsUpdate = true;
                }
            }
        });
    }
}