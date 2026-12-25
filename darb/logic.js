// منطق اللعبة بدون أي واجهة. شاشة اللعبة هي اللي تشغله، والحكم يرسل أوامره من جواله.
const N = 6, MIN_QUESTIONS = 5, REPEAT_MIN = 50, MAX_PLAYERS = 60, ANSWER_MS = 5000, BAN_MS = 10000, MAX_BANS = 2;

function neighbors(i) {
  const r = Math.floor(i / N), c = i % N;
  const dirs = r % 2
    ? [[-1, 0], [-1, 1], [0, -1], [0, 1], [1, 0], [1, 1]]
    : [[-1, -1], [-1, 0], [0, -1], [0, 1], [1, -1], [1, 0]];
  return dirs.map(([dr, dc]) => [r + dr, c + dc])
    .filter(([y, x]) => y >= 0 && y < N && x >= 0 && x < N)
    .map(([y, x]) => y * N + x);
}

// الفريق 0 يوصل يمين بيسار، والفريق 1 يوصل فوق بتحت.
function findPath(owners, team) {
  const isStart = i => team === 0 ? i % N === 0 : i < N;
  const isEnd = i => team === 0 ? i % N === N - 1 : i >= N * (N - 1);
  const from = new Map(), queue = [];
  owners.forEach((o, i) => { if (o === team && isStart(i)) { from.set(i, -1); queue.push(i); } });
  while (queue.length) {
    const i = queue.shift();
    if (isEnd(i)) {
      const path = [];
      for (let p = i; p !== -1; p = from.get(p)) path.push(p);
      return path;
    }
    for (const n of neighbors(i)) if (owners[n] === team && !from.has(n)) { from.set(n, i); queue.push(n); }
  }
  return null;
}

function shuffled(list, rnd = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// key: سر الحكم، يطلع بس في كود الحكم على الشاشة، وأي أمر بدونه ينرفض.
function newGame(names, key) {
  return { key, judge: false, teams: names, rounds: [0, 0], players: {}, seen: [], phase: 'lobby', cells: [], cur: null, q: null, buzz: null, win: null, path: null, answerEnd: 0, banUntil: [0, 0], strikes: 0, fx: { n: 0, k: '' }, shown: null, last: null };
}

// الجواب يطلع على الشاشة بس بعد ما يخلص السؤال (أحد أخذ الحرف) أو لما الحكم يكشفه ويقفل الجرس.
function showAnswer(s, team, by) { s.shown = { l: s.cells[s.cur].l, q: s.q.q, a: s.q.a, team, by }; }

// العداد يخلي كل شاشة تشغل الصوت مرة وحدة حتى لو وصلتها الحالة أكثر من مرة.
function fx(s, k) { s.fx = { n: s.fx.n + 1, k }; }

// التوقيف يخص السؤال الحالي، فأي سؤال جديد يبدأ والفريقين أحرار.
function clearBans(s) { s.answerEnd = 0; s.banUntil = [0, 0]; s.strikes = 0; }

function clearTurn(s) { s.cur = null; s.q = null; s.buzz = null; clearBans(s); }

// أول محاولتين فاشلتين في السؤال توقفان فريق اللي حاول، وبعدها الجرس حر للكل.
// وأي فريق يخلص محاولته ينفك التوقيف عن الفريق الثاني.
function failAttempt(s, now, sound) {
  const team = s.buzz.team;
  s.banUntil[1 - team] = 0;
  if (++s.strikes <= MAX_BANS) s.banUntil[team] = now + BAN_MS;
  s.buzz = null;
  s.answerEnd = 0;
  s.phase = 'open';
  fx(s, sound);
  return true;
}

function newRound(s, bank, rnd) {
  const letters = Object.keys(bank).filter(l => bank[l].length >= MIN_QUESTIONS);
  // الحروف 28 واللوحة 36 خانة، فالباقي يتكرر من الحروف اللي أسئلتها كثيرة
  const repeats = shuffled(letters.filter(l => bank[l].length >= REPEAT_MIN), rnd).slice(0, N * N - letters.length);
  s.cells = shuffled([...letters, ...repeats], rnd).map(l => ({ l, o: null }));
  clearTurn(s);
  s.win = null; s.path = null; s.shown = null; s.last = null; s.phase = 'board';
}

function drawQuestion(s, bank, rnd = Math.random) {
  const all = bank[s.cells[s.cur].l];
  const fresh = all.filter(q => !s.seen.includes(q[0]));
  const pool = fresh.length ? fresh : all;
  const q = pool[Math.floor(rnd() * pool.length)];
  s.seen.push(q[0]);
  s.q = { q: q[0], a: q[1] };
}

function pick(s, i, bank, rnd) {
  if (s.phase !== 'board' || !s.cells[i] || s.cells[i].o !== null) return false;
  s.cur = i; s.buzz = null; s.shown = null; s.phase = 'open';
  drawQuestion(s, bank, rnd);
  fx(s, 'pick');
  return true;
}

function swapQuestion(s, bank, rnd) {
  if (s.cur === null) return false;
  s.buzz = null; s.shown = null; s.phase = 'open';
  clearBans(s);
  drawQuestion(s, bank, rnd);
  fx(s, 'pick');
  return true;
}

// ما أحد عرف: الحكم يكشف الجواب على الشاشة، والجرس يتقفل لين يعطي الحرف أو يغيّر السؤال.
function reveal(s) {
  if (s.phase !== 'open' || s.cur === null) return false;
  showAnswer(s, null, null);
  clearBans(s);
  s.phase = 'revealed';
  fx(s, 'reveal');
  return true;
}

// ترتيب وصول الرسائل من الوسيط هو ترتيب الضغط، فأول رسالة تقفل الجرس.
function buzz(s, id, now = Date.now()) {
  if (s.phase !== 'open' || !Object.hasOwn(s.players, id)) return false;
  const p = s.players[id];
  if (now < s.banUntil[p.team]) return false;
  s.buzz = { id, name: p.name, team: p.team };
  s.answerEnd = now + ANSWER_MS;
  s.phase = 'buzzed';
  fx(s, 'buzz');
  return true;
}

function expire(s, now = Date.now()) {
  if (s.phase !== 'buzzed' || now < s.answerEnd) return false;
  return failAttempt(s, now, 'time');
}

function award(s, team) {
  if (s.cur === null || (team !== 0 && team !== 1)) return false;
  s.cells[s.cur].o = team;
  showAnswer(s, team, s.buzz && s.buzz.team === team ? s.buzz.name : null);
  s.last = s.cur;
  clearTurn(s);
  const path = findPath(s.cells.map(c => c.o), team);
  if (path) { s.win = team; s.path = path; s.rounds[team]++; s.phase = 'won'; fx(s, 'win'); }
  else { s.phase = 'board'; fx(s, 'ok'); }
  return true;
}

function judge(s, correct, now = Date.now()) {
  if (s.phase !== 'buzzed') return false;
  if (correct) return award(s, s.buzz.team);
  return failAttempt(s, now, 'no');
}

function backToBoard(s) {
  if (s.cur === null) return false;
  clearTurn(s);
  s.shown = null;
  s.phase = 'board';
  return true;
}

function clearCell(s, i) {
  if (s.phase !== 'board' || !s.cells[i] || s.cells[i].o === null) return false;
  s.cells[i].o = null;
  return true;
}

// رسائل الانضمام تجي من وسيط عام، فكل حقل يتفحص هنا.
function join(s, m) {
  if (typeof m.id !== 'string' || !/^[a-z0-9]{8,32}$/.test(m.id) || typeof m.name !== 'string' || (m.team !== 0 && m.team !== 1)) return false;
  const name = m.name.trim().slice(0, 18);
  if (!name) return false;
  const old = Object.hasOwn(s.players, m.id) ? s.players[m.id] : null;
  if (old && old.name === name && old.team === m.team) return false;
  if (!old && Object.keys(s.players).length >= MAX_PLAYERS) return false;
  s.players[m.id] = { name, team: m.team };
  return true;
}

// أوامر الحكم من جواله. تجي من وسيط عام، فالمفتاح لازم يطابق وكل حقل يتفحص.
function command(s, m, bank, rnd) {
  if (!s.key || typeof m.key !== 'string' || m.key !== s.key) return false;
  const i = Number.isInteger(m.i) ? m.i : -1;
  switch (m.op) {
    case 'hello': s.judge = true; return true;
    case 'teams': {
      if (s.phase !== 'lobby' || !Array.isArray(m.teams)) return false;
      const names = [0, 1].map(k => (typeof m.teams[k] === 'string' && m.teams[k].trim().slice(0, 16)) || s.teams[k]);
      if (names[0] === s.teams[0] && names[1] === s.teams[1]) return false;
      s.teams = names;
      return true;
    }
    case 'start': if (s.phase !== 'lobby' && s.phase !== 'won') return false; newRound(s, bank, rnd); return true;
    case 'pick': return pick(s, i, bank, rnd);
    case 'clear': return clearCell(s, i);
    case 'yes': return judge(s, true);
    case 'no': return judge(s, false);
    case 'give': return award(s, m.team);
    case 'swap': return swapQuestion(s, bank, rnd);
    case 'reveal': return reveal(s);
    case 'back': return backToBoard(s);
  }
  return false;
}

// اللي ينرسل للجوالات. السؤال والجواب ما يطلعون فيه: الشاشة تعرض السؤال بنفسها، والجواب يروح للحكم بس.
function publicView(s, now = Date.now()) {
  return {
    teams: s.teams, rounds: s.rounds, cells: s.cells, cur: s.cur, phase: s.phase,
    buzz: s.buzz, win: s.win, path: s.path, shown: s.shown, last: s.last,
    // المتبقي مو وقت النهاية، لأن ساعات الأجهزة تختلف عن بعض
    answerLeft: s.phase === 'buzzed' ? Math.max(0, s.answerEnd - now) : 0,
    banLeft: s.banUntil.map(t => Math.max(0, t - now)),
    fx: s.fx,
    // shortcut: ids are visible so a player could spoof a buzz, add per-player secrets if strangers ever play
    players: Object.entries(s.players).map(([id, p]) => ({ id, name: p.name, team: p.team })),
  };
}

// ---------- السيرفر (MQTT) ----------
// Free public brokers, no uptime promise, so never just one. The screen takes the first that passes a retained-message
// self-test and puts its index in the links (?b=). APPEND ONLY: reordering sends phones of a running game elsewhere.
// checked 2026-12-04: emqx accepted publishes but kept no retained messages for a while.
const BROKERS = ['wss://test.mosquitto.org:8081/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt',
  'wss://mqtt-dashboard.com:8884/mqtt'];
const OLD_BROKER = 2; // links and saved games from before ?b= existed were all on emqx
const brokerIndex = b => typeof b === 'string' && /^[0-9]$/.test(b) && +b < BROKERS.length ? +b : OLD_BROKER;

// The screen publishes its state retained so a phone that opens late sees it at once. A broker that stays up but
// keeps nothing breaks that, so test it: publish on one connection, read it back on a second one.
// connect(url, opts) -> an mqtt.js client. Resolves when the retained message came back, rejects otherwise.
// t.live: only check live delivery (subscribe, then publish). Since 1.2.0 phones ask the screen for the state ("need"),
// so a broker that keeps no retained messages still runs a game: second choice when no broker keeps them.
function probeBroker(connect, url, t = { connect: 5000, probe: 4000 }) {
  const topic = 'darb-huruf/v1/probe/' + Math.random().toString(36).slice(2, 12), token = Math.random().toString(36).slice(2);
  const opts = () => ({ clientId: 'darb_' + Math.random().toString(36).slice(2, 14), clean: true, reconnectPeriod: 0, connectTimeout: t.connect });
  let a, b, up = 0, done = false, timer;
  return new Promise((ok, fail) => {
    const end = err => {
      if (done) return; done = true; clearTimeout(timer);
      try { if (a?.connected && !t.live) a.publish(topic, '', { retain: true }); } catch { } // wipe the probe
      try { a?.end(false); } catch { } // not forced: lets the wipe go out first
      try { b?.end(true); } catch { }
      err ? fail(err) : ok();
    };
    timer = setTimeout(() => end(new Error('no-connect')), t.connect);
    const both = () => {
      if (++up < 2) return;
      clearTimeout(timer); timer = setTimeout(() => end(new Error('no-retained')), t.probe);
      if (t.live) b.subscribe(topic, { qos: 1 }, () => a.publish(topic, token, { qos: 1 }));
      else a.publish(topic, token, { retain: true, qos: 1 }, () => b.subscribe(topic, { qos: 1 }));
    };
    try { a = connect(url, opts()); b = connect(url, opts()); } catch (e) { return end(e); }
    for (const c of [a, b]) { c.on('error', () => { }); if (c.connected) both(); else c.once('connect', both); }
    b.on('message', (tp, raw) => { if (tp === topic && String(raw) === token) end(); });
  });
}
// Index of the first broker that passes, or -1 when every one fails.
async function pickBroker(connect, urls = BROKERS, t) {
  for (let i = 0; i < urls.length; i++) {
    try { await probeBroker(connect, urls[i], t); return i; } catch { }
  }
  return -1;
}

if (typeof module !== 'undefined') module.exports = { BROKERS, OLD_BROKER, brokerIndex, probeBroker, pickBroker, N, neighbors, findPath, shuffled, newGame, newRound, pick, swapQuestion, reveal, buzz, expire, award, judge, backToBoard, clearCell, join, command, publicView };
