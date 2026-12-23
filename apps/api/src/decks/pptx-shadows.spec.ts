import JSZip from "jszip";
import { describe, expect, it } from "vite-plus/test";
import { preparePptx } from "./pptx-prepare.js";
import { colorOf, effectsOf, shadowMark } from "./pptx-shadows.js";

const theme =
  '<a:theme><a:clrScheme name="x"><a:dk1><a:sysClr val="windowText" lastClr="102030"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:accent1><a:srgbClr val="FF0000"/></a:accent1></a:clrScheme>' +
  '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst><a:outerShdw blurRad="12700" dist="25400" dir="5400000" rotWithShape="0"><a:schemeClr val="phClr"><a:alpha val="50000"/></a:schemeClr></a:outerShdw></a:effectLst></a:effectStyle></a:effectStyleLst></a:theme>';
const effects = effectsOf(theme, '<p:clrMap bg1="lt1" tx1="dk1" accent1="accent1"/>');
const styled = (idx: number) => `<p:sp><p:spPr/><p:style><a:effectRef idx="${idx}"><a:schemeClr val="accent1"/></a:effectRef></p:style></p:sp>`;
const own = '<a:effectLst><a:outerShdw dist="12700" dir="0"><a:srgbClr val="0000FF"/></a:outerShdw></a:effectLst>';

describe("a PowerPoint's shadows (issue #846)", () => {
  it("comes from the shape, else what it takes after, else its theme's effects in its colour", () => {
    expect(shadowMark(styled(2), own, [], effects)).toBe("oneverse:shadow #0000ff 1 0 12700 0 1");
    expect(shadowMark(styled(2), "", [undefined, own], effects)).toBe("oneverse:shadow #0000ff 1 0 12700 0 1");
    expect(shadowMark(styled(2), "", [], effects)).toBe("oneverse:shadow #ff0000 0.5 12700 0 25400 0");
  });

  it("is none where the shape says none, its theme has none, or it can't be seen", () => {
    expect(shadowMark(styled(2), "<a:effectLst/>", [own], effects)).toBeNull();
    expect(shadowMark(styled(1), "", [], effects)).toBeNull();
    expect(shadowMark(styled(0), "", [], effects)).toBeNull();
    expect(shadowMark(styled(0), own.replace('dist="12700"', ""), [], effects)).toBeNull();
  });

  it("works its colour out", () => {
    expect(colorOf('<a:schemeClr val="tx1"/>', effects.colors)).toEqual({ color: "102030", alpha: 1 });
    expect(colorOf('<a:prstClr val="black"><a:alpha val="40000"/></a:prstClr>', {})).toEqual({ color: "000000", alpha: 0.4 });
    expect(colorOf('<a:srgbClr val="FF0000"><a:lumMod val="50000"/></a:srgbClr>', {})?.color).toBe("800000");
    expect(colorOf('<a:schemeClr val="nothing"/>', {})).toBeNull();
  });

  it("goes in a shape's name, and makes a picture with one a shape; a video stays one", async () => {
    const zip = new JSZip();
    const rels = (kind: string, target: string) => `<Relationships><Relationship Type="x/${kind}" Target="${target}"/></Relationships>`;
    const picture = (nvPr: string) => `<p:pic><p:nvPicPr><p:cNvPr id="4" name="Photo"/><p:cNvPicPr/>${nvPr}</p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/></p:blipFill><p:spPr><a:prstGeom prst="rect"/>${own}</p:spPr></p:pic>`;
    zip.file("ppt/slides/slide1.xml", `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Box"/><p:nvPr/></p:nvSpPr><p:spPr>${own}</p:spPr></p:sp>${picture("<p:nvPr/>")}${picture('<p:nvPr><a:videoFile r:link="rId3"/></p:nvPr>')}`);
    zip.file("ppt/slides/_rels/slide1.xml.rels", rels("slideLayout", "../slideLayouts/slideLayout1.xml"));
    zip.file("ppt/slideLayouts/slideLayout1.xml", "<p:sldLayout/>");
    zip.file("ppt/slideLayouts/_rels/slideLayout1.xml.rels", rels("slideMaster", "../slideMasters/slideMaster1.xml"));
    zip.file("ppt/slideMasters/slideMaster1.xml", "<p:sldMaster/>");
    zip.file("ppt/slideMasters/_rels/slideMaster1.xml.rels", rels("theme", "../theme/theme1.xml"));
    zip.file("ppt/theme/theme1.xml", theme);
    await preparePptx(zip);
    const slide = await zip.file("ppt/slides/slide1.xml")!.async("string");
    expect([...slide.matchAll(/<p:(sp|pic)>.*?name="([^"]*)"/g)].map(([, kind, name]) => `${kind} ${name}`)).toEqual(["sp Box oneverse:shadow #0000ff 1 0 12700 0 1", "sp oneverse:crop 0 0 0 0 oneverse:shadow #0000ff 1 0 12700 0 1", "pic Photo"]);
  });
});
