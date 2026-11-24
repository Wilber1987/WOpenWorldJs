
import { WorldObject } from "../WorldObjectModels.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
const basePath = "/WOpenWorldJs/Core/OppenWorld/OpenWorld3DModules/Objects/Resources/";
export class GLBWrapper extends WorldObject {
    constructor(x, y, options = {}) {
        const width = options.width ?? 6;
        const depth = options.depth ?? 5;

        super(x, y, width, depth, options);

        this.name = options.name ?? "House";

        this.width = width;
        this.depth = depth;
        this.height = options.height ?? 4.5;

        this.rotation = options.rotation ?? 0;

        this.model = options.model ?? "/models/house.glb";

        // Huella que ocupa el objeto en el mundo.
        this.occupancy = {
            width: options.occupancyWidth ?? width,
            depth: options.occupancyDepth ?? depth
        };

        this.loader = new GLTFLoader();
        this.loading = false;
        this.loaded = false;
    }

    render(engine) {
        if (this.rendered || this.loading) return;

        this.loading = true;
        this.engine = engine;

        this.loader.load(
            this.model,

            gltf => {
                const THREE = engine.THREE;
                const model = gltf.scene;

                // Calculamos las dimensiones originales del GLB.
                const bounds = new THREE.Box3()
                    .setFromObject(model);

                const size = new THREE.Vector3();
                bounds.getSize(size);

                // Adaptamos el modelo a las dimensiones solicitadas.
                const sx = this.width / size.x;
                const sy = this.height / size.y;
                const sz = this.depth / size.z;

                model.scale.set(sx, sy, sz);

                // Actualizamos las dimensiones transformadas.
                model.updateMatrixWorld(true);

                const scaledBounds = new THREE.Box3()
                    .setFromObject(model);

                // Convención: origen en el centro de la base.
                model.position.x -=
                    (scaledBounds.min.x + scaledBounds.max.x) / 2;

                model.position.y -= scaledBounds.min.y;

                model.position.z -=
                    (scaledBounds.min.z + scaledBounds.max.z) / 2;

                // Grupo que representa al objeto en el mundo.
                const group = new THREE.Group();

                group.add(model);

                group.position.set(
                    this.x + this.width / 2,
                    0,
                    this.y + this.depth / 2
                );

                group.rotation.y = this.rotation;

                group.name = `${this.name}_${this.x}_${this.y}`;

                group.userData.worldObject = this;

                group.userData.occupancy = {
                    width: this.occupancy.width,
                    depth: this.occupancy.depth
                };

                // Sombras y propiedades visuales.
                model.traverse(child => {
                    if (child.isMesh) {
                        child.castShadow = true;
                        child.receiveShadow = true;
                    }
                });

                this.visual = group;

                engine.renderer.scene.add(group);

                // Conserva el sistema de interacción del motor.
                this.AsingProps(group, engine, true);

                this.loading = false;
                this.loaded = true;
                this.rendered = true;
                this._finishGroup(engine, group, this.constructor.name);
            },

            undefined,

            error => {
                this.loading = false;
                console.error(
                    "Error cargando modelo GLB:",
                    this.model,
                    error
                );
            }
        );
       
    }

    setPosition(x, y) {
        this.x = x;
        this.y = y;

        if (this.visual) {
            this.visual.position.set(
                x + this.width / 2,
                0,
                y + this.depth / 2
            );
        }
    }

    setRotation(rotation) {
        this.rotation = rotation;

        if (this.visual) {
            this.visual.rotation.y = rotation;
        }
    }

    getFootprint() {
        return {
            x: this.x,
            y: this.y,
            width: this.occupancy.width,
            depth: this.occupancy.depth
        };
    }

    destroy() {
        if (this.visual) {
            this.visual.removeFromParent();

            this.visual.traverse(child => {
                if (child.isMesh) {
                    child.geometry?.dispose();

                    const materials = Array.isArray(child.material)
                        ? child.material
                        : [child.material];

                    materials.forEach(material => {
                        material.dispose();
                    });
                }
            });

            this.visual = null;
        }

        this.loaded = false;
        this.loading = false;
        this.rendered = false;
        this.engine = null;

        super.destroy();
    }
}




export class HouseGLB1 extends GLBWrapper { 
    constructor(x, y, options = {}) {
        options.width = options.width ?? 12;
        options.depth = options.depth ?? 12;
        options.height = options.height ?? 10;
        options.name = options.name ?? "HouseGLB1";  
        options.model = basePath + "pixellabs-house-3623.glb"
        super(x, y, options)
    }
}

export class HouseGLB2 extends GLBWrapper { 
    constructor(x, y, options = {}) {
        options.width = options.width ?? 8;
        options.depth = options.depth ?? 8;
        options.height = options.height ?? 6;
        options.name = options.name ?? "HouseGLB2";
        options.model = basePath + "pixellabs-glb-3404.glb"
        super(x, y, options)
    }
}
export class HouseGLB3 extends GLBWrapper { 
    constructor(x, y, options = {}) {
        options.width = options.width ?? 11;
        options.depth = options.depth ?? 11;
        options.height = options.height ?? 9;
        options.name = options.name ?? "HouseGLB3";
        options.model = basePath + "pixellabs-glb-3822.glb"
        super(x, y, options)
    }
}
export class MineGLB extends GLBWrapper { 
    constructor(x, y, options = {}) {
        options.model = basePath + "pixellabs-mine-3769.glb"
        super(x, y, options)
    }
}
export class TesureChestGLB extends GLBWrapper { 
    constructor(x, y, options = {}) {
        options.model = basePath + "pixellabs-treasure-chest-4062.glb"
        super(x, y, options)
    }
}
