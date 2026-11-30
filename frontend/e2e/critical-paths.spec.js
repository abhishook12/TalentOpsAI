import { test, expect } from '@playwright/test';

// We bypass the external API by intercepting network requests or relying on the frontend's mock logic if any,
// but for E2E we usually want the real backend running. In a CI environment, we will boot both.

test.describe('Critical Regression Paths', () => {
  test('Search persistence across navigation (Regression)', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('auth_session', JSON.stringify({
        id: 1,
        email: 'test@example.com',
        first_name: 'Test',
        role: 'admin',
      }));
    });

    await page.route('**:8000/auth/me', async (route) => {
      await route.fulfill({ json: {
        authenticated: true,
        user: { id: 1, email: 'test@example.com', first_name: 'Test', role: 'admin' },
      }});
    });

    await page.route('**:8000/campaigns**', async (route) => {
      await route.fulfill({ json: [] });
    });

    await page.route('**/api/kpis*', async (route) => {
      await route.fulfill({ json: { counts: { all: 0, active: 0, draft: 0, paused: 0, completed: 0, failed: 0 } } });
    });

    await page.goto('/campaigns');

    const searchInput = page.getByPlaceholder(/Search old campaigns/i);
    await searchInput.waitFor({ state: 'visible' });
    await searchInput.fill('Regression Test Campaign');
    await expect(searchInput).toHaveValue('Regression Test Campaign');

    await page.goto('/');
    await page.goto('/campaigns');

    await expect(page.getByPlaceholder(/Search old campaigns/i)).toHaveValue('Regression Test Campaign');
  });
});

async function setupMockAuthenticatedShell(page) {
  await page.addInitScript(() => {
    localStorage.setItem('auth_session', JSON.stringify({
      id: 1,
      email: 'test@example.com',
      first_name: 'Test',
      last_name: 'Admin',
      role: 'admin',
    }));
  });

  const corsHeaders = {
    'Access-Control-Allow-Origin': 'http://localhost:5173',
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,PATCH,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Requested-With',
  };

  await page.route('**:8000/**', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: corsHeaders });
    }
    const url = route.request().url();
    if (url.includes('/auth/me')) {
      return route.fulfill({
        headers: corsHeaders,
        json: {
          authenticated: true,
          user: { id: 1, email: 'test@example.com', first_name: 'Test', last_name: 'Admin', role: 'admin' },
        },
      });
    }
    if (url.includes('/health')) {
      return route.fulfill({
        headers: corsHeaders,
        json: {
          status: 'healthy',
          components: { database: { status: 'healthy' }, recruiter_store: { records: 446000 } },
        },
      });
    }
    if (url.includes('/admin/devices/pending/count')) {
      return route.fulfill({ headers: corsHeaders, json: { count: 0 } });
    }
    if (url.includes('/api/kpis')) {
      return route.fulfill({ headers: corsHeaders, json: { counts: { all: 0, active: 0, draft: 0, paused: 0, completed: 0, failed: 0 } } });
    }
    if (url.includes('/campaigns')) {
      return route.fulfill({ headers: corsHeaders, json: [] });
    }
    if (url.includes('/analytics/') || url.includes('/recruiters')) {
      return route.fulfill({ headers: corsHeaders, json: { results: [], total: 0, page: 1, pages: 1, rows: [], items: [] } });
    }
    return route.fulfill({ headers: corsHeaders, json: {} });
  });
}

test.describe('Sylva Shell & Theme/Responsive Architecture', () => {
  test('toggles Milk/Smoked Glass theme and persists preference across reload', async ({ page }) => {
    test.slow();
    await setupMockAuthenticatedShell(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'dark', { timeout: 15000 });

    const themeBtn = page.getByRole('button', { name: 'Switch to light mode' });
    await themeBtn.waitFor({ state: 'visible', timeout: 15000 });
    await themeBtn.click();
    await expect(html).toHaveAttribute('data-theme', 'light');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(html).toHaveAttribute('data-theme', 'light', { timeout: 15000 });
  });

  test('toggles Sidebar and Compact Dock via Cmd/Ctrl+B and opens Command Palette with Cmd/Ctrl+K', async ({ page }) => {
    test.slow();
    await setupMockAuthenticatedShell(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    const appShell = page.locator('.sylva-app');
    await expect(appShell).toHaveAttribute('data-sidebar', 'expanded', { timeout: 15000 });
    await expect(page.locator('.sylva-side')).toBeVisible();
    await expect(page.locator('.sylva-side').getByRole('link', { name: /^Recruiters$/i })).toHaveCount(1);
    await expect(page.locator('.sylva-side').getByRole('link', { name: /^Candidates$/i })).toHaveCount(0);

    await page.keyboard.press('Control+b');
    await expect(appShell).toHaveAttribute('data-sidebar', 'collapsed');
    await expect(page.locator('.sylva-dock')).toBeVisible();

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(appShell).toHaveAttribute('data-sidebar', 'collapsed', { timeout: 15000 });
    await expect(page.locator('.sylva-dock')).toBeVisible();

    const dialog = page.getByRole('dialog', { name: 'Global Command Palette' });
    await expect(async () => {
      if (!(await dialog.isVisible())) {
        await page.keyboard.press('Control+k');
      }
      await expect(dialog).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 15000 });

    await page.getByLabel('Command palette search').fill('Recruiters');
    await page.getByRole('button', { name: /Recruiters Directory/i }).click();
    await expect(page).toHaveURL(/\/recruiters/);
  });

  test('uses slide-out drawer on mobile viewport without horizontal overflow', async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: 390, height: 844 });
    await setupMockAuthenticatedShell(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    const menuButton = page.getByRole('button', { name: 'Open navigation menu' });
    await expect(menuButton).toBeVisible({ timeout: 15000 });
    await menuButton.click();

    await expect(page.locator('.sylva-side.is-mobile-open')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.sylva-side.is-mobile-open')).toHaveCount(0);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(2);
  });

  test('renders /register and public /download-scout without horizontal overflow or clipped inputs', async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/register', { waitUntil: 'domcontentloaded' });

    const lastNameInput = page.getByPlaceholder('Last name');
    await expect(lastNameInput).toBeVisible({ timeout: 15000 });

    const registerMetrics = await page.evaluate(() => {
      const form = document.querySelector('form');
      const last = document.querySelector('input[placeholder="Last name"]');
      const formRect = form?.getBoundingClientRect();
      const lastRect = last?.getBoundingClientRect();
      return {
        scrollOverflow: document.documentElement.scrollWidth - window.innerWidth,
        rightOverflow: formRect && lastRect ? lastRect.right - formRect.right : 0,
      };
    });
    expect(registerMetrics.scrollOverflow).toBeLessThanOrEqual(2);
    expect(registerMetrics.rightOverflow).toBeLessThanOrEqual(2);

    await page.goto('/download-scout', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('TalentOps Scout Setup')).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: 'Switch to light mode' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    const scoutOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(scoutOverflow).toBeLessThanOrEqual(2);
  });
});

test.describe('Search Workspace & State Recovery Flow', () => {
  test('redirects unauthenticated visitors from /search to /login', async ({ page }) => {
    await page.route('**:8000/**', async (route) => {
      if (route.request().url().includes('/auth/me')) {
        return route.fulfill({
          status: 401,
          headers: {
            'Access-Control-Allow-Origin': 'http://localhost:5173',
            'Access-Control-Allow-Credentials': 'true',
          },
          json: { detail: 'Not authenticated' },
        });
      }
      return route.fulfill({ status: 200, json: {} });
    });

    await page.goto('/search', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/login/, { timeout: 15000 });
  });

  test('renders Search results, sort/column controls, State Recovery evidence, and clean mobile layout', async ({ page }) => {
    test.slow();
    await setupMockAuthenticatedShell(page);

    const corsHeaders = {
      'Access-Control-Allow-Origin': 'http://localhost:5173',
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,PATCH,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Requested-With',
    };

    const sampleRows = [
      {
        recruiter_id: 101,
        recruiter_name: 'Alice Vance',
        email: 'alice.vance@acme.io',
        phone: '+1 512-555-0192',
        company_name: 'Acme Staffing',
        company_domain: 'acme.io',
        location: 'Austin, TX',
        state: 'TX',
        specialization: 'Principal Tech Recruiter',
        trust_score: 96,
        relevance_score: 99,
        state_source: 'company_hq',
        state_confidence: 'verified',
        state_reason: 'Matched corporate headquarters Austin, TX',
      },
      {
        recruiter_id: 102,
        recruiter_name: 'Bob Alvarez',
        email: 'bob@beta.io',
        phone: '+1 415-555-0144',
        company_name: 'Beta Talent',
        company_domain: 'beta.io',
        location: 'San Francisco, CA',
        state: 'CA',
        specialization: 'Engineering Sourcer',
        trust_score: 88,
        relevance_score: 80,
        state_source: 'profile_location',
        state_confidence: 'high',
        state_reason: 'Parsed from profile location header',
      },
    ];

    await page.route('**:8000/recruiters/**', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: corsHeaders });
      }
      const url = route.request().url();
      if (url.includes('/recruiters/search')) {
        return route.fulfill({ headers: corsHeaders, json: sampleRows });
      }
      if (/\/recruiters\/101/.test(url)) {
        return route.fulfill({
          headers: corsHeaders,
          json: {
            ...sampleRows[0],
            metadata_json: JSON.stringify({
              state_recovery: {
                source: 'company_hq',
                confidence: 'verified',
                reason: 'Matched corporate headquarters Austin, TX',
                evidence: [
                  'Corporate HQ record -> Austin, TX',
                  'Email MX & domain WHOIS registration -> TX',
                ],
              },
            }),
          },
        });
      }
      return route.fulfill({ headers: corsHeaders, json: { results: sampleRows, items: sampleRows, total_count: 2 } });
    });

    await page.goto('/search', { waitUntil: 'domcontentloaded' });
    const searchBox = page.getByPlaceholder(/Search by name, email, company/i);
    await expect(searchBox).toBeVisible({ timeout: 15000 });
    await searchBox.fill('Acme');

    const rows = page.getByTestId('search-result-row');
    await expect(rows).toHaveCount(2, { timeout: 10000 });

    // Sort by Company Name (A-Z) and verify Sort menu works cleanly (not "Coming soon")
    await page.getByRole('button', { name: /Sort results/i }).or(page.locator('button[title="Sort results"]')).click();
    await expect(page.getByText('Sort By')).toBeVisible();
    await page.getByRole('button', { name: /Highest Match Score/i }).click();

    // Toggle Phone column off & back on via Columns menu
    await page.locator('button[title="Toggle visible columns"]').click();
    await expect(page.getByText('Visible Columns')).toBeVisible();
    await page.getByLabel('Phone Number').uncheck();
    await expect(page.getByText('+1 512-555-0192')).toHaveCount(0);
    await page.getByLabel('Phone Number').check();
    await expect(page.getByText('+1 512-555-0192')).toBeVisible();

    // Select Alice Vance row and verify State Recovery Intelligence + Open Profile action
    await rows.first().click();
    await expect(page.getByText('State Recovery', { exact: true })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/Matched corporate headquarters Austin, TX/i)).toBeVisible();
    await page.getByText(/Recovery Evidence \(2\)/i).click();
    await expect(page.getByText(/Corporate HQ record -> Austin, TX/i)).toBeVisible();
    await expect(page.locator('button[title="Open full recruiter profile"]')).toBeVisible();

    // Mobile responsive + light theme check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Switch to light mode' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(mobileOverflow).toBeLessThanOrEqual(2);
  });

  test('Canonical match badges, suspicious email warning chip, and Review Duplicates queue', async ({ page }) => {
    await setupMockAuthenticatedShell(page);

    const corsHeaders = {
      'Access-Control-Allow-Origin': 'http://localhost:5173',
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,PATCH,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Requested-With',
    };

    const sampleSearch = [
      {
        recruiter_id: 1001,
        recruiter_name: 'Thomas Alden',
        email: 'thomas.alden@fulfillteam.com',
        email_status: 'verified',
        is_deliverable: true,
        phone: '555-201-1000',
        company_name: 'Fulfill Team',
        company: { company_id: 101, company_name: 'Fulfill Team', canonical_name: 'Fulfill Team', primary_domain: 'fulfillteam.com' },
        title: 'Team Building Consultant',
        title_source: 'manual',
        completeness_score: 95,
        match_tier: 'EXACT',
        matched_fields: ['COMPANY'],
        match_explanation: 'Matched canonical company name',
      },
      {
        recruiter_id: 1003,
        recruiter_name: 'Ryan Alden',
        email: 'ryan.alden@rayaldenfulfillteamcom.com',
        email_status: 'suspicious',
        is_deliverable: false,
        email_validation_reason: 'concatenated_person_company_domain:rayaldenfulfillteamcom.com',
        suggested_email: 'ryan.alden@fulfillteam.com',
        company_name: 'Fulfill Team',
        company: { company_id: 101, company_name: 'Fulfill Team', canonical_name: 'Fulfill Team', primary_domain: 'fulfillteam.com' },
        title: 'Founder',
        completeness_score: 70,
        match_tier: 'STRONG',
        matched_fields: ['ALIAS'],
        match_explanation: 'Matched company alias Fulfill Team Inc.',
      },
    ];

    let dismissed = false;
    await page.addInitScript(() => {
      localStorage.setItem('auth_session', JSON.stringify({
        id: 1,
        email: 'abhishekjadon824@gmail.com',
        first_name: 'Abhishek',
        last_name: 'Admin',
        role: 'superadmin',
      }));
    });

    await page.route('**:8000/auth/me', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: corsHeaders });
      }
      return route.fulfill({
        headers: corsHeaders,
        json: {
          authenticated: true,
          user: { id: 1, email: 'abhishekjadon824@gmail.com', first_name: 'Abhishek', last_name: 'Admin', role: 'superadmin' },
        },
      });
    });

    await page.route('**:8000/sentinel/review-queue**', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: corsHeaders });
      }
      return route.fulfill({ headers: corsHeaders, json: { items: [], queue: [], total: 0 } });
    });

    await page.route('**:8000/recruiters/**', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: corsHeaders });
      }
      const url = route.request().url();
      if (url.includes('/recruiters/duplicates/review') && url.includes('/dismiss')) {
        dismissed = true;
        return route.fulfill({ headers: corsHeaders, json: { status: 'dismissed', review_id: 11 } });
      }
      if (url.includes('/recruiters/duplicates/review')) {
        return route.fulfill({
          headers: corsHeaders,
          json: dismissed
            ? { total: 0, skip: 0, limit: 100, items: [] }
            : {
                total: 1,
                skip: 0,
                limit: 100,
                items: [
                  {
                    review_id: 11,
                    primary_recruiter_id: 3001,
                    match_score: 0.79,
                    match_reasons: ['last_initial_match'],
                    primary: {
                      recruiter_id: 3001,
                      recruiter_name: 'Marco Rossi',
                      email: 'marco.rossi@blueridgetalent.com',
                      email_status: 'verified',
                      is_deliverable: true,
                      company_name: 'BlueRidge Talent Advisors',
                      title: 'Practice Lead',
                      completeness_score: 90,
                    },
                    duplicate: {
                      recruiter_id: 3002,
                      recruiter_name: 'Marco R.',
                      email: 'mrossi@blueridgetalent.com',
                      email_status: 'unverified',
                      is_deliverable: false,
                      company_name: 'BlueRidge Talent Advisors',
                      title: 'Lead Recruiter',
                      completeness_score: 65,
                    },
                  },
                ],
              },
        });
      }
      if (url.includes('/recruiters/search')) {
        return route.fulfill({
          headers: { ...corsHeaders, 'X-Total-Count': '2', 'Access-Control-Expose-Headers': 'X-Total-Count' },
          json: sampleSearch,
        });
      }
      if (/\/recruiters\/1003/.test(url)) {
        return route.fulfill({ headers: corsHeaders, json: sampleSearch[1] });
      }
      if (/\/recruiters\/1001/.test(url)) {
        return route.fulfill({ headers: corsHeaders, json: sampleSearch[0] });
      }
      return route.fulfill({ headers: corsHeaders, json: { results: [], items: [], total_count: 0 } });
    });

    await page.goto('/search', { waitUntil: 'domcontentloaded' });
    const searchBox = page.getByPlaceholder(/Search by name, email, company/i);
    await searchBox.fill('Fulfill Team Inc.');

    const rows = page.getByTestId('search-result-row');
    await expect(rows).toHaveCount(2, { timeout: 10000 });
    await expect(page.getByText('EXACT · COMPANY').first()).toBeVisible();
    await expect(page.getByText('STRONG · ALIAS').first()).toBeVisible();
    await expect(page.getByText(/⚠ suspicious/i).first()).toBeVisible();

    // Clicking flagged row shows suggested email + blocks Outreach button
    await rows.nth(1).click();
    await expect(page.getByText(/Suggested: ryan\.alden@fulfillteam\.com/i)).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: /Email Flagged/i })).toBeDisabled();

    // Navigate to /review-queue and inspect side-by-side Review Duplicates tab
    await page.goto('/review-queue', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Review Duplicates/i }).click();
    await expect(page.getByText('Marco Rossi')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Marco R.')).toBeVisible();
    await page.getByRole('button', { name: /Dismiss/i }).click();
    await expect(page.getByText(/No duplicate review pairs pending/i)).toBeVisible({ timeout: 10000 });
  });
});
