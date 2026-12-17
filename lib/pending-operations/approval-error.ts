import type { PendingOperation } from '@/types'

/**
 * The error of an approval that failed. The dispatcher lands a refused or
 * throwing executor in 'rejected' with the error in result_data, so without
 * this the row reads as rejected by the user. Expired, swept and
 * user-rejected rows give null.
 */
export function approvalError(op: Pick<PendingOperation, 'status' | 'result_data'>): string | null {
  if (op.status !== 'rejected') return null
  const rd = op.result_data as { error?: unknown; auto_rejected?: boolean; reason?: unknown } | null
  if (typeof rd?.error === 'string') return rd.error
  if (
    rd?.auto_rejected === true &&
    typeof rd.reason === 'string' &&
    rd.reason !== 'expired' &&
    rd.reason !== 'stuck_committing'
  ) {
    return rd.reason
  }
  return null
}
