
import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-hidden focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        destructive: "border-transparent bg-destructive text-destructive-foreground",
        outline: "border-border-strong text-foreground",
        "outline-solid": "border-border-strong bg-card text-foreground",
        success: "border-success/25 bg-success-soft text-success",
        waiting: "border-warning/25 bg-warning-soft text-warning",
        delivered: "border-transparent bg-muted-foreground text-card",
        purple: "border-transparent bg-violet text-violet-foreground",
        blue: "border-info/25 bg-info-soft text-info",
        lightGreen: "border-success/40 bg-success-soft text-success",
        lightPurple: "border-violet/25 bg-violet-soft text-violet",
        lightRed: "border-destructive/25 bg-destructive-soft text-destructive",
        teal: "border-transparent bg-success text-success-foreground",
        black: "border-transparent bg-primary text-primary-foreground",
        white: "border-border-strong bg-card text-foreground",
        lightGray: "border-transparent bg-secondary text-secondary-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {
  children?: React.ReactNode
}

function Badge({ className, variant, children, ...props }: BadgeProps) {
  if (children === null || children === undefined || children === false || children === "") {
    return null
  }

  return (
    <div className={cn(badgeVariants({ variant }), "group-data-sidebar:border-sidebar-border group-data-sidebar:text-sidebar-foreground", className)} {...props}>
      {children}
    </div>
  )
}

export { Badge, badgeVariants }
