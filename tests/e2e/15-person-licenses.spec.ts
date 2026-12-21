import { expect, test } from "@playwright/test";
import { ADMIN, choose, signIn } from "./helpers";

// QA Ö5: per-person licenses. Works in Akdeniz Lojistik, the admin's first company.
test.describe.configure({ mode: "serial" });

test("a per-person license is given to people by name, up to its seats", async ({ page }) => {
  await signIn(page, ADMIN);
  await expect(page.getByRole("heading", { name: "Pano" })).toBeVisible();

  // A device assigned to someone, whose name the license will offer.
  await page.goto("/assets/new");
  await page.getByLabel("Cihaz adı").fill("Pazarlama Dizüstü");
  await page.getByLabel("Zimmetli kişi").fill("Gülşen Çelik");
  await page.getByRole("button", { name: "Kaydet" }).click();
  await expect(page.getByRole("heading", { name: "Pazarlama Dizüstü" })).toBeVisible();
  const devicePage = page.url();

  await page.goto("/licenses/new");
  await page.getByLabel("Yazılım").fill("Zoom Workplace");
  await choose(page, "Kime atanır", "Kişiye");
  await page.getByLabel("Koltuk sayısı").fill("2");
  await page.getByRole("button", { name: "Kaydet" }).click();
  await expect(page.getByRole("heading", { name: "Zoom Workplace" })).toBeVisible();
  await expect(page.getByText("Atandığı kişiler")).toBeVisible();
  await expect(page.getByText("Henüz kimseye atanmamış.")).toBeVisible();

  // Typing without Turkish letters still finds the person already in the company.
  const person = page.getByRole("combobox", { name: "Kişiye ata" });
  await person.fill("gulsen");
  await page.getByRole("option", { name: "Gülşen Çelik" }).click();
  await page.getByRole("button", { name: "Ata", exact: true }).click();
  await expect(page.getByRole("link", { name: "Gülşen Çelik" })).toBeVisible();
  await expect(page.getByText("1 / 2")).toBeVisible();

  // The same person again, in other letters, is refused.
  await person.fill("GÜLŞEN ÇELİK");
  await page.getByRole("button", { name: "Ata", exact: true }).click();
  await expect(page.getByText("Bu lisans bu kişiye zaten atanmış.")).toBeVisible();

  // A new name is fine too; then the seats are full.
  await person.fill("Kaan Tekin");
  await page.getByRole("button", { name: "Ata", exact: true }).click();
  await expect(page.getByRole("link", { name: "Kaan Tekin" })).toBeVisible();
  await expect(page.getByText("2 / 2")).toBeVisible();
  await expect(page.getByText("Boş koltuk yok. Yeni atama için bir kişiden kaldır")).toBeVisible();

  // While assigned, who it goes to is fixed.
  await page.getByRole("link", { name: "Düzenle" }).click();
  await expect(page.getByText("Atama varken değiştirilemez; önce atamaları kaldır.")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Kime atanır" })).toHaveCount(0);

  // The person's device lists the license.
  await page.goto(devicePage);
  const personal = page.getByTestId("person-licenses");
  await expect(personal).toContainText("Gülşen Çelik kişisinin lisansları");
  await expect(personal.getByRole("link", { name: "Zoom Workplace" })).toBeVisible();
});

test("removing a person frees the seat", async ({ page }) => {
  await signIn(page, ADMIN);
  await expect(page.getByRole("heading", { name: "Pano" })).toBeVisible();
  await page.goto("/licenses");
  await page.getByRole("link", { name: "Zoom Workplace", exact: true }).click();
  await page.getByRole("button", { name: "Atamayı kaldır: Kaan Tekin" }).click();
  await expect(page.getByRole("link", { name: "Kaan Tekin" })).toHaveCount(0);
  await expect(page.getByText("1 / 2")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Kişiye ata" })).toBeVisible();
});
