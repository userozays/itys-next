import { expect, test } from "@playwright/test";
import { ADMIN, signIn } from "./helpers";

// QA Ö9: a company's own people get its expiry warnings by e-mail.
test.describe.configure({ mode: "serial" });

test("an admin gives a company its own notification addresses", async ({ page }) => {
  await signIn(page, ADMIN);
  await expect(page.getByRole("heading", { name: "Pano" })).toBeVisible();
  await page.goto("/companies");
  await page.getByRole("button", { name: "Düzenle: Akdeniz Lojistik" }).click();
  const dialog = page.getByRole("dialog");
  const field = dialog.getByLabel("Bildirim e-postaları");

  await field.fill("bt@akdeniz.example, yanlis-adres");
  await dialog.getByRole("button", { name: "Kaydet" }).click();
  await expect(dialog.getByText("Geçerli bir e-posta adresi gir.")).toBeVisible();

  await field.fill("bt@akdeniz.example; it@akdeniz.example");
  await dialog.getByRole("button", { name: "Kaydet" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("2 ek bildirim alıcısı")).toBeVisible();

  // Kept as entered when the dialog is opened again.
  await page.getByRole("button", { name: "Düzenle: Akdeniz Lojistik" }).click();
  await expect(page.getByRole("dialog").getByLabel("Bildirim e-postaları")).toHaveValue("bt@akdeniz.example, it@akdeniz.example");
  await page.getByRole("dialog").getByRole("button", { name: "Vazgeç" }).click();

  await page.goto("/notifications");
  const list = page.getByTestId("company-recipients");
  await expect(list).toContainText("Akdeniz Lojistik");
  await expect(list).toContainText("bt@akdeniz.example, it@akdeniz.example");
});
