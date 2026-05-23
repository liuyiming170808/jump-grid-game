import {
  ACTIONS,
  CHARACTERS,
  LEVEL_COUNT,
  MAX_HEALTH,
  MAX_STAMINA,
  applyAction,
  canEnterLevel,
  createPlayerState,
  damagePlayer,
  getActionCost,
  getCharacter,
  normalizeProgress,
  recoverVitals,
  tickVitals,
  unlockAfterWin
} from "./gameLogic.js?v=20260523-1";

const STORAGE_KEY = "jump-grid-progress-v1";
const MAX_CHARACTER_SWITCHES_PER_LEVEL = 3;
const CLONE_LIMIT = 20;
const CLONE_SUMMON_MODES = ["both", "health", "stamina"];
const CLONE_SUMMON_LABELS = {
  both: "体+命",
  health: "生命",
  stamina: "体力"
};
const canvas = document.querySelector("#gameCanvas");
const ctx = canvas.getContext("2d");
const keys = new Set();

const els = {
  homeView: document.querySelector("#homeView"),
  characterView: document.querySelector("#characterView"),
  gameView: document.querySelector("#gameView"),
  startButton: document.querySelector("#startButton"),
  tutorialButton: document.querySelector("#tutorialButton"),
  levelButton: document.querySelector("#levelButton"),
  helpButton: document.querySelector("#helpButton"),
  backHomeButton: document.querySelector("#backHomeButton"),
  characterGrid: document.querySelector("#characterGrid"),
  switchCharacterButton: document.querySelector("#switchCharacterButton"),
  levelDialog: document.querySelector("#levelDialog"),
  closeLevelsButton: document.querySelector("#closeLevelsButton"),
  helpDialog: document.querySelector("#helpDialog"),
  closeHelpButton: document.querySelector("#closeHelpButton"),
  levelGrid: document.querySelector("#levelGrid"),
  openLevelsButton: document.querySelector("#openLevelsButton"),
  restartButton: document.querySelector("#restartButton"),
  summonCloneButton: document.querySelector("#summonCloneButton"),
  shareCloneHealthButton: document.querySelector("#shareCloneHealthButton"),
  absorbClonesButton: document.querySelector("#absorbClonesButton"),
  playerOnlyPauseButton: document.querySelector("#playerOnlyPauseButton"),
  artDialog: document.querySelector("#artDialog"),
  closeArtButton: document.querySelector("#closeArtButton"),
  artTitle: document.querySelector("#artTitle"),
  artPreview: document.querySelector("#artPreview"),
  artCaption: document.querySelector("#artCaption"),
  messageDialog: document.querySelector("#messageDialog"),
  messageTitle: document.querySelector("#messageTitle"),
  messageText: document.querySelector("#messageText"),
  messagePrimary: document.querySelector("#messagePrimary"),
  messageSecondary: document.querySelector("#messageSecondary"),
  levelName: document.querySelector("#levelName"),
  characterName: document.querySelector("#characterName"),
  staminaBar: document.querySelector("#staminaBar"),
  staminaText: document.querySelector("#staminaText"),
  healthBar: document.querySelector("#healthBar"),
  healthText: document.querySelector("#healthText"),
  cloneDamageBar: document.querySelector("#cloneDamageBar"),
  cloneDamageText: document.querySelector("#cloneDamageText")
};

const game = {
  view: "home",
  progress: loadProgress(),
  tutorialMode: false,
  selectedCharacterId: CHARACTERS[0].id,
  levelNumber: 1,
  level: null,
  player: null,
  playerBody: null,
  jumpCount: 0,
  boss: null,
  finalBoss: null,
  finalFlagReady: false,
  enemies: [],
  cannons: [],
  cannonballs: [],
  clones: [],
  obstacles: [],
  pickups: [],
  teleporters: [],
  elevators: [],
  attackUntil: 0,
  ultimateUntil: 0,
  crashUntil: 0,
  pendingCrash: null,
  diagonalJumpArmed: false,
  lastAttackAt: -Infinity,
  lastOptionTapAt: -Infinity,
  lastRightTapAt: -Infinity,
  sprintUntil: 0,
  lastJumpAt: -Infinity,
  lastRegenAt: 0,
  lastHealthRegenAt: 0,
  pointerControl: {
    mode: "normal",
    active: false,
    startX: 0,
    startY: 0,
    lastX: null,
    lastMoveAt: 0,
    downAt: 0,
    lastDeleteAt: -Infinity,
    moved: false,
    direction: 0
  },
  hurtEffectUntil: 0,
  hurtFlashUntil: 0,
  lastDamageAmount: 0,
  damageCooldownUntil: 0,
  messageOpen: false,
  playerOnlyPause: false,
  characterSelectMode: "start",
  characterSwitchesThisLevel: 0,
  cloneSummonModeIndex: 0,
  possessedCannon: null,
  lastEnterAt: -Infinity,
  cannonAimDir: 1,
  lastFrameAt: 0
};

function loadProgress() {
  try {
    return normalizeProgress(JSON.parse(localStorage.getItem(STORAGE_KEY)));
  } catch {
    return normalizeProgress(null);
  }
}

function saveProgress() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(game.progress));
}

function getStartLevel() {
  const lastPlayedLevel = game.progress.lastPlayedLevel || game.progress.highestUnlocked;
  return canEnterLevel(lastPlayedLevel, game.progress) ? lastPlayedLevel : game.progress.highestUnlocked;
}

function resetInputState() {
  keys.clear();
  game.lastRightTapAt = -Infinity;
  game.lastOptionTapAt = -Infinity;
  game.sprintUntil = 0;
  game.diagonalJumpArmed = false;
  game.pointerControl.active = false;
  game.pointerControl.direction = 0;
  game.pointerControl.lastX = null;
  game.pointerControl.lastMoveAt = 0;
}

function pointerModeAllowsGameInput(clientX, clientY) {
  if (game.pointerControl.mode === "off") {
    return false;
  }
  if (game.pointerControl.mode === "keyboard") {
    return false;
  }
  if (game.pointerControl.mode !== "near") {
    return true;
  }
  const point = canvasPointToWorld(clientX, clientY);
  const body = game.playerBody;
  if (!body) {
    return false;
  }
  const centerX = body.x + body.w / 2;
  const centerY = body.y + body.h / 2;
  return Math.hypot(point.x - centerX, point.y - centerY) <= 95;
}

function getPointerSpeedMultiplier() {
  return game.pointerControl.mode === "near" ? 0.42 : 0.3;
}

function cyclePointerMode() {
  const now = performance.now();
  const doublePress = now - game.pointerControl.lastDeleteAt < 320;
  game.pointerControl.lastDeleteAt = now;
  game.pointerControl.direction = 0;
  game.pointerControl.active = false;

  if (doublePress) {
    game.pointerControl.mode = game.pointerControl.mode === "near" ? "normal" : "near";
    return;
  }
  game.pointerControl.mode = game.pointerControl.mode === "off" ? "normal" : "off";
}

function toggleKeyboardOnlyMode() {
  game.pointerControl.direction = 0;
  game.pointerControl.active = false;
  game.pointerControl.lastX = null;
  game.pointerControl.mode = game.pointerControl.mode === "keyboard" ? "normal" : "keyboard";
}

function setView(view) {
  game.view = view;
  els.homeView.classList.toggle("hidden", view !== "home");
  els.characterView.classList.toggle("hidden", view !== "characters");
  els.gameView.classList.toggle("hidden", view !== "game");
}

function openCharacterSelect(mode = "start") {
  if (mode === "switch" && game.characterSwitchesThisLevel >= MAX_CHARACTER_SWITCHES_PER_LEVEL) {
    return;
  }
  game.characterSelectMode = mode;
  renderCharacters();
  setView("characters");
}

function updateSwitchCharacterButton() {
  const remaining = Math.max(0, MAX_CHARACTER_SWITCHES_PER_LEVEL - game.characterSwitchesThisLevel);
  els.switchCharacterButton.disabled = remaining <= 0;
  els.switchCharacterButton.textContent = remaining <= 0 ? "已用完" : `角色 ${remaining}`;
}

function updatePlayerOnlyPauseButton() {
  els.playerOnlyPauseButton.textContent = game.playerOnlyPause ? "恢复全局" : "只动我";
}

function togglePlayerOnlyPause() {
  game.playerOnlyPause = !game.playerOnlyPause;
  updatePlayerOnlyPauseButton();
}

function getLivingClones() {
  return game.clones.filter((clone) => clone.alive);
}

function getLivingCloneCount() {
  return getLivingClones().length;
}

function canSummonClone() {
  if (!game.playerBody || !game.player) {
    return false;
  }
  if (game.levelNumber !== 16 && getLivingCloneCount() >= CLONE_LIMIT) {
    return false;
  }
  const cost = getCloneSummonCost();
  return game.player.stamina >= cost.stamina && game.player.health >= cost.health;
}

function updateSummonCloneButton() {
  const livingCount = getLivingCloneCount();
  const atLimit = game.levelNumber !== 16 && livingCount >= CLONE_LIMIT;
  els.summonCloneButton.disabled = !canSummonClone();
  els.summonCloneButton.textContent = atLimit ? "分身满" : `分身 ${livingCount} ${getCloneSummonLabel()}`;
}

function getCloneMissingHealth() {
  return getLivingClones()
    .reduce((total, clone) => total + Math.max(0, clone.maxHealth - clone.health), 0);
}

function updateCloneDamageHud() {
  const livingClones = getLivingClones();
  const missing = getCloneMissingHealth();
  const maxMissing = livingClones.reduce((total, clone) => total + clone.maxHealth, 0);
  const ratio = maxMissing > 0 ? Math.min(1, missing / maxMissing) : 0;
  els.cloneDamageBar.style.width = `${ratio * 100}%`;
  els.cloneDamageText.textContent = `缺 ${formatAmount(missing)}`;
}

function formatAmount(amount) {
  return Number.isInteger(amount) ? `${amount}` : amount.toFixed(1);
}

function getCloneSummonMode() {
  return CLONE_SUMMON_MODES[game.cloneSummonModeIndex % CLONE_SUMMON_MODES.length];
}

function getCloneSummonLabel() {
  return CLONE_SUMMON_LABELS[getCloneSummonMode()];
}

function getCloneSummonCost() {
  const mode = getCloneSummonMode();
  if (mode === "health") {
    return { stamina: 0, health: 3 };
  }
  if (mode === "stamina") {
    return { stamina: 3, health: 0 };
  }
  return { stamina: 3, health: 3 };
}

function cycleCloneSummonMode() {
  game.cloneSummonModeIndex = (game.cloneSummonModeIndex + 1) % CLONE_SUMMON_MODES.length;
  updateSummonCloneButton();
}

function shareHealthWithClones() {
  if (!game.player || game.player.health <= 1) {
    return false;
  }
  const injuredClones = game.clones
    .filter((clone) => clone.alive && clone.health < clone.maxHealth)
    .sort((a, b) => (a.health / a.maxHealth) - (b.health / b.maxHealth));
  if (injuredClones.length === 0) {
    return false;
  }

  let available = game.player.health - 1;
  let shared = 0;
  for (const clone of injuredClones) {
    if (available <= 0) {
      break;
    }
    const missing = clone.maxHealth - clone.health;
    const amount = Math.min(missing, available);
    clone.health = Math.min(clone.maxHealth, clone.health + amount);
    available -= amount;
    shared += amount;
  }
  if (shared <= 0) {
    return false;
  }
  game.player = {
    ...game.player,
    health: Math.max(1, game.player.health - shared),
    lastAction: "shareHealthWithClones"
  };
  updateHud();
  return true;
}

function absorbClonesForHealth() {
  if (!game.player) {
    return false;
  }
  const livingClones = getLivingClones();
  if (livingClones.length === 0) {
    return false;
  }
  const recoveredHealth = livingClones.reduce((total, clone) => total + Math.max(0, clone.health), 0);
  game.clones = [];
  game.player = {
    ...game.player,
    health: Math.min(game.player.maxHealth || MAX_HEALTH, game.player.health + recoveredHealth),
    lastAction: "absorbClonesForHealth"
  };
  updateHud();
  return true;
}

function renderCharacters() {
  els.characterGrid.innerHTML = "";
  for (const character of CHARACTERS) {
    const card = document.createElement("article");
    card.className = "character-card";
    card.style.setProperty("--body-color", character.color);
    card.style.setProperty("--accent-color", character.accent);
    card.innerHTML = `
      <div class="portrait" aria-label="${character.name} 角色图"></div>
      <h3>${character.name}</h3>
      <strong>${character.role}</strong>
      <p>${character.ability}</p>
      <button class="primary-button" data-play="${character.id}">
        ${game.characterSelectMode === "switch" ? "切换角色" : "选择出发"}
      </button>
      <button class="secondary-button" data-art="${character.id}">展示图</button>
    `;
    els.characterGrid.append(card);
  }
}

function renderLevels() {
  els.levelGrid.innerHTML = "";
  for (let level = 1; level <= LEVEL_COUNT; level += 1) {
    const unlocked = canEnterLevel(level, game.progress);
    const done = game.progress.completed.includes(level);
    const button = document.createElement("button");
    button.className = `level-card ${done ? "done" : ""} ${unlocked ? "" : "locked"}`;
    button.disabled = !unlocked;
    button.innerHTML = `<span>第 ${level} 关</span><br><small>${done ? "已通关" : unlocked ? "可挑战" : "未解锁"}</small>`;
    button.addEventListener("click", () => {
      els.levelDialog.close();
      startLevel(level);
    });
    els.levelGrid.append(button);
  }
}

function openLevelDialog() {
  renderLevels();
  if (!els.levelDialog.open) {
    els.levelDialog.showModal();
  }
}

function openArt(characterId) {
  const character = getCharacter(characterId);
  els.artTitle.textContent = character.name;
  els.artPreview.innerHTML = `<div class="stage"></div><div class="big-character"></div>`;
  els.artPreview.style.setProperty("--body-color", character.color);
  els.artPreview.style.setProperty("--accent-color", character.accent);
  els.artCaption.textContent = `${character.role}：${character.ability}`;
  els.artDialog.showModal();
}

function createLevel(levelNumber) {
  const rows = 18 + levelNumber * 2;
  const columns = 10;
  const platforms = [
    { x: 0, row: 0, w: 3, type: "solid" },
    { x: 7, row: 1, w: 2, type: "solid" }
  ];

  for (let row = 2; row < rows - 2; row += 2) {
    const drift = (row * 3 + levelNumber) % 7;
    const width = row % 6 === 0 ? 2 : 3;
    const type = levelNumber >= 4 && row % 8 === 0 ? "timed" : row % 10 === 2 ? "conveyor" : "solid";
    const platform = {
      x: Math.min(drift, columns - width),
      row,
      w: width,
      type,
      dir: row % 4 === 0 ? -1 : 1,
      period: Math.max(1800, 3600 - levelNumber * 120),
      phase: row * 0.35
    };
    platforms.push(platform);
    const walkWidth = row % 6 === 0 ? 3 : 2;
    const walkX = platform.x + platform.w + walkWidth <= columns
      ? platform.x + platform.w
      : Math.max(0, platform.x - walkWidth);
    platforms.push({
      x: walkX,
      row,
      w: walkWidth,
      type: type === "timed" ? "solid" : type,
      dir: walkX < platform.x ? 1 : platform.dir
    });
    if (levelNumber >= 3 && row % 10 === 2) {
      const bridgeWidth = 2;
      const bridgeX = walkX + walkWidth + bridgeWidth <= columns
        ? walkX + walkWidth
        : Math.max(0, platform.x - bridgeWidth);
      platforms.push({
        x: bridgeX,
        row,
        w: bridgeWidth,
        type: "conveyor",
        dir: bridgeX < platform.x ? 1 : -1
      });
    }
  }

  const enemies = Array.from({ length: Math.min(1 + Math.floor(levelNumber / 3), 5) }, (_, index) => {
    const platform = platforms[3 + index * 2] || platforms[platforms.length - 2];
    return {
      x: platform.x + platform.w / 2,
      row: platform.row,
      minX: platform.x,
      maxX: platform.x + platform.w - 0.5,
      dir: index % 2 === 0 ? 1 : -1,
      health: 2,
      alive: true
    };
  });

  const cannons = levelNumber >= 5 && levelNumber <= 15
    ? Array.from({ length: Math.min(1 + Math.floor((levelNumber - 5) / 5), 3) }, (_, index) => {
        const platform = platforms[6 + index * 8] || platforms[platforms.length - 3];
        return {
          x: platform.x + Math.min(platform.w - 0.8, 0.75 + index * 0.35),
          row: platform.row,
          health: 2,
          alive: true,
          possessed: false,
          lastShotAt: 0,
          lastHitAt: -Infinity,
          dir: index % 2 === 0 ? -1 : 1
        };
      })
    : [];

  const obstacles = Array.from({ length: Math.min(1 + Math.floor(levelNumber / 4), 4) }, (_, index) => {
    const platform = platforms[4 + index * 3] || platforms[platforms.length - 3];
    return {
      x: platform.x + platform.w - 0.75,
      row: platform.row + 0.5,
      broken: false
    };
  });

  const occupiedPickupCells = new Set();
  const reservePickupCell = (x, row) => {
    const key = `${Math.round(x * 2) / 2}:${row}`;
    if (occupiedPickupCells.has(key)) {
      return false;
    }
    occupiedPickupCells.add(key);
    return true;
  };
  const pickupOnPlatform = (platform, desiredX, options = {}) => {
    const minX = platform.x + 0.7;
    const maxX = platform.x + platform.w - 0.7;
    const offsets = [0, 0.55, -0.55, 1.1, -1.1, 1.65, -1.65];
    for (const offset of offsets) {
      const x = Math.min(maxX, Math.max(minX, desiredX + offset));
      const row = platform.row + 1;
      if (reservePickupCell(x, row)) {
        return { x, row, used: false, ...options };
      }
    }
    return null;
  };

  const pickups = Array.from({ length: 3 }, (_, index) => {
    const platform = platforms[2 + index * Math.max(2, Math.floor(platforms.length / 4))] || platforms[index + 2];
    return pickupOnPlatform(platform, platform.x + 0.8, {
      recovery: index === 1 ? { stamina: 3, health: 2 } : { stamina: 2, health: 1 }
    });
  }).filter(Boolean);

  const spreadRows = [];
  const specialPlatforms = platforms
    .filter((platform) => platform.row >= 2 && platform.type !== "timed")
    .sort((a, b) => a.row - b.row);
  const platformNearHeight = (heightRatio) => {
    const targetRow = rows * heightRatio;
    const minGap = Math.max(4, Math.floor(rows / 5));
    const withGap = specialPlatforms
      .map((platform) => ({ platform, distance: Math.abs(platform.row - targetRow) }))
      .filter(({ platform }) => spreadRows.every((row) => Math.abs(platform.row - row) >= minGap))
      .sort((a, b) => a.distance - b.distance)[0]?.platform;
    const fallback = specialPlatforms
      .map((platform) => ({ platform, distance: Math.abs(platform.row - targetRow) }))
      .filter(({ platform }) => !spreadRows.includes(platform.row))
      .sort((a, b) => a.distance - b.distance)[0]?.platform;
    const platform = withGap || fallback || specialPlatforms[specialPlatforms.length - 1];
    if (platform) {
      spreadRows.push(platform.row);
    }
    return platform;
  };
  for (const heightRatio of [0.18, 0.58]) {
    const platform = platformNearHeight(heightRatio);
    const pickup = pickupOnPlatform(platform, platform.x + platform.w / 2, {
      kind: "heart",
      recovery: { staminaTo: 15, healthTo: Infinity }
    });
    if (pickup) {
      pickups.push(pickup);
    }
  }
  const diamondPlatform = platformNearHeight(0.86);
  const diamond = pickupOnPlatform(diamondPlatform, diamondPlatform.x + diamondPlatform.w / 2, {
    kind: "diamond",
    recovery: { maxStamina: 20, staminaTo: 20 }
  });
  if (diamond) {
    pickups.push(diamond);
  }
  if (levelNumber >= 4 && obstacles.length > 0) {
    const diamondBoxTarget = rows * 0.72;
    const diamondBox = obstacles
      .map((obstacle) => ({ obstacle, distance: Math.abs(obstacle.row - diamondBoxTarget) }))
      .sort((a, b) => a.distance - b.distance)[0]?.obstacle;
    if (diamondBox) {
      diamondBox.dropPickup = {
        kind: "diamond",
        recovery: { maxStamina: 20, staminaTo: 20 }
      };
    }
  }

  const teleporterCount = levelNumber >= 2 ? Math.min(1 + Math.floor(levelNumber / 6), 3) : 0;
  const teleporters = Array.from({ length: teleporterCount }, (_, index) => {
    const sourcePlatform = platforms[4 + index * 6] || platforms[platforms.length - 4];
    const targetPlatform = platforms[Math.min(platforms.length - 1, 12 + index * 8)] || platforms[platforms.length - 1];
    return {
      x: sourcePlatform.x + sourcePlatform.w - 0.55,
      row: sourcePlatform.row,
      target: {
        x: targetPlatform.x + Math.min(targetPlatform.w - 0.8, 0.9),
        row: targetPlatform.row
      },
      usedAt: -Infinity
    };
  });
  const elevatorCount = levelNumber >= 3 ? Math.min(1 + Math.floor(levelNumber / 5), 3) : 0;
  const elevators = Array.from({ length: elevatorCount }, (_, index) => {
    const lowerPlatform = platforms[5 + index * 7] || platforms[platforms.length - 5];
    const upperPlatform = platforms[Math.min(platforms.length - 1, 11 + index * 8)] || platforms[platforms.length - 1];
    const lowerRow = Math.min(lowerPlatform.row, upperPlatform.row);
    const upperRow = Math.max(lowerPlatform.row, upperPlatform.row);
    return {
      x: Math.max(0, Math.min(columns - 2, Math.round((lowerPlatform.x + upperPlatform.x) / 2))),
      rowA: lowerRow,
      rowB: Math.max(lowerRow + 2, upperRow),
      w: 2,
      travelMs: 5200 + index * 700,
      pauseMs: 2000,
      phaseMs: index * 1100
    };
  });
  const flag = { x: platforms[platforms.length - 1].x + 1, row: rows - 1 };
  const bossPlatform = platforms.reduce((closest, platform) => {
    const closestDistance = Math.abs(closest.row - flag.row);
    const platformDistance = Math.abs(platform.row - flag.row);
    return platformDistance < closestDistance ? platform : closest;
  }, platforms[0]);
  const boss = levelNumber >= 10 && levelNumber < 16
    ? {
        x: bossPlatform.x + bossPlatform.w / 2,
        row: bossPlatform.row,
        minX: bossPlatform.x,
        maxX: bossPlatform.x + bossPlatform.w - 0.8,
        dir: -1,
        health: 10,
        maxHealth: 10,
        alive: true,
        lastSpawnAt: 0
      }
    : null;
  const finalBossPlatform = platforms[Math.max(2, Math.floor(platforms.length * 0.58))] || bossPlatform;
  const finalBoss = levelNumber === 16
    ? {
        x: finalBossPlatform.x + finalBossPlatform.w / 2,
        row: finalBossPlatform.row,
        minX: finalBossPlatform.x,
        maxX: finalBossPlatform.x + finalBossPlatform.w - 1,
        dir: -1,
        health: 25,
        maxHealth: 25,
        alive: true,
        lastBeamAt: 0,
        beam: null,
        lastEnemySpawnAt: 0,
        lastGuardSpawnAt: 0
      }
    : null;

  return {
    number: levelNumber,
    name: `第 ${levelNumber} 关：星阶 ${levelNumber}`,
    rows,
    columns,
    platforms,
    enemies,
    cannons,
    obstacles,
    pickups,
    teleporters,
    elevators,
    boss,
    finalBoss,
    flag,
    spawn: { x: 1, row: 1 }
  };
}

function createTutorialLevel() {
  const rows = 12;
  const columns = 10;
  const platforms = [
    { x: 0, row: 0, w: 4, type: "solid" },
    { x: 4, row: 0, w: 3, type: "solid" },
    { x: 7, row: 0, w: 2, type: "conveyor", dir: 1 },
    { x: 1, row: 2, w: 3, type: "solid" },
    { x: 5, row: 3, w: 3, type: "solid" },
    { x: 1, row: 5, w: 3, type: "solid" },
    { x: 5, row: 6, w: 4, type: "solid" }
  ];
  return {
    number: 0,
    name: "新手教程：基础动作",
    rows,
    columns,
    platforms,
    enemies: [
      { x: 6.2, row: 3, minX: 5.8, maxX: 6.8, dir: -1, health: 2, alive: true }
    ],
    cannons: [],
    obstacles: [
      { x: 2.4, row: 5.5, broken: false, dropPickup: { recovery: { stamina: 3, health: 2 } } }
    ],
    pickups: [
      { x: 1.2, row: 1, used: false, recovery: { stamina: 2, health: 1 } },
      { x: 5.8, row: 4, used: false, kind: "heart", recovery: { staminaTo: 15, healthTo: Infinity } }
    ],
    teleporters: [
      { x: 7.35, row: 0, target: { x: 1.3, row: 2 }, usedAt: -Infinity }
    ],
    elevators: [
      { x: 8, rowA: 0, rowB: 3, w: 2, travelMs: 5600, pauseMs: 2000, phaseMs: 0 }
    ],
    boss: null,
    finalBoss: null,
    flag: { x: 6.8, row: 7 },
    spawn: { x: 1, row: 1 },
    tutorialHints: [
      { x: 0.6, row: 1.7, text: "左右移动，轻点或 ↑ 连跳" },
      { x: 4.1, row: 0.9, text: "站上传送带，感受移动" },
      { x: 7.0, row: 1.3, text: "攻击传送门到上层" },
      { x: 1.0, row: 3.0, text: "Enter + 方向键斜跳三格" },
      { x: 5.0, row: 4.1, text: "轻点附近怪物或 Option 攻击" },
      { x: 1.0, row: 6.1, text: "打碎箱子，拾取道具" },
      { x: 5.0, row: 7.0, text: "拿到旗子完成教程" }
    ]
  };
}

function startLevel(levelNumber) {
  if (!canEnterLevel(levelNumber, game.progress)) {
    return;
  }

  game.tutorialMode = false;
  game.progress = {
    ...game.progress,
    lastPlayedLevel: levelNumber
  };
  saveProgress();
  game.levelNumber = levelNumber;
  game.level = createLevel(levelNumber);
  game.player = createPlayerState(game.selectedCharacterId, levelNumber);
  resetInputState();
  game.boss = game.level.boss ? { ...game.level.boss, lastSpawnAt: performance.now() } : null;
  game.finalBoss = game.level.finalBoss
    ? {
        ...game.level.finalBoss,
        lastBeamAt: performance.now(),
        lastEnemySpawnAt: performance.now(),
        lastGuardSpawnAt: performance.now()
      }
    : null;
  game.finalFlagReady = false;
  game.enemies = game.level.enemies.map((enemy) => ({ ...enemy }));
  game.cannons = game.level.cannons.map((cannon) => ({ ...cannon }));
  game.cannonballs = [];
  game.clones = [];
  game.possessedCannon = null;
  game.lastEnterAt = -Infinity;
  game.cannonAimDir = 1;
  game.obstacles = game.level.obstacles.map((obstacle) => ({ ...obstacle }));
  game.pickups = game.level.pickups.map((pickup) => ({ ...pickup }));
  game.teleporters = game.level.teleporters.map((teleporter) => ({ ...teleporter, target: { ...teleporter.target } }));
  game.elevators = game.level.elevators.map((elevator) => ({ ...elevator }));
  spawnPlayerBody();
  game.lastRegenAt = performance.now();
  game.lastHealthRegenAt = performance.now();
  game.jumpCount = 0;
  game.ultimateUntil = 0;
  game.crashUntil = 0;
  game.pendingCrash = null;
  game.hurtEffectUntil = 0;
  game.hurtFlashUntil = 0;
  game.damageCooldownUntil = 0;
  game.messageOpen = false;
  game.playerOnlyPause = false;
  game.characterSwitchesThisLevel = 0;
  els.levelName.textContent = game.level.name;
  els.characterName.textContent = getCharacter(game.selectedCharacterId).name;
  updateHud();
  updateSwitchCharacterButton();
  updatePlayerOnlyPauseButton();
  setView("game");
}

function startTutorial() {
  game.tutorialMode = true;
  game.levelNumber = 0;
  game.level = createTutorialLevel();
  game.player = createPlayerState(game.selectedCharacterId, 0);
  resetInputState();
  game.boss = null;
  game.finalBoss = null;
  game.finalFlagReady = false;
  game.enemies = game.level.enemies.map((enemy) => ({ ...enemy }));
  game.cannons = [];
  game.cannonballs = [];
  game.clones = [];
  game.possessedCannon = null;
  game.obstacles = game.level.obstacles.map((obstacle) => ({ ...obstacle }));
  game.pickups = game.level.pickups.map((pickup) => ({ ...pickup }));
  game.teleporters = game.level.teleporters.map((teleporter) => ({ ...teleporter, target: { ...teleporter.target } }));
  game.elevators = game.level.elevators.map((elevator) => ({ ...elevator }));
  spawnPlayerBody();
  game.lastRegenAt = performance.now();
  game.lastHealthRegenAt = performance.now();
  game.jumpCount = 0;
  game.ultimateUntil = 0;
  game.crashUntil = 0;
  game.pendingCrash = null;
  game.hurtEffectUntil = 0;
  game.hurtFlashUntil = 0;
  game.damageCooldownUntil = 0;
  game.messageOpen = false;
  game.playerOnlyPause = false;
  game.characterSwitchesThisLevel = 0;
  els.levelName.textContent = game.level.name;
  els.characterName.textContent = getCharacter(game.selectedCharacterId).name;
  updateHud();
  updateSwitchCharacterButton();
  updatePlayerOnlyPauseButton();
  setView("game");
}

function spawnPlayerBody() {
  const { x, row } = game.level.spawn;
  game.playerBody = {
    x: gridX(x),
    y: rowTop(row) - 70,
    w: 34,
    h: 70,
    vx: 0,
    vy: 0,
    airBoostX: 0,
    airBoostUntil: 0,
    ridingElevatorIndex: null,
    ridingConveyorIndex: null,
    grounded: true,
    crouching: false,
    facing: 1
  };
}

function respawnAtStart() {
  game.player = createPlayerState(game.selectedCharacterId, game.levelNumber);
  game.clones = [];
  spawnPlayerBody();
  updateHud();
  showMessage("重新出发", "生命耗尽，已回到本关起点。", "继续挑战", () => {
    game.messageOpen = false;
    els.messageDialog.close();
  });
}

function showMessage(title, text, primaryLabel, onPrimary) {
  game.messageOpen = true;
  els.messageTitle.textContent = title;
  els.messageText.textContent = text;
  els.messagePrimary.textContent = primaryLabel;
  els.messagePrimary.onclick = onPrimary;
  els.messageSecondary.onclick = () => {
    els.messageDialog.close();
    game.messageOpen = false;
    openLevelDialog();
  };
  if (!els.messageDialog.open) {
    els.messageDialog.showModal();
  }
}

function updateHud() {
  const stamina = Math.max(0, game.player?.stamina || 0);
  const health = Math.max(0, game.player?.health || 0);
  const maxStamina = game.player?.maxStamina || MAX_STAMINA;
  const maxHealth = game.player?.maxHealth || MAX_HEALTH;
  els.staminaBar.style.width = `${(stamina / maxStamina) * 100}%`;
  els.healthBar.style.width = `${(health / maxHealth) * 100}%`;
  els.staminaText.textContent = `${stamina.toFixed(stamina % 1 ? 1 : 0)}/${maxStamina}`;
  els.healthText.textContent = `${health.toFixed(health % 1 ? 1 : 0)}/${maxHealth}`;
  updateSummonCloneButton();
  updateCloneDamageHud();
}

function gridX(cellX) {
  return 120 + cellX * 70;
}

function rowTop(row) {
  return game.level.rows * 70 - row * 70;
}

function platformActive(platform, now) {
  if (platform.type !== "timed") {
    return true;
  }
  return Math.sin((now / platform.period) * Math.PI * 2 + platform.phase) > -0.15;
}

function platformRect(platform) {
  return {
    x: gridX(platform.x),
    y: rowTop(platform.row),
    w: platform.w * 70,
    h: 20
  };
}

function elevatorRect(elevator, now) {
  const travelMs = elevator.travelMs || 5200;
  const pauseMs = elevator.pauseMs || 2000;
  const cycleMs = travelMs * 2 + pauseMs * 2;
  const cycleTime = (now + (elevator.phaseMs || 0)) % cycleMs;
  let progress = 0;
  if (cycleTime < pauseMs) {
    progress = 0;
  } else if (cycleTime < pauseMs + travelMs) {
    const t = (cycleTime - pauseMs) / travelMs;
    progress = easeInOut(t);
  } else if (cycleTime < pauseMs + travelMs + pauseMs) {
    progress = 1;
  } else {
    const t = (cycleTime - pauseMs - travelMs - pauseMs) / travelMs;
    progress = 1 - easeInOut(t);
  }
  const row = elevator.rowA + (elevator.rowB - elevator.rowA) * progress;
  return {
    x: gridX(elevator.x),
    y: rowTop(row),
    w: elevator.w * 70,
    h: 20
  };
}

function easeInOut(t) {
  return t * t * (3 - 2 * t);
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function horizontalOverlap(a, b) {
  return Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
}

function platformLandingScore(body, rect) {
  const bodyCenterX = body.x + body.w / 2;
  const centerBonus = bodyCenterX >= rect.x && bodyCenterX <= rect.x + rect.w ? 1000 : 0;
  return centerBonus + horizontalOverlap({ x: body.x, w: body.w }, rect);
}

function playerStillOnPlatform(body, platform, padding = 16) {
  if (!platform || !body) {
    return false;
  }
  const rect = platformRect(platform);
  const bodyCenterX = body.x + body.w / 2;
  return bodyCenterX >= rect.x - padding
    && bodyCenterX <= rect.x + rect.w + padding
    && Math.abs(body.y + body.h - rect.y) < 12;
}

function attemptAction(action) {
  const before = game.player;
  game.player = applyAction(game.player, action);
  return before !== game.player;
}

function getAttackDamage() {
  const character = getCharacter(game.selectedCharacterId);
  return 2 * (character.attackDamageMultiplier || 1);
}

function shouldRedirectDamageToClones() {
  return game.levelNumber !== 16 && game.clones.some((clone) => clone.alive);
}

function redirectDamageToClones(amount, now) {
  const livingClones = game.clones.filter((clone) => clone.alive);
  if (livingClones.length === 0) {
    return false;
  }
  const splitDamage = amount / livingClones.length;
  for (const clone of livingClones) {
    damageClone(clone, splitDamage, now);
  }
  game.clones = game.clones.filter((clone) => clone.alive);
  return true;
}

function hurtPlayer(amount, now, options = {}) {
  if (!options.ignoreInvulnerability && now < game.damageCooldownUntil) {
    return false;
  }
  const redirected = shouldRedirectDamageToClones() && redirectDamageToClones(amount, now);
  if (game.possessedCannon && !redirected) {
    game.possessedCannon.damageTaken = (game.possessedCannon.damageTaken || 0) + amount;
  }
  if (!redirected) {
    game.player = damagePlayer(game.player, amount);
  }
  game.lastDamageAmount = amount;
  game.hurtEffectUntil = now + 1000;
  game.hurtFlashUntil = now + 2000;
  game.damageCooldownUntil = now + 2000;
  autoAbsorbClonesWhenHealthLow();
  return true;
}

function autoAbsorbClonesWhenHealthLow() {
  if (game.levelNumber === 16 && game.player?.health < 5 && getLivingCloneCount() > 0) {
    absorbClonesForHealth();
  }
}

function updateGame(dt, now) {
  if (!game.playerBody || game.messageOpen) {
    return;
  }

  const character = getCharacter(game.selectedCharacterId);
  const body = game.playerBody;
  const costBeforeVitals = game.player.health;
  game.player = tickVitals(game.player, dt * 1000);
  if (game.player.health < costBeforeVitals && shouldRedirectDamageToClones()) {
    const drainedHealth = costBeforeVitals - game.player.health;
    game.player = {
      ...game.player,
      health: costBeforeVitals
    };
    redirectDamageToClones(drainedHealth, now);
    game.lastDamageAmount = drainedHealth;
    game.hurtEffectUntil = now + 1000;
    game.hurtFlashUntil = now + 2000;
  }
  autoAbsorbClonesWhenHealthLow();
  const playerMaxStamina = game.player.maxStamina || MAX_STAMINA;
  if (character.staminaRegen && game.player.stamina < playerMaxStamina) {
    const elapsed = now - game.lastRegenAt;
    if (elapsed >= character.staminaRegen.intervalMs) {
      const ticks = Math.floor(elapsed / character.staminaRegen.intervalMs);
      game.player = {
        ...game.player,
        stamina: Math.min(playerMaxStamina, game.player.stamina + ticks * character.staminaRegen.amount)
      };
      game.lastRegenAt += ticks * character.staminaRegen.intervalMs;
    }
  } else {
    game.lastRegenAt = now;
  }
  const playerMaxHealth = game.player.maxHealth || MAX_HEALTH;
  if (character.healthRegen && game.player.health < playerMaxHealth && game.player.health > 0) {
    const elapsed = now - game.lastHealthRegenAt;
    if (elapsed >= character.healthRegen.intervalMs) {
      const ticks = Math.floor(elapsed / character.healthRegen.intervalMs);
      game.player = {
        ...game.player,
        health: Math.min(playerMaxHealth, game.player.health + ticks * character.healthRegen.amount)
      };
      game.lastHealthRegenAt += ticks * character.healthRegen.intervalMs;
    }
  } else {
    game.lastHealthRegenAt = now;
  }
  if (game.player.health !== costBeforeVitals) {
    updateHud();
  }

  if (game.player.health <= 0) {
    respawnAtStart();
    return;
  }

  body.crouching = keys.has("ArrowDown");
  const speedMultiplier = character.speedMultiplier || 1;
  const baseSpeed = (body.crouching ? 95 + (character.crouchSpeedBonus || 0) * 140 : 190) * speedMultiplier;
  const sprinting = now < game.sprintUntil && game.player.stamina > 0;
  const speed = sprinting ? baseSpeed * 1.75 : baseSpeed;
  if (!game.pointerControl.active && game.pointerControl.direction && now - game.pointerControl.lastMoveAt > 180) {
    game.pointerControl.direction = 0;
  }
  body.vx = 0;
  const keyboardDirection = (keys.has("ArrowRight") ? 1 : 0) - (keys.has("ArrowLeft") ? 1 : 0);
  if (keys.has("ArrowLeft")) {
    body.vx -= speed;
    body.facing = -1;
  }
  if (keys.has("ArrowRight")) {
    body.vx += speed;
    body.facing = 1;
  }
  if (keyboardDirection === 0 && game.pointerControl.mode !== "keyboard" && game.pointerControl.direction < 0) {
    body.vx -= speed * getPointerSpeedMultiplier();
    body.facing = -1;
  }
  if (keyboardDirection === 0 && game.pointerControl.mode !== "keyboard" && game.pointerControl.direction > 0) {
    body.vx += speed * getPointerSpeedMultiplier();
    body.facing = 1;
  }
  if (now < body.airBoostUntil) {
    body.vx += body.airBoostX;
  }

  body.x += body.vx * dt;
  body.x = Math.max(110, Math.min(110 + game.level.columns * 70 - body.w, body.x));

  const previousY = body.y;
  const wasGrounded = body.grounded;
  let ridingElevator = null;
  if (Number.isInteger(body.ridingElevatorIndex)) {
    const elevator = game.elevators[body.ridingElevatorIndex];
    if (elevator) {
      const rect = elevatorRect(elevator, now);
      const horizontal = body.x + body.w > rect.x && body.x < rect.x + rect.w;
      if (horizontal && Math.abs(body.y + body.h - rect.y) < 28) {
        body.y = rect.y - body.h;
        body.vy = 0;
        body.grounded = true;
        ridingElevator = elevator;
      } else {
        body.ridingElevatorIndex = null;
      }
    }
  }
  if (!ridingElevator) {
    body.vy += 1450 * dt;
    body.y += body.vy * dt;
    body.grounded = false;
  }

  let playerRect = { x: body.x, y: body.y, w: body.w, h: body.crouching ? 34 : body.h };
  let groundedPlatform = ridingElevator;
  let groundedPlatformScore = ridingElevator ? Infinity : -Infinity;
  let groundedPlatformIndex = null;
  if (!ridingElevator) {
    for (let index = 0; index < game.level.platforms.length; index += 1) {
      const platform = game.level.platforms[index];
      if (!platformActive(platform, now)) {
        continue;
      }
      const rect = platformRect(platform);
      const previousBottom = previousY + body.h;
      const nextBottom = body.y + body.h;
      const horizontal = body.x + body.w > rect.x && body.x < rect.x + rect.w;
      if (body.vy >= 0 && horizontal && previousBottom <= rect.y + 8 && nextBottom >= rect.y) {
        const score = platformLandingScore(body, rect);
        if (score > groundedPlatformScore) {
          body.y = rect.y - body.h;
          body.vy = 0;
          body.grounded = true;
          groundedPlatform = platform;
          groundedPlatformIndex = index;
          groundedPlatformScore = score;
        }
      }
    }
    game.elevators.forEach((elevator, index) => {
      const rect = elevatorRect(elevator, now);
      const previousRect = elevatorRect(elevator, now - dt * 1000);
      const previousBottom = previousY + body.h;
      const nextBottom = body.y + body.h;
      const horizontal = body.x + body.w > rect.x && body.x < rect.x + rect.w;
      const elevatorDeltaY = rect.y - previousRect.y;
      const elevatorTopReached = previousBottom <= rect.y + 16 && nextBottom >= rect.y + Math.min(18, Math.max(0, elevatorDeltaY + 12));
      if (body.vy >= -40 && horizontal && elevatorTopReached) {
        const score = platformLandingScore(body, rect) + 2000;
        if (score > groundedPlatformScore) {
          body.y = rect.y - body.h;
          body.vy = 0;
          body.grounded = true;
          body.ridingElevatorIndex = index;
          groundedPlatform = elevator;
          groundedPlatformScore = score;
        }
      }
    });
  }
  if (body.grounded && !wasGrounded) {
    game.jumpCount = 0;
    body.airBoostX = 0;
    body.airBoostUntil = 0;
    resolveCrashLanding();
  }
  if (body.grounded && groundedPlatform?.rowA !== undefined) {
    body.ridingConveyorIndex = null;
    const rect = elevatorRect(groundedPlatform, now);
    body.y = rect.y - body.h;
    body.vy = 0;
  } else if (body.grounded && groundedPlatform?.type === "conveyor") {
    let conveyor = groundedPlatform;
    if (Number.isInteger(body.ridingConveyorIndex)) {
      const previousConveyor = game.level.platforms[body.ridingConveyorIndex];
      if (previousConveyor?.type === "conveyor" && platformActive(previousConveyor, now) && playerStillOnPlatform(body, previousConveyor)) {
        conveyor = previousConveyor;
      } else {
        body.ridingConveyorIndex = null;
      }
    }
    if (!Number.isInteger(body.ridingConveyorIndex)) {
      body.ridingConveyorIndex = groundedPlatformIndex;
    }
    body.x += (conveyor.dir || 1) * 65 * dt;
    body.x = Math.max(110, Math.min(110 + game.level.columns * 70 - body.w, body.x));
  } else if (body.grounded) {
    body.ridingConveyorIndex = null;
  }

  if (body.y > game.level.rows * 70 + 240) {
    hurtPlayer(4, now, { ignoreInvulnerability: true });
    spawnPlayerBody();
    updateHud();
    return;
  }

  playerRect = { x: body.x, y: body.y, w: body.w, h: body.crouching ? 34 : body.h };
  if (!game.playerOnlyPause) {
    updateEnemies(dt, now, playerRect);
    updateClones(dt, now);
    updateCannons(dt, now, playerRect);
    updateBoss(dt, now, playerRect);
    updateFinalBoss(dt, now, playerRect);
  }
  updatePickups(playerRect);
  updateTeleporters(now);
  checkFlag(playerRect);
  updateHud();
}

function updateEnemies(dt, now, playerRect) {
  for (const enemy of game.enemies) {
    if (!enemy.alive) {
      continue;
    }
    let rect = enemyRect(enemy);
    const playerCenterX = playerRect.x + playerRect.w / 2;
    const enemyCenterX = rect.x + rect.w / 2;
    const playerNear = Math.abs(playerCenterX - enemyCenterX) < 180
      && Math.abs((playerRect.y + playerRect.h) - (rect.y + rect.h)) < 95;
    if (playerNear) {
      enemy.dir = playerCenterX >= enemyCenterX ? 1 : -1;
      enemy.x += enemy.dir * dt * (1.05 + game.levelNumber * 0.04);
      enemy.x = Math.max(enemy.minX, Math.min(enemy.maxX, enemy.x));
      rect = enemyRect(enemy);
    }

    if (rectsOverlap(playerRect, rect)) {
      hurtPlayer(1, now);
    }
  }

}

function getCombatTargets() {
  const targets = [];
  for (const enemy of game.enemies) {
    if (enemy.alive) {
      targets.push({ type: "enemy", target: enemy, rect: enemyRect(enemy), health: enemy.health ?? 2 });
    }
  }
  for (const cannon of game.cannons) {
    if (cannon.alive && !cannon.possessed) {
      targets.push({ type: "cannon", target: cannon, rect: cannonRect(cannon), health: cannon.health ?? 2 });
    }
  }
  if (game.boss?.alive) {
    targets.push({ type: "boss", target: game.boss, rect: bossRect(game.boss), health: game.boss.health });
  }
  if (game.finalBoss?.alive) {
    targets.push({ type: "finalBoss", target: game.finalBoss, rect: finalBossRect(game.finalBoss), health: game.finalBoss.health });
  }
  return targets;
}

function damageCombatTarget(target, amount) {
  if (target.type === "cannon") {
    damageCannon(target.target, amount);
    return;
  }
  if (target.type === "finalBoss") {
    damageFinalBoss(amount);
    return;
  }
  target.target.health = Math.max(0, (target.target.health ?? 2) - amount);
  target.target.alive = target.target.health > 0;
  if (target.type === "boss" && !target.target.alive && game.levelNumber < 16) {
    completeLevel("击败守旗怪", `第 ${game.levelNumber} 关通关。`);
  }
}

function combatTargetRect(target) {
  if (target.type === "enemy") {
    return enemyRect(target.target);
  }
  if (target.type === "cannon") {
    return cannonRect(target.target);
  }
  if (target.type === "boss") {
    return bossRect(target.target);
  }
  return finalBossRect(target.target);
}

function summonClone() {
  if (!canSummonClone()) {
    return false;
  }
  const cost = getCloneSummonCost();
  game.player = {
    ...game.player,
    stamina: Math.max(0, game.player.stamina - cost.stamina),
    health: Math.max(0, game.player.health - cost.health),
    lastAction: "summonClone"
  };
  const body = game.playerBody;
  const livingCount = getLivingCloneCount();
  const side = livingCount % 2 === 0 ? -1 : 1;
  const clone = {
    id: performance.now() + livingCount,
    index: livingCount,
    x: Math.max(110, Math.min(110 + game.level.columns * 70 - 28, body.x + side * 38)),
    y: body.y + body.h - 38,
    w: 28,
    h: 38,
    vx: 0,
    vy: 0,
    facing: body.facing || 1,
    grounded: false,
    health: 3,
    maxHealth: 3,
    alive: true,
    lastAttackAt: -Infinity,
    attackUntil: 0,
    lastHurtAt: -Infinity,
    patrolTargetX: null,
    patrolDir: side,
    separatedSince: null,
    recallHoldUntil: 0
  };
  game.clones.push(clone);
  updateHud();
  return true;
}

function updateClones(dt, now) {
  if (game.clones.length === 0) {
    return;
  }
  const targets = getCloneThreatTargets()
    .sort((a, b) => b.health - a.health || a.distance - b.distance);

  for (let index = 0; index < game.clones.length; index += 1) {
    const clone = game.clones[index];
    if (!clone.alive) {
      continue;
    }
    const target = assignCloneTarget(index, targets);
    updateCloneMovement(clone, target, dt, now);
    updateCloneCombat(clone, target, now);
  }
  damageClonesFromHazards(now);
  game.clones = game.clones.filter((clone) => clone.alive);
}

function getCloneThreatTargets() {
  const body = game.playerBody;
  const playerCenterX = body.x + body.w / 2;
  const playerFootY = body.y + body.h;
  return getCombatTargets()
    .map((target) => {
      const targetFootY = target.rect.y + target.rect.h;
      const targetCenterX = target.rect.x + target.rect.w / 2;
      const range = target.type === "cannon" ? 6 * 70 : 4 * 70;
      return {
        ...target,
        samePlatform: Math.abs(targetFootY - playerFootY) <= 36,
        distance: Math.abs(targetCenterX - playerCenterX),
        range
      };
    })
    .filter((target) => target.samePlatform && target.distance <= target.range);
}

function assignCloneTarget(index, targets) {
  if (targets.length === 0) {
    return null;
  }
  if (index < targets.length) {
    return targets[index];
  }
  return targets[0];
}

function updateCloneMovement(clone, target, dt, now) {
  const stackSlot = clone.index % 4;
  const followOffset = (clone.index % 2 === 0 ? -1 : 1) * (38 + stackSlot * 5);
  let targetRect = target ? combatTargetRect(target) : null;
  const body = game.playerBody;
  const playerFootY = body.y + body.h;
  updateCloneSeparationTimer(clone, now);
  if (clone.separatedSince && now - clone.separatedSince >= 1000) {
    recallCloneToPlayerSide(clone, now);
    clone.patrolTargetX = null;
    return;
  }
  const playerPlatform = getPlayerPlatformBounds(now);
  const cloneOffPlayerLayer = Math.abs(clone.y + clone.h - playerFootY) > 42;
  const playerMovedToAnotherPlatform = playerPlatform && !cloneHasSupportAt(clone, clone.x, now);
  if (cloneOffPlayerLayer || playerMovedToAnotherPlatform) {
    recallCloneToPlayerSide(clone, now);
    clone.patrolTargetX = null;
    return;
  }
  const followX = body.x + body.w / 2 - clone.w / 2 + followOffset;
  let destinationX = followX;
  if (now < clone.recallHoldUntil) {
    targetRect = null;
    clone.patrolTargetX = null;
  }
  if (targetRect) {
    const targetCenterX = targetRect.x + targetRect.w / 2;
    const playerCenterX = body.x + body.w / 2;
    const attackOffset = targetCenterX >= playerCenterX ? -34 : 34;
    destinationX = targetCenterX - clone.w / 2 + attackOffset;
  } else if (playerPlatform) {
    const left = playerPlatform.x + 8;
    const right = playerPlatform.x + playerPlatform.w - clone.w - 8;
    if (right > left) {
      const nearTarget = clone.patrolTargetX === null || Math.abs(clone.x - clone.patrolTargetX) < 12;
      const offPlatform = clone.x < left - 8 || clone.x > right + 8;
      if (nearTarget || offPlatform) {
        clone.patrolDir = (clone.patrolDir || 1) * -1;
        clone.patrolTargetX = clone.patrolDir > 0 ? right : left;
      }
      destinationX = clone.patrolTargetX;
    }
  }
  const maxStep = (targetRect ? 288 : 150) * dt;
  const dx = destinationX - clone.x;
  if (Math.abs(dx) > 8) {
    clone.x += Math.abs(dx) <= maxStep ? dx : Math.sign(dx) * maxStep;
  }
  clone.x = Math.max(110, Math.min(110 + game.level.columns * 70 - clone.w, clone.x));
  const previousY = clone.y;
  if (!cloneHasSupportAt(clone, clone.x, now)) {
    clone.vy += 1450 * dt;
    clone.y += clone.vy * dt;
    clone.grounded = false;
  } else if (Math.abs(clone.y + clone.h - playerFootY) <= 38) {
    clone.y = playerFootY - clone.h;
    clone.vy = 0;
    clone.grounded = body.grounded;
  }
  for (const platform of game.level.platforms) {
    if (!platformActive(platform, now)) {
      continue;
    }
    const rect = platformRect(platform);
    const previousBottom = previousY + clone.h;
    const nextBottom = clone.y + clone.h;
    const horizontal = clone.x + clone.w > rect.x && clone.x < rect.x + rect.w;
    if (clone.vy >= 0 && horizontal && previousBottom <= rect.y + 8 && nextBottom >= rect.y) {
      clone.y = rect.y - clone.h;
      clone.vy = 0;
      clone.grounded = true;
    }
  }
  for (const elevator of game.elevators) {
    const rect = elevatorRect(elevator, now);
    const previousBottom = previousY + clone.h;
    const nextBottom = clone.y + clone.h;
    const horizontal = clone.x + clone.w > rect.x && clone.x < rect.x + rect.w;
    if (clone.vy >= 0 && horizontal && previousBottom <= rect.y + 10 && nextBottom >= rect.y) {
      clone.y = rect.y - clone.h;
      clone.vy = 0;
      clone.grounded = true;
    }
  }
  if (clone.grounded && Math.abs(clone.y + clone.h - playerFootY) > 42) {
    recallCloneToPlayerSide(clone, now);
  }
  if (clone.y > game.level.rows * 70 + 180 || clone.y - body.y > 420) {
    recallCloneToPlayerSide(clone, now);
  }
  clone.vx = 0;
  if (targetRect) {
    clone.facing = targetRect.x + targetRect.w / 2 >= clone.x + clone.w / 2 ? 1 : -1;
  } else {
    clone.facing = body.facing || clone.facing || 1;
  }
}

function updateCloneSeparationTimer(clone, now) {
  const body = game.playerBody;
  const playerCenterX = body.x + body.w / 2;
  const cloneCenterX = clone.x + clone.w / 2;
  const separated = Math.abs(cloneCenterX - playerCenterX) > 1.5 * 70
    || Math.abs(clone.y + clone.h - (body.y + body.h)) > 42;
  if (separated) {
    clone.separatedSince ??= now;
  } else {
    clone.separatedSince = null;
  }
}

function getPlayerPlatformBounds(now) {
  const body = game.playerBody;
  const footY = body.y + body.h;
  const centerX = body.x + body.w / 2;
  for (const platform of game.level.platforms) {
    if (!platformActive(platform, now)) {
      continue;
    }
    const rect = platformRect(platform);
    if (centerX >= rect.x && centerX <= rect.x + rect.w && Math.abs(footY - rect.y) <= 32) {
      return rect;
    }
  }
  for (const elevator of game.elevators) {
    const rect = elevatorRect(elevator, now);
    if (centerX >= rect.x && centerX <= rect.x + rect.w && Math.abs(footY - rect.y) <= 36) {
      return rect;
    }
  }
  return null;
}

function cloneHasSupportAt(clone, x, now) {
  const footY = clone.y + clone.h;
  const footCenterX = x + clone.w / 2;
  for (const platform of game.level.platforms) {
    if (!platformActive(platform, now)) {
      continue;
    }
    const rect = platformRect(platform);
    const horizontal = footCenterX >= rect.x + 4 && footCenterX <= rect.x + rect.w - 4;
    if (horizontal && Math.abs(footY - rect.y) < 24) {
      return true;
    }
  }
  for (const elevator of game.elevators) {
    const rect = elevatorRect(elevator, now);
    const horizontal = footCenterX >= rect.x + 4 && footCenterX <= rect.x + rect.w - 4;
    if (horizontal && Math.abs(footY - rect.y) < 28) {
      return true;
    }
  }
  return false;
}

function recallCloneToPlayerSide(clone, now) {
  const body = game.playerBody;
  const side = clone.x < body.x ? 1 : -1;
  const offsets = [side * 42, -side * 42, 0, side * 12, -side * 12];
  const centerX = body.x + body.w / 2;
  for (const offset of offsets) {
    const x = Math.max(110, Math.min(110 + game.level.columns * 70 - clone.w, centerX - clone.w / 2 + offset));
    clone.y = body.y + body.h - clone.h;
    if (!body.grounded || cloneHasSupportAt(clone, x, now) || offset === 0) {
      clone.x = x;
      clone.vx = 0;
      clone.vy = 0;
      clone.grounded = body.grounded;
      clone.facing = body.facing || clone.facing || 1;
      clone.lastHurtAt = now;
      clone.separatedSince = null;
      clone.recallHoldUntil = now + 650;
      return;
    }
  }
}

function updateCloneCombat(clone, target, now) {
  if (now < clone.recallHoldUntil) {
    return;
  }
  if (!target || now - clone.lastAttackAt < 650) {
    return;
  }
  const targetRect = combatTargetRect(target);
  const attackRect = {
    x: clone.facing > 0 ? clone.x + clone.w : clone.x - 36,
    y: clone.y + clone.h - 28,
    w: 44,
    h: 30
  };
  if (rectsOverlap(attackRect, targetRect)) {
    clone.lastAttackAt = now;
    clone.attackUntil = now + 160;
    damageCombatTarget(target, 1);
  }
}

function damageClonesFromHazards(now) {
  for (const clone of game.clones) {
    const cloneRect = { x: clone.x, y: clone.y, w: clone.w, h: clone.h };
    for (const enemy of game.enemies) {
      if (enemy.alive && rectsOverlap(cloneRect, enemyRect(enemy)) && now - clone.lastHurtAt > 900) {
        damageClone(clone, 1, now);
      }
    }
    for (const ball of game.cannonballs) {
      if (ball.owner === "enemy" && ball.active && rectsOverlap(cloneRect, cannonballRect(ball))) {
        damageClone(clone, 2, now);
        ball.active = false;
      }
    }
  }
}

function damageClone(clone, amount, now) {
  clone.health = Math.max(0, clone.health - amount);
  clone.lastHurtAt = now;
  clone.alive = clone.health > 0;
  updateHud();
}

function enemyRect(enemy) {
  return { x: gridX(enemy.x), y: rowTop(enemy.row) - 30, w: 34, h: 30 };
}

function cannonRect(cannon) {
  return { x: gridX(cannon.x) - 5, y: rowTop(cannon.row) - 42, w: 52, h: 42 };
}

function cannonballRect(ball) {
  return { x: ball.x - 9, y: ball.y - 9, w: 18, h: 18 };
}

function cannonCanSeePlayer(cannonRectValue, playerRect) {
  const playerCenterX = playerRect.x + playerRect.w / 2;
  const cannonCenterX = cannonRectValue.x + cannonRectValue.w / 2;
  const sameLane = Math.abs((playerRect.y + playerRect.h) - (cannonRectValue.y + cannonRectValue.h)) < 52;
  return Math.abs(playerCenterX - cannonCenterX) <= 6 * 70 && sameLane;
}

function playerCanDodgeCannonball(ballRect, playerRect) {
  const playerBottom = playerRect.y + playerRect.h;
  const ballCenterY = ballRect.y + ballRect.h / 2;
  const jumpedOver = playerBottom < ballCenterY - 8;
  const crouchedUnder = game.playerBody.crouching && playerRect.y > ballCenterY - 10;
  return jumpedOver || crouchedUnder;
}

function updateCannons(dt, now, playerRect) {
  for (const cannon of game.cannons) {
    if (!cannon.alive || cannon.possessed) {
      continue;
    }
    const rect = cannonRect(cannon);
    const playerCenterX = playerRect.x + playerRect.w / 2;
    const cannonCenterX = rect.x + rect.w / 2;
    cannon.dir = playerCenterX >= cannonCenterX ? 1 : -1;
    if (cannonCanSeePlayer(rect, playerRect) && now - cannon.lastShotAt >= 1000) {
      cannon.lastShotAt = now;
      shootCannonball(cannon, cannon.dir, "enemy", now);
    }
  }

  for (const ball of game.cannonballs) {
    if (!ball.active) {
      continue;
    }
    ball.x += ball.dir * ball.speed * dt;
    const traveled = Math.abs(ball.x - ball.startX);
    if (traveled > 6 * 70) {
      ball.active = false;
      continue;
    }
    const rect = cannonballRect(ball);
    if (ball.owner === "enemy" && rectsOverlap(rect, playerRect)) {
      if (playerCanDodgeCannonball(rect, playerRect)) {
        ball.active = false;
      } else if (hurtPlayer(2, now)) {
        ball.active = false;
      }
    } else if (ball.owner === "player" && damageEnemyWithCannonball(rect, 2)) {
      ball.active = false;
    }
  }
  game.cannonballs = game.cannonballs.filter((ball) => ball.active);
}

function shootCannonball(cannon, direction, owner, now) {
  const rect = cannonRect(cannon);
  game.cannonballs.push({
    x: rect.x + rect.w / 2 + direction * 30,
    y: rect.y + rect.h / 2,
    startX: rect.x + rect.w / 2,
    dir: direction,
    speed: 340,
    owner,
    active: true,
    createdAt: now
  });
}

function damageEnemyWithCannonball(ballRect, damage) {
  for (const enemy of game.enemies) {
    if (!enemy.alive) {
      continue;
    }
    if (rectsOverlap(ballRect, enemyRect(enemy))) {
      enemy.health = Math.max(0, (enemy.health ?? 2) - damage);
      enemy.alive = enemy.health > 0;
      return true;
    }
  }
  if (game.boss?.alive && rectsOverlap(ballRect, bossRect(game.boss))) {
    game.boss.health = Math.max(0, game.boss.health - damage);
    game.boss.alive = game.boss.health > 0;
    if (!game.boss.alive && game.levelNumber < 16) {
      completeLevel("击败守旗怪", `第 ${game.levelNumber} 关通关。`);
    }
    return true;
  }
  if (game.finalBoss?.alive && rectsOverlap(ballRect, finalBossRect(game.finalBoss))) {
    damageFinalBoss(damage);
    return true;
  }
  return false;
}

function updateBoss(dt, now, playerRect) {
  const boss = game.boss;
  if (!boss || !boss.alive) {
    return;
  }

  let bossRectValue = bossRect(boss);
  const playerCenterX = playerRect.x + playerRect.w / 2;
  const bossCenterX = bossRectValue.x + bossRectValue.w / 2;
  boss.dir = playerCenterX >= bossCenterX ? 1 : -1;
  boss.x += boss.dir * dt * 0.75;
  boss.x = Math.max(boss.minX, Math.min(boss.maxX, boss.x));
  bossRectValue = bossRect(boss);

  const dangerRect = {
    x: bossRectValue.x - 24,
    y: bossRectValue.y - 8,
    w: bossRectValue.w + 48,
    h: bossRectValue.h + 16
  };
  if (rectsOverlap(playerRect, dangerRect)) {
    hurtPlayer(1, now);
  }

  if (now - boss.lastSpawnAt >= 2000) {
    boss.lastSpawnAt = now;
    const offset = boss.dir > 0 ? -0.45 : 0.45;
    game.enemies.push({
      x: Math.max(boss.minX, Math.min(boss.maxX, boss.x + offset)),
      row: boss.row,
      minX: boss.minX,
      maxX: boss.maxX,
      dir: -boss.dir,
      health: 2,
      alive: true
    });
  }
}

function bossRect(boss) {
  return { x: gridX(boss.x), y: rowTop(boss.row) - 56, w: 54, h: 56 };
}

function updateFinalBoss(dt, now, playerRect) {
  const boss = game.finalBoss;
  if (!boss || !boss.alive) {
    return;
  }

  let rect = finalBossRect(boss);
  const playerCenter = {
    x: playerRect.x + playerRect.w / 2,
    y: playerRect.y + playerRect.h / 2
  };
  const bossCenter = {
    x: rect.x + rect.w / 2,
    y: rect.y + rect.h / 2
  };
  boss.dir = playerCenter.x >= bossCenter.x ? 1 : -1;
  boss.x += boss.dir * dt * 0.5;
  boss.x = Math.max(boss.minX, Math.min(boss.maxX, boss.x));
  rect = finalBossRect(boss);

  if (now - boss.lastBeamAt >= 2000) {
    boss.lastBeamAt = now;
    const angle = Math.atan2(playerCenter.y - bossCenter.y, playerCenter.x - bossCenter.x);
    boss.beam = {
      x: bossCenter.x,
      y: bossCenter.y,
      dx: Math.cos(angle),
      dy: Math.sin(angle),
      startedAt: now,
      activeAt: now + 520,
      endsAt: now + 980
    };
  }

  if (boss.beam && now >= boss.beam.activeAt && now <= boss.beam.endsAt) {
    const distance = distancePointToRay(playerCenter, boss.beam);
    const ahead = (playerCenter.x - boss.beam.x) * boss.beam.dx + (playerCenter.y - boss.beam.y) * boss.beam.dy;
    if (ahead > 0 && distance < 24) {
      hurtPlayer(2, now);
    }
  }
  if (boss.beam && now > boss.beam.endsAt) {
    boss.beam = null;
  }

  if (now - boss.lastEnemySpawnAt >= 500) {
    boss.lastEnemySpawnAt = now;
    spawnEnemyNearBoss(boss);
  }

  if (now - boss.lastGuardSpawnAt >= 10000 && !game.boss?.alive) {
    boss.lastGuardSpawnAt = now;
    spawnGuardBossNearFinalBoss(boss);
  }
}

function finalBossRect(boss) {
  return { x: gridX(boss.x), y: rowTop(boss.row) - 72, w: 70, h: 72 };
}

function distancePointToRay(point, ray) {
  const px = point.x - ray.x;
  const py = point.y - ray.y;
  const projection = px * ray.dx + py * ray.dy;
  const closestX = ray.x + Math.max(0, projection) * ray.dx;
  const closestY = ray.y + Math.max(0, projection) * ray.dy;
  return Math.hypot(point.x - closestX, point.y - closestY);
}

function spawnEnemyNearBoss(boss) {
  const offset = boss.dir > 0 ? -0.55 : 0.55;
  game.enemies.push({
    x: Math.max(boss.minX, Math.min(boss.maxX, boss.x + offset)),
    row: boss.row,
    minX: boss.minX,
    maxX: boss.maxX,
    dir: -boss.dir,
    health: 2,
    alive: true
  });
}

function spawnGuardBossNearFinalBoss(finalBoss) {
  game.boss = {
    x: finalBoss.x,
    row: finalBoss.row,
    minX: finalBoss.minX,
    maxX: finalBoss.maxX,
    dir: finalBoss.dir,
    health: 10,
    maxHealth: 10,
    alive: true,
    lastSpawnAt: performance.now()
  };
}

function updatePickups(playerRect) {
  for (const pickup of game.pickups) {
    if (pickup.used) {
      continue;
    }
    const rect = { x: gridX(pickup.x), y: rowTop(pickup.row) - 26, w: 28, h: 28 };
    if (rectsOverlap(playerRect, rect)) {
      pickup.used = true;
      game.player = recoverVitals(game.player, pickup.recovery);
      if (pickup.kind === "diamond") {
        game.lastRegenAt = performance.now();
      }
    }
  }
}

function updateTeleporters(now) {
  for (const teleporter of game.teleporters) {
    if (now - teleporter.usedAt > 650) {
      teleporter.activated = false;
    }
  }
}

function completeLevel(title, text) {
  game.progress = unlockAfterWin(game.levelNumber, game.progress);
  saveProgress();
  showMessage(title, text, game.levelNumber < LEVEL_COUNT ? "下一关" : "回到关卡", () => {
    els.messageDialog.close();
    game.messageOpen = false;
    const next = Math.min(LEVEL_COUNT, game.levelNumber + 1);
    if (canEnterLevel(next, game.progress)) {
      startLevel(next);
    } else {
      openLevelDialog();
    }
  });
}

function checkFlag(playerRect) {
  if (game.tutorialMode) {
    const flagRect = {
      x: gridX(game.level.flag.x),
      y: rowTop(game.level.flag.row) - 80,
      w: 60,
      h: 90
    };
    if (rectsOverlap(playerRect, flagRect)) {
      showMessage("教程完成", "你已经学会基础移动、跳跃、攻击、传送门和道具。", "回到首页", () => {
        els.messageDialog.close();
        game.messageOpen = false;
        game.tutorialMode = false;
        setView("home");
      });
    }
    return;
  }

  if (game.levelNumber === 16) {
    if (!game.finalFlagReady) {
      return;
    }
    const startFlagRect = {
      x: gridX(game.level.spawn.x),
      y: rowTop(game.level.spawn.row) - 86,
      w: 60,
      h: 92
    };
    if (rectsOverlap(playerRect, startFlagRect)) {
      completeLevel("终局通关", "击败最强 BOSS，回到起点旗子完成最终关。");
    }
    return;
  }

  if (game.boss?.alive) {
    return;
  }

  const flagRect = {
    x: gridX(game.level.flag.x),
    y: rowTop(game.level.flag.row) - 80,
    w: 60,
    h: 90
  };
  if (!rectsOverlap(playerRect, flagRect)) {
    return;
  }

  completeLevel("拿到旗子", `第 ${game.levelNumber} 关通关。`);
}

function jump() {
  const now = performance.now();
  if (now - game.lastJumpAt < 170) {
    return;
  }
  if (!attemptAction(ACTIONS.jump)) {
    return;
  }
  game.playerBody.ridingElevatorIndex = null;
  game.playerBody.ridingConveyorIndex = null;
  game.playerBody.vy = -455;
  game.playerBody.grounded = false;
  game.jumpCount += 1;
  game.lastJumpAt = now;
}

function backflip() {
  if (!game.playerBody.grounded) {
    return;
  }
  if (!attemptAction(ACTIONS.backflip)) {
    return;
  }
  const character = getCharacter(game.selectedCharacterId);
  const direction = -game.playerBody.facing || -1;
  game.playerBody.vx = direction * 360 * (1 + (character.backflipBonus || 0));
  game.playerBody.vy = -635;
  game.playerBody.ridingElevatorIndex = null;
  game.playerBody.ridingConveyorIndex = null;
  game.playerBody.grounded = false;
}

function diagonalJump(direction) {
  const now = performance.now();
  if (!game.playerBody.grounded || !attemptAction(ACTIONS.diagonalJump)) {
    return false;
  }
  game.playerBody.vy = -455;
  game.playerBody.ridingElevatorIndex = null;
  game.playerBody.ridingConveyorIndex = null;
  game.playerBody.airBoostX = direction * 420;
  game.playerBody.airBoostUntil = now + 500;
  game.playerBody.facing = direction;
  game.playerBody.grounded = false;
  game.jumpCount = 1;
  game.lastJumpAt = now;
  return true;
}

function crashJump() {
  const character = getCharacter(game.selectedCharacterId);
  const skill = character.crashJump;
  if (!skill || !game.playerBody.grounded) {
    return false;
  }
  if (game.player.stamina < skill.staminaCost || game.player.health <= skill.healthCost) {
    return false;
  }

  game.player = {
    ...game.player,
    stamina: Math.max(0, game.player.stamina - skill.staminaCost),
    health: Math.max(0, game.player.health - skill.healthCost),
    lastAction: ACTIONS.crashJump
  };
  game.playerBody.vy = -780;
  game.playerBody.ridingElevatorIndex = null;
  game.playerBody.ridingConveyorIndex = null;
  game.playerBody.grounded = false;
  game.playerBody.airBoostX = 0;
  game.playerBody.airBoostUntil = 0;
  game.pendingCrash = {
    damage: skill.damage,
    radiusCells: skill.radiusCells
  };
  game.crashUntil = performance.now() + 260;
  game.lastJumpAt = performance.now();
  updateHud();
  return true;
}

function resolveCrashLanding() {
  if (!game.pendingCrash) {
    return;
  }

  const crash = game.pendingCrash;
  game.pendingCrash = null;
  game.crashUntil = performance.now() + 480;
  damageNearbyTargets(crash.damage, crash.radiusCells);
}

function damageNearbyTargets(totalDamage, radiusCells) {
  let remaining = totalDamage;
  const center = {
    x: game.playerBody.x + game.playerBody.w / 2,
    y: game.playerBody.y + game.playerBody.h / 2
  };
  const radius = radiusCells * 70;
  const targets = [];

  for (const enemy of game.enemies) {
    if (!enemy.alive) {
      continue;
    }
    const rect = enemyRect(enemy);
    const distance = Math.hypot(rect.x + rect.w / 2 - center.x, rect.y + rect.h / 2 - center.y);
    if (distance <= radius) {
      targets.push({ type: "enemy", target: enemy, distance });
    }
  }
  if (game.boss?.alive) {
    const rect = bossRect(game.boss);
    const distance = Math.hypot(rect.x + rect.w / 2 - center.x, rect.y + rect.h / 2 - center.y);
    if (distance <= radius) {
      targets.push({ type: "boss", target: game.boss, distance });
    }
  }
  if (game.finalBoss?.alive) {
    const rect = finalBossRect(game.finalBoss);
    const distance = Math.hypot(rect.x + rect.w / 2 - center.x, rect.y + rect.h / 2 - center.y);
    if (distance <= radius) {
      targets.push({ type: "finalBoss", target: game.finalBoss, distance });
    }
  }

  targets.sort((a, b) => a.distance - b.distance);
  for (const entry of targets) {
    if (remaining <= 0) {
      break;
    }
    const health = entry.target.health ?? 2;
    const amount = Math.min(health, remaining);
    if (entry.type === "finalBoss") {
      damageFinalBoss(amount);
    } else {
      entry.target.health = Math.max(0, health - amount);
      entry.target.alive = entry.target.health > 0;
      if (entry.type === "boss" && !entry.target.alive && game.levelNumber < 16) {
        completeLevel("击败守旗怪", `第 ${game.levelNumber} 关通关。`);
      }
    }
    remaining -= amount;
  }
}

function damageClickedTarget(target, damage) {
  if (target.type === "obstacle") {
    target.obstacle.broken = true;
    spawnObstacleDrop(target.obstacle);
    return;
  }
  if (target.type === "teleporter") {
    teleportPlayer(target.teleporter, performance.now());
    return;
  }
  if (target.type === "cannon") {
    damageCannon(target.cannon, damage);
    return;
  }
  if (target.type === "finalBoss") {
    damageFinalBoss(damage);
    return;
  }

  target.enemy.health = Math.max(0, (target.enemy.health ?? 2) - damage);
  target.enemy.alive = target.enemy.health > 0;
  if (target.type === "boss" && !target.enemy.alive && game.levelNumber < 16) {
    completeLevel("击败守旗怪", `第 ${game.levelNumber} 关通关。`);
  }
}

function attackClickedTarget(worldX, worldY) {
  const target = findClickedTarget(worldX, worldY);
  if (!target || !attemptAction(ACTIONS.attack)) {
    return false;
  }

  game.playerBody.facing = worldX >= game.playerBody.x + game.playerBody.w / 2 ? 1 : -1;
  game.attackUntil = performance.now() + 180;
  game.lastAttackAt = performance.now();
  damageClickedTarget(target, getAttackDamage());
  updateHud();
  return true;
}

function findClickedTarget(worldX, worldY) {
  const playerCenter = {
    x: game.playerBody.x + game.playerBody.w / 2,
    y: game.playerBody.y + game.playerBody.h / 2
  };
  const maxDistance = 155;
  const targets = [];
  for (const enemy of game.enemies) {
    if (!enemy.alive) {
      continue;
    }
    targets.push({ type: "enemy", enemy, rect: enemyRect(enemy) });
  }
  if (game.boss?.alive) {
    targets.push({ type: "boss", enemy: game.boss, rect: bossRect(game.boss) });
  }
  if (game.finalBoss?.alive) {
    targets.push({ type: "finalBoss", enemy: game.finalBoss, rect: finalBossRect(game.finalBoss) });
  }
  for (const cannon of game.cannons) {
    if (!cannon.alive || cannon.possessed) {
      continue;
    }
    targets.push({ type: "cannon", cannon, rect: cannonRect(cannon) });
  }
  for (const obstacle of game.obstacles) {
    if (obstacle.broken) {
      continue;
    }
    targets.push({
      type: "obstacle",
      obstacle,
      rect: { x: gridX(obstacle.x), y: rowTop(obstacle.row) - 34, w: 40, h: 40 }
    });
  }
  for (const teleporter of game.teleporters) {
    targets.push({
      type: "teleporter",
      teleporter,
      rect: teleporterRect(teleporter)
    });
  }

  return targets
    .map((target) => {
      const centerX = target.rect.x + target.rect.w / 2;
      const centerY = target.rect.y + target.rect.h / 2;
      return {
        ...target,
        distance: Math.hypot(centerX - playerCenter.x, centerY - playerCenter.y)
      };
    })
    .filter((target) => pointInRect(worldX, worldY, expandRect(target.rect, 12)) && target.distance <= maxDistance)
    .sort((a, b) => a.distance - b.distance)[0] || null;
}

function pointInRect(x, y, rect) {
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}

function expandRect(rect, padding) {
  return {
    x: rect.x - padding,
    y: rect.y - padding,
    w: rect.w + padding * 2,
    h: rect.h + padding * 2
  };
}

function damageCannon(cannon, damage) {
  cannon.health = Math.max(0, cannon.health - Math.min(1, damage));
  cannon.lastHitAt = performance.now();
  cannon.alive = cannon.health > 0;
  if (!cannon.alive && game.possessedCannon?.cannon === cannon) {
    exitCannonPossession();
  }
}

function attack() {
  const now = performance.now();
  if (!attemptAction(ACTIONS.attack)) {
    return;
  }
  game.attackUntil = now + 180;
  game.lastAttackAt = now;
  const damage = getAttackDamage();
  const range = 50;
  const attackRect = {
    x: game.playerBody.facing > 0 ? game.playerBody.x + game.playerBody.w : game.playerBody.x - range,
    y: game.playerBody.y + game.playerBody.h - 30,
    w: range,
    h: 30
  };

  for (const enemy of game.enemies) {
    if (!enemy.alive) {
      continue;
    }
    const rect = enemyRect(enemy);
    if (rectsOverlap(attackRect, rect)) {
      enemy.health = Math.max(0, (enemy.health ?? 2) - damage);
      enemy.alive = enemy.health > 0;
    }
  }
  if (game.boss?.alive && rectsOverlap(attackRect, bossRect(game.boss))) {
    game.boss.health = Math.max(0, game.boss.health - damage);
    game.boss.alive = game.boss.health > 0;
    if (!game.boss.alive && game.levelNumber < 16) {
      completeLevel("击败守旗怪", `第 ${game.levelNumber} 关通关。`);
    }
  }
  if (game.finalBoss?.alive && rectsOverlap(attackRect, finalBossRect(game.finalBoss))) {
    damageFinalBoss(damage);
  }
  for (const cannon of game.cannons) {
    if (!cannon.alive || cannon.possessed) {
      continue;
    }
    if (rectsOverlap(attackRect, cannonRect(cannon))) {
      damageCannon(cannon, damage);
    }
  }
  for (const obstacle of game.obstacles) {
    if (obstacle.broken) {
      continue;
    }
    const rect = { x: gridX(obstacle.x), y: rowTop(obstacle.row) - 34, w: 40, h: 40 };
    if (rectsOverlap(attackRect, rect)) {
      obstacle.broken = true;
      spawnObstacleDrop(obstacle);
    }
  }
  for (const teleporter of game.teleporters) {
    const rect = teleporterRect(teleporter);
    if (rectsOverlap(attackRect, rect)) {
      teleportPlayer(teleporter, now);
      break;
    }
  }
}

function spawnObstacleDrop(obstacle) {
  if (!obstacle.dropPickup) {
    return;
  }
  game.pickups.push({
    x: obstacle.x + 0.1,
    row: obstacle.row + 0.35,
    used: false,
    ...obstacle.dropPickup
  });
  obstacle.dropPickup = null;
}

function teleporterRect(teleporter) {
  return { x: gridX(teleporter.x) - 12, y: rowTop(teleporter.row) - 58, w: 50, h: 58 };
}

function teleportPlayer(teleporter, now) {
  game.playerBody.x = gridX(teleporter.target.x);
  game.playerBody.y = rowTop(teleporter.target.row) - game.playerBody.h;
  game.playerBody.vx = 0;
  game.playerBody.vy = 0;
  game.playerBody.airBoostX = 0;
  game.playerBody.airBoostUntil = 0;
  game.playerBody.grounded = true;
  game.jumpCount = 0;
  teleporter.usedAt = now;
  teleporter.activated = true;
}

function enterCannonPossession(cannon) {
  if (!cannon?.alive || performance.now() - cannon.lastHitAt > 2000) {
    return false;
  }
  const normalMaxHealth = game.player.maxHealth || MAX_HEALTH;
  const normalHealth = game.player.health;
  game.possessedCannon = {
    cannon,
    normalMaxHealth,
    normalHealth,
    damageTaken: 0
  };
  cannon.possessed = true;
  game.player = {
    ...game.player,
    maxHealth: 25,
    health: 25
  };
  updateHud();
  return true;
}

function exitCannonPossession() {
  if (!game.possessedCannon) {
    return false;
  }
  const possession = game.possessedCannon;
  possession.cannon.possessed = false;
  game.possessedCannon = null;
  game.player = {
    ...game.player,
    maxHealth: possession.normalMaxHealth,
    health: Math.max(0, possession.normalHealth - (possession.damageTaken || 0))
  };
  updateHud();
  return true;
}

function handlePossessionEnter(now) {
  if (game.possessedCannon) {
    if (now - game.lastEnterAt < 360) {
      game.lastEnterAt = -Infinity;
      exitCannonPossession();
    } else {
      game.lastEnterAt = now;
      shootCannonball(game.possessedCannon.cannon, game.cannonAimDir || 1, "player", now);
    }
    return true;
  }

  const cannon = findPossessableCannon();
  if (cannon) {
    game.lastEnterAt = now;
    return enterCannonPossession(cannon);
  }
  return false;
}

function findPossessableCannon() {
  const now = performance.now();
  return game.cannons.find((cannon) => (
    cannon.alive
    && !cannon.possessed
    && now - cannon.lastHitAt <= 2000
  )) || null;
}

function ultimate() {
  const character = getCharacter(game.selectedCharacterId);
  if (!character.ultimate || game.player.ultimateUsed || !attemptAction(ACTIONS.ultimate)) {
    return;
  }

  const center = {
    x: game.playerBody.x + game.playerBody.w / 2,
    y: game.playerBody.y + game.playerBody.h / 2
  };
  const radius = character.ultimate.radiusCells * 70;
  const damage = character.ultimate.damage;
  for (const enemy of game.enemies) {
    if (!enemy.alive) {
      continue;
    }
    const rect = enemyRect(enemy);
    const dx = rect.x + rect.w / 2 - center.x;
    const dy = rect.y + rect.h / 2 - center.y;
    if (Math.hypot(dx, dy) <= radius) {
      enemy.health = Math.max(0, (enemy.health ?? 2) - damage);
      enemy.alive = enemy.health > 0;
    }
  }
  if (game.boss?.alive) {
    const rect = bossRect(game.boss);
    const dx = rect.x + rect.w / 2 - center.x;
    const dy = rect.y + rect.h / 2 - center.y;
    if (Math.hypot(dx, dy) <= radius) {
      game.boss.health = Math.max(0, game.boss.health - damage);
      game.boss.alive = game.boss.health > 0;
      if (!game.boss.alive && game.levelNumber < 16) {
        completeLevel("击败守旗怪", `第 ${game.levelNumber} 关通关。`);
      }
    }
  }
  if (game.finalBoss?.alive) {
    const rect = finalBossRect(game.finalBoss);
    const dx = rect.x + rect.w / 2 - center.x;
    const dy = rect.y + rect.h / 2 - center.y;
    if (Math.hypot(dx, dy) <= radius) {
      damageFinalBoss(damage);
    }
  }

  game.player = {
    ...game.player,
    ultimateUsed: true
  };
  game.ultimateUntil = performance.now() + 420;
}

function damageFinalBoss(amount) {
  if (!game.finalBoss?.alive) {
    return;
  }
  game.finalBoss.health = Math.max(0, game.finalBoss.health - amount);
  game.finalBoss.alive = game.finalBoss.health > 0;
  if (!game.finalBoss.alive) {
    game.finalFlagReady = true;
    game.boss = null;
  }
}

function draw(now) {
  if (!game.level || !game.playerBody) {
    return;
  }
  const cameraY = getCameraY();

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawBackground(cameraY);

  ctx.save();
  ctx.translate(0, -cameraY);
  drawPlatforms(now);
  drawTutorialHints();
  drawElevators(now);
  drawPickups(now);
  drawObstacles();
  drawTeleporters(now);
  drawEnemies(now);
  drawCannons(now);
  drawCannonballs();
  drawBoss(now);
  drawFinalBoss(now);
  drawFlag(now);
  drawStartFlag(now);
  drawClones(now);
  drawPlayer(now);
  drawUltimate(now);
  drawCrash(now);
  ctx.restore();

  drawFooterHint();
}

function getCameraY() {
  const body = game.playerBody;
  if (!game.level || !body) {
    return 0;
  }
  return Math.max(0, Math.min(game.level.rows * 70 - canvas.height + 120, body.y - canvas.height * 0.56));
}

function drawBackground(cameraY) {
  const sky = ctx.createLinearGradient(0, 0, 0, canvas.height);
  sky.addColorStop(0, "#8ee7ff");
  sky.addColorStop(0.58, "#e2fbff");
  sky.addColorStop(1, "#fff3bf");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "rgba(255,255,255,0.6)";
  for (let i = 0; i < 8; i += 1) {
    const x = (i * 150 + cameraY * 0.08) % (canvas.width + 160) - 80;
    const y = 70 + (i % 3) * 80;
    ctx.beginPath();
    ctx.ellipse(x, y, 54, 16, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPlatforms(now) {
  for (const platform of game.level.platforms) {
    const rect = platformRect(platform);
    const active = platformActive(platform, now);
    ctx.globalAlpha = active ? 1 : 0.26;
    ctx.fillStyle = platform.type === "timed" ? "#ffd166" : platform.type === "conveyor" ? "#74c0fc" : "#51cf66";
    roundRect(rect.x, rect.y, rect.w, rect.h, 7);
    ctx.fill();
    ctx.strokeStyle = "#17212b";
    ctx.lineWidth = 3;
    ctx.stroke();
    if (platform.type === "conveyor") {
      ctx.fillStyle = "#17212b";
      for (let x = rect.x + 18; x < rect.x + rect.w - 8; x += 30) {
        ctx.beginPath();
        if ((platform.dir || 1) > 0) {
          ctx.moveTo(x, rect.y + 6);
          ctx.lineTo(x + 12, rect.y + 10);
          ctx.lineTo(x, rect.y + 14);
        } else {
          ctx.moveTo(x + 12, rect.y + 6);
          ctx.lineTo(x, rect.y + 10);
          ctx.lineTo(x + 12, rect.y + 14);
        }
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
}

function drawElevators(now) {
  for (const elevator of game.elevators) {
    const rect = elevatorRect(elevator, now);
    const topY = rowTop(elevator.rowB);
    const bottomY = rowTop(elevator.rowA);
    const railX = rect.x + rect.w / 2;

    ctx.strokeStyle = "rgba(23, 33, 43, 0.45)";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(railX, topY);
    ctx.lineTo(railX, bottomY + 18);
    ctx.stroke();

    ctx.fillStyle = "#ffd43b";
    roundRect(rect.x, rect.y, rect.w, rect.h, 7);
    ctx.fill();
    ctx.strokeStyle = "#17212b";
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = "#17212b";
    ctx.beginPath();
    ctx.moveTo(rect.x + 18, rect.y + 10);
    ctx.lineTo(rect.x + 30, rect.y + 4);
    ctx.lineTo(rect.x + 42, rect.y + 10);
    ctx.moveTo(rect.x + rect.w - 18, rect.y + 10);
    ctx.lineTo(rect.x + rect.w - 30, rect.y + 16);
    ctx.lineTo(rect.x + rect.w - 42, rect.y + 10);
    ctx.stroke();
  }
}

function drawTutorialHints() {
  if (!game.level?.tutorialHints) {
    return;
  }
  ctx.save();
  ctx.font = "bold 16px sans-serif";
  ctx.textAlign = "left";
  for (const hint of game.level.tutorialHints) {
    const x = gridX(hint.x);
    const y = rowTop(hint.row);
    const width = Math.min(300, Math.max(160, ctx.measureText(hint.text).width + 24));
    ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
    roundRect(x, y - 34, width, 30, 8);
    ctx.fill();
    ctx.strokeStyle = "#17212b";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#17212b";
    ctx.fillText(hint.text, x + 12, y - 13);
  }
  ctx.restore();
}

function drawPickups(now) {
  for (const pickup of game.pickups) {
    if (pickup.used) {
      continue;
    }
    const x = gridX(pickup.x) + 14;
    const y = rowTop(pickup.row) - 14 + Math.sin(now / 180) * 3;
    ctx.strokeStyle = "#17212b";
    ctx.lineWidth = 3;
    if (pickup.kind === "heart") {
      ctx.fillStyle = "#ff6b8a";
      heart(x, y, 17);
    } else if (pickup.kind === "diamond") {
      ctx.fillStyle = "#91a7ff";
      diamond(x, y, 18);
    } else {
      ctx.fillStyle = "#fff3bf";
      star(x, y, 15, 7, 5);
    }
    ctx.fill();
    ctx.stroke();
  }
}

function drawObstacles() {
  for (const obstacle of game.obstacles) {
    if (obstacle.broken) {
      continue;
    }
    const x = gridX(obstacle.x);
    const y = rowTop(obstacle.row) - 34;
    ctx.fillStyle = obstacle.dropPickup?.kind === "diamond" ? "#9775fa" : "#b08968";
    roundRect(x, y, 40, 40, 6);
    ctx.fill();
    ctx.strokeStyle = "#17212b";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + 7, y + 7);
    ctx.lineTo(x + 33, y + 33);
    ctx.moveTo(x + 33, y + 7);
    ctx.lineTo(x + 7, y + 33);
    ctx.stroke();
    if (obstacle.dropPickup?.kind === "diamond") {
      ctx.fillStyle = "#fff3bf";
      diamond(x + 20, y + 20, 7);
      ctx.fill();
      ctx.stroke();
    }
  }
}

function drawTeleporters(now) {
  for (const teleporter of game.teleporters) {
    const rect = teleporterRect(teleporter);
    const pulse = Math.sin(now / 150) * 4;
    ctx.fillStyle = teleporter.activated ? "rgba(32, 184, 165, 0.32)" : "rgba(145, 167, 255, 0.24)";
    ctx.beginPath();
    ctx.ellipse(rect.x + rect.w / 2, rect.y + rect.h / 2, 30 + pulse, 24 + pulse * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#17212b";
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = "#845ef7";
    roundRect(rect.x + 13, rect.y + 16, 24, 30, 8);
    ctx.fill();
    ctx.strokeStyle = "#17212b";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = "#fff3bf";
    ctx.beginPath();
    ctx.arc(rect.x + 25, rect.y + 30, 6 + Math.sin(now / 120) * 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawEnemies(now) {
  for (const enemy of game.enemies) {
    if (!enemy.alive) {
      continue;
    }
    const x = gridX(enemy.x);
    const y = rowTop(enemy.row) - 30;
    ctx.fillStyle = "#495057";
    roundRect(x, y, 34, 30, 9);
    ctx.fill();
    ctx.strokeStyle = "#17212b";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.fillRect(x + 8, y + 9, 5, 5);
    ctx.fillRect(x + 21, y + 9, 5, 5);
  }
}

function drawCannons(now) {
  for (const cannon of game.cannons) {
    if (!cannon.alive) {
      continue;
    }
    const rect = cannonRect(cannon);
    const pulse = cannon.possessed ? Math.sin(now / 120) * 2 : 0;
    ctx.fillStyle = cannon.possessed ? "#20c997" : "#5c677d";
    roundRect(rect.x, rect.y + pulse, rect.w, rect.h, 10);
    ctx.fill();
    ctx.strokeStyle = "#17212b";
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = "#17212b";
    const barrelX = cannon.dir >= 0 ? rect.x + rect.w - 2 : rect.x - 18;
    roundRect(barrelX, rect.y + 13 + pulse, 22, 12, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#ffd43b";
    ctx.font = "bold 12px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("大炮", rect.x + rect.w / 2, rect.y - 6);
    ctx.fillStyle = "#fff";
    ctx.fillRect(rect.x + 12, rect.y + 15 + pulse, 6, 6);
    ctx.fillRect(rect.x + 28, rect.y + 15 + pulse, 6, 6);
  }
}

function drawCannonballs() {
  for (const ball of game.cannonballs) {
    if (!ball.active) {
      continue;
    }
    ctx.fillStyle = ball.owner === "player" ? "#20c997" : "#e03131";
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#17212b";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

function drawBoss(now) {
  const boss = game.boss;
  if (!boss || !boss.alive) {
    return;
  }

  const rect = bossRect(boss);
  const pulse = Math.sin(now / 180) * 2;
  ctx.fillStyle = "rgba(239, 71, 111, 0.14)";
  ctx.beginPath();
  ctx.ellipse(rect.x + rect.w / 2, rect.y + rect.h - 18, 78, 34, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#7c2d12";
  roundRect(rect.x, rect.y + pulse, rect.w, rect.h, 14);
  ctx.fill();
  ctx.strokeStyle = "#17212b";
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = "#ffd166";
  ctx.fillRect(rect.x + 10, rect.y + 16 + pulse, 8, 8);
  ctx.fillRect(rect.x + rect.w - 18, rect.y + 16 + pulse, 8, 8);
  ctx.strokeStyle = "#17212b";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(rect.x + 14, rect.y + 40 + pulse);
  ctx.lineTo(rect.x + rect.w - 14, rect.y + 40 + pulse);
  ctx.stroke();

  const barWidth = 72;
  const barX = rect.x + rect.w / 2 - barWidth / 2;
  const barY = rect.y - 18;
  ctx.fillStyle = "#ffffff";
  roundRect(barX, barY, barWidth, 10, 4);
  ctx.fill();
  ctx.strokeStyle = "#17212b";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#ef476f";
  roundRect(barX, barY, barWidth * (boss.health / boss.maxHealth), 10, 4);
  ctx.fill();
}

function drawFinalBoss(now) {
  const boss = game.finalBoss;
  if (!boss || !boss.alive) {
    return;
  }

  if (boss.beam) {
    const charging = now < boss.beam.activeAt;
    ctx.strokeStyle = charging ? "rgba(255, 209, 102, 0.72)" : "rgba(239, 71, 111, 0.88)";
    ctx.lineWidth = charging ? 8 : 16;
    ctx.beginPath();
    ctx.moveTo(boss.beam.x, boss.beam.y);
    ctx.lineTo(boss.beam.x + boss.beam.dx * 1800, boss.beam.y + boss.beam.dy * 1800);
    ctx.stroke();
  }

  const rect = finalBossRect(boss);
  const pulse = Math.sin(now / 140) * 3;
  ctx.fillStyle = "rgba(124, 45, 18, 0.22)";
  ctx.beginPath();
  ctx.ellipse(rect.x + rect.w / 2, rect.y + rect.h - 18, 104, 38, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#3b1f1a";
  roundRect(rect.x, rect.y + pulse, rect.w, rect.h, 16);
  ctx.fill();
  ctx.strokeStyle = "#17212b";
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = "#ff922b";
  ctx.fillRect(rect.x + 14, rect.y + 20 + pulse, 10, 10);
  ctx.fillRect(rect.x + rect.w - 24, rect.y + 20 + pulse, 10, 10);

  const barWidth = 110;
  const barX = rect.x + rect.w / 2 - barWidth / 2;
  const barY = rect.y - 22;
  ctx.fillStyle = "#ffffff";
  roundRect(barX, barY, barWidth, 12, 4);
  ctx.fill();
  ctx.strokeStyle = "#17212b";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#c92a2a";
  roundRect(barX, barY, barWidth * (boss.health / boss.maxHealth), 12, 4);
  ctx.fill();
}

function drawFlag(now) {
  if (game.levelNumber === 16) {
    return;
  }
  const x = gridX(game.level.flag.x);
  const y = rowTop(game.level.flag.row) - 80;
  ctx.strokeStyle = "#17212b";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(x, y + 82);
  ctx.lineTo(x, y);
  ctx.stroke();
  ctx.fillStyle = "#ef476f";
  ctx.beginPath();
  ctx.moveTo(x + 2, y + 4);
  ctx.lineTo(x + 66, y + 4 + Math.sin(now / 180) * 2);
  ctx.lineTo(x + 48, y + 28);
  ctx.lineTo(x + 66, y + 52);
  ctx.lineTo(x + 2, y + 52);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawStartFlag(now) {
  if (game.levelNumber !== 16 || !game.finalFlagReady) {
    return;
  }
  const x = gridX(game.level.spawn.x);
  const y = rowTop(game.level.spawn.row) - 86;
  ctx.strokeStyle = "#17212b";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(x, y + 86);
  ctx.lineTo(x, y);
  ctx.stroke();
  ctx.fillStyle = "#12b886";
  ctx.beginPath();
  ctx.moveTo(x + 2, y + 4);
  ctx.lineTo(x + 72, y + 4 + Math.sin(now / 180) * 2);
  ctx.lineTo(x + 48, y + 30);
  ctx.lineTo(x + 72, y + 56);
  ctx.lineTo(x + 2, y + 56);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawPlayer(now) {
  const character = getCharacter(game.selectedCharacterId);
  const body = game.playerBody;
  const h = body.crouching ? 34 : body.h;
  const y = body.y + (body.crouching ? 14 : 0);

  ctx.save();
  ctx.translate(body.x + body.w / 2, y + h / 2);
  ctx.scale(body.facing, 1);
  if (now < game.hurtFlashUntil && Math.floor(now / 120) % 2 === 0) {
    ctx.globalAlpha = 0.36;
  }
  ctx.fillStyle = character.color;
  roundRect(-body.w / 2, -h / 2, body.w, h, 14);
  ctx.fill();
  ctx.strokeStyle = "#17212b";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = "#17212b";
  ctx.beginPath();
  ctx.arc(-7, -8, 3.2, 0, Math.PI * 2);
  ctx.arc(7, -8, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = character.accent;
  ctx.fillRect(-18, h / 2 - 5, 16, 8);
  ctx.fillRect(2, h / 2 - 5, 16, 8);
  if (now < game.attackUntil) {
    ctx.fillStyle = "rgba(255, 209, 102, 0.82)";
    ctx.beginPath();
    ctx.ellipse(34, h / 2 - 15, 26, 12, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  drawHurtEffect(now, body);
}

function drawClones(now) {
  const visibleCloneOrder = getLivingClones();
  for (let order = 0; order < visibleCloneOrder.length; order += 1) {
    const clone = visibleCloneOrder[order];
    if (!clone.alive) {
      continue;
    }
    const visualOffsetX = ((order % 5) - 2) * 4;
    const visualOffsetY = -Math.floor(order / 5) * 5;
    ctx.save();
    ctx.translate(clone.x + clone.w / 2 + visualOffsetX, clone.y + clone.h / 2 + visualOffsetY);
    ctx.scale(clone.facing || 1, 1);
    if (now - clone.lastHurtAt < 500 && Math.floor(now / 90) % 2 === 0) {
      ctx.globalAlpha = 0.42;
    } else {
      ctx.globalAlpha = 0.78;
    }
    ctx.fillStyle = "#66d9e8";
    roundRect(-clone.w / 2, -clone.h / 2, clone.w, clone.h, 12);
    ctx.fill();
    ctx.strokeStyle = "#17212b";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = "#17212b";
    ctx.beginPath();
    ctx.arc(-5, -7, 2.6, 0, Math.PI * 2);
    ctx.arc(5, -7, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff3bf";
    ctx.fillRect(-13, clone.h / 2 - 5, 11, 7);
    ctx.fillRect(2, clone.h / 2 - 5, 11, 7);
    if (now < clone.attackUntil) {
      ctx.fillStyle = "rgba(102, 217, 232, 0.85)";
      ctx.beginPath();
      ctx.ellipse(27, clone.h / 2 - 13, 20, 10, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    const barWidth = 30;
    const barX = clone.x + clone.w / 2 - barWidth / 2 + visualOffsetX;
    const barY = clone.y - 10 + visualOffsetY;
    ctx.fillStyle = "#ffffff";
    roundRect(barX, barY, barWidth, 6, 3);
    ctx.fill();
    ctx.strokeStyle = "#17212b";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#20c997";
    roundRect(barX, barY, barWidth * (clone.health / clone.maxHealth), 6, 3);
    ctx.fill();
    ctx.fillStyle = "#17212b";
    ctx.font = "bold 10px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`${order + 1}`, clone.x + clone.w / 2 + visualOffsetX, clone.y + clone.h + 10 + visualOffsetY);
  }
}

function drawHurtEffect(now, body) {
  if (now >= game.hurtEffectUntil) {
    return;
  }
  const progress = 1 - (game.hurtEffectUntil - now) / 1000;
  const centerX = body.x + body.w / 2;
  const centerY = body.y + body.h / 2;

  ctx.save();
  ctx.globalAlpha = 1 - progress;
  ctx.strokeStyle = "#ef476f";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(centerX, centerY, 24 + progress * 34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#ef476f";
  ctx.font = "bold 18px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(`-${game.lastDamageAmount}`, centerX, body.y - 14 - progress * 20);
  ctx.restore();
}

function drawUltimate(now) {
  if (now >= game.ultimateUntil) {
    return;
  }
  const body = game.playerBody;
  const progress = 1 - (game.ultimateUntil - now) / 420;
  ctx.strokeStyle = `rgba(247, 103, 7, ${0.85 - progress * 0.65})`;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(body.x + body.w / 2, body.y + body.h / 2, 140 * progress, 0, Math.PI * 2);
  ctx.stroke();
}

function drawCrash(now) {
  if (now >= game.crashUntil) {
    return;
  }
  const body = game.playerBody;
  const progress = 1 - (game.crashUntil - now) / 480;
  const radius = game.pendingCrash ? 34 : 140 * progress;
  ctx.strokeStyle = `rgba(112, 72, 232, ${game.pendingCrash ? 0.75 : 0.8 - progress * 0.62})`;
  ctx.lineWidth = game.pendingCrash ? 5 : 7;
  ctx.beginPath();
  ctx.arc(body.x + body.w / 2, body.y + body.h, radius, 0, Math.PI * 2);
  ctx.stroke();
}

function drawFooterHint() {
  if (game.player.stamina <= 0) {
    ctx.fillStyle = "rgba(239, 71, 111, 0.92)";
    roundRect(20, canvas.height - 54, 360, 34, 8);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = "bold 16px sans-serif";
    ctx.fillText("体力耗尽：生命正在每秒减少 1 点", 36, canvas.height - 32);
  }
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function star(cx, cy, outer, inner, points) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
    if (i === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.closePath();
}

function heart(cx, cy, size) {
  const top = cy - size * 0.2;
  ctx.beginPath();
  ctx.moveTo(cx, cy + size * 0.55);
  ctx.bezierCurveTo(cx - size, cy, cx - size * 0.75, top - size * 0.7, cx, top);
  ctx.bezierCurveTo(cx + size * 0.75, top - size * 0.7, cx + size, cy, cx, cy + size * 0.55);
  ctx.closePath();
}

function diamond(cx, cy, size) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - size);
  ctx.lineTo(cx + size, cy);
  ctx.lineTo(cx, cy + size);
  ctx.lineTo(cx - size, cy);
  ctx.closePath();
}

function gameLoop(now) {
  const dt = Math.min(0.033, (now - (game.lastFrameAt || now)) / 1000);
  game.lastFrameAt = now;
  if (game.view === "game") {
    updateGame(dt, now);
    draw(now);
  }
  requestAnimationFrame(gameLoop);
}

function handleKeyDown(event) {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter"].includes(event.key)) {
    event.preventDefault();
  }
  if (event.key === "CapsLock" || event.code === "CapsLock" || event.key === "Lang1" || event.key === "Lang2") {
    event.preventDefault();
    toggleKeyboardOnlyMode();
    return;
  }
  if (event.key === "Delete" || event.key === "Backspace") {
    event.preventDefault();
    cyclePointerMode();
    return;
  }
  if (event.key.toLowerCase() === "a") {
    openLevelDialog();
    return;
  }
  if (game.view !== "game" || game.messageOpen) {
    return;
  }
  if (event.key === "ArrowLeft") {
    game.cannonAimDir = -1;
    if (game.possessedCannon) {
      game.possessedCannon.cannon.dir = -1;
    }
  }
  if (event.key === "ArrowRight") {
    game.cannonAimDir = 1;
    if (game.possessedCannon) {
      game.possessedCannon.cannon.dir = 1;
    }
  }
  if (event.key === "Enter" && !event.repeat) {
    const now = performance.now();
    if (handlePossessionEnter(now)) {
      return;
    }
    const character = getCharacter(game.selectedCharacterId);
    if (character.crashJump) {
      crashJump();
      return;
    }
    game.diagonalJumpArmed = true;
    return;
  }
  if (game.diagonalJumpArmed && ["ArrowLeft", "ArrowRight"].includes(event.key) && !event.repeat) {
    diagonalJump(event.key === "ArrowRight" ? 1 : -1);
    game.diagonalJumpArmed = false;
    return;
  }
  if (event.key === "ArrowUp" && !event.repeat) {
    jump();
  }
  if (event.key === "ArrowRight" && !event.repeat) {
    const now = performance.now();
    if (now - game.lastRightTapAt < 290 && getActionCost(game.selectedCharacterId, ACTIONS.sprint) <= game.player.stamina) {
      if (attemptAction(ACTIONS.sprint)) {
        game.sprintUntil = now + 700;
      }
    }
    game.lastRightTapAt = now;
  }
  if (event.key.toLowerCase() === "j" && !event.repeat) {
    backflip();
  }
  if ((event.key.toLowerCase() === "k" || event.code === "KeyK") && !event.repeat) {
    event.preventDefault();
    summonClone();
  }
  if ((event.key.toLowerCase() === "l" || event.code === "KeyL") && !event.repeat) {
    event.preventDefault();
    cycleCloneSummonMode();
  }
  if ((event.key === "?" || event.key === "/" || event.code === "Slash") && !event.repeat) {
    event.preventDefault();
    shareHealthWithClones();
  }
  if (event.key === "Alt" && !event.repeat) {
    event.preventDefault();
    const now = performance.now();
    const character = getCharacter(game.selectedCharacterId);
    if (character.ultimate && now - game.lastOptionTapAt < 360) {
      game.lastOptionTapAt = -Infinity;
      ultimate();
    } else {
      game.lastOptionTapAt = now;
      attack();
    }
  }
  keys.add(event.key);
}

function handleKeyUp(event) {
  keys.delete(event.key);
}

function updatePointerDirection(clientX) {
  const dx = clientX - game.pointerControl.startX;
  const deadZone = 18;
  if (Math.abs(dx) < deadZone) {
    game.pointerControl.direction = 0;
    return;
  }
  game.pointerControl.direction = dx > 0 ? 1 : -1;
}

function updatePointerHoverDirection(clientX, clientY) {
  if (game.view !== "game" || game.messageOpen || game.pointerControl.active) {
    return;
  }
  if (!pointerModeAllowsGameInput(clientX, clientY)) {
    game.pointerControl.direction = 0;
    game.pointerControl.lastX = clientX;
    return;
  }
  if (game.pointerControl.lastX === null) {
    game.pointerControl.lastX = clientX;
    return;
  }

  const dx = clientX - game.pointerControl.lastX;
  game.pointerControl.lastX = clientX;
  if (Math.abs(dx) < 2) {
    return;
  }
  game.pointerControl.direction = dx > 0 ? 1 : -1;
  game.pointerControl.lastMoveAt = performance.now();
}

function canvasPointToWorld(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return {
    x: (clientX - rect.left) * scaleX,
    y: (clientY - rect.top) * scaleY + getCameraY()
  };
}

function handleCanvasTap(event) {
  if (!pointerModeAllowsGameInput(event.clientX, event.clientY)) {
    return;
  }
  const point = canvasPointToWorld(event.clientX, event.clientY);
  if (attackClickedTarget(point.x, point.y)) {
    return;
  }
  jump();
}

function handleCanvasPointerDown(event) {
  if (game.view !== "game" || game.messageOpen) {
    return;
  }
  if (!pointerModeAllowsGameInput(event.clientX, event.clientY)) {
    return;
  }
  event.preventDefault();
  canvas.setPointerCapture?.(event.pointerId);
  game.pointerControl.active = true;
  game.pointerControl.startX = event.clientX;
  game.pointerControl.startY = event.clientY;
  game.pointerControl.downAt = performance.now();
  game.pointerControl.moved = false;
  game.pointerControl.direction = 0;
}

function handleCanvasPointerMove(event) {
  if (!game.pointerControl.active) {
    updatePointerHoverDirection(event.clientX, event.clientY);
    return;
  }
  if (!pointerModeAllowsGameInput(event.clientX, event.clientY)) {
    game.pointerControl.direction = 0;
    return;
  }
  event.preventDefault();
  const dx = event.clientX - game.pointerControl.startX;
  const dy = event.clientY - game.pointerControl.startY;
  if (Math.hypot(dx, dy) > 14) {
    game.pointerControl.moved = true;
  }
  updatePointerDirection(event.clientX);
}

function handleCanvasPointerUp(event) {
  if (!game.pointerControl.active) {
    return;
  }
  event.preventDefault();
  canvas.releasePointerCapture?.(event.pointerId);
  const canTap = pointerModeAllowsGameInput(event.clientX, event.clientY);
  const tapped = !game.pointerControl.moved
    && Math.hypot(event.clientX - game.pointerControl.startX, event.clientY - game.pointerControl.startY) <= 14;
  const quickTap = performance.now() - game.pointerControl.downAt < 220;
  game.pointerControl.active = false;
  game.pointerControl.direction = 0;
  game.pointerControl.moved = false;
  if (canTap && tapped && quickTap) {
    handleCanvasTap(event);
  }
}

els.startButton.addEventListener("click", () => openCharacterSelect("start"));
els.tutorialButton.addEventListener("click", startTutorial);
els.levelButton.addEventListener("click", openLevelDialog);
els.helpButton.addEventListener("click", () => els.helpDialog.showModal());
els.backHomeButton.addEventListener("click", () => setView(game.characterSelectMode === "switch" ? "game" : "home"));
els.switchCharacterButton.addEventListener("click", () => {
  if (game.characterSwitchesThisLevel < MAX_CHARACTER_SWITCHES_PER_LEVEL) {
    openCharacterSelect("switch");
  }
});
els.openLevelsButton.addEventListener("click", openLevelDialog);
els.restartButton.addEventListener("click", () => startLevel(game.levelNumber));
els.summonCloneButton.addEventListener("click", () => {
  if (game.view === "game" && !game.messageOpen) {
    summonClone();
  }
});
els.shareCloneHealthButton.addEventListener("click", () => {
  if (game.view === "game" && !game.messageOpen) {
    shareHealthWithClones();
  }
});
els.absorbClonesButton.addEventListener("click", () => {
  if (game.view === "game" && !game.messageOpen) {
    absorbClonesForHealth();
  }
});
els.playerOnlyPauseButton.addEventListener("click", () => {
  if (game.view === "game" && !game.messageOpen) {
    togglePlayerOnlyPause();
  }
});
els.closeLevelsButton.addEventListener("click", () => els.levelDialog.close());
els.closeHelpButton.addEventListener("click", () => els.helpDialog.close());
els.closeArtButton.addEventListener("click", () => els.artDialog.close());

els.characterGrid.addEventListener("click", (event) => {
  const playId = event.target.dataset.play;
  const artId = event.target.dataset.art;
  if (playId) {
    game.selectedCharacterId = playId;
    if (game.characterSelectMode === "switch" && game.player) {
      resetInputState();
      const character = getCharacter(playId);
      const maxStamina = character.maxStamina || MAX_STAMINA;
      const maxHealth = character.maxHealth || MAX_HEALTH;
      game.player = {
        ...game.player,
        characterId: playId,
        maxStamina,
        maxHealth,
        stamina: Math.min(maxStamina, game.player.stamina),
        health: Math.min(maxHealth, game.player.health)
      };
      game.lastRegenAt = performance.now();
      game.lastHealthRegenAt = performance.now();
      game.characterSwitchesThisLevel += 1;
      els.characterName.textContent = getCharacter(playId).name;
      updateHud();
      updateSwitchCharacterButton();
      setView("game");
    } else {
      startLevel(getStartLevel());
    }
  }
  if (artId) {
    openArt(artId);
  }
});

window.addEventListener("keydown", handleKeyDown);
window.addEventListener("keyup", handleKeyUp);
window.addEventListener("blur", resetInputState);
canvas.addEventListener("pointerdown", handleCanvasPointerDown);
canvas.addEventListener("pointermove", handleCanvasPointerMove);
canvas.addEventListener("pointerup", handleCanvasPointerUp);
canvas.addEventListener("pointercancel", handleCanvasPointerUp);

renderCharacters();
renderLevels();
setView("home");
requestAnimationFrame(gameLoop);
