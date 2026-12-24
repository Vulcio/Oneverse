import { expect, it } from "vite-plus/test";
import { soundShape } from "./sound-shape.js";

it("keeps the loudest of each stretch, from 0 to 100", () => {
  const peaks = new Uint8Array(800);
  peaks[5] = 255;
  peaks[799] = 51;
  const shape = soundShape(peaks);
  expect(shape).toHaveLength(80);
  expect([shape[0], shape[1], shape[79]]).toEqual([100, 0, 20]);
  expect(soundShape(new Uint8Array(0))).toEqual([]);
  expect(soundShape(Uint8Array.of(255, 0))).toEqual([100, 0]);
});
