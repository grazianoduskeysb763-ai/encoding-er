/**
 * 编码急诊室 —— 游戏逻辑。
 *
 * 没有框架、没有构建：数据由 data.js 提供（预先用真实编码生成的字节与 4 种解码预览）。
 * 这里只负责节奏、计分、反馈。
 */

(() => {
  const DATA = window.ER_DATA;
  const $ = (id) => document.getElementById(id);

  const RUN_MS = 60_000;          // 一局总时长
  const LIVES = 3;
  const BASE = 100;               // 每题基础分
  const MAX_COMBO = 10;           // 倍率封顶的连击数

  const RANKS = [
    [3501, '传说级：人肉 iconv'],
    [2201, '编码之神'],
    [1201, '主治医师'],
    [501, '住院医师'],
    [0, '实习医生'],
  ];

  const state = {
    playing: false,
    score: 0,
    lives: LIVES,
    combo: 0,
    bestCombo: 0,
    saved: 0,
    round: 0,
    locked: false,
    runDeadline: 0,
    roundDeadline: 0,
    roundMs: 0,
    deck: [],
    current: null,
    muted: localStorage.getItem('er-muted') === '1',
    raf: 0,
  };

  // ---------------------------------------------------------------- 音效
  let audio = null;
  function beep(freq, duration, type = 'square', gain = 0.03) {
    if (state.muted) return;
    try {
      audio ??= new (window.AudioContext || window.webkitAudioContext)();
      const osc = audio.createOscillator();
      const vol = audio.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      vol.gain.value = gain;
      osc.connect(vol).connect(audio.destination);
      const t = audio.currentTime;
      vol.gain.setValueAtTime(gain, t);
      vol.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      osc.start(t);
      osc.stop(t + duration);
    } catch {
      /* 静音环境无所谓 */
    }
  }

  function setMuted(muted) {
    state.muted = muted;
    localStorage.setItem('er-muted', muted ? '1' : '0');
    $('mute').textContent = muted ? '🔇' : '🔊';
  }

  // ---------------------------------------------------------------- 工具
  function shuffle(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function refillDeck() {
    state.deck = shuffle(DATA.items.map((_, i) => i));
  }

  function nextQuestion() {
    if (state.deck.length === 0) refillDeck();
    return DATA.items[state.deck.pop()];
  }

  function roundDuration(round) {
    return Math.max(2600, 5200 - round * 130);
  }

  // ---------------------------------------------------------------- 渲染
  function showScreen(name) {
    for (const el of document.querySelectorAll('.screen')) el.classList.remove('on');
    $(`screen-${name}`).classList.add('on');
  }

  function updateHud() {
    $('score').textContent = state.score;
    $('lives').textContent = '♥'.repeat(Math.max(0, state.lives)) + '♡'.repeat(Math.max(0, LIVES - state.lives));
    const mult = 1 + Math.min(state.combo, MAX_COMBO) * 0.1;
    const comboEl = $('combo');
    comboEl.textContent = `×${mult.toFixed(1)}`;
    comboEl.classList.toggle('on', state.combo >= 2);
  }

  function flash(symbol, ok) {
    const el = $('flash');
    el.textContent = symbol;
    el.className = `flash ${ok ? 'ok' : 'bad'}`;
    void el.offsetWidth;
    el.classList.add('show');
  }

  function renderQuestion(item) {
    state.current = item;
    state.round += 1;
    state.roundMs = roundDuration(state.round);
    state.roundDeadline = performance.now() + state.roundMs;
    state.locked = false;

    $('caseTag').textContent = `病历 #${state.round}`;
    $('garbled').textContent = item.garbled;

    const options = shuffle(item.options);
    const box = $('options');
    box.innerHTML = '';
    options.forEach((opt, index) => {
      const button = document.createElement('button');
      button.className = 'opt';
      button.type = 'button';
      button.dataset.correct = opt.correct ? '1' : '0';
      const enc = document.createElement('div');
      enc.className = 'enc';
      enc.innerHTML = `<b>${index + 1}</b><span>按 ${opt.label} 读取</span>`;
      const pv = document.createElement('div');
      pv.className = 'pv';
      pv.textContent = opt.preview || '（无法解码）';
      button.append(enc, pv);
      button.addEventListener('click', () => answer(button, opt));
      box.appendChild(button);
    });
  }

  // ---------------------------------------------------------------- 判定
  function answer(button, opt) {
    if (state.locked || !state.playing) return;
    state.locked = true;
    const now = performance.now();
    const remaining = Math.max(0, state.roundDeadline - now);
    const speedBonus = Math.round((remaining / state.roundMs) * 50);

    const buttons = [...document.querySelectorAll('.opt')];
    const isRight = opt.correct;

    if (isRight) {
      state.saved += 1;
      state.combo += 1;
      state.bestCombo = Math.max(state.bestCombo, state.combo);
      const mult = 1 + Math.min(state.combo, MAX_COMBO) * 0.1;
      state.score += Math.round((BASE + speedBonus) * mult);
      button.classList.add('correct');
      for (const b of buttons) if (b !== button) b.classList.add('dim');
      flash('✓', true);
      beep(720, 0.09, 'triangle', 0.05);
      setTimeout(() => beep(1080, 0.08, 'triangle', 0.04), 60);
      updateHud();
      setTimeout(nextRound, 380);
      return;
    }

    state.lives -= 1;
    state.combo = 0;
    button.classList.add('wrong');
    for (const b of buttons) {
      if (b.dataset.correct === '1') b.classList.add('correct');
      else if (b !== button) b.classList.add('dim');
    }
    flash('✗', false);
    beep(180, 0.18, 'sawtooth', 0.05);
    updateHud();
    setTimeout(() => {
      if (state.lives <= 0) endRun();
      else nextRound();
    }, 950);
  }

  function timeout() {
    if (state.locked) return;
    state.locked = true;
    state.lives -= 1;
    state.combo = 0;
    for (const b of document.querySelectorAll('.opt')) {
      if (b.dataset.correct === '1') b.classList.add('correct');
      else b.classList.add('dim');
    }
    flash('⏱', false);
    beep(140, 0.25, 'sawtooth', 0.05);
    updateHud();
    setTimeout(() => {
      if (state.lives <= 0) endRun();
      else nextRound();
    }, 950);
  }

  function nextRound() {
    if (!state.playing) return;
    renderQuestion(nextQuestion());
  }

  // ---------------------------------------------------------------- 主循环
  function tick() {
    if (!state.playing) return;
    const now = performance.now();

    const runLeft = state.runDeadline - now;
    $('time').textContent = `${Math.max(0, runLeft / 1000).toFixed(1)}s`;
    if (runLeft <= 0) {
      endRun();
      return;
    }

    const roundLeft = state.roundDeadline - now;
    const ratio = Math.max(0, Math.min(1, roundLeft / state.roundMs));
    const bar = $('timebar');
    bar.style.transform = `scaleX(${ratio})`;
    bar.style.background = ratio < 0.3
      ? 'linear-gradient(90deg,#ff5f5f,#ffc857)'
      : 'linear-gradient(90deg,#3ddc97,#59d8ff)';

    if (roundLeft <= 0) timeout();
    state.raf = requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------- 生命周期
  function startRun() {
    Object.assign(state, {
      playing: true,
      score: 0,
      lives: LIVES,
      combo: 0,
      bestCombo: 0,
      saved: 0,
      round: 0,
      locked: false,
      runDeadline: performance.now() + RUN_MS,
    });
    refillDeck();
    updateHud();
    showScreen('play');
    renderQuestion(nextQuestion());
    cancelAnimationFrame(state.raf);
    state.raf = requestAnimationFrame(tick);
  }

  function endRun() {
    if (!state.playing) return;
    state.playing = false;
    cancelAnimationFrame(state.raf);
    const best = Math.max(Number(localStorage.getItem('er-best') || 0), state.score);
    localStorage.setItem('er-best', String(best));
    $('finalScore').textContent = state.score;
    $('finalRank').textContent = (RANKS.find(([min]) => state.score >= min) ?? RANKS.at(-1))[1];
    $('savedCount').textContent = state.saved;
    $('bestCombo').textContent = state.bestCombo;
    $('bestScore').textContent = best;
    showScreen('over');
  }

  async function share() {
    const rank = (RANKS.find(([min]) => state.score >= min) ?? RANKS.at(-1))[1];
    const text = `我在《编码急诊室》60 秒救回 ${state.saved} 份乱码文件，得分 ${state.score}，称号「${rank}」。\n`
      + `一段乱码四种读法，只有一种是人话，你能救回几份？ ${location.origin}${location.pathname}`;
    try {
      await navigator.clipboard.writeText(text);
      $('share').textContent = '已复制，去粘贴吧';
      setTimeout(() => { $('share').textContent = '复制成绩去炫耀'; }, 1600);
    } catch {
      window.prompt('复制这段成绩：', text);
    }
  }

  // ---------------------------------------------------------------- 绑定
  $('start').addEventListener('click', startRun);
  $('again').addEventListener('click', startRun);
  $('share').addEventListener('click', share);
  $('mute').addEventListener('click', () => setMuted(!state.muted));

  document.addEventListener('keydown', (event) => {
    if (!state.playing) {
      if (event.key === 'Enter' && !$('screen-play').classList.contains('on')) startRun();
      return;
    }
    const index = Number(event.key);
    if (index >= 1 && index <= 4) {
      const buttons = document.querySelectorAll('.opt');
      buttons[index - 1]?.click();
    }
  });

  // ---------------------------------------------------------------- 启动
  setMuted(state.muted);
  if (!DATA || !Array.isArray(DATA.items) || DATA.items.length === 0) {
    document.body.innerHTML = '<p style="padding:40px;font-family:monospace">题库加载失败：data.js 缺失或为空。</p>';
    return;
  }

  const mode = new URLSearchParams(location.search).get('demo');
  if (mode === '1') startRun();
  if (mode === 'end') {
    state.score = 1840; state.saved = 14; state.bestCombo = 6;
    state.playing = true;
    endRun();
  }
})();
