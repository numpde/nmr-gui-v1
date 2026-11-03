import { useEffect, useLayoutEffect, useState } from "react";

type DescriptionDraft = Readonly<{ draft: string; editBase: string | null }>;
export type DescriptionDrafts = Map<string, DescriptionDraft>;

/**
 * Follows saved observations until edited, retaining the edit base across refreshes.
 * Optional retention restores unsent text when a resource is reopened; callers
 * remount the editor when resource or credential identity changes.
 */
export function useDescriptionDraft(saved: string, retention?: Readonly<{
  drafts: DescriptionDrafts; key: string;
}>) {
  const [editor, setEditor] = useState<DescriptionDraft>(() => retention?.drafts.get(retention.key) ?? ({
    draft: saved,
    editBase: null as string | null
  }));
  const drafts = retention?.drafts;
  const key = retention?.key;

  useLayoutEffect(() => {
    if (drafts === undefined || key === undefined) return;
    if (editor.editBase === null || editor.draft === saved) drafts.delete(key);
    else drafts.set(key, editor);
  }, [editor, saved, drafts, key]);

  useEffect(() => {
    setEditor(current => {
      if (current.editBase === null || current.draft === saved) {
        return current.draft === saved && current.editBase === null
          ? current : { draft: saved, editBase: null };
      }
      return current;
    });
  }, [saved]);

  return {
    draft: editor.draft,
    changed: editor.draft !== saved,
    remoteChanged: editor.editBase !== null &&
      editor.editBase !== saved && editor.draft !== saved,
    changeDraft: (draft: string) => setEditor(current => ({
      draft,
      editBase: draft === saved ? null : current.editBase ?? saved
    })),
    resetDraft: () => setEditor({ draft: saved, editBase: null })
  };
}
