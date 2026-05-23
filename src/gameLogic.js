export const LEVEL_COUNT = 15;
export const MAX_STAMINA = 10;
export const MAX_HEALTH = 15;

export const ACTIONS = {
  jump: "jump",
  backflip: "backflip",
  attack: "attack",
  comboAttack: "comboAttack",
  sprint: "sprint",
  crouchWalk: "crouchWalk"
};

export const ACTION_COSTS = {
  [ACTIONS.jump]: 1,
  [ACTIONS.backflip]: 2,
  [ACTIONS.attack]: 1,
  [ACTIONS.comboAttack]: 1.5,
  [ACTIONS.sprint]: 1,
  [ACTIONS.crouchWalk]: 0
};

export const CHARACTERS = [
  {
    id: "sprout",
    name: "弹簧小芽",
    role: "省体力型",
    color: "#20b8a5",
    accent: "#ffb238",
    ability: "跳跃和攻击消耗降低。",
    costMultiplier: { jump: 0.75, attack: 0.75, comboAttack: 0.8 }
  },
  {
    id: "comet",
    name: "彗星旅人",
    role: "远跳型",
    color: "#ef5a5a",
    accent: "#ffe066",
    ability: "后空翻更远。",
    backflipBonus: 0.75
  },
  {
    id: "bolt",
    name: "电光拳手",
    role: "攻击型",
    color: "#5b7cfa",
    accent: "#8ce99a",
    ability: "攻击范围更大。",
    attackBonus: 0.45
  },
  {
    id: "healer",
    name: "星露守护",
    role: "恢复型",
    color: "#f783ac",
    accent: "#b2f2bb",
    ability: "拾取恢复道具时额外恢复生命和体力。",
    recoveryBonus: { stamina: 1, health: 1 }
  },
  {
    id: "steady",
    name: "石靴队长",
    role: "稳定型",
    color: "#7950f2",
    accent: "#ffd43b",
    ability: "蹲下移动更快。",
    crouchSpeedBonus: 0.35
  }
];

export function getCharacter(id) {
  return CHARACTERS.find((character) => character.id === id) || CHARACTERS[0];
}

export function createPlayerState(characterId = CHARACTERS[0].id, spawnLevel = 1) {
  return {
    characterId,
    spawnLevel,
    stamina: MAX_STAMINA,
    health: MAX_HEALTH,
    lastAction: null
  };
}

export function getActionCost(characterId, action) {
  const character = getCharacter(characterId);
  const baseCost = ACTION_COSTS[action] ?? 0;
  const multiplier = character.costMultiplier?.[action] ?? 1;
  return Number((baseCost * multiplier).toFixed(2));
}

export function applyAction(player, action) {
  const cost = getActionCost(player.characterId, action);
  if (cost > 0 && player.stamina < cost) {
    return player;
  }

  return {
    ...player,
    stamina: clamp(player.stamina - cost, 0, MAX_STAMINA),
    lastAction: action
  };
}

export function tickVitals(player, elapsedMs) {
  if (player.stamina > 0 || elapsedMs <= 0) {
    return player;
  }

  return {
    ...player,
    health: clamp(player.health - elapsedMs / 1000, 0, MAX_HEALTH)
  };
}

export function damagePlayer(player, amount) {
  return {
    ...player,
    health: clamp(player.health - amount, 0, MAX_HEALTH)
  };
}

export function recoverVitals(player, recovery) {
  const character = getCharacter(player.characterId);
  const bonus = character.recoveryBonus || {};

  return {
    ...player,
    stamina: clamp(player.stamina + (recovery.stamina || 0) + (bonus.stamina || 0), 0, MAX_STAMINA),
    health: clamp(player.health + (recovery.health || 0) + (bonus.health || 0), 0, MAX_HEALTH)
  };
}

export function canEnterLevel(levelNumber, progress) {
  if (levelNumber < 1 || levelNumber > LEVEL_COUNT) {
    return false;
  }
  if (progress.completed.includes(levelNumber)) {
    return true;
  }
  return levelNumber <= progress.highestUnlocked;
}

export function unlockAfterWin(levelNumber, progress) {
  const completed = progress.completed.includes(levelNumber)
    ? [...progress.completed]
    : [...progress.completed, levelNumber].sort((a, b) => a - b);
  const highestUnlocked = Math.min(
    LEVEL_COUNT,
    Math.max(progress.highestUnlocked, levelNumber + 1)
  );

  return { completed, highestUnlocked };
}

export function normalizeProgress(progress) {
  const completed = Array.isArray(progress?.completed)
    ? progress.completed.filter((level) => Number.isInteger(level) && level >= 1 && level <= LEVEL_COUNT)
    : [];
  const highestUnlocked = clamp(
    Number.isInteger(progress?.highestUnlocked) ? progress.highestUnlocked : 1,
    1,
    LEVEL_COUNT
  );

  return {
    completed: [...new Set(completed)].sort((a, b) => a - b),
    highestUnlocked
  };
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
