import React from 'react';
import {Alert, StyleSheet, Text, ToastAndroid, View} from 'react-native';
import RNFS from 'react-native-fs';
import {MenuDivider, MenuItem} from 'react-native-material-menu';
import {useAppState} from '../../contexts/AppStateContext';
import {deleteYTItemFromDB, softDeleteItem} from '../../database/D';
import { useShallow } from 'zustand/react/shallow';
import { useMediaStore } from '../../stores/useMediaStore';
import {updateItemFields} from '../../database/U';
import {enqueueYouTubeDownload, getYouTubeLocalFilePath} from '../../Search/YouTube/youtubeDownload';

// Not rendered at all while a mentor is inside a mentee's category - BaseMenu
// decides that now, for every type at once.
const YTMenuItems = ({item, screen, hideMenu}) => {
  const {setItems, items} = useMediaStore(
  useShallow(state => ({
    setItems: state.setItems,
    items: state.items,
  })),
);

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

  const handleDownload = async () => {
    hideMenu();
    try {
      await enqueueYouTubeDownload(item);
    } catch (error) {
      console.error('YouTube download failed:', error);
      Alert.alert('Download failed', error?.message || 'Could not prepare the video.');
    }
  };

  const handleRemoveDownload = async () => {
    hideMenu();
    const path = item.file_path || getYouTubeLocalFilePath(item.source_id, item.title);
    try {
      if (path && await RNFS.exists(path)) await RNFS.unlink(path);
      if (item.id) await updateItemFields(item.id, {file_path: null});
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
          {item.file_path && !String(item.file_path).startsWith('http') ? (
            <MenuItem onPress={handleRemoveDownload}>
              <Text style={styles.menuItemText}>Remove Download</Text>
            </MenuItem>
          ) : (
            <MenuItem onPress={handleDownload}>
              <Text style={styles.menuItemText}>Download</Text>
            </MenuItem>
          )}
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
