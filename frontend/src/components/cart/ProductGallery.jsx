import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ImageIcon, Play } from 'lucide-react';

// Fotos do produto em carrossel: desliza no celular, setas e miniaturas no computador.
export function ProductGallery({ photos, name }) {
  const track = useRef(null);
  const [index, setIndex] = useState(0);
  const many = photos.length > 1;

  const goTo = (i) => {
    const el = track.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' });
  };
  const onScroll = (e) => setIndex(Math.min(photos.length - 1, Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth)));

  if (!photos.length) {
    return <div className="aspect-video bg-gray-100 rounded-xl flex items-center justify-center"><ImageIcon className="w-12 h-12 text-gray-300" /></div>;
  }

  const arrow = 'hidden sm:flex absolute top-1/2 -translate-y-1/2 p-2 rounded-full bg-white/90 text-gray-800 shadow-md hover:bg-white disabled:opacity-0';
  return (
    <div>
      <div className="relative">
        <div ref={track} onScroll={onScroll} tabIndex={many ? 0 : undefined} role="group" aria-label={`Fotos de ${name}`} className="flex overflow-x-auto snap-x snap-mandatory no-scrollbar rounded-xl bg-gray-100">
          {photos.map((src, i) => (
            <img key={src} src={src} alt={many ? `${name}, foto ${i + 1} de ${photos.length}` : name} loading={i ? 'lazy' : 'eager'} className="w-full flex-shrink-0 snap-center aspect-square object-contain" />
          ))}
        </div>
        {many && (
          <>
            <button type="button" onClick={() => goTo(index - 1)} disabled={index === 0} aria-label="Foto anterior" className={`${arrow} left-2`}><ChevronLeft className="w-5 h-5" /></button>
            <button type="button" onClick={() => goTo(index + 1)} disabled={index === photos.length - 1} aria-label="Próxima foto" className={`${arrow} right-2`}><ChevronRight className="w-5 h-5" /></button>
            <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-black/60 text-white text-xs font-medium" aria-hidden="true">{index + 1}/{photos.length}</span>
          </>
        )}
      </div>
      {many && (
        <div className="flex gap-2 mt-2 overflow-x-auto no-scrollbar p-0.5">
          {photos.map((src, i) => (
            <button key={src} type="button" onClick={() => goTo(i)} aria-label={`Ver foto ${i + 1}`} aria-current={i === index} className={`w-14 h-14 flex-shrink-0 rounded-lg overflow-hidden bg-gray-100 ring-2 ${i === index ? 'ring-gray-900' : 'ring-transparent opacity-70 hover:opacity-100'}`}>
              <img src={src} alt="" loading="lazy" className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// O vídeo só carrega no toque: não pesa na página nem no pacote de dados.
export function ProductVideo({ video, name }) {
  const [playing, setPlaying] = useState(false);
  const shape = video.vertical ? 'aspect-[9/16] max-h-[75vh] mx-auto' : 'aspect-video w-full';
  if (playing) {
    return <iframe src={video.embed} title={`Vídeo de ${name}`} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen className={`${shape} max-w-full block rounded-xl bg-black`} />;
  }
  return (
    <button type="button" onClick={() => setPlaying(true)} data-track="product_video" className="relative w-full aspect-video rounded-xl overflow-hidden bg-gray-900 text-white flex flex-col items-center justify-center gap-2">
      {video.thumb && <img src={video.thumb} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover opacity-60" />}
      <span className="relative p-4 rounded-full bg-white text-gray-900 shadow-lg"><Play className="w-6 h-6 fill-current" /></span>
      <span className="relative font-semibold">Ver o vídeo no {video.provider}</span>
    </button>
  );
}
