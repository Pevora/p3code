import { type ChangeEvent, type KeyboardEvent, useRef, useState } from "react";

/** Enter commits as leaving does. In a text area, Shift+Enter starts a new line. */
export function useCommitOnBlur<
  E extends HTMLInputElement | HTMLTextAreaElement = HTMLInputElement,
>(
  value: string,
  onCommit: (next: string) => void,
  normalizeDraft?: (previous: string, next: string) => string,
) {
  const [draft, setDraft] = useState<string | null>(null);
  const valueOnFocus = useRef(value);

  return {
    value: draft ?? value,
    onChange: (event: ChangeEvent<E>) => {
      const next = event.target.value;
      setDraft(normalizeDraft ? normalizeDraft(draft ?? value, next) : next);
    },
    onFocus: () => {
      valueOnFocus.current = value;
      setDraft(value);
    },
    onBlur: () => {
      const next = draft ?? value;
      setDraft(null);
      if (next !== valueOnFocus.current && next !== value) {
        onCommit(next);
      }
    },
    onKeyDown: (event: KeyboardEvent<E>) => {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (
        event.key === "Enter" &&
        !(event.shiftKey && event.currentTarget.tagName === "TEXTAREA")
      ) {
        event.preventDefault();
        event.currentTarget.blur();
      }
    },
  };
}
