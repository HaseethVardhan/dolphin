import { cn } from '@/components/ui/styles';

/** Both are CC0 from the Cleveland Museum of Art. They set the mood, so they have no alt text. */
export const PAINTINGS = {
  pourville: {
    credit: 'Claude Monet, Low Tide at Pourville, 1882',
    href: 'https://clevelandart.org/art/1947.196',
    widths: [960, 1600, 2560],
    fallback: '/art/pourville-1600.jpg',
  },
  'point-judith': {
    credit: 'Martin Johnson Heade, Point Judith, 1867–68',
    href: 'https://clevelandart.org/art/1970.161',
    widths: [960, 1600, 2400],
    fallback: '/art/point-judith-1600.jpg',
  },
};

interface PaintingProps {
  name: keyof typeof PAINTINGS;
  sizes: string;
  className?: string;
  /** For the one painting that is on screen first. */
  isFirst?: boolean;
}

export function Painting({ name, sizes, className, isFirst = false }: PaintingProps) {
  const { widths, fallback } = PAINTINGS[name];

  return (
    <picture>
      <source
        type="image/avif"
        sizes={sizes}
        srcSet={widths.map((width) => `/art/${name}-${width}.avif ${width}w`).join(', ')}
      />
      <img
        alt=""
        className={cn('absolute inset-0 size-full object-cover', className)}
        decoding="async"
        fetchPriority={isFirst ? 'high' : 'auto'}
        loading={isFirst ? 'eager' : 'lazy'}
        src={fallback}
      />
    </picture>
  );
}
