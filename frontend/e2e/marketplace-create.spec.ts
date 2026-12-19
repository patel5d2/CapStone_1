
import { expect, test, type Page } from '@playwright/test'
import { clerk, clerkSetup, setupClerkTestingToken } from '@clerk/testing/playwright'

const ready = Boolean(
    process.env.CLERK_SECRET_KEY && process.env.E2E_CLERK_EMAIL
)

test.skip(
    !ready,
    'Needs CLERK_SECRET_KEY and E2E_CLERK_EMAIL in .env'
)

const stamp = Date.now()

test.beforeAll(async () => {
  await clerkSetup({
    publishableKey: process.env.VITE_CLERK_PUBLISHABLE_KEY,
  })
})

async function clerkApi<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`https://api.clerk.com/v1${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}`,
      'Content-Type': 'application/json',
    },
  })

  if (!response.ok) {
    throw new Error(
        `Clerk ${path}: ${response.status} ${await response.text()}`
    )
  }

  return (await response.json()) as T
}

async function signIn(page: Page) {
  const userId = process.env.E2E_CLERK_USER_ID

  if (!userId) {
    throw new Error(
        'E2E_CLERK_USER_ID is not set. Check playwright.config.ts and clerk-account.setup.ts.'
    )
  }

  await setupClerkTestingToken({
    context: page.context(),
  })

  await clerk.loaded({ page })

  const { token } = await clerkApi<{ token: string }>('/sign_in_tokens', {
    method: 'POST',
    body: JSON.stringify({
      user_id: userId,
      expires_in_seconds: 300,
    }),
  })

  await page.evaluate(async (ticket) => {
    type Attempt = {
      status: string
      createdSessionId: string
      supportedSecondFactors?: {
        strategy: string
        phoneNumberId?: string
      }[] | null
      prepareSecondFactor(p: {
        strategy: 'phone_code'
        phoneNumberId?: string
      }): Promise<Attempt>
      attemptSecondFactor(p: {
        strategy: 'phone_code'
        code: string
      }): Promise<Attempt>
    }

    const Clerk = (
        window as unknown as {
          Clerk: {
            client: {
              signIn: {
                create(p: object): Promise<Attempt>
              }
            }
            setActive(p: object): Promise<void>
          }
        }
    ).Clerk

    let attempt = await Clerk.client.signIn.create({
      strategy: 'ticket',
      ticket,
    })

    if (attempt.status === 'needs_second_factor') {
      const phone = attempt.supportedSecondFactors?.find(
          (factor) => factor.strategy === 'phone_code'
      )

      if (!phone) {
        throw new Error(
            'The E2E account has no test phone number enrolled.'
        )
      }

      await attempt.prepareSecondFactor({
        strategy: 'phone_code',
        phoneNumberId: phone.phoneNumberId,
      })

      attempt = await attempt.attemptSecondFactor({
        strategy: 'phone_code',
        code: '424242',
      })
    }

    if (attempt.status !== 'complete') {
      throw new Error(
          `Clerk sign-in stopped at ${attempt.status}`
      )
    }

    await Clerk.setActive({
      session: attempt.createdSessionId,
    })
  }, token)

  await page.waitForFunction(
      () =>
          (window as unknown as {
            Clerk?: { user: unknown }
          }).Clerk?.user != null
  )
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await signIn(page)
})

test('marketplace: a signed-in student can create a listing with a photo', async ({
                                                                                    page,
                                                                                  }) => {
  test.setTimeout(90000)

  const title = `E2E Marketplace Listing ${stamp}`

  await page.goto('/marketplace')

  await page.getByRole('button', { name: 'New listing' }).first().click()

  const dialog = page.getByRole('dialog')

  await dialog.getByLabel('Title').fill(title)

  await dialog
      .getByLabel('Category', { exact: true })
      .selectOption('ELECTRONICS')

  await dialog
      .getByLabel('Listing type')
      .selectOption('SELL')

  await dialog
      .getByRole('spinbutton', { name: 'Price in dollars' })
      .fill('10')

  await dialog
      .getByLabel('School', { exact: true })
      .selectOption({ index: 1 })

  const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAIAAAADnC86AAAAMElEQVR4nO3NQQkAAAgEsItoMIMZyxKCn8H+S/W8iFgsFovFYrFYLBaLxWKxWHxnAUcHQZdGo8ttAAAAAElFTkSuQmCC'

  page.on('request', (request) => {
    if (request.url().includes('/api/marketplace/listing-images')) {
      console.log(
          'IMAGE UPLOAD REQUEST:',
          request.method(),
          request.url()
      )
    }
  })

  page.on('requestfailed', (request) => {
    if (request.url().includes('/api/marketplace/listing-images')) {
      console.log(
          'IMAGE UPLOAD FAILED:',
          request.failure()?.errorText
      )
    }
  })

  // Select the image.
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'listing-photo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(pngBase64, 'base64'),
  })

  // Register response listeners before submitting.
  const uploadResponse = page.waitForResponse(
      (response) =>
          response.url().includes('/api/marketplace/listing-images') &&
          response.request().method() === 'POST',
      { timeout: 30000 }
  )

  const createResponse = page.waitForResponse(
      (response) =>
          response.url().includes('/api/marketplace/listings') &&
          response.request().method() === 'POST',
      { timeout: 60000 }
  )

  // Submitting triggers the image upload and listing creation.
  await dialog
      .getByRole('button', { name: 'Post listing' })
      .click()

  const uploadResult = await uploadResponse
  const uploadBody = await uploadResult.text()

  console.log('IMAGE UPLOAD STATUS:', uploadResult.status())
  console.log('IMAGE UPLOAD RESPONSE:', uploadBody)

  expect(
      uploadResult.ok(),
      `Image upload failed: HTTP ${uploadResult.status()} - ${uploadBody}`
  ).toBeTruthy()

  const createResult = await createResponse
  const createBody = await createResult.text()

  console.log('LISTING CREATE STATUS:', createResult.status())
  console.log('LISTING CREATE RESPONSE:', createBody)

  expect(
      createResult.ok(),
      `Listing creation failed: HTTP ${createResult.status()} - ${createBody}`
  ).toBeTruthy()

  const createdListing = JSON.parse(createBody) as {
    id: number
    title: string
  }

  expect(createdListing.title).toBe(title)

  // Register the My listings request before switching tabs.
  const myListingsResponse = page.waitForResponse(
      (response) =>
          response.url().includes('/api/marketplace/my-listings') &&
          response.request().method() === 'GET',
      { timeout: 30000 }
  )

  await page
      .getByRole('button', { name: 'My listings' })
      .click()

  const myListingsResult = await myListingsResponse
  const myListingsBody = await myListingsResult.text()

  console.log('MY LISTINGS STATUS:', myListingsResult.status())
  console.log('MY LISTINGS RESPONSE:', myListingsBody)

  expect(
      myListingsResult.ok(),
      `My listings request failed: HTTP ${myListingsResult.status()} - ${myListingsBody}`
  ).toBeTruthy()

  const myListings = JSON.parse(myListingsBody) as {
    id: number
    title: string
  }[]

  const listingExists = myListings.some(
      (listing) =>
          listing.id === createdListing.id &&
          listing.title === title
  )

  expect(
      listingExists,
      `Created listing ${createdListing.id} was not found in the My listings API response.`
  ).toBeTruthy()

  // Verify the listing card renders in the UI.
  const listingCard = page
      .getByRole('article')
      .filter({ hasText: title })

  await expect(listingCard).toBeVisible()
})
