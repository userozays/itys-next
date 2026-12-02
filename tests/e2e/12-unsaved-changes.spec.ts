import { expect, test, type Page } from "@playwright/test";
import { ADMIN, signIn } from "./helpers";

// Builds on 01–11: the admin works in Akdeniz Lojistik; notification settings exist (05).
test.describe.configure({ mode: "serial" });

async function signInAdmin(page: Page) {
  await signIn(page, ADMIN);
  await expect(page.getByRole("heading", { name: "Pano" })).toBeVisible();
}

const navLink = (page: Page, name: string) => page.getByRole("link", { name, exact: true }).first();
const warning = (page: Page) => page.getByRole("dialog").filter({ hasText: "Kaydedilmemiş değişiklikler var" });

/** Opens the new-device form the way a user does, so Back has an in-app page to return to. */
async function openNewDeviceForm(page: Page) {
  await page.goto("/assets");
  await page.getByRole("link", { name: "Yeni cihaz" }).click();
  await expect(page.getByRole("heading", { name: "Yeni cihaz" })).toBeVisible();
}

test("an untouched form, or one changed and changed back, lets you leave without asking", async ({ page }) => {
  await signInAdmin(page);
  await openNewDeviceForm(page);
  await navLink(page, "Lisanslar").click();
  await expect(page).toHaveURL(/\/licenses$/);

  await openNewDeviceForm(page);
  await page.getByLabel("Cihaz adı").fill("Geçici");
  await page.getByLabel("Cihaz adı").fill("");
  await navLink(page, "Lisanslar").click();
  await expect(page).toHaveURL(/\/licenses$/);
});

test("a link asks before throwing changes away (QA UX note)", async ({ page }) => {
  await signInAdmin(page);
  await openNewDeviceForm(page);
  await page.getByLabel("Cihaz adı").fill("Yarım Kalan PC");

  await navLink(page, "Lisanslar").click();
  await expect(warning(page)).toBeVisible();
  await warning(page).getByRole("button", { name: "Sayfada kal" }).click();
  await expect(warning(page)).toBeHidden();
  await expect(page).toHaveURL(/\/assets\/new$/);
  await expect(page.getByLabel("Cihaz adı")).toHaveValue("Yarım Kalan PC");

  await navLink(page, "Lisanslar").click();
  await warning(page).getByRole("button", { name: "Çık" }).click();
  await expect(page).toHaveURL(/\/licenses$/);
});

test("the browser's back button asks too", async ({ page }) => {
  await signInAdmin(page);
  await openNewDeviceForm(page);
  await page.getByLabel("Cihaz adı").click();
  await page.keyboard.type("Geri Tuşu PC");

  await page.evaluate(() => history.back());
  await expect(warning(page)).toBeVisible();
  await warning(page).getByRole("button", { name: "Sayfada kal" }).click();
  await expect(page).toHaveURL(/\/assets\/new$/);
  await expect(page.getByLabel("Cihaz adı")).toHaveValue("Geri Tuşu PC");

  await page.evaluate(() => history.back());
  await warning(page).getByRole("button", { name: "Çık" }).click();
  await expect(page).toHaveURL(/\/assets$/);
});

test("closing or reloading the tab gets the browser's own question", async ({ page }) => {
  await signInAdmin(page);
  await page.goto("/licenses/new");
  await page.getByLabel("Yazılım").click();
  await page.keyboard.type("Yarım Lisans");

  const asked = page.waitForEvent("dialog");
  await page.close({ runBeforeUnload: true });
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
});

test("after saving, leaving does not ask", async ({ page }) => {
  await signInAdmin(page);

  // A form that stays on the page after saving.
  await page.goto("/notifications");
  await page.getByLabel("Sohbet kimliği").fill("-100999888");
  await page.getByRole("button", { name: "Kaydet" }).click();
  await expect(page.getByText("Ayarlar kaydedildi.")).toBeVisible();
  await navLink(page, "Pano").click();
  await expect(page).toHaveURL(/\/$/);

  // A form that opens the saved record.
  await openNewDeviceForm(page);
  await page.getByLabel("Cihaz adı").fill("Kaydedilen PC");
  await page.getByRole("button", { name: "Kaydet" }).click();
  await expect(page.getByRole("heading", { name: "Kaydedilen PC" })).toBeVisible();
  await expect(warning(page)).toHaveCount(0);
});
