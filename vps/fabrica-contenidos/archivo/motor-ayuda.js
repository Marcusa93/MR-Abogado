/* ---------- motion blur direccional ---------- */
const defs=$('#defs defs');let fc=0;
function makeBlur(){const id='mb'+(fc++),NS='http://www.w3.org/2000/svg';const f=document.createElementNS(NS,'filter');f.id=id;
  f.setAttribute('x','-70%');f.setAttribute('y','-70%');f.setAttribute('width','240%');f.setAttribute('height','240%');
  const g=document.createElementNS(NS,'feGaussianBlur');g.setAttribute('stdDeviation','0 0');f.appendChild(g);defs.appendChild(f);return {url:`url(#${id})`,node:g};}
const tl=gsap.timeline({paused:true});
function blurTween(targets,at,from,to,dur,{ease='power3.out',ax=1,ay=.08,keep=''}={}){const b=makeBlur(),o={v:from};tl.set(targets,{filter:b.url},at);
  tl.to(o,{v:to,duration:dur,ease,onUpdate(){b.node.setAttribute('stdDeviation',`${(o.v*ax).toFixed(2)} ${(o.v*ay).toFixed(2)}`);}},at);tl.set(targets,{filter:keep||'none'},at+dur);}
const VERT={ax:.1,ay:1},HORZ={ax:1,ay:.1};
const SHADOW='drop-shadow(0 22px 26px rgba(30,26,23,.32))';

/* ---------- palabras ---------- */
$$('.line').forEach(el=>{const out=[];el.childNodes.forEach(n=>{if(n.nodeType===3){n.textContent.split(/\s+/).filter(Boolean).forEach(w=>{const s=document.createElement('span');s.className='w';s.textContent=w;out.push(s);});}
  else{const s=document.createElement('span');s.className='w';s.appendChild(n.cloneNode(true));out.push(s);}});el.textContent='';out.forEach(s=>el.appendChild(s));});
const words=el=>$$('.w',el);
/* la tira de papel se pega de un golpe, después entran las palabras */
const say=(sel,at,{st=.07,rot=-1.5}={})=>{const el=$(sel),ws=words(el);
  tl.fromTo(el,{opacity:0,scale:1.18,rotate:rot+4},{opacity:1,scale:1,rotate:rot,duration:.32,ease:'back.out(2.2)',immediateRender:false},at);
  tl.fromTo(ws,{opacity:0,yPercent:55,scaleY:1.3},{opacity:1,yPercent:0,scaleY:1,duration:.5,ease:'power4.out',stagger:st,immediateRender:false},at+.12);
  blurTween(ws,at+.12,20,0,.5+st*ws.length,VERT);};
const unsay=(sel,at)=>{const el=$(sel);tl.to(el,{opacity:0,y:-60,rotate:'-=4',duration:.3,ease:'power2.in'},at);};
/* recortes: caen y quedan vivos (balanceo de stop-motion) */
const fly=(sel,at,{from={x:0,y:420,rotate:10,scale:.9},dur=.75,ease='back.out(1.4)',float=true,amp=10}={})=>{const els=$$(sel);
  els.forEach((el,i)=>{const a=at+i*.06;tl.fromTo(el,{opacity:0,...from},{opacity:1,x:0,y:0,rotate:0,scale:1,duration:dur,ease,immediateRender:false},a);
    blurTween(el,a,30,0,dur*.6,{...(Math.abs(from.x||0)>Math.abs(from.y||0)?HORZ:VERT),keep:SHADOW});
    if(float)tl.to(el,{y:-amp,rotate:(i%2?-1.2:1.2),duration:1.4+((a*7)%1)*.4,ease:'sine.inOut',yoyo:true,repeat:Math.ceil((DUR-a)/1.4)},a+dur);});};
const pop=(sel,at,{rot=0,s0=1.6}={})=>tl.fromTo($(sel),{opacity:0,scale:s0,rotate:rot+8},{opacity:1,scale:1,rotate:rot,duration:.35,ease:'back.out(2.5)',immediateRender:false},at);
const tape=(sel,at)=>tl.fromTo($(sel),{opacity:0,scale:1.4},{opacity:1,scale:1,duration:.18,ease:'power2.out',immediateRender:false},at);
const show=(sel,at,{y=16}={})=>tl.fromTo($(sel),{opacity:0,y},{opacity:1,y:0,duration:.4,ease:'power3.out',immediateRender:false},at);
const hide=(sel,at)=>tl.to($(sel),{opacity:0,duration:.25},at);
const draw=(sel,at,dur=.8,dir='down')=>{const p=$(sel);tl.set(p,{opacity:1},at);const o={v:0};
  tl.to(o,{v:1,duration:dur,ease:'power2.inOut',onUpdate(){p.style.clipPath=dir==='down'?`inset(0 0 ${(1-o.v)*100}% 0)`:`inset(0 ${(1-o.v)*100}% 0 0)`;}},at);};

/* ---------- cámara ---------- */
const rig=$('#world'),C={x:540,y:960,z:1};
function applyCam(){rig.style.transform=`translate(${540-C.x*C.z}px,${960-C.y*C.z}px) scale(${C.z})`;}
const look=(at,x,y,z,dur=1.4,ease='sine.inOut')=>tl.to(C,{x,y,z,duration:dur,ease,onUpdate:applyCam},at);
const home=(at,x,y,dur=1.0)=>look(at,x,y,1,dur,'power2.inOut');
const into=(cutAt,x,y,z)=>tl.to(C,{x,y,z,duration:.9,ease:'power2.in',onUpdate:applyCam},cutAt-.9);
const settle=(cutAt,x,y,z)=>tl.fromTo(C,{x,y,z},{x,y,z:z*.94,duration:1.0,ease:'power3.out',onUpdate:applyCam,immediateRender:false},cutAt);

