
-- Broadcast messages from admin to portals (or all portals when portal_id IS NULL)
CREATE TABLE IF NOT EXISTS public.portal_messages (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  portal_id TEXT,
  body TEXT NOT NULL,
  tone TEXT NOT NULL DEFAULT 'info',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.portal_messages TO anon, authenticated;
GRANT ALL ON public.portal_messages TO service_role;

ALTER TABLE public.portal_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY pm_read ON public.portal_messages FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY pm_insert ON public.portal_messages FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY pm_update ON public.portal_messages FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY pm_delete ON public.portal_messages FOR DELETE TO anon, authenticated USING (true);

-- Ensure realtime is enabled for the sync + messages tables
ALTER TABLE public.portal_data REPLICA IDENTITY FULL;
ALTER TABLE public.portal_passwords REPLICA IDENTITY FULL;
ALTER TABLE public.portal_messages REPLICA IDENTITY FULL;

DO $$
BEGIN
  BEGIN EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.portal_data'; EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.portal_passwords'; EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.portal_messages'; EXCEPTION WHEN duplicate_object THEN NULL; END;
END $$;
