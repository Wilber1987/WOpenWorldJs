// @ts-check
// Acerca el aspecto de los personajes (HS2 -> GLB) al render original.
// Requiere un importmap donde "three" y "three/addons/" apunten a la MISMA versión (0.170.0).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// Ajusta estas expresiones a los nombres reales de tus materiales.
const HAIR = /hair|kami|pelo/i;
const DETAIL = /eye|hitomi|lash|brow|tooth|teeth|tang|tongue/i;
const SKIN = /skin|body|face|head|piel/i;
const METAL = /metal|ring|buckle|chain|hebilla/i;

/** Borde de luz (rim) y relleno cálido que imita la dispersión en la piel. */
function addRim(material, rimColor, rimStrength, fillColor, fillStrength) {
    material.onBeforeCompile = (shader) => {
        shader.uniforms.uRim = { value: new THREE.Color(rimColor).multiplyScalar(rimStrength) };
        shader.uniforms.uFill = { value: new THREE.Color(fillColor).multiplyScalar(fillStrength) };
        shader.fragmentShader = 'uniform vec3 uRim;\nuniform vec3 uFill;\n' +
            shader.fragmentShader.replace(
                '#include <emissivemap_fragment>',
                `#include <emissivemap_fragment>
                float rim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
                totalEmissiveRadiance += diffuseColor.rgb * (uRim * rim + uFill);`
            );
    };
}

/**
 * Llamar una vez por modelo, después de cargarlo.
 * @param {THREE.Object3D} root
 * @param {THREE.WebGLRenderer} renderer
 */
export function tuneCharacter(root, renderer) {
    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    root.traverse((/** @type {any} */ o) => {
        if (!o.isMesh) return;
        o.castShadow = true;
        o.receiveShadow = true;

        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
            if (m.userData.tuned || !m.isMeshStandardMaterial) continue;
            m.userData.tuned = true;
            const name = `${m.name} ${o.name}`;
            console.log('material:', m.name, '| malla:', o.name, '| metal:', m.metalness, '| rough:', m.roughness);

            if (m.map) { m.map.anisotropy = maxAniso; m.map.needsUpdate = true; }

            // Los mapas metallic/gloss de Unity no usan los canales de glTF.
            if (!METAL.test(name)) {
                m.metalness = 0;
                m.metalnessMap = null;
                m.roughnessMap = null;
                m.roughness = 0.75;
            }

            if (HAIR.test(name)) {
                m.transparent = false;
                m.depthWrite = true;
                m.alphaTest = 0.35;
                m.alphaToCoverage = true; // necesita MSAA (ver createLookComposer)
                m.side = THREE.DoubleSide;
                m.roughness = 0.5;
                addRim(m, '#ffd2a8', 0.2, '#000000', 0);
            } else if (DETAIL.test(name)) {
                m.roughness = 0.35;
            } else if (SKIN.test(name)) {
                m.roughness = 0.52; // brillo suave tipo HS2
                addRim(m, '#ffb48a', 0.15, '#ff6a50', 0.015);
            } else {
                // La ropa queda sin rim.
            }
            m.needsUpdate = true;
        }
    });
}

const GradeShader = {
    uniforms: {
        tDiffuse: { value: null },
        saturation: { value: 1.0 },
        contrast: { value: 1.04 },
        tint: { value: new THREE.Vector3(1.0, 1.0, 1.0) }
    },
    vertexShader: `varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D tDiffuse; uniform float saturation, contrast; uniform vec3 tint;
        varying vec2 vUv;
        void main() {
            vec4 t = texture2D(tDiffuse, vUv);
            vec3 c = t.rgb * tint;
            c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, saturation);
            c = (c - 0.5) * contrast + 0.5;
            gl_FragColor = vec4(clamp(c, 0.0, 1.0), t.a);
        }`
};

/** Composer con MSAA, bloom suave y corrección de color. */
export function createLookComposer(renderer, scene, camera) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, {
        type: THREE.HalfFloatType,
        samples: 4
    });
    const composer = new EffectComposer(renderer, target);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(size.clone(), 0.2, 0.3, 1.3));
    composer.addPass(new OutputPass());
    composer.addPass(new ShaderPass(GradeShader));
    return composer;
}
