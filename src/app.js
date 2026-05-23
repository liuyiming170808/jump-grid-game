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
} from "./gameLogic.js";

const STORAGE_KEY = "jump-grid-progress-v1";
const canvas = document.querySelector("#gameCanvas");
const ctx = canvas.getContext("2d");
const keys = new Set();

const els = {
  homeView: document.querySelector("#homeView"),
  characterView: document.querySelector("#characterView"),
  gameView: document.querySelector("#gameView"),
  startButton: document.querySelector("#startButton"),
  levelButton: document.querySelector("#levelButton"),
  backHomeButton: document.querySelector("#backHomeButton"),
  characterGrid: document.querySelector("#characterGrid"),
  levelDialog: document.querySelector("#levelDialog"),
  closeLevelsButton: document.querySelector("#closeLevelsButton"),
  levelGrid: document.querySelector("#levelGrid"),
  openLevelsButton: document.querySelector("#openLevelsButton"),
  restartButton: document.querySelector("#restartButton"),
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
  healthText: document.querySelector("#healthText")
};

const game = {
  view: "home",
  progress: loadProgress(),
  selectedCharacterId: CHARACTERS[0].id,
  levelNumber: 1,
  level: null,
  player: null,
  playerBody: null,
  enemies: [],
  obstacles: [],
  pickups: [],
  attackUntil: 0,
  lastAttackAt: -Infinity,
  lastRightTapAt: -Infinity,
  sprintUntil: 0,
  lastJumpAt: -Infinity,
  damageCooldownUntil: 0,
  messageOpen: false,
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

function setView(view) {
  game.view = view;
  els.homeView.classList.toggle("hidden", view !== "home");
  els.characterView.classList.toggle("hidden", view !== "characters");
  els.gameView.classList.toggle("hidden", view !== "game");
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
      <button class="primary-button" data-play="${character.id}">选择出发</button>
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
    const type = levelNumber >= 4 && row % 8 === 0 ? "timed" : "solid";
    platforms.push({
      x: Math.min(drift, columns - width),
      row,
      w: width,
      type,
      period: Math.max(1800, 3600 - levelNumber * 120),
      phase: row * 0.35
    });
  }

  const enemies = Array.from({ length: Math.min(1 + Math.floor(levelNumber / 3), 5) }, (_, index) => {
    const platform = platforms[3 + index * 2] || platforms[platforms.length - 2];
    return {
      x: platform.x + platform.w / 2,
      row: platform.row + 0.75,
      minX: platform.x,
      maxX: platform.x + platform.w,
      dir: index % 2 === 0 ? 1 : -1,
      alive: true
    };
  });

  const obstacles = Array.from({ length: Math.min(1 + Math.floor(levelNumber / 4), 4) }, (_, index) => {
    const platform = platforms[4 + index * 3] || platforms[platforms.length - 3];
    return {
      x: platform.x + platform.w - 0.75,
      row: platform.row + 0.5,
      broken: false
    };
  });

  const pickups = Array.from({ length: 3 }, (_, index) => {
    const platform = platforms[2 + index * Math.max(2, Math.floor(platforms.length / 4))] || platforms[index + 2];
    return {
      x: platform.x + 0.8,
      row: platform.row + 1,
      used: false,
      recovery: index === 1 ? { stamina: 3, health: 2 } : { stamina: 2, health: 1 }
    };
  });

  return {
    number: levelNumber,
    name: `第 ${levelNumber} 关：星阶 ${levelNumber}`,
    rows,
    columns,
    platforms,
    enemies,
    obstacles,
    pickups,
    flag: { x: platforms[platforms.length - 1].x + 1, row: rows - 1 },
    spawn: { x: 1, row: 1 }
  };
}

function startLevel(levelNumber) {
  if (!canEnterLevel(levelNumber, game.progress)) {
    return;
  }

  game.levelNumber = levelNumber;
  game.level = createLevel(levelNumber);
  game.player = createPlayerState(game.selectedCharacterId, levelNumber);
  game.enemies = game.level.enemies.map((enemy) => ({ ...enemy }));
  game.obstacles = game.level.obstacles.map((obstacle) => ({ ...obstacle }));
  game.pickups = game.level.pickups.map((pickup) => ({ ...pickup }));
  spawnPlayerBody();
  game.messageOpen = false;
  els.levelName.textContent = game.level.name;
  els.characterName.textContent = getCharacter(game.selectedCharacterId).name;
  updateHud();
  setView("game");
}

function spawnPlayerBody() {
  const { x, row } = game.level.spawn;
  game.playerBody = {
    x: gridX(x),
    y: rowTop(row) - 48,
    w: 34,
    h: 48,
    vx: 0,
    vy: 0,
    grounded: true,
    crouching: false,
    facing: 1
  };
}

function respawnAtStart() {
  game.player = createPlayerState(game.selectedCharacterId, game.levelNumber);
  spawnPlayerBody();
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
  els.staminaBar.style.width = `${(stamina / MAX_STAMINA) * 100}%`;
  els.healthBar.style.width = `${(health / MAX_HEALTH) * 100}%`;
  els.staminaText.textContent = `${stamina.toFixed(stamina % 1 ? 1 : 0)}/${MAX_STAMINA}`;
  els.healthText.textContent = `${health.toFixed(health % 1 ? 1 : 0)}/${MAX_HEALTH}`;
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

function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function attemptAction(action) {
  const before = game.player;
  game.player = applyAction(game.player, action);
  return before !== game.player;
}

function updateGame(dt, now) {
  if (!game.playerBody || game.messageOpen) {
    return;
  }

  const character = getCharacter(game.selectedCharacterId);
  const body = game.playerBody;
  const costBeforeVitals = game.player.health;
  game.player = tickVitals(game.player, dt * 1000);
  if (game.player.health !== costBeforeVitals) {
    updateHud();
  }

  if (game.player.health <= 0) {
    respawnAtStart();
    return;
  }

  body.crouching = keys.has("ArrowDown");
  const baseSpeed = body.crouching ? 95 + (character.crouchSpeedBonus || 0) * 140 : 190;
  const sprinting = now < game.sprintUntil && game.player.stamina > 0;
  const speed = sprinting ? baseSpeed * 1.75 : baseSpeed;
  body.vx = 0;
  if (keys.has("ArrowLeft")) {
    body.vx -= speed;
    body.facing = -1;
  }
  if (keys.has("ArrowRight")) {
    body.vx += speed;
    body.facing = 1;
  }

  body.x += body.vx * dt;
  body.x = Math.max(110, Math.min(110 + game.level.columns * 70 - body.w, body.x));

  const previousY = body.y;
  body.vy += 1450 * dt;
  body.y += body.vy * dt;
  body.grounded = false;

  let playerRect = { x: body.x, y: body.y, w: body.w, h: body.crouching ? 34 : body.h };
  for (const platform of game.level.platforms) {
    if (!platformActive(platform, now)) {
      continue;
    }
    const rect = platformRect(platform);
    const previousBottom = previousY + body.h;
    const nextBottom = body.y + body.h;
    const horizontal = body.x + body.w > rect.x && body.x < rect.x + rect.w;
    if (body.vy >= 0 && horizontal && previousBottom <= rect.y + 8 && nextBottom >= rect.y) {
      body.y = rect.y - body.h;
      body.vy = 0;
      body.grounded = true;
    }
  }

  if (body.y > game.level.rows * 70 + 240) {
    game.player = damagePlayer(game.player, 4);
    spawnPlayerBody();
    updateHud();
    return;
  }

  playerRect = { x: body.x, y: body.y, w: body.w, h: body.crouching ? 34 : body.h };
  updateEnemies(dt, now, playerRect);
  updatePickups(playerRect);
  checkFlag(playerRect);
  updateHud();
}

function updateEnemies(dt, now, playerRect) {
  for (const enemy of game.enemies) {
    if (!enemy.alive) {
      continue;
    }
    enemy.x += enemy.dir * dt * (0.8 + game.levelNumber * 0.04);
    if (enemy.x < enemy.minX || enemy.x > enemy.maxX) {
      enemy.dir *= -1;
    }

    const rect = { x: gridX(enemy.x), y: rowTop(enemy.row) - 30, w: 34, h: 30 };
    if (rectsOverlap(playerRect, rect) && now > game.damageCooldownUntil) {
      game.player = damagePlayer(game.player, 1);
      game.damageCooldownUntil = now + 900;
    }
  }

  for (const obstacle of game.obstacles) {
    if (obstacle.broken) {
      continue;
    }
    const rect = { x: gridX(obstacle.x), y: rowTop(obstacle.row) - 34, w: 40, h: 40 };
    if (rectsOverlap(playerRect, rect) && now > game.damageCooldownUntil) {
      game.player = damagePlayer(game.player, 1.5);
      game.damageCooldownUntil = now + 900;
    }
  }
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
    }
  }
}

function checkFlag(playerRect) {
  const flagRect = {
    x: gridX(game.level.flag.x),
    y: rowTop(game.level.flag.row) - 80,
    w: 60,
    h: 90
  };
  if (!rectsOverlap(playerRect, flagRect)) {
    return;
  }

  game.progress = unlockAfterWin(game.levelNumber, game.progress);
  saveProgress();
  showMessage("拿到旗子", `第 ${game.levelNumber} 关通关。`, game.levelNumber < LEVEL_COUNT ? "下一关" : "回到关卡", () => {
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

function jump() {
  const now = performance.now();
  if (now - game.lastJumpAt < 170) {
    return;
  }
  if (!attemptAction(ACTIONS.jump)) {
    return;
  }
  game.playerBody.vy = -760;
  game.playerBody.grounded = false;
  game.lastJumpAt = now;
}

function backflip() {
  if (!attemptAction(ACTIONS.backflip)) {
    return;
  }
  const character = getCharacter(game.selectedCharacterId);
  const direction = -game.playerBody.facing || -1;
  game.playerBody.vx = direction * 420 * (1 + (character.backflipBonus || 0));
  game.playerBody.vy = -660;
  game.playerBody.grounded = false;
}

function attack() {
  const now = performance.now();
  const action = now - game.lastAttackAt < 430 ? ACTIONS.comboAttack : ACTIONS.attack;
  if (!attemptAction(action)) {
    return;
  }
  game.attackUntil = now + 180;
  game.lastAttackAt = now;
  const character = getCharacter(game.selectedCharacterId);
  const range = 72 + (character.attackBonus || 0) * 80;
  const attackRect = {
    x: game.playerBody.facing > 0 ? game.playerBody.x + game.playerBody.w : game.playerBody.x - range,
    y: game.playerBody.y + 8,
    w: range,
    h: 42
  };

  for (const enemy of game.enemies) {
    if (!enemy.alive) {
      continue;
    }
    const rect = { x: gridX(enemy.x), y: rowTop(enemy.row) - 30, w: 34, h: 30 };
    if (rectsOverlap(attackRect, rect)) {
      enemy.alive = false;
    }
  }
  for (const obstacle of game.obstacles) {
    if (obstacle.broken) {
      continue;
    }
    const rect = { x: gridX(obstacle.x), y: rowTop(obstacle.row) - 34, w: 40, h: 40 };
    if (rectsOverlap(attackRect, rect)) {
      obstacle.broken = true;
    }
  }
}

function draw(now) {
  if (!game.level || !game.playerBody) {
    return;
  }
  const body = game.playerBody;
  const cameraY = Math.max(0, Math.min(game.level.rows * 70 - canvas.height + 120, body.y - canvas.height * 0.56));

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawBackground(cameraY);

  ctx.save();
  ctx.translate(0, -cameraY);
  drawPlatforms(now);
  drawPickups(now);
  drawObstacles();
  drawEnemies(now);
  drawFlag(now);
  drawPlayer(now);
  ctx.restore();

  drawFooterHint();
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
    ctx.fillStyle = platform.type === "timed" ? "#ffd166" : "#51cf66";
    roundRect(rect.x, rect.y, rect.w, rect.h, 7);
    ctx.fill();
    ctx.strokeStyle = "#17212b";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

function drawPickups(now) {
  for (const pickup of game.pickups) {
    if (pickup.used) {
      continue;
    }
    const x = gridX(pickup.x) + 14;
    const y = rowTop(pickup.row) - 14 + Math.sin(now / 180) * 3;
    ctx.fillStyle = "#fff3bf";
    ctx.strokeStyle = "#17212b";
    ctx.lineWidth = 3;
    star(x, y, 15, 7, 5);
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
    ctx.fillStyle = "#b08968";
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
  }
}

function drawEnemies(now) {
  for (const enemy of game.enemies) {
    if (!enemy.alive) {
      continue;
    }
    const x = gridX(enemy.x);
    const y = rowTop(enemy.row) - 30 + Math.sin(now / 140) * 2;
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

function drawFlag(now) {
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

function drawPlayer(now) {
  const character = getCharacter(game.selectedCharacterId);
  const body = game.playerBody;
  const h = body.crouching ? 34 : body.h;
  const y = body.y + (body.crouching ? 14 : 0);

  ctx.save();
  ctx.translate(body.x + body.w / 2, y + h / 2);
  ctx.scale(body.facing, 1);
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
    ctx.ellipse(40, -2, 34, 18, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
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
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
    event.preventDefault();
  }
  if (event.key.toLowerCase() === "a") {
    openLevelDialog();
    return;
  }
  if (game.view !== "game" || game.messageOpen) {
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
  if (event.key.toLowerCase() === "z" && !event.repeat) {
    attack();
  }
  keys.add(event.key);
}

function handleKeyUp(event) {
  keys.delete(event.key);
}

els.startButton.addEventListener("click", () => setView("characters"));
els.levelButton.addEventListener("click", openLevelDialog);
els.backHomeButton.addEventListener("click", () => setView("home"));
els.openLevelsButton.addEventListener("click", openLevelDialog);
els.restartButton.addEventListener("click", () => startLevel(game.levelNumber));
els.closeLevelsButton.addEventListener("click", () => els.levelDialog.close());
els.closeArtButton.addEventListener("click", () => els.artDialog.close());

els.characterGrid.addEventListener("click", (event) => {
  const playId = event.target.dataset.play;
  const artId = event.target.dataset.art;
  if (playId) {
    game.selectedCharacterId = playId;
    startLevel(game.progress.highestUnlocked);
  }
  if (artId) {
    openArt(artId);
  }
});

window.addEventListener("keydown", handleKeyDown);
window.addEventListener("keyup", handleKeyUp);

renderCharacters();
renderLevels();
setView("home");
requestAnimationFrame(gameLoop);
