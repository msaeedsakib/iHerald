import {
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type ReactNode,
  useEffect,
} from "react";

export type ButtonVariant = "primary" | "secondary" | "danger";

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
};

const buttonVariantClasses: Record<ButtonVariant, string> = {
  primary: "bg-primary text-white border border-transparent hover:opacity-90",
  secondary: "bg-panel text-ink border border-rule hover:bg-bg",
  danger: "bg-danger text-white border border-transparent hover:opacity-90",
};

export function Button({
  variant = "primary",
  type = "button",
  className = "",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center rounded-md px-3.5 py-2 text-sm font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${buttonVariantClasses[variant]} ${className}`.trim()}
      {...props}
    />
  );
}

export type DialogProps = {
  open: boolean;
  title: string;
  onClose?: () => void;
  children: ReactNode;
  footer?: ReactNode;
};

export function Dialog({ open, title, onClose, children, footer }: DialogProps) {
  useEffect(() => {
    if (!open || !onClose) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && onClose) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-md rounded-xl border border-rule bg-panel p-6 text-ink shadow-lg"
      >
        <h2 className="text-lg font-semibold text-ink">{title}</h2>
        <div className="mt-4">{children}</div>
        {footer ? <div className="mt-6 flex items-center justify-end gap-2">{footer}</div> : null}
      </div>
    </div>
  );
}

export type BannerVariant = "ok" | "error";

export type BannerProps = {
  variant: BannerVariant;
  children: ReactNode;
  className?: string;
};

const bannerVariantClasses: Record<BannerVariant, string> = {
  ok: "border-ok/30 bg-ok/10 text-ok",
  error: "border-danger/30 bg-danger/10 text-danger",
};

export function Banner({ variant, children, className = "" }: BannerProps) {
  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      className={`rounded-md border px-3.5 py-2.5 text-sm ${bannerVariantClasses[variant]} ${className}`.trim()}
    >
      {children}
    </div>
  );
}

export type MonoProps = HTMLAttributes<HTMLElement> & {
  block?: boolean;
};

export function Mono({ block = false, className = "", children, ...props }: MonoProps) {
  if (block) {
    return (
      <pre
        className={`overflow-x-auto rounded-md border border-rule bg-bg px-3 py-2 font-mono text-xs text-ink ${className}`.trim()}
        {...props}
      >
        <code>{children}</code>
      </pre>
    );
  }

  return (
    <code className={`font-mono text-[0.92em] ${className}`.trim()} {...props}>
      {children}
    </code>
  );
}
