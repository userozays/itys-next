import { expect, test, type Page } from "@playwright/test";
import { ADMIN, signIn } from "./helpers";

// Builds on 13: Akdeniz Lojistik has "Ana Switch" and "Muhasebe PC" in "Merkez Ofis".
test.describe.configure({ mode: "serial" });

async function signInAdmin(page: Page) {
  await signIn(page, ADMIN);
  await expect(page.getByRole("heading", { name: "Pano" })).toBeVisible();
}

test("the office plan opens in 3D, and a device found by name shows its details", async ({ page }) => {
  await signInAdmin(page);
  await page.goto("/map");
  await expect(page.getByTestId("office-3d").locator("canvas")).toBeVisible();
  await expect(page.getByText("Bu tarayıcı 3B çizimi desteklemiyor")).toHaveCount(0);

  await page.getByRole("combobox", { name: "Cihaza git…" }).first().fill("Ana Sw");
  await page.getByRole("option", { name: /^Ana Switch \(/ }).click();
  const details = page.getByRole("complementary", { name: "Cihaz bilgisi" });
  await expect(details).toContainText("Ana Switch");
  await expect(details).toContainText("Ağ cihazı");
  await expect(details).toContainText("Merkez Ofis");

  await details.getByRole("link", { name: "Cihaz sayfasını aç" }).click();
  await expect(page.getByRole("heading", { name: "Ana Switch" })).toBeVisible();
});

test("the 2D view is one click away", async ({ page }) => {
  await signInAdmin(page);
  await page.goto("/map");
  await page.getByRole("link", { name: "2B", exact: true }).click();
  await expect(page.getByRole("region", { name: "Merkez Ofis" })).toBeVisible();
  await page.getByRole("link", { name: "3B", exact: true }).click();
  await expect(page.getByTestId("office-3d").locator("canvas")).toBeVisible();
});

test("without WebGL the plan falls back to 2D and says why", async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      if (type === "webgl" || type === "webgl2") return null;
      return (original as (...args: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof original;
  });
  await signInAdmin(page);
  await page.goto("/map");
  await expect(page.getByText("Bu tarayıcı 3B çizimi desteklemiyor; plan 2B gösteriliyor.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Merkez Ofis" })).toBeVisible();
});
