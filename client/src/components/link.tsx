/** href-style links: in-app paths go through react-router, external URLs are plain anchors. */
import type { ComponentProps } from "react";
import { Link as RouterLink } from "react-router";

type Props = Omit<ComponentProps<"a">, "href"> & { href: string };

export function Link({ href, ...p }: Props) {
  const external = /^https?:\/\//.test(href) || p.target === "_blank" || href.startsWith("/api/");
  if (external) return <a href={href} rel={p.target === "_blank" ? "noreferrer" : undefined} {...p} />;
  return <RouterLink to={href} {...p} />;
}
