/* =========================================================
   KittyPlanner — script.js
   Production-quality · Clean Architecture · v1.0.0
   =========================================================
   Modules:
   - StorageManager     — versioned localStorage with migration
   - StateManager       — reactive state with auto-save
   - ThemeManager       — 8 themes with smooth transitions
   - NotificationManager— abstraction layer (Web + Capacitor/Electron ready)
   - AnimationManager   — confetti, micro-interactions
   - UIManager          — DOM rendering & updates
   - DragManager        — drag-and-drop reordering
   - SearchManager      — instant search
   - ImportExportManager— JSON backup/restore
   - SchedulerManager   — daily reset, reminder scheduling
   - App                — bootstrap & wiring
   ========================================================= */

'use strict';

/* =========================================================
   STORAGE MANAGER
   ========================================================= */
const StorageManager = (() => {
  const SCHEMA_VERSION = 3;
  const KEY = 'kittyplanner_v3';
  const BACKUP_KEY = 'kittyplanner_backup';

  function getDefault() {
    const today = getTodayKey();
    return {
      version: SCHEMA_VERSION,
      createdAt: Date.now(),
      settings: {
        theme: 'apple',
        use24h: false,
        animations: true,
        notifications: false,
        sound: true,
      },
      namaz: {
        prayers: ['Fajr', 'Zuhr', 'Asr', 'Maghrib', 'Isha'],
        icons:   ['🌅', '☀️', '🌤️', '🌇', '🌙'],
        done:    { [today]: [] },
      },
      tilawat: {
        done: {},
        streak: 0,
        lastDate: null,
      },
      tasks: [],
      categories: [
        { id: 'work',    name: 'Work',    color: '#4d9fff' },
        { id: 'personal',name: 'Personal',color: '#ff6b9d' },
        { id: 'study',   name: 'Study',   color: '#a78bfa' },
        { id: 'health',  name: 'Health',  color: '#34c759' },
      ],
      habits: [
        { id: 'workout',  name: 'Workout',   emoji: '💪', done: {} },
        { id: 'study',    name: 'Study',     emoji: '📚', done: {} },
        { id: 'games',    name: 'Games',     emoji: '🎮', done: {} },
        { id: 'movies',   name: 'Movies',    emoji: '🎬', done: {} },
        { id: 'webseries',name: 'Web Series',emoji: '📺', done: {} },
        { id: 'random',   name: 'Random',    emoji: '🎯', done: {} },
      ],
      history: {},
      cardOrder: ['namaz', 'tilawat', 'workout', 'study', 'tasks', 'habits'],
      onboardingDone: false,
    };
  }

  function getTodayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return getDefault();
      const parsed = JSON.parse(raw);
      return migrate(parsed);
    } catch(e) {
      console.warn('StorageManager: corrupt data, attempting backup restore', e);
      try {
        const bk = localStorage.getItem(BACKUP_KEY);
        if (bk) return migrate(JSON.parse(bk));
      } catch(_) {}
      return getDefault();
    }
  }

  function migrate(data) {
    if (!data || typeof data !== 'object') return getDefault();
    const def = getDefault();
    // Deep merge with defaults for resilience
    const merged = deepMerge(def, data);
    merged.version = SCHEMA_VERSION;
    return merged;
  }

  function deepMerge(target, source) {
    const out = Object.assign({}, target);
    for (const key of Object.keys(source)) {
      if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
        out[key] = deepMerge(target[key] || {}, source[key]);
      } else if (source[key] !== undefined) {
        out[key] = source[key];
      }
    }
    return out;
  }

  let _saveTimer = null;
  function save(data) {
    clearTimeout(_saveTimer);
    _saveTimer = setTimeout(() => {
      try {
        const str = JSON.stringify(data);
        localStorage.setItem(KEY, str);
        // Rolling backup every 5 minutes
        const last = parseInt(localStorage.getItem('kp_last_backup') || '0');
        if (Date.now() - last > 300000) {
          localStorage.setItem(BACKUP_KEY, str);
          localStorage.setItem('kp_last_backup', Date.now());
        }
      } catch(e) {
        console.error('StorageManager: save failed', e);
      }
    }, 200);
  }

  function clear() {
    localStorage.removeItem(KEY);
    localStorage.removeItem(BACKUP_KEY);
    localStorage.removeItem('kp_last_backup');
  }

  return { load, save, clear, getDefault, getTodayKey };
})();

/* =========================================================
   STATE MANAGER
   ========================================================= */
const StateManager = (() => {
  let _state = null;
  const _listeners = new Map();

  function init() {
    _state = StorageManager.load();
    _runDailyReset();
  }

  function get(path) {
    if (!path) return _state;
    return path.split('.').reduce((o, k) => (o && o[k] !== undefined ? o[k] : undefined), _state);
  }

  function set(path, value) {
    const keys = path.split('.');
    const last = keys.pop();
    const target = keys.reduce((o, k) => o[k], _state);
    if (target) {
      target[last] = value;
      StorageManager.save(_state);
      _emit(path);
    }
  }

  function update(fn) {
    fn(_state);
    StorageManager.save(_state);
    _emit('*');
  }

  function on(event, cb) {
    if (!_listeners.has(event)) _listeners.set(event, []);
    _listeners.get(event).push(cb);
  }

  function _emit(path) {
    (_listeners.get(path) || []).forEach(cb => cb(_state));
    (_listeners.get('*') || []).forEach(cb => cb(_state));
  }

  function _runDailyReset() {
    const today = StorageManager.getTodayKey();
    // Ensure today's namaz entry exists
    if (!_state.namaz.done[today]) {
      _state.namaz.done[today] = [];
      StorageManager.save(_state);
    }
    // Tilawat streak check
    const last = _state.tilawat.lastDate;
    if (last) {
      const yesterday = getYesterdayKey();
      if (last === yesterday) {
        // streak continues — don't break
      } else if (last !== today) {
        // missed a day — but keep streak display, just won't increment
      }
    }
    // Auto daily task reset for tasks marked as recurring
    _state.tasks.forEach(t => {
      if (t.recurring && t.lastDone !== today) {
        t.done = false;
      }
    });
  }

  function getYesterdayKey() {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }

  return { init, get, set, update, on };
})();

/* =========================================================
   NOTIFICATION MANAGER (Abstraction Layer)
   — Plug Capacitor/Electron APIs here
   ========================================================= */
const NotificationManager = (() => {
  // Platform detection
  const platform = (() => {
    if (typeof window.Capacitor !== 'undefined') return 'capacitor';
    if (typeof window.electron !== 'undefined') return 'electron';
    return 'web';
  })();

  let _permission = 'default';

  async function requestPermission() {
    if (platform === 'capacitor') {
      // const { LocalNotifications } = Capacitor.Plugins;
      // const result = await LocalNotifications.requestPermissions();
      // _permission = result.display;
      return;
    }
    if (platform === 'electron') {
      // window.electron.notifications.requestPermission();
      return;
    }
    // Web Notifications API
    if ('Notification' in window) {
      _permission = await Notification.requestPermission();
    }
  }

  function schedule({ id, title, body, at }) {
    if (!StateManager.get('settings.notifications')) return;
    if (platform === 'capacitor') {
      // Capacitor Local Notifications
      // const { LocalNotifications } = Capacitor.Plugins;
      // LocalNotifications.schedule({ notifications: [{ id, title, body, schedule: { at } }] });
      return;
    }
    if (platform === 'electron') {
      // window.electron.notifications.schedule({ id, title, body, at });
      return;
    }
    // Web: use setTimeout (approximate, not persistent)
    const delay = new Date(at) - Date.now();
    if (delay > 0 && delay < 86400000) {
      setTimeout(() => {
        if (_permission === 'granted') {
          new Notification(title, { body, icon: 'favicon.ico' });
        }
      }, delay);
    }
  }

  function cancelAll() {
    if (platform === 'capacitor') {
      // LocalNotifications.cancelAll();
    }
  }

  function playSound(type = 'check') {
    if (!StateManager.get('settings.sound')) return;
    // Web Audio API — generated tones (no file dependency)
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      if (type === 'check') {
        osc.frequency.setValueAtTime(523.25, ctx.currentTime);      // C5
        osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.1); // E5
        gain.gain.setValueAtTime(0.18, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.35);
      } else if (type === 'complete') {
        [523.25, 659.25, 783.99].forEach((f, i) => {
          const o2 = ctx.createOscillator();
          const g2 = ctx.createGain();
          o2.connect(g2); g2.connect(ctx.destination);
          o2.frequency.value = f;
          o2.type = 'sine';
          g2.gain.setValueAtTime(0.15, ctx.currentTime + i * 0.12);
          g2.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.12 + 0.3);
          o2.start(ctx.currentTime + i * 0.12);
          o2.stop(ctx.currentTime + i * 0.12 + 0.3);
        });
      } else if (type === 'reminder') {
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.type = 'sine';
        gain.gain.setValueAtTime(0.2, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.5);
      }
    } catch(e) { /* AudioContext blocked on some browsers */ }
  }

  return { requestPermission, schedule, cancelAll, playSound, platform };
})();

/* =========================================================
   ANIMATION MANAGER
   ========================================================= */
const AnimationManager = (() => {
  let _canvas, _ctx, _particles = [], _animFrame;

  function init() {
    _canvas = document.getElementById('confetti-canvas');
    _ctx = _canvas.getContext('2d');
    window.addEventListener('resize', _resize);
    _resize();
  }

  function _resize() {
    if (!_canvas) return;
    _canvas.width = window.innerWidth;
    _canvas.height = window.innerHeight;
  }

  function celebrate(x, y) {
    if (!StateManager.get('settings.animations')) return;
    _resize();
    _canvas.style.opacity = '1';
    const colors = ['#ff6b9d','#4d9fff','#a78bfa','#34c759','#ffcc00','#ff9f0a'];
    for (let i = 0; i < 60; i++) {
      _particles.push({
        x: x || window.innerWidth / 2,
        y: y || window.innerHeight / 3,
        vx: (Math.random() - 0.5) * 12,
        vy: (Math.random() - 5) * 8,
        color: colors[Math.floor(Math.random() * colors.length)],
        size: Math.random() * 8 + 4,
        life: 1, decay: Math.random() * 0.02 + 0.012,
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.2,
        shape: Math.random() > 0.5 ? 'rect' : 'circle',
      });
    }
    cancelAnimationFrame(_animFrame);
    _animate();
  }

  function _animate() {
    _ctx.clearRect(0, 0, _canvas.width, _canvas.height);
    _particles = _particles.filter(p => p.life > 0);
    _particles.forEach(p => {
      p.x += p.vx; p.y += p.vy;
      p.vy += 0.3; p.vx *= 0.99;
      p.life -= p.decay;
      p.rotation += p.rotSpeed;
      _ctx.save();
      _ctx.globalAlpha = p.life;
      _ctx.translate(p.x, p.y);
      _ctx.rotate(p.rotation);
      _ctx.fillStyle = p.color;
      if (p.shape === 'rect') {
        _ctx.fillRect(-p.size/2, -p.size/4, p.size, p.size/2);
      } else {
        _ctx.beginPath();
        _ctx.arc(0, 0, p.size/2, 0, Math.PI*2);
        _ctx.fill();
      }
      _ctx.restore();
    });
    if (_particles.length > 0) {
      _animFrame = requestAnimationFrame(_animate);
    } else {
      _canvas.style.opacity = '0';
    }
  }

  function checkPulse(el) {
    if (!StateManager.get('settings.animations') || !el) return;
    el.style.animation = 'none';
    el.offsetHeight; // reflow
    el.style.animation = 'checkBounce 0.35s cubic-bezier(0.34, 1.56, 0.64, 1)';
  }

  function themeTransition(cb) {
    if (!StateManager.get('settings.animations')) { cb(); return; }
    document.body.style.transition = 'opacity 0.2s ease';
    document.body.style.opacity = '0';
    setTimeout(() => {
      cb();
      document.body.style.opacity = '1';
      setTimeout(() => { document.body.style.transition = ''; }, 300);
    }, 200);
  }

  return { init, celebrate, checkPulse, themeTransition };
})();

/* =========================================================
   THEME MANAGER
   ========================================================= */
const ThemeManager = (() => {
  const themes = [
    { id: 'apple',    name: '🍎 Apple',     colors: ['#ff6b9d','#ffffff','#f7f7f8'] },
    { id: 'black',    name: '⚫ OLED',       colors: ['#e0e0e0','#111111','#000000'] },
    { id: 'beige',    name: '📄 Paper',      colors: ['#c47b4a','#faf7f2','#f5f0e8'] },
    { id: 'midnight', name: '🌙 Midnight',   colors: ['#4d9fff','#111827','#0a0e1a'] },
    { id: 'forest',   name: '🌿 Forest',     colors: ['#4caf76','#182018','#0f1a10'] },
    { id: 'cyber',    name: '⚡ Cyber',      colors: ['#c040ff','#130020','#0a0010'] },
    { id: 'spider',   name: '🕷️ Spider',     colors: ['#e03030','#140000','#0a0000'] },
    { id: 'retro',    name: '📺 Retro',      colors: ['#ffcc00','#221800','#1a1200'] },
  ];

  function apply(themeId, animate = true) {
    const fn = () => {
      document.documentElement.setAttribute('data-theme', themeId);
      StateManager.set('settings.theme', themeId);
      document.querySelectorAll('.theme-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.theme === themeId);
      });
    };
    if (animate) AnimationManager.themeTransition(fn);
    else fn();
  }

  function renderGrid(container) {
    container.innerHTML = '';
    const current = StateManager.get('settings.theme');
    themes.forEach(t => {
      const btn = document.createElement('button');
      btn.className = 'theme-btn' + (t.id === current ? ' active' : '');
      btn.dataset.theme = t.id;
      btn.innerHTML = `
        <div class="theme-swatch" style="background: linear-gradient(135deg, ${t.colors[0]} 0%, ${t.colors[2]} 100%);"></div>
        <div class="theme-name">${t.name}</div>
      `;
      btn.addEventListener('click', () => apply(t.id));
      container.appendChild(btn);
    });
  }

  return { apply, renderGrid, themes };
})();

/* =========================================================
   SCHEDULER MANAGER
   ========================================================= */
const SchedulerManager = (() => {
  let _midnightTimer = null;

  function init() {
    _scheduleMidnightReset();
    _scheduleTaskReminders();
  }

  function _scheduleMidnightReset() {
    const now = new Date();
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    const delay = midnight - now;
    clearTimeout(_midnightTimer);
    _midnightTimer = setTimeout(() => {
      _doMidnightReset();
      _scheduleMidnightReset(); // reschedule for next day
    }, delay);
  }

  function _doMidnightReset() {
    const today = StorageManager.getTodayKey();
    StateManager.update(s => {
      // New day namaz entry
      if (!s.namaz.done[today]) s.namaz.done[today] = [];
      // Tilawat streak logic
      const yesterday = _getYesterdayKey();
      if (s.tilawat.done[yesterday]) {
        s.tilawat.streak = (s.tilawat.streak || 0) + 1;
      } else if (s.tilawat.lastDate && s.tilawat.lastDate !== yesterday) {
        // missed — reset streak
        s.tilawat.streak = 0;
      }
      // Recurring task reset
      s.tasks.forEach(t => { if (t.recurring) t.done = false; });
      // Clean old data (keep 30 days)
      const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - 30);
      Object.keys(s.namaz.done).forEach(k => {
        if (new Date(k) < cutoff) delete s.namaz.done[k];
      });
    });
    UIManager.renderAll();
    showToast('🌅 New day! Stay consistent!', 'success');
  }

  function _getYesterdayKey() {
    const d = new Date(); d.setDate(d.getDate() - 1);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }

  function _scheduleTaskReminders() {
    const tasks = StateManager.get('tasks') || [];
    tasks.forEach(t => {
      if (t.reminder && !t.done) {
        const today = new Date();
        const [h, m] = t.reminder.split(':');
        const at = new Date(today.getFullYear(), today.getMonth(), today.getDate(), +h, +m);
        if (at > Date.now()) {
          NotificationManager.schedule({ id: t.id, title: '📌 KittyPlanner', body: `Reminder: ${t.name}`, at });
        }
      }
    });
  }

  function reschedule() { _scheduleTaskReminders(); }

  return { init, reschedule };
})();

/* =========================================================
   IMPORT / EXPORT MANAGER
   ========================================================= */
const ImportExportManager = (() => {
  function exportData() {
    const data = StateManager.get();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const d = new Date();
    a.href = url;
    a.download = `kittyplanner-backup-${d.toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('✅ Exported successfully!', 'success');
  }

  function importData(file) {
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const parsed = JSON.parse(e.target.result);
        if (!parsed || typeof parsed !== 'object') throw new Error('Invalid format');
        StateManager.update(s => Object.assign(s, parsed));
        ThemeManager.apply(StateManager.get('settings.theme'), false);
        UIManager.renderAll();
        showToast('✅ Imported successfully!', 'success');
      } catch(err) {
        showToast('❌ Import failed: invalid file', 'error');
      }
    };
    reader.readAsText(file);
  }

  return { exportData, importData };
})();

/* =========================================================
   DRAG MANAGER
   ========================================================= */
const DragManager = (() => {
  let _dragging = null;
  let _dragOver = null;
  let _listSelector = '';
  let _dataKey = '';
  let _onReorder = null;

  function init(listEl, dataKey, onReorder) {
    _listSelector = listEl;
    _dataKey = dataKey;
    _onReorder = onReorder;
  }

  function makeDraggable(el, id) {
    el.setAttribute('draggable', true);
    el.addEventListener('dragstart', e => {
      _dragging = id;
      el.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
    });
    el.addEventListener('dragend', () => {
      el.classList.remove('dragging');
      document.querySelectorAll('.drag-over').forEach(x => x.classList.remove('drag-over'));
      _dragging = null;
    });
    el.addEventListener('dragover', e => {
      e.preventDefault();
      if (_dragging && _dragging !== id) {
        el.classList.add('drag-over');
        _dragOver = id;
      }
    });
    el.addEventListener('dragleave', () => { el.classList.remove('drag-over'); });
    el.addEventListener('drop', e => {
      e.preventDefault();
      el.classList.remove('drag-over');
      if (_dragging && _dragOver && _dragging !== _dragOver && _onReorder) {
        _onReorder(_dragging, _dragOver);
      }
    });
  }

  return { makeDraggable };
})();

/* =========================================================
   SEARCH MANAGER
   ========================================================= */
const SearchManager = (() => {
  let _active = false;
  let _query = '';

  function toggle() {
    _active = !_active;
    const wrap = document.getElementById('search-bar-wrap');
    const input = document.getElementById('search-input');
    wrap.classList.toggle('hidden', !_active);
    if (_active) { setTimeout(() => input.focus(), 100); }
    else { _query = ''; input.value = ''; UIManager.renderTasks(); }
  }

  function filter(query) {
    _query = query.toLowerCase();
    UIManager.renderTasks(_query);
  }

  return { toggle, filter };
})();

/* =========================================================
   TOAST UTILITY
   ========================================================= */
function showToast(msg, type = '') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast${type ? ' ' + type : ''}`;
  toast.textContent = msg;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3100);
}

/* =========================================================
   UI MANAGER
   ========================================================= */
const UIManager = (() => {

  // ── Clock & Greeting ───────────────────────────────────
  function startClock() {
    const clockEl = document.getElementById('live-clock');
    const greetEl = document.getElementById('greeting');
    const dateEl  = document.getElementById('header-date');

    function tick() {
      const now = new Date();
      const use24h = StateManager.get('settings.use24h');
      const h = now.getHours();
      const m = now.getMinutes();
      const s = now.getSeconds();

      if (use24h) {
        clockEl.textContent = `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
      } else {
        const ampm = h >= 12 ? 'PM' : 'AM';
        const h12 = ((h % 12) || 12);
        clockEl.textContent = `${h12}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')} ${ampm}`;
      }

      const greetings = [
        [5,  '🌅 Good morning'],
        [12, '☀️ Good afternoon'],
        [17, '🌆 Good evening'],
        [21, '🌙 Good night'],
        [24, '⭐ Late night'],
      ];
      for (const [threshold, text] of greetings) {
        if (h < threshold) { greetEl.textContent = text; break; }
      }

      const days = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
      const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      dateEl.textContent = `${days[now.getDay()]}, ${months[now.getMonth()]} ${now.getDate()} ${now.getFullYear()}`;
    }

    tick();
    setInterval(tick, 1000);
  }

  // ── Progress Ring ──────────────────────────────────────
  function updateProgress() {
    const today = StorageManager.getTodayKey();
    let total = 0, done = 0;

    // Namaz (5)
    const namazDone = (StateManager.get(`namaz.done.${today}`) || []).length;
    total += 5; done += namazDone;

    // Tilawat (1)
    total += 1; if (StateManager.get(`tilawat.done.${today}`)) done += 1;

    // Habits
    const habits = StateManager.get('habits') || [];
    habits.forEach(h => {
      total += 1; if (h.done && h.done[today]) done += 1;
    });

    // Tasks (non-recurring only)
    const tasks = (StateManager.get('tasks') || []).filter(t => !t.recurring);
    tasks.forEach(t => { total += 1; if (t.done) done += 1; });

    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    const circumference = 326.73;
    const offset = circumference - (pct / 100) * circumference;

    const ring = document.getElementById('ring-fg');
    const label = document.getElementById('ring-pct');
    if (ring) ring.style.strokeDashoffset = offset;
    if (label) label.textContent = pct + '%';

    // Celebrate 100%
    if (pct === 100) {
      setTimeout(() => {
        AnimationManager.celebrate();
        NotificationManager.playSound('complete');
        showToast('🎉 Amazing! 100% complete!', 'success');
      }, 400);
    }
  }

  // ── Motivational Quotes ────────────────────────────────
  const quotes = [
    { text: 'The secret of getting ahead is getting started.', author: 'Mark Twain' },
    { text: 'Small steps every day lead to big change.', author: 'Unknown' },
    { text: 'Every moment is a fresh beginning.', author: 'T.S. Eliot' },
    { text: 'Discipline is the bridge between goals and accomplishment.', author: 'Jim Rohn' },
    { text: 'Prayer is the key of the morning and the lock of the evening.', author: 'Mahatma Gandhi' },
    { text: 'The Quran is the richest source of wisdom.', author: 'Unknown' },
    { text: 'One day at a time, one step at a time.', author: 'Unknown' },
    { text: 'Your habits today shape your future tomorrow.', author: 'Unknown' },
    { text: 'Consistency is what transforms average into excellence.', author: 'Unknown' },
    { text: 'Begin somewhere; you cannot build a reputation on what you intend to do.', author: 'Liz Smith' },
  ];

  function renderQuote() {
    const idx = new Date().getDate() % quotes.length;
    const q = quotes[idx];
    const el = document.getElementById('motivational-quote');
    const ae = document.getElementById('quote-author');
    if (el) el.textContent = `"${q.text}"`;
    if (ae) ae.textContent = `— ${q.author}`;
  }

  // ── Namaz ──────────────────────────────────────────────
  function renderNamaz() {
    const today = StorageManager.getTodayKey();
    const grid = document.getElementById('namaz-grid');
    if (!grid) return;

    const prayers = StateManager.get('namaz.prayers') || [];
    const icons   = StateManager.get('namaz.icons') || [];
    const donePrayers = StateManager.get(`namaz.done.${today}`) || [];
    const badge = document.getElementById('namaz-badge');
    if (badge) badge.textContent = `${donePrayers.length}/${prayers.length}`;

    grid.innerHTML = '';
    prayers.forEach((name, i) => {
      const isDone = donePrayers.includes(name);
      const item = document.createElement('div');
      item.className = 'namaz-item' + (isDone ? ' done' : '');
      item.setAttribute('role', 'checkbox');
      item.setAttribute('aria-checked', isDone);
      item.setAttribute('tabindex', '0');
      item.innerHTML = `
        <div class="namaz-icon">${icons[i] || '🕌'}</div>
        <div class="namaz-check"><span class="namaz-check-mark">✓</span></div>
        <div class="namaz-label">${name}</div>
      `;
      const toggle = () => {
        StateManager.update(s => {
          const arr = s.namaz.done[today] || [];
          if (arr.includes(name)) {
            s.namaz.done[today] = arr.filter(x => x !== name);
          } else {
            s.namaz.done[today] = [...arr, name];
          }
        });
        NotificationManager.playSound('check');
        renderNamaz();
        updateProgress();
      };
      item.addEventListener('click', toggle);
      item.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); }});
      grid.appendChild(item);
    });
  }

  // ── Tilawat ────────────────────────────────────────────
  function renderTilawat() {
    const today = StorageManager.getTodayKey();
    const isDone = StateManager.get(`tilawat.done.${today}`);
    const streak = StateManager.get('tilawat.streak') || 0;

    const checkEl = document.getElementById('tilawat-check');
    const streakBadge = document.getElementById('tilawat-streak');
    const streakText  = document.getElementById('tilawat-streak-text');

    if (checkEl) {
      checkEl.classList.toggle('checked', !!isDone);
      checkEl.setAttribute('aria-checked', !!isDone);
    }
    if (streakBadge) streakBadge.textContent = `🔥 ${streak}`;
    if (streakText) {
      streakText.textContent = streak > 0
        ? `${streak} day streak! Keep going!`
        : isDone ? 'Done for today ✓' : 'Keep your streak alive';
    }
  }

  // ── Tasks ──────────────────────────────────────────────
  function renderTasks(searchQuery = '') {
    const listEl = document.getElementById('tasks-list');
    const emptyEl = document.getElementById('tasks-empty');
    if (!listEl) return;

    let tasks = StateManager.get('tasks') || [];
    if (searchQuery) {
      tasks = tasks.filter(t => t.name.toLowerCase().includes(searchQuery));
    }

    listEl.innerHTML = '';
    const isEmpty = tasks.length === 0;
    if (emptyEl) emptyEl.classList.toggle('hidden', !isEmpty);

    tasks.forEach(t => {
      const item = document.createElement('div');
      item.className = 'task-item' + (t.done ? ' done' : '');
      item.innerHTML = `
        <div class="task-cb${t.done ? ' checked' : ''}" data-id="${t.id}">
          ${t.done ? '✓' : ''}
        </div>
        <div class="task-dot" style="background:${t.color || 'var(--accent)'}"></div>
        <span class="task-name">${escapeHtml(t.name)}</span>
        ${t.priority !== 'normal' ? `<span class="task-priority-chip ${t.priority}">${t.priority}</span>` : ''}
        <button class="task-delete" data-id="${t.id}" title="Delete">✕</button>
      `;

      item.querySelector('.task-cb').addEventListener('click', e => {
        e.stopPropagation();
        toggleTask(t.id);
      });
      item.querySelector('.task-delete').addEventListener('click', e => {
        e.stopPropagation();
        deleteTask(t.id);
      });
      DragManager.makeDraggable(item, t.id);
      listEl.appendChild(item);
    });

    updateProgress();
  }

  function toggleTask(id) {
    StateManager.update(s => {
      const t = s.tasks.find(x => x.id === id);
      if (t) {
        t.done = !t.done;
        t.lastDone = t.done ? StorageManager.getTodayKey() : null;
      }
    });
    NotificationManager.playSound('check');
    renderTasks();
    updateProgress();
  }

  function deleteTask(id) {
    const task = (StateManager.get('tasks') || []).find(t => t.id === id);
    StateManager.update(s => { s.tasks = s.tasks.filter(t => t.id !== id); });
    renderTasks();
    renderEditorTasks();
    updateProgress();
    if (task) showToast(`Deleted "${task.name}"`, '');
  }

  // ── Habits ─────────────────────────────────────────────
  function renderHabits() {
    const listEl = document.getElementById('habits-list');
    if (!listEl) return;
    const today = StorageManager.getTodayKey();
    const habits = StateManager.get('habits') || [];
    listEl.innerHTML = '';
    habits.forEach(h => {
      const isDone = h.done && h.done[today];
      const item = document.createElement('div');
      item.className = 'habit-item' + (isDone ? ' done' : '');
      item.innerHTML = `
        <span class="habit-emoji">${h.emoji || '🎯'}</span>
        <span class="habit-name">${escapeHtml(h.name)}</span>
        <div class="habit-cb${isDone ? ' checked' : ''}">${isDone ? '✓' : ''}</div>
      `;
      item.addEventListener('click', () => {
        StateManager.update(s => {
          const habit = s.habits.find(x => x.id === h.id);
          if (habit) {
            if (!habit.done) habit.done = {};
            habit.done[today] = !habit.done[today];
          }
        });
        NotificationManager.playSound('check');
        renderHabits();
        updateProgress();
      });
      listEl.appendChild(item);
    });
  }

  // ── Editor: Tasks ──────────────────────────────────────
  function renderEditorTasks() {
    const listEl = document.getElementById('editor-tasks-list');
    if (!listEl) return;
    const tasks = StateManager.get('tasks') || [];
    listEl.innerHTML = '';
    if (tasks.length === 0) {
      listEl.innerHTML = '<div class="tasks-empty">No tasks yet. Add one!</div>';
      return;
    }
    tasks.forEach(t => {
      const item = document.createElement('div');
      item.className = 'editor-item';
      item.innerHTML = `
        <span class="drag-handle">⠿</span>
        <div class="task-dot" style="background:${t.color || 'var(--accent)'}; width:10px; height:10px; border-radius:50%;"></div>
        <div style="flex:1">
          <div class="editor-item-name">${escapeHtml(t.name)}</div>
          <div class="editor-item-sub">${t.priority} · ${t.reminder || 'No reminder'}</div>
        </div>
        <div class="editor-item-actions">
          <button class="edit-btn" data-id="${t.id}">✏️</button>
          <button class="del-btn" data-id="${t.id}">🗑️</button>
        </div>
      `;
      item.querySelector('.edit-btn').addEventListener('click', () => openTaskModal(t.id));
      item.querySelector('.del-btn').addEventListener('click', () => deleteTask(t.id));
      DragManager.makeDraggable(item, t.id);
      listEl.appendChild(item);
    });
  }

  // ── Editor: Namaz ──────────────────────────────────────
  function renderEditorNamaz() {
    const listEl = document.getElementById('editor-namaz-list');
    if (!listEl) return;
    const prayers = StateManager.get('namaz.prayers') || [];
    const icons   = StateManager.get('namaz.icons') || [];
    listEl.innerHTML = '';
    prayers.forEach((name, i) => {
      const item = document.createElement('div');
      item.className = 'editor-item';
      item.innerHTML = `
        <span class="editor-item-icon">${icons[i]}</span>
        <div class="editor-item-name">${name}</div>
        <div style="flex:1"></div>
        <div class="editor-item-sub">Daily prayer</div>
      `;
      listEl.appendChild(item);
    });
  }

  // ── Editor: Habits ─────────────────────────────────────
  function renderEditorHabits() {
    const listEl = document.getElementById('editor-habits-list');
    if (!listEl) return;
    const habits = StateManager.get('habits') || [];
    listEl.innerHTML = '';
    habits.forEach(h => {
      const item = document.createElement('div');
      item.className = 'editor-item';
      item.innerHTML = `
        <span class="drag-handle">⠿</span>
        <span class="editor-item-icon">${h.emoji || '🎯'}</span>
        <div class="editor-item-name">${escapeHtml(h.name)}</div>
        <div style="flex:1"></div>
        <div class="editor-item-actions">
          <button class="del-btn" data-id="${h.id}">🗑️</button>
        </div>
      `;
      item.querySelector('.del-btn').addEventListener('click', () => {
        StateManager.update(s => { s.habits = s.habits.filter(x => x.id !== h.id); });
        renderEditorHabits();
        renderHabits();
        updateProgress();
      });
      listEl.appendChild(item);
    });
  }

  // ── Editor: Categories ─────────────────────────────────
  function renderEditorCats() {
    const listEl = document.getElementById('editor-cats-list');
    if (!listEl) return;
    const cats = StateManager.get('categories') || [];
    listEl.innerHTML = '';
    cats.forEach(c => {
      const item = document.createElement('div');
      item.className = 'editor-item';
      item.innerHTML = `
        <div style="width:12px;height:12px;border-radius:50%;background:${c.color};flex-shrink:0;"></div>
        <div class="editor-item-name">${escapeHtml(c.name)}</div>
        <div style="flex:1"></div>
        <div class="editor-item-actions">
          <button class="del-btn" data-id="${c.id}">🗑️</button>
        </div>
      `;
      item.querySelector('.del-btn').addEventListener('click', () => {
        StateManager.update(s => { s.categories = s.categories.filter(x => x.id !== c.id); });
        renderEditorCats();
      });
      listEl.appendChild(item);
    });
  }

  // ── Task Modal ─────────────────────────────────────────
  let _editingTaskId = null;

  function openTaskModal(taskId = null) {
    _editingTaskId = taskId;
    const modal = document.getElementById('task-modal-overlay');
    const title = document.getElementById('task-modal-title');
    const nameInput = document.getElementById('task-name-input');
    const priorityInput = document.getElementById('task-priority');
    const reminderInput = document.getElementById('task-reminder');
    const colorInput = document.getElementById('task-color');
    const catSelect = document.getElementById('task-category');

    // Populate categories
    catSelect.innerHTML = '<option value="">No category</option>';
    (StateManager.get('categories') || []).forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id; opt.textContent = c.name;
      catSelect.appendChild(opt);
    });

    if (taskId) {
      const task = (StateManager.get('tasks') || []).find(t => t.id === taskId);
      if (task) {
        title.textContent = 'Edit Task';
        nameInput.value = task.name;
        priorityInput.value = task.priority || 'normal';
        reminderInput.value = task.reminder || '';
        colorInput.value = task.color || '#ff6b9d';
        catSelect.value = task.category || '';
      }
    } else {
      title.textContent = 'New Task';
      nameInput.value = '';
      priorityInput.value = 'normal';
      reminderInput.value = '';
      colorInput.value = '#ff6b9d';
      catSelect.value = '';
    }

    modal.classList.remove('hidden');
    setTimeout(() => nameInput.focus(), 100);
  }

  function closeTaskModal() {
    document.getElementById('task-modal-overlay').classList.add('hidden');
    _editingTaskId = null;
  }

  function saveTask() {
    const name = document.getElementById('task-name-input').value.trim();
    if (!name) { showToast('Please enter a task name', 'error'); return; }

    const task = {
      id: _editingTaskId || genId(),
      name,
      priority: document.getElementById('task-priority').value,
      reminder: document.getElementById('task-reminder').value || null,
      color: document.getElementById('task-color').value,
      category: document.getElementById('task-category').value || null,
      done: false,
      createdAt: Date.now(),
    };

    StateManager.update(s => {
      if (_editingTaskId) {
        const idx = s.tasks.findIndex(t => t.id === _editingTaskId);
        if (idx >= 0) Object.assign(s.tasks[idx], task);
      } else {
        s.tasks.push(task);
      }
    });

    closeTaskModal();
    renderTasks();
    renderEditorTasks();
    updateProgress();
    SchedulerManager.reschedule();
    showToast(_editingTaskId ? '✅ Task updated' : '✅ Task added', 'success');
  }

  // ── Habit Modal ────────────────────────────────────────
  let _editingHabitId = null;
  let _selectedEmoji = '🎯';

  function openHabitModal(habitId = null) {
    _editingHabitId = habitId;
    _selectedEmoji = '🎯';
    const modal = document.getElementById('habit-modal-overlay');
    const nameInput = document.getElementById('habit-name-input');
    const title = document.getElementById('habit-modal-title');

    document.querySelectorAll('.emoji-opt').forEach(e => e.classList.remove('selected'));
    document.querySelector('.emoji-opt[data-emoji="🎯"]')?.classList.add('selected');

    if (habitId) {
      const habit = (StateManager.get('habits') || []).find(h => h.id === habitId);
      if (habit) {
        title.textContent = 'Edit Habit';
        nameInput.value = habit.name;
        _selectedEmoji = habit.emoji;
        document.querySelector(`.emoji-opt[data-emoji="${habit.emoji}"]`)?.classList.add('selected');
      }
    } else {
      title.textContent = 'New Habit';
      nameInput.value = '';
    }

    modal.classList.remove('hidden');
    setTimeout(() => nameInput.focus(), 100);
  }

  function closeHabitModal() {
    document.getElementById('habit-modal-overlay').classList.add('hidden');
    _editingHabitId = null;
  }

  function saveHabit() {
    const name = document.getElementById('habit-name-input').value.trim();
    if (!name) { showToast('Please enter a habit name', 'error'); return; }

    StateManager.update(s => {
      if (_editingHabitId) {
        const h = s.habits.find(x => x.id === _editingHabitId);
        if (h) { h.name = name; h.emoji = _selectedEmoji; }
      } else {
        s.habits.push({ id: genId(), name, emoji: _selectedEmoji, done: {} });
      }
    });

    closeHabitModal();
    renderHabits();
    renderEditorHabits();
    updateProgress();
    showToast('✅ Habit saved', 'success');
  }

  // ── renderAll ──────────────────────────────────────────
  function renderAll() {
    renderNamaz();
    renderTilawat();
    renderTasks();
    renderHabits();
    renderEditorTasks();
    renderEditorNamaz();
    renderEditorHabits();
    renderEditorCats();
    updateProgress();
    renderQuote();
  }

  return {
    startClock, renderAll, renderTasks, renderNamaz, renderTilawat,
    renderHabits, renderEditorTasks, renderEditorNamaz, renderEditorHabits,
    renderEditorCats, openTaskModal, closeTaskModal, saveTask,
    openHabitModal, closeHabitModal, saveHabit, updateProgress,
    toggleTask, deleteTask,
    get editingHabitId() { return _editingHabitId; },
    set selectedEmoji(v) { _selectedEmoji = v; },
  };
})();

/* =========================================================
   UTILITIES
   ========================================================= */
function genId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* =========================================================
   APP BOOTSTRAP
   ========================================================= */
const App = (() => {
  function init() {
    // 1. Init state
    StateManager.init();

    // 2. Apply saved theme
    ThemeManager.apply(StateManager.get('settings.theme') || 'apple', false);

    // 3. Init animation manager
    AnimationManager.init();

    // 4. Start clock
    UIManager.startClock();

    // 5. Render all UI
    UIManager.renderAll();

    // 6. Render theme grid
    ThemeManager.renderGrid(document.getElementById('theme-grid'));

    // 7. Start scheduler
    SchedulerManager.init();

    // 8. Onboarding
    if (!StateManager.get('onboardingDone')) {
      document.getElementById('onboarding').classList.remove('hidden');
    }

    // 9. Apply settings
    _applySettings();

    // 10. Wire all events
    _wireEvents();
  }

  function _applySettings() {
    document.getElementById('toggle-24h').checked = StateManager.get('settings.use24h') || false;
    document.getElementById('toggle-anim').checked = StateManager.get('settings.animations') !== false;
    document.getElementById('toggle-notif').checked = StateManager.get('settings.notifications') || false;
    document.getElementById('toggle-sound').checked = StateManager.get('settings.sound') !== false;
  }

  function _wireEvents() {
    // ── Onboarding ────────────────────────────────────────
    let _step = 0;
    const nextBtn = document.getElementById('onboarding-next');
    const steps = document.querySelectorAll('.step');
    const dots  = document.querySelectorAll('.dot');

    nextBtn?.addEventListener('click', () => {
      if (_step < 2) {
        steps[_step].classList.remove('active');
        dots[_step].classList.remove('active');
        _step++;
        steps[_step].classList.add('active');
        dots[_step].classList.add('active');
        if (_step === 2) nextBtn.textContent = "Let's go! 🎉";
      } else {
        document.getElementById('onboarding').classList.add('hidden');
        StateManager.set('onboardingDone', true);
        AnimationManager.celebrate();
      }
    });

    // ── Tab Switching ─────────────────────────────────────
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(`tab-${tab}`)?.classList.add('active');
      });
    });

    // ── Editor Sub-tabs ───────────────────────────────────
    document.querySelectorAll('.etab').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.etab;
        document.querySelectorAll('.etab').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.epanel').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(`epanel-${tab}`)?.classList.add('active');
      });
    });

    // ── Search ────────────────────────────────────────────
    document.getElementById('search-btn')?.addEventListener('click', SearchManager.toggle);
    document.getElementById('search-close')?.addEventListener('click', SearchManager.toggle);
    document.getElementById('search-input')?.addEventListener('input', e => SearchManager.filter(e.target.value));

    // ── Settings Modal ────────────────────────────────────
    document.getElementById('settings-btn')?.addEventListener('click', () => {
      document.getElementById('settings-overlay').classList.remove('hidden');
    });
    document.getElementById('settings-close')?.addEventListener('click', () => {
      document.getElementById('settings-overlay').classList.add('hidden');
    });
    document.getElementById('settings-overlay')?.addEventListener('click', e => {
      if (e.target === document.getElementById('settings-overlay'))
        document.getElementById('settings-overlay').classList.add('hidden');
    });

    // ── Settings Toggles ──────────────────────────────────
    document.getElementById('toggle-24h')?.addEventListener('change', e => {
      StateManager.set('settings.use24h', e.target.checked);
    });
    document.getElementById('toggle-anim')?.addEventListener('change', e => {
      StateManager.set('settings.animations', e.target.checked);
    });
    document.getElementById('toggle-notif')?.addEventListener('change', async e => {
      StateManager.set('settings.notifications', e.target.checked);
      if (e.target.checked) {
        await NotificationManager.requestPermission();
        SchedulerManager.reschedule();
      }
    });
    document.getElementById('toggle-sound')?.addEventListener('change', e => {
      StateManager.set('settings.sound', e.target.checked);
    });

    // ── Export / Import / Reset ───────────────────────────
    document.getElementById('export-btn')?.addEventListener('click', ImportExportManager.exportData);
    document.getElementById('import-btn')?.addEventListener('click', () => {
      document.getElementById('import-file').click();
    });
    document.getElementById('import-file')?.addEventListener('change', e => {
      const f = e.target.files[0];
      if (f) ImportExportManager.importData(f);
      e.target.value = '';
    });
    document.getElementById('reset-btn')?.addEventListener('click', () => {
      if (confirm('Reset ALL data? This cannot be undone.')) {
        StorageManager.clear();
        StateManager.init();
        ThemeManager.apply('apple', true);
        UIManager.renderAll();
        _applySettings();
        document.getElementById('settings-overlay').classList.add('hidden');
        showToast('App reset to defaults', '');
      }
    });

    // ── Tilawat ───────────────────────────────────────────
    document.getElementById('tilawat-check')?.addEventListener('click', () => {
      const today = StorageManager.getTodayKey();
      const wasDone = StateManager.get(`tilawat.done.${today}`);
      StateManager.update(s => {
        if (!s.tilawat.done) s.tilawat.done = {};
        s.tilawat.done[today] = !wasDone;
        s.tilawat.lastDate = today;
      });
      NotificationManager.playSound('check');
      UIManager.renderTilawat();
      UIManager.updateProgress();
    });

    // ── Task Modal ────────────────────────────────────────
    document.getElementById('quick-add-task')?.addEventListener('click', () => UIManager.openTaskModal());
    document.getElementById('add-task-btn')?.addEventListener('click', () => UIManager.openTaskModal());
    document.getElementById('task-modal-close')?.addEventListener('click', UIManager.closeTaskModal);
    document.getElementById('task-cancel')?.addEventListener('click', UIManager.closeTaskModal);
    document.getElementById('task-save')?.addEventListener('click', UIManager.saveTask);
    document.getElementById('task-modal-overlay')?.addEventListener('click', e => {
      if (e.target === document.getElementById('task-modal-overlay')) UIManager.closeTaskModal();
    });
    document.getElementById('task-name-input')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') UIManager.saveTask();
    });

    // ── Habit Modal ───────────────────────────────────────
    document.getElementById('add-habit-btn')?.addEventListener('click', () => UIManager.openHabitModal());
    document.getElementById('habit-modal-close')?.addEventListener('click', UIManager.closeHabitModal);
    document.getElementById('habit-cancel')?.addEventListener('click', UIManager.closeHabitModal);
    document.getElementById('habit-save')?.addEventListener('click', UIManager.saveHabit);
    document.getElementById('habit-modal-overlay')?.addEventListener('click', e => {
      if (e.target === document.getElementById('habit-modal-overlay')) UIManager.closeHabitModal();
    });
    document.getElementById('habit-name-input')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') UIManager.saveHabit();
    });

    // ── Emoji Picker ──────────────────────────────────────
    document.querySelectorAll('.emoji-opt').forEach(opt => {
      opt.addEventListener('click', () => {
        document.querySelectorAll('.emoji-opt').forEach(e => e.classList.remove('selected'));
        opt.classList.add('selected');
        UIManager.selectedEmoji = opt.dataset.emoji;
      });
    });

    // ── Add Category ──────────────────────────────────────
    document.getElementById('add-cat-btn')?.addEventListener('click', () => {
      const name = prompt('Category name:');
      if (!name?.trim()) return;
      const color = '#' + Math.floor(Math.random()*16777215).toString(16).padStart(6,'0');
      StateManager.update(s => {
        s.categories.push({ id: genId(), name: name.trim(), color });
      });
      UIManager.renderEditorCats();
      showToast('✅ Category added', 'success');
    });

    // ── Keyboard Shortcuts ────────────────────────────────
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        document.getElementById('settings-overlay')?.classList.add('hidden');
        document.getElementById('task-modal-overlay')?.classList.add('hidden');
        document.getElementById('habit-modal-overlay')?.classList.add('hidden');
        if (!document.getElementById('search-bar-wrap').classList.contains('hidden')) {
          SearchManager.toggle();
        }
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault(); SearchManager.toggle();
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'n') {
        e.preventDefault(); UIManager.openTaskModal();
      }
    });

    // ── Logo Easter Egg ───────────────────────────────────
    let _logoClicks = 0;
    document.getElementById('logo-btn')?.addEventListener('click', () => {
      _logoClicks++;
      if (_logoClicks >= 3) {
        _logoClicks = 0;
        AnimationManager.celebrate();
        NotificationManager.playSound('complete');
      }
    });
  }

  return { init };
})();

/* =========================================================
   ENTRY POINT
   ========================================================= */
document.addEventListener('DOMContentLoaded', () => {
  App.init();
});
