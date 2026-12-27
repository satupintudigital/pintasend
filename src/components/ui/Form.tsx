import { type ButtonHTMLAttributes, type InputHTMLAttributes } from "react";
import { inputCls } from "./controls";
import { Button as BaseButton } from "./Button";

export function Field({
  label,
  name,
  type = "text",
  autoComplete,
  className,
  id,
  ...props
}: { label: string; name: string; id?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const fieldId = id ?? name;
  return (
    <div className="space-y-1.5">
      <label htmlFor={fieldId} className="block text-sm font-medium text-fg">
        {label}
      </label>
      <input
        id={fieldId}
        name={name}
        type={type}
        autoComplete={autoComplete}
        className={`${inputCls} min-h-12 px-4 py-3 text-base ${className ?? ""}`}
        {...props}
      />
    </div>
  );
}

export function Button({
  children,
  className,
  type = "submit",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <BaseButton
      type={type}
      variant="primary"
      size="md"
      className={`rounded-xl px-4 py-2.5 text-sm ${className ?? ""}`}
      {...props}
    >
      {children}
    </BaseButton>
  );
}
