import { expect, test, type Page } from "@playwright/test";
import { ADMIN, choose, signIn } from "./helpers";

// Builds on 01–12: Akdeniz Lojistik has "Muhasebe PC" in "Merkez Ofis".
test.describe.configure({ mode: "serial" });

async function signInAdmin(page: Page) {
  await signIn(page, ADMIN);
  await expect(page.getByRole("heading", { name: "Pano" })).toBeVisible();
}

/** Picks the device a device is plugged into, in the searchable field of the device form. */
async function connectTo(page: Page, name: string) {
  // By id: the picker's open button carries the same name.
  const field = page.locator("#connectedToId");
  await field.fill(name.slice(0, 6));
  await page.getByRole("option", { name: new RegExp(`^${name} \\(`) }).click();
}

async function editDevice(page: Page, name: string) {
  await page.goto("/assets");
  await page.getByRole("link", { name: new RegExp(name) }).first().click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await page.getByRole("link", { name: "Düzenle" }).click();
}

test("a device is connected to a switch, and both sides show it", async ({ page }) => {
  await signInAdmin(page);
  await page.goto("/assets/new");
  await page.getByLabel("Cihaz adı").fill("Ana Switch");
  await choose(page, "Tür", "Ağ cihazı");
  await choose(page, "Konum", "Merkez Ofis");
  await page.getByRole("button", { name: "Kaydet" }).click();
  await expect(page.getByRole("heading", { name: "Ana Switch" })).toBeVisible();

  await editDevice(page, "Muhasebe PC");
  await connectTo(page, "Ana Switch");
  await page.getByRole("button", { name: "Kaydet" }).click();
  await expect(page.getByRole("heading", { name: "Muhasebe PC" })).toBeVisible();
  const connections = page.locator("[data-slot=card]").filter({ hasText: "Bağlantılar" });
  await expect(connections.getByRole("link", { name: /Ana Switch/ })).toBeVisible();

  await connections.getByRole("link", { name: /Ana Switch/ }).click();
  await expect(page.getByRole("heading", { name: "Ana Switch" })).toBeVisible();
  await expect(page.locator("[data-slot=card]").filter({ hasText: "Bağlantılar" }).getByRole("link", { name: /Muhasebe PC/ })).toBeVisible();
});

test("a connection that would make a loop is refused", async ({ page }) => {
  await signInAdmin(page);
  await editDevice(page, "Ana Switch");
  await connectTo(page, "Muhasebe PC");
  await page.getByRole("button", { name: "Kaydet" }).click();
  await expect(page.getByText("Muhasebe PC zaten bu cihaza bağlı; böyle bir bağlantı döngü olur.")).toBeVisible();
});

test("the network map draws rooms, devices and a line for each connection", async ({ page }) => {
  await signInAdmin(page);
  await page.getByRole("link", { name: "Ağ haritası" }).first().click();
  await expect(page.getByRole("heading", { name: "Ağ haritası" })).toBeVisible();

  const topology = page.getByTestId("topology");
  await expect(topology.locator("[data-zone]").filter({ hasText: "Merkez Ofis" })).toBeVisible();
  const sw = topology.getByRole("button", { name: /^Ana Switch/ });
  const pc = topology.getByRole("button", { name: /^Muhasebe PC/ }).first();
  await expect(sw).toBeVisible();
  await expect(pc).toBeVisible();
  await expect(topology.locator("path")).not.toHaveCount(0);
  // Lines that reach the internet carry moving light.
  await expect(topology.locator("[data-pulse]")).not.toHaveCount(0);

  // Focusing a device lights up what it hangs from.
  await pc.focus();
  await expect(sw.locator(":scope > rect")).toHaveClass(/stroke-primary/);

  await sw.click();
  const details = page.getByRole("complementary", { name: "Cihaz bilgisi" });
  await expect(details).toContainText("Ana Switch");
  await details.getByRole("link", { name: "Cihaz sayfasını aç" }).click();
  await expect(page.getByRole("heading", { name: "Ana Switch" })).toBeVisible();
});

test("removing the connection makes the device unconnected again", async ({ page }) => {
  await signInAdmin(page);
  await editDevice(page, "Muhasebe PC");
  await page.getByRole("button", { name: "Bağlantıyı kaldır" }).click();
  await page.getByRole("button", { name: "Kaydet" }).click();
  await expect(page.getByRole("heading", { name: "Muhasebe PC" })).toBeVisible();
  await expect(page.getByText("Bağlantı girilmemiş.")).toBeVisible();
});
