import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

// 3 configurations: Basic, HD, and HD with GPS.
const PHONE = `features
    Phone
        mandatory
            Screen
                alternative
                    Basic
                    HD
        optional
            GPS
constraints
    GPS => HD
`;
// Too many configurations to list: something to stop.
const MANY = `features
    R
        optional
${Array.from({ length: 40 }, (_, i) => `            F${i}`).join("\n")}
`;

const output = (page) => page.locator(".react-resizable");
const footer = (page) => page.locator("footer");

// The cookie banner covers the status bar. Declined: nothing is sent.
test.beforeEach(({ context, baseURL }) =>
  context.addCookies([{ name: "ga_cookie_consent", value: "false", url: baseURL }]));

async function open(page, name, content) {
  await page.goto("/");
  await page.locator("#fileInput").setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(content) });
}

async function openValid(page, content) {
  await open(page, "model.uvl", content);
  await expect(footer(page)).toContainText("✓ Valid model", { timeout: 60_000 });
}

async function choose(page, button, option) {
  await button.click();
  await page.getByRole("menu").getByText(option, { exact: true }).click();
}

const analyse = (page, operation) =>
  choose(page, page.getByRole("button", { name: "Operations", exact: true }).nth(1), operation);
const configure = (page, operation) =>
  choose(page, page.getByRole("button", { name: "Configuration operations" }), operation);

async function saved(page, action) {
  const [download] = await Promise.all([page.waitForEvent("download"), action()]);
  return { name: download.suggestedFilename(), data: await readFile(await download.path()) };
}

test("every solver counts the configurations, and nothing leaves the browser", async ({ page }) => {
  const hosts = new Set();
  page.on("request", (request) => {
    const { protocol, hostname } = new URL(request.url());
    if (protocol.startsWith("http")) hosts.add(hostname);
  });
  // The optional solvers too, as if the user had installed them.
  await page.addInitScript(() =>
    localStorage.setItem("flamapy-ide.flamapy.engine.flamapyPlugins", '{"sdd":true,"sharpsat":true}'));
  await openValid(page, PHONE);

  const solvers = await page.getByRole("tab").allTextContents();
  expect(solvers).toEqual(["Auto", "BDD", "SAT", "SDD", "SHARPSAT", "Z3"]);
  // Each result names another solver than the one before, so an old one cannot pass. Auto is
  // the last, after Z3, which it only takes for models with numbers.
  for (const solver of [...solvers.slice(1), "Auto"]) {
    await page.getByRole("tab", { name: solver, exact: true }).click();
    await analyse(page, "Number of configurations");
    // An approximate solver says that it is not exact before its name.
    const name = solver === "Auto" ? "(?!Z3)" : solver;
    await expect(output(page)).toContainText(new RegExp(`configurations3\\D*Solver: ${name}`, "i"));
  }
  hosts.delete("cdn.jsdelivr.net"); // the code of the editor (monaco)
  expect([...hosts]).toEqual(["localhost"]);
});

test("a sample model with numbers runs on Z3 without choosing it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start from a sample model" }).click();
  await page.getByRole("button", { name: /^Pizza/ }).click();
  await expect(footer(page)).toContainText("✓ Valid model", { timeout: 60_000 });
  await analyse(page, "Satisfiable");
  await expect(output(page)).toContainText(/True\s*Solver: Z3/);
});

test("shows the errors of a model, and why an import fails", async ({ page }) => {
  await open(page, "model.uvl", "features\n    A\n        optionall\n            B\n");
  await expect(footer(page)).toContainText(/✗ \d+ problem/, { timeout: 60_000 });
  await page.getByTitle("Show problems").click();
  await expect(output(page)).toContainText("mismatched input 'optionall'");
  await expect(output(page)).toContainText("[Ln 3, Col 9]");

  await open(page, "my.model.JSON", '{"a": 1}');
  await expect(output(page)).toContainText("The file has no 'features'", { timeout: 60_000 });
});

test("underlines the problems in the editor until they are solved", async ({ page }) => {
  await open(page, "model.uvl", "features\n    A\n        optional\n            Bee\n            Bee\n");
  const underlined = page.locator(".monaco-editor .squiggly-error");
  await expect(underlined).toHaveCount(2, { timeout: 60_000 });
  await underlined.first().hover({ force: true });
  await expect(page.locator(".monaco-hover").first()).toContainText("feature 'Bee' is declared twice (lines 4 and 5)");

  // Rename the second one.
  await page.locator(".view-line", { hasText: "Bee" }).last().click();
  await page.keyboard.press("End");
  await page.keyboard.type("2");
  await expect(footer(page)).toContainText("✓ Valid model");
  await expect(underlined).toHaveCount(0);
});

test("a click on a problem goes to its line, also from another tab", async ({ page }) => {
  const many = Array.from({ length: 200 }, (_, i) => `            F${i}`).join("\n");
  await open(page, "model.uvl", `features\n    A\n        optional\n${many}\nconstraints\n    F1 => Zed\n`);
  await expect(footer(page)).toContainText("✗ 1 problem", { timeout: 60_000 });
  await page.getByRole("button", { name: "Graph", exact: true }).click();
  await page.getByTitle("Show problems").click();
  await output(page).getByText("'Zed', which is not declared").click();
  await expect(page.locator(".view-line", { hasText: "F1 => Zed" })).toBeVisible();
  // The name is selected: typing replaces it.
  await page.keyboard.type("F2");
  await expect(footer(page)).toContainText("✓ Valid model");
});

test("Stop ends a long operation and keeps the model", async ({ page }) => {
  await openValid(page, MANY);
  await page.getByRole("tab", { name: "BDD" }).click();
  await analyse(page, "Configurations");
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(output(page)).toContainText("Operation interrupted.");
  await expect(footer(page)).toContainText("Ready", { timeout: 60_000 });
  await analyse(page, "Number of configurations");
  await expect(output(page)).toContainText(String(2 ** 40));
});

test("saves the model, the graph and a chart", async ({ page }) => {
  await openValid(page, PHONE);
  const model = await saved(page, () => choose(page, page.getByRole("button", { name: "Export", exact: true }), "SPLOT"));
  expect(model.name).toBe("model.sxfm");
  expect(model.data.toString()).toContain("GPS");

  await page.getByRole("button", { name: "Graph", exact: true }).click();
  const graph = await saved(page, () => page.getByRole("button", { name: "Export as SVG" }).click());
  expect(graph.name).toBe("tree-visualization.svg");
  expect(graph.data.toString()).toContain("GPS");

  await page.getByRole("button", { name: "Config. Distribution" }).click();
  const chart = await saved(page, () => page.getByRole("button", { name: "Download PNG" }).click());
  expect(chart.name).toBe("configuration-distribution.png");
  expect(chart.data.subarray(1, 4).toString()).toBe("PNG");
});

test("the graph shows the attributes the user chooses, and remembers them", async ({ page }) => {
  await openValid(page, `features
    Phone
        optional
            Screen {cost 12, maker 'Acme'}
                optional
                    HD
            Integer Memory {cost 3}
`);
  const graph = page.locator("svg.rd3t-svg");
  const openGraph = () => page.getByRole("button", { name: "Graph", exact: true }).click();
  await openGraph();
  await expect(graph).toContainText("Memory : Integer");
  await expect(graph).not.toContainText("cost");

  await page.getByRole("button", { name: "Display options" }).click();
  await page.getByLabel("Attributes").check();
  await expect(graph).toContainText("cost = 12");
  await expect(graph).toContainText("maker = Acme");
  await page.getByLabel("maker").uncheck();
  await page.getByLabel("Feature types").uncheck();
  await page.getByLabel("Direction").selectOption("Left to right");
  await page.getByLabel("Levels open").selectOption("1");
  await expect(graph).toContainText("+1");
  await expect(graph).not.toContainText(/maker|Integer|HD/);
  const svg = await saved(page, () => page.getByRole("button", { name: "Export as SVG" }).click());
  expect(svg.data.toString()).toContain("cost = 3");

  await page.getByRole("button", { name: "Source", exact: true }).click();
  await openGraph();
  await expect(graph).toContainText("cost = 12");
  await expect(graph).not.toContainText(/maker|HD/);
});

test("says it when flamapy cannot start", async ({ page }) => {
  await page.route("**/plugins.conf.json", (route) => route.abort());
  await open(page, "model.uvl", PHONE);
  await expect(output(page)).toContainText("Flamapy could not start", { timeout: 30_000 });
  await expect(output(page)).toContainText("Reload the page");
  await expect(footer(page)).toContainText("Flamapy could not start");
  await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
});

test("a share link opens the same model", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openValid(page, PHONE);
  await page.getByRole("button", { name: "Share link" }).click();
  await expect(page.getByText("Link copied!")).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());

  const other = await context.newPage();
  await other.goto(link);
  await expect(footer(other)).toContainText("✓ Valid model", { timeout: 60_000 });
  await analyse(other, "Number of configurations");
  await expect(output(other)).toContainText(/3\s*Solver: /);
});

test("computes the model information and configures step by step", async ({ page }) => {
  await openValid(page, PHONE);
  await page.getByRole("button", { name: "Validate & compute metrics" }).click();
  await expect(page.getByText("Atomic Sets:").locator("..")).toContainText("Show Details");
  await expect(page.getByText("Leaf Number:").locator("..")).toContainText("3");

  await configure(page, "Interactive Configuration");
  const finish = page.getByRole("button", { name: "Download configuration" });
  const next = page.getByRole("button", { name: "Next", exact: true });
  await page.getByLabel("HD").or(page.getByLabel("GPS")).first().waitFor();
  for (let step = 0; step < 5 && !(await finish.isVisible()); step += 1) {
    const option = page.getByLabel("HD").or(page.getByLabel("GPS"));
    const asked = await option.first().locator("..").textContent();
    await option.first().check();
    await next.click();
    await expect(finish.or(page.getByLabel(asked === "HD" ? "GPS" : "HD"))).toBeVisible();
  }
  const { name, data } = await saved(page, () => finish.click());
  expect(name).toBe("configuration.json");
  expect(JSON.parse(data.toString())).toMatchObject({ HD: true, GPS: true, Basic: false });
});
