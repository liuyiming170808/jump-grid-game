export const LEVEL_COUNT = 16;
export const MAX_STAMINA = 15;
export const MAX_HEALTH = 15;

export const ACTIONS = {
  jump: "jump",
  diagonalJump: "diagonalJump",
  crashJump: "crashJump",
  backflip: "backflip",
  attack: "attack",
  comboAttack: "comboAttack",
  ultimate: "ultimate",
  sprint: "sprint",
  crouchWalk: "crouchWalk"
};

export const ACTION_COSTS = {
  [ACTIONS.jump]: 1,
  [ACTIONS.diagonalJump]: 4,
  [ACTIONS.crashJump]: 15,
  [ACTIONS.backflip]: 2,
  [ACTIONS.attack]: 2,
  [ACTIONS.comboAttack]: 2,
  [ACTIONS.ultimate]: 7,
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
    ability: "手感轻快，适合熟悉关卡。"
  },
  {
    id: "bolt",
    name: "电光拳手",
    role: "攻击型",
    color: "#5b7cfa",
    accent: "#8ce99a",
    ability: "贴地攻击动作更利落。"
  },
  {
    id: "swift",
    name: "疾风双刃",
    role: "高速攻击型",
    color: "#228be6",
    accent: "#ffec99",
    ability: "移动速度比普通角色快 40%，攻击伤害翻倍，但只有 10 点体力和 15 点生命。",
    maxStamina: 10,
    maxHealth: 15,
    speedMultiplier: 1.4,
    attackDamageMultiplier: 2
  },
  {
    id: "mender",
    name: "回气铃兰",
    role: "回气型",
    color: "#12b886",
    accent: "#74c0fc",
    ability: "每 2 秒缓慢恢复 1 点体力。",
    staminaRegen: { intervalMs: 2000, amount: 1 }
  },
  {
    id: "lotus",
    name: "暖心莲华",
    role: "回血型",
    color: "#e64980",
    accent: "#b2f2bb",
    ability: "每 1 秒恢复 1 点生命。",
    healthRegen: { intervalMs: 1000, amount: 1 }
  },
  {
    id: "nova",
    name: "星爆术士",
    role: "大招型",
    color: "#f76707",
    accent: "#91a7ff",
    ability: "每关可消耗 7 点体力释放一次大招。周围两格内所有怪受到 7 点伤害。",
    ultimate: { damage: 7, radiusCells: 2 }
  },
  {
    id: "titan",
    name: "重锤山岚",
    role: "重击型",
    color: "#7048e8",
    accent: "#ffd43b",
    ability: "体力和生命都是 20。按 Enter 向上跃迁 3 格，落地时对周围两格内怪物总共造成 7 点伤害，消耗 15 体力和 10 生命。",
    maxStamina: 20,
    maxHealth: 20,
    crashJump: { staminaCost: 15, healthCost: 10, damage: 7, radiusCells: 2 }
  }
];

export function getCharacter(id) {
  return CHARACTERS.find((character) => character.id === id) || CHARACTERS[0];
}

export function createPlayerState(characterId = CHARACTERS[0].id, spawnLevel = 1) {
  const character = getCharacter(characterId);
  const maxStamina = character.maxStamina || MAX_STAMINA;
  const maxHealth = character.maxHealth || MAX_HEALTH;
  return {
    characterId,
    spawnLevel,
    stamina: maxStamina,
    maxStamina,
    health: maxHealth,
    maxHealth,
    ultimateUsed: false,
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
    stamina: clamp(player.stamina - cost, 0, player.maxStamina || MAX_STAMINA),
    lastAction: action
  };
}

export function tickVitals(player, elapsedMs) {
  if (player.stamina > 0 || elapsedMs <= 0) {
    return player;
  }

  return {
    ...player,
    health: clamp(player.health - elapsedMs / 1000, 0, player.maxHealth || MAX_HEALTH)
  };
}

export function damagePlayer(player, amount) {
  return {
    ...player,
    health: clamp(player.health - amount, 0, player.maxHealth || MAX_HEALTH)
  };
}

export function recoverVitals(player, recovery) {
  const character = getCharacter(player.characterId);
  const bonus = character.recoveryBonus || {};
  const maxStamina = Math.max(recovery.maxStamina || 0, player.maxStamina || MAX_STAMINA);
  const stamina = recovery.staminaTo ?? player.stamina + (recovery.stamina || 0) + (bonus.stamina || 0);
  const maxHealth = player.maxHealth || MAX_HEALTH;
  const health = recovery.healthTo ?? player.health + (recovery.health || 0) + (bonus.health || 0);

  return {
    ...player,
    maxStamina,
    stamina: clamp(stamina, 0, maxStamina),
    health: clamp(health, 0, maxHealth)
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

  return { ...progress, completed, highestUnlocked, lastPlayedLevel: levelNumber };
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
  const lastPlayedLevel = clamp(
    Number.isInteger(progress?.lastPlayedLevel) ? progress.lastPlayedLevel : 1,
    1,
    LEVEL_COUNT
  );

  return {
    completed: [...new Set(completed)].sort((a, b) => a - b),
    highestUnlocked,
    lastPlayedLevel
  };
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
