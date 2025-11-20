const express = require('express');
const path = require('path');
const http = require('http');
const fs = require('fs');
const crypto = require('crypto');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
// שימוש בנתיב מותאם אישית ל‑Socket.IO במקום ברירת המחדל (/socket.io)
// זה *לא* הצפנה, אבל מקשה על כלים שמחפשים רק את הנתיב הסטנדרטי.
const io = new Server(server, {
  cors: { origin: '*' },
  path: '/game-io'
});

const PORT = process.env.PORT || 8000;

// --- Simple users DB (login + password + persistent progress) ---
const USERS_DB_PATH = path.join(__dirname, 'users.json');
let usersDb = {};

function loadUsersDb() {
  try {
    const raw = fs.readFileSync(USERS_DB_PATH, 'utf8');
    usersDb = JSON.parse(raw);
  } catch (_e) {
    usersDb = {};
  }
}

function saveUsersDb() {
  try {
    fs.writeFileSync(USERS_DB_PATH, JSON.stringify(usersDb, null, 2), 'utf8');
  } catch (_e) {
    // ignore disk errors for now
  }
}

function hashPassword(password) {
  return crypto.createHash('sha256').update(String(password)).digest('hex');
}

function persistPlayerToUser(p) {
  if (!p || !p.username) return;
  const username = String(p.username);
  const existing = usersDb[username] || { username };
  usersDb[username] = {
    username,
    passHash: existing.passHash || null,
    coins: p.coins || 0,
    inventory: Array.isArray(p.inventory) ? p.inventory : [],
    clothes: p.clothes || { shirt: null, pants: null, shoes: null }
  };
  saveUsersDb();
}

loadUsersDb();

app.use(express.static(__dirname));
// Explicit root route to ensure '/' serves index.html on some hosts
app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// World configuration: player movement speed (higher = faster)
const WORLD = { width: 2000, height: 2000, speed: 12 };
const players = {}; // socketId -> { id, x, y, name, color, clothes, score, coins, isInvisible, isStarred }
let collectibles = {}; // id -> { id, x, y, type, value }
let collectibleIdCounter = 0;

// רשימת המשתמשים שהם מנהלים אמיתיים במשחק
const ADMIN_USERNAMES = new Set(['lior', 'liorman']);
// הגבלה על כמות מטבעות שמנהל יכול להוסיף בפעולה אחת – כדי למנוע באגים / ניצול
const MAX_ADMIN_COINS_PER_OP = 5000;

// Simple allowed catalog for clothes keys per slot
const CATALOG = {
  shirt: ['shirt_blue','shirt_green','shirt_red','shirt_hoodie'],
  pants: ['pants_blue','pants_black','pants_jeans'],
  shoes: ['shoes_white','shoes_red','shoes_boots']
};

const SHOP_ITEMS = {
  'SwordOfFire':   { cost: 500,  name: 'חרב אש',               slot: 'hand' },
  'GoldShield':    { cost: 300,  name: 'מגן זהב',              slot: 'offhand' },
  'DiamondHelmet': { cost: 1000, name: 'קסדת יהלום',          slot: 'hat' },
  'MagicCape':     { cost: 400,  name: 'גלימת קסם',            slot: 'cape' },
  // פריטים נדירים חדשים לחנות
  'RoyalHat':      { cost: 1500, name: 'כובע מלכותי נדיר',     slot: 'hat' },
  'GalaxyShirt':   { cost: 1400, name: 'חולצת גלקסיה נדירה',   slot: 'shirt' },
  'ForestShirt':   { cost: 1100, name: 'חולצת יער קסומה',      slot: 'shirt' },
  'ShadowPants':   { cost: 1200, name: 'מכנסי צללים נדירים',   slot: 'pants' },
  'SkyPants':      { cost: 900,  name: 'מכנסי שמיים',          slot: 'pants' },
  // שיער נדיר לחנות
  'HairShortBrown': { cost: 800,  name: 'שיער קצר חום',        slot: 'hair' },
  'HairLongBrown':  { cost: 950,  name: 'שיער ארוך חלק',       slot: 'hair' },
  'HairSpikyBlue':  { cost: 1200, name: 'שיער קוצים כחול',     slot: 'hair' },
  // מסיכת ספיידרמן
  'SpiderManMask':  { cost: 1000, name: 'מסיכת ספיידרמן',      slot: 'hat' }
};

function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

// Collectible types
// coin - מטבעות זהב בלבד (לפחות 50 מטבעות כל אחד, בלי ניקוד)
const COLLECTIBLE_TYPES = {
  coin: { value: 50, icon: '🪙', color: '#FFD700', radius: 8, givesCoins: true, givesScore: false }
};

// Spawn collectibles on tiles
const ROOM_WIDTH = 20;
const ROOM_HEIGHT = 15;

// Spawn point - center of the room (where all players spawn)
const SPAWN_TILE_X = Math.floor(ROOM_WIDTH / 2);
const SPAWN_TILE_Y = Math.floor(ROOM_HEIGHT / 2);

// Tiles with furniture (cannot spawn collectibles here)
const FURNITURE_TILES = [
  { tileX: 3, tileY: 3 },  // sofa
  { tileX: 5, tileY: 3 },  // table
  { tileX: 7, tileY: 5 },  // plant
  { tileX: 12, tileY: 4 }, // sofa
  { tileX: 15, tileY: 6 }  // table
];

function isTileOccupied(tileX, tileY) {
  // Check if tile has furniture
  for (const furniture of FURNITURE_TILES) {
    if (furniture.tileX === tileX && furniture.tileY === tileY) {
      return true;
    }
  }
  // Check if tile is spawn point
  if (tileX === SPAWN_TILE_X && tileY === SPAWN_TILE_Y) {
    return true;
  }
  // Check if tile already has a collectible
  for (const id in collectibles) {
    const c = collectibles[id];
    if (c.tileX === tileX && c.tileY === tileY) {
      return true;
    }
  }
  return false;
}

function spawnCollectible() {
  const types = Object.keys(COLLECTIBLE_TYPES);
  const type = types[Math.floor(Math.random() * types.length)];
  
  // Try to find an empty tile (max 50 attempts to avoid infinite loop)
  let attempts = 0;
  let tileX, tileY;
  do {
    tileX = Math.floor(Math.random() * ROOM_WIDTH);
    tileY = Math.floor(Math.random() * ROOM_HEIGHT);
    attempts++;
  } while (isTileOccupied(tileX, tileY) && attempts < 50);
  
  // Only spawn if we found an empty tile
  if (!isTileOccupied(tileX, tileY)) {
    const id = `collectible_${collectibleIdCounter++}`;
    collectibles[id] = {
      id,
      tileX,
      tileY,
      type,
      value: COLLECTIBLE_TYPES[type].value
    };
    io.emit('collectible:spawn', collectibles[id]);
  }
}

// Initialize collectibles (spawn 30 at start)
// Clear any old collectibles first
collectibles = {};
collectibleIdCounter = 0;
for (let i = 0; i < 30; i++) {
  spawnCollectible();
}

// Spawn new collectibles periodically
setInterval(() => {
  const count = Object.keys(collectibles).length;
  if (count < 30) {
    spawnCollectible();
  }
}, 3000); // Spawn every 3 seconds if below threshold

// Check for collection (tile-based) - called when player moves to a tile
function checkCollection(playerId) {
  const p = players[playerId];
  if (!p) return;
  
  // Get player's current tile position
  const pTileX = typeof p.tileX === 'number' ? p.tileX : 0;
  const pTileY = typeof p.tileY === 'number' ? p.tileY : 0;
  
  // Check all collectibles
  for (const id in collectibles) {
    const c = collectibles[id];
    
    // Must have valid tile coordinates
    if (typeof c.tileX !== 'number' || typeof c.tileY !== 'number') {
      continue; // Skip collectibles without tile coordinates
    }
    
    const cTileX = c.tileX;
    const cTileY = c.tileY;
    
    // Check if player is on the same tile as collectible
    if (cTileX === pTileX && cTileY === pTileY) {
      // Collected!
      // וודא שהמטבעות תמיד מספרים לפני הוספה
      if (p.coins === undefined || p.coins === null) p.coins = 0;

      // רק מטבעות זהב שמוסיפים Coins, בלי ניקוד בכלל
      const typeInfo = COLLECTIBLE_TYPES[c.type];
      if (typeInfo && typeInfo.givesCoins) {
        p.coins = p.coins + c.value;
      }
      
      delete collectibles[id];
      // שלח עדכון מלא של השחקן כדי שהמטבעות יתעדכנו נכון
      const updateData = {
        id: p.id,
        tileX: p.tileX || 0,
        tileY: p.tileY || 0,
        name: p.name,
        color: p.color,
        clothes: p.clothes || { shirt: null, pants: null, shoes: null },
        // משאירים score קיים אבל לא משתמשים בו יותר
        score: p.score,
        coins: p.coins,
        isInvisible: p.isInvisible || false,
        isStarred: p.isStarred || false
      };
      // שלח עדכון מלא של השחקן
      if (p.isInvisible) {
        const targetSocket = io.sockets.sockets.get(playerId);
        if (targetSocket) targetSocket.emit('player:update', updateData);
      } else {
        io.emit('player:update', updateData);
      }
      // שמור את מצב השחקן בחשבון (אם מחובר למשתמש)
      persistPlayerToUser(p);
      // שלח את סוג האוסף שנאסף כדי שהלקוח יידע מה להציג
      io.emit('collectible:collected', { 
        collectibleId: id, 
        playerId, 
        score: p.score, 
        coins: p.coins,
        collectibleType: c.type, // סוג האוסף שנאסף
        value: c.value // הערך של האוסף
      });
      io.emit('leaderboard:update', getLeaderboard());
      // Spawn new one
      setTimeout(() => spawnCollectible(), 500);
      break;
    }
  }
}

// Get leaderboard
function getLeaderboard() {
  return Object.values(players)
    // דירוג לפי כמות מטבעות (לא ניקוד)
    .sort((a, b) => (b.coins || 0) - (a.coins || 0))
    .slice(0, 10)
    .map(p => ({ id: p.id, name: p.name, coins: p.coins || 0 }));
}

// בדיקה אם אותו שם משתמש כבר מחובר משקע (socket) אחר
function isUsernameLoggedInElsewhere(username, currentSocketId) {
  const uname = String(username || '');
  if (!uname) return false;
  for (const [sid, p] of Object.entries(players)) {
    if (sid === currentSocketId) continue;
    if (p && p.username && String(p.username) === uname) {
      return true;
    }
  }
  return false;
}

// החזר תמונת מצב של כל המשתמשים הרשומים + סטטוס אונליין/אופליין
function getUsersSnapshot() {
  const onlineByUsername = new Set();
  Object.values(players).forEach(p => {
    if (p.username) {
      onlineByUsername.add(String(p.username));
    }
  });

  return Object.values(usersDb).map(u => ({
    username: u.username,
    coins: u.coins || 0,
    hasInventory: Array.isArray(u.inventory) && u.inventory.length > 0,
    online: onlineByUsername.has(String(u.username))
  })).sort((a, b) => a.username.localeCompare(b.username, 'he-IL'));
}

function isSocketAdmin(socket) {
  const p = players[socket.id];
  return !!(p && p.isAdmin && ADMIN_USERNAMES.has(p.username || ''));
}

io.on('connection', (socket) => {
  const spawn = {
    id: socket.id,
    tileX: SPAWN_TILE_X,
    tileY: SPAWN_TILE_Y,
    color: `hsl(${Math.floor(Math.random() * 360)}, 80%, 60%)`,
    name: 'שחקן',
    clothes: { shirt: null, pants: null, shoes: null },
    score: 0,
    coins: 0,
    inventory: [],
    isInvisible: false,
    isStarred: false,
    isAdmin: false,
    username: null
  };
  players[socket.id] = spawn;

  // שלח init עם כל השחקנים (כולל בלתי נראים) - הלקוח יסתיר אותם בעצמו
  socket.emit('init', { 
    id: socket.id, 
    players, 
    catalog: CATALOG,
    shopItems: SHOP_ITEMS,
    collectibles,
    collectibleTypes: COLLECTIBLE_TYPES,
    leaderboard: getLeaderboard(),
    isAdmin: !!spawn.isAdmin
  });
  // שלח player:join רק אם השחקן לא בלתי נראה
  if (!spawn.isInvisible) {
    socket.broadcast.emit('player:join', spawn);
  }

  // --- Auth: register new account ---
  socket.on('auth:register', (payload = {}, cb = () => {}) => {
    const username = String((payload.username || '')).trim();
    const password = String(payload.password || '');
    const passHashFromClient = typeof payload.passHash === 'string' ? payload.passHash : null;
    if (!username || (!password && !passHashFromClient)) {
      return cb({ ok: false, error: 'יש למלא שם משתמש וסיסמה' });
    }
    if (username.length > 20) {
      return cb({ ok: false, error: 'שם המשתמש ארוך מדי (מקסימום 20 תווים)' });
    }
    if (usersDb[username] && usersDb[username].passHash) {
      return cb({ ok: false, error: 'שם המשתמש כבר קיים' });
    }

    // תמיכה גם בלקוחות ישנים ששולחים סיסמה רגילה, וגם בחדשים ששולחים האש מוכן
    const passHash = passHashFromClient || hashPassword(password);
    // משתמש חדש מתחיל עם 100 מטבעות ובלי פריטים
    usersDb[username] = {
      username,
      passHash,
      coins: 100,
      inventory: [],
      clothes: { shirt: null, pants: null, shoes: null }
    };
    saveUsersDb();

    const p = players[socket.id];
    if (p) {
      p.username = username;
      p.name = username;
      p.coins = usersDb[username].coins;
      p.inventory = usersDb[username].inventory;
      p.clothes = usersDb[username].clothes;
      p.isAdmin = ADMIN_USERNAMES.has(username);
      // העבר את השחקן לנקודת ה-spawn באמצע המפה
      p.tileX = SPAWN_TILE_X;
      p.tileY = SPAWN_TILE_Y;

      const updateData = {
        id: p.id,
        tileX: p.tileX,
        tileY: p.tileY,
        name: p.name,
        color: p.color,
        clothes: p.clothes || { shirt: null, pants: null, shoes: null },
        score: p.score,
        coins: p.coins,
        inventory: p.inventory || [],
        isInvisible: p.isInvisible || false,
        isStarred: p.isStarred || false
      };
      if (p.isInvisible) {
        socket.emit('player:update', updateData);
      } else {
        io.emit('player:update', updateData);
      }
    }

    cb({ ok: true, username, coins: usersDb[username].coins || 0, isAdmin: !!players[socket.id].isAdmin });
  });

  // --- Auth: login to existing account ---
  socket.on('auth:login', (payload = {}, cb = () => {}) => {
    const username = String((payload.username || '')).trim();
    const password = String(payload.password || '');
    const passHashFromClient = typeof payload.passHash === 'string' ? payload.passHash : null;
    if (!username || (!password && !passHashFromClient)) {
      return cb({ ok: false, error: 'יש למלא שם משתמש וסיסמה' });
    }
    const user = usersDb[username];
    if (!user || !user.passHash) {
      return cb({ ok: false, error: 'משתמש לא קיים או סיסמה שגויה' });
    }
    // שוב – אם הלקוח שלח האש מוכן, נשתמש בו. אחרת נחשב האש מהסיסמה.
    const passHash = passHashFromClient || hashPassword(password);
    if (user.passHash !== passHash) {
      return cb({ ok: false, error: 'משתמש לא קיים או סיסמה שגויה' });
    }

    // מניעת התחברות כפולה מאותו משתמש משני מכשירים שונים בו־זמנית
    if (isUsernameLoggedInElsewhere(username, socket.id)) {
      return cb({ ok: false, error: 'משתמש זה כבר מחובר ממכשיר אחר. אנא התנתק שם קודם.' });
    }

    const p = players[socket.id];
    if (p) {
      p.username = username;
      p.name = username;
      p.coins = user.coins || 0;
      p.inventory = Array.isArray(user.inventory) ? user.inventory : [];
      p.clothes = user.clothes || { shirt: null, pants: null, shoes: null };
      p.isAdmin = ADMIN_USERNAMES.has(username);
      // העבר את השחקן לנקודת ה-spawn באמצע המפה
      p.tileX = SPAWN_TILE_X;
      p.tileY = SPAWN_TILE_Y;

      const updateData = {
        id: p.id,
        tileX: p.tileX,
        tileY: p.tileY,
        name: p.name,
        color: p.color,
        clothes: p.clothes || { shirt: null, pants: null, shoes: null },
        score: p.score,
        coins: p.coins,
        inventory: p.inventory || [],
        isInvisible: p.isInvisible || false,
        isStarred: p.isStarred || false
      };
      if (p.isInvisible) {
        socket.emit('player:update', updateData);
      } else {
        io.emit('player:update', updateData);
      }
    }

    cb({ ok: true, username, coins: (user.coins || 0), isAdmin: !!players[socket.id].isAdmin });
  });

  socket.on('player:updateName', (name) => {
    if (typeof name === 'string' && players[socket.id]) {
      const p = players[socket.id];
      // אם לשחקן יש username (התחבר לחשבון) – אל תאפשר שינוי שם ידני
      if (p.username) {
        return;
      }
      p.name = name.substring(0, 20);
      // וודא שהמטבעות והניקוד תמיד נשמרים
      if (p.coins === undefined || p.coins === null) p.coins = 0;
      if (p.score === undefined || p.score === null) p.score = 0;
      // שלח עדכון עם כל השדות (כולל coins, score)
      const updateData = {
        id: p.id,
        tileX: p.tileX || 0,
        tileY: p.tileY || 0,
        name: p.name,
        color: p.color,
        clothes: p.clothes || { shirt: null, pants: null, shoes: null },
        score: p.score,
        coins: p.coins,
        isInvisible: p.isInvisible || false,
        isStarred: p.isStarred || false
      };
      // אם השחקן בלתי נראה, שלח עדכון רק לבעלים עצמו, אחרת לכולם
      if (p.isInvisible) {
        socket.emit('player:update', updateData);
      } else {
        io.emit('player:update', updateData);
      }
    }
  });

  // Move to tile (isometric tile-based movement)
  socket.on('player:moveToTile', (target) => {
    const p = players[socket.id];
    if (!p) return;
    if (!target || typeof target.tileX !== 'number' || typeof target.tileY !== 'number') return;
    
    // Clamp to room bounds
    const ROOM_WIDTH = 20;
    const ROOM_HEIGHT = 15;
    const tileX = clamp(Math.floor(target.tileX), 0, ROOM_WIDTH - 1);
    const tileY = clamp(Math.floor(target.tileY), 0, ROOM_HEIGHT - 1);
    
    p.tileX = tileX;
    p.tileY = tileY;
    
    if (p.coins === undefined || p.coins === null) p.coins = 0;
    if (p.score === undefined || p.score === null) p.score = 0;
    
    const updateData = {
      id: p.id,
      tileX: p.tileX,
      tileY: p.tileY,
      name: p.name,
      color: p.color,
      clothes: p.clothes || { shirt: null, pants: null, shoes: null },
      score: p.score,
      coins: p.coins,
      isInvisible: p.isInvisible || false,
      isStarred: p.isStarred || false
    };
    
    if (p.isInvisible) {
      socket.emit('player:update', updateData);
    } else {
      io.emit('player:update', updateData);
    }
    
    // Check for collection after moving to tile (p.tileX and p.tileY are already updated)
    checkCollection(socket.id);
  });

  // Teleport player directly למיקום שבחר במיני-מפה (using tiles)
  socket.on('player:teleport', (target) => {
    const p = players[socket.id];
    if (!p) return;
    // Support both tile-based and old x/y for compatibility
    if (target.tileX !== undefined && target.tileY !== undefined) {
      const tileX = clamp(Math.floor(target.tileX), 0, ROOM_WIDTH - 1);
      const tileY = clamp(Math.floor(target.tileY), 0, ROOM_HEIGHT - 1);
      p.tileX = tileX;
      p.tileY = tileY;
    } else if (target.x !== undefined && target.y !== undefined) {
      // Convert old x/y to tiles (rough approximation)
      const tileX = clamp(Math.floor(target.x / 64), 0, ROOM_WIDTH - 1);
      const tileY = clamp(Math.floor(target.y / 64), 0, ROOM_HEIGHT - 1);
      p.tileX = tileX;
      p.tileY = tileY;
    } else {
      return;
    }
    
    if (p.coins === undefined || p.coins === null) p.coins = 0;
    if (p.score === undefined || p.score === null) p.score = 0;
    const updateData = {
      id: p.id,
      tileX: p.tileX,
      tileY: p.tileY,
      name: p.name,
      color: p.color,
      clothes: p.clothes || { shirt: null, pants: null, shoes: null },
      score: p.score,
      coins: p.coins,
      inventory: p.inventory || [],
      isInvisible: p.isInvisible || false,
      isStarred: p.isStarred || false
    };
    if (p.isInvisible) {
      socket.emit('player:update', updateData);
    } else {
      io.emit('player:update', updateData);
    }
    checkCollection(socket.id);
  });

  // Equip clothing slot (shirt/pants/shoes + פריטי חנות / התחלה, כולל שיער)
  socket.on('player:equip', (payload) => {
    const p = players[socket.id];
    if (!p || !payload) return;
    const slot = String(payload.slot || '');
    const rawItemId = payload.itemId;
    const isUnequip = rawItemId === null || rawItemId === undefined || rawItemId === '';
    const itemId = isUnequip ? '' : String(rawItemId);

    p.clothes = p.clothes || { shirt: null, pants: null, shoes: null };

    // יד / יד שמאל / כובע / גלימה / שיער – פריטי חנות + פריטי התחלה חינמיים (Apple, StarterHat)
    if (['hand', 'offhand', 'hat', 'cape', 'hair'].includes(slot)) {
      // אם ביקשו להסיר פריט – אפס את הסלוט
      if (isUnequip) {
        p.clothes[slot] = null;
      } else {
        const isFreeStarter =
          (slot === 'hand' && itemId === 'Apple') ||
          (slot === 'hat' && itemId === 'StarterHat');

        if (!isFreeStarter) {
          if (!p.inventory || !p.inventory.includes(itemId)) return;
        }
        p.clothes[slot] = itemId;
      }
    }
    // חולצות / מכנסיים / נעליים – גם קאטלוג, גם חנות, גם פריטי התחלה
    else if (['shirt','pants','shoes'].includes(slot)) {
      if (isUnequip) {
        // הסר פריט מהסלוט
        p.clothes[slot] = null;
      } else {
        // פריטי התחלה – תמיד מותר
        if ((slot === 'shirt' && itemId === 'StarterShirt') ||
            (slot === 'pants' && itemId === 'StarterPants')) {
          p.clothes[slot] = itemId;
        }
        // פריטים מקטלוג
        else if (CATALOG[slot] && CATALOG[slot].includes(itemId)) {
          p.clothes[slot] = itemId;
        }
        // פריטי חנות (נדירים) – חובה להיות ב-inventory
        else {
          if (!p.inventory || !p.inventory.includes(itemId)) return;
          p.clothes[slot] = itemId;
        }
      }
    } else {
      return;
    }

    // וודא שהמטבעות והניקוד תמיד נשמרים
    if (p.coins === undefined || p.coins === null) p.coins = 0;
    if (p.score === undefined || p.score === null) p.score = 0;
    // שלח עדכון עם כל השדות (כולל coins, score)
    const updateData = {
      id: p.id,
      x: p.x,
      y: p.y,
      name: p.name,
      color: p.color,
      clothes: p.clothes,
      score: p.score,
      coins: p.coins,
      inventory: p.inventory || [],
      isInvisible: p.isInvisible || false,
      isStarred: p.isStarred || false
    };
    persistPlayerToUser(p);
    // אם השחקן בלתי נראה, שלח עדכון רק לבעלים עצמו, אחרת לכולם
    if (p.isInvisible) {
      socket.emit('player:update', updateData);
    } else {
      io.emit('player:update', updateData);
    }
  });

  socket.on('chat:message', (msg) => {
    const p = players[socket.id];
    if (!p) return;
    const text = String(msg || '').slice(0, 200);
    if (!text.trim()) return;
    io.emit('chat:message', { id: socket.id, name: p.name, text, ts: Date.now() });
  });

  socket.on('leaderboard:request', () => {
    socket.emit('leaderboard:update', getLeaderboard());
  });

  // Admin: בקשת רשימת כל המשתמשים הרשומים + סטטוס אונליין
  socket.on('admin:requestUsers', () => {
    if (!isSocketAdmin(socket)) return;
    socket.emit('admin:usersSnapshot', { users: getUsersSnapshot() });
  });

  // Simple admin controls (trusted client): toggle invisible / star for any player
  socket.on('admin:setFlags', (payload = {}) => {
    if (!isSocketAdmin(socket)) return;
    const { targetId, isInvisible, isStarred } = payload;
    if (!targetId || !players[targetId]) return;
    const p = players[targetId];
    if (typeof isInvisible === 'boolean') p.isInvisible = isInvisible;
    if (typeof isStarred === 'boolean') p.isStarred = isStarred;
    // שלח עדכון עם כל השדות (כולל isStarred, isInvisible)
    const updateData = {
      id: p.id,
      x: p.x,
      y: p.y,
      name: p.name,
      color: p.color,
      clothes: p.clothes,
      score: p.score,
      coins: p.coins,
      inventory: p.inventory || [],
      isInvisible: p.isInvisible || false,
      isStarred: p.isStarred || false
    };
    // אם השחקן בלתי נראה, שלח עדכון רק לבעלים עצמו, אחרת לכולם
    if (p.isInvisible) {
      const targetSocket = io.sockets.sockets.get(targetId);
      if (targetSocket) targetSocket.emit('player:update', updateData);
    } else {
      io.emit('player:update', updateData);
    }
  });

  // Admin: הוסף מטבעות לשחקן
  socket.on('admin:addCoins', (payload = {}) => {
    if (!isSocketAdmin(socket)) return;
    const { targetId, amount } = payload;
    if (!targetId || !players[targetId]) return;
    if (typeof amount !== 'number' || amount <= 0) return;

    // אל תאפשר פעולות מנהל שמוסיפות המון מטבעות בבת אחת – זה יכול להיות ניצול או באג
    const safeAmount = Math.min(Math.max(Math.floor(amount), 1), MAX_ADMIN_COINS_PER_OP);

    const p = players[targetId];
    // וודא שהמטבעות הקיימים נשמרים (אם לא מוגדרים, התחל מ-0)
    if (p.coins === undefined || p.coins === null) p.coins = 0;
    p.coins = p.coins + safeAmount;
    if (p.coins < 0) p.coins = 0;
    // שלח עדכון עם כל השדות
    const updateData = {
      id: p.id,
      x: p.x,
      y: p.y,
      name: p.name,
      color: p.color,
      clothes: p.clothes,
      score: p.score,
        coins: p.coins,
      inventory: p.inventory || [],
      isInvisible: p.isInvisible || false,
      isStarred: p.isStarred || false
    };
    // אם השחקן בלתי נראה, שלח עדכון רק לבעלים עצמו, אחרת לכולם
    if (p.isInvisible) {
      const targetSocket = io.sockets.sockets.get(targetId);
      if (targetSocket) targetSocket.emit('player:update', updateData);
    } else {
      io.emit('player:update', updateData);
    }
    persistPlayerToUser(p);
    // שלח הודעה לשחקן שקיבל את המטבעות
    const targetSocket = io.sockets.sockets.get(targetId);
    if (targetSocket) {
      const fromPlayer = players[socket.id];
      targetSocket.emit('admin:coinsGranted', {
        amount: safeAmount,
        fromId: socket.id,
        fromName: (fromPlayer && fromPlayer.name) || 'מנהל'
      });
    }

    // עדכן את הלוח תוצאות
    io.emit('leaderboard:update', getLeaderboard());
  });

  // Admin: תן לשחקן את כל הפריטים מהחנות בחינם
  socket.on('admin:unlockAllItems', () => {
    if (!isSocketAdmin(socket)) return;
    const p = players[socket.id];
    if (!p) return;

    p.inventory = p.inventory || [];
    const allItemIds = Object.keys(SHOP_ITEMS);

    // הוסף כל פריט מהחנות אם עוד לא קיים בתיק
    allItemIds.forEach(id => {
      if (!p.inventory.includes(id)) {
        p.inventory.push(id);
      }
    });

    // שלח עדכון מלא כולל ה-inventory החדש
    const updateData = {
      id: p.id,
      x: p.x,
      y: p.y,
      name: p.name,
      color: p.color,
      clothes: p.clothes,
      score: p.score,
      coins: p.coins,
      inventory: p.inventory,
      isInvisible: p.isInvisible || false,
      isStarred: p.isStarred || false
    };

    if (p.isInvisible) {
      const targetSocket = io.sockets.sockets.get(socket.id);
      if (targetSocket) targetSocket.emit('player:update', updateData);
    } else {
      io.emit('player:update', updateData);
    }

    persistPlayerToUser(p);
    io.emit('leaderboard:update', getLeaderboard());
  });

  socket.on('shop:buy', (itemId) => {
    const p = players[socket.id];
    if (!p || !itemId) return;
    
    const item = SHOP_ITEMS[itemId];
    if (!item) return; // Item doesn't exist
    
    p.coins = p.coins || 0;
    if (p.coins < item.cost) return; // Not enough money
    
    p.inventory = p.inventory || [];
    if (p.inventory.includes(itemId)) return; // Already owned
    
    // Transaction
    p.coins -= item.cost;
    if (p.coins < 0) p.coins = 0;
    p.inventory.push(itemId);
    
    // Send update
    const updateData = {
      id: p.id,
      x: p.x,
      y: p.y,
      name: p.name,
      color: p.color,
      clothes: p.clothes,
      score: p.score,
      coins: p.coins,
      inventory: p.inventory,
      isInvisible: p.isInvisible || false,
      isStarred: p.isStarred || false
    };
    
    if (p.isInvisible) {
      const targetSocket = io.sockets.sockets.get(socket.id);
      if (targetSocket) targetSocket.emit('player:update', updateData);
    } else {
      io.emit('player:update', updateData);
    }
    
    persistPlayerToUser(p);
    // Update leaderboard
    io.emit('leaderboard:update', getLeaderboard());
  });

  socket.on('disconnect', () => {
    const p = players[socket.id];
    if (p) {
      persistPlayerToUser(p);
      delete players[socket.id];
    }
    socket.broadcast.emit('player:leave', socket.id);
    io.emit('leaderboard:update', getLeaderboard());
  });
});

app.get('/healthz', (_, res) => res.send('ok'));

server.listen(PORT, () => {
  console.log(`Listening on http://localhost:${PORT}`);
});
