import { describe, expect, it } from "vitest";
import {
  attributeLines, attributeNames, boxHeight, DEFAULT_OPTIONS, HEADER_HEIGHT, tallestBox,
} from "./graphOptions";

const feature = (name, attributes, children) => ({
  name,
  attributes: { attributes: Object.entries(attributes).map(([key, value]) => ({ name: key, value })) },
  children,
});
const tree = feature("A", {}, [
  feature("B", { cost: "12", flag: "" }),
  feature("C", { cost: "3", "size.x": "a value that does not fit in its box" }),
]);
const shown = { ...DEFAULT_OPTIONS, attributes: true };

describe("graph options", () => {
  it("lists the attributes of the model once", () => {
    expect(attributeNames(tree)).toEqual(["cost", "flag", "size.x"]);
    expect(attributeNames(null)).toEqual([]);
  });

  it("shows attributes only when asked, without the hidden ones", () => {
    const [b, c] = tree.children;
    expect(attributeLines(b, DEFAULT_OPTIONS)).toEqual([]);
    expect(attributeLines(b, shown).map((line) => line.text)).toEqual(["cost = 12", "flag"]);
    expect(attributeLines(b, { ...shown, hiddenAttributes: ["cost"] })).toHaveLength(1);
    const [, long] = attributeLines(c, shown);
    expect(long.text).toMatch(/^size\.x = a value.*…$/);
    expect(long.full).toBe("size.x = a value that does not fit in its box");
  });

  it("limits the lines of a box and keeps the rest in the tooltip", () => {
    const many = feature("M", Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`a${i}`, "1"])));
    const lines = attributeLines(many, shown);
    expect(lines).toHaveLength(8);
    expect(lines[7]).toEqual({ text: "+3 more", full: "a7 = 1\na8 = 1\na9 = 1" });
  });

  it("makes room for the tallest box", () => {
    expect(tallestBox(tree, DEFAULT_OPTIONS)).toBe(HEADER_HEIGHT);
    expect(tallestBox(tree, shown)).toBe(boxHeight(tree.children[0], shown));
    expect(tallestBox({ name: "Root" }, shown)).toBe(HEADER_HEIGHT);
  });
});
