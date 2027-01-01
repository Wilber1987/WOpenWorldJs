# ApartmentShell — Guía de implementación

> Clase **abstracta** en `ApartmentShell.js` (mismo directorio).
> Esta guía contiene TODO lo necesario para crear implementaciones (subclases)
> con el mínimo error posible: referencia de config, modelo de puertas,
> sistema de eventos, ciclo de vida y errores comunes.

---

## 1. Qué es ApartmentShell

`ApartmentShell extends ModernProp` (`WorldObjectModels.js`) es la base de todos
los shells de apartamento / interiores del motor. **No se instancia
directamente**: `new ApartmentShell(...)` lanza `TypeError` (guarda de clase
abstracta mediante `new.target`).

### Lo que la clase base ya provee

| Área | Detalle |
|---|---|
| Muros | Geometría lógica `_wallRects` + `_lintels`; los vanos de puerta se cortan automáticamente en `_buildWalls`. |
| Puertas | Hoja con pivote animado (`_pivot`), marco, manija, indicador de interacción; apertura suave hacia `openAngle`. |
| Colisión | Colisión precisa (`usesPreciseCollision = true`): muros + puertas **cerradas** bloquean; puertas abiertas y zonas de suelo son transitables (`markWalkable`). |
| Interacción | Selección por proximidad (tecla `interactionKey`, normalmente **E**), `_findNearestDoor`, `_stepDoors` mantiene `interactionDistance` finita. |
| Apertura automática | `autoOpen: true` abre la puerta más cercana al acercarse (solo visual). |
| Eventos por puerta | `doorEvents: [{ doorKeyId, action \| handler \| callback, label, once, autoTrigger }]` + fallback `doorAction(shell, payload)`. |
| Iluminación | `lighting: { mood, intensity }` → hemisférica + 2 puntos; moods: `warm`, `night`, `dark`, `bright` (ampliables en `_getLightingParams`). |
| Suelo | `style.floorZones` (zonas con textura y color) o el split 4-zonas por defecto. |
| Render | `render(engine)` idempotente en Three.js (guarda `if (this.rendered) return;`). |
| Limpieza | `destroy()` libera visuales/indicadores y deja `rendered = false`. |

### Lo que la subclase decide

- Su `static config` (dimensiones, estilo, puertas por defecto).
- Sus `doorEvents`/`doorAction` (qué pasa al interactuar).
- Opcionalmente: `render`, `update`, `animate`, `interact`,
  `getInteractionHint`, `destroy`, y fade de muros (`wallFade*`).

---

## 2. Reglas de oro (léelas antes de empezar)

1. **Nunca `new ApartmentShell(...)`** → lanza `TypeError`. Crea una subclase.
2. **`render()` debe ser idempotente.** El motor destruye los objetos del mapa
   anterior al hacer `GoToMap` y luego **re-renderiza la MISMA instancia**
   (`renderMapObjects`). Todo estado visual se recrea dentro de `render()`.
3. **Nunca dejes arrays en `null` en `destroy()`** (usa `[]`, o normaliza con
   `??= []` al usarlos). Fue el origen del crash de `BrickRow` al re-entrar al
   mapa: `destroy()` dejaba `_doors = null` y el re-render hacía `.push` sobre
   `null`.
4. **`interactionDistance` debe ser finita** cuando hay puerta cerca. El motor
   descarta objetos con distancia `Infinity` al elegir qué interactuar; si se
   queda infinita, **ningún evento disparará nunca** (bug histórico ya
   corregido en la base: `_stepDoors` la actualiza cada frame).
5. **Las puertas deben alinearse con bandas de muro** (ver §5). Si una puerta
   no cae sobre ningún muro, `_buildWalls` emite
   `console.warn("[ApartmentShell] puerta sin muro donde cortar")` y no hay
   hueco: la puerta queda "fantasma" dentro del muro.

---

## 3. Plantilla mínima (copiar y adaptar)

```js
import { ApartmentShell } from "../../../WOpenWorldJs/Core/OppenWorld/OpenWorld3DModules/Objects/Structures/ApartmentShell.js";
import { mergeConfig } from "../../../WOpenWorldJs/Core/OppenWorld/OpenWorld3DModules/Objects/Structures/config.js";

export class MiApartamento extends ApartmentShell {
    static config = {
        width: 20,
        depth: 16,
        wallHeight: 3.0,
        doorHeight: 2.2,
        wallThickness: 0.3,
        hasCeiling: true,
        doorInteractionRadius: 2.0,
        autoOpen: true,       // apertura visual al acercarse
        autoTrigger: true,    // disparo de eventos al acercarse (false = solo con E)
        doorAction: null,     // fallback si la puerta no tiene evento
        doorEvents: [],       // se pueden pasar por options al instanciar
        lighting: { mood: "warm", intensity: 0.8 },
        style: {
            wallType: "plaster", wallColor: "#efeae2",
            accentType: "concrete", accentColor: "#7d828a",
            doorColor: "#6b442a", frameColor: "#f5f2eb",
            floorZones: null   // null = split 4-zonas por defecto
        },
        doors: null           // null = puertas por defecto de la base
    };

    constructor(x, y, options = {}) {
        // 1) Merge config de la subclase + options del usuario
        const cfg = mergeConfig(MiApartamento.config, options);

        // 2) Puertas por defecto (coordenadas LOCALES en metros)
        const w = cfg.width, d = cfg.depth, t = cfg.wallThickness;
        const defaultDoors = [
            { doorKeyId: "entrance", isExterior: true,
              x: w / 2, z: d - t * 0.5, width: 1.2, rotY: 0 }
        ];

        // 3) SIEMPRE pasar el merge completo al padre
        super(x, y, { ...options, ...cfg, doors: cfg.doors ?? defaultDoors });

        // 4) PROPIEDADES PROPIAS. Importante: el constructor NO tiene
        //    engine.THREE — no crear geometrías/materiales aquí.
        this._miEstado = null;
    }
}

// Uso:
// map.place(new MiApartamento(10, 20, {
//     doorEvents: [{ doorKeyId: "entrance", label: "Salir",
//                    action: (shell) => shell.engine.GoToMap("city_m1", 100, 87) }]
// }));
```

Patrón de merge (`mergeConfig` en `config.js`): fusión superficial; objetos se
fusionan recursivamente; **arrays y primitivos se reemplazan**; se ignoran
`undefined`. Por eso las subclases pasan `{ ...options, ...cfg }` al `super()`.

---

## 4. Referencia de `static config`

| Clave | Tipo | Default | Descripción |
|---|---|---|---|
| `width`, `depth` | number (m) | 14 / 10 | Dimensiones exteriores del shell. |
| `wallHeight` | number | 2.75 | Altura de muros. |
| `doorHeight` | number | 2.1 | Altura de puerta (el dintel ocupa hasta `wallHeight`). |
| `wallThickness` | number | 0.3 | Grosor de muros. |
| `hasCeiling` | boolean | false | Techo (algunas subclases lo usan para fade). |
| `doorInteractionRadius` | number | 1.8 | Radio (m) de detección de la puerta más cercana. |
| `autoOpen` | boolean | true | Abre visualmente la puerta cercana al acercarse. |
| `autoTrigger` | boolean | true | Dispara eventos automáticamente al acercarse. `false` = eventos solo manuales (tecla E). |
| `doorAction` | function\|null | null | Fallback: `doorAction(shell, payload)` para puertas sin evento. |
| `doorEvents` | array | [] | Eventos por `doorKeyId` (ver §6). |
| `lighting` | `{ mood, intensity }` | `{ mood: "warm", intensity }` | Iluminación interior. |
| `style` | objeto | ver §3 | `wallType`, `wallColor`, `accentType`, `accentColor`, `doorColor`, `frameColor`, `floorZones`. |
| `doors` | array\|null | null | Puertas por defecto; `null` usa las 5 de la base (entrance + 4 habitaciones). |

Extras usados por subclases concretas (la base los tolera vía `cfg`):
`hasFurnishings`, `wallFadeEnabled`, `wallFadeDistance`, `wallMinOpacity`,
`furnitureScale`, `cols`, `rows`, `seed`, `doorWidth`, `humanHeight`.

`style.floorZones`: `[[x0, y0, x1, y1, tipo, "#hex"], ...]` en coords locales.
Tipos de textura vistos en el repo: `wood`, `concrete`, `carpet`, `porcelain`,
`tile`, `plank`, `checker`, `rug`, `paisley`, `quatrefoil`, `tilesmall`,
`tile_geo`, `plaster`.

---

## 5. Modelo de puerta

```js
{
    doorKeyId: "entrance",  // CLAVE ÚNICA para eventos (obligatoria para eventos)
    isExterior: true,       // puerta principal (cambia el hint y el estilo)
    x: 7,                   // posición LOCAL en metros (eje X del shell)
    z: 9.85,                // posición LOCAL en metros (eje Z del shell)
    width: 1.2,             // se NORMALIZA a 0.85–1.3 (valores fuera de rango se recortan)
    rotY: 0,                // 0 = puerta en muro a lo largo de X (banda z);
                            // PI/2 = puerta en muro a lo largo de Z (banda x)
    open: false,            // estado inicial
    openAngle: 1.45         // ángulo de apertura (rad)
}
```

**Reglas de alineación** (`_buildWalls`):
- `rotY ≈ 0` → la puerta debe estar sobre una **banda horizontal** de muro
  (perimetral sur/norte o partición central horizontal): se evalúa la banda en `z`.
- `rotY ≈ PI/2` → la puerta debe estar sobre una **banda vertical** de muro
  (perimetral este/oeste o partición central vertical): se evalúa la banda en `x`.
- Si no hay muro en esa banda → `console.warn` y la puerta no corta hueco.
- Las puertas por defecto de la base (entrance/room_a/room_b/hall_left/hall_right)
  ya respetan las bandas: úsalas como referencia al diseñar planos nuevos.

**Colisión**: `getCollisionRects()` incluye los muros y las puertas
**cerradas**; una puerta abierta deja pasar. Mantén esa coherencia si
sobrescribe `getCollisionRects`.

---

## 6. Sistema de eventos: `doorEvents`, `doorAction`, `autoTrigger`

### Estructura de un evento

```js
{
    doorKeyId: "entrance",          // a qué puerta se asocia (obligatorio)
    action: (shell) => { ... },     // cuerpo del evento
    label: "Salir del club",        // hint en pantalla ("E: Salir del club")
    once: false,                    // true = se dispara UNA vez por instancia
    autoTrigger: false              // true = dispara al acercarse; false = solo con E
}
```

- `action`, `handler` o `callback`: la base acepta cualquiera de los tres
  (prioridad `action` → `handler` → `callback`).
- Los eventos se indexan en `_doorEventMap` por `doorKeyId`; un evento sin
  `doorKeyId` se ignora al normalizar.
- `setDoorEvent(doorKeyId, def)` permite registrar/reemplazar eventos en
  caliente (útil para hot-reload o lógica dinámica).

### Matriz de disparo (semántica clave)

| `autoTrigger` | Tecla E | Resultado |
|---|---|---|
| `true` (default) | sí | Dispara al **acercarse** Y también manualmente. |
| `false` | sí | Dispara **solo** manualmente (tecla E → `interact()`). |

- `autoOpen` es **independiente**: controla solo la apertura visual de la hoja,
  no el disparo del evento. `autoTrigger:false` + `autoOpen:true` = la puerta
  se abre al acercarse pero el evento solo salta con E (patrón usado en las
  puertas de entrada de CityMap/Villa para evitar teletransportes accidentales).
- `once: true`: la base cuenta `_firedCount` por evento; tras el primer
  disparo el handler queda bloqueado (la puerta sigue abriendo/cerrando con E,
  pero el evento no vuelve a ejecutarse).
- **Fallback**: si la puerta no tiene evento, se usa `doorAction(shell)`
  con las mismas reglas de `autoTrigger`.

### Dónde se define cada cosa

- `doorEvents` en el `static config` de la subclase (default para todos los
  usos) **o** por `options` al instanciar (los arrays se reemplazan, no se
  fusionan) **o** vía `setDoorEvent` en runtime.
- En `CityMap.js`/`Villa.js` los eventos de entrada usan `autoTrigger: false`
  (salida manual con E) — referencia real.

---

## 7. Interacción con el motor

- `interactionDistance`: la mantiene `_stepDoors` (distancia a la puerta más
  cercana vs `doorInteractionRadius`). **No la pongas en `Infinity`**: el motor
  exige distancia finita para seleccionar el objeto interactuable.
- `interact()` (manual, tecla E): abre/cierra `_activeDoor` y dispara su
  evento (respeta `autoTrigger`/`once`). Sobrescribe solo si necesitas
  comportamiento extra y llama a `super.interact()`.
- `getInteractionHint()`: usa `ev.label` del evento activo; si no,
  "Abrir/Cerrar puerta (principal)". Sobrescribe para hints personalizados.
- `interactionKey`: tecla de interacción (default del `WorldObject`, "E").
- `update(engine, delta)`: lógica por frame (llamar a `super.update` si
  sobrescribes). `animate(delta, engine)`: `_stepDoors` + fade de muros
  (`_updateWallTransparency` si la subclase lo define).

---

## 8. Ciclo de vida: render / destroy / GoToMap

Flujo al cambiar de mapa (`GoToMap`):

1. El motor destruye los objetos del mapa anterior (`object.destroy(engine)` →
   `rendered = false`, visuales liberados).
2. Al entrar al mapa nuevo, `renderMapObjects()` **re-renderiza la misma
   instancia** (`render()` de nuevo).

Consecuencias para la subclase:

- `render()` empieza con `if (this.rendered) return;` y **recrea todo**
  (`_pivot`, `_indicator`, materiales, luces) dentro de él.
- `destroy()` (si lo sobrescribes): libera listeners/objetos propios, llama a
  `super.destroy()` y **no dejes arrays en `null`** (regla de oro #3).
- El motor envuelve cada `object.render(this)` en try/catch (loguea el error y
  continúa con `rendered = true`): es una red de seguridad para que un objeto
  roto no tumbe el mapa entero — **no es licencia para render no idempotente**.

---

## 9. Subclases de referencia en el repo

| Clase | Archivo | Notas |
|---|---|---|
| `PlanoApartmentShell` | `Structures/ModernApartmentShell.js` | Plano moderno amueblado (PLAN_W×PLAN_D), fade de muros, 5 puertas. La más completa. |
| `SchoolApartmentShell` | `Maps/OppenWorldMaps/MapTypeDefinitions/School.js` | Escuela: puertas de aula/auditorio/recepción, asientos. |
| `LoungeClubShell` | `Maps/OppenWorldMaps/MapTypeDefinitions/LoungeClubShell.js` | Club nocturno: `doorAction:null`, evento `service`, iluminación por mood. |
| `MedievalApartmentShell` | `Structures/MedievalApartmentShell.js` | Estilo medieval. |
| `ApartmentRooms1` | `Maps/OppenWorldMaps/MapTypeDefinitions/ApartmentRooms1.js` | Varias habitaciones. |
| `PlanoOppenSuperior` | `Maps/OppenWorldMaps/MapTypeDefinitions/PlanoOppenSuperior.js` | Plano superior. |
| `ExampleApartment` | `Maps/OppenWorldMaps/MapTypeDefinitions/ejemplo.js` | **Ejemplo pedagógico**: pasos numerados, sillas interactivas, `destroy` con limpieza de listeners. Ojo: usa `static configpl` y sobrescribe `_buildWalls` (patrón avanzado; la base ya corta vanos sola). |

---

## 10. Checklist de errores comunes

- [ ] ¿Instanciaste `ApartmentShell` directamente? → `TypeError`. Usa subclase.
- [ ] ¿Olvidaste pasar `{ ...options, ...cfg }` al `super()`? → el shell usa
      los defaults de la base y tu config se ignora.
- [ ] ¿Puerta desalineada de la banda de muro? → `console.warn "puerta sin muro
      donde cortar"`, sin hueco. Ajusta `x`/`z`/`rotY` (§5).
- [ ] ¿`width` de puerta fuera de 0.85–1.3? → se recorta sin error visible.
- [ ] ¿Evento sin `doorKeyId`? → se ignora al indexar; nunca dispara.
- [ ] ¿`interactionDistance` infinita? → el motor no selecciona el objeto y el
      evento nunca dispara.
- [ ] ¿`destroy()` deja arrays en `null`? → crash al re-render tras `GoToMap`
      (caso BrickRow). Usa `[]` o `??= []`.
- [ ] ¿Creaste geometrías THREE en el constructor? → no hay `engine.THREE`
      ahí; todo en `render()`.
- [ ] ¿Confundiste `autoOpen` con `autoTrigger`? → `autoOpen` = visual;
      `autoTrigger` = disparo del evento.
- [ ] ¿`once: true` con `autoTrigger: false`? → solo dispara en la primera E;
      las siguientes pulsaciones solo mueven la hoja.
- [ ] ¿Un handler lanza excepción? → el try/catch del motor lo loguea y sigue,
      pero el objeto puede quedar en estado roto: valida tus handlers.

---

## 11. Ejemplo completo: apartamento con puerta de salida manual

```js
export class MiCasa extends ApartmentShell {
    static config = {
        width: 12, depth: 10, wallHeight: 2.8, doorHeight: 2.2,
        wallThickness: 0.25, autoOpen: true, autoTrigger: false,
        lighting: { mood: "warm", intensity: 0.9 },
        doors: null, doorEvents: []
    };

    constructor(x, y, options = {}) {
        const cfg = mergeConfig(MiCasa.config, options);
        const w = cfg.width, d = cfg.depth, t = cfg.wallThickness;
        super(x, y, {
            ...options, ...cfg,
            doors: cfg.doors ?? [
                { doorKeyId: "entrance", isExterior: true,
                  x: w / 2, z: d - t * 0.5, width: 1.2, rotY: 0 }
            ]
        });
    }
}

// Instanciación con evento manual (solo con E):
map.place(new MiCasa(40, 30, {
    doorEvents: [{
        doorKeyId: "entrance",
        label: "Salir de casa",
        autoTrigger: false,          // manual: tecla E
        action: (shell) => shell.engine.GoToMap("city_m1", 100, 87)
    }]
}));
```

---

*Generada junto a la refactorización de `ApartmentShell` a clase abstracta.
Mantén esta guía actualizada al agregar opciones nuevas a la clase base.*