/** The operator's console (issue #1025), driven the way an operator does: its mode, its sidebar's tools, who runs the screens. */

/** This browser's console opens in Advanced, unless it has its own choice by then: kept as an operator's would be, over reloads. */
export async function operatorAdvanced(page) {
  await page.addInitScript(() => {
    const key = "oneverse.operator.display";
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ mode: "advanced" }));
  });
}

/** Opens a tool's panel from the console's sidebar (set, songs, bible, decks, timers, messages, screens), and hands it over. */
export async function operatorTool(page, tool) {
  const panel = page.locator(`[data-testid="operator-panel"][data-tool="${tool}"]`);
  if (!(await panel.count())) await page.getByTestId(`operator-tool-${tool}`).click();
  await panel.waitFor();
  return panel;
}

/** Runs the screens from here, beside the leader ("shared") or alone ("exclusive"), unless it does already. */
export async function takeScreens(page, how = "shared") {
  const control = page.getByTestId("operator-control");
  await control.waitFor({ timeout: 15000 });
  if ((await control.getAttribute("data-control")) !== how) {
    await control.click();
    await page.getByTestId(`operator-take-${how}`).click();
    await page.locator(`[data-testid="operator-control"][data-control="${how}"]`).waitFor();
    await page.keyboard.press("Escape");
  }
  await page.getByTestId("operator-control-menu").waitFor({ state: "detached" });
}

/** One of the buttons under who runs the screens: "switch" (alone or shared), "release" (given back). */
export async function changeControl(page, what, then) {
  await page.getByTestId("operator-control").click();
  await page.getByTestId(`operator-control-${what}`).click();
  await page.locator(`[data-testid="operator-control"][data-control="${then}"]`).waitFor();
  await page.keyboard.press("Escape");
  await page.getByTestId("operator-control-menu").waitFor({ state: "detached" });
}

/** Nothing focused, so the page's keys aren't a button's. */
export const letGo = (page) => page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
