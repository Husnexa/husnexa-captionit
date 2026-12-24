import type { CaptionsProject, MediaItem } from '../types/studio';

/** Files (other than the main clip) that the timeline of a project file needs. */
export function filesNeeded(imported: CaptionsProject): string[] {
  return [...new Set((imported.media ?? []).filter((m) => m.id !== 'main').map((m) => m.file))];
}

/**
 * Puts a project file's captions, style and edits onto the open project. The open project keeps its own
 * video: the file name in a backup belongs to the computer (and upload) it was made on. Added footage,
 * voice-over and music come along only when all of their files are here.
 */
export function mergeImportedProject(
  current: CaptionsProject,
  imported: CaptionsProject,
  availableFiles: ReadonlySet<string>
): { project: CaptionsProject; droppedMedia: boolean } {
  const { video } = current;
  const ownVideo = {
    file: video.file,
    videoUrl: video.videoUrl,
    nativeWidth: video.nativeWidth,
    nativeHeight: video.nativeHeight,
    fps: video.fps,
  };
  const { media, clips, audioClips, ...rest } = imported;
  const hasTimeline = Boolean(media || clips || audioClips);
  const keepTimeline = hasTimeline && filesNeeded(imported).every((file) => availableFiles.has(file));
  const project: CaptionsProject = {
    ...rest,
    video: { ...imported.video, ...ownVideo, duration: keepTimeline ? imported.video.duration : video.duration },
  };
  if (keepTimeline) {
    const own = current.media?.find((m) => m.id === 'main');
    const withOwnVideo = (m: MediaItem): MediaItem =>
      m.id === 'main' ? { ...m, ...own, file: video.file, url: video.videoUrl ?? `/media/${video.file}` } : m;
    if (media) project.media = media.map(withOwnVideo);
    if (clips) project.clips = clips;
    if (audioClips) project.audioClips = audioClips;
  } else {
    if (current.media) project.media = current.media;
    if (current.clips) project.clips = current.clips;
    if (current.audioClips) project.audioClips = current.audioClips;
  }
  return { project, droppedMedia: hasTimeline && !keepTimeline };
}
