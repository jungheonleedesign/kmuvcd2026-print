/* ============================================================
   베틀: 키를 칠 때마다 글자가 실 한 올씩 엮여요 (친구 버전 typing 2/weave.js 에서 옮겨 왔어요)
   - 한 사람 = 세로 띠 하나. 첫 글자가 맨 위, 새 글자는 그 아래에 놓여요.
   - 친 글은 먼저 밑그림으로 놓이고, 키를 칠 때마다 서체 픽셀 한 줄(한 올)이 위에서부터 짜여요. 북(커서)은 올마다 좌우를 번갈아 지나가요.
   - 글자 모양은 영수증과 같아요: 시계 방향으로 누운 글자 + 좌우 반전본. 한 올 = 1/6em, 한글 한 글자 = 6올
   - Backspace: 마지막 글자를 지우고, 그 글자의 올은 마지막 올부터 거꾸로 풀려요.
   - 다 쓰면(확인 단계) 남은 올을 북이 자동으로 다 짜 넣고, 출력하면 띠가 아래로 빠졌다가 왼쪽 앞사람들 곁에 내려앉아요.
   - 띠의 글자 모양(겹침·맞대는 방향)은 영수증과 같은 난수(weave)를 써요. 화면에 짜인 띠 = 출력되는 영수증이에요.
   단계 흐름(app.js)이 Loom.typing 을 켜고 끄고, complete() / release() / reset() 을 불러요.
   ============================================================ */

/* ---------- 박자: 방명록과 같은 '순간이동 + 멈춤' (2026-12-14 작가 "방명록 웹의 컨셉을 영수증 웹에 … 버튼이나 트랜지션등을 정해서 통일")
   모든 끊기는 연출이 같은 박자로: 한 덩어리가 한 번에 생기고 BEAT.hold초 멈춤. 한 연출 안에서는 모든 것이 같은 때 움직이고 같은 때 멈춰요.
   BEAT.move를 0보다 크게 하면 '매끄럽게 나아가다 멈춤'(app.js weaveClip·버튼 채움에만 적용). 방명록 web/guestbook/app.js BEAT와 같은 값 */
const BEAT = { move: 0, hold: 0.06 };
const BEAT_MS = Math.round((BEAT.move + BEAT.hold) * 1000);
const beats = (d) => Math.max(1, Math.round(d / (BEAT.move + BEAT.hold)));
function throwEase(n) {
  const seg = BEAT.move + BEAT.hold, T = n * seg - BEAT.hold;
  return (t) => {
    if (t >= 1 || T <= 0) return 1;
    const x = t * T / seg, i = Math.floor(x), u = BEAT.move > 0 ? (x - i) * seg / BEAT.move : 1;
    return (i + (u >= 1 ? 1 : 1 - (1 - u) * (1 - u))) / n;
  };
}

const LOOM = {
  edges: [0, 0.17, 0.33, 0.5, 0.67, 0.83, 1],  // 한 글자 안 올 경계 (글자 위에서부터, em)
  stepMs: BEAT_MS,       // 키를 쳐서 한 올 짤 때 북이 끊어 움직이는 간격 (원래 30ms → 박자)
  autoTotalMs: 2600,     // 확인 단계에서 남은 올을 다 짜는 데 쓰는 시간 (올이 많아도 이 안에서)
  charsTall: 8,          // 화면 높이에 들어갈 글자 수. 커서가 화면 아래에 닿으면 띠가 한 글자씩 위로 올라가요
  eraseGapMs: BEAT_MS,   // 치다 만 글을 풀 때 한 글자 풀린 뒤 쉬는 시간 (원래 90ms → 박자)
  keepCols: 60,          // 저장해 둘 앞사람 띠 수
  dropSteps: 8, dropStepMs: BEAT_MS,     // 왼쪽 칸에 내려앉을 때 끊는 횟수·간격 (원래 55ms → 박자)
  feedStepMs: BEAT_MS,               // 출력 뒤 띠가 글자 한 칸씩 끊어 내려가는 간격 (원래 70ms → 박자)
  shiftSteps: 3, shiftStepMs: BEAT_MS,   // 앞사람 띠들이 한 칸 물러날 때 (원래 60ms = 박자)
  glideSteps: 6, glideStepMs: BEAT_MS,   // 북이 처음 자리로 미끄러져 돌아갈 때 (원래 35ms → 박자)
  colGapEm: 0.5,         // 띠 사이 간격 (글자 크기 배수)
  storeKey: "typing-cols",
};
/* 실 색: 방명록과 같은 세 색(web/guestbook/theme.js THREADS). 한 사람 = 한 색, 바로 앞사람과 다른 색으로 정해지고 견본으로 바꿀 수 있어요.
   (견본으로 고르던 것은 없앰, 작가 2026-12-14 "실 색 선택은 없앨거야" — 색은 자동으로만) 띠 기록에 c로 남아 앞사람 띠·대기 화면 띠도 그 색. c가 없는 예전 띠는 시드로 정해 늘 같은 색 */
const THREADS = ["#0e6c7b", "#4369b2", "#263a80"];
const threadColorOf = (rec) => THREADS.includes(rec && rec.c) ? rec.c
  : THREADS[Math.floor(seededRandom((Math.abs(Math.floor((rec && rec.w && rec.w.seed) || 0)) % 4294967296) ^ 0x51ed27)() * THREADS.length)];
const PER = LOOM.edges.length - 1;   // 받침 있는 글자의 올 수 = 6 (서체 모듈 한 줄 = 한 올 = 1/6em)

const Loom = (() => {
  const root = document.documentElement.style;
  const input = $("#input");
  const patternEl = $("#pattern"), wovenEl = $("#woven"), wind = $("#wind");
  const shuttle = $("#shuttle"), nowCol = $("#now"), colsEl = $("#cols"), plainEl = $("#plain");
  if (params.has("reset")) localStorage.removeItem(LOOM.storeKey);

  const api = {
    typing: false,                 // 쓰기 단계에서만 키를 받아요
    onChange: () => {},            // 글이 바뀌면 app.js 가 안내 문구를 고쳐요
    onReject: () => {},            // 못 쓰는 글자·글자 수 초과
  };

  /* ---------- 크기 ---------- */
  let F = 0, M = 0, nowX = 0, threadX = 0, colsX = 0, lineR = 0;
  // 배치 = 방명록과 같은 짜임: 왼쪽 = 앞사람들 띠(판) | 지금 띠(양옆 나누는 선 = 진한 5번 실) | 오른쪽 쓰는 단(화면 30%)
  // 크기 값(FS·WF·MG·LW·T)은 방명록 web/guestbook/app.js layout()과 같은 식
  function layout() {
    const vw = innerWidth, vh = innerHeight;
    F = Math.floor((vh * 0.95) / (LOOM.charsTall + 0.4));
    F -= F % 2;
    M = Math.round(F * 0.16);
    const FS = Math.max(12, Math.round(vh * 0.013)), WF = Math.round(FS * 1.6), MG = Math.round(FS * 1.8);
    const LW = Math.round(vw * 0.22),   // 세로선 자리를 정하는 값: 30% → 22%(작가 2026-12-16 "왼쪽 섹션이 이렇게 넓을 필요없어. 줄이자"). 쓰는 단 폭(PW)은 아래에서 세로선까지
          T = Math.max(6, Math.round(FS * 0.7)), WT = Math.max(2, Math.round((Math.round(FS * 1.056) + 1) * 0.16));
    const pad = Math.round(F * 0.35);                      // 띠 ~ 나누는 선 (방명록 세로 단: 실 폭의 0.35배씩)
        // 쓰는 단 = 화면 왼쪽(작가 2026-12-16 "입력창을 왼쪽에 놓을거야") → 지금 띠는 쓰는 단 오른쪽, 앞사람 띠는 그 오른쪽으로 쌓여요(전에는 거울상: 단 오른쪽, 띠는 왼쪽으로)
    // 쓰는 단 폭: 세로선 자리(22% 식)에서 MG 앞까지 넓힌 값을 고정. 그 뒤 지금 띠만 북 자리만큼 오른쪽으로(아래)
    // (작가 2026-12-16 "왼쪽 전체 섹션과 화면 왼쪽끝의 여백을 오른쪽에 내용과 선에 적용해" → "중앙에서 우측까지 세로선의 위치는 고정하고, 좌측섹션을 그 실 위치까지 확장해").
    const over = Math.round(1.5 * F);                      // 쓰는 단 폭 계산용(예전 북 최대 길이)
    const panel0 = MG + LW + Math.round(MG * 1.5) + over - pad - Math.round(T / 2) - MG;
    // 쓰는 단 = 7c3baf8 폭 그대로(1920 25–595), 왼쪽 세로선 = 쓰는 단에서 MG, 지금 띠 = 선에서 pad
    // (작가 2026-12-16 "왼쪽섹션 정렬이 안맞아보여" → "북 길이도 줄이자" → "지금은 또 왼쪽섹션이 너무 넓어졌어"). 북 최대 0.6em이라 왼쪽에서 쉬어도 끝이 쓰는 단 끝까지만
    const panelR = panel0;
    nowX = panelR + MG + Math.round(T / 2) + pad + 6;   // + 6px: 지금 띠·양옆 세로선·앞사람 띠를 6px 오른쪽으로(작가 2026-12-16 "6픽셀정도만 오른쪽으로 이동하고, 우측섹션도 그정도 이동시키자")
    const PW = panelR - MG;                                // 쓰는 단 폭(--lw)
    threadX = panelR + Math.round(MG / 2);                 // 늘어진 실이 빠져나가는 자리(쓰는 단과 왼쪽 세로선 사이)
    lineR = 0;
    nowCol.style.left = nowX + "px";
    nowCol.style.clipPath = "";
    colsX = nowX + 2 * F + F * 1.6;
    colsEl.style.left = colsX + "px"; colsEl.style.right = "";
    $("#edgeL").style.left = nowX - pad - T / 2 + "px";
    $("#edgeR").style.left = nowX + 2 * F + pad - T / 2 + "px";
    const lefts = [nowX];
    for (let k = 0; k < colsFit(); k++) lefts.push(colsX + k * F * (2 + LOOM.colGapEm));
    const n = 12, sp = (2 * F) / n;                        // 띠 하나(2em)에 날실 12가닥
    $("#warp").replaceChildren(...lefts.filter((x) => x < vw).map((x) => {
      const el = document.createElement("i");
      el.style.left = x + "px";
      for (let k = 0; k < n; k++) { const b = document.createElement("b"); b.style.left = Math.round((k + 0.5) * sp - WT / 2) + "px"; el.append(b); }
      return el;
    }));
    // 랜딩: 큰 로고 + [ 시작하기 ](로고 × 0.3) — 크기·사이 간격을 방명록 랜딩(web/guestbook/app.js buildCover)과 같은 식으로
    // (2026-12-14 작가 "방명록이랑 영수증웹 제목과 버튼 폰트 사이즈 통일하자"). 방명록은 로고 칸을 랜딩 실 올 간격(P)의 정수배로 잡아요
    const g = Math.round(vh * 0.015), P = Math.round(g * 4.5), pd = g;   // 방명록 COVER.em 0.015 · pitch 4.5 · hole 1
    const CVL = Math.round(Math.min(vh * 0.127, (vw * 0.6) / 7.12)), n1 = Math.max(1, Math.ceil((CVL + 2 * pd) / P));   // (작가 2026-12-15 "이전거와 중간정도 두께와 크기": 8.5% → 14% → 중간 12.7%(1080 약 137px), 버튼 0.3 → 0.34 → 0.32, Bold → SemiBold, 괄호 × 0.06 → 0.05, 실 × 0.025 → 0.017)   // 로고 화면 높이 8.5% → 14%(폭 60% 안), 버튼 글자 로고 × 0.3 → 0.34(작가 2026-12-15 "로고크기를 키우고, 온보딩 화면의 버튼 폰트도 두껍게하고, 대괄호와 연결선도 전부 두껍게. 그리고, 더 크게해보자")
    const CVB = Math.max(FS, Math.round(CVL * 0.32));
    for (const [k, v] of Object.entries({ f: F, m: M, fs: FS, wf: WF, mg: MG, lw: PW, t: T, wt: WT, cvl: CVL, cvb: CVB })) root.setProperty("--" + k, v + "px");
    root.setProperty("--cvg", Math.round(CVL * 0.37) + "px");
    // 로고·버튼 세로 자리 = 방명록 랜딩과 같게(작가 2026-12-16 "로고와 버튼 위치는 방명록위치로 통일해"): 방명록은 로고 칸 n1올 + 버튼 칸 n2올 묶음을
    // 랜딩 실 올 사이 가운데 줄 중 화면 가운데에 가장 가까운 자리에 놓음(web/guestbook/app.js buildCover --cvy) → 화면 가운데에서 최대 반 올 비켜남. 그 차이만큼 옮김
    { const bh = $("#start").offsetHeight || CVB * 1.8, n2 = Math.max(1, Math.ceil((bh + 2 * pd) / P));
      const rows = Math.ceil(vh / P) + 2, y0g = Math.round(vh / 2 - ((rows - 1) * P) / 2) + P / 2;
      const top = y0g + Math.round((vh / 2 - (n1 + n2) * P / 2 - y0g) / P) * P;
      root.setProperty("--cvdy", (top + (n1 + n2) * P / 2 - vh / 2) + "px"); }   // 로고와 버튼 사이 = 로고 × 0.37(1080 약 51px, 이전 55·직전 46의 중간, 방명록과 같음)   // 로고와 버튼 사이(방명록 --cvg)
    root.setProperty("--now-x", nowX + "px");
    trimCols();
    applyClip();
  }
  addEventListener("resize", layout);

  /* ---------- 글자 (영수증과 같은 모양: 누운 글자 + 좌우 반전본) ---------- */
  // 자리 계산은 print.js 의 cellPlace (영수증을 용지 방향으로 본 모양)
  function makeChar(ch, look) {
    const el = document.createElement("span");
    el.className = "st";
    el.style.height = picksFor(ch) / PER + "em";
    const p = cellPlace(ch, look);
    el.style.setProperty("--la", p.a + "em");
    el.style.setProperty("--lb", p.b + "em");
    el.style.setProperty("--adv", emWidth(ch) + "em");
    const a = document.createElement("i"), b = document.createElement("i");
    a.className = "a"; b.className = "b";
    a.textContent = b.textContent = ch;
    el.append(a, b);
    return el;
  }
  function fillLayer(layer, t, weave) {
    const chars = [...t];
    const looks = varyLine(chars.length, weave, seededRandom(weave.seed));
    layer.replaceChildren(...chars.map((ch, i) => makeChar(ch, looks[i])));
  }

  /* ---------- 상태 ---------- */
  let weave = rollWeave();
  let text = "";          // 밑그림 (친 글)
  let wovenText = "";     // 짜인 층이 그리는 글. 지운 글자는 올이 다 풀릴 때까지 여기 남아요
  let target = 0;         // 짜야 할 올 수
  let shownW = 0;         // 화면에 짜인 올 수
  const picksOf = (t) => [...t].reduce((n, ch) => n + picksFor(ch), 0);
  const totalPicks = () => picksOf(text);
  const emOf = (k) => k / PER;                    // 위에서 k올까지의 깊이 (em)
  const emLen = (t) => picksOf(t) / PER;          // 글 전체 길이 (em)

  function renderText(t) {
    text = t;
    fillLayer(patternEl, text, weave);
    if (shownW <= picksOf(text)) { wovenText = text; fillLayer(wovenEl, wovenText, weave); }
    renderPlain();
    target = Math.min(target, totalPicks());
    kick();
    applyClip();
    api.onChange(text);
  }

  // 친 글을 읽히는 한글로 띠 오른쪽에 세로로 (지금은 #plain 을 뺐어요. 다시 넣으면 살아나요)
  function renderPlain() {
    const chars = [...text];
    let at = 0;
    if (plainEl) plainEl.replaceChildren(...chars.map((ch) => {
      const sp = document.createElement("span");
      sp.textContent = ch;
      sp.style.top = (emOf(at) + 0.25 - 0.13) * F + "px";   // 글자 위 절반(초성·중성) 높이에 맞춰요
      at += picksFor(ch);
      return sp;
    }));
    shuttle.style.width = shuttleLen() + "px";
  }
  // 북 길이 = 남은 글자 수 (빈 칸 0.6em → 다 치면 모듈 한 칸)
  // 최대 길이 1.5em → 0.6em(작가 2026-12-16 "북 길이도 줄이자"): 왼쪽에서 가장 길게 쉴 때 끝이 쓰는 단 오른쪽 끝에 닿고 넘지 않음(띠 ~ 선 pad + 선 반 + MG ≈ 0.6em)
  const SHUTTLE_MAX = 0.6;
  const shuttleLen = () => {
    const left = Math.max(0, CONFIG.maxChars - [...text].length);
    return Math.round(M + (SHUTTLE_MAX * F - M) * (left / CONFIG.maxChars));
  };

  /* ---------- 짜인 범위 그리기 ---------- */
  // 올마다 북이 지나가는 방향. 첫 올은 오른쪽 → 왼쪽이라, 처음(빈 띠)에는 북이 오른쪽에서 기다려요
  const ltrPick = (k) => k % 2 === 1;
  const poly = (pts) => `polygon(${pts.map(([x, y]) => `${x}px ${y}px`).join(",")})`;
  function applyClip(k = shownW, frac = 0) {
    const H = emLen(wovenText) * F, W = 2 * F;
    const y1 = emOf(k) * F;
    if (!frac || k >= picksOf(wovenText)) {
      wovenEl.style.clipPath = `inset(0 0 ${Math.max(0, H - y1)}px 0)`;
      if (!animating && !gliding) placeShuttle(k);
    } else {
      const y0 = emOf(k + 1) * F;
      const xf = Math.round(W * frac);
      wovenEl.style.clipPath = ltrPick(k)
        ? poly([[0, 0], [W, 0], [W, y1], [xf, y1], [xf, y0], [0, y0]])
        : poly([[0, 0], [W, 0], [W, y0], [W - xf, y0], [W - xf, y1], [0, y1]]);
      placeShuttle(k, frac);
    }
    windTo(k);
  }

  // 북 = 커서. 쉴 때는 다음에 짤 올 옆 띠 밖에서 깜빡이고, 키를 치면 띠를 가로질러 반대편으로 건너가요
  function placeShuttle(k, frac) {
    const L = shuttleLen(), W = 2 * F;
    const moving = frac != null && frac > 0;
    if (!moving) k = Math.min(shownW, Math.max(totalPicks() - 1, 0));
    const y1 = emOf(k) * F, y0 = emOf(k + 1) * F;
    const ltr = ltrPick(k);
    const t = moving ? frac : 0;
    const sx = ltr ? -L + t * (W + L) : W - t * (W + L);
    shuttle.style.transform = `translate(${Math.round(sx)}px, ${Math.round((y1 + y0) / 2 - M / 2)}px)`;
    shuttle.classList.toggle("rest", !moving);
    drawThread(k, moving ? (ltr ? sx : sx + L) : null, t);
  }

  /* ---------- 실 (화면 연출만) ----------
     북의 꼬리(띠 쪽 끝)에서 나온 실이 아래로 늘어졌다가 화면 밖 오른쪽 아래로 빠져요.
     북이 건너는 동안은 끊어 움직일 때마다 늘어진 실이 좌우로 흔들려요 */
  const threadEl = $("#thread");
  const livePath = threadEl.querySelector("path");
  let lastThread = [0, null, 0];
  function drawThread(k, tailX, frac = 0) {
    lastThread = [k, tailX, frac];
    const off = shuttle.classList.contains("away") || shuttle.style.visibility === "hidden";
    if (off) { livePath.setAttribute("d", ""); return; }
    const r = shuttle.getBoundingClientRect();
    const strip = nowCol.getBoundingClientRect().left;
    const moving = tailX != null;
    // 붙는 자리: 건널 때는 북의 꼬리, 쉴 때는 띠 쪽 끝
    const x = Math.max(lineR, moving ? (ltrPick(k) ? r.left : r.right) : (r.right <= strip + 1 ? r.right : r.left));   // 선에서 잘린 북은 선에서 실이 나옴
    const y = r.top + r.height / 2;
    const ax = threadX, ay = innerHeight + F * 0.5;                 // 화면 밖 아래(쓰는 단과 나누는 선 사이) 실 끝
    const sign = Math.round(frac * 6) % 2 ? 1 : -1;
    const sway = moving ? sign * M * 1.5 * (1 - frac * 0.6) : 0;
    const hang = Math.max(F * 1.5, (ay - y) * 0.75);              // 북 아래로 늘어지는 깊이
    const c1x = x + sway, c1y = y + hang;                          // 북에서 거의 곧장 아래로 처지고
    const c2x = x + (ax - x) * 0.45, c2y = ay;                     // 바닥 근처를 지나 오른쪽 아래로 빠져요
    livePath.setAttribute("d", `M${x.toFixed(1)} ${y.toFixed(1)}C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${ax.toFixed(1)} ${ay.toFixed(1)}`);
  }

  // 글 아래 끝(em)이 화면 아래에 닿으면 띠를 반 글자씩 끌어 올려요
  const windFor = (em) => Math.max(0, Math.ceil((em * F + 2 * M - innerHeight * 0.96) / (F / 2)) * (F / 2));
  function windTo(k = shownW) {
    const kk = Math.min(k, picksOf(wovenText) - 1);
    const d = windFor(Math.max(emLen(text), kk >= 0 ? emOf(kk + 1) + 0.5 : 0));
    wind.style.transform = d ? `translateY(${-d}px)` : "";
    drawThread(...lastThread);                    // 띠가 올라가면 북 자리도 바뀌니 실을 다시 그려요
  }

  /* ---------- 짜기 / 풀기 (화면이 목표 올 수를 따라가요) ---------- */
  let animating = false;
  let gen = 0;
  async function kick(autoMs) {   // autoMs = 확인 단계에서 한 박자에 짤 올 수 (이름은 원래 것 그대로)
    if (animating) return;
    animating = true;
    while (gliding) await wait(10);
    const g = gen;
    while (shownW !== target) {
      if (target > shownW) {
        const k = shownW;
        if (autoMs) {                                       // 확인 단계: 한 박자에 autoMs올씩 한꺼번에 (방명록 박자)
          const k2 = Math.min(k + autoMs, target, totalPicks()) - 1;
          if (k2 > k) { shownW = k2; }
          applyClip(k2, 0.5); await wait(LOOM.stepMs); if (g !== gen) break;
          shownW = Math.max(shownW, Math.min(k2 + 1, totalPicks()));
          continue;
        }
        else {
          for (let s = 1; s <= 2; s++) {                   // 한 올 = 2토막(반 → 끝), 한 토막 = 한 박자 (원래 3토막 × 30ms)
            if (shownW > k) break;
            applyClip(k, s / 2);
            await wait(LOOM.stepMs);
            if (g !== gen) break;
          }
          if (g !== gen) break;
        }
        shownW = Math.max(shownW, Math.min(k + 1, totalPicks()));
      } else {
        const k = shownW - 1;
        applyClip(k, 0.5); await wait(LOOM.stepMs);        // 풀기: 한 올 = 1토막(반 남김 → 다음 박자에 사라짐), 원래 2토막 × 30ms와 같은 길이
        if (g !== gen) break;
        shownW = k;
        if (shownW <= totalPicks() && wovenText !== text) { wovenText = text; fillLayer(wovenEl, wovenText, weave); }
      }
      applyClip();
    }
    animating = false;
    if (g !== gen) { kick(); return; }
    applyClip();
    placeShuttle(shownW);
  }

  // 키 한 번 = 지금 치는 글자(마지막 글자)의 한 올. 앞 글자에 남은 올은 바로 채워요
  function keyPick() {
    const chars = [...text];
    renderPlain();
    if (!chars.length) return;
    const last = picksFor(chars[chars.length - 1]);
    const base = totalPicks() - last;             // 마지막 글자가 시작하는 올
    if (shownW < base) { shownW = base; applyClip(); }
    target = Math.min(Math.max(target, base) + 1, base + last);
    kick();
  }

  function nudge() {
    shuttle.classList.remove("nudge");
    void shuttle.offsetWidth;
    shuttle.classList.add("nudge");
    shuttle.addEventListener("animationend", () => shuttle.classList.remove("nudge"), { once: true });
  }

  /* ---------- 입력: 키 한 번 = 한 올 ---------- */
  let composing = false;
  function sanitize() {
    const before = input.value;
    const noBreaks = before.replace(/\r?\n/g, "");
    let clean = [...noBreaks].filter((ch) => ALLOWED.test(ch)).join("");
    let why = clean.length !== noBreaks.length ? "chars" : "";
    if ([...clean].length > CONFIG.maxChars) { clean = [...clean].slice(0, CONFIG.maxChars).join(""); why = "full"; }
    if (clean !== before) { input.value = clean; input.setSelectionRange(clean.length, clean.length); }
    if (why) { nudge(); api.onReject(why); }
    return !!why;
  }
  input.addEventListener("compositionstart", () => (composing = true));
  input.addEventListener("compositionend", () => { composing = false; if (!api.typing) return; sanitize(); renderText(input.value); });
  input.addEventListener("input", (e) => {
    if (!api.typing) return;
    // 다 채우면 입력을 막아요. 한글 조합 중 넘치는 글자가 생기려 하면 조합을 끊고 되돌려요
    if ([...input.value].length > CONFIG.maxChars) {
      input.value = [...input.value].slice(0, CONFIG.maxChars).join("");
      if (composing) { composing = false; input.blur(); keepFocus(); }
      renderText(input.value);
      nudge();
      api.onReject("full");
      return;
    }
    const rejected = composing ? false : sanitize();
    renderText(input.value);
    if (!rejected && e.inputType && e.inputType.startsWith("insert")) keyPick();
  });
  const keepFocus = () => { if (document.activeElement !== input) input.focus({ preventScroll: true }); };
  input.addEventListener("blur", () => setTimeout(() => { if (api.typing || api.listening) keepFocus(); }, 0));

  /* ---------- Backspace: 한 글자의 올이 다 풀려야 다음 글자 ----------
     톡 = 한 글자. 꾹 = 운영체제 키 반복을 따라 한 글자씩, 풀던 글자가 다 풀리기 전의 반복 신호는 건너뛰어요.
     한글 조합 중(각→가)의 Backspace는 입력기에 맡겨요. */
  const unweaving = () => shownW > picksOf(text) || wovenText !== text;
  function deleteOne() {
    if (!input.value) return;
    input.value = [...input.value].slice(0, -1).join("");
    renderText(input.value);
  }
  function settleUnweave() {
    if (!unweaving()) return;
    gen += 1;
    shownW = Math.min(shownW, picksOf(text));
    target = Math.min(target, picksOf(text));
    wovenText = text;
    fillLayer(wovenEl, wovenText, weave);
    applyClip();
  }
  document.addEventListener("keydown", (e) => {
    if (!api.typing) return;
    if (e.key === "Backspace" && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      if (!e.repeat) { settleUnweave(); deleteOne(); }
      else if (!unweaving()) deleteOne();
      return;
    }
    if (e.key !== "Backspace") settleUnweave();      // 새 글자보다 지우기를 먼저 끝내요
    // 다 찼으면 조합이 아닌 글자 키(숫자·쉼표·공백 등)는 눌리는 순간 막아요
    if (!e.isComposing && e.keyCode !== 229 && e.key.length === 1 && !e.metaKey && !e.ctrlKey
        && [...input.value].length >= CONFIG.maxChars) { e.preventDefault(); nudge(); api.onReject("full"); }
  }, true);

  /* ---------- 앞사람들의 띠 ---------- */
  function loadCols() { try { return JSON.parse(localStorage.getItem(LOOM.storeKey)) || []; } catch { return []; } }
  function saveCol(rec) {
    try { localStorage.setItem(LOOM.storeKey, JSON.stringify([...loadCols(), rec].slice(-LOOM.keepCols))); } catch {}
  }
  function makeCol(rec) {
    const col = document.createElement("div");
    col.className = "col";
    col.style.setProperty("--cloth-c", threadColorOf(rec));
    const w = document.createElement("div");
    w.className = "wind";
    const layer = document.createElement("div");
    layer.className = "layer woven";
    fillLayer(layer, rec.t, rec.w);
    const d = windFor(emLen(rec.t));
    if (d) w.style.transform = `translateY(${-d}px)`;
    w.append(layer);
    col.append(w);
    return col;
  }
  const colsFit = () => Math.max(1, Math.floor((innerWidth - colsX) / (F * (2 + LOOM.colGapEm))) + 1);
  function trimCols() { while (colsEl.children.length > colsFit()) colsEl.lastElementChild.remove(); }

  // 출력 뒤: 다 짠 띠가 아래로 끊어 내려가 화면 밖으로 빠지고 → 앞사람 띠들이 한 칸 물러나고
  // → 옅은 천이 된 띠가 빈 칸(지금 띠 바로 오른쪽)에 위에서부터 내려앉아요
  async function dropToLeft(rec) {
    shuttle.style.visibility = "hidden";
    const H = innerHeight + F;
    const d0 = windFor(emLen(text));
    const top0 = nowCol.getBoundingClientRect().top - d0;
    const feed = Math.ceil((innerHeight - top0) / F);
    for (let s = 1; s <= feed; s++) {
      wind.style.transform = `translateY(${-d0 + s * F}px)`;
      await wait(LOOM.feedStepMs);
    }
    clearNow();
    const slot = (2 + LOOM.colGapEm) * F;
    for (let s = 1; s <= LOOM.shiftSteps; s++) {
      colsEl.style.transform = `translateX(${Math.round((slot * s) / LOOM.shiftSteps)}px)`;   // 오른쪽으로 물러남
      await wait(LOOM.shiftStepMs);
    }
    const col = makeCol(rec);
    const w = col.querySelector(".wind");
    const dEnd = windFor(emLen(rec.t));
    w.style.transform = `translateY(${-dEnd - H}px)`;
    colsEl.style.transform = "";
    colsEl.prepend(col);
    trimCols();
    for (let s = 1; s <= LOOM.dropSteps; s++) {
      w.style.transform = `translateY(${Math.round(-dEnd - H + (H * s) / LOOM.dropSteps)}px)`;
      await wait(LOOM.dropStepMs);
    }
    w.style.transform = dEnd ? `translateY(${-dEnd}px)` : "";
    shuttle.style.visibility = "";
  }

  // 지금 칸을 비워요 (새 사람을 위해 새 난수)
  function clearNow() {
    gen += 1;
    input.value = "";
    shownW = target = 0;
    wovenText = "";
    weave = rollWeave();
    pickTone();
    renderText("");
  }

  // 지금 칸을 한 번에 비우고, 북은 처음 자리까지 끊어 미끄러져 돌아가요
  let gliding = false;
  async function glideHome() {
    const r0 = shuttle.getBoundingClientRect();
    gliding = true;
    clearNow();
    placeShuttle(0);
    const r1 = shuttle.getBoundingClientRect();
    const [x1, y1] = shuttle.style.transform.match(/-?[\d.]+/g).map(Number);
    const dx = r0.left - r1.left, dy = r0.top - r1.top;
    shuttle.classList.remove("rest");
    for (let s = 1; s <= LOOM.glideSteps; s++) {
      const t = 1 - s / LOOM.glideSteps;
      shuttle.style.transform = `translate(${Math.round(x1 + dx * t)}px, ${Math.round(y1 + dy * t)}px)`;
      await wait(LOOM.glideStepMs);
    }
    gliding = false;
    if (!animating) placeShuttle(shownW);
  }

  /* ---------- 실 색: 한 사람 = 한 색 (방명록과 같음) ----------
     다음 사람 차례가 되면(처음·출력 뒤·처음으로) 바로 앞 띠와 다른 색 하나가 정해져요.
     이미 친 글자가 있으면 띠 맨 아래 글자부터 위로 한 박자에 몇 자씩 새 색으로 바뀌어요(다 해서 0.9초 안) */
  let tone = THREADS[0], toneGen = 0;
  function pickTone() {
    const cols = loadCols(), last = cols.length ? threadColorOf(cols[cols.length - 1]) : null;
    const pool = THREADS.filter((c) => c !== last);
    setTone(pool[Math.floor(Math.random() * pool.length)], false);
  }
  async function setTone(c, animate = true) {
    if (!THREADS.includes(c) || c === tone) return;
    const prev = tone;
    tone = c;
    root.setProperty("--thread", c);
    api.onTone(c);
    const g = ++toneGen;
    const rows = [...patternEl.children].map((el, i) => [el, wovenEl.children[i]].filter(Boolean));
    if (!animate || !rows.length) return;
    rows.forEach((r) => r.forEach((el) => el.style.setProperty("--c", prev)));
    const nb = beats(Math.min(0.05 * rows.length, 0.9)), per = Math.ceil(rows.length / nb);
    for (let k = rows.length; k > 0 && g === toneGen; k -= per) {
      rows.slice(Math.max(0, k - per), k).forEach((r) => r.forEach((el) => el.style.removeProperty("--c")));
      await wait(BEAT_MS);
    }
  }

  /* ---------- app.js 가 부르는 것들 ---------- */
  api.listening = false;           // 시작 화면: 첫 키를 받으려고 입력칸에 커서를 두어요
  api.focus = keepFocus;
  api.text = () => text;
  api.weave = () => weave;
  api.setWeave = (w) => { weave = w; fillLayer(patternEl, text, weave); fillLayer(wovenEl, wovenText, weave); applyClip(); };
  api.setText = (t) => { input.value = t; renderText(t); };
  // 남은 올을 북이 좌우를 번갈아 자동으로 다 짜 넣어요 (확인 단계)
  api.complete = async () => {
    while (animating) await wait(10);
    const left = totalPicks() - shownW;
    target = totalPicks();
    if (left > 0) await kick(Math.max(1, Math.ceil(left / Math.max(1, Math.round(LOOM.autoTotalMs / LOOM.stepMs)))));   // 한 박자에 짤 올 수(autoTotalMs 안에 다 짜이게)
    shuttle.classList.add("away");                 // 다 짜면 북은 잠시 쉬어요
    drawThread(shownW, null);
  };
  api.resume = () => { shuttle.classList.remove("away"); applyClip(); };
  // 출력 뒤: 띠를 앞사람들 곁으로 보내고 지금 칸을 비워요
  api.release = async () => {
    const rec = { t: text, w: weave, at: Date.now(), c: tone };
    saveCol(rec);
    await dropToLeft(rec);
    shuttle.classList.remove("away");
  };
  // 치다 만 글은 Backspace를 누른 것처럼 마지막 글자부터 한 자씩 풀어요
  api.unravel = async () => {
    const was = api.typing;
    api.typing = false;
    while (input.value) {
      input.value = [...input.value].slice(0, -1).join("");
      renderText(input.value);
      await wait(10);
      while (animating) await wait(10);
      await wait(LOOM.eraseGapMs);
    }
    api.typing = was;
  };
  api.reset = () => { shuttle.classList.remove("away"); shuttle.style.visibility = ""; glideHome(); };
  api.savedCount = () => loadCols().length;
  api.onTone = () => {};                          // 색이 바뀔 때 부를 자리(지금은 비어 있음)
  api.tone = () => tone;
  api.setTone = (c) => setTone(c, true);
  api.savedCols = loadCols;                       // 대기 화면에서 떠다닐 띠를 고를 때 써요

  /* ---------- 북 그래픽: assets/shuttle.svg 가 있으면 막대 대신 그 그림 ---------- */
  { const probe = new Image(); probe.onload = () => shuttle.classList.add("img"); probe.src = "../assets/shuttle.svg"; }

  layout();
  fontsReady().then(() => {
    loadCols().slice(-colsFit()).forEach((rec) => colsEl.prepend(makeCol(rec)));
    trimCols();
    pickTone();
    renderText("");
  });
  return api;
})();
