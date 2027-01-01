/**
 * ScoreKeeper Pro — app.js
 * Application PWA complète : Dame de Pique, Magic, Jeu de 500, Générique
 * Architecture modulaire vanilla JS + IndexedDB
 */

'use strict';

const APP_VERSION = '2.70';
const IMPACT_INDEX_FORMULA_VERSION = 1;
const DEFAULT_MASTER_PASSWORD = 'yco302302';

const PASSWORD_SETTING_KEYS = {
  master: 'password.master',
  manualAdjust: 'password.manualAdjust',
  statsReset: 'password.statsReset',
  dataReset: 'password.dataReset',
};

const DEFAULT_FIVE_HUNDRED_NULL_POINTS = 50;
const DEFAULT_FIVE_HUNDRED_MANUAL_ADJUST_POINTS = 50;
const DEFAULT_HEARTS_END_SCORE = 100;

/* ================================================================
   SECTION 1 : BASE DE DONNÉES (IndexedDB)
   ================================================================ */

const DB = {
  name: 'ScoreKeeperProDB',
  version: 1,
  db: null,

  /** Initialise la base de données IndexedDB */
  async init() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB.name, DB.version);

      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        // Store des parties actives
        if (!db.objectStoreNames.contains('games')) {
          const gs = db.createObjectStore('games', { keyPath: 'id' });
          gs.createIndex('type', 'type', { unique: false });
          gs.createIndex('status', 'status', { unique: false });
        }
        // Store des entrées de journal
        if (!db.objectStoreNames.contains('logs')) {
          const ls = db.createObjectStore('logs', { keyPath: 'id', autoIncrement: true });
          ls.createIndex('gameId', 'gameId', { unique: false });
        }
        // Store des paramètres
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'key' });
        }
      };

      req.onsuccess = (e) => {
        DB.db = e.target.result;
        resolve();
      };
      req.onerror = () => reject(req.error);
    });
  },

  /** Exécute une transaction IDB */
  async tx(stores, mode, fn) {
    return new Promise((resolve, reject) => {
      const tx = DB.db.transaction(stores, mode);
      const result = fn(tx);
      tx.oncomplete = () => resolve(result instanceof Promise ? result : undefined);
      tx.onerror   = () => reject(tx.error);
      if (result instanceof Promise) {
        result.then(resolve).catch(reject);
      }
    });
  },

  /** Sauvegarde un objet dans un store */
  async save(store, obj) {
    return new Promise((resolve, reject) => {
      const tx  = DB.db.transaction(store, 'readwrite');
      const req = tx.objectStore(store).put(obj);
      req.onsuccess = () => resolve(req.result);
      req.onerror   = () => reject(req.error);
    });
  },

  /** Récupère un objet par clé */
  async get(store, key) {
    return new Promise((resolve, reject) => {
      const tx  = DB.db.transaction(store, 'readonly');
      const req = tx.objectStore(store).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror   = () => reject(req.error);
    });
  },

  /** Récupère tous les objets d'un store */
  async getAll(store) {
    return new Promise((resolve, reject) => {
      const tx  = DB.db.transaction(store, 'readonly');
      const req = tx.objectStore(store).getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror   = () => reject(req.error);
    });
  },

  /** Récupère tous les éléments via un index */
  async getByIndex(store, indexName, value) {
    return new Promise((resolve, reject) => {
      const tx    = DB.db.transaction(store, 'readonly');
      const idx   = tx.objectStore(store).index(indexName);
      const req   = idx.getAll(value);
      req.onsuccess = () => resolve(req.result);
      req.onerror   = () => reject(req.error);
    });
  },

  /** Supprime un objet */
  async delete(store, key) {
    return new Promise((resolve, reject) => {
      const tx  = DB.db.transaction(store, 'readwrite');
      const req = tx.objectStore(store).delete(key);
      req.onsuccess = () => resolve();
      req.onerror   = () => reject(req.error);
    });
  },

  /** Vide complètement un store IndexedDB. */
  async clear(store) {
    return new Promise((resolve, reject) => {
      const tx  = DB.db.transaction(store, 'readwrite');
      const req = tx.objectStore(store).clear();
      req.onsuccess = () => resolve();
      req.onerror   = () => reject(req.error);
    });
  },

  /** Ajoute une entrée de journal */
  async log(gameId, player, oldValue, delta, newValue, extra = {}) {
    const entry = {
      gameId,
      timestamp: new Date().toISOString(),
      player,
      oldValue,
      delta,
      newValue,
      ...extra
    };
    return DB.save('logs', entry);
  },

  /** Récupère les logs d'une partie */
  async getLogs(gameId) {
    return DB.getByIndex('logs', 'gameId', gameId);
  },

  /** Paramètres */
  async getSetting(key, def = null) {
    const r = await DB.get('settings', key);
    return r ? r.value : def;
  },
  async setSetting(key, value) {
    return DB.save('settings', { key, value });
  }
};

/* ================================================================
   SÉCURITÉ / MOTS DE PASSE
   ================================================================ */

const Security = {
  /** Crée physiquement les valeurs par défaut dans les paramètres sans écraser une valeur existante, même vide. */
  async ensureDefaults() {
    for (const key of Object.values(PASSWORD_SETTING_KEYS)) {
      const existing = await DB.get('settings', key);
      if (!existing) await DB.setSetting(key, DEFAULT_MASTER_PASSWORD);
    }

    const appDefaults = {
      fiveHundredNullPoints: DEFAULT_FIVE_HUNDRED_NULL_POINTS,
      fiveHundredManualAdjustPoints: DEFAULT_FIVE_HUNDRED_MANUAL_ADJUST_POINTS,
    };
    for (const [key, value] of Object.entries(appDefaults)) {
      const existing = await DB.get('settings', key);
      if (!existing) await DB.setSetting(key, value);
    }
  },

  async get(kind) {
    const key = PASSWORD_SETTING_KEYS[kind];
    if (!key) throw new Error(`Type de mot de passe inconnu: ${kind}`);
    return DB.getSetting(key, DEFAULT_MASTER_PASSWORD);
  },

  async set(kind, value) {
    const key = PASSWORD_SETTING_KEYS[kind];
    if (!key) throw new Error(`Type de mot de passe inconnu: ${kind}`);
    return DB.setSetting(key, value);
  },

  /** Demande et valide un mot de passe enregistré. Une valeur vide désactive la protection correspondante. */
  async require(kind, message) {
    const expected = await this.get(kind);
    if (expected === '') return true;

    const entered = prompt(message);
    if (entered === null) return false;
    if (entered !== expected) {
      Utils.toast('Mot de passe incorrect', 'error', 3200);
      return false;
    }
    return true;
  },
};

/* ================================================================
   SECTION 2 : ÉTAT GLOBAL
   ================================================================ */

const State = {
  currentGame: null,   // partie active complète
  currentScreen: 'home',
  deferredInstallPrompt: null,
};

/* ================================================================
   SECTION 3 : UTILITAIRES
   ================================================================ */

const Utils = {
  /** Génère un identifiant unique */
  uid: () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,

  /** Formate une date ISO en lisible */
  formatDate(iso) {
    const d = new Date(iso);
    return d.toLocaleDateString('fr-CA') + ' ' + d.toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' });
  },

  /** Formate un nombre signé */
  signed(n) { return n > 0 ? `+${n}` : `${n}`; },

  /** Clamp un nombre entre min et max */
  clamp: (v, min, max) => Math.min(max, Math.max(min, v)),

  /** Retourne une copie mélangée aléatoirement (Fisher-Yates). */
  shuffle(items) {
    const arr = [...items];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  },

  /** Choisit un index aléatoire valide. */
  randomIndex(length) {
    return length > 0 ? Math.floor(Math.random() * length) : 0;
  },

  /** Échappe le HTML */
  esc(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  },

  /** Affiche un toast temporaire */
  toast(msg, type = 'info', duration = 2800) {
    const container = document.getElementById('toast-container');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => { el.remove(); }, duration);
  },

  /** Formate une durée en h:mm:ss ou mm:ss. */
  formatDuration(ms) {
    const totalSeconds = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  },

  /** Exporte les données en JSON et propose le téléchargement */
  downloadJSON(data, filename) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
};

/* ================================================================
   CHRONOMÈTRES DE PARTIE
   ================================================================ */

const GameTimer = {
  nowIso() { return new Date().toISOString(); },

  /** Initialise le chrono d'une nouvelle partie sans écraser un chrono existant. */
  initialize(game, startedAt = this.nowIso()) {
    if (!game) return game;
    if (!game.timing || !game.timing.startedAt) {
      game.timing = { startedAt, endedAt: null, durationMs: null };
    }
    if (game.type === 'fiveHundred' && game.mode === 'teams') {
      if (!game.series) game.series = {};
      if (!game.series.currentSetStartedAt && !game.series.finished) {
        game.series.currentSetStartedAt = startedAt;
      }
    }
    return game;
  },

  /** Migration douce : ne fabrique pas de durée pour une ancienne partie déjà terminée. */
  migrate(game) {
    if (!game) return game;
    if (game.status === 'active') this.initialize(game);
    return game;
  },

  currentStartedAt(game) {
    if (!game) return null;
    if (game.type === 'fiveHundred' && game.mode === 'teams') {
      if (game.series?.finished) {
        const last = game.series?.games?.[game.series.games.length - 1];
        return last?.timerStartedAt || game.timing?.startedAt || null;
      }
      return game.series?.currentSetStartedAt || game.timing?.startedAt || null;
    }
    return game.timing?.startedAt || null;
  },

  elapsedMs(game, nowMs = Date.now()) {
    if (!game) return 0;
    const startedAt = this.currentStartedAt(game);
    if (!startedAt) return 0;

    let endedAt = null;
    if (game.type === 'fiveHundred' && game.mode === 'teams' && game.series?.finished) {
      const last = game.series?.games?.[game.series.games.length - 1];
      endedAt = last?.timerEndedAt || last?.finishedAt || game.finishedAt || null;
    } else {
      endedAt = game.timing?.endedAt || null;
    }
    const startMs = new Date(startedAt).getTime();
    const endMs = endedAt ? new Date(endedAt).getTime() : nowMs;
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return 0;
    return Math.max(0, endMs - startMs);
  },

  /** Termine et journalise la partie courante d'une série de 500. */
  finishSet(game, finishedAt = this.nowIso(), gameNumber = null, interrupted = false) {
    if (!game || game.type !== 'fiveHundred' || game.mode !== 'teams') return null;
    this.initialize(game, finishedAt);
    const series = game.series;
    const startedAt = series.currentSetStartedAt || game.timing?.startedAt || finishedAt;
    const startMs = new Date(startedAt).getTime();
    const endMs = new Date(finishedAt).getTime();
    const durationMs = Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.max(0, endMs - startMs) : 0;
    const number = gameNumber || series.gameNumber || ((series.games?.length || 0) + 1);

    game.history = game.history || [];
    game.history.push({
      kind: 'timer',
      scope: 'set',
      seriesGameNumber: number,
      startedAt,
      endedAt: finishedAt,
      durationMs,
      interrupted: !!interrupted,
      timestamp: finishedAt,
    });
    series.currentSetStartedAt = null;
    return { startedAt, endedAt: finishedAt, durationMs, interrupted: !!interrupted };
  },

  startNextSet(game, startedAt = this.nowIso()) {
    if (!game || game.type !== 'fiveHundred' || game.mode !== 'teams') return;
    this.initialize(game, startedAt);
    game.series.currentSetStartedAt = startedAt;
  },

  /** Termine le chrono global d'une partie. */
  finishGame(game, finishedAt = this.nowIso(), journal = true) {
    if (!game) return null;
    this.initialize(game, finishedAt);
    if (game.timing.endedAt) return game.timing;
    const startedAt = game.timing.startedAt;
    const startMs = new Date(startedAt).getTime();
    const endMs = new Date(finishedAt).getTime();
    const durationMs = Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.max(0, endMs - startMs) : 0;
    game.timing.endedAt = finishedAt;
    game.timing.durationMs = durationMs;

    if (journal) {
      game.history = game.history || [];
      game.history.push({
        kind: 'timer',
        scope: 'game',
        startedAt,
        endedAt: finishedAt,
        durationMs,
        timestamp: finishedAt,
      });
    }
    return game.timing;
  },
};

/* ================================================================
   SECTION 4 : ROUTEUR (navigation entre écrans)
   ================================================================ */

// Écrans principaux de la barre d'onglets, et écrans de partie (écran toujours allumé).
const TAB_ROOT_OF = { home: 'home', games: 'games', stats: 'stats', settings: 'settings' };
const GAME_SCREENS = ['hearts', 'magic', 'five-hundred', 'generic'];

// Garde l'écran allumé pendant une partie. Le navigateur relâche le verrou quand
// l'application passe en arrière-plan : on le redemande au retour.
const WakeLock = {
  sentinel: null,
  wanted: false,
  async sync(wanted) {
    this.wanted = wanted;
    if (!('wakeLock' in navigator)) return;
    try {
      if (wanted && !this.sentinel) {
        this.sentinel = await navigator.wakeLock.request('screen');
        this.sentinel.addEventListener('release', () => { this.sentinel = null; });
      } else if (!wanted && this.sentinel) {
        const s = this.sentinel;
        this.sentinel = null;
        await s.release();
      }
    } catch (err) {
      this.sentinel = null;
    }
  },
};
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && WakeLock.wanted) WakeLock.sync(true);
});

// Couleur, icône et description de chaque jeu, partagées par tous les écrans.
const GAME_META = {
  fiveHundred: { label: 'Jeu de 500', desc: 'Équipes ou individuel', color: 'var(--game-fiveh)', icon: '500' },
  hearts: { label: 'Dame de Pique', desc: '26 points par manche', color: 'var(--game-hearts)', icon: '<svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3c-3 4-7 6-7 10a4 4 0 0 0 6.2 3.3L10 21h4l-1.2-4.7A4 4 0 0 0 19 13c0-4-4-6-7-10z"/></svg>' },
  magic: { label: 'Magic', desc: 'Points de vie', color: 'var(--game-magic)', icon: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.6-7 10-7 10z"/></svg>' },
  generic: { label: 'Générique', desc: 'Tout jeu à points', color: 'var(--game-generic)', icon: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>' },
};

const Router = {
  /** Navigue vers un écran donné */
  go(screenId, data = {}) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    const target = document.getElementById(`screen-${screenId}`);
    if (target) {
      target.classList.add('active');
      State.currentScreen = screenId;
      // Barre d'onglets du bas : visible seulement sur les écrans principaux.
      const tabRoot = TAB_ROOT_OF[screenId] || null;
      document.body.classList.toggle('has-tabbar', !!tabRoot);
      document.querySelectorAll('.tab-btn-nav[data-tab]').forEach(b => {
        const active = b.dataset.tab === tabRoot;
        b.classList.toggle('active', active);
        if (active) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      });
      // Pendant une partie, la tablette ne doit pas se mettre en veille.
      WakeLock.sync(GAME_SCREENS.includes(screenId));
      // Appelé au changement d'écran pour rendre le contenu dynamique
      Screens.render(screenId, data);
    }
  }
};

/* ================================================================
   SECTION 5 : TABLES DE POINTAGE — JEU DE 500
   ================================================================ */

// Joueurs par défaut du 500 en équipes. Tant que ces quatre noms restent
// inchangés, les trois partenariats possibles sont utilisés à tour de rôle.
const FIVE_HUNDRED_DEFAULT_TEAM_PLAYERS = ['Yannick', 'Lily-Rose', 'Victor', 'Julie'];

// Les partenaires sont toujours assis aux positions 1+3 et 2+4.
// Chaque ordre ci-dessous représente donc l'un des trois partenariats uniques.
const FIVE_HUNDRED_DEFAULT_TEAM_PAIRINGS = [
  ['Yannick', 'Lily-Rose', 'Victor', 'Julie'],   // Yannick+Victor / Lily-Rose+Julie
  ['Yannick', 'Victor', 'Lily-Rose', 'Julie'],  // Yannick+Lily-Rose / Victor+Julie
  ['Yannick', 'Lily-Rose', 'Julie', 'Victor'],  // Yannick+Julie / Lily-Rose+Victor
];

// Barème du 500 en équipes. La mise de 10 (« la partie ») vaut au minimum
// 1040 points à pique afin d'assurer une victoire même depuis -480, puis
// conserve la progression de 20 points entre les couleurs.
const FIVE_HUNDRED_TEAM_SCORES = {
  '7♠':  140, '7♣': 160, '7♦': 180, '7♥': 200, '7NT': 220,
  '8♠':  240, '8♣': 260, '8♦': 280, '8♥': 300, '8NT': 320,
  '9♠':  340, '9♣': 360, '9♦': 380, '9♥': 400, '9NT': 420,
  '10♠': 1040, '10♣': 1060, '10♦': 1080, '10♥': 1100, '10NT': 1120,
};

// Enchères ouvertes en équipes. Seul 7 O demeure sélectionnable pour les nouvelles donnes.
// Les valeurs 8 O et 9 O sont conservées uniquement pour relire et recalculer l'historique
// des parties créées avec une ancienne version de l'application.
const FIVE_HUNDRED_OPEN_TEAM_SCORES = {
  '7O': 130,
  '8O': 230,
  '9O': 330,
};
const FIVE_HUNDRED_SELECTABLE_OPEN_TEAM_CONTRACTS = new Set(['7O']);

// Contrats spéciaux en équipes.
// Mulot (petit Mulot) : objectif de 0 levée. Le joueur d'en face donne sa meilleure carte au miseur,
// qui lui remet sa carte la plus faible. La main du miseur demeure cachée.
// Réussite = 225 points; échec = 225 points aux adversaires.
const FIVE_HUNDRED_MULOT = {
  key: 'MULOT',
  points: 225,
  failedOpponentPoints: 225,
};

// Gros Mulot : objectif de 0 levée. Aucun échange de carte; le miseur joue toute sa main
// face visible sur la table. Réussite = 330 points; échec = 330 points aux adversaires.
const FIVE_HUNDRED_GROS_MULOT = {
  key: 'GROS_MULOT',
  points: 330,
  failedOpponentPoints: 330,
};

// Compatibilité historique seulement : le Mulot Suprême n'est plus proposé depuis la v2.49.
// Cette définition permet de relire correctement les anciennes parties qui l'utilisaient.
const FIVE_HUNDRED_MULOT_SUPREME = {
  key: 'MULOT_SUPREME',
  points: 500,
  failedOpponentPoints: 500,
};

// Barèmes individuels selon le nombre de joueurs.
// À 2 joueurs, le barème est identique au 500 en équipes.
// À 3 joueurs, la valeur est intermédiaire. À 4 joueurs, le miseur est davantage récompensé.
// La mise de 10 (« Partie ») conserve 1040 à pique puis +20 et gagne immédiatement.
const FIVE_HUNDRED_INDIVIDUAL_SCORES_BY_PLAYERS = {
  2: {
    '7♠':  140, '7♣': 160, '7♦': 180, '7♥': 200, '7NT': 220,
    '8♠':  240, '8♣': 260, '8♦': 280, '8♥': 300, '8NT': 320,
    '9♠':  340, '9♣': 360, '9♦': 380, '9♥': 400, '9NT': 420,
    '10♠': 1040, '10♣': 1060, '10♦': 1080, '10♥': 1100, '10NT': 1120,
  },
  3: {
    '7♠':  190, '7♣': 210, '7♦': 230, '7♥': 250, '7NT': 270,
    '8♠':  340, '8♣': 360, '8♦': 380, '8♥': 400, '8NT': 420,
    '9♠':  490, '9♣': 510, '9♦': 530, '9♥': 550, '9NT': 570,
    '10♠': 1040, '10♣': 1060, '10♦': 1080, '10♥': 1100, '10NT': 1120,
  },
  4: {
    '7♠':  240, '7♣': 260, '7♦': 280, '7♥': 300, '7NT': 320,
    '8♠':  440, '8♣': 460, '8♦': 480, '8♥': 500, '8NT': 520,
    '9♠':  640, '9♣': 660, '9♦': 680, '9♥': 700, '9NT': 720,
    '10♠': 1040, '10♣': 1060, '10♦': 1080, '10♥': 1100, '10NT': 1120,
  },
};

const FIVE_HUNDRED_INDIVIDUAL_OPPONENT_POOL_RATIO = {
  2: 1.00,
  3: 0.85,
  4: 0.70,
};

const SUITS = ['♠','♣','♦','♥','NT'];
const SUIT_LABELS = {
  '♠':  '♠ Pique',
  '♣':  '♣ Trèfle',
  '♦':  '♦ Carreau',
  '♥':  '♥ Cœur',
  'NT': '⬛ Sans atout',
};

/* ================================================================
   SECTION 6 : MOTEURS DE JEU
   ================================================================ */

const Games = {
  /* ─── Dame de Pique / Hearts ─── */
  hearts: {
    /** 13 cœurs à 1 point et la Dame de pique à 13. */
    ROUND_TOTAL: 26,

    create(players) {
      return {
        id: Utils.uid(),
        type: 'hearts',
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        players: players.map(name => ({ name, score: 0 })),
        round: 0,
        history: [], // [{round, scores:[{player,points}], total}]
      };
    },

    /** Contrôle : index du joueur qui a ramassé tous les points de la manche, ou -1. */
    sweeper(deltas) {
      return deltas.findIndex(d => d === this.ROUND_TOTAL);
    },

    /** Valide et enregistre un round. deltas : points ramassés, avant l'effet d'un contrôle. */
    submitRound(game, deltas) {
      // Validé manche par manche : une partie commencée avec l'ancien total de 25 peut continuer.
      const actualDelta = deltas.reduce((s, d) => s + d, 0);
      if (actualDelta !== this.ROUND_TOTAL) {
        return { ok: false, msg: `La manche doit donner ${this.ROUND_TOTAL} points (actuellement ${actualDelta})` };
      }

      // Contrôle : 0 pour celui qui a tout ramassé, 26 pour chacun des autres.
      const sweepIdx = this.sweeper(deltas);
      const applied = sweepIdx < 0 ? deltas : deltas.map((_, i) => i === sweepIdx ? 0 : this.ROUND_TOTAL);

      const round = game.round + 1;
      const snapshot = game.players.map((p, i) => {
        const old = p.score;
        p.score += applied[i];
        return { player: p.name, oldValue: old, delta: applied[i], newValue: p.score };
      });

      game.round = round;
      const entry = { round, scores: snapshot, total: game.players.reduce((s, p) => s + p.score, 0) };
      if (sweepIdx >= 0) Object.assign(entry, { sweepIdx, sweepBy: game.players[sweepIdx].name });
      game.history.push(entry);
      game.updatedAt = new Date().toISOString();
      return { ok: true, snapshot, round, sweepBy: entry.sweepBy || null };
    },

    winner(game) {
      // La partie se termine conventionnellement à un seuil (souvent 100 ou décision group)
      return null; // Hearts est sans fin prédéfinie ici, on l'affiche juste
    }
  },

  /* ─── Magic: The Gathering ─── */
  magic: {
    create(players, startingLife = 20) {
      return {
        id: Utils.uid(),
        type: 'magic',
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        startingLife,
        players: players.map(name => ({ name, life: startingLife, dead: false })),
        history: [],
      };
    },

    /** Modifie les points de vie d'un joueur */
    changeLife(game, playerIdx, delta) {
      const p = game.players[playerIdx];
      const old = p.life;
      p.life = old + delta;

      if (p.life <= 0 && !p.dead) {
        p.dead = true;
        p.life = Math.min(p.life, 0);
      } else if (p.life > 0 && p.dead) {
        p.dead = false;
      }

      game.history.push({
        timestamp: new Date().toISOString(),
        player: p.name,
        oldValue: old,
        delta,
        newValue: p.life,
      });
      game.updatedAt = new Date().toISOString();
      return { old, newValue: p.life };
    },

    alivePlayers(game) {
      return game.players.filter(p => !p.dead);
    }
  },

  /* ─── Jeu de 500 ─── */
  fiveHundred: {
    createTeams(team0Name, team1Name, tablePlayerNames = [], seriesBestOf = 3, defaultRotation = null) {
      const enteredNames = Array.from({length: 4}, (_, i) => tablePlayerNames[i] || FIVE_HUNDRED_DEFAULT_TEAM_PLAYERS[i]);
      const defaultsUnchanged = enteredNames.every((name, i) => name === FIVE_HUNDRED_DEFAULT_TEAM_PLAYERS[i]);

      let names;
      let rotationMeta = null;
      if (defaultsUnchanged && defaultRotation && Number.isInteger(defaultRotation.pairingIndex)) {
        const pairingIndex = ((defaultRotation.pairingIndex % FIVE_HUNDRED_DEFAULT_TEAM_PAIRINGS.length) + FIVE_HUNDRED_DEFAULT_TEAM_PAIRINGS.length) % FIVE_HUNDRED_DEFAULT_TEAM_PAIRINGS.length;
        const baseOrder = [...FIVE_HUNDRED_DEFAULT_TEAM_PAIRINGS[pairingIndex]];
        // Faire aussi tourner le premier miseur sur les quatre joueurs. Une rotation circulaire
        // conserve les partenaires (positions 1+3 et 2+4) tout en équilibrant les départs.
        const starterOffset = ((Number(defaultRotation.starterOffset) || 0) % baseOrder.length + baseOrder.length) % baseOrder.length;
        names = baseOrder.slice(starterOffset).concat(baseOrder.slice(0, starterOffset));
        rotationMeta = {
          managed: true,
          pairingIndex,
          starterOffset,
          sequenceNumber: Math.max(1, Number(defaultRotation.sequenceNumber) || 1),
        };
      } else {
        const shuffledNames = Utils.shuffle(enteredNames);
        // Si les noms par défaut sont modifiés, conserver le comportement historique aléatoire.
        const starterOffset = Utils.randomIndex(shuffledNames.length);
        names = shuffledNames.slice(starterOffset).concat(shuffledNames.slice(0, starterOffset));
      }
      const firstBidderIdx = 0;
      const bestOf = [1, 3, 5, 7].includes(parseInt(seriesBestOf, 10)) ? parseInt(seriesBestOf, 10) : 3;
      const winsNeeded = Math.floor(bestOf / 2) + 1;
      const team0AutoName = `${names[0]} & ${names[2]}`;
      const team1AutoName = `${names[1]} & ${names[3]}`;
      return {
        id: Utils.uid(),
        type: 'fiveHundred',
        mode: 'teams',
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        teams: [
          { name: team0AutoName, score: 0 },
          { name: team1AutoName, score: 0 },
        ],
        // Les partenaires sont toujours les positions 1+3 et 2+4 dans l'ordre affiché.
        tablePlayers: names.map((name, i) => ({ name, seatIdx: i, teamIdx: i % 2 })),
        defaultTeamRotation: rotationMeta,
        statsFormulaVersions: { impactIndex: IMPACT_INDEX_FORMULA_VERSION },
        nextBidderIdx: firstBidderIdx,
        scoreLimit: 1000,
        series: {
          bestOf,
          winsNeeded,
          wins: [0, 0],
          gameNumber: 1,
          games: [],
          finished: false,
          winnerTeamIdx: null,
        },
        history: [],
      };
    },

    createIndividual(players) {
      const shuffledPlayers = Utils.shuffle(players);
      // Comme en équipes, le premier nom affiché est toujours le premier miseur.
      const starterOffset = Utils.randomIndex(shuffledPlayers.length);
      const orderedPlayers = shuffledPlayers.slice(starterOffset).concat(shuffledPlayers.slice(0, starterOffset));
      const firstBidderIdx = 0;
      return {
        id: Utils.uid(),
        type: 'fiveHundred',
        mode: 'individual',
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        // L'ordre affiché est tiré au hasard à chaque début de partie.
        players: orderedPlayers.map(name => ({ name, score: 0 })),
        scoreLimit: 1000,
        // Le premier joueur affiché commence à miser.
        nextBidderIdx: firstBidderIdx,
        history: [],
      };
    },

    /** Compatibilité avec les anciennes créations d'une partie par équipes. */
    create(team0Name, team1Name) {
      return this.createTeams(team0Name, team1Name);
    },

    entities(game) {
      return game.mode === 'individual' ? game.players : game.teams;
    },

    scoreLimit(game) {
      return 1000;
    },

    /** Joueurs dans l'ordre d'affichage autour de la table. */
    tablePlayers(game) {
      if (game.mode === 'individual') {
        return (game.players || []).map((p, i) => ({ name: p.name, seatIdx: i, teamIdx: null }));
      }
      if (!Array.isArray(game.tablePlayers) || game.tablePlayers.length !== 4) {
        game.tablePlayers = Array.from({length: 4}, (_, i) => ({
          name: `Joueur ${i + 1}`,
          seatIdx: i,
          teamIdx: i % 2,
        }));
      }
      return game.tablePlayers;
    },


    ensureTableSetup(game) {
      const seats = this.tablePlayers(game);
      const count = seats.length || 1;
      if (!Number.isInteger(game.nextBidderIdx)) game.nextBidderIdx = 0;
      game.nextBidderIdx = ((game.nextBidderIdx % count) + count) % count;
      if (game.mode === 'teams' && seats.length === 4 && Array.isArray(game.teams) && game.teams.length >= 2) {
        game.teams[0].name = `${seats[0].name} & ${seats[2].name}`;
        game.teams[1].name = `${seats[1].name} & ${seats[3].name}`;
      }
      return seats;
    },

    nextBidder(game) {
      const seats = this.ensureTableSetup(game);
      const seatIdx = game.nextBidderIdx;
      const player = seats[seatIdx];
      return {
        ...player,
        seatIdx,
      };
    },

    /** Après chaque contrat, le premier enchérisseur passe au joueur suivant dans l'ordre d'affichage. */
    advanceNextBidder(game) {
      const seats = this.ensureTableSetup(game);
      game.nextBidderIdx = (game.nextBidderIdx + 1) % seats.length;
      return this.nextBidder(game);
    },

    contractPoints(game, contractKey) {
      if (game?.mode === 'individual') {
        const playerCount = Utils.clamp(game.players?.length || 2, 2, 4);
        const table = FIVE_HUNDRED_INDIVIDUAL_SCORES_BY_PLAYERS[playerCount];
        return table?.[contractKey] || 0;
      }
      if (contractKey === FIVE_HUNDRED_MULOT.key) return FIVE_HUNDRED_MULOT.points;
      if (contractKey === FIVE_HUNDRED_GROS_MULOT.key) return FIVE_HUNDRED_GROS_MULOT.points;
      if (contractKey === FIVE_HUNDRED_MULOT_SUPREME.key) return FIVE_HUNDRED_MULOT_SUPREME.points;
      if (Object.prototype.hasOwnProperty.call(FIVE_HUNDRED_OPEN_TEAM_SCORES, contractKey)) {
        return FIVE_HUNDRED_OPEN_TEAM_SCORES[contractKey];
      }
      return FIVE_HUNDRED_TEAM_SCORES[contractKey] || 0;
    },

    isMulotContract(contractKey) {
      return contractKey === FIVE_HUNDRED_MULOT.key;
    },

    isGrosMulotContract(contractKey) {
      return contractKey === FIVE_HUNDRED_GROS_MULOT.key;
    },

    isMulotSupremeContract(contractKey) {
      return contractKey === FIVE_HUNDRED_MULOT_SUPREME.key;
    },

    isAnyMulotContract(contractKey) {
      return this.isMulotContract(contractKey) || this.isGrosMulotContract(contractKey) || this.isMulotSupremeContract(contractKey);
    },

    isOpenContract(contractKey) {
      return Object.prototype.hasOwnProperty.call(FIVE_HUNDRED_OPEN_TEAM_SCORES, contractKey);
    },

    contractLabel(contractKey) {
      if (this.isMulotContract(contractKey)) return 'Mulot';
      if (this.isGrosMulotContract(contractKey)) return 'Gros Mulot';
      if (this.isMulotSupremeContract(contractKey)) return 'Mulot Suprême';
      if (this.isOpenContract(contractKey)) return `${parseInt(contractKey, 10)} ouvert`;
      return contractKey;
    },

    /** Points accordés aux adversaires lorsque le contrat est chuté en équipes. */
    failedTeamContractPoints(game, contractKey) {
      if (this.isMulotContract(contractKey)) return FIVE_HUNDRED_MULOT.failedOpponentPoints;
      if (this.isGrosMulotContract(contractKey)) return FIVE_HUNDRED_GROS_MULOT.failedOpponentPoints;
      if (this.isMulotSupremeContract(contractKey)) return FIVE_HUNDRED_MULOT_SUPREME.failedOpponentPoints;
      const pts = this.contractPoints(game, contractKey);
      if (this.isGameContract(contractKey)) return Math.floor(pts / 2);
      return pts;
    },

    opponentPoolRatio(game) {
      if (game?.mode !== 'individual') return 1;
      const playerCount = Utils.clamp(game.players?.length || 2, 2, 4);
      return FIVE_HUNDRED_INDIVIDUAL_OPPONENT_POOL_RATIO[playerCount] || 1;
    },

    opponentPointsPool(game, contractKey) {
      const contractPoints = this.contractPoints(game, contractKey);
      const ratio = this.opponentPoolRatio(game);
      return Math.ceil((contractPoints * ratio) / 20) * 20;
    },

    isGameContract(contractKey) {
      return !this.isAnyMulotContract(contractKey) && parseInt(contractKey, 10) === 10;
    },

    teamMembers(game, teamIdx) {
      return this.tablePlayers(game).filter(p => p.teamIdx === teamIdx).map(p => p.name);
    },

    ensureSeries(game) {
      if (game.mode !== 'teams') return null;
      if (!game.series) {
        game.series = { bestOf: 1, winsNeeded: 1, wins: [0, 0], gameNumber: 1, games: [], finished: false, winnerTeamIdx: null };
      }
      if (!Array.isArray(game.series.wins)) game.series.wins = [0, 0];
      if (!Array.isArray(game.series.games)) game.series.games = [];
      (game.teams || []).forEach(t => { t.score = Math.max(0, Number(t.score) || 0); });
      game.scoreLimit = 1000;
      return game.series;
    },

    /** Enregistre la partie de 500 en équipes et prépare la suivante si la série continue. */
    completeTeamGame(game, winnerTeamIdx) {
      const series = this.ensureSeries(game);
      const finishedAt = new Date().toISOString();
      const gameNumber = series.gameNumber || (series.games.length + 1);
      const setTiming = GameTimer.finishSet(game, finishedAt, gameNumber, false);
      const teamsSnapshot = game.teams.map((team, idx) => ({
        name: team.name,
        members: this.teamMembers(game, idx),
        score: team.score,
      }));
      const result = {
        gameNumber,
        finishedAt,
        winnerTeamIdx,
        winnerTeamName: game.teams[winnerTeamIdx].name,
        winnerMembers: this.teamMembers(game, winnerTeamIdx),
        teams: teamsSnapshot,
        finalScores: game.teams.map(t => t.score),
        timerStartedAt: setTiming?.startedAt || null,
        timerEndedAt: setTiming?.endedAt || finishedAt,
        durationMs: setTiming?.durationMs ?? 0,
        statsFormulaVersions: { impactIndex: IMPACT_INDEX_FORMULA_VERSION },
      };
      series.games.push(result);
      series.wins[winnerTeamIdx] = (series.wins[winnerTeamIdx] || 0) + 1;

      const seriesWon = series.wins[winnerTeamIdx] >= series.winsNeeded;
      if (seriesWon) {
        series.finished = true;
        series.winnerTeamIdx = winnerTeamIdx;
        game.status = 'finished';
        game.winnerName = game.teams[winnerTeamIdx].name;
        game.winnerMembers = this.teamMembers(game, winnerTeamIdx);
        game.finishedAt = finishedAt;
        game.winReason = 'series';
        GameTimer.finishGame(game, finishedAt, false);
      } else {
        game.teams.forEach(t => { t.score = 0; });
        series.gameNumber = gameNumber + 1;
        GameTimer.startNextSet(game, finishedAt);
        delete game.winnerName;
        delete game.winnerMembers;
        delete game.winReason;
        game.status = 'active';
      }
      return { result, seriesWon, seriesWinner: seriesWon ? game.teams[winnerTeamIdx] : null };
    },

    /** Applique un résultat de contrat en mode équipes.
     * Contrat normal chuté : valeur complète aux adversaires.
     * Partie chutée : 50 % de la valeur aux adversaires.
     * Mulot chuté : 225 points aux adversaires.
     * Gros Mulot chuté : 330 points aux adversaires.
     * Une partie est gagnée dès qu'une équipe atteint 1000 points.
     */
    applyContract(game, teamIdx, contractKey, success, bidderSeatIdx = null) {
      this.ensureSeries(game);
      const seats = this.ensureTableSetup(game);
      const bidder = Number.isInteger(bidderSeatIdx) ? seats[bidderSeatIdx] : null;
      const openingBidderSeatIdx = Number.isInteger(game.nextBidderIdx) ? game.nextBidderIdx : 0;
      const openingBidder = seats[openingBidderSeatIdx] || null;
      const bidPosition = Number.isInteger(bidderSeatIdx)
        ? ((bidderSeatIdx - openingBidderSeatIdx + seats.length) % seats.length) + 1
        : null;
      const pts = this.contractPoints(game, contractKey);
      const awardedPoints = success ? pts : this.failedTeamContractPoints(game, contractKey);
      const opponentIdx = teamIdx === 0 ? 1 : 0;
      const awardedIdx = success ? teamIdx : opponentIdx;
      const awardedTeam = game.teams[awardedIdx];
      const biddingTeam = game.teams[teamIdx];
      const oldAwarded = awardedTeam.score;
      awardedTeam.score = Math.max(0, oldAwarded + awardedPoints);

      game.history.push({
        kind: 'contract',
        timestamp: new Date().toISOString(),
        team: biddingTeam.name,
        biddingTeamIdx: teamIdx,
        bidder: bidder?.name || null,
        bidderSeatIdx: bidder?.seatIdx ?? bidderSeatIdx,
        bidderTeamIdx: bidder?.teamIdx ?? teamIdx,
        openingBidder: openingBidder?.name || null,
        openingBidderSeatIdx,
        bidPosition,
        impactFormulaVersion: IMPACT_INDEX_FORMULA_VERSION,
        awardedTeam: awardedTeam.name,
        awardedTeamIdx: awardedIdx,
        contract: contractKey,
        points: pts,
        awardedPoints,
        success,
        lossRule: success ? null : (this.isMulotContract(contractKey) ? 'mulot-225' : (this.isGrosMulotContract(contractKey) ? 'gros-mulot-330' : (this.isMulotSupremeContract(contractKey) ? 'mulot-supreme-500' : (this.isGameContract(contractKey) ? 'partie-half' : 'full')))),
        oldValue: oldAwarded,
        delta: awardedPoints,
        newValue: awardedTeam.score,
        seriesGameNumber: game.series.gameNumber,
      });
      const lastHistory = game.history[game.history.length - 1];
      game.updatedAt = new Date().toISOString();

      let winner = game.teams.find(t => t.score >= 1000) || null;
      let gameCompletion = null;
      if (winner) {
        const winnerIdx = game.teams.indexOf(winner);
        gameCompletion = this.completeTeamGame(game, winnerIdx);
      }

      // La rotation du premier miseur est absolue : chaque résultat validé
      // fait avancer au joueur suivant, même si cette donne termine une partie
      // ou la série. Il n'y a aucune exception à cette rotation.
      const nextBidder = this.advanceNextBidder(game);
      lastHistory.nextBidder = nextBidder.name;
      lastHistory.nextBidderSeat = nextBidder.seatIdx;
      return {
        delta: awardedPoints,
        contractPoints: pts,
        awardedPoints,
        awardedTeam,
        awardedTeamIdx: awardedIdx,
        newValue: awardedTeam.score,
        winner,
        gameCompletion,
        nextBidder,
      };
    },

    /** Attribution directe des points en mode équipes, conservée pour compatibilité. */
    applyAwardedContract(game, awardedIdx, contractKey) {
      this.ensureSeries(game);
      const pts = this.contractPoints(game, contractKey);
      const awardedTeam = game.teams[awardedIdx];
      const oldAwarded = awardedTeam.score;
      awardedTeam.score = Math.max(0, oldAwarded + pts);

      game.history.push({
        kind: 'contract',
        timestamp: new Date().toISOString(),
        team: awardedTeam.name,
        awardedTeam: awardedTeam.name,
        awardedTeamIdx: awardedIdx,
        contract: contractKey,
        points: pts,
        success: true,
        directAward: true,
        oldValue: oldAwarded,
        delta: pts,
        newValue: awardedTeam.score,
        seriesGameNumber: game.series.gameNumber,
      });
      const lastHistory = game.history[game.history.length - 1];
      game.updatedAt = new Date().toISOString();

      let winner = game.teams.find(t => t.score >= 1000) || null;
      let gameCompletion = null;
      if (winner) {
        const winnerIdx = game.teams.indexOf(winner);
        gameCompletion = this.completeTeamGame(game, winnerIdx);
      }

      // Compatibilité : cette ancienne voie respecte la même rotation stricte.
      const nextBidder = this.advanceNextBidder(game);
      lastHistory.nextBidder = nextBidder.name;
      lastHistory.nextBidderSeat = nextBidder.seatIdx;
      return {
        delta: pts,
        awardedTeam,
        awardedTeamIdx: awardedIdx,
        newValue: awardedTeam.score,
        winner,
        gameCompletion,
        nextBidder,
      };
    },

    /** À qui va le bonus d'une partie nulle, selon le mode. */
    nullDealTarget(game) {
      if (game.mode !== 'individual') return 'aux deux équipes';
      return game.players.length === 2 ? 'aux deux joueurs' : 'à chaque joueur';
    },

    /** Partie nulle : bonus à chaque équipe (ou joueur) sauf si ce bonus ferait gagner quelqu'un. */
    applyNullDeal(game, configuredPoints = 50) {
      const isTeams = game.mode !== 'individual';
      if (isTeams) this.ensureSeries(game);
      const list = this.entities(game);
      const points = Math.max(0, parseInt(configuredPoints, 10) || 0);
      const blockedTeams = list.filter(t => (Number(t.score) || 0) + points >= 1000);
      const appliedPoints = blockedTeams.length ? 0 : points;
      const before = list.map(t => Number(t.score) || 0);
      if (appliedPoints > 0) {
        list.forEach(t => { t.score = Math.max(0, (Number(t.score) || 0) + appliedPoints); });
      }
      const nextBidder = this.advanceNextBidder(game);
      game.history.push({
        kind: 'nullDeal',
        timestamp: new Date().toISOString(),
        configuredPoints: points,
        appliedPoints,
        blockedBy: blockedTeams.map(t => t.name),
        before,
        after: list.map(t => t.score),
        seriesGameNumber: isTeams ? (game.series?.gameNumber || 1) : undefined,
        nextBidder: nextBidder.name,
      });
      game.updatedAt = new Date().toISOString();
      return { configuredPoints: points, appliedPoints, blockedTeams, nextBidder };
    },

    /**
     * Mode individuel :
     * - le barème du miseur dépend du nombre de joueurs;
     * - s'il gagne, lui seul reçoit la valeur complète du contrat;
     * - s'il perd à 3 ou 4 joueurs, on saisit uniquement les levées des adversaires;
     * - s'il perd à 2 joueurs, l'unique adversaire reçoit tout le bassin, sans saisie de levées;
     * - le bassin distribué vaut 100 % du contrat à 2 joueurs, 85 % à 3 et 70 % à 4;
     * - ce bassin est arrondi au 20 supérieur, puis réparti selon les levées adverses;
     * - aucun score ne devient négatif.
     */
    applyIndividualRound(game, bidderIdx, contractKey, success, opponentTricks = []) {
      const contractPoints = this.contractPoints(game, contractKey);
      const opponentPoolRatio = this.opponentPoolRatio(game);
      const opponentPointsPool = success ? 0 : this.opponentPointsPool(game, contractKey);
      const snapshots = [];
      let pointsPerOpposingTrick = 0;

      if (success) {
        game.players.forEach((p, i) => {
          const old = p.score;
          const delta = i === bidderIdx ? contractPoints : 0;
          p.score = Math.max(0, old + delta);
          snapshots.push({ player: p.name, tricks: null, oldValue: old, delta, newValue: p.score });
        });
      } else if (game.players.length === 2) {
        pointsPerOpposingTrick = null;
        game.players.forEach((p, i) => {
          const old = p.score;
          const delta = i === bidderIdx ? 0 : opponentPointsPool;
          p.score = Math.max(0, old + delta);
          snapshots.push({ player: p.name, tricks: null, oldValue: old, delta, newValue: p.score });
        });
      } else {
        const opposingTricks = game.players.reduce((sum, _, i) => {
          return sum + (i === bidderIdx ? 0 : (parseInt(opponentTricks[i], 10) || 0));
        }, 0);
        pointsPerOpposingTrick = opposingTricks > 0 ? Math.ceil(opponentPointsPool / opposingTricks) : 0;

        game.players.forEach((p, i) => {
          const old = p.score;
          const tricks = i === bidderIdx ? null : (parseInt(opponentTricks[i], 10) || 0);
          const delta = i === bidderIdx ? 0 : tricks * pointsPerOpposingTrick;
          p.score = Math.max(0, old + delta);
          snapshots.push({ player: p.name, tricks, oldValue: old, delta, newValue: p.score });
        });
      }

      game.history.push({
        kind: 'individualRound',
        timestamp: new Date().toISOString(),
        bidder: game.players[bidderIdx].name,
        bidderIdx,
        contract: contractKey,
        contractPoints,
        success,
        opponentTricks: success ? [] : [...opponentTricks],
        opponentPoolRatio,
        opponentPointsPool,
        pointsPerOpposingTrick,
        scores: snapshots,
      });
      const nextBidder = this.advanceNextBidder(game);
      const lastHistory = game.history[game.history.length - 1];
      lastHistory.nextBidder = nextBidder.name;
      lastHistory.nextBidderSeat = nextBidder.clock;
      game.updatedAt = new Date().toISOString();

      let winner = null;
      if (success && this.isGameContract(contractKey)) {
        // Une mise de 10 réussie gagne immédiatement, quel que soit le score précédent.
        winner = game.players[bidderIdx];
        game.status = 'finished';
        game.winnerName = winner.name;
        game.winReason = 'contract10';
        game.finishedAt = new Date().toISOString();
        GameTimer.finishGame(game, game.finishedAt, true);
      } else {
        winner = game.players.find(p => p.score >= 1000) || null;
        if (winner) {
          game.status = 'finished';
          game.winnerName = winner.name;
          game.winReason = 'score';
          game.finishedAt = new Date().toISOString();
          GameTimer.finishGame(game, game.finishedAt, true);
        }
      }
      return { success, contractPoints, opponentPoolRatio, opponentPointsPool, pointsPerOpposingTrick, snapshots, winner };
    },

    /** Ajustement manuel, utilisé notamment pour les pénalités. */
    adjustScore(game, entityIdx, delta) {
      const list = this.entities(game);
      const entity = list[entityIdx];
      const old = entity.score;
      // Tous les modes 500 sont maintenant sans score négatif.
      entity.score = Math.max(0, old + delta);
      const appliedDelta = entity.score - old;

      game.history.push({
        kind: 'manual',
        timestamp: new Date().toISOString(),
        player: game.mode === 'individual' ? entity.name : undefined,
        team: game.mode === 'individual' ? undefined : entity.name,
        entityIdx,
        requestedDelta: delta,
        oldValue: old,
        delta: appliedDelta,
        newValue: entity.score,
        seriesGameNumber: game.mode === 'teams' ? (game.series?.gameNumber || 1) : undefined,
      });
      game.updatedAt = new Date().toISOString();

      let winner = list.find(e => e.score >= 1000) || null;
      let gameCompletion = null;
      if (winner) {
        if (game.mode === 'teams') {
          gameCompletion = this.completeTeamGame(game, list.indexOf(winner));
        } else {
          game.status = 'finished';
          game.winnerName = winner.name;
          game.finishedAt = new Date().toISOString();
          game.winReason = 'score';
          GameTimer.finishGame(game, game.finishedAt, true);
        }
      }
      return { old, delta: appliedDelta, newValue: entity.score, winner, gameCompletion };
    }

  },

  /* ─── Générique ─── */
  generic: {
    create(players, scoreLimit = null) {
      return {
        id: Utils.uid(),
        type: 'generic',
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        players: players.map(name => ({ name, score: 0 })),
        scoreLimit,
        history: [],
      };
    },

    changeScore(game, playerIdx, delta) {
      const p = game.players[playerIdx];
      const old = p.score;
      p.score += delta;

      game.history.push({
        timestamp: new Date().toISOString(),
        player: p.name,
        oldValue: old,
        delta,
        newValue: p.score,
      });
      game.updatedAt = new Date().toISOString();

      const winner = game.scoreLimit !== null && p.score >= game.scoreLimit ? p : null;
      if (winner) {
        game.status = 'finished';
        game.winnerName = winner.name;
        game.finishedAt = new Date().toISOString();
        GameTimer.finishGame(game, game.finishedAt, true);
      }

      return { old, newValue: p.score, winner };
    }
  }
};

/* ================================================================
   STATISTIQUES : normalisation des parties terminées
   ================================================================ */

const Stats = {
  gameLabel(type) {
    return ({ hearts: 'Dame de Pique', magic: 'Magic', fiveHundred: '500', generic: 'Générique' })[type] || type;
  },

  nameKey(name) { return String(name || '').trim().toLocaleLowerCase('fr-CA'); },

  teamKey(members) {
    return (members || []).map(n => this.nameKey(n)).sort().join('|');
  },

  teamLabel(members) {
    return [...(members || [])].sort((a,b) => a.localeCompare(b, 'fr-CA')).join(' - ');
  },

  inferWinnerName(game) {
    // Une partie archivée explicitement sans gagnant reste une partie jouée,
    // mais ne doit jamais créer artificiellement une victoire dans les statistiques.
    if (game.archivedWithoutWinner) return null;
    if (game.winnerName) return game.winnerName;
    const players = game.players || [];
    if (!players.length) return null;
    if (game.type === 'hearts') {
      const min = Math.min(...players.map(p => p.score));
      const tied = players.filter(p => p.score === min);
      return tied.length === 1 ? tied[0].name : null;
    }
    if (game.type === 'magic') {
      const alive = players.filter(p => !p.dead && p.life > 0);
      return alive.length === 1 ? alive[0].name : null;
    }
    if (game.type === 'generic') {
      const max = Math.max(...players.map(p => p.score));
      const tied = players.filter(p => p.score === max);
      return tied.length === 1 ? tied[0].name : null;
    }
    return null;
  },

  recordsFromGame(game) {
    const records = [];
    if (game.type === 'fiveHundred' && (game.mode || 'teams') === 'teams' && game.series?.games?.length) {
      game.series.games.forEach((sg, idx) => {
        const teams = (sg.teams || game.teams.map((t, ti) => ({
          name: t.name,
          members: Games.fiveHundred.teamMembers(game, ti),
        }))).map((t, ti) => ({
          name: t.name,
          members: t.members || Games.fiveHundred.teamMembers(game, ti),
          key: this.teamKey(t.members || Games.fiveHundred.teamMembers(game, ti)),
        }));
        const winnerTeamIdx = Number.isInteger(sg.winnerTeamIdx) ? sg.winnerTeamIdx : 0;
        records.push({
          id: `${game.id}:series:${sg.gameNumber || idx + 1}`,
          sourceGameId: game.id,
          seriesGameNumber: sg.gameNumber || idx + 1,
          date: sg.finishedAt || game.updatedAt || game.createdAt,
          gameType: 'fiveHundred', gameLabel: '500', mode: 'teams',
          players: teams.flatMap(t => t.members),
          teams,
          winnerPlayers: teams[winnerTeamIdx]?.members || [],
          winnerTeamKey: teams[winnerTeamIdx]?.key || null,
          winnerTeamIdx,
          finalScores: Array.isArray(sg.finalScores) ? sg.finalScores.map(Number) : (sg.teams || []).map(t => Number(t.score) || 0),
          durationMs: Number(sg.durationMs) || 0,
        });
      });
      return records;
    }

    if (game.status !== 'finished') return records;
    if (game.type === 'fiveHundred' && (game.mode || 'teams') === 'teams') {
      const teams = (game.teams || []).map((t, ti) => {
        const members = Games.fiveHundred.teamMembers(game, ti);
        return { name: t.name, members, key: this.teamKey(members) };
      });
      const winnerIdx = teams.findIndex(t => t.name === game.winnerName);
      records.push({
        id: game.id, sourceGameId: game.id, seriesGameNumber: 1, date: game.finishedAt || game.updatedAt || game.createdAt,
        gameType: 'fiveHundred', gameLabel: '500', mode: 'teams',
        players: teams.flatMap(t => t.members), teams,
        winnerPlayers: winnerIdx >= 0 ? teams[winnerIdx].members : [],
        winnerTeamKey: winnerIdx >= 0 ? teams[winnerIdx].key : null,
        winnerTeamIdx: winnerIdx >= 0 ? winnerIdx : null,
        finalScores: (game.teams || []).map(t => Number(t.score) || 0),
        durationMs: Number(game.durationMs) || 0,
      });
      return records;
    }

    const players = (game.players || []).map(p => p.name);
    const winnerName = this.inferWinnerName(game);
    records.push({
      id: game.id,
      sourceGameId: game.id,
      seriesGameNumber: 1,
      date: game.finishedAt || game.updatedAt || game.createdAt,
      gameType: game.type,
      gameLabel: this.gameLabel(game.type),
      mode: 'individual',
      players,
      teams: [],
      winnerPlayers: winnerName ? [winnerName] : [],
      winnerTeamKey: null,
    });
    return records;
  },

  contractRecordsFromGame(game) {
    if (!game || game.type !== 'fiveHundred') return [];
    const mode = game.mode || 'teams';
    let history = Array.isArray(game.history) ? game.history : [];
    // Partie abandonnée : seuls comptent les contrats des parties déjà complétées de la série.
    if (game.status === 'abandoned') {
      const completed = mode === 'teams' ? (game.series?.games || []).map(g => g.gameNumber) : [];
      history = history.filter(e => completed.includes(e?.seriesGameNumber));
    }

    if (mode === 'teams') {
      const seats = Games.fiveHundred.tablePlayers(game);
      const records = [];
      let openingSeatIdx = 0;

      const seatIndexByName = (name) => seats.findIndex(p => this.nameKey(p.name) === this.nameKey(name));
      const normalizeSeat = (idx) => Number.isInteger(idx) && seats.length ? ((idx % seats.length) + seats.length) % seats.length : null;

      history.forEach((e, idx) => {
        if (!e) return;

        // Le premier miseur progresse après chaque résultat, incluant une partie nulle.
        // Pour les anciennes données, on reconstruit donc la position de parole à partir
        // du prochain miseur enregistré ou, à défaut, par rotation simple.
        if (e.kind === 'contract' && e.bidder) {
          let bidderSeatIdx = Number.isInteger(e.bidderSeatIdx) ? normalizeSeat(e.bidderSeatIdx) : seatIndexByName(e.bidder);
          if (bidderSeatIdx < 0) bidderSeatIdx = null;
          const inferredOpening = Number.isInteger(e.openingBidderSeatIdx) ? normalizeSeat(e.openingBidderSeatIdx) : normalizeSeat(openingSeatIdx);
          const bidPosition = Number.isInteger(e.bidPosition)
            ? e.bidPosition
            : (bidderSeatIdx === null || inferredOpening === null ? null : ((bidderSeatIdx - inferredOpening + seats.length) % seats.length) + 1);
          const seat = bidderSeatIdx === null ? null : seats[bidderSeatIdx];
          const teamIdx = Number.isInteger(e.bidderTeamIdx) ? e.bidderTeamIdx : (seat?.teamIdx ?? null);
          const members = teamIdx === null ? [] : seats.filter(p => p.teamIdx === teamIdx).map(p => p.name);
          const team = teamIdx === null ? null : {
            name: game.teams?.[teamIdx]?.name || this.teamLabel(members),
            members,
            key: this.teamKey(members),
          };
          const contractPoints = Number(e.points) || Games.fiveHundred.contractPoints(game, e.contract) || 0;
          const awardedPoints = Number(e.awardedPoints ?? e.delta) || 0;
          const awardedTeamIdx = Number.isInteger(e.awardedTeamIdx) ? e.awardedTeamIdx : (e.success ? teamIdx : (teamIdx === null ? null : (teamIdx === 0 ? 1 : 0)));
          records.push({
            id: `${game.id}:contract:${e.timestamp || idx}:${idx}`,
            sourceGameId: game.id,
            date: e.timestamp || game.updatedAt || game.createdAt,
            gameType: 'fiveHundred',
            gameLabel: '500',
            mode: 'teams',
            player: e.bidder,
            playerKey: this.nameKey(e.bidder),
            team,
            teamIdx,
            contract: e.contract,
            contractPoints,
            awardedPoints,
            awardedTeamIdx,
            success: !!e.success,
            netImpact: e.success ? contractPoints : -awardedPoints,
            bidderSeatIdx,
            openingBidderSeatIdx: inferredOpening,
            openingBidder: e.openingBidder || (inferredOpening === null ? null : seats[inferredOpening]?.name || null),
            bidPosition,
            seriesGameNumber: e.seriesGameNumber || null,
            oldValue: Number(e.oldValue) || 0,
            newValue: Number(e.newValue) || 0,
          });
        }

        if (e.kind === 'contract' || e.kind === 'nullDeal') {
          let next = Number.isInteger(e.nextBidderSeat) ? normalizeSeat(e.nextBidderSeat) : seatIndexByName(e.nextBidder);
          if (next === null || next < 0) next = normalizeSeat((openingSeatIdx || 0) + 1);
          openingSeatIdx = next ?? 0;
        }
      });
      return records;
    }

    return history
      .filter(e => e?.kind === 'individualRound' && e.bidder)
      .map((e, idx) => ({
        id: `${game.id}:contract:${e.timestamp || idx}:${idx}`,
        sourceGameId: game.id,
        date: e.timestamp || game.updatedAt || game.createdAt,
        gameType: 'fiveHundred',
        gameLabel: '500',
        mode: 'individual',
        player: e.bidder,
        team: null,
        contract: e.contract,
        success: !!e.success,
        seriesGameNumber: null,
      }));
  },

  records(games) { return (games || []).flatMap(g => this.recordsFromGame(g)); },
  contractRecords(games) { return (games || []).flatMap(g => this.contractRecordsFromGame(g)); },

  contractDisplayLabel(contractKey) {
    if (!contractKey) return 'Contrat';
    if (Games.fiveHundred.isMulotContract(contractKey)) return 'Mulot';
    if (Games.fiveHundred.isGrosMulotContract(contractKey)) return 'Gros Mulot';
    if (Games.fiveHundred.isMulotSupremeContract(contractKey)) return 'Mulot Suprême';
    if (Games.fiveHundred.isOpenContract(contractKey)) return `${parseInt(contractKey, 10)} ouverte`;
    const m = String(contractKey).match(/^(7|8|9|10)(♠|♣|♦|♥|NT)$/);
    if (!m) return Games.fiveHundred.contractLabel(contractKey);
    const bid = m[1] === '10' ? 'Partie' : m[1];
    const suit = m[2] === 'NT' ? 'S' : m[2];
    return `${bid} ${suit}`;
  },

  impactIndex(bid = {}, imp = {}) {
    const winPct = this.pct(imp.wins || 0, imp.games || 0);
    const successPct = this.pct(bid.success || 0, bid.contracts || 0);
    const successPoints = Number(bid.successPoints) || 0;
    const failedCost = Number(bid.failedCost) || 0;
    const valueEfficiency = (successPoints + failedCost) > 0
      ? this.pct(successPoints, successPoints + failedCost) : 50;
    const contributionPct = this.pct(imp.winsWithSuccess || 0, imp.wins || 0);
    const finisherPct = this.pct(imp.decisiveWins || 0, imp.wins || 0);
    const raw = 0.35*winPct + 0.25*successPct + 0.20*valueEfficiency + 0.10*contributionPct + 0.10*finisherPct;
    return {
      version: IMPACT_INDEX_FORMULA_VERSION,
      score: raw / 10,
      winPct, successPct, valueEfficiency, contributionPct, finisherPct,
    };
  },

  sparklineSvg(values = []) {
    const nums = values.map(Number).filter(Number.isFinite);
    if (!nums.length) return '<div class="stats-spark-empty">Aucune donnée</div>';
    const width = 300, height = 72, padX = 4, padY = 7;
    const min = Math.min(...nums), max = Math.max(...nums);
    const span = Math.max(0.0001, max - min);
    const step = nums.length > 1 ? (width - 2*padX) / (nums.length - 1) : 0;
    const pts = nums.map((v,i) => {
      const x = padX + i*step;
      const y = height - padY - ((v-min)/span)*(height-2*padY);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    const last = pts.split(' ').pop();
    return `<svg class="stats-sparkline" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true"><line x1="${padX}" y1="${height-padY}" x2="${width-padX}" y2="${height-padY}" class="stats-spark-base"/><polyline points="${pts}" class="stats-spark-line"/>${last ? `<circle cx="${last.split(',')[0]}" cy="${last.split(',')[1]}" r="3.2" class="stats-spark-dot"/>` : ''}</svg>`;
  },

  pct(wins, games) { return games ? (wins * 100 / games) : 0; },
};

/* ================================================================
   STATISTIQUES UNIFIÉES : même structure que le 500 en équipe pour
   la Dame de Pique, Magic, le Générique et le 500 individuel.
   Indice sur 10 = victoires 35 % · efficacité 25 % · valeur 20 %
   · contribution 10 % · fin de partie 10 %. Seule la façon de mesurer
   chaque ingrédient change selon le jeu.
   ================================================================ */

const UnifiedStats = {
  selectedPlayer: null,

  /** Clé de jeu utilisée par les puces de l'écran des statistiques. */
  gameKeyOf(record) {
    if (record.gameType === 'fiveHundred') return record.mode === 'teams' ? 'fiveHundredTeams' : 'fiveHundredSolo';
    return record.gameType;
  },

  DEFS: {
    hearts: {
      label: 'Dame de Pique',
      keyMetric: 'Moy./manche',
      lowerIsBetter: true,
      components: {
        win: 'Victoires',
        efficiency: 'Manches à 0 point',
        value: 'Points évités par rapport à la table',
        contribution: 'Manches sans la Dame de pique',
        finisher: 'Parties terminées dans la meilleure moitié',
      },
      explain: 'manches à 0 point, points évités par rapport à la moyenne de la table, manches sans la Dame de pique et parties terminées dans la meilleure moitié.',
    },
    magic: {
      label: 'Magic',
      keyMetric: 'Rang moyen',
      components: {
        win: 'Victoires',
        efficiency: 'Rang de survie',
        value: 'Points de vie restants à la fin',
        contribution: 'Parties dans la meilleure moitié',
        finisher: 'Parties sans être éliminé en premier',
      },
      explain: 'rang de survie, points de vie restants, parties dans la meilleure moitié et parties sans être éliminé en premier.',
    },
    generic: {
      label: 'Générique',
      keyMetric: 'Points moy.',
      components: {
        win: 'Victoires',
        efficiency: 'Rang final',
        value: 'Points par rapport au gagnant',
        contribution: 'Parties dans la meilleure moitié',
        finisher: 'Parties au-dessus de la moyenne de la table',
      },
      explain: 'rang final, points par rapport au gagnant, parties dans la meilleure moitié et parties au-dessus de la moyenne de la table.',
    },
    fiveHundredSolo: {
      label: '500 individuel',
      keyMetric: 'Contrats réussis',
      components: {
        win: 'Victoires',
        efficiency: 'Contrats réussis',
        value: 'Pointage final sur 1000',
        contribution: 'Part des contrats pris',
        finisher: 'Parties dans la meilleure moitié',
      },
      explain: 'contrats réussis, pointage final sur 1000, part des contrats pris et parties dans la meilleure moitié.',
    },
  },

  WEIGHTS: { win: 0.35, efficiency: 0.25, value: 0.20, contribution: 0.10, finisher: 0.10 },

  /** Classement final d'une partie : liste {name, place, value} (place 1 = meilleur, égalités partagées). */
  placements(gameKey, game) {
    const players = game?.players || [];
    if (!players.length) return [];
    let scored;
    if (gameKey === 'magic') {
      // Plus tard un joueur est éliminé, meilleur est son rang. Les survivants passent devant.
      const deathAt = new Map();
      (game.history || []).forEach((h, i) => {
        if (h && Number(h.newValue) <= 0 && !deathAt.has(h.player)) deathAt.set(h.player, i);
      });
      scored = players.map(p => ({
        name: p.name,
        sortKey: (!p.dead && p.life > 0) ? 1e9 + Number(p.life || 0) : (deathAt.has(p.name) ? deathAt.get(p.name) : -1),
        value: Number(p.life) || 0,
      }));
      scored.sort((a, b) => b.sortKey - a.sortKey);
    } else {
      const lower = gameKey === 'hearts';
      scored = players.map(p => ({ name: p.name, sortKey: Number(p.score) || 0, value: Number(p.score) || 0 }));
      scored.sort((a, b) => lower ? a.sortKey - b.sortKey : b.sortKey - a.sortKey);
    }
    let place = 0;
    return scored.map((s, i) => {
      if (i === 0 || s.sortKey !== scored[i - 1].sortKey) place = i + 1;
      return { name: s.name, place, value: s.value };
    });
  },

  /** Mesures par joueur sur un ensemble de parties (objets {record, game}). */
  measure(gameKey, items) {
    const players = new Map();
    const get = (name) => {
      const key = Stats.nameKey(name);
      if (!players.has(key)) players.set(key, {
        key, name, games: 0, wins: 0, placeSum: 0, placeNorm: 0, topHalf: 0, notFirstOut: 0, aboveAvg: 0,
        rounds: 0, roundPoints: 0, zeroRounds: 0, queenRounds: 0, queenKnownRounds: 0, bigRounds: 0,
        relValue: 0, lifeShare: 0, scoreSum: 0, contracts: 0, success: 0, tableContracts: 0,
      });
      return players.get(key);
    };
    let tableRoundPoints = 0, tableRounds = 0;

    items.forEach(({ record, game }) => {
      const place = this.placements(gameKey, game);
      const n = place.length;
      const winners = new Set((record.winnerPlayers || []).map(w => Stats.nameKey(w)));
      const values = place.map(p => p.value);
      const avg = values.reduce((s, v) => s + v, 0) / (n || 1);
      const best = gameKey === 'hearts' ? Math.min(...values) : Math.max(...values);
      const lastPlace = Math.max(...place.map(p => p.place));

      place.forEach(p => {
        const x = get(p.name);
        x.games += 1;
        if (winners.has(x.key)) x.wins += 1;
        x.placeSum += p.place;
        x.placeNorm += n > 1 ? (n - p.place) / (n - 1) : 1;
        if (p.place <= Math.ceil(n / 2)) x.topHalf += 1;
        if (!(gameKey === 'magic' && p.place === lastPlace && n > 1)) x.notFirstOut += 1;
        if (gameKey === 'hearts' ? p.value < avg : p.value > avg) x.aboveAvg += 1;
        x.scoreSum += p.value;
        if (gameKey === 'generic') x.relValue += best > 0 ? Math.max(0, Math.min(1, p.value / best)) : 0.5;
        if (gameKey === 'magic') x.lifeShare += Math.max(0, Math.min(1, p.value / (Number(game.startingLife) || 20)));
        if (gameKey === 'fiveHundredSolo') x.relValue += Math.max(0, Math.min(1, p.value / 1000));
      });

      if (gameKey === 'hearts') {
        (game.history || []).forEach(r => {
          if (!Array.isArray(r?.scores)) return;
          const queenKnown = Object.prototype.hasOwnProperty.call(r, 'queenTo');
          r.scores.forEach(s => {
            const x = get(s.player);
            const pts = Number(s.delta) || 0;
            x.rounds += 1;
            x.roundPoints += pts;
            if (pts === 0) x.zeroRounds += 1;
            if (pts >= 13) x.bigRounds += 1;
            if (queenKnown) {
              x.queenKnownRounds += 1;
              if (r.queenTo === s.player) x.queenRounds += 1;
            }
            tableRoundPoints += pts;
            tableRounds += 1;
          });
        });
      }

      if (gameKey === 'fiveHundredSolo') {
        const contracts = Stats.contractRecordsFromGame(game);
        place.forEach(p => { get(p.name).tableContracts += contracts.length; });
        contracts.forEach(c => {
          const x = get(c.player);
          x.contracts += 1;
          if (c.success) x.success += 1;
        });
      }
    });

    const tableAvgRound = tableRounds ? tableRoundPoints / tableRounds : 0;
    players.forEach(x => {
      const pct = (a, b) => b ? (a * 100) / b : 0;
      const c = {};
      c.win = pct(x.wins, x.games);
      if (gameKey === 'hearts') {
        const avgRound = x.rounds ? x.roundPoints / x.rounds : 0;
        x.keyValue = avgRound;
        x.keyText = x.rounds ? avgRound.toFixed(1).replace('.', ',') : '—';
        c.efficiency = pct(x.zeroRounds, x.rounds);
        c.value = tableAvgRound > 0 ? Math.max(0, Math.min(100, 50 + ((tableAvgRound - avgRound) / tableAvgRound) * 50)) : 50;
        c.contribution = x.queenKnownRounds ? 100 - pct(x.queenRounds, x.queenKnownRounds) : 100 - pct(x.bigRounds, x.rounds);
        c.finisher = pct(x.topHalf, x.games);
      } else if (gameKey === 'magic') {
        x.keyValue = x.games ? x.placeSum / x.games : 0;
        x.keyText = x.games ? x.keyValue.toFixed(1).replace('.', ',') : '—';
        c.efficiency = x.games ? (x.placeNorm / x.games) * 100 : 0;
        c.value = x.games ? (x.lifeShare / x.games) * 100 : 0;
        c.contribution = pct(x.topHalf, x.games);
        c.finisher = pct(x.notFirstOut, x.games);
      } else if (gameKey === 'generic') {
        x.keyValue = x.games ? x.scoreSum / x.games : 0;
        x.keyText = x.games ? String(Math.round(x.keyValue)) : '—';
        c.efficiency = x.games ? (x.placeNorm / x.games) * 100 : 0;
        c.value = x.games ? (x.relValue / x.games) * 100 : 0;
        c.contribution = pct(x.topHalf, x.games);
        c.finisher = pct(x.aboveAvg, x.games);
      } else {
        x.keyValue = pct(x.success, x.contracts);
        x.keyText = x.contracts ? `${x.success}/${x.contracts}` : '—';
        c.efficiency = x.contracts ? pct(x.success, x.contracts) : 50;
        c.value = x.games ? (x.relValue / x.games) * 100 : 0;
        c.contribution = pct(x.contracts, x.tableContracts);
        c.finisher = pct(x.topHalf, x.games);
      }
      x.components = c;
      x.index = Object.entries(this.WEIGHTS).reduce((s, [k, w]) => s + w * (c[k] || 0), 0) / 10;
    });
    return [...players.values()];
  },

  /** Plus long enchaînement de victoires par joueur, dans l'ordre chronologique. */
  streaks(items) {
    const current = new Map(), best = new Map();
    items.forEach(({ record }) => {
      const winners = new Set((record.winnerPlayers || []).map(w => Stats.nameKey(w)));
      (record.players || []).forEach(name => {
        const key = Stats.nameKey(name);
        const v = winners.has(key) ? (current.get(key) || 0) + 1 : 0;
        current.set(key, v);
        const b = best.get(key);
        if (!b || v > b.n) best.set(key, { name, n: v });
      });
    });
    return [...best.values()].sort((a, b) => b.n - a.n)[0] || null;
  },

  records(gameKey, items) {
    const out = [];
    const ordered = items.slice().sort((a, b) => new Date(a.record.date) - new Date(b.record.date));
    const streak = this.streaks(ordered);
    if (gameKey === 'hearts') {
      const wins = items.map(({ game, record }) => {
        const w = (game.players || []).find(p => (record.winnerPlayers || []).some(n => Stats.nameKey(n) === Stats.nameKey(p.name)));
        return w ? { name: w.name, score: w.score } : null;
      }).filter(Boolean).sort((a, b) => a.score - b.score)[0];
      if (wins) out.push(['Plus petit total gagnant', `${wins.score} · ${wins.name}`]);
      let worst = null;
      items.forEach(({ game }) => (game.history || []).forEach(r => (r.scores || []).forEach(s => {
        if (!worst || Number(s.delta) > worst.pts) worst = { pts: Number(s.delta) || 0, name: s.player };
      })));
      if (worst) out.push(['Plus grosse manche subie', `${worst.pts} · ${worst.name}`]);
      const longest = items.map(({ game }) => (game.history || []).filter(r => Array.isArray(r?.scores)).length).sort((a, b) => b - a)[0];
      if (longest) out.push(['Partie la plus longue', `${longest} manches`]);
    } else if (gameKey === 'magic') {
      const bestLife = items.map(({ game, record }) => {
        const w = (game.players || []).find(p => (record.winnerPlayers || []).some(n => Stats.nameKey(n) === Stats.nameKey(p.name)));
        return w ? { name: w.name, life: w.life } : null;
      }).filter(Boolean).sort((a, b) => b.life - a.life)[0];
      if (bestLife) out.push(['Victoire avec le plus de vie', `${bestLife.life} PV · ${bestLife.name}`]);
    } else {
      const top = items.flatMap(({ game }) => (game.players || []).map(p => ({ name: p.name, score: Number(p.score) || 0 }))).sort((a, b) => b.score - a.score)[0];
      if (top) out.push(['Plus haut pointage', `${top.score} · ${top.name}`]);
    }
    if (streak && streak.n > 1) out.push(['Plus longue série de victoires', `${streak.n} · ${streak.name}`]);
    const timed = items.map(({ record, game }) => Number(record.durationMs) || Number(game?.timing?.durationMs) || 0).filter(ms => ms > 0).sort((a, b) => b - a)[0];
    if (timed) out.push(['Partie la plus longue (durée)', Utils.formatDuration(timed)]);
    return out;
  },

  /** Face à face : combien de fois chacun a terminé devant l'autre. */
  headToHead(gameKey, items) {
    const pairs = new Map();
    items.forEach(({ game }) => {
      const place = this.placements(gameKey, game);
      for (let i = 0; i < place.length; i++) {
        for (let j = i + 1; j < place.length; j++) {
          const a = place[i], b = place[j];
          const [p, q] = [a.name, b.name].sort((x, y) => x.localeCompare(y, 'fr-CA'));
          const k = `${Stats.nameKey(p)}|${Stats.nameKey(q)}`;
          const x = pairs.get(k) || { p, q, games: 0, pAhead: 0, qAhead: 0 };
          x.games += 1;
          const pa = place.find(z => z.name === p).place, qa = place.find(z => z.name === q).place;
          if (pa < qa) x.pAhead += 1; else if (qa < pa) x.qAhead += 1;
          pairs.set(k, x);
        }
      }
    });
    return [...pairs.values()].sort((a, b) => b.games - a.games || Math.abs(b.pAhead - b.qAhead) - Math.abs(a.pAhead - a.qAhead)).slice(0, 6)
      .map(x => x.pAhead >= x.qAhead
        ? { text: `${x.p} devant ${x.q}`, value: `${x.pAhead} fois sur ${x.games}` }
        : { text: `${x.q} devant ${x.p}`, value: `${x.qAhead} fois sur ${x.games}` });
  },

  strengthAndWeakness(def, x, rows) {
    const keys = Object.keys(this.WEIGHTS);
    const avg = (k) => rows.reduce((s, r) => s + (r.components[k] || 0), 0) / (rows.length || 1);
    const strong = keys.map(k => ({ k, gap: (x.components[k] || 0) - avg(k) })).sort((a, b) => b.gap - a.gap)[0];
    // Le point à améliorer est l'ingrédient qui coûte le plus de points d'indice, autre que le point fort.
    const weak = keys.filter(k => k !== strong.k)
      .map(k => ({ k, loss: this.WEIGHTS[k] * (100 - (x.components[k] || 0)) }))
      .sort((a, b) => b.loss - a.loss)[0];
    const fmt = (k) => `${Math.round(x.components[k] || 0)} %`;
    const cost = (weak.loss / 10).toFixed(1).replace('.', ',');
    return {
      strong: { title: def.components[strong.k], detail: `${fmt(strong.k)}, contre ${Math.round(avg(strong.k))} % en moyenne à la table.` },
      weak: { title: def.components[weak.k], detail: `${fmt(weak.k)} : c’est ce qui lui coûte le plus, soit ${cost} point${weak.loss >= 20 ? 's' : ''} d’indice sur 10.` },
    };
  },

  sparkline(values) {
    if (values.length < 2) return '<div class="result-empty">Il faut au moins 2 parties pour voir une évolution.</div>';
    const W = 640, H = 90, padX = 8, padY = 10;
    const min = Math.min(...values), max = Math.max(...values), span = Math.max(0.5, max - min);
    const pts = values.map((v, i) => [padX + (i * (W - 2 * padX)) / (values.length - 1), H - padY - ((v - min) / span) * (H - 2 * padY)]);
    const last = pts[pts.length - 1];
    const label = `Indice de ${values[0].toFixed(1)} à ${values[values.length - 1].toFixed(1)} sur ${values.length} parties`;
    return `<svg class="unified-spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="${Utils.esc(label)}">
      <line x1="${padX}" y1="${H - padY}" x2="${W - padX}" y2="${H - padY}" stroke="var(--border)" stroke-width="1"/>
      <polyline points="${pts.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="var(--game-color)" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
      <circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="5" fill="var(--game-color)" stroke="var(--bg-card)" stroke-width="2"/>
    </svg>`;
  },

  /** Rend la carte unifiée pour un jeu, à partir des parties déjà filtrées par l'écran. */
  render({ gameKey, records, gamesById, minGames, playerFilter }) {
    const el = document.getElementById('stats-unified');
    if (!el) return;
    const def = this.DEFS[gameKey];
    const meta = gameKey === 'fiveHundredSolo' ? GAME_META.fiveHundred : GAME_META[gameKey];
    el.style.setProperty('--game-color', meta.color);
    const items = records
      .filter(r => this.gameKeyOf(r) === gameKey && gamesById.has(r.sourceGameId))
      .map(r => ({ record: r, game: gamesById.get(r.sourceGameId) }));

    if (!items.length) {
      el.innerHTML = `<div class="result-empty">Aucune partie terminée de ${Utils.esc(def.label)} ne correspond aux filtres.</div>`;
      return;
    }

    const all = this.measure(gameKey, items);
    const rows = all.filter(x => x.games >= minGames).sort((a, b) => b.index - a.index || b.wins - a.wins || a.name.localeCompare(b.name, 'fr-CA'));
    const pool = rows.length ? rows : all.slice().sort((a, b) => b.index - a.index);
    if (playerFilter && playerFilter !== 'all') this.selectedPlayer = playerFilter;
    if (!pool.some(x => x.key === this.selectedPlayer)) this.selectedPlayer = pool[0]?.key || null;
    const sel = pool.find(x => x.key === this.selectedPlayer);

    const ranking = `<div class="unified-table">
      <div class="unified-row head"><span>#</span><span>Joueur</span><span>Victoires</span><span>${Utils.esc(def.keyMetric)}</span><span class="right">Indice</span></div>
      ${pool.map((x, i) => `<button type="button" class="unified-row ${x.key === this.selectedPlayer ? 'selected' : ''}" onclick="UnifiedStats.selectedPlayer='${Utils.esc(x.key)}';Screens.render_stats()" aria-pressed="${x.key === this.selectedPlayer}">
        <span class="rank ${i === 0 ? 'first' : ''}">${i + 1}</span>
        <span class="name">${Utils.esc(x.name)}</span>
        <span>${x.wins} / ${x.games}</span>
        <span>${Utils.esc(x.keyText)}</span>
        <span class="right index"><span class="index-bar"><span style="width:${Math.round(x.index * 10)}%"></span></span><strong>${x.index.toFixed(1).replace('.', ',')}</strong></span>
      </button>`).join('')}
    </div>
    ${rows.length ? '' : `<div class="setting-sub" style="padding:10px 4px 0">Personne n’a encore le minimum de ${minGames} parties : tous les joueurs sont affichés.</div>`}`;

    let profile = '';
    if (sel) {
      const sw = this.strengthAndWeakness(def, sel, pool);
      const mine = items
        .filter(it => (it.record.players || []).some(n => Stats.nameKey(n) === sel.key))
        .sort((a, b) => new Date(a.record.date) - new Date(b.record.date));
      const evolution = mine.map((_, i) => (this.measure(gameKey, mine.slice(0, i + 1)).find(x => x.key === sel.key)?.index) || 0).slice(-12);
      const compRows = Object.keys(this.WEIGHTS).map(k => `<div class="unified-comp"><span>${Utils.esc(def.components[k])} <small>${Math.round(this.WEIGHTS[k] * 100)} %</small></span><span class="index-bar"><span style="width:${Math.round(sel.components[k] || 0)}%"></span></span><strong>${Math.round(sel.components[k] || 0)} %</strong></div>`).join('');
      profile = `<div class="unified-block">
        <div class="unified-block-head"><h3>Profil : ${Utils.esc(sel.name)}</h3><span>Touche un joueur du classement</span></div>
        <div class="unified-sw">
          <div><span class="tag good">POINT FORT</span><strong>${Utils.esc(sw.strong.title)}</strong><p>${Utils.esc(sw.strong.detail)}</p></div>
          <div><span class="tag warn">À AMÉLIORER</span><strong>${Utils.esc(sw.weak.title)}</strong><p>${Utils.esc(sw.weak.detail)}</p></div>
        </div>
        <div class="unified-comps">${compRows}</div>
        <div class="unified-evo-head"><span>Évolution de l’indice, ${evolution.length} dernière${evolution.length > 1 ? 's' : ''} partie${evolution.length > 1 ? 's' : ''}</span>${evolution.length > 1 ? `<strong>${evolution[0].toFixed(1).replace('.', ',')} → ${evolution[evolution.length - 1].toFixed(1).replace('.', ',')}</strong>` : ''}</div>
        ${this.sparkline(evolution)}
      </div>`;
    }

    const h2h = this.headToHead(gameKey, items);
    const recs = this.records(gameKey, items);
    const list = (rowsArr) => rowsArr.length ? rowsArr.map(([a, b]) => `<div class="unified-kv"><span>${Utils.esc(a)}</span><strong>${Utils.esc(b)}</strong></div>`).join('') : '<div class="result-empty">Pas encore assez de parties.</div>';

    el.innerHTML = `
      <div class="unified-block">
        <div class="unified-block-head"><h3>Classement</h3><span>${items.length} partie${items.length > 1 ? 's' : ''} · indice sur 10</span></div>
        ${ranking}
      </div>
      ${profile}
      <div class="unified-two">
        <div class="unified-block"><div class="unified-block-head"><h3>Face à face</h3></div>${list(h2h.map(x => [x.text, x.value]))}</div>
        <div class="unified-block"><div class="unified-block-head"><h3>Records</h3></div>${list(recs)}</div>
      </div>
      <div class="unified-explain"><strong>Même indice pour chaque jeu :</strong> victoires 35 % · efficacité 25 % · valeur 20 % · contribution 10 % · fin de partie 10 %. Pour ${Utils.esc(def.label)}, ces ingrédients sont mesurés par : ${Utils.esc(def.explain)}</div>`;
  },
};

/* ================================================================
   SECTION 7 : RENDU DES ÉCRANS
   ================================================================ */

const Screens = {
  /** Dispatch selon l'écran actif */
  render(screenId, data) {
    const fn = this[`render_${screenId.replace(/-/g,'_')}`];
    if (fn) fn.call(this, data);
  },

  /* ─── Accueil ─── */
  async render_home() {
    const games = await DB.getAll('games');
    const dateEl = document.getElementById('home-date');
    if (dateEl) {
      const txt = new Date().toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'long' });
      dateEl.textContent = txt.charAt(0).toUpperCase() + txt.slice(1);
    }

    // Partie en cours à reprendre (la plus récente).
    const active = games
      .filter(g => g.status === 'active')
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    const banner = document.getElementById('resume-banner');
    if (active.length > 0) {
      const g = active[0];
      const meta = GAME_META[g.type] || GAME_META.generic;
      banner.style.setProperty('--game-color', meta.color);
      banner.innerHTML = `
        <span class="home-resume-play"><svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg></span>
        <span style="flex:1;min-width:0">
          <span class="home-resume-kicker" style="display:block">REPRENDRE LA PARTIE</span>
          <span class="home-resume-title" style="display:block">${Utils.esc(this.homeGameTitle(g))}</span>
          <span class="home-resume-sub" style="display:block">${Utils.esc(this.homeGameScoreLine(g))}</span>
          ${active.length > 1 ? `<span class="home-resume-more" style="display:block">${active.length - 1} autre(s) partie(s) en cours : archivables dans Réglages</span>` : ''}
        </span>
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true" style="color:var(--game-color);flex-shrink:0"><path d="M9 6l6 6-6 6"/></svg>`;
      banner.style.display = 'flex';
      banner.onclick = () => UI.resumeGame(g);
    } else {
      banner.style.display = 'none';
    }

    // Derniers résultats (mêmes données que les statistiques).
    const records = Stats.records(games).sort((a, b) => new Date(b.date) - new Date(a.date));
    const list = document.getElementById('home-recent');
    if (list) list.innerHTML = this.resultRowsHtml(records.slice(0, 4), 'Aucune partie terminée pour l’instant.');

    // Chiffres clés.
    const now = new Date();
    const thisMonth = records.filter(r => {
      const d = new Date(r.date);
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    });
    const wins = new Map();
    records.filter(r => (now - new Date(r.date)) <= 30 * 86400000).forEach(r => {
      (r.winnerPlayers || []).forEach(name => {
        const key = Stats.nameKey(name);
        const x = wins.get(key) || { name, n: 0 };
        x.n += 1;
        wins.set(key, x);
      });
    });
    const top = [...wins.values()].sort((a, b) => b.n - a.n)[0] || null;
    const lastBackup = Number(localStorage.getItem('lastFullBackupAt')) || 0;
    const days = lastBackup ? Math.floor((Date.now() - lastBackup) / 86400000) : null;
    const kpis = document.getElementById('home-kpis');
    if (kpis) {
      kpis.innerHTML = `
        <div class="home-kpi"><div class="home-kpi-label">Parties ce mois-ci</div><div class="home-kpi-value big">${thisMonth.length}</div></div>
        <div class="home-kpi"><div class="home-kpi-label">Plus de victoires, 30 jours</div><div class="home-kpi-value">${top ? Utils.esc(top.name) : '—'}</div><div class="home-kpi-sub">${top ? `${top.n} victoire${top.n > 1 ? 's' : ''}` : 'Aucune partie récente'}</div></div>
        <button type="button" class="home-kpi ${days === null || days >= 7 ? 'warn' : ''}" onclick="Router.go('settings')"><div class="home-kpi-label">Dernière sauvegarde</div><div class="home-kpi-value">${days === null ? 'Jamais' : days === 0 ? 'Aujourd’hui' : `Il y a ${days} j`}</div><div class="home-kpi-sub">${days === null || days >= 7 ? 'Touche pour sauvegarder' : 'Tout est à jour'}</div></button>`;
    }

    // Le rappel de sauvegarde reste visible même si le détail est sous « Plus ».
    const moreBtn = document.getElementById('home-more-btn');
    if (moreBtn) {
      const late = days === null || days >= 7;
      moreBtn.classList.toggle('warn', late);
      moreBtn.setAttribute('aria-label', late ? 'Plus, sauvegarde à faire' : 'Plus');
    }

    // Gestion bouton installation PWA
    const installBanner = document.getElementById('install-banner');
    if (State.deferredInstallPrompt) {
      installBanner.style.display = 'flex';
    } else {
      installBanner.style.display = 'none';
    }
  },

  /** Titre court d'une partie, commun à l'accueil et à l'historique. */
  homeGameTitle(g) {
    const meta = GAME_META[g.type] || GAME_META.generic;
    if (g.type === 'fiveHundred' && (g.mode || 'teams') === 'teams') {
      const n = g.series?.gameNumber || 1;
      const label = g.series?.bestOf > 1 ? `${g.series.winsNeeded} de ${g.series.bestOf}` : '1 partie';
      return `500 en équipe · partie ${n} (${label})`;
    }
    if (g.type === 'fiveHundred') return '500 individuel';
    return meta.label;
  },

  /** Ligne de pointage d'une partie en cours. */
  homeGameScoreLine(g) {
    if (g.type === 'fiveHundred' && (g.mode || 'teams') === 'teams') {
      const t = g.teams || [];
      const w = g.series?.wins || [0, 0];
      return `${t[0]?.name || ''} ${t[0]?.score ?? 0} · ${t[1]?.name || ''} ${t[1]?.score ?? 0} · série ${w[0] || 0}-${w[1] || 0}`;
    }
    const players = g.players || [];
    const value = (p) => g.type === 'magic' ? `${p.life} PV` : `${p.score}`;
    return players.map(p => `${p.name} ${value(p)}`).join(' · ');
  },

  /** Lignes de résultats terminés (accueil et historique). */
  resultRowsHtml(records, emptyText) {
    if (!records.length) return `<div class="result-empty">${Utils.esc(emptyText)}</div>`;
    const gameKey = (r) => r.gameType === 'fiveHundred' ? 'fiveHundred' : r.gameType;
    return records.map(r => {
      const meta = GAME_META[gameKey(r)] || GAME_META.generic;
      const winners = r.winnerPlayers || [];
      const title = winners.length
        ? `${winners.join(' & ')} ${winners.length > 1 ? 'gagnent' : 'gagne'}`
        : 'Partie sans gagnant';
      const mode = r.gameType === 'fiveHundred' ? (r.mode === 'teams' ? '500 en équipe' : '500 individuel') : meta.label;
      const when = new Date(r.date).toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'long' });
      const duration = Number(r.durationMs) > 0 ? ` · ${Utils.formatDuration(r.durationMs)}` : '';
      const scores = Array.isArray(r.finalScores) && r.finalScores.length ? r.finalScores.join(' – ') : '';
      return `<div class="result-row" style="--game-color:${meta.color}">
        <span class="result-dot"></span>
        <div class="result-text"><div class="result-title">${Utils.esc(title)}</div><div class="result-meta">${Utils.esc(mode)} · ${Utils.esc(when)}${duration}</div></div>
        ${scores ? `<span class="result-score">${Utils.esc(scores)}</span>` : ''}
      </div>`;
    }).join('');
  },

  /* ─── Historique de toutes les parties ─── */
  async render_games() {
    const games = await DB.getAll('games');
    const records = Stats.records(games).sort((a, b) => new Date(b.date) - new Date(a.date));
    const filter = UI._gamesFilter || 'all';
    const keyOf = (r) => r.gameType === 'fiveHundred' ? (r.mode === 'teams' ? 'fiveHundredTeams' : 'fiveHundredSolo') : r.gameType;
    const chips = [
      ['all', 'Tous les jeux', 'var(--accent)'],
      ['fiveHundredTeams', '500 en équipe', GAME_META.fiveHundred.color],
      ['fiveHundredSolo', '500 individuel', GAME_META.fiveHundred.color],
      ['hearts', 'Dame de Pique', GAME_META.hearts.color],
      ['magic', 'Magic', GAME_META.magic.color],
      ['generic', 'Générique', GAME_META.generic.color],
    ];
    document.getElementById('games-filter').innerHTML = chips.map(([key, label, color]) =>
      `<button type="button" class="history-chip ${filter === key ? 'active' : ''}" style="--game-color:${color}" aria-pressed="${filter === key}" onclick="UI._gamesFilter='${key}';Screens.render_games()">${label}</button>`
    ).join('');
    const shown = filter === 'all' ? records : records.filter(r => keyOf(r) === filter);
    document.getElementById('games-count').textContent = `${shown.length} partie${shown.length > 1 ? 's' : ''} terminée${shown.length > 1 ? 's' : ''}`;
    document.getElementById('games-list').innerHTML = this.resultRowsHtml(shown.slice(0, 200), 'Aucune partie terminée pour ce jeu.');
  },

  /* ─── Création de partie ─── */
  /** Noms du dernier match de 500 du mode demandé, ou null s'il n'y en a aucun. */
  lastFhPlayerNames(games, mode) {
    const last = games
      .filter(g => g.type === 'fiveHundred' && (g.mode || 'teams') === mode)
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))[0];
    const names = ((mode === 'teams' ? last?.tablePlayers : last?.players) || []).map(p => p?.name).filter(Boolean);
    return (mode === 'teams' ? names.length === 4 : names.length >= 2) ? names : null;
  },

  async render_new_game(data) {
    const { type } = data;
    const titles = {
      hearts:      '♠ Dame de Pique',
      magic:       '🔮 Magic: The Gathering',
      fiveHundred: '🃏 Jeu de 500',
      generic:     '🎮 Jeu Générique',
    };
    document.getElementById('new-game-title').textContent = titles[type] || 'Nouvelle partie';
    document.getElementById('new-game-type').value = type;

    const container = document.getElementById('new-game-options');
    container.innerHTML = '';

    if (type === 'fiveHundred') {
      let games = [];
      try { games = await DB.getAll('games'); } catch (err) { console.warn(err); }
      // L'utilisateur a pu choisir un autre jeu pendant la lecture.
      if (document.getElementById('new-game-type').value !== type) return;
      const defaults = FIVE_HUNDRED_DEFAULT_TEAM_PLAYERS;
      const lastTeam = this.lastFhPlayerNames(games, 'teams');
      // Mêmes 4 joueurs que par défaut : garder l'ordre par défaut pour conserver l'alternance des équipes.
      const teamNames = !lastTeam || defaults.every(n => lastTeam.includes(n)) ? defaults : lastTeam;
      const lastSolo = this.lastFhPlayerNames(games, 'individual');
      const soloCount = lastSolo ? Utils.clamp(lastSolo.length, 2, 4) : 3;
      container.innerHTML = `
        <div class="card">
          <div class="card-title">Mode de jeu</div>
          <div class="tabs">
            <button class="tab-btn active" id="fh-mode-teams" onclick="UI.setNewFhMode('teams')">Équipes</button>
            <button class="tab-btn" id="fh-mode-individual" onclick="UI.setNewFhMode('individual')">Individuel</button>
          </div>
          <input type="hidden" id="fh-new-mode" value="teams">
        </div>

        <div class="card" id="fh-new-teams">
          <div class="card-title">500 en équipes</div>
          <div class="setting-sub" style="margin-bottom:12px">Les noms d'équipes sont générés automatiquement à partir des deux partenaires. Avec les 4 joueurs par défaut, les équipes alternent selon un historique pour que chacun joue avec chacun de façon équilibrée.</div>

          <div class="form-group">
            <label class="form-label">Format de la série</label>
            <select class="form-select" id="fh-series-bestof">
              <option value="1">1 partie</option>
              <option value="3" selected>2 de 3</option>
              <option value="5">3 de 5</option>
              <option value="7">4 de 7</option>
            </select>
          </div>

          <div class="divider"></div>
          <div class="card-title">Joueurs autour de la table</div>
          <div class="setting-sub" style="margin-bottom:12px">Avec les 4 noms par défaut inchangés, les 3 combinaisons de partenaires alternent automatiquement d'une nouvelle série à l'autre. Si un nom est modifié, l'ordre est tiré au hasard. Les joueurs 1 et 3 sont partenaires; les joueurs 2 et 4 sont partenaires.</div>
          <div id="fh-team-player-inputs" class="player-inputs">
            ${teamNames.map((name, i) => `
              <div class="player-input-row fh-team-player-row">
                <div class="player-input-num">${i + 1}</div>
                <input class="form-input" type="text" value="${Utils.esc(name)}" maxlength="16" data-team-player="${i}">
              </div>
            `).join('')}
          </div>
          <div class="setting-sub" style="margin-top:12px"><strong>Équipes déterminées automatiquement.</strong><br>Avec les joueurs par défaut, l'historique fait alterner les 3 partenariats possibles et le premier miseur. Les positions 1+3 affrontent les positions 2+4.</div>
          <div class="setting-sub" style="margin-top:10px">500 en équipes : aucun score négatif. Le 7 est une annonce seulement et ne constitue pas un contrat final, donc aucune ligne de 7 n'est proposée au pointage. À partir de 8, l'atout doit être précisé avant de prendre le minou. Un contrat normal chuté donne sa valeur aux adversaires. Une Partie chutée donne 50 % de sa valeur aux adversaires : Partie ♠ 1040 / échec 520, Partie ♣ 1060 / échec 530, Partie ♦ 1080 / échec 540, Partie ♥ 1100 / échec 550, Partie S 1120 / échec 560. Un Mulot vaut 225 points et un Gros Mulot 330 points, avec 330 points aux adversaires en cas d'échec. Une partie est gagnée à 1000 points; la série se poursuit jusqu'au nombre de victoires choisi.</div>
        </div>

        <div class="card" id="fh-new-individual" style="display:none">
          <div class="card-title">Joueurs</div>
          <div class="form-group">
            <label class="form-label">Nombre de joueurs</label>
            <select class="form-select" id="fh-player-count" onchange="UI.renderNewFhPlayerInputs()">
              <option value="2" ${soloCount === 2 ? 'selected' : ''}>2 joueurs</option>
              <option value="3" ${soloCount === 3 ? 'selected' : ''}>3 joueurs</option>
              <option value="4" ${soloCount === 4 ? 'selected' : ''}>4 joueurs</option>
            </select>
          </div>
          <div id="fh-player-name-inputs" class="player-inputs"></div>
          <div class="setting-sub" style="margin-top:12px">L'ordre des joueurs est tiré au hasard au démarrage; le joueur affiché en premier commence à miser. Victoire à 1000 points. Le barème augmente avec le nombre de joueurs. En cas de chute à 2 joueurs, l'adversaire reçoit 100 % du contrat. À 3 ou 4 joueurs, les adversaires se partagent un bassin de 85 % ou 70 % du contrat.</div>
        </div>
      `;
      UI._newFhSavedNames = lastSolo ? [...lastSolo, ...defaults.filter(n => !lastSolo.includes(n))] : [...defaults];
      UI.renderNewFhPlayerInputs();
    } else {
      const defaultCount = type === 'magic' ? 4 : type === 'hearts' ? 4 : 2;
      const minCount     = type === 'magic' ? 2 : 2;
      const maxCount     = type === 'magic' ? 6 : 8;

      let extraHtml = '';
      if (type === 'magic') {
        extraHtml = `
          <div class="form-group">
            <label class="form-label">Points de vie de départ</label>
            <select class="form-select" id="magic-start-life">
              <option value="20" selected>20 (Standard)</option>
              <option value="30">30</option>
              <option value="40">40 (Commander)</option>
            </select>
          </div>
        `;
      }
      if (type === 'generic') {
        extraHtml = `
          <div class="form-group">
            <label class="form-label">Limite de score (optionnel, 0 = aucune)</label>
            <input class="form-input" id="score-limit" type="number" value="0" min="0">
          </div>
        `;
      }

      container.innerHTML = `
        ${extraHtml}
        <div class="card">
          <div class="card-title">Joueurs</div>
          <div class="form-group">
            <label class="form-label">Nombre de joueurs</label>
            <select class="form-select" id="player-count">
              ${Array.from({length: maxCount - minCount + 1}, (_,i) => {
                const n = i + minCount;
                return `<option value="${n}" ${n === defaultCount ? 'selected' : ''}>${n} joueurs</option>`;
              }).join('')}
            </select>
          </div>
          <div id="player-name-inputs" class="player-inputs"></div>
        </div>
      `;

      // Préremplir les noms
      const savedNames = JSON.parse(localStorage.getItem('savedPlayerNames') || '[]');
      const updateInputs = () => {
        const count = parseInt(document.getElementById('player-count').value);
        const inputs = document.getElementById('player-name-inputs');
        inputs.innerHTML = Array.from({length: count}, (_, i) => `
          <div class="player-input-row">
            <div class="player-input-num">${i+1}</div>
            <input class="form-input" type="text" placeholder="Joueur ${i+1}"
              value="${Utils.esc(savedNames[i] || '')}" maxlength="16" data-player="${i}">
          </div>
        `).join('');
      };

      document.getElementById('player-count').addEventListener('change', updateInputs);
      updateInputs();
    }
  },

  /* ─── Hearts ─── */
  async render_hearts() {
    if (!State.currentGame || State.currentGame.type !== 'hearts') return;
    const game = State.currentGame;
    UI._heartsLimit = await UI.heartsEndScore();
    const limit = UI._heartsLimit;
    const nextRound = game.round + 1;

    document.getElementById('hearts-sub').textContent =
      `Manche ${nextRound} · ${limit > 0 ? `fin à ${limit} points` : 'sans limite de points'} · le plus bas gagne`;

    // Cartes de score, du plus bas (en tête) au plus haut.
    const last = game.history[game.history.length - 1];
    const lastDelta = (name) => last?.scores?.find(s => s.player === name)?.delta;
    const ranked = game.players.map((p, i) => ({ ...p, idx: i })).sort((a, b) => a.score - b.score);
    const rankOf = (score) => ranked.findIndex(p => p.score === score) + 1;
    document.getElementById('hearts-scores').innerHTML = ranked.map(p => {
      const rank = rankOf(p.score);
      const d = lastDelta(p.name);
      return `<div class="score-card ${rank === 1 ? 'leader' : ''}">
        <div class="score-card-rank">${rank === 1 ? '1er' : `${rank}e`}</div>
        <div class="score-card-name">${Utils.esc(p.name)}</div>
        <div class="score-card-value">${p.score}</div>
        <div class="score-card-sub">${d === undefined ? 'Aucune manche' : `${Utils.signed(d)} dernière`}${limit > 0 ? ` · reste ${Math.max(0, limit - p.score)}` : ''}</div>
      </div>`;
    }).join('');

    // Brouillon de la manche en cours : cœurs par joueur et qui a reçu la Dame.
    const draft = UI._heartsDraft;
    if (!draft || draft.gameId !== game.id || draft.round !== game.round || draft.hearts.length !== game.players.length) {
      UI._heartsDraft = { gameId: game.id, round: game.round, hearts: game.players.map(() => 0), queen: null };
    }
    UI.heartsRefreshEntry();
  },

  /* ─── Magic ─── */
  render_magic() {
    if (!State.currentGame || State.currentGame.type !== 'magic') return;
    const game = State.currentGame;

    const alive = game.players.filter(p => !p.dead).length;
    document.getElementById('magic-sub').textContent = `${alive} joueur${alive > 1 ? 's' : ''} en vie sur ${game.players.length} · départ à ${game.startingLife} points de vie`;
    const grid = document.getElementById('magic-players-grid');
    grid.innerHTML = game.players.map((p, i) => {
      const pct = p.life / game.startingLife;
      const hpClass = pct > 0.5 ? 'high' : pct > 0.25 ? 'mid' : 'low';
      return `
        <div class="magic-player-card ${p.dead ? 'dead' : ''}" id="magic-card-${i}">
          ${p.dead ? '<div class="magic-dead-overlay">💀</div>' : ''}
          <div class="magic-player-name">${Utils.esc(p.name)}</div>
          <div class="magic-hp ${hpClass}" id="magic-hp-${i}">${p.life}</div>
          <div class="magic-controls">
            <button class="magic-btn magic-btn-minus" onclick="UI.magicChange(${i}, -1)">−</button>
            <button class="magic-btn magic-btn-plus"  onclick="UI.magicChange(${i}, +1)">+</button>
          </div>
          <div class="magic-delta" id="magic-delta-${i}"></div>
        </div>
      `;
    }).join('');
  },

  /* ─── Jeu de 500 ─── */
  render_five_hundred() {
    if (!State.currentGame || State.currentGame.type !== 'fiveHundred') return;
    const game = State.currentGame;
    if (!game.mode) game.mode = 'teams';
    Games.fiveHundred.ensureTableSetup(game);

    const list = game.mode === 'individual' ? game.players : game.teams;
    if (game.mode === 'teams') Games.fiveHundred.ensureSeries(game);
    let winner = game.winnerName ? list.find(e => e.name === game.winnerName) : null;
    if (!winner && game.mode === 'individual') winner = list.find(e => e.score >= 1000) || null;

    document.getElementById('fh-screen-title').textContent = game.mode === 'individual' ? '500 individuel' : 'Jeu de 500 en équipe';
    if (game.mode === 'individual') {
      document.getElementById('fh-mode-badge').textContent = `${game.players.length} joueurs · victoire à 1000`;
    } else {
      const series = game.series;
      const label = series.bestOf === 1 ? '1 partie' : `${series.winsNeeded} de ${series.bestOf}`;
      document.getElementById('fh-mode-badge').textContent = `Partie ${series.gameNumber || 1} · série ${series.wins?.[0] || 0}-${series.wins?.[1] || 0} · ${label} · victoire à 1000`;
    }

    const teamsEl = document.getElementById('fh-teams');
    teamsEl.classList.toggle('individual', game.mode === 'individual');
    const topScore = Math.max(...list.map(t => t.score));
    teamsEl.innerHTML = list.map((t, i) => {
      const pct = Math.max(0, Math.min(100, (t.score / 1000) * 100));
      const leading = list.length > 1 && t.score === topScore && list.filter(x => x.score === topScore).length === 1;
      const dots = game.mode === 'teams'
        ? Array.from({ length: game.series?.winsNeeded || 1 }, (_, k) => k < (game.series?.wins?.[i] || 0) ? '●' : '○').join(' ')
        : '';
      return `
      <div class="team-card score-card ${game.mode === 'teams' ? `fh-team-${i}` : ''} ${winner === t ? 'winner' : ''} ${leading ? 'leader' : ''}">
        <div class="score-card-top"><span class="team-name">${Utils.esc(t.name)}</span>${leading ? '<span class="score-card-flag">EN TÊTE</span>' : ''}</div>
        <div class="team-score score-card-value ${t.score < 0 ? 'negative' : 'positive'}">${t.score}</div>
        <div class="score-progress"><div style="width:${pct}%"></div></div>
        <div class="score-card-sub"><span>${t.score >= 1000 ? 'Victoire' : `Il manque ${1000 - t.score}`}</span>${dots ? `<span aria-label="Victoires dans la série : ${game.series?.wins?.[i] || 0}">Série ${dots}</span>` : ''}</div>
      </div>`;
    }).join('');


    const victBanner = document.getElementById('fh-victory');
    if (winner) {
      victBanner.style.display = 'block';
      document.getElementById('fh-winner-name').textContent = winner.name;
      document.getElementById('fh-winner-score').textContent = winner.score;
    } else {
      victBanner.style.display = 'none';
    }

    const next = Games.fiveHundred.nextBidder(game);
    const nextBanner = document.getElementById('fh-next-bidder-banner');
    if (nextBanner) {
      nextBanner.innerHTML = `<span>Première mise</span><strong>${Utils.esc(next.name)}</strong><span class="fh-tbl-turn">↻ sens horaire</span>`;
    }
    // Table vue de haut : les places suivent l'ordre de jeu, dans le sens horaire à partir du haut.
    const tableEl = document.getElementById('fh-tbl');
    if (tableEl) {
      const seats = Games.fiveHundred.tablePlayers(game);
      const editable = UI.fhSeatsEditable(game);
      const edit = UI.fhSeatEdit(game);
      tableEl.className = `fh-tbl fh-tbl-${seats.length}`;
      document.getElementById('fh-tbl-seats').innerHTML = seats.map((p, i) => {
        const first = i === next.seatIdx;
        const team = p.teamIdx === null ? '' : ` fh-team-${p.teamIdx}`;
        const inner = `<span class="fh-tbl-num">${i + 1}</span><span class="fh-tbl-name">${Utils.esc(p.name)}</span>`;
        const cls = `fh-tbl-seat fh-tbl-seat-${i}${team}${first ? ' first' : ''}${edit?.from === i ? ' picked' : ''}`;
        return editable
          ? `<button type="button" class="${cls}" onclick="UI.fhPickSeat(${i})" aria-label="Changer la place de ${Utils.esc(p.name)}">${inner}</button>`
          : `<div class="${cls}">${inner}</div>`;
      }).join('') + (editable && !edit ? '<button type="button" class="fh-tbl-edit" onclick="UI.fhPickSeat(null)">⇄ Places</button>' : '');
    }
    const compact = document.getElementById('fh-series-inline');
    if (compact) {
      if (game.mode === 'teams') {
        compact.innerHTML = `<strong>Partie ${game.series?.gameNumber || 1}</strong> · Série ${game.series?.wins?.[0] || 0}-${game.series?.wins?.[1] || 0}`;
      } else {
        compact.innerHTML = `<strong>${game.players.length}</strong> joueur(s) · rotation des mises active`;
      }
    }

    UI._selectedContract = null;
    UI._selectedTeam = null;
    UI.resetFhIndividualFlow();

    // Toute la saisie se fait dans le bandeau jaune.
    UI.renderFhNextBar();
    DB.getSetting('fiveHundredNullPoints', DEFAULT_FIVE_HUNDRED_NULL_POINTS).then(points => {
      if (points === (UI._fhNullPoints ?? DEFAULT_FIVE_HUNDRED_NULL_POINTS)) return;
      UI._fhNullPoints = points;
      UI.renderFhNextBar();
    });
    UI.updateGameTimerDisplay();
  },

  /* ─── Générique ─── */
  render_generic() {
    if (!State.currentGame || State.currentGame.type !== 'generic') return;
    const game = State.currentGame;

    document.getElementById('generic-sub').textContent = `${game.players.length} joueurs · ${game.scoreLimit ? `victoire à ${game.scoreLimit} points` : 'sans limite de points'}`;
    const container = document.getElementById('generic-players');
    const winner = game.players.find(p => game.scoreLimit && p.score >= game.scoreLimit);
    container.innerHTML = game.players.map((p, i) => `
      <div class="generic-player-row">
        <div class="generic-player-top">
          <div class="generic-player-name-score">
            <span class="name">${Utils.esc(p.name)}</span>
            <span class="score ${p.score < 0 ? 'negative' : ''}" id="generic-score-${i}">${p.score}</span>
          </div>
          ${game.scoreLimit ? `<span class="badge badge-accent">${game.scoreLimit} pts</span>` : ''}
        </div>
        <div class="generic-input-row">
          <input class="generic-delta-input" type="number" id="generic-delta-${i}"
            placeholder="±points" value="0">
          <button class="btn btn-success btn-icon" onclick="UI.genericApply(${i}, 1)">+</button>
          <button class="btn btn-danger  btn-icon" onclick="UI.genericApply(${i}, -1)">−</button>
        </div>
      </div>
    `).join('');

    if (winner) {
      document.getElementById('generic-victory').style.display = 'block';
      document.getElementById('generic-winner-name').textContent = winner.name;
    } else {
      document.getElementById('generic-victory').style.display = 'none';
    }
  },

  /* ─── Paramètres ─── */
  async render_settings() {
    UI._passwordSettingsUnlocked = false;
    const editor = document.getElementById('password-settings-editor');
    const unlock = document.getElementById('password-settings-unlock');
    if (editor) editor.style.display = 'none';
    if (unlock) unlock.style.display = 'flex';
    ['pwd-master','pwd-manual','pwd-stats','pwd-data'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    const nullPointsEl = document.getElementById('fh-null-points-setting');
    if (nullPointsEl) nullPointsEl.value = await DB.getSetting('fiveHundredNullPoints', DEFAULT_FIVE_HUNDRED_NULL_POINTS);
    const manualAdjustEl = document.getElementById('fh-manual-adjust-points-setting');
    if (manualAdjustEl) manualAdjustEl.value = await DB.getSetting('fiveHundredManualAdjustPoints', DEFAULT_FIVE_HUNDRED_MANUAL_ADJUST_POINTS);
    const heartsEndEl = document.getElementById('hearts-end-score-setting');
    if (heartsEndEl) heartsEndEl.value = await UI.heartsEndScore();

    // Afficher combien de parties encore actives peuvent être archivées en une seule action.
    const games = await DB.getAll('games');
    const unfinishedCount = games.filter(g => g?.status === 'active').length;
    const archiveCountEl = document.getElementById('archive-unfinished-count');
    const archiveBtn = document.getElementById('archive-unfinished-btn');
    if (archiveCountEl) {
      archiveCountEl.textContent = unfinishedCount > 1
        ? `${unfinishedCount} parties non terminées seront archivées immédiatement.`
        : unfinishedCount === 1
          ? '1 partie non terminée sera archivée immédiatement.'
          : 'Aucune partie non terminée à archiver.';
    }
    if (archiveBtn) archiveBtn.disabled = unfinishedCount === 0;
  },

  /* ─── Statistiques globales ─── */
  async render_stats() {
    const games = await DB.getAll('games');
    const statsResetAt = await DB.getSetting('statsResetAt', null);
    const resetTimestamp = statsResetAt ? new Date(statsResetAt).getTime() : null;
    const sinceReset = (r) => {
      if (!resetTimestamp) return true;
      const ts = new Date(r.date).getTime();
      return Number.isFinite(ts) && ts >= resetTimestamp;
    };
    const allRecords = Stats.records(games).filter(sinceReset);
    const allContractRecords = Stats.contractRecords(games).filter(sinceReset);

    const gameFilter = document.getElementById('stats-game-filter')?.value || 'all';
    const modeFilter = document.getElementById('stats-mode-filter')?.value || 'all';
    const periodFilter = document.getElementById('stats-period-filter')?.value || 'all';
    const gameCountFilter = document.getElementById('stats-game-count-filter')?.value || '20';
    const playerFilter = document.getElementById('stats-player-filter')?.value || 'all';
    const teamFilter = document.getElementById('stats-team-filter')?.value || 'all';
    const minGamesFilter = document.getElementById('stats-min-games-filter')?.value || '3';
    const minGames = minGamesFilter === 'all' ? 0 : Math.max(0, parseInt(minGamesFilter, 10) || 3);

    const allPlayers = new Map();
    const allTeams = new Map();
    allRecords.forEach(r => {
      r.players.forEach(n => { const k = Stats.nameKey(n); if (!allPlayers.has(k)) allPlayers.set(k, n); });
      r.teams.forEach(t => { if (t.key && !allTeams.has(t.key)) allTeams.set(t.key, Stats.teamLabel(t.members)); });
    });
    allContractRecords.forEach(r => {
      const k = Stats.nameKey(r.player);
      if (r.player && !allPlayers.has(k)) allPlayers.set(k, r.player);
      if (r.team?.key && !allTeams.has(r.team.key)) allTeams.set(r.team.key, Stats.teamLabel(r.team.members));
    });

    const fillSelect = (id, entries, allLabel, current) => {
      const el = document.getElementById(id); if (!el) return;
      el.innerHTML = `<option value="all">${allLabel}</option>` + entries.map(([v,l]) => `<option value="${Utils.esc(v)}">${Utils.esc(l)}</option>`).join('');
      el.value = entries.some(([v]) => v === current) ? current : 'all';
    };
    fillSelect('stats-player-filter', [...allPlayers.entries()].sort((a,b)=>a[1].localeCompare(b[1],'fr-CA')), 'Tous les joueurs', playerFilter);
    fillSelect('stats-team-filter', [...allTeams.entries()].sort((a,b)=>a[1].localeCompare(b[1],'fr-CA')), 'Toutes les équipes', teamFilter);

    const now = Date.now();
    const days = periodFilter === 'all' ? null : Math.max(1, parseInt(periodFilter, 10) || 1);
    const inPeriod = (r) => !days || (now - new Date(r.date).getTime()) <= days * 86400000;

    const matchingRecords = allRecords.filter(r => {
      if (gameFilter !== 'all' && r.gameType !== gameFilter) return false;
      if (modeFilter !== 'all' && r.mode !== modeFilter) return false;
      if (!inPeriod(r)) return false;
      if (playerFilter !== 'all' && !r.players.some(n => Stats.nameKey(n) === playerFilter)) return false;
      if (teamFilter !== 'all' && !r.teams.some(t => t.key === teamFilter)) return false;
      return true;
    });

    // Le filtre « Parties » s'applique après les autres filtres : on conserve les N
    // parties terminées les plus récentes parmi celles qui correspondent déjà au jeu,
    // au mode, au joueur, à l'équipe et à la période sélectionnés.
    const gameLimit = gameCountFilter === 'all' ? null : Math.max(1, parseInt(gameCountFilter, 10) || 20);
    const records = matchingRecords
      .slice()
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, gameLimit || undefined);
    const statsGameKey = (r) => `${r.sourceGameId || ''}|${r.seriesGameNumber || 1}`;
    const selectedGameKeys = new Set(records.map(statsGameKey));

    // Base des contrats selon les mêmes parties retenues. Le filtre joueur est appliqué
    // ensuite afin de conserver un dénominateur exact pour la part de contrats pris.
    const baseContractRecords = allContractRecords.filter(r => {
      if (gameFilter !== 'all' && gameFilter !== 'fiveHundred') return false;
      if (modeFilter !== 'all' && r.mode !== modeFilter) return false;
      if (!inPeriod(r)) return false;
      if (!selectedGameKeys.has(statsGameKey(r))) return false;
      if (teamFilter !== 'all' && r.team?.key !== teamFilter) return false;
      return true;
    });
    const contractRecords = baseContractRecords.filter(r => playerFilter === 'all' || Stats.nameKey(r.player) === playerFilter);

    // Conserver exactement la base filtrée utilisée pour les classements.
    // Le clic sur un joueur réutilise ces mêmes parties et contrats afin que
    // la ventilation corresponde au pointage affiché, sans recalcul différent.
    UI._statsPlayerBreakdownContext = {
      records,
      contractRecords: baseContractRecords,
      filters: {
        game: document.getElementById('stats-game-filter')?.selectedOptions?.[0]?.textContent || 'Tous les jeux',
        mode: document.getElementById('stats-mode-filter')?.selectedOptions?.[0]?.textContent || 'Tous les modes',
        period: document.getElementById('stats-period-filter')?.selectedOptions?.[0]?.textContent || 'Depuis toujours',
        gameCount: document.getElementById('stats-game-count-filter')?.selectedOptions?.[0]?.textContent || '20 dernières',
        player: document.getElementById('stats-player-filter')?.selectedOptions?.[0]?.textContent || 'Tous les joueurs',
        team: document.getElementById('stats-team-filter')?.selectedOptions?.[0]?.textContent || 'Toutes les équipes',
      },
    };

    const playerLinkHtml = (name, extraClass = '', scope = 'impact') => {
      const key = Stats.nameKey(name);
      return `<button type="button" class="stats-player-link ${extraClass}" data-player-key="${Utils.esc(key)}" data-stats-scope="${Utils.esc(scope)}" onclick="UI.openStatsPlayerBreakdown(this.dataset.playerKey, this.dataset.statsScope)">${Utils.esc(name)}</button>`;
    };

    const playerMap = new Map();
    records.forEach(r => r.players.forEach(name => {
      const key = Stats.nameKey(name);
      if (playerFilter !== 'all' && key !== playerFilter) return;
      const x = playerMap.get(key) || { name, games:0, wins:0 };
      x.games++;
      if (r.winnerPlayers.some(w => Stats.nameKey(w) === key)) x.wins++;
      playerMap.set(key, x);
    }));

    const teamMap = new Map();
    records.filter(r => r.mode === 'teams').forEach(r => r.teams.forEach(t => {
      if (teamFilter !== 'all' && t.key !== teamFilter) return;
      const x = teamMap.get(t.key) || { name: Stats.teamLabel(t.members), games:0, wins:0 };
      x.games++;
      if (r.winnerTeamKey === t.key) x.wins++;
      teamMap.set(t.key, x);
    }));

    const rankRows = (values) => [...values]
      .filter(x => x.games >= minGames)
      .sort((a, b) => {
        const pctDiff = Stats.pct(b.wins, b.games) - Stats.pct(a.wins, a.games);
        if (Math.abs(pctDiff) > 1e-9) return pctDiff;
        if (b.games !== a.games) return b.games - a.games;
        if (b.wins !== a.wins) return b.wins - a.wins;
        return a.name.localeCompare(b.name, 'fr-CA');
      });
    const leaderPct = (rows) => rows.length ? Stats.pct(rows[0].wins, rows[0].games) : null;
    const isLeader = (x, bestPct) => bestPct !== null && Math.abs(Stats.pct(x.wins, x.games) - bestPct) < 1e-9;
    const rowHtml = (x, extra='', trophy=false, clickablePlayer=false) => `<div class="stats-row ${trophy ? 'stats-leader' : ''}"><div class="stats-main"><div class="stats-name-line">${trophy ? '<span class="stats-trophy" title="Meilleur pourcentage de victoires" aria-label="Meilleur pourcentage de victoires">🏆</span>' : ''}${clickablePlayer ? playerLinkHtml(x.name, '', 'wins') : `<strong>${Utils.esc(x.name)}</strong>`}</div>${extra}</div><div>${x.wins}/${x.games}</div><div class="stats-pct">${Stats.pct(x.wins,x.games).toFixed(1)} %</div></div>`;

    const impactRankingEl = document.getElementById('stats-impact-ranking');
    const strengthsEl = document.getElementById('stats-player-strengths');
    const playersEl = document.getElementById('stats-player-results');
    const teamsEl = document.getElementById('stats-team-results');
    const advancedEl = document.getElementById('stats-advanced-results');
    const gameHistoryEl = document.getElementById('stats-game-history-results');
    const summaryEl = document.getElementById('stats-summary');

    if (impactRankingEl) {
      const rankingAvailable = (gameFilter === 'all' || gameFilter === 'fiveHundred') && modeFilter !== 'individual';
      if (!rankingAvailable) {
        impactRankingEl.innerHTML = `<div class="empty-state-text">Le classement par impact net est disponible pour le 500 en équipes.</div>`;
      } else {
        const impactPlayers = new Map();
        const rankingGames = records.filter(r => r.gameType === 'fiveHundred' && r.mode === 'teams');

        rankingGames.forEach(r => {
          let names = r.players || [];
          if (teamFilter !== 'all') {
            const selectedTeam = (r.teams || []).find(t => t.key === teamFilter);
            names = selectedTeam?.members || [];
          }
          names.forEach(name => {
            const key = Stats.nameKey(name);
            if (playerFilter !== 'all' && key !== playerFilter) return;
            const x = impactPlayers.get(key) || { name, games:0, wins:0, netImpact:0, contracts:0, success:0, failed:0, hands:0, decisiveWins:0, bold:0, boldSuccess:0, types:new Set() };
            x.games++;
            if ((r.winnerPlayers || []).some(w => Stats.nameKey(w) === key)) x.wins++;
            impactPlayers.set(key, x);
          });
        });

        const rankingGameKey = (r) => `${r.sourceGameId || ''}|${r.seriesGameNumber || 1}`;
        const rankingContractsByGame = new Map();
        baseContractRecords.forEach(r => {
          const gk = rankingGameKey(r);
          if (!rankingContractsByGame.has(gk)) rankingContractsByGame.set(gk, []);
          rankingContractsByGame.get(gk).push(r);

          const key = Stats.nameKey(r.player);
          if (playerFilter !== 'all' && key !== playerFilter) return;
          const x = impactPlayers.get(key);
          if (!x) return;
          x.contracts++;
          if (r.success) x.success++; else x.failed++;
          x.netImpact += Number(r.netImpact) || 0;
          x.types.add(r.contract);
          if (Games.fiveHundred.isAnyMulotContract(r.contract) || Games.fiveHundred.isGameContract(r.contract)) {
            x.bold++;
            if (r.success) x.boldSuccess++;
          }
        });
        rankingContractsByGame.forEach(arr => arr.sort((a,b) => new Date(a.date) - new Date(b.date)));
        rankingGames.forEach(gr => {
          const gc = rankingContractsByGame.get(rankingGameKey(gr)) || [];
          const finalContract = gc.length ? gc[gc.length - 1] : null;
          (gr.players || []).forEach(name => {
            const x = impactPlayers.get(Stats.nameKey(name));
            if (!x) return;
            x.hands += gc.length;
            if (finalContract?.success && Stats.nameKey(finalContract.player) === Stats.nameKey(name) &&
                (gr.winnerPlayers || []).some(w => Stats.nameKey(w) === Stats.nameKey(name))) x.decisiveWins++;
          });
        });

        const impactRows = [...impactPlayers.values()]
          .filter(x => x.games >= minGames)
          .sort((a,b) => b.netImpact-a.netImpact || Stats.pct(b.wins,b.games)-Stats.pct(a.wins,a.games) || b.games-a.games || a.name.localeCompare(b.name,'fr-CA'));
        const bestNetImpact = impactRows.length ? impactRows[0].netImpact : null;
        const rankingRowsHtml = impactRows.map((x, idx) => {
          const trophy = bestNetImpact !== null && Math.abs(x.netImpact - bestNetImpact) < 1e-9;
          const rankLabel = trophy ? '🏆' : `${idx + 1}`;
          const netClass = x.netImpact >= 0 ? 'stats-net-positive' : 'stats-net-negative';
          return `<div class="stats-impact-rank-row ${trophy ? 'is-leader' : ''}"><div class="stats-impact-rank-pos" title="${trophy ? 'Meilleur impact net' : `Rang ${idx+1}`}">${rankLabel}</div><div class="stats-impact-rank-player">${playerLinkHtml(x.name, 'stats-impact-player-link')}<small>${x.games} partie(s) · ${x.wins} victoire(s) · ${Stats.pct(x.wins,x.games).toFixed(1)} % V</small></div><div class="stats-impact-rank-contracts"><strong>${x.success}/${x.failed}</strong><small>R/P</small></div><div class="stats-impact-rank-net ${netClass}"><strong>${Utils.signed(x.netImpact)}</strong><small>impact net</small></div></div>`;
        }).join('');
        const identifiedContracts = baseContractRecords.filter(r => impactPlayers.has(Stats.nameKey(r.player))).length;
        impactRankingEl.innerHTML = impactRows.length
          ? `<div class="stats-impact-ranking-note">Classement principal du 500 selon l'impact net des contrats. En cas d'égalité, le % de victoires puis le nombre de parties départagent l'ordre. ${identifiedContracts} contrat(s) avec preneur identifié dans les filtres actuels. Clique sur un prénom pour voir les parties et les contrats qui composent son pointage.</div><div class="stats-impact-ranking-list">${rankingRowsHtml}</div>`
          : `<div class="empty-state-text">${minGames ? `Aucun joueur avec au moins ${minGames} parties de 500 en équipes` : 'Aucune donnée de 500 en équipes'}</div>`;
      }
    }

    if (strengthsEl) {
      const strengthsAvailable = (gameFilter === 'all' || gameFilter === 'fiveHundred') && modeFilter !== 'individual';
      if (!strengthsAvailable) {
        strengthsEl.innerHTML = `<div class="empty-state-text">Les points forts sont disponibles pour le 500 en équipes.</div>`;
      } else {
        const sPlayers = new Map();
        const sGames = records.filter(r => r.gameType === 'fiveHundred' && r.mode === 'teams');
        sGames.forEach(gr => {
          let strengthNames = gr.players || [];
          if (teamFilter !== 'all') strengthNames = (gr.teams || []).find(t => t.key === teamFilter)?.members || [];
          strengthNames.forEach(name => {
          const pk = Stats.nameKey(name);
          if (playerFilter !== 'all' && pk !== playerFilter) return;
          const x = sPlayers.get(pk) || { name, games:0, wins:0, winsWithSuccess:0, contracts:0, success:0, failed:0, successPoints:0, failedCost:0, netImpact:0, hands:0, decisiveWins:0, bold:0, boldSuccess:0, types:new Set() };
          x.games++;
          if ((gr.winnerPlayers || []).some(w => Stats.nameKey(w) === pk)) x.wins++;
          sPlayers.set(pk,x);
          });
        });
        const sgk = r => `${r.sourceGameId || ''}|${r.seriesGameNumber || 1}`;
        const scbg = new Map();
        baseContractRecords.forEach(c => {
          const gk=sgk(c); if(!scbg.has(gk)) scbg.set(gk,[]); scbg.get(gk).push(c);
          const x=sPlayers.get(Stats.nameKey(c.player)); if(!x) return;
          x.contracts++;
          if(c.success) { x.success++; x.successPoints += Number(c.contractPoints)||0; }
          else { x.failed++; x.failedCost += Math.abs(Number(c.awardedPoints)||0); }
          x.netImpact += Number(c.netImpact)||0; x.types.add(c.contract);
          if (Games.fiveHundred.isAnyMulotContract(c.contract) || Games.fiveHundred.isGameContract(c.contract)) { x.bold++; if(c.success)x.boldSuccess++; }
        });
        scbg.forEach(a=>a.sort((a,b)=>new Date(a.date)-new Date(b.date)));
        sGames.forEach(gr=>{
          const gc=scbg.get(sgk(gr))||[]; const last=gc.length?gc[gc.length-1]:null;
          (gr.players||[]).forEach(name=>{ const x=sPlayers.get(Stats.nameKey(name)); if(!x)return; x.hands += gc.length;
            const pk = Stats.nameKey(name);
            const won = (gr.winnerPlayers||[]).some(w=>Stats.nameKey(w)===pk);
            if(won && gc.some(c=>c.success && Stats.nameKey(c.player)===pk)) x.winsWithSuccess++;
            if(last?.success && Stats.nameKey(last.player)===pk && won) x.decisiveWins++;
          });
        });
        const rows=[...sPlayers.values()].filter(x=>x.games>=minGames);
        const pctRank=(arr,val)=>{
          const nums=arr.filter(Number.isFinite).slice().sort((a,b)=>a-b); if(!nums.length)return 0;
          let below=0,equal=0; nums.forEach(n=>{if(n<val)below++; else if(Math.abs(n-val)<1e-9)equal++;});
          return (below + Math.max(0,equal-1)/2) / Math.max(1,nums.length-1);
        };
        rows.forEach(x => {
          const impact = Stats.impactIndex(
            { success:x.success, contracts:x.contracts, successPoints:x.successPoints, failedCost:x.failedCost },
            { games:x.games, wins:x.wins, winsWithSuccess:x.winsWithSuccess, decisiveWins:x.decisiveWins }
          );
          x.impactIndex = impact.score;
          x.impactBreakdown = impact;
          x.takeRate = Stats.pct(x.contracts, x.hands);
          x.boldSuccessRate = Stats.pct(x.boldSuccess, x.bold);
        });
        const bestNet = rows.length ? Math.max(...rows.map(x=>x.netImpact)) : null;
        const bestImpactIndex = rows.length ? Math.max(...rows.map(x=>x.impactIndex)) : null;
        const bestWinPct = rows.length ? Math.max(...rows.map(x=>Stats.pct(x.wins,x.games))) : null;
        const eligibleSuccess = rows.filter(x=>x.contracts>=3);
        const bestSuccessPct = eligibleSuccess.length ? Math.max(...eligibleSuccess.map(x=>Stats.pct(x.success,x.contracts))) : null;
        const eligibleTake = rows.filter(x=>x.hands>0);
        const bestTakeRate = eligibleTake.length ? Math.max(...eligibleTake.map(x=>Stats.pct(x.contracts,x.hands))) : null;
        const bestFinish = rows.length ? Math.max(...rows.map(x=>x.decisiveWins)) : null;
        const bestBoldSuccess = rows.length ? Math.max(...rows.map(x=>x.boldSuccess)) : null;
        const bestTypes = rows.length ? Math.max(...rows.map(x=>x.types.size)) : null;
        const same=(a,b)=>a!==null&&b!==null&&Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-9;
        const chooseStrength=x=>{
          // Hiérarchie stricte : le premier critère où le joueur est meilleur gagne.
          // 1) impact net, 2) indice d’impact, 3) ratio V/D, 4) réussite contrats,
          // 5) fréquence de prise, 6) finisseur, 7) gros contrats réussis, 8) polyvalence.
          if(same(x.netImpact,bestNet)) {
            return {title:'Producteur de points',icon:'⚡',detail:`Impact net ${Utils.signed(x.netImpact)} pts : c’est le meilleur impact net parmi les joueurs admissibles dans les filtres actuels.`};
          }
          if(same(x.impactIndex,bestImpactIndex)) {
            return {title:'Meilleur indice d’impact',icon:'⭐',detail:`Indice d’impact ${x.impactIndex.toFixed(1)}/10 : c’est le meilleur score global, combinant victoires, réussite, efficacité en points, contribution aux victoires et contrats finisseurs.`};
          }
          const winPct=Stats.pct(x.wins,x.games);
          if(same(winPct,bestWinPct)) {
            return {title:'Gagnant régulier',icon:'🏆',detail:`${x.wins}/${x.games} victoires (${winPct.toFixed(1)} %) : c’est le meilleur ratio victoires/défaites parmi les joueurs admissibles dans les filtres actuels.`};
          }
          const successPct=x.contracts>=3?Stats.pct(x.success,x.contracts):null;
          if(x.contracts>=3 && same(successPct,bestSuccessPct)) {
            return {title:'Précis au contrat',icon:'🎯',detail:`${x.success}/${x.contracts} contrats réussis (${successPct.toFixed(1)} %) : c’est le meilleur taux de réussite des contrats parmi les joueurs admissibles.`};
          }
          const takeRate=x.hands>0?Stats.pct(x.contracts,x.hands):null;
          if(x.hands>0 && same(takeRate,bestTakeRate)) {
            return {title:'Meneur des enchères',icon:'📣',detail:`Il prend ${takeRate.toFixed(1)} % des contrats disponibles lorsqu'il joue : c’est la fréquence de prise la plus élevée parmi les joueurs admissibles.`};
          }
          if(x.decisiveWins>0 && same(x.decisiveWins,bestFinish)) {
            return {title:'Finisseur',icon:'🏁',detail:`${x.decisiveWins} contrat(s) réussi(s) ont directement terminé une partie gagnante pour son équipe : c’est le meilleur total de contrats finisseurs.`};
          }
          if(x.boldSuccess>0 && same(x.boldSuccess,bestBoldSuccess)) {
            return {title:'Audacieux efficace',icon:'🔥',detail:`${x.boldSuccess} gros contrat(s) Partie/Mulot réussi(s) : c’est le meilleur total sur les mises les plus ambitieuses.`};
          }
          if(x.types.size>=2 && same(x.types.size,bestTypes)) {
            return {title:'Polyvalent',icon:'🃏',detail:`${x.types.size} types de contrats différents tentés : c’est la plus grande diversité de contrats parmi les joueurs admissibles.`};
          }
          return {title:'Profil en construction',icon:'•',detail:'Pas encore assez de données distinctives pour isoler un point fort selon la hiérarchie actuelle.'};
        };
        const chooseRecommendation=x=>{
          const impact = x.impactBreakdown || Stats.impactIndex(
            { success:x.success, contracts:x.contracts, successPoints:x.successPoints, failedCost:x.failedCost },
            { games:x.games, wins:x.wins, winsWithSuccess:x.winsWithSuccess, decisiveWins:x.decisiveWins }
          );
          if (x.contracts === 0) {
            return {title:'Prendre quelques contrats calculés',detail:`Aucun contrat pris sur ${x.hands} occasion(s) enregistrée(s). Commencer par des mises à forte probabilité permettrait de mesurer puis d’augmenter sa contribution directe.`};
          }
          if (x.netImpact < 0) {
            return {title:'Ramener l’impact net dans le positif',detail:`Ses contrats ont produit ${x.successPoints} pts mais ont concédé ${x.failedCost} pts, pour un impact net de ${Utils.signed(x.netImpact)}. La priorité est de réduire les échecs coûteux, surtout sur les mises élevées.`};
          }
          if (x.bold >= 2 && x.boldSuccessRate < 50) {
            return {title:'Mieux sélectionner les gros contrats',detail:`${x.boldSuccess}/${x.bold} Partie/Mulot réussis (${x.boldSuccessRate.toFixed(1)} %). Une sélection plus stricte de ces contrats améliorerait rapidement l’impact net sans devoir miser moins souvent.`};
          }
          if (x.contracts < 3) {
            return {title:'Accumuler davantage de prises mesurées',detail:`Seulement ${x.contracts} contrat(s) pris. Quelques contrats supplémentaires, choisis dans des situations favorables, donneraient une base plus fiable pour cibler précisément le prochain levier d’amélioration.`};
          }
          const candidates = [
            {key:'win',loss:0.35*(100-impact.winPct),title:'Convertir davantage de parties en victoires',detail:`Taux de victoire ${impact.winPct.toFixed(1)} %. C’est actuellement la composante qui limite le plus sa performance globale : l’objectif est de transformer plus souvent ses bonnes contributions en victoire d’équipe.`},
            {key:'success',loss:0.25*(100-impact.successPct),title:'Être plus sélectif dans les contrats',detail:`${x.success}/${x.contracts} contrats réussis (${impact.successPct.toFixed(1)} %). Améliorer la sélection des mises augmenterait simultanément l’indice d’impact et l’impact net.`},
            {key:'value',loss:0.20*(100-impact.valueEfficiency),title:'Limiter le coût des contrats perdus',detail:`Efficacité en points ${impact.valueEfficiency.toFixed(1)} % : ${x.successPoints} pts produits contre ${x.failedCost} pts concédés. Réduire la valeur des échecs est son meilleur levier sur les points.`}
          ];
          if (x.wins >= 2) {
            candidates.push({key:'contribution',loss:0.10*(100-impact.contributionPct),title:'Être plus souvent moteur des victoires',detail:`Il réussit lui-même au moins un contrat dans ${impact.contributionPct.toFixed(1)} % de ses victoires. Augmenter cette contribution directe rendrait ses victoires moins dépendantes du partenaire.`});
            candidates.push({key:'finisher',loss:0.10*(100-impact.finisherPct),title:'Développer son rôle de finisseur',detail:`${x.decisiveWins} de ses ${x.wins} victoire(s) se terminent directement sur l’un de ses contrats (${impact.finisherPct.toFixed(1)} %). Identifier davantage les occasions de fermer une partie renforcerait son impact.`});
          }
          const best = candidates.sort((a,b)=>b.loss-a.loss)[0];
          return best || {title:'Consolider la régularité',detail:'Les indicateurs sont équilibrés. Le prochain gain viendra surtout de maintenir la réussite tout en évitant les contrats à faible valeur attendue.'};
        };
        strengthsEl.innerHTML = rows.length ? `<div class="stats-strengths-list">${rows
          .sort((a,b)=>b.netImpact-a.netImpact || Stats.pct(b.wins,b.games)-Stats.pct(a.wins,a.games))
          .map(x=>{const s=chooseStrength(x);const r=chooseRecommendation(x);return `<div class="stats-strength-row"><div class="stats-strength-icon">${s.icon}</div><div class="stats-strength-main"><strong>${Utils.esc(x.name)} · ${Utils.esc(s.title)}</strong><small>${Utils.esc(s.detail)}</small><div class="stats-recommendation"><span>À travailler</span><strong>${Utils.esc(r.title)}</strong><small>${Utils.esc(r.detail)}</small></div></div></div>`;}).join('')}</div>`
          : `<div class="empty-state-text">Aucun joueur ne satisfait le minimum de parties.</div>`;
      }
    }

    if (summaryEl) {
      const resetInfo = statsResetAt
        ? `<div class="stats-reset-info">Statistiques réinitialisées le ${Utils.esc(Utils.formatDate(statsResetAt))}</div>`
        : '';
      summaryEl.innerHTML = `<strong>${records.length}</strong> partie(s) terminée(s) correspondant aux filtres${resetInfo}`;
    }
    if (playersEl) {
      const rows = rankRows(playerMap.values());
      playersEl.innerHTML = rows.length
        ? rows.map(x => rowHtml(x, '', false, true)).join('')
        : `<div class="empty-state-text">${minGames ? `Aucun joueur avec au moins ${minGames} parties` : 'Aucune statistique individuelle'}</div>`;
    }
    if (teamsEl) {
      const rows = rankRows(teamMap.values());
      const bestPct = leaderPct(rows);
      teamsEl.innerHTML = rows.length
        ? rows.map(x => rowHtml(x, '', isLeader(x, bestPct))).join('')
        : `<div class="empty-state-text">${minGames ? `Aucune équipe avec au moins ${minGames} parties` : 'Aucune statistique d’équipe'}</div>`;
    }

    if (advancedEl) {
      const advancedAvailable = (gameFilter === 'all' || gameFilter === 'fiveHundred') && modeFilter !== 'individual';
      const teamContracts = contractRecords.filter(r => r.mode === 'teams');
      const allTeamContractsInPeriod = allContractRecords.filter(r => r.mode === 'teams' && inPeriod(r));
      const teamGames = records.filter(r => r.gameType === 'fiveHundred' && r.mode === 'teams');

      if (!advancedAvailable) {
        advancedEl.innerHTML = `<div class="empty-state-text">Les statistiques avancées de contrats sont disponibles pour le 500 en équipes.</div>`;
      } else if (!teamContracts.length) {
        advancedEl.innerHTML = `<div class="empty-state-text">Aucun contrat avec preneur identifié pour ces filtres. Les anciennes donnes enregistrées avant la v2.14 ne peuvent pas être attribuées rétroactivement à un joueur.</div>`;
      } else {
        const gameKey = (r) => `${r.sourceGameId || ''}|${r.seriesGameNumber || 1}`;
        const contractsByGame = new Map();
        allTeamContractsInPeriod.forEach(r => {
          const k = gameKey(r);
          if (!contractsByGame.has(k)) contractsByGame.set(k, []);
          contractsByGame.get(k).push(r);
        });
        contractsByGame.forEach(arr => arr.sort((a,b) => new Date(a.date) - new Date(b.date)));

        const contractGroups = new Map();
        teamContracts.forEach(r => {
          const key = r.contract || 'UNKNOWN';
          const g = contractGroups.get(key) || { key, label:Stats.contractDisplayLabel(key), attempts:0, success:0, failed:0, events:[], players:new Map() };
          g.attempts++;
          if (r.success) g.success++; else g.failed++;
          g.events.push(r);
          const pk = Stats.nameKey(r.player);
          const px = g.players.get(pk) || { name:r.player, attempts:0, success:0 };
          px.attempts++; if (r.success) px.success++;
          g.players.set(pk, px);
          contractGroups.set(key, g);
        });

        const bidderMap = new Map();
        teamContracts.forEach(r => {
          const key = Stats.nameKey(r.player);
          const gamesPlayed = playerMap.get(key)?.games || teamGames.filter(g => g.players.some(n => Stats.nameKey(n) === key)).length;
          const x = bidderMap.get(key) || {
            name:r.player, games:gamesPlayed, contracts:0, success:0, failed:0, types:new Set(), bold:0, boldSuccess:0,
            successPoints:0, failedCost:0, netImpact:0, positions:new Map(), contractCounts:new Map(), biggestSuccess:null,
          };
          x.games = gamesPlayed;
          x.contracts++;
          if (r.success) {
            x.success++;
            x.successPoints += Number(r.contractPoints) || 0;
            if (!x.biggestSuccess || (Number(r.contractPoints) || 0) > x.biggestSuccess.points) {
              x.biggestSuccess = { label:Stats.contractDisplayLabel(r.contract), points:Number(r.contractPoints) || 0, date:r.date };
            }
          } else {
            x.failed++;
            x.failedCost += Math.abs(Number(r.awardedPoints) || 0);
          }
          x.netImpact += Number(r.netImpact) || 0;
          x.types.add(r.contract);
          x.contractCounts.set(r.contract, (x.contractCounts.get(r.contract) || 0) + 1);
          if (Number.isInteger(r.bidPosition) && r.bidPosition >= 1 && r.bidPosition <= 4) {
            const pos = x.positions.get(r.bidPosition) || { attempts:0, success:0 };
            pos.attempts++; if (r.success) pos.success++;
            x.positions.set(r.bidPosition, pos);
          }
          if (Games.fiveHundred.isAnyMulotContract(r.contract) || Games.fiveHundred.isGameContract(r.contract)) {
            x.bold++;
            if (r.success) x.boldSuccess++;
          }
          bidderMap.set(key, x);
        });

        // Impact par partie terminée : participation, prises, contribution aux victoires,
        // finisseurs, partenaires, adversaires et séries de victoires.
        const impactMap = new Map();
        const chronologicalGames = teamGames.slice().sort((a,b) => new Date(a.date) - new Date(b.date));
        chronologicalGames.forEach(gr => {
          const gContracts = contractsByGame.get(gameKey(gr)) || [];
          const finalContract = gContracts.length ? gContracts[gContracts.length - 1] : null;
          gr.players.forEach(name => {
            const pk = Stats.nameKey(name);
            if (playerFilter !== 'all' && pk !== playerFilter) return;
            const x = impactMap.get(pk) || {
              name, games:0, wins:0, winsWithSuccess:0, decisiveWins:0, contracts:0, hands:0, noBidGames:0, success:0,
              bestStreak:0, currentStreak:0, runningStreak:0, partners:new Map(), opponents:new Map(), gameResults:[],
            };
            x.games++;
            const own = gContracts.filter(c => Stats.nameKey(c.player) === pk);
            x.contracts += own.length;
            x.hands += gContracts.length;
            if (!own.length) x.noBidGames++;
            x.success += own.filter(c => c.success).length;
            const won = gr.winnerPlayers.some(w => Stats.nameKey(w) === pk);
            if (won) {
              x.wins++;
              x.runningStreak++;
              x.bestStreak = Math.max(x.bestStreak, x.runningStreak);
              if (own.some(c => c.success)) x.winsWithSuccess++;
              if (finalContract && finalContract.success && Stats.nameKey(finalContract.player) === pk) x.decisiveWins++;
            } else {
              x.runningStreak = 0;
            }
            x.gameResults.push({ date:gr.date, won });

            const ownTeam = gr.teams.find(t => t.members.some(m => Stats.nameKey(m) === pk));
            if (ownTeam) {
              ownTeam.members.filter(m => Stats.nameKey(m) !== pk).forEach(partner => {
                const kk = Stats.nameKey(partner);
                const ps = x.partners.get(kk) || { name:partner, games:0, wins:0 };
                ps.games++; if (won) ps.wins++;
                x.partners.set(kk, ps);
              });
              gr.teams.filter(t => t.key !== ownTeam.key).flatMap(t => t.members).forEach(opponent => {
                const kk = Stats.nameKey(opponent);
                const os = x.opponents.get(kk) || { name:opponent, games:0, wins:0 };
                os.games++; if (won) os.wins++;
                x.opponents.set(kk, os);
              });
            }
            impactMap.set(pk, x);
          });
        });
        impactMap.forEach(x => {
          const latest = x.gameResults[x.gameResults.length - 1];
          if (!latest?.won) x.currentStreak = 0;
          else {
            let streak = 0;
            for (let i=x.gameResults.length-1; i>=0 && x.gameResults[i].won; i--) streak++;
            x.currentStreak = streak;
          }
        });

        // Partenariats : performance du duo et efficacité de ses contrats.
        const partnershipMap = new Map();
        teamGames.forEach(gr => {
          const gContracts = contractsByGame.get(gameKey(gr)) || [];
          gr.teams.forEach(t => {
            if (!t?.key || !Array.isArray(t.members) || !t.members.length) return;
            const x = partnershipMap.get(t.key) || { key:t.key, name:Stats.teamLabel(t.members), members:t.members, games:0, wins:0, contracts:0, success:0, netImpact:0 };
            x.games++;
            if (gr.winnerTeamKey === t.key) x.wins++;
            const ownContracts = gContracts.filter(c => c.team?.key === t.key);
            x.contracts += ownContracts.length;
            x.success += ownContracts.filter(c => c.success).length;
            x.netImpact += ownContracts.reduce((sum,c) => sum + (Number(c.netImpact) || 0), 0);
            partnershipMap.set(t.key, x);
          });
        });

        // Positions de parole : 1 = joueur qui ouvrait les enchères sur la donne.
        const positionMap = new Map([1,2,3,4].map(i => [i,{ position:i, attempts:0, success:0, players:new Map() }]));
        teamContracts.forEach(r => {
          const pos = Number(r.bidPosition);
          if (!positionMap.has(pos)) return;
          const x = positionMap.get(pos);
          x.attempts++; if (r.success) x.success++;
          const pk = Stats.nameKey(r.player);
          const px = x.players.get(pk) || { name:r.player, attempts:0, success:0 };
          px.attempts++; if (r.success) px.success++;
          x.players.set(pk,px);
        });

        const eligibleBidders = [...bidderMap.values()].filter(x => x.games >= minGames);
        const eligibleImpact = [...impactMap.values()].filter(x => x.games >= minGames && x.hands > 0);
        const eligiblePartnerships = [...partnershipMap.values()].filter(x => x.games >= minGames);
        const totalAttempts = teamContracts.length;
        const mostActive = eligibleBidders.slice().sort((a,b)=>b.contracts-a.contracts || Stats.pct(b.success,b.contracts)-Stats.pct(a.success,a.contracts))[0] || null;
        const bestEfficiency = eligibleBidders.filter(x=>x.contracts>=3).sort((a,b)=>Stats.pct(b.success,b.contracts)-Stats.pct(a.success,a.contracts) || b.contracts-a.contracts)[0] || null;
        const mostUseful = eligibleImpact.slice().sort((a,b)=>b.winsWithSuccess-a.winsWithSuccess || Stats.pct(b.winsWithSuccess,b.wins)-Stats.pct(a.winsWithSuccess,a.wins) || b.success-a.success)[0] || null;
        const mostSeated = eligibleImpact.slice().sort((a,b)=>Stats.pct(a.contracts,a.hands)-Stats.pct(b.contracts,b.hands) || b.noBidGames-a.noBidGames)[0] || null;
        const bestFinisher = eligibleImpact.slice().sort((a,b)=>b.decisiveWins-a.decisiveWins || b.winsWithSuccess-a.winsWithSuccess)[0] || null;
        const boldest = eligibleBidders.filter(x=>x.bold>0).sort((a,b)=>b.bold-a.bold || Stats.pct(b.boldSuccess,b.bold)-Stats.pct(a.boldSuccess,a.bold))[0] || null;
        const popular = [...contractGroups.values()].sort((a,b)=>b.attempts-a.attempts || b.success-a.success)[0] || null;
        const bestPair = eligiblePartnerships.slice().sort((a,b)=>Stats.pct(b.wins,b.games)-Stats.pct(a.wins,a.games) || b.games-a.games || b.wins-a.wins)[0] || null;
        const bestNet = eligibleBidders.slice().sort((a,b)=>b.netImpact-a.netImpact || b.successPoints-a.successPoints)[0] || null;

        // Indice d'impact 0-10, formule versionnée pour préserver la comparabilité historique.
        const impactIndex = (bid, imp) => Stats.impactIndex(bid, imp);

        const metricsForPlayerGames = (pk, name, gameSlice) => {
          const imp = { name, games:0, wins:0, winsWithSuccess:0, decisiveWins:0, contracts:0, hands:0, noBidGames:0 };
          const bid = { name, contracts:0, success:0, failed:0, successPoints:0, failedCost:0, netImpact:0, attemptedPoints:0 };
          let currentStreak = 0;
          let bestStreak = 0;
          (gameSlice || []).forEach(gr => {
            if (!gr.players.some(n => Stats.nameKey(n) === pk)) return;
            imp.games++;
            const gc = contractsByGame.get(gameKey(gr)) || [];
            const own = gc.filter(c => Stats.nameKey(c.player) === pk);
            const finalContract = gc.length ? gc[gc.length - 1] : null;
            imp.contracts += own.length;
            imp.hands += gc.length;
            if (!own.length) imp.noBidGames++;
            bid.contracts += own.length;
            own.forEach(c => {
              const pts = Number(c.contractPoints) || 0;
              bid.attemptedPoints += pts;
              if (c.success) { bid.success++; bid.successPoints += pts; }
              else { bid.failed++; bid.failedCost += Math.abs(Number(c.awardedPoints) || 0); }
              bid.netImpact += Number(c.netImpact) || 0;
            });
            const won = gr.winnerPlayers.some(w => Stats.nameKey(w) === pk);
            if (won) {
              imp.wins++;
              currentStreak++;
              bestStreak = Math.max(bestStreak, currentStreak);
              if (own.some(c => c.success)) imp.winsWithSuccess++;
              if (finalContract?.success && Stats.nameKey(finalContract.player) === pk) imp.decisiveWins++;
            } else currentStreak = 0;
          });
          const idx = impactIndex(bid, imp);
          return {
            ...idx, imp, bid,
            netImpact: bid.netImpact,
            takeRate: Stats.pct(bid.contracts, imp.hands),
            avgContractValue: bid.contracts ? bid.attemptedPoints / bid.contracts : 0,
            currentStreak, bestStreak,
          };
        };

        const evolutionForPlayer = (pk, name) => {
          const playerGames = chronologicalGames.filter(gr => gr.players.some(n => Stats.nameKey(n) === pk));
          const snapshots = playerGames.map((gr, i) => {
            const m = metricsForPlayerGames(pk, name, playerGames.slice(0, i + 1));
            return { date:gr.date, games:m.imp.games, score:m.score, winPct:m.winPct, successPct:m.successPct, netImpact:m.netImpact, takeRate:m.takeRate, avgContractValue:m.avgContractValue };
          });
          const career = metricsForPlayerGames(pk, name, playerGames);
          const last10 = metricsForPlayerGames(pk, name, playerGames.slice(-10));
          const last5 = metricsForPlayerGames(pk, name, playerGames.slice(-5));
          const validPeaks = snapshots.filter(x => x.games >= 3);
          const peakImpact = validPeaks.slice().sort((a,b)=>b.score-a.score)[0] || null;
          const peakWinPct = validPeaks.slice().sort((a,b)=>b.winPct-a.winPct)[0] || null;
          const latest = snapshots[snapshots.length-1] || null;
          const prior5 = snapshots.length > 5 ? snapshots[snapshots.length-6] : null;
          const delta5 = latest && prior5 ? latest.score - prior5.score : null;
          return { playerGames, snapshots, career, last10, last5, peakImpact, peakWinPct, delta5 };
        };
        const impactIndexRows = eligibleImpact.map(imp => {
          const bid = bidderMap.get(Stats.nameKey(imp.name)) || { success:0, contracts:0, successPoints:0, failedCost:0, netImpact:0 };
          return { name:imp.name, imp, bid, ...impactIndex(bid,imp) };
        }).sort((a,b)=>b.score-a.score || b.imp.games-a.imp.games);
        const bestImpactIndex = impactIndexRows[0] || null;

        const kpi = (title, name, detail, infoKey) => `<div class="stats-kpi"><span>${Utils.esc(title)}${infoKey ? ` <button class="stats-info-btn stats-info-btn-mini" onclick="UI.openStatsInfo('${infoKey}')" aria-label="Information">i</button>` : ''}</span><strong>${Utils.esc(name || 'N/D')}</strong><small>${Utils.esc(detail || '')}</small></div>`;
        const kpis = [
          kpi('Meilleur duo', bestPair?.name, bestPair ? `${bestPair.wins}/${bestPair.games} victoires · ${Stats.pct(bestPair.wins,bestPair.games).toFixed(1)} %` : '', 'partnerships'),
          kpi('Indice d’impact', bestImpactIndex?.name, bestImpactIndex ? `${bestImpactIndex.score.toFixed(1)}/10` : '', 'impactIndex'),
          kpi('Meilleur impact net', bestNet?.name, bestNet ? `${Utils.signed(bestNet.netImpact)} pts sur ses contrats` : '', 'netImpact'),
          kpi('Contrat le plus fréquent', popular?.label, popular ? `${popular.attempts} tentative(s) · ${Stats.pct(popular.attempts,totalAttempts).toFixed(1)} % des contrats` : '', 'contractHistory'),
          kpi('Prend le plus souvent', mostActive?.name, mostActive ? `${mostActive.contracts} contrat(s) · ${Stats.pct(mostActive.contracts,totalAttempts).toFixed(1)} % du total filtré` : '', 'takeRate'),
          kpi('Meilleure efficacité', bestEfficiency?.name, bestEfficiency ? `${bestEfficiency.success}/${bestEfficiency.contracts} réussis · ${Stats.pct(bestEfficiency.success,bestEfficiency.contracts).toFixed(1)} %` : 'Minimum 3 contrats', 'successRate'),
          kpi('Plus utile aux victoires', mostUseful?.name, mostUseful ? `${mostUseful.winsWithSuccess} victoire(s) avec au moins 1 contrat réussi` : '', 'teamImpact'),
          kpi('Joue le plus assis', mostSeated?.name, mostSeated ? `${mostSeated.contracts}/${mostSeated.hands} contrats pris · ${Stats.pct(mostSeated.contracts,mostSeated.hands).toFixed(1)} % des donnes` : '', 'takeRate'),
          kpi('Meilleur finisseur', bestFinisher?.decisiveWins ? bestFinisher.name : null, bestFinisher?.decisiveWins ? `${bestFinisher.decisiveWins} contrat(s) réussi(s) ayant terminé une victoire` : 'Aucun contrat finisseur réussi', 'finisher'),
          kpi('Plus audacieux', boldest?.name, boldest ? `${boldest.bold} Partie/Mulot tenté(s) · ${boldest.boldSuccess} réussi(s)` : '', 'bidders'),
        ].join('');

        const bidderRows = eligibleBidders.slice().sort((a,b)=>b.contracts-a.contracts || Stats.pct(b.success,b.contracts)-Stats.pct(a.success,a.contracts) || a.name.localeCompare(b.name,'fr-CA'));
        const bidderHtml = bidderRows.length ? `
          <div class="stats-advanced-table stats-advanced-table-5">
            <div class="stats-advanced-head"><span>Joueur</span><span>Pris</span><span>R/P</span><span>Réussite</span><span>Net</span></div>
            ${bidderRows.map(x => `<div class="stats-advanced-row"><div>${playerLinkHtml(x.name)}<small>${x.types.size} type(s) différent(s)</small></div><div>${x.contracts}</div><div>${x.success}/${x.failed}</div><div class="stats-pct">${Stats.pct(x.success,x.contracts).toFixed(1)} %</div><div class="${x.netImpact >= 0 ? 'stats-net-positive' : 'stats-net-negative'}">${Utils.signed(x.netImpact)}</div></div>`).join('')}
          </div>` : `<div class="empty-state-text">Aucun joueur ne satisfait le minimum de parties.</div>`;

        const partnershipRows = eligiblePartnerships.slice().sort((a,b)=>Stats.pct(b.wins,b.games)-Stats.pct(a.wins,a.games) || b.games-a.games || b.netImpact-a.netImpact);
        const partnershipHtml = partnershipRows.length ? `
          <div class="stats-advanced-table stats-partnership-table">
            <div class="stats-advanced-head"><span>Duo</span><span>V/G</span><span>%</span><span>Contrats</span><span>Net</span></div>
            ${partnershipRows.map(x => `<div class="stats-advanced-row"><div><strong>${Utils.esc(x.name)}</strong><small>${x.success}/${x.contracts} contrats réussis</small></div><div>${x.wins}/${x.games}</div><div class="stats-pct">${Stats.pct(x.wins,x.games).toFixed(1)} %</div><div>${x.contracts}</div><div class="${x.netImpact >= 0 ? 'stats-net-positive' : 'stats-net-negative'}">${Utils.signed(x.netImpact)}</div></div>`).join('')}
          </div>` : `<div class="empty-state-text">Aucun duo ne satisfait le minimum de parties.</div>`;

        const impactRows = eligibleImpact.slice().sort((a,b)=>b.winsWithSuccess-a.winsWithSuccess || b.decisiveWins-a.decisiveWins || a.name.localeCompare(b.name,'fr-CA'));
        const impactHtml = impactRows.length ? `
          <div class="stats-advanced-table stats-advanced-table-impact">
            <div class="stats-advanced-head"><span>Joueur</span><span>Impact V</span><span>Finisseur</span><span>Part prise</span></div>
            ${impactRows.map(x => `<div class="stats-advanced-row"><div>${playerLinkHtml(x.name)}<small>${x.noBidGames} partie(s) sans prendre un contrat</small></div><div>${x.winsWithSuccess}/${x.wins}</div><div>${x.decisiveWins}</div><div class="stats-pct">${Stats.pct(x.contracts,x.hands).toFixed(1)} %</div></div>`).join('')}
          </div>` : `<div class="empty-state-text">Pas assez de parties terminées pour mesurer l'impact d'équipe.</div>`;

        const positionRows = [...positionMap.values()].filter(x => x.attempts > 0);
        const positionHtml = positionRows.length ? `
          <div class="stats-advanced-table stats-position-table">
            <div class="stats-advanced-head"><span>Position</span><span>Contrats</span><span>R</span><span>Réussite</span></div>
            ${positionRows.map(x => {
              const leader = [...x.players.values()].sort((a,b)=>b.attempts-a.attempts || Stats.pct(b.success,b.attempts)-Stats.pct(a.success,a.attempts))[0];
              return `<div class="stats-advanced-row"><div><strong>${x.position}${x.position===1?'er':'e'} à parler</strong><small>${leader ? `Le plus actif : ${Utils.esc(leader.name)} (${leader.attempts})` : ''}</small></div><div>${x.attempts}</div><div>${x.success}</div><div class="stats-pct">${Stats.pct(x.success,x.attempts).toFixed(1)} %</div></div>`;
            }).join('')}
          </div>` : `<div class="empty-state-text">Position de parole non disponible dans ces données.</div>`;

        // Records de parties.
        const biggestSuccess = teamContracts.filter(r => r.success).sort((a,b)=>(b.contractPoints||0)-(a.contractPoints||0) || new Date(b.date)-new Date(a.date))[0] || null;
        const timedGames = teamGames.filter(g => Number(g.durationMs) > 0);
        const longestGame = timedGames.slice().sort((a,b)=>b.durationMs-a.durationMs)[0] || null;
        const fastestGame = timedGames.slice().sort((a,b)=>a.durationMs-b.durationMs)[0] || null;
        const busiestGame = teamGames.map(g => ({ game:g, contracts:(contractsByGame.get(gameKey(g)) || []).length })).sort((a,b)=>b.contracts-a.contracts)[0] || null;

        let biggestComeback = null;
        let bestSingleGameNet = null;
        teamGames.forEach(g => {
          const gc = contractsByGame.get(gameKey(g)) || [];
          const winnerIdx = Number.isInteger(g.winnerTeamIdx) ? g.winnerTeamIdx : g.teams.findIndex(t => t.key === g.winnerTeamKey);
          if (winnerIdx >= 0) {
            const scores = [0,0];
            let maxDeficit = 0;
            gc.forEach(c => {
              const opponentIdx = winnerIdx === 0 ? 1 : 0;
              maxDeficit = Math.max(maxDeficit, Math.max(0, scores[opponentIdx] - scores[winnerIdx]));
              if (Number.isInteger(c.awardedTeamIdx)) scores[c.awardedTeamIdx] = Math.max(0, scores[c.awardedTeamIdx] + (Number(c.awardedPoints) || 0));
            });
            if (!biggestComeback || maxDeficit > biggestComeback.deficit) biggestComeback = { deficit:maxDeficit, game:g };
          }
          const perPlayer = new Map();
          gc.forEach(c => perPlayer.set(Stats.nameKey(c.player), (perPlayer.get(Stats.nameKey(c.player)) || 0) + (Number(c.netImpact) || 0)));
          perPlayer.forEach((net,pk) => {
            const name = gc.find(c => Stats.nameKey(c.player) === pk)?.player || pk;
            if (!bestSingleGameNet || net > bestSingleGameNet.net) bestSingleGameNet = { net, name, game:g };
          });
        });
        const longestStreak = eligibleImpact.slice().sort((a,b)=>b.bestStreak-a.bestStreak || b.wins-a.wins)[0] || null;
        const recordCard = (title, main, detail='') => `<div class="stats-record"><span>${Utils.esc(title)}</span><strong>${Utils.esc(main || 'N/D')}</strong><small>${Utils.esc(detail)}</small></div>`;
        const recordsHtml = [
          recordCard('Plus gros contrat réussi', biggestSuccess ? `${Stats.contractDisplayLabel(biggestSuccess.contract)} · ${biggestSuccess.player}` : null, biggestSuccess ? `${biggestSuccess.contractPoints} pts · ${Utils.formatDate(biggestSuccess.date)}` : ''),
          recordCard('Plus gros comeback', biggestComeback?.deficit ? `${biggestComeback.deficit} pts` : 'Aucun déficit majeur', biggestComeback?.deficit ? `${Utils.formatDate(biggestComeback.game.date)}` : ''),
          recordCard('Plus de contrats dans une partie', busiestGame ? `${busiestGame.contracts} contrats` : null, busiestGame ? Utils.formatDate(busiestGame.game.date) : ''),
          recordCard('Meilleur impact sur une partie', bestSingleGameNet ? `${bestSingleGameNet.name} · ${Utils.signed(bestSingleGameNet.net)} pts` : null, bestSingleGameNet ? Utils.formatDate(bestSingleGameNet.game.date) : ''),
          recordCard('Plus longue série de victoires', longestStreak?.bestStreak ? `${longestStreak.name} · ${longestStreak.bestStreak}` : null, longestStreak?.bestStreak ? `${longestStreak.currentStreak} victoire(s) consécutive(s) actuellement` : ''),
          recordCard('Partie la plus longue', longestGame ? Utils.formatDuration(longestGame.durationMs) : null, longestGame ? Utils.formatDate(longestGame.date) : ''),
          recordCard('Partie la plus courte', fastestGame ? Utils.formatDuration(fastestGame.durationMs) : null, fastestGame ? Utils.formatDate(fastestGame.date) : ''),
        ].join('');

        // Profils détaillés par joueur.
        const profileKeys = new Set([...impactMap.keys(), ...bidderMap.keys()]);
        const profiles = [...profileKeys].map(pk => {
          const imp = impactMap.get(pk) || { name:bidderMap.get(pk)?.name || pk, games:0,wins:0,winsWithSuccess:0,decisiveWins:0,contracts:0,hands:0,noBidGames:0,partners:new Map(),opponents:new Map(),bestStreak:0,currentStreak:0 };
          const bid = bidderMap.get(pk) || { name:imp.name, contracts:0,success:0,failed:0,successPoints:0,failedCost:0,netImpact:0,contractCounts:new Map(),positions:new Map(),biggestSuccess:null };
          const idx = impactIndex(bid,imp);
          const partners = [...(imp.partners || new Map()).values()].sort((a,b)=>Stats.pct(b.wins,b.games)-Stats.pct(a.wins,a.games) || b.games-a.games);
          const opponents = [...(imp.opponents || new Map()).values()].sort((a,b)=>Stats.pct(a.wins,a.games)-Stats.pct(b.wins,b.games) || b.games-a.games);
          const favorite = [...(bid.contractCounts || new Map()).entries()].sort((a,b)=>b[1]-a[1])[0];
          const bestPos = [...(bid.positions || new Map()).entries()].filter(([,v])=>v.attempts>0).sort((a,b)=>Stats.pct(b[1].success,b[1].attempts)-Stats.pct(a[1].success,a[1].attempts) || b[1].attempts-a[1].attempts)[0];
          const trend = evolutionForPlayer(pk, imp.name || bid.name);
          return { pk, name:imp.name || bid.name, imp, bid, idx, partners, opponents, favorite, bestPos, trend };
        }).filter(x => x.imp.games >= minGames).sort((a,b)=>b.idx.score-a.idx.score || b.imp.games-a.imp.games);
        const profilesHtml = profiles.length ? profiles.map(x => {
          const bestPartner = x.partners[0] || null;
          const hardOpponent = x.opponents[0] || null;
          const favLabel = x.favorite ? Stats.contractDisplayLabel(x.favorite[0]) : 'Aucun';
          const periodCard = (label, m) => `<div class="stats-period-card"><span>${Utils.esc(label)}</span><strong>${m.score.toFixed(1)}/10</strong><small>${m.imp.wins}/${m.imp.games} V · ${m.winPct.toFixed(1)} % · contrats ${m.successPct.toFixed(1)} % · net ${Utils.signed(m.netImpact)}</small></div>`;
          const chartCard = (label, key, formatter) => {
            const vals = x.trend.snapshots.map(s => Number(s[key]) || 0);
            const last = vals.length ? vals[vals.length-1] : 0;
            const first = vals.length ? vals[0] : 0;
            return `<div class="stats-evolution-chart"><div class="stats-evolution-chart-head"><span>${Utils.esc(label)}</span><strong>${Utils.esc(formatter(last))}</strong></div>${Stats.sparklineSvg(vals)}<small>Début ${Utils.esc(formatter(first))} · ${vals.length} partie(s)</small></div>`;
          };
          const trendHtml = `<div class="stats-period-grid">${periodCard('Carrière / filtre',x.trend.career)}${periodCard('10 dernières',x.trend.last10)}${periodCard('5 dernières',x.trend.last5)}</div>
            <details class="stats-evolution-detail"><summary>Évolution et historique</summary>
              <div class="stats-trend-records">
                <div><span>Record impact</span><strong>${x.trend.peakImpact ? `${x.trend.peakImpact.score.toFixed(1)}/10` : 'N/D'}</strong><small>${x.trend.peakImpact ? Utils.formatDate(x.trend.peakImpact.date) : 'Minimum 3 parties'}</small></div>
                <div><span>Pic victoires</span><strong>${x.trend.peakWinPct ? `${x.trend.peakWinPct.winPct.toFixed(1)} %` : 'N/D'}</strong><small>${x.trend.peakWinPct ? Utils.formatDate(x.trend.peakWinPct.date) : 'Minimum 3 parties'}</small></div>
                <div><span>Tendance 5 parties</span><strong class="${x.trend.delta5 === null || x.trend.delta5 >= 0 ? 'stats-net-positive' : 'stats-net-negative'}">${x.trend.delta5 === null ? 'N/D' : `${x.trend.delta5 >= 0 ? '+' : ''}${x.trend.delta5.toFixed(1)}`}</strong><small>Variation de l'indice</small></div>
              </div>
              <div class="stats-evolution-grid">
                ${chartCard('Indice impact','score',v=>`${v.toFixed(1)}/10`)}
                ${chartCard('Victoires','winPct',v=>`${v.toFixed(1)} %`)}
                ${chartCard('Réussite contrats','successPct',v=>`${v.toFixed(1)} %`)}
                ${chartCard('Impact net','netImpact',v=>`${v>=0?'+':''}${Math.round(v)} pts`)}
                ${chartCard('Prise de contrat','takeRate',v=>`${v.toFixed(1)} %`)}
                ${chartCard('Valeur moyenne','avgContractValue',v=>`${Math.round(v)} pts`)}
              </div>
            </details>`;
          return `<details class="stats-player-profile">
            <summary><span><strong>${Utils.esc(x.name)}</strong><small>${x.imp.wins}/${x.imp.games} victoires · ${x.bid.success}/${x.bid.contracts} contrats réussis</small></span><span class="stats-impact-badge">${x.idx.score.toFixed(1)}</span></summary>
            <div class="stats-profile-grid">
              <div><span>Impact net <button class="stats-info-btn stats-info-btn-mini" onclick="event.stopPropagation();UI.openStatsInfo('netImpact')" aria-label="Information sur l’impact net">i</button></span><strong class="${x.bid.netImpact >= 0 ? 'stats-net-positive' : 'stats-net-negative'}">${Utils.signed(x.bid.netImpact)} pts</strong></div>
              <div><span>Réussite contrats <button class="stats-info-btn stats-info-btn-mini" onclick="event.stopPropagation();UI.openStatsInfo('successRate')" aria-label="Information sur la réussite des contrats">i</button></span><strong>${Stats.pct(x.bid.success,x.bid.contracts).toFixed(1)} %</strong></div>
              <div><span>Contrat préféré</span><strong>${Utils.esc(favLabel)}</strong></div>
              <div><span>Plus gros réussi</span><strong>${x.bid.biggestSuccess ? `${Utils.esc(x.bid.biggestSuccess.label)} (${x.bid.biggestSuccess.points})` : 'Aucun'}</strong></div>
              <div><span>Meilleur partenaire</span><strong>${bestPartner ? `${Utils.esc(bestPartner.name)} · ${Stats.pct(bestPartner.wins,bestPartner.games).toFixed(1)} %` : 'N/D'}</strong></div>
              <div><span>Adversaire difficile</span><strong>${hardOpponent ? `${Utils.esc(hardOpponent.name)} · ${Stats.pct(hardOpponent.wins,hardOpponent.games).toFixed(1)} % V` : 'N/D'}</strong></div>
              <div><span>Série actuelle</span><strong>${x.imp.currentStreak} V</strong></div>
              <div><span>Meilleure série</span><strong>${x.imp.bestStreak} V</strong></div>
              <div><span>Meilleure position</span><strong>${x.bestPos ? `${x.bestPos[0]}${x.bestPos[0]===1?'er':'e'} · ${Stats.pct(x.bestPos[1].success,x.bestPos[1].attempts).toFixed(1)} %` : 'N/D'}</strong></div>
              <div><span>Valeur efficace <button class="stats-info-btn stats-info-btn-mini" onclick="event.stopPropagation();UI.openStatsInfo('valueEfficiency')" aria-label="Information sur l’efficacité en points">i</button></span><strong>${x.idx.valueEfficiency.toFixed(1)} %</strong></div>
            </div>
            ${trendHtml}
            <div class="stats-impact-formula">Indice ${x.idx.score.toFixed(1)}/10 · formule v${x.idx.version} = 35 % victoires (${x.idx.winPct.toFixed(1)}) + 25 % réussite (${x.idx.successPct.toFixed(1)}) + 20 % efficacité en points (${x.idx.valueEfficiency.toFixed(1)}) + 10 % contribution aux victoires (${x.idx.contributionPct.toFixed(1)}) + 10 % finisseurs (${x.idx.finisherPct.toFixed(1)}).</div>
          </details>`;
        }).join('') : `<div class="empty-state-text">Aucun profil ne satisfait le minimum de parties.</div>`;

        const groups = [...contractGroups.values()].sort((a,b)=>b.attempts-a.attempts || a.label.localeCompare(b.label,'fr-CA'));
        const detailsHtml = groups.map(g => {
          const events = g.events.slice().sort((a,b)=>new Date(b.date)-new Date(a.date));
          const byPlayers = [...g.players.values()].sort((a,b)=>b.attempts-a.attempts || a.name.localeCompare(b.name,'fr-CA'))
            .map(p => `${p.name}: ${p.attempts} (${p.success} R)`).join(' · ');
          return `<details class="stats-contract-detail">
            <summary><span><strong>${Utils.esc(g.label)}</strong><small>${g.attempts} tentative(s) · ${g.success} réussie(s) · ${Stats.pct(g.success,g.attempts).toFixed(1)} %</small></span><span class="stats-contract-count">${g.attempts}</span></summary>
            <div class="stats-contract-players">${Utils.esc(byPlayers)}</div>
            <div class="stats-contract-events">${events.map(e => `<div><span>${Utils.esc(Utils.formatDate(e.date))}</span><strong>${Utils.esc(e.player)}</strong><em class="${e.success ? 'is-success' : 'is-fail'}">${e.success ? 'Réussi' : 'Perdu'}</em></div>`).join('')}</div>
          </details>`;
        }).join('');

        advancedEl.innerHTML = `
          <div class="stats-advanced-grid">${kpis}</div>
          <div class="stats-advanced-section"><div class="stats-advanced-title">Partenariats <button class="stats-info-btn" onclick="UI.openStatsInfo('partnerships')" aria-label="Information sur les partenariats">i</button></div><div class="stats-advanced-note">Compare les duos réellement formés. La rotation équilibrée permet de voir quels partenaires fonctionnent le mieux ensemble.</div>${partnershipHtml}</div>
          <div class="stats-advanced-section"><div class="stats-advanced-title">Preneurs, efficacité et impact net <button class="stats-info-btn" onclick="UI.openStatsInfo('bidders')" aria-label="Information sur les preneurs et l’impact net">i</button></div><div class="stats-advanced-note">Net = points de contrats réussis moins les points concédés à l'adversaire lors des contrats perdus.</div>${bidderHtml}</div>
          <div class="stats-advanced-section"><div class="stats-advanced-title">Impact dans l'équipe <button class="stats-info-btn" onclick="UI.openStatsInfo('teamImpact')" aria-label="Information sur l’impact dans l’équipe">i</button></div><div class="stats-advanced-note">Impact V = victoires où le joueur a réussi au moins un contrat. Part prise = proportion des donnes où ce joueur était preneur.</div>${impactHtml}</div>
          <div class="stats-advanced-section"><div class="stats-advanced-title">Position de parole <button class="stats-info-btn" onclick="UI.openStatsInfo('bidPosition')" aria-label="Information sur la position de parole">i</button></div><div class="stats-advanced-note">1er = joueur qui ouvre les enchères. La position du preneur est reconstruite sur les anciennes donnes lorsque l'historique le permet et enregistrée directement à partir de la v2.18.</div>${positionHtml}</div>
          <div class="stats-advanced-section"><div class="stats-advanced-title">Profils joueurs et indice d’impact <button class="stats-info-btn" onclick="UI.openStatsInfo('profiles')" aria-label="Information sur les profils joueurs">i</button></div><div class="stats-advanced-note">Ouvre un joueur pour voir partenaires, adversaires, séries, contrats, position et la formule complète de son indice.</div>${profilesHtml}</div>
          <div class="stats-advanced-section"><div class="stats-advanced-title">Records <button class="stats-info-btn" onclick="UI.openStatsInfo('records')" aria-label="Information sur les records">i</button></div><div class="stats-record-grid">${recordsHtml}</div></div>
          <div class="stats-advanced-section"><div class="stats-advanced-title">Fréquence et historique par contrat <button class="stats-info-btn" onclick="UI.openStatsInfo('contractHistory')" aria-label="Information sur l’historique des contrats">i</button></div><div class="stats-advanced-note">Ouvre un contrat pour voir qui l'a tenté, à quelle date et s'il a été réussi.</div>${detailsHtml}</div>`;
      }
    }

    // Historique détaillé des parties 500. Cette section est indépendante du minimum
    // de parties : chaque partie terminée correspondant aux filtres peut être ouverte.
    if (gameHistoryEl) {
      const historyAvailable = (gameFilter === 'all' || gameFilter === 'fiveHundred') && modeFilter !== 'individual';
      const historyGames = records
        .filter(r => r.gameType === 'fiveHundred' && r.mode === 'teams')
        .slice()
        .sort((a,b) => new Date(b.date) - new Date(a.date));
      // L'historique détaillé doit respecter exactement le filtre « Parties », mais
      // une fois une partie retenue, on affiche tous ses contrats, même si un filtre
      // joueur ou équipe a servi à sélectionner cette partie.
      const historyContracts = allContractRecords
        .filter(r => r.mode === 'teams' && selectedGameKeys.has(statsGameKey(r)));
      const historyGameKey = (r) => `${r.sourceGameId || ''}|${r.seriesGameNumber || 1}`;
      const historyContractsByGame = new Map();
      historyContracts.forEach(r => {
        const k = historyGameKey(r);
        if (!historyContractsByGame.has(k)) historyContractsByGame.set(k, []);
        historyContractsByGame.get(k).push(r);
      });
      historyContractsByGame.forEach(arr => arr.sort((a,b) => new Date(a.date) - new Date(b.date)));

      const teamForPlayer = (g, name) => (g.teams || []).find(t => (t.members || []).some(m => Stats.nameKey(m) === Stats.nameKey(name))) || null;
      const winnerTeam = (g) => (g.teams || []).find(t => t.key === g.winnerTeamKey) || (Number.isInteger(g.winnerTeamIdx) ? g.teams?.[g.winnerTeamIdx] : null) || null;
      const scoreText = (g) => (g.teams || []).map((t,i) => `${Stats.teamLabel(t.members || [])} ${Number(g.finalScores?.[i]) || 0}`).join(' · ');

      const renderGame = (g) => {
        const gc = historyContractsByGame.get(historyGameKey(g)) || [];
        const winner = winnerTeam(g);
        const successCount = gc.filter(c => c.success).length;
        const failedCount = gc.length - successCount;
        const avgValue = gc.length ? gc.reduce((sum,c) => sum + (Number(c.contractPoints) || 0), 0) / gc.length : 0;
        const biggest = gc.slice().sort((a,b)=>(Number(b.contractPoints)||0)-(Number(a.contractPoints)||0))[0] || null;
        const last = gc[gc.length - 1] || null;

        const playerRows = (g.players || []).map(name => {
          const pk = Stats.nameKey(name);
          const own = gc.filter(c => Stats.nameKey(c.player) === pk);
          const successes = own.filter(c => c.success).length;
          const failures = own.length - successes;
          const successPoints = own.filter(c => c.success).reduce((sum,c)=>sum+(Number(c.contractPoints)||0),0);
          const failedCost = own.filter(c => !c.success).reduce((sum,c)=>sum+Math.abs(Number(c.awardedPoints)||0),0);
          const net = own.reduce((sum,c)=>sum+(Number(c.netImpact)||0),0);
          const team = teamForPlayer(g,name);
          const won = (g.winnerPlayers || []).some(w => Stats.nameKey(w) === pk);
          const finisher = !!(last?.success && Stats.nameKey(last.player) === pk && won);
          const bid = { contracts:own.length, success:successes, successPoints, failedCost };
          const imp = { games:1, wins:won?1:0, winsWithSuccess:won && successes>0 ? 1 : 0, decisiveWins:finisher ? 1 : 0 };
          const idx = Stats.impactIndex(bid, imp);
          const positions = own.map(c=>Number(c.bidPosition)).filter(Number.isInteger);
          const posText = positions.length ? positions.map(pos=>`${pos}${pos===1?'er':'e'}`).join(', ') : 'N/D';
          return `<div class="stats-game-player-row">
            <div><strong>${Utils.esc(name)}</strong><small>${Utils.esc(team ? Stats.teamLabel(team.members || []) : 'Équipe N/D')}${won ? ' · gagnant' : ''}</small></div>
            <div>${own.length}</div><div>${successes}/${failures}</div><div>${Stats.pct(successes,own.length).toFixed(1)} %</div>
            <div class="${net >= 0 ? 'stats-net-positive' : 'stats-net-negative'}">${Utils.signed(net)}</div>
            <div>${idx.score.toFixed(1)}</div>
            <div class="stats-game-player-extra"><small>Positions : ${Utils.esc(posText)}${finisher ? ' · finisseur' : ''}</small></div>
          </div>`;
        }).join('');

        const teamRows = (g.teams || []).map((t,i) => {
          const own = gc.filter(c => c.team?.key === t.key);
          const successes = own.filter(c=>c.success).length;
          const net = own.reduce((sum,c)=>sum+(Number(c.netImpact)||0),0);
          const won = t.key === g.winnerTeamKey || i === g.winnerTeamIdx;
          return `<div class="stats-game-team-row ${won ? 'is-winner' : ''}"><div><strong>${Utils.esc(Stats.teamLabel(t.members || []))}</strong><small>${won ? 'Gagnants' : 'Adversaires'}</small></div><div><strong>${Number(g.finalScores?.[i]) || 0}</strong><small>score final</small></div><div><strong>${own.length}</strong><small>contrats</small></div><div><strong>${successes}/${own.length-successes}</strong><small>R/P</small></div><div><strong class="${net >= 0 ? 'stats-net-positive' : 'stats-net-negative'}">${Utils.signed(net)}</strong><small>impact net</small></div></div>`;
        }).join('');

        const contractRows = gc.length ? gc.map((c,idx) => {
          const awardedTeam = Number.isInteger(c.awardedTeamIdx) ? g.teams?.[c.awardedTeamIdx] : null;
          const teamLabel = awardedTeam ? Stats.teamLabel(awardedTeam.members || []) : 'N/D';
          const pos = Number(c.bidPosition);
          const posLabel = Number.isInteger(pos) ? `${pos}${pos===1?'er':'e'} à parler` : 'position N/D';
          return `<div class="stats-game-contract-row">
            <div class="stats-game-contract-num">${idx+1}</div>
            <div class="stats-game-contract-main"><strong>${Utils.esc(c.player || 'Preneur N/D')} · ${Utils.esc(Stats.contractDisplayLabel(c.contract))}</strong><small>${Utils.esc(Utils.formatDate(c.date))} · ${Utils.esc(posLabel)}${c.openingBidder ? ` · ouvre : ${Utils.esc(c.openingBidder)}` : ''}</small></div>
            <div class="stats-game-contract-value"><strong>${Number(c.contractPoints)||0}</strong><small>valeur</small></div>
            <div class="stats-game-contract-result ${c.success ? 'is-success' : 'is-fail'}"><strong>${c.success ? 'Réussi' : 'Perdu'}</strong><small>+${Number(c.awardedPoints)||0} à ${Utils.esc(teamLabel)}</small></div>
            <div class="stats-game-contract-net ${Number(c.netImpact)>=0 ? 'stats-net-positive' : 'stats-net-negative'}">${Utils.signed(Number(c.netImpact)||0)}</div>
          </div>`;
        }).join('') : `<div class="empty-state-text">Aucun contrat avec preneur identifié pour cette partie.</div>`;

        const seriesLabel = g.seriesGameNumber ? `Partie ${g.seriesGameNumber}` : 'Partie';
        return `<details class="stats-game-detail">
          <summary>
            <div class="stats-game-summary-main"><strong>${Utils.esc(Utils.formatDate(g.date))}</strong><small>${Utils.esc(seriesLabel)} · ${Utils.esc(scoreText(g))}</small></div>
            <div class="stats-game-summary-winner"><span>🏆 ${Utils.esc(winner ? Stats.teamLabel(winner.members || []) : 'Gagnant N/D')}</span><small>${gc.length} contrat(s) · ${Stats.pct(successCount,gc.length).toFixed(1)} % réussis</small></div>
          </summary>
          <div class="stats-game-kpis">
            <div><span>Contrats</span><strong>${gc.length}</strong><small>${successCount} R · ${failedCount} P</small></div>
            <div><span>Réussite</span><strong>${Stats.pct(successCount,gc.length).toFixed(1)} %</strong><small>tous preneurs</small></div>
            <div><span>Valeur moyenne</span><strong>${Math.round(avgValue)} pts</strong><small>contrats tentés</small></div>
            <div><span>Plus gros contrat</span><strong>${biggest ? Utils.esc(Stats.contractDisplayLabel(biggest.contract)) : 'N/D'}</strong><small>${biggest ? `${Number(biggest.contractPoints)||0} pts · ${Utils.esc(biggest.player)}` : ''}</small></div>
            <div><span>Durée</span><strong>${Number(g.durationMs)>0 ? Utils.formatDuration(g.durationMs) : 'N/D'}</strong><small>${Utils.esc(seriesLabel)}</small></div>
            <div><span>Score final</span><strong>${Utils.esc((g.finalScores || []).map(n=>Number(n)||0).join(' - '))}</strong><small>${winner ? `victoire ${Utils.esc(Stats.teamLabel(winner.members || []))}` : ''}</small></div>
          </div>
          <div class="stats-game-subtitle">Équipes</div><div class="stats-game-team-list">${teamRows}</div>
          <div class="stats-game-subtitle">Joueurs</div>
          <div class="stats-game-player-table"><div class="stats-game-player-head"><span>Joueur</span><span>Pris</span><span>R/P</span><span>%</span><span>Net</span><span>Impact</span></div>${playerRows}</div>
          <div class="stats-game-subtitle">Tous les contrats, dans l'ordre</div><div class="stats-game-contract-list">${contractRows}</div>
        </details>`;
      };

      if (!historyAvailable) {
        gameHistoryEl.innerHTML = `<div class="empty-state-text">L'historique détaillé est disponible pour le 500 en équipes.</div>`;
      } else if (!historyGames.length) {
        gameHistoryEl.innerHTML = `<div class="empty-state-text">Aucune partie de 500 en équipes ne correspond aux filtres.</div>`;
      } else {
        gameHistoryEl.innerHTML = `<div class="stats-game-history-note">${historyGames.length} partie(s). Ouvre une partie pour voir ses équipes, les 4 joueurs, les statistiques propres à cette partie et tous les contrats dans l'ordre.</div>${historyGames.map(renderGame).join('')}`;
      }
    }

    // Puces de jeu et statistiques unifiées des autres jeux.
    const chipKey = UI._statsGameKey || 'all';
    UI.renderStatsGameChips();
    const isUnified = Object.prototype.hasOwnProperty.call(UnifiedStats.DEFS, chipKey);
    const unifiedCard = document.getElementById('stats-unified-card');
    if (unifiedCard) unifiedCard.style.display = isUnified ? '' : 'none';
    const fiveHundredOnly = ['.stats-impact-ranking-card', '.stats-strengths-card', '.stats-advanced-card', '.stats-game-history-card'];
    fiveHundredOnly.forEach(sel => { const c = document.querySelector(sel); if (c) c.style.display = isUnified ? 'none' : ''; });
    const teamCard = document.getElementById('stats-team-results')?.closest('.card');
    if (teamCard) teamCard.style.display = isUnified ? 'none' : '';
    if (isUnified) {
      UnifiedStats.render({
        gameKey: chipKey,
        records,
        gamesById: new Map(games.map(g => [g.id, g])),
        minGames,
        playerFilter,
      });
    }
  },

  /* ─── Historique ─── */
  async render_history() {
    if (!State.currentGame) return;
    const game = State.currentGame;
    const el   = document.getElementById('history-list');
    const titleEl = document.getElementById('history-screen-title');

    // Pour le 500 en équipes, le bouton Historique sert maintenant d'historique
    // de série : tous les contrats joués dans toutes les parties de la série,
    // ainsi que les ajustements manuels et parties nulles qui ont affecté le score.
    if (game.type === 'fiveHundred' && (game.mode || 'teams') === 'teams') {
      if (titleEl) titleEl.textContent = '📋 Historique de la série';
      el.innerHTML = UI.fhSeriesHistoryHtml();
      return;
    }

    if (titleEl) titleEl.textContent = game.type === 'fiveHundred' ? '📋 Historique de la partie' : '📋 Historique';
    const entries = [...game.history].reverse();
    if (!entries.length) {
      el.innerHTML = `<div class="empty-state">
        <div class="empty-state-icon">📋</div>
        <div class="empty-state-text">Aucune action enregistrée</div>
      </div>`;
      return;
    }

    el.innerHTML = entries.map(e => {
      if (e.kind === 'timer') {
        const label = e.scope === 'set'
          ? `⏱ Partie ${e.seriesGameNumber || ''}`.trim()
          : '⏱ Temps de partie';
        const suffix = e.interrupted ? ' · interrompue' : '';
        return `
          <div class="history-entry history-timer-entry">
            <div class="history-header">
              <span class="history-player">${label}${suffix}</span>
              <span class="history-time">${Utils.formatDate(e.endedAt || e.timestamp)}</span>
            </div>
            <div class="history-detail"><strong>${Utils.formatDuration(e.durationMs)}</strong> · début ${Utils.formatDate(e.startedAt)} · fin ${Utils.formatDate(e.endedAt || e.timestamp)}</div>
          </div>
        `;
      }
      if (game.type === 'hearts') {
        return `
          <div class="history-round-marker">— Round ${e.round} · ${e.sweepBy ? `Contrôle de ${Utils.esc(e.sweepBy)}` : `Total ${e.total} pts`} —</div>
          ${e.scores.map(s => `
            <div class="history-entry">
              <div class="history-header">
                <span class="history-player">${Utils.esc(s.player)}</span>
                <span class="history-time">R${e.round}</span>
              </div>
              <div class="history-detail">
                ${s.oldValue} <span class="${s.delta >= 0 ? 'history-delta-pos' : 'history-delta-neg'}">${Utils.signed(s.delta)}</span> → ${s.newValue}
              </div>
            </div>
          `).join('')}
        `;
      } else if (game.type === 'fiveHundred') {
        if (e.kind === 'individualRound') {
          const perTrick = e.success || e.pointsPerOpposingTrick === null ? '' : ` · bassin ${e.opponentPointsPool ?? '?'} pts · ${e.pointsPerOpposingTrick} pts/levée`;
          const scoreLines = e.scores.map(sc => {
            const trickText = sc.tricks === null || sc.tricks === undefined ? '' : `${sc.tricks} levée(s), `;
            return `<div class="history-detail">${Utils.esc(sc.player)} : ${trickText}${Utils.signed(sc.delta)} pts → ${sc.newValue}</div>`;
          }).join('');
          return `
            <div class="history-entry">
              <div class="history-header">
                <span class="history-player">${Utils.esc(e.bidder)} · ${e.contract}</span>
                <span class="history-time">${Utils.formatDate(e.timestamp)}</span>
              </div>
              <div class="history-detail">${e.success ? '✅ Contrat réussi' : '❌ Contrat chuté'}${perTrick}</div>
              ${scoreLines}
              ${e.nextBidder ? `<div class="history-detail">Prochaine mise : ${Utils.esc(e.nextBidder)}${e.nextBidderSeat ? ` · ${Utils.esc(e.nextBidderSeat)}` : ''}</div>` : ''}
            </div>
          `;
        }
        if (e.kind === 'nullDeal') {
          const blockText = e.appliedPoints > 0
            ? `+${e.appliedPoints} points ${Games.fiveHundred.nullDealTarget(game)}`
            : `0 point ajouté${e.blockedBy?.length ? ` (seuil 1000 : ${Utils.esc(e.blockedBy.join(' / '))})` : ''}`;
          return `
            <div class="history-entry">
              <div class="history-header">
                <span class="history-player">Partie nulle</span>
                <span class="history-time">${Utils.formatDate(e.timestamp)}</span>
              </div>
              <div class="history-detail">${blockText}</div>
              ${e.nextBidder ? `<div class="history-detail">Prochaine mise : ${Utils.esc(e.nextBidder)}</div>` : ''}
            </div>
          `;
        }
        if (e.kind === 'manual') {
          return `
            <div class="history-entry">
              <div class="history-header">
                <span class="history-player">${Utils.esc(e.player || e.team || '')} · Ajustement manuel</span>
                <span class="history-time">${Utils.formatDate(e.timestamp)}</span>
              </div>
              <div class="history-detail">${e.oldValue} <span class="${e.delta >= 0 ? 'history-delta-pos' : 'history-delta-neg'}">${Utils.signed(e.delta)}</span> → ${e.newValue}</div>
            </div>
          `;
        }
        const contractLabel = Games.fiveHundred.contractLabel(e.contract);
        const awardedPoints = e.awardedPoints ?? e.delta ?? e.points ?? 0;
        const ruleText = e.lossRule === 'partie-half'
          ? ' · pénalité 50 %'
          : (e.lossRule === 'mulot-supreme-500' ? ' · pénalité Mulot Suprême 500'
            : ((e.lossRule === 'gros-mulot-330' || e.lossRule === 'gros-mulot-320' || e.lossRule === 'gros-mulot-440') ? ` · pénalité Gros Mulot ${e.lossRule === 'gros-mulot-440' ? '440' : (e.lossRule === 'gros-mulot-320' ? '320' : '330')}`
            : (e.lossRule === 'mulot-225' ? ' · pénalité Mulot 225'
            : (e.lossRule === 'mulot-230' ? ' · pénalité Mulot 230'
            : (e.lossRule === 'mulot-325' ? ' · pénalité Mulot 325'
              : (e.lossRule === 'mulot-330' ? ' · pénalité Mulot 330'
                : (e.lossRule === 'mulot-250' ? ' · pénalité Mulot 250' : '')))))));
        // Compatibilité avec le premier build 2.4 qui journalisait encore une case « enchère ouverte ».
        const openText = e.openBid ? ' · enchère ouverte' : '';
        return `
          <div class="history-entry">
            <div class="history-header">
              <span class="history-player">${Utils.esc(e.bidder || e.team)} · ${contractLabel}${openText}</span>
              <span class="history-time">${Utils.formatDate(e.timestamp)}</span>
            </div>
            ${e.bidder ? `<div class="history-detail">Preneur : ${Utils.esc(e.bidder)} · équipe ${Utils.esc(e.team)}</div>` : ''}
            <div class="history-detail">${e.directAward ? '✅ Points accordés' : (e.success ? '✅ Contrat réussi' : '❌ Contrat chuté')} · ${awardedPoints} pts à ${Utils.esc(e.awardedTeam || e.team)}${ruleText}</div>
            <div class="history-detail">${Utils.esc(e.awardedTeam || e.team)} : ${e.oldValue} +${e.delta} → ${e.newValue}</div>
            ${e.seriesGameNumber ? `<div class="history-detail">Partie ${e.seriesGameNumber} de la série</div>` : ''}
            ${e.nextBidder ? `<div class="history-detail">Prochaine mise : ${Utils.esc(e.nextBidder)}</div>` : ''}
          </div>
        `;
      } else {
        return `
          <div class="history-entry">
            <div class="history-header">
              <span class="history-player">${Utils.esc(e.player || e.team || '')}</span>
              <span class="history-time">${Utils.formatDate(e.timestamp)}</span>
            </div>
            <div class="history-detail">
              ${e.oldValue} <span class="${e.delta >= 0 ? 'history-delta-pos' : 'history-delta-neg'}">${Utils.signed(e.delta)}</span> → ${e.newValue}
            </div>
          </div>
        `;
      }
    }).join('');
  },
};

/* ================================================================
   SECTION 8 : CONTRÔLEUR UI
   ================================================================ */

const UI = {
  _magicDelta: 1,       // valeur par défaut pour +/- en Magic
  _selectedContract: null,  // contrat sélectionné en jeu de 500
  _selectedTeam: null,      // équipe/joueur sélectionné en jeu de 500
  _newFhSavedNames: [],
  _fhOpponentOrder: [],
  _fhOpponentStep: 0,
  _fhOpponentTricks: [],
  _fhAudioContext: null,
  _fhSoundReady: false,
  _fhStarterTimer: null,
  _passwordSettingsUnlocked: false,
  _fhAdjustHoldTimer: null,
  _fhAdjustHoldInterval: null,
  _fhAdjustLongPress: false,
  _fhAdjustSuppressClick: false,
  _gameTimerInterval: null,
  _statsPlayerBreakdownContext: null,

  timerLabel(game) {
    if (!game) return 'Temps';
    if (game.type === 'fiveHundred' && game.mode === 'teams') {
      return `Partie ${game.series?.gameNumber || 1}`;
    }
    return 'Temps de partie';
  },

  updateGameTimerDisplay() {
    const game = State.currentGame;
    const elapsed = GameTimer.elapsedMs(game);
    document.querySelectorAll('[data-game-timer-value]').forEach(el => {
      el.textContent = Utils.formatDuration(elapsed);
    });
    document.querySelectorAll('[data-game-timer-label]').forEach(el => {
      el.textContent = this.timerLabel(game);
    });
  },

  startGameTimerTicker() {
    clearInterval(UI._gameTimerInterval);
    this.updateGameTimerDisplay();
    UI._gameTimerInterval = setInterval(() => this.updateGameTimerDisplay(), 1000);
  },

  closeModalFromBackdrop(event) {
    if (event.target === event.currentTarget) this.closeAppModal();
  },

  closeAppModal() {
    const overlay = document.getElementById('app-modal-overlay');
    const title = document.getElementById('app-modal-title');
    const body = document.getElementById('app-modal-body');
    if (overlay) overlay.style.display = 'none';
    if (title) title.textContent = '';
    if (body) body.innerHTML = '';
  },

  openAppModal(title, bodyHtml) {
    const overlay = document.getElementById('app-modal-overlay');
    const titleEl = document.getElementById('app-modal-title');
    const bodyEl = document.getElementById('app-modal-body');
    if (!overlay || !titleEl || !bodyEl) return;
    titleEl.textContent = title;
    bodyEl.innerHTML = bodyHtml;
    overlay.style.display = 'flex';
  },

  fhContractTableHtml(interactive = false) {
    const game = State.currentGame;
    // En équipes, le 7 est une annonce seulement. Il n'est donc pas affiché comme contrat final.
    const bids = game?.mode === 'teams' ? ['8','9','10'] : ['7','8','9','10'];
    const hasOpenContracts = false;
    const suitClass = (suit) => suit === '♥' ? 'suit-heart' : suit === '♦' ? 'suit-diamond' : suit === 'NT' ? 'suit-nt' : 'suit-black';

    const contractCell = (key, labelHtml, pts, extraClass = '', failedPts = null) => {
      const failureHtml = failedPts === null
        ? ''
        : (interactive ? `<span class="contract-failure-value">échec ${failedPts}</span>` : `<small>échec : ${failedPts}</small>`);
      if (interactive) {
        const pointsHtml = failedPts === null
          ? `<small>${pts}</small>`
          : `<small class="contract-points-with-failure"><span>${pts}</span>${failureHtml}</small>`;
        return `<button class="contract-btn ${extraClass} ${UI._selectedContract === key ? 'selected' : ''}" onclick="UI.selectContract('${key}')" data-key="${key}">${labelHtml}${pointsHtml}</button>`;
      }
      return `<div class="fh-contract-value-cell ${extraClass}">${labelHtml}<strong>${pts}</strong>${failureHtml}</div>`;
    };

    const mulotHtml = game?.mode === 'teams'
      ? (interactive
        ? `<button class="contract-btn fh-mulot-contract fh-mulot-between-row ${UI._selectedContract === FIVE_HUNDRED_MULOT.key ? 'selected' : ''}" onclick="UI.selectContract('${FIVE_HUNDRED_MULOT.key}')" data-key="${FIVE_HUNDRED_MULOT.key}"><span class="contract-inline-label"><span class="bid-text">MULOT</span></span><small>225 / échec 225</small></button>`
        : `<div class="fh-contract-value-cell fh-mulot-contract fh-mulot-between-row"><span class="contract-inline-label"><span class="bid-text">MULOT</span></span><strong>225</strong><small>échec : 225</small></div>`)
      : '';

    const grosMulotHtml = game?.mode === 'teams'
      ? (interactive
        ? `<button class="contract-btn fh-gros-mulot-contract fh-mulot-between-row ${UI._selectedContract === FIVE_HUNDRED_GROS_MULOT.key ? 'selected' : ''}" onclick="UI.selectContract('${FIVE_HUNDRED_GROS_MULOT.key}')" data-key="${FIVE_HUNDRED_GROS_MULOT.key}"><span class="contract-inline-label"><span class="bid-text">GROS MULOT</span></span><small>${FIVE_HUNDRED_GROS_MULOT.points} / échec ${FIVE_HUNDRED_GROS_MULOT.failedOpponentPoints}</small></button>`
        : `<div class="fh-contract-value-cell fh-gros-mulot-contract fh-mulot-between-row"><span class="contract-inline-label"><span class="bid-text">GROS MULOT</span></span><strong>${FIVE_HUNDRED_GROS_MULOT.points}</strong><small>échec : ${FIVE_HUNDRED_GROS_MULOT.failedOpponentPoints}</small></div>`)
      : '';


    const rows = bids.map((bid) => {
      let row = '';
      if (game?.mode === 'teams' && bid === '8' && mulotHtml) row += mulotHtml;

      row += SUITS.map((suit) => {
        const key = `${bid}${suit}`;
        const pts = Games.fiveHundred.contractPoints(game, key);
        const bidLabel = bid === '10' ? '★' : bid;
        const suitLabel = suit === 'NT' ? 'S' : suit;
        const labelHtml = `<span class="contract-inline-label"><span class="bid-text">${bidLabel}</span><span class="suit-inline ${suitClass(suit)}">${suitLabel}</span></span>`;
        const failedPts = game?.mode === 'teams' && bid === '10'
          ? Games.fiveHundred.failedTeamContractPoints(game, key)
          : null;
        return contractCell(key, labelHtml, pts, bid === '10' && game?.mode === 'teams' ? 'fh-game-contract' : '', failedPts);
      }).join('');

      // Les contrats spéciaux sont placés selon leur valeur gagnante :
      // Gros Mulot 330 après les 8 (240 à 320) et avant les 9 (340 à 420).
      if (bid === '8' && grosMulotHtml) row += grosMulotHtml;
      return row;
    }).join('');

    return `
      <div class="fh-contract-table ${interactive ? 'interactive' : 'readonly'}">
        <div class="fh-contract-head"><div>♠</div><div>♣</div><div>♦</div><div>♥</div><div>S</div></div>
        <div class="fh-contract-grid">
          ${rows}
        </div>
      </div>`;
  },

  fhContractPlainLabel(contractKey) {
    if (Games.fiveHundred.isMulotContract(contractKey)) return 'Mulot';
    if (Games.fiveHundred.isGrosMulotContract(contractKey)) return 'Gros Mulot';
    if (Games.fiveHundred.isMulotSupremeContract(contractKey)) return 'Mulot Suprême';
    if (Games.fiveHundred.isOpenContract(contractKey)) return `${parseInt(contractKey, 10)} O`;
    const match = String(contractKey || '').match(/^(7|8|9|10)(♠|♣|♦|♥|NT)$/);
    if (!match) return Games.fiveHundred.contractLabel(contractKey);
    const [, bid, suit] = match;
    const bidLabel = bid === '10' ? 'Partie' : bid;
    const suitLabel = suit === 'NT' ? 'S' : suit;
    return `${bidLabel} ${suitLabel}`;
  },

  fhTeamContractKeysInDisplayOrder() {
    const suits = ['♠','♣','♦','♥','NT'];
    // Même ordre que la grille visible, classé par valeur gagnante :
    // Mulot 225, 8 (240 à 320), Gros Mulot 330, 9 (340 à 420), puis Partie (1040 à 1120).
    return [
      FIVE_HUNDRED_MULOT.key,
      ...suits.map(s => `8${s}`),
      FIVE_HUNDRED_GROS_MULOT.key,
      ...suits.map(s => `9${s}`),
      ...suits.map(s => `10${s}`),
    ];
  },

  fhContractListHtml() {
    const game = State.currentGame;
    if (!game || game.type !== 'fiveHundred') return '';

    const history = Array.isArray(game.history) ? game.history : [];
    const currentSeriesGame = game.mode === 'teams' ? (game.series?.gameNumber || 1) : null;
    const currentSetStartedAt = game.mode === 'teams' ? game.series?.currentSetStartedAt : null;
    const currentSetStartedMs = currentSetStartedAt ? new Date(currentSetStartedAt).getTime() : null;

    const entries = history.map((entry, historyIndex) => ({ entry, historyIndex })).filter(({ entry }) => {
      if (!entry) return false;

      const isContract = game.mode === 'teams'
        ? entry.kind === 'contract'
        : entry.kind === 'individualRound';
      const isManual = entry.kind === 'manual';
      const isNullDeal = entry.kind === 'nullDeal';
      if (!isContract && !isManual && !isNullDeal) return false;

      if (game.mode !== 'teams') return true;

      // Un numéro de partie explicite et positif est prioritaire.
      // Important : Number(null) vaut 0. Les anciens ajustements pouvaient donc
      // être masqués par erreur lorsqu'ils avaient seriesGameNumber à null.
      const explicitSeriesGame = Number(entry.seriesGameNumber);
      if (Number.isInteger(explicitSeriesGame) && explicitSeriesGame > 0) {
        return explicitSeriesGame === Number(currentSeriesGame);
      }

      // Compatibilité avec les ajustements et parties nulles plus anciens qui n'avaient pas encore
      // de numéro de partie : les rattacher à la partie courante par leur heure.
      if (isManual || isNullDeal) {
        if (Number.isFinite(currentSetStartedMs) && entry.timestamp) {
          const entryMs = new Date(entry.timestamp).getTime();
          return Number.isFinite(entryMs) && entryMs >= currentSetStartedMs;
        }
        // Dans une ancienne série sans marqueur temporel fiable, ne jamais masquer
        // les ajustements de la première partie.
        return Number(currentSeriesGame) === 1;
      }

      return Number(entry.seriesGameNumber || 1) === Number(currentSeriesGame);
    }).reverse();

    if (!entries.length) {
      return `<div class="fh-contract-history-empty">Aucun événement de pointage dans cette partie.</div>`;
    }

    const suitClass = (suit) => suit === '♥' ? 'suit-heart' : suit === '♦' ? 'suit-diamond' : suit === 'NT' ? 'suit-nt' : 'suit-black';
    const contractHtml = (key) => {
      if (Games.fiveHundred.isMulotContract(key)) return '<span class="fh-contract-list-special">Mulot</span>';
      if (Games.fiveHundred.isGrosMulotContract(key)) return '<span class="fh-contract-list-special">Gros Mulot</span>';
      if (Games.fiveHundred.isMulotSupremeContract(key)) return '<span class="fh-contract-list-special">Mulot Suprême</span>';
      if (Games.fiveHundred.isOpenContract(key)) {
        const bid = parseInt(key, 10);
        return `<span class="fh-contract-list-bid">${bid}</span><span class="open-contract-marker">O</span>`;
      }
      const match = String(key || '').match(/^(7|8|9|10)(♠|♣|♦|♥|NT)$/);
      if (!match) return `<span class="fh-contract-list-bid">${Utils.esc(Games.fiveHundred.contractLabel(key))}</span>`;
      const [, bid, suit] = match;
      const bidLabel = bid === '10' ? 'Partie' : bid;
      const suitLabel = suit === 'NT' ? 'S' : suit;
      return `<span class="fh-contract-list-bid">${bidLabel}</span><span class="fh-contract-list-suit ${suitClass(suit)}">${suitLabel}</span>`;
    };

    return entries.map(({ entry, historyIndex }) => {
      const timeLabel = entry.timestamp
        ? new Date(entry.timestamp).toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' })
        : '';

      if (entry.kind === 'manual') {
        const entityName = entry.player || entry.team || 'Joueur';
        const delta = Number(entry.delta) || 0;
        const oldValue = Number(entry.oldValue) || 0;
        const newValue = Number(entry.newValue) || 0;
        return `<div class="fh-contract-list-row fh-contract-history-row is-manual">
          <div class="fh-contract-history-main">
            <div class="fh-contract-history-player">${Utils.esc(entityName)}</div>
            <div class="fh-contract-list-name"><span class="fh-contract-list-manual">Ajustement manuel</span></div>
          </div>
          <div class="fh-contract-history-actions">
            <div class="fh-contract-history-result">
              <strong>${Utils.esc(Utils.signed(delta))} pts</strong>
              <span>${oldValue} → ${newValue}</span>
              ${timeLabel ? `<small>${Utils.esc(timeLabel)}</small>` : ''}
            </div>
            ${game.mode === 'teams' ? `<button class="fh-contract-edit-btn" type="button" onclick="UI.openFhManualHistoryEditModal(${historyIndex})" title="Modifier cet ajustement" aria-label="Modifier cet ajustement">✎</button>` : ''}
          </div>
        </div>`;
      }

      if (entry.kind === 'nullDeal') {
        const applied = Math.max(0, Number(entry.appliedPoints) || 0);
        const before = Array.isArray(entry.before) ? entry.before.map(v => Number(v) || 0) : [];
        const after = Array.isArray(entry.after) ? entry.after.map(v => Number(v) || 0) : [];
        const detail = applied > 0 ? `+${applied} pts ${Games.fiveHundred.nullDealTarget(game)}` : '0 point ajouté';
        const scoreDetail = before.length >= 2 && after.length >= 2
          ? `${before.join(' / ')} → ${after.join(' / ')}`
          : '';
        return `<div class="fh-contract-list-row fh-contract-history-row is-null">
          <div class="fh-contract-history-main">
            <div class="fh-contract-history-player">Partie nulle</div>
            <div class="fh-contract-list-name"><span class="fh-contract-list-manual">Pointage automatique</span></div>
          </div>
          <div class="fh-contract-history-actions">
            <div class="fh-contract-history-result">
              <strong>${Utils.esc(detail)}</strong>
              ${scoreDetail ? `<span>${Utils.esc(scoreDetail)}</span>` : ''}
              ${entry.nextBidder ? `<span>Prochaine mise : ${Utils.esc(entry.nextBidder)}</span>` : ''}
              ${timeLabel ? `<small>${Utils.esc(timeLabel)}</small>` : ''}
            </div>
            ${game.mode === 'teams' ? `<button class="fh-contract-edit-btn" type="button" onclick="UI.openFhNullDealHistoryEditModal(${historyIndex})" title="Modifier cette partie nulle" aria-label="Modifier cette partie nulle">✎</button>` : ''}
          </div>
        </div>`;
      }

      const playerName = entry.bidder || entry.player || entry.team || 'Joueur';
      const success = !!entry.success;
      const contract = entry.contract || '';
      const contractPoints = Number(entry.points ?? entry.contractPoints ?? Games.fiveHundred.contractPoints(game, contract)) || 0;

      let pointsText = `${contractPoints} pts`;
      let winnerText = '';
      if (game.mode === 'teams') {
        const awarded = Number(entry.awardedPoints ?? entry.delta) || 0;
        const awardedTeamIdx = Number.isInteger(entry.awardedTeamIdx)
          ? entry.awardedTeamIdx
          : (success ? entry.biddingTeamIdx : (entry.biddingTeamIdx === 0 ? 1 : 0));
        const winnerName = entry.awardedTeam || game.teams?.[awardedTeamIdx]?.name || '';
        pointsText = `+${awarded} pts`;
        winnerText = winnerName ? `Gagnant : ${winnerName}` : '';
      } else if (!success) {
        const pool = Number(entry.opponentPointsPool) || 0;
        pointsText = pool > 0 ? (game.players?.length === 2 ? `+${pool} pts` : `${pool} pts répartis`) : `${contractPoints} pts`;
      }

      return `<div class="fh-contract-list-row fh-contract-history-row ${success ? 'is-success' : 'is-fail'}">
        <div class="fh-contract-history-main">
          <div class="fh-contract-history-player">${Utils.esc(playerName)}</div>
          <div class="fh-contract-list-name">${contractHtml(contract)}</div>
        </div>
        <div class="fh-contract-history-actions">
          <div class="fh-contract-history-result">
            <strong>${success ? '✓ Réussi' : '✕ Chuté'}</strong>
            ${winnerText ? `<span>${Utils.esc(winnerText)}</span>` : ''}
            <span>${Utils.esc(pointsText)}</span>
            ${timeLabel ? `<small>${Utils.esc(timeLabel)}</small>` : ''}
          </div>
          ${game.mode === 'teams' ? `<button class="fh-contract-edit-btn" type="button" onclick="UI.openFhContractEditModal(${historyIndex})" title="Modifier ce contrat" aria-label="Modifier ce contrat">✎</button>` : ''}
        </div>
      </div>`;
    }).join('');
  },

  /** Historique compact de toute la série 500, de la partie la plus récente à la plus ancienne. */
  fhSeriesHistoryHtml() {
    const game = State.currentGame;
    if (!game || game.type !== 'fiveHundred' || (game.mode || 'teams') !== 'teams') return '';

    const history = Array.isArray(game.history) ? game.history : [];
    const relevant = history.map((entry, historyIndex) => ({ entry, historyIndex })).filter(({ entry }) => {
      return !!entry && (entry.kind === 'contract' || entry.kind === 'manual' || entry.kind === 'nullDeal');
    });

    if (!relevant.length) {
      return `<div class="empty-state">
        <div class="empty-state-icon">📋</div>
        <div class="empty-state-text">Aucun contrat joué dans cette série.</div>
      </div>`;
    }

    const suitClass = (suit) => suit === '♥' ? 'suit-heart' : suit === '♦' ? 'suit-diamond' : suit === 'NT' ? 'suit-nt' : 'suit-black';
    const contractHtml = (key) => {
      if (Games.fiveHundred.isMulotContract(key)) return '<span class="fh-contract-list-special">Mulot</span>';
      if (Games.fiveHundred.isGrosMulotContract(key)) return '<span class="fh-contract-list-special">Gros Mulot</span>';
      if (Games.fiveHundred.isMulotSupremeContract(key)) return '<span class="fh-contract-list-special">Mulot Suprême</span>';
      if (Games.fiveHundred.isOpenContract(key)) {
        const bid = parseInt(key, 10);
        return `<span class="fh-contract-list-bid">${bid}</span><span class="open-contract-marker">O</span>`;
      }
      const match = String(key || '').match(/^(7|8|9|10)(♠|♣|♦|♥|NT)$/);
      if (!match) return `<span class="fh-contract-list-bid">${Utils.esc(Games.fiveHundred.contractLabel(key))}</span>`;
      const [, bid, suit] = match;
      const bidLabel = bid === '10' ? 'Partie' : bid;
      const suitLabel = suit === 'NT' ? 'S' : suit;
      return `<span class="fh-contract-list-bid">${bidLabel}</span><span class="fh-contract-list-suit ${suitClass(suit)}">${suitLabel}</span>`;
    };

    // Les nouvelles entrées portent toutes seriesGameNumber. Pour les anciennes données,
    // une entrée sans numéro est rattachée à la première partie afin de ne rien masquer.
    const gameNumberFor = (entry) => {
      const n = Number(entry?.seriesGameNumber);
      return Number.isFinite(n) && n > 0 ? n : 1;
    };

    const groups = new Map();
    relevant.forEach((item) => {
      const n = gameNumberFor(item.entry);
      if (!groups.has(n)) groups.set(n, []);
      groups.get(n).push(item);
    });

    const contractCount = relevant.filter(({ entry }) => entry.kind === 'contract').length;
    const manualCount = relevant.filter(({ entry }) => entry.kind === 'manual').length;
    const nullCount = relevant.filter(({ entry }) => entry.kind === 'nullDeal').length;
    const series = Games.fiveHundred.ensureSeries(game);
    const scoreSeries = `${Number(series?.wins?.[0]) || 0}-${Number(series?.wins?.[1]) || 0}`;

    const summary = `<div class="fh-series-history-summary">
      <strong>${contractCount} contrat${contractCount === 1 ? '' : 's'}</strong>
      <span>Série ${Utils.esc(scoreSeries)}</span>
      ${manualCount ? `<span>${manualCount} ajustement${manualCount === 1 ? '' : 's'}</span>` : ''}
      ${nullCount ? `<span>${nullCount} partie${nullCount === 1 ? '' : 's'} nulle${nullCount === 1 ? '' : 's'}</span>` : ''}
    </div>`;

    const renderRow = ({ entry }) => {
      const timeLabel = entry.timestamp
        ? new Date(entry.timestamp).toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' })
        : '';

      if (entry.kind === 'manual') {
        const entityName = entry.player || entry.team || 'Équipe';
        const delta = Number(entry.delta) || 0;
        const oldValue = Number(entry.oldValue) || 0;
        const newValue = Number(entry.newValue) || 0;
        return `<div class="fh-contract-list-row fh-contract-history-row is-manual">
          <div class="fh-contract-history-main">
            <div class="fh-contract-history-player">${Utils.esc(entityName)}</div>
            <div class="fh-contract-list-name"><span class="fh-contract-list-manual">Ajustement manuel</span></div>
          </div>
          <div class="fh-contract-history-result">
            <strong>${Utils.esc(Utils.signed(delta))} pts</strong>
            <span>${oldValue} → ${newValue}</span>
            ${timeLabel ? `<small>${Utils.esc(timeLabel)}</small>` : ''}
          </div>
        </div>`;
      }

      if (entry.kind === 'nullDeal') {
        const applied = Math.max(0, Number(entry.appliedPoints) || 0);
        const detail = applied > 0 ? `+${applied} pts aux deux équipes` : '0 point ajouté';
        return `<div class="fh-contract-list-row fh-contract-history-row is-null">
          <div class="fh-contract-history-main">
            <div class="fh-contract-history-player">Partie nulle</div>
            <div class="fh-contract-list-name"><span class="fh-contract-list-manual">Donne sans contrat</span></div>
          </div>
          <div class="fh-contract-history-result">
            <strong>${Utils.esc(detail)}</strong>
            ${entry.nextBidder ? `<span>Prochaine mise : ${Utils.esc(entry.nextBidder)}</span>` : ''}
            ${timeLabel ? `<small>${Utils.esc(timeLabel)}</small>` : ''}
          </div>
        </div>`;
      }

      const success = !!entry.success;
      const contract = entry.contract || '';
      const playerName = entry.bidder || entry.player || entry.team || 'Preneur N/D';
      const awarded = Number(entry.awardedPoints ?? entry.delta) || 0;
      const awardedTeamIdx = Number.isInteger(entry.awardedTeamIdx)
        ? entry.awardedTeamIdx
        : (success ? entry.biddingTeamIdx : (entry.biddingTeamIdx === 0 ? 1 : 0));
      const winnerName = entry.awardedTeam || game.teams?.[awardedTeamIdx]?.name || '';

      return `<div class="fh-contract-list-row fh-contract-history-row ${success ? 'is-success' : 'is-fail'}">
        <div class="fh-contract-history-main">
          <div class="fh-contract-history-player">${Utils.esc(playerName)}</div>
          <div class="fh-contract-list-name">${contractHtml(contract)}</div>
        </div>
        <div class="fh-contract-history-result">
          <strong>${success ? '✓ Réussi' : '✕ Chuté'}</strong>
          ${winnerName ? `<span>Gagnant : ${Utils.esc(winnerName)}</span>` : ''}
          <span>+${awarded} pts</span>
          ${timeLabel ? `<small>${Utils.esc(timeLabel)}</small>` : ''}
        </div>
      </div>`;
    };

    const groupHtml = [...groups.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([gameNumber, items]) => {
        const completed = (series?.games || []).find(g => Number(g.gameNumber) === Number(gameNumber));
        let meta = '';
        if (completed) {
          const winner = completed.winnerTeamName || game.teams?.[completed.winnerTeamIdx]?.name || '';
          const scores = Array.isArray(completed.finalScores) ? completed.finalScores.map(n => Number(n) || 0).join(' - ') : '';
          meta = [winner ? `🏆 ${winner}` : '', scores ? `Score ${scores}` : ''].filter(Boolean).join(' · ');
        } else if (Number(gameNumber) === Number(series?.gameNumber || 1) && !series?.finished) {
          meta = 'En cours';
        }

        const rows = [...items].reverse().map(renderRow).join('');
        const onlyContracts = items.filter(({ entry }) => entry.kind === 'contract').length;
        return `<section class="fh-series-history-game">
          <div class="fh-series-history-game-head">
            <div><strong>Partie ${gameNumber}</strong><span>${onlyContracts} contrat${onlyContracts === 1 ? '' : 's'}</span></div>
            ${meta ? `<small>${Utils.esc(meta)}</small>` : ''}
          </div>
          <div class="fh-contract-list">${rows}</div>
        </section>`;
      }).join('');

    return `${summary}${groupHtml}`;
  },

  recalculateCurrentTeamSetScores() {
    const game = State.currentGame;
    if (!game || game.type !== 'fiveHundred' || game.mode !== 'teams') return;
    Games.fiveHundred.ensureSeries(game);
    const currentSeriesGame = Number(game.series?.gameNumber || 1);
    game.teams.forEach(team => { team.score = 0; });

    (game.history || []).forEach((entry) => {
      if (!entry) return;
      const entryGame = Number(entry.seriesGameNumber || 1);
      if (entryGame !== currentSeriesGame) return;

      if (entry.kind === 'contract') {
        const awardedTeamIdx = Number.isInteger(entry.awardedTeamIdx)
          ? entry.awardedTeamIdx
          : (entry.success ? entry.biddingTeamIdx : (entry.biddingTeamIdx === 0 ? 1 : 0));
        const team = game.teams?.[awardedTeamIdx];
        if (!team) return;
        const awardedPoints = Number(entry.awardedPoints ?? entry.delta) || 0;
        const oldValue = Number(team.score) || 0;
        team.score = Math.max(0, oldValue + awardedPoints);
        entry.awardedTeamIdx = awardedTeamIdx;
        entry.awardedTeam = team.name;
        entry.oldValue = oldValue;
        entry.delta = team.score - oldValue;
        entry.newValue = team.score;
        return;
      }

      if (entry.kind === 'manual') {
        let entityIdx = Number.isInteger(entry.entityIdx) ? entry.entityIdx : -1;
        if (entityIdx < 0 || !game.teams?.[entityIdx]) {
          entityIdx = game.teams.findIndex(team => team.name === entry.team);
        }
        const team = game.teams?.[entityIdx];
        if (!team) return;
        const requestedDelta = Number(entry.requestedDelta ?? entry.delta) || 0;
        const oldValue = Number(team.score) || 0;
        team.score = Math.max(0, oldValue + requestedDelta);
        entry.entityIdx = entityIdx;
        entry.team = team.name;
        entry.requestedDelta = requestedDelta;
        entry.oldValue = oldValue;
        entry.delta = team.score - oldValue;
        entry.newValue = team.score;
        return;
      }

      if (entry.kind === 'nullDeal') {
        const configuredPoints = Math.max(0, Number(entry.configuredPoints ?? entry.appliedPoints) || 0);
        entry.before = game.teams.map(team => Number(team.score) || 0);
        const blockedTeams = game.teams.filter(team => (Number(team.score) || 0) + configuredPoints >= 1000);
        const appliedPoints = blockedTeams.length ? 0 : configuredPoints;
        if (appliedPoints > 0) {
          game.teams.forEach(team => { team.score = Math.max(0, (Number(team.score) || 0) + appliedPoints); });
        }
        entry.configuredPoints = configuredPoints;
        entry.appliedPoints = appliedPoints;
        entry.blockedBy = blockedTeams.map(team => team.name);
        entry.after = game.teams.map(team => Number(team.score) || 0);
      }
    });
  },

  openFhManualHistoryEditModal(historyIndex) {
    const game = State.currentGame;
    if (!game || game.type !== 'fiveHundred' || game.mode !== 'teams') return;
    const entry = game.history?.[historyIndex];
    if (!entry || entry.kind !== 'manual') return;

    let entityIdx = Number.isInteger(entry.entityIdx) ? entry.entityIdx : game.teams.findIndex(team => team.name === entry.team);
    if (entityIdx < 0 || !game.teams?.[entityIdx]) entityIdx = 0;
    const requestedDelta = Number(entry.requestedDelta ?? entry.delta) || 0;
    const direction = requestedDelta < 0 ? -1 : 1;
    const magnitude = Math.abs(requestedDelta);
    const entityOptions = game.teams.map((team, idx) => `<option value="${idx}" ${idx === entityIdx ? 'selected' : ''}>${Utils.esc(team.name)}</option>`).join('');

    const html = `
      <div class="setting-sub" style="margin-bottom:12px">Corrigez l’équipe, le sens et la valeur de cet ajustement. Tous les événements suivants de la partie seront recalculés.</div>
      <div class="form-group">
        <label class="form-label">Équipe</label>
        <select class="form-select" id="fh-edit-manual-entity">${entityOptions}</select>
      </div>
      <div class="form-group">
        <label class="form-label">Type d’ajustement</label>
        <select class="form-select" id="fh-edit-manual-direction">
          <option value="1" ${direction > 0 ? 'selected' : ''}>+ Ajouter</option>
          <option value="-1" ${direction < 0 ? 'selected' : ''}>− Retirer</option>
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">Points</label>
        <input class="form-input" id="fh-edit-manual-points" type="number" min="0" step="50" value="${magnitude}">
      </div>
      <button class="btn btn-primary" onclick="UI.saveFhManualHistoryEdit(${historyIndex})">✓ Enregistrer la correction</button>
    `;
    this.openAppModal('Modifier l’ajustement', html);
  },

  async saveFhManualHistoryEdit(historyIndex) {
    const game = State.currentGame;
    if (!game || game.type !== 'fiveHundred' || game.mode !== 'teams') return;
    const entry = game.history?.[historyIndex];
    if (!entry || entry.kind !== 'manual') return;

    const entityIdx = parseInt(document.getElementById('fh-edit-manual-entity')?.value ?? '-1', 10);
    const direction = parseInt(document.getElementById('fh-edit-manual-direction')?.value ?? '1', 10) < 0 ? -1 : 1;
    const points = Math.max(0, parseInt(document.getElementById('fh-edit-manual-points')?.value ?? '0', 10) || 0);
    if (!game.teams?.[entityIdx]) {
      Utils.toast('Correction invalide', 'error');
      return;
    }

    if (await this.fhManualAdjustPasswordRequired()) {
      const authorized = await Security.require('manualAdjust', 'Mot de passe requis pour modifier cet ajustement :');
      if (!authorized) return;
    }

    entry.entityIdx = entityIdx;
    entry.team = game.teams[entityIdx].name;
    entry.player = undefined;
    entry.requestedDelta = points * direction;
    entry.editedAt = new Date().toISOString();
    entry.edited = true;

    this.recalculateCurrentTeamSetScores();
    game.updatedAt = new Date().toISOString();
    await DB.save('games', game);

    this.closeAppModal();
    Screens.render_five_hundred();
    Utils.toast(`Ajustement corrigé : ${game.teams[entityIdx].name} ${Utils.signed(entry.delta)} pts`, 'success', 4200);
  },

  openFhNullDealHistoryEditModal(historyIndex) {
    const game = State.currentGame;
    if (!game || game.type !== 'fiveHundred' || game.mode !== 'teams') return;
    const entry = game.history?.[historyIndex];
    if (!entry || entry.kind !== 'nullDeal') return;

    const configuredPoints = Math.max(0, Number(entry.configuredPoints ?? entry.appliedPoints) || 0);
    const html = `
      <div class="setting-sub" style="margin-bottom:12px">Corrigez la valeur de cette partie nulle. Le score est recalculé dans l’ordre chronologique et la règle empêchant une victoire immédiate par partie nulle demeure appliquée.</div>
      <div class="form-group">
        <label class="form-label">Points aux deux équipes</label>
        <input class="form-input" id="fh-edit-null-points" type="number" min="0" step="50" value="${configuredPoints}">
      </div>
      <button class="btn btn-primary" onclick="UI.saveFhNullDealHistoryEdit(${historyIndex})">✓ Enregistrer la correction</button>
    `;
    this.openAppModal('Modifier la partie nulle', html);
  },

  async saveFhNullDealHistoryEdit(historyIndex) {
    const game = State.currentGame;
    if (!game || game.type !== 'fiveHundred' || game.mode !== 'teams') return;
    const entry = game.history?.[historyIndex];
    if (!entry || entry.kind !== 'nullDeal') return;

    const points = Math.max(0, parseInt(document.getElementById('fh-edit-null-points')?.value ?? '0', 10) || 0);
    const authorized = await Security.require('manualAdjust', 'Mot de passe requis pour modifier cette partie nulle :');
    if (!authorized) return;

    entry.configuredPoints = points;
    entry.editedAt = new Date().toISOString();
    entry.edited = true;

    this.recalculateCurrentTeamSetScores();
    game.updatedAt = new Date().toISOString();
    await DB.save('games', game);

    this.closeAppModal();
    Screens.render_five_hundred();
    const applied = Math.max(0, Number(entry.appliedPoints) || 0);
    Utils.toast(applied > 0 ? `Partie nulle corrigée : +${applied} pts aux deux équipes` : 'Partie nulle corrigée : 0 point ajouté', 'success', 4200);
  },

  openFhContractEditModal(historyIndex) {
    const game = State.currentGame;
    if (!game || game.type !== 'fiveHundred' || game.mode !== 'teams') return;
    const entry = game.history?.[historyIndex];
    if (!entry || entry.kind !== 'contract') return;

    const seats = Games.fiveHundred.ensureTableSetup(game);
    let bidderSeatIdx = Number.isInteger(entry.bidderSeatIdx) ? entry.bidderSeatIdx : seats.findIndex(p => p.name === entry.bidder);
    if (bidderSeatIdx < 0) bidderSeatIdx = 0;
    const bidderTeamIdx = seats[bidderSeatIdx]?.teamIdx ?? 0;
    const winnerTeamIdx = Number.isInteger(entry.awardedTeamIdx)
      ? entry.awardedTeamIdx
      : (entry.success ? bidderTeamIdx : (bidderTeamIdx === 0 ? 1 : 0));

    const contractOptions = this.fhTeamContractKeysInDisplayOrder().map((key) => {
      const selected = key === entry.contract ? 'selected' : '';
      const points = Games.fiveHundred.contractPoints(game, key);
      return `<option value="${Utils.esc(key)}" ${selected}>${Utils.esc(this.fhContractPlainLabel(key))} · ${points} pts</option>`;
    }).join('');

    const bidderOptions = seats.map((player, idx) => `<option value="${idx}" ${idx === bidderSeatIdx ? 'selected' : ''}>${Utils.esc(player.name)} · ${Utils.esc(game.teams[player.teamIdx]?.name || '')}</option>`).join('');
    const winnerOptions = game.teams.map((team, idx) => `<option value="${idx}" ${idx === winnerTeamIdx ? 'selected' : ''}>${Utils.esc(team.name)}</option>`).join('');

    const html = `
      <div class="setting-sub" style="margin-bottom:12px">Corrigez le contrat, le joueur qui l'a pris et l'équipe gagnante. Le score de la partie courante sera recalculé à partir de l'historique.</div>
      <div class="form-group">
        <label class="form-label">Contrat</label>
        <select class="form-select" id="fh-edit-contract">${contractOptions}</select>
      </div>
      <div class="form-group">
        <label class="form-label">Joueur qui a pris le contrat</label>
        <select class="form-select" id="fh-edit-bidder">${bidderOptions}</select>
      </div>
      <div class="form-group">
        <label class="form-label">Équipe gagnante</label>
        <select class="form-select" id="fh-edit-winner">${winnerOptions}</select>
      </div>
      <button class="btn btn-primary" onclick="UI.saveFhContractEdit(${historyIndex})">✓ Enregistrer la correction</button>
    `;
    this.openAppModal('Modifier le contrat', html);
  },

  async saveFhContractEdit(historyIndex) {
    const game = State.currentGame;
    if (!game || game.type !== 'fiveHundred' || game.mode !== 'teams') return;
    const entry = game.history?.[historyIndex];
    if (!entry || entry.kind !== 'contract') return;

    const contractKey = document.getElementById('fh-edit-contract')?.value;
    const bidderSeatIdx = parseInt(document.getElementById('fh-edit-bidder')?.value ?? '-1', 10);
    const winnerTeamIdx = parseInt(document.getElementById('fh-edit-winner')?.value ?? '-1', 10);
    const seats = Games.fiveHundred.ensureTableSetup(game);
    const bidder = seats[bidderSeatIdx];
    if (!contractKey || !bidder || !game.teams?.[winnerTeamIdx]) {
      Utils.toast('Correction invalide', 'error');
      return;
    }

    const authorized = await Security.require('manualAdjust', 'Mot de passe requis pour modifier un contrat :');
    if (!authorized) return;

    const biddingTeamIdx = bidder.teamIdx;
    const success = winnerTeamIdx === biddingTeamIdx;
    const contractPoints = Games.fiveHundred.contractPoints(game, contractKey);
    const awardedPoints = success
      ? contractPoints
      : Games.fiveHundred.failedTeamContractPoints(game, contractKey);
    const openingBidderSeatIdx = Number.isInteger(entry.openingBidderSeatIdx) ? entry.openingBidderSeatIdx : 0;
    const bidPosition = ((bidderSeatIdx - openingBidderSeatIdx + seats.length) % seats.length) + 1;

    entry.contract = contractKey;
    entry.points = contractPoints;
    entry.bidder = bidder.name;
    entry.bidderSeatIdx = bidderSeatIdx;
    entry.bidderTeamIdx = biddingTeamIdx;
    entry.biddingTeamIdx = biddingTeamIdx;
    entry.team = game.teams[biddingTeamIdx].name;
    entry.bidPosition = bidPosition;
    entry.success = success;
    entry.awardedTeamIdx = winnerTeamIdx;
    entry.awardedTeam = game.teams[winnerTeamIdx].name;
    entry.awardedPoints = awardedPoints;
    entry.lossRule = success ? null : (Games.fiveHundred.isMulotContract(contractKey)
      ? 'mulot-225'
      : (Games.fiveHundred.isGrosMulotContract(contractKey)
        ? 'gros-mulot-330'
        : (Games.fiveHundred.isMulotSupremeContract(contractKey)
          ? 'mulot-supreme-500'
          : (Games.fiveHundred.isGameContract(contractKey) ? 'partie-half' : 'full'))));
    entry.editedAt = new Date().toISOString();
    entry.edited = true;

    this.recalculateCurrentTeamSetScores();
    game.updatedAt = new Date().toISOString();
    await DB.save('games', game);

    this.closeAppModal();
    Screens.render_five_hundred();
    Utils.toast(`Contrat corrigé : ${this.fhContractPlainLabel(contractKey)} · ${game.teams[winnerTeamIdx].name}`, 'success', 4200);
  },

  openFhInfoModal() {
    const game = State.currentGame;
    if (!game || game.type !== 'fiveHundred') return;
    const seats = Games.fiveHundred.ensureTableSetup(game);
    const next = Games.fiveHundred.nextBidder(game);
    const teamsBlock = game.mode === 'teams'
      ? `<div class="fh-info-group"><div class="card-title">Équipes</div>${game.teams.map((team, teamIdx) => `<div class="setting-sub"><strong>${Utils.esc(team.name)}</strong> : ${seats.filter(p => p.teamIdx === teamIdx).map(p => Utils.esc(p.name)).join(' + ')}</div>`).join('')}</div>`
      : '';
    const html = `
      <div class="fh-info-group">
        <div class="card-title">Ordre autour de la table</div>
        <div class="setting-sub" style="margin-bottom:10px">L’ordre affiché correspond au placement autour de la table. Le premier nom commence la série. Ensuite, les mises tournent dans cet ordre après chaque contrat.</div>
        <div class="fh-player-order">
          ${seats.map((player, i) => {
            const team = game.mode === 'teams' ? game.teams[player.teamIdx] : null;
            return `<div class="fh-order-row ${i === next.seatIdx ? 'fh-starter-active' : ''}" data-seat-idx="${i}"><span class="fh-order-num">${i + 1}</span><strong>${Utils.esc(player.name)}</strong>${team ? `<span class="badge badge-accent">${Utils.esc(team.name)}</span>` : ''}</div>`;
          }).join('')}
        </div>
      </div>
      ${teamsBlock}
      <div class="fh-info-group">
        <div class="card-title">Prochaine mise</div>
        <div class="fh-next-bidder"><span>Premier joueur à miser</span><strong>${Utils.esc(next.name)}</strong></div>
      </div>
      <div class="fh-info-group">
        <div class="card-title">Valeur des contrats</div>
        ${this.fhContractTableHtml(false)}
      </div>
      ${game.mode === 'teams' ? `
      <div class="fh-info-group fh-v24-rules">
        <div class="card-title">Règles 500 adaptées v2.52</div>
        <div class="setting-sub"><strong>Annonce de 7 :</strong> en équipes, le 7 est seulement une annonce et ne constitue pas une mise finale. Il n'est donc pas sélectionnable dans le pointage. À partir de 8, l'atout doit obligatoirement être précisé avant de prendre le minou.</div>
        <div class="setting-sub" style="margin-top:8px"><strong>Mulot (petit Mulot) :</strong> le but est de ne remporter aucune levée. Le joueur d'en face donne sa meilleure carte au miseur, puis le miseur lui remet sa carte la plus faible. La main du miseur demeure cachée. Valeur : 225 points / échec 225.</div>
        <div class="setting-sub" style="margin-top:8px"><strong>Gros Mulot :</strong> le but est également de ne remporter aucune levée. Il n'y a pas d'échange de carte avec le joueur d'en face. Le miseur dépose toute sa main face visible sur la table. Valeur : 330 points / échec 330.</div>
        <div class="setting-sub" style="margin-top:8px"><strong>Jokers au Mulot :</strong> le Joker est toujours la carte la plus faible et n'appartient à aucune sorte. Si la sorte demandée est présente dans la main, elle doit être fournie. Si elle est absente et que le joueur possède un Joker, il doit obligatoirement jouer le Joker. Un Joker ne peut pas être joué en premier tant que le joueur possède une autre carte. S'il ne reste qu'un ou deux Jokers et qu'un Joker doit ouvrir la levée, la première carte normale jouée ensuite détermine la sorte demandée; la plus forte carte de cette sorte remporte la levée. Un Joker restant à la fin demeure la carte la plus faible.</div>
        <div class="setting-sub" style="margin-top:8px"><strong>Surenchère :</strong> un joueur encore actif peut remonter sa propre enchère lors d'un tour suivant. Les annonces de 8 et 9 doivent toujours préciser l'atout. Le Mulot et le Gros Mulot conservent leurs valeurs propres.</div>
        <div class="setting-sub" style="margin-top:8px"><strong>Partie chutée :</strong> les adversaires reçoivent 50 % de la valeur du contrat final. Valeurs affichées directement dans la grille : Partie ♠ 1040 / échec 520, Partie ♣ 1060 / échec 530, Partie ♦ 1080 / échec 540, Partie ♥ 1100 / échec 550, Partie S 1120 / échec 560.</div>
      </div>` : ''}
    `;
    this.openAppModal('Informations du 500', html);
  },

  /**
   * La valeur 0 pour l'ajustement manuel désactive aussi sa demande de mot de passe.
   * Le mot de passe enregistré reste intact et redevient actif si la valeur par défaut repasse au-dessus de 0.
   */
  async fhManualAdjustPasswordRequired() {
    const configuredPoints = Math.max(0, parseInt(
      await DB.getSetting('fiveHundredManualAdjustPoints', DEFAULT_FIVE_HUNDRED_MANUAL_ADJUST_POINTS),
      10
    ) || 0);
    if (configuredPoints === 0) return false;
    return (await Security.get('manualAdjust')) !== '';
  },

  async openFhManualAdjustModal() {
    const game = State.currentGame;
    if (!game || game.type !== 'fiveHundred') return;
    const defaultPoints = Math.max(0, parseInt(await DB.getSetting('fiveHundredManualAdjustPoints', DEFAULT_FIVE_HUNDRED_MANUAL_ADJUST_POINTS), 10) || 0);
    const passwordRequired = await this.fhManualAdjustPasswordRequired();
    const html = `
      <div class="setting-sub" style="margin-bottom:12px">${passwordRequired ? 'Le mot de passe d’ajustement manuel sera demandé avant la modification.' : 'La protection par mot de passe est désactivée pour les ajustements manuels.'}</div>
      <div class="form-group">
        <label class="form-label">Équipe ou joueur</label>
        <select class="form-select" id="fh-modal-adjust-entity"></select>
      </div>
      <div class="form-group" style="margin-bottom:10px">
        <label class="form-label">Valeur de l’ajustement</label>
        <input class="generic-delta-input" type="number" id="fh-modal-adjust-value" min="0" step="50" value="${defaultPoints}" placeholder="Points">
      </div>
      <div class="fh-manual-adjust-buttons">
        <button class="btn btn-success fh-manual-adjust-btn"
          onpointerdown="UI.fhAdjustHoldStart(1, event)"
          onpointerup="UI.fhAdjustHoldEnd(event)"
          onpointercancel="UI.fhAdjustHoldEnd(event)"
          onpointerleave="UI.fhAdjustHoldEnd(event)"
          onclick="UI.fhAdjustButtonClick(1, event)" title="Ajouter">+ Ajouter</button>
        <button class="btn btn-danger fh-manual-adjust-btn"
          onpointerdown="UI.fhAdjustHoldStart(-1, event)"
          onpointerup="UI.fhAdjustHoldEnd(event)"
          onpointercancel="UI.fhAdjustHoldEnd(event)"
          onpointerleave="UI.fhAdjustHoldEnd(event)"
          onclick="UI.fhAdjustButtonClick(-1, event)" title="Retirer">− Retirer</button>
      </div>
      <div class="setting-sub" style="margin-top:9px">Appui court : applique la valeur affichée. Appui long : modifie cette valeur par pas de 50 points.</div>
    `;
    this.openAppModal('Ajustement manuel / pénalité', html);
    this.renderFhManualAdjust();
  },

  async saveFhNullPointsSetting() {
    const input = document.getElementById('fh-null-points-setting');
    const value = Math.max(0, parseInt(input?.value || String(DEFAULT_FIVE_HUNDRED_NULL_POINTS), 10) || 0);
    await DB.setSetting('fiveHundredNullPoints', value);
    if (input) input.value = value;
    Utils.toast(`Partie nulle : ${value} points configurés`, 'success', 3000);
  },

  async saveFhManualAdjustPointsSetting() {
    const input = document.getElementById('fh-manual-adjust-points-setting');
    const parsed = parseInt(input?.value || String(DEFAULT_FIVE_HUNDRED_MANUAL_ADJUST_POINTS), 10);
    const value = Number.isFinite(parsed) ? Math.max(0, parsed) : DEFAULT_FIVE_HUNDRED_MANUAL_ADJUST_POINTS;
    const currentValue = await DB.getSetting('fiveHundredManualAdjustPoints', DEFAULT_FIVE_HUNDRED_MANUAL_ADJUST_POINTS);

    // Le mot de passe maître protège toute modification de cette valeur.
    // Par défaut il s'agit de yco302302, sauf si l'utilisateur l'a changé.
    if (value !== Number(currentValue)) {
      const authorized = await Security.require('master', 'Mot de passe général requis pour modifier la valeur par défaut des ajustements :');
      if (!authorized) {
        if (input) input.value = currentValue;
        return;
      }
    }

    await DB.setSetting('fiveHundredManualAdjustPoints', value);
    if (input) input.value = value;
    Utils.toast(`Ajustement manuel par défaut : ${value} points`, 'success', 3000);
  },

  /** Archive immédiatement toutes les parties encore actives, sans confirmation ni question de gagnant. */
  async archiveAllUnfinishedGames() {
    const games = await DB.getAll('games');
    const unfinished = games.filter(g => g?.status === 'active');
    if (!unfinished.length) {
      Utils.toast('Aucune partie non terminée à archiver', 'info', 3000);
      return;
    }

    const archivedAt = new Date().toISOString();
    const archivedIds = new Set();

    for (const game of unfinished) {
      GameTimer.migrate(game);

      if (game.type === 'fiveHundred' && game.mode === 'teams') {
        Games.fiveHundred.ensureSeries(game);
        if (!game.series?.finished && game.series?.currentSetStartedAt) {
          GameTimer.finishSet(game, archivedAt, game.series?.gameNumber || 1, true);
        }
        GameTimer.finishGame(game, archivedAt, false);
      } else {
        GameTimer.finishGame(game, archivedAt, true);
      }

      // L'archivage en lot ne choisit jamais de gagnant. Le marqueur empêche
      // Stats.inferWinnerName() de transformer le score courant en victoire.
      game.archivedWithoutWinner = true;
      game.archivedUnfinishedAt = archivedAt;
      game.archiveReason = 'settings-bulk-unfinished';
      game.status = 'finished';
      game.finishedAt = archivedAt;
      game.updatedAt = archivedAt;
      delete game.winnerName;
      delete game.winnerMembers;
      delete game.winReason;

      await DB.save('games', game);
      archivedIds.add(game.id);
    }

    if (State.currentGame && archivedIds.has(State.currentGame.id)) {
      State.currentGame = null;
    }

    Utils.toast(
      `${unfinished.length} partie${unfinished.length > 1 ? 's' : ''} non terminée${unfinished.length > 1 ? 's' : ''} archivée${unfinished.length > 1 ? 's' : ''}`,
      'success',
      4200
    );
    await Screens.render_settings();
  },

  openSettings() {
    Router.go('settings');
  },

  async unlockPasswordSettings() {
    const ok = await Security.require('master', 'Mot de passe maître requis pour modifier les mots de passe :');
    if (!ok) return;

    UI._passwordSettingsUnlocked = true;
    const values = await Promise.all([
      Security.get('master'),
      Security.get('manualAdjust'),
      Security.get('statsReset'),
      Security.get('dataReset'),
    ]);
    const ids = ['pwd-master','pwd-manual','pwd-stats','pwd-data'];
    ids.forEach((id, i) => {
      const el = document.getElementById(id);
      if (el) el.value = values[i];
    });
    const editor = document.getElementById('password-settings-editor');
    const unlock = document.getElementById('password-settings-unlock');
    if (editor) editor.style.display = 'block';
    if (unlock) unlock.style.display = 'none';
  },

  async savePasswordSettings() {
    if (!UI._passwordSettingsUnlocked) {
      Utils.toast('Déverrouillez d’abord les paramètres avec le mot de passe maître', 'error');
      return;
    }

    const values = {
      master: document.getElementById('pwd-master')?.value ?? '',
      manualAdjust: document.getElementById('pwd-manual')?.value ?? '',
      statsReset: document.getElementById('pwd-stats')?.value ?? '',
      dataReset: document.getElementById('pwd-data')?.value ?? '',
    };
    await Promise.all(Object.entries(values).map(([kind, value]) => Security.set(kind, value)));
    UI._passwordSettingsUnlocked = false;
    Screens.render_settings();
    Utils.toast('Mots de passe enregistrés', 'success', 3500);
  },

  /** Active le contexte audio à partir d'un geste utilisateur. */
  unlockFhSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!UI._fhAudioContext) UI._fhAudioContext = new AudioCtx();
      if (UI._fhAudioContext.state === 'suspended') UI._fhAudioContext.resume();
      UI._fhSoundReady = true;
    } catch (err) {
      console.warn('[500] Audio non disponible', err);
    }
  },

  /** Petit double carillon pour signaler le premier miseur. */
  playFhStarterSound() {
    try {
      this.unlockFhSound();
      const ctx = UI._fhAudioContext;
      if (!ctx || ctx.state !== 'running') return;
      const now = ctx.currentTime;
      [
        { freq: 659.25, start: 0.00, duration: 0.13, gain: 0.12 },
        { freq: 880.00, start: 0.16, duration: 0.22, gain: 0.16 },
      ].forEach((note) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(note.freq, now + note.start);
        gain.gain.setValueAtTime(0.0001, now + note.start);
        gain.gain.exponentialRampToValueAtTime(note.gain, now + note.start + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + note.start);
        osc.stop(now + note.start + note.duration + 0.02);
      });
    } catch (err) {
      console.warn('[500] Son de départ impossible', err);
    }
  },

  /** Met fortement en évidence le joueur qui ouvrira les mises. */
  announceFhStarter(playSound = true) {
    const game = State.currentGame;
    if (!game || game.type !== 'fiveHundred' || game.status === 'finished') return;
    const next = Games.fiveHundred.nextBidder(game);
    const row = document.querySelector(`.fh-order-row[data-seat-idx="${next.seatIdx}"]`);
    const banner = document.getElementById('fh-next-bidder-banner');
    const callout = document.getElementById('fh-starter-callout');
    const calloutName = document.getElementById('fh-starter-callout-name');

    document.querySelectorAll('.fh-order-row.fh-starter-active').forEach(el => el.classList.remove('fh-starter-active'));
    if (banner) banner.classList.remove('fh-starter-flash');
    if (callout) callout.classList.remove('active');
    void document.body.offsetWidth;

    if (row) row.classList.add('fh-starter-active');
    if (banner) banner.classList.add('fh-starter-flash');
    if (calloutName) calloutName.textContent = next.name;
    if (callout) callout.classList.add('active');
    if (playSound) this.playFhStarterSound();
    if (navigator.vibrate) navigator.vibrate([80, 45, 120]);

    clearTimeout(UI._fhStarterTimer);
    UI._fhStarterTimer = setTimeout(() => {
      if (row) row.classList.remove('fh-starter-active');
      if (banner) banner.classList.remove('fh-starter-flash');
      if (callout) callout.classList.remove('active');
    }, 2300);
  },

  /** Démarre la création d'une partie */
  startNewGame(type) {
    Router.go('new-game', { type });
  },

  setNewFhMode(mode) {
    document.getElementById('fh-new-mode').value = mode;
    document.getElementById('fh-new-teams').style.display = mode === 'teams' ? 'block' : 'none';
    document.getElementById('fh-new-individual').style.display = mode === 'individual' ? 'block' : 'none';
    document.getElementById('fh-mode-teams').classList.toggle('active', mode === 'teams');
    document.getElementById('fh-mode-individual').classList.toggle('active', mode === 'individual');
  },

  updateNewFhTeamLabels() {
    const teamNames = [
      document.getElementById('team0-name')?.value.trim() || 'Équipe 1',
      document.getElementById('team1-name')?.value.trim() || 'Équipe 2',
    ];
    const s0 = document.getElementById('fh-new-team-summary-0');
    const s1 = document.getElementById('fh-new-team-summary-1');
    if (s0) s0.textContent = `${teamNames[0]} : positions 1 + 3 après tirage`;
    if (s1) s1.textContent = `${teamNames[1]} : positions 2 + 4 après tirage`;
  },

  renderNewFhPlayerInputs() {
    const countEl = document.getElementById('fh-player-count');
    const inputs = document.getElementById('fh-player-name-inputs');
    if (!countEl || !inputs) return;
    const count = parseInt(countEl.value, 10);
    inputs.innerHTML = Array.from({length: count}, (_, i) => `
      <div class="player-input-row">
        <div class="player-input-num">${i+1}</div>
        <input class="form-input" type="text" placeholder="Joueur ${i+1}"
          value="${Utils.esc(UI._newFhSavedNames[i] || '')}" maxlength="16" data-player="${i}">
      </div>
    `).join('');
  },

  /** Reprend une partie existante. Les anciennes parties actives démarrent leur chrono à la première reprise après mise à jour. */
  async resumeGame(game) {
    GameTimer.migrate(game);
    State.currentGame = game;
    await DB.save('games', game);
    const screenMap = {
      hearts:      'hearts',
      magic:       'magic',
      fiveHundred: 'five-hundred',
      generic:     'generic',
    };
    Router.go(screenMap[game.type] || 'home');
    this.updateGameTimerDisplay();
  },

  /** Crée la partie à partir du formulaire */
  async createGame() {
    const type = document.getElementById('new-game-type').value;
    if (type === 'fiveHundred') this.unlockFhSound();

    try {
      let game;

      if (type === 'fiveHundred') {
        const mode = document.getElementById('fh-new-mode')?.value || 'teams';
        if (mode === 'individual') {
          const inputs = document.querySelectorAll('#fh-player-name-inputs input');
          const names = Array.from(inputs).map((inp, i) => inp.value.trim() || `Joueur ${i+1}`);
          localStorage.setItem('savedPlayerNames', JSON.stringify(names));
          game = Games.fiveHundred.createIndividual(names);
        } else {
          const teamPlayerInputs = document.querySelectorAll('#fh-team-player-inputs input');
          const tablePlayerNames = Array.from(teamPlayerInputs).map((inp, i) => inp.value.trim() || `Joueur ${i + 1}`);
          const seriesBestOf = parseInt(document.getElementById('fh-series-bestof')?.value || '3', 10);
          const defaultsUnchanged = tablePlayerNames.length === 4 && tablePlayerNames.every((name, i) => name === FIVE_HUNDRED_DEFAULT_TEAM_PLAYERS[i]);

          let defaultRotation = null;
          if (defaultsUnchanged) {
            const rotationState = await DB.getSetting('fhDefaultTeamRotation', {
              nextPairingIndex: 0,
              nextStarterOffset: 0,
              sequenceNumber: 1,
              history: [],
            }) || {};
            const pairingIndex = Number.isInteger(rotationState.nextPairingIndex) ? rotationState.nextPairingIndex : 0;
            const starterOffset = Number.isInteger(rotationState.nextStarterOffset) ? rotationState.nextStarterOffset : 0;
            const sequenceNumber = Math.max(1, Number(rotationState.sequenceNumber) || 1);
            defaultRotation = { pairingIndex, starterOffset, sequenceNumber };
          }

          game = Games.fiveHundred.createTeams(null, null, tablePlayerNames, seriesBestOf, defaultRotation);

          if (defaultsUnchanged && game.defaultTeamRotation?.managed) {
            const used = game.defaultTeamRotation;
            const currentHistory = (await DB.getSetting('fhDefaultTeamRotation', null))?.history || [];
            const history = [...currentHistory, {
              timestamp: new Date().toISOString(),
              gameId: game.id,
              sequenceNumber: used.sequenceNumber,
              pairingIndex: used.pairingIndex,
              starterOffset: used.starterOffset,
              teams: game.teams.map((t, idx) => ({
                name: t.name,
                members: Games.fiveHundred.teamMembers(game, idx),
              })),
              firstBidder: Games.fiveHundred.nextBidder(game).name,
            }].slice(-60);
            await DB.setSetting('fhDefaultTeamRotation', {
              nextPairingIndex: (used.pairingIndex + 1) % FIVE_HUNDRED_DEFAULT_TEAM_PAIRINGS.length,
              nextStarterOffset: (used.starterOffset + 1) % FIVE_HUNDRED_DEFAULT_TEAM_PLAYERS.length,
              sequenceNumber: used.sequenceNumber + 1,
              history,
            });
          }
        }

      } else {
        const count = parseInt(document.getElementById('player-count').value);
        const nameInputs = document.querySelectorAll('#player-name-inputs input');
        const names = Array.from(nameInputs).map((inp, i) => inp.value.trim() || `Joueur ${i+1}`);

        // Sauvegarder les noms pour la prochaine fois
        localStorage.setItem('savedPlayerNames', JSON.stringify(names));

        if (type === 'magic') {
          const life = parseInt(document.getElementById('magic-start-life').value);
          game = Games.magic.create(names, life);
        } else if (type === 'generic') {
          const limitVal = parseInt(document.getElementById('score-limit').value) || 0;
          game = Games.generic.create(names, limitVal > 0 ? limitVal : null);
        } else {
          game = Games.hearts.create(names);
        }
      }

      GameTimer.initialize(game);
      State.currentGame = game;
      await DB.save('games', game);
      Utils.toast('Partie créée !', 'success');

      const screenMap = { hearts: 'hearts', magic: 'magic', fiveHundred: 'five-hundred', generic: 'generic' };
      Router.go(screenMap[type] || 'home');
      if (type === 'fiveHundred') setTimeout(() => UI.announceFhStarter(true), 180);

    } catch (err) {
      console.error(err);
      Utils.toast('Erreur lors de la création', 'error');
    }
  },

  /** Retour à l'accueil */
  goHome() {
    Router.go('home');
  },

  /** Va à l'écran historique */
  goHistory() {
    Router.go('history');
  },

  /* ─── HEARTS ─── */
  /** Seuil de fin de la Dame de Pique (Réglages). 0 = aucune fin automatique. */
  async heartsEndScore() {
    const v = Number(await DB.getSetting('heartsEndScore', DEFAULT_HEARTS_END_SCORE));
    return Number.isFinite(v) && v >= 0 ? v : DEFAULT_HEARTS_END_SCORE;
  },

  heartsDeltas() {
    const d = this._heartsDraft;
    return d.hearts.map((h, i) => h + (d.queen === i ? 13 : 0));
  },

  heartsAdjust(playerIdx, dir) {
    const d = this._heartsDraft;
    if (!d) return;
    d.hearts[playerIdx] = Math.max(0, d.hearts[playerIdx] + dir);
    this.heartsRefreshEntry();
  },

  /** La Dame de pique ne va qu'à un seul joueur par manche. */
  heartsToggleQueen(playerIdx) {
    const d = this._heartsDraft;
    if (!d) return;
    d.queen = d.queen === playerIdx ? null : playerIdx;
    this.heartsRefreshEntry();
  },

  heartsResetDraft() {
    const d = this._heartsDraft;
    if (!d) return;
    d.hearts = d.hearts.map(() => 0);
    d.queen = null;
    this.heartsRefreshEntry();
  },

  heartsRefreshEntry() {
    this.heartsUpdateTotal();
  },

  heartsUpdateTotal() {
    const game = State.currentGame;
    if (!game || !this._heartsDraft) return;
    this.renderHeartsNextBar();
  },

  async heartsSubmitRound() {
    const game = State.currentGame;
    const d = this._heartsDraft;
    if (!game || !d) return;
    const deltas = this.heartsDeltas();
    this.beginUndo(game);
    const result = Games.hearts.submitRound(game, deltas);

    if (!result.ok) {
      Utils.toast(result.msg, 'error');
      return;
    }
    // Qui a reçu la Dame : utile aux statistiques de la Dame de Pique.
    const entry = game.history[game.history.length - 1];
    if (entry) {
      entry.queenIdx = d.queen;
      // Lors d'un contrôle, avoir la Dame est un bon coup : elle ne compte pas contre le joueur.
      entry.queenTo = d.queen === null || entry.sweepBy ? null : game.players[d.queen].name;
    }
    this.commitUndo(game);

    await DB.save('games', game);
    this._heartsDraft = null;
    Utils.toast(result.sweepBy ? `Contrôle de ${result.sweepBy} : 26 points aux autres` : `Manche ${result.round} validée`, 'success');
    await Screens.render_hearts();
    await this.heartsCheckEnd(game);
  },

  /** Fin automatique : dès qu'un joueur atteint le seuil, le plus bas pointage gagne. */
  async heartsCheckEnd(game) {
    const limit = await this.heartsEndScore();
    if (!(limit > 0) || !game.players.some(p => p.score >= limit)) return;
    const ranked = [...game.players].sort((a, b) => a.score - b.score);
    const best = ranked[0].score;
    const winners = ranked.filter(p => p.score === best);
    const html = `
      <div class="end-podium">
        ${ranked.map((p, i) => `<div class="end-podium-row ${p.score === best ? 'winner' : ''}"><span>${i + 1}</span><strong>${Utils.esc(p.name)}</strong><span>${p.score} pts</span></div>`).join('')}
      </div>
      <div class="setting-sub" style="margin:14px 0">${winners.length === 1
        ? `${Utils.esc(winners[0].name)} gagne : un joueur a atteint ${limit} points.`
        : `Égalité en tête entre ${winners.map(w => Utils.esc(w.name)).join(' et ')} : tu pourras choisir le gagnant.`}</div>
      <button class="btn btn-primary" style="width:100%;margin-bottom:10px" onclick="UI.closeAppModal();UI.rematch()">Revanche : mêmes joueurs</button>
      <div class="btn-row">
        <button class="btn btn-secondary" onclick="UI.closeAppModal();UI.heartsPlayOn()">Continuer la partie</button>
        <button class="btn btn-secondary" onclick="UI.closeAppModal();UI.archiveCurrentGame()">Terminer et archiver</button>
      </div>`;
    this.openAppModal('Fin de la partie', html);
  },

  async saveHeartsEndScoreSetting() {
    const input = document.getElementById('hearts-end-score-setting');
    const value = parseInt(input?.value ?? '', 10);
    if (!Number.isFinite(value) || value < 0) { Utils.toast('Entre un nombre de 0 ou plus', 'error'); return; }
    await DB.setSetting('heartsEndScore', value);
    Utils.toast(value > 0 ? `Fin de partie à ${value} points` : 'Aucune fin automatique', 'success');
  },

  /** Accueil sur cellulaire : résultats, chiffres clés et sauvegarde. */
  openHomeMore() {
    const extra = document.getElementById('home-extra');
    if (!extra) return;
    // Copie sans les identifiants, pour ne pas les dédoubler dans la page.
    const copy = extra.cloneNode(true);
    copy.removeAttribute('id');
    copy.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    this.openAppModal('Plus', copy.outerHTML);
    document.querySelector('#app-modal-body .home-extra')?.addEventListener('click', e => {
      if (e.target.closest('button')) this.closeAppModal();
    });
  },

  /** Menu « Plus » commun : actions et informations secondaires de la partie. */
  openGameMenu() {
    const game = State.currentGame;
    if (!game) return;
    const isFh = game.type === 'fiveHundred';
    const isSeries = isFh && game.mode === 'teams';
    const btn = (label, action, cls = 'btn-secondary') => `<button class="btn ${cls}" onclick="UI.closeAppModal();${action}">${label}</button>`;
    let details = '';
    if (isFh) {
      details = `<section class="fh-contract-list-card"><h3 class="game-menu-title">Contrats, ajustements et parties nulles</h3>
        <div class="setting-sub fh-contract-list-note">Du plus récent au plus vieux. Touche ✎ pour corriger une ligne.</div>
        <div class="fh-contract-list">${this.fhContractListHtml()}</div></section>`;
    } else if (game.type === 'hearts') {
      details = `<section class="game-recent">${this.heartsRecentHtml(game)}</section>`;
    }
    const html = `<div class="game-menu-grid">
      ${isFh ? btn('Ajustement', 'UI.openFhManualAdjustModal()') : ''}
      ${game.type === 'hearts' ? btn('Remettre la manche à zéro', 'UI.heartsResetDraft()') : ''}
      ${btn('Historique', 'UI.goHistory()')}
      ${isFh ? btn('Règles et barème', 'UI.openFhInfoModal()') : ''}
      ${game.type === 'hearts' ? btn('Changer le seuil de fin', "Router.go('settings')") : ''}
      ${btn('Exporter la partie', 'UI.exportCurrentGame()')}
      ${btn(isSeries ? 'Terminer la série' : 'Terminer la partie', 'UI.endGame()', 'btn-danger')}
      ${isFh && !this.fhGameOver(game) ? btn('Abandonner la partie', 'UI.abandonGame()', 'btn-secondary game-abandon') : ''}
    </div>${details}`;
    this.openAppModal('Plus', html);
  },

  /* ─── BANDEAU JAUNE : PROCHAINE ACTION ─── */

  /** Annulation : état complet de la partie avant la dernière donne, gardé même si l'app se ferme. */
  beginUndo(game) {
    this._undoBefore = JSON.stringify(game);
  },

  /** Empreinte des résultats : toute autre modification (correction, ajustement) rend l'annulation caduque. */
  undoSignature(game) {
    return JSON.stringify([game.status, game.history, (game.players || []).map(p => p.score), (game.teams || []).map(t => t.score)]);
  },

  commitUndo(game) {
    try {
      localStorage.setItem('lastDealUndo', JSON.stringify({ id: game.id, before: this._undoBefore, after: this.undoSignature(game) }));
    } catch (err) {
      localStorage.removeItem('lastDealUndo');
      console.warn(err);
    }
  },

  undoState(game) {
    try {
      const u = JSON.parse(localStorage.getItem('lastDealUndo') || 'null');
      return u && u.id === game.id && u.after === this.undoSignature(game) ? u : null;
    } catch { return null; }
  },

  /** Revient avant la dernière donne ou manche et remet la saisie en place, prête à corriger. */
  async undoLastDeal() {
    const game = State.currentGame;
    const undo = game && this.undoState(game);
    if (!undo) return;
    localStorage.removeItem('lastDealUndo');
    const before = JSON.parse(undo.before);
    const undone = game.history.slice(before.history.length).find(e => e && e.kind !== 'timer');
    State.currentGame = before;
    await DB.save('games', before);
    this.closeAppModal();

    if (before.type === 'hearts') {
      const queen = Number.isInteger(undone?.queenIdx) ? undone.queenIdx : null;
      this._heartsDraft = {
        gameId: before.id, round: before.round, queen,
        hearts: before.players.map((p, i) => Number.isInteger(undone?.sweepIdx)
          ? (undone.sweepIdx === i ? Games.hearts.ROUND_TOTAL - (queen === i ? 13 : 0) : 0)
          : (undone?.scores?.[i]?.delta || 0) - (queen === i ? 13 : 0)),
      };
      await Screens.render_hearts();
      Utils.toast('Manche annulée : corrige-la, puis valide', 'info');
      return;
    }
    Screens.render_five_hundred();
    const seat = undone?.kind === 'contract' ? undone.bidderSeatIdx : undone?.bidderIdx;
    if (undone?.contract) this.selectContract(undone.contract);
    if (undone?.contract && Number.isInteger(seat)) this.selectFhTeam(seat);
    Utils.toast('Donne annulée', 'info');
  },

  /** Places modifiables seulement avant la première donne : l'historique et les statistiques en dépendent ensuite. */
  fhSeatsEditable(game) {
    return !(game.history || []).length && !this.fhGameOver(game);
  },

  fhSeatEdit(game) {
    const e = this._seatEdit;
    return e && e.id === game.id && this.fhSeatsEditable(game) ? e : null;
  },

  /** idx null : ouvre l'étape sans joueur choisi. */
  fhPickSeat(idx) {
    const game = State.currentGame;
    if (!game || !this.fhSeatsEditable(game)) return;
    const from = this.fhSeatEdit(game)?.from ?? null;
    if (idx !== null && from !== null && from !== idx) {
      this.fhSwapSeats(from, idx);
      return;
    }
    this._seatEdit = { id: game.id, from: idx === from ? null : idx };
    Screens.render_five_hundred();
  },

  async fhSwapSeats(a, b) {
    const game = State.currentGame;
    const seats = Games.fiveHundred.tablePlayers(game);
    if (game.mode === 'teams') {
      [seats[a].name, seats[b].name] = [seats[b].name, seats[a].name];
    } else {
      [game.players[a], game.players[b]] = [game.players[b], game.players[a]];
    }
    await this.fhSaveSeats(game);
  },

  async fhSetStarter(idx) {
    const game = State.currentGame;
    if (!game || !this.fhSeatsEditable(game)) return;
    game.nextBidderIdx = idx;
    await this.fhSaveSeats(game);
  },

  async fhSaveSeats(game) {
    Games.fiveHundred.ensureTableSetup(game);
    game.updatedAt = new Date().toISOString();
    this._seatEdit = { id: game.id, from: null };
    Screens.render_five_hundred();
    await DB.save('games', game);
  },

  fhSeatsDone() {
    this._seatEdit = null;
    Screens.render_five_hundred();
  },

  /** Remplit un bandeau. actions : HTML des boutons de l'étape en cours. */
  setNextBar(id, kicker, title, actions, canUndo = false) {
    const bar = document.getElementById(id);
    if (!bar) return;
    bar.innerHTML = `
      <div class="next-bar-head">
        <div class="next-bar-text" aria-live="polite"><div class="next-bar-kicker">${kicker}</div><div class="next-bar-title">${title}</div></div>
        ${canUndo ? '<button type="button" class="next-bar-more undo" onclick="UI.undoLastDeal()">↶ Annuler</button>' : ''}
        <button type="button" class="next-bar-more" onclick="UI.openGameMenu()" aria-haspopup="dialog">Plus</button>
      </div>
      <div class="next-bar-actions">${actions}</div>`;
    // La page et les messages laissent la place exacte du bandeau.
    if (bar.offsetHeight) document.documentElement.style.setProperty('--next-bar-h', `${bar.offsetHeight}px`);
  },

  fhGameOver(game) {
    return game.status === 'finished' || !!game.winnerName || !!game.series?.finished
      || (game.mode === 'individual' && game.players.some(p => p.score >= 1000));
  },

  fhHandNumber(game) {
    const kinds = ['contract', 'nullDeal', 'individualRound'];
    const current = game.series?.gameNumber || 1;
    return (game.history || []).filter(e => e && kinds.includes(e.kind)
      && (game.mode === 'individual' || (e.seriesGameNumber || 1) === current)).length + 1;
  },

  /** 500 : contrat, puis joueur, puis résultat (et levées adverses au besoin). */
  renderFhNextBar() {
    const game = State.currentGame;
    if (!game || game.type !== 'fiveHundred') return;
    const id = 'fh-next-bar';
    const esc = Utils.esc;

    if (this.fhGameOver(game)) {
      const name = game.winnerName || [...(game.players || [])].sort((a, b) => b.score - a.score)[0]?.name || '';
      this.setNextBar(id, game.mode === 'teams' ? 'Série terminée' : 'Partie terminée', name ? `🏆 ${esc(name)} ${game.mode === 'teams' ? 'gagnent' : 'gagne'}` : 'Partie terminée',
        `<button type="button" class="next-btn main win" onclick="UI.rematch()">Revanche<small>mêmes joueurs</small></button>
         <button type="button" class="next-btn" onclick="UI.endGame()">Terminer et archiver</button>`, !!this.undoState(game));
      return;
    }

    const seats = Games.fiveHundred.ensureTableSetup(game);
    const seatEdit = this.fhSeatEdit(game);
    if (seatEdit) {
      const from = seatEdit.from;
      const names = seats.map((p, i) => i === from ? '' : `<button type="button" class="next-btn" onclick="UI.fhPickSeat(${i})">${esc(p.name)}</button>`).join('');
      if (from === null) {
        this.setNextBar(id, 'Changer les places', 'Qui veux-tu déplacer?',
          `${names}<button type="button" class="next-btn main wide" onclick="UI.fhSeatsDone()">Places correctes</button>`);
      } else {
        this.setNextBar(id, '<button type="button" class="next-bar-back" onclick="UI.fhPickSeat(null)">‹ Choisir un autre joueur</button>', `${esc(seats[from].name)} change de place avec?`,
          `${names}<button type="button" class="next-btn main wide" onclick="UI.fhSetStarter(${from})">${esc(seats[from].name)} mise en premier</button>`);
      }
      return;
    }
    const key = UI._selectedContract;
    if (key === null || key === undefined) {
      const canUndo = !!this.undoState(game);
      // Le premier miseur est aussi affiché au centre de la table.
      this.setNextBar(id, canUndo ? `Donne ${this.fhHandNumber(game)}` : `Donne ${this.fhHandNumber(game)} · première mise : ${esc(Games.fiveHundred.nextBidder(game).name)}`,
        canUndo ? 'Quel contrat?' : 'Choisis le contrat', this.fhContractPickerHtml(game), canUndo);
      return;
    }

    const label = esc(Games.fiveHundred.contractLabel(key).replace('NT', ' sans atout'));
    const bidder = Number.isInteger(UI._selectedTeam) ? seats[UI._selectedTeam] : null;
    if (!bidder) {
      this.setNextBar(id, `<button type="button" class="next-bar-back" onclick="UI.selectContract(null)">‹ Changer de contrat</button>`, `Qui a pris le ${label}?`,
        seats.map((p, i) => `<button type="button" class="next-btn" onclick="UI.selectFhTeam(${i})">${esc(p.name)}</button>`).join(''));
      return;
    }

    if (UI._fhOpponentOrder?.length) {
      const idx = UI._fhOpponentOrder[UI._fhOpponentStep];
      const total = UI._fhOpponentOrder.length;
      const isLast = UI._fhOpponentStep === total - 1;
      this.setNextBar(id, `${label} chuté par ${esc(bidder.name)} · adversaire ${UI._fhOpponentStep + 1} sur ${total}`, `Levées de ${esc(game.players[idx].name)}?`,
        `<div class="next-stepper">
          <button type="button" class="next-btn" onclick="UI.fhAdjustOpponentTrick(-1)" aria-label="Une levée de moins">−</button>
          <input type="number" inputmode="numeric" id="fh-opponent-tricks-current" value="${UI._fhOpponentTricks[idx] ?? 0}" min="0" max="10" aria-label="Nombre de levées">
          <button type="button" class="next-btn" onclick="UI.fhAdjustOpponentTrick(1)" aria-label="Une levée de plus">+</button>
        </div>
        <button type="button" class="next-btn main" onclick="UI.fhOpponentTrickNext()">${isLast ? 'Calculer les points' : 'Suivant'}</button>`);
      return;
    }

    const isTeams = game.mode === 'teams';
    const full = Games.fiveHundred.contractPoints(game, key);
    const lost = isTeams ? `+${Games.fiveHundred.failedTeamContractPoints(game, key)} aux adversaires`
      : game.players.length === 2 ? `+${full} à ${esc(game.players[1 - UI._selectedTeam].name)}` : 'levées à saisir';
    const fn = isTeams ? 'fhApplyResult' : 'fhIndividualResult';
    this.setNextBar(id, `<button type="button" class="next-bar-back" onclick="UI.selectFhTeam(null)">‹ Changer de joueur</button>`, `${esc(bidder.name)} a joué ${label} : résultat?`,
      `<button type="button" class="next-btn win" onclick="UI.${fn}(true)">Réussi<small>+${full}</small></button>
       <button type="button" class="next-btn lose" onclick="UI.${fn}(false)">Chuté<small>${lost}</small></button>`);
  },

  /** Contrats offerts dans le bandeau : une rangée par mise, puis les Mulots en équipes. */
  fhContractPickerHtml(game) {
    const F = Games.fiveHundred;
    const isTeams = game.mode === 'teams';
    const btn = (key, label, cls = '') => `<button type="button" class="next-btn next-contract ${cls}" data-key="${key}" onclick="UI.selectContract('${key}')">${label}<small>${F.contractPoints(game, key)}</small></button>`;
    // En équipes, le 7 est une annonce seulement : il n'est pas offert.
    const bids = isTeams ? ['8', '9', '10'] : ['7', '8', '9', '10'];
    const cells = bids.map(bid => SUITS.map(suit => btn(`${bid}${suit}`,
      `<span>${bid === '10' ? '★' : bid} <span class="${suit === '♥' || suit === '♦' ? 'red' : ''}">${suit === 'NT' ? 'S' : suit}</span></span>`)).join('')).join('');
    const nullDeal = `<button type="button" class="next-btn next-contract mulot next-null" onclick="UI.fhNullDealConfirm()">Partie nulle<small>+${UI._fhNullPoints ?? DEFAULT_FIVE_HUNDRED_NULL_POINTS} chacun</small></button>`;
    const mulots = `<div class="next-mulots ${isTeams ? '' : 'solo'}">${isTeams ? btn(FIVE_HUNDRED_MULOT.key, 'Mulot', 'mulot') + btn(FIVE_HUNDRED_GROS_MULOT.key, 'Gros Mulot', 'mulot') : ''}${nullDeal}</div>`;
    return `<div class="next-contracts">${cells}</div>${mulots}`;
  },

  /** Dame de pique : la Dame, puis les cœurs, puis la validation. */
  renderHeartsNextBar() {
    const game = State.currentGame;
    const d = this._heartsDraft;
    if (!game || game.type !== 'hearts' || !d) return;
    const id = 'hearts-next-bar';
    const esc = Utils.esc;
    const round = game.round + 1;
    const need = Games.hearts.ROUND_TOTAL;
    const deltas = this.heartsDeltas();
    const total = deltas.reduce((s, v) => s + v, 0);
    const rest = need - total;
    const limit = UI._heartsLimit || 0;
    const kicker = `Manche ${round} · ${total} / ${need} points`;
    const canUndo = total === 0 && !!this.undoState(game);

    if (total === 0 && !d.playOn && limit > 0 && game.players.some(p => p.score >= limit)) {
      const best = Math.min(...game.players.map(p => p.score));
      const names = game.players.filter(p => p.score === best).map(p => esc(p.name));
      this.setNextBar(id, `Un joueur a atteint ${limit} points`, names.length === 1 ? `🏆 ${names[0]} gagne` : `Égalité : ${names.join(' et ')}`,
        `<button type="button" class="next-btn main wide" onclick="UI.rematch()">Revanche : mêmes joueurs</button>
         <button type="button" class="next-btn" onclick="UI.heartsPlayOn()">Autre manche</button>
         <button type="button" class="next-btn" onclick="UI.archiveCurrentGame()">Terminer et archiver</button>`, canUndo);
    } else if (d.queen === null && rest >= 13) {
      this.setNextBar(id, kicker, 'Dame ♠ à qui?',
        game.players.map((p, i) => `<button type="button" class="next-btn" onclick="UI.heartsToggleQueen(${i})">${esc(p.name)}</button>`).join(''), canUndo);
    } else {
      const sweep = Games.hearts.sweeper(deltas);
      const title = sweep >= 0 ? `Contrôle de ${esc(game.players[sweep].name)}!` : rest === 0 ? 'Le compte est bon' : rest > 0 ? `Encore ${rest} ♥ à donner` : `${-rest} point${rest < -1 ? 's' : ''} de trop`;
      const back = d.queen === null ? '' : `<button type="button" class="next-bar-back" onclick="UI.heartsToggleQueen(${d.queen})">‹ Changer la Dame</button> · `;
      const cells = game.players.map((p, i) => `<div class="next-heart">
          <button type="button" class="next-btn" onclick="UI.heartsAdjust(${i}, 1)" ${rest <= 0 ? 'disabled' : ''} aria-label="Ajouter un cœur à ${esc(p.name)}, ${deltas[i]} points">${esc(p.name)}<small>${sweep >= 0 ? (sweep === i ? '0 pt · tout ramassé' : '26 pts') : `${deltas[i]} pt${deltas[i] > 1 ? 's' : ''}${d.queen === i ? ' · Dame ♠' : ''}`}</small></button>
          <button type="button" class="next-btn minus" onclick="UI.heartsAdjust(${i}, -1)" ${d.hearts[i] ? '' : 'disabled'} aria-label="Retirer un cœur à ${esc(p.name)}">−</button>
        </div>`).join('');
      this.setNextBar(id, `${back}${total} / ${need}`, title,
        // Raccourci offert tant qu'aucun cœur n'est donné.
        d.queen !== null && total === 13
          ? `${cells}<button type="button" class="next-btn wide" onclick="UI.heartsSweep(${d.queen})">${esc(game.players[d.queen].name)} a tout ramassé</button>`
          : `${cells}<button type="button" class="next-btn main wide" onclick="UI.heartsSubmitRound()" ${rest === 0 ? '' : 'disabled'}>Valider la manche ${round}</button>`);
    }
  },

  /** Donne les 13 cœurs à celui qui a la Dame; la manche reste à valider. */
  heartsSweep(playerIdx) {
    const d = this._heartsDraft;
    if (!d || d.queen !== playerIdx) return;
    d.hearts = d.hearts.map((_, i) => i === playerIdx ? 13 : 0);
    this.heartsRefreshEntry();
  },

  heartsPlayOn() {
    if (this._heartsDraft) this._heartsDraft.playOn = true;
    this.renderHeartsNextBar();
  },

  /** Tableau des dernières manches, affiché sous « Plus ». */
  heartsRecentHtml(game) {
    const rounds = game.history.slice(-5).reverse();
    return `
      <div class="game-recent-head"><span>Dernières manches</span><button type="button" class="home-link-btn" onclick="UI.closeAppModal();UI.goHistory()">Tout voir</button></div>
      ${rounds.length ? `<div class="hearts-table">
        <div class="hearts-table-row head" style="--cols:${game.players.length}"><span>Manche</span>${game.players.map(p => `<span>${Utils.esc(p.name)}</span>`).join('')}</div>
        ${rounds.map(r => `<div class="hearts-table-row" style="--cols:${game.players.length}"><span class="muted">${r.round}</span>${game.players.map(p => {
          const s = r.scores.find(x => x.player === p.name);
          const queen = r.queenTo === p.name;
          return `<span>${s ? s.delta : '—'}${queen ? ' <span class="queen-mark" title="A reçu la Dame de pique">♠</span>' : ''}${r.sweepBy === p.name ? ' <span title="Contrôle : a tout ramassé">★</span>' : ''}</span>`;
        }).join('')}</div>`).join('')}
      </div>` : '<div class="result-empty">Aucune manche jouée.</div>'}`;
  },

  /* ─── MAGIC ─── */
  setMagicDelta(val) {
    UI._magicDelta = val;
    document.querySelectorAll('.magic-quick-btn').forEach(btn => {
      btn.classList.toggle('selected', parseInt(btn.dataset.val) === val);
    });
  },

  async magicChange(playerIdx, sign) {
    const game  = State.currentGame;
    const delta = sign * UI._magicDelta;
    const result = Games.magic.changeLife(game, playerIdx, delta);
    await DB.save('games', game);

    // Animation du HP
    const hpEl = document.getElementById(`magic-hp-${playerIdx}`);
    const card  = document.getElementById(`magic-card-${playerIdx}`);
    if (hpEl) {
      const p = game.players[playerIdx];
      const pct = p.life / game.startingLife;
      hpEl.textContent = p.life;
      hpEl.className = `magic-hp ${pct > 0.5 ? 'high' : pct > 0.25 ? 'mid' : 'low'}`;
      card.className  = `magic-player-card ${p.dead ? 'dead' : ''}`;

      // Delta flash
      const dEl = document.getElementById(`magic-delta-${playerIdx}`);
      if (dEl) {
        const actualDelta = result.newValue - result.old;
        dEl.textContent = Utils.signed(actualDelta);
        dEl.style.color = actualDelta > 0 ? 'var(--success)' : 'var(--danger)';
        setTimeout(() => { dEl.textContent = ''; }, 1500);
      }
    }

    // Vérifier s'il reste un seul joueur vivant
    const alive = Games.magic.alivePlayers(game);
    if (alive.length === 1) {
      Utils.toast(`🏆 ${alive[0].name} remporte la partie !`, 'success', 4000);
    } else if (alive.length === 0) {
      Utils.toast('💀 Tous les joueurs sont morts !', 'error', 3000);
    }
  },

  /* ─── JEU DE 500 ─── */
  renderFhTableInfo() {
    const game = State.currentGame;
    const wrap = document.getElementById('fh-table-info');
    if (!game || !wrap) return;

    const seats = Games.fiveHundred.ensureTableSetup(game);
    const next = Games.fiveHundred.nextBidder(game);
    const teamSummary = game.mode === 'teams'
      ? `<div class="fh-team-summary">
          ${game.teams.map((team, teamIdx) => {
            const members = seats.filter(p => p.teamIdx === teamIdx).map(p => Utils.esc(p.name)).join(' + ');
            return `<div><strong>${Utils.esc(team.name)}</strong> : ${members}</div>`;
          }).join('')}
          <div class="divider"></div>
          <div><strong>Partie ${game.series?.gameNumber || 1}</strong> · Série ${game.series?.wins?.[0] || 0}-${game.series?.wins?.[1] || 0} · ${game.series?.winsNeeded || 1} victoire(s) requise(s)</div>
        </div>`
      : '';

    wrap.innerHTML = `
      <div class="card-title">Ordre autour de la table</div>
      <div class="setting-sub" style="margin-bottom:10px">Ordre tiré au hasard au début de la série. Le joueur 1 est celui qui commence à miser. Placez ensuite les joueurs autour de la table dans l'ordre affiché. En équipes, les joueurs 1 et 3 sont partenaires, tout comme les joueurs 2 et 4.</div>
      <div class="fh-player-order">
        ${seats.map((player, i) => {
          const team = game.mode === 'teams' ? game.teams[player.teamIdx] : null;
          return `<div class="fh-order-row" data-seat-idx="${i}">
            <span class="fh-order-num">${i + 1}</span>
            <strong>${Utils.esc(player.name)}</strong>
            ${team ? `<span class="badge badge-accent">${Utils.esc(team.name)}</span>` : ''}
          </div>`;
        }).join('')}
      </div>
      ${teamSummary}
      <div class="fh-next-bidder" id="fh-next-bidder-banner"><span>Première mise de la prochaine donne</span><strong>${Utils.esc(next.name)}</strong></div>
      <div class="fh-starter-callout" id="fh-starter-callout" aria-live="polite">
        <span>À TOI DE COMMENCER</span>
        <strong id="fh-starter-callout-name">${Utils.esc(next.name)}</strong>
      </div>
    `;
  },

  renderContractPicker() {
    // La grille des contrats est maintenant rendue directement dans les modals.
  },

  selectContract(key) {
    if (State.currentGame?.mode === 'individual') this.resetFhIndividualFlow();
    UI._selectedContract = key;
    this.updateFhSubmitBtn();
  },

  selectFhTeam(idx) {
    if (State.currentGame?.mode === 'individual') this.resetFhIndividualFlow();
    UI._selectedTeam = idx;
    this.updateFhSubmitBtn();
  },

  resetFhIndividualFlow() {
    UI._fhOpponentOrder = [];
    UI._fhOpponentStep = 0;
    UI._fhOpponentTricks = [];
    this.updateFhSubmitBtn();
  },

  fhIndividualResult(success) {
    const game = State.currentGame;
    if (!game || game.mode !== 'individual' || UI._selectedContract === null || UI._selectedTeam === null) return;

    if (success) {
      this.fhApplyIndividualSuccess();
      return;
    }

    // À 2 joueurs, l'unique adversaire reçoit toute la valeur : aucune levée à saisir.
    if (game.players.length === 2) {
      this.fhApplyIndividualFailure([]);
      return;
    }

    UI._fhOpponentOrder = game.players.map((_, i) => i).filter(i => i !== UI._selectedTeam);
    UI._fhOpponentStep = 0;
    UI._fhOpponentTricks = Array(game.players.length).fill(null);
    this.renderFhOpponentTrickStep();
  },

  renderFhOpponentTrickStep() {
    this.renderFhNextBar();
  },

  fhAdjustOpponentTrick(delta) {
    const input = document.getElementById('fh-opponent-tricks-current');
    if (!input) return;
    input.value = Utils.clamp((parseInt(input.value, 10) || 0) + delta, 0, 10);
  },

  async fhOpponentTrickNext() {
    this.unlockFhSound();
    const game = State.currentGame;
    if (!game || game.mode !== 'individual' || !UI._fhOpponentOrder.length) return;

    const input = document.getElementById('fh-opponent-tricks-current');
    const value = Utils.clamp(parseInt(input?.value || 0, 10) || 0, 0, 10);
    const playerIdx = UI._fhOpponentOrder[UI._fhOpponentStep];
    UI._fhOpponentTricks[playerIdx] = value;

    if (UI._fhOpponentStep < UI._fhOpponentOrder.length - 1) {
      UI._fhOpponentStep += 1;
      this.renderFhOpponentTrickStep();
      return;
    }

    const opposingTotal = UI._fhOpponentOrder.reduce((sum, i) => sum + (UI._fhOpponentTricks[i] || 0), 0);
    const bidTricks = parseInt(UI._selectedContract, 10);
    const minimumOpposingTricks = 11 - bidTricks;

    if (opposingTotal < minimumOpposingTricks) {
      Utils.toast(`Contrat ${bidTricks} chuté : les adversaires doivent avoir au moins ${minimumOpposingTricks} levée(s)`, 'error', 4000);
      return;
    }
    if (opposingTotal > 10) {
      Utils.toast('Le total des levées adverses ne peut pas dépasser 10', 'error');
      return;
    }

    await this.fhApplyIndividualFailure(UI._fhOpponentTricks);
  },

  /** Enregistre une mise individuelle perdue. */
  async fhApplyIndividualFailure(opponentTricks) {
    this.unlockFhSound();
    const game = State.currentGame;
    if (!game || game.mode !== 'individual' || UI._selectedContract === null || UI._selectedTeam === null) return;
    const bidderIdx = UI._selectedTeam;
    // Un double appui ne doit pas enregistrer la donne deux fois.
    UI._selectedTeam = null;
    this.beginUndo(game);
    const result = Games.fiveHundred.applyIndividualRound(
      game, bidderIdx, UI._selectedContract, false, opponentTricks
    );
    this.commitUndo(game);
    const gainText = result.pointsPerOpposingTrick === null
      ? `${game.players[1 - bidderIdx].name} +${result.opponentPointsPool} pts`
      : `bassin ${result.opponentPointsPool} pts · ${result.pointsPerOpposingTrick} pts/levée`;
    await DB.save('games', game);
    const next = game.status === 'finished' ? null : Games.fiveHundred.nextBidder(game);
    Utils.toast(
      next
        ? `❌ Mise perdue : ${gainText} · Prochaine mise : ${next.name}`
        : `🏆 ${game.winnerName} remporte la partie`,
      next ? 'info' : 'success',
      5000
    );

    this.closeAppModal();
    Screens.render_five_hundred();
    if (game.status !== 'finished') setTimeout(() => UI.announceFhStarter(true), 120);
  },

  updateFhSubmitBtn() {
    this.renderFhNextBar();
  },

  async fhApplyResult(success) {
    if (UI._selectedContract === null || UI._selectedTeam === null) return;
    this.unlockFhSound();
    const game = State.currentGame;
    if (game.mode === 'individual') return;
    const seats = Games.fiveHundred.ensureTableSetup(game);
    const bidderSeatIdx = UI._selectedTeam;
    const bidder = seats[bidderSeatIdx];
    if (!bidder || !Number.isInteger(bidder.teamIdx)) return;
    const biddingTeamIdx = bidder.teamIdx;
    const contract = UI._selectedContract;
    // Un double appui ne doit pas enregistrer la donne deux fois.
    UI._selectedTeam = null;
    const biddingTeamName = game.teams[biddingTeamIdx].name;
    this.beginUndo(game);
    const result = Games.fiveHundred.applyContract(game, biddingTeamIdx, contract, success, bidderSeatIdx);
    this.commitUndo(game);
    await DB.save('games', game);

    const next = result.nextBidder;
    const awarded = result.awardedTeam?.name || '';
    const isSeriesFinished = !!result.gameCompletion?.seriesWon;
    Utils.toast(
      isSeriesFinished
        ? `🏆 Série terminée : ${result.gameCompletion.seriesWinner.name} gagne ${game.series.wins[0]}-${game.series.wins[1]}`
        : success
          ? `✅ ${bidder.name} (${biddingTeamName}) +${result.awardedPoints} pts · Prochaine mise : ${next.name}`
          : `❌ ${bidder.name} chute ${Games.fiveHundred.isGameContract(contract) ? 'la Partie' : Games.fiveHundred.contractLabel(contract)} : +${result.awardedPoints} pts à ${awarded} · Prochaine mise : ${next.name}`,
      isSeriesFinished ? 'success' : (success ? 'success' : 'info'),
      5000
    );

    UI._selectedContract = null;
    UI._selectedTeam = null;

    if (result.gameCompletion) {
      const gc = result.gameCompletion;
      const series = game.series;
      if (gc.seriesWon) {
        await DB.save('games', game);
        alert(`Série gagnée par ${gc.seriesWinner.name} ! Résultat : ${series.wins[0]} - ${series.wins[1]}.`);
      } else {
        alert(`Partie ${gc.result.gameNumber} gagnée par ${gc.result.winnerTeamName}. Série : ${series.wins[0]} - ${series.wins[1]}. Les scores repartent à 0 pour la prochaine partie.`);
      }
    }

    this.closeAppModal();
    Screens.render_five_hundred();
    if (game.status !== 'finished') setTimeout(() => UI.announceFhStarter(true), 120);
  },

  /** Partie nulle depuis la barre du bas : une confirmation évite un toucher accidentel. */
  async fhNullDealConfirm() {
    const points = await DB.getSetting('fiveHundredNullPoints', DEFAULT_FIVE_HUNDRED_NULL_POINTS);
    const game = State.currentGame;
    if (!game || game.type !== 'fiveHundred') return;
    const who = game.mode === 'individual' ? 'un joueur' : 'une équipe';
    if (!confirm(`Enregistrer une partie nulle? (+${points} points ${Games.fiveHundred.nullDealTarget(game)}, sauf si ${who} atteindrait 1000)`)) return;
    await this.fhNullDeal();
  },

  async fhNullDeal() {
    this.unlockFhSound();
    const game = State.currentGame;
    if (!game || game.type !== 'fiveHundred' || game.status === 'finished') return;
    const configuredPoints = await DB.getSetting('fiveHundredNullPoints', DEFAULT_FIVE_HUNDRED_NULL_POINTS);
    this.beginUndo(game);
    const result = Games.fiveHundred.applyNullDeal(game, configuredPoints);
    this.commitUndo(game);
    await DB.save('games', game);

    if (result.appliedPoints > 0) {
      Utils.toast(`Partie nulle : +${result.appliedPoints} ${Games.fiveHundred.nullDealTarget(game)} · Prochaine mise : ${result.nextBidder.name}`, 'info', 4500);
    } else {
      const blocked = result.blockedTeams.map(t => t.name).join(' / ');
      Utils.toast(`Partie nulle : aucun point ajouté, car ${blocked} atteindrait 1000. Prochaine mise : ${result.nextBidder.name}`, 'info', 5200);
    }
    this.closeAppModal();
    Screens.render_five_hundred();
    setTimeout(() => UI.announceFhStarter(true), 120);
  },

  async fhApplyTeamAward() {
    if (UI._selectedContract === null || UI._selectedTeam === null) return;
    this.unlockFhSound();
    const game = State.currentGame;
    if (!game || game.mode !== 'teams') return;
    const contract = UI._selectedContract;
    const result = Games.fiveHundred.applyAwardedContract(game, UI._selectedTeam, contract);
    await DB.save('games', game);

    const next = result.nextBidder;
    const awarded = result.awardedTeam?.name || '';
    const isSeriesFinished = !!result.gameCompletion?.seriesWon;
    Utils.toast(
      isSeriesFinished
        ? `🏆 Série terminée : ${result.gameCompletion.seriesWinner.name} gagne ${game.series.wins[0]}-${game.series.wins[1]}`
        : `✅ ${awarded} +${Games.fiveHundred.contractPoints(game, contract)} pts · Prochaine mise : ${next.name}`,
      'success',
      5000
    );

    if (result.gameCompletion) {
      const gc = result.gameCompletion;
      const series = game.series;
      if (gc.seriesWon) {
        await DB.save('games', game);
        alert(`Série gagnée par ${gc.seriesWinner.name} ! Résultat : ${series.wins[0]} - ${series.wins[1]}.`);
      } else {
        alert(`Partie ${gc.result.gameNumber} gagnée par ${gc.result.winnerTeamName}. Série : ${series.wins[0]} - ${series.wins[1]}. Les scores repartent à 0 pour la prochaine partie.`);
      }
    }

    this.closeAppModal();
    Screens.render_five_hundred();
    if (game.status !== 'finished') setTimeout(() => UI.announceFhStarter(true), 120);
  },

  async fhApplyIndividualSuccess() {
    this.unlockFhSound();
    const game = State.currentGame;
    if (!game || game.mode !== 'individual' || UI._selectedContract === null || UI._selectedTeam === null) return;

    const bidderIdx = UI._selectedTeam;
    // Un double appui ne doit pas enregistrer la donne deux fois.
    UI._selectedTeam = null;
    this.beginUndo(game);
    const result = Games.fiveHundred.applyIndividualRound(game, bidderIdx, UI._selectedContract, true, []);
    this.commitUndo(game);
    await DB.save('games', game);
    const next = game.status === 'finished' ? null : Games.fiveHundred.nextBidder(game);
    Utils.toast(
      next ? `✅ Mise gagnée : +${result.contractPoints} pts · Prochaine mise : ${next.name}` : `🏆 ${game.winnerName} remporte la partie`,
      'success',
      4200
    );

    this.closeAppModal();
    Screens.render_five_hundred();
    if (game.status !== 'finished') setTimeout(() => UI.announceFhStarter(true), 120);
  },

  renderFhManualAdjust() {
    const game = State.currentGame;
    if (!game) return;
    const list = game.mode === 'individual' ? game.players : game.teams;
    ['fh-adjust-entity','fh-modal-adjust-entity'].forEach((id) => {
      const sel = document.getElementById(id);
      if (sel) sel.innerHTML = list.map((e, i) => `<option value="${i}">${Utils.esc(e.name)}</option>`).join('');
    });
  },

  fhAdjustInputBy(delta) {
    const input = document.getElementById('fh-modal-adjust-value') || document.getElementById('fh-adjust-value');
    if (!input) return;
    const current = Math.max(0, parseInt(input.value || '0', 10) || 0);
    input.value = Math.max(0, current + delta);
  },

  fhAdjustHoldStart(sign, event) {
    if (event?.button !== undefined && event.button !== 0) return;
    this.fhAdjustHoldEnd();
    this._fhAdjustLongPress = false;
    this._fhAdjustSuppressClick = false;
    this._fhAdjustHoldTimer = setTimeout(() => {
      this._fhAdjustLongPress = true;
      this._fhAdjustSuppressClick = true;
      this.fhAdjustInputBy(sign * 50);
      this._fhAdjustHoldInterval = setInterval(() => this.fhAdjustInputBy(sign * 50), 250);
    }, 550);
  },

  fhAdjustHoldEnd(event) {
    if (this._fhAdjustHoldTimer) clearTimeout(this._fhAdjustHoldTimer);
    if (this._fhAdjustHoldInterval) clearInterval(this._fhAdjustHoldInterval);
    this._fhAdjustHoldTimer = null;
    this._fhAdjustHoldInterval = null;
  },

  fhAdjustButtonClick(sign, event) {
    if (this._fhAdjustSuppressClick || this._fhAdjustLongPress) {
      if (event) event.preventDefault();
      this._fhAdjustSuppressClick = false;
      this._fhAdjustLongPress = false;
      return;
    }
    this.fhManualAdjust(sign);
  },

  async fhManualAdjust(sign) {
    const game = State.currentGame;
    const idx = parseInt((document.getElementById('fh-modal-adjust-entity')?.value ?? document.getElementById('fh-adjust-entity')?.value ?? 0), 10);
    const raw = Math.abs(parseInt((document.getElementById('fh-modal-adjust-value')?.value ?? document.getElementById('fh-adjust-value')?.value ?? 0), 10));
    if (!raw) {
      Utils.toast('Entrez un nombre de points', 'error');
      return;
    }
    if (await this.fhManualAdjustPasswordRequired()) {
      const authorized = await Security.require('manualAdjust', 'Mot de passe requis pour l’ajustement manuel / pénalité :');
      if (!authorized) return;
    }
    const result = Games.fiveHundred.adjustScore(game, idx, raw * sign);
    await DB.save('games', game);
    Utils.toast(`Ajustement ${Utils.signed(result.delta)} pts`, result.delta < 0 ? 'error' : 'success');
    const input = document.getElementById('fh-modal-adjust-value') || document.getElementById('fh-adjust-value');
    if (input) input.value = await DB.getSetting('fiveHundredManualAdjustPoints', DEFAULT_FIVE_HUNDRED_MANUAL_ADJUST_POINTS);
    this.closeAppModal();
    Screens.render_five_hundred();
  },

  /* ─── GÉNÉRIQUE ─── */
  async genericApply(playerIdx, sign) {
    const deltaInput = document.getElementById(`generic-delta-${playerIdx}`);
    const raw  = parseInt(deltaInput?.value || 0);
    if (raw === 0 || isNaN(raw)) { Utils.toast('Entrez un nombre', 'error'); return; }
    const delta = Math.abs(raw) * sign;

    const game   = State.currentGame;
    const result = Games.generic.changeScore(game, playerIdx, delta);
    await DB.save('games', game);

    const scoreEl = document.getElementById(`generic-score-${playerIdx}`);
    if (scoreEl) {
      scoreEl.textContent = result.newValue;
      scoreEl.className   = `score ${result.newValue < 0 ? 'negative' : ''}`;
    }

    Utils.toast(`${game.players[playerIdx].name} : ${Utils.signed(delta)} pts`, 'success');
    deltaInput.value = 0;

    if (result.winner) {
      Utils.toast(`🏆 ${result.winner.name} remporte la partie !`, 'success', 4000);
      Screens.render_generic();
    }
  },

  /* ─── EXPORT / IMPORT ─── */
  getLocalPreferences() {
    const values = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key !== null) values[key] = localStorage.getItem(key);
    }
    return values;
  },

  restoreLocalPreferences(values = {}) {
    localStorage.clear();
    Object.entries(values || {}).forEach(([key, value]) => {
      if (value !== null && value !== undefined) localStorage.setItem(key, String(value));
    });
  },

  /** Partage la sauvegarde complète (OneDrive, Drive, courriel…) avec le menu de partage d'Android. */
  async shareBackup() {
    const { data, games } = await this.buildBackupData();
    const text = JSON.stringify(data, null, 2);
    const base = `scorekeeper-backup-${new Date().toISOString().slice(0,10)}`;
    // Chrome sur Android refuse au partage les fichiers .json, même quand canShare() répond oui :
    // la sauvegarde part donc directement en .json.txt (accepté aussi par « Restaurer »).
    const file = new File([text], `${base}.json.txt`, { type: 'text/plain' });
    if (!navigator.share || !navigator.canShare || !navigator.canShare({ files: [file] })) {
      Utils.toast('Le partage n’est pas offert sur cet appareil : la sauvegarde est téléchargée à la place.', 'info', 4500);
      return this.exportData();
    }
    try {
      await navigator.share({ files: [file], title: 'Sauvegarde ScoreKeeper Pro' });
    } catch (err) {
      if (err?.name === 'AbortError') { Utils.toast('Partage annulé', 'info'); return; }
      console.warn('Partage de la sauvegarde refusé :', err);
      Utils.toast(`Le partage a échoué (${err?.name || 'erreur'}) : la sauvegarde est téléchargée à la place.`, 'info', 4500);
      return this.exportData();
    }
    localStorage.setItem('lastFullBackupAt', String(Date.now()));
    Utils.toast(`Sauvegarde partagée : ${games.length} partie(s)`, 'success', 3500);
    if (State.currentScreen === 'home') Screens.render_home();
  },

  async buildBackupData() {
    const [games, settings, logs] = await Promise.all([
      DB.getAll('games'),
      DB.getAll('settings'),
      DB.getAll('logs'),
    ]);
    const data = {
      format: 'scorekeeper-pro-full-backup',
      formatVersion: 3,
      version: APP_VERSION,
      timersIncluded: true,
      statsFormulaVersions: { impactIndex: IMPACT_INDEX_FORMULA_VERSION },
      exportedAt: new Date().toISOString(),
      data: { games, settings, logs, localStorage: this.getLocalPreferences() },
      // Conserver ces champs au premier niveau pour compatibilité avec les anciennes versions.
      games, settings, logs,
      localStorage: this.getLocalPreferences(),
    };
    return { data, games };
  },

  async exportData() {
    const [games, settings, logs] = await Promise.all([
      DB.getAll('games'),
      DB.getAll('settings'),
      DB.getAll('logs'),
    ]);

    const data = {
      format: 'scorekeeper-pro-full-backup',
      formatVersion: 3,
      version: APP_VERSION,
      timersIncluded: true,
      statsFormulaVersions: { impactIndex: IMPACT_INDEX_FORMULA_VERSION },
      exportedAt: new Date().toISOString(),
      data: {
        games,
        settings,
        logs,
        localStorage: this.getLocalPreferences(),
      },
      // Conserver ces champs au premier niveau pour compatibilité avec les anciennes versions.
      games,
      settings,
      logs,
      localStorage: this.getLocalPreferences(),
    };

    Utils.downloadJSON(data, `scorekeeper-backup-${new Date().toISOString().slice(0,10)}.json`);
    // Date affichée à l'accueil pour rappeler de sauvegarder régulièrement.
    localStorage.setItem('lastFullBackupAt', String(Date.now()));
    Utils.toast(`Sauvegarde complète : ${games.length} partie(s)`, 'success', 3500);
    if (State.currentScreen === 'home') Screens.render_home();
  },

  async exportCurrentGame() {
    if (!State.currentGame) return;
    const game = State.currentGame;
    Utils.downloadJSON({
      version: APP_VERSION,
      timersIncluded: true,
      statsFormulaVersions: { impactIndex: IMPACT_INDEX_FORMULA_VERSION },
      exportedAt: new Date().toISOString(),
      game,
    }, `partie-${game.type}-${new Date().toISOString().slice(0,10)}.json`);
    Utils.toast('Partie exportée !', 'success');
  },

  importData() {
    const input = document.createElement('input');
    input.type  = 'file';
    input.accept = '.json,.txt,application/json,text/plain';
    input.onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;

      try {
        const text = await file.text();
        const raw = JSON.parse(text);

        if (raw.game) {
          // Import d'une seule partie : conserver le comportement historique de fusion.
          GameTimer.migrate(raw.game);
          await DB.save('games', raw.game);
          Utils.toast('Partie importée !', 'success');
          await Screens.render_home();
          return;
        }

        const payload = raw.data && typeof raw.data === 'object' ? raw.data : raw;
        if (!Array.isArray(payload.games)) throw new Error('Aucune partie dans la sauvegarde');

        const isFullBackup = raw.format === 'scorekeeper-pro-full-backup' ||
          Array.isArray(payload.settings) || Array.isArray(payload.logs) || payload.localStorage;

        if (isFullBackup) {
          const confirmed = confirm(
            `Restaurer cette sauvegarde complète ?\n\n` +
            `${payload.games.length} partie(s) seront restaurée(s). ` +
            `Les données actuellement présentes sur cet appareil seront remplacées.`
          );
          if (!confirmed) return;

          // Remplacement complet : garantit qu'un nouvel appareil reproduit la sauvegarde
          // sans conserver de données résiduelles d'une installation précédente.
          await Promise.all([DB.clear('games'), DB.clear('settings'), DB.clear('logs')]);

          for (const g of payload.games || []) { GameTimer.migrate(g); await DB.save('games', g); }
          for (const setting of payload.settings || []) await DB.save('settings', setting);
          for (const log of payload.logs || []) await DB.save('logs', log);
          // Les anciennes sauvegardes ne contiennent pas nécessairement les mots de passe.
          // Dans ce cas, recréer les valeurs par défaut dans les paramètres.
          await Security.ensureDefaults();
          // Les sauvegardes v1.35+ contiennent les préférences locales.
          // Un ancien export qui n'en contient pas ne doit pas effacer celles de l'appareil.
          if (payload.localStorage && typeof payload.localStorage === 'object') {
            this.restoreLocalPreferences(payload.localStorage);
          }

          State.currentGame = null;
          Utils.toast(
            `Restauration complète : ${payload.games.length} partie(s), paramètres et préférences`,
            'success',
            4500
          );
          Router.go('home');
          return;
        }

        // Ancien export ne contenant que les parties : fusion non destructive.
        for (const g of payload.games) { GameTimer.migrate(g); await DB.save('games', g); }
        Utils.toast(`${payload.games.length} partie(s) importée(s)`, 'success');
        await Screens.render_home();
      } catch (err) {
        console.error('[Import]', err);
        Utils.toast('Fichier de sauvegarde invalide', 'error');
      } finally {
        input.value = '';
      }
    };
    input.click();
  },

  openStatsPlayerBreakdown(playerKey, scope = 'impact') {
    const context = UI._statsPlayerBreakdownContext;
    if (!context || !playerKey) return;

    const key = Stats.nameKey(playerKey);
    const impactScope = scope !== 'wins';
    const gameKey = (r) => `${r.sourceGameId || ''}|${r.seriesGameNumber || 1}`;
    const sourceGames = impactScope
      ? (context.records || []).filter(r => r.gameType === 'fiveHundred' && r.mode === 'teams')
      : (context.records || []);
    const playerGames = sourceGames
      .filter(r => (r.players || []).some(name => Stats.nameKey(name) === key))
      .slice()
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const selectedKeys = new Set(playerGames.map(gameKey));
    const playerContracts = (context.contractRecords || [])
      .filter(c => Stats.nameKey(c.player) === key && selectedKeys.has(gameKey(c)))
      .slice()
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const displayName = playerGames
      .flatMap(r => r.players || [])
      .find(name => Stats.nameKey(name) === key)
      || playerContracts.find(c => Stats.nameKey(c.player) === key)?.player
      || playerKey;

    const wins = playerGames.filter(r => (r.winnerPlayers || []).some(name => Stats.nameKey(name) === key)).length;
    const success = playerContracts.filter(c => c.success).length;
    const failed = playerContracts.length - success;
    const totalImpact = playerContracts.reduce((sum, c) => sum + (Number(c.netImpact) || 0), 0);
    const filterText = [
      context.filters?.game,
      context.filters?.mode,
      context.filters?.period,
      context.filters?.gameCount,
    ].filter(Boolean).join(' · ');

    const gamesByKey = new Map(playerGames.map(g => [gameKey(g), g]));
    const teamForPlayer = (g) => (g?.teams || []).find(t => (t.members || []).some(name => Stats.nameKey(name) === key)) || null;
    const scoreLine = (g) => {
      if (!(g?.teams || []).length) return '';
      return g.teams.map((t, idx) => `${Stats.teamLabel(t.members || [])}: ${Number(g.finalScores?.[idx]) || 0}`).join(' · ');
    };
    const timeOnly = (iso) => {
      if (!iso) return '';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '';
      return d.toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' });
    };

    const contractRows = playerContracts.map((c, idx) => {
      const g = gamesByKey.get(gameKey(c));
      const net = Number(c.netImpact) || 0;
      const contractPoints = Number(c.contractPoints) || 0;
      const awardedPoints = Number(c.awardedPoints) || 0;
      const pointsText = c.success ? Utils.signed(contractPoints) : Utils.signed(-awardedPoints);
      const wonGame = !!g && (g.winnerPlayers || []).some(name => Stats.nameKey(name) === key);
      const hasWinner = !!g && (g.winnerPlayers || []).length > 0;
      const gameOutcome = hasWinner ? (wonGame ? 'Victoire' : 'Défaite') : 'Sans gagnant';
      const playerTeam = teamForPlayer(g);
      const dateText = c.date ? Utils.formatDate(c.date) : '';
      const detailRows = [
        `<div><span>Partie reliée</span><strong>Partie ${c.seriesGameNumber || g?.seriesGameNumber || 1}</strong></div>`,
        dateText ? `<div><span>Date et heure</span><strong>${Utils.esc(dateText)}</strong></div>` : '',
        timeOnly(c.date) ? `<div><span>Heure</span><strong>${Utils.esc(timeOnly(c.date))}</strong></div>` : '',
        playerTeam ? `<div><span>Équipe</span><strong>${Utils.esc(Stats.teamLabel(playerTeam.members || []))}</strong></div>` : '',
        g ? `<div><span>Résultat de la partie</span><strong class="${wonGame ? 'is-success' : (hasWinner ? 'is-fail' : '')}">${Utils.esc(gameOutcome)}</strong></div>` : '',
        Number.isInteger(c.bidPosition) ? `<div><span>Position de mise</span><strong>${c.bidPosition}${c.openingBidder ? ` · ouverture ${Utils.esc(c.openingBidder)}` : ''}</strong></div>` : '',
        `<div><span>Valeur du contrat</span><strong>${contractPoints} pts</strong></div>`,
        !c.success ? `<div><span>Points concédés</span><strong>${awardedPoints} pts</strong></div>` : '',
      ].filter(Boolean).join('');

      return `<details class="stats-player-breakdown-contract-item" ${idx === 0 ? 'open' : ''}>
        <summary>
          <span class="stats-player-breakdown-contract-name">
            <strong>${Utils.esc(Stats.contractDisplayLabel(c.contract))}</strong>
            <small>${Utils.esc(c.success ? 'Contrat réussi' : 'Contrat perdu')}</small>
          </span>
          <span class="stats-player-breakdown-result ${c.success ? 'is-success' : 'is-fail'}">${c.success ? 'Réussi' : 'Perdu'}</span>
          <strong class="${net >= 0 ? 'stats-net-positive' : 'stats-net-negative'}">${Utils.esc(pointsText)}</strong>
        </summary>
        <div class="stats-player-breakdown-contract-detail">
          ${detailRows}
          ${scoreLine(g) ? `<div class="stats-player-breakdown-contract-score"><span>Score final</span><strong>${Utils.esc(scoreLine(g))}</strong></div>` : ''}
        </div>
      </details>`;
    }).join('');

    const breakdownNote = impactScope
      ? `Cette ventilation affiche directement les contrats de ${displayName} retenus par les filtres du classement, du plus récent au plus ancien. Leur somme correspond à l'impact net utilisé dans le classement principal.`
      : `Cette ventilation affiche directement les contrats de ${displayName} provenant des parties retenues par les filtres. Clique sur un contrat pour voir la partie reliée, l'heure et les détails du résultat.`;
    const impactLabel = impactScope ? 'Impact net' : 'Impact 500';

    const body = `<div class="stats-player-breakdown">
      <div class="stats-player-breakdown-note">${Utils.esc(breakdownNote)}</div>
      ${filterText ? `<div class="stats-player-breakdown-filters">${Utils.esc(filterText)}</div>` : ''}
      <div class="stats-player-breakdown-kpis">
        <div><span>${Utils.esc(impactLabel)}</span><strong class="${totalImpact >= 0 ? 'stats-net-positive' : 'stats-net-negative'}">${Utils.signed(totalImpact)}</strong></div>
        <div><span>Victoires</span><strong>${wins}/${playerGames.length}</strong></div>
        <div><span>Contrats R/P</span><strong>${success}/${failed}</strong></div>
      </div>
      <div class="stats-player-breakdown-help">Clique sur un contrat pour afficher sa partie reliée, sa date et son heure, l'équipe, le résultat de la partie, la position de mise et le score final. Les ajustements manuels et les parties nulles ne sont pas attribués à l'impact net individuel.</div>
      <div class="stats-player-breakdown-contract-list">${contractRows || `<div class="stats-player-breakdown-empty">Aucun contrat pris par ${Utils.esc(displayName)} dans les données correspondant aux filtres actuels.</div>`}</div>
    </div>`;

    this.openAppModal(`${impactScope ? 'Ventilation des contrats' : 'Contrats de'} ${displayName}`, body);
  },

  openStatsInfo(key) {
    const infos = {
      impactRanking: ['Classement par impact net', 'Classement principal du 500 en équipes. Impact net = points produits par les contrats réussis moins les points concédés à l’adversaire lors des contrats perdus. Le trophée va au meilleur impact net. Clique sur le prénom d’un joueur pour voir directement les contrats qui composent exactement ce total. Chaque contrat peut être ouvert pour afficher la partie reliée, la date, l’heure et les détails du résultat.'],
      strengths: ['Points forts et recommandations', 'Le point fort suit une hiérarchie stricte : 1) meilleur impact net, 2) meilleur indice d’impact, 3) meilleur ratio victoires/défaites, 4) meilleur taux de réussite des contrats, 5) plus forte fréquence de prise, 6) meilleur finisseur, 7) audacieux efficace, 8) polyvalent. La recommandation est calculée séparément : elle cible le levier d’amélioration le plus pertinent selon le bilan des contrats et les composantes pondérées de l’indice d’impact. Un impact net négatif ou des gros contrats souvent perdus sont traités en priorité.'],
      winsPlayers: ['Victoires par joueur', 'V/G = victoires sur parties jouées. Une partie d’une série compte comme une partie distincte. Ce classement mesure le résultat final, sans tenir compte directement de la valeur des contrats.'],
      winsTeams: ['Victoires par équipe', 'V/G = victoires sur parties jouées pour chaque duo. Les équipes sont comparées selon leur pourcentage de victoires dans les filtres actuels.'],
      advanced: ['Statistiques avancées 500', 'Analyse les contrats pris par les joueurs : fréquence, réussite, impact net, rôle dans les victoires, partenariats, position de parole, tendances, records et indice d’impact.'],
      history: ['Historique détaillé des parties', 'Chaque partie terminée peut être ouverte pour consulter les équipes, le score, la durée, les statistiques des quatre joueurs et tous les contrats dans leur ordre chronologique.'],
      netImpact: ['Impact net', 'Impact net = points des contrats réussis − points accordés aux adversaires à cause des contrats perdus. Un résultat positif signifie que les contrats du joueur ont produit un gain net pour son équipe.'],
      impactIndex: ['Indice d’impact', 'Score composite sur 10. Formule v1 : 35 % taux de victoire, 25 % réussite des contrats, 20 % efficacité en points, 10 % contribution aux victoires et 10 % contrats finisseurs. Il complète l’impact net mais ne détermine pas le trophée principal.'],
      partnerships: ['Partenariats', 'Compare les duos réellement formés : parties, victoires, contrats réussis et impact net. Cela permet de distinguer la performance d’un joueur de l’effet de son partenaire.'],
      bidders: ['Preneurs et efficacité', 'Pris = nombre de contrats pris. R/P = réussis/perdus. Réussite = contrats réussis ÷ contrats pris. Net = impact net cumulé des contrats du joueur.'],
      teamImpact: ['Impact dans l’équipe', 'Impact V = victoires où le joueur a lui-même réussi au moins un contrat. Finisseur = contrat réussi par ce joueur qui termine directement une partie gagnante. Part prise = proportion des contrats disponibles qu’il a pris.'],
      bidPosition: ['Position de parole', '1er = joueur qui ouvrait les enchères sur la donne. Les positions suivantes suivent l’ordre de table. Le taux de réussite montre dans quelle position les contrats pris ont le mieux fonctionné.'],
      profiles: ['Profils et indice d’impact', 'Regroupe les statistiques individuelles du joueur, ses partenaires, adversaires, séries, contrat préféré, historique d’évolution et l’indice d’impact sur 10.'],
      records: ['Records', 'Records calculés dans les filtres courants : gros contrat, comeback, activité, impact sur une partie, séries de victoires et durée des parties.'],
      contractHistory: ['Fréquence par contrat', 'Regroupe chaque type de contrat, le nombre de tentatives, les preneurs, les réussites et les dates. Les anciennes donnes sans preneur identifié ne peuvent pas être attribuées rétroactivement.'],
      winRate: ['Taux de victoire', 'Pourcentage de parties terminées gagnées par le joueur ou l’équipe dans les filtres actuels.'],
      successRate: ['Réussite des contrats', 'Nombre de contrats réussis ÷ nombre de contrats pris. Cette statistique ne tient pas compte à elle seule de la valeur des contrats.'],
      takeRate: ['Fréquence de prise', 'Part des contrats disponibles pris par le joueur pendant les parties où il était présent. Une valeur élevée indique qu’il prend souvent la responsabilité de la mise.'],
      valueEfficiency: ['Efficacité en points', 'Compare la valeur des points obtenus par les contrats réussis à la valeur totale engagée. Elle pénalise les échecs coûteux et complète le simple taux de réussite.'],
      finisher: ['Contrat finisseur', 'Dernier contrat réussi par un joueur qui fait atteindre le seuil de victoire à son équipe et termine la partie.'],
      filters: ['Filtres statistiques', 'Tous les classements et statistiques sont recalculés selon le jeu, le mode, le joueur, l’équipe, la période, le nombre de parties retenues et le minimum de parties. Le filtre Parties conserve les N parties terminées les plus récentes après application des autres filtres.']
    };
    const item = infos[key];
    if (!item) return;
    this.openAppModal(item[0], `<div class="stats-info-modal-text">${Utils.esc(item[1])}</div>`);
  },

  refreshStats() { Screens.render_stats(); },

  /** Puces de jeu de l'écran des statistiques : elles pilotent les filtres « Jeu » et « Mode ». */
  STATS_GAME_CHIPS: [
    ['all', 'Tous les jeux', 'var(--accent)', 'all', 'all'],
    ['fiveHundredTeams', '500 en équipe', 'var(--game-fiveh)', 'fiveHundred', 'teams'],
    ['fiveHundredSolo', '500 individuel', 'var(--game-fiveh)', 'fiveHundred', 'individual'],
    ['hearts', 'Dame de Pique', 'var(--game-hearts)', 'hearts', 'all'],
    ['magic', 'Magic', 'var(--game-magic)', 'magic', 'all'],
    ['generic', 'Générique', 'var(--game-generic)', 'generic', 'all'],
  ],

  renderStatsGameChips() {
    const wrap = document.getElementById('stats-game-chips');
    if (!wrap) return;
    const current = this._statsGameKey || 'all';
    wrap.innerHTML = this.STATS_GAME_CHIPS.map(([key, label, color]) =>
      `<button type="button" class="history-chip ${current === key ? 'active' : ''}" style="--game-color:${color}" aria-pressed="${current === key}" onclick="UI.setStatsGame('${key}')">${label}</button>`
    ).join('');
  },

  setStatsGame(key) {
    const chip = this.STATS_GAME_CHIPS.find(c => c[0] === key) || this.STATS_GAME_CHIPS[0];
    this._statsGameKey = chip[0];
    const gameSel = document.getElementById('stats-game-filter');
    const modeSel = document.getElementById('stats-mode-filter');
    if (gameSel) gameSel.value = chip[3];
    if (modeSel) modeSel.value = chip[4];
    UnifiedStats.selectedPlayer = null;
    Screens.render_stats();
  },

  async resetAllStats() {
    const authorized = await Security.require('statsReset', 'Mot de passe requis pour réinitialiser toutes les statistiques :');
    if (!authorized) return;

    const confirmed = confirm(
      'Réinitialiser toutes les statistiques ?\n\n' +
      'Les statistiques repartiront de 0 dès maintenant. Les parties archivées, historiques et sauvegardes ne seront pas supprimés.'
    );
    if (!confirmed) return;

    const resetAt = new Date().toISOString();
    await DB.setSetting('statsResetAt', resetAt);
    await Screens.render_stats();
    Utils.toast('Toutes les statistiques ont été réinitialisées', 'success', 4000);
  },

  async resetAllData() {
    const authorized = await Security.require('dataReset', 'Mot de passe requis pour réinitialiser toutes les données :');
    if (!authorized) return;

    const confirmed = confirm(
      'RÉINITIALISER TOUTES LES DONNÉES ?\n\n' +
      'Cette action supprimera définitivement toutes les parties, tous les historiques, toutes les statistiques et toutes les préférences enregistrées sur cet appareil.\n\n' +
      'Les valeurs par défaut de ScoreKeeper Pro seront conservées. Cette action est irréversible sauf si vous possédez une sauvegarde JSON.'
    );
    if (!confirmed) return;

    await Promise.all([
      DB.clear('games'),
      DB.clear('logs'),
      DB.clear('settings'),
    ]);

    // Les préférences personnalisées sont supprimées afin que les valeurs
    // codées par défaut dans l'application redeviennent effectives.
    localStorage.clear();
    await Security.ensureDefaults();
    State.currentGame = null;

    Utils.toast('Toutes les données ont été réinitialisées', 'success', 4200);
    Router.go('home');
  },

  /** Garantit qu'une partie archivée possède un gagnant exploitable par les statistiques. */
  resolveWinnerBeforeArchive(game) {
    if (game.winnerName) return true;
    const inferred = Stats.inferWinnerName(game);
    if (inferred) { game.winnerName = inferred; return true; }

    const candidates = game.mode === 'teams'
      ? (game.teams || []).map(t => t.name)
      : (game.players || []).map(p => p.name);
    if (!candidates.length) return true;
    const answer = prompt(`Qui a gagné ?\n${candidates.map((n,i)=>`${i+1}. ${n}`).join('\n')}\n\nEntrez le numéro du gagnant.`);
    if (answer === null) return confirm('Archiver sans gagnant ? Cette partie ne comptera pas comme victoire dans les statistiques.');
    const idx = parseInt(answer, 10) - 1;
    if (idx < 0 || idx >= candidates.length) {
      Utils.toast('Gagnant invalide', 'error');
      return false;
    }
    game.winnerName = candidates[idx];
    return true;
  },

  /* ─── FIN DE PARTIE ─── */
  async endGame() {
    if (!State.currentGame) return;
    const game = State.currentGame;
    const isUnfinishedSeries = game.type === 'fiveHundred' && game.mode === 'teams' && game.series && !game.series.finished && game.series.games.length > 0;
    const msg = isUnfinishedSeries
      ? `La série n'est pas terminée (${game.series.wins[0]}-${game.series.wins[1]}). Archiver quand même ? Les parties déjà complétées resteront dans les statistiques.`
      : 'Terminer la partie ? Elle sera archivée.';
    if (!confirm(msg)) return;
    await this.archiveCurrentGame();
  },

  /** Quitte la partie de 500 sans gagnant et sans la compter dans les statistiques. */
  async abandonGame() {
    const game = State.currentGame;
    if (!game || game.type !== 'fiveHundred' || this.fhGameOver(game)) return;
    const completed = game.series?.games?.length || 0;
    const msg = completed
      ? `Abandonner la partie en cours et la série (${game.series.wins[0]}-${game.series.wins[1]})? La partie en cours ne comptera pas dans les statistiques. Les parties déjà complétées y resteront.`
      : 'Abandonner la partie? Il n\'y aura pas de gagnant et elle ne comptera pas dans les statistiques.';
    if (!confirm(msg)) return;
    const now = new Date().toISOString();
    if (game.mode === 'teams') {
      if (game.series?.currentSetStartedAt) GameTimer.finishSet(game, now, game.series.gameNumber || 1, true);
      GameTimer.finishGame(game, now, false);
    } else {
      GameTimer.finishGame(game, now, true);
    }
    game.status = 'abandoned';
    game.finishedAt = now;
    game.updatedAt = now;
    await DB.save('games', game);
    State.currentGame = null;
    Utils.toast('Partie abandonnée', 'info');
    Router.go('home');
  },

  /** Archive la partie finie et en commence une autre : mêmes joueurs, mêmes places, mêmes réglages. */
  async rematch() {
    const old = State.currentGame;
    if (!old || this._rematchBusy || !['fiveHundred', 'hearts'].includes(old.type)) return;
    this._rematchBusy = true;
    try {
      if (old.type === 'fiveHundred') this.unlockFhSound();
      if (!await this.archiveCurrentGame(false)) return;

      let game;
      if (old.type === 'hearts') {
        game = Games.hearts.create(old.players.map(p => p.name));
      } else {
        const F = Games.fiveHundred;
        const names = F.tablePlayers(old).map(p => p.name);
        if (old.mode === 'individual') {
          game = F.createIndividual(names);
          game.players = names.map(name => ({ name, score: 0 }));
        } else {
          game = F.createTeams(null, null, names, old.series?.bestOf || 3);
          game.tablePlayers.forEach((p, i) => { p.name = names[i]; });
        }
        // Le tour de première mise continue là où la partie précédente s'est arrêtée.
        game.nextBidderIdx = old.nextBidderIdx;
        F.ensureTableSetup(game);
      }

      GameTimer.initialize(game);
      State.currentGame = game;
      await DB.save('games', game);
      Utils.toast('Revanche! La partie précédente est archivée.', 'success');
      Router.go(game.type === 'hearts' ? 'hearts' : 'five-hundred');
      window.scrollTo(0, 0);
      if (game.type === 'fiveHundred') setTimeout(() => UI.announceFhStarter(true), 180);
    } finally {
      this._rematchBusy = false;
    }
  },

  /** Archive la partie courante (gagnant, chronos, statistiques) sans redemander confirmation ; goHome false : rester sur l'écran. */
  async archiveCurrentGame(goHome = true) {
    if (!State.currentGame) return false;
    const game = State.currentGame;
    if (!(game.type === 'fiveHundred' && game.mode === 'teams' && game.series?.games?.length)) {
      if (!this.resolveWinnerBeforeArchive(game)) return false;
    }
    const timerEndedAt = game.finishedAt || new Date().toISOString();
    if (game.type === 'fiveHundred' && game.mode === 'teams') {
      if (!game.series?.finished && game.series?.currentSetStartedAt) {
        GameTimer.finishSet(game, timerEndedAt, game.series?.gameNumber || 1, true);
      }
      GameTimer.finishGame(game, timerEndedAt, false);
    } else {
      GameTimer.finishGame(game, timerEndedAt, true);
    }
    game.status = 'finished';
    game.finishedAt = timerEndedAt;
    await DB.save('games', game);
    State.currentGame = null;
    if (goHome) {
      Utils.toast('Partie terminée et statistiques mises à jour', 'info');
      Router.go('home');
    }
    return true;
  },

  /* ─── RETOUR DEPUIS HISTORIQUE ─── */
  _historyBack() {
    if (!State.currentGame) { Router.go('home'); return; }
    const screenMap = {
      hearts: 'hearts', magic: 'magic',
      fiveHundred: 'five-hundred', generic: 'generic',
    };
    Router.go(screenMap[State.currentGame.type] || 'home');
  },

  /* ─── INSTALLATION PWA ─── */
  async installPWA() {
    if (!State.deferredInstallPrompt) return;
    State.deferredInstallPrompt.prompt();
    const { outcome } = await State.deferredInstallPrompt.userChoice;
    if (outcome === 'accepted') {
      State.deferredInstallPrompt = null;
      document.getElementById('install-banner').style.display = 'none';
      Utils.toast('Application installée !', 'success');
    }
  },
};

/* ================================================================
   SECTION 9 : HTML DES ÉCRANS (injection dynamique)
   ================================================================ */

/** En-tête commun à tous les écrans de partie : retour, titre, sous-titre, chrono et menu. */
function gameHeaderHtml(title, subId, titleId = '', withMenu = true) {
  return `<div class="game-head">
    <button class="btn-back" onclick="Router.go('home')" aria-label="Retour à l'accueil">‹</button>
    <div class="game-head-text">
      <div class="game-head-title"><span class="game-dot" aria-hidden="true"></span><span ${titleId ? `id="${titleId}"` : ''}>${title}</span></div>
      <div class="game-head-sub" id="${subId}"></div>
    </div>
    <div class="game-timer-pill" aria-label="Temps de partie">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M10 2h4"/></svg>
      <strong data-game-timer-value>00:00</strong>
      <span class="visually-hidden" data-game-timer-label></span>
    </div>
    ${withMenu ? `<button class="btn-back" onclick="UI.openGameMenu()" aria-label="Plus d'options">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>
    </button>` : ''}
  </div>`;
}

function buildScreenHTML() {
  document.getElementById('app').innerHTML = `
    <!-- Toast container -->
    <div class="toast-container" id="toast-container"></div>

    <!-- Modale globale : utilisable depuis tous les écrans -->
    <div class="app-modal-overlay" id="app-modal-overlay" onclick="UI.closeModalFromBackdrop(event)" style="display:none">
      <div class="app-modal-card" id="app-modal-card">
        <div class="app-modal-header">
          <div class="app-modal-title" id="app-modal-title"></div>
          <button class="btn-back" onclick="UI.closeAppModal()" aria-label="Fermer">✕</button>
        </div>
        <div class="app-modal-body" id="app-modal-body"></div>
      </div>
    </div>

    <div class="app-shell">
      <div class="screens-wrap">

    <!-- ══ ACCUEIL ══ -->
    <div class="screen active" id="screen-home">
      <div class="home-top">
        <div class="home-brand">
          <span class="home-brand-mark" aria-hidden="true">♠</span>
          <div>
            <div class="home-brand-name">ScoreKeeper Pro</div>
            <div class="home-brand-date"><span id="home-date"></span> · v${APP_VERSION}</div>
          </div>
        </div>
        <button type="button" class="home-more-btn" id="home-more-btn" onclick="UI.openHomeMore()" aria-haspopup="dialog">Plus</button>
        <button type="button" class="home-icon-btn" onclick="Router.go('settings')" aria-label="Réglages">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>
        </button>
      </div>

      <button type="button" id="resume-banner" class="home-resume" style="display:none"></button>

      <section class="home-section">
        <h2 class="home-section-title" style="margin:0">Nouvelle partie</h2>
        <div class="home-tiles">
          ${['fiveHundred', 'hearts', 'magic', 'generic'].map(type => `
            <button type="button" class="home-tile" style="--game-color:${GAME_META[type].color}" onclick="UI.startNewGame('${type}')">
              <span class="home-tile-icon">${GAME_META[type].icon}</span>
              <span><span class="home-tile-name" style="display:block">${GAME_META[type].label}</span><span class="home-tile-desc" style="display:block">${GAME_META[type].desc}</span></span>
            </button>`).join('')}
        </div>
      </section>

      <!-- Sur cellulaire, ce bloc est caché et s'ouvre avec le bouton Plus. -->
      <div class="home-extra" id="home-extra">
      <div id="install-banner" class="install-banner" style="display:none">
        <div class="install-banner-text">Installer l'application sur cet appareil pour un accès rapide</div>
        <button class="btn btn-primary btn-sm" onclick="UI.installPWA()">Installer</button>
      </div>

      <section class="home-section">
        <div class="home-section-head">
          <h2 class="home-section-title" style="margin:0">Derniers résultats</h2>
          <button type="button" class="home-link-btn" onclick="Router.go('games')">Historique complet</button>
        </div>
        <div class="result-list" id="home-recent"></div>
      </section>

      <div class="home-kpis" id="home-kpis"></div>
      </div>
      <div class="bottom-safe"></div>
    </div>

    <!-- ══ HISTORIQUE DE TOUTES LES PARTIES ══ -->
    <div class="screen" id="screen-games">
      <div class="app-header"><div class="header-title">Historique</div></div>
      <div class="history-filter-chips" id="games-filter"></div>
      <div class="setting-sub" id="games-count"></div>
      <div class="result-list" id="games-list"></div>
      <div class="bottom-safe"></div>
    </div>

    <!-- ══ NOUVELLE PARTIE ══ -->
    <div class="screen" id="screen-new-game">
      <div class="app-header">
        <button class="btn-back" onclick="Router.go('home')">‹</button>
        <div class="header-title" id="new-game-title">Nouvelle partie</div>
      </div>

      <input type="hidden" id="new-game-type">
      <div id="new-game-options"></div>

      <button class="btn btn-primary" onclick="UI.createGame()">▶ Démarrer la partie</button>
      <div class="bottom-safe"></div>
    </div>

    <!-- ══ DAME DE PIQUE ══ -->
    <div class="screen game-screen" id="screen-hearts" style="--game-color:var(--game-hearts)">
      ${gameHeaderHtml('Dame de Pique', 'hearts-sub', '', false)}
      <section class="game-scores cols-4" id="hearts-scores" aria-label="Pointage"></section>
      <section class="next-bar" id="hearts-next-bar" aria-label="Prochaine action"></section>
    </div>

    <!-- ══ MAGIC ══ -->
    <div class="screen game-screen" id="screen-magic" style="--game-color:var(--game-magic)">
      ${gameHeaderHtml('Magic', 'magic-sub')}
      <section class="game-panel" aria-label="Valeur des boutons">
        <div class="game-panel-head"><h2 class="game-panel-title">Valeur des boutons + et −</h2></div>
        <div class="magic-quick-amounts">
          ${[1,2,3,5,10,15,20].map(v => `
            <button class="magic-quick-btn ${v===1?'selected':''}" data-val="${v}"
              onclick="UI.setMagicDelta(${v})">${v}</button>
          `).join('')}
        </div>
      </section>
      <div class="magic-grid game-scores" id="magic-players-grid"></div>
      <div class="game-footer">
        <button class="btn btn-secondary" onclick="UI.goHistory()">Historique</button>
        <button class="btn btn-primary game-primary" onclick="UI.endGame()">Terminer la partie</button>
      </div>
    </div>

    <!-- ══ JEU DE 500 ══ -->
    <div class="screen game-screen" id="screen-five-hundred" style="--game-color:var(--game-fiveh)">
      ${gameHeaderHtml('Jeu de 500', 'fh-mode-badge', 'fh-screen-title', false)}
      <div class="five-hundred-teams game-scores" id="fh-teams"></div>
      <section class="fh-tbl" id="fh-tbl" aria-label="Places autour de la table">
        <div class="fh-tbl-seats" id="fh-tbl-seats"></div>
        <div class="fh-next-bidder fh-tbl-center" id="fh-next-bidder-banner"><span>Première mise</span><strong>—</strong></div>
      </section>
      <div class="fh-series-inline" id="fh-series-inline" hidden></div>

      <div id="fh-victory" class="victory-banner" style="display:none">
        <div class="victory-title">Victoire!</div>
        <div class="victory-sub" id="fh-winner-name"></div>
        <div class="victory-sub"><strong id="fh-winner-score"></strong> points</div>
      </div>

      <div class="fh-starter-callout" id="fh-starter-callout" aria-live="polite">
        <span>À TOI DE COMMENCER</span>
        <strong id="fh-starter-callout-name">—</strong>
      </div>
      <section class="next-bar" id="fh-next-bar" aria-label="Prochaine action"></section>
    </div>

    <!-- ══ GÉNÉRIQUE ══ -->
    <div class="screen game-screen" id="screen-generic" style="--game-color:var(--game-generic)">
      ${gameHeaderHtml('Générique', 'generic-sub')}
      <div id="generic-victory" class="victory-banner" style="display:none">
        <div class="victory-title">Victoire!</div>
        <div class="victory-sub" id="generic-winner-name"></div>
        <div style="height:12px"></div>
        <button class="btn btn-primary btn-sm" onclick="UI.endGame()">Terminer</button>
      </div>
      <div id="generic-players" class="generic-score-players game-scores"></div>
      <div class="game-footer">
        <button class="btn btn-secondary" onclick="UI.goHistory()">Historique</button>
        <button class="btn btn-primary game-primary" onclick="UI.endGame()">Terminer la partie</button>
      </div>
    </div>

    <!-- ══ PARAMÈTRES ══ -->
    <div class="screen" id="screen-settings">
      <div class="app-header">
        <div class="header-title">Réglages</div>
      </div>

      <div class="card">
        <div class="card-title">Données</div>
        <div class="setting-sub" style="margin-bottom:14px">Tes parties ne sont gardées que sur cet appareil. Une sauvegarde complète régulière te protège si la tablette est perdue ou réinitialisée.</div>
        <button class="btn btn-primary btn-sm" onclick="UI.shareBackup()">Partager la sauvegarde (OneDrive, Drive…)</button>
        <div style="height:10px"></div>
        <div class="btn-row">
          <button class="btn btn-secondary btn-sm" onclick="UI.exportData()">Télécharger la sauvegarde</button>
          <button class="btn btn-secondary btn-sm" onclick="UI.importData()">Restaurer</button>
        </div>
        <div class="setting-sub" style="margin-top:10px">« Partager » ouvre le menu d’Android : choisis OneDrive ou Drive pour garder une copie hors de la tablette. Pour restaurer, choisis ce fichier avec « Restaurer », même s’il se termine par .txt.</div>
        <div style="height:10px"></div>
        <button class="btn btn-danger btn-sm" onclick="UI.resetAllData()">Réinitialiser toutes les données</button>
        <div class="setting-sub" style="margin-top:12px">ScoreKeeper Pro · version ${APP_VERSION}</div>
      </div>

      <div class="card">
        <div class="card-title">Mots de passe</div>
        <div class="setting-sub" style="margin-bottom:14px">
          Les mots de passe sont conservés dans les paramètres de l’application et inclus dans la sauvegarde JSON complète. Laissez un champ vide pour désactiver la protection correspondante. Sur une installation neuve, ils valent tous le mot de passe maître par défaut.
        </div>

        <div id="password-settings-unlock" style="display:flex">
          <button class="btn btn-primary" onclick="UI.unlockPasswordSettings()">🔐 Modifier les mots de passe</button>
        </div>

        <div id="password-settings-editor" style="display:none">
          <div class="form-group">
            <label class="form-label">Mot de passe maître</label>
            <input class="form-input" id="pwd-master" type="password" autocomplete="new-password">
            <div class="setting-sub">Exigé avant toute modification des mots de passe. Vide = aucune protection maître.</div>
          </div>
          <div class="form-group">
            <label class="form-label">Ajustement manuel / pénalité</label>
            <input class="form-input" id="pwd-manual" type="password" autocomplete="new-password">
          </div>
          <div class="form-group">
            <label class="form-label">Réinitialisation des statistiques</label>
            <input class="form-input" id="pwd-stats" type="password" autocomplete="new-password">
          </div>
          <div class="form-group">
            <label class="form-label">Réinitialisation de toutes les données</label>
            <input class="form-input" id="pwd-data" type="password" autocomplete="new-password">
          </div>
          <button class="btn btn-success" onclick="UI.savePasswordSettings()">✓ Enregistrer les mots de passe</button>
        </div>
      </div>

      <div class="card">
        <div class="card-title">Ajustement manuel</div>
        <div class="form-group">
          <label class="form-label">Valeur par défaut</label>
          <input class="form-input" id="fh-manual-adjust-points-setting" type="number" min="0" step="50" value="50">
          <div class="setting-sub">Valeur préremplie à l’ouverture de l’ajustement manuel. Par défaut : 50 points. Un appui long sur + ou − dans la fenêtre d’ajustement modifie cette valeur par pas de 50. Une valeur de 0 désactive aussi la demande de mot de passe pour les ajustements manuels. Toute modification de cette valeur doit toutefois être autorisée avec le mot de passe général.</div>
        </div>
        <button class="btn btn-success btn-sm" onclick="UI.saveFhManualAdjustPointsSetting()">✓ Enregistrer</button>
      </div>

      <div class="card">
        <div class="card-title">Dame de Pique</div>
        <div class="form-group">
          <label class="form-label" for="hearts-end-score-setting">Fin de partie à (points)</label>
          <input class="form-input" id="hearts-end-score-setting" type="number" min="0" step="5" inputmode="numeric" value="${DEFAULT_HEARTS_END_SCORE}">
          <div class="setting-sub">Dès qu’un joueur atteint ce pointage après une manche, l’application propose de terminer la partie : le plus bas pointage gagne. Mets 0 pour ne jamais terminer automatiquement.</div>
        </div>
        <button class="btn btn-success btn-sm" onclick="UI.saveHeartsEndScoreSetting()">✓ Enregistrer</button>
      </div>

      <div class="card">
        <div class="card-title">500 en équipes</div>
        <div class="form-group">
          <label class="form-label">Points pour une partie nulle</label>
          <input class="form-input" id="fh-null-points-setting" type="number" min="0" step="10" value="50">
          <div class="setting-sub">Ajoutés à chaque équipe, ou à chaque joueur en individuel, lorsqu’il y a jeu blanc ou aucune mise. Si ce bonus ferait atteindre 1000 points à quelqu’un, aucun point n’est attribué aux deux équipes.</div>
        </div>
        <button class="btn btn-success btn-sm" onclick="UI.saveFhNullPointsSetting()">✓ Enregistrer</button>
      </div>

      <div class="card">
        <div class="card-title">Archivage</div>
        <div class="setting-sub" style="margin-bottom:10px">
          Archive toutes les parties encore en cours en une seule opération. Aucun message de confirmation et aucune question sur le gagnant ne seront affichés. Les parties déjà complétées d’une série de 500 restent conservées dans les statistiques.
        </div>
        <div class="setting-sub" id="archive-unfinished-count" style="margin-bottom:12px">Chargement…</div>
        <button class="btn btn-secondary" id="archive-unfinished-btn" onclick="UI.archiveAllUnfinishedGames()">▣ Archiver toutes les parties non terminées</button>
      </div>

      <div class="card">
        <div class="card-title">Valeurs par défaut</div>
        <div class="setting-sub">À l’installation ou après une réinitialisation complète, les quatre protections sont initialisées avec le mot de passe maître par défaut. Le bonus de partie nulle et l’ajustement manuel par défaut reviennent à 50 points. Chaque mot de passe peut ensuite être laissé vide pour désactiver sa protection.</div>
      </div>
      <div class="bottom-safe"></div>
    </div>

    <!-- ══ STATISTIQUES ══ -->
    <div class="screen" id="screen-stats">
      <div class="app-header">
        <div class="header-title">Statistiques</div>
      </div>

      <div class="history-filter-chips" id="stats-game-chips" role="group" aria-label="Jeu"></div>

      <div class="card stats-filters">
        <div class="card-title stats-title-with-info"><span>Filtres</span><button class="stats-info-btn" onclick="UI.openStatsInfo('filters')" aria-label="Information sur les filtres">i</button></div>
        <div class="stats-filter-grid">
          <div class="form-group"><label class="form-label">Jeu</label><select class="form-select" id="stats-game-filter" onchange="UI.refreshStats()"><option value="all">Tous les jeux</option><option value="fiveHundred">500</option><option value="hearts">Dame de Pique</option><option value="magic">Magic</option><option value="generic">Générique</option></select></div>
          <div class="form-group"><label class="form-label">Mode</label><select class="form-select" id="stats-mode-filter" onchange="UI.refreshStats()"><option value="all">Tous</option><option value="individual">Solo seulement (exclut les équipes)</option><option value="teams">Équipe seulement</option></select></div>
          <div class="form-group"><label class="form-label">Joueur</label><select class="form-select" id="stats-player-filter" onchange="UI.refreshStats()"><option value="all">Tous les joueurs</option></select></div>
          <div class="form-group"><label class="form-label">Équipe</label><select class="form-select" id="stats-team-filter" onchange="UI.refreshStats()"><option value="all">Toutes les équipes</option></select></div>
          <div class="form-group"><label class="form-label">Période</label><select class="form-select" id="stats-period-filter" onchange="UI.refreshStats()"><option value="1">Dernière journée</option><option value="7">Dernière semaine</option><option value="15">15 derniers jours</option><option value="30">30 derniers jours</option><option value="90">90 derniers jours</option><option value="365">12 derniers mois</option><option value="all" selected>Depuis toujours</option></select></div>
          <div class="form-group"><label class="form-label">Parties</label><select class="form-select" id="stats-game-count-filter" onchange="UI.refreshStats()"><option value="10">10 dernières</option><option value="20" selected>20 dernières</option><option value="50">50 dernières</option><option value="100">100 dernières</option><option value="all">Toutes</option></select></div>
          <div class="form-group"><label class="form-label">Minimum de parties</label><select class="form-select" id="stats-min-games-filter" onchange="UI.refreshStats()"><option value="3" selected>3 parties ou +</option><option value="all">Afficher tout</option></select></div>
        </div>
      </div>

      <div class="card stats-unified-card" id="stats-unified-card" style="display:none">
        <div id="stats-unified"></div>
      </div>

      <div class="card stats-impact-ranking-card">
        <div class="card-title stats-title-with-info"><span>🏆 Classement des joueurs · Impact net</span><button class="stats-info-btn" onclick="UI.openStatsInfo('impactRanking')" aria-label="Information sur le classement par impact net">i</button></div>
        <div id="stats-impact-ranking"></div>
      </div>

      <div class="card stats-strengths-card">
        <div class="card-title stats-title-with-info"><span>Points forts et recommandations</span><button class="stats-info-btn" onclick="UI.openStatsInfo('strengths')" aria-label="Information sur les points forts et recommandations">i</button></div>
        <div class="setting-sub" style="margin-bottom:12px">Pour chaque joueur, l’application ressort la dimension où il se démarque le plus dans les filtres actuels.</div>
        <div id="stats-player-strengths"></div>
      </div>

      <div class="card"><div class="card-title">Résumé</div><div id="stats-summary" class="stats-summary"></div></div>
      <div class="card"><div class="card-title stats-title-with-info"><span>Victoires par joueur</span><button class="stats-info-btn" onclick="UI.openStatsInfo('winsPlayers')" aria-label="Information sur les victoires par joueur">i</button></div><div class="stats-header"><span>Joueur</span><span>V/G</span><span>%</span></div><div id="stats-player-results" class="stats-list"></div></div>
      <div class="card"><div class="card-title stats-title-with-info"><span>Victoires par équipe</span><button class="stats-info-btn" onclick="UI.openStatsInfo('winsTeams')" aria-label="Information sur les victoires par équipe">i</button></div><div class="stats-header"><span>Équipe</span><span>V/G</span><span>%</span></div><div id="stats-team-results" class="stats-list"></div></div>
      <div class="card stats-advanced-card">
        <div class="card-title stats-title-with-info"><span>Statistiques avancées 500</span><button class="stats-info-btn" onclick="UI.openStatsInfo('advanced')" aria-label="Information sur les statistiques avancées">i</button></div>
        <div class="setting-sub" style="margin-bottom:12px">Analyse les contrats réellement pris, l'impact, les partenariats et l'évolution carrière / 10 dernières / 5 dernières.</div>
        <div id="stats-advanced-results"></div>
      </div>

      <div class="card stats-game-history-card">
        <div class="card-title stats-title-with-info"><span>Historique détaillé des parties 500</span><button class="stats-info-btn" onclick="UI.openStatsInfo('history')" aria-label="Information sur l’historique détaillé">i</button></div>
        <div class="setting-sub" style="margin-bottom:12px">Liste toutes les parties correspondant aux filtres. Ouvre une partie pour consulter ses statistiques complètes et chacun de ses contrats.</div>
        <div id="stats-game-history-results"></div>
      </div>

      <div class="card stats-reset-card">
        <div class="card-title">Réinitialisation</div>
        <div class="setting-sub" style="margin-bottom:12px">Réinitialise tous les compteurs de statistiques à partir de maintenant. Les parties et leurs historiques sont conservés.</div>
        <button class="btn btn-danger btn-sm" onclick="UI.resetAllStats()">♻ Réinitialiser toutes les stats</button>
      </div>
      <div class="bottom-safe"></div>
    </div>

    <!-- ══ HISTORIQUE ══ -->
    <div class="screen" id="screen-history">
      <div class="app-header">
        <button class="btn-back" onclick="UI._historyBack()">‹</button>
        <div class="header-title" id="history-screen-title">📋 Historique</div>
        <div class="header-actions">
          <button class="btn-back" onclick="UI.exportCurrentGame()">📤</button>
        </div>
      </div>

      <div class="card">
        <div class="history-list" id="history-list">
          <div class="spinner"></div>
        </div>
      </div>

      <div class="bottom-safe"></div>
    </div>

      </div><!-- /.screens-wrap -->
    </div><!-- /.app-shell -->

    <!-- Barre d'onglets : écrans principaux seulement -->
    <nav class="tab-bar" aria-label="Sections">
      <button type="button" class="tab-btn-nav active" data-tab="home" onclick="Router.go('home')" aria-current="page">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/></svg>Accueil
      </button>
      <button type="button" class="tab-btn-nav" data-tab="games" onclick="Router.go('games')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>Historique
      </button>
      <button type="button" class="tab-btn-nav" data-tab="stats" onclick="Router.go('stats')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 20v-7M12 20V5M19 20v-11"/></svg>Statistiques
      </button>
      <button type="button" class="tab-btn-nav" data-tab="settings" onclick="Router.go('settings')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>Réglages
      </button>
    </nav>
  `;
  document.body.classList.add('has-tabbar');
}

/* ================================================================
   SECTION 10 : INITIALISATION
   ================================================================ */

async function init() {
  // Construire le HTML
  buildScreenHTML();

  // Initialiser IndexedDB
  await DB.init();
  await Security.ensureDefaults();
  UI.startGameTimerTicker();

  // Enregistrer le service worker et forcer la vérification des mises à jour.
  // updateViaCache:'none' évite qu'Android/Chrome réutilise une ancienne copie du SW.
  if ('serviceWorker' in navigator) {
    try {
      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      });

      const registration = await navigator.serviceWorker.register('./service-worker.js?v=2.36', {
        updateViaCache: 'none'
      });
      await registration.update();
      console.log('[App] Service Worker enregistré et mise à jour vérifiée');
    } catch (err) {
      console.warn('[App] SW non enregistré :', err);
    }
  }

  // Capturer l'événement d'installation PWA
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    State.deferredInstallPrompt = e;
    const banner = document.getElementById('install-banner');
    if (banner) banner.style.display = 'flex';
  });

  // Corriger le bouton retour natif Android
  window.addEventListener('popstate', () => {
    if (State.currentScreen !== 'home') {
      Router.go('home');
    }
  });
  history.pushState({}, '', location.href);

  // Autoriser le son du 500 dès la première interaction utilisateur (requis par Android/Chrome).
  document.addEventListener('pointerdown', () => UI.unlockFhSound(), { once: true, passive: true });

  // Rendre l'écran d'accueil
  await Screens.render_home();
}

// Démarrage
document.addEventListener('DOMContentLoaded', init);
