import { planCashInstalment, type CashInstalmentPlan } from '@/lib/bookkeeping/cash-instalment'
import {
  proposePaymentLines,
  resolveInvoicePaymentSourceType,
  type ProposePaymentLinesInput,
} from '@/lib/bookkeeping/propose-payment-lines'
import { getDisplayTotal } from '@/lib/invoices/rounding'
import { hasRotRutDeduction } from '@/lib/invoices/rot-rut-rules'
import { roundOre } from '@/lib/money'
import type { EntityType } from '@/types'

/**
 * The payment dialog's proposal without the dialog: the lines it pre-fills
 * for an amount, so a payment registered over MCP books exactly what the
 * dialog would. Without an amount the dialog's default applies: what is left
 * to pay, and while nothing is paid the PDF's rounded "Att betala".
 *
 * Foreign-currency and ROT/RUT invoices have no share rule and no amount
 * field in the dialog. They get no lines, so settleInvoicePayment books the
 * generated entry for the whole remaining amount, and an amount is refused.
 */

export type ProposalInvoice = ProposePaymentLinesInput['invoice'] & {
  paid_amount?: number | null
  remaining_amount?: number | null
  journal_entry_id?: string | null
  deduction_total?: number | null
}

export interface PaymentProposalLine {
  account_number: string
  debit_amount: number
  credit_amount: number
  line_description?: string
  dimensions?: Record<string, string>
}

export type PaymentProposal =
  | {
      ok: true
      /** Undefined for the invoices the dialog has no amount for. */
      lines: PaymentProposalLine[] | undefined
      /** The amount to settle, in the invoice currency. */
      paymentAmount: number
      plan: CashInstalmentPlan | null
    }
  | { ok: false; code: 'INVOICE_PAID_AMOUNT_UNSUPPORTED' | 'MATCH_AMOUNT_EXCEEDS_REMAINING' }

export function proposeInvoicePayment(input: {
  invoice: ProposalInvoice
  accountingMethod: string
  entityType: EntityType
  companyOreRounding?: boolean
  amount?: number
}): PaymentProposal {
  const { invoice } = input
  const method = input.accountingMethod === 'cash' ? 'cash' : 'accrual'
  const priorPaid = roundOre(invoice.paid_amount ?? 0)
  const remaining = roundOre(invoice.remaining_amount ?? invoice.total - priorPaid)

  if (invoice.currency !== 'SEK' || hasRotRutDeduction(invoice)) {
    if (input.amount !== undefined) return { ok: false, code: 'INVOICE_PAID_AMOUNT_UNSUPPORTED' }
    return { ok: true, lines: undefined, paymentAmount: remaining, plan: null }
  }

  const roundingDelta =
    priorPaid === 0
      ? getDisplayTotal(
          invoice,
          input.companyOreRounding === undefined ? undefined : { ore_rounding: input.companyOreRounding },
        ).roundingDelta
      : 0
  const amount = roundOre(input.amount ?? remaining + roundingDelta)
  const plan = planCashInstalment(
    { total: invoice.total, paid_amount: priorPaid, remaining_amount: remaining },
    amount,
  )

  // Only a payment booked under kontantmetoden can put an excess on 2420.
  const sourceType = resolveInvoicePaymentSourceType({
    invoiceAlreadyBooked: !!invoice.journal_entry_id,
    accountingMethod: method,
  })
  if (plan.kind === 'overpayment' && sourceType !== 'invoice_cash_payment') {
    return { ok: false, code: 'MATCH_AMOUNT_EXCEEDS_REMAINING' }
  }

  const lines = proposePaymentLines({
    invoice,
    accountingMethod: method,
    entityType: input.entityType,
    companyOreRounding: input.companyOreRounding,
    paymentAmount: amount,
    priorPaidAmount: priorPaid,
  })
    .filter((line) => line.account_number && (parseFloat(line.debit_amount) || parseFloat(line.credit_amount)))
    .map((line) => ({
      account_number: line.account_number,
      debit_amount: parseFloat(line.debit_amount) || 0,
      credit_amount: parseFloat(line.credit_amount) || 0,
      line_description: line.line_description || undefined,
      dimensions:
        line.dimensions && Object.keys(line.dimensions).length > 0 ? line.dimensions : undefined,
    }))

  return {
    ok: true,
    lines,
    paymentAmount: roundOre(lines.reduce((sum, line) => sum + line.debit_amount, 0)),
    plan,
  }
}
