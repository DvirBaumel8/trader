import { expect, test } from '@playwright/test';
import { signUpAndSignIn } from './helpers';

test.describe('the chat', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
    await signUpAndSignIn(page, 'chat');
    await page.goto('/');
  });

  const box = (page: import('@playwright/test').Page) => page.getByPlaceholder(/דבר עם Trader/);
  const send = async (page: import('@playwright/test').Page, text: string) => {
    await box(page).fill(text);
    await box(page).press('Enter');
  };

  test('a buy shows up in Holdings, and a sale moves it to the watchlist', async ({ page }) => {
    await send(page, 'קניתי NVDA');
    await expect(page.getByText('נוספו: NVDA')).toBeVisible();
    await page.getByRole('link', { name: 'החזקות' }).click();
    await expect(page.getByTestId('holding-NVDA')).toBeVisible();
    await page.getByRole('link', { name: 'צ׳אט' }).click();
    await send(page, 'מכרתי NVDA');
    await expect(page.getByText('נמכרו והועברו לרשימת המעקב: NVDA')).toBeVisible();
    await page.getByRole('link', { name: 'מעקב' }).click();
    await expect(page.getByTestId('watch-NVDA')).toBeVisible();
  });

  test('a pasted list adds every ticker to Holdings', async ({ page }) => {
    await send(page, 'קניתי: 1. AMD 2. SMCI');
    await expect(page.getByText('נוספו: AMD, SMCI')).toBeVisible();
    await page.getByRole('link', { name: 'החזקות' }).click();
    await expect(page.getByTestId('holding-AMD')).toBeVisible();
    await expect(page.getByTestId('holding-SMCI')).toBeVisible();
  });

  test('turns free text into a prompt that can be copied', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    await send(page, 'תעקוב אחרי AAPL');
    await expect(page.getByText('במעקב: AAPL')).toBeVisible();
    await send(page, 'על מה כדאי לי להסתכל השבוע?');
    await expect(page.getByText('פרומפט ל-Gemini')).toBeVisible();
    await expect(page.locator('pre')).toContainText('רשימת המעקב שלי:');
    await expect(page.locator('pre')).toContainText('AAPL');
    await page.getByRole('button', { name: 'העתק', exact: true }).click();
    await expect(page.getByRole('button', { name: /^(הועתק|העתק)$/ })).toBeVisible();
  });

  test('Clear removes the reply and focuses the box', async ({ page }) => {
    await send(page, 'תעקוב אחרי AAPL');
    await expect(page.getByText('במעקב: AAPL')).toBeVisible();
    await page.getByRole('button', { name: 'נקה' }).click();
    await expect(page.getByText('במעקב: AAPL')).toHaveCount(0);
    await expect(box(page)).toBeFocused();
  });
});
