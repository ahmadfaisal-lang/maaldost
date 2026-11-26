import { expect, test } from "@playwright/test";

const EMAIL = process.env.E2E_EMAIL || "owner@demo.local";
const PASSWORD = process.env.E2E_PASSWORD || process.env.SEED_PASSWORD || "demo1234";

test("login → add product → search finds it → create order → verify payment", async ({ page }) => {
  const name = `Smoke Test Buffalo Feed ${Date.now().toString(36)}`;

  // login
  await page.goto("/login");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  // add product
  await page.goto("/products?edit=new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Price per bag (Rs)").fill("3333");
  await page.getByLabel("Stock (bags)").fill("50");
  await page.getByLabel("buffalo").check();
  await page.getByLabel("milk").check();
  await page.getByLabel(/Description/).first().fill("Smoke test feed for milking buffaloes");
  await page.getByRole("button", { name: "Add product" }).click();
  await expect(page.getByText("Product added")).toBeVisible();
  await expect(page.getByText(name)).toBeVisible();

  // search tester finds it
  await page.goto(`/search-tester?q=${encodeURIComponent(name)}`);
  await expect(page.locator("ol li").first()).toContainText(name);

  // create order manually
  await page.goto("/orders?new=1");
  // selects are located by name: a wrapping <label> includes the selected option in the accessible name
  const farmerSelect = page.locator('select[name="farmerId"]');
  const firstFarmer = await farmerSelect.locator("option").nth(1).getAttribute("value");
  await farmerSelect.selectOption(firstFarmer!);
  const productSelect = page.locator('select[name="productId"]').first();
  const productValue = await productSelect.locator("option", { hasText: name }).getAttribute("value");
  await productSelect.selectOption(productValue!);
  await page.locator('input[name="qty"]').first().fill("2");
  await page.getByRole("button", { name: "Create & confirm" }).click();
  await expect(page.getByText(/Order MD-\d+ created/)).toBeVisible();

  // verify a claimed payment (the seed has one waiting)
  await page.goto("/payments");
  const verify = page.getByRole("button", { name: "Verify" }).first();
  if (await verify.count()) {
    await verify.click();
    await expect(page.getByText("Payment verified")).toBeVisible();
  } else {
    test.info().annotations.push({ type: "note", description: "no claimed payment to verify (run pnpm seed --reset)" });
  }
});
