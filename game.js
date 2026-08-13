(() => {
  "use strict";

  const { Engine, World, Bodies, Body, Events, Composite } = Matter;

  // ===== 設定定数 =====
  const CANVAS_W = 640, CANVAS_H = 860;
  const WALL_THICK = 26;
  const CUP_TOP_Y = 130;
  const CUP_BOTTOM_Y = 830;
  const CUP_TOP_HALF_W = 260;
  const CUP_BOTTOM_HALF_W = 220;
  const CENTER_X = CANVAS_W / 2;

  const DANGER_LINE_Y = CUP_TOP_Y + 40;
  const OVER_LINE_LIMIT_MS = 2000;
  const DROP_COOLDOWN_MS = 1200;
  const SPAWN_Y = CUP_TOP_Y - 40;

  const DROPPABLE_TIER_MAX = 4;
  const PLAY_TIME_LIMIT_MS = 30 * 60 * 1000;
  const UNLOCK_HOLD_MS = 3000;

  // ===== フルーツ11段階テーブル =====
  const FRUITS = [
    { tier: 0, name: "さくらんぼ", radius: 16, color: "#ff6b81", score: 1 },
    { tier: 1, name: "いちご", radius: 22, color: "#ff4d6d", score: 3 },
    { tier: 2, name: "ぶどう", radius: 29, color: "#9d65d0", score: 6 },
    { tier: 3, name: "みかん", radius: 37, color: "#ffa62b", score: 10 },
    { tier: 4, name: "かき", radius: 46, color: "#fb8500", score: 15 },
    { tier: 5, name: "りんご", radius: 56, color: "#e63946", score: 21 },
    { tier: 6, name: "なし", radius: 67, color: "#cdd930", score: 28 },
    { tier: 7, name: "もも", radius: 79, color: "#ffb4c6", score: 36 },
    { tier: 8, name: "パイナップル", radius: 93, color: "#ffd60a", score: 45 },
    { tier: 9, name: "メロン", radius: 108, color: "#8ac926", score: 55 },
    { tier: 10, name: "すいか", radius: 125, color: "#1f9e4c", score: 66 },
  ];
  const WATERMELON_BONUS = 100;
  const CONFETTI_COLORS = ["#ff6b81", "#ffd60a", "#8ac926", "#1f9e4c", "#9d65d0", "#ffa62b"];

  // ===== Matter.js セットアップ =====
  const engine = Engine.create();
  engine.gravity.y = 1.1;
  const world = engine.world;

  function createWalls() {
    const wallHeight = CUP_BOTTOM_Y - CUP_TOP_Y;
    const dx = CUP_TOP_HALF_W - CUP_BOTTOM_HALF_W;
    const angle = Math.atan2(dx, wallHeight);

    const floor = Bodies.rectangle(
      CENTER_X, CUP_BOTTOM_Y + WALL_THICK / 2,
      CUP_BOTTOM_HALF_W * 2 + WALL_THICK * 2, WALL_THICK,
      { isStatic: true, label: "wall", friction: 0.5 }
    );

    const wallLen = wallHeight / Math.cos(angle) + WALL_THICK;
    const leftWall = Bodies.rectangle(
      CENTER_X - (CUP_TOP_HALF_W + CUP_BOTTOM_HALF_W) / 2,
      (CUP_TOP_Y + CUP_BOTTOM_Y) / 2,
      WALL_THICK, wallLen,
      { isStatic: true, angle: -angle, label: "wall", friction: 0.4 }
    );
    const rightWall = Bodies.rectangle(
      CENTER_X + (CUP_TOP_HALF_W + CUP_BOTTOM_HALF_W) / 2,
      (CUP_TOP_Y + CUP_BOTTOM_Y) / 2,
      WALL_THICK, wallLen,
      { isStatic: true, angle: angle, label: "wall", friction: 0.4 }
    );
    World.add(world, [floor, leftWall, rightWall]);
  }

  function createFruitBody(tier, x, y, opts = {}) {
    const def = FRUITS[tier];
    const body = Bodies.circle(x, y, def.radius, {
      restitution: 0.15,
      friction: 0.3,
      frictionAir: 0.001,
      label: "fruit",
      ...opts,
    });
    body.isFruit = true;
    body.tier = tier;
    body.hasLanded = false;
    body.mergeLock = false;
    body.spawnAnim = { start: performance.now() };
    return body;
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  // ===== ゲーム状態 =====
  let gameState = "ready"; // "ready" | "cooldown" | "over"
  let currentFruit = null;
  let nextTier = randomDropTier();
  let score = 0;
  let overLineStart = null;
  let confetti = [];
  let isOnBreak = false;
  let playStartTime = performance.now();

  function randomDropTier() {
    return Math.floor(Math.random() * (DROPPABLE_TIER_MAX + 1));
  }

  function spawnCurrentFruit(tier) {
    currentFruit = createFruitBody(tier, CENTER_X, SPAWN_Y, { isStatic: true });
    Composite.add(world, currentFruit);
    updateNextPreview();
  }

  function movePointer(x) {
    if (gameState !== "ready" || !currentFruit) return;
    const r = FRUITS[currentFruit.tier].radius;
    const clampedX = clamp(x, CENTER_X - CUP_TOP_HALF_W + r, CENTER_X + CUP_TOP_HALF_W - r);
    Body.setPosition(currentFruit, { x: clampedX, y: SPAWN_Y });
  }

  function dropCurrentFruit() {
    if (gameState !== "ready" || !currentFruit) return;
    Body.setStatic(currentFruit, false);
    playDropSound();
    currentFruit = null;
    gameState = "cooldown";
    setTimeout(() => {
      if (gameState === "over") return;
      gameState = "ready";
      const tier = nextTier;
      nextTier = randomDropTier();
      spawnCurrentFruit(tier);
    }, DROP_COOLDOWN_MS);
  }

  // ===== 入力 =====
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  function getCanvasX(clientX) {
    const rect = canvas.getBoundingClientRect();
    return (clientX - rect.left) * (canvas.width / rect.width);
  }

  let isPressing = false;

  canvas.addEventListener("pointerdown", (e) => {
    unlockAudioOnce();
    if (gameState !== "ready" || !currentFruit) return;
    isPressing = true;
    canvas.setPointerCapture(e.pointerId);
    movePointer(getCanvasX(e.clientX));
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!isPressing) return;
    movePointer(getCanvasX(e.clientX));
  });
  canvas.addEventListener("pointerup", (e) => {
    if (!isPressing) return;
    isPressing = false;
    dropCurrentFruit();
  });
  canvas.addEventListener("pointercancel", () => {
    isPressing = false;
  });

  // ===== マージ検出 =====
  const mergeQueue = [];

  Events.on(engine, "collisionStart", (event) => {
    for (const pair of event.pairs) {
      const { bodyA, bodyB } = pair;

      if (bodyA.isFruit) bodyA.hasLanded = true;
      if (bodyB.isFruit) bodyB.hasLanded = true;

      if (!bodyA.isFruit || !bodyB.isFruit) continue;
      if (bodyA === currentFruit || bodyB === currentFruit) continue; // 操作中(未落下)のフルーツはマージ対象外
      if (bodyA.tier !== bodyB.tier) continue;
      if (bodyA.mergeLock || bodyB.mergeLock) continue;

      bodyA.mergeLock = true;
      bodyB.mergeLock = true;
      mergeQueue.push({ a: bodyA, b: bodyB });
    }
  });

  Events.on(engine, "afterUpdate", () => {
    while (mergeQueue.length) {
      const { a, b } = mergeQueue.shift();
      if (!Composite.get(world, a.id, "body") || !Composite.get(world, b.id, "body")) continue;
      processMerge(a, b);
    }
  });

  function processMerge(a, b) {
    const midX = (a.position.x + b.position.x) / 2;
    const midY = (a.position.y + b.position.y) / 2;
    const tier = a.tier;

    World.remove(world, [a, b]);

    if (tier === FRUITS.length - 1) {
      addScore(FRUITS[tier].score + WATERMELON_BONUS);
      triggerWatermelonCelebration();
      return;
    }

    const newTier = tier + 1;
    const newBody = createFruitBody(newTier, midX, midY - 4);
    World.add(world, newBody);
    addScore(FRUITS[newTier].score);
    playMergeSound(newTier);
  }

  function addScore(v) {
    score += v;
    updateScoreUI();
  }

  function updateScoreUI() {
    document.getElementById("score-value").textContent = score;
  }

  // ===== 休憩(プレイ時間制限) =====
  function checkPlayTimeLimit(now) {
    if (isOnBreak) return;
    if (now - playStartTime >= PLAY_TIME_LIMIT_MS) triggerBreak();
  }

  function triggerBreak() {
    isOnBreak = true;
    document.getElementById("break-overlay").classList.add("show");
  }

  function dismissBreak() {
    isOnBreak = false;
    playStartTime = performance.now();
    document.getElementById("break-overlay").classList.remove("show");
  }

  (() => {
    const btn = document.getElementById("break-unlock-btn");
    let holdTimer = null;
    const startHold = () => {
      btn.classList.add("holding");
      holdTimer = setTimeout(() => {
        btn.classList.remove("holding");
        dismissBreak();
      }, UNLOCK_HOLD_MS);
    };
    const cancelHold = () => {
      clearTimeout(holdTimer);
      btn.classList.remove("holding");
    };
    btn.addEventListener("pointerdown", startHold);
    btn.addEventListener("pointerup", cancelHold);
    btn.addEventListener("pointercancel", cancelHold);
    btn.addEventListener("pointerleave", cancelHold);
  })();

  // ===== ゲームオーバー判定 =====
  function checkGameOverCondition(now) {
    if (gameState === "over" || isOnBreak) return;

    let anyOver = false;
    for (const body of Composite.allBodies(world)) {
      if (!body.isFruit || body === currentFruit || !body.hasLanded) continue;
      const topY = body.position.y - FRUITS[body.tier].radius;
      if (topY < DANGER_LINE_Y) { anyOver = true; break; }
    }

    if (anyOver) {
      if (overLineStart === null) overLineStart = now;
      if (now - overLineStart >= OVER_LINE_LIMIT_MS) endGame();
    } else {
      overLineStart = null;
    }
  }

  // ===== 描画 =====
  function drawContainer() {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(CENTER_X - CUP_TOP_HALF_W, CUP_TOP_Y);
    ctx.lineTo(CENTER_X - CUP_BOTTOM_HALF_W, CUP_BOTTOM_Y);
    ctx.lineTo(CENTER_X + CUP_BOTTOM_HALF_W, CUP_BOTTOM_Y);
    ctx.lineTo(CENTER_X + CUP_TOP_HALF_W, CUP_TOP_Y);
    ctx.strokeStyle = "#d8c9a3";
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = "rgba(255,120,140,0.5)";
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(CENTER_X - CUP_TOP_HALF_W, DANGER_LINE_Y);
    ctx.lineTo(CENTER_X + CUP_TOP_HALF_W, DANGER_LINE_Y);
    ctx.stroke();
    ctx.restore();
  }

  function shade(hex, percent) {
    const num = parseInt(hex.slice(1), 16);
    let r = (num >> 16) + Math.round(255 * percent / 100);
    let g = ((num >> 8) & 0xff) + Math.round(255 * percent / 100);
    let b = (num & 0xff) + Math.round(255 * percent / 100);
    r = clamp(r, 0, 255); g = clamp(g, 0, 255); b = clamp(b, 0, 255);
    return `rgb(${r},${g},${b})`;
  }

  function drawFace(c, r) {
    const eyeR = Math.max(1.5, r * 0.09);
    const eyeOffX = r * 0.32, eyeOffY = -r * 0.08;
    c.fillStyle = "#3a3a3a";
    c.beginPath(); c.arc(-eyeOffX, eyeOffY, eyeR, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(eyeOffX, eyeOffY, eyeR, 0, Math.PI * 2); c.fill();
    c.beginPath();
    c.lineWidth = Math.max(1.5, r * 0.07);
    c.strokeStyle = "#3a3a3a";
    c.arc(0, r * 0.12, r * 0.35, 0.15 * Math.PI, 0.85 * Math.PI);
    c.stroke();
  }

  // フルーツ種類ごとの模様(色が近くても形ですぐ見分けられるように)
  function drawFruitTexture(c, tier, r) {
    c.save();
    c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.clip();
    switch (tier) {
      case 1: // いちご - つぶつぶの種
        c.fillStyle = "#ffe66d";
        for (let i = 0; i < 7; i++) {
          const ang = (i / 7) * Math.PI * 2 + 0.3;
          const rad = r * 0.55;
          c.save(); c.rotate(ang);
          c.beginPath(); c.ellipse(rad, 0, r * 0.09, r * 0.14, 0, 0, Math.PI * 2); c.fill();
          c.restore();
        }
        break;
      case 2: // ぶどう - つやの粒
        c.fillStyle = "rgba(255,255,255,0.4)";
        for (let i = 0; i < 5; i++) {
          const ang = (i / 5) * Math.PI * 2;
          const rad = r * 0.5;
          c.beginPath(); c.arc(Math.cos(ang) * rad, Math.sin(ang) * rad, r * 0.16, 0, Math.PI * 2); c.fill();
        }
        break;
      case 3: // みかん - 放射状の線
        c.strokeStyle = "rgba(255,255,255,0.55)"; c.lineWidth = Math.max(1, r * 0.04);
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2;
          c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(ang) * r, Math.sin(ang) * r); c.stroke();
        }
        break;
      case 4: // かき - 十字の筋
        c.strokeStyle = "rgba(0,0,0,0.18)"; c.lineWidth = Math.max(1.5, r * 0.05);
        c.beginPath(); c.moveTo(-r * 0.7, 0); c.lineTo(r * 0.7, 0); c.stroke();
        c.beginPath(); c.moveTo(0, -r * 0.7); c.lineTo(0, r * 0.7); c.stroke();
        break;
      case 5: // りんご - 縦の窪みライン
        c.strokeStyle = "rgba(0,0,0,0.2)"; c.lineWidth = Math.max(1.5, r * 0.05);
        c.beginPath(); c.moveTo(0, -r); c.quadraticCurveTo(r * 0.2, 0, 0, r); c.stroke();
        c.beginPath(); c.moveTo(0, -r); c.quadraticCurveTo(-r * 0.2, 0, 0, r); c.stroke();
        break;
      case 6: // なし - スペックル
        c.fillStyle = "rgba(150,110,40,0.4)";
        for (let i = 0; i < 10; i++) {
          const ang = (i / 10) * Math.PI * 2 + 0.4;
          const rad = r * (0.35 + (i % 3) * 0.15);
          c.beginPath(); c.arc(Math.cos(ang) * rad, Math.sin(ang) * rad, r * 0.045, 0, Math.PI * 2); c.fill();
        }
        break;
      case 7: // もも - 中央の割れ目
        c.strokeStyle = "rgba(200,60,90,0.45)"; c.lineWidth = Math.max(1.5, r * 0.05);
        c.beginPath(); c.moveTo(0, -r * 0.9); c.quadraticCurveTo(r * 0.22, 0, 0, r * 0.9); c.stroke();
        break;
      case 8: { // パイナップル - ダイヤ格子
        c.strokeStyle = "rgba(150,100,0,0.45)"; c.lineWidth = Math.max(1.5, r * 0.05);
        const step = r * 0.5;
        for (let d = -2; d <= 2; d++) {
          c.beginPath(); c.moveTo(d * step - r, -r); c.lineTo(d * step + r, r); c.stroke();
          c.beginPath(); c.moveTo(d * step + r, -r); c.lineTo(d * step - r, r); c.stroke();
        }
        break;
      }
      case 9: // メロン - 網目模様
        c.strokeStyle = "rgba(255,255,255,0.55)"; c.lineWidth = Math.max(1.5, r * 0.045);
        for (let i = -2; i <= 2; i++) {
          c.beginPath(); c.moveTo(-r, i * r * 0.35); c.quadraticCurveTo(0, i * r * 0.35 + r * 0.18, r, i * r * 0.35); c.stroke();
          c.beginPath(); c.moveTo(i * r * 0.35, -r); c.quadraticCurveTo(i * r * 0.35 + r * 0.18, 0, i * r * 0.35, r); c.stroke();
        }
        break;
      case 10: // すいか - しま模様
        c.strokeStyle = "rgba(10,70,30,0.6)"; c.lineWidth = Math.max(3, r * 0.09);
        for (let i = -3; i <= 3; i++) {
          const x0 = i * r * 0.28;
          const bulge = (i % 2 === 0 ? 1 : -1) * r * 0.12;
          c.beginPath(); c.moveTo(x0, -r); c.quadraticCurveTo(x0 + bulge, 0, x0, r); c.stroke();
        }
        break;
      default: // さくらんぼ(0) はシンプルなツヤのみ
        break;
    }
    c.restore();
  }

  function drawSimpleLeaf(c, r, color, yOffset) {
    const y = yOffset !== undefined ? yOffset : -r * 0.9;
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(r * 0.2, y - r * 0.1, r * 0.24, r * 0.13, -0.5, 0, Math.PI * 2);
    c.fill();
  }

  function drawLeafCalyx(c, r, color) {
    c.fillStyle = color;
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2 - Math.PI / 2;
      c.save(); c.rotate(ang);
      c.beginPath();
      c.moveTo(-r * 0.12, -r * 0.85);
      c.lineTo(r * 0.12, -r * 0.85);
      c.lineTo(0, -r * 1.2);
      c.closePath(); c.fill();
      c.restore();
    }
  }

  // 果実の種類ごとのヘタ・葉(輪郭の外に飛び出す部分。シルエットでも見分けやすくする)
  function drawFruitAccessory(c, tier, r) {
    switch (tier) {
      case 0: // さくらんぼ - 2本の茎
        c.strokeStyle = "#5b8c3a"; c.lineWidth = Math.max(1.5, r * 0.14); c.lineCap = "round";
        c.beginPath(); c.moveTo(-r * 0.25, -r * 0.85); c.quadraticCurveTo(-r * 0.1, -r * 1.6, r * 0.35, -r * 1.9); c.stroke();
        c.beginPath(); c.moveTo(r * 0.25, -r * 0.85); c.quadraticCurveTo(r * 0.15, -r * 1.4, r * 0.35, -r * 1.9); c.stroke();
        break;
      case 1: // いちご - ヘタ
        drawLeafCalyx(c, r, "#4a9c3f");
        break;
      case 2: // ぶどう - 巻きひげ
        c.strokeStyle = "#5b8c3a"; c.lineWidth = Math.max(1.5, r * 0.07); c.lineCap = "round";
        c.beginPath(); c.moveTo(0, -r * 0.9); c.quadraticCurveTo(r * 0.3, -r * 1.3, 0, -r * 1.5); c.stroke();
        break;
      case 3: // みかん - 小さい葉
        drawSimpleLeaf(c, r, "#4a9c3f");
        break;
      case 4: // かき - 大きめのヘタ
        drawLeafCalyx(c, r * 1.15, "#7a9c4a");
        break;
      case 5: // りんご - 茎+葉
        c.strokeStyle = "#7a5230"; c.lineWidth = Math.max(2, r * 0.07); c.lineCap = "round";
        c.beginPath(); c.moveTo(0, -r * 0.9); c.lineTo(0, -r * 1.3); c.stroke();
        drawSimpleLeaf(c, r, "#4a9c3f", -r * 1.15);
        break;
      case 6: // なし - 茎
        c.strokeStyle = "#7a5230"; c.lineWidth = Math.max(2, r * 0.06); c.lineCap = "round";
        c.beginPath(); c.moveTo(0, -r * 0.9); c.lineTo(r * 0.12, -r * 1.3); c.stroke();
        break;
      case 7: // もも - 小さい葉
        drawSimpleLeaf(c, r, "#6fae5a");
        break;
      case 8: // パイナップル - 葉の束
        c.fillStyle = "#3f9e44";
        for (let i = -2; i <= 2; i++) {
          const ang = i * 0.32;
          c.save(); c.rotate(ang);
          c.beginPath();
          c.moveTo(-r * 0.12, -r * 0.85);
          c.lineTo(r * 0.12, -r * 0.85);
          c.lineTo(0, -r * 1.7);
          c.closePath(); c.fill();
          c.restore();
        }
        break;
      case 9: // メロン - 茎
        c.strokeStyle = "#6b7d2a"; c.lineWidth = Math.max(2, r * 0.05); c.lineCap = "round";
        c.beginPath(); c.moveTo(0, -r * 0.95); c.lineTo(0, -r * 1.25); c.stroke();
        break;
      default: // すいか(10) はしま模様だけで十分見分けられる
        break;
    }
  }

  function drawFruit(c, x, y, r, tier) {
    if (r <= 0) return;
    const def = FRUITS[tier];
    c.save();
    c.translate(x, y);
    const grad = c.createRadialGradient(-r * 0.3, -r * 0.3, Math.max(0, r * 0.1), 0, 0, r);
    grad.addColorStop(0, shade(def.color, 25));
    grad.addColorStop(1, def.color);
    c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2);
    c.fillStyle = grad; c.fill();
    c.lineWidth = Math.max(2, r * 0.05); c.strokeStyle = "rgba(0,0,0,0.15)"; c.stroke();

    drawFruitTexture(c, tier, r);
    drawFace(c, r);
    drawFruitAccessory(c, tier, r);
    c.restore();
  }

  function easeOutBack(t) {
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

  function render(now) {
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    drawContainer();

    for (const body of Composite.allBodies(world)) {
      if (!body.isFruit) continue;
      const def = FRUITS[body.tier];
      let scale = 1;
      if (body.spawnAnim) {
        const t = Math.min(1, Math.max(0, (now - body.spawnAnim.start) / 260));
        scale = Math.max(0, easeOutBack(t));
        if (t >= 1) body.spawnAnim = null;
      }
      drawFruit(ctx, body.position.x, body.position.y, def.radius * scale, body.tier);
    }

    updateAndDrawConfetti();
  }

  function updateNextPreview() {
    const nc = document.getElementById("next-canvas");
    const nctx = nc.getContext("2d");
    nctx.clearRect(0, 0, nc.width, nc.height);
    const def = FRUITS[nextTier];
    const r = Math.min(24, def.radius);
    drawFruit(nctx, nc.width / 2, nc.height * 0.62, r, nextTier);
  }

  // ===== すいか完成演出 =====
  function triggerWatermelonCelebration() {
    const flash = document.getElementById("flash");
    flash.classList.remove("active");
    void flash.offsetWidth;
    flash.classList.add("active");

    for (let i = 0; i < 90; i++) {
      confetti.push({
        x: CANVAS_W / 2, y: CANVAS_H * 0.25,
        vx: (Math.random() - 0.5) * 8, vy: -Math.random() * 6 - 2,
        size: 4 + Math.random() * 6,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        rot: Math.random() * 360, vr: (Math.random() - 0.5) * 16,
        life: 0, maxLife: 90 + Math.random() * 60,
      });
    }
    playWatermelonFanfare();
  }

  function updateAndDrawConfetti() {
    for (let i = confetti.length - 1; i >= 0; i--) {
      const p = confetti[i];
      p.vy += 0.15; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life++;
      if (p.life > p.maxLife || p.y > CANVAS_H + 20) { confetti.splice(i, 1); continue; }
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot * Math.PI / 180);
      ctx.fillStyle = p.color; ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      ctx.restore();
    }
  }

  // ===== 音声(Web Audio API) =====
  let audioCtx = null;
  let muted = false;
  let bgmTimerId = null;
  let nextNoteTime = 0, noteIndex = 0;
  const BGM_NOTES = [261.63, 293.66, 329.63, 392.00, 440.00];

  function unlockAudioOnce() {
    if (audioCtx) {
      if (audioCtx.state === "suspended") audioCtx.resume();
      return;
    }
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    startBGM();
  }

  function scheduleTone(freq, startTime, duration, type, gain) {
    if (muted || isOnBreak || !audioCtx) return;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type; osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.exponentialRampToValueAtTime(gain, startTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.connect(g).connect(audioCtx.destination);
    osc.start(startTime); osc.stop(startTime + duration + 0.02);
  }

  function playTone(freq, duration = 0.15, type = "sine", gain = 0.2, delay = 0) {
    if (!audioCtx) return;
    scheduleTone(freq, audioCtx.currentTime + delay, duration, type, gain);
  }

  function playDropSound() { playTone(220, 0.08, "sine", 0.15); }
  function playMergeSound(tier) {
    const base = 300 + tier * 35;
    playTone(base, 0.12, "triangle", 0.25);
    playTone(base * 1.5, 0.15, "sine", 0.15, 0.05);
  }
  function playWatermelonFanfare() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => playTone(f, 0.28, "square", 0.22, i * 0.15));
  }
  function playGameOverSound() {
    playTone(300, 0.35, "sine", 0.2);
    playTone(180, 0.35, "sine", 0.15, 0.1);
  }

  function startBGM() {
    if (bgmTimerId) return;
    nextNoteTime = audioCtx.currentTime + 0.1;
    bgmTimerId = setInterval(() => {
      while (nextNoteTime < audioCtx.currentTime + 0.2) {
        const freq = BGM_NOTES[noteIndex % BGM_NOTES.length];
        scheduleTone(freq, nextNoteTime, 0.4, "sine", 0.05);
        noteIndex++; nextNoteTime += 0.55;
      }
    }, 100);
  }

  function toggleMute() {
    muted = !muted;
    document.getElementById("mute-btn").textContent = muted ? "🔇" : "🔊";
  }

  // ===== localStorage ハイスコア =====
  const HS_KEY = "suika_kids_highscore";
  function loadHighScore() { return Number(localStorage.getItem(HS_KEY)) || 0; }
  function saveHighScoreIfBeaten(s) {
    const hs = loadHighScore();
    if (s > hs) { localStorage.setItem(HS_KEY, String(s)); return true; }
    return false;
  }

  // ===== ゲームオーバー / リスタート =====
  function endGame() {
    gameState = "over";
    const isNewRecord = saveHighScoreIfBeaten(score);
    playGameOverSound();
    document.getElementById("final-score").textContent = score;
    document.getElementById("highscore-value").textContent = loadHighScore();
    document.getElementById("gameover-newrecord").hidden = !isNewRecord;
    document.getElementById("gameover-overlay").classList.add("show");
  }

  function restartGame() {
    for (const body of Composite.allBodies(world)) {
      if (body.isFruit) World.remove(world, body);
    }
    score = 0; updateScoreUI();
    overLineStart = null;
    confetti = [];
    document.getElementById("gameover-overlay").classList.remove("show");
    gameState = "ready";
    nextTier = randomDropTier();
    spawnCurrentFruit(randomDropTier());
  }
  document.getElementById("restart-btn").addEventListener("click", restartGame);
  document.getElementById("mute-btn").addEventListener("click", toggleMute);

  // ===== メインループ =====
  let lastTime = performance.now();
  function loop(now) {
    const delta = Math.min(now - lastTime, 33);
    lastTime = now;
    if (gameState !== "over" && !isOnBreak) Engine.update(engine, delta);
    checkGameOverCondition(now);
    checkPlayTimeLimit(now);
    render(now);
    if (currentFruit) drawFruit(ctx, currentFruit.position.x, currentFruit.position.y, FRUITS[currentFruit.tier].radius, currentFruit.tier);
    requestAnimationFrame(loop);
  }

  // ===== 画面サイズに合わせて縮小表示(スマホ対応) =====
  function fitToScreen() {
    const wrap = document.getElementById("game-wrap");
    const margin = 12;
    const availW = window.innerWidth - margin * 2;
    const availH = window.innerHeight - margin * 2;
    const scale = Math.min(1, availW / CANVAS_W, availH / CANVAS_H);
    wrap.style.transform = `translate(-50%, -50%) scale(${scale})`;
  }
  window.addEventListener("resize", fitToScreen);
  window.addEventListener("orientationchange", () => setTimeout(fitToScreen, 200));

  window.addEventListener("DOMContentLoaded", () => {
    createWalls();
    document.getElementById("highscore-value").textContent = loadHighScore();
    const startTier = randomDropTier();
    nextTier = randomDropTier();
    spawnCurrentFruit(startTier);
    fitToScreen();
    requestAnimationFrame(loop);
  });
})();
