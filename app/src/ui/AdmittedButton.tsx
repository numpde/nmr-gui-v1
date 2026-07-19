import type {
  ButtonHTMLAttributes,
  MouseEventHandler
} from "react";
import { forwardRef } from "react";

type AdmittedButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "aria-disabled" | "disabled" | "onClick"
> & {
  "aria-describedby": string;
  blocked: boolean;
  busy?: boolean;
  onClick: MouseEventHandler<HTMLButtonElement>;
};

export const AdmittedButton = forwardRef<
  HTMLButtonElement,
  AdmittedButtonProps
>(function AdmittedButton({
  blocked,
  busy = false,
  onClick,
  ...props
}, ref) {
  return (
    <button
      {...props}
      ref={ref}
      type={props.type ?? "button"}
      disabled={busy}
      aria-disabled={blocked || undefined}
      aria-busy={busy || undefined}
      onClick={(event) => {
        if (blocked) {
          event.preventDefault();
          return;
        }
        onClick(event);
      }}
    />
  );
});
