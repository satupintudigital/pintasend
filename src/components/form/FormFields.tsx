"use client";

import type { ReactNode } from "react";
import {
  Controller,
  useFormContext,
  type FieldErrors,
  type RegisterOptions,
} from "react-hook-form";
import { Button } from "@/components/ui/Button";
import {
  Field,
  Input,
  Select,
  Switch,
  Textarea,
  type InputProps,
  type SelectProps,
  type TextareaProps,
} from "@/components/ui/controls";

function getFieldErrorMessage(errors: FieldErrors, name: string): string | undefined {
  const segments = name.split(".").filter(Boolean);
  let current: unknown = errors;

  for (const segment of segments) {
    if (current === null || typeof current !== "object") {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }

  if (current === null || typeof current !== "object") {
    return undefined;
  }

  const message = (current as Record<string, unknown>).message;
  return typeof message === "string" && message.length > 0 ? message : undefined;
}

export interface FormFieldProps {
  name: string;
  label: string;
  hint?: ReactNode;
  required?: boolean;
  htmlFor?: string;
  className?: string;
  children: ReactNode;
}

export function FormField({
  name,
  label,
  hint,
  required = false,
  htmlFor,
  className = "",
  children,
}: FormFieldProps) {
  const {
    formState: { errors },
  } = useFormContext();
  const errorMessage = getFieldErrorMessage(errors, name);

  return (
    <Field
      label={label}
      hint={hint}
      error={errorMessage}
      required={required}
      htmlFor={htmlFor}
      className={className}
    >
      {children}
    </Field>
  );
}

export interface FormInputProps extends Omit<InputProps, "name"> {
  name: string;
  rules?: RegisterOptions;
}

export function FormInput({
  name,
  rules,
  id,
  invalid,
  ...props
}: FormInputProps) {
  const {
    register,
    formState: { errors },
  } = useFormContext();
  const hasError = invalid ?? Boolean(getFieldErrorMessage(errors, name));

  return (
    <Input
      id={id ?? name}
      invalid={hasError}
      {...props}
      {...register(name, rules)}
    />
  );
}

export interface FormTextareaProps extends Omit<TextareaProps, "name"> {
  name: string;
  rules?: RegisterOptions;
}

export function FormTextarea({
  name,
  rules,
  id,
  invalid,
  ...props
}: FormTextareaProps) {
  const {
    register,
    formState: { errors },
  } = useFormContext();
  const hasError = invalid ?? Boolean(getFieldErrorMessage(errors, name));

  return (
    <Textarea
      id={id ?? name}
      invalid={hasError}
      {...props}
      {...register(name, rules)}
    />
  );
}

export interface FormSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface FormSelectProps extends Omit<SelectProps, "name"> {
  name: string;
  rules?: RegisterOptions;
  options?: readonly FormSelectOption[];
}

export function FormSelect({
  name,
  rules,
  options,
  id,
  invalid,
  children,
  ...props
}: FormSelectProps) {
  const {
    register,
    formState: { errors },
  } = useFormContext();
  const hasError = invalid ?? Boolean(getFieldErrorMessage(errors, name));

  return (
    <Select
      id={id ?? name}
      invalid={hasError}
      {...props}
      {...register(name, rules)}
    >
      {options
        ? options.map((opt) => (
            <option key={opt.value} value={opt.value} disabled={opt.disabled}>
              {opt.label}
            </option>
          ))
        : children}
    </Select>
  );
}

export interface FormSwitchProps {
  name: string;
  label: string;
  disabled?: boolean;
  size?: "sm" | "md";
}

export function FormSwitch({
  name,
  label,
  disabled = false,
  size = "md",
}: FormSwitchProps) {
  const { control } = useFormContext();

  return (
    <Controller
      name={name}
      control={control}
      render={({ field }) => (
        <Switch
          checked={Boolean(field.value)}
          onChange={(next) => field.onChange(next)}
          label={label}
          disabled={disabled}
          size={size}
        />
      )}
    />
  );
}

export interface FormActionsProps {
  submitLabel?: string;
  cancelLabel?: string;
  onCancel?: () => void;
  loading?: boolean;
  disabled?: boolean;
  formId?: string;
  className?: string;
}

export function FormActions({
  submitLabel = "Simpan",
  cancelLabel = "Batal",
  onCancel,
  loading = false,
  disabled = false,
  formId,
  className = "",
}: FormActionsProps) {
  return (
    <div className={`flex flex-wrap items-center justify-end gap-2 ${className}`}>
      {onCancel ? (
        <Button
          variant="outline"
          size="sm"
          type="button"
          disabled={loading}
          onClick={onCancel}
        >
          {cancelLabel}
        </Button>
      ) : null}
      <Button
        variant="primary"
        size="sm"
        type="submit"
        form={formId}
        loading={loading}
        disabled={disabled}
      >
        {submitLabel}
      </Button>
    </div>
  );
}
