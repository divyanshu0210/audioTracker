import React from 'react';
import {Image, StyleSheet, Text, View} from 'react-native';
import PlaylistThumbnail from '../components/PlaylistThumbnail';
import {AssignmentSubtitle} from '../appMentor/AssignmentStatusStrip';
import YouTubeDownloadProgress, {useYouTubeDownloadState} from '../Search/YouTube/YouTubeDownloadProgress';
import useYouTubeDownloaded from '../Search/YouTube/useYouTubeDownloaded';
import {DownloadedBadge} from '../contexts/fileIconHelper';

function YouTubeItem({item}) {
  const isPlaylist = item.type === 'youtube_playlist';
  const download = useYouTubeDownloadState(isPlaylist ? null : item.source_id);
  const downloaded = useYouTubeDownloaded(isPlaylist ? null : item.source_id);

  const thumbnailUri = item.thumbnail
    ? {uri: item.thumbnail}
    : {uri: `https://img.youtube.com/vi/${item.source_id}/mqdefault.jpg`};

  return (
    <View style={styles.historyItem}>
      {isPlaylist ? (
        <PlaylistThumbnail uri={{uri: item.thumbnail}} />
      ) : (
        <View style={styles.thumbnailFrame}>
          <Image source={thumbnailUri} style={styles.thumbnail} />
          {downloaded && <View style={styles.badgeAnchor}><DownloadedBadge /></View>}
        </View>
      )}

      <View style={styles.itemDetails}>
        <Text style={styles.title} numberOfLines={2}>
          {item.title}
        </Text>

        {(item.channel_title ?? item.channelTitle) && (
          <>
            <Text style={styles.channelText}>
              {item.channel_title ?? item.channelTitle}
            </Text>
            {isPlaylist && (
              <Text style={styles.viewPlaylistText}>View Full Playlist</Text>
            )}
          </>
        )}

        <AssignmentSubtitle sourceId={item.source_id} isContainer={isPlaylist} />
      </View>
      {!isPlaylist && <YouTubeDownloadProgress videoId={item.source_id} download={download} />}
    </View>
  );
}

// Memoized like IskconItem - see the note there. This one also renders an
// Image, so an avoided re-render avoids a source-prop diff too.
export default React.memo(YouTubeItem);

const styles = StyleSheet.create({
  historyItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  thumbnail: {
    width: 100,
    height: 60,
    borderRadius: 4,
    backgroundColor: '#ccc',
  },
  thumbnailFrame: {position: 'relative'},
  badgeAnchor: {position: 'absolute', bottom: -1, right: -1, width: 14, height: 14},
  itemDetails: {
    flex: 1,
    justifyContent: 'center',
  },
  title: {
    fontWeight: '500',
    fontSize: 14,
    color: '#222',
  },
  channelText: {
    fontSize: 12,
    color: '#777',
    marginTop: 2,
  },
  viewPlaylistText: {
    fontSize: 10,
    fontWeight: '500',
    color: '#555',
    marginTop: 2,
  },
});
