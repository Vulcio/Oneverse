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
