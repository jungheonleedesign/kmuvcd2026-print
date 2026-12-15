/* ============================================================
   단계 흐름과 왼쪽 안내
   - 흐름은 FLOW 배열 하나로 정해져요. 단계를 추가·삭제·순서 변경하려면 여기만 고치면 돼요.
   - 화면 전환은 <body data-step="..."> 값 하나로 CSS가 처리해요.
   - 오른쪽 베틀(loom.js): 쓰기 단계에서 키마다 한 올씩 엮이고, 확인 단계에서 남은 올이 다 엮이고,
     출력하면 띠가 앞사람들 곁으로 가서 쌓여요.
   ============================================================ */

// enabled:false 인 단계는 건너뛰어요. 새 단계를 만들 땐 index.html 에 <section class="copy" data-copy="새id"> 를 하나 추가하면 돼요.
const FLOW = [
  { id: "intro",    onEnter: enterIntro },        // 떠다니는 띠는 대기 화면이 다 풀린 뒤에 멈춰요(idleOut) — 같이 걷히게
  { id: "slot-a",   enabled: false },
  { id: "type",     onEnter: enterType, onLeave: leaveType },
  { id: "slot-b",   enabled: false },
  { id: "preview",  onEnter: enterPreview },
  { id: "printing", onEnter: enterPrinting },
  { id: "slot-c",   enabled: false },
  { id: "done",     onEnter: enterDone, onLeave: leaveDone },
];
if (params.has("slots")) FLOW.forEach((s) => { if (s.id.startsWith("slot-")) s.enabled = true; });

const state = { index: 0, text: "", plan: null, weave: null, canvas: null, printError: null };
$("#max").textContent = CONFIG.maxChars;

/* ---------- 흐름 이동 ---------- */
const isOn = (s) => s.enabled !== false;
const current = () => FLOW[state.index];

function goTo(id) {
  const next = FLOW.findIndex((s) => s.id === id);
  if (next < 0) return;
  const prev = current();
  prev.onLeave && prev.onLeave();
  state.index = next;

  if (prev.id === "intro" && id !== "intro") idleOut();          // 대기 화면이 위 올부터 풀려요
  else if (prev.id !== "intro" && id === "intro") idleIn();      // 대기 화면이 아래 올부터 덮여요
  document.body.dataset.step = id;
  swapCopy(prev.id, id);
  renderProgress(id);

  current().onEnter && current().onEnter();
  renderDevbar();
  bumpIdle();
}

function step(dir) {
  let i = state.index + dir;
  while (FLOW[i] && !isOn(FLOW[i])) i += dir;
  if (FLOW[i]) goTo(FLOW[i].id);
}

function restart() {
  state.text = "";
  state.plan = state.weave = state.canvas = state.printError = null;
  Loom.typing = false;
  Loom.reset();
  goTo("intro");
}

// 진행 표시: 쓰기 / 확인 / 출력 (실 세 가닥)
function renderProgress(id) {
  const order = FLOW.map((s) => s.id);
  const pos = order.indexOf(id);
  document.querySelectorAll(".progress li").forEach((li) => {
    const ids = li.dataset.for.split(" ");
    const first = Math.min(...ids.map((x) => order.indexOf(x)));
    const now = ids.includes(id);
    li.classList.toggle("now", now);
    li.classList.toggle("past", !now && first < pos);
    li.toggleAttribute("aria-current", now);
  });
  const at = [...document.querySelectorAll(".progress li")].findIndex((li) => li.classList.contains("now"));
  if (at >= 0) $("#progBar").style.setProperty("--at", at);
}

document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn || btn.disabled) return;
  // 단계 문구가 바뀌는 동안(swapCopy)은 단계 버튼을 안 받아요: 버튼 자리가 단계마다 같아서
  // [완료]를 빠르게 두 번 누르면 같은 자리의 [출력하기]가 눌려 바로 출력될 수 있어서요
  if (copyRun && btn.closest(".copy")) return;
  const a = btn.dataset.action;
  if (a === "next" || a === "print") step(1);
  else if (a === "back") step(-1);
  else if (a === "restart") restart();
});

document.addEventListener("keydown", (e) => {
  bumpIdle();
  if (e.key === "Escape") { restart(); return; }   // 운영자용 초기화
  const id = current().id;
  const plainKey = !e.metaKey && !e.ctrlKey && !e.altKey && e.key !== "Tab";
  if (id === "intro") {
    // 대기 화면은 시작 버튼으로만 넘어가요 (버튼에 커서가 있어 Enter·Space로도 눌려요)
    if (document.activeElement !== $("#start")) $("#start").focus();
  } else if (id === "type" && e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    if (state.text.trim()) step(1);
    else showNotice("한 글자 이상 엮어 주세요");
  } else if (id === "preview" && e.key === "Enter" && !e.repeat && !e.target.closest("button")) {
    e.preventDefault();
    step(1);
  } else if (id === "preview" && e.key === "Backspace") {
    e.preventDefault();
    step(-1);                                   // 고쳐 쓰기
  }
});

/* ---------- 시작 ---------- */
function enterIntro() {
  Loom.typing = false;
  Loom.listening = false;
  Drift.start();                                  // 앞사람들의 띠가 떠다녀요
  setTimeout(() => $("#start").focus({ preventScroll: true }), 0);
}

/* ---------- 쓰기 ---------- */
let noticeTimer;
function enterType() {
  Loom.listening = false;
  Loom.resume();
  Loom.typing = true;
  Loom.focus();
  syncText(Loom.text());
}
function leaveType() { Loom.typing = false; }

// 쓰기 단계에선 어디를 눌러도 입력칸으로 커서가 돌아와요 (키오스크용)
document.addEventListener("pointerdown", (e) => {
  const pb = e.target.closest(".btn");
  if (pb && !pb.disabled) press(pb);
  if (!e.target.closest("button, #devbar")) { e.preventDefault(); if (Loom.typing || Loom.listening) Loom.focus(); else if (current().id === "intro") $("#start").focus(); }
});

function showNotice(msg) {
  $("#notice").textContent = msg;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => ($("#notice").textContent = ""), 2500);
}
// 못 쓰는 글자는 안내 없이 빠지기만 해요(북 움찔). 한글·숫자·쉼표·마침표만 들어가니 알림은 뺐어요(2026-12-14 작가 "한글 숫자등만 입력된다고 하는 알림을 없애자")
Loom.onReject = (why) => { if (why === "full") showNotice(`${CONFIG.maxChars}자까지 엮을 수 있습니다`); };
Loom.onChange = syncText;

function syncText(t) {
  state.text = t;
  const n = [...t].length;
  $("#count").textContent = n;
  $("#typed").textContent = t;
  $(".counter").classList.toggle("full", n >= CONFIG.maxChars);
  $("#to-preview").disabled = t.trim().length === 0;
  renderMeter(n);

  // 쓰는 동안 영수증 길이를 알려주고, 최대 길이를 넘으면 글자가 줄어든다고 알려줘요
  const live = $("#fit-live");
  if (!live) return;   // 길이 안내는 지금 뺐어요
  if (n === 0) { live.textContent = ""; live.classList.remove("shrink"); return; }
  const fit = planStrip(t);
  live.textContent = fitLiveMessage(fit);
  live.classList.toggle("shrink", isShrunk(fit));
}

// 글자 수 = 모듈 칸. 38칸이 한 글자씩 채워져요
function renderMeter(n) {
  const m = $("#meter");
  if (!m) return;   // 네모칸 표시는 지금 뺐어요
  if (m.children.length !== CONFIG.maxChars) {
    m.replaceChildren(...Array.from({ length: CONFIG.maxChars }, () => document.createElement("i")));
  }
  [...m.children].forEach((el, i) => el.classList.toggle("on", i < n));
}

/* ---------- 확인 ---------- */
async function enterPreview() {
  Loom.typing = false;
  await fontsReady();
  if (current().id !== "preview") return;
  state.weave = Loom.weave();                      // 화면에 엮인 띠와 같은 난수로 영수증을 그려요
  state.plan = planStrip(state.text);
  showPreview();
  await Loom.complete();                           // 남은 올을 북이 다 엮어요
}

// 실제로 나올 영수증을 작게 보여줘요
function showPreview() {
  state.canvas = renderStrip(state.plan, state.weave);
  $("#fit-note").textContent = state.printError || "";
  const box = $("#receipt");
  box.replaceChildren();                       // 예전 캔버스 크기에 칸이 끌려가지 않게, 비운 채로 재요
  const r = box.getBoundingClientRect();
  // 모든 영수증을 같은 비율(축척)로: 가장 긴 영수증(CONFIG.maxLengthMm)이 칸 높이에 꼭 맞는 축척.
  // 짧게 쓰면 영수증도 짧게 보여요. 폭은 칸을 넘지 않게.
  const boxH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--rh")) || innerHeight * 0.5, boxW = r.width || 300;   // 칸 높이는 영수증을 따라가므로, 축척은 가장 긴 영수증 = --rh(화면 50%)로
  const perDot = Math.min(boxH / (CONFIG.maxLengthMm * CONFIG.dotsPerMm), boxW / state.canvas.width);
  state.canvas.style.width = Math.round(state.canvas.width * perDot) + "px";
  state.canvas.style.height = Math.round(state.canvas.height * perDot) + "px";
  box.append(state.canvas);
  renderDevbar();
}

// 단계 문구: 글·입력 칸·영수증은 화면 세로 가운데, 버튼은 아래 시계 줄(style.css .actions) → 단계가 바뀌어도 버튼 자리가 같아요.
// 확인 단계 영수증 칸 높이 = 영수증 길이(가장 긴 영수증 = 화면 높이 50%, --rh). 쓴 글 칸은 처음부터 가장 넓게 차는 38자(띄어쓰기 없는 한글 + 커서)가 들어가는 높이 → 많이 써도 밑줄이 안 내려가요.
// (2026-12-14 작가 "입력과 확인, 출력을 화면 중앙에 정렬할거야. 엮기도 버튼을 확인과 같은 위치에 두자. 그리고, 38가 들어갈 공간을 애초에 만들어놓자"
//  → "버튼은 하단에 시간라인에 정렬해야하고, 그걸 제외한 글과 입력창, 영수증 등만 중앙정렬을 해")
function sizeCopies() {
  const vh = innerHeight, rs = document.documentElement.style, ty = $("#typed");
  rs.setProperty("--rh", Math.round(vh * 0.5) + "px");
  // 엮기·확인 설명 글 자리 = 위 진행 표시(엮기·확인·출력) 아래 + 바깥 여백 2배
  const mg = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--mg")) || 25;
  rs.setProperty("--ui", Math.round($(".progress").getBoundingClientRect().bottom + mg * 2) + "px");
  rs.removeProperty("--th");
  const c = ty.cloneNode(false);
  c.removeAttribute("id"); c.removeAttribute("aria-live");
  c.style.cssText = `position:absolute; left:0; top:0; width:${ty.getBoundingClientRect().width}px; height:auto; visibility:hidden;`;
  c.textContent = "가".repeat(CONFIG.maxChars);
  ty.parentNode.append(c);
  rs.setProperty("--th", Math.ceil(c.getBoundingClientRect().height) + "px");
  c.remove();
}
addEventListener("resize", sizeCopies);

// 화면 크기가 바뀌면 미리보기 영수증 크기도 다시 맞춰요
addEventListener("resize", () => { if (current().id === "preview" && state.plan) showPreview(); });

/* ---------- 출력 ---------- */
async function enterPrinting() {
  Loom.typing = false;
  state.printError = null;
  await fontsReady();
  if (!state.canvas) {                                 // 개발 바로 바로 들어온 경우
    state.weave = Loom.weave();
    state.plan = planStrip(state.text || "엮다");
    state.canvas = renderStrip(state.plan, state.weave);
  }
  const img = $("#print-img");
  img.src = state.canvas.toDataURL("image/png");
  await img.decode().catch(() => {});
  setPageSize();

  if (CONFIG.printMode === "server") {
    try { await sendToPrinter(state.canvas); }
    catch (e) {
      console.error(e);
      if (current().id !== "printing") return;
      state.printError = `출력되지 않았습니다. 프린터 전원과 용지를 확인한 뒤 다시 눌러 주세요. (${e.message})`;
      goTo("preview");
      return;
    }
  }
  if (CONFIG.printMode === "dialog") window.print();   // 인쇄창이 닫힐 때까지 여기서 멈춰요
  if (current().id !== "printing") return;

  await Loom.release();                                // 띠가 아래로 빠졌다가 앞사람들 곁에 내려앉아요
  if (current().id === "printing") step(1);
}

/* ---------- 완료 ---------- */
let doneTimer;
function enterDone() {
  let left = CONFIG.doneResetSec;
  $("#done-count").textContent = left;
  doneTimer = setInterval(() => {
    left -= 1;
    $("#done-count").textContent = left;
    if (left <= 0) restart();
  }, 1000);
}
function leaveDone() { clearInterval(doneTimer); }

/* ---------- 무입력 자동 초기화: 치다 만 글은 한 자씩 풀고 처음으로 ---------- */
let idleTimer;
function bumpIdle() {
  clearTimeout(idleTimer);
  if (["intro", "printing", "done"].includes(current().id)) return;
  idleTimer = setTimeout(async () => {
    if (current().id === "type" && state.text) await Loom.unravel();
    restart();
  }, CONFIG.idleResetSec * 1000);
}

/* ---------- 개발 바 (?dev) ---------- */
const SIDE_LABEL = { top: "위끼리", bottom: "아래끼리", random: "랜덤" };
function renderDevbar() {
  if (!params.has("dev")) return;
  const bar = $("#devbar");
  bar.hidden = false;
  const w = CONFIG.weave;
  const now = Loom.weave();
  bar.innerHTML = `<span>${CONFIG.printMode} · 쌓인 띠 ${Loom.savedCount()}</span>` + FLOW.map((s, i) =>
    `<button data-dev="${s.id}" class="${i === state.index ? "on" : ""} ${isOn(s) ? "" : "off"}">${s.id}</button>`
  ).join("") +
    `<span>위빙</span>` +
    `<button data-weave="side">맞대기: ${SIDE_LABEL[w.side]}${w.side === "random" ? ` (이번 ${SIDE_LABEL[now.side]})` : ""}</button>` +
    `<button data-weave="blend">겹친 곳: ${w.blend === "xor" ? "비우기" : "검정"}</button>` +
    `<button data-weave="vary">한 줄 변주: ${w.vary.enabled ? "켜짐" : "꺼짐"}</button>` +
    `<button data-weave="roll">다시 뽑기 (겹침 ${Math.round(now.overlap * 100)}%)</button>`;
}
$("#devbar").addEventListener("click", (e) => {
  e.stopPropagation();
  const b = e.target.closest("[data-dev]");
  if (b) { goTo(b.dataset.dev); return; }
  const t = e.target.closest("[data-weave]");
  if (!t) return;
  const w = CONFIG.weave;
  const k = t.dataset.weave;
  if (k === "side") w.side = { random: "top", top: "bottom", bottom: "random" }[w.side];
  if (k === "blend") w.blend = w.blend === "xor" ? "union" : "xor";
  if (k === "vary") w.vary.enabled = !w.vary.enabled;
  const next = k === "roll" ? rollWeave() : { ...Loom.weave(), side: pickSide(), blend: w.blend };
  Loom.setWeave(next);
  if (current().id === "preview" && state.plan) { state.weave = next; showPreview(); }
  else renderDevbar();
});

/* ============================================================
   방명록과 같은 문법 (2026-12-14 작가 "지금 방명록 웹의 컨셉을 영수증 웹(팀원이 제작한)거에 적용을 해보자. 버튼이나 트랜지션등을 정해서 통일해보자")
   방명록 web/guestbook/app.js 의 fills()·fillTiming()·press()·weaveClip()을 옮겼어요(GSAP 없이). 박자 BEAT·throwEase는 loom.js
   ============================================================ */

/* ---------- 버튼 호버: 틀(위아래 괄호) 안을 실 색 올이 아래 올부터 한 올씩, 좌우 번갈아(북의 왕복) 채움 ----------
   올마다 실 색 띠 + 그 안에 바탕색 글자(채워진 만큼만 글자가 뒤집혀 보임). 벗어나면 위 올부터 풀림.
   박자: 올 k가 0.035초 간격으로 출발해 0.12초에 지나가는 흐름을, 시계째 BEAT로 순간이동·멈춤. 올마다 CSS linear() 곡선 */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const LINEAR_OK = typeof CSS !== "undefined" && CSS.supports("transition-timing-function", "linear(0, 0.5 40%, 1)");
function fillTiming(n, k, j) {
  if (!LINEAR_OK) return `--in:${k * 35}ms;--out:${j * 35}ms`;
  const gap = 0.035, sweep = 0.12, T = (n - 1) * gap + sweep, nb = beats(T), D = nb * (BEAT.move + BEAT.hold) - BEAT.hold, E = throwEase(nb);
  const curve = (order) => {
    const pts = [];
    for (let q = 0; q <= 60; q++) {
      const u = q / 60, v = clamp((T * E(u) - order * gap) / sweep, 0, 1);
      pts.push(`${+v.toFixed(3)} ${+(u * 100).toFixed(2)}%`);
    }
    return `linear(${pts.join(",")})`;
  };
  return `--d:${Math.round(D * 1000)}ms;--ei:${curve(k)};--eo:${curve(j)}`;
}
/* ---------- 버튼 실: 방명록과 같음(web/guestbook/app.js PEN·strokesOf·btnThread 그대로) ---------- */
const BTHR = { k: 160 };                          // 글자를 재는 크기(px)
const strokeMemo = new Map();
document.fonts.addEventListener("loadingdone", () => strokeMemo.clear());   // 글꼴이 새로 불러와지면 다시 잼
// 잇는 실(작가 2026-12-15 "글씨 쓰는 순서대로, 이전획의 마지막과 이후획의 처음을 이으라니까" → "한 자음 모음 내에서는 잇는 선은 표기하지 않아. 최소 단위는 자음모음 한개야"
// → "처음과 끝은 위아래 대괄호야. 잇는 선이 글자 외곽 밖으로 삐져나오지 않게 해"):
// 글자를 자모(첫소리·가운뎃소리·받침)로 나누고, 자모마다 손글씨 필순 표(C·V)로 첫 획의 처음·마지막 획의 끝을 그 글자 잉크에서 찾음(로마자는 글자 하나가 한 단위).
// → strokesOf(ch).list = 쓰는 순서대로 자모마다 [{ s:[x,y], e:[x,y] }] (단위 em, 원점 = 글자 왼쪽·기준선). 실은 앞 자모의 e → 다음 자모의 s, 자모 안에는 실 없음.
const PEN = (() => {
  const E = (P, f) => P.reduce((m, p) => f(p) < f(m) ? p : m);
  const top = (P) => E(P, p => p[1] * 1e4 + p[0]), topR = (P) => E(P, p => p[1] * 1e4 - p[0]);
  const bot = (P) => E(P, p => -p[1] * 1e4 + p[0]), botR = (P) => E(P, p => -p[1] * 1e4 - p[0]);
  const lft = (P) => E(P, p => p[0] * 1e4 + p[1]), lftB = (P) => E(P, p => p[0] * 1e4 - p[1]);
  const rgt = (P) => E(P, p => -p[0] * 1e4 + p[1]), rgtB = (P) => E(P, p => -p[0] * 1e4 - p[1]);
  const TL = (P) => E(P, p => p[0] + p[1]), TR = (P) => E(P, p => p[1] - p[0]), BL = (P) => E(P, p => p[0] - p[1]), BR = (P) => E(P, p => -p[0] - p[1]);
  const box = (P) => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; P.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }); return { x0, x1, y0, y1, w: x1 - x0 + 1, h: y1 - y0 + 1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 }; };
  const band = (P, f0, f1, ax = 1) => { const b = box(P), lo = ax ? b.y0 + b.h * f0 : b.x0 + b.w * f0, hi = ax ? b.y0 + b.h * f1 : b.x0 + b.w * f1; const Q = P.filter(p => p[ax] >= lo && p[ax] <= hi); return Q.length ? Q : P; };
  // 가로줄(가로획)이 지나는 높이: 띠 안에서 가로로 가장 넓게 찬 줄
  const barY = (P, f0, f1) => { const b = box(P), cnt = new Map(); P.forEach(([x, y]) => { if (y >= b.y0 + b.h * f0 && y <= b.y0 + b.h * f1) cnt.set(y, (cnt.get(y) || 0) + 1); }); let by = b.cy, bc = -1; cnt.forEach((c, y) => { if (c > bc) { bc = c; by = y; } }); return by; };
  const row = (P, y, t = 2) => { const Q = P.filter(p => Math.abs(p[1] - y) <= t); return Q.length ? Q : P; };
  const col = (P, x, t = 2) => { const Q = P.filter(p => Math.abs(p[0] - x) <= t); return Q.length ? Q : P; };
  // 세로 기둥이 지나는 x: 띠 안에서 세로로 가장 길게 찬 열
  const stemX = (P, f0 = 0, f1 = 1) => { const b = box(P), cnt = new Map(); P.forEach(([x]) => { if (x >= b.x0 + b.w * f0 && x <= b.x0 + b.w * f1) cnt.set(x, (cnt.get(x) || 0) + 1); }); let bx = b.cx, bc = -1; cnt.forEach((c, x) => { if (c > bc || (c === bc && x > bx)) { bc = c; bx = x; } }); return bx; };
  const halves = (P) => { const b = box(P), cols = new Map(); P.forEach(([x]) => cols.set(x, 1)); let gx = b.cx, gl = 0, run = 0, st = 0; for (let x = b.x0; x <= b.x1; x++) { if (!cols.has(x)) { if (!run) st = x; run++; if (run > gl) { gl = run; gx = st + run / 2; } } else run = 0; } return [P.filter(p => p[0] < gx), P.filter(p => p[0] >= gx)]; };
  const comps = (P) => { const S = new Map(P.map(p => [p[0] + "," + p[1], p])), seen = new Set(), out = []; P.forEach(p => { const k0 = p[0] + "," + p[1]; if (seen.has(k0)) return; const q = [p], cp = []; seen.add(k0); while (q.length) { const o = q.pop(), [x, y] = o; cp.push(o); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const kk = (x + dx) + "," + (y + dy); if (S.has(kk) && !seen.has(kk)) { seen.add(kk); q.push(S.get(kk)); } } } if (cp.length > 6) out.push(cp); }); return out.sort((a, b) => box(a).y0 - box(b).y0); };
  // 획 끝 p에서 그 둘레(반지름 r) 잉크의 가운데로 옮김 = 획 안쪽
  // 실 끝 = 획 끝 둘레(글자 0.1배 안)에서 획 한가운데(윤곽에서 가장 먼 점)로, 같으면 획 끝에 가까운 쪽 → 실 끝이 획 안에 숨음
  const inkSet = new WeakMap(), setOf = (Q) => { let s = inkSet.get(Q); if (!s) { s = new Set(Q.map(([x, y]) => x * 4096 + y)); inkSet.set(Q, s); } return s; };
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [.7071, .7071], [-.7071, .7071], [.7071, -.7071], [-.7071, -.7071]];
  const inw = (p, Q) => {
    const S = setOf(Q), r = BTHR.k * .1, has = (x, y) => S.has(Math.round(x) * 4096 + Math.round(y));
    const depth = (q) => { for (let t = 1; t < 24; t++) for (const [dx, dy] of DIRS) if (!has(q[0] + dx * t, q[1] + dy * t)) return t; return 24; };
    let best = p, bs = -1e9;
    for (const q of Q) { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d > r) continue; const s = depth(q) - d * .15; if (s > bs) { bs = s; best = q; } }
    return best;
  };
  const ring = (P) => { const b = box(P); const t = E(P, p => p[1] * 1e4 + Math.abs(p[0] - b.cx)); return [[t, t]]; };

  // 닿소리(첫소리·받침): 손글씨 필순
  const C = {
    "ㄱ": (P) => [[lft(band(P, 0, .25)), botR(P)]],   // 윗가로 왼쪽 끝 → 아래로 내린 끝
    "ㄴ": (P) => [[top(P), rgtB(P)]],
    "ㄷ": (P) => { const tb = band(P, 0, .3); return [[TL(P), rgt(tb)], [TL(P), rgtB(P)]]; },
    "ㄹ": (P) => { const y = barY(P, .3, .7), m = row(P, y); return [[TL(P), [rgt(m)[0], y]], [[lft(m)[0], y], [rgt(m)[0], y]], [[lft(m)[0], y], rgtB(P)]]; },
    "ㅁ": (P) => [[TL(P), BL(P)], [TL(P), BR(P)], [BL(P), BR(P)]],
    "ㅂ": (P) => { const [a, b] = halves(band(P, 0, .35)), y = barY(P, .3, .75), m = row(P, y); return [[top(a), BL(P)], [topR(b), BR(P)], [[lft(m)[0], y], [rgt(m)[0], y]], [BL(P), BR(P)]]; },
    "ㅅ": (P) => { const b = box(P), m = row(P, Math.round(b.y0 + b.h * .45)); return [[top(P), BL(P)], [[(lft(m)[0] + rgt(m)[0]) / 2, m[0][1]], BR(P)]]; },
    "ㅇ": ring,
    "ㅈ": (P) => { const tb = band(P, 0, .25), b = box(P), m = row(P, Math.round(b.y0 + b.h * .6)); return [[lft(tb), rgt(tb)], [[box(tb).cx, box(tb).y1], BL(P)], [[(lft(m)[0] + rgt(m)[0]) / 2, m[0][1]], BR(P)]]; },
    "ㅊ": (P) => { const cs = comps(P), d = cs[0], rest = P.filter(p => !d.includes(p)); return [[lft(d), rgt(d)], ...C["ㅈ"](rest.length ? rest : P)]; },
    "ㅋ": (P) => { const y = barY(P, .35, .7), m = row(P, y); return [[lft(P), botR(P)], [[lft(m)[0], y], [rgt(m)[0], y]]]; },
    "ㅌ": (P) => { const tb = band(P, 0, .3), y = barY(P, .3, .7), m = row(P, y); return [[lft(tb), rgt(tb)], [[lft(m)[0], y], [rgt(m)[0], y]], [TL(P), rgtB(P)]]; },
    "ㅍ": (P) => { const tb = band(P, 0, .3), bb = band(P, .7, 1), [a, b] = halves(band(P, .3, .7)); return [[lft(tb), rgt(tb)], [top(a), bot(a)], [top(b), bot(b)], [lft(bb), rgt(bb)]]; },
    "ㅎ": (P) => { const cs = comps(P), t = cs[0], bt = box(t), o = cs[cs.length - 1], bo = box(o); return [bt.w >= bt.h ? [lft(t), rgt(t)] : [top(t), bot(t)], [E(o, p => p[1] * 1e4 + Math.abs(p[0] - bo.cx)), E(o, p => p[1] * 1e4 + Math.abs(p[0] - bo.cx))]]; },   // 꼭지 → … → 고리(위에서 시작해 위에서 끝남)
  };
  const dbl = (f) => (P) => { const [a, b] = halves(P); return [...f(a), ...f(b)]; };
  C["ㄲ"] = dbl(C["ㄱ"]); C["ㄸ"] = dbl(C["ㄷ"]); C["ㅃ"] = dbl(C["ㅂ"]); C["ㅆ"] = dbl(C["ㅅ"]); C["ㅉ"] = dbl(C["ㅈ"]);

  // 홀소리
  const V = {
    "ㅣ": (P) => [[top(P), bot(P)]],
    "ㅏ": (P) => { const x = stemX(P), r = rgt(P); return [[top(P), bot(P)], [[x, r[1]], r]]; },
    "ㅑ": (P) => { const x = stemX(P), b = box(P), r1 = rgt(P.filter(p => p[1] < b.cy)), r2 = rgt(P.filter(p => p[1] >= b.cy)); return [[top(P), bot(P)], [[x, r1[1]], r1], [[x, r2[1]], r2]]; },
    "ㅓ": (P) => { const x = stemX(P), l = lft(P); return [[l, [x, l[1]]], [top(P), bot(P)]]; },
    "ㅕ": (P) => { const x = stemX(P), b = box(P), l1 = lft(P.filter(p => p[1] < b.cy)), l2 = lft(P.filter(p => p[1] >= b.cy)); return [[l1, [x, l1[1]]], [l2, [x, l2[1]]], [top(P), bot(P)]]; },
    // 짧은 세로획이 위 닿소리에 붙어 떨어져 나갔으면(로·료·완) 가로획 위 그 자리(ㅗ = 가운데, ㅛ = 1/3·2/3)에서 시작
    "ㅗ": (P) => { const b = box(P), y = barY(P, .5, 1), t = b.h > BTHR.k * .16 ? top(P) : [b.cx, b.y0]; return [[t, [t[0], y]], [lft(P), rgt(P)]]; },
    "ㅛ": (P) => { const b = box(P), y = barY(P, .5, 1), [a, c] = halves(band(P, 0, .5)), s1 = b.h > BTHR.k * .16 ? top(a) : [b.x0 + b.w / 3, b.y0], s2 = b.h > BTHR.k * .16 ? top(c) : [b.x0 + b.w * 2 / 3, b.y0]; return [[s1, [s1[0], y]], [s2, [s2[0], y]], [lft(P), rgt(P)]]; },
    "ㅜ": (P) => { const y = barY(P, 0, .5), b = bot(P); return [[lft(P), rgt(P)], [[b[0], y], b]]; },
    "ㅠ": (P) => { const y = barY(P, 0, .5), [a, b] = halves(band(P, .5, 1)); return [[lft(P), rgt(P)], [[bot(a)[0], y], bot(a)], [[bot(b)[0], y], bot(b)]]; },
    "ㅡ": (P) => [[lft(P), rgt(P)]],
    "ㅐ": (P) => { const [a, b] = halves(P); return [...V["ㅏ"](a), ...V["ㅣ"](b)]; },
    "ㅔ": (P) => { const [a, b] = halves(P); return [...V["ㅓ"](a), ...V["ㅣ"](b)]; },
    "ㅒ": (P) => { const [a, b] = halves(P); return [...V["ㅑ"](a), ...V["ㅣ"](b)]; },
    "ㅖ": (P) => { const [a, b] = halves(P); return [...V["ㅕ"](a), ...V["ㅣ"](b)]; },
  };
  const CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ", JUNG = "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ";
  const JONG = ["", "ㄱ", "ㄲ", "ㄱㅅ", "ㄴ", "ㄴㅈ", "ㄴㅎ", "ㄷ", "ㄹ", "ㄹㄱ", "ㄹㅁ", "ㄹㅂ", "ㄹㅅ", "ㄹㅌ", "ㄹㅍ", "ㄹㅎ", "ㅁ", "ㅂ", "ㅂㅅ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];
  const MIX = { "ㅘ": ["ㅗ", "ㅏ"], "ㅙ": ["ㅗ", "ㅐ"], "ㅚ": ["ㅗ", "ㅣ"], "ㅝ": ["ㅜ", "ㅓ"], "ㅞ": ["ㅜ", "ㅔ"], "ㅟ": ["ㅜ", "ㅣ"], "ㅢ": ["ㅡ", "ㅣ"] };

  // 나눌 자리: 띠(f0~f1) 안에서 잉크가 가장 적은 줄(같으면 ax=1: 아래쪽 / ax=0: 오른쪽)
  const cut = (P, ax, f0, f1) => { const b = box(P), lo = ax ? b.y0 + b.h * f0 : b.x0 + b.w * f0, hi = ax ? b.y0 + b.h * f1 : b.x0 + b.w * f1, cnt = new Map(); P.forEach(p => cnt.set(p[ax], (cnt.get(p[ax]) || 0) + 1)); let bv = lo, bc = 1e9; for (let v = Math.round(lo); v <= hi; v++) { const c = cnt.get(v) || 0; if (c <= bc) { bc = c; bv = v; } } return bv; };
  // 받침이 있으면 맨 아래 비어 있는 줄 아래
  const lowGap = (P) => { const b = box(P), rows = new Set(P.map(p => p[1])); for (let y = b.y1 - Math.round(b.h * .12); y > b.y0 + b.h * .35; y--) if (!rows.has(y)) return y; return cut(P, 1, .4, .85); };
  // 가운뎃소리 기둥 왼쪽에 비어 있는 열(오른쪽부터)
  const rightGap = (P) => { const b = box(P), cols = new Set(P.map(p => p[0])); for (let x = b.x1 - Math.round(b.w * .1); x > b.x0 + b.w * .3; x--) if (!cols.has(x)) return x; return cut(P, 0, .35, .85); };
  const topGap = (P) => { const b = box(P), rows = new Set(P.map(p => p[1])); for (let y = b.y1 - Math.round(b.h * .1); y > b.y0 + b.h * .25; y--) if (!rows.has(y)) return y; return cut(P, 1, .3, .85); };

  const LATIN = {
    "I": (P) => { const tb = band(P, 0, .15), bb = band(P, .85, 1), x = stemX(P); return [[lft(tb), rgt(tb)], [[x, box(P).y0], [x, box(P).y1]], [lft(bb), rgt(bb)]]; },
    "D": (P) => [[TL(P), BL(P)], [TL(P), BL(P)]],
    "O": ring,
    "G": (P) => { const b = box(P), up = P.filter(p => p[1] < b.cy && p[0] > b.cx), mid = P.filter(p => p[0] > b.cx && Math.abs(p[1] - (b.cy + b.h * .08)) < b.h * .08); return [[rgt(up.length ? up : P), lft(mid.length ? mid : P)]]; },
    "R": (P) => { const y = barY(P, .4, .65), m = row(P, y), x0 = box(P).x0; return [[TL(P), BL(P)], [TL(P), [x0, y]], [[(lft(m)[0] + rgt(m)[0]) / 2, y], BR(P)]]; },
    "W": (P) => [[TL(P), TR(P)]],
  };

  // P: 글자 잉크 화소 [x,y] 목록 → 쓰는 순서대로의 획 [[s,e], …] (화소 좌표)
  return function pen(ch, P) {
    if (!P.length) return [];
    const code = ch.charCodeAt(0) - 0xAC00;
    if (code < 0 || code > 11171) { const f = LATIN[ch.toUpperCase()], L = f ? f(P) : [[TL(P), BR(P)]]; return [[inw(L[0][0], P), inw(L[L.length - 1][1], P)]]; }   // 로마자는 글자 하나가 한 단위
    const cho = CHO[(code / 588) | 0], jung = JUNG[((code % 588) / 28) | 0], jong = JONG[code % 28];
    // 자모 나누기: 떨어진 덩어리 단위로(받침 = 맨 아래 빈 줄 아래, 세로 홀소리 = 가장 오른쪽 덩어리, 가로 홀소리 = 가장 아래 덩어리)
    let all = comps(P), fin = [];
    // 받침 = 글자 바닥까지 내려오고 위쪽 절반 아래에서 시작하는 덩어리(기둥 옆에 나란히 있어도 됨, 완의 ㄴ)
    if (jong) { const bP = box(P), isF = (q) => { const b = box(q); return b.y1 > bP.y1 - bP.h * .15 && b.y0 > bP.y0 + bP.h * .45; }; fin = all.filter(isF).flat(); all = all.filter(q => !isF(q)); }
    // 가로 홀소리(ㅗㅛㅜㅠㅡ)가 받침에 붙어 한 덩어리면(출·줄·굴: ㅜ 꼭지가 ㄹ에 닿음) 맨 위의 넓은 가로획(+꼭지)까지를 가운뎃소리, 그 아래를 받침으로 나눔
    const barSplit = (Q) => {
      if (!jong || !Q.length || !"ㅗㅛㅜㅠㅡ".includes(jung)) return null;
      const bP = box(P), bQ = box(Q), cnt = new Map(); Q.forEach(p => cnt.set(p[1], (cnt.get(p[1]) || 0) + 1));
      let y = bQ.y0; while (y <= bQ.y0 + bQ.h * .3 && (cnt.get(y) || 0) < bP.w * .9) y++;
      if (y > bQ.y0 + bQ.h * .3) return null;   // 맨 위 30% 안에 거의 글자 폭인 가로획이 없음
      while ((cnt.get(y) || 0) >= bP.w * .5) y++;   // 가로획 끝
      const stub = cnt.get(y) || 0;
      if ("ㅜㅠ".includes(jung)) while (y < bQ.y1 && (cnt.get(y) || 0) < Math.max(stub * 2.5, bP.w * .3)) y++;   // 꼭지를 지나 받침 윗줄까지
      const lo = Q.filter(p => p[1] >= y);
      return lo.length > bP.w * .5 ? [Q.filter(p => p[1] < y), lo] : null;
    };
    if (fin.length) { const sp = barSplit(fin); if (sp) { all = [...all, sp[0]]; fin = sp[1]; } }
    const flat = (L) => L.flat(), byX1 = (L) => L.reduce((m, q) => box(q).x1 > box(m).x1 ? q : m), byY1 = (L) => L.reduce((m, q) => box(q).y1 > box(m).y1 ? q : m);
    let ini = [], vow = [];
    // ㅓ·ㅕ·ㅔ·ㅖ의 짧은 가로획이 기둥과 떨어져 있으면(굵은 글자) 기둥 바로 왼쪽의 납작한 덩어리도 가운뎃소리
    const vert = (L) => { const v = byX1(L), bv = box(v), V2 = L.filter(q => { const b = box(q); return q === v || b.x0 >= bv.x0 || ("ㅓㅕㅔㅖㅝㅞ".includes(jung) && b.h < BTHR.k * .15 && b.x1 >= bv.x0 - BTHR.k * .06 && b.y0 >= bv.y0 + bv.h * .15 && b.y1 <= bv.y1); }); return [L.filter(q => !V2.includes(q)), V2]; };
    const hori = (L) => { const h = byY1(L), hy = box(h).y0; const H2 = L.filter(q => q === h || box(q).y0 >= hy); return [L.filter(q => !H2.includes(q)), H2]; };
    if (!all.length) return [];
    if ("ㅗㅛㅜㅠㅡ".includes(jung)) {
      let [a, b] = hori(all);
      // 한 덩어리(구: ㄱ 다리가 ㅜ 가로획에 닿음)면 가장 아래의 거의 글자 폭인 가로획 윗줄에서 나눔, 없으면 빈 줄
      const wideTop = (Q) => { const b = box(Q), cnt = new Map(); Q.forEach(p => cnt.set(p[1], (cnt.get(p[1]) || 0) + 1)); let y = b.y1; while (y > b.y0 + b.h * .3 && (cnt.get(y) || 0) < b.w * .7) y--; if (y <= b.y0 + b.h * .3) return null; while ((cnt.get(y - 1) || 0) >= b.w * .5) y--; return y - 1; };
      if (!a.length) { const Q = flat(all), y = wideTop(Q) ?? topGap(Q); a = [Q.filter(p => p[1] <= y)]; b = [Q.filter(p => p[1] > y)]; }
      let vb = flat(b);
      if (!fin.length) { const sp = barSplit(vb); if (sp) { vb = sp[0]; fin = sp[1]; } }
      ini = flat(a); vow = V[jung](vb);
    } else if (MIX[jung]) {
      let [a, b] = vert(all), hp;
      if (a.length >= 2) { const [a2, h2] = hori(a); a = a2; hp = flat(h2); }
      else { const Q = flat(b), x = stemX(Q, .5, 1) - box(Q).w * .06; hp = Q.filter(p => p[0] < x); b = [Q.filter(p => p[0] >= x)]; }
      ini = flat(a); vow = [...V[MIX[jung][0]](hp.length ? hp : flat(b)), ...V[MIX[jung][1]](flat(b))];
    } else {
      let [a, b] = vert(all);
      if (!a.length) {   // 첫소리와 가운뎃소리가 한 덩어리(명): 기둥(가장 높게 찬 열) 왼쪽으로 가다 첫소리 세로획(높게 찬 열)을 만나는 자리에서 나눔
        const Q = flat(all), bq = box(Q), cnt = new Map(); Q.forEach(([x]) => cnt.set(x, (cnt.get(x) || 0) + 1));
        const c = (x) => cnt.get(x) || 0, sx = stemX(Q, .55, 1), mx = c(sx);
        let l = sx; while (l > bq.x0 && c(l - 1) >= mx * .6) l--;
        let e = l - 1; while (e > bq.x0 && c(e) < mx * .6) e--;
        const x = e > bq.x0 ? e : rightGap(Q);
        a = [Q.filter(p => p[0] <= x)]; b = [Q.filter(p => p[0] > x)];
      }
      ini = flat(a); let vp = flat(b);
      // ㅓ·ㅕ·ㅔ·ㅖ 가로획이 첫소리에 붙어 있으면(명의 ㅁ+ㅕ): 첫소리 오른쪽 세로 기둥(높게 찬 열)에서 잘라 그 오른쪽을 가운뎃소리로
      if ("ㅓㅕㅔㅖ".includes(jung) && ini.length) {
        const bv = box(vp), bi = box(ini);
        const vc = new Map(); vp.forEach(([x]) => vc.set(x, (vc.get(x) || 0) + 1));
        const vmax = Math.max(...vc.values()), sw = [...vc.values()].filter(n => n >= vmax * .5).length;
        // 가운뎃소리에 이미 가로획이 들어 있으면(기둥 폭의 2배보다 넓음) 첫소리를 건드리지 않음(처·쳐·전의 ㅊ·ㅈ)
        if (bv.w <= sw * 2 && bi.x1 >= bv.x0 - BTHR.k * .06) {
          const cnt = new Map(); ini.forEach(([x]) => cnt.set(x, (cnt.get(x) || 0) + 1));
          let sx = bi.x1; while (sx > bi.x0 && (cnt.get(sx) || 0) < bi.h * .45) sx--;
          const mv = ini.filter(p => p[0] > sx && p[1] >= bv.y0 && p[1] <= bv.y1);
          if (mv.length && mv.length < ini.length * .5) { const ms = new Set(mv); ini = ini.filter(p => !ms.has(p)); vp = [...vp, ...mv]; }
        }
      }
      vow = V[jung](vp);
    }
    const rest = flat(all);
    const cons = (j, Q) => { if (!Q.length) return []; if (C[j]) return C[j](Q); const [a, b] = halves(Q); return [...(C[j[0]] ? C[j[0]](a.length ? a : Q) : []), ...(C[j[1]] ? C[j[1]](b.length ? b : Q) : [])]; };
    // 실은 자모 사이만(작가 2026-12-15 "한 자음 모음 내에서는 잇는 선은 표기하지 않아. 최소 단위는 자음모음 한개야"): 자모 = [첫 획의 처음, 마지막 획의 끝]
    // 실 끝은 획 끝 윤곽에서 획 안쪽으로 조금(글자 뒤에 숨게 → 실이 글자 외곽 밖으로 삐져나오지 않음, 작가 2026-12-15)
    const J = (L, Q) => L.length ? [[inw(L[0][0], Q), inw(L[L.length - 1][1], Q)]] : [];
    const used = new Set([...ini, ...fin]), vq = P.filter(p => !used.has(p));
    return [...J(cons(cho, ini.length ? ini : rest), ini.length ? ini : rest), ...J(vow, vq), ...J(cons(jong, fin), fin)];
  };
})();

function strokesOf(ch, font, wt = "400") {
  const key = wt + " " + font + "|" + ch;
  if (strokeMemo.has(key)) return strokeMemo.get(key);
  const k = BTHR.k, c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true });
  g.font = `${wt} ${k}px ${font}`;
  const m = g.measureText(ch), pad = Math.round(k * .2);
  const W = Math.ceil(m.width) + pad * 2, H = Math.ceil(k * 1.6), B = Math.round(k * 1.15);
  c.width = W; c.height = H;
  g.font = `${wt} ${k}px ${font}`; g.fillStyle = "#000"; g.textBaseline = "alphabetic"; g.fillText(ch, pad, B);
  const px = g.getImageData(0, 0, W, H).data, P = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (px[(y * W + x) * 4 + 3] > 110) P.push([x, y]);
  const em = (p) => [(p[0] - pad) / k, (p[1] - B) / k];
  const out = { asc: m.fontBoundingBoxAscent / k, list: PEN(ch, P).map(([s, e]) => ({ s: em(s), e: em(e) })) };
  if (document.fonts.status === "loaded" && document.fonts.check(`${wt} ${k}px ${font}`)) strokeMemo.set(key, out);   // 글꼴이 다 불러와지기 전(맥에 깔린 다른 판·대신 쓴 글꼴로 잴 수 있음)에는 기억하지 않음
  return out;
}
// 랜딩 버튼의 잇는 실 = 글자 외곽선 모서리를 잇는 선(작가 2026-12-15 일러스트에서 [방명록 남기기]를 직접 이음 + "그냥 선을 기준으로 잇는게 아닌, 글자 등 외곽선을 만들어서, 외곽선을 기준으로 이어야해",
// 작은 버튼은 "원래대로"). 버튼_괄호_1920.ai: [방명록 남기기] = 작가가 그린 점 그대로, [시작하기] = 같은 규칙으로 글꼴 외곽선에서 잰 점(맞닿은 자모는 한 덩어리, 들어감 = 첫 획 끝 왼쪽 위 모서리, 나감 = 마지막 획 끝 모서리 중 다음 쪽, ㅇ = 위 → 오른쪽 아래).
// 단위 em, 원점 = 첫 글자 왼쪽(글자 자리)·기준선. 점 순서 = 첫 덩어리의 처음, 그 끝, 다음 덩어리의 처음 … 마지막 끝(btnThread가 앞뒤에 괄호 점을 붙여 둘씩 이음)
const OUTLINE_THREAD = {
  "시작하기": { pts: [[0.34273, -0.70843], [0.6605, -0.17726], [0.76673, -0.76643], [0.86744, 0.09629], [1.23973, -0.71243], [1.7265, -0.34888], [1.81773, -0.76643], [1.81773, -0.25671], [1.35673, -0.19043], [1.91744, 0.14329], [2.43673, -0.71743], [2.71544, -0.63571], [2.30973, -0.53243], [2.71907, -0.13121], [2.91673, -0.76643], [3.01644, 0.09729], [3.47073, -0.69643], [3.44426, -0.16054], [4.05473, -0.76643], [4.15544, 0.09629]] },
  "처음으로": { pl: 0.43109, pr: 0.35705, pts: [[0.26962, -0.71636], [0.51936, -0.67262], [0.16865, -0.54833], [0.64036, -0.13597], [0.61865, -0.38333], [0.85536, 0.08938], [1.41508, -0.70633], [1.87289, -0.49827], [1.22568, -0.32934], [2.02236, -0.28362], [1.34665, -0.17033], [1.90136, 0.12338], [2.50565, -0.63354], [2.95985, -0.34821], [2.32163, -0.05535], [3.11836, -0.05533], [3.53265, -0.70633], [4.21436, -0.05433]] },
  "완료": { pl: 0.46809, pr: 0.35705, pts: [[0.19197, -0.6285], [0.65847, -0.27124], [0.77226, -0.75931], [0.77229, -0.20964], [0.33457, -0.12707], [0.83836, 0.06467], [1.34929, -0.69911], [2.01132, -0.03955]] },
  "고쳐 쓰기": { pl: 0.44409, pr: 0.28505, pts: [[0.23162, -0.68736], [0.71917, -0.23716], [0.5051, -0.36973], [0.9053, -0.0358], [1.3693, -0.71494], [1.61036, -0.68241], [1.26364, -0.55534], [1.73036, -0.12797], [1.90458, -0.75747], [1.95088, 0.07426], [3.10023, -0.70117], [3.61466, -0.29036], [2.88966, -0.04458], [3.67366, -0.04455], [4.06287, -0.68834], [4.03321, -0.12785], [4.65364, -0.75071], [4.70108, 0.08938]] },
  "출력하기": { pl: 0.44409, pr: 0.28505, pts: [[0.38662, -0.75936], [0.67036, -0.72162], [0.22564, -0.62833], [0.83233, -0.39179], [0.12962, -0.33036], [0.83035, 0.09267], [1.27964, -0.71133], [1.69218, -0.3398], [1.7196, -0.6293], [1.89764, -0.23461], [1.40164, -0.16233], [1.95535, 0.13338], [2.44964, -0.71033], [2.71436, -0.66462], [2.31664, -0.52533], [2.71623, -0.14924], [2.94666, -0.75731], [3.00335, 0.09138], [3.48164, -0.68833], [3.46017, -0.13644], [4.08567, -0.7593], [4.14236, 0.08938]] },
};
// 작은 버튼(작가 2026-12-15 "지금 일러스트레이터에서 수정한거 웹에 적용하자"): 일러스트의 괄호 자리·다리·실 굵기 그대로.
// 괄호 선 가운데가 기준선 위 50.61/44em·아래 20.40/44em(랜딩과 같은 비율), 왼쪽·오른쪽은 표의 pl·pr(글자 자리 ↔ 괄호 선 가운데, em),
// 다리 = 선 가운데부터 .27902em(바깥 끝부터 + 괄호 굵기 반), 잇는 실 = 1920에서 0.3px(랜딩 글자 --cvb 44px 기준 비율). 표에 없는 버튼(영수증 이전·다음 등)은 그대로
function tuneBtn(b) {
  const t = b.querySelector("span")?.firstChild?.textContent, o = t && OUTLINE_THREAD[t];
  if (!o || o.pl === undefined) return;
  const h = "var(--bw) / 2";
  b.style.padding = `calc(.0825em + ${h}) calc(${o.pr}em + ${h}) calc(.08137em + ${h}) calc(${o.pl}em + ${h})`;
  b.style.lineHeight = "1.45";                                                   // 위 여백 값은 줄 높이 1.45 기준(쓰는 단 버튼은 1.6을 물려받아 2px 커졌음)
  b.style.setProperty("--leg", `calc(.27902em + ${h})`);
  b.style.setProperty("--tw", "calc(var(--cvb) * .3 / 44)");
}
function btnThread(b) {
  b.querySelector(".bthr")?.remove();
  const sp = b.querySelector("span"), br = b.getBoundingClientRect();
  if (!sp || !br.height) return;
  const cs = getComputedStyle(b), fs = parseFloat(cs.fontSize), font = cs.fontFamily;
  const bt = fs * .28, lw = parseFloat(cs.getPropertyValue("--bw")) || 1.3;                                  // 괄호 다리 길이(.28em)·굵기 = style.css 버튼 괄호
  const pts = [[lw / 2, br.height - bt]];                                       // 처음 = 아래 괄호 왼쪽 꺾인 끝
  const tn = sp.firstChild, txt = tn?.textContent || "";
  const OT = OUTLINE_THREAD[txt]?.pts;
  if (OT && tn) {                                                                // 일러스트에서 이은 버튼: 외곽선 모서리 점(실 끝은 외곽선 안으로 글자 0.6/44)
    const leg = parseFloat(getComputedStyle(b, "::before").height) || bt, ins = fs * .6 / 44 * Math.SQRT1_2;
    const r = document.createRange(); r.setStart(tn, 0); r.setEnd(tn, 1);
    const q = document.createElement("s"); q.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline"; sp.append(q);
    const ox = r.getBoundingClientRect().left - br.left, base = q.getBoundingClientRect().top - br.top; q.remove();
    pts[0] = [lw - ins, br.height - leg + ins];                                   // 아래 괄호 왼쪽 다리 위 안쪽 모서리(다리 안으로)
    OT.forEach(([x, y]) => pts.push([ox + x * fs, base + y * fs]));
    pts.push([br.width - lw + ins, leg - ins]);                                   // 위 괄호 오른쪽 다리 아래 안쪽 모서리
  } else
  for (let i = 0; i < txt.length; i++) {
    if (!txt[i].trim()) continue;
    const r = document.createRange(); r.setStart(tn, i); r.setEnd(tn, i + 1);
    const cr = r.getBoundingClientRect(), st = strokesOf(txt[i], font, cs.fontWeight);
    const ox = cr.left - br.left, base = cr.top - br.top + st.asc * fs;
    st.list.forEach(o => pts.push([ox + o.s[0] * fs, base + o.s[1] * fs], [ox + o.e[0] * fs, base + o.e[1] * fs]));
  }
  if (!(OT && tn)) pts.push([br.width - lw / 2, bt]);   // 끝 = 위 괄호 오른쪽 꺾인 끝
  let d = "";
  for (let i = 0; i + 1 < pts.length; i += 2) d += `M${pts[i][0].toFixed(2)} ${pts[i][1].toFixed(2)}L${pts[i + 1][0].toFixed(2)} ${pts[i + 1][1].toFixed(2)}`;   // 앞 자모의 끝 → 다음 자모의 처음
  const NS = "http://www.w3.org/2000/svg", sv = document.createElementNS(NS, "svg"), pa = document.createElementNS(NS, "path");
  sv.setAttribute("class", "bthr"); sv.setAttribute("aria-hidden", "true");
  sv.setAttribute("width", br.width); sv.setAttribute("height", br.height);
  pa.setAttribute("d", d); sv.append(pa); b.prepend(sv);
}

function fills() {
  document.querySelectorAll(".btn").forEach((b) => {
    tuneBtn(b);
    b.querySelector(".fill")?.remove(); b.querySelector(".bthr")?.remove();   // 실은 채움 안 반전 글에 복사되지 않게 먼저 뺌
    if (!b.querySelector(":scope > span")) b.innerHTML = `<span>${b.innerHTML}</span>`;   // 글 끝 기준점을 재려고 글을 span으로
    const br = b.getBoundingClientRect(), em = parseFloat(getComputedStyle(b).fontSize);
    if (!br.height) return;
    const pin = (sp) => { const q = document.createElement("s"); q.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline"; sp.append(q); const r = q.getBoundingClientRect(); q.remove(); return r; };
    const mark = pin(b.querySelector(":scope > span"));
    // 채움 판은 화면 픽셀 경계에 바깥쪽으로 맞춰요(소수점 위치에서도 괄호 선이 반 px도 안 남게)
    const L = Math.floor(br.left), T = Math.floor(br.top), dx = L - br.left, dy = T - br.top;
    const w = Math.ceil(br.right) - L, h = Math.ceil(br.bottom) - T;
    const n = Math.max(4, Math.round(h / (em * .25))), html = b.innerHTML, pad = getComputedStyle(b).padding;
    const f = document.createElement("span"); f.className = "fill"; f.setAttribute("aria-hidden", "true");
    f.style.cssText = `left:${dx}px;top:${dy}px;width:${w}px;height:${h}px`;
    for (let j = 0; j < n; j++) {
      const y0 = Math.round(j * h / n), y1 = Math.round((j + 1) * h / n), k = n - 1 - j;   // k = 아래에서 몇 번째 올
      const i = document.createElement("i");
      if (k % 2) i.className = "rl";
      i.style.cssText = `top:${y0}px;height:${y1 - y0 + (j < n - 1 ? 1 : 0)}px;` + fillTiming(n, k, j);   // 올마다 1px 겹침(올 사이 흰 줄 방지)
      const lab = document.createElement("b"); lab.className = "lab"; lab.style.cssText = `left:${-dx}px;top:${-dy - y0}px;padding:${pad}`; lab.innerHTML = html;
      i.append(lab); f.append(i);
    }
    b.append(f);
    // 반전 글을 원래 글 자리에 맞춤
    const m = f.getClientRects().length ? pin(f.querySelector(".lab span")) : mark;   // 못 누르는 버튼은 채움이 숨어 있어(display none) 잴 수 없음 → 건너뜀(방명록과 같음)
    const ex = mark.left - m.left, ey = mark.top - m.top;
    if (Math.abs(ex) > .01 || Math.abs(ey) > .01) f.querySelectorAll(".lab").forEach((lab) => {
      lab.style.left = parseFloat(lab.style.left) + ex + "px"; lab.style.top = parseFloat(lab.style.top) + ey + "px";
    });
    btnThread(b);
  });
}

/* ---------- 오른쪽 아래 시각(방명록과 같음, 초 단위) ---------- */
const pad2 = (n) => String(n).padStart(2, "0");
function tick() {
  const d = new Date();
  $("#clock").textContent = `${pad2(d.getMonth() + 1)}.${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}
tick(); setInterval(tick, 1000);

/* ---------- 누름: 아래로 내려왔다가 올라옴(입체감 없음). 아주 짧게 눌러도 보이게 최소 PRESS_MIN초 ---------- */
const PRESS_MIN = 0.1;
function press(b) {
  const t0 = performance.now();
  b.classList.add("down");
  const up = () => {
    removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
    setTimeout(() => b.classList.remove("down"), Math.max(0, PRESS_MIN * 1000 - (performance.now() - t0)));
  };
  addEventListener("pointerup", up); addEventListener("pointercancel", up);
}

/* ---------- 올 단위 전환: 버튼 호버와 같은 문법으로 요소를 드러내거나(짜임) 걷음(풀림) ----------
   el을 가로 올 rows개로 나눠
    짜임(out=false): 맨 아래 올부터 gap 간격으로, 아래 첫 올은 왼→오, 다음 올은 오→왼 번갈아 채움
    풀림(out=true):  맨 위 올부터 gap 간격으로, 각 올이 짜일 때 출발한 쪽으로 걷힘
   시계째 BEAT로 순간이동·멈춤 → 모든 올이 같은 때 바뀌고 같은 때 멈춤. 값은 방명록 GRID↔ROW·랜딩과 같음 */
const VIEWOUT = { rows: 12, sweep: 0.2, gap: 0.03 }, VIEWIN = { rows: 12, sweep: 0.3, gap: 0.045 };
function weaveClip(el, { rows: N, sweep, gap }, out, done) {
  const W = Math.round(el.offsetWidth || innerWidth), H = Math.round(el.offsetHeight || innerHeight);
  const ys = Array.from({ length: N + 1 }, (_, j) => Math.round((j * H) / N));
  let last = -1;
  const draw = (t) => {
    if (t === last) return;
    last = t;
    const R = [], L = [];
    for (let j = 0; j < N; j++) {
      const k = N - 1 - j, order = out ? j : k;                    // k = 아래에서 몇 번째 올(방향), order = 출발 순서
      const q = clamp((t - order * gap) / sweep, 0, 1);
      const w = Math.round((out ? 1 - q : q) * W);
      const l = k % 2 ? W - w : 0, r = k % 2 ? W : w;
      R.push(`${r}px ${ys[j]}px`, `${r}px ${ys[j + 1]}px`); L.unshift(`${l}px ${ys[j + 1]}px`, `${l}px ${ys[j]}px`);
    }
    el.style.clipPath = `polygon(${R.concat(L).join(",")})`;
  };
  const T = (N - 1) * gap + sweep, n = beats(T), D = (n * (BEAT.move + BEAT.hold) - BEAT.hold) * 1000, E = throwEase(n);
  const t0 = performance.now();
  let raf = 0, dead = false;
  const frame = (now) => {
    if (dead) return;
    const u = D > 0 ? Math.min(1, Math.max(0, (now - t0) / D)) : 1;
    draw(T * E(u));
    if (u < 1) raf = requestAnimationFrame(frame); else done && done();
  };
  frame(t0);
  return { kill() { dead = true; cancelAnimationFrame(raf); } };
}

// 단계 문구: 지금 문구가 위 올부터 걷히고 → 새 문구가 아래 올부터 짜여요 (방명록 GRID↔ROW 전환과 같음)
// 대기 화면으로 가거나 대기 화면에서 나올 때는 대기 화면이 덮고 걷히니 문구는 바로 바꿔요
let copyRun = null;
function swapCopy(from, to) {
  const all = [...document.querySelectorAll(".copy")];
  const old = all.find((el) => el.classList.contains("active"));
  const neu = all.find((el) => el.dataset.copy === to);
  copyRun && copyRun.kill(); copyRun = null;
  all.forEach((el) => { el.classList.remove("leaving"); el.classList.toggle("active", el === neu); el.style.clipPath = ""; });
  if (to === "intro" && old && from !== "intro") old.classList.add("leaving");   // 대기 화면이 다 덮을 때까지 지금 문구를 둬요(idleIn이 걷음)
  if (from === "intro" || to === "intro" || !old || !neu || old === neu) return;
  old.classList.add("leaving");
  neu.style.clipPath = "inset(0 0 100% 0)";
  copyRun = weaveClip(old, VIEWOUT, true, () => {
    old.classList.remove("leaving"); old.style.clipPath = "";
    copyRun = weaveClip(neu, VIEWIN, false, () => { neu.style.clipPath = ""; copyRun = null; });
  });
}

// 대기 화면 ↔ 쓰기: 방명록 랜딩과 같음
let idleRun = null;
const idleEl = $(".idle");
function idleOut() {                                     // 시작: 위 올부터 풀려 아래 베틀이 드러나요
  idleRun && idleRun.kill();
  document.body.classList.remove("covering");
  idleEl.classList.add("leaving");
  idleRun = weaveClip(idleEl, VIEWOUT, true, () => { idleEl.classList.remove("leaving"); idleEl.style.clipPath = ""; idleRun = null; Drift.stop(); });
}
function idleIn() {                                      // 처음으로: 아래 올부터 덮여요(덮는 동안 아래 베틀은 그대로)
  idleRun && idleRun.kill();
  idleEl.classList.remove("leaving");
  document.body.classList.add("covering");
  idleRun = weaveClip(idleEl, VIEWIN, false, () => {
    document.body.classList.remove("covering"); idleEl.style.clipPath = ""; idleRun = null;
    document.querySelectorAll(".copy.leaving").forEach((el) => el.classList.remove("leaving"));
  });
}

fills();
sizeCopies();
Promise.all([document.fonts.load('16px "Monoplex KR"'), document.fonts.load('600 16px "Monoplex KR"')]).then(() => fontsReady()).then(() => { sizeCopies(); fills(); });
addEventListener("resize", fills);

goTo("intro");
