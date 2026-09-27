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

- BYOK: Gemini key lives in localStorage and the browser calls Gemini directly (user requirement; no backend).
- All study data (docs, cards, chats, plans) is stored in localStorage via src/lib/store.ts useLocal.
- Study folders attach to existing documents by optional folderId; missing folderId means unfiled, preserving earlier saved documents.
- The study-set page owns its lesson-specific modes and uses the existing browser Gemini/BYOK and local storage boundaries to avoid moving private study content to a new service.
