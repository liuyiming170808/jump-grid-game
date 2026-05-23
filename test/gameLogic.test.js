import test from "node:test";
import assert from "node:assert/strict";

import {
  ACTIONS,
  LEVEL_COUNT,
  applyAction,
  canEnterLevel,
  createPlayerState,
  recoverVitals,
  tickVitals,
  unlockAfterWin
} from "../src/gameLogic.js";

test("starts with 10 stamina and 15 health", () => {
  const player = createPlayerState("sprout");

  assert.equal(player.stamina, 10);
  assert.equal(player.health, 15);
  assert.equal(player.spawnLevel, 1);
});

test("actions spend stamina and refuse when stamina is empty", () => {
  const player = createPlayerState("comet");

  const jumped = applyAction(player, ACTIONS.jump);
  assert.equal(jumped.stamina, 9);
  assert.equal(jumped.lastAction, ACTIONS.jump);

  const empty = { ...jumped, stamina: 0 };
  const blocked = applyAction(empty, ACTIONS.attack);
  assert.equal(blocked.stamina, 0);
  assert.equal(blocked.lastAction, ACTIONS.jump);
});

test("stamina exhaustion drains one health per elapsed second", () => {
  const player = { ...createPlayerState("sprout"), stamina: 0, health: 15 };

  const drained = tickVitals(player, 2500);

  assert.equal(drained.health, 12.5);
});

test("recoveries cap stamina at 10 and health at 15", () => {
  const player = { ...createPlayerState("healer"), stamina: 4, health: 8 };

  const recovered = recoverVitals(player, { stamina: 20, health: 20 });

  assert.equal(recovered.stamina, 10);
  assert.equal(recovered.health, 15);
});

test("level access allows completed levels and the next locked level only", () => {
  const progress = { highestUnlocked: 4, completed: [1, 2, 3] };

  assert.equal(canEnterLevel(1, progress), true);
  assert.equal(canEnterLevel(4, progress), true);
  assert.equal(canEnterLevel(5, progress), false);
});

test("winning unlocks the next level up to the 15 level cap", () => {
  const progress = { highestUnlocked: 1, completed: [] };

  const afterFirst = unlockAfterWin(1, progress);
  assert.deepEqual(afterFirst.completed, [1]);
  assert.equal(afterFirst.highestUnlocked, 2);

  const afterFinal = unlockAfterWin(LEVEL_COUNT, {
    highestUnlocked: LEVEL_COUNT,
    completed: Array.from({ length: LEVEL_COUNT - 1 }, (_, i) => i + 1)
  });

  assert.equal(afterFinal.highestUnlocked, LEVEL_COUNT);
  assert.equal(afterFinal.completed.includes(LEVEL_COUNT), true);
});
