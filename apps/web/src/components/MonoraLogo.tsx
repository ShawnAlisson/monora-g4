type MonoraLogoProps = {
  className?: string;
  height?: number;
};

export function MonoraLogo({ className, height = 22 }: MonoraLogoProps) {
  return (
    <img
      className={className}
      src="/monora.svg"
      alt="Monora"
      height={height}
      draggable={false}
    />
  );
}
