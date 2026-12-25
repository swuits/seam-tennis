/**
 * Saves a poster as a picture in the browser. An SVG drawn into a canvas can't see the page's
 * fonts, so the ones the poster uses are written into it first.
 */
import Svg from 'react-native-svg';
import { POSTER } from '@/domain/posterArt';

const SCALE = 4;
const FONTS = ['SeamPoster', 'SeamPosterNarrow', 'SeamTextBold'];

const dataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Couldn’t read the poster’s lettering.'));
    reader.readAsDataURL(blob);
  });

async function fontRules(): Promise<string> {
  const faces = [...document.styleSheets].flatMap((sheet) => {
    try {
      return [...sheet.cssRules].filter((r): r is CSSFontFaceRule => r instanceof CSSFontFaceRule);
    } catch {
      return []; // Another site's stylesheet: not readable, and not ours.
    }
  });
  const rules = await Promise.all(
    FONTS.map(async (name) => {
      const face = faces.find((f) => f.style.getPropertyValue('font-family').replace(/["']/g, '') === name);
      const url = /url\(["']?([^"')]+)/.exec(face?.style.getPropertyValue('src') ?? '')?.[1];
      if (!url) return '';
      const file = await fetch(new URL(url, document.baseURI)).then((r) => r.blob());
      return `@font-face{font-family:${name};src:url(${await dataUrl(file)})}`;
    }),
  );
  return rules.join('');
}

export async function posterPng(node: SVGSVGElement): Promise<Blob> {
  const copy = node.cloneNode(true) as SVGSVGElement;
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('width', String(POSTER.width * SCALE));
  copy.setAttribute('height', String(POSTER.height * SCALE));
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  style.textContent = await fontRules();
  copy.prepend(style);
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  await image.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width: POSTER.width * SCALE, height: POSTER.height * SCALE });
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Couldn’t make the picture.'))), 'image/png'));
}

const download = (blob: Blob, name: string): void => {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

export async function sharePoster(svg: Svg, name: string): Promise<string> {
  // On the web a react-native-svg shape keeps its page element here.
  const node = (svg as unknown as { elementRef: { current: SVGSVGElement | null } }).elementRef.current;
  if (!node) throw new Error('The poster isn’t on screen yet.');
  const png = await posterPng(node);
  const file = new File([png], `${name}.png`, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ files: [file] });
      return 'Poster shared.';
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return '';
    }
  }
  download(png, file.name);
  return 'Poster saved to your downloads.';
}
