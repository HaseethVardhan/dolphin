interface MapFrameProps {
  lat: number;
  lng: number;
  label: string;
}

/** Lightweight embedded map preview on web (no extra API key required). */
export function MapFrame({ lat, lng, label }: MapFrameProps) {
  const delta = 0.012;
  const bbox = `${lng - delta},${lat - delta},${lng + delta},${lat + delta}`;
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&layer=mapnik&marker=${encodeURIComponent(`${lat},${lng}`)}`;

  return (
    <iframe
      title={`Map showing ${label}`}
      src={src}
      loading="lazy"
      referrerPolicy="no-referrer"
      style={{
        display: 'block',
        width: '100%',
        height: 168,
        border: 0,
      }}
    />
  );
}
