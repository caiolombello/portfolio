/* eslint-disable @next/next/no-img-element -- a live SVG counter must not go through the image cache */

interface AbuseIpdbBadgeProps {
  userId: string;
  /** Says what the counter in the image is. */
  label: string;
}

/** Live counter of the addresses an AbuseIPDB account has reported. */
export function AbuseIpdbBadge({ userId, label }: AbuseIpdbBadgeProps) {
  const image = `https://www.abuseipdb.com/contributor/${userId}.svg`;

  return (
    <a
      href={`https://www.abuseipdb.com/user/${userId}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      className="mt-4 inline-block rounded-md transition-opacity hover:opacity-80"
    >
      <img
        src={image}
        alt=""
        width={160}
        height={40}
        loading="lazy"
        className="dark:hidden"
      />
      <img
        src={`${image}?theme=dark`}
        alt=""
        width={160}
        height={40}
        loading="lazy"
        className="hidden dark:block"
      />
    </a>
  );
}
