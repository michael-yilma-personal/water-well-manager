import React from 'react';
import logoSvg from '../assets/borerecord-logo.svg?raw';
import markSvg from '../assets/borerecord-mark.svg?raw';

// The repo's SVG files are the one source of the artwork. Inline, the navy
// parts follow the text colour, so the same logo is navy on a light page and
// near-white on the dark look or a navy bar; the teal stays teal.
const inline = (svg: string) =>
  svg.replaceAll('#0B1F33', 'currentColor').replace('<svg ', '<svg aria-hidden="true" ');
const LOGO = inline(logoSvg);
const MARK = inline(markSvg);

/** The mark alone (bars, stem and dot); size it with a width class. */
export function BrandMark({ className = 'w-8' }: { className?: string }) {
  return <span className={`inline-block shrink-0 [&>svg]:block [&>svg]:w-full ${className}`} dangerouslySetInnerHTML={{ __html: MARK }} />;
}

/**
 * The BoreRecord logo with the product's name after it, read by assistive
 * technology as "BoreRecord <product>".
 */
export function BrandLockup({
  product,
  className = 'w-44',
  productClassName = 'text-accent',
}: {
  product: string;
  className?: string;
  /** The product name's colour; on a navy bar use a lighter teal. */
  productClassName?: string;
}) {
  return (
    <span role="img" aria-label={`BoreRecord ${product}`} className="inline-flex items-end gap-2 max-w-full">
      <span className={`inline-block shrink [&>svg]:block [&>svg]:w-full ${className}`} dangerouslySetInnerHTML={{ __html: LOGO }} />
      <span className={`${productClassName} font-semibold uppercase tracking-[0.12em] text-[0.7em] leading-none pb-[0.1em] whitespace-nowrap`}>
        {product}
      </span>
    </span>
  );
}
