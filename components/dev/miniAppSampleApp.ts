// Fraction Pizza, a student-ready Mini App with an answer key, shared by the Playground's Mini Apps views and live widget.

import type { MiniAppAnswerKey, MiniAppManifest } from '@/types';

// The same five questions the Results sample grades.
export const FRACTION_PIZZA_MANIFEST: MiniAppManifest = {
  questions: [
    { id: 'q1', type: 'mc', prompt: 'Which fraction is larger?' },
    { id: 'q2', type: 'numeric', prompt: '3/4 of 20' },
    { id: 'q3', type: 'tf', prompt: '2/4 equals 1/2' },
    { id: 'q4', type: 'short', prompt: 'Name the top number' },
    { id: 'q5', type: 'other', prompt: 'Build a pizza with 3/8 pepperoni' },
  ],
};

export const FRACTION_PIZZA_KEY: MiniAppAnswerKey = {
  questions: {
    q1: { correct: '3/4' },
    q2: { correct: 15 },
    q3: { correct: 'true' },
    q4: { accepted: ['numerator'] },
  },
};

// A student-ready app: five questions, a pizza to build and a Submit button.
export const FRACTION_PIZZA_HTML = `<!doctype html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
*{box-sizing:border-box}
body{margin:0;font-family:Lexend,system-ui,sans-serif;background:#fff7ed;color:#1e293b}
header{display:flex;align-items:center;justify-content:space-between;padding:18px 24px;background:#fff;border-bottom:1px solid #fed7aa}
h1{margin:0;font-size:22px}
.steps{font-size:14px;color:#9a3412;font-weight:600}
main{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:20px;padding:20px 24px;max-width:1080px;margin:0 auto}
@media (max-width:760px){main{grid-template-columns:1fr}}
.q{background:#fff;border:1px solid #fde2c4;border-radius:14px;padding:14px 16px;margin-bottom:12px}
.q p{margin:0 0 10px;font-weight:600}
.opts{display:flex;gap:8px;flex-wrap:wrap}
.opt{padding:8px 14px;border:2px solid #e2e8f0;border-radius:10px;background:#fff;font:inherit;cursor:pointer}
.opt.on{border-color:#ea580c;background:#fff7ed;color:#9a3412;font-weight:700}
input{font:inherit;padding:8px 12px;border:2px solid #e2e8f0;border-radius:10px;width:140px}
.card{background:#fff;border:1px solid #fde2c4;border-radius:14px;padding:16px;text-align:center}
.card h2{margin:0 0 8px;font-size:16px}
svg{width:220px;height:220px}
.slice{stroke:#fff;stroke-width:3;cursor:pointer}
.count{margin-top:8px;font-weight:700;color:#9a3412}
button.submit{margin-top:8px;width:100%;padding:14px;border:0;border-radius:12px;background:#2d3f89;color:#fff;font:inherit;font-weight:700;font-size:16px;cursor:pointer}
</style></head><body>
<header><h1>Fraction Pizza</h1><span class="steps">4 of 5 answered</span></header>
<main><section>
<div class="q"><p>1. Which fraction is larger?</p><div class="opts"><button class="opt">2/3</button><button class="opt on">3/4</button><button class="opt">5/8</button></div></div>
<div class="q"><p>2. What is 3/4 of 20?</p><input id="a2" value="15"></div>
<div class="q"><p>3. True or false: 2/4 equals 1/2.</p><div class="opts"><button class="opt on">True</button><button class="opt">False</button></div></div>
<div class="q"><p>4. What is the top number of a fraction called?</p><input id="a4" value="numerator"></div>
<div class="q"><p>5. Put pepperoni on 3 of the 8 slices.</p><div class="opts"><button class="opt">Clear pizza</button></div></div>
</section>
<aside><div class="card"><h2>Your pizza</h2>
<svg viewBox="-110 -110 220 220" id="pizza"></svg>
<div class="count" id="count">2 of 8 slices</div></div>
<button class="submit" data-spart-submit>Submit</button></aside></main>
<script>
var on=[1,4];var svg=document.getElementById('pizza');
function draw(){svg.innerHTML='';for(var i=0;i<8;i++){var a=i*Math.PI/4,b=(i+1)*Math.PI/4;
var p=document.createElementNS('http://www.w3.org/2000/svg','path');
p.setAttribute('d','M0 0 L'+100*Math.cos(a)+' '+100*Math.sin(a)+' A100 100 0 0 1 '+100*Math.cos(b)+' '+100*Math.sin(b)+' Z');
p.setAttribute('class','slice');p.setAttribute('fill',on.indexOf(i)>=0?'#dc2626':'#fbbf24');
(function(n){p.onclick=function(){var k=on.indexOf(n);k>=0?on.splice(k,1):on.push(n);draw();};})(i);svg.appendChild(p);}
document.getElementById('count').textContent=on.length+' of 8 slices';}
draw();
document.querySelectorAll('.opts').forEach(function(g){g.querySelectorAll('.opt').forEach(function(b){b.onclick=function(){g.querySelectorAll('.opt').forEach(function(x){x.classList.remove('on')});b.classList.add('on');};});});
document.querySelector('[data-spart-submit]').onclick=function(){
  if(!window.SpartBoard)return;
  SpartBoard.submit({items:[{id:'q1',answer:'3/4'},{id:'q2',answer:Number(document.getElementById('a2').value)},{id:'q3',answer:'true'},{id:'q4',answer:document.getElementById('a4').value},{id:'q5',answer:on.length+' of 8 slices'}]});
};
</script></body></html>`;
