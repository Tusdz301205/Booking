import { useRef, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { publicImageSources, uploadedMediaUrl } from '../../utils/mediaUrl';
import { BRAND } from '../../config/brand';

export function HomeMedia({
  src,
  fallbackSrc,
  alt,
  fallbackAlt,
  ratio = '4 / 3',
  label = `Hình ảnh ${BRAND.name}`,
  eager = false,
  className = '',
  placeholderText = 'Hình ảnh sẽ được cập nhật',
}) {
  const primaryMedia = typeof src === 'string' ? { src } : (src || {});
  const backupMedia = typeof fallbackSrc === 'string' ? { src: fallbackSrc } : (fallbackSrc || {});
  const sourceKey = JSON.stringify([primaryMedia.src, backupMedia.src]);
  const [stored, setStored] = useState({ sourceKey, loaded: false, failed: false, fallbackActive: false });
  const state = stored.sourceKey === sourceKey ? stored : { sourceKey, loaded: false, failed: false, fallbackActive: false };
  if (stored.sourceKey !== sourceKey) setStored(state);
  const { loaded, failed, fallbackActive, originalActive = false } = state;
  const usingFallback = fallbackActive || (!primaryMedia.src && Boolean(backupMedia.src));
  const rendered = useRef(null);
  if (rendered.current?.sourceKey !== sourceKey || rendered.current?.usingFallback !== usingFallback || rendered.current?.failed !== failed || rendered.current?.originalActive !== originalActive) rendered.current = { sourceKey, usingFallback, failed, originalActive };
  const attempt = rendered.current;
  const media = usingFallback ? backupMedia : primaryMedia;
  const thumbnail = !originalActive ? publicImageSources(media.src) : null;
  const resolvedSrc = thumbnail?.src || (typeof media.src === 'string' && media.src.startsWith('/api/v1/media/') ? uploadedMediaUrl(media.src) : (media.src || ''));
  const resolvedAlt = usingFallback
    ? (fallbackAlt ?? media.alt ?? alt ?? '')
    : (alt ?? media.alt ?? '');

  // A cached native load can precede passive effects; never reset it afterward.
  const update = patch => { if (rendered.current === attempt) setStored(previous => previous.sourceKey === sourceKey ? { ...previous, ...patch } : previous); };
  const handleError = () => {
    if(thumbnail){update({loaded:false,failed:false,originalActive:true});return;}
    if (!usingFallback && backupMedia.src) {
      update({ loaded: false, failed: false, fallbackActive: true, originalActive: false });
      return;
    }
    update({ loaded: false, failed: true });
  };

  const showImage = Boolean(resolvedSrc) && !failed;

  return (
    <figure
      className={`bb-home-media ${showImage ? 'has-image' : 'is-placeholder'} ${loaded ? 'is-loaded' : ''} ${className}`.trim()}
      style={{ aspectRatio: ratio }}
    >
      {showImage ? (
        <img
          src={resolvedSrc}
          srcSet={thumbnail?.srcSet ?? media.srcSet}
          sizes={media.sizes ?? thumbnail?.sizes}
          width={media.width}
          height={media.height}
          alt={resolvedAlt}
          loading={eager ? 'eager' : 'lazy'}
          fetchpriority={eager ? 'high' : 'auto'}
          decoding="async"
          onLoad={() => update({ loaded: true })}
          onError={handleError}
        />
      ) : (
        <div className="bb-home-media__placeholder" role="img" aria-label={`${resolvedAlt || label}. ${placeholderText}.`}>
          <span className="bb-home-media__mark" aria-hidden="true"><ImageIcon size={18} strokeWidth={1.7} /></span>
          <span className="bb-home-media__copy">
            <strong>{label}</strong>
            <small>{placeholderText}</small>
          </span>
        </div>
      )}      {showImage && !loaded ? <span className="bb-home-media__loading" aria-hidden="true" /> : null}
    </figure>
  );
}
