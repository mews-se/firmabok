-- 20261019200000 gave every account in 3000-3799 except 3100 the SRU code for
-- NE R1 (7400) and every account in 39xx the one for R2 (7401). Four BAS
-- accounts say the opposite in their name: 3004 Försäljning inom Sverige,
-- momsfri and 3404 Egna uttag, momsfria belong in R2, and 3913 and 3914,
-- momspliktiga hyresintäkter, in R1. The NE engine and
-- lib/bookkeeping/bas-data/sru-mapping.ts now split them that way.
--
-- Only the code that migration (or an account added since) generated is
-- moved. Any other code, or none, is the user's own choice and stays.
-- seed_chart_of_accounts creates none of the four accounts.

UPDATE public.chart_of_accounts
SET sru_code = '7401', updated_at = now()
WHERE account_number IN ('3004', '3404') AND sru_code = '7400';

UPDATE public.chart_of_accounts
SET sru_code = '7400', updated_at = now()
WHERE account_number IN ('3913', '3914') AND sru_code = '7401';
