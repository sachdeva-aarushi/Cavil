import Image from "next/image";

interface CavilMarkProps {
  showWordmark?: boolean;
  className?: string;
}

export function CavilMark({
  showWordmark = true,
  className = "",
}: CavilMarkProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <Image
        src="/image.png"
        alt=""
        width={30}
        height={24}
        className="shrink-0 object-contain"
      />
      {showWordmark && (
        <span className="font-sans text-sm font-semibold tracking-[0.2em] uppercase text-current">
          CAVIL
        </span>
      )}
    </span>
  );
}
