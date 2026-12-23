/**
 * TextField (design-lab/ui/account.js field()): visible label, optional hint, the input, an inline error in text
 * (icon + "Error:" for screen readers), linked with aria-describedby; aria-invalid when in error. Passwords get a
 * Show / Hide toggle (aria-pressed). Paste and password managers always work (WCAG 3.3.8). `multiline` = textarea.
 */
import { forwardRef, useId, useState, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { cx } from "./cx";
import { Icon } from "./Icon";

type InputAttrs = Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "size">;

export interface TextFieldProps extends InputAttrs {
  label: string;
  hint?: ReactNode;
  /** error text (shown, announced via aria-describedby, sets aria-invalid) */
  error?: string | null;
  /** something at the end of the label row ("Forgot password?") */
  labelEnd?: ReactNode;
  /** content under the input, before the error (password rules) */
  after?: ReactNode;
  className?: string;
}

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField({ label, hint, error, labelEnd, after, className, id: idProp, type = "text", ...rest }, ref) {
  const auto = useId();
  const id = idProp ?? auto;
  const [show, setShow] = useState(false);
  const pw = type === "password";
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-err` : null, rest["aria-describedby"]].filter(Boolean).join(" ") || undefined;
  const input = (
    <input ref={ref} id={id} type={pw && show ? "text" : type} className="uk-input" aria-invalid={error ? true : undefined} {...rest} aria-describedby={describedBy} />
  );
  const lab = <label className="uk-label" htmlFor={id}>{label}</label>;
  return (
    <div className={cx("uk-field", className)}>
      {labelEnd ? <div className="uk-labelrow">{lab}{labelEnd}</div> : lab}
      {hint ? <p className="uk-hint" id={`${id}-hint`}>{hint}</p> : null}
      {pw ? (
        <div className="uk-pw">
          {input}
          <button type="button" className="uk-show" aria-controls={id} aria-pressed={show} onClick={() => setShow((s) => !s)}>
            <Icon name={show ? "eye-off" : "eye"} size={18} />
            <span>{show ? "Hide" : "Show"}</span>
            <span className="sr-only"> password</span>
          </button>
        </div>
      ) : input}
      {after}
      {error ? <FieldError id={`${id}-err`}>{error}</FieldError> : null}
    </div>
  );
});

/** the inline error line (also used by the error summary on forms) */
export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p className="uk-err" id={id}>
      <span className="uk-err__ic" aria-hidden="true"><Icon name="fail" size={14} /></span>
      <span><span className="sr-only">Error: </span>{children}</span>
    </p>
  );
}

export interface TextAreaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "className"> {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  /** content under the textarea, before the error (a character counter); give it an id in aria-describedby */
  after?: ReactNode;
  className?: string;
}
export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(function TextArea({ label, hint, error, after, className, id: idProp, ...rest }, ref) {
  const auto = useId();
  const id = idProp ?? auto;
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-err` : null, rest["aria-describedby"]].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cx("uk-field", className)}>
      <label className="uk-label" htmlFor={id}>{label}</label>
      {hint ? <p className="uk-hint" id={`${id}-hint`}>{hint}</p> : null}
      <textarea ref={ref} id={id} className="uk-input" aria-invalid={error ? true : undefined} {...rest} aria-describedby={describedBy} />
      {after}
      {error ? <FieldError id={`${id}-err`}>{error}</FieldError> : null}
    </div>
  );
});
