CREATE TABLE IF NOT EXISTS public.portal_data (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  portal_id text NOT NULL,
  store text NOT NULL,
  record_id text NOT NULL,
  payload jsonb NOT NULL,
  updated_at bigint NOT NULL,
  deleted boolean NOT NULL DEFAULT false,
  server_updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (portal_id, store, record_id)
);

CREATE INDEX IF NOT EXISTS portal_data_lookup_idx
  ON public.portal_data (portal_id, store, updated_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.portal_data TO anon, authenticated;
GRANT ALL ON public.portal_data TO service_role;

ALTER TABLE public.portal_data ENABLE ROW LEVEL SECURITY;

CREATE POLICY "portal_data_read_all"   ON public.portal_data FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "portal_data_insert_all" ON public.portal_data FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "portal_data_update_all" ON public.portal_data FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "portal_data_delete_all" ON public.portal_data FOR DELETE TO anon, authenticated USING (true);

CREATE TABLE IF NOT EXISTS public.portal_passwords (
  portal_id text PRIMARY KEY,
  password text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.portal_passwords TO anon, authenticated;
GRANT ALL ON public.portal_passwords TO service_role;
ALTER TABLE public.portal_passwords ENABLE ROW LEVEL SECURITY;
CREATE POLICY "pp_read"   ON public.portal_passwords FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "pp_insert" ON public.portal_passwords FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "pp_update" ON public.portal_passwords FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);