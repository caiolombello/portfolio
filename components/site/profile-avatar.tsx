import Image from "next/image";
import { cn } from "@/lib/utils";

interface ProfileAvatarProps {
  src: string;
  size: number;
  /** Decorative by default: the name is usually rendered right next to it */
  alt?: string;
  priority?: boolean;
  className?: string;
}

export function ProfileAvatar({
  src,
  size,
  alt = "",
  priority = false,
  className,
}: ProfileAvatarProps) {
  return (
    <span
      className={cn("relative inline-block shrink-0", className)}
      style={{ width: size, height: size }}
    >
      <Image
        src={src}
        alt={alt}
        width={size}
        height={size}
        sizes={`${size}px`}
        priority={priority}
        className="h-full w-full rounded-full bg-muted object-cover ring-1 ring-border"
      />
    </span>
  );
}
