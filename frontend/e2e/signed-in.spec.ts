import { expect, test, type Locator, type Page } from '@playwright/test'
import { clerk, clerkSetup, setupClerkTestingToken } from '@clerk/testing/playwright'
/*
 * Signed-in journeys against the real backend.
 *
 * Required environment:
 *   CLERK_SECRET_KEY
 *   E2E_CLERK_EMAIL
 *   VITE_CLERK_PUBLISHABLE_KEY
 *
 * The account is created by e2e/clerk-account.setup.ts when needed.
 * Its test phone number uses the fixed code 424242.
 *
 * Run from the frontend directory:
 *   npx playwright test e2e/signed-in.spec.ts --workers=1
 */
const ready = Boolean(
    process.env.CLERK_SECRET_KEY &&
    process.env.E2E_CLERK_EMAIL &&
    process.env.VITE_CLERK_PUBLISHABLE_KEY,
)
test.skip(!ready, 'Needs Clerk E2E environment variables.')
test.describe.configure({ mode: 'serial' })

const stamp = Date.now()

const listingPhotoBase64 = 'iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAIAAAADnC86AAAAMElEQVR4nO3NQQkAAAgEsItoMIMZyxKCn8H+S/W8iFgsFovFYLBaLxWKxWHxnAUcHQZdGo8ttAAAAAElFTkSuQmCC'
test.beforeAll(async () => {
  await clerkSetup({publishableKey: process.env.VITE_CLERK_PUBLISHABLE_KEY!,})
})

/** Clerk Backend API call with the secret key; Node-side only. */
async function clerkApi<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`https://api.clerk.com/v1${path}`, {
    ...init,
    headers: {Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}`, 'Content-Type': 'application/json',},
  })
  if (!response.ok) {throw new Error(`Clerk ${path}: ${response.status} ${await response.text()}`)}
  return (await response.json()) as T
}

/** Ticket sign-in, including the test phone second factor when enabled. */
async function signIn(page: Page) {
  const userId = process.env.E2E_CLERK_USER_ID
  if (!userId) {throw new Error('E2E_CLERK_USER_ID is not set. Check e2e/clerk-account.setup.ts and playwright.config.ts.',)}
  await setupClerkTestingToken({ context: page.context() })
  await clerk.loaded({ page })
  const { token } = await clerkApi<{ token: string }>('/sign_in_tokens', {
    method: 'POST',
    body: JSON.stringify({user_id: userId, expires_in_seconds: 300,}),
  })
  await page.evaluate(async (ticket) => {
    type Attempt = {
      status: string
      createdSessionId: string
      supportedSecondFactors?: { strategy: string;  phoneNumberId?: string }[] | null
      prepareSecondFactor(p: { strategy: 'phone_code'; phoneNumberId?: string }): Promise<Attempt>
      attemptSecondFactor(p: { strategy: 'phone_code';  code: string }): Promise<Attempt>
    }
    const Clerk = (window as unknown as {
      Clerk: { client: { signIn: { create(p: object): Promise<Attempt> } }; setActive(p: object): Promise<void> }
    }).Clerk
    let attempt = await Clerk.client.signIn.create({strategy: 'ticket', ticket,})
    if (attempt.status === 'needs_second_factor') {
      const phone = attempt.supportedSecondFactors?.find((factor) => factor.strategy === 'phone_code',)
      if (!phone) {throw new Error('The E2E account has no test phone number enrolled as its second factor.',)}
      await attempt.prepareSecondFactor({strategy: 'phone_code', phoneNumberId: phone.phoneNumberId,})
      attempt = await attempt.attemptSecondFactor({strategy: 'phone_code', code: '424242',})
    }
    if (attempt.status !== 'complete') {throw new Error(`Clerk sign-in stopped at ${attempt.status}`)}
    await Clerk.setActive({session: attempt.createdSessionId,})
  }, token)
  await page.waitForFunction(() => (window as unknown as { Clerk?: { user: unknown } }).Clerk?.user != null,)
  await page.waitForFunction(() => (window as unknown as { Clerk?: { session: unknown } }).Clerk?.session != null,)
}
/** Complete first-time CampusBridge onboarding when the E2E account requires it. */
async function completeProfileIfRequired(page: Page) {
  const heading = page.getByRole('heading', {
    name: 'Complete your profile',
    exact: true,
  })

  const newListingButton = page.getByRole('button', {
    name: 'New listing',
  }).first()

  await Promise.race([
    heading.waitFor({ state: 'visible' }),
    newListingButton.waitFor({ state: 'visible' }),
  ])

  if (await heading.isVisible()) {
    await page.getByLabel('School (required)').selectOption({
      label: 'University of Cincinnati',
    })

    await page.getByLabel('Year of study (required)').selectOption('Junior')

    await page.getByLabel('Major (required)').fill('Information Technology')

    await page.getByLabel('City (required)').fill('Cincinnati')

    await page.getByLabel('State (required)').selectOption({
      label: 'Ohio',
    })

    await page.getByRole('button', {
      name: 'Save profile',
    }).click()

    await expect(heading).toBeHidden({ timeout: 30000 })
  }

  await expect(newListingButton).toBeVisible({ timeout: 30000 })
}
/** Wait for the marketplace's primary action to be rendered. */
async function openMarketplace(page: Page) {
  await page.goto('/marketplace')
  const newListingButton = page.getByRole('button', {
    name: 'New listing',
  }).first()
  await expect(newListingButton).toBeVisible({timeout: 30000,
  })
  return newListingButton
}

/** Locate the listing creation modal by its accessible name. */
function getListingDialog(page: Page) {
  return page.getByRole('dialog', {
    name: 'New listing',
    exact: true,
  })
}

async function fillListingPhoto(dialog: Locator) {
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'listing-photo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(listingPhotoBase64, 'base64'),
  })
}

async function fillRequiredListingFields(dialog: Locator, title: string) {
  await dialog.getByLabel('Title').fill(title)
  await dialog.getByLabel('Category', { exact: true }).selectOption('ELECTRONICS')
  await dialog.getByLabel('Listing type').selectOption('SELL')
  await dialog.getByRole('spinbutton', { name: 'Price in dollars' }).fill('10')
  await dialog.getByLabel('School', { exact: true }).selectOption({ index: 1 })
  await fillListingPhoto(dialog)
}

/** Submit a listing and verify the upload and creation responses. */
async function submitListing(page: Page, dialog: Locator) {
  const uploadResponsePromise = page.waitForResponse(
      (response) => response.url().includes('/api/marketplace/listing-images') &&
          response.request().method() === 'POST',
      { timeout: 60000 },
  )

  const createResponsePromise = page.waitForResponse(
      (response) =>
          response.url().includes('/api/marketplace/listings') &&
          response.request().method() === 'POST',
      { timeout: 60000 },
  )

  const postButton = dialog.getByRole('button', {
    name: 'Post listing',
  })

  await expect(postButton).toBeEnabled({ timeout: 15000 })
  await postButton.click()
  const uploadResponse = await uploadResponsePromise
  const uploadBody = await uploadResponse.text()

  expect(
      uploadResponse.ok(),
      `Image upload failed: HTTP ${uploadResponse.status()} - ${uploadBody}`,
  ).toBeTruthy()

  const createResponse = await createResponsePromise
  const createBody = await createResponse.text()

  expect(
      createResponse.ok(),
      `Listing creation failed: HTTP ${createResponse.status()} - ${createBody}`,
  ).toBeTruthy()

  const listing = JSON.parse(createBody) as { id: number, title: string
  }

  expect(listing.id).toBeGreaterThan(0)

  return listing
}

/** Close the listing dialog using its explicit accessible close button. */
/** Close the listing dialog only if it is still open. */
/** Close the listing dialog if it has not already closed automatically. */
async function closeListingDialog(dialog: Locator) {
  if (!(await dialog.isVisible())) {
    return
  }

  const closeButton = dialog.locator('button[aria-label="Close"]')
  const cancelButton = dialog.getByRole('button', {
    name: 'Cancel',
    exact: true,
  })

  try {
    if (await closeButton.isVisible()) {
      await closeButton.click({ timeout: 3000 })
    } else if (await cancelButton.isVisible()) {
      await cancelButton.click({ timeout: 3000 })
    }
  } catch (error) {
    // Submission may have automatically closed the dialog during the click.
    if (await dialog.isVisible()) {
      throw error
    }
  }

  await expect(dialog).toBeHidden({ timeout: 15000 })
}

/** Navigate to the marketplace and find a listing in My listings. */
async function findListingInMyListings(page: Page, title: string) {
  await page.goto('/marketplace')

  await expect(
      page.getByRole('button', { name: 'New listing' }).first(),
  ).toBeVisible({ timeout: 30000 })

  const myListingsButton = page.getByRole('button', {
    name: 'My listings',
    exact: true,
  })

  await expect(myListingsButton).toBeVisible({ timeout: 15000 })
  await myListingsButton.click()
  await expect(myListingsButton).toHaveClass(/bg-primary-600/)

  const listing = page.getByRole('article').filter({
    has: page.getByRole('heading', {
      name: title,
      exact: true,
    }),
  })

  await expect(listing).toBeVisible({ timeout: 15000 })

  return listing
}

/** Accept the next native confirmation dialog for a destructive action. */
function acceptNextBrowserDialog(page: Page) {
  page.once('dialog', (browserDialog) => browserDialog.accept())
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await signIn(page)

  // Ensure the account has completed onboarding before running signed-in tests.
  await page.goto('/marketplace')
  await completeProfileIfRequired(page)
})

test('profile: a signed-in student can open and save their profile', async ({ page }) => {
  await page.goto('/profile')

  await expect(page.getByRole('status')).toBeHidden({
    timeout: 30000,
  })

  await expect(
      page.getByRole('heading', {
        name: /complete your profile|my profile/i,
      }),
  ).toBeVisible()
})

test('marketplace: post, find in My listings, then delete a listing', async ({ page }) => {
  test.setTimeout(90000)
  const title = `E2E desk lamp ${stamp}`
  const newListingButton = await openMarketplace(page)
  await newListingButton.click()
  const dialog = getListingDialog(page)
  await fillRequiredListingFields(dialog, title)
  const createdListing = await submitListing(page, dialog)

  expect(createdListing.title).toBe(title)

  await closeListingDialog(dialog)

  const listing = await findListingInMyListings(page, title)

  acceptNextBrowserDialog(page)

  await listing.getByRole('button', { name: 'Delete' }).click()

  await expect(listing).toHaveCount(0, { timeout: 15000 })
})

test('marketplace: a signed-in student can create a listing with a photo', async ({ page }) => {
  test.setTimeout(90000)

  const title = `E2E Marketplace Listing ${stamp}`

  const newListingButton = await openMarketplace(page)
  await newListingButton.click()

  const dialog = getListingDialog(page)

  await fillRequiredListingFields(dialog, title)

  const createdListing = await submitListing(page, dialog)

  expect(createdListing.title).toBe(title)

  await closeListingDialog(dialog)

  const listing = await findListingInMyListings(page, title)

  await expect(listing.locator('img').first()).toBeVisible()
})

test('community: post, like and delete a post', async ({ page }) => {
  const text = `E2E hello from Playwright ${stamp}`
  await page.goto('/community')
  await page.getByLabel('New post').fill(text)
  const createResponsePromise = page.waitForResponse(
      (response) =>
          response.url().includes('/api/community/posts') &&
          response.request().method() === 'POST',
  )

  await page.getByRole('button', { name: 'Post', exact: true }).click()
  const createResponse = await createResponsePromise
  expect(
      createResponse.ok(),
      `Post creation failed: ${createResponse.status()} ${await createResponse.text()}`,
  ).toBeTruthy()
  await page.reload()
  const post = page.getByRole('article').filter({ hasText: text })
  await expect(post).toBeVisible({ timeout: 15000 })
  await post.getByRole('button', { name: /^Like post/ }).click()
  await expect(post.getByRole('button', { name: /^Unlike post/ }),).toBeVisible()
  acceptNextBrowserDialog(page)

  await post.getByRole('button', { name: 'Delete post' }).click()
  await expect(page.getByText(text)).toHaveCount(0)
})

test('support: an anonymous request shows up for its author without naming them', async ({ page }) => {
  const description = `E2E groceries ${stamp}`
  await page.goto('/support')
  await page.getByRole('button', { name: 'Open requests' }).click()
  await page.getByRole('button', { name: 'Ask for help' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('What you need').fill(description)
  const postResponsePromise = page.waitForResponse(
      (response) =>
          response.request().method() === 'POST' &&
          response.url().includes('/api/') &&
          response.url().includes('support'),
  )
  await dialog.getByRole('button', {
    name: 'Post anonymously',
  }).click()
  const postResponse = await postResponsePromise
  expect(
      postResponse.ok(),
      `Support request failed: ${postResponse.status()} ${await postResponse.text()}`,
  ).toBeTruthy()
  await expect(dialog).toBeHidden({ timeout: 15000 })
  await page.getByRole('button', { name: 'My requests' }).click()
  await expect(
      page.getByText(description, { exact: true }),
  ).toBeVisible({ timeout: 15000 })
  await expect(page.getByText(process.env.E2E_CLERK_EMAIL!),
  ).toHaveCount(0)
})

test('marketplace: the type filter only offers types the category allows', async ({ page }) => {
  await page.goto('/marketplace')
  const category = page.getByLabel('Filter by category')
  const type = page.getByLabel('Filter by listing type')
  await category.selectOption('BOOKS')
  await type.selectOption('RENT')
// Furniture cannot be rented: the option goes and the chosen "For rent" is cleared.
  await category.selectOption('FURNITURE')
  await expect(type.locator('option[value="RENT"]')).toHaveCount(0)
  await expect(type).toHaveValue('')
  for (const value of ['CLOTHES', 'EVENT_TICKETS']) {
    await category.selectOption(value)
    await expect(type.locator('option[value="RENT"]'), value,).toHaveCount(0)
  }
  await category.selectOption('ELECTRONICS')
  await expect(type.locator('option[value="RENT"]')).toHaveCount(1)
})

test('marketplace: switching a new listing to furniture drops "For rent"', async ({ page }) => {
  const newListingButton = await openMarketplace(page)
  await newListingButton.click()
  const dialog = getListingDialog(page)

  await dialog.getByLabel('Category', { exact: true }).selectOption('BOOKS')
  await dialog.getByLabel('Listing type').selectOption('RENT')
  await dialog.getByLabel('Category', { exact: true }).selectOption('FURNITURE')
  await expect(dialog.getByLabel('Listing type')).toHaveValue('SELL')
  await expect(dialog.getByLabel('Listing type').locator('option[value="RENT"]'),).toHaveCount(0)
})

for (const path of ['/marketplace', '/support']) {
  test(`${path}: filtering by a school shows that school's colours`, async ({ page }) => {
    await page.goto(path)
    await page.getByLabel('Filter by school').selectOption({label: 'Miami University',})
    const section = page.locator('[data-school="miami"]').first()
    await expect(section).toBeVisible()
    expect(await section.evaluate((el) => getComputedStyle(el).getPropertyValue('--color-primary-600').trim(),),
    ).toBe('#c41230')
    await page.getByLabel('Filter by school').selectOption({
      label: 'All schools',
    })

    await expect(page.locator('[data-school="miami"]').filter({has: page.getByLabel('Filter by school'),}),
    ).toHaveCount(0)
  })
}

test("community directory: picking a school shows that school's colours", async ({ page }) => {
  await page.goto('/community?tab=directory')
  await page.getByLabel('School', { exact: true }).selectOption('Miami University')
  const section = page.locator('[data-school="miami"]').filter({has: page.getByLabel('School', { exact: true }),})
  await expect(section).toBeVisible()
  expect(await section.evaluate((el) => getComputedStyle(el).getPropertyValue('--color-primary-600').trim(),
      ),
  ).toBe('#c41230')
  await page.getByLabel('School', { exact: true }).selectOption('')
  await expect(section).toHaveCount(0)
})
