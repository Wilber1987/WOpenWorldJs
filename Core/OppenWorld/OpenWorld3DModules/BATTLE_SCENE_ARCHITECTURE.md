# Battle Scene independiente

El combate ya no comparte `renderer.scene` con el mundo abierto. `BattleSystem3D` posee una `THREE.Scene` y una `PerspectiveCamera` propias. El `WebGLRenderer` y la caché GLB se reutilizan, pero el render loop dibuja una sola escena por frame:

- Exploración: `renderer.render()` dibuja `renderer.scene` y actualiza el mundo.
- Combate: `battleSystem.update(dt)` y `renderer.renderScene(battleSystem.scene, battleSystem.camera.camera)`; no se actualiza ni se renderiza el mundo.

La escena del mundo permanece intacta en memoria. No se ocultan ni se reubican sus modelos.

## Escenario de combate

Orden de prioridad al iniciar una batalla:

1. `options.map`: id registrado, ruta `.glb/.gltf`, `Object3D` o factory.
2. `options.gameMap`: un `GameMap`. **Por defecto `engine.currentMap`**, es decir, el mapa donde está el jugador. Se clonan el terreno (`renderer.worldGroup`) y el `visual` de cada objeto del mapa (se comparte geometría/materiales con el mundo; nunca se hace `dispose` de ellos). El mapa debe estar cargado con `GoToMap`.
3. Mapa por defecto registrado con `setDefaultBattleMap()`.
4. Arena neutral (plano): solo si no hay ningún mapa.

El combate ocurre **donde está el jugador**, desplazado a una zona libre de objetos bloqueantes. `options.x / options.z` fuerzan un centro manual; `options.useGameMap = false` desactiva el uso de `currentMap`.

## Sobrescribir por ruta GLB/GLTF

```js
await gameEngine3D.startBattle(party, enemies, {
  map: "Media/Maps/Battle/FactoryArena.glb"
});
```

La escena GLB se carga mediante `Model3DManager` y se clona para esta batalla.

## Registrar mapas reutilizables

Se puede registrar un `THREE.Object3D` o una función que lo construya. Se recomienda usar una función para obtener una instancia nueva por batalla:

```js
gameEngine3D.registerBattleMap("factory", async ({ THREE }) => {
  const root = new THREE.Group();
  // Agregar aquí suelo, paredes, luces decorativas y obstáculos.
  return root;
});

// Mapa registrado para un encuentro específico:
await gameEngine3D.startBattle(party, enemies, { map: "factory" });

// O establecerlo como mapa base:
gameEngine3D.setDefaultBattleMap("factory");
await gameEngine3D.startBattle(party, enemies);
```

## Contrato de mapas

- El mapa debe ser un `THREE.Object3D` (por ejemplo `Group` o `Scene`).
- Su origen debe estar cerca del centro del campo de batalla; los combatientes se colocan en coordenadas locales alrededor de (0, 0, 0).
- Las funciones factory deben devolver una instancia nueva, no una instancia que siga montada en otra escena.
- Los recursos de mapas GLB registrados como factory son propiedad del factory; la escena solo los desmonta. No se destruyen geometrías/materiales compartidos al cerrar.
- Un ID no registrado genera un error explícito. Una ruta `.glb`/`.gltf` se carga automáticamente.

## Cámara

`BattleCameraController` mantiene su propia cámara. La cámara del mundo no se modifica.

Presets (botones arriba a la derecha o teclas 1/2/3): `third` (tercera persona, detrás del combatiente activo), `isometric` y `topdown` (cenital). Un preset **no fija** la cámara: la lleva a una pose inicial con una transición suave. Después el usuario puede rotar (clic derecho / flechas / Z-C), inclinar (arrastrar / R-F) y hacer zoom (rueda / +-) libremente. En `third`, mientras el usuario no toque la cámara, esta acompaña al combatiente activo en cada turno.

`setCameraPreset(name)` aplica un preset; `setCameraMode()` sigue aceptando los nombres antiguos (`follow`→`third`, `battle`/`cinematic`→`isometric`).

## Animaciones de habilidad

El clip se toma de `skill.animationState ?? skill.Animation3DName ?? "attack"`. `MELE`: corre hasta el objetivo (`walk`), anima el ataque una sola vez, el daño se aplica a mitad del clip (`skill.hitTime`, 0.5 por defecto) y vuelve corriendo a su posición. `LONG_RANGE`: solo anima el ataque en su sitio.

## Muerte

Al llegar a 0 de hp el combatiente reproduce `death` una sola vez y se queda en el suelo. Al cerrar la batalla los aliados caídos quedan con `state = "death"` en el mapa (`engine.syncDeathStates()`), visibles y tumbados; si el líder está caído no puede moverse. Si `Stats.hp` vuelve a ser > 0, el estado se limpia solo.
