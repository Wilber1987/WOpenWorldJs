# WorldObject — Guía de construcción

> Clase base única en `WorldObjectModels.js` (mismo directorio).
> Esta guía contiene TODO lo necesario para crear objetos del mundo (subclases)
> con el mínimo error posible: unidades y escala, contrato de render, sistema de
> interacción, colisión, ciclo de vida y errores comunes.
>
> Lectura recomendada antes: `Structures/ApartmentShell.GUIDE.md` (la capa de
> shells/interiores se construye ENCIMA de esta base).

---

## 1. Qué es WorldObject

`WorldObject` es la **única clase base real** de todo objeto del mundo: edificios,
casas, mobiliario, props, elementos de aldea, calles, parques, portales, vehículos
y vegetación. Tras la consolidación, `ModernProp` y `VillageObject` son **alias finos
@deprecated** (ver §4): no agregues lógica en ellos; el destino es `WorldObject`.

Es **abstracta en la práctica**: `render(engine)` lanza `Error` si la subclase no
lo implementa.

### Lo que la base ya provee

| Área | Detalle |
|---|---|
| Estado y unidades | `x, y, w, h` (huella en mundo, tiles), `scale`, `baseW/baseH` (dims locales sin escalar), `rotQuadrant`, `rotation`, `blocksMovement`, `seed`, `colors`. |
| Procedural | `_rng()` (RNG determinista desde `seed`), paleta `colors`. |
| Huella | `occupies(tx, ty)` (OBB exacto rotado), `getBounds()` (AABB rotado conservador), `centerX/centerY`. |
| Interacción | `action`, `automaticTrigger`, radio escalado, tecla, cooldown, `isNear`, `interactionDistance` finita, `_armed`, `checkProximity`, `getInteractionHint`, `_execute` (Promise), `interact()`. |
| Indicador | Sprite en escena con la tecla (cacheado, `depthTest:false`, `renderOrder 9999`), pulso al acercarse — gestionado por `_updateIndicator` (no lo llames tú). |
| Render | `render(engine)` (abstracto), `_finishGroup` (tail unificado), `_applyTransform(group, origin)`, `AsingProps`, static `_indicatorTex(THREE, key)` cacheada. |
| Colisión precisa | `getCollisionRects()` (null por defecto), `isPreciseCollider()`, `collidesCircle()`, `_toLocal()`, static `markWalkable(obj)`. |
| Ciclo de vida | `update(engine, delta)` (motor: proximidad + auto-trigger + indicador + `animate`), `animate(delta, engine)` opcional, `destroy()`, `getState()`. |

### Lo que la subclase decide

- Su `static config` (convención, opcional) y las `options` con las que llama a `super`.
- Su `render(engine)` (obligatorio): geometría Three.js centrada en el origen.
- Su `action` / `automaticTrigger` / label / radio / tecla / cooldown.
- Opcionalmente: `update`, `animate`, `checkProximity`, `getInteractionAnchor`,
  `getCollisionRects`, `interact`, `getState`, `destroy`.

---

## 2. Reglas de oro (léelas antes de empezar)

1. **Implementa `render(engine)`** y hazlo **idempotente**
   (`if (this.rendered) return;`): el motor destruye los objetos al hacer
   `GoToMap` y luego **re-renderiza la MISMA instancia** (`renderMapObjects`).
   Todo estado visual se crea dentro de `render()`.
2. **Usa `_finishGroup(engine, group, prefix)` como cola de render.** Construye
   el grupo **centrado en su origen** (hijos en `-w/2..w/2`, `-h/2..h/2`) y deja
   que la base escale, centre, rote, nombre, registre y añada a la escena.
   No hagas `scene.add` + `AsingProps` a mano salvo caso especial (GLBWrapper).
3. **NUNCA asignes `this._indicator`.** Ese campo pertenece al sprite de
   interacción que crea la base (`null` = aún no creado). Asignarle el visual o
   una función rompía objetos con `action` (la base lo posicionaba como sprite →
   `userData.baseY` undefined → NaN → el objeto desaparecía) y hacía crash en
   `destroy()`. Trap histórico ya corregido en la base: si ves un `this._indicator = ...`
   fuera de `_updateIndicator`/`destroy`, es bug.
4. **Unidades:** `WorldObject` directo trabaja en **tiles** (`scale = 1`). Si
   diseñas en metros, hereda de `ModernProp` (escala `METERS_TO_TILES = 1.5`) o
   pasa tú `scale` + `baseW`/`baseH`. Nunca mezcles: dims en metros con
   `scale = 1` producen un objeto 1.5× demasiado grande.
5. **Si sobreescribes `update()`, llama `super.update(engine, delta)`** o asume
   tú completa la proximidad, el indicador y el auto-trigger (patrón
   ModernHouse/ModernVilla: indicadores propios por puerta/ventana).
6. **Nunca dejes arrays en `null` en `destroy()`** (usa `[]` o normaliza con
   `??=`). Fue el crash de `BrickRow` al re-entrar al mapa.
7. **Rotación 90°/270°:** los alias (`ModernProp`/`VillageObject`) intercambian
   `w/h` automáticamente por cuadrante; `WorldObject` directo **NO**. Si heredas
   directo y necesitas el swap, hazlo tú en el constructor (patrón `CastlePiece`)
   o hereda de `ModernProp`.
8. **`interactionDistance` debe ser finita** cuando hay proximidad. El motor
   descarta objetos con distancia `Infinity` al elegir qué interactuar. La base
   la actualiza cada frame en `checkProximity`; si sobreescribes la lógica de
   proximidad, manténla finita (bug histórico de ApartmentShell).

---

## 3. Plantilla mínima (copiar y adaptar)

```js
import { WorldObject } from "./WorldObjectModels.js"; // ajusta la ruta relativa

export class BancoParque extends WorldObject {
    static config = { width: 2, depth: 1 };

    constructor(x, y, options = {}) {
        const cfg = { ...BancoParque.config, ...options };
        super(x, y, cfg.width, cfg.depth, {
            ...cfg,
            seed: cfg.seed ?? 7,
            action: (obj, ctx) => {           // ctx = { type: "manual"|"auto", state }
                console.log("El personaje descansa", ctx.type);
            },
            automaticTrigger: false,          // manual: solo tecla E
            interactionLabel: "Descansar",
            interactionRadius: 2.2,           // se multiplica por scale
            interactionCooldown: 1.5
        });
    }

    render(engine) {
        if (this.rendered) return;            // idempotente (regla 1)
        const THREE = engine.THREE;
        const group = new THREE.Group();

        // ... construye centrado en el origen ...
        // (asientos, patas, respaldo; usa this._rng() y this.colors si quieres
        //  variación procedural determinista)

        this._finishGroup(engine, group, "BancoParque"); // cola única (regla 2)
    }
}

// Instanciación:
map.place(new BancoParque(40, 30));
```

---

## 4. Unidades, escala y los alias deprecados

### El modelo de escala

| Campo | Significado |
|---|---|
| `x, y` | Esquina de la huella en **tiles** (coordenadas de mapa; `y` del mapa → `z` del mundo). |
| `w, h` | Huella **en mundo (tiles)**, ya con el swap de cuadrante aplicado. |
| `scale` | Convierte unidades locales → tiles. `1` = tiles; `1.5` = metros→tiles (`METERS_TO_TILES`). Se aplica con `group.scale.setScalar(scale)` en `_finishGroup`. |
| `baseW, baseH` |Dims **locales sin escalar** (metros si `scale=1.5`, tiles si `scale=1`). Los usan `occupies` y `_toLocal`. Por defecto: `w/scale`, `h/scale`. |
| `rotQuadrant` | Cuadrante de rotación (0–3): `((round(rotation/(π/2)) % 4) + 4) % 4`. |
| `rotation` | Radianes. `_applyTransform` rota el grupo alrededor del **centro** de la huella. |

Personaje ≈ 3 tiles ≈ 1.8 m → **1 tile ≈ 0.6 m** → `METERS_TO_TILES = 1.5`.

### Los alias (compatibilidad, NO extenderlos con lógica nueva)

| Alias | Escala | Swap 90°/270° | Uso histórico |
|---|---|---|---|
| `ModernProp` | `options.scale ?? 1.5` (metros→tiles) | Sí (intercambia `w*h*scale`) | ~34 subclases: shells, mobiliario, exteriores. |
| `VillageObject` | `1` (tiles) | Sí | 14 subclases en `Miscellaneous/VillageObject.js`. |

Ambos solo calculan el swap de cuadrante y delegan TODO en `WorldObject`
(`scale`, `baseW/baseH` en unidades locales, `rotQuadrant`, `seed`, `colors`).
**Migración:** una subclase puede pasar a `extends WorldObject` directamente
pasando `scale`/`baseW`/`baseH` (y el swap manual si la rota); cuando todas
migran, los alias se eliminan.

---

## 5. Sistema de interacción (referencia completa)

### Options

| Option | Default | Efecto |
|---|---|---|
| `action` | `null` | `(objeto, { type, state }) => any`. Sin acción no hay interacción ni indicador. Devuelve Promise para acciones async (el motor mantiene el candado hasta resolverse). |
| `automaticTrigger` | `false` | `true`: dispara solo al entrar en el radio (una vez por acercamiento). `false`: solo tecla `interactionKey`. |
| `interactionRadius` | `1.6` | **Se multiplica por `scale`** (ModernProp → 2.4 tiles). Distancia al borde de la huella. |
| `interactionKey` | `"E"` | Tecla (manual) y texto del sprite indicador. |
| `interactionLabel` | `null` | Texto del hint. Fallback: `name` del objeto → `'Interactuar'`. |
| `interactionCooldown` | `1.5` | Segundos mínimos entre disparos automáticos. |
| `showIndicator` | `action != null` | Sprite de tecla sobre el objeto. |
| `indicatorHeight` | `1.4` | Altura del sprite (unidades de mundo; el sprite NO escala con el objeto). |

### Flujo en runtime

1. El motor ejecuta `_updateInteractions(dt)` **cada frame**: itera los objetos
   renderizados y llama `obj.update(engine, dt)`.
2. `update` → `checkProximity(posJugador)`: la base mide `_distanceToFootprint`
   (distancia al **borde** de la huella, no al centro) → `isNear` e
   `interactionDistance` (siempre finita).
3. **Auto-trigger:** `_armed` se arma cuando el jugador sale del radio; al
   entrar (y con `engine.isInteracting` libre y cooldown cumplido) ejecuta
   `engine.runInteraction(this, () => this._execute("auto"))`. No vuelve a
   disparar hasta que el jugador salga del radio.
4. **Manual (tecla):** el motor elige el candidato con mejor hint y menor
   `interactionDistance` → `obj.interact()` → `_execute("manual")` → Promise
   (candado `_interactionLock` mientras dura; `runInteraction` lo libera incluso
   si falla). `_execute` llama antes a `this.use?.()` si existe.
5. **Indicador:** `_updateIndicator` crea (la primera vez) un sprite en la
   **escena principal** (no dentro del grupo: tamaño fijo 0.45, `depthTest:false`,
   `renderOrder 9999`, `frustumCulled false`) con la textura cacheada
   `_indicatorTex(THREE, key)`; lo posiciona en `getInteractionAnchor()` +
   `indicatorHeight`, lo mostra solo con `isNear` y lo pulsa (opacidad y rebote).

### Overrides legítimos

- `checkProximity(worldPos)`: proximidad propia (ModernHouse/ModernVilla miden
  distancia a anclas de puerta/ventana). Mantén `interactionDistance` finita.
- `getInteractionAnchor()`: punto de anclaje del indicador (default: centro).
- `getState()`: payload extra para el `action` (default `null`).
- `interact()`: flujo manual propio (devuelve Promise o `false`).

---

## 6. Huella y colisión

| Mecanismo | Cuándo | Detalle |
|---|---|---|
| `occupies(tx, ty)` | Siempre (rejilla del mapa) | OBB exacto en coords locales (`baseW × baseH`), consciente de `scale` y de la rotación (des-rota el offset de la tile). `blocksMovement: false` → no ocupa. |
| `getBounds()` | Consulta conservadora | AABB de la huella rotada, pivote en el centro real `(x + w/2, y + h/2)`. |
| `getCollisionRects()` | Opcional (colisión precisa) | `null` (default) → rejilla. Array `[x0, y0, x1, y1, ...]` en **espacio local** (origen esquina sup. izq.; metros en ModernProp, tiles en directo) → `isPreciseCollider() = true` y el mapa usa `collidesCircle` + `_toLocal`. |
| `markWalkable(obj)` | Estático, desde cualquier render | Marca `userData.walkable` para que el renderer registre la superficie como transitable (idempotente). |

Notas:
- La colisión por rejilla usa `occupies` (exacta incluso rotado tras la
  consolidación; antes era AABB conservador para WorldObjects rotados).
- `_distanceToFootprint` es **eje-alineado** con `w/h` ya swapeados; para props
  rotados a mano (cualquier ángulo) la proximidad es aproximada — `occupies`/
  `getBounds` siguen siendo exactos.

---

## 7. Visuales y ciclo de vida

### `render(engine)` — contrato

```js
render(engine) {
    if (this.rendered) return;
    const THREE = engine.THREE;          // o this._THREE() tras _finishGroup
    const group = new THREE.Group();
    // ... geometría centrada en el origen ...
    this._finishGroup(engine, group, "MiPrefijo");
}
```

`_finishGroup(engine, group, prefix)` hace, en orden:
1. `this._threeRef = engine.THREE` (accesible luego con `this._THREE()`).
2. `group.scale.setScalar(this.scale ?? 1)` — metros→tiles.
3. Posición al centro `(centerX, 0, centerY)` + `_applyTransform(group)` (rotación).
4. `group.name = "prefijo_x_y"`, `group.userData.worldObject = this`.
5. `scene.add(group)`, `AsingProps(group, engine, true)`, `_armed = false`
   (si el jugador aparece ya dentro del radio, el auto-trigger no dispara).

### Otros helpers

- `_applyTransform(group, origin)`: `"center"` (default) coloca el grupo en el
  centro de la huella; `"corner"` compensa grupos construidos desde su esquina
  (hijos en `0..w, 0..h`). `_finishGroup` siempre usa `"center"`.
- `AsingProps(visual, engine, isRendered)`: guarda `visual/engine/rendered` y
  registra walkables. **No toca `_indicator`** (regla 3). Llamarlo varias veces
  es inocuo.
- `_rng()`: RNG determinista (mulberry32) desde `seed` — misma semilla, misma
  geometría procedural en cada carga.
- `static _indicatorTex(THREE, key)`: textura del sprite de tecla **cacheada**
  (canvas 64 px). Úsala en renders con indicadores propios
  (`WorldObject._indicatorTex(THREE, "E")`); `ModernProp._indicatorTex` sigue
  resolviéndose por herencia estática.
- `animate(delta, engine)`: opcional; `update` lo llama si existe
  (animaciones, humo, balanceo).
- `destroy()`: desregistra walkables, cancela RAF de humo propio (`_smokeRAF`,
  `_smoke`), libera el sprite indicador y todo el visual (geometrías/materiales/
  texturas), `rendered = false`, `engine = null`. Si sobreescribes: limpia tus
  arrays a `[]` (nunca `null`) y llama `super.destroy()`.

---

## 8. Subclases de referencia (patrones reales)

| Zona | Ejemplos | Patrón a mirar |
|---|---|---|
| Edificios/urbano (directo) | University, ParkingLot, ModernOffice, BrickRow, BrickBuilding, House, Portal, CityCar | `render` manual o `_finishGroup`; `CastlePiece` sobreescribe `occupies` con dims locales propias. |
| Casas (directo) | ModernHouse, ModernVilla | **Update propio** + indicadores por puerta/ventana (excepción a la regla 5: no llaman `super.update`). |
| Calles/parques (directo) | PavedStreet, Crosswalk, TrafficLight, Manhole, ParkElements | `markWalkable` para superficies transitables. |
| GLB | GLBWrapper (HouseResource.js) | Cola manual + `_finishGroup` (compatible: `scene.add` es idempotente). |
| Interiores/shells | ApartmentShell (+ Medieval/Modern), SeatObject, 17 ModernInteriors | Heredan `ModernProp` (metros). SeatObject: `interactionRadius` propio (0.8). La colisión precisa vive en ApartmentShell (su propia guía). |
| Exteriores props | 15 ModernExteriors | Heredan `ModernProp`. |
| Aldea | 14 clases en Miscellaneous/VillageObject.js | Alias `VillageObject` (tiles); tails manuales con `scene.add` + `AsingProps`. |
| Vegetación | Tree, Bush, GrassPatch | Sobrescriben `update` **llamando** `super.update` (animación + proximidad). |

---

## 9. Checklist de errores comunes

- [ ] `render` no idempotente → geometría duplicada al re-entrar al mapa.
- [ ] Grupo construido fuera del origen + `_finishGroup` → objeto desplazado
      (usa `"center"`; si necesitas esquina, `_applyTransform(group, "corner")`
      y cola manual, como GLBWrapper).
- [ ] `this._indicator = ...` en cualquier sitio → NaN/desaparición o crash en
      `destroy()` (la base lo gestiona solo).
- [ ] `update` sobrescrito sin `super.update` → sin proximidad, ni indicador,
      ni auto-trigger (a menos que gestiones todo a mano, como ModernHouse).
- [ ] Dims en metros con `scale = 1` (o al revés) → objeto 1.5× mal dimensionado.
- [ ] Rotación 90°/270° esperando swap automático heredando `WorldObject`
      directo → la huella no rota; haz el swap tú (CastlePiece) o usa ModernProp.
- [ ] `destroy()` dejando arrays en `null` → crash al re-renderizar (BrickRow).
- [ ] Proximidad propia dejando `interactionDistance = Infinity` → la
      interacción nunca dispara.
- [ ] `action` sin `interactionLabel` → hint genérico "Interactuar".
- [ ] Indicador que no aparece: revisa `action != null` (o `showIndicator`),
      `engine.renderer.scene` disponible y no haber pisado `_indicator`.

---

## 10. Ejemplo completo (manual + automático)

```js
import { WorldObject } from "./WorldObjectModels.js";

export class MaquinaExpendedora extends WorldObject {
    static config = { width: 1.2, depth: 1 };   // tiles

    constructor(x, y, options = {}) {
        const cfg = { ...MaquinaExpendedora.config, ...options };
        super(x, y, cfg.width, cfg.depth, {
            ...cfg,
            rotation: cfg.rotation ?? 0,
            seed: 1234,
            colors: { body: 0x223344, panel: 0x88ccee },
            action: (obj, ctx) => obj.vender(),
            automaticTrigger: cfg.auto ?? false,
            interactionLabel: "Usar expendedora",
            interactionRadius: 2.0,
            interactionCooldown: 2.0
        });
        this.stock = 5;
    }

    async vender() {
        if (this.stock <= 0) return "agotado";
        this.stock--;
        return "ok";
    }

    getState() { return { stock: this.stock }; }   // viaja en el ctx del action

    render(engine) {
        if (this.rendered) return;
        const THREE = engine.THREE;
        const group = new THREE.Group();

        const body = new THREE.Mesh(
            new THREE.BoxGeometry(this.baseW, 2.2, this.baseH),
            new THREE.MeshStandardMaterial({ color: this.colors.body })
        );
        body.position.y = 1.1;                      // centrado en XZ, Y desde 0
        group.add(body);

        this._finishGroup(engine, group, "MaquinaExpendedora");
    }

    destroy() {
        // Si tu clase tiene arrays o visuales temporales: residéalos aquí
        // (arrays → [], nunca null; cancela RAF propios)…
        super.destroy();                            // …y siempre termina con super
    }
}

// Manual (tecla E):
map.place(new MaquinaExpendedora(40, 30));

// Automático (dispara al acercarse, con cooldown y candado del motor):
map.place(new MaquinaExpendedora(44, 30, { auto: true }));
```

> El `action` recibe `ctx.state` con lo que devuelva `getState()`. Si devuelve
> una Promise, el motor mantiene el candado (`engine.isInteracting`) hasta
> resolverse; `runInteraction` libera el candado aunque la acción falle.

---

*Generada junto a la consolidación de WorldObject/ModernProp/VillageObject
(`WorldObjectModels.js`). Mantén esta guía actualizada al agregar opciones
nuevas a la clase base.*