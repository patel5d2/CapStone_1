
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Store,
  Plus,
  Heart,
  Flag,
  Trash2,
  CheckCircle2,
  MessageCircle,
  Search,
  BookOpen,
  Pencil,
} from 'lucide-react'
import { api, toQueryString } from '../lib/api'
import { useSchools } from '../hooks/useSchools'
import { slugForSchool } from '../lib/schoolTheme'
import { useToast } from '../components/ui/Toast'
import { Modal } from '../components/ui/Modal'
import { PageHeader, Tabs } from '../components/ui/Tabs'
import { EmptyState, ErrorState, Spinner } from '../components/ui/Feedback'
import type {
  Listing,
  ListingCategory,
  ListingImage,
  ListingRequest,
  ListingType,
} from '../types'

type View = 'all' | 'mine' | 'favorites'

const MAX_PHOTOS = 4
const MAX_PHOTO_SIZE = 10_000_000

const CATEGORIES: { value: ListingCategory; label: string }[] = [
  { value: 'BOOKS', label: 'Books' },
  { value: 'CLOTHES', label: 'Clothes' },
  { value: 'EVENT_TICKETS', label: 'Event Tickets' },
  { value: 'FURNITURE', label: 'Furniture' },
  { value: 'ELECTRONICS', label: 'Electronics' },
  { value: 'OTHER', label: 'Other' },
]

const LISTING_TYPES: { value: ListingType; label: string }[] = [
  { value: 'SELL', label: 'For sale' },
  { value: 'RENT', label: 'For rent' },
  { value: 'FREE', label: 'Free / donate' },
  { value: 'LOOKING_FOR', label: 'Looking for' },
]

const NOT_RENTABLE: ListingType[] = ['SELL', 'FREE', 'LOOKING_FOR']

const ALLOWED_TYPES: Record<ListingCategory, ListingType[]> = {
  BOOKS: ['SELL', 'RENT', 'FREE', 'LOOKING_FOR'],
  CLOTHES: NOT_RENTABLE,
  EVENT_TICKETS: NOT_RENTABLE,
  FURNITURE: NOT_RENTABLE,
  ELECTRONICS: ['SELL', 'RENT', 'FREE', 'LOOKING_FOR'],
  OTHER: ['SELL', 'RENT', 'FREE', 'LOOKING_FOR'],
}

const typesFor = (category: string) =>
    category
        ? LISTING_TYPES.filter((type) =>
            ALLOWED_TYPES[category as ListingCategory]?.includes(type.value),
        )
        : LISTING_TYPES

const requireAllowedType = (
    category: ListingCategory,
    type: ListingType,
) => ALLOWED_TYPES[category]?.includes(type) ?? false

const fitType = (
    category: ListingCategory,
    type: ListingType,
): ListingType =>
    requireAllowedType(category, type)
        ? type
        : ALLOWED_TYPES[category][0]

const EMPTY_FORM: ListingRequest = {
  title: '',
  description: '',
  category: 'BOOKS',
  listingType: 'SELL',
  price: null,
  courseCode: '',
  schoolId: null,
  photoIds: [],
}

export default function Marketplace() {
  const navigate = useNavigate()
  const { push } = useToast()
  const { schools, nameOf } = useSchools()

  const [view, setView] = useState<View>('all')
  const [listings, setListings] = useState<Listing[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [keyword, setKeyword] = useState('')
  const [category, setCategory] = useState('')
  const [listingType, setListingType] = useState('')
  const [courseCode, setCourseCode] = useState('')
  const [schoolId, setSchoolId] = useState('')

  const [createOpen, setCreateOpen] = useState(false)
  const [form, setForm] = useState<ListingRequest>(EMPTY_FORM)
  const [photoFiles, setPhotoFiles] = useState<File[]>([])
  const [photoPreviews, setPhotoPreviews] = useState<string[]>([])
  const [stagedPhotoIds, setStagedPhotoIds] = useState<string[]>([])
  const [existingPhotos, setExistingPhotos] = useState<ListingImage[]>([])
  const [saving, setSaving] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)

  const [galleryPhotos, setGalleryPhotos] = useState<ListingImage[]>([])
  const [galleryIndex, setGalleryIndex] = useState(0)

  const galleryDialogRef = useRef<HTMLDivElement>(null)
  const galleryCloseRef = useRef<HTMLButtonElement>(null)
  const galleryReturnFocusRef = useRef<HTMLElement | null>(null)
  const photoInputRef = useRef<HTMLInputElement>(null)

  const openGallery = useCallback((photos: ListingImage[], index: number) => {
    galleryReturnFocusRef.current =
        document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null
    setGalleryPhotos(photos)
    setGalleryIndex(index)
  }, [])

  const closeGallery = useCallback(() => {
    setGalleryPhotos([])
    setGalleryIndex(0)
  }, [])

  const previousPhoto = useCallback(() => {
    setGalleryIndex((current) =>
        galleryPhotos.length
            ? (current - 1 + galleryPhotos.length) % galleryPhotos.length
            : 0,
    )
  }, [galleryPhotos.length])

  const nextPhoto = useCallback(() => {
    setGalleryIndex((current) =>
        galleryPhotos.length
            ? (current + 1) % galleryPhotos.length
            : 0,
    )
  }, [galleryPhotos.length])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)

    try {
      let path = '/api/marketplace/listings'

      if (view === 'mine') {
        path = '/api/marketplace/my-listings'
      } else if (view === 'favorites') {
        path = '/api/marketplace/favorites'
      } else {
        path += toQueryString({
          q: keyword,
          category,
          listingType,
          courseCode,
          schoolId,
        })
      }

      setListings(await api.get<Listing[]>(path))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load listings')
    } finally {
      setLoading(false)
    }
  }, [view, keyword, category, listingType, courseCode, schoolId])

  useEffect(() => {
    void load()
    // Filters are applied explicitly via the search button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view])

  // Revoke each set of preview URLs when it is replaced or the page unmounts.
  useEffect(() => {
    return () => {
      photoPreviews.forEach((preview) => URL.revokeObjectURL(preview))
    }
  }, [photoPreviews])

  // Keep keyboard focus inside the gallery and restore it to the thumbnail
  // that opened the gallery when the dialog closes.
  useEffect(() => {
    if (galleryPhotos.length === 0) return

    galleryCloseRef.current?.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeGallery()
        return
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        previousPhoto()
        return
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault()
        nextPhoto()
        return
      }

      if (event.key === 'Tab') {
        const focusable = galleryDialogRef.current?.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        )

        if (!focusable?.length) {
          event.preventDefault()
          return
        }

        const first = focusable[0]
        const last = focusable[focusable.length - 1]

        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      const returnTarget = galleryReturnFocusRef.current
      if (returnTarget?.isConnected) returnTarget.focus()
      galleryReturnFocusRef.current = null
    }
  }, [galleryPhotos.length, closeGallery, previousPhoto, nextPhoto])

  const clearPhotoPreviews = () => {
    // The photoPreviews effect revokes the previous URLs after this state update.
    setPhotoPreviews([])
  }

  const closeForm = useCallback(() => {
    clearPhotoPreviews()
    setCreateOpen(false)
    setEditingId(null)
    setForm(EMPTY_FORM)
    setPhotoFiles([])
    setStagedPhotoIds([])
    setExistingPhotos([])
    if (photoInputRef.current) photoInputRef.current.value = ''
  }, [])

  const openCreate = () => {
    clearPhotoPreviews()
    setEditingId(null)
    setForm(EMPTY_FORM)
    setPhotoFiles([])
    setStagedPhotoIds([])
    setExistingPhotos([])
    if (photoInputRef.current) photoInputRef.current.value = ''
    setCreateOpen(true)
  }

  const openEdit = async (listing: Listing) => {
    try {
      const fresh = await api.get<Listing>(
          `/api/marketplace/listings/${listing.id}`,
      )

      clearPhotoPreviews()

      setForm({
        title: fresh.title,
        description: fresh.description ?? '',
        category: fresh.category,
        listingType: fitType(fresh.category, fresh.listingType),
        price: fresh.price,
        courseCode: fresh.courseCode ?? '',
        schoolId: fresh.schoolId,
        photoIds: (fresh.photos ?? []).map((photo) => photo.id),
      })

      setExistingPhotos(fresh.photos ?? [])
      setPhotoFiles([])
      setStagedPhotoIds([])
      if (photoInputRef.current) photoInputRef.current.value = ''
      setEditingId(fresh.id)
      setCreateOpen(true)
    } catch (e) {
      push(
          e instanceof Error ? e.message : 'Could not open that listing',
          'error',
      )
    }
  }

  const handlePhotoSelection = (
      event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''

    if (files.length === 0) return

    const existingCount = (form.photoIds ?? []).length
    const remainingSlots = MAX_PHOTOS - existingCount

    if (remainingSlots <= 0) {
      push('This listing already has 4 photos', 'error')
      return
    }

    if (files.length > remainingSlots) {
      push(`You can only add ${remainingSlots} more image(s)`, 'error')
      return
    }

    if (files.some((file) => !file.type.startsWith('image/'))) {
      push('Please select image files only', 'error')
      return
    }

    const oversizedFile = files.find((file) => file.size > MAX_PHOTO_SIZE)
    if (oversizedFile) {
      push('Each photo must be 10 MB or smaller', 'error')
      return
    }

    // Selecting another batch replaces the previous pending batch.
    // Any previously staged IDs are left for the backend cleanup job.
    clearPhotoPreviews()
    setPhotoFiles(files)
    setStagedPhotoIds([])
    setPhotoPreviews(files.map((file) => URL.createObjectURL(file)))
  }

  const removeExistingPhoto = (photo: ListingImage) => {
    setExistingPhotos((previous) =>
        previous.filter((item) => item.id !== photo.id),
    )

    setForm((previous) => ({
      ...previous,
      photoIds: (previous.photoIds ?? []).filter(
          (id) => id !== photo.id,
      ),
    }))
  }

  const submitListing = async () => {
    if (saving) return

    if (!form.title.trim()) {
      push('Give your listing a title', 'error')
      return
    }

    if (!requireAllowedType(form.category, form.listingType)) {
      push('That listing type is not allowed for this category', 'error')
      return
    }

    const existingCount = (form.photoIds ?? []).length
    const pendingCount = photoFiles.length
    const totalPhotos = existingCount + (stagedPhotoIds.length || pendingCount)

    if (totalPhotos < 1 && form.listingType !== 'LOOKING_FOR') {
      push('Please upload at least one photo', 'error')
      return
    }

    if (totalPhotos > MAX_PHOTOS) {
      push(`A listing can have at most ${MAX_PHOTOS} photos`, 'error')
      return
    }

    setSaving(true)

    try {
      let photoIds = [
        ...(form.photoIds ?? []),
        ...stagedPhotoIds,
      ]

      // If an earlier listing save failed, reuse the staged IDs rather than
      // uploading the same selected files again.
      if (photoFiles.length > 0 && stagedPhotoIds.length === 0) {
        const data = new FormData()

        photoFiles.forEach((file) => {
          data.append('files', file)
        })

        const uploadedPhotos = await api.post<ListingImage[]>(
            '/api/marketplace/listing-images',
            data,
        )

        const newIds = uploadedPhotos.map((photo) => photo.id)
        setStagedPhotoIds(newIds)
        photoIds = [...photoIds, ...newIds]
      }

      const priceless =
          form.listingType === 'FREE' ||
          form.listingType === 'LOOKING_FOR'

      const body: ListingRequest = {
        ...form,
        price: priceless ? null : form.price,
        courseCode: form.courseCode || null,
        schoolId: form.schoolId ? Number(form.schoolId) : null,
        photoIds,
      }

      if (editingId != null) {
        await api.put<Listing>(
            `/api/marketplace/listings/${editingId}`,
            body,
        )
        push('Listing updated', 'success')
      } else {
        await api.post<Listing>(
            '/api/marketplace/listings',
            body,
        )
        push('Listing posted', 'success')
        setView('all')
      }

      closeForm()
      void load()
    } catch (e) {
      push(
          e instanceof Error ? e.message : 'Could not save listing',
          'error',
      )
    } finally {
      setSaving(false)
    }
  }

  const toggleFavorite = async (listing: Listing) => {
    try {
      const path = `/api/marketplace/listings/${listing.id}/favorite`

      if (listing.favorited) {
        await api.del(path)
      } else {
        await api.post(path)
      }

      setListings((previous) =>
          previous
              .map((item) =>
                  item.id === listing.id
                      ? { ...item, favorited: !item.favorited }
                      : item,
              )
              .filter((item) => view !== 'favorites' || item.favorited),
      )
    } catch {
      push('Could not update favorites', 'error')
    }
  }

  const markSold = async (listing: Listing) => {
    try {
      await api.post(`/api/marketplace/listings/${listing.id}/sold`)
      push('Marked as sold', 'success')
      void load()
    } catch {
      push('Could not mark as sold', 'error')
    }
  }

  const remove = async (listing: Listing) => {
    if (!confirm(`Delete "${listing.title}"?`)) return

    try {
      await api.del(`/api/marketplace/listings/${listing.id}`)
      push('Listing deleted', 'success')
      void load()
    } catch {
      push('Could not delete listing', 'error')
    }
  }

  const report = async (listing: Listing) => {
    const reason = prompt('Why are you reporting this listing?')
    if (!reason) return

    try {
      await api.post(
          `/api/marketplace/listings/${listing.id}/report`,
          { reason },
      )
      push('Reported to moderators — thank you', 'success')
    } catch {
      push('Could not send report', 'error')
    }
  }

  const messageSeller = async (listing: Listing) => {
    try {
      await api.post('/api/messages/conversations', {
        listingId: listing.id,
      })
      push('Conversation started', 'success')
      navigate('/messages')
    } catch (e) {
      push(
          e instanceof Error ? e.message : 'Could not start a conversation',
          'error',
      )
    }
  }

  const schoolSlug =
      view === 'all' && schoolId
          ? slugForSchool(nameOf(Number(schoolId)))
          : null

  return (
      <div data-school={schoolSlug ?? undefined}>
        <PageHeader
            title="Marketplace"
            subtitle="Textbooks, dorm gear, tickets and giveaways from verified students nearby."
            action={
              <button className="btn-primary" onClick={openCreate}>
                <Plus className="h-4 w-4" /> New listing
              </button>
            }
        />

        <div className="card mb-6 p-4">
          <div className="grid gap-3 md:grid-cols-[2fr_1fr_1fr_auto]">
            <div className="relative">
              <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--color-ink-faint)]" />
              <input
                  aria-label="Search listings"
                  className="field pl-9"
                  placeholder="Search listings…"
                  value={keyword}
                  onChange={(event) => setKeyword(event.target.value)}
                  onKeyDown={(event) => event.key === 'Enter' && load()}
              />
            </div>

            <select
                aria-label="Filter by category"
                className="field"
                value={category}
                onChange={(event) => {
                  const next = event.target.value
                  setCategory(next)

                  if (
                      listingType &&
                      !typesFor(next).some((type) => type.value === listingType)
                  ) {
                    setListingType('')
                  }
                }}
            >
              <option value="">All categories</option>
              {CATEGORIES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
              ))}
            </select>

            <select
                aria-label="Filter by listing type"
                className="field"
                value={listingType}
                onChange={(event) => setListingType(event.target.value)}
            >
              <option value="">Any type</option>
              {typesFor(category).map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
              ))}
            </select>

            <button className="btn-secondary" onClick={() => load()}>
              Search
            </button>
          </div>

          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <div className="relative">
              <BookOpen className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--color-ink-faint)]" />
              <input
                  aria-label="Filter by course code"
                  className="field pl-9"
                  placeholder="Course code (e.g. CS 2021)"
                  value={courseCode}
                  onChange={(event) => setCourseCode(event.target.value)}
                  onKeyDown={(event) => event.key === 'Enter' && load()}
              />
            </div>

            <select
                aria-label="Filter by school"
                className="field"
                value={schoolId}
                onChange={(event) => setSchoolId(event.target.value)}
            >
              <option value="">All schools</option>
              {schools.map((school) => (
                  <option key={school.id} value={school.id}>
                    {school.name}
                  </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mb-5">
          <Tabs
              value={view}
              onChange={setView}
              options={[
                { value: 'all', label: 'Browse' },
                { value: 'mine', label: 'My listings' },
                { value: 'favorites', label: 'Favorites' },
              ]}
          />
        </div>

        {loading ? (
            <Spinner label="Loading listings…" />
        ) : error ? (
            <ErrorState message={error} onRetry={() => void load()} />
        ) : listings.length === 0 ? (
            <EmptyState
                icon={<Store className="h-6 w-6" />}
                title={
                  view === 'favorites'
                      ? 'No favorites yet'
                      : view === 'mine'
                          ? 'You have no listings'
                          : 'Nothing matches those filters'
                }
                description={
                  view === 'all'
                      ? 'Try widening your search, or post the first listing for your campus.'
                      : 'Browse the marketplace and tap the heart on anything you want to keep an eye on.'
                }
                action={
                  <button className="btn-primary" onClick={openCreate}>
                    <Plus className="h-4 w-4" /> New listing
                  </button>
                }
            />
        ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {listings.map((listing) => (
                  <ListingCard
                      key={listing.id}
                      listing={listing}
                      schoolName={nameOf(listing.schoolId)}
                      owned={view === 'mine'}
                      onFavorite={() => toggleFavorite(listing)}
                      onMessage={() => messageSeller(listing)}
                      onMarkSold={() => markSold(listing)}
                      onDelete={() => remove(listing)}
                      onReport={() => report(listing)}
                      onEdit={() => openEdit(listing)}
                      onOpenGallery={openGallery}
                  />
              ))}
            </div>
        )}

        <Modal
            open={createOpen}
            onClose={closeForm}
            title={editingId != null ? 'Edit listing' : 'New listing'}
            description="Only verified students at Cincinnati-area schools will see this."
            footer={
              <>
                <button className="btn-ghost" onClick={closeForm}>
                  Cancel
                </button>
                <button
                    className="btn-primary"
                    onClick={submitListing}
                    disabled={saving}
                >
                  {saving
                      ? 'Saving…'
                      : editingId != null
                          ? 'Save changes'
                          : 'Post listing'}
                </button>
              </>
            }
        >
          <div className="space-y-3">
            <input
                aria-label="Title"
                className="field"
                placeholder="Title"
                value={form.title}
                onChange={(event) =>
                    setForm({ ...form, title: event.target.value })
                }
            />

            <textarea
                aria-label="Description"
                className="field min-h-24"
                placeholder="Describe the condition, pickup spot, and anything else worth knowing."
                value={form.description ?? ''}
                onChange={(event) =>
                    setForm({ ...form, description: event.target.value })
                }
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <select
                  aria-label="Category"
                  className="field"
                  value={form.category}
                  onChange={(event) => {
                    const next = event.target.value as ListingCategory

                    setForm({
                      ...form,
                      category: next,
                      listingType: fitType(next, form.listingType),
                    })
                  }}
              >
                {CATEGORIES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                ))}
              </select>

              <select
                  aria-label="Listing type"
                  className="field"
                  value={form.listingType}
                  onChange={(event) =>
                      setForm({
                        ...form,
                        listingType: event.target.value as ListingType,
                      })
                  }
              >
                {typesFor(form.category).map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                ))}
              </select>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <input
                  aria-label="Price in dollars"
                  className="field"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Price ($)"
                  disabled={
                      form.listingType === 'FREE' ||
                      form.listingType === 'LOOKING_FOR'
                  }
                  value={form.price ?? ''}
                  onChange={(event) =>
                      setForm({
                        ...form,
                        price: event.target.value
                            ? Number(event.target.value)
                            : null,
                      })
                  }
              />

              <input
                  aria-label="Course code"
                  className="field"
                  placeholder="Course code (optional)"
                  value={form.courseCode ?? ''}
                  onChange={(event) =>
                      setForm({ ...form, courseCode: event.target.value })
                  }
              />
            </div>

            <select
                aria-label="School"
                className="field"
                value={form.schoolId ?? ''}
                onChange={(event) =>
                    setForm({
                      ...form,
                      schoolId: event.target.value
                          ? Number(event.target.value)
                          : null,
                    })
                }
            >
              <option value="">No specific school</option>
              {schools.map((school) => (
                  <option key={school.id} value={school.id}>
                    {school.name}
                  </option>
              ))}
            </select>

            <div>
              <label
                  htmlFor="listing-photos"
                  className="mb-1 block text-sm font-medium"
              >
                Listing photos (
                {form.listingType === 'LOOKING_FOR'
                    ? 'optional'
                    : 'at least 1 required'}
                , up to 4)
              </label>

              <input
                  ref={photoInputRef}
                  id="listing-photos"
                  className="field"
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handlePhotoSelection}
              />

              <p className="mt-1 text-sm text-gray-500">
                Each image must be 10 MB or smaller. Selecting another batch
                replaces your previous pending photo selection; existing listing
                photos are kept unless you remove them.
              </p>

              {existingPhotos.length > 0 && (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {existingPhotos.map((photo, index) => (
                        <div key={photo.id} className="relative">
                          <img
                              src={photo.photoUrl}
                              alt={`Existing photo ${index + 1}`}
                              className="h-32 w-full rounded-lg object-cover"
                          />

                          <button
                              type="button"
                              className="btn-danger btn-sm absolute right-1 top-1"
                              aria-label={`Remove existing photo ${index + 1}`}
                              onClick={() => removeExistingPhoto(photo)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                    ))}
                  </div>
              )}

              {photoPreviews.length > 0 && (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {photoPreviews.map((preview, index) => (
                        <img
                            key={preview}
                            src={preview}
                            alt={`Selected photo ${index + 1}`}
                            className="h-32 w-full rounded-lg object-cover"
                        />
                    ))}
                  </div>
              )}
            </div>
          </div>
        </Modal>

        {galleryPhotos.length > 0 && (
            <div
                ref={galleryDialogRef}
                className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 p-4"
                onClick={closeGallery}
                role="dialog"
                aria-modal="true"
                aria-label="Listing photo gallery"
            >
              <button
                  ref={galleryCloseRef}
                  type="button"
                  onClick={closeGallery}
                  className="absolute right-5 top-5 z-10 rounded-full bg-white/10 p-3 text-white hover:bg-white/20"
                  aria-label="Close gallery"
              >
                <span className="text-2xl leading-none">&times;</span>
              </button>

              {galleryPhotos.length > 1 && (
                  <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation()
                        previousPhoto()
                      }}
                      className="absolute left-4 z-10 rounded-full bg-white/10 p-3 text-white hover:bg-white/20"
                      aria-label="Previous image"
                  >
                    <span className="text-3xl leading-none">&lsaquo;</span>
                  </button>
              )}

              <div
                  className="flex h-full max-h-[85vh] w-full max-w-6xl flex-col items-center justify-center"
                  onClick={(event) => event.stopPropagation()}
              >
                <img
                    src={galleryPhotos[galleryIndex].photoUrl}
                    alt={`Listing photo ${galleryIndex + 1}`}
                    className="max-h-[75vh] max-w-full rounded-lg object-contain"
                />

                <p className="mt-4 text-sm text-white" aria-live="polite">
                  {galleryIndex + 1} / {galleryPhotos.length}
                </p>
              </div>

              {galleryPhotos.length > 1 && (
                  <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation()
                        nextPhoto()
                      }}
                      className="absolute right-4 z-10 rounded-full bg-white/10 p-3 text-white hover:bg-white/20"
                      aria-label="Next image"
                  >
                    <span className="text-3xl leading-none">&rsaquo;</span>
                  </button>
              )}
            </div>
        )}
      </div>
  )
}

function ListingCard({
                       listing,
                       schoolName,
                       owned,
                       onFavorite,
                       onMessage,
                       onMarkSold,
                       onDelete,
                       onReport,
                       onEdit,
                       onOpenGallery,
                     }: {
  listing: Listing
  schoolName: string | null
  owned: boolean
  onFavorite: () => void
  onMessage: () => void
  onMarkSold: () => void
  onDelete: () => void
  onReport: () => void
  onEdit: () => void
  onOpenGallery: (photos: ListingImage[], index: number) => void
}) {
  const priceLabel =
      listing.price != null
          ? `$${Number(listing.price).toFixed(2)}`
          : listing.listingType === 'FREE'
              ? 'Free'
              : listing.listingType === 'LOOKING_FOR'
                  ? 'Wanted'
                  : '—'

  const statusClass =
      listing.status === 'AVAILABLE'
          ? 'badge-success'
          : listing.status === 'PENDING'
              ? 'badge-warning'
              : 'badge-danger'

  const photos = listing.photos ?? []

  return (
      <article
          data-school={slugForSchool(schoolName) ?? undefined}
          className="card card-hover animate-fade-in-up flex flex-col overflow-hidden border-t-4 border-t-primary-600 dark:border-t-primary-400"
      >
        {photos.length > 0 && (
            <button
                type="button"
                className="group relative block w-full overflow-hidden bg-[var(--color-surface-muted)]"
                onClick={() => onOpenGallery(photos, 0)}
                aria-label={`View ${photos.length} listing photo${photos.length === 1 ? '' : 's'}`}
            >
              <img
                  src={photos[0].photoUrl}
                  alt={listing.title}
                  className="h-40 w-full object-cover transition-transform duration-200 group-hover:scale-105"
                  loading="lazy"
              />

              {photos.length > 1 && (
                  <span className="absolute bottom-2 right-2 rounded-full bg-black/75 px-3 py-1 text-xs font-semibold text-white">
              +{photos.length - 1}
            </span>
              )}
            </button>
        )}

        <div className="flex flex-1 flex-col p-5">
          <div className="flex items-start justify-between gap-3">
            <h3 className="text-base leading-snug font-bold">
              {listing.title}
            </h3>
            <span className={statusClass}>
            {listing.status.toLowerCase()}
          </span>
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--color-ink-muted)]">
          <span className="font-bold text-primary-600 dark:text-primary-400">
            {priceLabel}
          </span>
            <span>·</span>
            <span>{listing.category.replace('_', ' ').toLowerCase()}</span>

            {listing.courseCode && (
                <>
                  <span>·</span>
                  <span>{listing.courseCode}</span>
                </>
            )}
          </div>

          {listing.description && (
              <p className="mt-3 line-clamp-3 text-sm text-[var(--color-ink-muted)]">
                {listing.description}
              </p>
          )}

          <p className="mt-3 text-xs text-[var(--color-ink-faint)]">
            {listing.sellerEmail}
            {schoolName && ` · ${schoolName}`}
          </p>

          <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--color-border)] pt-4">
            {!owned && (
                <button className="btn-secondary btn-sm" onClick={onMessage}>
                  <MessageCircle className="h-3.5 w-3.5" /> Message
                </button>
            )}

            <button
                className={`btn-sm ${listing.favorited ? 'btn-secondary' : 'btn-ghost'}`}
                onClick={onFavorite}
                aria-label={
                  listing.favorited
                      ? 'Remove from favorites'
                      : 'Add to favorites'
                }
            >
              <Heart
                  className={`h-3.5 w-3.5 ${listing.favorited ? 'fill-current' : ''}`}
              />
              {listing.favorited ? 'Saved' : 'Save'}
            </button>

            {owned ? (
                <>
                  <button className="btn-ghost btn-sm" onClick={onEdit}>
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </button>

                  {listing.status !== 'SOLD' && (
                      <button className="btn-ghost btn-sm" onClick={onMarkSold}>
                        <CheckCircle2 className="h-3.5 w-3.5" /> Sold
                      </button>
                  )}

                  <button className="btn-danger btn-sm" onClick={onDelete}>
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </button>
                </>
            ) : (
                <button className="btn-ghost btn-sm" onClick={onReport}>
                  <Flag className="h-3.5 w-3.5" /> Report
                </button>
            )}
          </div>
        </div>
      </article>
  )
}
