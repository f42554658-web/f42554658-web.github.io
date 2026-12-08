<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Access portal_data / portal_messages only through `portalDb()` or `masterDb()` from `src/lib/portal-client.ts`, never the raw Supabase client: RLS requires a valid `x-portal-password` header on every request.
- Sync pulls every 12s while visible+online and after each local write, because realtime events are not delivered under the header-based RLS.
