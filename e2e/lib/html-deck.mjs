import { readFileSync } from "node:fs";

// An HTML presentation the way ChatGPT makes them (issue #768): pages as <section class="slide">,
// one `.active`, a global show(n), a button jumping to another page, a window opened by a button,
// a form, something kept on the device, and a script linked from the internet (which can't load).
export function htmlDeck(api) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Works guide</title>
<script src="https://cdn.example.com/lib.js"></script>
<style>body{margin:0;font-family:sans-serif}.slide{display:none;position:absolute;inset:0;padding:40px}.slide.active{display:block}button{font-size:32px}</style></head><body>
<section class="slide active"><h1>Welcome</h1><button id="jump" onclick="show(2)">To the end</button><button id="open" onclick="document.getElementById('box').hidden=false">Open</button><div id="box" hidden>Opened box</div><p id="kept"></p><p id="net">waiting</p></section>
<section class="slide"><h2>Middle</h2><input id="name"><p id="echo"></p></section>
<section class="slide"><h1>The end</h1></section>
<script>var pages=document.querySelectorAll('.slide');function show(i){pages.forEach(function(p,j){p.classList.toggle('active',j===i)})}
document.getElementById('name').addEventListener('input',function(e){document.getElementById('echo').textContent=e.target.value});
try{localStorage.setItem('k','kept');document.getElementById('kept').textContent=localStorage.getItem('k')}catch(e){document.getElementById('kept').textContent='no storage'}
fetch(${JSON.stringify(`${api}/health`)}).then(function(){document.getElementById('net').textContent='reached'},function(){document.getElementById('net').textContent='blocked'});
</script></body></html>`;
}

// One whose view flies from page to page (issue #833): every page always there, on a big canvas a script
// moves for 1.4 seconds whatever the person's settings, its light painted on a canvas behind the pages
// (bright, then dark, then from one to the other), a card tilted with `rotate`, one with a shadow, a wash
// of colour, a thin outline drawn as a shadow, a heading cut away. Its last page's words never show.
export function flyingHtmlDeck() {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Flying guide</title>
<style>body{margin:0;overflow:hidden;background:#fff;font-family:sans-serif}#light{position:fixed;inset:0;width:100%;height:100%;pointer-events:none}#world{position:absolute;left:0;top:0}
.slide{position:absolute;width:100vw;height:100vh;top:0;visibility:hidden}.slide.active,.fly .slide{visibility:visible}.slide:nth-child(n+2){color:#fff}h1{position:absolute;left:80px;top:60px;margin:0;font-size:64px}
.card{position:absolute;left:200px;top:300px;width:400px;height:200px;background:#c03030;font-size:40px;rotate:-5deg}.lifted{position:absolute;left:900px;top:300px;width:300px;height:200px;background:#306090;box-shadow:0 20px 40px rgba(0,0,0,.4)}
.ring{position:absolute;left:200px;top:640px;width:300px;height:120px;box-shadow:inset 0 0 0 4px #00aa55}.wash{position:absolute;left:900px;top:640px;width:300px;height:200px;background:radial-gradient(#ff0000,#0000ff)}.gone{position:absolute;left:900px;top:60px;clip-path:inset(0 0 100% 0)}</style></head>
<body><canvas id="light" width="64" height="36"></canvas><div id="world">
<section class="slide active"><h1>Bright</h1><div class="card">Two lines,<br>tilted</div><div class="lifted"></div><div class="ring"></div><div class="wash"></div><p class="gone">Cut away</p></section>
<section class="slide"><h1>Dark</h1></section>
<section class="slide"><h1>Dusk</h1></section>
<section class="slide"><h1 style="opacity:0">Never seen</h1></section></div>
<script>var pages=document.querySelectorAll('.slide'),world=document.getElementById('world'),x=0,now=0,flight=0,ctx=document.getElementById('light').getContext('2d');
pages.forEach(function(p,i){p.style.left=i*150+'vw'});
function paint(){var n=Math.round(x),g=ctx.createLinearGradient(0,0,64,0);g.addColorStop(0,n===0?'#f0f2f4':'#101216');g.addColorStop(1,n===0?'#f0f2f4':n===2?'#604030':'#101216');ctx.fillStyle=g;ctx.fillRect(0,0,64,36);world.style.transform='translate('+(-x*150)+'vw,0)'}
function show(i){cancelAnimationFrame(flight);pages.forEach(function(p,j){p.classList.toggle('active',j===i)});document.body.classList.add('fly');var from=x,t0=performance.now();now=i;(function tick(t){var k=Math.min(1,Math.max(0,(t-t0)/1400));x=from+(i-from)*k;paint();if(k<1)flight=requestAnimationFrame(tick);else document.body.classList.remove('fly')})(t0)}
addEventListener('keydown',function(e){if(e.key==='ArrowRight'&&now<3)show(now+1);if(e.key==='ArrowLeft'&&now>0)show(now-1)});paint();</script></body></html>`;
}

/**
 * One whose pages lie about a map and move (issue #884): on the first a card
 * flies in from the right, a badge never stops bobbing, Next shows an answer
 * and then, a moment after, a second one, and Next again takes the question
 * away. The second lies below, half the size: the view flies there, backing
 * off and leaning, past a word drawn above it and a line that comes to it.
 */
export function movingHtmlDeck() {
  const pixel = readFileSync(new URL("../fixtures/fonts/Silkscreen-Regular.ttf", import.meta.url));
  const kept = Buffer.from(pixel);
  // The rights its maker gives (fsType, in the OS/2 table): none.
  for (let at = 12; at < 12 + kept.readUInt16BE(4) * 16; at += 16) if (kept.toString("latin1", at, at + 4) === "OS/2") kept.writeUInt16BE(2, kept.readUInt32BE(at + 8) + 8);
  const face = (family, font) => `@font-face{font-family:"${family}";src:url(data:font/ttf;base64,${font.toString("base64")})}`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Moving guide</title>
<style>${face("Pixel Own", pixel)}${face("Pixel Kept", kept)}${face("Pixel Unused", pixel)}.slide h1{font:400 64px 'Pixel Own'}.q{font-family:'Pixel Kept'}body{margin:0;overflow:hidden;background:#fff;font-family:sans-serif}#world{position:absolute;left:0;top:0;width:100vw;height:100vh;transform-origin:0 0}
#ink{position:fixed;inset:0;width:100%;height:100%}
.slide{position:absolute;left:0;top:0;width:100vw;height:100vh;transform-origin:0 0}.slide:nth-child(2){transform:translate(120vw,130vh) scale(.5)}h1,p{position:absolute;margin:0;left:80px}h1{top:60px;font-size:64px}p{font-size:40px}
.card{position:absolute;left:200px;top:300px;width:400px;height:200px;background:#c03030}.badge{position:absolute;left:900px;top:300px;width:200px;height:100px;background:#306090}[hidden]{display:none}
.active .card{animation:in .8s .2s backwards}.active .badge{animation:bob 4s infinite}
@keyframes in{from{transform:translateX(900px);opacity:0}}@keyframes bob{50%{transform:translateY(-30px)}}</style></head>
<body><canvas id="ink"></canvas><div id="world"><section class="slide active"><h1>Quiz</h1><div class="card"></div><div class="badge"></div><p class="q" style="top:600px">Who built the ark?</p><p class="a" style="top:700px" hidden>Noah</p><p class="b" style="top:800px" hidden>And his sons</p></section>
<section class="slide"><h1>Thanks</h1></section></div>
<script>var pages=document.querySelectorAll('.slide'),now=0,step=0,$=function(q){return document.querySelector(q)};
function show(i){now=i;step=0;$('.q').hidden=false;$('.a').hidden=$('.b').hidden=true;pages.forEach(function(p,j){p.classList.toggle('active',j===i)});fly(i?{x:1.45,y:1.55,s:2}:{x:.5,y:.5,s:1})}
var cam={x:.5,y:.5,s:1},flight=0,ink=$('#ink'),pen=ink.getContext('2d');
function look(lean,away){var W=innerWidth,H=innerHeight,m='translate('+W/2+'px,'+H/2+'px) rotate('+lean+'deg) scale('+cam.s+') translate('+-cam.x*W+'px,'+-cam.y*H+'px)';$('#world').style.transform=m;
ink.width=W;ink.height=H;if(!away)return;pen.setTransform(new DOMMatrix(m.replace(/ ?translate/,'translate')));pen.fillStyle=pen.strokeStyle='#808890';pen.globalAlpha=.5;pen.textAlign='center';pen.textBaseline='middle';pen.font='600 100px sans-serif';pen.fillText('Later',1.45*W,1.2*H);pen.lineWidth=6;pen.beginPath();pen.moveTo(W,.5*H);pen.lineTo(1.2*W,1.55*H);pen.stroke()}
function fly(to){cancelAnimationFrame(flight);var a=cam,t0=performance.now();if(matchMedia('(prefers-reduced-motion:reduce)').matches){cam=to;look(0,0);return}(function tick(t){var k=Math.min(1,Math.max(0,(t-t0)/1200));cam={x:a.x+(to.x-a.x)*k,y:a.y+(to.y-a.y)*k,s:a.s*Math.pow(to.s/a.s,k)*(1-.5*Math.sin(Math.PI*k))};look(8*Math.sin(Math.PI*k),k<1);if(k<1)flight=requestAnimationFrame(tick)})(t0)}
addEventListener('keydown',function(e){if(e.key==='ArrowRight'){if(now===0&&step<2){step++;if(step===1){$('.a').hidden=false;setTimeout(function(){$('.b').hidden=false},700)}else $('.q').hidden=true}else if(now<1)show(1)}if(e.key==='ArrowLeft'&&now>0)show(0)});</script></body></html>`;
}
