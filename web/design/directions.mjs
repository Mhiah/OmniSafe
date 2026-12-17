// Step 3 of the web app plan: two or three design directions, each drawn on
// screens 1 (Connect), 4 (Review) and 7 (Verify), at 390 px and at desktop
// width, next to the current wireframes from plans/web-app/plan.mdx.
//
//   node web/design/directions.mjs [out.html]
//
// Writes one self-contained page (each screen is its own iframe, so it
// renders at its true width) and checks every text colour pair for at
// least 4.5:1 contrast; exits with an error if any pair fails.
// All amounts, addresses and hashes on these screens are made-up examples.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const out = process.argv[2] ?? here('./directions.html');

const FA = 'https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@7.3.1/css/all.min.css';
const gf = (families) => `https://fonts.googleapis.com/css2?${families.map((f) => `family=${f}`).join('&')}&display=swap`;

// ---- the directions -------------------------------------------------------

const DIRECTIONS = [
  {
    id: 'ledger',
    name: 'A. Ledger',
    idea: 'Light and exact, like a bank statement you can trust. Off-white ground, white cards with hairline rules, one deep green for the action and for "pass". Numbers and addresses in a mono face so every digit lines up.',
    fonts: { head: 'Geist', body: 'Geist', num: 'Geist Mono' },
    fontUrl: gf(['Geist:wght@400;500;600', 'Geist+Mono:wght@400;500']),
    c: {
      bg: '#F6F6F3', surface: '#FFFFFF', text: '#15171A', muted: '#585D65', line: '#E1E1DA',
      accent: '#0D6A4D', onAccent: '#FFFFFF', accentSoft: '#E2F0EA', accentText: '#0B5C42',
      warn: '#7A4F00', warnSoft: '#FBF1DC', focus: '#0D6A4D',
    },
    shape: { radius: '12px', btn: '10px', h1: '34px', h2: '26px', headWeight: 600, track: '-0.02em' },
  },
  {
    id: 'vault',
    name: 'B. Vault',
    idea: 'Dark and calm, like the inside of a safe. Near-black ground, raised panels, one mint green that means "go" and "safe". Grotesk headings with a technical mono for numbers, addresses and hashes.',
    fonts: { head: 'Space Grotesk', body: 'Space Grotesk', num: 'JetBrains Mono' },
    fontUrl: gf(['Space+Grotesk:wght@400;500;600', 'JetBrains+Mono:wght@400;500']),
    c: {
      bg: '#0C0F13', surface: '#141920', text: '#ECEFF3', muted: '#9BA5B2', line: '#252C35',
      accent: '#5ED3A2', onAccent: '#05140D', accentSoft: '#12291F', accentText: '#6FE0B0',
      warn: '#F4BD52', warnSoft: '#2A2213', focus: '#6FE0B0',
    },
    shape: { radius: '16px', btn: '14px', h1: '36px', h2: '27px', headWeight: 600, track: '-0.025em' },
  },
  {
    id: 'paper',
    name: 'C. Paper',
    idea: 'Warm and editorial, like a signed letter. Cream ground, a serif for headings, ruled sections instead of boxes, and one ink blue for the action. Plain sans for everything you read and every number.',
    fonts: { head: 'Newsreader', body: 'IBM Plex Sans', num: 'IBM Plex Sans' },
    fontUrl: gf(['Newsreader:opsz,wght@6..72,500', 'IBM+Plex+Sans:wght@400;500;600']),
    c: {
      bg: '#F3EFE6', surface: '#FBF9F4', text: '#1D1B17', muted: '#5E594F', line: '#D8D0BF',
      accent: '#1C47C9', onAccent: '#FFFFFF', accentSoft: '#E3E9F8', accentText: '#1A3FB0',
      warn: '#824700', warnSoft: '#F6E8D2', focus: '#1C47C9',
    },
    shape: { radius: '4px', btn: '6px', h1: '40px', h2: '30px', headWeight: 500, track: '-0.01em' },
  },
];

// ---- contrast -------------------------------------------------------------

function luminance(hex) {
  const v = hex.replace('#', '').match(/../g).map((h) => parseInt(h, 16) / 255)
    .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

function contrastRows(d) {
  const { c } = d;
  const pairs = [
    ['text on ground', c.text, c.bg], ['text on card', c.text, c.surface],
    ['muted on ground', c.muted, c.bg], ['muted on card', c.muted, c.surface],
    ['button text on accent', c.onAccent, c.accent],
    ['accent text (links, pass) on card', c.accentText, c.surface],
    ['accent text on accent tint', c.accentText, c.accentSoft],
    ['warning text on warning tint', c.warn, c.warnSoft],
    ['warning text on card', c.warn, c.surface],
  ];
  return pairs.map(([what, fg, bg]) => ({ what, fg, bg, r: ratio(fg, bg) }));
}

// ---- the screens ----------------------------------------------------------

const icon = (name, label) => (label
  ? `<i class="fa-solid fa-${name}" role="img" aria-label="${label}"></i>`
  : `<i class="fa-solid fa-${name}" aria-hidden="true"></i>`);

const testnetPill = `<span class="pill">${icon('flask')}Testnet</span>`;

const SCREENS = {
  connect: () => `
<main class="app">
  <header class="bar">
    <span class="brand">${icon('shield-halved')}OmniSafe</span><span class="spacer"></span>${testnetPill}
  </header>
  <section class="hero">
    <h1>Move everything to a quantum-safe safe</h1>
    <p class="lede">One signature moves every balance from your Stellar account into a safe that only <span class="nowrap">ML-DSA-87</span> keys can spend. Then the old account is closed.</p>
  </section>
  <div class="actions">
    <button class="btn primary">${icon('wallet')}Connect wallet</button>
    <button class="btn">${icon('vial')}Try it with a test account</button>
  </div>
  <section class="card">
    <h3 class="card-title">What happens</h3>
    <ol class="steps">
      <li><span class="dot num">1</span><div><strong>See what your account holds</strong><small class="muted">Every balance, and anything that would block the move.</small></div></li>
      <li><span class="dot num">2</span><div><strong>Make and save two keys</strong><small class="muted">24 words each, on paper. Nothing is stored here.</small></div></li>
      <li><span class="dot num">3</span><div><strong>Sign once, then close the old account</strong><small class="muted">Your wallet signs the move. The page checks nothing was left behind.</small></div></li>
    </ol>
  </section>
  <span class="spacer"></span>
  <footer class="foot"><small class="muted">${icon('circle-info')}Testnet only. Not audited.</small><a href="#">${icon('code')}Source</a></footer>
</main>`,

  review: () => `
<main class="app">
  <header class="bar">
    <button class="icon-btn" aria-label="Back">${icon('arrow-left')}</button><span class="spacer"></span><small class="muted">Step 4 of 7</small>
  </header>
  <div class="progress" role="progressbar" aria-label="Progress" aria-valuemin="1" aria-valuemax="7" aria-valuenow="4"><span style="width:57%"></span></div>
  <h2>Review the move</h2>
  <section class="card approval">
    <div class="approval-head">
      <span class="tile">${icon('lock')}</span>
      <div class="grow">
        <h3>Move everything to your new safe</h3>
        <small class="muted">From <span class="num">GBX4…7QK2</span> to <span class="num">CB7M…Q4XA</span></small>
      </div>
    </div>
    <span class="badge warn">${icon('triangle-exclamation')}Can't be undone</span>
    <dl class="rows">
      <div><dt>XLM</dt><dd class="num">9,998.4958000</dd></div>
      <div><dt>USDC</dt><dd class="num">250.0000000</dd></div>
      <div><dt>DEMO <small class="muted">Soroban token</small></dt><dd class="num">1,000.0000000</dd></div>
    </dl>
    <dl class="rows minor">
      <div><dt>Fee, declared</dt><dd class="num">0.0042000 XLM</dd></div>
      <div><dt>Stays for the close</dt><dd class="num">1.5000000 XLM</dd></div>
    </dl>
    <div class="setting">
      <div class="grow"><strong>Recovery delay</strong><small class="muted">How long the backup key waits before it can take over.</small></div>
      <button class="btn small" aria-label="Change the recovery delay, now 7 days">${icon('pen')}7 days</button>
    </div>
  </section>
  <p class="muted note">The safe can't be turned back into a normal account. Your wallet will show one transaction, about 30 KB.</p>
  <span class="spacer"></span>
  <button class="btn primary">${icon('signature')}Sign the move</button>
</main>`,

  verify: () => `
<main class="app">
  <header class="bar">
    <small class="muted">Step 7 of 7</small><span class="spacer"></span>${testnetPill}
  </header>
  <section class="card result">
    <span class="badge ok">${icon('circle-check')}Pass</span>
    <h2 class="result-title">Nothing left behind</h2>
    <small class="muted">Read back from testnet at ledger <span class="num">6,302,712</span>, not taken from what was sent.</small>
  </section>
  <section class="card">
    <h3 class="card-title">Where everything is now</h3>
    <ul class="ledger">
      <li><div class="lrow"><strong>XLM</strong><span class="num">9,998.4958000</span></div><small class="muted">Before <span class="num">10,000.0000000</span> · old account closed</small></li>
      <li><div class="lrow"><strong>USDC</strong><span class="num">250.0000000</span></div><small class="muted">Before <span class="num">250.0000000</span> · trustline removed</small></li>
      <li><div class="lrow"><strong>DEMO</strong><span class="num">1,000.0000000</span></div><small class="muted">Before <span class="num">1,000.0000000</span> · old address holds <span class="num">0</span></small></li>
    </ul>
  </section>
  <section class="card links">
    <a href="#"><span class="grow">Move</span><span class="num">82caf0…a1d3</span>${icon('arrow-up-right-from-square', 'opens Stellar Expert')}</a>
    <a href="#"><span class="grow">Close</span><span class="num">5e19b7…09cf</span>${icon('arrow-up-right-from-square', 'opens Stellar Expert')}</a>
  </section>
  <span class="spacer"></span>
  <div class="actions">
    <button class="btn">${icon('download')}Download the record</button>
    <button class="btn primary">${icon('arrow-right')}Open your safe</button>
  </div>
</main>`,
};

// ---- styles ---------------------------------------------------------------

const baseCss = `
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0}
body{background:var(--bg);color:var(--text);font-family:var(--font-body);font-size:16px;line-height:1.5;-webkit-font-smoothing:antialiased}
.app{min-height:100dvh;display:flex;flex-direction:column;gap:20px;width:100%;max-width:560px;margin:0 auto;
  padding:calc(12px + env(safe-area-inset-top)) 20px calc(20px + env(safe-area-inset-bottom))}
@media (min-width:768px){.app{padding-top:40px;padding-bottom:48px;gap:24px}}
.bar{display:flex;align-items:center;gap:12px;min-height:44px}
.brand{display:inline-flex;align-items:center;gap:8px;font-family:var(--font-head);font-weight:600;font-size:18px;letter-spacing:var(--track)}
.brand i{color:var(--accent)}
.spacer{flex:1}.grow{flex:1;min-width:0}.nowrap{white-space:nowrap}
.pill{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 11px;border-radius:999px;border:1px solid var(--line);
  background:var(--surface);color:var(--muted);font-size:13px;font-weight:500}
h1,h2,h3{font-family:var(--font-head);font-weight:var(--head-weight);letter-spacing:var(--track);margin:0;text-wrap:balance}
h1{font-size:var(--h1);line-height:1.08}
h2{font-size:var(--h2);line-height:1.15}
h3{font-size:17px;line-height:1.3}
p{margin:0;text-wrap:pretty}
small{font-size:14px;line-height:1.45;display:block}
small i,.foot a i{margin-right:6px}
.muted{color:var(--muted)}
.num{font-family:var(--font-num);font-variant-numeric:tabular-nums;font-feature-settings:"tnum" 1}
.hero{display:flex;flex-direction:column;gap:14px;padding-top:12px}
.lede{color:var(--muted);font-size:17px}
.actions{display:flex;flex-direction:column;gap:10px}
.btn{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:52px;padding:0 18px;
  border-radius:var(--radius-btn);border:1px solid var(--line);background:var(--surface);color:var(--text);
  font:inherit;font-weight:600;cursor:pointer;transition:transform .12s ease-out,opacity .12s ease-out}
.btn:active{transform:scale(.98)}
.btn:focus-visible,.icon-btn:focus-visible,a:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.btn.primary{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
.btn.small{width:auto;min-height:44px;padding:0 14px;font-weight:500}
.icon-btn{display:grid;place-items:center;width:44px;height:44px;margin-left:-10px;border:0;background:none;color:var(--text);border-radius:var(--radius-btn);font-size:18px;cursor:pointer}
.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:16px;display:flex;flex-direction:column;gap:14px}
.card-title{font-family:var(--font-body);font-size:13px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--muted)}
.steps{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.steps li{display:flex;gap:12px;position:relative;padding-bottom:18px}
.steps li:last-child{padding-bottom:0}
.steps li:not(:last-child)::before{content:"";position:absolute;left:13px;top:30px;bottom:4px;width:1px;background:var(--line)}
.steps strong{display:block;font-weight:600}
.dot{flex:none;width:27px;height:27px;border-radius:50%;border:1px solid var(--line);display:grid;place-items:center;font-size:13px;background:var(--bg)}
.foot{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px}
.foot a{display:inline-flex;align-items:center;min-height:44px;color:var(--accent-text);font-size:14px;font-weight:500;text-decoration:none}
.progress{height:4px;border-radius:2px;background:var(--line);overflow:hidden;margin-top:-12px}
.progress span{display:block;height:100%;background:var(--accent)}
.approval-head{display:flex;gap:12px;align-items:flex-start}
.tile{flex:none;width:40px;height:40px;border-radius:calc(var(--radius) - 2px);display:grid;place-items:center;background:var(--accent-soft);color:var(--accent-text);font-size:17px}
.badge{align-self:flex-start;display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:999px;font-size:13px;font-weight:600}
.badge.warn{background:var(--warn-soft);color:var(--warn)}
.badge.ok{background:var(--accent-soft);color:var(--accent-text)}
.rows{margin:0;display:flex;flex-direction:column;border-top:1px solid var(--line)}
.rows>div{display:flex;align-items:baseline;gap:12px;padding:11px 0;border-bottom:1px solid var(--line)}
.rows dt{flex:1;font-weight:500}.rows dt small{display:inline;margin-left:6px;font-weight:400}
.rows dd{margin:0;text-align:right}
.rows.minor{border-top:0}.rows.minor>div{padding:8px 0}.rows.minor dt{font-weight:400;color:var(--muted)}
.rows.minor>div:last-child{border-bottom:0}
.setting{display:flex;align-items:center;gap:12px}
.setting strong{display:block;font-weight:600}
.note{font-size:14px}
.result{gap:8px}
.result-title{font-size:var(--h2)}
.ledger{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.ledger li{padding:12px 0;border-top:1px solid var(--line)}
.ledger li:first-child{border-top:0;padding-top:0}
.lrow{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
.links{gap:0;padding:4px 16px}
.links a{display:flex;align-items:center;gap:10px;min-height:48px;color:var(--accent-text);text-decoration:none;font-weight:500}
.links a+a{border-top:1px solid var(--line)}
.links a .num{font-size:14px}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`;

// Direction signatures beyond the shared tokens.
const extraCss = {
  ledger: `.num{font-size:.94em;letter-spacing:-.01em}`,
  vault: `.card{border-color:transparent}.pill{background:transparent}.dot{background:var(--surface)}
    .btn:not(.primary){background:#1B212A;border-color:#1B212A}`,
  paper: `.card{background:transparent;border:0;border-top:1px solid var(--text);border-radius:0;padding:16px 0 0}
    .card.result{border-top:2px solid var(--accent-text)}
    .card-title{font-family:var(--font-head);text-transform:none;letter-spacing:0;font-size:19px;font-weight:500;color:var(--text)}
    .links{padding:4px 0 0}.tile{border-radius:50%}
    h1{font-size:var(--h1)}.hero{padding-top:20px}`,
};

function cssFor(d) {
  const { c, shape: s, fonts } = d;
  return `:root{--bg:${c.bg};--surface:${c.surface};--text:${c.text};--muted:${c.muted};--line:${c.line};
--accent:${c.accent};--on-accent:${c.onAccent};--accent-soft:${c.accentSoft};--accent-text:${c.accentText};
--warn:${c.warn};--warn-soft:${c.warnSoft};--focus:${c.focus};
--font-head:"${fonts.head}",system-ui,sans-serif;--font-body:"${fonts.body}",system-ui,sans-serif;--font-num:"${fonts.num}",ui-monospace,monospace;
--radius:${s.radius};--radius-btn:${s.btn};--h1:${s.h1};--h2:${s.h2};--head-weight:${s.headWeight};--track:${s.track}}
${baseCss}${extraCss[d.id] ?? ''}`;
}

const screenDoc = (d, screen) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<link rel="stylesheet" href="${d.fontUrl}"><link rel="stylesheet" href="${FA}">
<style>${cssFor(d)}</style></head><body>${SCREENS[screen]()}</body></html>`;

// ---- the current wireframes, read from the plan ----------------------------

function wireframe(id) {
  const plan = fs.readFileSync(here('../../plans/web-app/plan.mdx'), 'utf8');
  const m = plan.match(new RegExp(`<WireframeBlock id="${id}">[\\s\\S]*?html=\\{\`([\\s\\S]*?)\`\\}`));
  if (!m) throw new Error(`wireframe ${id} not found in the plan`);
  return m[1];
}
const wfCss = `:root{--wf-ink:#1b1b1b;--wf-muted:#6b6b6b;--wf-line:#cfcfcf;--wf-paper:#fff;--wf-card:#fafafa;--wf-accent:#1f5fbf;--wf-accent-fg:#fff;--wf-accent-soft:#e3ecf9;--wf-warn:#b7791f;--wf-ok:#2f855a}
html,body{margin:0;height:100%}body{background:var(--wf-paper);font:14px/1.45 system-ui,sans-serif;color:var(--wf-ink)}
h1{font-size:24px;margin:0}h2{font-size:20px;margin:0}p{margin:0}
.wf-card{border:1.4px solid var(--wf-line);border-radius:10px;padding:12px;background:var(--wf-card)}
.wf-pill{border:1.4px solid var(--wf-line);border-radius:999px;padding:2px 10px;font-size:12px;white-space:nowrap}
.wf-pill.accent{background:var(--wf-accent-soft);border-color:var(--wf-accent)}
.wf-muted,small{color:var(--wf-muted)}small{font-size:12.5px}
button{font:inherit;padding:11px 14px;border-radius:10px;border:1.4px solid var(--wf-line);background:var(--wf-paper);min-height:44px}
button.primary{background:var(--wf-accent);color:var(--wf-accent-fg);border-color:var(--wf-accent)}
[data-icon]{display:inline-block;width:16px;height:16px;border:1.4px solid var(--wf-muted);border-radius:4px;flex:none}a{color:var(--wf-accent)}`;
const wfDoc = (id) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${wfCss}</style></head><body>${wireframe(id)}</body></html>`;

// ---- the page -------------------------------------------------------------

const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const SCREEN_LIST = [['connect', '1. Connect', 'wf-connect'], ['review', '4. Review', 'wf-review'], ['verify', '7. Verify', 'wf-verify']];
const phone = (doc, label) => `<figure class="phone"><figcaption>${label}</figcaption><iframe title="${attr(label)}" width="390" height="844" srcdoc="${attr(doc)}"></iframe></figure>`;
const desk = (doc, label) => `<figure class="desk"><figcaption>${label}, 1280 px</figcaption><div class="scaler"><iframe title="${attr(label)} desktop" width="1280" height="800" srcdoc="${attr(doc)}"></iframe></div></figure>`;

let failed = 0;
const sections = DIRECTIONS.map((d) => {
  const rows = contrastRows(d);
  failed += rows.filter((r) => r.r < 4.5).length;
  const swatches = Object.entries({ Ground: d.c.bg, Card: d.c.surface, Text: d.c.text, Muted: d.c.muted, Accent: d.c.accent, Warning: d.c.warn })
    .map(([n, h]) => `<span class="sw"><i style="background:${h}"></i>${n} <code>${h}</code></span>`).join('');
  const table = rows.map((r) => `<tr><td>${r.what}</td><td><code>${r.fg}</code> on <code>${r.bg}</code></td><td class="${r.r < 4.5 ? 'bad' : ''}">${r.r.toFixed(2)}:1 ${r.r < 4.5 ? 'FAIL' : 'pass'}</td></tr>`).join('');
  return `<section class="dir" id="${d.id}">
  <h2>${d.name}</h2>
  <p>${d.idea}</p>
  <p class="meta"><b>Fonts:</b> ${d.fonts.head === d.fonts.body ? `${d.fonts.head} for headings and text` : `${d.fonts.head} for headings, ${d.fonts.body} for text`}, ${d.fonts.num} for numbers. <b>Corners:</b> ${d.shape.radius}.</p>
  <div class="sws">${swatches}</div>
  <div class="row">${SCREEN_LIST.map(([s, label]) => phone(screenDoc(d, s), label)).join('')}</div>
  <div class="row">${SCREEN_LIST.map(([s, label]) => desk(screenDoc(d, s), label)).join('')}</div>
  <details><summary>Contrast, every text colour pair</summary><table>${table}</table></details>
</section>`;
}).join('\n');

const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>OmniSafe web app: design directions</title>
<style>
body{margin:0;background:#E9E9E6;color:#1b1b1b;font:15px/1.5 system-ui,sans-serif}
main{padding:16px;display:flex;flex-direction:column;gap:32px}
header.top{max-width:1240px}header.top h1{margin:0 0 6px;font-size:26px}
.dir,.now{background:#fff;border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:14px}
.dir h2,.now h2{margin:0;font-size:22px}.dir>p{margin:0;max-width:820px}
.meta{color:#444}
.row{display:flex;gap:12px;align-items:flex-start;overflow-x:auto;padding-bottom:4px}
figure{flex:none}
figure{margin:0;display:flex;flex-direction:column;gap:8px}
figcaption{font-size:13px;color:#555;font-weight:600}
.phone iframe{border:1px solid #bbb;border-radius:28px;background:#fff;display:block}
.desk .scaler{width:390px;height:244px;overflow:hidden;border:1px solid #bbb;border-radius:10px}
.desk iframe{transform:scale(.3046875);transform-origin:0 0;border:0;display:block}
.sws{display:flex;flex-wrap:wrap;gap:8px 16px;font-size:13px}
.sw{display:inline-flex;align-items:center;gap:6px}.sw i{width:18px;height:18px;border-radius:5px;border:1px solid #0002;display:inline-block}
code{font-size:12px}table{border-collapse:collapse;font-size:13px;margin-top:8px}td{padding:4px 12px 4px 0;border-bottom:1px solid #eee}.bad{color:#b00020;font-weight:700}
</style></head><body><main>
<header class="top"><h1>OmniSafe web app: three design directions</h1>
<p>Step 3 of the plan. Each direction is drawn on screens 1, 4 and 7, at 390 px (phone) and at 1280 px (desktop, shown small). The first row is the current wireframe. All amounts, addresses and hashes are made-up examples. Patterns used, from affectUI: Approval Card on Review (one decision on top, a risk badge, the details, then the action), Checkpoints on Connect (a quiet line of steps), Agent Ledger on Verify (each asset's before and after, each transaction linked). No purple, no gradients, no glow; one accent per view; icons are Font Awesome, each with a word beside it.</p></header>
<section class="now"><h2>Now: the wireframes</h2><div class="row">${SCREEN_LIST.map(([, label, id]) => phone(wfDoc(id), label)).join('')}</div></section>
${sections}
</main></body></html>`;

fs.writeFileSync(out, page);
for (const d of DIRECTIONS) {
  const rows = contrastRows(d);
  const worst = rows.reduce((a, b) => (a.r < b.r ? a : b));
  console.log(`${d.name.padEnd(10)} lowest contrast ${worst.r.toFixed(2)}:1 (${worst.what})${rows.some((r) => r.r < 4.5) ? '  FAIL' : ''}`);
}
console.log(`wrote ${out} (${(page.length / 1024).toFixed(0)} KB)`);
if (failed) {
  console.error(`${failed} colour pair(s) under 4.5:1`);
  process.exit(1);
}

// Separate screen files, for opening one screen at a time at any width.
const dir = here('./screens/');
fs.mkdirSync(dir, { recursive: true });
for (const d of DIRECTIONS) for (const [s] of SCREEN_LIST) fs.writeFileSync(`${dir}${d.id}-${s}.html`, screenDoc(d, s));
