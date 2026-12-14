
import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

const FOCUSABLE_SELECTOR =
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function Modal({
                        open,
                        onClose,
                        title,
                        description,
                        children,
                        footer,
                      }: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  children: ReactNode
  footer?: ReactNode
}) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return

    const previouslyFocused = document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null

    const previousOverflow = document.body.style.overflow

    document.body.style.overflow = 'hidden'
    closeButtonRef.current?.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }

      if (event.key !== 'Tab') return

      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
          FOCUSABLE_SELECTOR,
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

    document.addEventListener('keydown', onKeyDown)

    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow

      if (previouslyFocused?.isConnected) {
        previouslyFocused.focus()
      }
    }
  }, [open, onClose])

  if (!open) return null

  return (
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--color-scrim)] p-0 backdrop-blur-sm sm:items-center sm:p-4">
        <div
            className="absolute inset-0"
            onClick={onClose}
            aria-hidden="true"
        />

        <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
            aria-describedby={description ? 'modal-description' : undefined}
            className="animate-fade-in-up relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-float)] sm:max-w-lg sm:rounded-3xl"
        >
          <div className="flex items-start justify-between gap-4 border-b border-[var(--color-border)] px-5 py-4">
            <div>
              <h2 id="modal-title" className="text-lg font-bold">
                {title}
              </h2>

              {description && (
                  <p
                      id="modal-description"
                      className="mt-0.5 text-sm text-[var(--color-ink-muted)]"
                  >
                    {description}
                  </p>
              )}
            </div>

            <button
                ref={closeButtonRef}
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="rounded-lg p-1.5 text-[var(--color-ink-faint)] transition-colors hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="thin-scrollbar flex-1 overflow-y-auto px-5 py-4">
            {children}
          </div>

          {footer && (
              <div className="flex justify-end gap-2 border-t border-[var(--color-border)] px-5 py-4">
                {footer}
              </div>
          )}
        </div>
      </div>
  )
}
