
import { test, expect, type Page } from '@playwright/test'

type ListingImage = {
    id: string
    photoUrl: string
}

type Listing = {
    id: number
    sellerEmail: string
    title: string
    description: string
    category: string
    listingType: string
    status: string
    price: number
    courseCode: string | null
    schoolId: number | null
    photos: ListingImage[]
    favorited: boolean
    createdAt: string
    updatedAt: string
}

type ApiMocks = {
    browseListings?: Listing[]
    myListings?: Listing[]
    uploadResponse?: ListingImage[]
    onCreate?: (body: Record<string, unknown>) => void
    onUpdate?: (body: Record<string, unknown>) => void
    onUpload?: (body: Buffer | undefined) => void
}

const listing: Listing = {
    id: 42,
    sellerEmail: 'seller@example.test',
    title: 'Desk lamp',
    description: 'Works well',
    category: 'OTHER',
    listingType: 'SELL',
    status: 'AVAILABLE',
    price: 12,
    courseCode: null,
    schoolId: null,
    photos: [],
    favorited: false,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
}

function makePhoto(id: string, name = id): ListingImage {
    return {
        id,
        photoUrl: `https://images.example.test/${name}.webp`,
    }
}

async function installApiMocks(page: Page, options: ApiMocks = {}) {
    const ownedListings = options.myListings ?? [listing]

    await page.route('**/api/**', async (route) => {
        const request = route.request()
        const url = new URL(request.url())
        const path = url.pathname
        const method = request.method()

        if (method === 'GET' && path === '/api/schools') {
            await route.fulfill({ json: [] })
            return
        }

        if (method === 'GET' && path === '/api/marketplace/listings') {
            await route.fulfill({
                json: options.browseListings ?? [],
            })
            return
        }

        if (method === 'GET' && path === '/api/marketplace/my-listings') {
            await route.fulfill({ json: ownedListings })
            return
        }

        if (method === 'GET' && path === '/api/marketplace/listings/42') {
            await route.fulfill({
                json: ownedListings.find((item) => item.id === 42) ?? listing,
            })
            return
        }

        if (method === 'POST' && path === '/api/marketplace/listing-images') {
            options.onUpload?.(request.postDataBuffer() ?? undefined)

            await route.fulfill({
                status: 200,
                json: options.uploadResponse ?? [],
            })
            return
        }

        if (method === 'POST' && path === '/api/marketplace/listings') {
            options.onCreate?.(
                request.postDataJSON() as Record<string, unknown>,
            )

            await route.fulfill({
                status: 201,
                json: listing,
            })
            return
        }

        if (method === 'PUT' && path === '/api/marketplace/listings/42') {
            options.onUpdate?.(
                request.postDataJSON() as Record<string, unknown>,
            )

            await route.fulfill({
                status: 200,
                json: ownedListings.find((item) => item.id === 42) ?? listing,
            })
            return
        }

        await route.continue()
    })
}

function fileInput(page: Page) {
    return page.locator('input[type="file"]')
}

async function openNewListing(page: Page) {
    await page.getByRole('button', { name: 'New listing' }).first().click()
}

async function openEditForm(page: Page) {
    await page.getByRole('button', { name: 'My listings' }).click()
    await page.getByRole('button', { name: 'Edit' }).first().click()

    return page.getByRole('dialog', { name: 'Edit listing' })
}

function pngFile(name: string) {
    // Small valid PNG file supplied as browser upload data.
    const base64 =
        'iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAIAAAADnC86AAAAMElEQVR4nO3NQQkAAAgEsItoMIMZyxKCn8H+S/W8iFgsFovFYrFYLBaLxWKxWHxnAUcHQZdGo8ttAAAAAElFTkSuQmCC'

    return {
        name,
        mimeType: 'image/png',
        buffer: Buffer.from(base64, 'base64'),
    }
}

test.describe('Marketplace listing photos', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/marketplace')
    })

    test('displays selected image filenames', async ({ page }) => {
        await installApiMocks(page)
        await page.reload()

        await openNewListing(page)

        await fileInput(page).setInputFiles([
            pngFile('photo-1.png'),
            pngFile('photo-2.png'),
            pngFile('photo-3.png'),
            pngFile('photo-4.png'),
        ])

        for (let index = 1; index <= 4; index++) {
            await expect(
                page.getByText(`photo-${index}.png`),
            ).toBeVisible()
        }
    })

    test('rejects a selection of more than four images', async ({ page }) => {
        await installApiMocks(page)
        await page.reload()

        await openNewListing(page)

        await fileInput(page).setInputFiles([
            pngFile('photo-1.png'),
            pngFile('photo-2.png'),
            pngFile('photo-3.png'),
            pngFile('photo-4.png'),
            pngFile('photo-5.png'),
        ])

        await expect(fileInput(page)).toHaveValue('')
        await expect(page.getByText('photo-1.png')).toHaveCount(0)
    })

    test('uploads selected files and includes returned IDs in the creation request', async ({ page }) => {
        const uploadedPhotos = [
            makePhoto('upload-1', 'first'),
            makePhoto('upload-2', 'second'),
        ]

        let createBody: Record<string, unknown> | undefined
        let uploadBody: Buffer | undefined

        await installApiMocks(page, {
            uploadResponse: uploadedPhotos,
            onCreate: (body) => {
                createBody = body
            },
            onUpload: (body) => {
                uploadBody = body
            },
        })

        await page.reload()
        await openNewListing(page)

        await page.getByPlaceholder('Title').fill('Desk lamp')

        await fileInput(page).setInputFiles([
            pngFile('first.png'),
            pngFile('second.png'),
        ])

        await page.getByRole('button', { name: 'Post listing' }).click()

        await expect.poll(() => createBody?.photoIds).toEqual([
            'upload-1',
            'upload-2',
        ])

        expect(uploadBody).toBeDefined()
        expect(uploadBody?.includes(Buffer.from('first.png'))).toBe(true)
        expect(uploadBody?.includes(Buffer.from('second.png'))).toBe(true)
    })

    test('retains existing photo IDs when editing without selecting more images', async ({ page }) => {
        const existingPhotos = [
            makePhoto('existing-1'),
            makePhoto('existing-2'),
        ]

        const ownedListing = {
            ...listing,
            photos: existingPhotos,
        }

        let updateBody: Record<string, unknown> | undefined
        let uploadCalled = false

        await installApiMocks(page, {
            myListings: [ownedListing],
            onUpdate: (body) => {
                updateBody = body
            },
            onUpload: () => {
                uploadCalled = true
            },
        })

        await page.reload()
        await openEditForm(page)

        await page.getByRole('button', { name: 'Save changes' }).click()

        await expect.poll(() => updateBody?.photoIds).toEqual([
            'existing-1',
            'existing-2',
        ])

        expect(uploadCalled).toBe(false)
    })

    test('appends newly uploaded photo IDs when editing a listing', async ({ page }) => {
        const ownedListing = {
            ...listing,
            photos: [makePhoto('existing-1')],
        }

        let updateBody: Record<string, unknown> | undefined
        let uploadBody: Buffer | undefined

        await installApiMocks(page, {
            myListings: [ownedListing],
            uploadResponse: [makePhoto('new-1')],
            onUpdate: (body) => {
                updateBody = body
            },
            onUpload: (body) => {
                uploadBody = body
            },
        })

        await page.reload()
        await openEditForm(page)

        await fileInput(page).setInputFiles([
            pngFile('new.png'),
        ])

        await page.getByRole('button', { name: 'Save changes' }).click()

        await expect.poll(() => updateBody?.photoIds).toEqual([
            'existing-1',
            'new-1',
        ])

        expect(uploadBody).toBeDefined()
        expect(uploadBody?.includes(Buffer.from('new.png'))).toBe(true)
    })

    test('blocks an edit that would exceed four total images', async ({ page }) => {
        const ownedListing = {
            ...listing,
            photos: Array.from(
                { length: 4 },
                (_, index) => makePhoto(`existing-${index + 1}`),
            ),
        }

        let updateBody: Record<string, unknown> | undefined
        let uploadCalled = false

        await installApiMocks(page, {
            myListings: [ownedListing],
            onUpdate: (body) => {
                updateBody = body
            },
            onUpload: () => {
                uploadCalled = true
            },
        })

        await page.reload()
        await openEditForm(page)

        await fileInput(page).setInputFiles([
            pngFile('extra.png'),
        ])

        await page.getByRole('button', { name: 'Save changes' }).click()

        await expect.poll(() => updateBody?.photoIds).toEqual([
            'existing-1',
            'existing-2',
            'existing-3',
            'existing-4',
        ])

        expect(uploadCalled).toBe(false)
    })

    test('renders the cover image and additional-photo badge on a listing card', async ({ page }) => {
        const photos = [
            makePhoto('photo-1', 'desk-lamp'),
            makePhoto('photo-2', 'desk-lamp-side'),
        ]

        await installApiMocks(page, {
            browseListings: [{ ...listing, photos }],
        })

        await page.reload()

        await expect(
            page.getByRole('img', { name: 'Desk lamp' }),
        ).toHaveAttribute('src', photos[0].photoUrl)

        await expect(
            page.getByText('+1'),
        ).toBeVisible()
    })
})
