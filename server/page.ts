// The Foresyte page. One file, no build step. Mobile first: phone layout is the default, wider screens add columns.
// Structure follows Roster Finance (Stocklana winner) and LEAPSY: live tool in the hero, the problem as a timeline,
// free vs paid, comparison, agents, live proof, objections as an FAQ, dated sources, one closing line.

import { faviconDataUri, seal } from "./brand.ts";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

// The wallet script is cached for a week, so its URL carries a hash of its contents: a new build gets a new URL.
const WALLET_JS_VERSION = (() => {
  try { return createHash("sha256").update(readFileSync(new URL("./public/wallet.js", import.meta.url))).digest("hex").slice(0, 10); }
  catch { return String(Date.now()); }
})();

// Arrows drawn as SVG: text arrows like ↗ turn into colour emoji on iPhone Safari
const ARROW_OUT = '<svg class="ic" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l5-5M4.5 3.5h4v4"/></svg>';
const ARROW_DOWN = '<svg class="ic" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2.5v7M3 6.5l3 3 3-3"/></svg>';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function landingPage(o: { publicUrl: string; price: string; chain: string }): string {
  const url = esc(o.publicUrl);
  const price = esc(o.price);
  const chain = esc(o.chain);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Foresyte: pre-trade firewall for Solana perps and prediction markets</title>
<meta name="description" content="Live pre-trade firewall for Jupiter Perps on Solana and Polymarket: liquidation creep, daily wick stress, SPL margin guards, Predict pm-AMM hedges and MCP/x402 agent alerts.">
<meta property="og:title" content="Foresyte: know if a trade is a trap before you place it">
<meta property="og:description" content="Know the worst case in dollars before you buy. Free check, $0.10 Full Audit, inside your PayBox agent.">
<link rel="icon" href="${faviconDataUri()}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Montserrat:ital,wght@0,400;0,500;0,600;0,700;1,500&family=Cormorant+Garamond:wght@600&family=IBM+Plex+Mono:wght@500;600&display=swap" rel="stylesheet">
<script src="/wallet.js?v=${WALLET_JS_VERSION}" defer></script>
<style>
:root{
  --black:#000;--panel:#0b0b0d;--raised:#141418;--line:rgba(255,255,255,.09);--line-hi:rgba(255,255,255,.16);
  --text:#fff;--soft:#d4d4d8;--muted:#9a9aa3;
  --blue:#3563ff;--blue-hi:#7b98ff;--glow:rgba(61,107,255,.35);--trap:#ff4d5a;--careful:#f5a623;
  --mono:"IBM Plex Mono",ui-monospace,SFMono-Regular,Menlo,monospace;
  --r-sm:10px;--r-md:18px;--r-pill:999px;
  --gutter:20px;--section:88px;
}
*{box-sizing:border-box;margin:0;padding:0}
html{background:var(--black);color:var(--text);font:400 17px/1.6 Montserrat,system-ui,sans-serif;-webkit-font-smoothing:antialiased;scroll-behavior:smooth;-webkit-text-size-adjust:100%}
body{background:var(--black);min-height:100vh;overflow-x:hidden}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}*{animation:none!important;transition:none!important}}
a{color:inherit}
img{display:block;max-width:100%}
:focus-visible{outline:2px solid var(--blue-hi);outline-offset:3px;border-radius:4px}
.wrap{width:100%;max-width:1080px;margin:0 auto;padding:0 var(--gutter)}
.num{font-variant-numeric:tabular-nums}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}

/* nav */
.nav{position:fixed;inset:0 0 auto;z-index:20;background:transparent;transition:background .2s}
.nav.solid{background:#000;border-bottom:1px solid var(--line)}
.nav .wrap{display:flex;align-items:center;gap:28px;height:64px;max-width:1240px}
.mark{text-decoration:none;display:flex;align-items:center;gap:11px;margin-right:auto}
.mark svg{flex:none}
.mark .word{font:600 19px/1 "Cormorant Garamond",Georgia,serif;letter-spacing:.3em;color:#f3efe6}
.links{display:none;gap:24px;font-weight:600;font-size:15px;color:var(--soft)}
.links a{text-decoration:none}.links a:hover{color:#fff}

/* buttons */
.pill{display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:var(--r-pill);font:700 15px/1 Montserrat,sans-serif;padding:14px 22px;min-height:46px;cursor:pointer;text-decoration:none;transition:background .15s,box-shadow .15s;white-space:nowrap}
.pill.blue{background:var(--blue);color:#fff}
.pill.blue:hover{background:#2f5ef0}
.pill.ghost{background:transparent;color:#fff;box-shadow:inset 0 0 0 1px var(--line-hi)}.pill.ghost:hover{box-shadow:inset 0 0 0 1px #fff}
.pill.small{min-height:38px;padding:9px 16px;font-size:14px}
.pill:disabled{opacity:.55;cursor:wait}

/* hero */
.hero{position:relative;isolation:isolate;width:100vw;margin-left:calc(50% - 50vw);min-height:100svh;display:flex;align-items:center;padding:112px 0 40px;overflow:hidden}
.hero-bg{position:absolute;inset:0;z-index:-2}
.hero-bg img{width:100%;height:100%;object-fit:cover;object-position:45% 35%}
/* Phones and portrait tablets: show a band wide enough to hold the bird's eye (36% across) and both of the woman's eyes (61% and 77%) */
@media (max-width:899px) and (orientation:portrait){
  .hero-bg{inset:0 0 auto 0;height:100vw}
  .hero-bg img{object-position:66% 30%}
}
.hero:after{content:"";position:absolute;inset:0;z-index:-1;background:rgba(0,0,0,.66)}
.hero-in{width:100%;max-width:820px;margin:0 auto;padding:0 var(--gutter);text-align:center}
.say h1{font-weight:700;font-size:clamp(38px,7.6vw,80px);line-height:1.02;letter-spacing:-.025em;color:#fff}
.say h1 em{font-style:italic;font-weight:500;color:#6f95ff;letter-spacing:-.02em}
.say p{color:#e6e6ea;font-size:clamp(17px,2.2vw,20px);max-width:44ch;margin:20px auto 0}
.btns{display:flex;flex-wrap:wrap;justify-content:center;gap:10px;margin-top:28px}
.pill.white{background:#fff;color:#000}.pill.white:hover{background:#e8e8e8}
.hero .chat{margin:44px auto 0;max-width:720px;text-align:left;scroll-margin-top:84px}
.cue{display:block;margin-top:28px;color:#bdbdc4;font-size:14px;text-decoration:none}
.cue:hover{color:#fff}

/* the chat box */
.chat{background:var(--panel);border-radius:var(--r-md);display:flex;flex-direction:column;overflow:hidden}
.chat-head{display:flex;align-items:center;gap:10px;padding:14px 18px;border-bottom:1px solid var(--line);font-size:14px;color:var(--muted)}
.chat-head b{color:#fff;font-size:15px}
.chat-head .live{display:inline-block;width:7px;height:7px;border-radius:50%;background:#3ecf8e;margin-right:6px;vertical-align:1px}
.av{flex:none;width:28px;height:28px;border-radius:50%;background:#0b1530;border:1px solid rgba(200,169,106,.55);display:grid;place-items:center}
.av.big{width:38px;height:38px;font-size:15px}
.who-head{display:grid;gap:2px;margin-right:auto}
.who-head b{font-size:15px;color:#fff}.who-head span{font-size:12.5px;color:var(--muted)}
.free{font:700 11px/1 Montserrat,sans-serif;letter-spacing:.08em;color:#4d7bff;border:1px solid rgba(77,123,255,.5);border-radius:999px;padding:6px 10px}
.line{display:flex;gap:10px;align-items:flex-end}
.line.me{justify-content:flex-end}
.stack{display:grid;gap:6px;min-width:0;max-width:min(100%,600px)}
.line.me .stack{justify-items:end;max-width:85%}
.who{font-size:12px;color:var(--muted);padding:0 4px}.who b{color:#d6dcea;font-weight:600;margin-right:6px}
.line .msg{max-width:100%}
.checks{margin:8px 0 0 18px;display:grid;gap:4px;color:#c4cbdb;font-size:15px}
.quick{display:flex;flex-wrap:wrap;gap:8px;margin-top:2px}
.quick button{all:unset;cursor:pointer;font:600 13.5px/1 Montserrat,sans-serif;color:#9db4ff;border:1px solid rgba(77,123,255,.45);border-radius:999px;padding:9px 13px}
.quick button:hover{background:rgba(77,123,255,.12)}
.quick button:focus-visible{outline:2px solid #9db4ff;outline-offset:2px}
.tag-l{font:600 12px/1 Montserrat,sans-serif;color:var(--muted);margin-bottom:10px}
.why-l{font:600 12px/1 Montserrat,sans-serif;color:var(--muted);margin-top:16px}
.why-l + .why{margin-top:8px}
.more{margin-top:12px}
.more summary{cursor:pointer;font:600 13px/1 Montserrat,sans-serif;color:#9db4ff;list-style:none;display:inline-flex;align-items:center;gap:6px}
.more summary::-webkit-details-marker{display:none}
.more summary:after{content:"+";font-weight:500}
.more[open] summary:after{content:"−"}
.disc{margin-top:10px;font-size:12.5px;color:var(--muted)}
footer .legal{display:block;margin-top:10px;font-size:12.5px;line-height:1.6;max-width:80ch}
.paysteps{margin:8px 0 0 20px;display:grid;gap:3px;color:#c4cbdb;font-size:14.5px}
.paybox{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;margin-top:12px}
.paybox .newpb{font-size:13.5px;font-weight:600;color:#9db4ff;text-decoration:none}
.paybox .newpb:hover{text-decoration:underline}
.count{margin-top:8px;font-size:16px;font-weight:600;color:#fff}
.risks{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.risk{display:inline-flex;align-items:center;gap:7px;font:600 13px/1 Montserrat,sans-serif;padding:8px 11px;border-radius:999px;border:1px solid}
.risk.t{color:#ff6b76;border-color:rgba(255,77,90,.5);background:rgba(255,77,90,.08)}
.risk.c{color:#f5b54a;border-color:rgba(245,166,35,.5);background:rgba(245,166,35,.08)}
.ic{display:inline-block;vertical-align:-1px;margin-left:4px;flex:none}
.next{margin-top:12px;font-size:13.5px;color:var(--muted)}
.log{display:flex;flex-direction:column;gap:14px;padding:18px;min-height:200px;max-height:min(55vh,520px);overflow-y:auto;overscroll-behavior:contain;scroll-behavior:smooth}
.msg{max-width:100%;border-radius:18px;padding:14px 16px;animation:rise .3s ease-out}
@keyframes rise{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.msg.bot{background:var(--raised);align-self:flex-start;border-bottom-left-radius:6px}
.msg.me{background:var(--blue);align-self:flex-end;border-bottom-right-radius:6px;max-width:88%;font-weight:600;overflow-wrap:anywhere}
.msg.me small{display:block;font-weight:500;color:#dbe4ff;font-size:13px;margin-top:2px}
.msg.intro p{color:var(--soft)}
.msg.intro ul{margin:10px 0 0 18px;color:var(--muted);font-size:15px;display:grid;gap:4px}
.typing{display:flex;gap:5px;padding:16px 18px}
.typing i{width:7px;height:7px;border-radius:50%;background:var(--muted);animation:blink 1s infinite}
.typing i:nth-child(2){animation-delay:.15s}.typing i:nth-child(3){animation-delay:.3s}
@keyframes blink{0%,80%,100%{opacity:.25}40%{opacity:1}}
.verdict{font-weight:700;font-size:clamp(30px,7vw,48px);line-height:1;letter-spacing:-.025em}
.verdict.trap{color:var(--trap)}.verdict.careful{color:var(--careful)}.verdict.safe{color:var(--blue-hi)}
.worst{font-size:clamp(16px,2.2vw,19px);font-weight:600;margin-top:10px;max-width:52ch}
.why{list-style:none;margin-top:14px;display:grid;gap:8px;max-width:64ch}
.why li{padding-left:18px;position:relative;color:var(--soft);font-size:15px}
.why li:before{content:"";position:absolute;left:0;top:.6em;width:8px;height:8px;border-radius:50%;background:var(--careful)}
.why li.t:before{background:var(--trap)}
.facts{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:16px}
.facts div{background:var(--panel);border-radius:var(--r-sm);padding:10px 12px}
.facts b{display:block;font-size:clamp(20px,4vw,24px);font-weight:700;letter-spacing:-.03em}
.facts span{color:var(--muted);font-size:13px;line-height:1.35;display:block}
.todo{margin-top:14px;font-weight:600;background:rgba(77,123,255,.1);border-left:3px solid #4d7bff;border-radius:6px;padding:11px 13px;color:#fff}
.todo b{display:block;font-size:12px;color:#9db4ff;margin-bottom:3px}
.meta{color:var(--muted);font-size:13.5px;margin-top:8px;overflow-wrap:anywhere}
.offer{margin-top:16px;padding-top:14px;border-top:1px solid #333;display:grid;gap:10px}
.offer p{color:var(--soft);font-size:15px}
.offer .pill{justify-self:start}
.err{color:var(--careful);font-weight:600}
.choices{margin-top:10px;display:grid;gap:6px}
.choices button{all:unset;cursor:pointer;color:var(--blue-hi);font-weight:600;padding:4px 0}
.code-big{font-weight:700;font-size:clamp(28px,7vw,40px);letter-spacing:.02em;color:var(--blue-hi)}
.prompt{display:grid;gap:10px;margin-top:12px}
.chain{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:14px;font-size:14px;color:#c4cbdb}
.chain span{flex-basis:100%}
.chain button{font:inherit;font-weight:600;color:#fff;background:transparent;border:1px solid #2a3350;border-radius:999px;padding:6px 14px;cursor:pointer}
.chain button[aria-pressed="true"]{background:var(--blue);border-color:var(--blue)}
.chain button:focus-visible{outline:2px solid var(--blue-hi);outline-offset:2px}
.prompt output{background:var(--black);border-radius:var(--r-sm);padding:12px 14px;font-weight:600;overflow-wrap:anywhere}
.composer{border-top:1px solid var(--line);padding:12px;display:grid;gap:10px;background:var(--panel)}
.ask{display:flex;align-items:flex-end;gap:8px;background:var(--raised);border:1px solid #3a3a3a;border-radius:22px;padding:8px 8px 8px 16px;transition:border-color .12s}
.ask:focus-within{border-color:var(--blue)}
.ask textarea{flex:1;min-width:0;background:transparent;border:0;outline:none;resize:none;color:#fff;font:500 16px/1.45 Montserrat,sans-serif;padding:7px 0;max-height:160px;overflow-y:hidden}
.ask textarea::placeholder{color:#8a8a8a}
.send{flex:none;width:42px;height:42px;border-radius:50%;border:0;background:var(--blue);color:#fff;display:grid;place-items:center;cursor:pointer;transition:background .12s}
.send:hover{background:#2f5ef0}.send:disabled{opacity:.5;cursor:wait}
.send svg{width:20px;height:20px}
.chips{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;padding:0 6px;font-size:13px;color:var(--muted)}
.chips label{display:flex;align-items:center;gap:6px;font-weight:600}
.chips input{width:76px;background:var(--raised);border:1px solid transparent;color:#fff;border-radius:var(--r-pill);padding:6px 10px;font:600 14px Montserrat,sans-serif;min-height:34px}
.chips input:focus{border-color:var(--blue);outline:none}
.chips span{margin-left:auto}
.hint{color:var(--muted);font-size:13px;margin:10px 4px 0}

.chat{background:#000;border:1px solid rgba(77,123,255,.45);box-shadow:none}
.chat-head{border-color:var(--line)}
.msg.bot{background:#0b0e18;border:1px solid rgba(77,123,255,.2)}
.facts div{background:#0d0d10;border:1px solid var(--line)}
.facts b{font-size:clamp(18px,3.4vw,22px)}
.facts div{border-top:3px solid var(--line-hi)}
.facts b{font-weight:700}
.facts .bad{border-top-color:var(--trap);background:rgba(255,77,90,.08)}.facts .bad b{color:var(--trap)}
.facts .meh{border-top-color:var(--careful);background:rgba(245,166,35,.08)}.facts .meh b{color:var(--careful)}
.facts .ok{border-top-color:#3ecf8e;background:rgba(62,207,142,.07)}.facts .ok b{color:#3ecf8e}
.code-big{font-family:var(--mono)}
.composer{background:transparent;border-color:var(--line)}
.ask{background:#121216;border-color:var(--line-hi)}
.chips input{background:#121216;border:1px solid var(--line)}

/* sections */
section{padding:var(--section) 0;scroll-margin-top:64px;position:relative;background:var(--bg);color:var(--text);box-shadow:0 0 0 100vmax var(--bg);clip-path:inset(0 -100vmax)}
section h2{color:var(--text)}
/* palette: one shade per section, darkest at the top */
/* black and blue: every section black, blue for borders, highlights and actions */
.p1,.p2,.p3,.p4,.p5,.p6{--bg:#000;--panel:#05070d;--text:#fff;--accent:#4d7bff;--soft:#d6dcea;--muted:#8d97ad;--line:rgba(77,123,255,.18);--line-hi:rgba(77,123,255,.4)}
section + section{border-top:1px solid rgba(77,123,255,.14)}
h2{font-weight:700;font-size:clamp(28px,5vw,40px);line-height:1.08;letter-spacing:-.02em;max-width:20ch}
.tcol{display:grid;gap:16px;grid-template-rows:auto 1fr}
.tcol .tier{height:100%}
.tcol h2{max-width:none}
.tcol + .tcol h2{margin-top:20px}
.sub{color:var(--muted);margin-top:10px;max-width:56ch}
.card{border:1px solid var(--line);border-radius:var(--r-md);background:var(--panel);padding:22px}
.grid2{display:grid;gap:14px;margin-top:28px}

.steps{display:grid;gap:10px;margin-top:28px;list-style:none;counter-reset:s}
.steps li{counter-increment:s;display:grid;grid-template-columns:36px 1fr;gap:4px 14px;align-items:start}
.steps li:before{content:counter(s);grid-row:span 2;width:32px;height:32px;border-radius:50%;border:1px solid var(--accent);background:rgba(77,123,255,.12);display:grid;place-items:center;font:700 14px Montserrat,sans-serif;color:var(--accent)}
.steps b{font-size:17px}.steps span{color:var(--muted);font-size:15px}

.cases{display:grid;gap:14px;margin-top:28px}
.trap{display:flex;flex-direction:column}
.trap .where{font-size:13px;color:var(--muted);font-weight:600}
.trap .big{margin:10px 0 8px}
.trap h3{margin-bottom:10px}
.trap .cap{line-height:1.6}
.trap .fix{flex:1}
.src-l{display:inline-block;margin-top:14px;font-size:13px;font-weight:600;color:var(--accent);text-decoration:none}
.src-l:hover{text-decoration:underline}
.trap h3{font-size:20px;font-weight:700;letter-spacing:-.02em}
.trap .big{font-size:clamp(40px,8vw,56px);font-weight:700;line-height:1;color:var(--trap)}
.trap .cap{color:var(--muted);font-size:15px}
.trap .fix{margin-top:18px;padding-top:16px;border-top:1px solid var(--line);color:var(--soft);font-size:15.5px}
.trap .fix b{color:var(--accent)}

.tier h3{font-size:17px;font-weight:700;color:var(--soft)}
.tier .cost{font-size:clamp(38px,7vw,48px);font-weight:700;margin:6px 0 16px}
.tier ul{list-style:none;display:grid;gap:8px;color:var(--soft);font-size:15.5px}
.tier li{padding-left:22px;position:relative}
.tier li:before{content:"";position:absolute;left:2px;top:.55em;width:9px;height:5px;border-left:2px solid var(--accent);border-bottom:2px solid var(--accent);transform:rotate(-45deg)}
.tier.paid{border-color:var(--accent);background:#060b1f}
.tier.paid .cost{color:var(--accent)}

.scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;margin-top:28px;border:1px solid var(--line);border-radius:var(--r-md);background:var(--panel)}
table{border-collapse:collapse;width:100%}
.compare{min-width:520px}
.compare th,.compare td{text-align:left;padding:14px 18px;border-top:1px solid var(--line);font-size:15px}
.compare thead th{border-top:0;color:var(--muted);font-weight:600;font-size:14px}
.compare thead th:last-child{color:var(--accent)}
.compare td:first-child{color:var(--soft)}
.compare .y{color:var(--text);font-weight:700}.compare .n{color:var(--muted)}

.stats{display:grid;grid-template-columns:1fr 1fr;gap:1px;margin-top:28px;background:var(--line);border:1px solid var(--line);border-radius:var(--r-md);overflow:hidden}
.stats div{background:var(--panel);padding:18px 20px}
.stats b{color:var(--accent);display:block;font-size:clamp(26px,5vw,34px);font-weight:700}
.stats span{color:var(--muted);font-size:14px}
.ledger{margin-top:14px}
.ledger .row{display:grid;gap:2px;padding:12px 0;border-top:1px solid var(--line);font-size:15px}
.ledger .row:first-child{border-top:0;padding-top:0}
.ledger .meta-row{color:var(--muted);font-size:14px}
.ledger a{color:var(--accent);font-weight:600}
.empty{color:var(--muted);font-size:15px}

details.dev{margin-top:14px}
details.dev summary{list-style:none;cursor:pointer;font-weight:700;display:flex;justify-content:space-between;align-items:center}
details.dev summary::-webkit-details-marker{display:none}
details.dev summary span{color:var(--muted);font-weight:500;font-size:14px}
.endpoints{margin-top:16px}
.endpoints .row{display:grid;gap:2px;padding:12px 0;border-top:1px solid var(--line)}
.endpoints code,pre{font:500 13px/1.6 var(--mono)}
.endpoints code{color:var(--text);overflow-wrap:anywhere}
.endpoints .p{font-size:13px;font-weight:700;color:var(--muted)}.endpoints .p.paid{color:var(--accent)}
.endpoints .row > span:last-child{color:var(--soft);font-size:15px}
pre{background:#060608;border:1px solid var(--line);border-radius:var(--r-sm);padding:14px;overflow-x:auto;color:#cfd3dc;margin-top:10px}
.copyrow{display:grid;gap:10px}

.faq{margin-top:24px;border-top:1px solid var(--line)}
.faq details{border-bottom:1px solid var(--line)}
.faq summary{list-style:none;cursor:pointer;padding:18px 36px 18px 0;font-weight:600;font-size:17px;position:relative}
.faq summary::-webkit-details-marker{display:none}
.faq summary:after{content:"+";position:absolute;right:4px;top:50%;transform:translateY(-50%);font:500 22px Montserrat,sans-serif;color:var(--muted)}
.faq details[open] summary:after{content:"−"}
.faq details p{color:var(--soft);padding:0 0 18px;max-width:64ch;font-size:16px}

footer{background:var(--bg);border-top:1px solid var(--line);padding:40px 0 48px;color:var(--muted);font-size:14px}
footer .top{display:grid;gap:24px}
footer .cta p{color:var(--text);font-weight:700;font-size:20px;letter-spacing:-.02em;margin-bottom:14px}
footer .cols{display:grid;grid-template-columns:1fr 1fr;gap:20px}
footer h4{color:var(--text);font-size:14px;margin-bottom:8px}
footer ul{list-style:none;display:grid;gap:6px}
footer a{text-decoration:none}footer a:hover{color:var(--text)}
footer .flogo{display:flex;align-items:center;gap:9px;margin-bottom:12px}
footer .flogo .word{font:600 15px/1 "Cormorant Garamond",Georgia,serif;letter-spacing:.3em;color:var(--text)}
footer .fine{margin-top:28px;padding-top:18px;border-top:1px solid var(--line)}

@media (min-width:640px){
  :root{--gutter:28px}
  .facts{grid-template-columns:repeat(3,1fr)}
  .prompt{grid-template-columns:1fr auto}
  .offer{grid-template-columns:1fr auto;align-items:center}
  .offer .pill{justify-self:end}
  .msg{max-width:92%}
  .grid2{grid-template-columns:1fr 1fr}
  .cases{grid-template-columns:1fr 1fr}
  .tcol + .tcol h2{margin-top:0}
  .steps{grid-template-columns:repeat(2,1fr);gap:22px}
  .stats{grid-template-columns:repeat(4,1fr)}
  .endpoints .row{grid-template-columns:1fr 70px;column-gap:16px}
  .endpoints .row > span:last-child{grid-column:1/-1}
  .copyrow{grid-template-columns:1fr auto;align-items:start}
  footer .top{grid-template-columns:1.2fr 2fr}
  footer .cols{grid-template-columns:repeat(2,1fr)}
}
@media (min-width:900px){
  :root{--section:120px}
  .links{display:flex}
  .hero{padding:140px 0 56px}
  .log{padding:22px}
  .steps{grid-template-columns:repeat(4,1fr)}
  .cases{grid-template-columns:repeat(3,1fr)}
  #traps h2{max-width:none;white-space:nowrap}
  .card{padding:28px}
}

/* perps (built for the Solana Perps & Prediction Markets hackathon) */
.msg .pill{white-space:normal;text-align:center;max-width:100%;line-height:1.25}.line.bot .stack{flex:1 1 auto;min-width:0}.msg code,.msg .meta,.msg a{overflow-wrap:anywhere}.acts select{max-width:100%}.ledger .row{min-width:0}.ledger .row>*{min-width:0;overflow-wrap:anywhere;word-break:break-word}.ledger .meta{overflow-wrap:anywhere}.wallet-wrap{position:relative}.wallet-menu{position:absolute;right:0;top:calc(100% + 8px);min-width:230px;background:var(--raised);border:1px solid var(--line-hi);border-radius:14px;padding:6px;display:grid;z-index:30;box-shadow:0 12px 32px rgba(0,0,0,.5)}.wallet-menu[hidden]{display:none}.wm-h{font:600 12px/1 Montserrat,sans-serif;color:var(--muted);padding:10px 12px 6px}.wallet-menu .wm-row{display:flex;justify-content:space-between;align-items:center;gap:12px;width:100%;box-sizing:border-box}.wallet-menu .wm-row small{font:600 11.5px/1 Montserrat,sans-serif;color:#3ecf8e}.wallet-menu .wm-row small.no{color:var(--muted)}.wallet-menu button{all:unset;cursor:pointer;padding:11px 12px;border-radius:10px;font:600 14px/1 Montserrat,sans-serif;color:#fff}.wallet-menu button:hover,.wallet-menu button:focus-visible{background:rgba(255,255,255,.07)}.wallet-menu [data-wout]{color:#ff6b76}.wallet-menu button.wm-row{display:flex;justify-content:space-between;align-items:center;gap:12px;width:100%;box-sizing:border-box}.wallet-btn{gap:8px}.wallet-btn b{font-weight:700}.wallet-btn .sm{display:none}@media (max-width:640px){.wallet-btn .lg{display:none}.wallet-btn .sm{display:inline}.wallet-btn{padding:9px 13px}}
.wallet-btn .dot{width:7px;height:7px;border-radius:50%;background:#3ecf8e;display:none}
.wallet-btn.on .dot{display:inline-block}
.verdict.ALLOW{color:#3ecf8e}.verdict.CAUTION{color:var(--careful)}.verdict.TRAP{color:var(--trap)}
.facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:14px}
@media (min-width:640px){.facts{grid-template-columns:repeat(3,minmax(0,1fr))}}
.fact{background:#0d0d10;border:1px solid var(--line);border-radius:12px;padding:10px 12px;min-width:0}
.fact span{display:block;font-size:11.5px;color:var(--muted);font-weight:600;letter-spacing:.02em}
.fact b{display:block;font:600 15px/1.35 var(--mono);color:#fff;margin-top:4px;overflow-wrap:anywhere}
.fact small{display:block;font-size:11.5px;color:var(--muted);margin-top:2px}
.why2{margin:12px 0 0 18px;display:grid;gap:4px;color:#c4cbdb;font-size:14.5px}
.hedge{margin-top:12px;border:1px solid var(--line);border-radius:12px;padding:12px 14px;font-size:14px;color:var(--soft)}
.hedge h4{font:700 12px/1 Montserrat,sans-serif;letter-spacing:.06em;color:#9db4ff;margin-bottom:8px;text-transform:uppercase}
.hedge code,.mono{font-family:var(--mono);font-size:12.5px;color:#d6dcea}
.acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.acts select{background:#0d0d10;border:1px solid var(--line-hi);border-radius:999px;color:#fff;font:600 13px/1 Montserrat,sans-serif;padding:10px 14px}.acts input{background:#0d0d10;border:1px solid var(--line-hi);border-radius:999px;color:#fff;font:500 13px/1 var(--mono);padding:10px 14px;min-width:0;flex:1 1 220px}
.inspect{margin-top:12px}
.inspect summary{cursor:pointer;font:600 13px/1 Montserrat,sans-serif;color:#9db4ff}
.inspect pre{margin-top:10px;white-space:pre-wrap;overflow-wrap:anywhere;font:500 12px/1.55 var(--mono);color:#c4cbdb;background:#0d0d10;border:1px solid var(--line);border-radius:10px;padding:12px}
.ok-l{color:#3ecf8e}.bad-l{color:var(--trap)}
.truth{width:100%;border-collapse:collapse;font-size:14.5px;margin-top:8px}
.truth th,.truth td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--line);vertical-align:top}
.truth th{color:var(--muted);font-weight:600;font-size:12.5px;letter-spacing:.04em;text-transform:uppercase}
.truth td:first-child{color:#fff;font-weight:600}
.copyblock{position:relative;margin-top:12px}
.copyblock pre{white-space:pre-wrap;overflow-wrap:anywhere;font:500 12.5px/1.55 var(--mono);color:#d6dcea;background:#0d0d10;border:1px solid var(--line);border-radius:12px;padding:14px 14px 14px;padding-right:90px}
.copyblock button{position:absolute;top:10px;right:10px}
.agents-grid{display:grid;gap:16px;margin-top:20px}
@media (min-width:900px){.agents-grid{grid-template-columns:1fr 1fr}}
.agents-grid h3{font-size:17px;margin-bottom:4px}
.agents-grid p{color:var(--muted);font-size:14.5px}
</style>
</head>
<body>
<nav class="nav" id="nav" aria-label="Main">
  <div class="wrap">
    <a class="mark" href="/" aria-label="Foresyte home">${seal(32, "nav")}<span class="word">FORESYTE</span></a>
    <div class="links"><a href="#try">Check a trade</a><a href="#traps">Traps</a><a href="#agents">Agents</a><a href="#proof">Proof</a><a href="#faq">FAQ</a></div>
    <div class="wallet-wrap"><button class="pill blue small wallet-btn" id="wallet" type="button" aria-haspopup="menu" aria-expanded="false"><i class="dot"></i><span>Connect wallet</span></button><div class="wallet-menu" id="wallet-pick" role="menu" hidden><p class="wm-h">Choose a Solana wallet</p><div id="wallet-list"></div></div><div class="wallet-menu" id="wallet-menu" role="menu" hidden><button type="button" role="menuitem" data-wscan>Scan my Jupiter positions</button><button type="button" role="menuitem" data-wcopy>Copy address</button><button type="button" role="menuitem" data-wout>Disconnect</button></div></div>
  </div>
</nav>

<main class="wrap">
<header class="hero">
  <picture class="hero-bg" aria-hidden="true">
    <source type="image/webp" srcset="/hero-760.webp 760w, /hero-1280.webp 1280w" sizes="100vw">
    <img src="/hero-1280.webp" width="1280" height="757" alt="" fetchpriority="high">
  </picture>
  <div class="hero-in">
  <div class="say">
    <h1>Know if a trade is a trap <em>before you place it</em></h1>
    <p>Live pre-trade firewall for Solana perps on Jupiter and for Polymarket, with non-custodial SPL margin guards, Predict pm-AMM hedges and MCP/x402 agent alerts</p>
    <div class="btns"><a class="pill blue" href="#try">Check a trade</a><a class="pill ghost" href="#agents">Plug in your agent</a></div>
  </div>

  <div class="chat" id="try">
    <div class="chat-head">
      <span class="av big" aria-hidden="true">${seal(30, "avb")}</span>
      <div class="who-head"><b>Foresyte</b><span><i class="live"></i>Online, reads live Jupiter Perps and Polymarket data</span></div>
      <span class="free">Free</span>
    </div>
    <div class="log" id="log" aria-live="polite">
      <div class="line bot"><span class="av" aria-hidden="true">${seal(22, "av")}</span><div class="stack"><span class="who"><b>Foresyte</b></span>
        <div class="msg bot">Tell me the trade before you place it. I read it live and say if it's a trap</div>
        <div class="msg bot">Three things I take
          <ul class="checks"><li>A Solana perp, like <b>SOL 25x long $500</b>, checked against Jupiter's live price, fees, borrow rate and today's swing</li><li>A Solana wallet address, to scan its open Jupiter Perps positions</li><li>A Polymarket link with an amount, for the book and rules check</li></ul>
          <p class="disc">Analysis only, not financial advice</p>
        </div>
        <div class="quick"><button type="button" data-send="SOL 25x long $500">SOL 25x long $500</button><button type="button" data-send="BTC 20x short $1000">BTC 20x short $1000</button><button type="button" data-send="ETH 5x long $250">ETH 5x long $250</button></div>
      </div></div>
    </div>
    <form class="composer" id="check" autocomplete="off">
      <div class="ask">
        <label class="sr" for="q">Ask Foresyte</label>
        <textarea id="q" name="q" rows="2" required placeholder="SOL 25x long $500, a wallet, or a Polymarket link"></textarea>
        <button class="send" id="go" type="submit" aria-label="Check it"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h13M12 5l7 7-7 7"/></svg></button>
      </div>
    </form>
  </div>
  <a class="cue" href="#how">Scroll to see how it works&#8202;${ARROW_DOWN}</a>
  </div>
</header>

<section id="how" class="p1">
  <h2>How it works</h2>
  <ol class="steps">
    <li><b>Say the trade</b><span>SOL 25x long $500, a Solana wallet, or a Polymarket link with an amount</span></li>
    <li><b>Get the verdict</b><span>Jupiter's live price, fees and borrow rate against today's swing, free</span></li>
    <li><b>Take the fix</b><span>Top up, cut leverage, sign an SPL margin guard or buy a pm-AMM hedge</span></li>
    <li><b>Let your agent watch</b><span>Arm a wallet alert, or have bots pay ${price} per verdict over x402</span></li>
  </ol>
</section>

<section id="traps" class="p2">
  <h2>Previously Recorded Traps</h2>
  <p class="sub">Documented perp and prediction market losses, and what Foresyte checks for each</p>
  <div class="cases">
    <article class="card trap">
      <p class="where">Crypto perps, October 10&ndash;11, 2025</p>
      <p class="big num">$19B</p>
      <h3>One day, 1.6M traders liquidated</h3>
      <p class="cap">A tariff shock hit a market sitting on record leverage, and over $19 billion of leveraged positions were force-closed in 24 hours by CoinGlass's count, most of them longs<br>Positions that looked safe against a normal day were inside the move</p>
      <p class="fix"><b>Foresyte</b> compares your liquidation distance after 24h and 72h of borrow fees with the live 24h swing, and tells you the exact USDC top-up or leverage cap that clears 1.5x that swing</p>
      <a class="src-l" href="https://decrypt.co/343941">Source: Decrypt&#8202;${ARROW_OUT}</a>
    </article>
    <article class="card trap">
      <p class="where">Mango Markets on Solana, 2022</p>
      <p class="big num">$114M</p>
      <h3>One price feed, pushed</h3>
      <p class="cap">An attacker pumped the thin MNGO market that Mango's oracle read, borrowed against the inflated collateral and drained about $114M, leaving the protocol insolvent<br>A single venue's price was trusted as the truth</p>
      <p class="fix"><b>Foresyte</b> never trusts one feed: Binance and Coinbase must agree with each other and with Jupiter within 1%, and data older than 60 seconds fails closed to TRAP</p>
      <a class="src-l" href="https://www.theblock.co/post/176445/hacker-steals-over-100-million-from-mango-markets">Source: The Block&#8202;${ARROW_OUT}</a>
    </article>
    <article class="card trap">
      <p class="where">Strategy bitcoin market, 2026</p>
      <p class="big num">$3.8M</p>
      <h3>Right, and still lost</h3>
      <p class="cap">Strategy sold 32 BTC between May 26 and 31, but the filing only came out on Monday June 1, and a note added to the rules that day said confirmation after the deadline didn't count<br>Yes went from 81% to almost zero, 1,838 accounts were cleared and one trader reports losing $500K</p>
      <p class="fix"><b>Foresyte</b> flags a market decided by what gets reported by a Sunday deadline as a trap, warns when a note is added to the rules, and shows when the 3-day deadline window opens</p>
      <a class="src-l" href="https://theblock.co/post/403312/polymarket-faces-backlash-strategy-bitcoin-sale">Source: The Block&#8202;${ARROW_OUT}</a>
    </article>
    <article class="card trap">
      <p class="where">Zelenskyy suit market, 2025</p>
      <p class="big num">$237M</p>
      <h3>A word nobody defined</h3>
      <p class="cap">The market asked if he'd be seen wearing a suit before July and settled on a consensus of credible reporting<br>He wore a black jacket and matching trousers at a NATO event, many outlets called it a suit, a first Yes was challenged and the vote settled No</p>
      <p class="fix"><b>Foresyte</b> flags markets settled by credible reporting instead of the event itself, and any note added after the market opened</p>
      <a class="src-l" href="https://decrypt.co/329210/polymarket-rules-no-237m-bet-zelenskyys">Source: Decrypt&#8202;${ARROW_OUT}</a>
    </article>
    <article class="card trap">
      <p class="where">Ukraine minerals market, 2025</p>
      <p class="big num">$7M</p>
      <h3>A quarter of the votes, one voter</h3>
      <p class="cap">The market resolved Yes even though no deal had been accepted<br>A researcher traced about 25% of the deciding votes to one large holder across three accounts, and no refunds were given</p>
      <p class="fix"><b>Foresyte</b> flags markets where a reporting judgment decides the result, the kind a vote can swing, so you size them knowing that</p>
      <a class="src-l" href="https://cointelegraph.com/news/polymarket-trump-ukraine-bet-whale-governance-attack">Source: Cointelegraph&#8202;${ARROW_OUT}</a>
    </article>
    <article class="card trap">
      <p class="where">Paris temperature markets, 2026</p>
      <p class="big num">$1.4M</p>
      <h3>One sensor, one spike</h3>
      <p class="cap">On two April evenings the airport sensor that settled the daily high jumped several degrees for under an hour and set the day's high<br>Météo-France filed a police complaint and Polymarket moved the market to another airport</p>
      <p class="fix"><b>Foresyte</b> shows your worst case in dollars and, in the Full Audit, what you'd get back at every amount, so you can size a position knowing the worst case before a single reading decides it</p>
      <a class="src-l" href="https://www.bostonglobe.com/2026/04/24/world/france-investigates-temperature-spikes-that-led-big-payouts-polymarket/">Source: Boston Globe&#8202;${ARROW_OUT}</a>
    </article>
    <article class="card trap">
      <p class="where">One whale's 35 days, 2026</p>
      <p class="big num">$2.07M</p>
      <h3>Right half the time, down $2M</h3>
      <p class="cap">A whale won 51% of 53 trades yet lost $2.07M, with an average stake near $400K and a worst single loss of $1.58M<br>Winning half the time isn't enough when you pay high prices for small upside</p>
      <p class="fix"><b>Foresyte</b> compares what a wallet paid with how often it actually won at that price, flags bigger buys after losses, and the Full Audit shows the largest size that can still exit</p>
      <a class="src-l" href="https://coinpedia.org/crypto-live-news/polymarket-trader-loses-2m-despite-winning-bets/">Source: Coinpedia&#8202;${ARROW_OUT}</a>
    </article>
  </div>
</section>

<section id="pricing" class="p3">
    <div class="grid2">
    <div class="tcol"><h2>Try Free</h2>
    <div class="card tier">
      <h3>Perp and market check</h3>
      <p class="cost num">Free</p>
      <ul><li>ALLOW, CAUTION or TRAP for a Jupiter perp</li><li>Liquidation now, after 24h and after 72h of borrow</li><li>The USDC top-up or leverage cap that fixes it</li><li>Polymarket trap, careful or safe at your amount</li></ul>
    </div>
    </div>
    <div class="tcol"><h2>Full Audit</h2>
    <div class="card tier paid">
      <h3>Paid over x402</h3>
      <p class="cost num">${price}</p>
      <ul><li>Perp firewall for bots: one ALLOW / CAUTION / TRAP decision with the full ladder and hedges</li><li>Polymarket Full Audit: the largest size that can still exit and the deadline window</li><li>Paid by an agent from its own wallet or approved in PayBox</li></ul>
    </div>
    </div>
  </div>
  <p class="sub">Paid in USDC on ${chain} over x402, Solana by default, approve it in PayBox or let your agent pay from its own wallet</p>
</section>

<section id="compare" class="p4">
  <h2>What gets checked</h2>
  <div class="scroll"><table class="compare">
    <thead><tr><th scope="col"><span class="sr">Check</span></th><th scope="col">Solana perp (Jupiter)</th><th scope="col">Prediction market</th></tr></thead>
    <tbody>
      <tr><td>Where you lose everything</td><td class="y">Liquidation now, after 24h and 72h of borrow</td><td class="y">What you get back selling now</td></tr>
      <tr><td>Can a normal day hurt you?</td><td class="y">Buffer against today's high-to-low swing</td><td class="y">Buyers left near the price at your size</td></tr>
      <tr><td>Is the price real?</td><td class="y">Binance and Coinbase within 1%, or TRAP</td><td class="y">Real fill price from the order book</td></tr>
      <tr><td>The fix</td><td class="y">USDC top-up, leverage cap, SPL guard, pm-AMM hedge</td><td class="y">Size that can still exit, deadline window</td></tr>
      <tr><td>Inside your AI agent</td><td class="y">MCP tools, wallet alerts, x402 verdict</td><td class="y">MCP tools, x402 Full Audit</td></tr>
    </tbody>
  </table></div>
</section>

<section id="proof" class="p5">
  <h2>Log</h2>
  <div class="stats">
    <div><b class="num">135</b><span>tests</span></div>
    <div><b class="num" id="paid-count">0</b><span>paid scans</span></div>
    <div><b class="num" id="wallet-count">0</b><span>different wallets</span></div>
    <div><b class="num">0</b><span>keys held</span></div>
  </div>
  <h3 style="margin-top:28px;font-size:20px">Live verdicts</h3>
  <div class="card ledger" id="feed"><p class="empty">Waiting for the first check</p></div>
  <h3 style="margin-top:28px;font-size:20px">On-chain receipts, Solana Devnet</h3>
  <h3 style="margin-top:28px;font-size:20px">A hedge, start to finish: price, enter, settle</h3>
  <div class="card ledger" id="lifecycle"><p class="empty">Runs with <code>npm run lifecycle</code></p></div>
  <div class="card ledger" id="receipts"><p class="empty">Receipts appear here after <code>npm run prove</code>: SPL ApproveChecked, a delegate pull, Revoke, the revoked delegate refused, and a pm-AMM hedge swap</p></div>
  <div class="card ledger" id="ledger"><p class="empty">No paid scans yet, each one shows up here with its ${chain} transaction</p></div>
  <h3 style="margin-top:36px;font-size:20px">Built before vs built during the hackathon</h3>
  <div class="scroll"><table class="truth">
    <thead><tr><th scope="col">Part</th><th scope="col">When</th><th scope="col">What is proven</th></tr></thead>
    <tbody>
      <tr><td>Polymarket trap check, deep scan, x402 paywall, PayBox plugin</td><td>Before (PayBox &times; MoonPay hackathon)</td><td>61 unit tests, live paid scans in the Log</td></tr>
      <tr><td>Jupiter Perps firewall: liquidation creep now/24h/72h, 24h swing stress, safe top-up and leverage cap</td><td>During</td><td>Pure math, unit tested; live Solana Mainnet data from perps-api.jup.ag</td></tr>
      <tr><td>Dual-venue fail-closed price guard (Binance + Coinbase vs Jupiter)</td><td>During</td><td>Unit tested for stale, divergent and missing prices</td></tr>
      <tr><td>SPL ApproveChecked margin reserve + Revoke kill switch</td><td>During</td><td>Bytes checked against @solana/spl-token in tests; unsigned, your wallet signs</td></tr>
      <tr><td>Predict pm-AMM hedge quote and swap builder (GV1FM&hellip;N16y)</td><td>During</td><td>Quote math tested against @pm-amm/sdk; swap tx built for Devnet</td></tr>
      <tr><td>Polymarket barrier hedge on the real CLOB book</td><td>During</td><td>Reuses the tested book walker; returns nothing when no market matches</td></tr>
      <tr><td>MCP tools, agent watchlist, paid /api/perp-audit</td><td>During</td><td>4 tools in the plugin; watchlist returns ALERT / OK and can call a webhook</td></tr>
    </tbody>
  </table></div>
  <p class="sub" style="margin-top:14px">Not claimed: Foresyte does not open, close or top up positions itself, does not run a keeper, and does not create pm-AMM markets for you. Hedge quotes are estimates until your wallet signs.</p>
</section>

<section id="agents" class="p4">
  <h2>For agents and developers</h2>
  <p class="sub">Most traders won't watch a chart all night. Point your agent at Foresyte and it checks the trade, watches the wallet and hands back a transaction to sign</p>
  <div class="agents-grid">
    <div class="card"><h3>MCP server</h3><p>Claude, Cursor, PayBox or any MCP client. Tools: perp_trap_check, perp_wallet_watch, build_spl_guard, pm_amm_hedge, perp_deep_audit, plus the Polymarket tools</p>
      <div class="copyblock"><pre id="mcp-config">{
  "mcpServers": {
    "foresyte": {
      "command": "npx",
      "args": ["-y", "tsx", "src/plugin.ts"],
      "cwd": "/path/to/foresyte",
      "env": { "FORESYTE_URL": "${url}" }
    }
  }
}</pre><button class="pill ghost small" type="button" data-copy="mcp-config">Copy</button></div></div>
    <div class="card"><h3>x402 perp firewall</h3><p>Bots pay ${price} USDC on Solana per call and get ALLOW, CAUTION or TRAP with the full ladder and hedges</p>
      <div class="copyblock"><pre id="x402-curl">curl -i "${url}/api/perp-audit?asset=SOL&amp;side=LONG&amp;collateral=500&amp;leverage=15"
# 402 Payment Required: pay with any x402 client, e.g. @x402/fetch</pre><button class="pill ghost small" type="button" data-copy="x402-curl">Copy</button></div></div>
  </div>
  <div class="card dev" style="margin-top:16px">
    <div class="endpoints">
      <div class="row"><code>GET /api/perp-check?asset=SOL&amp;side=LONG&amp;collateral=500&amp;leverage=15</code><span class="p">Free</span><span>Live Jupiter trap check, hedges</span></div>
      <div class="row"><code>GET /api/perp-wallet/:address</code><span class="p">Free</span><span>Open Jupiter Perps positions, at risk or not</span></div>
      <div class="row"><code>POST /api/perp-guard-tx</code><span class="p">Free</span><span>Unsigned SPL ApproveChecked + Revoke</span></div>
      <div class="row"><code>POST /api/pm-amm/quote &middot; /api/pm-amm/build-swap</code><span class="p">Free</span><span>Predict pm-AMM quote and unsigned swap</span></div>
      <div class="row"><code>POST /api/watch &middot; GET /api/watch/:id/check</code><span class="p">Free</span><span>Agent watchlist, ALERT / OK, webhook</span></div>
      <div class="row"><code>GET /api/perp-audit</code><span class="p paid">${price}</span><span>402, pay, then the firewall verdict</span></div>
      <div class="row"><code>GET /api/check &middot; POST /api/code &middot; GET /api/deep-scan</code><span class="p">Free / ${price}</span><span>Polymarket trap check and deep scan</span></div>
      <div class="row"><code>GET /api/proof</code><span class="p">Free</span><span>Paid scans with transactions</span></div>
    </div>
  </div>
</section>

<section id="faq" class="p6">
  <h2>FAQ</h2>
  <div class="faq">
    <details><summary>How does the perp check work?</summary><p>Foresyte reads Jupiter Perps on Solana Mainnet: price, 24h high and low, open fee and the hourly borrow rate. It works out where you get liquidated now, after 24 hours and after 72 hours of borrow fees, compares that with today's high-to-low swing, and tells you the USDC top-up or the leverage cap that keeps you outside 1.5x that swing</p></details>
    <details><summary>What does the SPL margin guard do?</summary><p>It is a standard SPL Token ApproveChecked: your own keeper or agent wallet may move up to a cap of your USDC to top up margin, nothing more. Revoke removes it on-chain any time, even if Foresyte is offline. Your wallet signs both, Foresyte never holds keys</p></details>
    <details><summary>Is this financial advice?</summary><p>No, Foresyte shows how a market looks right now (who is buying, what you'd get back, how the rules decide it) and the call is yours, you can still lose your whole stake</p></details>
    <details><summary>Polymarket already shows a price, why isn't that enough?</summary><p>That price is for a small amount, a bigger buy eats through the cheap contracts and costs more, and selling pays less when few people are buying, Foresyte works it out at your exact amount</p></details>
    <details><summary>Where do the numbers come from?</summary><p>Polymarket's public data, read the moment you ask, nothing is cached and the AI never makes up a number</p></details>
    <details><summary>What is the 3-day rule?</summary><p>In the last 3 days of a market buyers tend to vanish and the rules start deciding it, so Foresyte flags any risky market inside that window</p></details>
    <details><summary>Will it alert me while I hold a position?</summary><p>For Jupiter Perps, yes: arm a watch with your wallet and a buffer floor, and your agent or a cron polls one URL that answers ALERT or OK and can call your webhook. For Polymarket, ask your agent to check your positions</p></details>
    <details><summary>How do I pay ${price}?</summary><p>Paste the prompt in your AI chat with PayBox connected, it shows the price, you approve in PayBox and USDC moves on ${chain} over x402, no account or card, and if the scan can't run you aren't charged</p></details>
    <details><summary>Can my own agent pay?</summary><p>Yes, any agent with an x402 wallet can call the Full Audit link and pay for itself</p></details>
    <details><summary>What do you keep about me?</summary><p>No accounts, no cookies and no trackers, request codes expire after 24 hours, and for each paid Full Audit the Log shows the market, the verdict and the public onchain payment with the wallet shortened</p></details>
    <details><summary>Does Foresyte place trades or hold my money?</summary><p>No, it only reads public data, it never places trades, never asks for keys and never holds funds</p></details>
  </div>
</section>
</main>

<footer class="p6">
  <div class="wrap">
    <div class="top">
      <div class="cta"><p>Know the worst case beforehand</p><a class="pill blue small" href="#try">Check a trade</a></div>
      <div class="cols">
        <div><h4>Product</h4><ul><li><a href="#try">Free check</a></li><li><a href="#pricing">Full Audit</a></li><li><a href="https://app.paybox.sh/plugins">PayBox plugin</a></li></ul></div>
        <div><h4>Build</h4><ul><li><a href="/brand-kit">Brand Kit</a></li><li><a href="https://github.com/QijomoFav35/foresyte">GitHub</a></li></ul></div>
      </div>
    </div>
    <p class="fine"><span class="flogo">${seal(22, "foot")}<span class="word">FORESYTE</span></span>&copy; 2026 Foresyte. All rights reserved<br><span class="legal">Analysis only, not financial advice. Prediction markets carry substantial risk, including total loss of your stake. Perps carry liquidation risk. Foresyte reads public market data only; it does not place trades, hold funds or ask for keys, and is not affiliated with Polymarket, Jupiter, Predict, Solflare or Phantom</span></p>
  </div>
</footer>

<script>
const navEl = document.getElementById("nav");
const onScroll = () => navEl.classList.toggle("solid", window.scrollY > 40);
addEventListener("scroll", onScroll, { passive: true }); onScroll();

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const money = (n) => n == null ? "n/a" : "$" + (n >= 100 ? Math.round(n).toLocaleString("en-US") : Number(n).toFixed(2).replace(/\\.00$/, ""));
const tone = { HIGH_RISK: "trap", CAUTION: "careful", CLEAR: "safe" };
let last = null;
const log = $("log");

// Read the message like a chat: find the link, an amount ($50, 50 usd) and Yes/No. Words in the message win over the small fields.
// Read the message like a chat: the link, an amount ($50, 50 usd) and the side.
// No link but an amount or side? It's a follow-up on the last market checked.
function fields() {
  const text = $("q").value.trim();
  const lower = text.toLowerCase();
  const link = (text.match(/https?:\\/\\/[^\\s]+/i) || [])[0] || (text.match(/\\b[a-z0-9]+(?:-[a-z0-9]+){2,}\\b/i) || [])[0] || "";
  const amt = text.match(/\\$\\s?(\\d[\\d,]*(?:\\.\\d+)?)/) || text.match(/(\\d[\\d,]*(?:\\.\\d+)?)\\s?(?:usd|usdc|dollars?)\\b/i);
  const known = (!link && last?.market?.outcomes) || [];
  let outcome = known.find((o) => lower.includes("on " + String(o).toLowerCase())) || "";
  if (!outcome) {
    const side = text.match(/\\bon\\s+(yes|no)\\b/i) || text.match(/\\b(yes|no)\\b/i);
    outcome = side ? side[1][0].toUpperCase() + side[1].slice(1).toLowerCase() : "";
  }
  const followUp = !link && last && (amt || outcome);
  return {
    text,
    market: link ? link.replace(/[).,]+$/, "") : followUp ? last.input.market : "",
    outcome: outcome || (followUp ? last.outcome : ""),
    stake: amt ? amt[1].replace(/,/g, "") : followUp ? String(last.stakeUsdc) : "50",
  };
}

function add(cls, html) {
  const me = cls.startsWith("me");
  const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const line = document.createElement("div");
  line.className = "line " + (me ? "me" : "bot");
  line.innerHTML = (me ? "" : '<span class="av" aria-hidden="true">${seal(22, "av")}</span>') +
    '<div class="stack"><span class="who">' + (me ? "You " : "<b>Foresyte</b>") + time + '</span><div class="msg ' + cls + '"></div></div>';
  const bubble = line.querySelector(".msg");
  bubble.innerHTML = html;
  log.appendChild(line);
  log.scrollTop = log.scrollHeight;
  return bubble;
}
function typing() { return add("bot typing", "<i></i><i></i><i></i>"); }
function shortLink(u) { const t = u.replace("https://", "").replace("http://", "").replace("www.", ""); return t.length > 60 ? t.slice(0, 60) + "..." : t; }

// Free scan reply: the verdict and the kinds of risk found stay free, so nobody walks into a known trap blind.
// The specifics (numbers, reasons, ladder, deadline window) are the Full Audit.
const RISK_LABEL = {
  no_sellers: "Fill risk", cannot_fill: "Fill risk",
  no_buyers: "Exit liquidity", exit_thinner_than_stake: "Exit liquidity", exit_thin: "Exit liquidity",
  slippage: "Hidden price impact", wide_spread: "Spread cost",
  reporting_deadline_near_weekend: "Rules timing", reporting_dependent: "Rules timing",
  clarification_added: "Rule change", vague_wording: "Vague rules", exit_window: "Deadline window",
};
const LOCK = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';

function verdictHtml(d) {
  const seen = new Map();
  for (const r of d.reasons) {
    const label = RISK_LABEL[r.check] || "Market risk";
    if (!seen.has(label) || r.level === "HIGH_RISK") seen.set(label, r.level);
  }
  const risks = [...seen.entries()];
  const other = (d.market.outcomes || []).find((o) => o !== d.outcome) || "";
  const count = risks.length
    ? risks.length + " risk" + (risks.length === 1 ? "" : "s") + " found at this size"
    : "No traps found at this size";
  const chips = risks.map(([label, level]) =>
    '<span class="risk ' + (level === "HIGH_RISK" ? "t" : "c") + '">' + LOCK + esc(label) + "</span>").join("");
  const pitch = risks.length
    ? "The Full Audit shows the exact numbers behind " + (risks.length === 1 ? "this risk" : "each risk") + ", the exit at every size and the deadline window"
    : "The Full Audit shows the exit at every size, the largest position this book can take and the deadline window";
  return '<p class="tag-l">Free scan, $' + esc(d.stakeUsdc) + " on " + esc(d.outcome) + "</p>" +
    '<p class="verdict ' + tone[d.level] + '">' + esc(d.verdict) + "</p>" +
    '<p class="count">' + count + "</p>" +
    (chips ? '<div class="risks">' + chips + "</div>" : "") +
    '<div class="offer"><p>' + pitch + "</p>" +
    '<button class="pill blue small" type="button" data-scan>Unlock the Full Audit for ${price}</button></div>' +
    '<p class="meta">' + esc(d.market.question) + "<br>Decided by " + esc(d.rules.decidedBy) + (d.rules.deadline ? ", ends " + esc(d.rules.deadline) : "") + "</p>" +
    '<p class="next">Checked $' + esc(d.stakeUsdc) + " on " + esc(d.outcome) + (other ? ", type something like $200 on " + esc(other) + " to check again" : ", type a new amount to check again") + "</p>";
}

function render(d) {
  const el = add("bot", verdictHtml(d));
  el.querySelector("[data-scan]").addEventListener("click", (e) => deepScanCode(e.currentTarget));
}

function errorHtml(d) {
  let html = '<p class="err">' + esc(d.error || "That didn't work, check the link and try again") + "</p>";
  if (d.options) html += '<div class="choices">' + d.options.map((o) => '<button type="button" data-slug="' + esc(o.slug) + '">' + esc(o.question) + "</button>").join("") + "</div>";
  return html;
}
function showError(d, el, asked) {
  el = el || add("bot", "");
  el.className = "msg bot";
  // An event with several markets: say it plainly and keep the amount and side the person typed
  if (d.options?.length) d = { ...d, error: "This event has " + d.options.length + " markets, tap one to analyze" };
  el.innerHTML = errorHtml(d);
  const stake = asked?.stake || last?.stakeUsdc || 50;
  const side = asked?.outcome ? " on " + asked.outcome : "";
  el.querySelectorAll("[data-slug]").forEach((b) => b.addEventListener("click", () => { $("q").value = b.dataset.slug + " $" + stake + side; $("check").requestSubmit(); }));
  log.scrollTop = log.scrollHeight;
}

async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); btn.textContent = "Copied"; }
  catch { btn.textContent = "Select and copy"; }
}

$("check").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = fields();
  if (!f.text) return;
  const perp = parsePerp(f.text);
  if (!perp && /\\b\\d+(?:[.]\\d+)?\\s*x\\b/i.test(f.text) && /\\b(long|short)\\b/i.test(f.text)) {
    add("me", esc(f.text)); $("q").value = "";
    add("bot", '<p class="err">Jupiter Perps lists SOL, BTC and ETH. Try SOL 25x long $500</p>');
    return;
  }
  const solWallet = !/https?:/i.test(f.text) && (f.text.match(/\\b[1-9A-HJ-NP-Za-km-z]{32,44}\\b/) || [])[0];
  if (perp || solWallet) { add("me", esc(f.text)); $("q").value = ""; if (perp) runPerp(perp); else runWallet(solWallet); return; }
  add("me", esc(f.text.replace(f.market, "").trim() || "Is this a trap?") + (f.market ? "<small>" + esc(shortLink(f.market)) + "</small>" : ""));
  $("q").value = "";
  if (!f.market) { showError({ error: "Try a perp like SOL 25x long $500, a Solana wallet address, or a Polymarket link" }); return; }
  const wait = typing();
  $("go").disabled = true;
  try {
    const q = new URLSearchParams({ market: f.market, stake: f.stake }); if (f.outcome) q.set("outcome", f.outcome);
    const res = await fetch("/api/check?" + q, { headers: { accept: "application/json" } });
    const d = await res.json();
    wait.closest(".line").remove();
    if (!res.ok) showError(d, null, f); else { last = { ...d, input: f }; render(d); }
  } catch { showError({ error: "Couldn't reach Foresyte, check your connection and try again" }, wait); }
  $("go").disabled = false;
});


// ───────── Perps (built for the Solana Perps & Prediction Markets hackathon) ─────────
const pct = (x, d) => x == null || !isFinite(x) ? "n/a" : (x * 100).toFixed(d == null ? 2 : d) + "%";
const px = (n) => n == null || !isFinite(n) ? "n/a" : "$" + (n >= 1000 ? Math.round(n).toLocaleString("en-US") : Number(n).toFixed(n >= 10 ? 2 : 4));
let wallet = null;
const MAINNET_RPC = "https://api.mainnet-beta.solana.com", DEVNET_RPC = "https://api.devnet.solana.com";

function parsePerp(text) {
  const t = text.toLowerCase();
  const asset = /\\b(sol|solana)\\b/.test(t) ? "SOL" : /\\b(btc|bitcoin)\\b/.test(t) ? "BTC" : /\\b(eth|ether|ethereum)\\b/.test(t) ? "ETH" : null;
  const side = /\\bshort\\b/.test(t) ? "SHORT" : /\\blong\\b/.test(t) ? "LONG" : null;
  const lev = t.match(/(\\d+(?:\\.\\d+)?)\\s*x\\b/);
  if (!asset || !side || !lev) return null;
  const amt = t.replace(lev[0], " ").match(/\\$?\\s*(\\d[\\d,]*(?:\\.\\d+)?)/);
  return { asset, side, leverage: Number(lev[1]), collateral: amt ? Number(amt[1].replace(/,/g, "")) : 100 };
}

// On-chain pm-AMM names are capped at 32 bytes, so creators write ">" and "<". Show them in words.
function plainName(n) { return String(n).replace(/ *>= */g, " at or above ").replace(/ *<= */g, " at or below ").replace(/ *> */g, " above ").replace(/ *< */g, " below ").replace(/ *@ */g, " at ").replace(/  +/g, " ").trim(); }
function fact(label, value, note) { return '<div class="fact"><span>' + esc(label) + "</span><b>" + value + "</b>" + (note ? "<small>" + note + "</small>" : "") + "</div>"; }

function perpHtml(d) {
  const a = d.assessment, pm = d.hedges.pmAmm, poly = d.hedges.polymarket;
  const top = Math.ceil(a.safeTopUpUsdc);
  return '<p class="tag-l">' + esc(a.asset) + " " + esc(a.side) + " " + a.leverage + "x, $" + esc(a.collateralUsdc) + " collateral, $" + Math.round(a.sizeUsd).toLocaleString("en-US") + " size on Jupiter Perps</p>" +
    '<p class="verdict ' + esc(d.verdict) + '">' + esc(d.headline) + "</p>" +
    '<ul class="why2">' + a.reasons.map((r) => "<li>" + esc(r) + "</li>").join("") + "</ul>" +
    '<div class="facts">' +
      fact("Jupiter live price", px(a.entryPrice), "guard " + (d.oracle.guardPassed ? '<span class="ok-l">passed</span>' : '<span class="bad-l">failed</span>')) +
      fact("Liq creep now → 72h", px(a.liqPrice.now) + " &rarr; " + px(a.liqPrice.h72), pct(a.distanceToLiqPct.now) + " &rarr; " + pct(a.distanceToLiqPct.h72) + " away") +
      fact("Buffer vs 24h range", pct(a.distanceToLiqPct.h72) + " / " + pct(a.range24hPct), "needs " + pct(1.5 * a.range24hPct) + " (1.5x swing), touch odds 72h " + pct(a.touchProbability.h72, 1)) +
      fact("Safe top-up", top > 0 ? "$" + top.toLocaleString("en-US") : "None needed", "clears 1.5x swing at 72h") +
      fact("Safe leverage cap", a.safeLeverageCap + "x", "at this collateral") +
      fact("24h break-even", px(a.allInBreakEven24h), "fees + 24h borrow") +
    "</div>" +
    '<div class="hedge"><h4>Predict pm-AMM tail hedge</h4>' +
      'Binary "' + esc(pm.marketName) + '" seeded at ' + (pm.seedPriceBps / 100).toFixed(1) + "%" + (pm.seedPriceBps <= 500 && a.touchProbability.h72 < 0.05 ? " (the pm-AMM floor; Foresyte's raw 72h odds are " + pct(a.touchProbability.h72, 1) + ")" : pm.seedPriceBps >= 9500 && a.touchProbability.h72 > 0.95 ? " (the pm-AMM ceiling; Foresyte's raw 72h odds are " + pct(a.touchProbability.h72, 1) + ")" : " (Foresyte's 72h liquidation odds)") + ". $" + esc(pm.amountInUsdc) + " buys " + pm.sharesOut.toFixed(2) + " YES, pays " + pm.payoutMultiple.toFixed(2) + "x if the level is hit." + (pm.fullCover && pm.fullCover.reachable ? " <b>Full cover:</b> $" + pm.fullCover.costUsdc.toFixed(2) + " buys " + Math.round(pm.fullCover.sharesOut) + " YES, enough to pay back your $" + esc(a.collateralUsdc) + " collateral if you are liquidated (" + pct(pm.fullCover.costPctOfCover, 1) + " of it" + (pm.fullCover.costPctOfCover > 0.5 ? ", so insuring this trade costs more than half of what it risks" : "") + ")." : "") + " 2% fee included, L<sub>eff</sub> = L<sub>0</sub>&radic;(T&minus;t)" +
      '<div class="acts"><button class="pill ghost small" type="button" data-pm>Find a live pm-AMM market on Devnet</button></div><div data-pmout></div></div>' +
    '<div class="hedge"><h4>Polymarket hedge, live CLOB book</h4>' +
      (poly ? '<a href="' + esc(poly.link) + '" target="_blank" rel="noopener">' + esc(poly.question) + "</a><br>$" + esc(poly.stakeUsdc) + " on " + esc(poly.outcome) + " fills at " + Number(poly.fillPrice).toFixed(3) + (poly.slippagePct != null ? " (" + pct(poly.slippagePct, 1) + " slippage)" : "") + ", pays " + poly.payoutMultiple.toFixed(2) + "x if hit" + (poly.filled ? "" : ". The book can't take the whole amount")
        : "No liquid Polymarket price-barrier market matches this level right now, so none is shown") + "</div>" +
    '<div class="hedge"><h4>SPL margin guard</h4>Let your own keeper or agent wallet move up to <b>$' + Math.max(top, 10) + "</b> USDC, nothing more. Revoke any time, on-chain." +
      '<div class="acts"><select data-net aria-label="Network"><option value="mainnet">Mainnet USDC</option><option value="devnet">Devnet test USDC</option></select><input data-delegate placeholder="Delegate wallet" aria-label="Delegate wallet"><button class="pill blue small" type="button" data-guard="' + Math.max(top, 10) + '">Sign SPL margin guard</button><button class="pill ghost small" type="button" data-revoke>1-tap SPL Revoke</button><button class="pill ghost small" type="button" data-inspect>Inspect bytes, no wallet</button></div><div data-guardout></div></div>' +
    '<div class="hedge"><h4>Agent watchlist</h4>Foresyte checks the wallet every 5 minutes and pings your webhook if a position gets close to liquidation' +
      '<div class="acts"><input data-watchwallet placeholder="Solana wallet (or connect)" aria-label="Wallet to watch"><input data-watchhook placeholder="https webhook (optional)" aria-label="Webhook URL"><button class="pill ghost small" type="button" data-watch>Arm alert</button></div><div data-watchout></div></div>' +
    '<p class="meta">Live from ' + esc(d.source.jupiter) + ", price guard: " + esc(d.oracle.reason) + "<br>Checked " + new Date(d.checkedAt).toLocaleTimeString() + ". Not financial advice</p>";
}

async function api(path, body) {
  const res = await fetch(path, body ? { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) } : { headers: { accept: "application/json" } });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || "Request failed (" + res.status + ")");
  return d;
}

// Actions that need a signature open the wallet picker when nothing is connected yet.
async function ensureWallet() {
  if (wallet) return wallet;
  openPicker();
  throw new Error("Choose a wallet in the menu at the top, then tap again");
}
function showWallet() {
  const b = $("wallet"); b.classList.add("on"); b.querySelector("span").textContent = wallet.name + " " + wallet.publicKey.slice(0, 4) + "…" + wallet.publicKey.slice(-4);
}

function inspector(g) {
  const show = (t) => t.kind + "  opcode " + t.opcode + "  program " + t.programId + "\\ndata " + t.dataHex + "\\n" + t.accounts.map((a) => "  " + a.name + ": " + a.pubkey + (a.signer ? " (signer)" : "") + (a.writable ? " (writable)" : "")).join("\\n") + "\\nwire size " + t.wireSizeBytes + " / " + t.maxTxBytes + " bytes";
  return '<details class="inspect"><summary>Inspect raw Solana instructions</summary><pre>cap ' + esc(g.capUsdc) + " USDC = " + esc(g.capRawUnits) + " raw units (6 decimals)\\nyour USDC account " + esc(g.ownerUsdcAta) + "\\n\\n" + esc(show(g.approve)) + "\\n\\n" + esc(show(g.revoke)) + "</pre></details>";
}

function wirePerp(el, d) {
  const a = d.assessment;
  el.querySelector("[data-guard]").addEventListener("click", async (e) => {
    const out = el.querySelector("[data-guardout]"), btn = e.currentTarget;
    btn.disabled = true;
    try {
      const w = await ensureWallet();
      const delegate = el.querySelector("[data-delegate]").value.trim();
      const net = el.querySelector("[data-net]").value;
      const g = await api("/api/perp-guard-tx", { owner: w.publicKey, delegate, capUsdc: Number(btn.dataset.guard), network: net });
      out.innerHTML = inspector(g) + '<p class="meta">Approve your wallet prompt to sign' + (net === "devnet" ? " (set your wallet to Devnet)" : "") + "</p>";
      const sig = await window.FsWallet.signAndSend(g.approve.txBase64, net === "devnet" ? DEVNET_RPC : MAINNET_RPC);
      out.innerHTML = inspector(g) + '<p class="meta ok-l">Signed. <a href="https://solscan.io/tx/' + esc(sig) + (net === "devnet" ? "?cluster=devnet" : "") + '" target="_blank" rel="noopener">View on Solscan</a></p>';
    } catch (err) { out.innerHTML += '<p class="err">' + esc(err.message) + "</p>"; }
    btn.disabled = false;
  });
  el.querySelector("[data-inspect]").addEventListener("click", async (e) => {
    const out = el.querySelector("[data-guardout]"), btn = e.currentTarget;
    btn.disabled = true;
    try {
      const delegate = el.querySelector("[data-delegate]").value.trim();
      const g = await api("/api/perp-guard-tx", { inspect: true, owner: wallet ? wallet.publicKey : "", delegate, capUsdc: Number(el.querySelector("[data-guard]").dataset.guard), network: el.querySelector("[data-net]").value });
      out.innerHTML = inspector(g).replace("<details", "<details open") + '<p class="meta">Unsigned transactions built on a live blockhash' + (wallet ? "" : ", with random addresses standing in for your wallet and the delegate") + "</p>";
    } catch (err) { out.innerHTML = '<p class="err">' + esc(err.message) + "</p>"; }
    btn.disabled = false;
  });
  el.querySelector("[data-revoke]").addEventListener("click", async (e) => {
    const out = el.querySelector("[data-guardout]"), btn = e.currentTarget;
    btn.disabled = true;
    try {
      const w = await ensureWallet();
      const delegate = el.querySelector("[data-delegate]").value.trim() || "11111111111111111111111111111112";
      const net = el.querySelector("[data-net]").value;
      const g = await api("/api/perp-guard-tx", { owner: w.publicKey, delegate, capUsdc: 1, network: net });
      const sig = await window.FsWallet.signAndSend(g.revoke.txBase64, net === "devnet" ? DEVNET_RPC : MAINNET_RPC);
      out.innerHTML = '<p class="meta ok-l">Revoked. <a href="https://solscan.io/tx/' + esc(sig) + (net === "devnet" ? "?cluster=devnet" : "") + '" target="_blank" rel="noopener">View on Solscan</a></p>';
    } catch (err) { out.innerHTML = '<p class="err">' + esc(err.message) + "</p>"; }
    btn.disabled = false;
  });
  el.querySelector("[data-watch]").addEventListener("click", async (e) => {
    const out = el.querySelector("[data-watchout]");
    try {
      const typed = el.querySelector("[data-watchwallet]").value.trim();
      const addr = typed || (wallet ? wallet.publicKey : "");
      if (!addr) throw new Error("Paste a Solana wallet address or connect a wallet");
      const hook = el.querySelector("[data-watchhook]").value.trim();
      const r = await api("/api/watch", { wallet: addr, minBufferPct: Math.max(2, Math.round(a.range24hPct * 100)), webhookUrl: hook || undefined });
      out.innerHTML = '<p class="meta ok-l">Watch armed for ' + esc(addr.slice(0, 4) + "…" + addr.slice(-4)) + " at a " + r.minBufferPct + "% buffer floor.</p><p class=\\"meta\\">" + esc(r.note) + "<br><code>" + esc(r.checkUrl) + "</code></p>";
    } catch (err) { out.innerHTML = '<p class="err">' + esc(err.message) + "</p>"; }
  });
  el.querySelector("[data-pm]").addEventListener("click", async (e) => {
    const out = el.querySelector("[data-pmout]"), btn = e.currentTarget;
    btn.disabled = true;
    try {
      const m = await api("/api/pm-amm/markets");
      if (!m.markets.length) { out.innerHTML = '<p class="meta">' + esc(m.note || "No open pm-AMM markets on Devnet right now") + "</p>"; return; }
      const want = a.side === "LONG" ? "below" : "above";
      const strikeOf = (x) => { const mm = plainName(x.name).replace(/,/g, "").match(/[$]?([0-9]+[.]?[0-9]*)/); return mm ? Number(mm[1]) : NaN; };
      const score = (x) => { const n = plainName(x.name).toLowerCase(); return (n.toUpperCase().includes(a.asset) ? 4 : 0) + (n.includes(want) ? 2 : 0); };
      const gap = (x) => { const k = strikeOf(x); return isFinite(k) ? Math.abs(k - a.hedgeStrike) / a.hedgeStrike : 9; };
      m.markets.sort((x, y) => (y.featured ? 1 : 0) - (x.featured ? 1 : 0) || score(y) - score(x) || gap(x) - gap(y));
      out.innerHTML = '<div class="acts">' + m.markets.slice(0, 6).map((x) => '<button class="pill ghost small" type="button" data-mk="' + esc(x.pubkey) + '">' + (x.featured ? "Foresyte hedge: " : "") + esc(plainName(x.name)) + " &middot; YES " + pct(x.priceYes, 0) + "</button>").join("") + '</div><p class="meta">Tap one to buy $5 YES on Devnet with your wallet</p>';
      out.querySelectorAll("[data-mk]").forEach((b) => b.addEventListener("click", async () => {
        try {
          const w = await ensureWallet();
          const t = await api("/api/pm-amm/build-swap", { user: w.publicKey, market: b.dataset.mk, side: "yes", amountUsdc: 5 });
          const sig = await window.FsWallet.signAndSend(t.txBase64, DEVNET_RPC);
          out.innerHTML += '<p class="meta ok-l">Swap sent (' + t.wireSizeBytes + " bytes, min out " + esc(t.quote.minOutputRaw) + '). <a href="https://solscan.io/tx/' + esc(sig) + '?cluster=devnet" target="_blank" rel="noopener">View on Solscan</a></p>';
        } catch (err) { out.innerHTML += '<p class="err">' + esc(err.message) + " (switch your wallet to Devnet and hold Devnet USDC)</p>"; }
      }));
    } catch (err) { out.innerHTML = '<p class="err">' + esc(err.message) + "</p>"; }
    btn.disabled = false;
  });
}

async function runPerp(p) {
  const wait = typing();
  $("go").disabled = true;
  try {
    const d = await api("/api/perp-check?" + new URLSearchParams({ asset: p.asset, side: p.side, collateral: String(p.collateral), leverage: String(p.leverage) }));
    wait.className = "msg bot"; wait.innerHTML = perpHtml(d); wirePerp(wait, d);
    log.scrollTop = wait.closest(".line").offsetTop - log.offsetTop - 8;
  } catch (err) { showError({ error: err.message }, wait); log.scrollTop = log.scrollHeight; }
  $("go").disabled = false;
}

async function runWallet(addr) {
  const wait = typing();
  try {
    const d = await api("/api/perp-wallet/" + encodeURIComponent(addr));
    wait.className = "msg bot";
    wait.innerHTML = d.rows.length === 0
      ? "<p>No open Jupiter Perps positions for <code>" + esc(addr.slice(0, 4) + "…" + addr.slice(-4)) + "</code></p><p class=\\"next\\">Try a trade instead, like SOL 25x long $500</p>"
      : '<p class="tag-l">' + d.count + " open Jupiter Perps position" + (d.count === 1 ? "" : "s") + "</p>" +
        '<p class="verdict ' + (d.alerts ? "TRAP" : "ALLOW") + '">' + (d.alerts ? d.alerts + " need attention." : "All clear of today's swing.") + "</p>" +
        '<div class="facts">' + d.rows.map((r) => fact(r.position.asset + " " + r.position.side + " " + r.position.leverage.toFixed(1) + "x", pct(r.distanceToLiqPct) + " to liq", (r.alert ? '<span class="bad-l">ALERT</span> ' : "") + "72h " + pct(r.distanceAfter72hPct) + ", swing " + pct(r.range24hPct) + (r.safeTopUpUsdc > 0 ? ", top up $" + Math.ceil(r.safeTopUpUsdc) : "") + (r.stopLossFirst ? ", stop-loss at $" + esc(r.position.stopLossPrice) + " fires first" : ""))).join("") + "</div>" +
        '<p class="meta">Checked ' + new Date(d.checkedAt).toLocaleTimeString() + " against live Jupiter Perps</p>";
  } catch (err) { showError({ error: err.message }, wait); }
  log.scrollTop = log.scrollHeight;
}

// Not connected: the button opens a wallet picker. Connected: it opens a menu with Disconnect. Nothing goes to the chat.
const menu = $("wallet-menu"), picker = $("wallet-pick");
function closeMenus() { menu.hidden = true; picker.hidden = true; $("wallet").setAttribute("aria-expanded", "false"); }
function openPicker() {
  const list = window.FsWallet?.list ? window.FsWallet.list() : [];
  $("wallet-list").innerHTML = list.length ? list.map((w) => w.detected
    ? '<button type="button" role="menuitem" class="wm-row" data-wid="' + esc(w.id) + '"><span>' + esc(w.name) + '</span><small>Detected</small></button>'
    : '<a role="menuitem" class="wm-row" href="' + esc(w.url) + '" target="_blank" rel="noopener" style="all:unset;cursor:pointer;padding:11px 12px;border-radius:10px;font:600 14px/1 Montserrat,sans-serif;color:#fff;display:flex;justify-content:space-between;box-sizing:border-box;width:100%"><span>' + esc(w.name) + '</span><small class="no">Install</small></a>').join("")
    : '<p class="wm-h">Wallet script is still loading, try again</p>';
  $("wallet-list").querySelectorAll("[data-wid]").forEach((b) => b.addEventListener("click", async () => {
    closeMenus();
    try { wallet = await window.FsWallet.connect(b.dataset.wid); showWallet(); }
    catch (err) { add("bot", '<p class="err">' + esc(err.message) + "</p>"); }
  }));
  menu.hidden = true; picker.hidden = false; $("wallet").setAttribute("aria-expanded", "true");
}
function showDisconnected() {
  const b = $("wallet"); b.classList.remove("on");
  b.querySelector("span").textContent = "Connect wallet";
}
$("wallet").addEventListener("click", (e) => {
  e.stopPropagation();
  if (!menu.hidden || !picker.hidden) { closeMenus(); return; }
  if (wallet) { menu.hidden = false; $("wallet").setAttribute("aria-expanded", "true"); }
  else openPicker();
});
menu.querySelector("[data-wout]").addEventListener("click", async () => {
  closeMenus();
  wallet = null; showDisconnected();
  await window.FsWallet.disconnect();
});
menu.querySelector("[data-wcopy]").addEventListener("click", (e) => {
  const btn = e.currentTarget;
  copy(wallet.publicKey, btn);
  setTimeout(() => { closeMenus(); btn.textContent = "Copy address"; }, 700);
});
menu.querySelector("[data-wscan]").addEventListener("click", () => { closeMenus(); add("me", "Scan my Jupiter positions"); runWallet(wallet.publicKey); });
document.addEventListener("click", (e) => { if (!e.target.closest(".wallet-wrap")) closeMenus(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenus(); });
// After a reload, quietly restore the wallet used last if it already trusts this site
addEventListener("load", () => setTimeout(async () => {
  if (wallet || !window.FsWallet?.reconnect) return;
  const w = await window.FsWallet.reconnect();
  if (w) { wallet = w; showWallet(); }
}, 300));
document.querySelectorAll("[data-send]").forEach((b) => b.addEventListener("click", () => { $("q").value = b.dataset.send; $("check").requestSubmit(); }));

document.querySelectorAll("[data-fill]").forEach((b) => b.addEventListener("click", () => {
  $("q").value = b.dataset.fill; $("q").focus();
}));
$("q").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("check").requestSubmit(); }
});
$("q").addEventListener("input", (e) => { const t = e.currentTarget; t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 160) + "px"; t.style.overflowY = t.scrollHeight > 160 ? "auto" : "hidden"; });

async function deepScanCode(btn) {
  const f = last?.input || fields();
  btn.disabled = true;
  add("me", "Unlock the Full Audit");
  const wait = typing();
  try {
    const res = await fetch("/api/code", { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ market: f.market, outcome: last?.outcome || f.outcome || undefined, stake: Number(f.stake) }) });
    const d = await res.json();
    if (!res.ok) { showError(d, wait); return; }
    const prompts = d.prompts || { Solana: d.prompt };
    const chains = Object.keys(prompts);
    let prompt = prompts[chains[0]];
    wait.className = "msg bot";
    wait.innerHTML =
      "<p>Here's your Full Audit code</p>" +
      '<p class="code-big">' + esc(d.code) + "</p>" +
      '<ol class="paysteps"><li>Copy the prompt</li><li>Paste it in your AI chat with PayBox connected (ChatGPT, Claude or Grok)</li><li>Approve ' + esc(d.price) + ' in PayBox</li><li>Back in the chat, say <b>done</b> and the Full Audit comes back</li></ol>' +
      (chains.length > 1 ? '<div class="chain" role="group" aria-label="Pay with"><span>Pay USDC on</span>' + chains.map((c, i) => '<button type="button" data-chain="' + esc(c) + '" aria-pressed="' + (i === 0) + '">' + esc(c) + "</button>").join("") + "</div>" : "") +
      '<div class="prompt"><output>' + esc(prompt) + '</output><button class="pill blue small" type="button">Copy prompt</button></div>' +
      '<div class="paybox"><a class="pill blue small" href="https://app.paybox.sh" target="_blank" rel="noopener">Open PayBox&#8202;${ARROW_OUT}</a><a class="newpb" href="https://paybox.sh" target="_blank" rel="noopener">New to PayBox? Set it up&#8202;${ARROW_OUT}</a></div>' +
      '<p class="meta">Code works for 24 hours<br>Agents with their own x402 wallet can pay directly at ' + esc(d.payUrl) + "</p>";
    wait.querySelector(".prompt button").addEventListener("click", (e) => copy(prompt, e.currentTarget));
    wait.querySelectorAll("[data-chain]").forEach((b) => b.addEventListener("click", () => {
      prompt = prompts[b.dataset.chain];
      wait.querySelector(".prompt output").textContent = prompt;
      wait.querySelectorAll("[data-chain]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    }));
    log.scrollTop = log.scrollHeight;
  } catch { showError({ error: "Couldn't make a code, try again" }, wait); }
  finally { btn.disabled = false; }
}

document.querySelectorAll("[data-copy]").forEach((b) => b.addEventListener("click", () => copy($(b.dataset.copy).textContent, b)));

function ago(t) { const s = Math.max(0, (Date.now() - Date.parse(t)) / 1000); return s < 60 ? Math.round(s) + "s ago" : s < 3600 ? Math.round(s / 60) + " min ago" : Math.round(s / 3600) + " h ago"; }
function loadFeed() {
  fetch("/api/feed", { headers: { accept: "application/json" } }).then((r) => r.json()).then((d) => {
    if (!d.items?.length) return;
    $("feed").innerHTML = d.items.slice(0, 8).map((i) =>
      '<div class="row"><b><span class="verdict ' + esc(i.verdict) + '" style="font-size:inherit">' + esc(i.verdict) + "</span> " + esc(i.asset) + " " + esc(i.side) + " " + esc(i.leverage) + "x, $" + esc(i.collateralUsdc) + "</b>" +
      '<span class="meta-row">' + esc(i.headline) + " Price " + px(i.price) + ", buffer after 72h " + pct(i.distance72hPct) + " vs swing " + pct(i.range24hPct) + (i.guardPassed ? "" : ", price guard failed") + " &middot; " + (i.source === "self-check" ? "server self-check" : i.source === "paid" ? "paid agent call" : "visitor") + ", " + ago(i.at) + "</span></div>").join("");
  }).catch(() => {});
}
loadFeed(); setInterval(loadFeed, 60_000);

fetch("/api/lifecycle-devnet", { headers: { accept: "application/json" } }).then((r) => r.json()).then((d) => {
  if (!d.receipts?.length) return;
  $("lifecycle").innerHTML = d.receipts.map((r) =>
    '<div class="row"><b>' + esc(r.step) + "</b>" + '<span class="meta-row">' + esc(r.detail) + "</span>" +
    (r.explorer ? '<a href="' + esc(r.explorer) + '" target="_blank" rel="noopener">View on Solana Explorer (Devnet)&#8202;${ARROW_OUT}</a>' : "") + "</div>").join("") +
    '<p class="meta" style="margin-top:10px">Market <code>' + esc(d.market) + "</code>, settled " + esc(new Date(d.at).toLocaleString()) + ". Settlement needs Binance and Coinbase candles to agree; if they disagree Foresyte refuses to resolve</p>";
}).catch(() => {});

fetch("/api/proof-devnet", { headers: { accept: "application/json" } }).then((r) => r.json()).then((d) => {
  if (!d.receipts?.length) return;
  $("receipts").innerHTML = d.receipts.map((r) =>
    '<div class="row"><b>' + esc(r.step) + "</b>" +
    '<span class="meta-row">' + esc(r.result) + (r.bytes ? " &middot; " + r.bytes + " / 1232 bytes" : "") + "</span>" +
    (r.explorer ? '<a href="' + esc(r.explorer) + '" target="_blank" rel="noopener">View on Solana Explorer (Devnet)&#8202;${ARROW_OUT}</a>' : "") + "</div>").join("") +
    '<p class="meta" style="margin-top:10px">Recorded ' + esc(new Date(d.at).toLocaleString()) + " by <code>npm run prove</code>. Step 4 is a refusal: the token program rejected the revoked delegate</p>";
}).catch(() => {});

fetch("/api/proof", { headers: { accept: "application/json" } }).then((r) => r.json()).then((d) => {
  if (!d.scans?.length) return;
  $("paid-count").textContent = d.paidScans ?? d.scans.length;
  $("wallet-count").textContent = d.wallets ?? 0;
  const short = (a) => a && a.length > 12 ? a.slice(0, 4) + "…" + a.slice(-4) : (a || "unknown wallet");
  const net = (n) => String(n || "").startsWith("eip155:") ? "Base" : "Solana";
  $("ledger").innerHTML = d.scans.slice(0, 12).map((s) =>
    '<div class="row"><b>' + esc(s.market) + "</b>" +
    '<span class="meta-row"><span class="num">' + esc(short(s.payer)) + "</span> paid on " + net(s.network) + " " + new Date(s.at).toLocaleString() + ", verdict: " + esc(s.verdict) + "</span>" +
    (s.explorer ? '<a href="' + esc(s.explorer) + '">View payment on ' + (net(s.network) === "Base" ? "BaseScan" : "Solscan") + '&#8202;${ARROW_OUT}</a>' : "") + "</div>").join("");
}).catch(() => {});
</script>
</body>
</html>`;
}
