import Link from "next/link";

/** The round back button at the top of a screen opened from a list, on a phone. */
export function BackLink({ href }: { href: string }) {
  return (
    <Link href={href} className="team-back" aria-label="Back">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M15.53 4.47a.75.75 0 0 1 0 1.06L9.06 12l6.47 6.47a.75.75 0 1 1-1.06 1.06l-7-7a.75.75 0 0 1 0-1.06l7-7a.75.75 0 0 1 1.06 0Z" fill="currentColor" />
      </svg>
    </Link>
  );
}
