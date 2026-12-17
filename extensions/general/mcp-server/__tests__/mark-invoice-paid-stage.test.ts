import { afterEach, describe, expect, it, vi } from 'vitest'
import { createQueuedMockSupabase } from '@/tests/helpers'
import { tools } from '../server'

const INVOICE_ID = '44444444-4444-4444-8444-444444444444'
const tool = () => tools.find((candidate) => candidate.name === 'gnubok_mark_invoice_as_paid')!

function invoice(overrides: Record<string, unknown> = {}) {
  return {
    id: INVOICE_ID,
    invoice_number: '2027001',
    document_type: 'invoice',
    status: 'sent',
    total: 1234.56,
    subtotal: 987.65,
    vat_amount: 246.91,
    currency: 'SEK',
    vat_treatment: 'standard_25',
    paid_amount: 0,
    remaining_amount: 1234.56,
    journal_entry_id: null,
    credited_invoice_id: null,
    credit_notes: [],
    customer: { name: 'Kund AB' },
    ...overrides,
  }
}

async function stage(invoiceRow: Record<string, unknown>, args: Record<string, unknown> = {}) {
  const queued = createQueuedMockSupabase()
  queued.enqueue({ data: invoiceRow })
  queued.enqueue({ data: { accounting_method: 'cash', entity_type: 'enskild_firma', ore_rounding: true } })
  queued.enqueue({ data: { bookkeeping_locked_through: null } }) // period status: company lock
  queued.enqueue({ data: { id: 'fp-1', is_closed: false, locked_at: null } }) // period status: fiscal period
  queued.enqueue({ data: { id: 'op-paid-1' } }) // pending_operations insert

  const result = await tool().execute(
    { invoice_id: INVOICE_ID, ...args },
    'company-1',
    'user-1',
    queued.supabase as never,
  )
  return { result, queued }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('gnubok_mark_invoice_as_paid staging', () => {
  it('defaults the payment date to the Swedish calendar day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-03-19T23:30:00Z'))

    const { queued } = await stage(invoice())

    const insert = queued.findCalls('pending_operations', 'insert')[0]?.[0] as {
      params: Record<string, unknown>
    }
    expect(insert.params.payment_date).toBe('2027-03-20')
  })

  it('refuses an invoice with a draft credit note', async () => {
    await expect(
      stage(invoice({ credit_notes: [{ id: 'cn-1', status: 'draft', creation_complete: true }] })),
    ).rejects.toThrow(/kreditfaktura/)
  })

  it('accepts an invoice whose credit note was cancelled', async () => {
    const { result } = await stage(
      invoice({ credit_notes: [{ id: 'cn-1', status: 'cancelled', creation_complete: true }] }),
    )

    expect((result as { staged: boolean }).staged).toBe(true)
  })

  it('refuses a credit note', async () => {
    await expect(stage(invoice({ credited_invoice_id: 'inv-0', total: -1234.56 }))).rejects.toThrow(
      /Kreditfakturor/,
    )
  })

  it('previews the rounded payment with the residual on 3740', async () => {
    const { queued } = await stage(invoice())

    const insert = queued.findCalls('pending_operations', 'insert')[0]?.[0] as {
      params: Record<string, unknown>
      preview_data: Record<string, unknown>
    }
    expect(insert.params).not.toHaveProperty('amount')
    expect(insert.preview_data).toMatchObject({ payment_amount: 1235, payment_kind: 'settle' })
    expect(insert.preview_data.lines).toEqual(
      expect.arrayContaining([expect.objectContaining({ account_number: '3740', credit_amount: 0.44 })]),
    )
  })

  it('stages a partial payment with the amount', async () => {
    const { queued } = await stage(invoice(), { amount: 500 })

    const insert = queued.findCalls('pending_operations', 'insert')[0]?.[0] as {
      title: string
      params: Record<string, unknown>
      preview_data: Record<string, unknown>
    }
    expect(insert.title).toMatch(/^Delbetald: /)
    expect(insert.params.amount).toBe(500)
    expect(insert.preview_data).toMatchObject({
      payment_amount: 500,
      payment_kind: 'partial',
      remaining_after_payment: 734.56,
    })
  })

  it('accepts a partially paid invoice', async () => {
    const { result } = await stage(
      invoice({ status: 'partially_paid', paid_amount: 500, remaining_amount: 734.56 }),
    )

    expect((result as { staged: boolean }).staged).toBe(true)
  })

  it('refuses an amount on a foreign-currency invoice', async () => {
    await expect(
      stage(invoice({ currency: 'EUR', exchange_rate: 11.2 }), { amount: 500 }),
    ).rejects.toThrow(/svenska kronor/)
  })

  it('refuses an amount that is not positive', async () => {
    await expect(stage(invoice(), { amount: 0 })).rejects.toThrow(/positive/)
  })

  it('describes the booking without the faktureringsmetod 15xx leg', async () => {
    const { result } = await stage(invoice())

    expect((result as { next?: { description?: string } }).next?.description).not.toMatch(/15xx/)
  })
})
