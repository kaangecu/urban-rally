import { expect, test, type Page } from '@playwright/test';

/**
 * Smoke tests for the player app (#138). Each test starts in a fresh browser,
 * joins through a QR link and checks one entry point from a cold load. Needs
 * the emulators seeded by `npm run seed:emulator` (see `npm run test:e2e:ci`).
 */

const FIRESTORE = 'http://127.0.0.1:8080/v1/projects/demo-urban-rally/databases/(default)/documents';

/** A seeded team's join code, read from the Firestore emulator as an admin */
async function codeOf(teamId: string): Promise<string> {
  const response = await fetch(`${FIRESTORE}/teams/${teamId}`, { headers: { Authorization: 'Bearer owner' } });
  if (!response.ok) throw new Error(`No seeded team ${teamId}: ${response.status}. Run npm run seed:emulator.`);
  const doc = (await response.json()) as { fields: { accessCode: { stringValue: string } } };
  return doc.fields.accessCode.stringValue;
}

/** Opens /join/CODE like a scanned QR code and steps through to the game. A team takes 6 players, so each test joins its own seeded team */
async function join(page: Page, teamId: string, name: string) {
  await page.goto(`/join/${await codeOf(teamId)}`);
  const next = async (step: number) => {
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(page.getByText(`Step ${step} of 4`)).toBeVisible({ timeout: 15_000 });
  };
  // 1 code (filled from the link), 2 name, 3 email (optional), 4 consent
  await expect(page.getByRole('textbox', { name: /team access code/i })).not.toBeEmpty();
  await next(2);
  await page.getByRole('textbox', { name: /display name/i }).fill(name);
  await next(3);
  await next(4);
  await page.getByRole('checkbox', { name: /terms of service/i }).check();
  await page.getByRole('checkbox', { name: /privacy policy/i }).check();
  await page.getByRole('button', { name: /^Join/ }).click();
  await expect(page).toHaveURL(/\/tasks$/, { timeout: 20_000 });
}

/** Task markers drawn inside the visible map, so the map shows the event's area */
async function markersInView(page: Page) {
  const map = await page.locator('.leaflet-container').boundingBox();
  if (!map) return 0;
  let count = 0;
  for (const marker of await page.locator('.leaflet-marker-icon[role=button]').all()) {
    const box = await marker.boundingBox();
    if (box && box.x >= map.x && box.y >= map.y && box.x <= map.x + map.width && box.y <= map.y + map.height) count++;
  }
  return count;
}

test('a QR link joins the team', async ({ page }) => {
  await join(page, 'team-1', 'Ana');
  await expect(page.getByText('Spree Squad').first()).toBeVisible();
  await expect(page.getByText('Brandenburg Gate')).toBeVisible();
});

test('cold load on /map shows the event markers on the event area', async ({ page }) => {
  await join(page, 'team-2', 'Ana');
  await page.goto('/map');
  await expect(page.locator('.leaflet-marker-icon[role=button]').first()).toBeVisible({ timeout: 15_000 });
  expect(await markersInView(page)).toBeGreaterThan(0);
});

test('cold load on a task link opens that task', async ({ page }) => {
  await join(page, 'team-3', 'Ana');
  await page.goto('/tasks/task-7');
  await expect(page.getByRole('dialog').getByText('River name')).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/tasks\/task-7$/);
});

test('an unknown task id lands on /tasks', async ({ page }) => {
  await join(page, 'team-4', 'Ana');
  await page.goto('/tasks/no-such-task');
  await expect(page).toHaveURL(/\/tasks$/, { timeout: 15_000 });
  await expect(page.getByText("That task isn't in this event.")).toBeVisible();
});

test('after logout a second team sees only its own event, map area and URL', async ({ page }) => {
  await join(page, 'team-5', 'Ana');
  await page.goto('/map/tasks/task-1');
  await expect(page.getByRole('dialog', { name: 'Brandenburg Gate' })).toBeVisible({ timeout: 15_000 });
  // Close the task so the team menu can be reached; the app is left on the first team's map
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/map$/);

  await page.getByRole('button', { name: /team menu/i }).click();
  // An anonymous player is warned that logging out loses the team; accept it
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: /^log out/i }).click();
  await expect(page).toHaveURL(/\/$/);

  await join(page, 'harbour-team-1', 'Ben');
  await expect(page.getByText('Harbour Hawks').first()).toBeVisible();
  await expect(page.getByText('Elbphilharmonie')).toBeVisible();
  await expect(page.getByText('Brandenburg Gate')).toHaveCount(0);

  await page.goto('/map');
  await expect(page.locator('.leaflet-marker-icon[role=button]').first()).toBeVisible({ timeout: 15_000 });
  // Task markers are buttons named after the task; the player's own location (in Berlin) is not one
  await expect(page.locator('.leaflet-marker-icon[role=button]')).toHaveCount(2);
  await expect(page.getByRole('button', { name: /^Elbphilharmonie, / })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Brandenburg Gate, / })).toHaveCount(0);
  expect(await markersInView(page)).toBe(2);
});

test('a slow task read still ends on the event area with markers', async ({ page }) => {
  await join(page, 'team-6', 'Ana');
  // Every Firestore request now takes 3 seconds
  let delayed = 0;
  await page.route(/(127\.0\.0\.1|localhost):8080\//, async (route) => {
    delayed++;
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    await route.continue();
  });
  await page.goto('/map');
  await expect(page.locator('.leaflet-marker-icon[role=button]').first()).toBeVisible({ timeout: 30_000 });
  expect(await markersInView(page)).toBeGreaterThan(0);
  expect(delayed).toBeGreaterThan(0);
});

/** Everything the app keeps in IndexedDB (Firestore's cache), as one string */
async function indexedDbText(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const dump: unknown[] = [];
    for (const { name } of await indexedDB.databases()) {
      if (!name) continue;
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      for (const store of Array.from(db.objectStoreNames)) {
        const rows = await new Promise<unknown[]>((resolve, reject) => {
          const request = db.transaction(store).objectStore(store).getAll();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        dump.push(rows);
      }
      db.close();
    }
    return JSON.stringify(dump);
  });
}

// #167: on a shared phone the next player must not find the last team's join code in storage
test("logout empties the cache of the last team's join code, and a second team joins without a reload", async ({ page }) => {
  const code = await codeOf('team-1');
  await join(page, 'team-1', 'Cleo');
  await expect(page.getByText('Brandenburg Gate')).toBeVisible();
  await expect.poll(() => indexedDbText(page)).toContain(code);

  await page.getByRole('button', { name: /team menu/i }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: /^log out/i }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(() => indexedDbText(page)).not.toContain(code);

  // Same page, no reload: type the second team's code
  await page.getByRole('textbox', { name: /team access code/i }).fill(await codeOf('harbour-team-1'));
  await page.getByRole('button', { name: /^Continue/ }).click();
  await page.getByRole('textbox', { name: /display name/i }).fill('Dan');
  await page.getByRole('button', { name: /^Continue/ }).click();
  await page.getByRole('button', { name: /^Continue/ }).click();
  await page.getByRole('checkbox', { name: /terms of service/i }).check();
  await page.getByRole('checkbox', { name: /privacy policy/i }).check();
  await page.getByRole('button', { name: /^Join/ }).click();
  await expect(page.getByText('Harbour Hawks').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Elbphilharmonie')).toBeVisible({ timeout: 15_000 });
});
