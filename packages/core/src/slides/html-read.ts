import { z } from "zod";
import { generateId, ID_PREFIXES } from "../ids/index.js";
import { HTML_DECK_CALM, HTML_DECK_LIMITS, HtmlPartPathsSchema } from "./html.js";
import { DECK_LIMITS } from "./limits.js";
import type { DeckAnimation, DeckTransition } from "./animations.js";
import { deckFlight, type DeckPlace } from "./canvas.js";
import { newDeckSlide, type DeckElement, type DeckGradient, type DeckParagraph, type DeckSlide } from "./index.js";

/**
 * An HTML presentation made into slides to edit (issue #768): each of its
 * pages, as a browser lays it out in its walled-off frame, is measured there
 * (`HTML_DECK_READER`) and sent out as what's drawn on it - boxes, words and
 * pictures, in the order they're painted - and which of its buttons go to
 * another page. `deckSlidesFromHtml` makes slides of that. What comes out of
 * the frame is the presentation's word, so it's checked like a request.
 */

/** How many clicks a page is followed for, at most. */
export const HTML_READ_CLICKS = 12;

const number = z.number().min(-100_000).max(100_000);
const box = { x: number, y: number, w: z.number().min(0).max(100_000), h: z.number().min(0).max(100_000), opacity: z.number().min(0).max(1).default(1), rotate: z.number().min(-360).max(360).default(0), key: z.number().int().min(-1).default(-1),
  /** The click it comes in on (0, there from the start) and the one it goes on, and where it moves to on others (issue #884). */
  on: z.number().int().min(0).max(HTML_READ_CLICKS).default(0), off: z.number().int().min(1).max(HTML_READ_CLICKS).nullable().default(null),
  /** How long after those clicks, in seconds: a press can start a demo that goes on by itself (issue #889). */
  at: z.number().min(0).max(60).default(0), gone: z.number().min(0).max(60).default(0),
  to: z.array(z.object({ on: z.number().int().min(1).max(HTML_READ_CLICKS), at: z.number().min(0).max(60).default(0), x: number, y: number })).max(HTML_READ_CLICKS * 4).default([]) };
const hex = z.string().regex(/^#[0-9a-f]{6}$/);
const HtmlRunSchema = z.object({ text: z.string().max(DECK_LIMITS.text), color: hex, size: z.number().min(1).max(1000), weight: z.number().min(1).max(1000), italic: z.boolean(), underline: z.boolean(), font: z.string().max(80), spacing: z.number().min(-100).max(200) });
const HtmlItemSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("box"),
    ...box,
    fill: hex.nullable(),
    gradient: z.object({ angle: number, stops: z.array(z.object({ at: z.number(), color: hex, alpha: z.number().min(0).max(1) })).min(2).max(10) }).nullable(),
    stroke: hex.nullable(),
    strokeWidth: z.number().min(0).max(200),
    radius: z.number().min(0).max(DECK_LIMITS.canvas),
    shadow: z.object({ color: hex, alpha: z.number().min(0).max(1), x: z.number().min(-500).max(500), y: z.number().min(-500).max(500), blur: z.number().min(0).max(500) }).nullable().default(null),
  }),
  z.object({
    kind: z.literal("text"),
    ...box,
    lines: z.number().int().min(1),
    align: z.enum(["left", "center", "right", "justify"]),
    lineHeight: z.number().min(0.5).max(4),
    paragraphs: z.array(z.object({ runs: z.array(HtmlRunSchema).max(DECK_LIMITS.runs), list: z.enum(["bullet", "number"]).nullable(), after: z.number().min(0).max(1000) })).min(1).max(DECK_LIMITS.paragraphs),
  }),
  z.object({ kind: z.literal("picture"), ...box, src: z.string().max(HTML_DECK_LIMITS.bytes * 2), fit: z.enum(["cover", "contain", "fill"]), radius: z.number().min(0).max(DECK_LIMITS.canvas) }),
]);

/** Where another page lies from this one, once the view is on this one: its middle, in this one's widths across and heights down, how big it is beside it, and its turn. */
const HtmlLiesSchema = z.object({ x: z.number().min(-1000).max(1000), y: z.number().min(-1000).max(1000), scale: z.number().min(0.05).max(20), turn: z.number().min(-360).max(360) });

/** One of its pages, as measured. `key`s name the buttons its items are in, for `links`; -1, none. */
export const HtmlPageReadSchema = z.object({
  page: z.number().int().min(0).max(HTML_DECK_LIMITS.pages),
  background: z.object({ color: hex, gradient: z.object({ angle: number, stops: z.array(z.object({ at: z.number(), color: hex, alpha: z.number().min(0).max(1) })).min(2).max(10) }).nullable(), /** What's drawn behind the page, when it isn't one colour (issue #833). */ src: z.string().startsWith("data:image/").max(HTML_DECK_LIMITS.bytes * 2).nullable().default(null) }),
  items: z.array(HtmlItemSchema).max(DECK_LIMITS.elements * 2),
  notes: z.string().max(DECK_LIMITS.notes),
  /** Pictures it only links to, and forms and drawings that work in it and won't on a slide. */
  outside: z.number().int().min(0),
  working: z.number().int().min(0),
  /** Where the pages before and after it lie (issue #884); null, not laid out while this one shows. */
  before: HtmlLiesSchema.nullable().default(null),
  after: HtmlLiesSchema.nullable().default(null),
});
export type HtmlPageRead = z.infer<typeof HtmlPageReadSchema>;
/** What moves on a page (issue #884): its items, by their place in the page's list, and how they arrive or never stop. */
export const HtmlPageMotionSchema = z.object({
  page: z.number().int().min(0).max(HTML_DECK_LIMITS.pages),
  moves: z
    .array(
      z.object({
        items: z.array(z.number().int().min(0)).min(1).max(DECK_LIMITS.elements),
        /** The click it's after; 0, as the page is gone to. */
        on: z.number().int().min(0).max(HTML_READ_CLICKS).default(0),
        kind: z.enum(["entrance", "exit", "loop", "emphasis"]),
        effect: z.enum(["fade", "fly", "float", "zoom", "wipe", "drift", "pulse", "sway", "spin", "confetti"]),
        direction: z.enum(["left", "right", "up", "down"]).nullable(),
        delay: z.number().min(0).max(60),
        duration: z.number().min(0).max(60),
        amount: z.number().min(-3600).max(3600).nullable(),
        /** Going: how far it moves on the page before it's gone. */
        by: z.tuple([number, number]).nullable().default(null),
      }),
    )
    .max(DECK_LIMITS.elements),
  /** Movements that are none of these. */
  other: z.number().int().min(0),
  /** The view on its way to the page from the one before (issue #889): where it is from the page, in its widths and heights, at some moments (`t`, seconds). */
  flight: z.array(z.object({ t: z.number().min(0).max(60), x: number, y: number, scale: z.number().min(0.001).max(1000), turn: z.number().min(-720).max(720) })).max(200).default([]),
  /** What's drawn beside the page on the map, seen only on the way: words and lines, in the page's pixels. */
  beside: z
    .array(
      z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("words"), text: z.string().min(1).max(200), x: number, y: number, size: z.number().min(1).max(2000), weight: z.number().min(1).max(1000), font: z.string().max(80), color: hex, opacity: z.number().min(0).max(1), far: z.boolean() }),
        z.object({ kind: z.literal("line"), points: z.array(z.tuple([number, number])).min(2).max(60), color: hex, opacity: z.number().min(0).max(1), width: z.number().min(0.1).max(200) }),
      ]),
    )
    .max(20)
    .default([]),
});
export type HtmlPageMotion = z.infer<typeof HtmlPageMotionSchema>;

/** A button (or link) on a page that goes to another. */
export const HtmlPageLinkSchema = z.object({ page: z.number().int().min(0), key: z.number().int().min(0), to: z.number().int().min(0).max(HTML_DECK_LIMITS.pages) });
export type HtmlPageLink = z.infer<typeof HtmlPageLinkSchema>;

/** What works on a page (issue #897), other than what "next" does: where its elements are in the page, which of its items are theirs, and the box they take. */
export const HtmlPagePartSchema = z.object({
  page: z.number().int().min(0).max(HTML_DECK_LIMITS.pages),
  paths: HtmlPartPathsSchema,
  items: z.array(z.number().int().min(0)).max(DECK_LIMITS.elements * 2),
  x: number,
  y: number,
  w: z.number().min(1).max(20_000),
  h: z.number().min(1).max(20_000),
});
export type HtmlPagePart = z.infer<typeof HtmlPagePartSchema>;

/** A font written into the presentation (issue #882): a face of its CSS, with its file as a `data:` address. */
export const HtmlPageFontSchema = z.object({
  family: z.string().trim().min(1).max(80),
  weight: z.number().int().min(1).max(1000),
  weightTo: z.number().int().min(1).max(1000),
  italic: z.boolean(),
  range: z.string().max(2000).regex(/^[U0-9A-F?+,\s-]*$/i),
  src: z.string().max(HTML_DECK_LIMITS.bytes * 2).regex(/^data:[a-z0-9/+.-]*(;[a-z0-9=-]+)*,/i),
});
export type HtmlPageFont = z.infer<typeof HtmlPageFontSchema>;

/** How many times faster its scripts run while it's read: every clock they have goes by it, so what they show is the same. */
const FAST = 3;

/**
 * Put in the bridge when an HTML presentation is read rather than shown: it
 * goes to each page, says what's drawn on it, then presses each button to
 * see whether it goes to another page. Motion is cut short, so what fades in
 * is there: its CSS and its animations ended, its scripts told the person
 * wants less motion, and what they move all the same waited for (`settled`,
 * issue #833). A page with something on it of which nothing was seen is one
 * that couldn't be read. Plain text here, run in the frame before the
 * presentation's own scripts: it can use only the bridge's own `pages`,
 * `go`, `at` and `post`.
 */
export const HTML_DECK_READER = String.raw`
var later=window.setTimeout,drop=window.clearTimeout,soonest=new Map(),deep=0;
var clock=Date.now.bind(Date),raf=window.requestAnimationFrame.bind(window),every=window.setInterval,tick=performance.now.bind(performance),born=clock(),fired=0;
Date.now=function(){return Math.round(born+(clock()-born)*${FAST})};performance.now=function(){return tick()*${FAST}};
window.requestAnimationFrame=function(f){return raf(function(t){f(t*${FAST})})};
window.setInterval=function(f,ms){var a=[].slice.call(arguments);a[1]=(ms||0)/${FAST};return every.apply(window,a)};
window.setTimeout=function(f,ms){if(typeof f!=="function")return later.apply(window,arguments);var more=[].slice.call(arguments,2),was=deep+1,id=later.call(window,function(){soonest.delete(id);var d=deep;deep=was;try{f.apply(window,more)}finally{deep=d;fired++}},(ms||0)/${FAST});if(was<6&&!(ms>3000))soonest.set(id,1);return id};
window.clearTimeout=function(id){soonest.delete(id);drop.call(window,id)};
${HTML_DECK_CALM}
function upright(r,turn){var a=turn*Math.PI/180,c=Math.abs(Math.cos(a)),q=Math.abs(Math.sin(a)),d=c*c-q*q;if(q<.01||Math.abs(d)<.1)return r;var w=(r.width*c-r.height*q)/d,h=(r.height*c-r.width*q)/d,x=(r.left+r.right)/2,y=(r.top+r.bottom)/2;if(w<=0||h<=0)return r;return{left:x-w/2,right:x+w/2,top:y-h/2,bottom:y+h/2,width:w,height:h}}
function turned(s){var own=/(-?[\d.e-]+)deg$/.exec(s.rotate||""),o=own&&/^(z |0 0 1 )?-?[\d.e-]+deg$/.test(s.rotate)?parseFloat(own[1]):0,m=/^matrix\(([^)]+)\)$/.exec(s.transform||"");if(!m)return o;m=m[1].split(",");return o+Math.atan2(parseFloat(m[1]),parseFloat(m[0]))*180/Math.PI}
function cut(s,r){var m=/^inset\(([^)]*?)(?: round .*)?\)$/.exec(s.clipPath||"");if(!m)return null;var p=m[1].trim().split(/\s+/),v=function(i,all){var t=p[i]===undefined?p[i-2]===undefined?p[0]:p[i-2]:p[i];return/%$/.test(t)?parseFloat(t)/100*all:parseFloat(t)||0};return{left:r.left+v(3,r.width),top:r.top+v(0,r.height),right:r.right-v(1,r.width),bottom:r.bottom-v(2,r.height)}}
function within(r,c){if(!c)return r;var l=Math.max(r.left,c.left),t=Math.max(r.top,c.top),q=Math.min(r.right===undefined?r.left+r.width:r.right,c.right),b=Math.min(r.bottom===undefined?r.top+r.height:r.bottom,c.bottom);return q-l<.5||b-t<.5?null:{left:l,top:t,right:q,bottom:b,width:q-l,height:b-t}}
var ctx=document.createElement("canvas");ctx.width=ctx.height=1;ctx=ctx.getContext("2d",{willReadFrequently:true});var colors={};
function color(c){if(!c)return null;if(colors[c]!==undefined)return colors[c];var r=null;try{ctx.clearRect(0,0,1,1);ctx.fillStyle="rgba(0,0,0,0)";ctx.fillStyle=c;ctx.fillRect(0,0,1,1);var d=ctx.getImageData(0,0,1,1).data;if(d[3]>2)r={color:"#"+[d[0],d[1],d[2]].map(function(n){return("0"+n.toString(16)).slice(-2)}).join(""),alpha:Math.round(d[3]/2.55)/100}}catch(e){}return colors[c]=r}
function split(s){var o=[],d=0,b="";for(var i=0;i<s.length;i++){var c=s.charAt(i);if(c==="(")d++;if(c===")")d--;if(c===","&&!d){o.push(b.trim());b=""}else b+=c}if(b.trim())o.push(b.trim());return o}
function gradient(image,w,h){var layers=split(image||"");for(var i=layers.length-1;i>=0;i--){var m=/^linear-gradient\(([\s\S]*)\)$/.exec(layers[i]);if(!m)continue;var p=split(m[1]),angle=180,sides={"to top":0,"to right":90,"to bottom":180,"to left":270};
if(/^-?[\d.]+deg$/.test(p[0]))angle=parseFloat(p.shift());else if(p[0] in sides)angle=sides[p.shift()];else if(/^to /.test(p[0])){var s=p.shift(),dx=/right/.test(s)?1:-1,dy=/bottom/.test(s)?1:-1;angle=Math.atan2(dx*h,-dy*w)*180/Math.PI}
var stops=p.map(function(x){var at=/\s(-?[\d.]+)%$/.exec(x),c=color(x.replace(/\s-?[\d.]+(%|px)/g,""));return{at:at?parseFloat(at[1])/100:null,color:c?c.color:null,alpha:c?c.alpha:0}});
if(stops.length<2)continue;if(stops[0].at===null)stops[0].at=0;if(stops[stops.length-1].at===null)stops[stops.length-1].at=1;
for(var j=1;j<stops.length;j++)if(stops[j].at===null){var k=j;while(stops[k].at===null)k++;for(var q=j;q<k;q++)stops[q].at=stops[j-1].at+(stops[k].at-stops[j-1].at)*(q-j+1)/(k-j+1)}
var solid=null;stops.forEach(function(x){if(x.color)solid=x.color});if(!solid)continue;
return{angle:angle,stops:stops.slice(0,10).map(function(x,n){var near=x.color||(stops[n+1]&&stops[n+1].color)||(stops[n-1]&&stops[n-1].color)||solid;return{at:Math.max(0,Math.min(1,x.at)),color:near,alpha:x.alpha}})}}return null}
function address(image){var m=/url\("?(data:image\/[^")]+)"?\)/.exec(image||"");return m?m[1]:null}
function family(f){var skip=/^(-apple-system|blinkmacsystemfont|system-ui|ui-[a-z-]+|sans-serif|serif|monospace|cursive|fantasy|emoji|math)$/i,l=split(f||"");for(var i=0;i<l.length;i++){var n=l[i].replace(/["']/g,"").trim();if(n&&!skip.test(n))return n.slice(0,80)}return/monospace/.test(f)?"JetBrains Mono":/(^|[\s,])serif/.test(f)?"Lora":/cursive/.test(f)?"Caveat":"Inter"}
function inline(el){var d=getComputedStyle(el).display;return(d==="inline"||d==="contents"||el.tagName==="BR"||el.tagName==="WBR")&&!/^(IMG|SVG|CANVAS|VIDEO|INPUT|SELECT|TEXTAREA|BUTTON|IFRAME|PICTURE)$/i.test(el.tagName)}
function words(el){for(var i=0;i<el.childNodes.length;i++){var n=el.childNodes[i];if(n.nodeType===3&&n.data.trim())return true;if(n.nodeType===1&&inline(n)&&n.textContent.trim())return true}return false}
function leaf(el){if(!words(el))return false;var a=el.querySelectorAll("*");for(var i=0;i<a.length;i++)if(!inline(a[i])&&getComputedStyle(a[i]).display!=="none")return false;return true}
function cased(t,s){return s==="uppercase"?t.toUpperCase():s==="lowercase"?t.toLowerCase():s==="capitalize"?t.replace(/(^|\s)(\S)/g,function(m,a,b){return a+b.toUpperCase()}):t}
function pseudo(el,which){var s=getComputedStyle(el,which),c=s.content;if(!c||c==="none"||c==="normal"||s.display==="none")return null;var m=/^"((?:[^"\\]|\\.)*)"$/.exec(c);if(!m)return null;return{style:s,text:m[1].replace(/\\(.)/g,"$1")}}
function read(el,n,only){var W=innerWidth,H=innerHeight,items=[],outside=0,working=0,key=-1,turn=0,clip=null,clipRound=0,where="",top=el.getBoundingClientRect();
var tall=Math.max(el.scrollHeight,0)>H*1.02&&el.scrollHeight>top.height?el.scrollHeight:Math.max(top.height,0),fit=Math.min(1,H/Math.max(tall,1)),ox=0,oy=0;
if(fit<1){ox=(W-W*fit)/2;oy=top.top}
function put(k,r,o,z,more){if(clip&&!turn){var seen=within(r,clip);if(!seen)return;if(k==="box"){if(!more.radius||seen.width*seen.height<r.width*r.height*.9)r=seen}else if(k==="text"&&(r.top+r.height/2>clip.bottom||r.top+r.height/2<clip.top))return}var i={kind:k,x:r.left*fit+ox,y:(r.top-oy)*fit,w:Math.max(0,r.width)*fit,h:Math.max(0,r.height)*fit,opacity:Math.max(0,Math.min(1,o)),rotate:turn,key:key,z:z};for(var m in more)i[m]=more[m];i.p=where;if(i.x>W||i.y>H||i.x+i.w<0||i.y+i.h<0||items.length>=${DECK_LIMITS.elements})return;items.push(i)}
function run(t,s,k){var c=color(s.color)||{color:"#000000",alpha:1};return{text:cased(t,s.textTransform).slice(0,${DECK_LIMITS.text}),color:c.color,size:Math.max(1,Math.min(1000,parseFloat(s.fontSize)*k*fit)),weight:parseInt(s.fontWeight,10)||400,italic:s.fontStyle!=="normal",underline:/underline/.test(s.textDecorationLine),font:family(s.fontFamily),spacing:(parseFloat(s.letterSpacing)||0)*k*fit}}
function runs(node,k,pre){var out=[[]];(function walk(x){for(var i=0;i<x.childNodes.length;i++){var c=x.childNodes[i];if(c.nodeType===3){var s=getComputedStyle(x),keep=/^pre/.test(s.whiteSpace),parts=keep?c.data.split("\n"):[c.data.replace(/\s+/g," ")];parts.forEach(function(t,j){if(j)out.push([]);if(t)out[out.length-1].push(run(t,s,k))})}else if(c.nodeType===1){if(c.tagName==="BR")out.push([]);else if(getComputedStyle(c).display!=="none")walk(c)}}})(node);
if(pre)out[0].unshift(pre);out.forEach(function(p){if(p.length){p[0].text=p[0].text.replace(/^\s+/,"");p[p.length-1].text=p[p.length-1].text.replace(/\s+$/,"")}for(var i=p.length-1;i>0;i--)if(/\s$/.test(p[i-1].text))p[i].text=p[i].text.replace(/^\s+/,"");});
out=out.map(function(p){return p.filter(function(r){return r.text})});while(out.length>1&&!out[out.length-1].length)out.pop();return out}
function measured(range){var l=range.getClientRects(),b=range.getBoundingClientRect(),tops=[];for(var i=0;i<l.length;i++){if(l[i].width<1)continue;var mid=(l[i].top+l[i].bottom)/2,hit=false;for(var j=0;j<tops.length;j++)if(mid>tops[j].a&&mid<tops[j].b){hit=true;break}if(!hit)tops.push({a:l[i].top,b:l[i].bottom})}return{rect:b,lines:Math.max(1,tops.length)}}
function tilted(range,line){var l=range.getClientRects(),a=turn*Math.PI/180,at=[];for(var i=0;i<l.length;i++){if(l[i].width<1)continue;var d=(l[i].top+l[i].bottom)/2*Math.cos(a)-(l[i].left+l[i].right)/2*Math.sin(a);if(!at.some(function(v){return Math.abs(v-d)<line/2}))at.push(d)}return Math.max(1,at.length)}
function height(s){var l=parseFloat(s.lineHeight),f=parseFloat(s.fontSize)||16;return Math.max(.5,Math.min(4,isNaN(l)?1.2:l/f))}
function side(s){return s.textAlign==="center"||s.textAlign==="-webkit-center"?"center":s.textAlign==="right"||s.textAlign==="end"?"right":s.textAlign==="justify"?"justify":"left"}
function text(el,range,s,o,z,k,paras){var m=measured(range),lh=height(s),r=upright(m.rect,turn);if(turn)m.lines=tilted(range,lh*parseFloat(s.fontSize)*k);if(!r.width||!paras.some(function(p){return p.runs.length}))return;var e=upright(el.getBoundingClientRect(),turn),pl=(parseFloat(s.paddingLeft)+parseFloat(s.borderLeftWidth))*k||0,pr=(parseFloat(s.paddingRight)+parseFloat(s.borderRightWidth))*k||0,flex=/flex|grid/.test(s.display),align=side(s),left=e.left+pl,width=e.width-pl-pr;
if(turn||flex||range.partial||s.display==="inline"){left=r.left;width=r.width;align=m.lines>1?align:/center/.test(s.justifyContent+s.justifyItems+s.placeItems)||align==="center"||turn?"center":align}
var middle=null;if(turn&&m.lines>1&&!flex&&s.display!=="inline"&&width<e.width-pl-pr){var a=turn*Math.PI/180,ux=Math.cos(a),uy=Math.sin(a),low=1/0,far=-1/0,q=range.getClientRects();
for(var i=0;i<q.length;i++){if(q[i].width<1)continue;var d=(q[i].top+q[i].bottom)/2*ux-(q[i].left+q[i].right)/2*uy;low=Math.min(low,d);far=Math.max(far,d)}
var along=(e.left+e.right)/2*ux+(e.top+e.bottom)/2*uy+(pl-pr)/2,down=(low+far)/2;width=e.width-pl-pr;left=along*ux-down*uy-width/2;middle=along*uy+down*ux;align=side(s)}
if(m.lines>1&&!turn&&!range.partial&&/balance/.test(s.textWrapStyle||s.textWrap||"")&&r.width<width){var w=Math.min(width,r.width*1.02);left=align==="center"?left+(width-w)/2:align==="right"?left+width-w:left;width=w}
var line=lh*parseFloat(s.fontSize)*k,all=m.lines*line,c=color(s.color),mid=middle===null?(r.top+r.bottom)/2:middle;
var gaps=0;paras.forEach(function(p,i){if(i<paras.length-1)gaps+=p.after*k});
put("text",{left:left,top:paras.length>1&&gaps?r.top-Math.max(0,(line-r.height/m.lines)/2):mid-all/2,width:width,height:all+gaps},o*(c?c.alpha:0),z,{lines:m.lines,align:align,lineHeight:lh,paragraphs:paras.map(function(p){return{runs:p.runs.slice(0,${DECK_LIMITS.runs}),list:p.list,after:Math.min(1000,p.after*k*fit)}}).slice(0,${DECK_LIMITS.paragraphs})})}
function corner(s,r,k){var v=s.borderTopLeftRadius||"0",n=parseFloat(v)||0;return Math.min(Math.min(r.width,r.height)/2,/%/.test(v)?n/100*Math.min(r.width,r.height):n*k)*fit}
function shadows(s,k){return split(s.boxShadow&&s.boxShadow!=="none"?s.boxShadow:"").map(function(l){var n=(l.match(/-?[\d.]+(e-?\d+)?px/g)||[]).map(function(v){return(parseFloat(v)||0)*k});return{inset:/\binset\b/.test(l),color:color(l.replace(/-?[\d.]+(e-?\d+)?px|\binset\b/g,"").trim()),x:n[0]||0,y:n[1]||0,blur:n[2]||0,spread:n[3]||0}}).filter(function(l){return l.color&&l.color.alpha>.02})}
function thrown(all){for(var i=0;i<all.length;i++){var l=all[i],b=Math.max(0,l.blur+Math.min(0,l.spread)),f=function(v){return Math.max(-500,Math.min(500,v*fit))};if(!l.inset&&(l.x||l.y||b))return{color:l.color.color,alpha:l.color.alpha,x:f(l.x),y:f(l.y),blur:f(b)}}return null}
function painted(s,r,k,vis){var css=["background-color","background-image","background-size","background-position","background-repeat","filter"].map(function(p){return p+":"+s.getPropertyValue(p)}).join(";").replace(/&/g,"&amp;").replace(/"/g,"'").replace(/</g,"&lt;"),w=r.width/k,h=r.height/k;return"data:image/svg+xml;charset=utf-8,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="'+vis.width+'" height="'+vis.height+'"><foreignObject x="0" y="0" width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="position:absolute;transform-origin:0 0;left:'+(r.left-vis.left)+"px;top:"+(r.top-vis.top)+"px;width:"+w+"px;height:"+h+"px;transform:scale("+k+");"+css+'"></div></foreignObject></svg>')}
function boxed(s,r,o,z,k,skip){var f=color(s.backgroundColor),rich=/(radial|conic)-gradient\(/.test(s.backgroundImage)&&!/url\(/.test(s.backgroundImage),g=rich?null:gradient(s.backgroundImage,r.width,r.height),pic=address(s.backgroundImage),lit=shadows(s,k),sides=["Top","Right","Bottom","Left"].map(function(d){var w=s["border"+d+"Style"]==="none"||s["border"+d+"Style"]==="hidden"?0:parseFloat(s["border"+d+"Width"])*k||0,c=color(s["border"+d+"Color"]);return{w:c?w:0,c:c}});
if(/url\(/.test(s.backgroundImage)&&!pic)outside++;
var even=sides.every(function(x){return x.w===sides[0].w&&(!x.w||x.c.color===sides[0].c.color)}),rad=corner(s,r,k),base=even?sides[0]:null;if(!even&&rad)sides.forEach(function(x){if(sides.filter(function(y){return y.w===x.w&&(!x.w||y.c.color===x.c.color)}).length===3)base=x});var b=base&&base.w?base:null,cut=base&&rad/fit*.6||0;
if(!skip&&(f||g||b)){var a=f&&!g?f.alpha:1,both=f&&b&&Math.abs(f.alpha-b.c.alpha)>.05;
if(both){put("box",r,o*f.alpha,z,{fill:f.color,gradient:g,stroke:null,strokeWidth:0,radius:rad,shadow:thrown(lit)});put("box",r,o*b.c.alpha,z,{fill:null,gradient:null,stroke:b.c.color,strokeWidth:Math.min(200,b.w*fit),radius:rad})}
else put("box",r,o*(f&&!g?a:b&&!g?b.c.alpha:1),z,{fill:f?f.color:null,gradient:g,stroke:b?b.c.color:null,strokeWidth:b?Math.min(200,b.w*fit):0,radius:rad,shadow:f||g?thrown(lit):null})}
if(!skip&&s.outlineStyle!=="none"&&parseFloat(s.outlineWidth)>0){var oc=color(s.outlineColor),ow=parseFloat(s.outlineWidth)*k,of=(parseFloat(s.outlineOffset)||0)*k+ow;if(oc)put("box",{left:r.left-of,top:r.top-of,width:r.width+of*2,height:r.height+of*2},o*oc.alpha,z,{fill:null,gradient:null,stroke:oc.color,strokeWidth:Math.min(200,ow*fit),radius:rad})}
if(!skip)for(var q=lit.length-1;q>=0;q--){var e=lit[q],n=e.spread;if(e.x||e.y||e.blur||n<=0)continue;put("box",e.inset?r:{left:r.left-n,top:r.top-n,right:r.right+n,bottom:r.bottom+n,width:r.width+n*2,height:r.height+n*2},o*e.color.alpha,z,{fill:null,gradient:null,stroke:e.color.color,strokeWidth:Math.min(200,n*fit),radius:rad?rad+(e.inset?0:n*fit):0})}
if(rich&&!skip){var vis=turn?r:within(r,clip);if(vis)put("picture",vis,o,z,{cut:vis!==r,src:painted(s,r,k,vis),fit:"fill",radius:rad||(clip&&!turn?clipRound:0)})}
if(pic)put("picture",r,o,z,{src:pic,fit:s.backgroundSize==="contain"?"contain":/^100% 100%$/.test(s.backgroundSize)?"fill":"cover",radius:rad});
if(!even)sides.forEach(function(x,i){if(!x.w||base&&x.w===base.w&&x.c.color===base.c.color)return;var q=i===0||i===2?{left:r.left+cut,top:i?r.bottom-x.w:r.top,width:r.width-cut*2,height:x.w}:{left:i===1?r.right-x.w:r.left,top:r.top+cut,width:x.w,height:r.height-cut*2};put("box",q,o*x.c.alpha,z,{fill:x.c.color,gradient:null,stroke:null,strokeWidth:0,radius:0})})}
function drawing(svg){var c=svg.cloneNode(true),a=[svg].concat([].slice.call(svg.querySelectorAll("*"))),b=[c].concat([].slice.call(c.querySelectorAll("*"))),keep=["fill","stroke","stroke-width","stroke-linecap","stroke-linejoin","stroke-dasharray","opacity","fill-opacity","stroke-opacity","font-family","font-size","font-weight","text-anchor","dominant-baseline","stop-color","stop-opacity","color","display","visibility","filter"];a.forEach(function(e,i){var s=getComputedStyle(e);b[i].setAttribute("style",keep.map(function(k){return k+":"+s.getPropertyValue(k)}).join(";"))});c.querySelectorAll("script,foreignObject").forEach(function(e){e.remove()});var r=svg.getBoundingClientRect();r=content(getComputedStyle(svg),r,1);c.setAttribute("xmlns","http://www.w3.org/2000/svg");c.setAttribute("width",r.width*2);c.setAttribute("height",r.height*2);if(!c.getAttribute("viewBox"))c.setAttribute("viewBox","0 0 "+r.width+" "+r.height);return"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(new XMLSerializer().serializeToString(c))}
function content(s,r,k){var v=function(d){return((parseFloat(s["padding"+d])||0)+(parseFloat(s["border"+d+"Width"])||0))*k},l=v("Left"),t=v("Top"),w=r.width-l-v("Right"),h=r.height-t-v("Bottom");return w>0&&h>0?{left:r.left+l,top:r.top+t,right:r.left+l+w,bottom:r.top+t+h,width:w,height:h}:r}
function walk(x,o,z,skip){var s=getComputedStyle(x),tag=x.tagName.toUpperCase(),leaning=turn,clipped=clip,bent=clipRound,above=where;where=pathIn(el,x);turn+=turned(s);one(x,o,z,skip,s,tag);turn=leaning;where=above;clip=clipped;clipRound=bent}
function one(x,o,z,skip,s,tag){var r=upright(x.getBoundingClientRect(),turn);
if(s.display==="none"||/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|ASIDE)$/.test(tag)&&(tag!=="ASIDE"||/notes/.test(x.className)))return;
if(s.display!=="contents"&&x.checkVisibility&&!x.checkVisibility())return;
o*=parseFloat(s.opacity);if(o<.02)return;var was=key,mine=links.indexOf(x);if(mine>=0)key=mine;
if(s.position!=="static"&&s.zIndex!=="auto")z=z+(parseInt(s.zIndex,10)||0);
var held=turn?null:cut(s,r);if(held&&r.width&&r.height){clip=within(held,clip);if(!clip){key=was;return}}
var k=x.offsetWidth?r.width/x.offsetWidth:1,seen=s.visibility!=="hidden"&&s.display!=="contents";
if(seen&&r.width&&r.height)boxed(s,r,o,z,k,skip);
if(!turn&&s.overflow!=="visible"&&r.width&&r.height&&tag!=="SVG")clipRound=corner(s,r,k),clip=within({left:r.left<=1?-1e5:r.left,top:r.top<=1?-1e5:r.top,right:r.right>=W-1?1e5:r.right,bottom:r.bottom>=H-1?1e5:r.bottom},clip)||{left:-1,top:-1,right:-1,bottom:-1};
if(tag==="IMG"){if(seen&&r.width&&x.naturalWidth){var src=x.currentSrc||x.src,ps=x.parentElement?getComputedStyle(x.parentElement):s;if(/^data:image\//.test(src))put("picture",content(s,r,k),o,z,{src:src,fit:s.objectFit==="cover"?"cover":s.objectFit==="contain"?"contain":"fill",radius:corner(s,r,k)||(ps.overflow!=="visible"?corner(ps,r,k):0)})}else if(/^https?:/.test(x.getAttribute("src")||""))outside++}
else if(tag==="SVG"){if(seen&&r.width&&r.height)put("picture",content(s,r,k),o,z,{src:drawing(x),fit:"contain",radius:0})}
else if(tag==="CANVAS"){working++;try{if(seen&&r.width)put("picture",r,o,z,{src:x.toDataURL("image/png"),fit:"fill",radius:corner(s,r,k)})}catch(e){}}
else if(/^(VIDEO|AUDIO|IFRAME|OBJECT|EMBED)$/.test(tag))outside++;
else if(/^(INPUT|TEXTAREA|SELECT)$/.test(tag)){working++;var v=tag==="SELECT"?(x.selectedOptions[0]||{}).textContent||"":/^(checkbox|radio|range|color|file|hidden)$/.test(x.type)?"":x.type==="date"&&x.valueAsDate?x.valueAsDate.toLocaleDateString(document.documentElement.lang||undefined,{timeZone:"UTC"}):x.value||x.placeholder||"";if(seen&&v.trim()&&r.width){var h=height(s)*parseFloat(s.fontSize)*k,l=(parseFloat(s.paddingLeft)+parseFloat(s.borderLeftWidth))*k;put("text",{left:r.left+l,top:tag==="TEXTAREA"?r.top+(parseFloat(s.paddingTop)||0)*k:r.top+(r.height-h)/2,width:Math.max(1,r.width-l*2),height:h},o,z,{lines:1,align:side(s),lineHeight:height(s),paragraphs:[{runs:[run(v.trim(),s,k)],list:null,after:0}]})}}
else{var before=seen?pseudo(x,"::before"):null,pre=null;
if(before&&before.style.position==="absolute"){placed(before,r,o,z,k);before=null}
if(before&&before.text.trim())pre=run(before.text+(/\s$/.test(before.text)?"":" "),before.style,k);
var list=(tag==="UL"||tag==="OL")&&x.children.length&&[].every.call(x.children,function(c){return c.tagName==="LI"&&leaf(c)&&!pseudo(c,"::before")&&getComputedStyle(c).listStyleType!=="none"&&getComputedStyle(c).display==="list-item"&&!color(getComputedStyle(c).backgroundColor)&&!parseFloat(getComputedStyle(c).borderBottomWidth)});
if(list){var range=document.createRange();range.selectNodeContents(x);var kids=[].slice.call(x.children),paras=[];kids.forEach(function(c,i){var gap=i<kids.length-1?Math.max(0,kids[i+1].getBoundingClientRect().top-c.getBoundingClientRect().bottom)/k:0;runs(c,k).forEach(function(p,j,all){paras.push({runs:p,list:j?null:tag==="OL"?"number":"bullet",after:j===all.length-1?gap:0})})});var s0=getComputedStyle(kids[0]);text(x,range,{color:s0.color,fontSize:s0.fontSize,lineHeight:s0.lineHeight,textAlign:s0.textAlign,display:"block",paddingLeft:"0",paddingRight:s.paddingRight,borderLeftWidth:"0",borderRightWidth:"0"},o,z,k,paras)}
else if(seen&&leaf(x)){var g=document.createRange();g.selectNodeContents(x);text(x,g,s,o,z,k,runs(x,k,pre).map(function(p){return{runs:p,list:null,after:0}}));}
else{if(pre&&seen)put("text",{left:r.left+(parseFloat(s.paddingLeft)||0)*k,top:r.top+(parseFloat(s.paddingTop)||0)*k,width:Math.max(pre.size*pre.text.length,1),height:pre.size*1.3},o,z,{lines:1,align:"left",lineHeight:1.2,paragraphs:[{runs:[pre],list:null,after:0}]});
for(var i=0;i<x.childNodes.length;i++){var c=x.childNodes[i];if(c.nodeType===3){if(seen&&c.data.trim()){var t=document.createRange();t.selectNodeContents(c);t.partial=true;text(x,t,s,o,z,k,[{runs:[run(c.data.replace(/\s+/g," ").trim(),s,k)],list:null,after:0}])}}else if(c.nodeType===1)walk(c,o,z,false)}}
var after=seen?pseudo(x,"::after"):null;if(after&&after.style.position==="absolute")placed(after,r,o,z,k)}
key=was}
function placed(p,r,o,z,k){var s=p.style,w=parseFloat(s.width)||0,h=parseFloat(s.height)||0,q={left:r.left+(parseFloat(s.left)||0)*k,top:r.top+(parseFloat(s.top)||0)*k,width:w*k,height:h*k};if(!w||!h)return;q.right=q.left+q.width;q.bottom=q.top+q.height;o*=parseFloat(s.opacity);if(s.zIndex!=="auto")z+=parseInt(s.zIndex,10)||0;boxed(s,q,o,z,k,false);if(p.text.trim())put("text",q,o,z,{lines:1,align:/center/.test(s.justifyContent+s.placeItems)?"center":side(s),lineHeight:height(s),paragraphs:[{runs:[run(p.text.trim(),s,k)],list:null,after:0}]})}
var links=buttons(el),bg=null,bgg=null,covers=top.width>=W*.95&&top.height>=H*.85,y=covers?el:el.parentElement;
/* What's behind it and its notes don't change with what's done on it. */
if(!only){for(;y;y=y.parentElement){var bs=getComputedStyle(y),bc=color(bs.backgroundColor),gg=gradient(bs.backgroundImage,W,H);if(gg&&!bgg)bgg=gg;if(bc&&bc.alpha>.9){bg=bc.color;break}if(gg)break}
var back=behind(el,covers);if(back){bg=back.color;bgg=null}}
walk(el,1,0,covers);
items.forEach(function(i,n){i.n=n});items.sort(function(a,b){return a.z-b.z||a.n-b.n});items.forEach(function(i){delete i.z;delete i.n});if(only)return{items:items};
var note=el.querySelector("aside.notes,.notes,.speaker-notes"),said=note&&getComputedStyle(note).display==="none"?note.textContent:el.getAttribute("data-notes")||"";
return{page:n,background:{color:bg||(bgg?bgg.stops[0].color:"#ffffff"),gradient:bgg,src:back?back.src:null},items:items,notes:said.replace(/[ \t]+/g," ").trim().slice(0,${DECK_LIMITS.notes}),outside:outside,working:working}}
function behind(el,covers){var W=innerWidth,H=innerHeight,stack=document.elementsFromPoint(W/2,H/2),from=stack.indexOf(el),layers=[],drawn=false,last=null;if(from<0)return null;
var html=document.documentElement,lent=!color(getComputedStyle(html).backgroundColor)&&getComputedStyle(html).backgroundImage==="none";
for(var i=covers?from:from+1;i<=stack.length;i++){var y=i<stack.length?stack[i]:lent?document.body:null;if(!y||(y===document.body&&lent&&i<stack.length))continue;
if(el!==y&&el.contains(y))continue;var r=y.getBoundingClientRect(),root=y===html||y===document.body;if(!root&&(r.width<W*.95||r.height<H*.85))continue;
var s=getComputedStyle(y),o=1;for(var a=y;a;a=a.parentElement)o*=parseFloat(getComputedStyle(a).opacity);if(o<.02)continue;
if(/^(CANVAS|IMG|VIDEO)$/i.test(y.tagName)){layers.push({o:o,r:r,el:y,s:s});drawn=true}
var pic=address(s.backgroundImage),g=gradient(s.backgroundImage,W,H),c=color(s.backgroundColor);
if(pic&&i!==from){var im=held[pic];if(im&&im.naturalWidth){layers.push({o:o,r:root?{left:0,top:0,width:W,height:H}:r,el:im,s:{objectFit:s.backgroundSize==="contain"?"contain":"cover"}});drawn=true}}
if(g)layers.push({o:o,g:g});if(c){layers.push({o:o*c.alpha,c:c.color});if(c.alpha*o>.98)break}}
if(!drawn)return null;
var k=Math.min(1,1920/W),b=document.createElement("canvas");b.width=Math.round(W*k);b.height=Math.round(H*k);var x=b.getContext("2d");x.scale(k,k);x.fillStyle="#ffffff";x.fillRect(0,0,W,H);
layers.reverse().forEach(function(l){x.globalAlpha=Math.min(1,l.o);if(l.c){x.fillStyle=l.c;x.fillRect(0,0,W,H)}
else if(l.g){var a=l.g.angle*Math.PI/180,n=(Math.abs(W*Math.sin(a))+Math.abs(H*Math.cos(a)))/2,q=x.createLinearGradient(W/2-Math.sin(a)*n,H/2+Math.cos(a)*n,W/2+Math.sin(a)*n,H/2-Math.cos(a)*n);l.g.stops.forEach(function(t){var h=t.color;q.addColorStop(t.at,"rgba("+[1,3,5].map(function(j){return parseInt(h.slice(j,j+2),16)}).join(",")+","+t.alpha+")")});x.fillStyle=q;x.fillRect(0,0,W,H)}
else{var w=l.el.naturalWidth||l.el.videoWidth||l.el.width,h=l.el.naturalHeight||l.el.videoHeight||l.el.height,f=l.s.objectFit,m=f==="cover"?Math.max(l.r.width/w,l.r.height/h):f==="contain"?Math.min(l.r.width/w,l.r.height/h):0;if(!w||!h)return;
x.save();x.beginPath();x.rect(l.r.left,l.r.top,l.r.width,l.r.height);x.clip();try{if(m)x.drawImage(l.el,l.r.left+(l.r.width-w*m)/2,l.r.top+(l.r.height-h*m)/2,w*m,h*m);else x.drawImage(l.el,l.r.left,l.r.top,l.r.width,l.r.height)}catch(e){}x.restore()}});
try{var t=document.createElement("canvas");t.width=32;t.height=18;var u=t.getContext("2d",{willReadFrequently:true});u.drawImage(b,0,0,32,18);var d=u.getImageData(0,0,32,18).data,lo=[255,255,255],hi=[0,0,0],sum=[0,0,0];for(i=0;i<d.length;i+=4)for(var j=0;j<3;j++){var v=d[i+j];if(v<lo[j])lo[j]=v;if(v>hi[j])hi[j]=v;sum[j]+=v}
return{color:"#"+sum.map(function(v){return("0"+Math.round(v/576).toString(16)).slice(-2)}).join(""),src:Math.max(hi[0]-lo[0],hi[1]-lo[1],hi[2]-lo[2])>4?b.toDataURL("image/jpeg",.92):null}}catch(e){return null}}
function buttons(el){return[].slice.call(el.querySelectorAll("button,a[href^='#'],a[onclick],[onclick],[role=button],[data-goto],[data-target],[data-slide-to]")).slice(0,200)}
function wait(ms){return new Promise(function(r){later.call(window,r,ms)})}
function frame(){return new Promise(function(r){var t=later.call(window,r,100);raf(function(){drop.call(window,t);r()})})}
function ended(){if(document.getAnimations)document.getAnimations().forEach(function(a){try{a.finish()}catch(e){try{a.cancel()}catch(x){}}})}
function place(x){var r=x.getBoundingClientRect();return[r.left,r.top,r.width,r.height].map(Math.round).join()+","+Math.round(parseFloat(getComputedStyle(x).opacity)*50)}
function inside(el){var a=el.querySelectorAll("*"),o=[],by=Math.max(1,Math.floor(a.length/80));for(var i=0;i<a.length;i+=by)o.push(place(a[i]));return o.join(";")}
var spare=60000;
async function settled(el){await wait(60);var began=clock(),view=null,all=null,still=0,quiet=0;
while(spare>0&&clock()-began<4000){ended();var v=place(el),a=inside(el),ms=clock()-began;still=v===view?still+1:0;quiet=v===view&&a===all?quiet+1:0;if(!soonest.size&&(quiet>=2||still>=2&&ms>1500))break;view=v;all=a;await wait(30)}
spare-=clock()-began;await frame();ended()}
function leans(x){var t=0;for(;x&&x!==document.documentElement;x=x.parentElement)t+=turned(getComputedStyle(x));return t}
function lies(from,to){if(!from||!to||from===to)return null;var a=from.getBoundingClientRect(),b=to.getBoundingClientRect();if(!a.width||!a.height||!b.width||!b.height)return null;var p=leans(from),q=leans(to),u=upright(a,p),v=upright(b,q),dx=(b.left+b.right-a.left-a.right)/2,dy=(b.top+b.bottom-a.top-a.bottom)/2,t=-p*Math.PI/180,n=function(z){return Math.round(z*1000)/1000};
return{x:n((dx*Math.cos(t)-dy*Math.sin(t))/u.width),y:n((dx*Math.sin(t)+dy*Math.cos(t))/u.height),scale:Math.max(.05,Math.min(20,n(v.width/u.width))),turn:n((q-p)%360)}}
function pathIn(el,x){var p=[];for(;x&&x!==el;x=x.parentElement)p.unshift([].indexOf.call(x.parentElement.children,x));return"/"+p.map(function(n){return n+"/"}).join("")}
function look(i){return[i.kind,i.p,i.kind==="text"?i.paragraphs.map(function(p){return p.runs.map(function(r){return r.text+r.color+Math.round(r.size)}).join("")}).join("|"):i.kind==="picture"?i.src:[i.fill,i.stroke,i.gradient&&JSON.stringify(i.gradient)].join(),Math.round(i.w/4),Math.round(i.h/4),Math.round(i.rotate),Math.round(i.opacity*20)].join("~")}
async function press(){if(window.Reveal&&typeof Reveal.nextFragment==="function"&&document.querySelector(".reveal")){try{Reveal.nextFragment()}catch(e){}}else key("ArrowRight");await wait(20)}
async function built(el,n,said){var all=said.items,here=all.map(function(i){i.on=0;i.off=null;i.to=[];i.l=look(i);i.at0=[i.x,i.y];return i});
function follow(next,c,at){var left=here.slice(),now=[],last=null,changed=false;
next.forEach(function(i){i.l=look(i);var j=left.findIndex(function(o){return o.l===i.l&&Math.abs(o.at0[0]-i.x)<3&&Math.abs(o.at0[1]-i.y)<3});if(j<0)j=left.findIndex(function(o){return o.l===i.l});
if(j>=0){var o=left.splice(j,1)[0];if(Math.hypot(o.at0[0]-i.x,o.at0[1]-i.y)>=3&&o.to.length<${HTML_READ_CLICKS * 4}){o.to.push({on:c,at:at,x:i.x-o.at0[0],y:i.y-o.at0[1]});o.at0=[i.x,i.y];changed=true}now.push(last=o)}
else if(all.length<${DECK_LIMITS.elements}){i.on=c;i.at=at;i.off=null;i.to=[];i.key=-1;i.at0=[i.x,i.y];changed=true;all.splice(last?all.indexOf(last)+1:0,0,i);now.push(last=i)}});
left.forEach(function(o){o.off=c;o.gone=at;changed=true});here=now;return changed}
var clicks=0;calm=false;for(var c=1;c<=${HTML_READ_CLICKS}&&spare>0;c++){var t0=clock(),since=0,changed=false,seen=0;await press();if(at()!==n)break;
if(soonest.size){ended();changed=follow(read(el,n,true).items,c,0);seen=fired;while(soonest.size&&clock()-t0<4000){if(fired!==seen){seen=fired;var t=Math.round((clock()-t0)*${FAST}/50)/20;ended();if(follow(read(el,n,true).items,c,t)){changed=true;since=t}}await wait(8)}}
await settled(el);if(follow(read(el,n,true).items,c,since))changed=true;if(!changed)break;clicks=c}
calm=true;known[n]=all.map(function(i){var k={p:i.p,on:i.on,off:i.off,cut:!!i.cut};delete i.p;delete i.l;delete i.at0;delete i.cut;return k});known[n].clicks=clicks;return said}
var known={},met=new WeakSet();
function stand(t,el){var r=t.getBoundingClientRect(),b=el.getBoundingClientRect(),k=b.width/innerWidth||1,s=getComputedStyle(t),o=1;for(var x=t;x&&x!==el;x=x.parentElement)o*=parseFloat(getComputedStyle(x).opacity);return{x:((r.left+r.right)/2-b.left)/k,y:((r.top+r.bottom)/2-b.top)/k,w:r.width/k,h:r.height/k,o:o,turn:turned(s)}}
function motion(el,n,on){var found=new Map(),moves=[],other=0,falls=new Map();
document.getAnimations().forEach(function(a){var e=a.effect,t=e&&e.target;if(!t||e.pseudoElement||t===el||!el.contains(t)||met.has(a))return;met.add(a);if(!n&&!on&&a.effect.getComputedTiming().iterations!==Infinity&&!(window.CSSAnimation&&a instanceof CSSAnimation))return;if(!found.has(t))found.set(t,[]);found.get(t).push(a)});
found.forEach(function(list,t){try{var p=pathIn(el,t),items=[];known[n].forEach(function(k,i){if(k.on===on&&k.p.indexOf(p)===0)items.push(i)});if(moves.length>=${DECK_LIMITS.elements})return;
var sets=[[],[]];list.forEach(function(a){a.pause();sets[a.effect.getComputedTiming().iterations===Infinity?1:0].push(a)});var goes=[];if(on)known[n].forEach(function(k,i){if(k.off===on&&k.on<on&&k.p.indexOf(p)===0)goes.push(i)});if(!items.length&&!goes.length&&!sets[1].length)return;
if(sets[1].length){var a=sets[1][0],c=a.effect.getComputedTiming(),d=Number(c.duration)*(/alternate/.test(c.direction)?2:1),seen=[],spun=0;if(d>50){for(var i=0;i<=16;i++){a.currentTime=c.delay+d*Math.min(i/16,.999);seen.push(stand(t,el));if(i){var g=seen[i].turn-seen[i-1].turn;if(g>180)g-=360;if(g<-180)g+=360;spun+=g}}
var span=function(f){var v=seen.map(f);return Math.max.apply(0,v)-Math.min.apply(0,v)},dx=span(function(v){return v.x}),dy=span(function(v){return v.y}),dt=span(function(v){return v.turn}),ds=span(function(v){return Math.abs(v.turn-seen[0].turn)<1?v.w:seen[0].w})/Math.max(1,seen[0].w),cut=items.some(function(i){return known[n][i].cut}),H=innerHeight,m=null;
if(dy>H*.35&&Math.abs(seen[16].y-seen[0].y)>H*.35){var up=t.parentElement;if(!falls.has(up))falls.set(up,[]);falls.get(up).push.apply(falls.get(up),items.length?items:[-1]);return}if(!items.length)return;
if(Math.abs(spun)>300)m=["spin",Math.round(spun/360)*360];else if(dt>1)m=["sway",dt/5];else if(Math.max(dx,dy)>3)m=dy>=dx?["float",dy/2/(H*.014)]:["drift",dx/2/(H*.0336)];else if(ds>.01)m=["pulse",ds/.06];
if(m&&!cut)moves.push({items:items,kind:"loop",effect:m[0],direction:null,delay:0,duration:Math.max(.2,Math.min(60,d/1000)),amount:m[0]==="spin"?m[1]:Math.round(Math.max(.2,Math.min(5,m[1]))*100)/100});else other++}a.currentTime=0}
if(sets[0].length){var first=Infinity,end=0;sets[0].forEach(function(a){var c=a.effect.getComputedTiming();first=Math.min(first,c.delay);end=Math.max(end,Number(c.endTime)||0);a.currentTime=c.delay});var was=stand(t,el),gone=null;
/* Going: seen until it can't be, which can be long before all of it is over. */
if(goes.length&&was.o>.02)for(var q=1;q<=16;q++){var z=first+(end-first)*q/16;sets[0].forEach(function(a){a.currentTime=Math.min(z,Number(a.effect.getComputedTiming().endTime)-.01)});var g=stand(t,el);if(g.o<.08){gone=g;end=z;break}}
sets[0].forEach(function(a){a.finish()});var is=stand(t,el);if(is.o<=.02&&gone)is=gone;is.o=is.o<.08&&goes.length?0:is.o;var x=was.x-is.x,y=was.y-is.y,far=Math.hypot(x,y),shown=is.o>.02,m=null;
if(end-first<30)return;
if(!shown){if(goes.length&&was.o>.02){var small=is.w<was.w*.6&&is.h<was.h*.6,stays=far>8&&is.x>0&&is.x<innerWidth&&is.y>0&&is.y<innerHeight;
moves.push({items:goes,kind:"exit",effect:small?"zoom":far>8&&!stays?"fly":"fade",direction:far>8&&!stays&&!small?Math.abs(x)>=Math.abs(y)?x<0?"right":"left":y<0?"down":"up":null,by:stays?[-x,-y]:null,delay:Math.max(0,Math.min(60,first/1000)),duration:Math.max(.1,Math.min(60,(end-first)/1000)),amount:null})}return}if(!items.length)return;
var grown=Math.min(was.w,was.h)>0&&was.h>=is.h*.95&&was.w>=is.w*.95;if(far>8&&(grown||was.o<.02||was.w>=is.w*.95&&was.h>=is.h*.95))m=[far>Math.min(innerWidth,innerHeight)*.5?"fly":"float",Math.abs(x)>=Math.abs(y)?x>0?"right":"left":y>0?"down":"up"];else if(was.w<is.w*.9&&was.h<is.h*.9)m=["zoom",null];else if(was.h<is.h*.6&&Math.abs(was.w-is.w)<8)m=["wipe",y>0?"down":"up"];else if(was.w<is.w*.6&&Math.abs(was.h-is.h)<8)m=["wipe",x>0?"right":"left"];else if(was.o<is.o*.5)m=["fade",null];else if(Math.abs(was.turn-is.turn)>2||Math.abs(was.w-is.w)>8){if(!met.has(t)){met.add(t);other++}return}else return;
moves.push({items:items,kind:"entrance",effect:m[0],direction:m[1],delay:Math.max(0,Math.min(60,first/1000)),duration:Math.max(.1,Math.min(60,(end-first)/1000)),amount:null})}}catch(e){other++}});
falls.forEach(function(pieces,up){var p=pathIn(el,up);for(;pieces.length>2&&p;p=p.length>1?p.replace(/[^\/]+\/$/,""):""){var under=[];known[n].forEach(function(k,i){if(k.on<=on&&k.p.indexOf(p)===0&&pieces.indexOf(i)<0)under.push(i)});if(under.length){moves.push({items:under,kind:"emphasis",effect:"confetti",direction:null,delay:0,duration:2.8,amount:null});return}}other++});
moves.forEach(function(m){m.on=on});return{page:n,moves:moves,other:other}}
function seenFrom(el){var r=el.getBoundingClientRect(),p=leans(el),u=upright(r,p),k=u.width/innerWidth;if(!(k>0))return null;var a=-p*Math.PI/180,dx=innerWidth/2-(r.left+r.right)/2,dy=innerHeight/2-(r.top+r.bottom)/2;return{k:k,p:p,x:(dx*Math.cos(a)-dy*Math.sin(a))/u.width,y:(dx*Math.sin(a)+dy*Math.cos(a))/u.height,scale:1/k,turn:-p}}
var drawn=null,pen=[],at0=null;
(function(){var c=window.CanvasRenderingContext2D&&CanvasRenderingContext2D.prototype;if(!c)return;
function wrap(name,f){var own=c[name];if(own)c[name]=function(){if(drawn)try{f(this,arguments)}catch(e){}return own.apply(this,arguments)}}
function on(x,p,q){var m=x.getTransform(),e=x.canvas,r=e.getBoundingClientRect();return[(m.a*p+m.c*q+m.e)*r.width/e.width+r.left,(m.b*p+m.d*q+m.f)*r.height/e.height+r.top]}
function big(x){var e=x.canvas;return e.isConnected&&e.getBoundingClientRect().width>innerWidth*.9}
function size(x){var m=x.getTransform();return Math.hypot(m.a,m.b)*x.canvas.getBoundingClientRect().width/x.canvas.width}
wrap("beginPath",function(){pen=[]});
wrap("moveTo",function(x,a){pen.push([on(x,a[0],a[1])])});
wrap("lineTo",function(x,a){if(pen.length)pen[pen.length-1].push(on(x,a[0],a[1]))});
wrap("bezierCurveTo",function(x,a){if(!pen.length)return;var l=pen[pen.length-1],m=x.getTransform().inverse(),z=l[l.length-1],p=on(x,a[0],a[1]),q=on(x,a[2],a[3]),e=on(x,a[4],a[5]);for(var i=1;i<=12;i++){var t=i/12,u=1-t;l.push([0,1].map(function(j){return u*u*u*z[j]+3*u*u*t*p[j]+3*u*t*t*q[j]+t*t*t*e[j]}))}});
wrap("stroke",function(x){var c=color(x.strokeStyle);if(!c||!big(x)||pen.length>200)return;pen.forEach(function(l){if(l.length>1)drawn.push({kind:"line",points:l.slice(0,60),color:c.color,opacity:c.alpha*x.globalAlpha,width:x.lineWidth*size(x)})})});
wrap("fillText",function(x,a){var c=color(x.fillStyle),t=String(a[0]).trim(),m=/^(?:italic |normal )*(\d+|bold|normal)?\s*([\d.]+)px\s+(.*)$/.exec(x.font);if(!c||!t||!m||!big(x))return;var w=x.measureText(a[0]),f=parseFloat(m[2]),mx=a[1]+(w.actualBoundingBoxRight-w.actualBoundingBoxLeft)/2,my=a[2]+(w.actualBoundingBoxDescent-w.actualBoundingBoxAscent)/2,p=on(x,mx,my);drawn.push({kind:"words",text:t.slice(0,200),px:p[0],py:p[1],size:f*size(x),weight:m[1]==="bold"?700:parseInt(m[1],10)||400,font:family(m[3]),color:c.color,opacity:c.alpha*x.globalAlpha})})})();
function onPage(el,x,y,v){var W=innerWidth,H=innerHeight,r=el.getBoundingClientRect(),a=-v.p*Math.PI/180,dx=x-(r.left+r.right)/2,dy=y-(r.top+r.bottom)/2;return[(dx*Math.cos(a)-dy*Math.sin(a))/v.k+W/2,(dx*Math.sin(a)+dy*Math.cos(a))/v.k+H/2]}
function besides(el,v,into){var W=innerWidth,H=innerHeight;drawn.forEach(function(d){if(d.kind==="words"){var c=onPage(el,d.px,d.py,v),id="w"+d.text,was=into.get(id);
if(was){was.moved=Math.max(was.moved,Math.hypot(c[0]-was.x0,c[1]-was.y0));was.x=c[0];was.y=c[1];was.size=d.size/v.k;was.opacity=Math.max(was.opacity,d.opacity)}else into.set(id,{kind:"words",text:d.text,x:c[0],y:c[1],x0:c[0],y0:c[1],moved:0,size:d.size/v.k,weight:d.weight,font:d.font,color:d.color,opacity:d.opacity})}
else{var l=d.points.map(function(p){return onPage(el,p[0],p[1],v)}),e=l[l.length-1],id=null;into.forEach(function(o,k){if(o.kind==="line"&&o.points.length===l.length){var z=o.points[l.length-1];if(Math.hypot(z[0]-e[0],z[1]-e[1])<W*.1)id=k}});if(id===null)id="l"+into.size;var was=into.get(id);if(was){was.points=l;was.opacity=Math.max(was.opacity,d.opacity);was.width=Math.min(was.width,d.width/v.k)}else into.set(id,{kind:"line",points:l,color:d.color,opacity:d.opacity,width:d.width/v.k})}});drawn=[]}
/* Words and lines that lie beside this page and not on it: a line that comes to it, words nearer to it than a page away. */
function nearby(into){var W=innerWidth,H=innerHeight,out=[];into.forEach(function(d){if(d.opacity<.03||out.length>=20)return;if(d.kind==="words"){var ox=Math.abs(d.x-W/2)/W,oy=Math.abs(d.y-H/2)/H;if(ox>.8||oy>.95||ox<.45&&oy<.45)return;out.push({kind:"words",text:d.text,x:d.x,y:d.y,size:Math.min(2000,d.size),weight:d.weight,font:d.font,color:d.color,opacity:Math.min(1,d.opacity),far:d.moved>W*.02})}
else{var e=d.points[d.points.length-1],b=d.points[0],inside=function(p){return p[0]>W*.06&&p[0]<W*.94&&p[1]>H*.06&&p[1]<H*.94};if(e[0]<-W*.06||e[0]>W*1.06||e[1]<-H*.06||e[1]>H*1.06||inside(e)||inside(b)||Math.hypot(e[0]-b[0],e[1]-b[1])<W*.05)return;out.push({kind:"line",points:d.points.map(function(p){return[Math.round(p[0]),Math.round(p[1])]}),color:d.color,opacity:Math.min(1,d.opacity),width:Math.max(.1,Math.min(200,d.width))})}});return out}
async function moving(list,style){style.disabled=true;calm=false;var until=clock()+45000;
for(var n=0;n<list.length&&clock()<until;n++){if(!known[n])continue;var el=list[n],from=n?n-1:1;calm=true;if(list.length>1){if(at()===from)go(from?from-1:1);go(from);await wait(20)}calm=false;
var t0=clock(),path=[],into=new Map(),still=0,last=null,said=null;if(n)drawn=[];go(n);
document.getAnimations().forEach(function(a){var t=a.effect&&a.effect.target;if(t&&!el.contains(t))a.playbackRate=${FAST}});await frame();await frame();
try{said=motion(el,n,0)}catch(e){said={page:n,moves:[],other:1}}
while(clock()-t0<2000&&still<4){var v=seenFrom(el);if(!v)break;var w=[v.x,v.y,v.scale,v.turn].map(function(z){return z.toFixed(4)}).join();if(w===last)still++;else{still=0;if(path.length<200)path.push({t:(clock()-t0)*${FAST}/1000,x:v.x,y:v.y,scale:v.scale,turn:v.turn})}last=w;try{if(n)besides(el,v,into)}catch(e){}await frame()}
drawn=null;if(n&&path.length>3)said.flight=path;said.beside=nearby(into);
for(var c=1;c<=(known[n].clicks||0)&&clock()<until;c++){var t1=clock();await press();do{await frame();try{var more=motion(el,n,c);said.moves=said.moves.concat(more.moves).slice(0,${DECK_LIMITS.elements});said.other+=more.other}catch(e){}}while(soonest.size&&clock()-t1<3000)}
post({type:"motion",motion:said})}
style.disabled=false;calm=true}
/* What works on a page: each button tried from the page as it comes, then those only there after its "next"; one that does no more than "next" counts only beside others: the part is over it, so it's in it too. */
var caught=null,eye=new MutationObserver(function(l){if(caught)l.forEach(function(m){caught.push(m.target)})});
function watch(el){eye.takeRecords();caught=[];eye.observe(el,{subtree:true,childList:true,characterData:true,attributes:true})}
function changed(paths){eye.takeRecords().forEach(function(m){caught.push(m.target)});eye.disconnect();var out=new Set();caught.forEach(function(x){while(x&&!paths.has(x))x=x.parentNode;if(x)out.add(paths.get(x))});caught=null;return out}
function fresh(n){go(n?n-1:1);go(n)}
async function calmed(){for(var i=0;soonest.size&&i<25;i++){ended();await wait(20)}ended()}
async function tried(el,n,links){var k=known[n];if(!k)return null;var clicks=k.clicks||0,acts=new Set(),same=new Set(),idle=new Set(),done=new Set(),sigs=[],paths,until=clock()+9000;
function map(){paths=new Map();paths.set(el,"/");[].forEach.call(el.querySelectorAll("*"),function(x){paths.set(x,pathIn(el,x))})}
function sig(){return read(el,n,true).items.filter(function(i){var on=false;idle.forEach(function(p){if(i.p.indexOf(p)===0)on=true});return!on}).map(function(i){return look(i)+Math.round(i.x/3)+","+Math.round(i.y/3)}).sort().join("|")}
async function state(c){fresh(n);for(var i=0;i<c&&at()===n;i++)await press();await calmed()}
function seen(x){var r=x.getBoundingClientRect(),s=getComputedStyle(x);return r.width>1&&r.height>1&&s.visibility!=="hidden"&&!x.disabled&&!/^(submit|reset)$/.test(x.getAttribute("type")||"")&&r.right>0&&r.bottom>0&&r.left<innerWidth&&r.top<innerHeight}
function shut(){var had=false;[].forEach.call(document.querySelectorAll("dialog[open]"),function(d){had=true;try{d.close()}catch(e){}});return had}
await state(0);map();var buttonsAt0=buttons(el).length;if(!buttonsAt0&&!el.querySelector("input,select,textarea"))return null;
watch(el);await wait(450);changed(paths).forEach(function(p){idle.add(p)});
for(var c=0;c<=clicks;c++){await state(c);if(at()!==n)break;sigs.push(sig())}
for(c=0;c<sigs.length&&clock()<until;c++){var clean=false,now,once=new Set();for(var guard=0;guard<80&&clock()<until;guard++){if(!clean){await state(c);map();clean=true}
var all=buttons(el).concat([].slice.call(el.querySelectorAll("input,select,textarea"))),one=null;for(var i=0;i<all.length;i++)if(paths.has(all[i])&&!done.has(paths.get(all[i]))&&!once.has(paths.get(all[i]))&&seen(all[i])){one=all[i];break}
if(!one)break;var own=paths.get(one),field=/^(INPUT|SELECT|TEXTAREA)$/.test(one.tagName)&&!/^(button|checkbox|radio)$/.test(one.type);once.add(own);watch(el);
try{if(field){if(one.type==="range")one.value=one.value===one.max?one.min:one.max;else if(one.tagName==="SELECT")one.selectedIndex=(one.selectedIndex+1)%Math.max(1,one.options.length);else if(/^(number|text|search|)$/.test(one.type))one.value="1";["input","change"].forEach(function(t){one.dispatchEvent(new Event(t,{bubbles:true}))})}else one.click()}catch(e){}
await wait(12);if(at()!==n){if(!c&&i<buttonsAt0)links.push({page:n,key:i,to:at()});changed(paths);done.add(own);clean=false;continue}
if(shut()){changed(paths);acts.add(own);done.add(own);continue}
await calmed();var what=changed(paths);idle.forEach(function(p){what.delete(p)});if(!what.size&&!field)continue;clean=false;
if(!field){now=sig();if(now===sigs[c+1]){done.add(own);same.add(own);what.forEach(function(p){same.add(p)})}if(now===sigs[c]||now===sigs[c+1])continue}acts.add(own);done.add(own);what.forEach(function(p){acts.add(p)})}}
if(!acts.size)return null;same.forEach(function(p){acts.add(p)});idle.forEach(function(p){acts.add(p)});
await state(0);map();var at0=new Map();paths.forEach(function(p,x){at0.set(p,x)});var nodes=new Set();acts.forEach(function(p){var x=at0.get(p);while(x&&x!==el&&inline(x)&&!/^(BUTTON|INPUT|SELECT)$/.test(x.tagName))x=x.parentElement;if(x)nodes.add(x)});
function painted(x){var s=getComputedStyle(x),r=x.getBoundingClientRect(),b=color(s.backgroundColor);return(b&&b.alpha>.05||s.backgroundImage!=="none"||parseFloat(s.borderTopWidth)>0&&s.borderTopStyle!=="none"||s.boxShadow!=="none")&&(r.width<innerWidth*.95||r.height<innerHeight*.85)}
function regions(x){if(x!==el&&(nodes.has(x)&&x!==el.firstElementChild||painted(x)))return[x];var o=[];[].forEach.call(x.children,function(y){var has=false;nodes.forEach(function(z){if(y.contains(z))has=true});if(has)o=o.concat(regions(y))});return o}
var parts=regions(el);if(!parts.length||parts.length>60)return null;var ways=parts.map(function(x){return paths.get(x)}),l=1/0,t=1/0,q=-1/0,b=-1/0;
for(c=0;c<sigs.length;c++){if(c)await state(c);ways.forEach(function(p){var x=el;p.split("/").forEach(function(i){if(i&&x)x=x.children[+i]});if(!x)return;var r=x.getBoundingClientRect();if(!r.width||!r.height)return;l=Math.min(l,r.left);t=Math.min(t,r.top);q=Math.max(q,r.right);b=Math.max(b,r.bottom)})}
l=Math.max(0,l-100);t=Math.max(0,t-100);q=Math.min(innerWidth,q+100);b=Math.min(innerHeight,b+100);if(q-l<2||b-t<2)return null;
var mine=[];k.forEach(function(i,m){if(ways.some(function(p){return i.p.indexOf(p)===0}))mine.push(m)});
return{page:n,paths:ways,items:mine,x:l,y:t,w:q-l,h:b-t}}
function holds(el){return!!(el.textContent.trim()||el.querySelector("img,svg,canvas,video"))}
var held={};
async function hold(){var a=document.querySelectorAll("*"),wait=[];for(var i=0;i<a.length&&wait.length<20;i++){var p=address(getComputedStyle(a[i]).backgroundImage);if(p&&!held[p]){var m=held[p]=new Image();m.src=p;if(m.decode)wait.push(m.decode().catch(function(){}))}}await Promise.all(wait)}
function fonts(){var out=[];(function each(rules){[].forEach.call(rules,function(r){if(r.type!==5){if(r.cssRules)try{each(r.cssRules)}catch(e){}return}
var s=r.style,v=function(p){return s.getPropertyValue(p)||""},m=/url\("?(data:[^")]+)"?\)/.exec(v("src")),w=(v("font-weight")||"400").replace(/bold/g,"700").replace(/normal|auto/g,"400").trim().split(/\s+/).map(Number),name=v("font-family").replace(/["']/g,"").trim();
if(m&&name&&w[0]&&out.length<200)out.push({family:name.slice(0,80),weight:Math.round(w[0]),weightTo:Math.round(w[1]||w[0]),italic:/italic|oblique/.test(v("font-style")),range:v("unicode-range"),src:m[1]})})})([].reduce.call(document.styleSheets,function(a,s){try{return a.concat([].slice.call(s.cssRules))}catch(e){return a}},[]));return out}
var reading=false;
async function readAll(still){if(reading)return;reading=true;
var st=document.createElement("style");st.textContent="*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;animation-iteration-count:1!important;transition:none!important;scroll-behavior:auto!important;pointer-events:auto!important}"+(still?".reveal .slides .fragment{opacity:1!important;visibility:visible!important}":"");document.head.appendChild(st);
var list=pages();if(!list.length)list=[document.body];await wait(200);await hold();
for(var n=0;n<list.length;n++){go(n);await settled(list[n]);try{var said=read(list[n],n);said.before=lies(list[n],list[n-1]);said.after=lies(list[n],list[n+1]);if(!still)await built(list[n],n,said);else said.items.forEach(function(i){delete i.p;delete i.cut});post(said.items.length||!holds(list[n])?{type:"read",read:said}:{type:"unread",page:n})}catch(e){post({type:"unread",page:n})}}
var links=[],until=clock()+45000;
if(still)for(n=0;n<list.length&&clock()<until;n++){var count=buttons(list[n]).length;for(var b=0;b<count&&clock()<until;b++){if(at()!==n){go(n);await wait(30)}var one=buttons(list[n])[b];if(!one||/^(submit|reset)$/.test(one.getAttribute("type")||"")||!one.getBoundingClientRect().width)continue;try{one.click()}catch(e){}await wait(12);var to=at();if(to!==n)links.push({page:n,key:b,to:to});[].forEach.call(document.querySelectorAll("dialog[open]"),function(d){try{d.close()}catch(e){}})}}
if(!still)for(n=0;n<list.length&&clock()<until+45000;n++){post({type:"trying",page:n});try{var works=await tried(list[n],n,links);if(works)post({type:"part",part:works})}catch(e){}}
if(!still&&document.getAnimations)await moving(list,st);
try{post({type:"fonts",fonts:fonts()})}catch(e){}
post({type:"read-done",pages:list.length,links:links})}
window.addEventListener("message",function(e){if(e.source===up&&e.data&&e.data.oneverse===1&&e.data.type==="read")readAll(!!e.data.still)});
`;

/** The pictures its pages show, each once: written into it, to be kept as the deck's own. */
export function htmlPagePictures(pages: readonly HtmlPageRead[]): string[] {
  return [...new Set(pages.flatMap((page) => [...(page.background.src ? [page.background.src] : []), ...page.items.flatMap((item) => (item.kind === "picture" ? [item.src] : []))]))];
}

/** The letters a CSS `unicode-range` is for; every letter when it says none. */
function inRange(range: string): (letter: number) => boolean {
  const spans = range.split(",").flatMap((part) => {
    const [, from, to] = /^U\+([0-9A-F?]+)(?:-([0-9A-F]+))?$/i.exec(part.trim()) ?? [];
    return from ? [[parseInt(from.replace(/\?/g, "0"), 16), parseInt(to ?? from.replace(/\?/g, "F"), 16)] as const] : [];
  });
  return (letter) => !spans.length || spans.some(([from, to]) => letter >= from && letter <= to);
}

/** The fonts written into it that its words are in (issue #882), one its letters aren't in left out: to be kept as the deck's own. */
export function htmlPageFonts(fonts: readonly HtmlPageFont[], pages: readonly HtmlPageRead[], motion: readonly HtmlPageMotion[] = []): HtmlPageFont[] {
  const letters = new Map<string, Set<number>>();
  const used = (family: string, text: string) => {
    const key = family.toLowerCase();
    const had = letters.get(key) ?? new Set();
    letters.set(key, had);
    for (const letter of text) had.add(letter.codePointAt(0)!);
  };
  for (const item of pages.flatMap((page) => page.items)) if (item.kind === "text") for (const run of item.paragraphs.flatMap((paragraph) => paragraph.runs)) used(run.font, run.text);
  for (const one of motion.flatMap((page) => page.beside)) if (one.kind === "words") used(one.font, one.text);
  return fonts.filter((font) => [...(letters.get(font.family.toLowerCase()) ?? [])].some(inRange(font.range)));
}

const round = (value: number) => Math.round(value * 10) / 10;
const gradientOf = (read: { angle: number; stops: DeckGradient["stops"] } | null): DeckGradient | undefined => (read ? { kind: "linear", angle: Math.round(((read.angle % 360) + 360) % 360), stops: read.stops.map((stop) => ({ at: Math.min(1, Math.max(0, stop.at)), color: stop.color, ...((stop.alpha ?? 1) < 1 ? { alpha: stop.alpha } : {}) })) } : undefined);

type Moves = Pick<DeckSlide, "transition" | "place">;
type Lies = NonNullable<HtmlPageRead["before"]>;
const near = (lies: Lies | null, x: number, y: number) => !!lies && Math.abs(lies.x - x) < 0.02 && Math.abs(lies.y - y) < 0.02 && Math.abs(lies.scale - 1) < 0.02 && Math.abs(lies.turn) < 1;

/**
 * How each page comes in, from where the others lie around it (issue #884).
 * Pages edge to edge, the one before leaving as this one comes, push each
 * other; pages at places of their own are on one map the view flies over;
 * any others (one over the other, or gone while another shows) fade.
 */
function movesOf(pages: readonly HtmlPageRead[]): Moves[] {
  const fade: Moves = { transition: { effect: "fade", duration: 0.5 } };
  const pushed = ([x, y, direction]: readonly [number, number, "right" | "left" | "down" | "up"], index: number) => (near(pages[index]!.before, -x, -y) && near(pages[index - 1]!.after, x, y) ? direction : null);
  const sides = [[1, 0, "right"], [-1, 0, "left"], [0, 1, "down"], [0, -1, "up"]] as const;
  const directions = pages.map((_, index) => (index ? (sides.map((side) => pushed(side, index)).find(Boolean) ?? null) : null));
  // One map: every page knows the one before, which says the same of it.
  const mapped = pages.length > 1 && pages.every((page, index) => {
    const [before, after] = [page.before, pages[index - 1]?.after];
    if (!index) return true;
    if (!before || !after || page.page !== pages[index - 1]!.page + 1) return false;
    const back = turnBy(after, -after.turn);
    return Math.abs(after.scale * before.scale - 1) < 0.05 && Math.abs(back.x / after.scale + before.x) < 0.05 && Math.abs(back.y / after.scale + before.y) < 0.05;
  });
  const apart = pages.some((page, index) => index > 0 && !!page.before && Math.hypot(page.before.x, page.before.y) > 0.3 && !directions[index]);
  if (mapped && apart) {
    let at = { x: 0, y: 0, scale: 1, turn: 0 };
    return pages.map((page, index) => {
      const next = index ? pages[index - 1]!.after! : null;
      if (next) {
        const step = turnBy(next, at.turn);
        at = { x: at.x + step.x * at.scale, y: at.y + step.y * at.scale, scale: Math.min(20, Math.max(0.05, at.scale * next.scale)), turn: at.turn + next.turn };
      }
      return { place: { x: hundredth(at.x), y: hundredth(at.y), scale: hundredth(at.scale), turn: round(((((at.turn + 180) % 360) + 360) % 360) - 180) }, ...(index ? { transition: { effect: "canvas" as const, duration: 1.6 } } : fade) };
    });
  }
  return directions.map((direction) => (direction ? { transition: { effect: "push", direction, duration: 0.7 } } : fade));
}

const hundredth = (value: number) => Math.round(value * 100) / 100;
/** A distance turned with what it's measured from; across and down are counted in pages, 16 by 9. */
function turnBy({ x, y }: { x: number; y: number }, degrees: number): { x: number; y: number } {
  const angle = (degrees * Math.PI) / 180;
  const tall = 9 / 16;
  return { x: x * Math.cos(angle) - y * tall * Math.sin(angle), y: (x * Math.sin(angle)) / tall + y * Math.cos(angle) };
}

/**
 * Slides to edit from an HTML presentation's pages, one a page: its boxes as
 * shapes, its words as text, its pictures by their file (`file`; one with
 * none is left out), and what's in a button that goes to another page linked
 * to that page's slide (`goTo`).
 */
export function deckSlidesFromHtml(pages: readonly HtmlPageRead[], links: readonly HtmlPageLink[], options: { name: string; titles: readonly string[]; file: (src: string) => string | null | undefined; /** What works on its pages, kept working (issue #897), from its own file. */ parts?: { file: string; view: { width: number; height: number }; list: readonly HtmlPagePart[] }; /** How its pages move, to bring in; left out, they're still. */ motion?: readonly HtmlPageMotion[] }): DeckSlide[] {
  const ids = new Map(pages.map((page) => [page.page, generateId(ID_PREFIXES.slide)]));
  const moves = options.motion ? movesOf(pages) : [];
  // The same words, seen on the way to several pages, are beside the one they're nearest to.
  const nearest = new Map<string, { page: number; far: number }>();
  for (const one of options.motion ?? [])
    for (const word of one.beside) {
      if (word.kind !== "words") continue;
      const far = Math.hypot((word.x - 960) / 1920, (word.y - 540) / 1080);
      if (far < (nearest.get(word.text)?.far ?? Infinity)) nearest.set(word.text, { page: one.page, far });
    }
  return pages.map((page, index) => {
    const goes = new Map(links.filter((link) => link.page === page.page && link.to !== page.page).map((link) => [link.key, ids.get(link.to)]));
    // A button's box and words are one thing to move.
    const pieces = new Map<number, number>();
    for (const item of page.items) if (item.key >= 0) pieces.set(item.key, (pieces.get(item.key) ?? 0) + 1);
    const groups = new Map([...pieces].filter(([, count]) => count > 1).map(([key]) => [key, generateId(ID_PREFIXES.slideGroup)]));
    const made = page.items.slice(0, DECK_LIMITS.elements).map((item): DeckElement[] => {
      const goTo = goes.get(item.key);
      const placed = { id: generateId(ID_PREFIXES.slideElement), x: round(item.x), y: round(item.y), w: Math.min(round(item.w), DECK_LIMITS.canvas), h: Math.min(round(item.h), DECK_LIMITS.canvas), ...(Math.abs(item.rotate) >= 0.5 ? { rotate: round(item.rotate) } : {}), ...(item.opacity < 1 ? { opacity: item.opacity } : {}), ...(groups.has(item.key) ? { group: groups.get(item.key)! } : {}), ...(goTo ? { goTo } : {}) };
      if (Math.abs(placed.x) > DECK_LIMITS.canvas || Math.abs(placed.y) > DECK_LIMITS.canvas) return [];
      if (item.kind === "picture") {
        const file = options.file(item.src);
        return file ? [{ ...placed, kind: "picture", file, fit: item.fit, ...(item.radius ? { radius: round(item.radius) } : {}) }] : [];
      }
      if (item.kind === "box") {
        const circle = item.w > 0 && Math.abs(item.w - item.h) < 1 && item.radius >= item.w / 2 - 0.5;
        const gradient = gradientOf(item.gradient);
        return [{ ...placed, kind: "shape", shape: circle ? "ellipse" : "rect", ...(item.fill ? { fill: item.fill } : {}), ...(gradient ? { gradient } : {}), ...(item.stroke ? { stroke: item.stroke, strokeWidth: round(item.strokeWidth) } : {}), ...(item.radius && !circle ? { radius: round(item.radius) } : {}), ...(item.shadow ? { shadow: { color: item.shadow.color, alpha: item.shadow.alpha, x: round(item.shadow.x), y: round(item.shadow.y), blur: round(item.shadow.blur) } } : {}) }];
      }
      return textOf(item, placed);
    });
    const motion = options.motion?.find((one) => one.page === page.page);
    const elements = [...besideOf(motion, (words) => nearest.get(words)?.page === page.page), ...made.flat()].slice(0, DECK_LIMITS.elements);
    const animations = options.motion ? animationsOf(page, made, motion) : [];
    const part = options.parts?.list.find((one) => one.page === page.page);
    if (part && elements.length < DECK_LIMITS.elements) {
      const { x, y, w, h } = part;
      const over = part.items.flatMap((item) => made[item] ?? []).map((element) => element.id);
      elements.push({ id: generateId(ID_PREFIXES.slideElement), kind: "html", box: true, file: options.parts!.file, pages: 1, titles: [], x: round(x), y: round(y), w: round(w), h: round(h), part: { page: page.page, paths: part.paths, view: { w: options.parts!.view.width, h: options.parts!.view.height }, at: { x: round(x), y: round(y), w: round(w), h: round(h) }, over } });
    }
    const gradient = gradientOf(page.background.gradient);
    const behind = page.background.src ? options.file(page.background.src) : null;
    return newDeckSlide({ name: options.titles[page.page]?.slice(0, DECK_LIMITS.name) || null, background: { color: page.background.color, fit: "cover", ...(gradient ? { gradient } : {}), ...(behind ? { file: behind, kind: "picture" as const } : {}) }, elements, notes: page.notes, ...moves[index], ...(moves[index]?.transition ? { transition: { ...moves[index].transition, ...flownAs(motion, moves[index - 1]?.place, moves[index].place), ...(animations.length ? { overlap: true as const } : {}) } } : {}), ...(animations.length ? { animations } : {}), source: { kind: "html", name: options.name.slice(0, 200), page: page.page + 1 } });
  }).map((slide, index) => ({ ...slide, id: ids.get(pages[index]!.page)! }));
}

/**
 * A page's movement as its slide's animations (issue #884): how its things
 * arrive and what never stops, then click by click what comes in, moves and
 * goes. Things that grew into place together are grouped, to grow as one.
 */
function animationsOf(page: HtmlPageRead, made: DeckElement[][], motion: HtmlPageMotion | undefined): DeckAnimation[] {
  const animations: DeckAnimation[] = [];
  const add = (target: string, animation: Omit<DeckAnimation, "id" | "target">) => {
    if (animations.length < DECK_LIMITS.elements) animations.push({ id: generateId(ID_PREFIXES.deckAnimation), target, ...animation });
  };
  const arrived = new Set<string>();
  const seconds = (value: number) => Math.round(value * 100) / 100;
  const moves = (motion?.moves ?? []).filter((move) => move.on === 0 && (move.kind === "entrance" || move.kind === "loop")).sort((a, b) => Number(a.kind === "loop") - Number(b.kind === "loop") || a.delay - b.delay);
  // A delay counts from when the one before it started, the first from when the page is gone to.
  let began = 0;
  for (const move of moves) {
    const elements = move.items.flatMap((item) => made[item] ?? []);
    const together = elements.length > 1 && ["zoom", "pulse", "sway", "spin"].includes(move.effect);
    const groups = new Set(elements.map((element) => element.group));
    let targets = elements.map((element) => element.id);
    if (together) {
      const whole = groups.size === 1 && !groups.has(undefined) && made.flat().filter((one) => groups.has(one.group)).length === elements.length;
      if (!whole && !(groups.size === 1 && groups.has(undefined))) continue;
      const group = whole ? elements[0]!.group! : generateId(ID_PREFIXES.slideGroup);
      for (const element of elements) element.group = group;
      targets = [group];
    }
    for (const target of targets) {
      // One arrival each, its first.
      if (move.kind === "entrance" && arrived.has(target)) continue;
      if (move.kind === "entrance") arrived.add(target);
      add(target, { kind: move.kind as DeckAnimation["kind"], effect: move.effect, start: "with", delay: move.kind === "loop" ? 0 : seconds(move.delay - began), duration: seconds(move.duration), ...(move.direction && (move.effect === "fly" || (move.effect === "float" && move.kind === "entrance")) ? { direction: move.direction } : {}), ...(move.amount !== null && move.kind === "loop" ? { amount: move.amount } : {}) });
      if (move.kind === "entrance") began = move.delay;
    }
  }
  const later = (motion?.moves ?? []).filter((move) => move.on > 0);
  const clicks = Math.max(0, ...later.map((move) => move.on), ...page.items.flatMap((item) => [item.on, item.off ?? 0, ...item.to.map((to) => to.on)]));
  type Play = { at: number; target: string } & Pick<DeckAnimation, "kind" | "effect" | "duration"> & Partial<Pick<DeckAnimation, "to" | "direction" | "amount">>;
  for (let click = 1; click <= clicks; click++) {
    const plays: Play[] = [];
    const moving = later.filter((move) => move.on === click);
    // What goes on by itself changes at its own pace: quicker than what a press alone brings.
    const alone = page.items.some((item) => (item.on === click && item.at > 0) || (item.off === click && item.gone > 0));
    page.items.forEach((item, index) => {
      const comes = moving.find((move) => move.kind === "entrance" && move.items.includes(index));
      const goes = moving.find((move) => move.kind === "exit" && move.items.includes(index));
      const loops = moving.find((move) => move.kind === "loop" && move.items.includes(index));
      for (const { id: target } of made[index] ?? []) {
        if (item.on === click) plays.push({ at: item.at + (comes?.delay ?? 0), target, kind: "entrance", ...(comes ? { effect: comes.effect as DeckAnimation["effect"], duration: seconds(comes.duration), ...(comes.direction && comes.effect !== "zoom" && comes.effect !== "fade" ? { direction: comes.direction } : {}) } : replaces(page.items, item, click) ? { effect: "appear", duration: 0.1 } : { effect: "fade", duration: alone ? 0.2 : 0.4 }) });
        for (const to of item.to) if (to.on === click) plays.push({ at: to.at, target, kind: "path", effect: "line", duration: alone ? 0.3 : 0.6, to: [round(to.x), round(to.y)] });
        if (item.off === click) {
          const at = item.gone + (goes?.delay ?? 0);
          // It moves most of the way, then goes.
          const way = goes?.by ? goes.duration * 0.7 : 0;
          if (goes?.by) plays.push({ at, target, kind: "path", effect: "line", duration: seconds(way), to: [round(goes.by[0]), round(goes.by[1])] });
          plays.push({ at: at + way, target, kind: "exit", ...(goes ? { effect: goes.effect as DeckAnimation["effect"], duration: seconds(goes.duration - way), ...(goes.direction ? { direction: goes.direction } : {}) } : { effect: "fade", duration: alone ? 0.2 : 0.3 }) });
        }
        if (item.on === click && loops && made[index]!.length === 1 && loops.items.length === 1) plays.push({ at: item.at, target, kind: "loop", effect: loops.effect as DeckAnimation["effect"], duration: seconds(loops.duration), ...(loops.amount !== null ? { amount: loops.amount } : {}) });
      }
    });
    for (const move of moving.filter((one) => one.kind === "emphasis")) {
      // Falling paper: thrown from the largest thing it falls over.
      const over = move.items.flatMap((item) => made[item] ?? []).sort((one, other) => other.w * other.h - one.w * one.h)[0];
      if (over) plays.push({ at: 0.2, target: over.id, kind: "emphasis", effect: "confetti", duration: seconds(move.duration) });
    }
    let start: DeckAnimation["start"] = "click";
    let began = 0;
    for (const { at, target, ...animation } of plays.sort((one, other) => one.at - other.at)) {
      add(target, { ...animation, start, delay: seconds(at - began) });
      start = "with";
      if (animation.kind !== "loop") began = seconds(at);
    }
  }
  return animations;
}

type HtmlItem = HtmlPageRead["items"][number];

/** Something changed where it was: it's there at once, under what fades away over it, so nothing behind shows through between the two. */
function replaces(items: readonly HtmlItem[], item: HtmlItem, click: number): boolean {
  return items.some((old) => {
    if (old.off !== click || old.kind !== item.kind || Math.abs(old.gone - item.at) > 0.01) return false;
    const across = Math.min(old.x + old.w, item.x + item.w) - Math.max(old.x, item.x);
    const down = Math.min(old.y + old.h, item.y + item.h) - Math.max(old.y, item.y);
    return across > 0 && down > 0 && across * down > 0.6 * Math.max(old.w * old.h, item.w * item.h);
  });
}

/** What lies beside a page on its map (issue #889): out of the slide's frame, so it's seen only as the view flies by. */
function besideOf(motion: HtmlPageMotion | undefined, here: (words: string) => boolean): DeckElement[] {
  return (motion?.beside ?? []).flatMap((one): DeckElement[] => {
    const id = generateId(ID_PREFIXES.slideElement);
    const opacity = hundredth(one.opacity);
    if (one.kind === "words") {
      if (!here(one.text)) return [];
      const [w, h] = [round(one.size * one.text.length * 0.75 + one.size), round(one.size * 1.3)];
      // Seen on the way only: none of it on the slide once the view is there.
      const x = round(one.x - w / 2);
      const middle = one.y - h / 2;
      const y = x + w <= 0 || x >= 1920 ? round(middle) : one.y < 540 ? Math.min(round(middle), -h) : Math.max(round(middle), 1080);
      if (Math.max(Math.abs(x), Math.abs(y), w, h) > DECK_LIMITS.canvas) return [];
      return textOf({ kind: "text", x, y, w, h, opacity, rotate: 0, key: -1, on: 0, off: null, at: 0, gone: 0, to: [], lines: 1, align: "center", lineHeight: 1.2, paragraphs: [{ runs: [{ text: one.text, color: one.color, size: Math.min(1000, one.size), weight: one.weight, italic: false, underline: false, font: one.font, spacing: 0 }], list: null, after: 0 }] }, { id, x, y, w, h, opacity, depth: one.far ? -0.4 : -0.01 } as Pick<DeckElement, "id" | "x" | "y" | "w" | "h">);
    }
    const [left, top] = [0, 1].map((axis) => Math.min(...one.points.map((point) => point[axis]!))) as [number, number];
    const [w, h] = [0, 1].map((axis) => Math.max(1, Math.max(...one.points.map((point) => point[axis]!)) - (axis ? top : left))) as [number, number];
    if (Math.max(Math.abs(left), Math.abs(top), w, h) > DECK_LIMITS.canvas) return [];
    // The least depth there is: it lets it be seen out of the slide on the way.
    return [{ id, x: round(left), y: round(top), w: round(w), h: round(h), opacity, depth: -0.01, kind: "shape", shape: "path", path: one.points.map(([x, y], index) => `${index ? "L" : "M"}${round(x - left)} ${round(y - top)}`).join(" "), pathBox: [round(w), round(h)], stroke: one.color, strokeWidth: round(one.width) }];
  });
}

/** How a page's view flies there (issue #889), as Slides flies: how long, how far it backs off and how far it leans, the nearest to what was seen. */
function flownAs(motion: HtmlPageMotion | undefined, from: DeckPlace | undefined, to: DeckPlace | undefined): Partial<DeckTransition> {
  const seen = motion?.flight ?? [];
  if (!from || !to || seen.length < 4) return {};
  const [first, last] = [seen[0]!, seen.at(-1)!];
  const farthest = Math.max(...seen.map((one) => one.scale)) * to.scale;
  const size = { width: 16, height: 9 };
  const backs = (curve: number) => Math.max(...Array.from({ length: 41 }, (_, step) => deckFlight(from, to, size, step / 40, { curve }).scale));
  let [low, high] = [0.3, 3];
  for (let round = 0; round < 20; round++) {
    const middle = (low + high) / 2;
    if (backs(middle) < farthest) low = middle;
    else high = middle;
  }
  // Its turn beside one that goes evenly from the first to the last.
  const all = Math.hypot(last.x - first.x, last.y - first.y) || 1;
  const leans = seen.map((one) => one.turn - first.turn - (last.turn - first.turn) * Math.min(1, Math.hypot(one.x - first.x, one.y - first.y) / all));
  const lean = leans.reduce((most, one) => (Math.abs(one) > Math.abs(most) ? one : most), 0);
  return { duration: hundredth(Math.min(5, Math.max(0.3, last.t))), curve: hundredth(low), lean: round(Math.min(45, Math.max(-45, lean))) };
}

/** A font with its weight, as a deck writes one: bold is a run's own, any other goes by its name ("Inter Black"). */
function faceOf(run: { font: string; weight: number }): string {
  const weight = Math.round(run.weight / 100) * 100;
  const name = weight >= 900 ? "Black" : weight === 800 ? "ExtraBold" : weight === 600 ? "SemiBold" : weight === 500 ? "Medium" : weight <= 300 ? "Light" : "";
  return name ? `${run.font} ${name}`.slice(0, 80) : run.font;
}

/** A piece of its text: the box's look is its first words', a run says only where it differs. */
function textOf(item: Extract<HtmlPageRead["items"][number], { kind: "text" }>, placed: Pick<DeckElement, "id" | "x" | "y" | "w" | "h">): DeckElement[] {
  const first = item.paragraphs.flatMap((paragraph) => paragraph.runs)[0];
  if (!first) return [];
  const paragraphs: DeckParagraph[] = item.paragraphs.map((paragraph) => ({
    runs: paragraph.runs.map((run) => ({
      text: run.text,
      ...(Math.round(run.weight / 100) === 7 ? { bold: true } : {}),
      ...(run.italic ? { italic: true } : {}),
      ...(run.underline ? { underline: true } : {}),
      ...(run.color !== first.color ? { color: run.color } : {}),
      ...(Math.abs(run.size - first.size) > 0.5 ? { size: round(run.size) } : {}),
      ...(faceOf(run) !== faceOf(first) ? { font: faceOf(run) } : {}),
      ...(Math.abs(run.spacing) >= 0.1 ? { letterSpacing: round(run.spacing) } : {}),
    })),
    ...(item.align !== "left" ? { align: item.align } : {}),
    ...(paragraph.list ? { list: paragraph.list } : {}),
    ...(paragraph.after ? { spaceAfter: round(paragraph.after) } : {}),
  }));
  // Words on one line stay on it, whatever their font turns out to measure.
  return [{ ...placed, kind: "text", paragraphs, font: faceOf(first), size: round(first.size), color: first.color, lineHeight: Math.round(item.lineHeight * 100) / 100, valign: "top", ...(item.lines === 1 ? { nowrap: true } : {}) }];
}
