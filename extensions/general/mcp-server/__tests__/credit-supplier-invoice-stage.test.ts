import { describe, expect, it } from 'vitest'
import { createQueuedMockSupabase } from '@/tests/helpers'
import { tools } from '../server'

const SUPPLIER_INVOICE_ID = '55555555-5555-4555-8555-555555555555'
const tool = () => tools.find((candidate) => candidate.name === 'gnubok_credit_supplier_invoice')!

function partlyPaid(overrides: Record<string, unknown> = {}) {
  return {
    id: SUPPLIER_INVOICE_ID,
    supplier_invoice_number: 'L-100',
    total: 1250,
    currency: 'SEK',
    status: 'partially_paid',
    registration_journal_entry_id: null,
    supplier: { name: 'Leverantör AB' },
    ...overrides,
  }
}

async function stage(row: Record<string, unknown>, accountingMethod: string) {
  const { supabase, enqueue } = createQueuedMockSupabase()
  enqueue({ data: row })
  enqueue({ data: { accounting_method: accountingMethod } })
  enqueue({ data: { id: 'op-credit-1' } })
  return tool().execute({ supplier_invoice_id: SUPPLIER_INVOICE_ID }, 'company-1', 'user-1', supabase as never)
}

describe('gnubok_credit_supplier_invoice staging', () => {
  it('refuses a part-paid, never-booked invoice under kontantmetoden', async () => {
    await expect(stage(partlyPaid(), 'cash')).rejects.toThrow(/delbetald leverantörsfaktura/)
  })

  it('stages it under faktureringsmetoden', async () => {
    const result = (await stage(partlyPaid(), 'accrual')) as { staged: boolean }

    expect(result.staged).toBe(true)
  })
})
