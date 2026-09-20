import type {
  ButtonHTMLAttributes,
  MouseEventHandler
} from "react";
import { forwardRef } from "react";

type AdmittedButtonBaseProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "aria-disabled" | "disabled" | "onClick"
>;

type AdmittedButtonProps = AdmittedButtonBaseProps & (
  | { type: "submit"; blocked?: false; busy?: false; disabled?: boolean; onClick?: never }
  | { blocked: true; busy?: boolean; disabled?: boolean; onClick?: never }
  | { blocked?: boolean; busy: true; disabled?: boolean; onClick?: never }
  | { blocked?: false; busy?: false; disabled: true; onClick?: never }
  | {
      blocked: boolean;
      busy?: boolean;
      disabled?: boolean;
      onClick: MouseEventHandler<HTMLButtonElement>;
    }
);

export const AdmittedButton = forwardRef<
  HTMLButtonElement,
  AdmittedButtonProps
>(function AdmittedButton({
  blocked,
  busy = false,
  disabled = false,
  onClick,
  ...props
}, ref) {
  return (
    <button
      {...props}
      ref={ref}
      type={props.type ?? "button"}
      disabled={busy || disabled}
      aria-disabled={blocked || undefined}
      aria-busy={props["aria-busy"] ?? (busy || undefined)}
      onClick={(event) => {
        if (blocked) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
    />
  );
});
