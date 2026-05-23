import test from "node:test";
import assert from "node:assert/strict";

import {
  ACTIONS,
  CHARACTERS,
  LEVEL_COUNT,
  applyAction,
  canEnterLevel,
  createPlayerState,
  damagePlayer,
  normalizeProgress,
  recoverVitals,
  tickVitals,
  unlockAfterWin
} from "../src/gameLogic.js";

test("starts with 15 stamina and 15 health", () => {
  const player = createPlayerState("sprout");

  assert.equal(player.stamina, 15);
  assert.equal(player.health, 15);
  assert.equal(player.spawnLevel, 1);
});

test("actions spend stamina and refuse when stamina is empty", () => {
  const player = createPlayerState("sprout");

  const jumped = applyAction(player, ACTIONS.jump);
  assert.equal(jumped.stamina, 14);
  assert.equal(jumped.lastAction, ACTIONS.jump);

  const attacked = applyAction(jumped, ACTIONS.attack);
  assert.equal(attacked.stamina, 12);
  assert.equal(attacked.lastAction, ACTIONS.attack);

  const diagonal = applyAction(attacked, ACTIONS.diagonalJump);
  assert.equal(diagonal.stamina, 8);
  assert.equal(diagonal.lastAction, ACTIONS.diagonalJump);

  const ultimate = applyAction(diagonal, ACTIONS.ultimate);
  assert.equal(ultimate.stamina, 1);
  assert.equal(ultimate.lastAction, ACTIONS.ultimate);

  const empty = { ...ultimate, stamina: 0 };
  const blocked = applyAction(empty, ACTIONS.attack);
  assert.equal(blocked.stamina, 0);
  assert.equal(blocked.lastAction, ACTIONS.ultimate);
});

test("stamina exhaustion drains one health per elapsed second", () => {
  const player = { ...createPlayerState("sprout"), stamina: 0, health: 15 };

  const drained = tickVitals(player, 2500);

  assert.equal(drained.health, 12.5);
});

test("recoveries cap stamina at 15 and health at 15", () => {
  const player = { ...createPlayerState("mender"), stamina: 4, health: 8 };

  const recovered = recoverVitals(player, { stamina: 20, health: 20 });

  assert.equal(recovered.stamina, 15);
  assert.equal(recovered.health, 15);
});

test("diamond recovery raises the level stamina cap to 20", () => {
  const player = { ...createPlayerState("nova"), stamina: 2 };

  const recovered = recoverVitals(player, { maxStamina: 20, staminaTo: 20 });

  assert.equal(recovered.maxStamina, 20);
  assert.equal(recovered.stamina, 20);
});

test("titan starts with 20 stamina and 20 health", () => {
  const player = createPlayerState("titan");

  assert.equal(player.maxStamina, 20);
  assert.equal(player.stamina, 20);
  assert.equal(player.maxHealth, 20);
  assert.equal(player.health, 20);

  const damaged = damagePlayer(player, 3);
  assert.equal(damaged.health, 17);
});

test("heart recovery can restore a character to full health", () => {
  const player = { ...createPlayerState("titan"), health: 6 };

  const recovered = recoverVitals(player, { healthTo: Infinity });

  assert.equal(recovered.health, 20);
});

test("lotus character regenerates one health every second", () => {
  const lotus = CHARACTERS.find((character) => character.id === "lotus");

  assert.equal(lotus.healthRegen.intervalMs, 1000);
  assert.equal(lotus.healthRegen.amount, 1);
});

test("swift character trades low stamina for speed and double damage", () => {
  const swift = CHARACTERS.find((character) => character.id === "swift");
  const player = createPlayerState("swift");

  assert.equal(player.maxStamina, 10);
  assert.equal(player.stamina, 10);
  assert.equal(player.maxHealth, 15);
  assert.equal(player.health, 15);
  assert.equal(swift.speedMultiplier, 1.4);
  assert.equal(swift.attackDamageMultiplier, 2);
});

test("level access allows completed levels and the next locked level only", () => {
  const progress = { highestUnlocked: 4, completed: [1, 2, 3] };

  assert.equal(canEnterLevel(1, progress), true);
  assert.equal(canEnterLevel(4, progress), true);
  assert.equal(canEnterLevel(5, progress), false);
});

test("winning unlocks the next level up to the 16 level cap", () => {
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

test("progress keeps the last played level separate from highest unlocked", () => {
  const progress = normalizeProgress({
    highestUnlocked: 16,
    completed: [1, 2, 3],
    lastPlayedLevel: 5
  });

  assert.equal(progress.highestUnlocked, 16);
  assert.equal(progress.lastPlayedLevel, 5);
});

test("old progress without last played level does not default to the final unlock", () => {
  const progress = normalizeProgress({
    highestUnlocked: 16,
    completed: [1, 2, 3]
  });

  assert.equal(progress.highestUnlocked, 16);
  assert.equal(progress.lastPlayedLevel, 1);
});
