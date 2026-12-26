/** Said once the wait shows: a page that answers sooner never mentions it. */
const SAY_AFTER_MS = 700;
/** An early tap older than this is forgotten: they'll have moved on. */
const TAP_KEPT_MS = 8000;
const BUILD_KEY = "oneverse.build";

/**
 * Between the page showing (drawn by the server) and its code running, it
 * answers nothing - seconds on an old tablet, longer after an update, when all
 * the code is downloaded again (issue #981). Inline in the head, so it runs
 * before any of that: `<html data-loading="update|load">` shows AppDocument's
 * message, at once when something's tapped, and the last button tapped is
 * pressed when the app is ready. `__appReady` is called by AppDocument.
 */
export const READY_SCRIPT = `(function(){var r=document.documentElement,tap=null;
function build(){var l=document.querySelector('link[rel=modulepreload]');return l?l.getAttribute('href'):''}
function say(){var k=null,b=build();try{k=localStorage.getItem('${BUILD_KEY}')}catch(e){}r.setAttribute('data-loading',k&&b&&k!==b?'update':'load')}
function early(e){var b=e.target&&e.target.closest&&e.target.closest('button,a[href]');if(!b)return;say();tap=b.tagName==='BUTTON'&&b.type!=='submit'?{b:b,at:Date.now()}:null}
var timer=setTimeout(say,${SAY_AFTER_MS}),stop=setTimeout(done,30000);
function done(){clearTimeout(timer);clearTimeout(stop);document.removeEventListener('click',early,true);r.removeAttribute('data-loading')}
document.addEventListener('click',early,true);
window.__appReady=function(){window.__appReady=function(){};done();var b=build(),t=tap;tap=null;try{if(b)localStorage.setItem('${BUILD_KEY}',b)}catch(e){}
if(t&&t.b.isConnected&&Date.now()-t.at<${TAP_KEPT_MS})setTimeout(function(){t.b.click()},0)}})();`;

declare global {
  interface Window {
    __appReady?: () => void;
  }
}
