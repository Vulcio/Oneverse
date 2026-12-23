import { z } from "zod";

/**
 * HTML presentations (issue #768): a page made as one `.html` file (often by
 * ChatGPT), shown as it is - its own scripts, buttons that jump to another
 * of its slides, forms - on one slide of a deck, its pages that slide's
 * steps. It runs walled off (`htmlDeckSource`): another origin than any of
 * Oneverse's, nothing loaded from the network, nothing kept.
 */

export const HTML_DECK_LIMITS = { pages: 300, title: 120, bytes: 20 * 1024 * 1024, acts: 200, path: 300, value: 2000 } as const;

/**
 * Where an HTML presentation's pages are, the first that finds two or more:
 * reveal.js's, then those ChatGPT and most hand-made decks use. Read the
 * same way when it's imported and while it's shown.
 */
export const HTML_DECK_PAGE_SELECTORS = [
  ".reveal .slides > section",
  "[data-slide]",
  "section.slide",
  ".slide",
  ".deck > section",
  "main > section",
  "body > section",
  "body > div > section",
] as const;

/**
 * What the presenter did on a page (a tap, a value typed or ticked), so the
 * screens showing it do the same: the element by its place in the page
 * (`htmlDeckPath`), and for an input its value.
 */
export const HtmlActSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("click"), path: z.string().min(1).max(HTML_DECK_LIMITS.path) }),
  z.strictObject({ kind: z.literal("input"), path: z.string().min(1).max(HTML_DECK_LIMITS.path), value: z.union([z.string().max(HTML_DECK_LIMITS.value), z.boolean()]) }),
  /** Another of a small one's own pages (`box`, issue #832), gone to with a key: a whole one's is presented as its slide's step. */
  z.strictObject({ kind: z.literal("page"), page: z.number().int().min(0).max(HTML_DECK_LIMITS.pages) }),
]);
export type HtmlAct = z.infer<typeof HtmlActSchema>;

/** Messages between a shown HTML presentation (its bridge) and the page holding it, each marked `oneverse: 1`. */
export type HtmlDeckMessage =
  | { type: "frame" }
  | { type: "ready"; pages: number; page: number }
  | { type: "page"; page: number }
  | { type: "act"; act: HtmlAct; /** Where it was tapped, as fractions of its frame (issue #890). */ at?: [x: number, y: number] }
  | { type: "key"; key: string }
  /** While it's read to be made into slides (`htmlDeckSource` with a reader): what's on a page, or that it couldn't be read, then where its buttons go. */
  | { type: "read"; read: unknown }
  | { type: "unread"; page: number }
  /** How what's on a page moves (`HtmlPageMotionSchema`), after its `read`. */
  | { type: "motion"; motion: unknown }
  /** The fonts written into it (`HtmlPageFontSchema`, issue #882), before its last word. */
  | { type: "fonts"; fonts: unknown }
  | { type: "read-done"; pages: number; links: unknown };
export type HtmlDeckCommand = { type: "read"; /** Its pages as they look, without how they move. */ still?: boolean } | { type: "load"; html: string } | { type: "go"; page: number } | { type: "acts"; acts: HtmlAct[] } | { type: "listen"; on: boolean };

/** The policy the page runs under: its own scripts and styles, pictures and fonts written into it, nothing fetched, sent or framed. */
export const HTML_DECK_POLICY =
  "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";

/**
 * The script put first in an HTML presentation (issue #768). It finds its
 * pages, goes to the one asked (reveal.js's own call, the page's own
 * `show(n)`-like function, its arrow keys, or its pages' classes), says when
 * the page changes, tells the presenter's taps and typing (once asked to
 * listen), repeats them on a screen, and passes on the keys it doesn't use
 * (a clicker's). A page that keeps things on the device gets a memory that
 * lasts while it's shown: it runs with no origin of its own.
 */
const BRIDGE = `(function(){
var SEL=${JSON.stringify(HTML_DECK_PAGE_SELECTORS)};
var ON=/(^|\\s)(active|current|present|visible|is-active|is-current|show|shown)(\\s|$)/;
function mem(){var d={};return{getItem:function(k){return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null},setItem:function(k,v){d[k]=String(v)},removeItem:function(k){delete d[k]},clear:function(){d={}},key:function(i){var k=Object.keys(d);return i<k.length?k[i]:null},get length(){return Object.keys(d).length}}}
["localStorage","sessionStorage"].forEach(function(n){var ok=false;try{ok=!!window[n]&&(window[n].length,true)}catch(e){}if(!ok){try{Object.defineProperty(window,n,{value:mem(),configurable:true})}catch(e){}}});
try{window.open=function(){return null}}catch(e){}
var up=window.parent,listening=false,replaying=false;
function post(m){m.oneverse=1;try{up.postMessage(m,"*")}catch(e){}}
function pages(){for(var i=0;i<SEL.length;i++){var l=document.querySelectorAll(SEL[i]);if(l.length>=2)return Array.prototype.slice.call(l)}return[]}
function shown(el){var s=getComputedStyle(el);return s.display!=="none"&&s.visibility!=="hidden"&&!el.hidden}
function at(){var s=pages();if(!s.length)return 0;
if(window.Reveal&&typeof Reveal.getIndices==="function"&&document.querySelector(".reveal")){try{return Reveal.getIndices().h||0}catch(e){}}
for(var i=0;i<s.length;i++)if(ON.test(s[i].className))return i;
var v=[];for(i=0;i<s.length;i++)if(shown(s[i]))v.push(i);if(v.length===1)return v[0];
var best=0,d=1e9;for(i=0;i<s.length;i++){var t=Math.abs(s[i].getBoundingClientRect().top);if(t<d){d=t;best=i}}return best}
function key(k){var o={key:k,code:k,bubbles:true,cancelable:true};try{document.dispatchEvent(new KeyboardEvent("keydown",o));document.dispatchEvent(new KeyboardEvent("keyup",o))}catch(e){}}
function go(n){var s=pages();if(!s.length)return;n=Math.max(0,Math.min(n,s.length-1));if(at()===n)return;
if(window.Reveal&&typeof Reveal.slide==="function"&&document.querySelector(".reveal")){try{Reveal.slide(n);if(at()===n)return}catch(e){}}
var names=["show","goTo","goto","goToSlide","showSlide","go","render","setSlide"];
for(var j=0;j<names.length;j++){var f=window[names[j]];if(typeof f==="function"&&f.length>=1){try{f(n)}catch(e){}if(at()===n)return}}
for(var t=0;t<s.length*2&&at()!==n;t++){var b=at();key(b<n?"ArrowRight":"ArrowLeft");if(at()===b)break}
if(at()===n)return;
var cls=null;for(var i=0;i<s.length;i++){var m=s[i].className.match(ON);if(m){cls=m[2];break}}
if(cls){for(i=0;i<s.length;i++)s[i].classList.toggle(cls,i===n);return}
s[n].scrollIntoView({block:"start"})}
function path(el){var p=[];while(el&&el.nodeType===1&&el!==document.body&&el!==document.documentElement){if(el.id&&document.querySelectorAll("#"+CSS.escape(el.id)).length===1){p.unshift("#"+CSS.escape(el.id));break}var i=1,x=el;while((x=x.previousElementSibling))if(x.tagName===el.tagName)i++;p.unshift(el.tagName.toLowerCase()+":nth-of-type("+i+")");el=el.parentElement}var r=p.join(">");return r.length<=${HTML_DECK_LIMITS.path}?r:null}
function find(p){try{return p.charAt(0)==="#"?document.querySelector(p):document.body.querySelector(":scope>"+p)}catch(e){return null}}
function act(a){if(a.kind==="page"){go(a.page);return}var el=find(a.path);if(!el)return;replaying=true;try{if(a.kind==="click"){if(typeof el.click==="function")el.click()}else{if(typeof a.value==="boolean")el.checked=a.value;else el.value=a.value;el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}))}}catch(e){}replaying=false}
var last=-1;function tell(){var n=at();if(n!==last){last=n;post({type:"page",page:n})}}
var timer=0;function soon(){clearTimeout(timer);timer=setTimeout(tell,60)}
document.addEventListener("click",function(e){if(!listening||replaying||!e.isTrusted)return;var el=e.target&&e.target.closest?e.target.closest("button,a,input,select,label,summary,[onclick],[role=button],[tabindex]")||e.target:null;if(!el||(el.tagName==="INPUT"&&/^(text|number|date|email|search|tel|url|time|range|color|password|month|week|datetime-local)$/.test(el.type))||el.tagName==="SELECT"||el.tagName==="TEXTAREA")return;var p=path(el);if(p){var at=e.detail?[e.clientX/innerWidth,e.clientY/innerHeight]:undefined;post({type:"act",act:{kind:"click",path:p},at:at})}},true);
function typed(e){if(!listening||replaying||!e.isTrusted)return;var el=e.target;if(!el||!("value" in el))return;var p=path(el);if(!p)return;var v=(el.type==="checkbox"||el.type==="radio")?!!el.checked:String(el.value).slice(0,${HTML_DECK_LIMITS.value});post({type:"act",act:{kind:"input",path:p,value:v}})}
document.addEventListener("input",typed,true);document.addEventListener("change",function(e){var el=e.target;if(el&&(el.type==="checkbox"||el.type==="radio"||el.tagName==="SELECT"))typed(e)},true);
var KEYS={PageDown:1,PageUp:1,ArrowRight:1,ArrowLeft:1,ArrowDown:1,ArrowUp:1," ":1,b:1,B:1,".":1,Home:1,End:1,Escape:1};
window.addEventListener("keydown",function(e){if(!e.isTrusted||!KEYS[e.key])return;var t=e.target;if(t&&(t.tagName==="INPUT"||t.tagName==="TEXTAREA"||t.tagName==="SELECT"||t.isContentEditable))return;if(e.key==="Escape"&&document.querySelector("dialog[open]"))return;var b=at(),k=e.key;setTimeout(function(){if(at()===b&&!e.defaultPrevented)post({type:"key",key:k})},80)});
window.addEventListener("message",function(e){if(e.source!==up)return;var m=e.data;if(!m||m.oneverse!==1)return;if(m.type==="go")go(m.page);else if(m.type==="acts")for(var i=0;i<m.acts.length;i++)act(m.acts[i]);else if(m.type==="listen")listening=!!m.on;tell()});
function start(){new MutationObserver(soon).observe(document.body,{attributes:true,attributeFilter:["class","style","hidden","aria-hidden"],subtree:true});window.addEventListener("scroll",soon,true);last=at();post({type:"ready",pages:pages().length||1,page:last})}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",function(){setTimeout(start,0)});else setTimeout(start,0);
/*reader*/})();`;

/** Put before anything of its own where it's only looked at or controlled (an editor, a console): what it plays isn't heard there, only on the screens. */
const QUIET = `(function(){try{var p=HTMLMediaElement.prototype,play=p.play;p.play=function(){this.muted=true;return play.apply(this,arguments)};document.addEventListener("play",function(e){e.target.muted=true},true)}catch(e){}
try{var c=AudioNode.prototype.connect;AudioNode.prototype.connect=function(to){if(typeof AudioDestinationNode!=="undefined"&&to instanceof AudioDestinationNode){var g=this.context.createGain();g.gain.value=0;c.call(g,to);c.call(this,g);return to}return c.apply(this,arguments)}}catch(e){}})();`;

/**
 * An HTML presentation as it's shown (issue #768): its policy and the bridge
 * put first in its head, so they come before any of its own scripts. With a
 * `reader` (`HTML_DECK_READER`), it can also be read, to be made into slides;
 * `quiet`, it makes no sound.
 */
export function htmlDeckSource(html: string, reader = "", quiet = false): string {
  const head = `<meta http-equiv="Content-Security-Policy" content="${HTML_DECK_POLICY}"><script>${quiet ? QUIET : ""}${BRIDGE.replace("/*reader*/", () => reader)}</script>`;
  const opened = /<head(\s[^>]*)?>/i.exec(html);
  if (opened) return html.slice(0, opened.index + opened[0].length) + head + html.slice(opened.index + opened[0].length);
  const doc = /<html(\s[^>]*)?>/i.exec(html);
  if (doc) return html.slice(0, doc.index + doc[0].length) + `<head>${head}</head>` + html.slice(doc.index + doc[0].length);
  return `<!DOCTYPE html><html><head>${head}</head><body>${html}</body></html>`;
}

/**
 * The page an HTML presentation is shown in (issue #768), served by every web
 * app at `HTML_DECK_FRAME_PATH` under `policy`: walled off by its own policy
 * (no origin of its own, nothing fetched), which a page written into it
 * keeps. The app holding it sends the presentation (`htmlDeckSource`) once
 * it says it's there; the screen app keeps it for offline.
 */
export const HTML_DECK_FRAME_PATH = "/html-deck-frame";
export const HTML_DECK_FRAME = {
  policy: `${HTML_DECK_POLICY}; sandbox allow-scripts; frame-ancestors 'self'`,
  body: `<!DOCTYPE html><html><head><meta charset="utf-8"><title></title></head><body><script>addEventListener("message",function(e){var m=e.data;if(e.source!==parent||!m||m.oneverse!==1||m.type!=="load"||typeof m.html!=="string")return;document.open();document.write(m.html);document.close()});parent.postMessage({oneverse:1,type:"frame"},"*")</script></body></html>`,
} as const;

/** Whether `acts` goes on from `before`: the same first ones, so only the rest are new. */
export function htmlActsFollow(before: readonly HtmlAct[], acts: readonly HtmlAct[]): boolean {
  if (acts.length < before.length) return false;
  return before.every((act, index) => JSON.stringify(act) === JSON.stringify(acts[index]));
}

/** Whether an act only says again what the one before it did: the same field, typed further or slid on. */
export const htmlActAgain = (before: HtmlAct | undefined, act: HtmlAct): boolean => before?.kind === "input" && act.kind === "input" && before.path === act.path;

/** What's new in `acts` since `before` were done, a field's last value changed since among it; null when they don't go on from it. */
export function htmlActsSince(before: readonly HtmlAct[], acts: readonly HtmlAct[]): HtmlAct[] | null {
  if (htmlActsFollow(before, acts)) return acts.slice(before.length);
  const last = before.length - 1;
  if (htmlActsFollow(before.slice(0, last), acts) && acts[last] && htmlActAgain(before[last], acts[last])) return acts.slice(last);
  return null;
}
