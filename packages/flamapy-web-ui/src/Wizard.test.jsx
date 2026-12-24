// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Wizard from "./Wizard";

const question = (name) => ({
  currentQuestion: name, currentQuestionType: "optional", possibleOptions: [{ id: 0, name: `${name} option` }], history: {},
});
let root;
let container;
let answers;
const click = (label) => [...container.querySelectorAll("button")].find((button) => button.textContent === label).click();

beforeEach(async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  answers = [];
  const call = vi.fn((action) => {
    if (action === "startConfigurator") return Promise.resolve(question("First"));
    return new Promise((resolve, reject) => { answers.push({ action, resolve, reject }); });
  });
  container = document.createElement("div");
  root = createRoot(container);
  await act(async () => root.render(<Wizard call={call} setHistory={() => {}} saveFile={() => {}} />));
});
afterEach(() => act(() => root.unmount()));

it("answers a question once, however many clicks there are before the next one", async () => {
  await act(async () => { click("Next"); click("Next"); click("Previous"); });
  expect(answers.map(({ action }) => action)).toEqual(["answerQuestion"]);
  await act(async () => answers[0].resolve({ valid: true, nextQuestion: question("Second"), history: {} }));
  expect(container.textContent).toContain("Second option");
  await act(async () => click("Next"));
  expect(answers).toHaveLength(2);
});

it("says that an answer failed, and lets the user try again", async () => {
  await act(async () => click("Next"));
  await act(async () => answers[0].reject(new Error("The engine is restarting.")));
  expect(container.textContent).toContain("The engine is restarting.");
  await act(async () => click("Next"));
  expect(answers).toHaveLength(2);
});
