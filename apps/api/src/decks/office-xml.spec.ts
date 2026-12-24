import { describe, expect, it } from "vite-plus/test";
import { readXml } from "./office-xml.js";

describe("the XML of office files", () => {
  it("reads elements, attributes and their words", () => {
    const root = readXml('<?xml version="1.0"?><a:b x="1" y=\'2\'><!-- note --><a:c/><a:d>ppt_x</a:d></a:b>');
    expect(root).toEqual({ name: "a:b", attrs: { x: "1", y: "2" }, children: [{ name: "a:c", attrs: {}, children: [] }, { name: "a:d", attrs: {}, children: ["ppt_x"] }] });
  });

  it("knows an element by its standard's name, whatever prefix the file gives it, and passes over what isn't XML", () => {
    expect(readXml('<x:sld xmlns:x="http://schemas.openxmlformats.org/presentationml/2006/main"><x:cSld name="a &gt; b &#233;"/></x:sld>')).toMatchObject({ name: "p:sld", children: [{ name: "p:cSld", attrs: { name: "a > b é" } }] });
    expect(readXml("<a><b></c><d")).toMatchObject({ name: "a", children: [{ name: "b" }] });
    expect(readXml("nothing here").children).toEqual(["nothing here"]);
  });
});
