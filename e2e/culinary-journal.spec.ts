import { test, expect } from '@playwright/test';
import fs from 'node:fs';

test.describe('Culinary Journal End-to-End Critical Flows', () => {
  test('1. Guest creates and saves a recipe, persists across full page reload', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: '记新菜谱' })).toBeVisible();

    await page.getByRole('button', { name: '记新菜谱' }).click();
    await page.getByPlaceholder('例如：日式照烧三文鱼').fill('Playwright 慢炖牛腩');
    await page.getByRole('button', { name: '保存入手帐' }).click();

    await expect(page.getByText('Playwright 慢炖牛腩').first()).toBeVisible();

    await page.reload();
    await expect(page.getByText('Playwright 慢炖牛腩').first()).toBeVisible();
  });

  test('2. Full backup export, localStorage wipe, and JSON import restore', async ({ page }, testInfo) => {
    await page.goto('/');
    await page.getByRole('button', { name: '记新菜谱' }).click();
    await page.getByPlaceholder('例如：日式照烧三文鱼').fill('E2E 全量备份测试菜');
    await page.getByRole('button', { name: '保存入手帐' }).click();
    await expect(page.getByText('E2E 全量备份测试菜').first()).toBeVisible();

    // Open Backup View and export full JSON bundle
    await page.getByRole('button', { name: '备份管理' }).first().click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /导出全量 JSON/ }).click();
    const download = await downloadPromise;

    const backupPath = testInfo.outputPath('culinary-backup.json');
    await download.saveAs(backupPath);
    const parsed = JSON.parse(fs.readFileSync(backupPath, 'utf-8')) as {
      version: string;
      recipes: Array<{ title: string }>;
    };
    expect(parsed.version).toBe('1.2.0');
    expect(parsed.recipes.some((r) => r.title === 'E2E 全量备份测试菜')).toBe(true);

    // Wipe storage cleanly and confirm the custom recipe disappeared
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.reload();
    await expect(page.getByText('E2E 全量备份测试菜')).toHaveCount(0);

    // Restore from exported JSON file
    await page.getByRole('button', { name: '备份管理' }).first().click();
    const fileInput = page.locator('input[type="file"][accept=".json"]');
    await fileInput.setInputFiles(backupPath);
    await expect(page.getByRole('status')).toContainText('全量还原成功');

    await page.getByRole('button', { name: '我的手帐' }).first().click();
    await expect(page.getByText('E2E 全量备份测试菜').first()).toBeVisible();
  });

  test('3. Register new account with explicit consent opt-in and import old backup with ownerId remap', async ({
    page,
  }, testInfo) => {
    await page.goto('/');

    // Create a guest recipe and export it first
    await page.getByRole('button', { name: '记新菜谱' }).click();
    await page.getByPlaceholder('例如：日式照烧三文鱼').fill('跨账号迁移测试菜');
    await page.getByRole('button', { name: '保存入手帐' }).click();

    await page.getByRole('button', { name: '备份管理' }).first().click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /导出全量 JSON/ }).click();
    const download = await downloadPromise;
    const backupPath = testInfo.outputPath('guest-migration.json');
    await download.saveAs(backupPath);

    // Simulate clean new device/browser storage
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.reload();

    // Open AuthModal and verify privacy checkbox is unchecked by default
    await page.getByRole('button', { name: '登录 / 注册' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: '免费注册新账号' }).click();
    const consentCheckbox = dialog.locator('input[type="checkbox"]');
    await expect(consentCheckbox).not.toBeChecked();

    await dialog.getByPlaceholder('请输入用户名或邮箱').fill('pw_chef_2026');
    await dialog.getByPlaceholder('请输入登录密码').fill('CookPass2026!');

    // Submitting without consent must be blocked
    await dialog.locator('button[type="submit"]').click();
    await expect(dialog).toContainText('请先阅读并勾选同意');

    // Explicitly check consent and complete registration
    await consentCheckbox.check();
    await dialog.locator('button[type="submit"]').click();
    await expect(page.getByRole('button', { name: /pw_chef_2026/ })).toBeVisible();

    // Import previous guest backup into newly registered account
    await page.getByRole('button', { name: '备份管理' }).first().click();
    await page.locator('input[type="file"][accept=".json"]').setInputFiles(backupPath);
    await expect(page.getByRole('status')).toContainText('全量还原成功');

    await page.getByRole('button', { name: '我的手帐' }).first().click();
    await expect(page.getByText('跨账号迁移测试菜').first()).toBeVisible();
  });

  test('4. PWA offline cold reload and previously cached dish image availability', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.goto('/');

    // Wait explicitly for Service Worker registration & active controller (handles cold-start timing)
    await page.waitForFunction(
      async () => {
        if (!('serviceWorker' in navigator)) return false;
        const reg = await navigator.serviceWorker.getRegistration();
        return Boolean(reg && (reg.active || reg.installing || reg.waiting));
      },
      { timeout: 60_000 }
    );
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });

    const controlledBeforeReload = await page.evaluate(() => Boolean(navigator.serviceWorker.controller));
    if (!controlledBeforeReload) {
      await page.reload();
    }

    await page.waitForFunction(() => navigator.serviceWorker.controller !== null, {
      timeout: 60_000,
    });

    // Ensure at least one bundled dish image finishes loading into Workbox runtime cache
    const firstImg = page.locator('img').first();
    await expect(firstImg).toBeVisible();
    const firstImgSrc = await firstImg.getAttribute('src');
    expect(firstImgSrc).toBeTruthy();

    await page.waitForFunction(() => {
      const imgs = Array.from(document.querySelectorAll('img'));
      return imgs.some((img) => img.complete && img.naturalWidth > 0);
    });

    // Cut network completely and verify offline cold reload & cached image rendering
    await page.context().setOffline(true);
    await page.reload();

    await expect(page.getByRole('button', { name: '记新菜谱' })).toBeVisible();
    await expect(page.getByText('当前处于离线手帐模式，本机菜谱及已缓存照片均可流畅查阅')).toBeVisible();

    const offlineImageLoaded = await page.evaluate(async () => {
      const imgs = Array.from(document.querySelectorAll('img'));
      return imgs.some((img) => img.complete && img.naturalWidth > 0);
    });
    expect(offlineImageLoaded).toBe(true);
  });
});
