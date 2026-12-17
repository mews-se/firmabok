/** Embeds the credit notes that point at an invoice, for hasActiveCreditNote. */
export const CREDIT_NOTES_SELECT =
  'credit_notes:invoices!credited_invoice_id(id, status, creation_complete)'

interface CreditNoteRef {
  status: string
  creation_complete?: boolean | null
}

/**
 * True when a credit note against the invoice exists, a draft included. Only
 * a cancelled credit note, or one whose creation never completed, is ignored.
 * A payment is refused while one exists.
 */
export function hasActiveCreditNote(invoice: { credit_notes?: CreditNoteRef[] | null }): boolean {
  return (invoice.credit_notes ?? []).some(
    (creditNote) => creditNote.status !== 'cancelled' && creditNote.creation_complete !== false,
  )
}
