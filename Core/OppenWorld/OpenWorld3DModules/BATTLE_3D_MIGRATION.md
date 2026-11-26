# Migración de batalla 3D

## Arquitectura

- `GameEngine3D` crea una única instancia de `BattleSystem3D` y expone `startBattle(party, enemies, options)`.
- `BattleSystem3D` conserva los objetos de personaje y sus `Stats`/`Skills`; crea clones visuales GLB independientes con `renderer.model3d`.
- `BattleCameraController` controla la cámara sin reemplazar el renderer del mundo. Modos: `follow`, `battle`, `cinematic`, `free`.
- Durante el combate se bloquean movimiento, interacciones, actualización de NPC/followers y reloj del mundo. El renderer continúa dibujando el mundo y los clones de combate.
- La arena es opcional: `options.arenaFactory` puede devolver un `THREE.Object3D` o un recurso con `dispose()`.

## Uso

```js
const battle = gameEngine3D.battleSystem;

await gameEngine3D.startBattle(party, enemies, {
  camera: { mode: "battle", distance: 12, pitch: THREE.MathUtils.degToRad(35) },
  onPlayerTurn: ({ actor, skills, targets }) => {
    // Conectar aquí el panel RPG existente.
  },
  onLog: ({ message }) => console.log(message),
  onEnd: ({ result }) => console.log("Resultado:", result)
});

// Desde la UI RPG:
battle.useSkill(activeCharacter, selectedSkill, selectedTarget);
battle.selectTarget(enemy);
battle.setCameraMode("cinematic");
battle.setCameraMode("free");
```

## Contrato de datos

Los combatientes deben conservar la estructura usada por el sistema anterior:

- `Name`, `isEnemy`, `model3d` (ruta GLB o configuración aceptada por `Model3DManager`).
- `Stats.hp`, `Stats.maxHp`, `Stats.strength`, `Stats.speed`.
- `Skills[]`; cada habilidad puede exponer `name`, `skillType`, `numberTargets`, `actualCooldown`, `animationState`, `animationDuration` y `excute(user, target)` (se admite también `execute`).
- `reduceCooldDown()` se invoca al finalizar el turno del combatiente, siguiendo la convención del sistema 2D.

Si no hay habilidades, se agrega un ataque básico de compatibilidad. Si el GLB no incluye un clip solicitado, `Model3DInstance.setState` conserva el fallback a `idle`.

## Eventos

Los callbacks configurables se entregan en `options`: `onStart`, `onTurn`, `onPlayerTurn`, `onAction`, `onDamage`, `onTarget`, `onLog`, `onEnd`, `onClose`, `onMissingModel`. También se despachan eventos `battle3d:*` desde `engine.view`.

## Limitaciones pendientes de validar con los assets del juego

1. Los nombres de clips reales de cada GLB deben mapearse en `character.model3d.animations` (por ejemplo `attack: "Sword_Attack"`, `cast: "Spell_Cast"`).
2. El cálculo de daño delega en `SkillModel.excute/execute`; esta migración no reemplaza fórmulas, resistencias, estados alterados ni reglas no incluidas en el ZIP.
3. La UI de selección de habilidades/objetivos se conecta mediante los callbacks. El sistema 2D usa componentes y canvas que no deben reutilizarse como representación 3D.
4. `arenaFactory` permite añadir una arena, pero no teletransporta el mundo ni hace streaming de mapas; el llamador controla ese recurso.
