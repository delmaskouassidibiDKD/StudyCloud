import React, { useState, useEffect, useMemo } from 'react';
import {
  generateAudioCreatorCover,
  isRealEmbeddedArtwork,
  getCachedMediaThumbnail
} from '../services/mediaPreviewService';
import { getWorkerApiUrl } from '../services/api';
import { FileItem } from './Page1FilesMenuView';

interface AudioCardPreviewProps {
  track: FileItem;
  className?: string;
}

export const AudioCardPreview: React.FC<AudioCardPreviewProps> = ({ track, className }) => {
  const candidates = useMemo(() => {
    const list: string[] = [];
    const add = (u?: string | null) => {
      if (u && isRealEmbeddedArtwork(u, track) && !list.includes(u)) {
        list.push(u);
      }
    };

    // Utilise uniquement les pochettes réellement présentes / signées par D1 (zéro requête non signée 401/404)
    add(track.coverUrl);
    add(track.thumbnailUrl);
    add(track.previewUrl);
    add((track as any).metadata?.coverUrl);
    add((track as any).metadata?.thumbnailUrl);

    if (track.id) {
      const cached = getCachedMediaThumbnail(track.id);
      add(cached);
    }
    return list;
  }, [track.id, track.coverUrl, track.thumbnailUrl, track.previewUrl, (track as any).metadata]);

  const [candidateIndex, setCandidateIndex] = useState(0);
  const [coverLoaded, setCoverLoaded] = useState(false);

  useEffect(() => {
    setCandidateIndex(0);
    setCoverLoaded(false);
  }, [candidates]);

  const currentCover = candidateIndex < candidates.length ? candidates[candidateIndex] : null;
  const imgClass = className || "w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 select-none";
  const fallbackSvg = generateAudioCreatorCover(track.name, track.artist || track.source);

  return (
    <div className="relative w-full h-full overflow-hidden">
      {/* Pochette vectorielle instantanée (0 ms, zéro flash cassé) */}
      <img
        src={fallbackSvg}
        alt={track.name}
        className={`${imgClass} ${currentCover && coverLoaded ? 'opacity-0' : 'opacity-100'} transition-opacity duration-300`}
        decoding="async"
      />
      {/* Pochette réelle en fondu doux uniquement quand chargée */}
      {currentCover && (
        <img
          src={currentCover}
          alt={track.name}
          className={`absolute inset-0 ${imgClass} ${coverLoaded ? 'opacity-100' : 'opacity-0'} transition-opacity duration-300`}
          loading="lazy"
          decoding="async"
          onLoad={() => setCoverLoaded(true)}
          onError={() => {
            setCoverLoaded(false);
            setCandidateIndex(prev => prev + 1);
          }}
        />
      )}
    </div>
  );
};
