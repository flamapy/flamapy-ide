// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import StrongGraphView from "./StrongGraphView.jsx";

afterEach(cleanup);

const data = {
  name: "Phone", engine: "pysat",
  features: [
    { name: "LCD", status: "variable", abstract: false, atomicSet: null },
    { name: "OLED", status: "variable", abstract: false, atomicSet: 0 },
    { name: "GPS", status: "variable", abstract: false, atomicSet: null },
    { name: "Fast", status: "variable", abstract: false, atomicSet: 0 },
    { name: "Phone", status: "core", abstract: false, atomicSet: null },
    { name: "Ghost", status: "dead", abstract: false, atomicSet: null },
  ],
  complete: {
    requires: [["GPS", "OLED"], ["OLED", "Fast"], ["Fast", "OLED"]],
    excludes: [["LCD", "OLED"], ["LCD", "GPS"], ["LCD", "Fast"]],
    atleastone: [["LCD", "OLED"]],
  },
  reduced: { requires: [["GPS", "OLED"]], excludes: [["LCD", "OLED"]], atleastone: [["LCD", "OLED"]] },
  atomicSets: [["OLED", "Fast"]],
};

const nodes = (container) => container.querySelectorAll("g.sg-node");
const lines = (container) => container.querySelectorAll('svg[role="img"] line');

describe("StrongGraphView", () => {
  it("draws one node per variable feature and the links of the form it opens on", () => {
    const { container } = render(<StrongGraphView data={data} />);
    expect(nodes(container)).toHaveLength(4);        // core and dead features are not nodes
    expect(lines(container)).toHaveLength(2 + 3 + 1); // complete form: 2 requires lines (one with two heads), 3 excludes, 1 at-least-one
  });

  it("switches to the reduced form", () => {
    const { container } = render(<StrongGraphView data={data} />);
    fireEvent.click(screen.getByRole("tab", { name: "Reduced" }));
    // skeleton 1 + primitive conflict 1 + primitive at-least-one 1 + 1 dotted line tying the atomic set
    expect(lines(container)).toHaveLength(4);
  });

  it("turns a graph off with its checkbox", () => {
    const { container } = render(<StrongGraphView data={data} />);
    fireEvent.click(screen.getByLabelText(/^Excludes/));
    expect(lines(container)).toHaveLength(2 + 1);
  });

  it("shows what a clicked feature requires and excludes, and lists atomic, core and dead features", () => {
    const { container } = render(<StrongGraphView data={data} />);
    expect(screen.getByText("Core features (1)")).toBeTruthy();
    expect(screen.getByText("Dead features (1)")).toBeTruthy();
    fireEvent.click(nodes(container)[1]); // OLED
    expect(screen.getByText("Required by")).toBeTruthy();
    expect(screen.getByText("Always together with")).toBeTruthy();
  });

  it("explains an empty model instead of drawing nothing", () => {
    const allCore = { ...data, features: data.features.map((f) => ({ ...f, status: "core" })) };
    render(<StrongGraphView data={allCore} />);
    expect(screen.getByText(/no choices/)).toBeTruthy();
  });

  it("tells why the graphs are missing (a model with no products)", () => {
    render(<StrongGraphView data={{ error: "The model has no products." }} />);
    expect(screen.getByText(/The model has no products/)).toBeTruthy();
  });

  it("disables the at-least-one graph when it was not computed", () => {
    const without = { ...data, complete: { ...data.complete, atleastone: null }, reduced: { ...data.reduced, atleastone: null } };
    render(<StrongGraphView data={without} />);
    expect(screen.getByLabelText(/^At least one/).disabled).toBe(true);
  });
});
