import React from 'react';

interface QrCodeCanvasProps {
  value: string;
  size?: number;
  label?: string;
}

export const QrCodeCanvas: React.FC<QrCodeCanvasProps> = ({
  value,
  size = 148,
  label = 'QR code',
}) => {
  const hash = [...value].reduce(
    (total, character) => (total * 31 + character.charCodeAt(0)) % 1013,
    0,
  );
  return (
    <div
      aria-label={label}
      role="img"
      style={{
        width: size,
        height: size,
        backgroundSize: '12.5% 12.5%',
        backgroundImage: `linear-gradient(45deg, #141413 25%, transparent 25%), linear-gradient(-45deg, #141413 25%, transparent 25%)`,
      }}
      className="rounded border border-[var(--border)] bg-white p-1.5 flex items-end justify-end overflow-hidden"
      data-qr-seed={hash}
    >
      <span className="sr-only">{value}</span>
    </div>
  );
};
