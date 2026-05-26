import { expect, test } from "@playwright/test";

const FIXTURE_ADDRESS = "530 S King St, Honolulu, HI 96813";
const NO_RESULTS_ADDRESS = "1600 Pennsylvania Ave NW, Washington, DC 20500";

test("submits the fixture address from the keyboard and renders mock representative cards", async ({ page }) => {
  await page.goto("/");

  const addressInput = page.getByRole("textbox", { name: "Address" });
  await addressInput.fill(FIXTURE_ADDRESS);
  await addressInput.press("Enter");

  await expect(page.getByText("Mock data")).toBeVisible();

  const presidentCard = page.locator(".rep-card").filter({ hasText: "President of the United States" }).first();
  await expect(presidentCard).toBeVisible();
  await expect(presidentCard.getByRole("heading")).toHaveText(/\S+/);
  await expect(presidentCard.getByText("President of the United States")).toBeVisible();
  await expect(presidentCard.locator("dl")).toContainText("Source");
  await expect(presidentCard.locator("dl")).toContainText("fixture");
});

test("submits the prefilled fixture address without editing", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("textbox", { name: "Address" })).toHaveValue(FIXTURE_ADDRESS);
  await page.getByRole("button", { name: "Lookup" }).click();

  await expect(page.getByText("Mock data")).toBeVisible();
  await expect(page.locator(".rep-card").filter({ hasText: "President of the United States" }).first()).toBeVisible();
});

test("shows a safe validation error for invalid input", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("textbox", { name: "Address" }).fill("");
  await page.getByRole("button", { name: "Lookup" }).click();

  await expect(page.getByRole("alert")).toHaveText("Enter a valid address.");
  await expect(page.locator(".rep-card")).toHaveCount(0);
});

test("shows the mock no-results state for a valid address outside the fixture", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("textbox", { name: "Address" }).fill(NO_RESULTS_ADDRESS);
  await page.getByRole("button", { name: "Lookup" }).click();

  await expect(page.getByRole("status")).toHaveText("No representatives found for this address.");
  await expect(page.getByText("Mock data")).toBeVisible();
  await expect(page.locator(".rep-card")).toHaveCount(0);
});

test.describe("mobile viewport", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true
  });

  test("renders the public mock demo path on a phone-sized viewport", async ({ page }) => {
    await page.goto("/");

    await page.getByRole("textbox", { name: "Address" }).fill(FIXTURE_ADDRESS);
    await page.getByRole("button", { name: "Lookup" }).click();

    await expect(page.getByText("Mock data")).toBeVisible();
    await expect(page.locator(".rep-card").first()).toBeVisible();
    await expect(page.getByText("President of the United States")).toBeVisible();
  });
});
