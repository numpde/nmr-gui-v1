import {
  type ForwardedRef,
  type RefObject,
  useEffect,
  useImperativeHandle,
  useRef,
  useState
} from "react";

import type {
  CredentialImportFocusTarget,
  CredentialImportViewHandle
} from "./credential-import-view";

type CredentialImportViewHandleOptions = Readonly<{
  closedActionRef: RefObject<HTMLButtonElement | null>;
  focusBlocked: boolean;
  importOpen: boolean;
  ref: ForwardedRef<CredentialImportViewHandle>;
}>;

/** Owns file reset and deferred focus for either credential presentation. */
export function useCredentialImportViewHandle({
  closedActionRef,
  focusBlocked,
  importOpen,
  ref
}: CredentialImportViewHandleOptions) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pasteInputRef = useRef<HTMLTextAreaElement>(null);
  const pendingFocusRef = useRef<CredentialImportFocusTarget | null>("paste");
  const [focusRequestRevision, setFocusRequestRevision] = useState(0);

  function requestFocus(target: CredentialImportFocusTarget): void {
    pendingFocusRef.current = target;
    setFocusRequestRevision((revision) => revision + 1);
  }

  useImperativeHandle(ref, () => ({
    resetFileInput() {
      if (fileInputRef.current !== null) fileInputRef.current.value = "";
    },
    requestFocus
  }), []);

  useEffect(() => {
    if (focusBlocked) return;
    const target = pendingFocusRef.current;
    if (target === null) return;
    const element = target === "paste"
      ? pasteInputRef.current
      : closedActionRef.current;
    if (element === null) return;
    element.focus();
    if (document.activeElement === element) pendingFocusRef.current = null;
  }, [focusBlocked, focusRequestRevision, importOpen]);

  return { fileInputRef, pasteInputRef, requestFocus } as const;
}
