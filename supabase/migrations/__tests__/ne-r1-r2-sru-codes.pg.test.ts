import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { insertAuthUser, insertCompany } from '@/tests/pg/fixtures'
import { getPool } from '@/tests/pg/setup'

const MIGRATION_SQL = readFileSync(
  join(process.cwd(), 'supabase/migrations/20261226190000_ne_r1_r2_sru_codes.sql'),
  'utf8',
)

async function migrate(codes: Record<string, string | null>): Promise<Record<string, string | null>> {
  const pool = getPool()
  const userId = await insertAuthUser()
  const companyId = await insertCompany({ createdBy: userId, entityType: 'enskild_firma' })
  for (const [account, code] of Object.entries(codes)) {
    await pool.query(
      `INSERT INTO public.chart_of_accounts
         (user_id, company_id, account_number, account_name, account_class,
          account_group, account_type, normal_balance, sru_code)
       VALUES ($1, $2, $3, $4, 3, $5, 'revenue', 'credit', $6)`,
      [userId, companyId, account, `Testkonto ${account}`, account.substring(0, 2), code],
    )
  }

  await pool.query(MIGRATION_SQL)

  const { rows } = await pool.query<{ account_number: string; sru_code: string | null }>(
    `SELECT account_number, sru_code FROM public.chart_of_accounts
      WHERE company_id = $1 ORDER BY account_number`,
    [companyId],
  )
  return Object.fromEntries(rows.map((r) => [r.account_number, r.sru_code]))
}

describe('20261226190000: SRU codes follow the NE split between R1 and R2', () => {
  it('moves the four accounts and leaves the rest of class 3', async () => {
    expect(
      await migrate({
        '3001': '7400', '3004': '7400', '3100': '7401', '3404': '7400',
        '3911': '7401', '3913': '7401', '3914': '7401', '3990': '7401',
      }),
    ).toEqual({
      '3001': '7400', '3004': '7401', '3100': '7401', '3404': '7401',
      '3911': '7401', '3913': '7400', '3914': '7400', '3990': '7401',
    })
  })

  it('keeps a cleared code and one entered by hand', async () => {
    const codes = { '3004': null, '3404': '7403', '3913': null, '3914': '7403' }
    expect(await migrate(codes)).toEqual(codes)
  })
})
