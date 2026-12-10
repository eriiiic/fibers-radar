// Shared admin kit: the stylesheet and the page script of every admin (see README.md).
// Do not edit a copy of this file in a site's repo: change it in eriiiic/dashboard admin-kit/ and sync it.

import { trendClient } from './trend-client.js';

/** The admin stylesheet: one design for every site (tokens on :root). */
export const CSS = `
:root{color-scheme:light;--ink:#10233a;--ink-2:#34485e;--muted:#576879;--line:#dfe5eb;--line-2:#c9d2db;--grid:#e9eef2;--bg:#edf1f4;--card:#fff;--field:#fff;--head:#f6f8fa;--hover:#f1f4f7;--chip:#e3e9ee;--sunk:#f3f5f7;--navy:#10233a;--tip:#10233a;--tip-ink:#fff;--on-blue:#fff;--blue:#1f4fd8;--blue-d:#173fb0;--blue-50:#edf2fe;--blue-100:#d9e3fc;--green:#11695f;--green-50:#e3f2ef;--green-b:#b5dbd3;--amber:#8a5e0f;--amber-50:#f8efdc;--amber-b:#e6cf9c;--red:#b42318;--red-50:#fbe9e7;--red-b:#f0c0ba;--violet:#5b4bc4;--violet-50:#f1effd;--side:248px;--r:8px;--serif:Newsreader,Georgia,"Times New Roman",serif;--sans:"Schibsted Grotesk",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
:root[data-theme=dark]{color-scheme:dark;--ink:#e4ebf2;--ink-2:#bfccd8;--muted:#8a9bad;--line:#24364a;--line-2:#34495f;--grid:#1b2b3c;--bg:#0c1622;--card:#121f2e;--field:#0f1a27;--head:#152434;--hover:#182a3c;--chip:#1c2e41;--sunk:#101c29;--navy:#e4ebf2;--tip:#e4ebf2;--tip-ink:#10233a;--on-blue:#0c1622;--blue:#86a8ff;--blue-d:#a9c1ff;--blue-50:rgba(134,168,255,.12);--blue-100:rgba(134,168,255,.28);--green:#5cc8b0;--green-50:rgba(92,200,176,.12);--green-b:rgba(92,200,176,.35);--amber:#e3b05a;--amber-50:rgba(227,176,90,.12);--amber-b:rgba(227,176,90,.35);--red:#f2867b;--red-50:rgba(242,134,123,.12);--red-b:rgba(242,134,123,.35);--violet:#b3a8ff;--violet-50:rgba(179,168,255,.12)}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;font:14.5px/1.5 var(--sans);color:var(--ink);background:var(--bg)}
a{color:var(--blue);text-decoration:none} a:hover{text-decoration:underline}
h1,h2,h3{margin:0;font-weight:600;letter-spacing:-.01em}
h1{font:500 27px/1.2 var(--serif);letter-spacing:-.005em} h2{font-size:15px} h3{font-size:13.5px;font-weight:600;letter-spacing:0;color:var(--ink-2);margin:22px 0 10px}
p{margin:0 0 10px} .muted{color:var(--muted);font-size:13px} .small{font-size:12px}
.app{display:flex;min-height:100vh}
.side{position:fixed;inset:0 auto 0 0;width:var(--side);background:var(--card);border-right:1px solid var(--line);display:flex;flex-direction:column;z-index:30}
.brand{padding:18px 20px 14px;border-bottom:1px solid var(--line)} .brand a{display:flex;align-items:baseline;gap:8px;color:var(--navy);text-decoration:none}
.logo{font:500 21px var(--serif)} .tag{font-size:11.5px;font-weight:500;color:var(--muted);border:1px solid var(--line-2);border-radius:4px;padding:0 5px}
.nav{flex:1;overflow-y:auto;padding:10px 10px 16px}
.nav-g{margin-top:8px} .nav-t{font-size:12px;font-weight:600;color:var(--muted);padding:10px 10px 4px}
.nav a,.side-f a{display:flex;align-items:center;gap:10px;padding:7px 10px;border-radius:7px;color:var(--ink-2);font-weight:500;text-decoration:none}
.nav a:hover,.side-f a:hover{background:var(--hover);color:var(--ink)}
.nav a.on{background:var(--blue-50);color:var(--blue)} .nav a.on .ic{color:var(--blue)}
.ic{width:17px;height:17px;flex:none;color:var(--muted)}
.badge{margin-left:auto;font-size:11px;font-weight:600;border-radius:999px;padding:0 7px;line-height:18px} .badge.warn{background:var(--amber);color:var(--card)} .badge.bad{background:var(--red);color:var(--card)} .badge.info{background:var(--blue-100);color:var(--blue)}
.side-f{padding:10px;border-top:1px solid var(--line)}
.shell{flex:1;margin-left:var(--side);min-width:0}
.bar{position:sticky;top:0;z-index:20;background:color-mix(in srgb,var(--bg) 92%,transparent);backdrop-filter:saturate(1.4) blur(8px);border-bottom:1px solid var(--line);display:flex;align-items:center;gap:16px;padding:14px 28px}
.ttl{flex:1;min-width:0} .ttl .muted{margin:2px 0 0} .crumbs{font-size:12px;color:var(--muted);margin-bottom:2px} .crumbs a{color:var(--muted)}
.ctrl{display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end}
.seg{display:inline-flex;max-width:100%;overflow-x:auto;scrollbar-width:none;background:var(--chip);border-radius:8px;padding:3px} .seg::-webkit-scrollbar{display:none} .seg>*{flex:none} .seg a{padding:4px 10px;border-radius:6px;color:var(--ink-2);font-size:12.5px;font-weight:600;text-decoration:none} .seg a.on{background:var(--card);color:var(--ink);box-shadow:0 0 0 1px var(--line-2)}
.toggle{font-size:12.5px;font-weight:500;color:var(--muted);border:1px solid var(--line-2);border-radius:8px;padding:5px 10px;text-decoration:none;background:var(--field)} .toggle.on{color:var(--amber);border-color:var(--amber-b);background:var(--amber-50)}
.menu{display:none;background:none;border:0;padding:6px;cursor:pointer} .menu span{display:block;width:20px;height:2px;background:var(--ink);margin:4px 0;border-radius:2px}
.content{padding:24px 28px 72px;max-width:1240px}
.card{background:var(--card);border:1px solid var(--line);border-radius:var(--r);margin-bottom:18px}
.card-h{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;padding:16px 20px 0} .card-h p{margin:3px 0 0} .card-b{padding:14px 20px 18px} .card-b.flush{padding:12px 0 4px} .card-b.flush .tbl th:first-child,.card-b.flush .tbl td:first-child{padding-left:20px} .card-b.flush .tbl th:last-child,.card-b.flush .tbl td:last-child{padding-right:20px}
.card-b>h3:first-child{margin-top:4px}
.actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:12px} .grid.k4{grid-template-columns:repeat(auto-fill,minmax(220px,1fr))}
.cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:18px} .cols>.card{margin-bottom:0} .cols+.card,.cols+.cols{margin-top:18px}
.split{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(280px,1fr);gap:18px;align-items:start} .split>*,.cols>*{min-width:0}
.kpi{border:1px solid var(--line);border-radius:9px;padding:13px 15px;background:var(--card);display:flex;flex-direction:column;gap:2px;min-width:0}
.kpi-l{font-size:12.5px;color:var(--muted);font-weight:500} .kpi b{font:500 30px/1.15 var(--serif);letter-spacing:-.01em;font-variant-numeric:lining-nums tabular-nums} .kpi-s{font-size:12px;color:var(--muted)}
.kpi.hl{background:var(--blue-50)}
a.kpi{text-decoration:none;color:inherit} a.kpi:hover{border-color:var(--blue)}
.up{color:var(--green);font-weight:600} .down{color:var(--red);font-weight:600}
.scroll{overflow-x:auto;-webkit-overflow-scrolling:touch}
.tbl{border-collapse:collapse;width:100%;font-size:13.5px}
.tbl th,.tbl td{text-align:left;padding:9px 12px;border-bottom:1px solid var(--line);vertical-align:top}
.tbl th{font-size:12px;color:var(--muted);font-weight:600;background:var(--head);white-space:nowrap}
.tbl tbody tr:hover td{background:var(--hover)} .tbl tr:last-child td{border-bottom:0}
.tbl tr.group td{background:var(--head);font-weight:600;font-size:12.5px} .tbl tr.test td{opacity:.55} .tbl td.empty{color:var(--muted);text-align:center;padding:22px}
.tbl .sub{display:block;font-size:12px;color:var(--muted)} .tbl.mid td{vertical-align:middle}
.num{text-align:right !important;font-variant-numeric:tabular-nums} .nowrap{white-space:nowrap}
.hbar{display:inline-block;height:8px;background:var(--blue);vertical-align:middle;border-radius:4px;opacity:.85}
.legend{font-size:12px;color:var(--muted);margin:0 0 8px;display:flex;gap:16px;flex-wrap:wrap} .legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;vertical-align:-1px}
.chart{display:block;overflow:visible} .chart-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch} .chart-wrap .chart{min-width:520px}
.pill{display:inline-block;font-size:11.5px;padding:1px 8px;border-radius:999px;background:var(--chip);color:var(--ink-2);white-space:nowrap;font-weight:600;line-height:18px;vertical-align:1px}
.pill.ok{background:var(--green-50);color:var(--green)} .pill.mid{background:var(--amber-50);color:var(--amber)} .pill.bad{background:var(--red-50);color:var(--red)} .pill.info{background:var(--blue-50);color:var(--blue)}
.note{border-radius:9px;padding:11px 14px;margin:0 0 16px;font-size:13.5px;border:1px solid} .note.ok{background:var(--green-50);border-color:var(--green-b)} .note.warn{background:var(--amber-50);border-color:var(--amber-b)} .note.info{background:var(--blue-50);border-color:var(--blue-100)} .note.bad{background:var(--red-50);border-color:var(--red-b)}
.card .note:last-child{margin-bottom:0}
.btn,button{font:inherit;font-size:13.5px;font-weight:500;display:inline-flex;align-items:center;gap:6px;padding:7px 13px;border:1px solid var(--line-2);border-radius:8px;background:var(--field);color:var(--ink);cursor:pointer;text-decoration:none;line-height:1.3;white-space:nowrap}
.btn:hover,button:hover{border-color:var(--blue);color:var(--blue);text-decoration:none}
.btn.primary,button.primary{background:var(--blue);border-color:var(--blue);color:var(--on-blue)} .btn.primary:hover,button.primary:hover{background:var(--blue-d);color:var(--on-blue)}
.btn.danger,button.danger{color:var(--red);border-color:var(--red-b)} .btn.danger:hover,button.danger:hover{background:var(--red);border-color:var(--red);color:var(--card)}
.btn.sm,button.sm{font-size:12.5px;padding:4px 10px}
button:disabled,.btn[aria-disabled]{opacity:.45;cursor:not-allowed;border-color:var(--line-2);color:var(--muted);background:var(--sunk)}
input,select,textarea{font:inherit;font-size:13.5px;padding:7px 10px;border:1px solid var(--line-2);border-radius:8px;background:var(--field);color:var(--ink);max-width:100%}
input:focus,select:focus,textarea:focus{outline:2px solid var(--blue-100);border-color:var(--blue)}
:where(a,button,summary,[tabindex]):focus-visible{outline:2px solid var(--blue);outline-offset:2px;border-radius:4px} .seg :focus-visible,.nav a:focus-visible{outline-offset:-2px}
textarea{width:100%;min-height:280px;line-height:1.55;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;resize:vertical}
label{font-weight:500;font-size:13px} .field{display:flex;flex-direction:column;gap:5px;margin-bottom:14px} .field input[type=text],.field input[type=email],.field select{width:100%} .hint{font-size:12px;color:var(--muted);font-weight:400}
.filters{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:14px 20px;border-bottom:1px solid var(--line)} .filters input[type=search]{flex:1;min-width:200px}
.pager{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 20px 14px;border-top:1px solid var(--line)}
form.inline{display:inline} .stack>*+*{margin-top:10px}
.modes{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px}
.mode{border:1px solid var(--line);border-radius:10px;padding:14px 16px;background:var(--card);display:flex;flex-direction:column;gap:8px}
.mode.current{border:2px solid var(--blue);background:var(--blue-50);padding:13px 15px}
.mode-head{display:flex;align-items:center;gap:8px} .mode p{margin:0;font-size:13.5px;color:var(--ink-2)} .mode form{margin:auto 0 0} .mode .why{font-size:12.5px;color:var(--amber)}
.dot{width:9px;height:9px;border-radius:50%;background:var(--muted);flex:none} .dot.preview{background:#e0a030} .dot.on{background:#22a06b} .dot.bad{background:var(--red)}
.copyrow{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px} .copyrow input{flex:1;min-width:220px;font-family:ui-monospace,monospace;font-size:12.5px}
.steps{list-style:none;margin:0;padding:0;display:grid;gap:8px} .steps li{display:flex;gap:12px;align-items:flex-start;border:1px solid var(--line);border-radius:9px;padding:10px 14px}
.steps li div{display:flex;flex-direction:column} .steps .tick{flex:none;width:22px;height:22px;border-radius:50%;border:2px solid var(--line-2);color:var(--card);font-size:12px;display:grid;place-items:center;margin-top:1px}
.steps li.done .tick{background:var(--green);border-color:var(--green)} .steps li.done b{color:var(--muted);font-weight:500}
.steps li[data-next]{border-color:var(--blue);background:var(--blue-50)} .steps li[data-next] .tick{border-color:var(--blue)}
.checks{list-style:none;margin:0;padding:0} .checks li{display:flex;gap:10px;align-items:flex-start;padding:9px 0;border-bottom:1px solid var(--line)} .checks li:last-child{border-bottom:0} .checks .dot{margin-top:6px} .checks div{flex:1} .checks .muted{display:block}
.ck-line{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 14px} .how{font-size:13px} .how[open]{flex-basis:100%} .how summary{display:inline-flex;align-items:center;gap:6px;color:var(--muted);cursor:pointer;list-style:none;padding:2px 0} .how summary::-webkit-details-marker{display:none} .how summary::before{content:'';width:5px;height:5px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(-45deg);transition:transform .15s} .how[open] summary::before{transform:rotate(45deg)} .how summary:hover{color:var(--ink-2)} .how>.muted{margin-top:4px}
.pname{font-weight:500} button.copy{font-size:11px;padding:1px 7px;margin-left:4px;border-radius:5px;color:var(--muted)}
.flash{position:fixed;bottom:18px;left:50%;transform:translateX(-50%);background:var(--tip);color:var(--tip-ink);padding:8px 14px;border-radius:8px;font-size:13.5px;z-index:50}
.feed{list-style:none;margin:0;padding:0} .feed li{display:flex;gap:12px;padding:10px 20px;border-bottom:1px solid var(--line);align-items:flex-start} .feed li:last-child{border-bottom:0}
.feed .ev{flex:none;width:30px;height:30px;border-radius:8px;display:grid;place-items:center;background:var(--blue-50);color:var(--blue)} .feed .ev .ic{color:inherit;width:15px;height:15px}
.feed .ev.order{background:var(--green-50);color:var(--green)} .feed .ev.waitlist{background:var(--amber-50);color:var(--amber)} .feed .ev.email{background:var(--violet-50);color:var(--violet)}
.feed .what{flex:1;min-width:0} .feed .what b{font-weight:600} .feed time{font-size:12px;color:var(--muted);white-space:nowrap}
.dl{display:grid;grid-template-columns:140px 1fr;gap:6px 14px;margin:0} .dl dt{color:var(--muted);font-size:13px} .dl dd{margin:0;min-width:0;overflow-wrap:anywhere}
.preview-frame{width:100%;height:640px;border:1px solid var(--line);border-radius:9px;background:#f4f6f8}
.audiences{display:grid;gap:8px} .aud{display:flex;gap:12px;align-items:flex-start;border:1px solid var(--line);border-radius:9px;padding:11px 14px;cursor:pointer;font-weight:400} .aud:hover{border-color:var(--blue)} .aud input{margin-top:3px} .aud b{font-weight:600} .aud .sub{display:block;font-size:12.5px;margin-top:1px} .aud>span:nth-child(2){flex:1} .aud .count{margin-left:auto;font-weight:600;font-variant-numeric:tabular-nums} .aud:has(input:checked){border-color:var(--blue);background:var(--blue-50)} .aud.off{opacity:.55;cursor:not-allowed}
.toolbar{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px}
.danger-zone{border-color:var(--red-b)}
.form2{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:0 14px} .form2 .field input,.form2 .field select{width:100%}
textarea.ta-s{min-height:64px;font-family:inherit;font-size:13.5px}
.kitpick{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:4px 14px;margin:8px 0 10px} .kitpick label{display:flex;gap:8px;align-items:baseline;font-weight:400;padding:4px 0}
code,.mono{overflow-wrap:anywhere;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12.5px;background:var(--sunk);padding:1px 5px;border-radius:4px}
.scrim{display:none}
.tbl th.grp{background:var(--head);color:var(--ink-2);padding-top:12px}
.enq{border-bottom:1px solid var(--line)} .enq:last-child{border-bottom:0} .enq.is-new{box-shadow:inset 3px 0 0 var(--blue)}
.enq summary{display:flex;gap:10px 16px;justify-content:space-between;align-items:center;flex-wrap:wrap;padding:12px 20px;cursor:pointer;list-style:none} .enq summary::-webkit-details-marker{display:none}
.enq summary:hover{background:var(--hover)} .enq-who{min-width:0;overflow-wrap:anywhere} .enq-meta{display:flex;gap:6px;align-items:center;flex-wrap:wrap} .enq-meta time{font-size:12px;color:var(--muted);margin-left:4px;white-space:nowrap}
.enq-b{padding:0 20px 16px} .enq-msg{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--sunk);border:1px solid var(--line);border-radius:8px;padding:12px 14px;font-size:14px;line-height:1.6}
.enq-f{display:grid;gap:10px;margin-top:14px} .enq-f textarea{width:100%;min-height:0;font-family:inherit;font-size:13.5px}
/* Dashboard components: trend chart, sparklines, donut, funnel, weekdays, meters. */
.grid+.card,.grid+.cols{margin-top:18px}
.sdot{width:10px;height:10px;border-radius:3px;flex:none;margin:0 3px}
.kpi .mix{font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}
.tbl tr.total td{font-weight:600;background:var(--head)}
.site-name{display:inline-flex;align-items:center;gap:8px;font-weight:600}
.spark{display:block;width:100%;height:26px;margin-top:8px}
.ctrl-w{display:flex;flex-direction:column;align-items:flex-end;gap:4px} .upd{font-size:12px;color:var(--muted)}
.trend{position:relative}
.trend-h{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap;margin-bottom:14px}
.trend-sum{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;min-height:40px} .trend-sum b{font:500 36px/1.1 var(--serif);letter-spacing:-.01em;font-variant-numeric:tabular-nums;color:var(--navy)} .trend-sum>span{color:var(--muted)} .trend-d{font-size:13px}
.seg button{font:inherit;border:0;background:none;padding:4px 11px;border-radius:6px;color:var(--ink-2);font-size:12.5px;font-weight:600;cursor:pointer} .seg button[aria-selected=true]{background:var(--card);color:var(--ink);box-shadow:0 0 0 1px var(--line-2)} .seg button:hover{color:var(--ink)}
.trend-plot{width:100%;outline:none;border-radius:6px;touch-action:pan-y} .trend-plot:focus-visible{box-shadow:0 0 0 2px var(--blue-100)}
.trend-svg{display:block;cursor:crosshair} .trend-svg .g{stroke:var(--grid)} .trend-svg .g0{stroke:var(--line-2)} .trend-svg .ax{font-size:11px;fill:var(--muted);font-variant-numeric:tabular-nums}
.trend-svg .prev{fill:none;stroke:var(--navy);stroke-width:1.5;stroke-dasharray:4 4;opacity:.55} .trend-svg .cur{fill:var(--navy);opacity:.06;pointer-events:none}
.trend-svg .bars{transform-origin:0 100%;transform-box:fill-box}
@keyframes grow{from{transform:scaleY(0)}to{transform:scaleY(1)}}
.trend-legend{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:10px}
.lg{font-size:12.5px;padding:3px 10px 3px 8px;border-radius:999px;gap:7px} .lg i{width:9px;height:9px;border-radius:3px;display:inline-block} .lg[aria-pressed=false]{color:var(--muted);background:var(--sunk);border-style:dashed} .lg[aria-pressed=false] i{background:var(--line-2) !important}
.lg-prev{font-size:12px;color:var(--muted);display:inline-flex;align-items:center;gap:7px;margin-left:6px} .lg-prev::before{content:"";width:18px;border-top:1.5px dashed var(--navy);opacity:.6}
.trend-tip{position:absolute;z-index:5;min-width:190px;background:var(--tip);color:var(--tip-ink);border-radius:9px;padding:9px 12px;font-size:12.5px;pointer-events:none;box-shadow:0 8px 24px rgba(7,26,51,.25)}
.trend-tip ul{list-style:none;margin:6px 0;padding:0} .trend-tip li,.trend-tip .tt-t,.trend-tip .tt-p{display:flex;align-items:center;gap:7px} .trend-tip b{margin-left:auto;padding-left:14px;font-variant-numeric:tabular-nums} .trend-tip i{width:8px;height:8px;border-radius:2px}
.trend-tip .tt-h{font-weight:600;opacity:.8} .trend-tip .tt-t{border-top:1px solid color-mix(in srgb,var(--tip-ink) 20%,transparent);padding-top:5px;margin-top:4px;font-weight:600} .trend-tip .tt-p{opacity:.65}
.donut{display:flex;gap:22px;align-items:center;flex-wrap:wrap} .donut svg{flex:none} .donut .d-c{font:500 18px var(--serif);fill:var(--navy)} .donut .d-s{font-size:10.5px;fill:var(--muted)}
.donut ul{list-style:none;margin:0;padding:0;flex:1;min-width:180px} .donut li{display:grid;grid-template-columns:12px 1fr auto;gap:2px 9px;align-items:baseline;padding:6px 0;border-bottom:1px solid var(--line)} .donut li:last-child{border-bottom:0}
.donut li i{width:10px;height:10px;border-radius:3px} .donut li b{font-variant-numeric:tabular-nums} .donut li .muted{grid-column:2/4;font-size:12px}
.bar-cell{display:flex;align-items:center;gap:8px;justify-content:flex-end} .meter{display:inline-block;width:64px;height:6px;border-radius:3px;background:var(--grid);overflow:hidden;flex:none} .meter i{display:block;height:100%;border-radius:3px}
.econ td b{font-weight:600}
.wk{display:grid;grid-template-columns:repeat(7,1fr);gap:8px;align-items:end;height:150px}
.wk-d{display:flex;flex-direction:column;align-items:center;gap:5px;height:100%} .wk-b{flex:1;width:100%;max-width:38px;display:flex;align-items:flex-end;background:var(--grid);border-radius:5px;overflow:hidden} .wk-b i{width:100%;border-radius:5px 5px 0 0;opacity:.45}
.wk-d.best .wk-b i{opacity:1} .wk-v{font-size:11.5px;color:var(--muted);font-variant-numeric:tabular-nums} .wk-n{font-size:12px;color:var(--ink-2);font-weight:500} .wk-d.best .wk-n{font-weight:700;color:var(--ink)}
.funnel{display:grid;gap:8px} .fn{display:grid;grid-template-columns:72px 1fr 64px 44px;align-items:center;gap:10px} .fn-l{font-size:13px;color:var(--ink-2)} .fn b{text-align:right;font-variant-numeric:tabular-nums} .fn .muted{text-align:right}
.fn-b{height:14px;background:var(--grid);border-radius:4px;overflow:hidden} .fn-b i{display:block;height:100%;border-radius:4px}
/* KPI band: one ruled strip instead of separate boxes. */
.grid{display:flex;flex-wrap:wrap;gap:0;background:var(--card);border:1px solid var(--line);border-radius:var(--r);overflow:hidden} .grid>*{flex:1 1 165px;min-width:0} .grid.k4>*{flex-basis:220px}
.grid>.kpi{border:0;border-radius:0;box-shadow:1px 0 0 var(--line),0 1px 0 var(--line);padding:15px 18px}
a.kpi:hover{background:var(--hover)}
/* Needs you: the open items, at the top of an overview. */
.needs{background:var(--card);border:1px solid var(--line);border-radius:var(--r);margin-bottom:18px;display:grid;grid-template-columns:200px 1fr}
.needs h2{font:500 20px/1.25 var(--serif);padding:16px 18px;border-right:1px solid var(--line);margin:0}
.needs h2 small{display:block;font:13px var(--sans);color:var(--muted);margin-top:4px}
.needs ul{list-style:none;margin:0;padding:4px 0}
.needs li{display:grid;grid-template-columns:48px 1fr auto;gap:12px;align-items:baseline;padding:9px 18px;border-bottom:1px solid var(--grid)}
.needs li:last-child{border-bottom:0}
.needs li>b{font:500 22px var(--serif);color:var(--amber);text-align:right;font-variant-numeric:lining-nums tabular-nums}
.needs li.bad>b{color:var(--red)} .needs li span b{font-weight:600;color:var(--ink)} .needs li span{color:var(--ink-2)} .needs li a{font-weight:500;white-space:nowrap}
.needs.clear{align-items:center} .needs.clear p{margin:0;padding:16px 18px;color:var(--muted)}
/* Light and dark switch (light unless the viewer picks dark). */
.theme{background:none;border:1px solid var(--line-2);padding:6px 7px;border-radius:8px;color:var(--ink-2);line-height:0} .theme svg{width:16px;height:16px} .theme .moon,:root[data-theme=dark] .theme .sun{display:none} :root[data-theme=dark] .theme .moon{display:inline}
/* Insight blocks: heatmap and cohort table. */
.heat{display:grid;grid-template-columns:36px repeat(24,minmax(0,1fr));gap:2px;font-size:11px;color:var(--muted)} .heat i{display:block;aspect-ratio:1;border-radius:2px;background:var(--grid)} .heat span{align-self:center} .heat .hh{text-align:center}
.coh td{text-align:right;font-variant-numeric:tabular-nums} .coh td:first-child{text-align:left}
.kpi.bad b{color:var(--red)} .gaps{margin:0;padding-left:18px;color:var(--ink-2)} .gaps li{margin:4px 0}
@media print{.side,.bar .ctrl,.bar .ctrl-w,.menu,.theme,.no-print,.scrim{display:none !important}.shell{margin:0}.bar{position:static;background:none;border:0;padding:0 0 12px}.content{padding:0;max-width:none}.card,.needs,.grid{break-inside:avoid}:root{--bg:#fff}}
@media (prefers-reduced-motion:reduce){.trend-svg .bars{animation:none !important}}
@media (max-width:1100px){.split{grid-template-columns:1fr}}
@media (max-width:860px){.how summary{min-height:32px}
 .side{transform:translateX(-100%);transition:transform .2s ease}
 body.nav-open .side{transform:none;box-shadow:0 10px 40px rgba(15,28,46,.2)} body.nav-open .scrim{display:block;position:fixed;inset:0;background:rgba(7,26,51,.35);z-index:25}
 .shell{margin-left:0} .menu{display:block} .bar{position:static;padding:10px 16px;flex-wrap:wrap} .ttl>.muted{display:none} .ttl h1{font-size:20px} .ctrl{width:100%;justify-content:flex-start}
 .enq summary{padding:12px 16px} .enq-b{padding:0 16px 14px}
 .content{padding:16px 16px 56px} .card-h{padding:14px 16px 0} .card-b{padding:12px 16px 16px} .filters{padding:12px 16px} .feed li{padding:10px 16px}
 .card-b.flush .tbl th:first-child,.card-b.flush .tbl td:first-child{padding-left:16px}
 .grid>*{flex-basis:calc(50% - 1px)} .kpi b{font-size:24px} .bar .ctrl,.bar .ctrl-w{order:3} .needs,.needs.clear{grid-template-columns:1fr} .needs h2{border-right:0;border-bottom:1px solid var(--line);padding:12px 16px} .needs li{grid-template-columns:28px 1fr auto;gap:10px;padding:9px 16px} .needs li>b{font-size:18px} .cols{grid-template-columns:1fr} .dl{grid-template-columns:1fr} .dl dt{margin-top:6px}
 .ctrl-w{align-items:flex-start;width:100%} .trend-sum b{font-size:28px}
 .seg a,.seg button{padding:9px 12px} .btn,button{min-height:40px} .btn.sm,button.sm{min-height:34px;padding:6px 11px} button.copy{min-height:28px} .lg{min-height:32px} .theme{padding:11px} .toggle{padding:9px 12px} .nav a{padding:10px 10px} .upd a{display:inline-block;padding:6px 0}
 .hide-m,.tbl .hide-m{display:none} .tbl th,.tbl td{padding:8px 7px} .tbl{font-size:13px}
}
/* Radar (radar.js): the diagram, ring key, trend rows */
.rk-svg{display:block;width:100%;max-width:560px;height:auto;margin:0 auto;font-family:var(--sans)}
.rk-ring{stroke:var(--line-2);stroke-width:1} .rk-spoke{stroke:var(--line-2);stroke-width:1;stroke-dasharray:3 4}
.rk-rl{font-size:14px;fill:var(--muted);paint-order:stroke;stroke:var(--card);stroke-width:4px} .rk-sl{font-size:18px;fill:var(--ink-2);font-weight:600}
.rk-dot circle{stroke:var(--card);stroke-width:2} .rk-dot text{font-size:15px;fill:var(--card);text-anchor:middle;font-weight:600} a.rk-dot:hover circle,a.rk-dot:focus circle{stroke:var(--ink)}
.rk-key{display:flex;justify-content:center;flex-wrap:wrap;gap:6px 18px;margin-top:8px;font-size:12.5px;color:var(--ink-2)} .rk-key i,.rk-k{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;vertical-align:-1px}
.rk-spark{vertical-align:middle} .rk-spark polyline{fill:none;stroke:var(--blue);stroke-width:1.6}
.rk-of{font:500 14px var(--sans);color:var(--muted)} .rk-bad{color:var(--red)} .rk-sw{margin:6px 0 0;display:flex;flex-wrap:wrap;gap:6px}
.rk-wk{margin:0 0 4px} .rk-t{margin:0 0 8px;font:500 19px/1.3 var(--serif);color:var(--ink)} .rk-t a{color:inherit}
.rk-run[hidden]{display:none} .rk-run{margin:0;display:flex;gap:10px;align-items:baseline;flex-wrap:wrap} .rk-run b{display:inline-flex;align-items:center;gap:7px;font-weight:600} .rk-run b::before{content:"";width:9px;height:9px;border-radius:50%;background:var(--muted)} .rk-run.on b::before{background:var(--blue);animation:rp-pulse 1.2s ease-in-out infinite} @media (prefers-reduced-motion:reduce){.rk-run.on b::before{animation:none}} #run .rp{margin-top:12px}
.radar-tabs{margin:0 0 18px;display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center} .radar-tabs .seg{margin:0} .rt-setup{background:none;box-shadow:inset 0 0 0 1px var(--line-2)} .rt-l{align-self:center;padding:0 8px 0 10px;font-size:11.5px;font-weight:600;color:var(--muted);white-space:nowrap}
.rk-focus{border:1px solid var(--amber-b);padding:6px 10px;background:var(--amber-50);border-radius:6px;margin:10px 0 0} .rk-focus b{display:block;font-size:12px;color:var(--amber)}
`;

/** Runs in <head> before the page paints: dark mode only when the viewer chose it (light by default). */
export const THEME_SCRIPT = 'try{if(localStorage.getItem("admin-theme")==="dark")document.documentElement.dataset.theme="dark"}catch(e){}';

/** The two type families: Newsreader for titles and figures, Schibsted Grotesk for the rest. */
export const FONTS = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,400;6..72,500&family=Schibsted+Grotesk:wght@400;500;600;700&display=swap">';

/** The page script: copy buttons, confirmations, busy buttons, typed-confirm fields, auto-refresh. */
export const SCRIPT = `
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-theme-toggle]");
  if (!t) return;
  const dark = document.documentElement.dataset.theme !== "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  t.setAttribute("aria-pressed", String(dark));
  try { localStorage.setItem("admin-theme", dark ? "dark" : "light"); } catch {}
});
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-copy]");
  if (b) {
    navigator.clipboard.writeText(b.dataset.copy).then(() => {
      const t = Object.assign(document.createElement("div"), { className: "flash", textContent: "Copied: " + b.dataset.copy });
      document.body.append(t); setTimeout(() => t.remove(), 1600);
    });
  }
});
document.addEventListener("submit", (e) => {
  const f = e.target;
  if (f.dataset.confirm && !confirm(f.dataset.confirm)) { e.preventDefault(); return; }
  const btn = f.querySelector("button[type=submit]:not([formaction])");
  if (btn && !f.dataset.keep) setTimeout(() => { btn.disabled = true; btn.dataset.label = btn.textContent; btn.textContent = btn.dataset.busy || "Working…"; }, 0);
});
document.querySelectorAll("[data-match]").forEach((inp) => {
  const target = document.getElementById(inp.dataset.target);
  const check = () => { target.disabled = inp.value.trim().toLowerCase() !== inp.dataset.match.toLowerCase(); };
  inp.addEventListener("input", check); check();
});
document.querySelectorAll(".seg").forEach((s) => { const on = s.querySelector(".on,[aria-selected=true]"); if (on && s.scrollWidth > s.clientWidth) s.scrollLeft = on.offsetLeft - 12; });
document.querySelectorAll("select[data-autosubmit]").forEach((s) => s.addEventListener("change", () => s.form.submit()));
document.querySelectorAll(".upd time").forEach((t) => { t.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); t.nextSibling && (t.nextSibling.textContent = ""); });
const upd = document.querySelector("[data-refresh]");
if (upd) setInterval(() => { if (document.visibilityState === "visible" && !document.querySelector("input:focus,textarea:focus,select:focus")) location.reload(); }, upd.dataset.refresh * 1000);
`;

/** The trend chart's browser code, added only to pages that hold a trendChart(). */
export const TREND_SCRIPT = `
// Wrangler's bundler wraps named functions in __name(); a no-op here keeps trendClient's source runnable.
var __name = (f) => f;
(${trendClient.toString()})();
`;
