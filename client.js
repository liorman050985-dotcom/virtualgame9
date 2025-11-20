// Simple text wrap and speech bubble drawing
function wrapText(ctx, text, maxWidth) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width <= maxWidth || !line) {
      line = test;
    } else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 3); // cap lines
}

function drawSpeechBubble(x, y, text, zoom) {
  const pad = 6 / zoom;
  const maxWidth = 180 / zoom;
  ctx.font = `${13/zoom}px system-ui, Arial`;
  const lines = wrapText(ctx, text, maxWidth);
  const lineHeight = 16 / zoom;
  const width = Math.min(maxWidth, Math.max(...lines.map(l => ctx.measureText(l).width), 40/zoom));
  const height = lines.length * lineHeight + pad*2;
  const rx = x - width/2 - pad;
  const ry = y - height - 12/zoom;

  // Bubble box
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 1.5 / zoom;
  roundedRect(ctx, rx, ry, width + pad*2, height, 8/zoom);
  ctx.fill();
  ctx.stroke();
  // Tail
  ctx.beginPath();
  ctx.moveTo(x - 6/zoom, y - 12/zoom);
  ctx.lineTo(x + 0, y - 4/zoom);
  ctx.lineTo(x + 6/zoom, y - 12/zoom);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Text
  ctx.fillStyle = '#111';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], x, ry + pad + lineHeight/2 + i*lineHeight);
  }
  ctx.restore();
}

// התחברות ל‑Socket.IO בנתיב המותאם אישית שתואם לשרת
const socket = io({ path: '/game-io' });

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const minimapContainer = document.getElementById('minimapContainer');
const minimap = document.getElementById('minimap');
const minimapCtx = minimap ? minimap.getContext('2d') : null;
const minimapToggleBtn = document.getElementById('minimapToggle');
const soundToggleBtn = document.getElementById('soundToggle');
// Login elements
const loginOverlay = document.getElementById('loginOverlay');
const loginUsernameInput = document.getElementById('loginUsername');
const loginPasswordInput = document.getElementById('loginPassword');
const loginBtn = document.getElementById('loginBtn');
const registerBtn = document.getElementById('registerBtn');
const loginErrorEl = document.getElementById('loginError');
const statusEl = document.getElementById('status');
const onlineEl = document.getElementById('online');
const nameInput = document.getElementById('name');
const saveNameBtn = document.getElementById('saveName');
const logoutBtn = document.getElementById('logoutBtn');
const chatEl = document.getElementById('chat');
const chatToggleBtn = document.getElementById('chatToggle');
const messagesEl = document.getElementById('messages');
const emojiBtn = document.getElementById('emojiBtn');
const emojiPanel = document.getElementById('emojiPanel');
const bagBtn = document.getElementById('bagBtn');
const bagPanel = document.getElementById('bagPanel');
const shopBtn = document.getElementById('shopBtn');
const shopPanel = document.getElementById('shopPanel');
const scoreDisplay = document.getElementById('scoreDisplay');
const leaderboardBtn = document.getElementById('leaderboardBtn');
const leaderboardPanel = document.getElementById('leaderboardPanel');
const leaderboardList = document.getElementById('leaderboardList');
const closeLeaderboard = document.getElementById('closeLeaderboard');
const adminBtn = document.getElementById('adminBtn');
const adminPanel = document.getElementById('adminPanel');
const closeAdmin = document.getElementById('closeAdmin');
const adminStats = document.getElementById('adminStats');
const adminPlayers = document.getElementById('adminPlayers');
const adminUsers = document.getElementById('adminUsers');

let myId = null;
let world = { width: 2000, height: 2000 };
const players = {}; // id -> { id, x, y, name, color, score, coins }
const collectibles = {}; // id -> { id, x, y, type, value }
let collectibleTypes = {};
let leaderboard = [];
let isAdmin = false;
let adminUsersSnapshot = [];

function updateAdminUi() {
  if (!adminBtn) return;
  // כפתור פאנל מנהלים יופיע רק למנהלים אמיתיים
  adminBtn.style.display = isAdmin ? 'inline-block' : 'none';
}

// Audio: צלילי חיבור / שיר רקע
let audioCtx = null;
let masterGain = null;
let bgInterval = null;
// הפעלת סאונד כברירת מחדל – הסאונד יתחיל אוטומטית כשנכנסים למשחק (אם הדפדפן מרשה)
let soundEnabled = true;

function initAudio() {
  if (audioCtx) return;
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  masterGain = audioCtx.createGain();
  masterGain.gain.value = 0.6;
  masterGain.connect(audioCtx.destination);
}

function playJoinSound() {
  if (!soundEnabled) return;
  if (!audioCtx) initAudio();
  if (audioCtx.state === 'suspended') audioCtx.resume();

  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.value = 880;
  const now = audioCtx.currentTime;
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.3, now + 0.02);
  gain.gain.linearRampToValueAtTime(0, now + 0.25);

  osc.connect(gain);
  gain.connect(masterGain);
  osc.start(now);
  osc.stop(now + 0.3);
}

function startBackgroundMusic() {
  if (!soundEnabled) return;
  if (!audioCtx) initAudio();
  if (audioCtx.state === 'suspended') audioCtx.resume();
  if (bgInterval) return;

  // מוזיקת רקע מרגיעה – גל סינוס נמוך + לופ רך, בלי "פסנתר"
  bgInterval = setInterval(() => {
    if (!soundEnabled || !audioCtx) return;
    const now = audioCtx.currentTime;

    // צליל בסיסי איטי (פד רך)
    const baseOsc = audioCtx.createOscillator();
    const baseGain = audioCtx.createGain();
    baseOsc.type = 'sine';
    // נבחר אחת מכמה תדרים נמוכים ליצירת אווירה רגועה
    const freqs = [140, 176, 196]; // תווים נמוכים ונעימים
    const f = freqs[Math.floor(Math.random() * freqs.length)];
    baseOsc.frequency.value = f;
    baseGain.gain.setValueAtTime(0, now);
    baseGain.gain.linearRampToValueAtTime(0.04, now + 0.3);
    baseGain.gain.linearRampToValueAtTime(0.0, now + 3.0);

    baseOsc.connect(baseGain);
    baseGain.connect(masterGain);
    baseOsc.start(now);
    baseOsc.stop(now + 3.2);

    // "אויר" שקט ברקע (noise עדין מסונן)
    const noise = audioCtx.createBufferSource();
    const buffer = audioCtx.createBuffer(1, audioCtx.sampleRate * 1.5, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.4;
    }
    noise.buffer = buffer;
    const noiseFilter = audioCtx.createBiquadFilter();
    noiseFilter.type = 'lowpass';
    noiseFilter.frequency.value = 800;
    const noiseGain = audioCtx.createGain();
    noiseGain.gain.setValueAtTime(0, now);
    noiseGain.gain.linearRampToValueAtTime(0.015, now + 0.4);
    noiseGain.gain.linearRampToValueAtTime(0, now + 1.5);

    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(masterGain);
    noise.start(now);
    noise.stop(now + 1.6);
  }, 3200);
}

function stopBackgroundMusic() {
  if (bgInterval) {
    clearInterval(bgInterval);
    bgInterval = null;
  }
}

// Isometric tile system
const TILE_SIZE = 64; // Size of a tile in pixels (isometric)
const ROOM_WIDTH = 20; // Number of tiles wide
const ROOM_HEIGHT = 15; // Number of tiles tall

// Isometric conversion functions
function tileToScreen(tileX, tileY) {
  const isoX = (tileX - tileY) * (TILE_SIZE / 2);
  const isoY = (tileX + tileY) * (TILE_SIZE / 4);
  return { x: isoX, y: isoY };
}

function screenToTile(screenX, screenY) {
  // Convert screen coordinates to tile coordinates (inverse of tileToScreen)
  // From: isoX = (tileX - tileY) * (TILE_SIZE / 2)
  //      isoY = (tileX + tileY) * (TILE_SIZE / 4)
  // Solve for tileX and tileY:
  const tileX = Math.round((screenX / (TILE_SIZE / 2) + screenY / (TILE_SIZE / 4)) / 2);
  const tileY = Math.round((screenY / (TILE_SIZE / 4) - screenX / (TILE_SIZE / 2)) / 2);
  return { tileX, tileY };
}

// Camera & player visuals
const CAMERA = { x: 0, y: 0, zoom: 1.0 };
const PLAYER_SCALE = 1.0;
const SMOOTHING = 20; // Higher = smoother movement

// For orientation and smoother visuals
const lastPos = {}; // id -> {tileX, tileY}
const lastAngle = {}; // id -> rad
const walkPhase = {}; // id -> phase for walk cycle
let lastTime = performance.now();
// Click-to-move target (tile coords)
let currentTarget = null;
// Chat bubbles per player
const bubbles = {}; // id -> { text, ts }
// Smoothed render positions
const renderPos = {}; // id -> {x,y}

// מצב המפה: 'normal' (קטנה), 'large' (גדולה), 'hidden' (מוחבאת לגמרי)
let minimapState = 'normal';

function updateMinimapSize() {
  if (!minimap) return;
  let size;
  if (minimapState === 'large') {
    size = 320;
  } else if (minimapState === 'normal') {
    size = 180;
  } else {
    size = 0;
  }
  minimap.width = size || 1;   // גודל טכני מינימלי כדי למנוע בעיות, גם כשהמפה מוסתרת
  minimap.height = size || 1;
  minimap.style.width = size ? `${size}px` : '0px';
  minimap.style.height = size ? `${size}px` : '0px';
  minimap.style.display = minimapState === 'hidden' ? 'none' : 'block';
}

function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  updateMinimapSize();
}
window.addEventListener('resize', resize);
resize();

// Pathfinding - simple path from current tile to target tile
function findPath(startX, startY, endX, endY) {
  const path = [];
  let currentX = startX;
  let currentY = startY;
  
  while (currentX !== endX || currentY !== endY) {
    path.push({ tileX: currentX, tileY: currentY });
    
    // Move one step closer to target (prefer horizontal then vertical)
    if (currentX < endX) {
      currentX++;
    } else if (currentX > endX) {
      currentX--;
    } else if (currentY < endY) {
      currentY++;
    } else if (currentY > endY) {
      currentY--;
    }
  }
  
  // Add final destination
  path.push({ tileX: endX, tileY: endY });
  return path;
}

// Movement queue for smooth animation
let movementQueue = [];
let isMoving = false;

// Character rotation with mouse wheel (when mouse is over player)
let characterRotation = 0; // 0=Down, 1=Left, 2=Up, 3=Right
let isMouseOverPlayer = false;

// Mouse hover tracking
let hoveredTile = null;
canvas.addEventListener('mousemove', (e) => {
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  
  // Convert screen coordinates to world coordinates
  const worldX = (sx - canvas.width/2) / CAMERA.zoom + CAMERA.x;
  const worldY = (sy - canvas.height/2) / CAMERA.zoom + CAMERA.y;
  
  // Convert to tile coordinates
  const { tileX, tileY } = screenToTile(worldX, worldY);
  
  // Update hovered tile
  if (tileX >= 0 && tileX < ROOM_WIDTH && tileY >= 0 && tileY < ROOM_HEIGHT) {
    hoveredTile = { tileX, tileY };
  } else {
    hoveredTile = null;
  }
  
  // Check if mouse is over player
  const me = players[myId];
  if (me) {
    const { x: playerX, y: playerY } = tileToScreen(me.tileX || 0, me.tileY || 0);
    const distToPlayer = Math.hypot(worldX - playerX, worldY - playerY);
    const playerRadius = 20 * PLAYER_SCALE; // Approximate player size
    isMouseOverPlayer = distToPlayer < playerRadius;
  } else {
    isMouseOverPlayer = false;
  }
});

canvas.addEventListener('mouseleave', () => {
  hoveredTile = null;
  isMouseOverPlayer = false;
});

// Rotate character with mouse wheel (only when mouse is over player)
canvas.addEventListener('wheel', (e) => {
  if (!isMouseOverPlayer) return;
  
  e.preventDefault();
  
  // Rotate character direction
  if (e.deltaY > 0) {
    // Scroll down - rotate clockwise (Down -> Right -> Up -> Left -> Down)
    characterRotation = (characterRotation + 1) % 4;
  } else {
    // Scroll up - rotate counter-clockwise (Down -> Left -> Up -> Right -> Down)
    characterRotation = (characterRotation + 3) % 4;
  }
  
  // Update player's last direction to match rotation
  const me = players[myId];
  if (me) {
    me.lastDirection = characterRotation;
  }
}, { passive: false });

// Click-to-move on tiles with pathfinding or move in rotated direction
canvas.addEventListener('click', (e) => {
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  
  // Convert screen coordinates to world coordinates (accounting for camera transform)
  const worldX = (sx - canvas.width/2) / CAMERA.zoom + CAMERA.x;
  const worldY = (sy - canvas.height/2) / CAMERA.zoom + CAMERA.y;
  
  const me = players[myId];
  if (!me) return;
  
  // If mouse is over player and characterRotation is set, move in rotated direction
  if (isMouseOverPlayer && characterRotation !== undefined) {
    const startX = me.tileX || 0;
    const startY = me.tileY || 0;
    
    // Calculate target tile based on rotation direction
    // 0=Down, 1=Left, 2=Up, 3=Right
    let targetTileX = startX;
    let targetTileY = startY;
    
    if (characterRotation === 0) { // Down
      targetTileY = Math.min(startY + 1, ROOM_HEIGHT - 1);
    } else if (characterRotation === 1) { // Left
      targetTileX = Math.max(startX - 1, 0);
    } else if (characterRotation === 2) { // Up
      targetTileY = Math.max(startY - 1, 0);
    } else if (characterRotation === 3) { // Right
      targetTileX = Math.min(startX + 1, ROOM_WIDTH - 1);
    }
    
    // Move to target tile
    if (targetTileX !== startX || targetTileY !== startY) {
      currentTarget = { tileX: targetTileX, tileY: targetTileY };
      socket.emit('player:moveToTile', currentTarget);
    }
    return;
  }
  
  // Convert world coordinates to tile coordinates
  const { tileX, tileY } = screenToTile(worldX, worldY);
  
  // Clamp to room bounds
  if (tileX >= 0 && tileX < ROOM_WIDTH && tileY >= 0 && tileY < ROOM_HEIGHT) {
    const startX = me.tileX || 0;
    const startY = me.tileY || 0;
    
    // Don't move if clicking on current tile
    if (tileX === startX && tileY === startY) return;
    
    // Find path to target
    const path = findPath(startX, startY, tileX, tileY);
    
    // Set target and start movement
    currentTarget = { tileX, tileY };
    movementQueue = path.slice(1); // Skip first tile (current position)
    isMoving = true;
    
    // Start moving to first tile in path
    if (movementQueue.length > 0) {
      const nextTile = movementQueue[0];
      socket.emit('player:moveToTile', nextTile);
    }
  }
});

// Right-click cancels target
canvas.addEventListener('contextmenu', (e) => { 
  e.preventDefault(); 
  currentTarget = null;
  movementQueue = [];
  isMoving = false;
});

// Handle movement queue - move to next tile when reached current one
setInterval(() => {
  const me = players[myId];
  if (!me || !isMoving || movementQueue.length === 0) return;
  
  // Check if we've reached the current target tile
  const currentTargetTile = movementQueue[0];
  if (me.tileX === currentTargetTile.tileX && me.tileY === currentTargetTile.tileY) {
    // Reached this tile, move to next
    movementQueue.shift();
    if (movementQueue.length > 0) {
      const nextTile = movementQueue[0];
      socket.emit('player:moveToTile', nextTile);
    } else {
      // Reached final destination
      isMoving = false;
      currentTarget = null;
    }
  }
}, 100); // Check every 100ms

// Chat UI
const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');

// --- Simple login helpers + hashing סיסמה בצד הלקוח ---

async function hashPasswordClient(password) {
  const enc = new TextEncoder().encode(String(password));
  const buf = await crypto.subtle.digest('SHA-256', enc);
  const view = new Uint8Array(buf);
  let hex = '';
  for (let i = 0; i < view.length; i++) {
    hex += view[i].toString(16).padStart(2, '0');
  }
  return hex;
}

async function emitLogin(username, password, cb) {
  const passHash = await hashPasswordClient(password);
  socket.emit('auth:login', { username, passHash }, cb);
}

async function emitRegister(username, password, cb) {
  const passHash = await hashPasswordClient(password);
  socket.emit('auth:register', { username, passHash }, cb);
}
function hideLoginOverlay() {
  if (loginOverlay) {
    loginOverlay.style.display = 'none';
  }
}

function showLoginError(msg) {
  if (loginErrorEl) {
    loginErrorEl.textContent = msg || '';
  }
}

function tryAutoLogin() {
  if (!loginUsernameInput || !loginPasswordInput) return;
  const raw = window.localStorage.getItem('gameUserCreds');
  if (!raw) return;
  try {
    const data = JSON.parse(raw);
    if (!data || !data.username || !data.password) return;
    loginUsernameInput.value = data.username;
    loginPasswordInput.value = data.password;
    emitLogin(data.username, data.password, (res) => {
      if (res && res.ok) {
        hideLoginOverlay();
        showLoginError('');
        if (nameInput) {
          nameInput.value = data.username;
          nameInput.disabled = true;
        }
        if (saveNameBtn) {
          saveNameBtn.disabled = true;
        }

        // עדכן הרשאת מנהל גם בהתחברות אוטומטית
        isAdmin = !!res.isAdmin;
        updateAdminUi();
      } else if (res && res.error) {
        showLoginError(res.error);
      }
    });
  } catch (_e) {
    // ignore broken localStorage
  }
}

// Logout: clear saved user and חזרה למסך התחברות
if (logoutBtn) {
  logoutBtn.addEventListener('click', () => {
    try {
      window.localStorage.removeItem('gameUserCreds');
    } catch (_e) {}

    // ננקה את השם המוצג למעלה
    if (nameInput) {
      nameInput.value = '';
      nameInput.disabled = false;
    }
    if (saveNameBtn) saveNameBtn.disabled = false;

    // יציאה מחשבון – ודא שהלקוח מפסיק להתנהג כמנהל
    isAdmin = false;
    updateAdminUi();

    // נציג שוב את חלון ההתחברות / הרשמה
    if (loginOverlay) {
      loginOverlay.style.display = 'flex';
    }
    if (loginUsernameInput) loginUsernameInput.value = '';
    if (loginPasswordInput) loginPasswordInput.value = '';
    showLoginError('');
  });
}

if (loginBtn && loginUsernameInput && loginPasswordInput) {
  loginBtn.addEventListener('click', async () => {
    const username = loginUsernameInput.value.trim();
    const password = loginPasswordInput.value;
    if (!username || !password) {
      showLoginError('נא למלא שם משתמש וסיסמה');
      return;
    }
    emitLogin(username, password, (res) => {
      if (res && res.ok) {
        window.localStorage.setItem('gameUserCreds', JSON.stringify({ username, password }));
        hideLoginOverlay();
        showLoginError('');
        if (nameInput) {
          nameInput.value = username;
          // עדכן גם שם בשרת (ליתר ביטחון)
          socket.emit('player:updateName', username);
          nameInput.disabled = true;
        }
        if (saveNameBtn) {
          saveNameBtn.disabled = true;
        }

        // עדכן הרשאת מנהל לפי מה שהשרת החזיר
        isAdmin = !!res.isAdmin;
        updateAdminUi();
      } else if (res && res.error) {
        showLoginError(res.error);
      } else {
        showLoginError('שגיאה בהתחברות');
      }
    });
  });
}

if (registerBtn && loginUsernameInput && loginPasswordInput) {
  registerBtn.addEventListener('click', async () => {
    const username = loginUsernameInput.value.trim();
    const password = loginPasswordInput.value;
    if (!username || !password) {
      showLoginError('נא למלא שם משתמש וסיסמה');
      return;
    }
    emitRegister(username, password, (res) => {
      if (res && res.ok) {
        window.localStorage.setItem('gameUserCreds', JSON.stringify({ username, password }));
        hideLoginOverlay();
        showLoginError('');
        if (nameInput) {
          nameInput.value = username;
          socket.emit('player:updateName', username);
          nameInput.disabled = true;
        }
        if (saveNameBtn) {
          saveNameBtn.disabled = true;
        }

        // עדכון הרשאת מנהל על פי תשובת השרת
        isAdmin = !!res.isAdmin;
        updateAdminUi();
      } else if (res && res.error) {
        showLoginError(res.error);
      } else {
        showLoginError('שגיאה בהרשמה');
      }
    });
  });
}

// Emoji picker
const EMOJIS = ['🙂','😂','😍','👍','🔥','❤️','🎉','✨','😎','🤔','🙏','👏','😴','🤖','🐱','⚽','🎮','🎵','🍕','🍔','🍟','🍩','🍓','☕','🌙','🌧️','🌈','🚀','📷','💡','🧠'];
function renderEmojiPanel() {
  emojiPanel.innerHTML = '';
  EMOJIS.forEach(ch => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'emojiItem';
    b.textContent = ch;
    b.addEventListener('click', () => {
      insertAtCursor(chatInput, ch);
      closeEmojiPanel();
    });
    emojiPanel.appendChild(b);
  });
}
function openEmojiPanel() {
  if (!emojiPanel.classList.contains('open')) {
    renderEmojiPanel();
    emojiPanel.classList.add('open');
    emojiPanel.setAttribute('aria-hidden', 'false');
  }
}
function closeEmojiPanel() {
  emojiPanel.classList.remove('open');
  emojiPanel.setAttribute('aria-hidden', 'true');
}
function toggleEmojiPanel() {
  if (emojiPanel.classList.contains('open')) closeEmojiPanel(); else openEmojiPanel();
}
function insertAtCursor(input, text) {
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  const v = input.value;
  input.value = v.slice(0, start) + text + v.slice(end);
  const pos = start + text.length;
  input.setSelectionRange(pos, pos);
  input.focus();
}
emojiBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleEmojiPanel(); });
document.addEventListener('click', (e) => {
  if (!emojiPanel.contains(e.target) && e.target !== emojiBtn) closeEmojiPanel();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeEmojiPanel(); });

// Bag / Inventory UI next to emoji button — modal window with close button
// פריטי התחלה שניתנים ללבישה
const STARTER_ITEMS = [
  { key: 'Apple',         name: 'תפוח',           type: 'wear-hand',  icon: '🍎' },
  { key: 'StarterShirt',  name: 'חולצת התחלה',   type: 'wear-shirt', icon: '👕' },
  { key: 'StarterPants',  name: 'מכנס התחלה',    type: 'wear-pants', icon: '👖' },
  { key: 'StarterHat',    name: 'כובע התחלה',    type: 'wear-hat',   icon: '🧢' },
];
let shopItems = {};
const inventory = [];

// סינון קטגוריות בחנות / תיק
let currentShopFilter = 'all'; // 'all' | 'shirts' | 'pants' | 'hair' | 'accessories'
let currentBagFilter = 'all';

function getItemCategory(slot, id) {
  if (slot === 'shirt') return 'shirts';
  if (slot === 'pants') return 'pants';
  if (slot === 'hair') return 'hair';
  // כל השאר – אביזרים (חרב, מגן, כובעים, גלימות וכו׳)
  return 'accessories';
}
function addSystemMessage(text) {
  const div = document.createElement('div');
  div.className = 'msg system';
  div.textContent = text;
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}
function positionBagPanel() {
  // מרכזי: אין מיקום יחסי, המודאל ממורכז ע"י Flex על #bagPanel.
  if (bagPanel) { bagPanel.style.left = ''; bagPanel.style.top = ''; }
}
function renderBagPanel() {
  bagPanel.innerHTML = '';
  const win = document.createElement('div');
  win.className = 'bagWindow';
  const header = document.createElement('div');
  header.className = 'bagHeader';
  const title = document.createElement('div');
  title.className = 'title';
  title.textContent = 'תיק — פריטי התחלה';
  const close = document.createElement('button');
  close.className = 'closeBtn';
  close.type = 'button';
  close.textContent = '✕';
  close.addEventListener('click', () => closeBagPanel());
  header.appendChild(title); header.appendChild(close);
  const body = document.createElement('div');
  body.className = 'bagBody';

  // Tabs for categories
  const tabs = document.createElement('div');
  tabs.className = 'tabs';
  const bagCategories = [
    { key: 'all', label: 'הכל' },
    { key: 'shirts', label: 'חולצות' },
    { key: 'pants', label: 'מכנסיים' },
    { key: 'hair', label: 'שיער' },
    { key: 'accessories', label: 'אביזרים' }
  ];
  const activeFilter = currentBagFilter || 'all';
  bagCategories.forEach(cat => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = cat.label;
    btn.className = 'tabBtn' + (activeFilter === cat.key ? ' active' : '');
    btn.addEventListener('click', () => {
      currentBagFilter = cat.key;
      renderBagPanel();
    });
    tabs.appendChild(btn);
  });
  body.appendChild(tabs);

  const grid = document.createElement('div');
  grid.className = 'bagGrid';

  // Helper: קטגוריה לפריטי התחלה
  function starterCategory(item) {
    if (item.type === 'wear-shirt') return 'shirts';
    if (item.type === 'wear-pants') return 'pants';
    if (item.type === 'wear-hat') return 'accessories';
    if (item.type === 'wear-hand') return 'accessories';
    return 'accessories';
  }

  const filter = activeFilter;

  const me = players[myId];

  STARTER_ITEMS.forEach(item => {
    const cat = starterCategory(item);
    if (filter !== 'all' && filter !== cat) return;

    let slot = null;
    if (item.type === 'wear-hand') slot = 'hand';
    else if (item.type === 'wear-shirt') slot = 'shirt';
    else if (item.type === 'wear-pants') slot = 'pants';
    else if (item.type === 'wear-hat') slot = 'hat';

    const isEquipped =
      !!me &&
      !!me.clothes &&
      slot &&
      me.clothes[slot] === item.key;

    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'bagCell' + (isEquipped ? ' equipped' : '');
    const icon = document.createElement('div'); icon.className = 'icon'; icon.textContent = item.icon || '🎒';
    const name = document.createElement('div'); name.className = 'name'; name.textContent = item.name;
    cell.appendChild(icon); cell.appendChild(name);
    cell.addEventListener('click', () => {
      if (!slot) return;
      const meNow = players[myId];
      const currently =
        meNow && meNow.clothes ? meNow.clothes[slot] : null;
      const alreadyOn = currently === item.key;

      if (alreadyOn) {
        // הסר את הפריט מהגוף
        socket.emit('player:equip', { slot, itemId: null });
        addSystemMessage('הורדת: ' + item.name);
      } else {
        // לבש את הפריט
        socket.emit('player:equip', { slot, itemId: item.key });
        if (slot === 'hand') {
          addSystemMessage('לבשת על היד: ' + item.name);
        } else {
          addSystemMessage('לבשת: ' + item.name);
        }
      }
      closeBagPanel();
    });
    grid.appendChild(cell);
  });

  // Add shop items to bag if owned
  if (me && me.inventory) {
    me.inventory.forEach(itemId => {
      const item = shopItems[itemId];
      if (!item) return;
      const cat = getItemCategory(item.slot, itemId);
      if (filter !== 'all' && filter !== cat) return;
      
      const isEquipped =
        !!me &&
        !!me.clothes &&
        me.clothes[item.slot] === itemId;

      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'bagCell' + (isEquipped ? ' equipped' : '');
      
      // Icons based on slot/type
      let iconChar = '🎒';
      if (itemId === 'SpiderManMask') iconChar = '🕷️';
      else if (item.slot === 'hand') iconChar = '🗡️';
      else if (item.slot === 'offhand') iconChar = '🛡️';
      else if (item.slot === 'hat') iconChar = '⛑️';
      else if (item.slot === 'cape') iconChar = '🧣';
      else if (item.slot === 'shirt') iconChar = '👕';
      else if (item.slot === 'pants') iconChar = '👖';
      else if (item.slot === 'hair') iconChar = '💇';

      const icon = document.createElement('div'); icon.className = 'icon'; icon.textContent = iconChar;
      const name = document.createElement('div'); name.className = 'name'; name.textContent = item.name;
      
      cell.appendChild(icon); cell.appendChild(name);
      
      // Click to equip / unequip
      cell.addEventListener('click', () => {
        const meNow = players[myId];
        const current =
          meNow && meNow.clothes ? meNow.clothes[item.slot] : null;
        const alreadyOn = current === itemId;

        if (alreadyOn) {
          socket.emit('player:equip', { slot: item.slot, itemId: null });
          addSystemMessage('הורדת: ' + item.name);
        } else {
          socket.emit('player:equip', { slot: item.slot, itemId: itemId });
          addSystemMessage('לבשת: ' + item.name);
        }
        closeBagPanel();
      });
      
      grid.appendChild(cell);
    });
  }

  body.appendChild(grid);
  win.appendChild(header); win.appendChild(body);
  bagPanel.appendChild(win);
}
function openBagPanel() {
  if (!bagPanel.classList.contains('open')) {
    renderBagPanel();
    bagPanel.classList.add('open');
    bagPanel.setAttribute('aria-hidden', 'false');
  }
}
function closeBagPanel() {
  bagPanel.classList.remove('open');
  bagPanel.setAttribute('aria-hidden', 'true');
}
function toggleBagPanel() {
  if (bagPanel.classList.contains('open')) closeBagPanel(); else openBagPanel();
}
if (bagBtn) {
  bagBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleBagPanel(); });
}
// סגור את התיק רק בלחיצה על הרקע הכהה (לא כשמשנים קטגוריות)
document.addEventListener('click', (e) => {
  if (bagPanel && e.target === bagPanel) closeBagPanel();
});

// Shop UI
function renderShopPanel() {
  shopPanel.innerHTML = '';
  const win = document.createElement('div');
  win.className = 'shopWindow';
  
  const header = document.createElement('div');
  header.className = 'shopHeader';
  const title = document.createElement('div');
  title.className = 'title';
  title.textContent = 'חנות חפצים';
  const close = document.createElement('button');
  close.className = 'closeBtn';
  close.type = 'button';
  close.textContent = '✕';
  close.addEventListener('click', () => closeShopPanel());
  header.appendChild(title); header.appendChild(close);
  
  const body = document.createElement('div');
  body.className = 'shopBody';

  // Tabs for shop categories
  const tabs = document.createElement('div');
  tabs.className = 'tabs';
  const shopCategories = [
    { key: 'all', label: 'הכל' },
    { key: 'shirts', label: 'חולצות' },
    { key: 'pants', label: 'מכנסיים' },
    { key: 'hair', label: 'שיער' },
    { key: 'accessories', label: 'אביזרים' }
  ];
  const activeShopFilter = currentShopFilter || 'all';
  shopCategories.forEach(cat => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = cat.label;
    btn.className = 'tabBtn' + (activeShopFilter === cat.key ? ' active' : '');
    btn.addEventListener('click', () => {
      currentShopFilter = cat.key;
      renderShopPanel();
    });
    tabs.appendChild(btn);
  });
  body.appendChild(tabs);

  const grid = document.createElement('div');
  grid.className = 'shopGrid';
  
  const me = players[myId];
  const myCoins = me ? (me.coins || 0) : 0;
  const myInv = me ? (me.inventory || []) : [];

  const filter = activeShopFilter;

  Object.keys(shopItems).forEach(id => {
    const item = shopItems[id];
    const cat = getItemCategory(item.slot, id);
    if (filter !== 'all' && filter !== cat) return;
    const owned = myInv.includes(id);
    const canAfford = myCoins >= item.cost;
    
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'shopCell';
    if (owned) cell.classList.add('owned');
    else if (!canAfford) cell.classList.add('cant-afford');
    
    let iconChar = '🛒';
    if (id === 'SpiderManMask') iconChar = '🕷️';
    else if (item.slot === 'hand') iconChar = '🗡️';
    else if (item.slot === 'offhand') iconChar = '🛡️';
    else if (item.slot === 'hat') iconChar = '⛑️';
    else if (item.slot === 'cape') iconChar = '🧣';
    else if (item.slot === 'shirt') iconChar = '👕';
    else if (item.slot === 'pants') iconChar = '👖';
    else if (item.slot === 'hair') iconChar = '💇';

    const icon = document.createElement('div'); icon.className = 'icon'; icon.textContent = iconChar;
    const name = document.createElement('div'); name.className = 'name'; name.textContent = item.name;
    const price = document.createElement('div'); price.className = 'price'; 
    price.textContent = owned ? 'נקנה' : `${item.cost} 🪙`;
    
    cell.appendChild(icon); cell.appendChild(name); cell.appendChild(price);
    
    cell.addEventListener('click', () => {
      if (owned) return;
      if (!canAfford) {
        addSystemMessage('אין לך מספיק מטבעות!');
        return;
      }
      // Optimistic update handled by server response usually, but we can emit immediately
      socket.emit('shop:buy', id);
    });
    
    grid.appendChild(cell);
  });
  
  body.appendChild(grid);
  win.appendChild(header); win.appendChild(body);
  shopPanel.appendChild(win);
}

function openShopPanel() {
  if (!shopPanel.classList.contains('open')) {
    renderShopPanel();
    shopPanel.classList.add('open');
    shopPanel.setAttribute('aria-hidden', 'false');
  }
}
function closeShopPanel() {
  shopPanel.classList.remove('open');
  shopPanel.setAttribute('aria-hidden', 'true');
}
function toggleShopPanel() {
  if (shopPanel.classList.contains('open')) closeShopPanel(); else openShopPanel();
}

if (shopBtn) {
  shopBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleShopPanel(); });
}
// סגור את החנות רק בלחיצה על הרקע הכהה (לא כשמשנים קטגוריות)
document.addEventListener('click', (e) => {
  if (shopPanel && e.target === shopPanel) closeShopPanel();
});

// Toggle history overlay
chatToggleBtn.addEventListener('click', () => {
  const open = chatEl.classList.toggle('history-open');
  chatToggleBtn.setAttribute('aria-expanded', String(open));
  chatToggleBtn.textContent = open ? 'סגור היסטוריה' : 'הצג היסטוריה';
  if (open) {
    // scroll to bottom when opening
    messagesEl.scrollTop = messagesEl.scrollHeight;
    messagesEl.setAttribute('aria-hidden', 'false');
  } else {
    messagesEl.setAttribute('aria-hidden', 'true');
  }
});

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (text) socket.emit('chat:message', text);
  chatInput.value = '';
});

socket.on('chat:message', (m) => {
  const div = document.createElement('div');
  div.className = 'msg';
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = m.name + ':';
  const text = document.createElement('span');
  text.textContent = ' ' + m.text;
  div.appendChild(name);
  div.appendChild(text);
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  // show bubble above the speaking player for a few seconds
  // נשתמש ב-performance.now כדי שיהיה תואם לזמן ב-draw()
  bubbles[m.id] = { text: String(m.text || '').slice(0, 200), ts: performance.now() };
});

saveNameBtn.addEventListener('click', () => {
  const n = nameInput.value.trim() || 'שחקן';
  socket.emit('player:updateName', n);
});

// Socket events
socket.on('connect', () => {
  statusEl.textContent = 'מחובר';
  // נסה להתחבר אוטומטית לפי משתמש שנשמר בדפדפן
  tryAutoLogin();
});

socket.on('disconnect', () => {
  statusEl.textContent = 'מנותק';
  if (onlineEl) onlineEl.textContent = 'מחוברים: 0';
});

socket.on('init', (state) => {
  myId = state.id;
  shopItems = state.shopItems || {};
  collectibleTypes = state.collectibleTypes || {};
  Object.keys(state.players).forEach((id) => {
    players[id] = state.players[id];
    // Ensure player has valid tile coordinates (default to center of room)
    if (typeof players[id].tileX !== 'number') {
      players[id].tileX = Math.floor(ROOM_WIDTH / 2);
    }
    if (typeof players[id].tileY !== 'number') {
      players[id].tileY = Math.floor(ROOM_HEIGHT / 2);
    }
    const tileX = players[id].tileX;
    const tileY = players[id].tileY;
    const { x, y } = tileToScreen(tileX, tileY);
    lastPos[id] = { x, y };
    renderPos[id] = { x, y };
    lastAngle[id] = 0;
    walkPhase[id] = 0;
  });
  
  // Initialize camera to center on my player
  const me = players[myId];
  if (me) {
    const tileX = typeof me.tileX === 'number' ? me.tileX : Math.floor(ROOM_WIDTH / 2);
    const tileY = typeof me.tileY === 'number' ? me.tileY : Math.floor(ROOM_HEIGHT / 2);
    const { x, y } = tileToScreen(tileX, tileY);
    CAMERA.x = x;
    CAMERA.y = y;
  }
  if (state.collectibles) {
    Object.keys(state.collectibles).forEach(id => {
      collectibles[id] = state.collectibles[id];
    });
  }
  if (state.leaderboard) {
    leaderboard = state.leaderboard;
    updateLeaderboard();
  }

  // קבל הרשאת מנהל מהשרת (אם המשתמש הנוכחי הוא אחד המנהלים)
  if (typeof state.isAdmin === 'boolean') {
    isAdmin = state.isAdmin;
    updateAdminUi();
  } else {
    isAdmin = false;
    updateAdminUi();
  }
  statusEl.textContent = 'מחובר';
  if (onlineEl) onlineEl.textContent = 'מחוברים: ' + Object.keys(players).length;
  updateScoreDisplay();
  if (isAdmin) renderAdminPanel();

  // ניסוי להפעיל מוזיקת רקע אוטומטית כשנכנסים למשחק (יתכן שבחלק מהדפדפנים יידרש קליק ראשון)
  if (soundEnabled) {
    if (!audioCtx) initAudio();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    startBackgroundMusic();
  }
});

socket.on('player:join', (p) => { 
  players[p.id] = p; 
  const tileX = p.tileX || 0;
  const tileY = p.tileY || 0;
  const { x, y } = tileToScreen(tileX, tileY);
  lastPos[p.id] = { x, y };
  renderPos[p.id] = { x, y };
  lastAngle[p.id] = 0;
  walkPhase[p.id] = 0;
  if (onlineEl) onlineEl.textContent = 'מחוברים: ' + Object.keys(players).length;
  if (isAdmin) renderAdminPanel();
  // צליל חיבור נחמד כאשר שחקן חדש מצטרף
  if (p.id !== myId) {
    playJoinSound();
  }
});
socket.on('player:update', (p) => { 
  // שמור את כל השדות הקיימים (כולל isStarred, isInvisible, coins, score) כדי שלא יאבדו
  if (players[p.id]) {
    const existing = players[p.id];
    // עדכן את כל השדות חוץ ממטבעות וניקוד
    const { coins, score, ...rest } = p;
    Object.assign(existing, rest);
    // עדכן מטבעות וניקוד: תמיד קח מהשרת אם הוא שולח ערך
    if (typeof p.coins === 'number') {
      existing.coins = p.coins;
    }
    if (typeof p.score === 'number') {
      existing.score = p.score;
    }
    
    // עדכן את המיקום האיזומטרי אם tileX/tileY השתנו
    if (typeof p.tileX === 'number' || typeof p.tileY === 'number') {
      const tileX = p.tileX !== undefined ? p.tileX : existing.tileX || 0;
      const tileY = p.tileY !== undefined ? p.tileY : existing.tileY || 0;
      const { x, y } = tileToScreen(tileX, tileY);
      if (!renderPos[p.id]) renderPos[p.id] = { x, y };
      // עדכן מיד את המיקום המחושב
      renderPos[p.id].x = x;
      renderPos[p.id].y = y;
    }
  } else {
    players[p.id] = p;
    // וודא שהמטבעות והניקוד תמיד מספרים
    if (players[p.id].coins === undefined || players[p.id].coins === null) {
      players[p.id].coins = 0;
    }
    if (players[p.id].score === undefined || players[p.id].score === null) {
      players[p.id].score = 0;
    }
    
    // אתחל מיקום איזומטרי
    const tileX = p.tileX || 0;
    const tileY = p.tileY || 0;
    const { x, y } = tileToScreen(tileX, tileY);
    renderPos[p.id] = { x, y };
    lastPos[p.id] = { x, y };
  }
  // עדכן את התצוגה אם זה השחקן שלי
  if (p.id === myId) {
    updateScoreDisplay();
  }
  // עדכן את פאנל המנהלים אם הוא פתוח
  if (isAdmin && adminPanel && adminPanel.classList.contains('open')) {
    renderAdminPanel();
  }
});
socket.on('collectible:spawn', (c) => { collectibles[c.id] = c; });
socket.on('collectible:collected', (data) => {
  delete collectibles[data.collectibleId];
  // עדכן את המטבעות והניקוד של השחקן שאוסף
  if (players[data.playerId]) {
    players[data.playerId].score = data.score;
    players[data.playerId].coins = data.coins;
  }
  if (data.playerId === myId) {
    updateScoreDisplay();
    // הצג אפקט מטבעות בלבד (אין יותר ניקוד / מטבעות כחולים)
    const collectibleType = data.collectibleType;
    const typeInfo = collectibleTypes[collectibleType];
    
    if (typeInfo && typeInfo.givesCoins) {
      const oldCoins = (players[myId]?.coins || 0) - (data.value || 0);
      const coinsGained = data.coins - oldCoins;
      if (coinsGained > 0) {
        showCoinsCollectionEffect(coinsGained);
      }
    }
  }
  if (isAdmin) renderAdminPanel();
});
socket.on('leaderboard:update', (lb) => {
  leaderboard = lb;
  updateLeaderboard();
});
socket.on('admin:coinsGranted', (data) => {
  const amount = data && typeof data.amount === 'number' ? data.amount : 0;
  const fromName = (data && data.fromName) || 'מנהל';
  if (amount > 0) {
    showAdminGiftNotice(amount, fromName);
    // גם הודעת מערכת בצ'אט כדי שהשחקן יראה בהיסטוריה
    addSystemMessage(`קיבלת ${amount} מטבעות ממנהל (${fromName}).`);
  }
});
socket.on('player:leave', (id) => { 
  delete players[id]; 
  delete lastPos[id]; 
  delete renderPos[id];
  delete lastAngle[id]; 
  delete walkPhase[id];
  if (onlineEl) onlineEl.textContent = 'מחוברים: ' + Object.keys(players).length;
  if (isAdmin) renderAdminPanel();
});

// Coins / leaderboard UI functions
function updateScoreDisplay() {
  const me = players[myId];
  if (!scoreDisplay || !me) return;
  scoreDisplay.textContent = `מטבעות: ${me.coins || 0}`;
}

function updateLeaderboard() {
  if (!leaderboardList) return;
  leaderboardList.innerHTML = '';
  if (leaderboard.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'leaderboardEmpty';
    empty.textContent = 'אין תוצאות עדיין';
    leaderboardList.appendChild(empty);
    return;
  }
  leaderboard.forEach((entry, index) => {
    const row = document.createElement('div');
    row.className = 'leaderboardRow';
    if (entry.id === myId) row.classList.add('isMe');
    const rank = document.createElement('span');
    rank.className = 'rank';
    rank.textContent = `${index + 1}.`;
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = entry.name;
    const score = document.createElement('span');
    score.className = 'score';
    score.textContent = `${entry.coins} מטבעות`;
    row.appendChild(rank);
    row.appendChild(name);
    row.appendChild(score);
    leaderboardList.appendChild(row);
  });
}

function showCollectionEffect(points) {
  // Create floating text effect
  const me = players[myId];
  if (!me) return;
  const rp = renderPos[myId] || { x: me.x, y: me.y };
  const effect = {
    text: `+${points}`,
    x: rp.x,
    y: rp.y - 30,
    life: 1.0,
    vy: -30
  };
  collectionEffects.push(effect);
}

function showCoinsAddedEffect(coins) {
  // Create floating text effect for coins added from admin panel
  const me = players[myId];
  if (!me) return;
  const rp = renderPos[myId] || { x: me.x, y: me.y };
  const effect = {
    text: `+${coins} 🪙`,
    x: rp.x,
    y: rp.y - 30,
    life: 1.5,
    vy: -30,
    color: '#FFD700' // Gold color for coins
  };
  collectionEffects.push(effect);
}

function showCoinsCollectionEffect(coins) {
  // Create floating text effect for coins collected from map
  const me = players[myId];
  if (!me) return;
  const rp = renderPos[myId] || { x: me.x, y: me.y };
  const effect = {
    text: `+${coins} 🪙`,
    x: rp.x,
    y: rp.y - 30,
    life: 1.0,
    vy: -30,
    color: '#FFD700' // Gold color for coins
  };
  collectionEffects.push(effect);
}

const collectionEffects = []; // { text, x, y, life, vy }

// חלונית קופצת כאשר מנהל מוסיף לי מטבעות
let adminGiftOverlay = null;
function showAdminGiftNotice(amount, fromName) {
  if (adminGiftOverlay) {
    adminGiftOverlay.remove();
    adminGiftOverlay = null;
  }
  adminGiftOverlay = document.createElement('div');
  adminGiftOverlay.className = 'adminGiftOverlay';
  const win = document.createElement('div');
  win.className = 'adminGiftWindow';

  const header = document.createElement('div');
  header.className = 'adminGiftHeader';
  const title = document.createElement('div');
  title.className = 'title';
  title.textContent = 'מזל טוב!';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'closeBtn';
  closeBtn.textContent = '✕';
  closeBtn.addEventListener('click', () => {
    adminGiftOverlay.remove();
    adminGiftOverlay = null;
  });
  header.appendChild(title);
  header.appendChild(closeBtn);

  const body = document.createElement('div');
  body.className = 'adminGiftBody';
  const msg = document.createElement('p');
  msg.textContent = `מזל טוב! קיבלת ${amount} מטבעות ממנהל.`;
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = `מנהל (${fromName || 'מנהל'}) שלח לך את המתנה הזאת. אפשר להשתמש במטבעות בחנות כדי לקנות חפצים מיוחדים.`;
  body.appendChild(msg);
  body.appendChild(hint);

  win.appendChild(header);
  win.appendChild(body);
  adminGiftOverlay.appendChild(win);
  document.body.appendChild(adminGiftOverlay);

  adminGiftOverlay.addEventListener('click', (e) => {
    if (e.target === adminGiftOverlay) {
      adminGiftOverlay.remove();
      adminGiftOverlay = null;
    }
  });
}

// ציור מיני-מפה בצד ימין
function drawMinimap() {
  if (!minimap || !minimapCtx) return;
  const mw = minimap.width;
  const mh = minimap.height;
  minimapCtx.clearRect(0, 0, mw, mh);

  // רקע
  minimapCtx.fillStyle = '#E8E8E8';
  minimapCtx.fillRect(0, 0, mw, mh);

  const tileSize = Math.min(mw / ROOM_WIDTH, mh / ROOM_HEIGHT) * 0.8;
  const offX = (mw - ROOM_WIDTH * tileSize) / 2;
  const offY = (mh - ROOM_HEIGHT * tileSize) / 2;

  // Draw room tiles
  minimapCtx.fillStyle = '#F5F5DC';
  for (let ty = 0; ty < ROOM_HEIGHT; ty++) {
    for (let tx = 0; tx < ROOM_WIDTH; tx++) {
      const x = offX + tx * tileSize;
      const y = offY + ty * tileSize;
      minimapCtx.fillRect(x, y, tileSize, tileSize);
      minimapCtx.strokeStyle = '#DDD';
      minimapCtx.strokeRect(x, y, tileSize, tileSize);
    }
  }

  // שחקנים
  for (const id in players) {
    const p = players[id];
    if (p.isInvisible && id !== myId) continue;
    const x = offX + (p.tileX || 0) * tileSize + tileSize / 2;
    const y = offY + (p.tileY || 0) * tileSize + tileSize / 2;
    minimapCtx.beginPath();
    if (id === myId) {
      minimapCtx.fillStyle = '#00e0ff';
      minimapCtx.arc(x, y, 3, 0, Math.PI * 2);
    } else {
      minimapCtx.fillStyle = '#333';
      minimapCtx.arc(x, y, 2, 0, Math.PI * 2);
    }
    minimapCtx.fill();
  }
}

// קליק על המיני-מפה – התשגרות למיקום שנבחר
if (minimap) {
  minimap.addEventListener('click', (e) => {
    const rect = minimap.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const mw = minimap.width;
    const mh = minimap.height;
    const tileSize = Math.min(mw / ROOM_WIDTH, mh / ROOM_HEIGHT) * 0.8;
    const offX = (mw - ROOM_WIDTH * tileSize) / 2;
    const offY = (mh - ROOM_HEIGHT * tileSize) / 2;

    const tileX = Math.floor((mx - offX) / tileSize);
    const tileY = Math.floor((my - offY) / tileSize);
    
    if (tileX >= 0 && tileX < ROOM_WIDTH && tileY >= 0 && tileY < ROOM_HEIGHT) {
      socket.emit('player:moveToTile', { tileX, tileY });
    }
  });
}

// כפתור מפה: שלושה מצבים – קטנה, גדולה, מוסתרת לגמרי
if (minimapToggleBtn && minimapContainer) {
  function applyMinimapState() {
    minimapContainer.classList.remove('expanded');
    if (minimapState === 'large') {
      minimapContainer.classList.add('expanded');
    }
    updateMinimapSize();

    if (minimapState === 'hidden') {
      minimapToggleBtn.textContent = 'פתח מפה';
    } else if (minimapState === 'normal') {
      minimapToggleBtn.textContent = 'מפה קטנה';
    } else {
      minimapToggleBtn.textContent = 'מפה גדולה';
    }
  }

  minimapToggleBtn.addEventListener('click', () => {
    // מעבר בין המצבים: קטנה → גדולה → מוסתרת → קטנה → ...
    if (minimapState === 'normal') {
      minimapState = 'large';
    } else if (minimapState === 'large') {
      minimapState = 'hidden';
    } else {
      minimapState = 'normal';
    }
    applyMinimapState();
  });

  // הגדר מצב התחלתי
  applyMinimapState();
}

// כפתור סאונד – הפעלת / כיבוי צלילים
if (soundToggleBtn) {
  soundToggleBtn.addEventListener('click', async () => {
    soundEnabled = !soundEnabled;
    if (soundEnabled) {
      if (!audioCtx) initAudio();
      if (audioCtx.state === 'suspended') await audioCtx.resume();
      soundToggleBtn.textContent = '🔊';
      startBackgroundMusic();
    } else {
      soundToggleBtn.textContent = '🔇';
      stopBackgroundMusic();
    }
  });
}

// Leaderboard panel controls
if (leaderboardBtn) {
  leaderboardBtn.addEventListener('click', () => {
    leaderboardPanel.classList.add('open');
    leaderboardPanel.setAttribute('aria-hidden', 'false');
    socket.emit('leaderboard:request');
  });
}
if (closeLeaderboard) {
  closeLeaderboard.addEventListener('click', () => {
    leaderboardPanel.classList.remove('open');
    leaderboardPanel.setAttribute('aria-hidden', 'true');
  });
}
document.addEventListener('click', (e) => {
  if (leaderboardPanel && !leaderboardPanel.contains(e.target) && e.target !== leaderboardBtn) {
    leaderboardPanel.classList.remove('open');
    leaderboardPanel.setAttribute('aria-hidden', 'true');
  }
});

// Simple admin dashboard (local only, with basic "secret" prompt)
function renderAdminPanel() {
  if (!adminPanel || !adminStats || !adminPlayers) return;

  const me = players[myId];
  const playerCount = Object.keys(players).length;
  const collectibleCount = Object.keys(collectibles).length;
  const speed = world && typeof world.speed === 'number' ? world.speed : '—';

  adminStats.innerHTML = `
    <div><strong>שחקנים מחוברים:</strong> ${playerCount}</div>
    <div><strong>אוספים במפה:</strong> ${collectibleCount}</div>
    <div><strong>גודל חדר:</strong> ${ROOM_WIDTH} × ${ROOM_HEIGHT} אריחים</div>
    ${me ? `<div class="meLine"><strong>את/ה:</strong> ${me.name || 'שחקן'} (מטבעות: ${me.coins || 0})</div>` : ''}
  `;

  // כפתורי קיצור להוספת מטבעות לעצמי ישירות מהכותרת
  if (me) {
    const selfControls = document.createElement('div');
    selfControls.style.marginTop = '6px';
    selfControls.style.display = 'flex';
    selfControls.style.gap = '6px';

    const add50 = document.createElement('button');
    add50.type = 'button';
    add50.textContent = '+50 🪙 לעצמי';
    add50.className = 'adminSelfCoinsBtn';
    add50.addEventListener('click', () => {
      // עדכון מקומי מהיר
      const mePlayer = players[myId];
      if (!mePlayer) return;
      mePlayer.coins = (mePlayer.coins || 0) + 50;
      updateScoreDisplay();
      showCoinsAddedEffect(50);
      renderAdminPanel();
      socket.emit('admin:addCoins', { targetId: myId, amount: 50 });
    });

    const add500 = document.createElement('button');
    add500.type = 'button';
    add500.textContent = '+500 🪙 לעצמי';
    add500.className = 'adminSelfCoinsBtn';
    add500.addEventListener('click', () => {
      const mePlayer = players[myId];
      if (!mePlayer) return;
      mePlayer.coins = (mePlayer.coins || 0) + 500;
      updateScoreDisplay();
      showCoinsAddedEffect(500);
      renderAdminPanel();
      socket.emit('admin:addCoins', { targetId: myId, amount: 500 });
    });

    selfControls.appendChild(add50);
    selfControls.appendChild(add500);
    adminStats.appendChild(selfControls);
  }

  adminPlayers.innerHTML = '';
  if (playerCount === 0) {
    const empty = document.createElement('div');
    empty.textContent = 'אין שחקנים מחוברים כרגע.';
    empty.style.color = '#888';
    adminPlayers.appendChild(empty);
    return;
  }

  Object.values(players).forEach(p => {
    const row = document.createElement('div');
    row.className = 'adminPlayerRow' + (p.id === myId ? ' me' : '');

    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = p.name || 'שחקן';

    const id = document.createElement('div');
    id.className = 'id';
    id.textContent = p.id;

    const score = document.createElement('div');
    score.className = 'score';
  score.textContent = `${p.coins || 0} 🪙`;

    const controls = document.createElement('div');
    controls.className = 'controls';

    // כפתור כוכב מנהל – רלוונטי רק לעצמי (אבל כולם רואים את הכוכב במשחק)
    if (p.id === myId) {
      const starBtn = document.createElement('button');
      starBtn.type = 'button';
      const starred = !!p.isStarred;
      starBtn.textContent = starred ? '⭐' : '☆';
      starBtn.title = 'לבוש כוכב מנהל (כוכב שיופיע לכולם)';
      if (starred) starBtn.classList.add('is-on');
      starBtn.addEventListener('click', () => {
        const player = players[p.id];
        if (!player) return;
        const next = !player.isStarred;
        player.isStarred = next;        // עדכון מקומי כדי שהכפתור והכוכב יגיבו מיד
        renderAdminPanel();
        socket.emit('admin:setFlags', { targetId: p.id, isStarred: next });
      });
      controls.appendChild(starBtn);
    }

    const invisBtn = document.createElement('button');
    invisBtn.type = 'button';
    invisBtn.textContent = p.isInvisible ? '👻' : '👁️';
    invisBtn.title = 'הפוך לבלתי נראה לשחקנים רגילים';
    if (p.isInvisible) invisBtn.classList.add('is-on');
    invisBtn.addEventListener('click', () => {
      const player = players[p.id];
      if (!player) return;
      const nextInv = !player.isInvisible;
      player.isInvisible = nextInv;     // עדכון מקומי מיידי
      renderAdminPanel();
      socket.emit('admin:setFlags', { targetId: p.id, isInvisible: nextInv });
    });

    controls.appendChild(invisBtn);

    // כפתור להוספת מטבעות - עם תפריט נפתח
    const addCoinsContainer = document.createElement('div');
    addCoinsContainer.className = 'adminAddCoinsContainer';
    
    const addCoinsBtn = document.createElement('button');
    addCoinsBtn.type = 'button';
    addCoinsBtn.textContent = '🪙+';
    addCoinsBtn.title = 'הוסף מטבעות לשחקן';
    addCoinsBtn.className = 'adminAddCoinsBtn';
    
    const addCoinsMenu = document.createElement('div');
    addCoinsMenu.className = 'adminAddCoinsMenu';
    addCoinsMenu.style.display = 'none';
    
    // כפתורים מהירים
    const quickAmounts = [10, 50, 100, 500];
    quickAmounts.forEach(amt => {
      const quickBtn = document.createElement('button');
      quickBtn.type = 'button';
      quickBtn.textContent = `+${amt}`;
      quickBtn.className = 'adminAddCoinsQuickBtn';
      quickBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        addCoinsToPlayer(p.id, amt);
        addCoinsMenu.style.display = 'none';
      });
      addCoinsMenu.appendChild(quickBtn);
    });
    
    // כפתור להזנה ידנית
    const customBtn = document.createElement('button');
    customBtn.type = 'button';
    customBtn.textContent = 'הזן סכום...';
    customBtn.className = 'adminAddCoinsCustomBtn';
    customBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      addCoinsMenu.style.display = 'none';
      const amount = prompt(`כמה מטבעות להוסיף ל-${p.name || 'שחקן'}?`, '10');
      if (amount === null) return;
      const num = parseInt(amount, 10);
      if (isNaN(num) || num <= 0) {
        alert('אנא הכנס מספר חיובי');
        return;
      }
      addCoinsToPlayer(p.id, num);
    });
    addCoinsMenu.appendChild(customBtn);
    
    addCoinsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isVisible = addCoinsMenu.style.display !== 'none';
      addCoinsMenu.style.display = isVisible ? 'none' : 'block';
    });
    
    // סגור תפריט כשלוחצים מחוץ לו
    document.addEventListener('click', (e) => {
      if (!addCoinsContainer.contains(e.target)) {
        addCoinsMenu.style.display = 'none';
      }
    });
    
    addCoinsContainer.appendChild(addCoinsBtn);
    addCoinsContainer.appendChild(addCoinsMenu);
    controls.appendChild(addCoinsContainer);
    
    // פונקציה להוספת מטבעות עם אנימציה
    function addCoinsToPlayer(playerId, amount) {
      const player = players[playerId];
      if (!player) return;
      
      // עדכון מקומי מיידי (optimistic update)
      const oldCoins = player.coins || 0;
      player.coins = oldCoins + amount;
      
      // עדכן תצוגה
      if (player.id === myId) {
        updateScoreDisplay();
        // אנימציה ויזואלית
        showCoinsAddedEffect(amount);
      }
      
      // עדכן את הפאנל מיד
      renderAdminPanel();
      
      // שלח לשרת
      socket.emit('admin:addCoins', { targetId: playerId, amount: amount });
    }
    row.appendChild(name);
    row.appendChild(id);
    row.appendChild(score);
    row.appendChild(controls);
    adminPlayers.appendChild(row);
  });

  // ---- רשימת כל המשתמשים הרשומים (אונליין / אופליין) ----
  if (adminUsers) {
    adminUsers.innerHTML = '';
    if (!adminUsersSnapshot || adminUsersSnapshot.length === 0) {
      const loading = document.createElement('div');
      loading.textContent = 'טוען רשימת משתמשים...';
      loading.style.color = '#888';
      adminUsers.appendChild(loading);
    } else {
      adminUsersSnapshot.forEach(u => {
        const row = document.createElement('div');
        row.className = 'adminUserRow';

        const name = document.createElement('div');
        name.className = 'name';
        name.textContent = u.username;

        const status = document.createElement('div');
        status.className = 'status';
        status.textContent = u.online ? 'מחובר' : 'אופליין';
        status.style.color = u.online ? '#4caf50' : '#888';

        const coins = document.createElement('div');
        coins.className = 'coins';
        coins.textContent = `${u.coins || 0} 🪙`;

        row.appendChild(name);
        row.appendChild(status);
        row.appendChild(coins);
        adminUsers.appendChild(row);
      });
    }
  }
}

if (adminBtn && adminPanel) {
  // כפתור פאנל מנהלים זמין רק למשתמשים שהשרת סימן כמנהלים (למשל lior / liorman)
  adminBtn.addEventListener('click', () => {
    if (!isAdmin) {
      alert('רק מנהלים מורשים יכולים לפתוח את פאנל המנהלים.');
        return;
      }
    // בקש מהשרת תמונת מצב עדכנית של כל המשתמשים הרשומים
    socket.emit('admin:requestUsers');
    renderAdminPanel();
    adminPanel.classList.add('open');
    adminPanel.setAttribute('aria-hidden', 'false');
  });
}

// קבלת תמונת מצב של כל המשתמשים הרשומים מהשרת
socket.on('admin:usersSnapshot', (payload) => {
  if (!payload || !Array.isArray(payload.users)) return;
  adminUsersSnapshot = payload.users;
  if (isAdmin && adminPanel && adminPanel.classList.contains('open')) {
    renderAdminPanel();
  }
});

if (closeAdmin && adminPanel) {
  closeAdmin.addEventListener('click', () => {
    adminPanel.classList.remove('open');
    adminPanel.setAttribute('aria-hidden', 'true');
  });
}

document.addEventListener('click', (e) => {
  if (
    adminPanel &&
    adminPanel.classList.contains('open') &&
    !adminPanel.contains(e.target) &&
    e.target !== adminBtn
  ) {
    adminPanel.classList.remove('open');
    adminPanel.setAttribute('aria-hidden', 'true');
  }
});

// Drawing helpers for a simple humanoid sprite
function roundedRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, Math.abs(w)/2, Math.abs(h)/2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

// Isometric 2.5D character spritesheet system (Woozworld-style)
// Directions: 0=Down, 1=Left, 2=Up, 3=Right (isometric view)
const SPRITE_WIDTH = 32;
const SPRITE_HEIGHT = 48;
const SPRITE_FRAMES = 4; // frames per direction

// Generate simple placeholder spritesheet
function createCharacterSpritesheet(color, clothes) {
  const canvas = document.createElement('canvas');
  canvas.width = SPRITE_WIDTH * SPRITE_FRAMES;
  canvas.height = SPRITE_HEIGHT * 4; // 4 directions
  const ctx = canvas.getContext('2d');
  
  // Draw placeholder sprites for each direction and frame
  for (let dir = 0; dir < 4; dir++) {
    for (let frame = 0; frame < SPRITE_FRAMES; frame++) {
      const x = frame * SPRITE_WIDTH;
      const y = dir * SPRITE_HEIGHT;
      
      ctx.save();
      ctx.translate(x + SPRITE_WIDTH / 2, y + SPRITE_HEIGHT); // Anchor at feet
      
      // Body (base layer) - draws head, body, arms, legs (but not face details yet)
      drawSpriteBodyBase(ctx, dir, frame, color);
      
      // Clothes layers (before hair so hair appears on top)
      if (clothes) {
        if (clothes.shirt) drawSpriteShirt(ctx, dir, frame, clothes.shirt);
        if (clothes.pants) drawSpritePants(ctx, dir, frame, clothes.pants);
      }
      
      // Hair (drawn before face details in profile view, so face details appear on top)
      if (clothes && clothes.hair) {
        drawSpriteHair(ctx, dir, frame, clothes.hair);
      }
      
      // Face details (eyes, nose, mouth) - drawn after hair so they're always visible
      drawSpriteFaceDetails(ctx, dir, frame);
      
      // Hat (drawn last, on top of everything)
      if (clothes && clothes.hat) {
        drawSpriteHat(ctx, dir, frame, clothes.hat);
      }
      
      ctx.restore();
    }
  }
  
  return canvas;
}

// Draw body base layer (head and body, without face details)
function drawSpriteBodyBase(ctx, dir, frame, color) {
  const walkOffset = Math.sin(frame * Math.PI * 0.5) * 2;
  
  // Body (torso)
  ctx.fillStyle = color;
  ctx.fillRect(-8, -30, 16, 20);
  
  // Head
  ctx.fillStyle = '#FFDBAC'; // Skin color
  ctx.beginPath();
  ctx.arc(0, -35 + walkOffset, 8, 0, Math.PI * 2);
  ctx.fill();
  
  // Arms (swinging based on frame)
  const armSwing = Math.sin(frame * Math.PI * 0.5) * 3;
  ctx.fillStyle = color;
  ctx.fillRect(-12, -25, 4, 12 + armSwing);
  ctx.fillRect(8, -25, 4, 12 - armSwing);
  
  // Legs (walking animation)
  const legOffset = Math.sin(frame * Math.PI * 0.5) * 3;
  ctx.fillStyle = color;
  ctx.fillRect(-6, -10, 4, 10 + legOffset);
  ctx.fillRect(2, -10, 4, 10 - legOffset);
}

// Draw face details (eyes, nose, mouth) - drawn after hair so they're always visible
function drawSpriteFaceDetails(ctx, dir, frame) {
  const walkOffset = Math.sin(frame * Math.PI * 0.5) * 2;
  
  // Eyes - white part (profile view for Left/Right directions)
  ctx.fillStyle = '#ffffff';
  if (dir === 0 || dir === 2) { // Down or Up - both eyes visible (front view)
    ctx.beginPath();
    ctx.arc(-3, -38 + walkOffset, 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(3, -38 + walkOffset, 1.6, 0, Math.PI * 2);
    ctx.fill();
  } else if (dir === 1) { // Left - profile view, only left eye visible
    ctx.beginPath();
    ctx.arc(-3, -38 + walkOffset, 1.6, 0, Math.PI * 2);
    ctx.fill();
    // Draw profile nose line
    ctx.strokeStyle = '#8a5a33';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(-3, -38 + walkOffset);
    ctx.lineTo(-5, -35 + walkOffset);
    ctx.stroke();
  } else { // Right - profile view, only right eye visible
    ctx.beginPath();
    ctx.arc(3, -38 + walkOffset, 1.6, 0, Math.PI * 2);
    ctx.fill();
    // Draw profile nose line
    ctx.strokeStyle = '#8a5a33';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(3, -38 + walkOffset);
    ctx.lineTo(5, -35 + walkOffset);
    ctx.stroke();
  }
  
  // Pupils (אישונים) - profile view for Left/Right
  ctx.fillStyle = '#111111';
  if (dir === 0 || dir === 2) { // Down or Up - both pupils (front view)
    ctx.beginPath();
    ctx.arc(-3, -37.5 + walkOffset, 0.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(3, -37.5 + walkOffset, 0.7, 0, Math.PI * 2);
    ctx.fill();
  } else if (dir === 1) { // Left - profile view, only left pupil
    ctx.beginPath();
    ctx.arc(-3, -37.5 + walkOffset, 0.7, 0, Math.PI * 2);
    ctx.fill();
  } else { // Right - profile view, only right pupil
    ctx.beginPath();
    ctx.arc(3, -37.5 + walkOffset, 0.7, 0, Math.PI * 2);
    ctx.fill();
  }
  
  // Nose (אף) - profile view for Left/Right
  ctx.strokeStyle = '#8a5a33';
  ctx.lineWidth = 0.6;
  ctx.lineCap = 'round';
  if (dir === 0 || dir === 2) { // Down or Up - front view, center nose
    ctx.beginPath();
    ctx.moveTo(0, -36 + walkOffset);
    ctx.lineTo(0, -35 + walkOffset);
    ctx.stroke();
  } else if (dir === 1) { // Left - profile view, nose on left side
    ctx.beginPath();
    ctx.moveTo(-3, -36 + walkOffset);
    ctx.lineTo(-5, -35 + walkOffset);
    ctx.stroke();
  } else { // Right - profile view, nose on right side
    ctx.beginPath();
    ctx.moveTo(3, -36 + walkOffset);
    ctx.lineTo(5, -35 + walkOffset);
    ctx.stroke();
  }
  
  // Mouth (פה) - profile view for Left/Right
  const mouthY = -33.5 + walkOffset;
  const mouthW = 4.4;
  const mouthH = 2.4;
  if (dir === 0 || dir === 2) { // Down or Up - front view, center mouth
    // Mouth outline
    ctx.fillStyle = '#5b2b2b';
    ctx.beginPath();
    ctx.ellipse(0, mouthY, mouthW/2, mouthH/2, 0, 0, Math.PI * 2);
    ctx.fill();
    // Teeth (upper)
    ctx.fillStyle = '#f8f8f8';
    ctx.beginPath();
    ctx.rect(-mouthW/2 + 0.2, mouthY - mouthH/2 + 0.1, mouthW - 0.4, mouthH/2);
    ctx.fill();
    // Tongue (lower)
    ctx.fillStyle = '#d55454';
    ctx.beginPath();
    ctx.arc(0, mouthY + mouthH/4, mouthW/3, 0, Math.PI, false);
    ctx.fill();
  } else if (dir === 1) { // Left - profile view, mouth on left side
    ctx.fillStyle = '#5b2b2b';
    ctx.beginPath();
    ctx.ellipse(-2, mouthY, mouthW/3, mouthH/2, 0, 0, Math.PI * 2);
    ctx.fill();
  } else { // Right - profile view, mouth on right side
    ctx.fillStyle = '#5b2b2b';
    ctx.beginPath();
    ctx.ellipse(2, mouthY, mouthW/3, mouthH/2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  
  // Arms (swinging based on frame)
  const armSwing = Math.sin(frame * Math.PI * 0.5) * 3;
  ctx.fillStyle = color;
  ctx.fillRect(-12, -25, 4, 12 + armSwing);
  ctx.fillRect(8, -25, 4, 12 - armSwing);
  
  // Legs (walking animation)
  const legOffset = Math.sin(frame * Math.PI * 0.5) * 3;
  ctx.fillStyle = color;
  ctx.fillRect(-6, -10, 4, 10 + legOffset);
  ctx.fillRect(2, -10, 4, 10 - legOffset);
}

// Draw hair layer (rotates with direction, shows profile for Left/Right)
function drawSpriteHair(ctx, dir, frame, hairType) {
  const walkOffset = Math.sin(frame * Math.PI * 0.5) * 2;
  
  let hairColor = '#654321'; // Brown hair (default)
  let hairDarkColor = '#4a2f1a';
  if (hairType === 'BlondeHair') {
    hairColor = '#FFD700';
    hairDarkColor = '#DAA520';
  } else if (hairType === 'RedHair') {
    hairColor = '#A52A2A';
    hairDarkColor = '#8B1A1A';
  }
  
  ctx.fillStyle = hairColor;
  ctx.strokeStyle = hairDarkColor;
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'round';
  
  if (dir === 0 || dir === 2) { // Down or Up - front view
    // Hair top (crown) - above head, not covering face
    ctx.beginPath();
    ctx.arc(0, -42 + walkOffset, 7, Math.PI * 0.75, Math.PI * 0.25, false);
    ctx.fill();
    
    // Hair sides (behind head, not in front)
    ctx.beginPath();
    ctx.arc(-6, -38 + walkOffset, 5, Math.PI * 0.5, Math.PI * 1.5, false);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(6, -38 + walkOffset, 5, Math.PI * 1.5, Math.PI * 0.5, false);
    ctx.fill();
    
    // Hair back (behind head)
    ctx.beginPath();
    ctx.arc(0, -35 + walkOffset, 8, Math.PI * 0.3, Math.PI * 0.7, true);
    ctx.fill();
    
    // Hair details (strands)
    ctx.beginPath();
    ctx.moveTo(-2, -42 + walkOffset);
    ctx.lineTo(-1, -40 + walkOffset);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -43 + walkOffset);
    ctx.lineTo(0, -41 + walkOffset);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(2, -42 + walkOffset);
    ctx.lineTo(1, -40 + walkOffset);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-6, -38 + walkOffset);
    ctx.lineTo(-5, -36 + walkOffset);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(6, -38 + walkOffset);
    ctx.lineTo(5, -36 + walkOffset);
    ctx.stroke();
  } else if (dir === 1) { // Left - profile view, hair on BACK (not covering face)
    // In profile left: face is on right side, hair should be on left/back (behind head)
    // Hair behind head (not covering face - face is visible on right)
    ctx.beginPath();
    ctx.arc(-6, -38 + walkOffset, 6, Math.PI * 0.3, Math.PI * 1.2, false);
    ctx.fill();
    
    // Hair top (behind, not covering)
    ctx.beginPath();
    ctx.arc(-3, -42 + walkOffset, 5, Math.PI * 0.5, Math.PI * 1.5, false);
    ctx.fill();
    
    // Hair back (behind head)
    ctx.beginPath();
    ctx.arc(-4, -35 + walkOffset, 7, Math.PI * 0.2, Math.PI * 0.8, true);
    ctx.fill();
    
    // Hair strands (behind head only, not covering face)
    ctx.beginPath();
    ctx.moveTo(-6, -40 + walkOffset);
    ctx.lineTo(-5, -38 + walkOffset);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-4, -42 + walkOffset);
    ctx.lineTo(-3, -40 + walkOffset);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-8, -36 + walkOffset);
    ctx.lineTo(-7, -34 + walkOffset);
    ctx.stroke();
    
    // Small hair strands on top-back (not covering face)
    ctx.beginPath();
    ctx.moveTo(-2, -43 + walkOffset);
    ctx.lineTo(-1, -41 + walkOffset);
    ctx.stroke();
  } else { // Right - profile view, hair on BACK (not covering face)
    // In profile right: face is on left side, hair should be on right/back (behind head)
    // Hair behind head (not covering face - face is visible on left)
    ctx.beginPath();
    ctx.arc(6, -38 + walkOffset, 6, Math.PI * 0.8, Math.PI * 1.7, false);
    ctx.fill();
    
    // Hair top (behind, not covering)
    ctx.beginPath();
    ctx.arc(3, -42 + walkOffset, 5, Math.PI * 1.5, Math.PI * 0.5, false);
    ctx.fill();
    
    // Hair back (behind head)
    ctx.beginPath();
    ctx.arc(4, -35 + walkOffset, 7, Math.PI * 1.2, Math.PI * 1.8, true);
    ctx.fill();
    
    // Hair strands (behind head only, not covering face)
    ctx.beginPath();
    ctx.moveTo(6, -40 + walkOffset);
    ctx.lineTo(5, -38 + walkOffset);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(4, -42 + walkOffset);
    ctx.lineTo(3, -40 + walkOffset);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(8, -36 + walkOffset);
    ctx.lineTo(7, -34 + walkOffset);
    ctx.stroke();
    
    // Small hair strands on top-back (not covering face)
    ctx.beginPath();
    ctx.moveTo(2, -43 + walkOffset);
    ctx.lineTo(1, -41 + walkOffset);
    ctx.stroke();
  }
}

// Draw shirt layer
function drawSpriteShirt(ctx, dir, frame, shirtType) {
  let shirtColor = '#4A90E2';
  if (shirtType === 'ShadowShirt') shirtColor = '#222';
  else if (shirtType === 'SkyShirt') shirtColor = '#4fa3ff';
  else if (shirtType === 'StarterShirt') shirtColor = '#666';
  
  ctx.fillStyle = shirtColor;
  ctx.fillRect(-8, -28, 16, 18);
}

// Draw pants layer
function drawSpritePants(ctx, dir, frame, pantsType) {
  let pantsColor = '#2C3E50';
  if (pantsType === 'ShadowPants') pantsColor = '#222';
  else if (pantsType === 'SkyPants') pantsColor = '#4fa3ff';
  else if (pantsType === 'StarterPants') pantsColor = '#555';
  
  const legOffset = Math.sin(frame * Math.PI * 0.5) * 3;
  ctx.fillStyle = pantsColor;
  ctx.fillRect(-6, -10, 4, 10 + legOffset);
  ctx.fillRect(2, -10, 4, 10 - legOffset);
}

// Draw hat layer
function drawSpriteHat(ctx, dir, frame, hatType) {
  const walkOffset = Math.sin(frame * Math.PI * 0.5) * 2;
  
  if (hatType === 'SpiderManMask') {
    // Spider-Man mask
    ctx.fillStyle = '#c41e3a';
    ctx.beginPath();
    ctx.arc(0, -38 + walkOffset, 7, 0, Math.PI * 2);
    ctx.fill();
    
    // Eyes
    ctx.fillStyle = '#fff';
    ctx.fillRect(-4, -40 + walkOffset, 3, 2);
    ctx.fillRect(1, -40 + walkOffset, 3, 2);
  }
}

// Character sprite cache
const spriteCache = new Map();

function getCharacterSprite(color, clothes) {
  const key = `${color}_${JSON.stringify(clothes)}`;
  if (!spriteCache.has(key)) {
    spriteCache.set(key, createCharacterSpritesheet(color, clothes || {}));
  }
  return spriteCache.get(key);
}

// Calculate direction from movement (for isometric view)
// In isometric: 0=Down (south), 1=Left (west), 2=Up (north), 3=Right (east)
function getDirectionFromMovement(vx, vy) {
  // If not moving, default to down
  if (Math.abs(vx) < 0.1 && Math.abs(vy) < 0.1) {
    return 0; // Down
  }
  
  // In isometric view, movement in screen space:
  // Moving right in screen = east = direction 3
  // Moving left in screen = west = direction 1
  // Moving down in screen = south = direction 0
  // Moving up in screen = north = direction 2
  
  // Calculate angle from movement vector
  const angle = Math.atan2(vy, vx);
  
  // Convert angle to isometric direction
  // Isometric view rotated 45 degrees, so we adjust
  if (angle >= -Math.PI/4 && angle < Math.PI/4) {
    return 3; // Right (east)
  } else if (angle >= Math.PI/4 && angle < 3*Math.PI/4) {
    return 2; // Up (north)
  } else if (angle >= 3*Math.PI/4 || angle < -3*Math.PI/4) {
    return 1; // Left (west)
  } else {
    return 0; // Down (south)
  }
}

// Draw humanoid character - simple version (old style)
function drawHumanoid(x, y, isMe, color, phase, amp, scale = 1, clothes = {}, direction = 0) {
  // Use the old simple drawing function
  drawHumanoidOld(x, y, isMe, color, phase, amp, scale, clothes);
}

// OLD drawHumanoid function - keeping for reference but will be replaced
function drawHumanoidOld(x, y, isMe, color, phase, amp, scale = 1, clothes = {}) {
  const s = scale;
  // Shadow
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath();
  ctx.ellipse(x, y + 14*s, 14*s, 6*s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Cape (Behind everything)
  if (clothes && clothes.cape === 'MagicCape') {
    ctx.save();
    ctx.translate(x, y + Math.sin(phase*2)*2*s);
    ctx.fillStyle = '#9370db'; // Purple
    ctx.beginPath();
    ctx.moveTo(-6*s, -8*s);
    ctx.lineTo(6*s, -8*s);
    ctx.lineTo(8*s + Math.sin(phase)*4*s, 16*s);
    ctx.lineTo(-8*s + Math.sin(phase)*4*s, 16*s);
    ctx.fill();
    ctx.restore();
  }

  // Bobbing while walking
  const bob = Math.sin(phase * 2) * 1.5 * amp * s;

  ctx.save();
  ctx.translate(x, y + bob);

  // Torso – גוף בסיס + שכבת חולצה "על" הגוף
  let baseTorsoColor = '#caa37a'; // צבע גוף ברירת מחדל מתחת לבגדים
  ctx.fillStyle = baseTorsoColor;
  ctx.strokeStyle = '#222';        // בלי מסגרת לבנה מיוחדת לשחקן שלי
  ctx.lineWidth = 2 * s;

  // צורת גוף אנושית: כתפיים, מותניים, אגן
  ctx.beginPath();
  // כתף שמאל
  ctx.moveTo(-6*s, -8*s);
  // כתף ימין
  ctx.lineTo(6*s, -8*s);
  // צד ימין – ירידה מהכתף דרך החזה למותן
  ctx.quadraticCurveTo(7*s, -2*s, 4.5*s, 2*s);
  // צד ימין – מהמותן לאגן
  ctx.quadraticCurveTo(3.5*s, 6*s, 2.5*s, 9*s);
  // תחתית אגן
  ctx.quadraticCurveTo(0, 12*s, -2.5*s, 9*s);
  // צד שמאל – אגן למותן
  ctx.quadraticCurveTo(-3.5*s, 6*s, -4.5*s, 2*s);
  // צד שמאל – מותן לחזה ולכתף
  ctx.quadraticCurveTo(-7*s, -2*s, -6*s, -8*s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // שכבת חולצה מעל הגוף – נראית כמו בגד עם שרוולים וצווארון
  if (clothes && clothes.shirt) {
    let shirtColor = color || '#3b6cff';
    let accent = '#ffffff';
    if (clothes.shirt === 'GalaxyShirt') {
      shirtColor = '#201a4f';
      accent = '#8ab4ff';
    } else if (clothes.shirt === 'ForestShirt') {
      shirtColor = '#1f5c3a';
      accent = '#a6e3b4';
    } else if (clothes.shirt === 'StarterShirt') {
      shirtColor = '#3465a4';
      accent = '#d0e4ff';
    }

    // גוף החולצה
    ctx.fillStyle = shirtColor;
    ctx.beginPath();
    // קווי מתאר זהים לגוף אבל מעט פנימה כדי לתת תחושה של שכבה
    ctx.moveTo(-5.8*s, -8*s);
    ctx.lineTo(5.8*s, -8*s);
    ctx.quadraticCurveTo(6.8*s, -2*s, 4.2*s, 2*s);
    ctx.quadraticCurveTo(3.2*s, 5.5*s, 2.2*s, 8.3*s);
    ctx.quadraticCurveTo(0, 10.8*s, -2.2*s, 8.3*s);
    ctx.quadraticCurveTo(-3.2*s, 5.5*s, -4.2*s, 2*s);
    ctx.quadraticCurveTo(-6.8*s, -2*s, -5.8*s, -8*s);
    ctx.closePath();
    ctx.fill();

    // צווארון V קטן
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.2*s;
    ctx.beginPath();
    ctx.moveTo(-2.2*s, -8*s);
    ctx.lineTo(0, -4.5*s);
    ctx.lineTo(2.2*s, -8*s);
    ctx.stroke();

    // שרוולים קצרים בצידי הכתפיים
    ctx.fillStyle = shirtColor;
    // שרוול שמאל
    ctx.beginPath();
    ctx.moveTo(-6*s, -8*s);
    ctx.lineTo(-8*s, -6*s);
    ctx.lineTo(-7*s, -3.5*s);
    ctx.lineTo(-5.6*s, -5*s);
    ctx.closePath();
    ctx.fill();
    // שרוול ימין
    ctx.beginPath();
    ctx.moveTo(6*s, -8*s);
    ctx.lineTo(8*s, -6*s);
    ctx.lineTo(7*s, -3.5*s);
    ctx.lineTo(5.6*s, -5*s);
    ctx.closePath();
    ctx.fill();

    // דקורציה לפי סוג החולצה
    if (clothes.shirt === 'GalaxyShirt') {
      // כמה "כוכבים" לבנים על החולצה
      ctx.fillStyle = '#e5f0ff';
      const stars = [
        [-2*s, -2*s], [1.5*s, -1*s], [0*s, 1*s],
        [3*s, 0*s], [-3*s, 3*s]
      ];
      stars.forEach(([sx, sy]) => {
        ctx.beginPath();
        ctx.arc(sx, sy, 0.8*s, 0, Math.PI*2);
        ctx.fill();
      });
    } else if (clothes.shirt === 'ForestShirt') {
      // פס אנכי בהיר באמצע
      ctx.fillStyle = 'rgba(210, 240, 210, 0.5)';
      ctx.beginPath();
      ctx.moveTo(-1*s, -8*s);
      ctx.lineTo(1*s, -8*s);
      ctx.lineTo(1.5*s, 8*s);
      ctx.lineTo(-1.5*s, 8*s);
      ctx.closePath();
      ctx.fill();
    } else if (clothes.shirt === 'StarterShirt') {
      // שני פסים אופקיים בחלק התחתון
      ctx.strokeStyle = 'rgba(230, 240, 255, 0.8)';
      ctx.lineWidth = 1*s;
      ctx.beginPath();
      ctx.moveTo(-4.5*s, 5.5*s);
      ctx.lineTo(4.5*s, 5.5*s);
      ctx.moveTo(-4*s, 7*s);
      ctx.lineTo(4*s, 7*s);
      ctx.stroke();
    }
  }

  // Head
  ctx.beginPath();
  ctx.fillStyle = '#ddd';
  ctx.strokeStyle = '#222';            // בלי הילה לבנה מיוחדת לשחקן עצמו
  ctx.lineWidth = 1.4 * s;
  ctx.arc(0, -16*s, 7*s, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Hat/Helmet / כובע
  if (clothes && clothes.hat === 'DiamondHelmet') {
    ctx.fillStyle = '#0ff'; // Cyan
    ctx.strokeStyle = '#008b8b';
    ctx.lineWidth = 2*s;
    ctx.beginPath();
    ctx.arc(0, -17*s, 8*s, Math.PI, 0); // Dome
    ctx.lineTo(8*s, -12*s); // Side
    ctx.lineTo(-8*s, -12*s); // Side
    ctx.fill();
    ctx.stroke();
    // Shine
    ctx.fillStyle = '#e0ffff';
    ctx.beginPath(); ctx.arc(-3*s, -20*s, 2*s, 0, Math.PI*2); ctx.fill();
  } else if (clothes && clothes.hat === 'RoyalHat') {
    // כובע מלכותי
    ctx.fillStyle = '#8b0000';
    ctx.strokeStyle = '#ffd700';
    ctx.lineWidth = 2*s;
    ctx.beginPath();
    ctx.moveTo(-7*s, -18*s);
    ctx.lineTo(0, -22*s);
    ctx.lineTo(7*s, -18*s);
    ctx.lineTo(7*s, -14*s);
    ctx.lineTo(-7*s, -14*s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // אבנים
    ctx.fillStyle = '#00e0ff';
    ctx.beginPath(); ctx.arc(0, -19*s, 1.4*s, 0, Math.PI*2); ctx.fill();
  } else if (clothes && clothes.hat === 'StarterHat') {
    // כובע התחלה פשוט
    ctx.fillStyle = '#2c3e50';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5*s;
    ctx.beginPath();
    ctx.arc(0, -17*s, 7*s, Math.PI, 0);
    ctx.fill();
    ctx.stroke();
  } else if (clothes && clothes.hat === 'SpiderManMask') {
    // מסיכת ספיידרמן – אדומה עם עיניים לבנות גדולות
    // בסיס המסיכה – אדום שמכסה את כל הראש
    ctx.fillStyle = '#c41e3a'; // אדום ספיידרמן
    ctx.strokeStyle = '#8b0000';
    ctx.lineWidth = 1.5*s;
    ctx.beginPath();
    // צורה מעוגלת שמכסה את כל הראש
    ctx.arc(0, -16*s, 7.5*s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    
    // רשת ספיידרמן – קווים שחורים דקים על פני השטח של המסיכה
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.4)'; // שחור שקוף קצת
    ctx.lineWidth = 0.5*s;
    ctx.globalAlpha = 0.6; // רשת שקופה קצת
    
    // קווים אופקיים – מתעקמים עם צורת הראש
    for (let i = -5; i <= 5; i += 1.5) {
      const y = -16*s + i*s;
      const radius = Math.sqrt(Math.max(0, (7.5*s) * (7.5*s) - (i*s) * (i*s)));
      if (radius > 0) {
        ctx.beginPath();
        ctx.arc(0, -16*s, radius, Math.PI, 0, false);
    ctx.stroke();
      }
    }
    
    // קווים אנכיים – מתעקמים עם צורת הראש
    for (let i = -6; i <= 6; i += 1.5) {
      const x = i*s;
      const distFromCenter = Math.abs(x);
      if (distFromCenter < 7.5*s) {
        const yTop = -16*s - Math.sqrt((7.5*s) * (7.5*s) - distFromCenter * distFromCenter);
        const yBottom = -16*s + Math.sqrt((7.5*s) * (7.5*s) - distFromCenter * distFromCenter);
        ctx.beginPath();
        ctx.moveTo(x, yTop);
        ctx.lineTo(x, yBottom);
        ctx.stroke();
      }
    }
    
    ctx.globalAlpha = 1.0; // חזרה לשקיפות מלאה
    
    // עיניים לבנות גדולות – צורה אליפטית (מעל הרשת)
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.2*s;
    // עין שמאל
    ctx.beginPath();
    ctx.ellipse(-2.5*s, -17.5*s, 2.2*s, 1.8*s, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // עין ימין
    ctx.beginPath();
    ctx.ellipse(2.5*s, -17.5*s, 2.2*s, 1.8*s, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    
    // אישונים שחורים קטנים בעיניים
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.ellipse(-2.5*s, -17.5*s, 0.8*s, 0.6*s, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(2.5*s, -17.5*s, 0.8*s, 0.6*s, 0.3, 0, Math.PI * 2);
    ctx.fill();
  }
  // Hair styles – רק אם אין כובע מיוחד
  else {
    const hairStyle = clothes && clothes.hair;
    if (hairStyle === 'HairShortBrown') {
      // שיער קצר חום
      ctx.fillStyle = '#5c3b1a';
      ctx.beginPath();
      ctx.arc(0, -17*s, 7.2*s, Math.PI, 0);
      ctx.fill();
      // קצת קווצות מקדימה
      ctx.strokeStyle = '#3b2614';
      ctx.lineWidth = 1.2*s;
      ctx.beginPath(); ctx.moveTo(-3*s, -16*s); ctx.lineTo(-2*s, -14.5*s); ctx.stroke();
      ctx.beginPath(); ctx.moveTo( 0*s, -16*s); ctx.lineTo( 0*s, -14.5*s); ctx.stroke();
      ctx.beginPath(); ctx.moveTo( 3*s, -16*s); ctx.lineTo( 2*s, -14.5*s); ctx.stroke();
    } else if (hairStyle === 'HairLongBrown') {
      // שיער ארוך – יורד לצדדים
      ctx.fillStyle = '#5c3b1a';
      ctx.beginPath();
      ctx.arc(0, -17*s, 7.5*s, Math.PI, 0);
      ctx.fill();
      // גדילים יורדים
      ctx.beginPath();
      ctx.moveTo(-6*s, -14*s);
      ctx.quadraticCurveTo(-7*s, -6*s, -4*s, 0*s);
      ctx.quadraticCurveTo(-3*s, -2*s, -3*s, -6*s);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(6*s, -14*s);
      ctx.quadraticCurveTo(7*s, -6*s, 4*s, 0*s);
      ctx.quadraticCurveTo(3*s, -2*s, 3*s, -6*s);
      ctx.fill();
    } else if (hairStyle === 'HairSpikyBlue') {
      // שיער בסיס כחול שמכסה את הראש
      ctx.fillStyle = '#1565c0';
      ctx.beginPath();
      // הראש במרכז -16*s עם רדיוס 7*s → בסיס שיער קצת מעל, רדיוס דומה
      ctx.arc(0, -17.2*s, 7.3*s, Math.PI, 0);
      ctx.fill();

      // שיער קוצים כחול – קוצים מעל הראש, לא על המצח
      ctx.fillStyle = '#1e88e5';
      ctx.beginPath();
      ctx.moveTo(-6*s, -20*s);
      ctx.lineTo(-4*s, -27*s);
      ctx.lineTo(-2*s, -20*s);
      ctx.lineTo( 0*s, -28*s);
      ctx.lineTo( 2*s, -20*s);
      ctx.lineTo( 4*s, -27*s);
      ctx.lineTo( 6*s, -20*s);
      ctx.closePath();
      ctx.fill();
    } else {
      // Hair default – כובע שיער בסיסי
      ctx.fillStyle = '#3a2a1a';
      ctx.beginPath();
      ctx.arc(0, -17*s, 7*s, Math.PI, 0);
      ctx.fill();
      ctx.lineWidth = 1.5*s;
      ctx.strokeStyle = '#2a1d12';
      ctx.beginPath(); ctx.moveTo(-3*s, -16*s); ctx.lineTo(-1*s, -14*s); ctx.stroke();
      ctx.beginPath(); ctx.moveTo( 0*s, -16*s); ctx.lineTo( 0*s, -14*s); ctx.stroke();
      ctx.beginPath(); ctx.moveTo( 3*s, -16*s); ctx.lineTo( 1*s, -14*s); ctx.stroke();
    }
  }

  // Eyes – לבן + אישון שחור
  const eyeY = -17*s;
  const eyeOffsetX = 2.4*s;
  // לובן העין
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(-eyeOffsetX, eyeY, 1.6*s, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc( eyeOffsetX, eyeY, 1.6*s, 0, Math.PI * 2); ctx.fill();
  // אישונים
  ctx.fillStyle = '#111111';
  const pupilY = eyeY + 0.4*s;
  ctx.beginPath(); ctx.arc(-eyeOffsetX, pupilY, 0.7*s, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc( eyeOffsetX, pupilY, 0.7*s, 0, Math.PI * 2); ctx.fill();

  // Nose – קו קצר עם קצוות מעוגלים (בלי "שפיצים" בצדדים)
  ctx.save();
  ctx.strokeStyle = '#8a5a33';
  ctx.lineWidth = 0.6*s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -15.8*s);
  ctx.lineTo(0, -15.0*s);
  ctx.stroke();
  ctx.restore();

  // Mouth – פה עם שיניים ולשון
  const mouthY = -13.6*s;
  const mouthW = 4.4*s;
  const mouthH = 2.4*s;
  // מסגרת הפה
  ctx.fillStyle = '#5b2b2b';
  ctx.beginPath();
  ctx.ellipse(0, mouthY, mouthW/2, mouthH/2, 0, 0, Math.PI * 2);
  ctx.fill();

  // שיניים עליונות – פס לבן בחלק העליון
  ctx.fillStyle = '#f8f8f8';
  ctx.beginPath();
  ctx.rect(-mouthW/2 + 0.2*s, mouthY - mouthH/2 + 0.1*s, mouthW - 0.4*s, mouthH/2);
  ctx.fill();

  // לשון – חצי עיגול אדמדם בחלק התחתון
  ctx.fillStyle = '#d55454';
  ctx.beginPath();
  ctx.arc(0, mouthY + mouthH/4, mouthW/3, 0, Math.PI, false);
  ctx.fill();

  // Arms swing (opposite to legs)
  const armSwing = Math.sin(phase + Math.PI) * 4 * amp * s;
  ctx.lineWidth = 3*s;
  ctx.strokeStyle = '#ccc';
  
  // Left Arm – מחובר לכתף שמאל של הגוף
  ctx.beginPath();
  ctx.moveTo(-6*s, -6*s);              // נקודת כתף שמאל על הגוף
  ctx.lineTo(-14*s, -2*s + armSwing);  // כף יד שמאל
  ctx.stroke();
  // Right Arm – מחובר לכתף ימין של הגוף
  ctx.beginPath();
  ctx.moveTo( 6*s, -6*s);              // נקודת כתף ימין על הגוף
  ctx.lineTo( 14*s, -2*s - armSwing);  // כף יד ימין
  ctx.stroke();

  // Held Items (Hand)
  if (clothes && clothes.hand) {
    // מיקום היד הימנית
    ctx.save();
    ctx.translate(16*s, -0 - armSwing);

    if (clothes.hand === 'SwordOfFire') {
      ctx.rotate(-Math.PI/4 + armSwing * 0.1); // Point forward/up
      
      // Hilt
      ctx.lineWidth = 2*s;
      ctx.strokeStyle = '#444';
      ctx.beginPath(); ctx.moveTo(0, 2*s); ctx.lineTo(0, -2*s); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-2*s, 0); ctx.lineTo(2*s, 0); ctx.stroke();
      
      // Blade (Fire)
      ctx.fillStyle = '#ff4500'; // OrangeRed
      ctx.beginPath();
      ctx.moveTo(-1*s, -2*s);
      ctx.lineTo(1*s, -2*s);
      ctx.lineTo(0, -14*s);
      ctx.fill();
      
      // Glow
      ctx.shadowColor = '#ffd700';
      ctx.shadowBlur = 5*s;
      ctx.strokeStyle = '#ffa500';
      ctx.stroke();
    } else if (clothes.hand === 'Apple') {
      // תפוח ביד – עיגול אדום קטן
      ctx.fillStyle = '#e74c3c';
      ctx.beginPath();
      ctx.arc(0, -4*s, 3*s, 0, Math.PI*2);
      ctx.fill();
      // עלה קטן
      ctx.fillStyle = '#2ecc71';
      ctx.beginPath();
      ctx.ellipse(1.5*s, -7*s, 1.2*s, 0.7*s, -0.4, 0, Math.PI*2);
      ctx.fill();
    }

    ctx.restore();
  }

  // Offhand Items (Shield)
  if (clothes && clothes.offhand === 'GoldShield') {
    ctx.save();
    // Attach to left hand
    ctx.translate(-16*s, -0 + armSwing);
    
    ctx.fillStyle = '#ffd700';
    ctx.strokeStyle = '#daa520';
    ctx.lineWidth = 1.5*s;
    
    ctx.beginPath();
    ctx.arc(0, 4*s, 6*s, 0, Math.PI*2);
    ctx.fill();
    ctx.stroke();
    
    // Detail
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(0, 4*s, 2*s, 0, Math.PI*2); ctx.fill();
    
    ctx.restore();
  }

  // Legs walking animation
  const leftAng = Math.sin(phase) * 0.5 * amp;
  const rightAng = Math.sin(phase + Math.PI) * 0.5 * amp;
  ctx.lineWidth = 4*s;
  // צבע מכנסיים – ברירת מחדל או פריטי חנות/התחלה
  let legsColor = '#bbb';
  if (clothes && clothes.pants === 'ShadowPants') {
    legsColor = '#222';
  } else if (clothes && clothes.pants === 'SkyPants') {
    legsColor = '#4fa3ff';
  } else if (clothes && clothes.pants === 'StarterPants') {
    legsColor = '#555';
  }
  ctx.strokeStyle = legsColor;
  // Left leg
  ctx.save();
  ctx.translate(-5*s, 10*s);
  ctx.rotate(leftAng);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, (8 + amp * 2) * s); ctx.stroke();
  ctx.restore();
  // Right leg
  ctx.save();
  ctx.translate(5*s, 10*s);
  ctx.rotate(rightAng);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, (8 + amp * 2) * s); ctx.stroke();
  ctx.restore();

  ctx.restore();
}

// Draw isometric tile
function drawIsometricTile(ctx, tileX, tileY, color, hasWall = false) {
  const { x, y } = tileToScreen(tileX, tileY);
  
  ctx.save();
  ctx.translate(x, y);
  
  // Draw floor tile (diamond shape)
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -TILE_SIZE / 4);
  ctx.lineTo(TILE_SIZE / 2, 0);
  ctx.lineTo(0, TILE_SIZE / 4);
  ctx.lineTo(-TILE_SIZE / 2, 0);
  ctx.closePath();
  ctx.fill();
  
  // Draw tile border
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.2)';
  ctx.lineWidth = 1;
  ctx.stroke();
  
  // Draw wall if needed
  if (hasWall) {
    ctx.fillStyle = '#8B7355';
    ctx.beginPath();
    ctx.moveTo(-TILE_SIZE / 2, 0);
    ctx.lineTo(0, -TILE_SIZE / 4);
    ctx.lineTo(TILE_SIZE / 2, 0);
    ctx.lineTo(TILE_SIZE / 2, TILE_SIZE / 2);
    ctx.lineTo(-TILE_SIZE / 2, TILE_SIZE / 2);
    ctx.closePath();
    ctx.fill();
    
    ctx.strokeStyle = '#6B5B3F';
    ctx.stroke();
  }
  
  ctx.restore();
}

// Draw furniture/decoration on tile
function drawFurniture(ctx, tileX, tileY, type) {
  const { x, y } = tileToScreen(tileX, tileY);
  
  ctx.save();
  ctx.translate(x, y);
  
  if (type === 'sofa') {
    // Draw sofa
    ctx.fillStyle = '#A0522D';
    ctx.fillRect(-TILE_SIZE / 3, -TILE_SIZE / 6, TILE_SIZE * 2 / 3, TILE_SIZE / 3);
    ctx.strokeStyle = '#654321';
    ctx.strokeRect(-TILE_SIZE / 3, -TILE_SIZE / 6, TILE_SIZE * 2 / 3, TILE_SIZE / 3);
  } else if (type === 'table') {
    // Draw table
    ctx.fillStyle = '#8B4513';
    ctx.fillRect(-TILE_SIZE / 4, -TILE_SIZE / 8, TILE_SIZE / 2, TILE_SIZE / 4);
  } else if (type === 'plant') {
    // Draw plant
    ctx.fillStyle = '#228B22';
    ctx.beginPath();
    ctx.arc(0, -TILE_SIZE / 8, TILE_SIZE / 6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

// Rendering
function draw() {
  requestAnimationFrame(draw);
  const now = performance.now();
  let dt = (now - (lastTime || now)) / 1000;
  if (dt > 0.05) dt = 0.05;
  lastTime = now;
  
  const me = players[myId];
  if (me) {
    // Center camera on player - ensure valid tile coordinates within room bounds
    let tileX = typeof me.tileX === 'number' ? me.tileX : Math.floor(ROOM_WIDTH / 2);
    let tileY = typeof me.tileY === 'number' ? me.tileY : Math.floor(ROOM_HEIGHT / 2);
    
    // Clamp to room bounds
    tileX = Math.max(0, Math.min(ROOM_WIDTH - 1, Math.floor(tileX)));
    tileY = Math.max(0, Math.min(ROOM_HEIGHT - 1, Math.floor(tileY)));
    
    // Update player position if it was out of bounds
    if (me.tileX !== tileX || me.tileY !== tileY) {
      me.tileX = tileX;
      me.tileY = tileY;
    }
    
    const { x, y } = tileToScreen(tileX, tileY);
    CAMERA.x = x;
    CAMERA.y = y;
  } else {
    // If no player, center camera on room center
    const centerTileX = Math.floor(ROOM_WIDTH / 2);
    const centerTileY = Math.floor(ROOM_HEIGHT / 2);
    const { x, y } = tileToScreen(centerTileX, centerTileY);
    CAMERA.x = x;
    CAMERA.y = y;
  }

  // Clear
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.scale(CAMERA.zoom, CAMERA.zoom);
  ctx.translate(-CAMERA.x, -CAMERA.y);

  // Background - indoor room color
  ctx.fillStyle = '#E8E8E8';
  ctx.fillRect(-5000, -5000, 10000, 10000);
  
  // Room layout - draw tiles
  const floorColors = ['#F5F5DC', '#F0E68C', '#E6E6FA', '#FFF8DC'];
  
  // Draw floor tiles
  for (let tileY = 0; tileY < ROOM_HEIGHT; tileY++) {
    for (let tileX = 0; tileX < ROOM_WIDTH; tileX++) {
      const colorIndex = (tileX + tileY) % floorColors.length;
      const hasWall = (tileX === 0 || tileX === ROOM_WIDTH - 1 || tileY === 0 || tileY === ROOM_HEIGHT - 1);
      drawIsometricTile(ctx, tileX, tileY, floorColors[colorIndex], hasWall);
    }
  }
  
  // Add some furniture
  drawFurniture(ctx, 3, 3, 'sofa');
  drawFurniture(ctx, 5, 3, 'table');
  drawFurniture(ctx, 7, 5, 'plant');
  drawFurniture(ctx, 12, 4, 'sofa');
  drawFurniture(ctx, 15, 6, 'table');
  
  // Draw hover highlight on tile
  if (hoveredTile) {
    const { x, y } = tileToScreen(hoveredTile.tileX, hoveredTile.tileY);
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(120, 200, 255, 0.3)';
  ctx.beginPath();
    ctx.moveTo(0, -TILE_SIZE / 4);
    ctx.lineTo(TILE_SIZE / 2, 0);
    ctx.lineTo(0, TILE_SIZE / 4);
    ctx.lineTo(-TILE_SIZE / 2, 0);
    ctx.closePath();
  ctx.fill();
    ctx.strokeStyle = 'rgba(120, 200, 255, 0.8)';
    ctx.lineWidth = 2;
    ctx.stroke();
  ctx.restore();
  }

  // Draw collectibles (if any) - using tile coordinates
  const collectibleAnimTime = now * 0.002;
  for (const id in collectibles) {
    const c = collectibles[id];
    const typeInfo = collectibleTypes[c.type];
    if (!typeInfo) continue;
    
    // Convert tile coordinates to screen - must have tileX/tileY
    if (typeof c.tileX !== 'number' || typeof c.tileY !== 'number') continue;
    
    const pos = tileToScreen(c.tileX, c.tileY);
    const screenX = pos.x;
    // Center of the tile in isometric view - the tile center is at screenY (which is the middle of the diamond)
    const screenY = pos.y;
    
    // Animated floating effect - float slightly above the tile center
    const floatY = screenY - 5 + Math.sin(collectibleAnimTime * 2 + screenX * 0.01) * 3;
    const pulse = 1 + Math.sin(collectibleAnimTime * 3 + screenX * 0.01) * 0.2;
    const radius = typeInfo.radius * pulse;
    
    ctx.save();
    // Glow effect
    ctx.shadowColor = typeInfo.color;
    ctx.shadowBlur = 10;
    // Main circle (gold coin)
    ctx.fillStyle = typeInfo.color;
    ctx.globalAlpha = 0.95;
    ctx.beginPath();
    ctx.arc(screenX, floatY, radius, 0, Math.PI * 2);
    ctx.fill();
    // Border
    ctx.strokeStyle = '#FFA500';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Icon (coin emoji)
    ctx.font = `${radius * 1.4}px Arial`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.shadowBlur = 4;
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.globalAlpha = 1;
    ctx.fillText(typeInfo.icon, screenX, floatY);
    ctx.restore();
  }

  // Target marker on tile
  if (currentTarget) {
    const { x, y } = tileToScreen(currentTarget.tileX, currentTarget.tileY);
    const t = performance.now() * 0.003;
    const r = 8 + Math.sin(t) * 2;
    ctx.save();
    ctx.strokeStyle = 'rgba(120,200,255,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  // Draw rotation indicator (arrow showing rotated direction when mouse is over player)
  const myPlayer = players[myId];
  if (myPlayer && isMouseOverPlayer && characterRotation !== undefined) {
    const { x, y } = tileToScreen(myPlayer.tileX || 0, myPlayer.tileY || 0);
    ctx.save();
    ctx.translate(x, y);
    
    // Draw arrow pointing in rotated direction
    const arrowSize = 12;
    const directionAngles = [Math.PI / 2, Math.PI, -Math.PI / 2, 0]; // Down, Left, Up, Right
    const angle = directionAngles[characterRotation];
    
    ctx.strokeStyle = 'rgba(255, 200, 0, 0.9)';
    ctx.fillStyle = 'rgba(255, 200, 0, 0.9)';
    ctx.lineWidth = 2;
    
    // Draw arrow
    ctx.beginPath();
    ctx.rotate(angle);
    ctx.moveTo(0, -arrowSize);
    ctx.lineTo(-arrowSize / 2, -arrowSize / 2);
    ctx.lineTo(arrowSize / 2, -arrowSize / 2);
    ctx.closePath();
    ctx.fill();
    
    ctx.restore();
  }

  // Draw players (sorted by Y position for proper depth)
  const playersToDraw = [];
  for (const id in players) {
    const p = players[id];
    if (p.isInvisible && id !== myId) continue;
    
    const tileX = p.tileX || 0;
    const tileY = p.tileY || 0;
    const { x, y } = tileToScreen(tileX, tileY);
    
    // Smooth position
    if (!renderPos[id]) renderPos[id] = { x, y };
    const rp = renderPos[id];
    const alpha = 1 - Math.exp(-SMOOTHING * dt);
    rp.x += (x - rp.x) * alpha;
    rp.y += (y - rp.y) * alpha;
    
    playersToDraw.push({ id, p, rp, tileY });
  }
  
  // Sort by tileY (back to front for isometric)
  playersToDraw.sort((a, b) => a.tileY - b.tileY);
  
  // Draw each player
  for (const { id, p, rp, tileY } of playersToDraw) {
    const lp = lastPos[id] || { x: rp.x, y: rp.y };
    const vx = rp.x - lp.x;
    const vy = rp.y - lp.y;
    const speed = Math.hypot(vx, vy);
    
    // Better movement detection - check if moving between tiles
    const currentTileX = Math.round((rp.x / (TILE_SIZE / 2) + rp.y / (TILE_SIZE / 4)) / 2);
    const currentTileY = Math.round((rp.y / (TILE_SIZE / 4) - rp.x / (TILE_SIZE / 2)) / 2);
    const targetTileX = p.tileX || 0;
    const targetTileY = p.tileY || 0;
    const { x: targetX, y: targetY } = tileToScreen(targetTileX, targetTileY);
    const distToTarget = Math.hypot(targetX - rp.x, targetY - rp.y);
    const moving = distToTarget > 1 || speed > 0.5;
    
    // Calculate direction from tile movement (for isometric sprite)
    // Direction based on tile coordinates, not screen coordinates
    let direction = 0; // Default: down
    
    // If this is my player and characterRotation is set, use it
    if (id === myId && characterRotation !== undefined) {
      direction = characterRotation;
    } else if (moving && (targetTileX !== currentTileX || targetTileY !== currentTileY)) {
      // Calculate direction from tile delta
      const deltaX = targetTileX - currentTileX;
      const deltaY = targetTileY - currentTileY;
      
      // In isometric view:
      // Moving right (east) = tileX increases, tileY stays same = direction 3
      // Moving left (west) = tileX decreases, tileY stays same = direction 1
      // Moving down (south) = tileY increases, tileX stays same = direction 0
      // Moving up (north) = tileY decreases, tileX stays same = direction 2
      
      if (Math.abs(deltaX) > Math.abs(deltaY)) {
        // Horizontal movement
        direction = deltaX > 0 ? 3 : 1; // Right (3) or Left (1)
      } else {
        // Vertical movement
        direction = deltaY > 0 ? 0 : 2; // Down (0) or Up (2)
      }
    } else {
      // Use last known direction or default to down
      direction = p.lastDirection !== undefined ? p.lastDirection : 0;
    }
    // Store direction for next frame
    if (!players[id].lastDirection) players[id].lastDirection = direction;
    players[id].lastDirection = direction;
    
    // Animate walking
    const freq = moving ? 8 : 0;
    walkPhase[id] = (walkPhase[id] || 0) + freq * dt;
    const phase = walkPhase[id] || 0;
    const amp = moving ? Math.min(distToTarget / 10, 1) * 0.6 : 0;

    drawHumanoid(rp.x, rp.y, id === myId, p.color, phase, amp, PLAYER_SCALE, p.clothes || {});

    // Name label – מתחת לדמות
    ctx.font = `14px system-ui, Arial`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#333';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    const nameY = rp.y + 30 * PLAYER_SCALE;
    ctx.strokeText(p.name || 'שחקן', rp.x, nameY);
    ctx.fillText(p.name || 'שחקן', rp.x, nameY);

    // Admin star מתחת לשם – כוכב צהוב שכולם רואים כאשר isStarred true
    // משתמשים ב-rp (smoothed position) כדי שהכוכב יזוז חלק עם השחקן
    if (p.isStarred) {
      ctx.save();
      ctx.font = `16px system-ui, Arial`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#FFD700';
      // הכוכב מצויר מתחת לשם השחקן
      const starY = nameY + 16;
      ctx.fillText('⭐', rp.x, starY);
      ctx.restore();
    }

    // Speech bubble if any
    const b = bubbles[id];
    if (b) {
      if (now - b.ts < 7000) {
        drawSpeechBubble(rp.x, rp.y - 36 * PLAYER_SCALE, b.text, CAMERA.zoom);
      } else {
        delete bubbles[id];
      }
    }

    // Save last smoothed pos for next frame
    lastPos[id] = { x: rp.x, y: rp.y };
  }

  // Draw collection effects (floating +points text)
  for (let i = collectionEffects.length - 1; i >= 0; i--) {
    const eff = collectionEffects[i];
    eff.life -= dt * 1.5;
    eff.y += eff.vy * dt;
    eff.vy *= 0.95;
    if (eff.life <= 0) {
      collectionEffects.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.font = `20px system-ui, Arial`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const baseColor = eff.color || '#FFD700';
    const r = parseInt(baseColor.slice(1, 3), 16);
    const g = parseInt(baseColor.slice(3, 5), 16);
    const b = parseInt(baseColor.slice(5, 7), 16);
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${eff.life})`;
    ctx.strokeStyle = `rgba(0, 0, 0, ${eff.life * 0.5})`;
    ctx.lineWidth = 2;
    ctx.strokeText(eff.text, eff.x, eff.y);
    ctx.fillText(eff.text, eff.x, eff.y);
    ctx.restore();
  }

  ctx.restore();

  // Subtle vignette light to add depth (screen space)
  const grd = ctx.createRadialGradient(canvas.width/2, canvas.height/2, 50, canvas.width/2, canvas.height/2, Math.max(canvas.width, canvas.height)/1.15);
  grd.addColorStop(0, 'rgba(255,255,255,0.05)');
  grd.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = grd;
  ctx.fillRect(0,0,canvas.width,canvas.height);

  // מיני-מפה
  drawMinimap();
}
requestAnimationFrame(draw);

// Mouse wheel zoom in/out
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const factor = e.deltaY > 0 ? 0.9 : 1.1;
  const newZoom = Math.max(0.8, Math.min(2, CAMERA.zoom * factor));
  CAMERA.zoom = parseFloat(newZoom.toFixed(3));
}, { passive: false });
