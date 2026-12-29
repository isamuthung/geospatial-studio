"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { MouseEvent, ReactNode } from "react";

/**
 * Paint the click (highlight, ribbon, spinner) before Next starts the
 * route transition. A Link click is a transition, and a state update in
 * that same click was waiting until the slow page arrived.
 */
export function InstantNavLink({
  href,
  className,
  title,
  scroll,
  prefetch = true,
  onClick,
  children,
}: {
  href: string;
  className?: string;
  title?: string;
  scroll?: boolean;
  prefetch?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  const router = useRouter();

  function go(event: MouseEvent<HTMLAnchorElement>) {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return;
    }
    event.preventDefault();
    onClick?.();
    window.setTimeout(() => router.push(href), 0);
  }

  return (
    <Link
      href={href}
      prefetch={prefetch}
      scroll={scroll}
      title={title}
      className={className}
      onClick={go}
    >
      {children}
    </Link>
  );
}
