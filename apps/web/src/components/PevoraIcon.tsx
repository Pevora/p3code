import type { SVGProps } from "react";

import { cn } from "~/lib/utils";

/** The Pevora mark: green on light surfaces, white on dark ones. No other colors are approved. */
export function PevoraIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      {...props}
      className={cn("text-brand-mark", className)}
      fill="none"
      stroke="currentColor"
      strokeLinejoin="round"
      strokeMiterlimit={1.5}
      viewBox="0 0 273 302"
      xmlns="http://www.w3.org/2000/svg"
    >
      <g transform="translate(-46.791667 -123.511667)">
        <path
          d="M277.072,396C277.072,396 317,430.557 317,473.457C317,504.664 294.372,530 266.5,530C238.628,530 216,504.664 216,473.457C216,430.557 277.072,396 277.072,396Z"
          strokeWidth="10.55"
          transform="matrix(-0.553642,-0.882201,0.78792,-0.494475,-4.116447,691.309841)"
        />
        <path
          d="M152.009,256.417L131,358C131,358 123.371,424.375 54,419C49.433,418.646 73.823,341.007 78,335C78.561,331.739 100.312,275.607 144.881,290.883"
          strokeWidth="10.42"
        />
        <path
          d="M51,298C55.366,293.345 83.934,231.761 157,252"
          strokeLinecap="round"
          strokeWidth="10.42"
          transform="translate(1 1)"
        />
        <path
          d="M79.591,214.4C80.789,212.101 80.247,212.93 80.763,211.774C104.462,158.695 138.978,128 203,128C267.022,128 319,173.705 319,230C319,286.295 270.764,327.712 206.742,327.712C174.727,327.712 134.498,314.138 108.511,301.032"
          strokeLinecap="round"
          strokeWidth="11.98"
          transform="matrix(0.801724,0,0,0.932745,58.25,9.328627)"
        />
      </g>
    </svg>
  );
}

/** The icon and lowercase wordmark. `onMedia` is for dark artwork, whatever the appearance. */
export function PevoraLockup({ onMedia = false }: { readonly onMedia?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex min-w-0 items-center gap-2 font-brand text-base leading-none font-semibold tracking-tight",
        onMedia ? "text-white" : "text-foreground",
      )}
    >
      <PevoraIcon aria-hidden className={cn("h-6 w-auto shrink-0", onMedia && "text-white")} />
      <span className="truncate">pevora</span>
    </span>
  );
}
