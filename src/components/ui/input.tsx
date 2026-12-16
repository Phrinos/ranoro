import * as React from "react";
import { cn } from "@/lib/utils";

type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "size"> & {
  /** Clases del <div> que envuelve al control (ancho, márgenes, posición en el grid); `className` va al <input>. */
  containerClassName?: string;
  error?: string | boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  size?: "sm" | "md" | "lg";
};

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      className,
      containerClassName,
      type = "text",
      error,
      leftIcon,
      rightIcon,
      size = "md",
      id,
      ...props
    },
    ref
  ) => {
    const invalid = Boolean(error);

    // Mantener no-controlado si no pasan `value`
    const hasValue = Object.prototype.hasOwnProperty.call(props, "value");
    const valueProp = hasValue ? { value: (props as any).value ?? "" } : {};

    const sizeClasses =
      size === "sm"
        ? "h-9 text-sm px-3"
        : size === "lg"
        ? "h-12 text-base px-4"
        : "h-10 text-sm px-3";

    return (
      <div className={cn("relative", containerClassName)}>
        {leftIcon && (
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2">
            {leftIcon}
          </span>
        )}

        <input
          id={id}
          ref={ref}
          type={type}
          {...props}
          {...valueProp}
          aria-invalid={invalid || undefined}
          // Bloquear rueda del mouse en inputs numéricos (evita cambios accidentales)
          onWheel={type === "number" ? (e) => (e.target as HTMLInputElement).blur() : (props as any).onWheel}
          className={cn(
            // Base
            "block w-full rounded-md border bg-card text-foreground placeholder:text-subtle-foreground outline-hidden transition",
            // Focus sin “doble borde”
            "border-input focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25",
            // Deshabilitado
            "disabled:cursor-not-allowed disabled:opacity-60",
            // Error
            invalid &&
              "border-destructive focus-visible:border-destructive focus-visible:ring-destructive/40",
            // Icon paddings go AFTER sizeClasses so they can override px
            sizeClasses,
            leftIcon && "pl-[34px]",
            rightIcon && "pr-[34px]",
            className
          )}
        />

        {rightIcon && (
          <span className="absolute right-3 top-1/2 -translate-y-1/2">
            {rightIcon}
          </span>
        )}
        {typeof error === "string" && (
          <p className="mt-1 text-xs text-destructive">{error}</p>
        )}
      </div>
    );
  }
);
Input.displayName = "Input";
