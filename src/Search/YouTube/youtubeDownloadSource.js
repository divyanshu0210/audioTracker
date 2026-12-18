export const getYouTubeDownloadSourceId = videoId =>
  videoId ? `youtube_download:${videoId}` : null;
