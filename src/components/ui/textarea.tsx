

import * as React from "react"

import { cn } from "@/lib/utils"

const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.ComponentProps<"textarea">
>(({ className, ...props }, ref) => {
  // Con la clave `value` presente (aunque sea null o undefined) el campo es controlado y nunca recibe null; sin ella queda no controlado.
  const valueProp = "value" in props ? { value: String(props.value ?? "") } : {};
  return (
    <textarea
      className={cn(
        "flex min-h-[80px] w-full rounded-md border border-input bg-card px-3 py-2 text-base text-foreground placeholder:text-subtle-foreground outline-hidden transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive md:text-sm",
        className
      )}
      ref={ref}
      {...props}
      {...valueProp}
    />
  )
})
Textarea.displayName = "Textarea"

export { Textarea }
