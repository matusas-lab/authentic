-- Milestone 3 (M3-1): Pre-M3 Supabase Schema & Seed Alignment
-- 1. Convert public.failed_parses.id from bigint to client-mintable uuid
ALTER TABLE public.failed_parses DROP CONSTRAINT IF EXISTS failed_parses_pkey;
ALTER TABLE public.failed_parses
  ALTER COLUMN id DROP IDENTITY IF EXISTS,
  ALTER COLUMN id TYPE uuid USING gen_random_uuid(),
  ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.failed_parses ADD PRIMARY KEY (id);

-- 2. Normalize transactions(business_id, reference) unique index to Totals idx_* naming
DROP INDEX IF EXISTS public.uq_transactions_business_reference;
DROP INDEX IF EXISTS public.idx_transactions_business_reference;
CREATE UNIQUE INDEX idx_transactions_business_reference
  ON public.transactions USING btree (business_id, reference)
  WHERE (reference IS NOT NULL);

-- 3. Seed Cash Wallet (id = 100) and remaining Ethiopian Banks from all_banks_from_assets.ts
INSERT INTO public.banks (id, code, name, short_name, sender_ids, logo_url, mask_pattern, uniform_masking, sim_based, colors, is_active)
VALUES
  (100, 'CASH', 'Cash', 'Cash', '[]', 'assets/images/cash.png', 0, false, false, '["#0f766e","#14b8a6"]', true)
ON CONFLICT (id) DO UPDATE SET
  code = EXCLUDED.code,
  name = EXCLUDED.name,
  short_name = EXCLUDED.short_name,
  sender_ids = EXCLUDED.sender_ids,
  logo_url = EXCLUDED.logo_url,
  mask_pattern = EXCLUDED.mask_pattern,
  uniform_masking = EXCLUDED.uniform_masking,
  sim_based = EXCLUDED.sim_based,
  colors = EXCLUDED.colors,
  is_active = true,
  updated_at = now();

INSERT INTO public.banks (id, code, name, short_name, sender_ids, logo_url, mask_pattern, uniform_masking, sim_based, is_active)
VALUES
  (1, 'CBE', 'Commercial Bank Of Ethiopia', 'CBE', '["CBE"]', 'assets/images/cbe.png', 4, true, false, true),
  (2, 'AWASH', 'Awash Bank', 'Awash', '["Awash","Awash Bank","AwashBank"]', 'assets/images/awash.png', 4, true, false, true),
  (3, 'BOA', 'Bank Of Abyssinia', 'BOA', '["BOA"]', 'assets/images/boa.png', 4, true, false, true),
  (4, 'DASHEN', 'Dashen Bank', 'Dashen', '["Dashen","DashenBank","Dashen Bank","DB SuperApp"]', 'assets/images/dashen.png', 4, true, false, true),
  (5, 'ZEMEN', 'Zemen Bank', 'Zemen', '["Zemen","Zemen Bank"]', 'assets/images/zemen.png', 4, true, false, true),
  (6, 'TELEBIRR', 'Telebirr', 'Telebirr', '["telebirr","Telebirr","127"]', 'assets/images/telebirr.png', 4, false, true, true),
  (7, 'NIB', 'Nib Bank', 'NIB', '["NIB"]', 'assets/images/nib.png', 4, true, false, true),
  (8, 'MPESA', 'M Pesa', 'MPESA', '["MPESA","M-Pesa","Mpesa"]', 'assets/images/mpesa.png', 0, false, true, true),
  (9, 'AMHARA', 'Amhara Bank', 'Aba', '["Amhara Bank","Amhara","AmharaBank"]', 'assets/images/amhara.png', 3, true, false, true),
  (10, 'AHADU', 'Ahadu Bank', 'Ahadu', '["Ahadu","Ahadu Bank"]', 'assets/images/ahadu.png', 4, true, false, true),
  (11, 'ADDIS', 'Addis International Bank', 'Addis', '["Addis"]', 'assets/images/addis.png', 4, true, false, true),
  (12, 'BERHAN', 'Berhan Bank', 'Berhan', '["Berhan","Berhan Bank"]', 'assets/images/berhan.png', 4, true, false, true),
  (13, 'BUNNA', 'Bunna Bank', 'Bunna', '["Bunna","Bunna Bank"]', 'assets/images/bunna.png', 4, true, false, true),
  (14, 'CBO', 'Cooperative Bank of Oromia', 'CBO', '["CBO","Coop","COOP","COOPayEBIRR"]', 'assets/images/coop.png', 4, true, false, true),
  (15, 'ENAT', 'Enat Bank', 'Enat', '["Enat"]', 'assets/images/enat.png', 4, true, false, true),
  (16, 'GADAA', 'Gadaa Bank', 'Gadaa', '["Gadaa"]', 'assets/images/gadaa.png', 4, true, false, true),
  (17, 'GLOBAL', 'Global Bank', 'Global', '["Global"]', 'assets/images/global.png', 4, true, false, true),
  (18, 'GOH', 'Goh Betoch Bank', 'Goh', '["Goh"]', 'assets/images/goh.png', 4, true, false, true),
  (19, 'HIBRET', 'Hibret Bank', 'Hibret', '["Hibret","Hibret Bank","HibretBank"]', 'assets/images/hibret.png', 4, true, false, true),
  (20, 'HIJRA', 'Hijra Bank', 'Hijra', '["Hijra"]', 'assets/images/hijra.png', 4, true, false, true),
  (21, 'LION', 'Lion International Bank', 'Lion', '["Lion"]', 'assets/images/lion.png', 4, true, false, true),
  (22, 'M_PESA', 'M-Pesa', 'M-Pesa', '["M-Pesa","Mpesa"]', 'assets/images/mpesa.png', 4, false, false, true),
  (24, 'OROMIA', 'Oromia Bank', 'Oromia', '["Oromia","OIB","Oromia Bank"]', 'assets/images/oromia.png', 4, true, false, true),
  (25, 'RAMMIS', 'Rammis Bank', 'Rammis', '["Rammis"]', 'assets/images/rammis.png', 4, true, false, true),
  (26, 'RAYS', 'Rays Microfinance', 'Rays', '["Rays"]', 'assets/images/rays.png', 4, true, false, true),
  (27, 'SIDAMA', 'Sidama Bank', 'Sidama', '["Sidama"]', 'assets/images/sidama.png', 4, true, false, true),
  (28, 'SIINQEE', 'Siinqee Bank', 'Siinqee', '["Siinqee"]', 'assets/images/siinqee.png', 4, true, false, true),
  (29, 'SIKET', 'Siket Microfinance', 'Siket', '["Siket"]', 'assets/images/siket.png', 4, true, false, true),
  (30, 'TSEDEY', 'Tsedey Bank', 'Tsedey', '["Tsedey","Tsedey Bank"]', 'assets/images/tsedey.png', 4, true, false, true),
  (31, 'TSEHAY', 'Tsehay Bank', 'Tsehay', '["Tsehay"]', 'assets/images/tsehay.png', 4, true, false, true),
  (32, 'VISION', 'Vision Fund', 'Vision', '["Vision"]', 'assets/images/vision.png', 4, true, false, true),
  (33, 'WEGAGEN', 'Wegagen Bank', 'Wegagen', '["Wegagen","Wegagen Bank","WegagenBank"]', 'assets/images/wegagen.png', 4, true, false, true),
  (34, 'ZAMZAM', 'Zamzam Bank', 'Zamzam', '["Zamzam"]', 'assets/images/zamzam.png', 4, true, false, true),
  (36, 'APOLLO', 'Apollo', 'Apollo', '["Apollo","apollo"]', 'assets/images/apollo.png', 2, true, false, true),
  (37, 'CBE_BIRR', 'CBE Birr', 'CBE Birr', '["CBEBirr","CBE Birr"]', 'assets/images/cbe_birr.png', 0, false, true, true)
ON CONFLICT (id) DO NOTHING;
