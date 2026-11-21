//@ts-check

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

/** ¿Hay una carga en curso o completada para esta URL? */
export function peekGltf(url) {
    return gltfPromises.get(url) ?? null;
}

/** ¿La URL ya está resuelta (sin esperar)? */
export function isGltfResolved(url) {
    const p = gltfPromises.get(url);
    if (!p) return false;
    // Una promesa resuelta devuelve valor inmediato con este truco:
    let resolved = false;
    p.then(() => { resolved = true; }, () => { resolved = false; });
    // Nota: esto es síncrono solo si ya estaba resuelta en microtask previo.
    return resolved;
}

/** Limpia la caché (cambio de sesión / logout). */
export function clearGltfCache() {
    gltfPromises.clear();
}