import { useEffect, useState } from "react";

/**
 * Follows saved observations until edited, then preserves unsent text across refreshes.
 * The caller must remount the editor when resource or credential identity changes.
 */
export function useDescriptionDraft(saved: string) {
  const [editor, setEditor] = useState(() => ({
    draft: saved,
    editBase: null as string | null
  }));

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
