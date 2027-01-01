//@ts-check

import { loadProceduralGltf, PROCEDURAL_URL } from "../../../Common/ProceduralHumanoid.js";

/**
 * Caché GLOBAL de promesas de glTF/GLB.
 * Garantiza UNA sola petición de red por URL durante toda la sesión,
 * sin importar cuántos loaders/managers/preloaders la pidan.
 */
const gltfPromises = new Map(); // url -> Promise<gltf>

/**
 * @param {string} url
 * @param {() => any | Promise<any>} loaderProvider Devuelve el GLTFLoader (sync o async).
 * @returns {Promise<any>} El gltf crudo ({ scene, animations, ... })
 */
export function getGltfPromise(url, loaderProvider) {
    if (url.startsWith(PROCEDURAL_URL)) return loadProceduralGltf(url);
    let p = gltfPromises.get(url);

    if (!p) {
        p = Promise.resolve(loaderProvider())
            .then((loader) => loader.loadAsync(url))
            .catch((err) => {
                gltfPromises.delete(url); // permite reintentar tras fallo
                throw err;
            });
        gltfPromises.set(url, p);
    }

    return p;
}

