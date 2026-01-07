window.onload = () => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  let DPR = Math.max(1, window.devicePixelRatio || 1);
  const BASE_WIDTH = 1440; // reference to scale sizes

  let W = window.innerWidth;
  let H = window.innerHeight;
  let scale = W / BASE_WIDTH;
  let speedScale = 1; // will increase over time

  const config = {
    playerBaseDia: 15, // was 45 -> reduced to one-third
    powerupBaseDia: 30, // was 60 -> reduced to one-third
    asteroidBaseMin: 12, // a little smaller than playerBaseDia (playerBaseDia is 15)
    asteroidBaseMax: 20, // doubled from previous (was 33.3333)
    starCount: 120,
    spawnInterval: 0.1 * speedScale, // seconds between asteroid spawns (initial)
    powerupIntervalRange: [6, 16], // seconds between powerup spawns
    powerupDuration: 10,
    trailLife: 1.0, // seconds
    explosionParticleMin: 300,
    explosionParticleMax: 400,
  };

  // a tiny time unit (a "jiffy") useful for short delays: 1/60th of a second
  const JIFFY = 1 / 60;

  // state
  let player = { x: W / 2, y: H / 2, dia: config.playerBaseDia * scale };
  let pointer = { x: player.x, y: player.y };
  let stars = [];
  let asteroids = [];
  let powerups = [];
  let explosions = [];
  let trails = [];
  let lastTime = 0;
  let spawnTimer = 0;
  let powerupTimer = 15;
  let gameSpeed = 250 * scale;
  let running = true;
  let playerAlive = true;
  let score = 0;
  let hasPower = false;
  let powerExpiresAt = 0;
  let lastPlayerPos = { x: W / 2, y: H / 2 };
  let lastTrailPos = { x: W / 2, y: H / 2 };
  let lastTrailTime = performance.now() / 1000;

  // helpers
  function resize() {
    DPR = Math.max(1, window.devicePixelRatio || 1);
    W = window.innerWidth;
    H = window.innerHeight;
    scale = W / BASE_WIDTH;
    canvas.style.width = W + "px";
    canvas.style.height = H + "px";
    canvas.width = Math.floor(W * DPR);
    canvas.height = Math.floor(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

    player.dia = config.playerBaseDia * scale;
    // adjust other sizes if needed
  }

  function rand(min, max) {
    return Math.random() * (max - min) + min;
  }
  function randInt(min, max) {
    return Math.floor(rand(min, max + 1));
  }
  function dist(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  // stars that drift from top-right to bottom-left
  function initStars() {
    stars = [];
    for (let i = 0; i < config.starCount; i++) {
      const s = {
        x: rand(0, W),
        y: rand(0, H),
        r: rand(0.3, 1.6) * Math.max(0.6, scale),
        speed: rand(20, 120) * (scale * 0.6 + 0.4),
      };
      stars.push(s);
    }
  }

  function spawnAsteroid() {
    // spawn at top-right region with some offset
    const size = rand(
      config.asteroidBaseMin * scale,
      config.asteroidBaseMax * scale
    );
    const x = rand(W + 20, W + 200);
    const y = rand(-100, H / 2);
    // velocity pointing roughly to bottom-left
    const base = gameSpeed * speedScale;
    const vx = -rand(base * 0.6, base * 1.4);
    const vy = rand(base * 0.08, base * 0.6);
    asteroids.push({ x, y, vx, vy, r: size / 2, size, hit: false });
  }

  function spawnPowerup() {
    const dia = config.powerupBaseDia * scale;
    // spawn from top-right and fly toward bottom-left like asteroids
    const x = rand(W + 20, W + 200);
    const y = rand(-100, H / 2);
    const base = gameSpeed * speedScale;
    const vx = -rand(base * 0.4, base * 1.0);
    const vy = rand(base * 0.04, base * 0.4);
    powerups.push({
      x,
      y,
      vx,
      vy,
      r: dia / 2,
      picked: false,
      createdAt: performance.now() / 1000,
    });
    // schedule next with at least an 8s cooldown
    const next = rand(
      config.powerupIntervalRange[0],
      config.powerupIntervalRange[1]
    );
    powerupTimer = Math.max(8, next);
  }

  function explode(x, y, color) {
    const count = randInt(
      config.explosionParticleMin,
      config.explosionParticleMax
    );
    const parts = [];
    for (let i = 0; i < count; i++) {
      const ang = rand(0, Math.PI * 2);
      const spd = rand(40, 320) * (scale * 0.6 + 0.4);
      parts.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: rand(0.6, 1.2),
        age: 0,
        color,
        r: (rand(1, 4) * Math.max(0.6, scale)) / 3,
      });
    }
    explosions.push({ parts });
  }

  function update(dt) {
    // always update animations; use playerAlive to control scoring and death behavior

    // gradual speed increase
    speedScale += dt * 0.01; // slow ramp

    // update stars
    for (let s of stars) {
      s.x -= s.speed * (0.6 + speedScale * 0.05) * dt;
      s.y += s.speed * 0.02 * dt;
      if (s.x < -50 || s.y > H + 50) {
        s.x = rand(W, W + 200);
        s.y = rand(-80, H * 0.4);
      }
    }

    // spawn asteroids to keep things numerous
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnAsteroid();
      spawnTimer = config.spawnInterval * Math.max(0.45, 1 - speedScale * 0.03); // more spawn as speed increases
    }

    // powerup timer
    powerupTimer -= dt;
    if (powerupTimer <= 0) spawnPowerup();

    // update asteroids
    for (let i = asteroids.length - 1; i >= 0; i--) {
      const a = asteroids[i];
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      // off screen removal
      if (a.x < -300 || a.y > H + 300) {
        asteroids.splice(i, 1);
      }
    }

    // update powerups (simple float motion)
    for (let i = powerups.length - 1; i >= 0; i--) {
      const p = powerups[i];
      // move like an asteroid
      p.x += (p.vx || 0) * dt;
      p.y += (p.vy || 0) * dt;
      // collect (only if player is alive)
      if (playerAlive && !p.picked && dist(p, player) < p.r + player.dia / 2) {
        p.picked = true;
        hasPower = true;
        powerExpiresAt = performance.now() / 1000 + config.powerupDuration;
        // award tiny immediate score
        if (playerAlive) score += Math.floor(50 * scale);
      }
      // remove off-screen or after 12s or if picked
      if (
        p.x < -300 ||
        p.y > H + 300 ||
        performance.now() / 1000 - p.createdAt > 12 ||
        p.picked
      )
        powerups.splice(i, 1);
    }

    // powerup expiration
    if (hasPower && performance.now() / 1000 > powerExpiresAt) {
      hasPower = false;
    }

    // asteroid collisions with player (only while player is alive)
    if (playerAlive) {
      for (let i = asteroids.length - 1; i >= 0; i--) {
        const a = asteroids[i];
        if (dist(a, player) < a.r + player.dia / 2) {
          if (hasPower) {
            // destroy asteroid, award points relative to size and speed
            const speedFactor =
              Math.hypot(a.vx, a.vy) / (gameSpeed * Math.max(0.6, scale));
            const pts = Math.max(
              5,
              Math.round(
                (a.size / (config.asteroidBaseMax * scale)) * 200 * speedFactor
              )
            );
            score += pts;
            explode(a.x, a.y, "#ff8b66");
            asteroids.splice(i, 1);
          } else {
            // player 'dies' but animation continues; stop scoring and further deaths
            // explode the player only (not the asteroid)
            explode(player.x, player.y, "#fff17a");
            playerAlive = false;
            // (don't remove the asteroid; leave it visible)
          }
        }
      }
    }

    // update explosions
    for (let i = explosions.length - 1; i >= 0; i--) {
      const ex = explosions[i];
      let alive = false;
      for (let p of ex.parts) {
        p.age += dt;
        if (p.age < p.life) {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          alive = true;
        }
      }
      if (!alive) explosions.splice(i, 1);
    }

    // trails
    // award score for movement: the more the player moves, the more points
    if (playerAlive) {
      const moved = dist(player, lastPlayerPos);
      const movementScoreFactor = 0.06 * Math.max(0.6, scale); // tweakable
      score += moved * movementScoreFactor;
      lastPlayerPos.x = player.x;
      lastPlayerPos.y = player.y;

      // Add trail points based on both time and movement distance
      const now = performance.now() / 1000;
      const distSinceLastTrail = dist(player, lastTrailPos);
      const movementThreshold = Math.max(4 * scale, player.dia * 0.15); // require some movement to add point
      const timeThreshold = Math.max(JIFFY * 2, 0.03); // minimal interval
      if (
        distSinceLastTrail >= movementThreshold ||
        now - lastTrailTime >= timeThreshold
      ) {
        trails.push({ x: player.x, y: player.y, t: now });
        lastTrailPos.x = player.x;
        lastTrailPos.y = player.y;
        lastTrailTime = now;
      }
    }

    // small score over time related to speed
    if (playerAlive) score += Math.floor(0.5 * dt * (1 + speedScale * 0.2));
  }

  function draw() {
    // black background
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);

    // stars
    for (let s of stars) {
      ctx.beginPath();
      const alpha = Math.min(1, s.r / 1.6);
      ctx.fillStyle = `rgba(255,255,255,${alpha})`;
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // asteroids
    for (let a of asteroids) {
      ctx.beginPath();
      ctx.fillStyle = "#ff0000"; // bright red
      ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
      ctx.fill();
      // simple darker rim
      ctx.strokeStyle = "rgba(0,0,0,0.3)";
      ctx.lineWidth = Math.max(1, Math.min(4, a.r * 0.06));
      ctx.stroke();
    }

    // powerups
    for (let p of powerups) {
      ctx.beginPath();
      ctx.fillStyle = "rgba(102, 255, 230, 0.95)";
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.15)";
      ctx.lineWidth = 2;
      ctx.stroke();
      // small glow
      ctx.beginPath();
      ctx.fillStyle = "rgba(102,255,230,0.08)";
      ctx.arc(p.x, p.y, p.r * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // only draw trail and player while player is alive
    if (playerAlive) {
      if (trails.length > 1) {
        ctx.lineWidth = 0.9; // slightly under 1px but visible
        ctx.lineJoin = ctx.lineCap = "round";
        for (let i = 0; i < trails.length - 1; i++) {
          const a = trails[i];
          const b = trails[i + 1];
          const life = (performance.now() / 1000 - a.t) / config.trailLife;
          const alpha = Math.max(0, 1 - life);
          // bright yellow trail matching player
          ctx.strokeStyle = `rgba(255,215,0,${alpha * 0.95})`;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }

      // player
      ctx.beginPath();
      ctx.fillStyle = "#ffd700"; // changed to yellow
      ctx.arc(player.x, player.y, player.dia / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "rgba(0,0,0,0.25)";
      ctx.stroke();
    }

    // power indicator when powered up: white circle same size as powerup
    if (hasPower) {
      ctx.beginPath();
      // shield is about one-third of previous size, translucent inside, solid white border
      const shieldRadius = (config.powerupBaseDia * scale) / 2;
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.arc(player.x, player.y, shieldRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.95)";
      ctx.lineWidth = Math.max(1, 1.6 * Math.max(0.6, scale));
      ctx.beginPath();
      ctx.arc(player.x, player.y, shieldRadius, 0, Math.PI * 2);
      ctx.stroke();
    }

    // explosions
    for (let ex of explosions) {
      for (let p of ex.parts) {
        const lifeRatio = 1 - p.age / p.life;
        if (lifeRatio <= 0) continue;
        ctx.beginPath();
        ctx.fillStyle = withAlpha(p.color, lifeRatio);
        ctx.arc(p.x, p.y, p.r * lifeRatio, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // HUD
    ctx.font = `${16 * Math.max(0.9, scale)}px system-ui, Segoe UI, Arial`;
    ctx.fillStyle = "#fff";
    ctx.textAlign = "left";
    ctx.fillText(`Score: ${Math.floor(score)}`, 14, 26);
    ctx.fillStyle = hasPower ? "rgba(102,255,230,1)" : "rgba(255,255,255,0.6)";
    ctx.fillText(
      hasPower
        ? `Power: ${(powerExpiresAt - performance.now() / 1000).toFixed(1)}s`
        : "Power: none",
      14,
      46
    );

    if (!playerAlive) {
      ctx.fillStyle = "rgba(0,0,0,0.6)";
      ctx.fillRect(W * 0.1, H * 0.32, W * 0.8, H * 0.36);
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.font = `${48 * Math.max(0.9, scale)}px system-ui, Segoe UI, Arial`;
      ctx.fillText("Game Over", W / 2, H / 2 - 10);
      ctx.font = `${18 * Math.max(0.9, scale)}px system-ui, Segoe UI, Arial`;
      ctx.fillText(`Final Score: ${Math.floor(score)}`, W / 2, H / 2 + 30);
      ctx.fillText(`Click or tap to restart`, W / 2, H / 2 + 70);
    }
  }

  function withAlpha(hexOrColor, alpha) {
    // hex ' #rrggbb' or rgba string
    if (hexOrColor.startsWith("#")) {
      const h = hexOrColor.slice(1);
      const r = parseInt(h.substring(0, 2), 16);
      const g = parseInt(h.substring(2, 4), 16);
      const b = parseInt(h.substring(4, 6), 16);
      return `rgba(${r},${g},${b},${alpha})`;
    }
    return hexOrColor;
  }

  function loop(ts) {
    if (!lastTime) lastTime = ts;
    const dt = Math.min(0.05, (ts - lastTime) / 1000);
    lastTime = ts;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  // input
  function movePointer(x, y) {
    pointer.x = x;
    pointer.y = y;
    player.x = x;
    player.y = y;
  }
  window.addEventListener("mousemove", (e) =>
    movePointer(e.clientX, e.clientY)
  );
  window.addEventListener(
    "touchmove",
    (e) => {
      e.preventDefault();
      const t = e.touches[0];
      if (t) movePointer(t.clientX, t.clientY);
    },
    { passive: false }
  );
  window.addEventListener(
    "touchstart",
    (e) => {
      e.preventDefault();
      const t = e.touches[0];
      if (t) movePointer(t.clientX, t.clientY);
    },
    { passive: false }
  );

  // restart
  window.addEventListener("click", () => {
    if (!playerAlive) startNewGame();
  });

  function startNewGame() {
    // reset state
    asteroids = [];
    powerups = [];
    explosions = [];
    trails = [];
    score = 0;
    running = true;
    playerAlive = true;
    hasPower = false;
    lastTime = 0;
    speedScale = 1;
    spawnTimer = 0.05;
    powerupTimer = 3;
  }

  // initial setup
  resize();
  initStars();
  startNewGame();
  window.addEventListener("resize", () => {
    resize();
    initStars();
  });

  // start loop
  requestAnimationFrame(loop);
};
