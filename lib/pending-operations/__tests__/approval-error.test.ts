import { describe, it, expect } from 'vitest'
import { approvalError } from '../approval-error'

describe('approvalError', () => {
  it('returns the error an executor refused with', () => {
    expect(
      approvalError({ status: 'rejected', result_data: { error: 'Betalningen kunde inte bokföras', http_status: 422 } }),
    ).toBe('Betalningen kunde inte bokföras')
  })

  it('returns the reason of an automatic rejection at approval', () => {
    expect(
      approvalError({ status: 'rejected', result_data: { auto_rejected: true, reason: 'Fakturan har redan krediterats' } }),
    ).toBe('Fakturan har redan krediterats')
  })

  it('returns null for an operation the user rejected', () => {
    expect(approvalError({ status: 'rejected', result_data: null })).toBeNull()
    expect(
      approvalError({ status: 'rejected', result_data: { rejected_by: 'user-1', rejected_via: 'user', reason: 'fel konto' } }),
    ).toBeNull()
  })

  it('returns null for expired and swept operations', () => {
    expect(approvalError({ status: 'rejected', result_data: { auto_rejected: true, reason: 'expired' } })).toBeNull()
    expect(
      approvalError({ status: 'rejected', result_data: { auto_rejected: true, reason: 'stuck_committing' } }),
    ).toBeNull()
  })

  it('returns null for anything not rejected', () => {
    expect(approvalError({ status: 'committed', result_data: { error: 'x' } })).toBeNull()
  })
})
