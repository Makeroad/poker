'use strict';

// ══════════════════════════════════════════════
//  CONSTANTS
// ══════════════════════════════════════════════
const SUITS = ['♠','♥','♦','♣'];
const RANKS = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];
const RANK_VAL = Object.fromEntries(RANKS.map((r,i)=>([r, i+2])));
const RED_SUITS = new Set(['♥','♦']);

const HAND_NAMES = [
  'High Card','One Pair','Two Pair','Three of a Kind',
  'Straight','Flush','Full House','Four of a Kind',
  'Straight Flush','Royal Flush'
];

const BOT_NAMES = ['민준','서연','지호','유나','현우','지수','태양'];

// ══════════════════════════════════════════════
//  DECK UTILITIES
// ══════════════════════════════════════════════
function makeDeck() {
  const d = [];
  for (const s of SUITS) for (const r of RANKS) d.push({rank:r, suit:s});
  return d;
}

function shuffle(arr) {
  for (let i = arr.length-1; i > 0; i--) {
    const j = Math.floor(Math.random()*(i+1));
    [arr[i],arr[j]] = [arr[j],arr[i]];
  }
  return arr;
}

// ══════════════════════════════════════════════
//  HAND EVALUATOR
// ══════════════════════════════════════════════
function evaluateHand(cards) {
  // cards: array of 5-7 card objects
  // returns {rank, name, tiebreakers}
  const combos = choose(cards, 5);
  let best = null;
  for (const c of combos) {
    const ev = eval5(c);
    if (!best || compareEval(ev, best) > 0) best = ev;
  }
  return best;
}

function choose(arr, k) {
  if (k === 0) return [[]];
  if (arr.length === k) return [arr.slice()];
  const [first, ...rest] = arr;
  return [
    ...choose(rest, k-1).map(c => [first, ...c]),
    ...choose(rest, k)
  ];
}

function eval5(cards) {
  const ranks = cards.map(c => RANK_VAL[c.rank]).sort((a,b) => b-a);
  const suits = cards.map(c => c.suit);
  const isFlush = suits.every(s => s === suits[0]);
  const isStraight = checkStraight(ranks);

  const rankCount = {};
  for (const r of ranks) rankCount[r] = (rankCount[r]||0) + 1;
  const groups = Object.entries(rankCount).sort((a,b) => b[1]-a[1] || b[0]-a[0]);
  const counts = groups.map(g => Number(g[1]));
  const vals   = groups.map(g => Number(g[0]));

  let rank, tiebreakers;

  if (isFlush && isStraight) {
    rank = ranks[0] === 14 && ranks[1] === 13 ? 9 : 8;
    tiebreakers = [isStraight === 'wheel' ? 5 : ranks[0]];
  } else if (counts[0] === 4) {
    rank = 7; tiebreakers = vals;
  } else if (counts[0] === 3 && counts[1] === 2) {
    rank = 6; tiebreakers = vals;
  } else if (isFlush) {
    rank = 5; tiebreakers = ranks;
  } else if (isStraight) {
    rank = 4; tiebreakers = [isStraight === 'wheel' ? 5 : ranks[0]];
  } else if (counts[0] === 3) {
    rank = 3; tiebreakers = vals;
  } else if (counts[0] === 2 && counts[1] === 2) {
    rank = 2; tiebreakers = vals;
  } else if (counts[0] === 2) {
    rank = 1; tiebreakers = vals;
  } else {
    rank = 0; tiebreakers = ranks;
  }

  return { rank, name: HAND_NAMES[rank], tiebreakers, cards };
}

function checkStraight(sortedRanks) {
  // Wheel: A-2-3-4-5
  if (sortedRanks[0] === 14) {
    const wheel = [5,4,3,2,1];
    const alt = [14,...sortedRanks.slice(1)];
    const low = [5,...sortedRanks.slice(1)];
    if (low.every((v,i) => v === wheel[i])) return 'wheel';
  }
  for (let i = 0; i < 4; i++) {
    if (sortedRanks[i] - sortedRanks[i+1] !== 1) return false;
  }
  return true;
}

function compareEval(a, b) {
  if (a.rank !== b.rank) return a.rank - b.rank;
  for (let i = 0; i < Math.max(a.tiebreakers.length, b.tiebreakers.length); i++) {
    const diff = (a.tiebreakers[i]||0) - (b.tiebreakers[i]||0);
    if (diff !== 0) return diff;
  }
  return 0;
}

// ══════════════════════════════════════════════
//  HAND STRENGTH ESTIMATOR (for bot AI)
// ══════════════════════════════════════════════
function handStrength(holeCards, communityCards) {
  const allCards = [...holeCards, ...communityCards];
  if (allCards.length < 2) return 0.3;
  if (communityCards.length === 0) {
    return preflpStrength(holeCards);
  }
  const ev = evaluateHand(allCards);
  // normalize rank 0-9 → 0-1
  return (ev.rank / 9) * 0.8 + 0.1 + (ev.tiebreakers[0]||0)/14 * 0.1;
}

function preflpStrength(holeCards) {
  const [c1, c2] = holeCards;
  const v1 = RANK_VAL[c1.rank], v2 = RANK_VAL[c2.rank];
  const isPair = v1 === v2;
  const isSuited = c1.suit === c2.suit;
  const connected = Math.abs(v1-v2) <= 2;
  const high = Math.max(v1,v2);
  let score = high / 14 * 0.5;
  if (isPair) score += 0.3 + (v1/14)*0.15;
  if (isSuited) score += 0.05;
  if (connected && !isPair) score += 0.05;
  return Math.min(score, 1.0);
}

// ══════════════════════════════════════════════
//  GAME STATE
// ══════════════════════════════════════════════
let G = {};   // global game state

function initGame(cfg) {
  const numBots = cfg.bots;
  const players = [];

  // Player (index 0)
  players.push({
    id: 0,
    name: 'YOU',
    chips: cfg.chips,
    isHuman: true,
    folded: false,
    allIn: false,
    bet: 0,
    cards: [],
    totalBet: 0,
  });

  // Bots
  for (let i = 0; i < numBots; i++) {
    players.push({
      id: i+1,
      name: BOT_NAMES[i],
      chips: cfg.chips,
      isHuman: false,
      folded: false,
      allIn: false,
      bet: 0,
      cards: [],
      totalBet: 0,
      difficulty: cfg.difficulty,
    });
  }

  G = {
    players,
    deck: [],
    community: [],
    pot: 0,
    sidePots: [],
    currentBet: 0,
    dealerIdx: 0,
    smallBlindIdx: 1 % players.length,
    bigBlindIdx: 2 % players.length,
    activeIdx: -1,
    round: 'preflop',
    phase: 'betting',
    cfg,
    roundNum: 0,
    actedThisStreet: new Set(), // track who acted this street
    lastAggressor: -1,
  };
}

// ══════════════════════════════════════════════
//  ROUND MANAGEMENT
// ══════════════════════════════════════════════
function startRound() {
  G.roundNum++;
  G.deck = shuffle(makeDeck());
  G.community = [];
  G.pot = 0;
  G.sidePots = [];
  G.currentBet = 0;
  G.round = 'preflop';

  // Reset players first so nextActive works correctly
  for (const p of G.players) {
    p.folded = false;
    p.allIn = false;
    p.bet = 0;
    p.cards = [];
    p.totalBet = 0;
  }

  // Advance dealer
  if (G.roundNum > 1) {
    G.dealerIdx = (G.dealerIdx + 1) % G.players.length;
  }

  G.smallBlindIdx = nextActive(G.dealerIdx, true);
  G.bigBlindIdx   = nextActive(G.smallBlindIdx, true);

  // Deal 2 cards each
  for (const p of G.players) {
    p.cards = [G.deck.pop(), G.deck.pop()];
  }

  // Post blinds
  const sb = G.players[G.smallBlindIdx];
  const bb = G.players[G.bigBlindIdx];
  postBlind(sb, G.cfg.sb);
  postBlind(bb, G.cfg.bb);
  G.currentBet = G.cfg.bb;
  G.actedThisStreet = new Set(); // blinds don't count as voluntary actions
  G.lastAggressor = G.bigBlindIdx; // BB is the last "raiser" preflop

  log(`── Round ${G.roundNum} ──`);
  log(`딜러: ${G.players[G.dealerIdx].name} | SB: ${sb.name}(${G.cfg.sb}) | BB: ${bb.name}(${G.cfg.bb})`);

  // First to act preflop: after BB
  G.activeIdx = nextActive(G.bigBlindIdx, true);

  renderAll();

  if (G.players[G.activeIdx].isHuman) {
    showActionPanel();
  } else {
    scheduleBotAction();
  }
}

function postBlind(player, amount) {
  const actual = Math.min(amount, player.chips);
  player.chips -= actual;
  player.bet += actual;
  player.totalBet += actual;
  G.pot += actual;
  if (player.chips === 0) player.allIn = true;
  showBadge(player.id, actual === amount ? 'blind' : 'allin', actual === amount ? `Blind ${actual}` : 'All-in');
}

function nextActive(fromIdx, wrap=true) {
  const n = G.players.length;
  let idx = (fromIdx + 1) % n;
  let tried = 0;
  while (tried < n) {
    const p = G.players[idx];
    if (!p.folded && !p.allIn) return idx;
    idx = (idx + 1) % n;
    tried++;
  }
  // all remaining are allIn or folded — find non-folded
  idx = (fromIdx + 1) % n;
  for (let i = 0; i < n; i++) {
    if (!G.players[(idx+i)%n].folded) return (idx+i)%n;
  }
  return fromIdx;
}

function activePlayers() {
  return G.players.filter(p => !p.folded);
}

function canBetPlayers() {
  return G.players.filter(p => !p.folded && !p.allIn);
}

// ══════════════════════════════════════════════
//  ACTION PROCESSING
// ══════════════════════════════════════════════
function processAction(playerId, action, amount=0) {
  const player = G.players[playerId];
  if (!player || player.folded) return;

  let label = '';
  switch(action) {
    case 'fold':
      player.folded = true;
      label = 'Fold';
      log(`${player.name}: Fold`);
      showBadge(playerId, 'fold', 'Fold');
      break;

    case 'check':
      label = 'Check';
      log(`${player.name}: Check`);
      showBadge(playerId, 'check', 'Check');
      break;

    case 'call': {
      const toCall = Math.min(G.currentBet - player.bet, player.chips);
      player.chips -= toCall;
      player.bet += toCall;
      player.totalBet += toCall;
      G.pot += toCall;
      if (player.chips === 0) { player.allIn = true; label = `All-in ${player.totalBet}`; }
      else label = `Call ${toCall}`;
      log(`${player.name}: Call ${toCall}`);
      showBadge(playerId, player.allIn ? 'allin' : 'call', label);
      break;
    }

    case 'raise': {
      const toCall = Math.min(G.currentBet - player.bet, player.chips);
      const raiseBy = Math.min(amount, player.chips - toCall);
      const total = toCall + raiseBy;
      player.chips -= total;
      player.bet += total;
      player.totalBet += total;
      G.pot += total;
      G.currentBet = player.bet;
      G.lastAggressor = playerId;
      G.actedThisStreet.clear(); // re-open action
      if (player.chips === 0) player.allIn = true;
      label = `Raise ${player.bet}`;
      log(`${player.name}: Raise → ${player.bet}`);
      showBadge(playerId, 'raise', label);
      break;
    }

    case 'allin': {
      const chips = player.chips;
      G.pot += chips;
      player.bet += chips;
      player.totalBet += chips;
      if (player.bet > G.currentBet) {
        G.currentBet = player.bet;
        G.lastAggressor = playerId;
        G.actedThisStreet.clear(); // re-open action
      }
      player.chips = 0;
      player.allIn = true;
      label = `All-in ${player.bet}`;
      log(`${player.name}: All-in ${player.bet}`);
      showBadge(playerId, 'allin', label);
      break;
    }
  }
  G.actedThisStreet.add(playerId);

  renderAll();
  advanceTurn();
}

function advanceTurn() {
  // Check if only one player left
  if (activePlayers().length === 1) {
    endRoundEarly();
    return;
  }

  // Check if betting round is over
  if (isBettingRoundOver()) {
    setTimeout(() => advanceStreet(), 400);
    return;
  }

  // Next player
  G.activeIdx = nextActive(G.activeIdx);
  renderAll();

  if (G.players[G.activeIdx].isHuman) {
    showActionPanel();
  } else {
    scheduleBotAction();
  }
}

function isBettingRoundOver() {
  const bettable = canBetPlayers();
  if (bettable.length === 0) return true;

  // Everyone who can bet must have acted AND matched the current bet
  for (const p of bettable) {
    if (!G.actedThisStreet.has(p.id)) return false;
    if (p.bet < G.currentBet) return false;
  }
  return true;
}

function advanceStreet() {
  // Reset per-street bets
  for (const p of G.players) p.bet = 0;
  G.currentBet = 0;
  G.lastAggressor = -1;
  G.actedThisStreet = new Set();

  if (G.round === 'preflop') {
    G.round = 'flop';
    G.community.push(G.deck.pop(), G.deck.pop(), G.deck.pop());
    log('── Flop ──');
  } else if (G.round === 'flop') {
    G.round = 'turn';
    G.community.push(G.deck.pop());
    log('── Turn ──');
  } else if (G.round === 'turn') {
    G.round = 'river';
    G.community.push(G.deck.pop());
    log('── River ──');
  } else if (G.round === 'river') {
    showdown();
    return;
  }

  renderAll();

  // First to act post-flop: first non-folded after dealer
  G.activeIdx = nextActive(G.dealerIdx);

  // Skip if only allIns remain
  if (canBetPlayers().length <= 1) {
    setTimeout(() => advanceStreet(), 800);
    return;
  }

  if (G.players[G.activeIdx].isHuman) {
    showActionPanel();
  } else {
    scheduleBotAction();
  }
}

// ══════════════════════════════════════════════
//  SHOWDOWN / PAYOUT
// ══════════════════════════════════════════════
function showdown() {
  G.round = 'showdown';
  hideActionPanel();

  const alive = activePlayers();

  // Evaluate each player's hand
  const results = alive.map(p => ({
    player: p,
    eval: evaluateHand([...p.cards, ...G.community]),
  }));

  results.sort((a,b) => compareEval(b.eval, a.eval));

  // Simple payout (no side pot for now — simplified)
  const winner = results[0];
  winner.player.chips += G.pot;
  log(`🏆 ${winner.player.name} wins ${G.pot} (${winner.eval.name})`, 'win');

  renderAll();
  showResult(results);
}

function endRoundEarly() {
  hideActionPanel();
  const winner = activePlayers()[0];
  winner.chips += G.pot;
  log(`🏆 ${winner.name} wins ${G.pot} (모두 폴드)`, 'win');
  renderAll();
  showResult([{player: winner, eval: {name: '모두 폴드', cards:[]}, folded: false}], true);
}

// ══════════════════════════════════════════════
//  BOT AI
// ══════════════════════════════════════════════
function scheduleBotAction() {
  hideActionPanel();
  const delay = 600 + Math.random() * 600;
  setTimeout(() => doBotAction(G.activeIdx), delay);
}

function doBotAction(idx) {
  if (G.activeIdx !== idx) return; // stale
  const player = G.players[idx];
  if (!player || player.folded || player.isHuman) return;

  const strength = handStrength(player.cards, G.community);
  const diff = player.difficulty || 'normal';
  const toCall = G.currentBet - player.bet;
  const canCheck = toCall === 0;
  const potOdds = toCall > 0 ? toCall / (G.pot + toCall) : 0;

  let bluffChance = diff === 'easy' ? 0.05 : diff === 'normal' ? 0.12 : 0.22;
  let isBluff = Math.random() < bluffChance;

  const effectiveStrength = isBluff ? Math.min(strength + 0.3, 1.0) : strength;

  // Thresholds
  const foldThresh  = diff === 'easy' ? 0.25 : diff === 'normal' ? 0.30 : 0.35;
  const callThresh  = diff === 'easy' ? 0.40 : diff === 'normal' ? 0.45 : 0.50;
  const raiseThresh = diff === 'easy' ? 0.65 : diff === 'normal' ? 0.60 : 0.55;

  if (canCheck) {
    if (effectiveStrength > raiseThresh && player.chips > 0) {
      const raiseAmt = calcBotRaise(player, diff);
      processAction(idx, 'raise', raiseAmt);
    } else {
      processAction(idx, 'check');
    }
    return;
  }

  // Must call or fold or raise
  if (effectiveStrength < foldThresh && potOdds > effectiveStrength) {
    processAction(idx, 'fold');
  } else if (effectiveStrength > raiseThresh) {
    if (effectiveStrength > 0.85 && Math.random() < 0.3) {
      processAction(idx, 'allin');
    } else {
      const raiseAmt = calcBotRaise(player, diff);
      processAction(idx, 'raise', raiseAmt);
    }
  } else if (effectiveStrength >= callThresh || potOdds < effectiveStrength) {
    if (toCall >= player.chips) {
      processAction(idx, 'allin');
    } else {
      processAction(idx, 'call');
    }
  } else {
    processAction(idx, 'fold');
  }
}

function calcBotRaise(player, diff) {
  const multiplier = diff === 'easy' ? 1.5 : diff === 'normal' ? 2.5 : 3.5;
  const base = Math.max(G.cfg.bb * multiplier, G.currentBet * multiplier - player.bet);
  return Math.min(Math.floor(base + Math.random() * G.cfg.bb * 2), player.chips);
}

// ══════════════════════════════════════════════
//  RENDERING
// ══════════════════════════════════════════════
function renderAll() {
  renderCommunity();
  renderSeats();
  updatePotInfo();
  updateRoundLabel();
}

function renderCommunity() {
  const el = document.getElementById('community-cards');
  el.innerHTML = '';
  for (let i = 0; i < 5; i++) {
    if (G.community[i]) {
      el.appendChild(makeCardEl(G.community[i]));
    } else {
      const ph = document.createElement('div');
      ph.className = 'card-placeholder';
      el.appendChild(ph);
    }
  }
}

function renderSeats() {
  renderBotSeats();
  renderPlayerSeat();
}

function renderBotSeats() {
  const container = document.getElementById('seats-container');
  container.innerHTML = '';

  const bots = G.players.filter(p => !p.isHuman);
  const positions = getSeatPositions(bots.length);

  bots.forEach((bot, i) => {
    const pos = positions[i];
    const seat = document.createElement('div');
    seat.className = 'seat' + (bot.folded ? ' folded' : '') + (G.activeIdx === bot.id ? ' active-turn' : '');
    seat.id = `seat-${bot.id}`;
    seat.style.left = pos.x;
    seat.style.top = pos.y;
    seat.style.transform = 'translate(-50%, -50%)';

    // Dealer button
    const dealerEl = document.createElement('div');
    dealerEl.className = 'dealer-btn' + (G.dealerIdx === bot.id ? '' : ' hidden');
    dealerEl.textContent = 'D';
    seat.appendChild(dealerEl);

    // Name
    const nameEl = document.createElement('div');
    nameEl.className = 'seat-name';
    nameEl.textContent = bot.name;
    seat.appendChild(nameEl);

    // Cards
    const cardsEl = document.createElement('div');
    cardsEl.className = 'hole-cards';
    if (bot.folded) {
      // show nothing
    } else if (G.round === 'showdown' && !bot.folded) {
      for (const c of bot.cards) {
        cardsEl.appendChild(makeCardEl(c, true));
      }
    } else {
      for (let j = 0; j < 2; j++) {
        cardsEl.appendChild(makeCardBack(true));
      }
    }
    seat.appendChild(cardsEl);

    // Chips
    const chipsEl = document.createElement('div');
    chipsEl.className = 'seat-chips';
    chipsEl.innerHTML = `<span>🪙</span><span>${bot.chips}</span>`;
    seat.appendChild(chipsEl);

    // Action badge
    const badge = document.getElementById(`badge-${bot.id}`);
    if (badge) seat.appendChild(badge);

    container.appendChild(seat);
  });
}

function renderPlayerSeat() {
  const player = G.players[0];
  document.getElementById('player-chips').textContent = player.chips;

  const cardsEl = document.getElementById('player-cards');
  cardsEl.innerHTML = '';
  for (const c of player.cards) {
    cardsEl.appendChild(makeCardEl(c));
  }

  // Dealer button
  const dbEl = document.getElementById('dealer-btn-player');
  dbEl.classList.toggle('hidden', G.dealerIdx !== 0);

  const seat = document.getElementById('player-seat');
  seat.classList.toggle('folded', player.folded);
  seat.classList.toggle('active-turn', G.activeIdx === 0);
}

function updatePotInfo() {
  document.getElementById('pot-amount').textContent = G.pot;
  document.getElementById('current-bet').textContent = G.currentBet;
}

function updateRoundLabel() {
  const labels = {preflop:'PRE-FLOP', flop:'FLOP', turn:'TURN', river:'RIVER', showdown:'SHOWDOWN'};
  document.getElementById('round-label').textContent = labels[G.round] || G.round.toUpperCase();
}

function getSeatPositions(n) {
  // Arc around the table — map seats along top/sides
  const positions = [];
  // Distribute around 270deg arc (leaving bottom for player)
  const startAngle = -200; // degrees
  const sweep = 220;
  for (let i = 0; i < n; i++) {
    const frac = n === 1 ? 0.5 : i / (n-1);
    const angle = (startAngle + frac * sweep) * Math.PI / 180;
    const rx = 45, ry = 38; // % of table
    const x = (50 + rx * Math.cos(angle)).toFixed(1) + '%';
    const y = (50 + ry * Math.sin(angle)).toFixed(1) + '%';
    positions.push({x, y});
  }
  return positions;
}

function makeCardEl(card, small=false) {
  const el = document.createElement('div');
  el.className = 'card' + (RED_SUITS.has(card.suit) ? ' red' : ' black') + (small ? ' card-small' : '');
  el.innerHTML = `
    <div class="card-rank">${card.rank}</div>
    <div class="card-suit">${card.suit}</div>
    <div class="card-center">${card.suit}</div>
  `;
  return el;
}

function makeCardBack(small=false) {
  const el = document.createElement('div');
  el.className = 'card back' + (small ? ' card-small' : '');
  return el;
}

// ══════════════════════════════════════════════
//  ACTION PANEL UI
// ══════════════════════════════════════════════
function showActionPanel() {
  const panel = document.getElementById('action-panel');
  panel.classList.remove('hidden');

  const player = G.players[0];
  const toCall = G.currentBet - player.bet;
  const canCheck = toCall === 0;

  document.getElementById('btn-check').disabled = !canCheck;
  document.getElementById('btn-call').disabled = canCheck || player.chips === 0;
  document.getElementById('call-amount').textContent = canCheck ? '' : toCall;

  const minRaise = G.currentBet + G.cfg.bb;
  const maxRaise = player.chips;
  const raiseSlider = document.getElementById('raise-slider');
  raiseSlider.min = Math.min(minRaise - player.bet, player.chips);
  raiseSlider.max = maxRaise;
  raiseSlider.value = Math.min(minRaise - player.bet, player.chips);
  document.getElementById('raise-display').textContent = raiseSlider.value;

  document.getElementById('btn-raise').disabled = player.chips <= toCall;
  document.getElementById('btn-allin').disabled = player.chips === 0;
}

function hideActionPanel() {
  document.getElementById('action-panel').classList.add('hidden');
}

// ══════════════════════════════════════════════
//  BADGES
// ══════════════════════════════════════════════
const badgeTimers = {};

function showBadge(playerId, type, text) {
  const badgeId = `badge-${playerId}`;
  let el = document.getElementById(badgeId);

  if (!el) {
    el = document.createElement('div');
    el.id = badgeId;
    el.className = `action-badge ${type}`;
  } else {
    el.className = `action-badge ${type}`;
  }
  el.textContent = text;
  el.classList.remove('hidden');

  const container = playerId === 0
    ? document.getElementById('player-seat')
    : document.getElementById(`seat-${playerId}`);

  if (container && !container.contains(el)) {
    container.appendChild(el);
  }

  clearTimeout(badgeTimers[playerId]);
  badgeTimers[playerId] = setTimeout(() => {
    if (el) el.classList.add('hidden');
  }, 2500);
}

// ══════════════════════════════════════════════
//  RESULT OVERLAY
// ══════════════════════════════════════════════
function showResult(results, earlyEnd=false) {
  const overlay = document.getElementById('result-overlay');
  const details = document.getElementById('result-details');
  details.innerHTML = '';

  if (!earlyEnd) {
    for (const r of results) {
      const row = document.createElement('div');
      row.className = 'result-player' + (r === results[0] ? ' winner' : '');

      const cardsHtml = r.player.cards.map(c => `<span class="card ${RED_SUITS.has(c.suit)?'red':'black'}" style="font-size:0.7rem;background:#fff;border-radius:3px;padding:1px 3px;">${c.rank}${c.suit}</span>`).join('');

      row.innerHTML = `
        <span>${r === results[0] ? '🏆' : ''} ${r.player.name}</span>
        <span class="result-cards">${cardsHtml}</span>
        <span class="result-hand">${r.eval.name}</span>
        <span style="color:var(--chip-gold)">${r.player.chips}</span>
      `;
      details.appendChild(row);
    }
  } else {
    const row = document.createElement('div');
    row.className = 'result-player winner';
    row.innerHTML = `<span>🏆 ${results[0].player.name} wins (모두 폴드)</span><span style="color:var(--chip-gold)">${results[0].player.chips}</span>`;
    details.appendChild(row);
  }

  overlay.classList.remove('hidden');
}

// ══════════════════════════════════════════════
//  LOG
// ══════════════════════════════════════════════
function log(msg, type='') {
  const logEl = document.getElementById('game-log');
  const entry = document.createElement('div');
  entry.className = `log-entry ${type}`;
  entry.textContent = msg;
  logEl.prepend(entry);
  // keep last 200 entries
  while (logEl.children.length > 200) logEl.removeChild(logEl.lastChild);
}

// ══════════════════════════════════════════════
//  GAME OVER CHECK
// ══════════════════════════════════════════════
function checkGameOver() {
  const player = G.players[0];
  if (player.chips <= 0) {
    showGameOver('패배', '칩이 모두 없어졌습니다. 다시 도전해보세요!');
    return true;
  }
  const alive = G.players.filter(p => p.chips > 0).length;
  if (alive <= 1) {
    showGameOver('승리!', '모든 봇을 이겼습니다! 축하합니다!');
    saveChips(player.chips);
    return true;
  }
  return false;
}

function showGameOver(title, msg) {
  document.getElementById('gameover-title').textContent = title;
  document.getElementById('gameover-msg').textContent = msg;
  document.getElementById('gameover-overlay').classList.remove('hidden');
}

// ══════════════════════════════════════════════
//  LOCALSTORAGE
// ══════════════════════════════════════════════
const LS_KEY = 'poker_save';

function saveConfig(cfg) {
  localStorage.setItem(LS_KEY, JSON.stringify(cfg));
}

function loadConfig() {
  try {
    const s = localStorage.getItem(LS_KEY);
    return s ? JSON.parse(s) : null;
  } catch { return null; }
}

function saveChips(chips) {
  const cfg = loadConfig() || {};
  cfg.lastChips = chips;
  localStorage.setItem(LS_KEY, JSON.stringify(cfg));
}

// ══════════════════════════════════════════════
//  SETUP SCREEN
// ══════════════════════════════════════════════
function initSetupScreen() {
  const saved = loadConfig();

  const botsSlider = document.getElementById('cfg-bots');
  const botsVal    = document.getElementById('cfg-bots-val');
  botsSlider.addEventListener('input', () => botsVal.textContent = botsSlider.value);

  if (saved) {
    if (saved.chips)      document.getElementById('cfg-chips').value = saved.chips;
    if (saved.bots)       { botsSlider.value = saved.bots; botsVal.textContent = saved.bots; }
    if (saved.sb)         document.getElementById('cfg-sb').value = saved.sb;
    if (saved.bb)         document.getElementById('cfg-bb').value = saved.bb;
    if (saved.difficulty) document.getElementById('cfg-difficulty').value = saved.difficulty;
  }

  document.getElementById('btn-start').addEventListener('click', () => {
    const cfg = {
      chips:      parseInt(document.getElementById('cfg-chips').value) || 1000,
      bots:       parseInt(botsSlider.value) || 4,
      sb:         parseInt(document.getElementById('cfg-sb').value) || 10,
      bb:         parseInt(document.getElementById('cfg-bb').value) || 20,
      difficulty: document.getElementById('cfg-difficulty').value,
    };
    saveConfig(cfg);
    startGame(cfg);
  });

  document.getElementById('btn-reset-save').addEventListener('click', () => {
    localStorage.removeItem(LS_KEY);
    alert('저장 데이터가 초기화되었습니다.');
  });
}

function startGame(cfg) {
  document.getElementById('setup-screen').classList.add('hidden');
  document.getElementById('game-screen').classList.remove('hidden');
  initGame(cfg);
  bindGameEvents();
  startRound();
}

// ══════════════════════════════════════════════
//  EVENT BINDINGS
// ══════════════════════════════════════════════
function bindGameEvents() {
  document.getElementById('btn-fold').addEventListener('click', () => {
    if (G.activeIdx !== 0) return;
    hideActionPanel();
    processAction(0, 'fold');
  });

  document.getElementById('btn-check').addEventListener('click', () => {
    if (G.activeIdx !== 0) return;
    hideActionPanel();
    processAction(0, 'check');
  });

  document.getElementById('btn-call').addEventListener('click', () => {
    if (G.activeIdx !== 0) return;
    hideActionPanel();
    processAction(0, 'call');
  });

  document.getElementById('btn-raise').addEventListener('click', () => {
    if (G.activeIdx !== 0) return;
    const amount = parseInt(document.getElementById('raise-slider').value) || G.cfg.bb;
    hideActionPanel();
    processAction(0, 'raise', amount);
  });

  document.getElementById('btn-allin').addEventListener('click', () => {
    if (G.activeIdx !== 0) return;
    hideActionPanel();
    processAction(0, 'allin');
  });

  document.getElementById('raise-slider').addEventListener('input', (e) => {
    document.getElementById('raise-display').textContent = e.target.value;
  });

  document.getElementById('btn-next-round').addEventListener('click', () => {
    document.getElementById('result-overlay').classList.add('hidden');

    // Remove busted players
    G.players = G.players.filter(p => p.chips > 0);

    if (checkGameOver()) return;

    // Re-index
    G.players.forEach((p,i) => { p.id = i; });

    // Validate dealer index
    G.dealerIdx = G.dealerIdx % G.players.length;

    startRound();
  });

  document.getElementById('btn-restart').addEventListener('click', () => {
    document.getElementById('gameover-overlay').classList.add('hidden');
    document.getElementById('game-screen').classList.add('hidden');
    document.getElementById('setup-screen').classList.remove('hidden');
  });

  document.getElementById('btn-guide').addEventListener('click', () => {
    document.getElementById('hand-guide').classList.remove('hidden');
  });

  document.getElementById('btn-close-guide').addEventListener('click', () => {
    document.getElementById('hand-guide').classList.add('hidden');
  });
}

// ══════════════════════════════════════════════
//  ENTRY POINT
// ══════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', () => {
  initSetupScreen();
});
