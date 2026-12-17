import { describe, it, expect } from 'vitest'
import { hasActiveCreditNote } from '../credit-note-guard'

describe('hasActiveCreditNote', () => {
  it('is false without credit notes', () => {
    expect(hasActiveCreditNote({})).toBe(false)
    expect(hasActiveCreditNote({ credit_notes: null })).toBe(false)
    expect(hasActiveCreditNote({ credit_notes: [] })).toBe(false)
  })

  it('counts a draft credit note', () => {
    expect(hasActiveCreditNote({ credit_notes: [{ status: 'draft' }] })).toBe(true)
  })

  it('counts a sent credit note', () => {
    expect(hasActiveCreditNote({ credit_notes: [{ status: 'sent', creation_complete: true }] })).toBe(true)
  })

  it('ignores cancelled and half-created credit notes', () => {
    expect(
      hasActiveCreditNote({
        credit_notes: [
          { status: 'cancelled' },
          { status: 'draft', creation_complete: false },
        ],
      }),
    ).toBe(false)
  })
})
