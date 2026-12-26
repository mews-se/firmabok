/**
 * Integration tests for generateNEDeclaration against a CLOSED fiscal year.
 *
 * R1-R11 are an income statement. The resultatavslut zeroes every P&L account
 * at year-end, and NE-bilaga is always filed after bokslut, so a raw journal
 * scan reported an empty näringsverksamhet. The old test file only exercised
 * the mapping table.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/reports/trial-balance', () => ({
  generateTrialBalance: vi.fn(),
}))

import { generateNEDeclaration } from '../ne-engine'
import { generateTrialBalance } from '@/lib/reports/trial-balance'
import type { TrialBalanceRow } from '@/types'

const COMPANY_ID = 'company-1'
const PERIOD_ID = 'period-1'

function row(accountNumber: string, accountName: string, balance: number): TrialBalanceRow {
  const debit = balance > 0 ? balance : 0
  const credit = balance < 0 ? -balance : 0
  return {
    account_number: accountNumber,
    account_name: accountName,
    account_class: Number(accountNumber[0]),
    opening_debit: 0,
    opening_credit: 0,
    period_debit: debit,
    period_credit: credit,
    closing_debit: debit,
    closing_credit: credit,
  }
}

/** Pre-closing books: revenue 400 000, costs 150 000, result 250 000. */
const PRE_CLOSING_ROWS: TrialBalanceRow[] = [
  row('1930', 'Företagskonto', 250_000),
  row('3001', 'Försäljning', -400_000),
  row('5010', 'Lokalhyra', 120_000),
  row('6110', 'Kontorsmateriel', 30_000),
]

interface RevenueAccount {
  account_number: string
  default_vat_rate: number | string | null
}

function makeSupabase(
  revenueAccounts: { data: RevenueAccount[] | null; error: { message: string } | null } = { data: [], error: null },
) {
  return {
    from: (table: string) => {
      if (table === 'fiscal_periods') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: async () => ({
                  data: {
                    id: PERIOD_ID,
                    name: 'Räkenskapsår 2025',
                    period_start: '2025-01-01',
                    period_end: '2025-12-31',
                    is_closed: true,
                    closing_entry_id: 'closing-entry-1',
                  },
                  error: null,
                }),
              }),
            }),
          }),
        }
      }
      if (table === 'company_settings') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  company_name: 'Testfirman',
                  org_number: '199001010000',
                  entity_type: 'enskild_firma',
                  address_line1: 'Testgatan 1',
                  postal_code: '11122',
                  city: 'Stockholm',
                  email: 'test@example.com',
                },
                error: null,
              }),
            }),
          }),
        }
      }
      if (table === 'chart_of_accounts') {
        const query = {
          select: () => query,
          eq: () => query,
          order: () => query,
          range: async () => revenueAccounts,
        }
        return query
      }
      throw new Error(`unexpected table ${table}`)
    },
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(generateTrialBalance).mockResolvedValue({
    rows: PRE_CLOSING_ROWS,
    totalDebit: 0,
    totalCredit: 0,
    isBalanced: true,
  })
})

describe('generateNEDeclaration: closed fiscal year', () => {
  it('requests the pre-closing trial balance', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await generateNEDeclaration(makeSupabase() as any, COMPANY_ID, PERIOD_ID)

    expect(vi.mocked(generateTrialBalance)).toHaveBeenCalledWith(
      expect.anything(),
      COMPANY_ID,
      PERIOD_ID,
      { closingEntry: 'exclude-final' },
    )
  })

  it('reports the year the resultatavslut would have zeroed', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await generateNEDeclaration(makeSupabase() as any, COMPANY_ID, PERIOD_ID)

    expect(result.rutor.R1).toBe(400_000)
    expect(result.rutor.R6).toBe(150_000)
    expect(result.rutor.R11).toBe(250_000)
    expect(result.warnings.some((w) => w.includes('Inga bokförda intäkter'))).toBe(false)
  })
})

describe('generateNEDeclaration: R11 is the booked result', () => {
  it('keeps 36xx, 6991-6999, 79xx and a currency loss in R1-R10', async () => {
    vi.mocked(generateTrialBalance).mockResolvedValue({
      rows: [
        row('1930', 'Företagskonto', 276_167.2),
        row('3001', 'Försäljning', -400_000),
        row('3600', 'Rörelsens sidointäkter', -2_000),
        row('5010', 'Lokalhyra', 120_000),
        row('6991', 'Övriga externa kostnader, avdragsgilla', 1_500),
        row('6992', 'Övriga externa kostnader, ej avdragsgilla', 1_082.8),
        row('7970', 'Förlust vid avyttring av anläggningstillgångar', 3_000),
        row('8330', 'Valutakursdifferenser på kortfristiga fordringar', 250),
      ],
      totalDebit: 0,
      totalCredit: 0,
      isBalanced: true,
    })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await generateNEDeclaration(makeSupabase() as any, COMPANY_ID, PERIOD_ID)

    expect(result.rutor.R1).toBe(402_000)
    expect(result.rutor.R4).toBe(0)
    expect(result.rutor.R6).toBe(122_583)
    expect(result.rutor.R8).toBe(3_250)
    expect(result.rutor.R11).toBe(276_167)
    expect(result.breakdown.R6.accounts.map((a) => a.accountNumber)).toEqual(['5010', '6991', '6992'])
    expect(result.warnings.some((w) => w.startsWith('Konto '))).toBe(false)
  })
})

describe('generateNEDeclaration: R1 and R2', () => {
  beforeEach(() => {
    vi.mocked(generateTrialBalance).mockResolvedValue({
      rows: [
        row('3001', 'Försäljning', -400_000),
        row('3004', 'Försäljning inom Sverige, momsfri', -50_000),
        row('3740', 'Öres- och kronutjämning', -3),
        row('3911', 'Hyresintäkter', -12_000),
        row('3990', 'Övriga ersättningar', -8_000),
      ],
      totalDebit: 0,
      totalCredit: 0,
      isBalanced: true,
    })
  })

  it('puts momsfri försäljning on 3004 in R2', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await generateNEDeclaration(makeSupabase() as any, COMPANY_ID, PERIOD_ID)

    expect(result.rutor.R1).toBe(400_003)
    expect(result.rutor.R2).toBe(70_000)
    expect(result.rutor.R11).toBe(470_003)
    expect(result.breakdown.R2.accounts.map((a) => a.accountNumber)).toEqual(['3004', '3911', '3990'])
  })

  it('moves an account with a momssats to R1 and lets 0 % and no sats follow the number', async () => {
    const supabase = makeSupabase({
      data: [
        { account_number: '3001', default_vat_rate: 0.25 },
        { account_number: '3004', default_vat_rate: null },
        // 0 % is also export and omvänd moms, so it does not say momsfri
        { account_number: '3740', default_vat_rate: 0 },
        { account_number: '3911', default_vat_rate: '0.25' },
        { account_number: '3990', default_vat_rate: 0 },
      ],
      error: null,
    })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await generateNEDeclaration(supabase as any, COMPANY_ID, PERIOD_ID)

    expect(result.rutor.R1).toBe(412_003)
    expect(result.rutor.R2).toBe(58_000)
    expect(result.rutor.R11).toBe(470_003)
    expect(result.breakdown.R1.accounts.map((a) => a.accountNumber)).toEqual(['3001', '3740', '3911'])
  })

  it('fails instead of guessing when the accounts cannot be read', async () => {
    const supabase = makeSupabase({ data: null, error: { message: 'connection lost' } })

    await expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      generateNEDeclaration(supabase as any, COMPANY_ID, PERIOD_ID),
    ).rejects.toThrow('connection lost')
  })
})

describe('generateNEDeclaration: R12-R14', () => {
  function mockRows(extra: TrialBalanceRow[]) {
    vi.mocked(generateTrialBalance).mockResolvedValue({
      rows: [...PRE_CLOSING_ROWS, ...extra],
      totalDebit: 0,
      totalCredit: 0,
      isBalanced: true,
    })
  }

  it('adds back ej avdragsgilla costs in R13 and keeps them in R6 and R8', async () => {
    mockRows([
      row('6072', 'Representation, ej avdragsgill', 1_250),
      row('6992', 'Övriga externa kostnader, ej avdragsgilla', 1_082.8),
      row('8423', 'Räntekostnader för skatter och avgifter', 300),
    ])

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await generateNEDeclaration(makeSupabase() as any, COMPANY_ID, PERIOD_ID)

    expect(result.rutor.R6).toBe(152_333)
    expect(result.rutor.R8).toBe(300)
    expect(result.rutor.R11).toBe(247_367)
    expect(result.rutor.R12).toBe(247_367)
    expect(result.rutor.R13).toBe(2_633)
    expect(result.breakdown.R13.accounts.map((a) => a.accountNumber)).toEqual(['6072', '6992', '8423'])
  })

  it('leaves R13 empty without ej avdragsgilla accounts', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await generateNEDeclaration(makeSupabase() as any, COMPANY_ID, PERIOD_ID)

    expect(result.rutor.R12).toBe(250_000)
    expect(result.rutor.R13).toBe(0)
  })

  it('takes skattefria ränteintäkter out in R14 and keeps them in R4', async () => {
    mockRows([row('8314', 'Skattefria ränteintäkter', -42.4)])

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await generateNEDeclaration(makeSupabase() as any, COMPANY_ID, PERIOD_ID)

    expect(result.rutor.R4).toBe(42)
    expect(result.rutor.R14).toBe(42)
    expect(result.breakdown.R14.accounts).toEqual([
      { accountNumber: '8314', accountName: 'Skattefria ränteintäkter', amount: 42 },
    ])
  })

  it('never puts a negative amount in R13', async () => {
    mockRows([row('6992', 'Övriga externa kostnader, ej avdragsgilla', -500)])

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await generateNEDeclaration(makeSupabase() as any, COMPANY_ID, PERIOD_ID)

    expect(result.rutor.R13).toBe(0)
    expect(result.warnings.some((w) => w.includes('R13'))).toBe(true)
  })
})

describe('generateNEDeclaration: accounts outside every ruta', () => {
  it('warns about a result account no ruta takes instead of dropping it silently', async () => {
    vi.mocked(generateTrialBalance).mockResolvedValue({
      rows: [...PRE_CLOSING_ROWS, row('8820', 'Mottagna koncernbidrag', -1_000)],
      totalDebit: 0,
      totalCredit: 0,
      isBalanced: true,
    })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await generateNEDeclaration(makeSupabase() as any, COMPANY_ID, PERIOD_ID)

    expect(result.rutor.R11).toBe(250_000)
    const warning = result.warnings.find((w) => w.startsWith('Konto 8820'))
    expect(warning).toContain('Mottagna koncernbidrag')
    expect(warning).toContain('kredit')
  })

  it('leaves balance sheet accounts out of the warning', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await generateNEDeclaration(makeSupabase() as any, COMPANY_ID, PERIOD_ID)

    expect(result.warnings.some((w) => w.startsWith('Konto '))).toBe(false)
  })
})
