//@ts-check
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

/**
 * Accesorio rígido (gorra, espada, mochila, pelo...): sigue a un solo hueso.
 * @param {any} root   instance.root del personaje
 * @param {any} source scene del GLB del accesorio
 * @param {{bone: string, position?: number[], rotation?: number[], scale?: number}} opts
 */
export function attachRigid(root, source, { bone, position = [0, 0, 0], rotation = [0, 0, 0], scale = 1 }) {
    const target = root.getObjectByName(`b_${bone}`);
    if (!target) throw new Error(`Hueso no encontrado: ${bone}`);
    const obj = source.clone(true);
    obj.position.fromArray(position);
    obj.rotation.set(rotation[0], rotation[1], rotation[2]);
    obj.scale.setScalar(scale);
    target.add(obj);
    return obj;
}

/**
 * Ropa que se deforma: debe tener pesos en grupos llamados como los huesos (b_chest...)
 * y estar modelada sobre el maniquí en reposo (brazos rectos hacia abajo).
 * @param {any} root   instance.root del personaje
 * @param {any} source scene del GLB de la prenda
 */
export function attachSkinned(root, source) {
    const body = root.getObjectByName("torso");
    if (!body?.isSkinnedMesh) throw new Error("El personaje no usa el humanoide generado");
    const rig = body.skeleton;
    const added = /** @type {any[]} */ ([]);

    source.updateMatrixWorld(true);
    source.traverse((/** @type {any} */ mesh) => {
        if (!mesh.isSkinnedMesh) return;
        // Se usan los huesos del maniquí, así no importa cómo los oriente Blender
        const indices = mesh.skeleton.bones.map((/** @type {any} */ b) => {
            const i = rig.bones.findIndex(r => r.name === b.name);
            if (i < 0) throw new Error(`La prenda usa un hueso desconocido: ${b.name}`);
            return i;
        });
        const skeleton = new THREE.Skeleton(
            indices.map((/** @type {number} */ i) => rig.bones[i]),
            indices.map((/** @type {number} */ i) => rig.boneInverses[i])
        );
        const geometry = mesh.geometry.clone().applyMatrix4(mesh.bindMatrix);
        const garment = new THREE.SkinnedMesh(geometry, mesh.material);
        garment.name = mesh.name;
        garment.castShadow = true;
        garment.frustumCulled = false;
        body.parent.add(garment);
        garment.bind(skeleton, new THREE.Matrix4());
        added.push(garment);
    });
    if (!added.length) throw new Error("El GLB no tiene mallas con esqueleto");
    return added;
}
