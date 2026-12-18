import React, {useEffect, useState} from 'react';
import {Alert, StyleSheet, Text, ToastAndroid, View} from 'react-native';
import RNFS from 'react-native-fs';
import {MenuDivider, MenuItem} from 'react-native-material-menu';
import {softDeleteItem} from '../../database/D';
import {getItemBySourceId} from '../../database/C';
import { useShallow } from 'zustand/react/shallow';
import { useMediaStore } from '../../stores/useMediaStore';
import {updateItemFields} from '../../database/U';
import useDownloadStore from '../../stores/useDownloadStore';
import {chooseYouTubeDownload, getYouTubeLocalFilePath} from '../../Search/YouTube/youtubeDownload';
import {getYouTubeDownloadSourceId} from '../../Search/YouTube/youtubeDownloadSource';

// Not rendered at all while a mentor is inside a mentee's category - BaseMenu
// decides that now, for every type at once.
const YTMenuItems = ({item, screen, hideMenu, visible}) => {
  const [downloadPath, setDownloadPath] = useState(item.file_path || null);
  const downloadsVersion = useDownloadStore(state => state.downloadsVersion);
  const isDownloading = useDownloadStore(state => {
    const active = state.downloads[getYouTubeDownloadSourceId(item.source_id)];
    return active?.status === 'queued' || active?.status === 'downloading';
  });
  const {setItems} = useMediaStore(
  useShallow(state => ({
    setItems: state.setItems,
  })),
);

  useEffect(() => {
    if (!visible || item.type !== 'youtube_video' || !item.source_id) return;
    let active = true;
    getItemBySourceId(item.source_id, 'youtube_video')
      .then(current => {
        if (active) setDownloadPath(current?.file_path || null);
      })
      .catch(error => console.warn('Could not refresh YouTube download status:', error));
    return () => { active = false; };
  }, [visible, item.source_id, item.type, downloadsVersion]);

  const confirmDelete = item => {
    Alert.alert(
      'Confirm Deletion',
      'This will also Delete all related videos?',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Delete',
          onPress: () => handleDeleteYTItem(item),
          style: 'destructive',
        },
      ],
    );
  };
  const handleDelete = item => {
    console.log('removing from Ui', item);
    setItems(prevItems =>
      prevItems.filter(f => f.source_id !== item.source_id),
    );
  };
  const handleDeleteYTItem = async item => {
    try {
      await softDeleteItem(item.type, item.source_id);
      handleDelete(item);
      Alert.alert(`Deleted successfully`,`${item.title} `);
    } catch (error) {
      Alert.alert('Delete failed');
      console.error('Delete failed:', error);
    }
  };

  const handleDownload = () => {
    hideMenu();
    chooseYouTubeDownload({...item, file_path: downloadPath}, error => {
      console.error('YouTube download failed:', error);
      Alert.alert('Download failed', error?.message || 'Could not prepare the video.');
    });
  };

  const handleRemoveDownload = async () => {
    hideMenu();
    const path = downloadPath || getYouTubeLocalFilePath(item.source_id, item.title);
    try {
      if (path && await RNFS.exists(path)) await RNFS.unlink(path);
      if (item.id) await updateItemFields(item.id, {file_path: null});
      setDownloadPath(null);
      useDownloadStore.getState().notifyDownloadsChanged();
      ToastAndroid.show('Download removed', ToastAndroid.SHORT);
    } catch (error) {
      Alert.alert('Remove failed', error?.message || 'Could not remove the download.');
    }
  };

  const renderDelete = () => (
    <MenuItem
      onPress={() => {
        hideMenu();
        confirmDelete(item);
      }}>
      <Text style={styles.menuItemText}>Delete</Text>
    </MenuItem>
  );

  return (
    <View>
      {item.type === 'youtube_playlist' && (
        <>
          <MenuItem onPress={hideMenu}>
            <Text style={[styles.menuItemText, {color: '#999'}]}>Refresh</Text>
          </MenuItem>
          <MenuDivider />

          {renderDelete()}
        </>
      )}

      {item.type === 'youtube_video' && (
        <>
          {!isDownloading && (downloadPath && !String(downloadPath).startsWith('http') ? (
            <MenuItem onPress={handleRemoveDownload}>
              <Text style={styles.menuItemText}>Remove Download</Text>
            </MenuItem>
          ) : (
            <MenuItem onPress={handleDownload}>
              <Text style={styles.menuItemText}>Download</Text>
            </MenuItem>
          ))}
          {item.out_show === 1 && screen === 'out' && renderDelete()}
        </>
      )}
    </View>
  );
};

export default YTMenuItems;

const styles = StyleSheet.create({
  menuItemText: {
    fontSize: 16,
    color: '#333',
    paddingVertical: 8,
  },
});
