import { describe, it, expect, vi, beforeEach } from 'vitest'
import { eventBus } from '@/lib/events/bus'
import { createQueuedMockSupabase } from '@/tests/helpers'
import type { PendingOperation } from '@/types'
import { commitPendingOperation } from '../commit'

function makePendingOp(params: Record<string, unknown>): PendingOperation {
  return {
    id: 'op-1',
    user_id: 'user-1',
    company_id: 'company-1',
    operation_type: 'credit_supplier_invoice',
    status: 'pending',
    title: 'test',
    params,
    preview_data: {},
    result_data: null,
    actor_type: 'user',
    actor_id: null,
    actor_label: null,
    risk_level: 'high',
    created_at: '2027-03-01T00:00:00Z',
    resolved_at: null,
    updated_at: '2027-03-01T00:00:00Z',
  } as PendingOperation
}

beforeEach(() => {
  vi.clearAllMocks()
  eventBus.clear()
})

describe('commitPendingOperation: credit_supplier_invoice', () => {
  it('refuses a part-paid, never-booked invoice under kontantmetoden, like the web', async () => {
    const { supabase, enqueue, findCalls } = createQueuedMockSupabase()
    enqueue({ data: { id: 'op-1' }, error: null }) // CAS claim
    enqueue({
      data: {
        id: 'si-1',
        supplier_invoice_number: 'L-100',
        status: 'partially_paid',
        registration_journal_entry_id: null,
        total: 1250,
        paid_amount: 500,
        remaining_amount: 750,
      },
      error: null,
    }) // supplier invoice fetch
    enqueue({ data: { accounting_method: 'cash' }, error: null }) // settings
    enqueue({ data: null, error: null }) // dispatcher pending_operations update

    const result = await commitPendingOperation(supabase as never, 'user-1', 'company-1', makePendingOp({
      supplier_invoice_id: 'si-1',
    }))

    expect(result).toMatchObject({ status: 'rejected', http_status: 409 })
    expect(result.error).toMatch(/delbetald leverantörsfaktura/)
    expect(findCalls('supplier_invoices', 'insert')).toEqual([])
  })
})
