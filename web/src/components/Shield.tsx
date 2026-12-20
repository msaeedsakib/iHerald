export type ShieldProps = {
  name: string;
  colour: string;
};

export function Shield({ name, colour }: ShieldProps) {
  const initial = (Array.from(name.trim())[0] ?? "?").toUpperCase();

  return (
    <div className="relative h-8 w-[26px] shrink-0" aria-hidden="true">
      <svg className="h-full w-full" viewBox="0 0 24 29">
        <path d="M1 1 H23 V12 C23 20 17 25 12 27.5 C7 25 1 20 1 12 Z" fill={colour} />
      </svg>
      <span className="absolute inset-0 bottom-[5px] grid place-items-center text-[12.5px] font-bold leading-none text-white">
        {initial}
      </span>
    </div>
  );
}
