import { describe, it, expect } from 'vitest'
import { makeInvoice } from '@/tests/helpers'
import { proposePaymentLines } from '@/lib/bookkeeping/propose-payment-lines'
import { proposeInvoicePayment, type PaymentProposalLine } from '../payment-proposal'

// 1 234,56 kr: the PDF shows "Att betala 1 235", so a full payment rounds up by 0,44.
function oreInvoice(overrides: Record<string, unknown> = {}) {
  return makeInvoice({
    status: 'sent',
    subtotal: 987.65,
    vat_amount: 246.91,
    total: 1234.56,
    remaining_amount: 1234.56,
    paid_amount: 0,
    journal_entry_id: null,
    ...overrides,
  })
}

function amountOn(lines: PaymentProposalLine[] | undefined, account: string, side: 'debit' | 'credit') {
  const line = lines?.find((l) => l.account_number === account)
  return line ? (side === 'debit' ? line.debit_amount : line.credit_amount) : undefined
}

function balances(lines: PaymentProposalLine[] | undefined) {
  const debit = (lines ?? []).reduce((sum, l) => sum + l.debit_amount, 0)
  const credit = (lines ?? []).reduce((sum, l) => sum + l.credit_amount, 0)
  return Math.round((debit - credit) * 100) === 0
}

const cash = { accountingMethod: 'cash', entityType: 'enskild_firma' as const }
const accrual = { accountingMethod: 'accrual', entityType: 'enskild_firma' as const }

describe('proposeInvoicePayment', () => {
  it('settles an unpaid invoice at the rounded Att betala with the residual on 3740', () => {
    const proposal = proposeInvoicePayment({ ...cash, invoice: oreInvoice() })

    expect(proposal.ok).toBe(true)
    if (!proposal.ok) return
    expect(amountOn(proposal.lines, '1930', 'debit')).toBe(1235)
    expect(amountOn(proposal.lines, '3001', 'credit')).toBe(987.65)
    expect(amountOn(proposal.lines, '2611', 'credit')).toBe(246.91)
    expect(amountOn(proposal.lines, '3740', 'credit')).toBe(0.44)
    expect(balances(proposal.lines)).toBe(true)
    expect(proposal.paymentAmount).toBe(1235)
    expect(proposal.plan?.kind).toBe('settle')
  })

  it('proposes the lines the payment dialog pre-fills', () => {
    const invoice = oreInvoice()
    const proposal = proposeInvoicePayment({ ...cash, invoice })
    const dialog = proposePaymentLines({
      invoice,
      accountingMethod: 'cash',
      entityType: 'enskild_firma',
      paymentAmount: 1235,
      priorPaidAmount: 0,
    })

    expect(proposal.ok && proposal.lines).toEqual(
      dialog.map((line) => ({
        account_number: line.account_number,
        debit_amount: parseFloat(line.debit_amount) || 0,
        credit_amount: parseFloat(line.credit_amount) || 0,
        line_description: line.line_description || undefined,
        dimensions: undefined,
      })),
    )
  })

  it('books the exact total when the company has öresavrundning off', () => {
    const proposal = proposeInvoicePayment({ ...cash, invoice: oreInvoice(), companyOreRounding: false })

    expect(proposal.ok && amountOn(proposal.lines, '1930', 'debit')).toBe(1234.56)
    expect(proposal.ok && amountOn(proposal.lines, '3740', 'credit')).toBeUndefined()
  })

  it('books a partial payment as its share of revenue and moms under kontantmetoden', () => {
    const proposal = proposeInvoicePayment({ ...cash, invoice: oreInvoice(), amount: 500 })

    expect(proposal.ok).toBe(true)
    if (!proposal.ok) return
    expect(proposal.plan).toMatchObject({ kind: 'partial', newPaid: 500, newRemaining: 734.56 })
    expect(amountOn(proposal.lines, '1930', 'debit')).toBe(500)
    expect(amountOn(proposal.lines, '3740', 'credit')).toBeUndefined()
    expect(balances(proposal.lines)).toBe(true)
    expect(proposal.paymentAmount).toBe(500)
  })

  it('settles the exact rest after a partial payment, without rounding', () => {
    const proposal = proposeInvoicePayment({
      ...cash,
      invoice: oreInvoice({ status: 'partially_paid', paid_amount: 500, remaining_amount: 734.56 }),
    })

    expect(proposal.ok).toBe(true)
    if (!proposal.ok) return
    expect(proposal.plan).toMatchObject({ kind: 'settle', newRemaining: 0 })
    expect(amountOn(proposal.lines, '1930', 'debit')).toBe(734.56)
    expect(balances(proposal.lines)).toBe(true)
  })

  it('books an overpayment on 2420 under kontantmetoden', () => {
    const proposal = proposeInvoicePayment({ ...cash, invoice: oreInvoice(), amount: 1300 })

    expect(proposal.ok).toBe(true)
    if (!proposal.ok) return
    expect(proposal.plan?.kind).toBe('overpayment')
    expect(amountOn(proposal.lines, '2420', 'credit')).toBe(65.44)
    expect(balances(proposal.lines)).toBe(true)
  })

  it('refuses an overpayment of an invoice booked at sending', () => {
    const proposal = proposeInvoicePayment({
      ...accrual,
      invoice: oreInvoice({ journal_entry_id: 'je-issue' }),
      amount: 1300,
    })

    expect(proposal).toEqual({ ok: false, code: 'MATCH_AMOUNT_EXCEEDS_REMAINING' })
  })

  it('clears 1510 with a partial payment under faktureringsmetoden', () => {
    const proposal = proposeInvoicePayment({
      ...accrual,
      invoice: oreInvoice({ journal_entry_id: 'je-issue' }),
      amount: 500,
    })

    expect(proposal.ok).toBe(true)
    if (!proposal.ok) return
    expect(amountOn(proposal.lines, '1930', 'debit')).toBe(500)
    expect(amountOn(proposal.lines, '1510', 'credit')).toBe(500)
    expect(proposal.plan?.kind).toBe('partial')
  })

  it('leaves a foreign-currency invoice to the generated entry', () => {
    const invoice = oreInvoice({ currency: 'EUR', exchange_rate: 11.2 })

    expect(proposeInvoicePayment({ ...cash, invoice })).toEqual({
      ok: true,
      lines: undefined,
      paymentAmount: 1234.56,
      plan: null,
    })
    expect(proposeInvoicePayment({ ...cash, invoice, amount: 500 })).toEqual({
      ok: false,
      code: 'INVOICE_PAID_AMOUNT_UNSUPPORTED',
    })
  })

  it('refuses an amount on an invoice with a ROT/RUT deduction', () => {
    const invoice = { ...oreInvoice(), deduction_total: 300 }

    expect(proposeInvoicePayment({ ...cash, invoice, amount: 500 })).toEqual({
      ok: false,
      code: 'INVOICE_PAID_AMOUNT_UNSUPPORTED',
    })
  })
})
