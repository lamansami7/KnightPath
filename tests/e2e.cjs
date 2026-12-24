// Browser tests. Needs Playwright on NODE_PATH and a running server:
//   BASE_URL=http://localhost:3000 NODE_PATH=<dir>/node_modules node tests/e2e.cjs
const { chromium } = require("playwright");
const fs = require("fs");
const U = process.env.BASE_URL || "http://localhost:3000";
const SHOTS = process.env.SHOTS;

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  let failures = 0;
  const open = async (options = {}) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"], ...options });
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(`${page.url()} ${e.message}`));
    page.on("console", (m) => m.type() === "error" && errors.push(`${page.url()} ${m.text()}`));
    return page;
  };
  const page = await open();
  const shot = (p, name) => SHOTS && p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: name.startsWith("full") });
  const step = async (name, fn) => {
    try {
      await fn();
      console.log("ok  ", name);
    } catch (e) {
      failures++;
      console.log("FAIL", name, "-", e.message.split("\n")[0]);
    }
  };
  const move = async (p, uci) => {
    for (const s of [uci.slice(0, 2), uci.slice(2, 4)]) {
      const r = await p.locator(`[data-square="${s}"]`).first().boundingBox();
      await p.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
    }
  };

  const stamp = String(Date.now()).slice(-6);
  await step("visitor sees the landing page with no prefilled player", async () => {
    await page.goto(U + "/");
    await page.getByRole("heading", { name: /Understand your chess/ }).waitFor({ timeout: 30000 });
    const value = await page.getByPlaceholder("Enter your Chess.com username").inputValue();
    if (value) throw new Error("username input was prefilled: " + value);
    await page.getByPlaceholder("Enter your Chess.com username").fill("no-such-user-xyzzy");
    await page.getByRole("button", { name: "Analyze My Games" }).click();
    await page.getByRole("alert").waitFor({ timeout: 30000 });
    await shot(page, "landing");
  });
  await step("sign up creates an account and lands on the dashboard", async () => {
    await page.goto(U + "/auth/signup");
    await page.getByLabel(/KnightPath username/).fill("e2e" + stamp);
    await page.getByLabel(/Email address/).fill(`e2e${stamp}@example.com`);
    await page.getByLabel(/^Password$/, { exact: true }).fill("password123");
    await page.getByLabel(/Confirm password/).fill("password123");
    await page.getByRole("button", { name: "Create account" }).click();
    for (const title of ["Today's training", "Biggest weaknesses", "Recommended exercise", "Rating progress", "Results", "Training progress", "Recent games", "Recent reviews", "Quick access"]) await page.getByRole("heading", { name: title }).waitFor({ timeout: 30000 });
    await page.waitForTimeout(1200);
    await shot(page, "dashboard");
  });
  await step("sidebar collapses and expands", async () => {
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await page.waitForTimeout(400);
    const width = (await page.locator("aside").first().boundingBox()).width;
    if (width > 80) throw new Error("width " + width);
    await page.getByRole("button", { name: "Expand sidebar" }).click();
  });
  await step("chess.com month browser picks games", async () => {
    await page.goto(U + "/connect");
    await page.getByPlaceholder("Chess.com username").fill(process.env.CHESSCOM_TEST_USER || "erik");
    await page.getByRole("button", { name: "Find player" }).click();
    await page.getByRole("button", { name: "Pick games" }).first().click();
    await page.getByText(/Select all new/).waitFor();
    await page.getByRole("button", { name: /^Import 1 month/ }).click();
    await page.getByText("Finished.", { exact: false }).waitFor({ timeout: 30000 });
    await shot(page, "connect");
  });
  await step("library search and sort", async () => {
    await page.goto(U + "/games");
    await page.getByText("Players").waitFor();
    await page.getByLabel("Sort games").selectOption("longest");
    await page.getByLabel("Search games").fill("eg63781");
    await page.waitForTimeout(400);
    if ((await page.getByLabel("Select game").count()) < 1) throw new Error("no result");
  });
  await step("batch analysis of selected games", async () => {
    await page.getByLabel("Search games").fill("");
    const boxes = page.getByLabel("Select game");
    for (let i = 0; i < 6; i++) await boxes.nth(i).check();
    await page.getByRole("button", { name: /Analyze selected/ }).click();
    await page.getByText(/· [6-9] reviewed|· \d\d reviewed/).waitFor({ timeout: 300000 });
  });
  await step("review: tools, engine lines, compare, export", async () => {
    await page.getByLabel("Search games").fill("eg63781");
    await page.locator('a[href^="/review/"]').first().click();
    await page.getByRole("button", { name: "Start Review" }).waitFor({ timeout: 200000 });
    await page.getByRole("button", { name: "Start Review" }).click();
    for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
    await page.getByRole("button", { name: /Compare/ }).click();
    if ((await page.locator("path[data-arrow]").count()) < 2) throw new Error("no comparison arrows");
    await page.getByRole("button", { name: "Engine lines" }).click();
    await page.getByText(/Stockfish · depth/).waitFor({ timeout: 30000 });
    await page.getByRole("button", { name: "Copy FEN" }).click();
    const fen = await page.evaluate(() => navigator.clipboard.readText());
    if (!/ [wb] /.test(fen)) throw new Error("clipboard " + fen);
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export PGN" }).click()]);
    if (!fs.readFileSync(await download.path(), "utf8").includes("%eval")) throw new Error("PGN lacks annotations");
    await shot(page, "review");
  });
  await step("training: queue drill records result", async () => {
    await page.goto(U + "/training");
    await page.getByRole("heading", { name: "Weakness report" }).waitFor({ timeout: 30000 });
    await page.getByRole("button", { name: "Show answer" }).click();
    await page.getByText("Why:").waitFor();
    await page.waitForTimeout(800);
    await shot(page, "full-training");
  });
  await step("tactics: show solution with explanation and history", async () => {
    await page.goto(U + "/tactics");
    await page.getByText("Your turn").waitFor();
    await page.getByRole("button", { name: "Show solution" }).click();
    await page.getByText("Puzzle history").waitFor({ timeout: 15000 });
    await page.locator("ol li").first().waitFor({ timeout: 15000 });
    await shot(page, "tactics");
  });
  await step("lesson demo and courses", async () => {
    await page.goto(U + "/lessons");
    await page.getByRole("heading", { name: "Start here" }).waitFor();
    await shot(page, "lessons");
    await page.goto(U + "/lessons?lesson=tactics-1");
    await page.getByRole("button", { name: /Next move/ }).click();
    await page.getByText("Nd6+", { exact: true }).waitFor();
  });
  await step("bot game at chosen strength", async () => {
    await page.goto(U + "/play");
    await page.getByLabel("Engine level").fill("25");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await move(page, "e2e4");
    await page.locator(".contents button").nth(1).waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: /Resign/ }).click();
    await page.getByRole("button", { name: "Sure?" }).click();
    await page.getByRole("link", { name: /Game Review/ }).last().waitFor();
  });
  await step("statistics and other pages", async () => {
    await page.goto(U + "/stats");
    await page.getByRole("heading", { name: "Mistakes and blunders per game" }).waitFor();
    await page.waitForTimeout(1000);
    await shot(page, "full-stats");
    for (const path of ["/openings", "/endgames", "/analysis", "/rush", "/settings", "/profile", "/review"]) {
      await page.goto(U + path);
      await page.waitForTimeout(700);
      if (await page.getByText(/Something went wrong|Page not found/).count()) throw new Error(path);
    }
  });
  await step("phone: no sideways scroll, menu works", async () => {
    const phone = await open({ viewport: { width: 360, height: 760 }, hasTouch: true, isMobile: true, storageState: await page.context().storageState() });
    for (const path of ["/", "/connect", "/games", "/play", "/tactics", "/training", "/stats", "/lessons", "/endgames", "/openings", "/analysis", "/settings"]) {
      await phone.goto(U + path);
      await phone.waitForTimeout(1100);
      const width = await phone.evaluate(() => document.documentElement.scrollWidth);
      if (width > 362) throw new Error(`${path} is ${width}px wide`);
    }
    await phone.goto(U + "/");
    await phone.waitForTimeout(1500);
    await shot(phone, "phone");
    await phone.getByRole("button", { name: "Open menu" }).click();
    await phone.getByRole("link", { name: "Position Analysis" }).click();
    await phone.waitForURL(/analysis/);
  });

  console.log("console errors:", errors.slice(0, 8));
  await browser.close();
  process.exit(failures || errors.length ? 1 : 0);
})();
