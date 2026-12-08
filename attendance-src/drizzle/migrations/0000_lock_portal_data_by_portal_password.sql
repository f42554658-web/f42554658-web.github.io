DROP POLICY IF EXISTS portal_data_open ON public.portal_data;
DROP POLICY IF EXISTS portal_messages_open ON public.portal_messages;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.portal_data TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.portal_messages TO anon, authenticated;
GRANT ALL ON public.portal_data TO service_role;
GRANT ALL ON public.portal_messages TO service_role;
ALTER TABLE public.portal_data ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY portal_data_select ON public.portal_data FOR SELECT TO anon, authenticated
USING (
  public.master_pw_ok(public.req_header('x-portal-password'))
  OR public.portal_pw_ok(portal_id, public.req_header('x-portal-password'))
  OR (portal_id = 'settings' AND public.any_portal_pw_ok(public.req_header('x-portal-password')))
  OR (portal_id IN ('nursery','primary12','primary36b','primary36g','prepb','prepg','secb','secg','youth')
      AND public.portal_pw_ok('parental', public.req_header('x-portal-password')))
);
CREATE POLICY portal_data_insert ON public.portal_data FOR INSERT TO anon, authenticated
WITH CHECK (
  public.master_pw_ok(public.req_header('x-portal-password'))
  OR public.portal_pw_ok(portal_id, public.req_header('x-portal-password'))
);
CREATE POLICY portal_data_update ON public.portal_data FOR UPDATE TO anon, authenticated
USING (
  public.master_pw_ok(public.req_header('x-portal-password'))
  OR public.portal_pw_ok(portal_id, public.req_header('x-portal-password'))
)
WITH CHECK (
  public.master_pw_ok(public.req_header('x-portal-password'))
  OR public.portal_pw_ok(portal_id, public.req_header('x-portal-password'))
);
CREATE POLICY portal_data_delete ON public.portal_data FOR DELETE TO anon, authenticated
USING (
  public.master_pw_ok(public.req_header('x-portal-password'))
  OR public.portal_pw_ok(portal_id, public.req_header('x-portal-password'))
);

CREATE POLICY portal_messages_select ON public.portal_messages FOR SELECT TO anon, authenticated
USING (
  public.master_pw_ok(public.req_header('x-portal-password'))
  OR public.portal_pw_ok(portal_id, public.req_header('x-portal-password'))
  OR (portal_id IS NULL AND public.any_portal_pw_ok(public.req_header('x-portal-password')))
);
CREATE POLICY portal_messages_insert ON public.portal_messages FOR INSERT TO anon, authenticated
WITH CHECK (
  public.master_pw_ok(public.req_header('x-portal-password'))
  OR public.portal_pw_ok(portal_id, public.req_header('x-portal-password'))
);
CREATE POLICY portal_messages_update ON public.portal_messages FOR UPDATE TO anon, authenticated
USING (
  public.master_pw_ok(public.req_header('x-portal-password'))
  OR public.portal_pw_ok(portal_id, public.req_header('x-portal-password'))
)
WITH CHECK (
  public.master_pw_ok(public.req_header('x-portal-password'))
  OR public.portal_pw_ok(portal_id, public.req_header('x-portal-password'))
);
CREATE POLICY portal_messages_delete ON public.portal_messages FOR DELETE TO anon, authenticated
USING (
  public.master_pw_ok(public.req_header('x-portal-password'))
  OR public.portal_pw_ok(portal_id, public.req_header('x-portal-password'))
);

CREATE OR REPLACE FUNCTION public.portal_data_touch_server_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.server_updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS portal_data_touch_server_updated_at ON public.portal_data;
CREATE TRIGGER portal_data_touch_server_updated_at
BEFORE INSERT OR UPDATE ON public.portal_data
FOR EACH ROW EXECUTE FUNCTION public.portal_data_touch_server_updated_at();