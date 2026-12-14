import { test, expect } from "@playwright/test";
import { seedSession } from "./seededSession";

/**
 * Reset progress is three deletes in a row. If one fails, the modal used to
 * stay open and say nothing, so the user could not tell whether their history
 * was gone. This test makes the first DELETE fail and checks that the error is
 * announced, the list is reloaded, and closing the modal clears the error.
 */

test("failed reset shows an alert, reloads the list, and clears on close", async ({
  page,
}) => {
  const user = await seedSession(page);

  const attempt = {
    id: "attempt-reset-1",
    user_id: user.id,
    cert_code: "CLF-C02",
    attempted_at: new Date().toISOString(),
    time_taken_seconds: 600,
    correct_answers: 10,
    total_questions: 20,
    score_percent: 50,
    passed: false,
    scaled_score: 500,
    domain_scores: {},
  };

  let attemptGets = 0;
  await page.route("**/rest/v1/**", async (route) => {
    const request = route.request();
    if (request.method() === "DELETE") {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: '{"message":"boom"}',
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: "[]",
    });
  });
  await page.route("**/rest/v1/exam_attempts**", async (route) => {
    if (route.request().method() === "DELETE") {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: '{"message":"boom"}',
      });
      return;
    }
    attemptGets += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([attempt]),
    });
  });

  await page.goto("/history");
  await page.getByRole("button", { name: "Reset progress" }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Reset everything" }).click();

  await expect(dialog.getByRole("alert")).toContainText(
    "Your progress could not be fully reset. Check your connection and try again.",
  );
  await expect(dialog).toBeVisible();
  await expect.poll(() => attemptGets).toBeGreaterThanOrEqual(2);

  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: "Reset progress" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveCount(0);
});
