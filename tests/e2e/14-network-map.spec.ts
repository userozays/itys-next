import { expect, test, type Page } from "@playwright/test";
import { ADMIN, signIn } from "./helpers";

// Builds on 13: Akdeniz Lojistik has "Ana Switch" and "Muhasebe PC" in "Merkez Ofis".
test.describe.configure({ mode: "serial" });

async function signInAdmin(page: Page) {
  await signIn(page, ADMIN);
  await expect(page.getByRole("heading", { name: "Pano" })).toBeVisible();
}

test("the topology is the default view, and a device found by name shows its details", async ({ page }) => {
  await signInAdmin(page);
  await page.goto("/map");
  await expect(page.getByTestId("topology")).toBeVisible();

  await page.getByRole("combobox", { name: "Cihaza git…" }).first().fill("Ana Sw");
  await page.getByRole("option", { name: /^Ana Switch \(/ }).click();
  const details = page.getByRole("complementary", { name: "Cihaz bilgisi" });
  await expect(details).toContainText("Ana Switch");
  await expect(details).toContainText("Ağ cihazı");
  await expect(details).toContainText("Merkez Ofis");

  await details.getByRole("link", { name: "Cihaz sayfasını aç" }).click();
  await expect(page.getByRole("heading", { name: "Ana Switch" })).toBeVisible();
});

test("the office in 3D is one click away", async ({ page }) => {
  await signInAdmin(page);
  await page.goto("/map");
  await page.getByRole("link", { name: "Ofis 3B", exact: true }).click();
  await expect(page.getByTestId("office-3d").locator("canvas")).toBeVisible();
  await expect(page.getByText("Bu tarayıcı 3B çizimi desteklemiyor")).toHaveCount(0);
  await page.getByRole("link", { name: "Topoloji", exact: true }).click();
  await expect(page.getByTestId("topology")).toBeVisible();
});

test("without WebGL the office view falls back to the topology and says why", async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      if (type === "webgl" || type === "webgl2") return null;
      return (original as (...args: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof original;
  });
  await signInAdmin(page);
  await page.goto("/map?view=office");
  await expect(page.getByText("Bu tarayıcı 3B çizimi desteklemiyor; topoloji gösteriliyor.")).toBeVisible();
  await expect(page.getByTestId("topology")).toBeVisible();
});

test("the view is moved with buttons: zoom, group, rooms, turn", async ({ page }) => {
  await signInAdmin(page);
  await page.goto("/map");
  await expect(page.getByTestId("topology")).toBeVisible();
  const controls = page.getByRole("group", { name: "Görünüm düğmeleri" });
  for (const name of ["Yakınlaştır", "Uzaklaştır", "Tümünü göster"]) await controls.getByRole("button", { name }).click();
  await page.getByRole("group", { name: "Odalar" }).getByRole("button", { name: "Merkez Ofis" }).click();

  // Without room groups the room shortcuts go away (the grouping itself is covered by the layout tests).
  const group = controls.getByRole("button", { name: "Odalara göre grupla" });
  await expect(group).toHaveAttribute("aria-pressed", "true");
  await group.click();
  await expect(group).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("group", { name: "Odalar" })).toHaveCount(0);

  await page.goto("/map?view=office");
  await expect(page.getByTestId("office-3d").locator("canvas")).toBeVisible();
  for (const name of ["Sola çevir", "Sağa çevir"]) await controls.getByRole("button", { name }).click();
});

test("full screen fills the window and Esc leaves it", async ({ page }) => {
  await signInAdmin(page);
  await page.goto("/map");
  const frame = page.getByTestId("map-frame");
  await expect(frame.getByTestId("topology")).toBeVisible();
  await page.getByRole("button", { name: "Tam ekran" }).click();
  await expect(page.getByRole("button", { name: "Tam ekrandan çık" })).toBeVisible();
  const viewport = page.viewportSize()!;
  await expect.poll(async () => (await frame.boundingBox())?.height).toBe(viewport.height);
  // Finding a device still works on top of the map.
  await page.getByRole("combobox", { name: "Cihaza git…" }).first().fill("Ana Sw");
  await expect(page.getByRole("option", { name: /^Ana Switch \(/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Tam ekran" })).toBeVisible();
  await expect.poll(async () => (await frame.boundingBox())?.height).toBeLessThan(viewport.height);
});
