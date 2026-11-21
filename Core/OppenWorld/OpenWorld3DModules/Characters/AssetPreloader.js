//@ts-check
import { GLTFLoader } from "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/loaders/GLTFLoader.js";
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { getGltfPromise } from "./GLTFSharedCache.js";

/**
 * Cargador global y caché de modelos GLB.
 * Se usa ANTES de iniciar el juego para evitar cuadros negros.
 */
export class AssetPreloader {
    /** @type {Map<string, {scene: THREE.Group, animations: THREE.AnimationClip[], ready: boolean}>} */
    static cache = new Map();
    /** @type {Map<string, Promise<any>>} */
    static inFlight = new Map();

    static loader = null;
    static entries = new Map(); // url -> { scene, animations, gltf, ready }

    /**
     * @param {string} url
     * @returns {Promise<{scene: any, animations: any[], gltf: any, ready: boolean}>}
     */
    static async load(url) {
        let entry = this.entries.get(url);
        if (entry) return entry;

        const gltf = await getGltfPromise(url, async () => {            
            this.loader ??= new GLTFLoader();
            return this.loader;
        });

        entry = {
            scene: gltf.scene,
            animations: gltf.animations ?? [],
            gltf,
            ready: true
        };
        this.entries.set(url, entry);
        return entry;
    }

    static get(url) { return this.entries.get(url) ?? null; }
    static isReady(url) { return this.entries.has(url); }


    /**
     * Carga varios modelos en paralelo. Útil para el loading screen inicial.
     * @param {string[]} urls
     * @param {(done: number, total: number) => void} [onProgress]
     */
    static async loadMany(urls, onProgress) {
        const total = urls.length;
        let done = 0;

        const tasks = urls.map(async (url) => {
            await this.load(url);
            done++;
            onProgress?.(done, total);
        });

        await Promise.all(tasks);
    }



    /**
     * Precarga el modelo de un personaje si tiene model3d definido.
     * @param {any} character
     */
    static async preloadCharacter(character) {
        const cfg = character.getModel3DConfig?.();
        if (!cfg?.url) return null;
        return this.load(cfg.url);
    }

    /**
     * Precarga todos los modelos de una lista de personajes.
     * @param {any[]} characters
     * @param {(done: number, total: number, name: string) => void} [onProgress]
     */
    static async preloadCharacters(characters, onProgress) {
        const total = characters.length;
        let done = 0;

        for (const c of characters) {
            const cfg = c.getModel3DConfig?.();
            if (cfg?.url) {
                await this.load(cfg.url);
            }
            done++;
            onProgress?.(done, total, c.Name ?? "?");
        }
    }
}