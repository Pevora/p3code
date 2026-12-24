import { Textarea } from "~/components/ui/textarea";
import { useCommitOnBlur } from "~/hooks/useCommitOnBlur";

/** Commits as the person leaves it, since every plan edit draws the map again. */
export function MapNoteField({
  value,
  onCommit,
  label,
  placeholder,
  disabled,
}: {
  value: string;
  onCommit: (next: string) => void;
  label: string;
  placeholder: string;
  disabled: boolean;
}) {
  const bag = useCommitOnBlur<HTMLTextAreaElement>(value, onCommit);
  return (
    <Textarea
      size="sm"
      rows={2}
      aria-label={label}
      placeholder={placeholder}
      disabled={disabled}
      {...bag}
    />
  );
}
