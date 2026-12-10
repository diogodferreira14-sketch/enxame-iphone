(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var cv = $('cv'), ctx = cv.getContext('2d'), stage = $('stage');
  var W = 600, H = 440, DPR = 1;
  var legacyMode = !!window.ENXAME_LEGACY;
  var MAX_ENEMIES = legacyMode ? 80 : 175;
  var MAX_PARTICLES = legacyMode ? 150 : 420;
  if (!Math.hypot) Math.hypot = function (x, y) { return Math.sqrt(x * x + y * y); };
  if (!Array.prototype.find) Array.prototype.find = function (test) { for (var fi = 0; fi < this.length; fi++) if (test(this[fi], fi, this)) return this[fi]; return undefined; };
  if (!Date.now) Date.now = function () { return new Date().getTime(); };
  if (!window.performance) window.performance = {};
  if (!window.performance.now) window.performance.now = function () { return Date.now(); };
  if (!window.requestAnimationFrame) {
    window.requestAnimationFrame = window.webkitRequestAnimationFrame || window.mozRequestAnimationFrame || function (fn) { return window.setTimeout(function () { fn(window.performance.now()); }, legacyMode ? 33 : 16); };
  }
  var reduce = false;
  try { reduce = legacyMode || window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { reduce = legacyMode; }

  var SKINS = [
    { n: 'Ciano', c: '#35d0e0', shape: 'circle' },
    { n: 'Limão', c: '#b8f05a', shape: 'diamond' },
    { n: 'Lilás', c: '#b69cff', shape: 'octagon' },
    { n: 'Menta', c: '#5eead4', shape: 'square' },
    { n: 'Branco', c: '#f1eefc', shape: 'triangle' },
    { n: 'Amarelo', c: '#ffd43b', shape: 'star' }
  ];
  var BG = '#141225', GRID = '#211d3a', FG = '#f1eefc', MUTED = '#a39ccb';
  var HOT = '#ff4d8d', RUN = '#ff7a45', TANK = '#e0245e', GEM = '#ffe066';

  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var rnd = function (a, b) { return a + Math.random() * (b - a); };

  var best = 0, colorIdx = 0, muted = false;
  try { best = +localStorage.getItem('enxame-best') || 0; } catch (e) {}
  try { colorIdx = clamp(+localStorage.getItem('enxame-skin') || +localStorage.getItem('enxame-cor') || 0, 0, SKINS.length - 1); } catch (e) {}
  try { muted = localStorage.getItem('enxame-mudo') === '1'; } catch (e) {}

  /* ---------- áudio ---------- */
  var ac = null, lastGem = 0;
  function audio() {
    if (legacyMode) return;
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; } }
    if (ac && ac.state === 'suspended') { try { ac.resume(); } catch (e) {} }
  }
  function beep(f, d, type, v, slide) {
    if (muted || !ac) return;
    try {
      var t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
      o.type = type || 'square';
      o.frequency.setValueAtTime(f, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f * slide), t + d);
      g.gain.setValueAtTime(v || 0.04, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g); g.connect(ac.destination);
      o.start(t); o.stop(t + d);
    } catch (e) {}
  }
  function sfx(k) {
    if (k === 'shoot') beep(820, 0.05, 'square', 0.008, 0.6);
    else if (k === 'kill') beep(320, 0.12, 'sawtooth', 0.03, 0.4);
    else if (k === 'gem') { if (ac && ac.currentTime - lastGem > 0.05) { lastGem = ac.currentTime; beep(900, 0.06, 'triangle', 0.035, 1.6); } }
    else if (k === 'hit') beep(140, 0.3, 'sawtooth', 0.07, 0.3);
    else if (k === 'level') { beep(520, 0.18, 'square', 0.04, 2); }
    else if (k === 'pick') { beep(660, 0.12, 'triangle', 0.05, 1.8); }
    else if (k === 'over') beep(220, 0.7, 'sawtooth', 0.07, 0.2);
  }

  /* ---------- estado ---------- */
  var G = null, T = 0;
  var keys = {};
  var ptr = { down: false, rel: false, x: 0, y: 0, ox: 0, oy: 0 };

  function newGame() {
    G = {
      state: 'play', t: 0, kills: 0, level: 1, xp: 0, need: 5, pending: 0,
      powerCooldown: 20, shield: 0, waterStream: 0, waterAngle: 0, waterShotCooldown: 0, whiteBoost: 0,
      barrageRemaining: 0, barrageCooldown: 0, barrageAngle: 0,
      p: { x: W / 2, y: H / 2, r: 12, hp: 3, max: 3, inv: 0, ang: -Math.PI / 2, col: SKINS[colorIdx].c },
      st: { rate: 2.6, multi: 1, pierce: 0, dmg: 1, speed: 210, magnet: 90, lv: { rate: 0, multi: 0, pierce: 0, dmg: 0, speed: 0, magnet: 0, heart: 0, heal: 0, drones: 0, dronesPlus: 0, dog: 0, dogDamage: 0, dogSpeed: 0 } },
      dog: null, cd: 0, spawn: 1, droneCD: 0, bullets: [], enemyShots: [], en: [], gems: [], parts: [], rings: [], texts: [],
      shocks: [],
      shake: 0, flash: 0
    };
  }

  function resize() {
    var r = stage.getBoundingClientRect();
    DPR = legacyMode ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(200, Math.floor(r.width));
    H = Math.max(200, Math.floor(r.height));
    cv.width = Math.floor(W * DPR);
    cv.height = Math.floor(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (G) { G.p.x = clamp(G.p.x, G.p.r, W - G.p.r); G.p.y = clamp(G.p.y, G.p.r, H - G.p.r); }
  }

  /* ---------- poderes ---------- */
  var UPS = [
    { k: 'rate', n: 'Tiro rápido', d: '+30% de cadência de tiro', ok: function (g) { return g.st.lv.rate < 5; }, fn: function (g) { g.st.lv.rate++; g.st.rate *= 1.3; } },
    { k: 'multi', n: 'Tiro múltiplo', d: '+1 projétil em leque', ok: function (g) { return g.st.lv.multi < 5; }, fn: function (g) { g.st.lv.multi++; g.st.multi++; } },
    { k: 'pierce', n: 'Perfurante', d: 'Cada tiro atravessa +1 inimigo', ok: function (g) { return g.st.lv.pierce < 5; }, fn: function (g) { g.st.lv.pierce++; g.st.pierce++; } },
    { k: 'dmg', n: 'Mais dano', d: '+1 de dano por tiro', ok: function (g) { return g.st.lv.dmg < 5; }, fn: function (g) { g.st.lv.dmg++; g.st.dmg++; } },
    { k: 'speed', n: 'Pés ligeiros', d: '+15% de velocidade', ok: function (g) { return g.st.lv.speed < 5; }, fn: function (g) { g.st.lv.speed++; g.st.speed *= 1.15; } },
    { k: 'magnet', n: 'Íman de gemas', d: '+60% de alcance para apanhar gemas', ok: function (g) { return g.st.lv.magnet < 5; }, fn: function (g) { g.st.lv.magnet++; g.st.magnet *= 1.6; } },
    { k: 'heart', n: 'Coração extra', d: '+1 vida máxima e recupera 1', ok: function (g) { return g.st.lv.heart < 5; }, fn: function (g) { g.st.lv.heart++; g.p.max++; g.p.hp = Math.min(g.p.max, g.p.hp + 1); } },
    { k: 'heal', n: 'Primeiros socorros', d: 'Recupera 2 vidas', ok: function (g) { return g.st.lv.heal < 5 && g.p.hp < g.p.max; }, fn: function (g) { g.st.lv.heal++; g.p.hp = Math.min(g.p.max, g.p.hp + 2); } },
    { k: 'drones', n: 'Drones', d: 'Adiciona um aliado orbital indestrutível que dispara ao inimigo mais próximo', ok: function (g) { return g.st.lv.drones < 5; }, fn: function (g) { g.st.lv.drones++; } },
    { k: 'dog', n: 'Cão', d: 'Desbloqueia um cão que persegue inimigos e ataca com 50% do dano do Killer; os ataques atordoam por 1s', ok: function (g) { return g.st.lv.dog === 0; }, fn: function (g) { g.st.lv.dog = 1; g.dog = { x: g.p.x, y: g.p.y, r: 20, target: null, cd: 0 }; } },
    { k: 'dogDamage', n: 'Cão: mais dano', d: '+50% de dano do cão', ok: function (g) { return g.st.lv.dog > 0 && g.st.lv.dog < 5; }, fn: function (g) { g.st.lv.dog++; g.st.lv.dogDamage++; } },
    { k: 'dogSpeed', n: 'Cão: mais velocidade', d: '+50% de velocidade do cão', ok: function (g) { return g.st.lv.dog > 0 && g.st.lv.dog < 5; }, fn: function (g) { g.st.lv.dog++; g.st.lv.dogSpeed++; } },
    { k: 'dronesPlus', n: 'Drones+', d: '+50% dano; +50% cadência; 3 tiros em leque; +100% dano; +100% cadência', ok: function (g) { return g.st.lv.drones > 0 && g.st.lv.dronesPlus < 5; }, fn: function (g) { g.st.lv.dronesPlus++; } }
  ];

  var currentChoices = [];
  function openChoose() {
    G.state = 'choose';
    var pool = UPS.filter(function (u) { return u.ok(G); });
    if (G.level >= 40 || pool.length === 0) {
      currentChoices = [];
      $('cards').innerHTML = '';
      $('chEyebrow').textContent = G.level >= 40 ? 'NÍVEL MÁXIMO' : 'SEM MAIS PODERES';
      $('cards').style.display = 'block';
      var cont = document.createElement('button'); cont.type = 'button'; cont.className = 'btn'; cont.textContent = 'Continuar';
      cont.addEventListener('click', function () { G.pending = 0; G.state = 'play'; show(null); });
      $('cards').appendChild(cont);
      $('ovChoose').querySelector('h2').textContent = G.level >= 40 ? 'Chegaste ao nível 40!' : 'Já tens todos os poderes!';
      show('ovChoose'); cont.focus();
      return;
    }
    $('cards').style.display = '';
    $('ovChoose').querySelector('h2').textContent = 'Escolhe um poder';
    var out = [];
    while (out.length < 3 && pool.length) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    currentChoices = out;
    var box = $('cards');
    box.innerHTML = '';
    out.forEach(function (u, i) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'card';
      b.innerHTML = '<span class="k">' + (i + 1) + '</span><span class="t"></span><span class="d"></span>';
      b.querySelector('.t').textContent = u.n + ' · ' + (G.st.lv[u.k] + 1) + '/5';
      b.querySelector('.d').textContent = u.d;
      b.addEventListener('click', function () { pick(i); });
      box.appendChild(b);
    });
    $('chEyebrow').textContent = 'Nível ' + G.level;
    show('ovChoose');
    var first = box.querySelector('button');
    if (first) first.focus();
  }
  function pick(i) {
    if (G.state !== 'choose' || !currentChoices[i]) return;
    currentChoices[i].fn(G);
    sfx('pick');
    G.pending--;
    G.p.inv = Math.max(G.p.inv, 1);
    if (G.pending > 0) openChoose();
    else { G.state = 'play'; show(null); }
  }

  /* ---------- overlays ---------- */
  var OVS = ['ovStart', 'ovChoose', 'ovPause', 'ovOver'];
  function setHidden(el, hidden) { if (hidden) el.setAttribute('hidden', 'hidden'); else el.removeAttribute('hidden'); }
  function show(id) { OVS.forEach(function (x) { setHidden($(x), x !== id); }); updatePowerButton(); }
  function updatePowerButton() {
    var b = $('power'), skin = SKINS[colorIdx];
    if (!skin || (skin.shape !== 'star' && skin.shape !== 'circle' && skin.shape !== 'diamond' && skin.shape !== 'octagon' && skin.shape !== 'square' && skin.shape !== 'triangle')) { b.hidden = true; b.className = 'chip power-button'; return; }
    b.hidden = false;
    var name = skin.shape === 'star' ? 'Escudo' : (skin.shape === 'circle' ? 'Jato de água' : (skin.shape === 'diamond' ? 'Salvas' : (skin.shape === 'octagon' ? 'Explosão' : (skin.shape === 'triangle' ? 'Impulso' : 'Choque'))));
    var active = false;
    if (!G) b.textContent = name + ': 20s';
    else if (skin.shape === 'star' && G.shield > 0) { b.textContent = 'Escudo: ' + Math.ceil(G.shield) + 's'; active = true; }
    else if (skin.shape === 'circle' && G.waterStream > 0) { b.textContent = 'Jato de água: ' + Math.ceil(G.waterStream) + 's'; active = true; }
    else if (skin.shape === 'triangle' && G.whiteBoost > 0) { b.textContent = 'Impulso: ' + Math.ceil(G.whiteBoost) + 's'; active = true; }
    else if (skin.shape === 'diamond' && G.barrageRemaining > 0) { b.textContent = 'Salvas: ' + G.barrageRemaining; active = true; }
    else if (skin.shape === 'square' && G.shocks.length > 0) { b.textContent = 'Choque ativo'; active = true; }
    else if (G.powerCooldown > 0) b.textContent = name + ': ' + Math.ceil(G.powerCooldown) + 's';
    else b.textContent = 'Duplo toque: ' + name.toLowerCase();
    b.className = 'chip power-button' + (G && G.state === 'play' && G.powerCooldown <= 0 && !active ? ' ready' : '');
  }

  function setColor(i) {
    if (!SKINS[i]) return;
    colorIdx = i;
    if (!legacyMode) document.documentElement.style.setProperty('--accent', SKINS[i].c);
    var b = $('sw').children;
    for (var k = 0; k < b.length; k++) b[k].setAttribute('aria-pressed', String(k === i));
    if (G) G.p.col = SKINS[i].c;
    try { localStorage.setItem('enxame-skin', String(i)); } catch (e) {}
    updatePowerButton();
  }
  function renderSkins() {
    $('sw').innerHTML = '';
    SKINS.forEach(function (c, i) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'sw'; b.title = c.n; b.setAttribute('aria-label', c.n);
      b.style.background = c.c; b.textContent = c.n;
      b.setAttribute('aria-pressed', String(i === colorIdx));
      b.addEventListener('click', function () { setColor(i); renderSkins(); });
      $('sw').appendChild(b);
    });
  }

  function updMute() {
    $('mute').textContent = muted ? 'Som: desligado' : 'Som: ligado';
    $('mute').setAttribute('aria-pressed', String(muted));
  }
  $('mute').addEventListener('click', function () {
    muted = !muted; updMute(); audio();
    try { localStorage.setItem('enxame-mudo', muted ? '1' : '0'); } catch (e) {}
  });

  function startGame() {
    audio();
    renderSkins();
    newGame();
    show(null);
  }
  $('play').addEventListener('click', startGame);
  $('again').addEventListener('click', startGame);
  $('quit').addEventListener('click', function () {
    keys = {};
    ptr.down = false;
    newGame();
    G.state = 'start';
    show('ovStart');
  });
  $('resume').addEventListener('click', function () { if (G.state === 'pause') { G.state = 'play'; show(null); } });
  $('pause').addEventListener('click', togglePause);

  function activateSkinPower() {
    var skin = SKINS[colorIdx];
    if (!G || G.state !== 'play' || !skin || G.powerCooldown > 0) return;
    if (skin.shape === 'star') {
      if (G.shield > 0) return;
      G.shield = 10;
      say(G.p.x, G.p.y - G.p.r - 18, 'ESCUDO ATIVO');
    } else if (skin.shape === 'circle') {
      G.waterStream = 2;
      G.waterAngle = G.p.ang;
      G.waterShotCooldown = 0;
      say(G.p.x, G.p.y - G.p.r - 18, 'JATO DE ÁGUA');
    } else if (skin.shape === 'diamond') {
      G.barrageRemaining = 5;
      G.barrageCooldown = 0;
      G.barrageAngle = G.p.ang;
      say(G.p.x, G.p.y - G.p.r - 18, 'SALVA DE BALAS');
    } else if (skin.shape === 'octagon') {
      playerExplosion();
      say(G.p.x, G.p.y - G.p.r - 18, 'EXPLOSÃO!');
    } else if (skin.shape === 'square') {
      if (!triggerMentaShock()) return;
    } else if (skin.shape === 'triangle') {
      G.whiteBoost = 10;
      say(G.p.x, G.p.y - G.p.r - 18, 'IMPULSO ×5');
    } else return;
    G.powerCooldown = 20;
    sfx('pick');
    updatePowerButton();
  }

  function togglePause() {
    if (!G) return;
    if (G.state === 'play') { G.state = 'pause'; show('ovPause'); $('resume').focus(); }
    else if (G.state === 'pause') { G.state = 'play'; show(null); }
  }

  /* ---------- entrada ---------- */
  var lastPowerTap = 0, lastPowerTapX = 0, lastPowerTapY = 0;
  function onPowerTap(e, originalEvent) {
    if (!G || G.state !== 'play') { lastPowerTap = 0; return; }
    var r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, now = Date.now();
    var dx = x - lastPowerTapX, dy = y - lastPowerTapY;
    if (now - lastPowerTap <= 500 && dx * dx + dy * dy <= 60 * 60) {
      lastPowerTap = 0;
      activateSkinPower();
      if (originalEvent && originalEvent.preventDefault) originalEvent.preventDefault();
    } else {
      lastPowerTap = now;
      lastPowerTapX = x;
      lastPowerTapY = y;
    }
  }
  if (window.PointerEvent) stage.addEventListener('pointerdown', function (e) { onPowerTap(e, e); });
  else {
    stage.addEventListener('touchstart', function (e) {
      if (e.touches[0]) onPowerTap(e.touches[0], e);
    }, false);
    stage.addEventListener('mousedown', function (e) { onPowerTap(e, e); });
  }
  var BLOCK = { ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, Space: 1 };
  function keyName(e) {
    if (e.code) return e.code;
    var map = { 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 32: 'Space', 65: 'KeyA', 68: 'KeyD', 80: 'KeyP', 83: 'KeyS', 87: 'KeyW' };
    return map[e.keyCode] || '';
  }
  window.addEventListener('keydown', function (e) {
    var key = keyName(e);
    if (G && G.state === 'choose') {
      if (e.key === '1' || e.key === '2' || e.key === '3' || (e.keyCode >= 49 && e.keyCode <= 51)) { pick(e.key ? +e.key - 1 : e.keyCode - 49); e.preventDefault(); }
      return;
    }
    if (key === 'KeyP' || e.keyCode === 27) { togglePause(); return; }
    keys[key] = true;
    if (G && G.state === 'play' && BLOCK[key]) e.preventDefault();
  });
  window.addEventListener('keyup', function (e) { keys[keyName(e)] = false; });
  window.addEventListener('blur', function () { keys = {}; });
  document.addEventListener('visibilitychange', function () { if (document.hidden && G && G.state === 'play') togglePause(); });

  function ptrPos(e) {
    var r = cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function release() { ptr.down = false; }
  function setPoint(e, isTouch, begin) {
    var source = e.touches ? (e.touches[0] || e.changedTouches[0]) : e;
    if (!source) return;
    var q = ptrPos(source);
    if (begin) { audio(); ptr.down = true; ptr.rel = isTouch; ptr.ox = q.x; ptr.oy = q.y; }
    ptr.x = q.x; ptr.y = q.y;
    if (isTouch && e.preventDefault) e.preventDefault();
  }
  if (window.PointerEvent) {
    cv.addEventListener('pointerdown', function (e) { setPoint(e, e.pointerType === 'touch' || e.pointerType === 'pen', true); try { cv.setPointerCapture(e.pointerId); } catch (err) {} e.preventDefault(); });
    cv.addEventListener('pointermove', function (e) { if (!ptr.down && e.pointerType !== 'mouse') return; setPoint(e, e.pointerType === 'touch' || e.pointerType === 'pen', false); });
    cv.addEventListener('pointerup', release); cv.addEventListener('pointercancel', release);
  } else {
    cv.addEventListener('touchstart', function (e) { setPoint(e, true, true); }, false);
    cv.addEventListener('touchmove', function (e) { setPoint(e, true, false); }, false);
    cv.addEventListener('touchend', release, false); cv.addEventListener('touchcancel', release, false);
    cv.addEventListener('mousedown', function (e) { setPoint(e, false, true); });
    window.addEventListener('mousemove', function (e) { if (ptr.down) setPoint(e, false, false); });
    window.addEventListener('mouseup', release);
  }

  /* ---------- efeitos ---------- */
  function burst(x, y, col, n, sp) {
    for (var i = 0; i < n && G.parts.length < MAX_PARTICLES; i++) {
      var a = Math.random() * 6.283, s = rnd(sp * 0.3, sp);
      G.parts.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.25, 0.6), max: 0.6, c: col, s: rnd(2, 5) });
    }
  }
  function say(x, y, s) { G.texts.push({ x: x, y: y, s: s, life: 1 }); }

  /* ---------- lógica ---------- */
  function edgePoint(m) {
    var side = Math.floor(Math.random() * 4);
    if (side === 0) return { x: rnd(0, W), y: -m };
    if (side === 1) return { x: W + m, y: rnd(0, H) };
    if (side === 2) return { x: rnd(0, W), y: H + m };
    return { x: -m, y: rnd(0, H) };
  }
  function spawnEnemy() {
    if (G.en.length >= MAX_ENEMIES) return;
    var q = edgePoint(30), t = G.t, r = Math.random(), sc = Math.min(2.2, (1 + t / 260) * 1.12), e;
    if (t > 45 && r < 0.11) e = { k: 'armored', r: 19, hp: 5 + Math.floor(t / 48), sp: 46 * sc, col: TANK, gem: 3, spin: 0.6 };
    else if (t > 25 && r < 0.29) e = { k: 'pursuer', r: 9, hp: 1 + (t > 240 ? 1 : 0), sp: 132 * sc, col: RUN, gem: 1, spin: 0 };
    else if (t > 65 && r < 0.43) e = { k: 'brute', r: 22, hp: 7 + Math.floor(t / 55), sp: 38 * sc, col: '#a855f7', gem: 3, spin: 0.3 };
    else if (t > 80 && r < 0.55) e = { k: 'explosive', r: 13, hp: 2 + Math.floor(t / 130), sp: 82 * sc, col: '#ffb000', gem: 2, spin: 1, fuse: 0, boom: false };
    else if (t > 55 && r >= 0.55 && r < 0.65) e = { k: 'shooter', r: 13, hp: 3 + Math.floor(t / 160), sp: 165 * sc, col: '#35d0e0', gem: 2, spin: 0.2 };
    else e = { k: 'basic', r: 12, hp: 1, sp: 68 * sc, col: HOT, gem: 1, spin: 2 };
    e.x = q.x; e.y = q.y; e.max = e.hp; e.hitT = 0; e.rot = Math.random() * 6; e.dead = false;
    e.aiCurve = rnd(e.k === 'brute' ? 0.12 : 0.28, e.k === 'pursuer' ? 0.48 : 0.78);
    e.aiPhase = Math.random() * 6.283;
    e.aiFrequency = rnd(1.1, 1.9);
    e.aiCanFlee = Math.random() < (e.k === 'pursuer' ? 0.4 : (e.k === 'brute' ? 0.12 : 0.28));
    e.aiFleeTime = 0;
    e.aiFleeCooldown = rnd(0.5, 1.5);
    e.aiFleeRange = 95 + e.r * 1.4;
    e.aiFleeSide = Math.random() < 0.5 ? -1 : 1;
    if (e.k === 'shooter') {
      e.inOrbit = false;
      e.orbitAngle = Math.atan2(q.y - G.p.y, q.x - G.p.x);
      e.orbitDirection = Math.random() < 0.5 ? -1 : 1;
      e.orbitSpeed = rnd(0.03, 0.055);
      e.shootCooldown = 1;
    }
    G.en.push(e);
  }
  function spawnBoss(level) {
    if (G.en.some(function (e) { return e.k === 'boss'; })) return;
    var q = edgePoint(48), hp = 42 + level * 5;
    G.en.push({ k: 'boss', x: q.x, y: q.y, r: 34, hp: hp, max: hp, sp: 36 + level * 0.35, col: '#ff3366', gem: 8, spin: 0.25, rot: 0, hitT: 0, dead: false, attack: 1.4, windup: 0, targetX: 0, targetY: 0 });
    say(W / 2, 90, 'BOSS · NÍVEL ' + level);
    G.shake = Math.max(G.shake, 5);
  }
  function moveEnemyAI(e, dt, ex, ey, ed) {
    var angle = Math.atan2(ey, ex), speed = e.sp;
    var separationX = 0, separationY = 0;
    for (var i = 0; i < G.en.length; i++) {
      var other = G.en[i];
      if (other === e || other.dead || other.k === 'boss') continue;
      var sx = e.x - other.x, sy = e.y - other.y;
      var minDistance = e.r + other.r + 14, distanceSq = sx * sx + sy * sy;
      if (distanceSq > 0 && distanceSq < minDistance * minDistance) {
        var distance = Math.sqrt(distanceSq), force = (minDistance - distance) / minDistance;
        separationX += sx / distance * force;
        separationY += sy / distance * force;
      }
    }
    e.aiFleeCooldown = Math.max(0, e.aiFleeCooldown - dt);
    if (e.aiFleeTime > 0) {
      e.aiFleeTime = Math.max(0, e.aiFleeTime - dt);
      angle = Math.atan2(-ey, -ex) + e.aiFleeSide * 0.35;
      speed *= 1.15;
    } else if (e.aiCanFlee && e.aiFleeCooldown <= 0 && ed < e.aiFleeRange) {
      e.aiFleeTime = rnd(0.65, 1.1);
      e.aiFleeCooldown = rnd(3.5, 5);
      angle = Math.atan2(-ey, -ex) + e.aiFleeSide * 0.35;
      speed *= 1.15;
    } else {
      angle += Math.sin(G.t * e.aiFrequency + e.aiPhase) * e.aiCurve;
    }
    if (separationX || separationY) {
      angle = Math.atan2(Math.sin(angle) + separationY * 1.5, Math.cos(angle) + separationX * 1.5);
    }
    e.x += Math.cos(angle) * speed * dt;
    e.y += Math.sin(angle) * speed * dt;
  }
  function moveOrbitShooter(e, dt) {
    var orbitRadius = Math.min(90 * Math.pow(1.6, 3), Math.min(W, H) * 0.46);
    if (e.inOrbit) e.orbitAngle += e.orbitDirection * e.orbitSpeed * dt;
    var targetX = clamp(G.p.x + Math.cos(e.orbitAngle) * orbitRadius, e.r, W - e.r);
    var targetY = clamp(G.p.y + Math.sin(e.orbitAngle) * orbitRadius, e.r, H - e.r);
    var dx = targetX - e.x, dy = targetY - e.y, distance = Math.hypot(dx, dy);
    if (!e.inOrbit && distance < 18) {
      e.inOrbit = true;
      e.orbitAngle = Math.atan2(e.y - G.p.y, e.x - G.p.x);
      return;
    }
    if (distance > 0) {
      var speed = e.inOrbit ? 18 : e.sp;
      var step = Math.min(distance, speed * dt) / distance;
      e.x += dx * step;
      e.y += dy * step;
    }
  }
  function updateDog(dt) {
    if (!G.dog) return;
    var dog = G.dog, enemies = G.en.filter(function (e) { return !e.dead; });
    dog.cd = Math.max(0, dog.cd - dt);
    if (!dog.target || dog.target.dead) {
      dog.target = enemies.length ? enemies[Math.floor(Math.random() * enemies.length)] : null;
    }

    var targetX, targetY, target;
    if (dog.target) {
      target = dog.target;
      targetX = target.x;
      targetY = target.y;
    } else {
      targetX = G.p.x - Math.cos(G.p.ang) * 24;
      targetY = G.p.y - Math.sin(G.p.ang) * 24;
    }

    var dx = targetX - dog.x, dy = targetY - dog.y, distance = Math.hypot(dx, dy);
    var reach = target ? target.r + dog.r : 4;
    if (distance > reach) {
      var speed = G.st.speed * (G.whiteBoost > 0 ? 5 : 1) * Math.pow(1.5, G.st.lv.dogSpeed);
      var step = Math.min(distance - reach, speed * dt) / distance;
      dog.x += dx * step;
      dog.y += dy * step;
    } else if (target && dog.cd <= 0) {
      target.hp -= G.st.dmg * 0.5 * Math.pow(1.5, G.st.lv.dogDamage);
      target.stun = 1;
      target.hitT = 1;
      burst(target.x, target.y, G.p.col, 4, 140);
      if (target.hp <= 0) kill(target);
      dog.cd = 1 / (G.st.rate * (G.whiteBoost > 0 ? 5 : 1));
    }
  }

  function kill(e) {
    if (e.dead) return;
    e.dead = true; G.kills++;
    burst(e.x, e.y, e.col, (e.k === 'armored' || e.k === 'boss' || e.k === 'brute') ? 18 : 9, 220);
    G.gems.push({ x: e.x, y: e.y, v: e.gem, rot: Math.random() * 6 });
    G.shake = Math.max(G.shake, (e.k === 'boss' || e.k === 'armored') ? 5 : 1.5);
    sfx('kill');
  }

  function playerExplosion() {
    var p = G.p;
    p.inv = 2;
    G.shake = 14; G.flash = 0.45;
    G.rings.push({ x: p.x, y: p.y, r: 0, max: 190, t: 0 });
    burst(p.x, p.y, p.col, 18, 260);
    sfx('hit');
    for (var i = 0; i < G.en.length; i++) {
      var e = G.en[i], dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy) || 1;
      if (d < 190) {
        e.hp -= 4; e.hitT = 0.1;
        e.x += dx / d * 45; e.y += dy / d * 45;
        if (e.hp <= 0) kill(e);
      }
    }
  }

  function triggerMentaShock() {
    var range = 100, current = { x: G.p.x, y: G.p.y }, hit = [], target;
    while (true) {
      target = null;
      var nearestSq = range * range;
      for (var i = 0; i < G.en.length; i++) {
        var enemy = G.en[i];
        if (enemy.dead || hit.indexOf(enemy) !== -1) continue;
        var dx = enemy.x - current.x, dy = enemy.y - current.y, distanceSq = dx * dx + dy * dy;
        if (distanceSq <= nearestSq) { nearestSq = distanceSq; target = enemy; }
      }
      if (!target) break;
      G.shocks.push({ x1: current.x, y1: current.y, x2: target.x, y2: target.y, life: 0.24, max: 0.24 });
      target.hp -= G.st.dmg * 3;
      target.hitT = 0.18;
      burst(target.x, target.y, '#c5fff4', 9, 190);
      hit.push(target);
      if (target.hp <= 0) kill(target);
      current = target;
    }
    if (!hit.length) {
      say(G.p.x, G.p.y - G.p.r - 18, 'SEM INIMIGOS PRÓXIMOS');
      return false;
    }
    say(G.p.x, G.p.y - G.p.r - 18, 'CHOQUE · ' + hit.length);
    return true;
  }

  function hurtPlayer() {
    if (G.shield > 0) return;
    G.p.hp--;
    playerExplosion();
    var p = G.p;
    if (p.hp <= 0) endGame();
  }

  function endGame() {
    G.state = 'over';
    sfx('over');
    var sc = score(), isNew = sc > best;
    if (isNew) { best = sc; try { localStorage.setItem('enxame-best', String(best)); } catch (e) {} }
    $('best').textContent = best;
    $('oScore').textContent = sc;
    setHidden($('oNew'), !isNew);
    var m = Math.floor(G.t / 60), s = Math.floor(G.t % 60);
    $('oStats').textContent = 'Aguentaste ' + m + ':' + (s < 10 ? '0' : '') + s + ', com ' + G.kills + ' abates e nível ' + G.level + '.';
    setTimeout(function () { if (G.state === 'over') { show('ovOver'); $('again').focus(); } }, 700);
  }
  function score() { return G.kills * 10 + Math.floor(G.t) * 2; }

  function updateFx(dt) {
    var i, a;
    for (i = 0; i < G.parts.length; i++) { a = G.parts[i]; a.x += a.vx * dt; a.y += a.vy * dt; a.vx *= 0.94; a.vy *= 0.94; a.life -= dt; }
    G.parts = G.parts.filter(function (q) { return q.life > 0; });
    for (i = 0; i < G.rings.length; i++) { a = G.rings[i]; a.t += dt; a.r = a.max * Math.min(1, a.t / 0.35); }
    G.rings = G.rings.filter(function (q) { return q.t < 0.45; });
    for (i = 0; i < G.shocks.length; i++) G.shocks[i].life -= dt;
    G.shocks = G.shocks.filter(function (q) { return q.life > 0; });
    for (i = 0; i < G.texts.length; i++) { a = G.texts[i]; a.y -= 28 * dt; a.life -= dt; }
    G.texts = G.texts.filter(function (q) { return q.life > 0; });
    G.shake = Math.max(0, G.shake - dt * 40);
    G.flash = Math.max(0, G.flash - dt);
  }

  function update(dt) {
    if (!G) return;
    if (G.state === 'over' || G.state === 'start') { updateFx(dt); return; }
    if (G.state !== 'play') return;
    var p = G.p, st = G.st, i, j;
    G.t += dt;
    G.powerCooldown = Math.max(0, G.powerCooldown - dt);
    G.shield = Math.max(0, G.shield - dt);
    G.waterStream = Math.max(0, G.waterStream - dt);
    G.whiteBoost = Math.max(0, G.whiteBoost - dt);
    G.waterShotCooldown -= dt;
    if (G.waterStream > 0 && G.waterShotCooldown <= 0) {
      var waterDx = Math.cos(G.waterAngle), waterDy = Math.sin(G.waterAngle);
      G.bullets.push({ x: p.x + waterDx * 14, y: p.y + waterDy * 14, vx: waterDx * 680, vy: waterDy * 680, life: 0.55, hp: 8, dmg: 3, hit: [], water: true });
      G.waterShotCooldown = 0.12;
    }
    G.barrageCooldown -= dt;
    if (G.barrageRemaining > 0 && G.barrageCooldown <= 0) {
      for (i = 0; i < 16; i++) {
        var salvoAngle = G.barrageAngle + i * Math.PI / 8;
        G.bullets.push({ x: p.x + Math.cos(salvoAngle) * 14, y: p.y + Math.sin(salvoAngle) * 14, vx: Math.cos(salvoAngle) * 440, vy: Math.sin(salvoAngle) * 440, life: 1.2, hp: 1 + st.pierce, dmg: st.dmg, hit: [], barrage: true });
      }
      G.barrageRemaining--;
      G.barrageCooldown = 0.35;
      G.barrageAngle += Math.PI / 16;
      sfx('shoot');
    }
    updatePowerButton();

    /* movimento */
    var dx = 0, dy = 0;
    if (keys.ArrowLeft || keys.KeyA) dx -= 1;
    if (keys.ArrowRight || keys.KeyD) dx += 1;
    if (keys.ArrowUp || keys.KeyW) dy -= 1;
    if (keys.ArrowDown || keys.KeyS) dy += 1;
    if (dx || dy) { var l = Math.hypot(dx, dy); dx /= l; dy /= l; }
    else if (ptr.down) {
      var tx = ptr.rel ? ptr.x - ptr.ox : ptr.x - p.x, ty = ptr.rel ? ptr.y - ptr.oy : ptr.y - p.y;
      var d = Math.hypot(tx, ty);
      if (d > 6) { var mg = Math.min(1, d / 50); dx = tx / d * mg; dy = ty / d * mg; }
    }
    var speedMultiplier = G.whiteBoost > 0 ? 5 : 1;
    p.x = clamp(p.x + dx * st.speed * speedMultiplier * dt, p.r, W - p.r);
    p.y = clamp(p.y + dy * st.speed * speedMultiplier * dt, p.r, H - p.r);
    p.inv -= dt;

    /* pontaria e tiro */
    var tgt = null, bd = 1e9;
    for (i = 0; i < G.en.length; i++) {
      var en = G.en[i], q = (en.x - p.x) * (en.x - p.x) + (en.y - p.y) * (en.y - p.y);
      if (q < bd) { bd = q; tgt = en; }
    }
    if (tgt) p.ang = Math.atan2(tgt.y - p.y, tgt.x - p.x);
    G.cd -= dt;
    if (tgt && G.cd <= 0) {
      G.cd = 1 / (st.rate * (G.whiteBoost > 0 ? 5 : 1));
      for (i = 0; i < st.multi; i++) {
        var an = p.ang + (i - (st.multi - 1) / 2) * 0.17;
        G.bullets.push({ x: p.x + Math.cos(an) * 14, y: p.y + Math.sin(an) * 14, vx: Math.cos(an) * 560, vy: Math.sin(an) * 560, life: 1.1, hp: 1 + st.pierce, dmg: st.dmg, hit: [] });
      }
      sfx('shoot');
    }

    /* Drones orbitais indestrutíveis, com tiro automático ao alvo mais próximo. */
    G.droneCD -= dt;
    if (st.lv.drones > 0 && G.droneCD <= 0 && G.en.length) {
      var dronesPlus = st.lv.dronesPlus;
      var droneDamageMultiplier = (dronesPlus >= 1 ? 1.5 : 1) * (dronesPlus >= 4 ? 2 : 1);
      var droneRateMultiplier = (dronesPlus >= 2 ? 1.5 : 1) * (dronesPlus >= 5 ? 2 : 1);
      var droneShots = dronesPlus >= 3 ? 3 : 1;
      G.droneCD = Math.max(0.28, 0.72 - st.lv.drones * 0.07) / droneRateMultiplier;
      var nearest = null, nd = 1e12;
      for (i = 0; i < G.en.length; i++) {
        var de = G.en[i], ddx = de.x - p.x, ddy = de.y - p.y, dsq = ddx * ddx + ddy * ddy;
        if (!de.dead && de !== tgt && dsq < nd) { nd = dsq; nearest = de; }
      }
      if (nearest) for (i = 0; i < st.lv.drones; i++) {
        var da = T * 1.8 + i * 6.283 / st.lv.drones, ox = p.x + Math.cos(da) * 38, oy = p.y + Math.sin(da) * 38;
        var aim = Math.atan2(nearest.y - oy, nearest.x - ox);
        for (j = 0; j < droneShots; j++) {
          var droneAim = aim + (j - (droneShots - 1) / 2) * 0.17;
          G.bullets.push({ x: ox, y: oy, vx: Math.cos(droneAim) * 500, vy: Math.sin(droneAim) * 500, life: 1.4, hp: 1, dmg: droneDamageMultiplier, hit: [], drone: true });
        }
      }
    }

    /* inimigos */
    G.spawn -= dt;
    if (G.spawn <= 0) {
      G.spawn = Math.max(0.30, (1.12 - G.t / 190) * 0.88);
      var n = Math.min(4, 1 + Math.floor(G.t / 95));
      for (i = 0; i < n; i++) spawnEnemy();
    }
    for (i = 0; i < G.en.length; i++) {
      var e = G.en[i], ex = p.x - e.x, ey = p.y - e.y, ed = Math.hypot(ex, ey) || 1;
      e.rot += e.spin * dt; e.hitT -= dt;
      e.stun = Math.max(0, (e.stun || 0) - dt);
      if (e.stun > 0) continue;
      if (e.k === 'boss') {
        if (e.windup > 0) {
          e.windup -= dt;
          if (e.windup <= 0) {
            var ba = Math.atan2(e.targetY - e.y, e.targetX - e.x);
            G.enemyShots.push({ x: e.x, y: e.y, vx: Math.cos(ba) * 185, vy: Math.sin(ba) * 185, r: 8, life: 3 });
            e.attack = 1.9;
          }
        } else {
          e.x += ex / ed * e.sp * dt; e.y += ey / ed * e.sp * dt;
          e.attack -= dt;
          if (e.attack <= 0) { e.targetX = p.x; e.targetY = p.y; e.windup = 0.8; }
        }
      } else if (e.k === 'shooter') {
        moveOrbitShooter(e, dt);
        if (e.inOrbit) {
          e.shootCooldown -= dt;
          if (e.shootCooldown <= 0) {
            var shooterAngle = Math.atan2(p.y - e.y, p.x - e.x);
            G.enemyShots.push({ x: e.x, y: e.y, vx: Math.cos(shooterAngle) * 460, vy: Math.sin(shooterAngle) * 460, r: 5, life: 2.4, col: e.col });
            e.shootCooldown = 1.15;
          }
        }
      } else if (e.k === 'explosive') {
        if (e.fuse > 0) {
          e.fuse -= dt;
          if (e.fuse <= 0) {
            e.dead = true; burst(e.x, e.y, e.col, 22, 260);
            if (Math.hypot(p.x - e.x, p.y - e.y) < 82 && p.inv <= 0) hurtPlayer();
            G.rings.push({ x: e.x, y: e.y, r: 0, max: 82, t: 0 });
          }
        } else {
          moveEnemyAI(e, dt, ex, ey, ed);
          if (ed < 105) e.fuse = 0.85;
        }
      } else {
        moveEnemyAI(e, dt, ex, ey, ed);
      }
    }
    updateDog(dt);

    /* balas */
    for (i = 0; i < G.bullets.length; i++) {
      var b = G.bullets[i];
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (b.x < -30 || b.x > W + 30 || b.y < -30 || b.y > H + 30) b.life = 0;
      if (b.life <= 0) continue;
      for (j = 0; j < G.en.length; j++) {
        var f = G.en[j];
        if (f.dead || b.hit.indexOf(f) !== -1) continue;
        if (Math.hypot(f.x - b.x, f.y - b.y) < f.r + (b.water ? 9 : 4)) {
          b.hit.push(f); b.hp--;
          f.hp -= b.dmg; f.hitT = 0.08;
          burst(b.x, b.y, b.water ? '#dffcff' : FG, b.water ? 5 : 2, b.water ? 180 : 120);
          if (f.hp <= 0) kill(f);
          if (b.hp <= 0) { b.life = 0; break; }
        }
      }
    }
    G.bullets = G.bullets.filter(function (q) { return q.life > 0; });

    /* Projéteis de bosses: lentos, visíveis e evitáveis. */
    for (i = 0; i < G.enemyShots.length; i++) {
      var es = G.enemyShots[i]; es.x += es.vx * dt; es.y += es.vy * dt; es.life -= dt;
      if (p.inv <= 0 && Math.hypot(es.x - p.x, es.y - p.y) < es.r + p.r) { es.life = 0; hurtPlayer(); }
    }
    G.enemyShots = G.enemyShots.filter(function (q) { return q.life > 0 && q.x > -30 && q.x < W + 30 && q.y > -30 && q.y < H + 30; });

    /* choque com o jogador */
    if (p.inv <= 0) {
      for (i = 0; i < G.en.length; i++) {
        var h = G.en[i];
        if (!h.dead && (h.stun || 0) <= 0 && Math.hypot(h.x - p.x, h.y - p.y) < p.r + h.r - 2) { hurtPlayer(); break; }
      }
    }
    G.en = G.en.filter(function (q) { return !q.dead; });
    if (G.state !== 'play') return;

    /* gemas */
    for (i = 0; i < G.gems.length; i++) {
      var g = G.gems[i], gx = p.x - g.x, gy = p.y - g.y, gd = Math.hypot(gx, gy) || 1;
      g.rot += dt * 3;
      if (gd < st.magnet) { var pull = 120 + (st.magnet - gd) * 5; g.x += gx / gd * pull * dt; g.y += gy / gd * pull * dt; }
      if (gd < p.r + 9) {
        g.got = true; G.xp += g.v; sfx('gem');
        while (G.xp >= G.need) {
          G.xp -= G.need;
          if (G.level < 40) { G.level++; G.need = Math.round(G.need * 1.22 + 2); G.pending++; if (G.level % 10 === 0) spawnBoss(G.level);
                    p.hp = Math.min(p.max, p.hp + 1);
          } else { G.xp = 0; }
          say(p.x, p.y - 22, 'NÍVEL ' + G.level);
          sfx('level');
        }
      }
    }
    G.gems = G.gems.filter(function (q) { return !q.got; });

    updateFx(dt);
    if (G.pending > 0 && G.state === 'play') openChoose();
  }

  /* ---------- desenho ---------- */
  function hex(x, y, r, rot) {
    ctx.beginPath();
    for (var i = 0; i < 6; i++) {
      var a = rot + i * Math.PI / 3;
      if (i) ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); else ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    ctx.closePath();
  }

  function drawDog() {
    if (!G.dog) return;
    var dog = G.dog, p = G.p, target = dog.target, wag = Math.sin(T * 9) * 2;
    var angle = target && !target.dead ? Math.atan2(target.y - dog.y, target.x - dog.x) : 0;
    ctx.save();
    ctx.translate(dog.x, dog.y);
    ctx.rotate(angle);
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = BG;
    ctx.beginPath(); ctx.arc(0, 9, 14, 0, 6.283); ctx.fill();
    ctx.globalAlpha = 1;

    ctx.lineCap = 'round';
    ctx.strokeStyle = p.col;
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-13, -2); ctx.quadraticCurveTo(-20, -8 + wag, -18, -10 + wag); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-9, 3); ctx.lineTo(-10, 8);
    ctx.moveTo(-2, 4); ctx.lineTo(-2, 8);
    ctx.moveTo(6, 3); ctx.lineTo(7, 8);
    ctx.stroke();

    ctx.fillStyle = p.col;
    ctx.strokeStyle = FG;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-14, -5); ctx.quadraticCurveTo(-14, -9, -10, -9);
    ctx.lineTo(3, -9); ctx.quadraticCurveTo(7, -9, 7, -5);
    ctx.lineTo(7, 5); ctx.quadraticCurveTo(7, 8, 3, 8);
    ctx.lineTo(-10, 8); ctx.quadraticCurveTo(-14, 8, -14, 4);
    ctx.closePath(); ctx.fill(); ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(5, -5); ctx.quadraticCurveTo(3, -11, 9, -12);
    ctx.quadraticCurveTo(12, -12, 12, -8); ctx.quadraticCurveTo(18, -8, 18, -2);
    ctx.quadraticCurveTo(18, 5, 11, 5); ctx.quadraticCurveTo(5, 4, 5, -1);
    ctx.closePath(); ctx.fill(); ctx.stroke();

    ctx.strokeStyle = HOT;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(5, 3); ctx.lineTo(5, 7); ctx.stroke();
    ctx.fillStyle = BG;
    ctx.beginPath(); ctx.arc(12, -4, 1.4, 0, 6.283); ctx.fill();
    ctx.beginPath(); ctx.arc(19, -1, 1.5, 0, 6.283); ctx.fill();
    ctx.fillStyle = FG;
    ctx.beginPath(); ctx.arc(12.4, -4.5, 0.45, 0, 6.283); ctx.fill();
    ctx.restore();
  }

  function draw() {
    var i, a;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);
    ctx.save();
    if (G && G.shake > 0 && !reduce) ctx.translate(rnd(-G.shake, G.shake), rnd(-G.shake, G.shake));

    /* grelha */
    ctx.strokeStyle = GRID; ctx.lineWidth = 1;
    var off = (T * 12) % 40;
    ctx.beginPath();
    for (var gx = -40 + off; gx < W + 40; gx += 40) { ctx.moveTo(gx, 0); ctx.lineTo(gx, H); }
    for (var gy = -40 + off; gy < H + 40; gy += 40) { ctx.moveTo(0, gy); ctx.lineTo(W, gy); }
    ctx.stroke();

    if (!G) { ctx.restore(); return; }
    var p = G.p;

    /* anéis */
    for (i = 0; i < G.rings.length; i++) {
      a = G.rings[i];
      ctx.globalAlpha = Math.max(0, 1 - a.t / 0.45);
      ctx.strokeStyle = p.col; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(a.x, a.y, a.r, 0, 6.283); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    /* gemas */
    ctx.fillStyle = GEM;
    for (i = 0; i < G.gems.length; i++) {
      a = G.gems[i];
      var gs = a.v > 1 ? 8 : 6;
      ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(a.rot);
      ctx.beginPath(); ctx.moveTo(0, -gs); ctx.lineTo(gs * 0.7, 0); ctx.lineTo(0, gs); ctx.lineTo(-gs * 0.7, 0); ctx.closePath(); ctx.fill();
      ctx.restore();
    }

    /* inimigos */
    for (i = 0; i < G.en.length; i++) {
      a = G.en[i];
      ctx.fillStyle = a.hitT > 0 ? FG : a.col;
      if (a.k === 'basic' || a.k === 'explosive') {
        ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(a.rot);
        ctx.fillRect(-a.r * 0.85, -a.r * 0.85, a.r * 1.7, a.r * 1.7);
        ctx.restore();
      } else if (a.k === 'pursuer') {
        var ang = Math.atan2(p.y - a.y, p.x - a.x);
        ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(ang);
        ctx.beginPath(); ctx.moveTo(a.r * 1.3, 0); ctx.lineTo(-a.r, a.r * 0.9); ctx.lineTo(-a.r, -a.r * 0.9); ctx.closePath(); ctx.fill();
        ctx.restore();
      } else if (a.k === 'shooter') {
        var aim = Math.atan2(p.y - a.y, p.x - a.x);
        ctx.beginPath(); ctx.arc(a.x, a.y, a.r, 0, 6.283); ctx.fill();
        ctx.strokeStyle = FG; ctx.lineWidth = 2; ctx.stroke();
        ctx.strokeStyle = BG; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(a.x + Math.cos(aim) * a.r, a.y + Math.sin(aim) * a.r); ctx.stroke();
      } else if (a.k === 'boss') {
        hex(a.x, a.y, a.r, a.rot); ctx.fill();
        ctx.strokeStyle = FG; ctx.lineWidth = 3; ctx.stroke();
        if (a.windup > 0) {
          ctx.strokeStyle = 'rgba(255,77,141,0.8)'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(a.targetX, a.targetY); ctx.stroke();
          ctx.beginPath(); ctx.arc(a.targetX, a.targetY, 14 + (0.8 - a.windup) * 45, 0, 6.283); ctx.stroke();
        }
      } else if (a.k === 'brute') {
        hex(a.x, a.y, a.r, a.rot); ctx.fill();
        ctx.strokeStyle = FG; ctx.lineWidth = 2; ctx.stroke();
      } else {
        hex(a.x, a.y, a.r, a.rot); ctx.fill();
        ctx.strokeStyle = BG; ctx.lineWidth = 3; ctx.stroke();
        ctx.strokeStyle = FG; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(a.x, a.y, a.r * 0.5, -Math.PI / 2, -Math.PI / 2 + 6.283 * Math.max(0, a.hp) / a.max); ctx.stroke();
      }
    }
    drawDog();

    for (i = 0; i < G.shocks.length; i++) {
      a = G.shocks[i];
      var sx = a.x2 - a.x1, sy = a.y2 - a.y1, length = Math.hypot(sx, sy) || 1;
      var steps = Math.max(2, Math.ceil(length / 24)), px = -sy / length, py = sx / length;
      ctx.save();
      ctx.globalAlpha = Math.max(0, a.life / a.max);
      ctx.strokeStyle = '#c5fff4'; ctx.lineWidth = 3; ctx.shadowColor = '#5eead4'; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.moveTo(a.x1, a.y1);
      for (var si = 1; si < steps; si++) {
        var along = si / steps, jitter = Math.sin(T * 70 + i * 11 + si * 17) * 7;
        ctx.lineTo(a.x1 + sx * along + px * jitter, a.y1 + sy * along + py * jitter);
      }
      ctx.lineTo(a.x2, a.y2); ctx.stroke();
      ctx.restore();
    }

    /* Avisos de explosão, barra de vida do boss e projéteis inimigos. */
    for (i = 0; i < G.en.length; i++) {
      a = G.en[i];
      if (a.k === 'explosive' && a.fuse > 0) {
        ctx.strokeStyle = '#ffe066'; ctx.lineWidth = 2 + Math.sin(T * 24) * 1.5;
        ctx.beginPath(); ctx.arc(a.x, a.y, 82, 0, 6.283); ctx.stroke();
      }
    }
    var boss = G.en.find(function (e) { return e.k === 'boss'; });
    if (boss) {
      var bw = Math.min(300, W - 40), bx = (W - bw) / 2;
      ctx.fillStyle = '#0d0b1a'; ctx.fillRect(bx, 66, bw, 12);
      ctx.fillStyle = '#ff3366'; ctx.fillRect(bx, 66, bw * clamp(boss.hp / boss.max, 0, 1), 12);
      ctx.strokeStyle = FG; ctx.lineWidth = 1; ctx.strokeRect(bx, 66, bw, 12);
      ctx.font = '500 11px "DM Mono", ui-monospace, monospace'; ctx.textAlign = 'center'; ctx.fillStyle = FG; ctx.fillText('BOSS', W / 2, 61);
    }
    for (i = 0; i < G.enemyShots.length; i++) {
      a = G.enemyShots[i]; ctx.fillStyle = a.col || '#ff3366'; ctx.beginPath(); ctx.arc(a.x, a.y, a.r, 0, 6.283); ctx.fill();
    }

    /* balas */
    ctx.fillStyle = p.col;
    for (i = 0; i < G.bullets.length; i++) {
      a = G.bullets[i];
      if (a.water) {
        var wa = Math.atan2(a.vy, a.vx), wx = Math.cos(wa), wy = Math.sin(wa);
        ctx.save(); ctx.globalAlpha = Math.min(1, a.life * 3); ctx.lineCap = 'round';
        ctx.strokeStyle = '#35d0e0'; ctx.lineWidth = 14;
        ctx.beginPath(); ctx.moveTo(a.x - wx * 26, a.y - wy * 26); ctx.lineTo(a.x + wx * 8, a.y + wy * 8); ctx.stroke();
        ctx.strokeStyle = '#dffcff'; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(a.x - wx * 23, a.y - wy * 23); ctx.lineTo(a.x + wx * 5, a.y + wy * 5); ctx.stroke();
        ctx.restore();
      } else {
        ctx.fillStyle = a.barrage ? '#b8f05a' : p.col;
        ctx.beginPath(); ctx.arc(a.x, a.y, 4, 0, 6.283); ctx.fill();
      }
    }

    /* partículas */
    for (i = 0; i < G.parts.length; i++) {
      a = G.parts[i];
      ctx.globalAlpha = Math.max(0, a.life / a.max);
      ctx.fillStyle = a.c; ctx.fillRect(a.x - a.s / 2, a.y - a.s / 2, a.s, a.s);
    }
    ctx.globalAlpha = 1;

    /* Drones aliados: orbitais e indestrutíveis. */
    for (i = 0; i < G.st.lv.drones; i++) {
      var orbit = T * 1.8 + i * 6.283 / G.st.lv.drones;
      var dxr = p.x + Math.cos(orbit) * 38, dyr = p.y + Math.sin(orbit) * 38;
      ctx.fillStyle = '#ffe066'; ctx.strokeStyle = FG; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(dxr, dyr, 7, 0, 6.283); ctx.fill(); ctx.stroke();
    }

    if (G.shield > 0) {
      ctx.save();
      ctx.globalAlpha = 0.55 + Math.sin(T * 8) * 0.15;
      ctx.strokeStyle = p.col; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r + 9, 0, 6.283); ctx.stroke();
      ctx.restore();
    }

    /* jogador */
    if (G.state !== 'over' && !(p.inv > 0 && Math.floor(T * 14) % 2 === 0 && G.state === 'play')) {
      ctx.save();
      ctx.shadowColor = p.col; ctx.shadowBlur = legacyMode ? 0 : 16;
      ctx.fillStyle = p.col;
      var skin = SKINS[colorIdx] || SKINS[0];
      if (skin.shape === 'diamond') {
        ctx.beginPath(); ctx.moveTo(p.x, p.y-p.r*1.35); ctx.lineTo(p.x+p.r, p.y); ctx.lineTo(p.x, p.y+p.r*1.35); ctx.lineTo(p.x-p.r, p.y); ctx.closePath(); ctx.fill();
      } else if (skin.shape === 'octagon') {
        ctx.beginPath(); for (var si=0;si<8;si++){var sa=-Math.PI/2+si*Math.PI/4;if(!si)ctx.moveTo(p.x+Math.cos(sa)*p.r,p.y+Math.sin(sa)*p.r);else ctx.lineTo(p.x+Math.cos(sa)*p.r,p.y+Math.sin(sa)*p.r);} ctx.closePath(); ctx.fill();
      } else if (skin.shape === 'square') {
        ctx.fillRect(p.x-p.r, p.y-p.r, p.r*2, p.r*2);
      } else if (skin.shape === 'triangle') {
        ctx.beginPath(); ctx.moveTo(p.x, p.y-p.r*1.25); ctx.lineTo(p.x+p.r*1.1, p.y+p.r); ctx.lineTo(p.x-p.r*1.1, p.y+p.r); ctx.closePath(); ctx.fill();
      } else if (skin.shape === 'star') {
        ctx.beginPath();
        for (var si = 0; si < 10; si++) {
         var sa = -Math.PI / 2 + si * Math.PI / 5;
         var sr = p.r * (si % 2 === 0 ? 1.35 : 0.62);
         if (!si) ctx.moveTo(p.x + Math.cos(sa) * sr, p.y + Math.sin(sa) * sr);
         else ctx.lineTo(p.x + Math.cos(sa) * sr, p.y + Math.sin(sa) * sr);
        }
        ctx.closePath(); ctx.fill();
      } else {
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
      }
      ctx.shadowBlur = 0;
      ctx.strokeStyle = p.col; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(p.x + Math.cos(p.ang) * p.r * 0.6, p.y + Math.sin(p.ang) * p.r * 0.6); ctx.lineTo(p.x + Math.cos(p.ang) * (p.r + 8), p.y + Math.sin(p.ang) * (p.r + 8)); ctx.stroke();
      var px = -Math.sin(p.ang), py = Math.cos(p.ang);
      ctx.fillStyle = BG;
      ctx.fillRect(p.x + Math.cos(p.ang) * 3 + px * 4 - 1.5, p.y + Math.sin(p.ang) * 3 + py * 4 - 1.5, 3, 3);
      ctx.fillRect(p.x + Math.cos(p.ang) * 3 - px * 4 - 1.5, p.y + Math.sin(p.ang) * 3 - py * 4 - 1.5, 3, 3);
      ctx.restore();
    }

    /* textos flutuantes */
    ctx.font = '500 13px "DM Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (i = 0; i < G.texts.length; i++) {
      a = G.texts[i];
      ctx.globalAlpha = Math.max(0, a.life);
      ctx.fillStyle = GEM; ctx.fillText(a.s, a.x, a.y);
    }
    ctx.globalAlpha = 1;

    /* joystick de toque */
    if (ptr.down && ptr.rel && G.state === 'play') {
      var jx = ptr.x - ptr.ox, jy = ptr.y - ptr.oy, jd = Math.hypot(jx, jy), jm = Math.min(jd, 50);
      var kx = jd ? ptr.ox + jx / jd * jm : ptr.ox, ky = jd ? ptr.oy + jy / jd * jm : ptr.oy;
      ctx.strokeStyle = 'rgba(241,238,252,0.3)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(ptr.ox, ptr.oy, 50, 0, 6.283); ctx.stroke();
      ctx.fillStyle = 'rgba(241,238,252,0.35)';
      ctx.beginPath(); ctx.arc(kx, ky, 16, 0, 6.283); ctx.fill();
    }

    ctx.restore();

    /* flash de dano */
    if (G.flash > 0) { ctx.fillStyle = 'rgba(255,77,141,' + (G.flash * 0.6) + ')'; ctx.fillRect(0, 0, W, H); }

    /* HUD */
    if (G.state !== 'start') {
      ctx.fillStyle = '#0d0b1a'; ctx.fillRect(0, 0, W, 7);
      ctx.fillStyle = p.col; ctx.fillRect(0, 0, W * clamp(G.xp / G.need, 0, 1), 7);
      for (i = 0; i < p.max; i++) {
        var hx = 14 + i * 20, hy = 20;
        if (i < p.hp) { ctx.fillStyle = HOT; ctx.fillRect(hx, hy, 14, 14); }
        else { ctx.strokeStyle = HOT; ctx.lineWidth = 2; ctx.strokeRect(hx + 1, hy + 1, 12, 12); }
      }
      ctx.font = '500 13px "DM Mono", ui-monospace, monospace';
      ctx.textAlign = 'left'; ctx.fillStyle = MUTED;
      ctx.fillText('NÍVEL ' + G.level, 14, 52);
      ctx.textAlign = 'right'; ctx.fillStyle = FG;
      var mm = Math.floor(G.t / 60), ss = Math.floor(G.t % 60);
      ctx.fillText(mm + ':' + (ss < 10 ? '0' : '') + ss, W - 14, 30);
      ctx.fillStyle = MUTED; ctx.fillText(score() + ' pts', W - 14, 52);
    }
  }

  /* ---------- arranque ---------- */
  var last = performance.now();
  function frame(now) {
    if (legacyMode && now - last < 32) { requestAnimationFrame(frame); return; }
    var dt = Math.min(0.033, (now - last) / 1000);
    last = now; T += dt;
    update(dt); draw();
    requestAnimationFrame(frame);
  }

  resize();
  if (window.ResizeObserver) new ResizeObserver(resize).observe(stage); else window.addEventListener('resize', resize);
  newGame(); G.state = 'start';
  renderSkins(); setColor(colorIdx); updMute();
  $('best').textContent = best;
  show('ovStart');
  requestAnimationFrame(frame);
})();
