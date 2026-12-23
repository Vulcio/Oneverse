// A small OpenDocument presentation (.odp, issue #837), written as LibreOffice
// writes them: two slides on one master page, the first with a title, points
// under points, notes and a push, the second hidden, with a picture and a shape
// that comes in on a click.
import { strToU8, zipSync } from "fflate";

const TYPE = "application/vnd.oasis.opendocument.presentation";
const NAMESPACES = ["office", "style", "text", "drawing", "presentation", "smil-compatible", "xsl-fo-compatible", "svg-compatible", "animation"]
  .map((name, index) => `xmlns:${["office", "style", "text", "draw", "presentation", "smil", "fo", "svg", "anim"][index]}="urn:oasis:names:tc:opendocument:xmlns:${name}:1.0"`)
  .join(" ");
/** One red dot, as a PNG. */
const DOT = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");

const styles = `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${NAMESPACES} office:version="1.3">
<office:styles><style:style style:name="Notices-title" style:family="presentation"><style:graphic-properties draw:stroke="none" draw:fill="none"/><style:text-properties fo:color="#ffcc00" fo:font-size="44pt" fo:font-family="Lato"/></style:style>
<style:style style:name="Notices-outline1" style:family="presentation"><style:graphic-properties draw:stroke="none" draw:fill="none"/><style:text-properties fo:color="#ffffff" fo:font-size="28pt" fo:font-family="Lato"/></style:style></office:styles>
<office:automatic-styles><style:page-layout style:name="PM1"><style:page-layout-properties fo:page-width="28cm" fo:page-height="15.75cm"/></style:page-layout>
<style:style style:name="Mdp1" style:family="drawing-page"><style:drawing-page-properties draw:fill="solid" draw:fill-color="#1f3a5f"/></style:style></office:automatic-styles>
<office:master-styles><style:master-page style:name="Notices" style:page-layout-name="PM1" draw:style-name="Mdp1">
<draw:frame presentation:style-name="Notices-title" svg:width="25cm" svg:height="2.6cm" svg:x="1.4cm" svg:y="0.6cm" presentation:class="title" presentation:placeholder="true"><draw:text-box/></draw:frame>
</style:master-page></office:master-styles></office:document-styles>`;

const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NAMESPACES} xmlns:xlink="http://www.w3.org/1999/xlink" office:version="1.3">
<office:automatic-styles>
<style:style style:name="dp1" style:family="drawing-page"><style:drawing-page-properties smil:type="pushWipe" smil:subtype="fromLeft" presentation:transition-speed="medium"/></style:style>
<style:style style:name="dp2" style:family="drawing-page"><style:drawing-page-properties presentation:visibility="hidden"/></style:style>
<style:style style:name="gr1" style:family="graphic"><style:graphic-properties draw:stroke="none" draw:fill="solid" draw:fill-color="#2e8b57"/></style:style>
<style:style style:name="gr2" style:family="graphic"><style:graphic-properties draw:stroke="none" draw:fill="none"/></style:style>
<style:style style:name="T1" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style>
<text:list-style style:name="L1"><text:list-level-style-bullet text:level="1" text:bullet-char="●"><style:list-level-properties text:space-before="0.3cm" text:min-label-width="0.9cm"/></text:list-level-style-bullet><text:list-level-style-bullet text:level="2" text:bullet-char="–"><style:list-level-properties text:space-before="1.6cm" text:min-label-width="0.8cm"/></text:list-level-style-bullet></text:list-style>
</office:automatic-styles>
<office:body><office:presentation>
<draw:page draw:name="Welcome" draw:style-name="dp1" draw:master-page-name="Notices">
<draw:frame presentation:style-name="Notices-title" svg:width="25cm" svg:height="2.6cm" svg:x="1.4cm" svg:y="0.6cm" presentation:class="title"><draw:text-box><text:p>Welcome <text:span text:style-name="T1">home</text:span></text:p></draw:text-box></draw:frame>
<draw:frame presentation:style-name="Notices-outline1" svg:width="25cm" svg:height="9cm" svg:x="1.4cm" svg:y="4cm" presentation:class="outline"><draw:text-box><text:list text:style-name="L1"><text:list-item><text:p>First point</text:p><text:list><text:list-item><text:p>Under it</text:p></text:list-item></text:list></text:list-item><text:list-item><text:p>Second point</text:p></text:list-item></text:list></draw:text-box></draw:frame>
<presentation:notes><draw:frame presentation:class="notes" svg:width="16cm" svg:height="13cm" svg:x="2cm" svg:y="14cm"><draw:text-box><text:p>Greet the visitors</text:p></draw:text-box></draw:frame></presentation:notes>
</draw:page>
<draw:page draw:name="Coffee" draw:style-name="dp2" draw:master-page-name="Notices">
<draw:frame draw:style-name="gr2" svg:width="7cm" svg:height="7cm" svg:x="2cm" svg:y="4cm"><draw:image xlink:href="Pictures/dot.png"/></draw:frame>
<draw:rect draw:style-name="gr1" xml:id="id1" draw:id="id1" svg:width="10cm" svg:height="5cm" svg:x="14cm" svg:y="5cm"><text:p>Coffee</text:p></draw:rect>
<anim:par presentation:node-type="timing-root"><anim:seq presentation:node-type="main-sequence"><anim:par smil:begin="next" smil:fill="hold"><anim:par smil:begin="0s" smil:fill="hold"><anim:par smil:begin="0s" smil:fill="hold" presentation:node-type="on-click" presentation:preset-class="entrance" presentation:preset-id="ooo-entrance-fade-in"><anim:set smil:begin="0s" smil:dur="0.001s" smil:fill="hold" smil:targetElement="id1" smil:attributeName="visibility" smil:to="visible"/><anim:transitionFilter smil:dur="0.5s" smil:targetElement="id1" smil:type="fade" smil:subtype="crossfade"/></anim:par></anim:par></anim:par></anim:seq></anim:par>
</draw:page>
</office:presentation></office:body></office:document-content>`;

const manifest = (inside) => `<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"><manifest:file-entry manifest:full-path="/" manifest:media-type="${TYPE}"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml">${inside}</manifest:file-entry></manifest:manifest>`;

/** The presentation's bytes; or one a password protects, whose slides can't be read. */
export function noticesOdp({ password = false } = {}) {
  const locked = password ? '<manifest:encryption-data manifest:checksum="x"/>' : "";
  return zipSync({ mimetype: [strToU8(TYPE), { level: 0 }], "META-INF/manifest.xml": strToU8(manifest(locked)), "styles.xml": strToU8(styles), "content.xml": password ? new Uint8Array(64).fill(7) : strToU8(content), "Pictures/dot.png": DOT });
}
