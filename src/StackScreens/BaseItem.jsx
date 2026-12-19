import {StyleSheet, View, Pressable, Alert, ToastAndroid} from 'react-native';
import React, {useCallback, useMemo, useRef} from 'react';
import Ionicons from 'react-native-vector-icons/Ionicons';
import {isAudioOrVideo} from '../Linking/utils/handleLinkSubmit';
import {enqueueDriveDownload} from '../components/buttons/Download';
import AssignmentStatusStrip from '../appMentor/AssignmentStatusStrip';
import useAssignmentStatusStore from '../appMentor/useAssignmentStatusStore';
import YouTubeItem from './YouTubeItem';
import DeviceItem from './DeviceItem';
import DriveItem from './DriveItem';
import NotebookItem from './NoteBook/NotebookItem';
import FileViewer from 'react-native-file-viewer';
import {ItemTypes, ScreenTypes} from '../contexts/constants';
import BaseMenu from '../components/menu/BaseMenu';
import {playFile as playIskconFile} from '../iskcon/iskconActions';
import IskconItem from '../iskcon/IskconItem';
import NoteItem from '../notes/notesListing/NoteItem';
import {CategoryItem} from '../categories/CategoryItem';
import {useMediaStore} from '../stores/useMediaStore';
import {offerSharedCopyDownload} from '../share/shareDeviceFile';
import RNFS from 'react-native-fs';
import {useSelectionStore} from '../stores/useSelectionStore';
import {useNotesStore} from '../stores/useNotesStore';
import {navigationRef} from '../handlers/navigationRef';
import {useShallow} from 'zustand/react/shallow';
import {StackActions, useRoute} from '@react-navigation/core';
import {logRender} from '../contexts/renderLog';
import {isMenteeNoteRef} from '../notes/noteRef';
import {repairDeviceFile} from '../utils/fileIdentity';

const EMPTY_ISKCON_FOLDER_ENTRIES = [];

const BaseItem = ({
  type,
  item,
  subtype,
  screen,
  onFolderPress,
  itemComponent,
}) => {
   const route = useRoute();
  const currentRoute = route.name;
  const {setFolderStack} = useMediaStore(
    useShallow(state => ({
      setFolderStack: state.setFolderStack,
    })),
  );

  const {setActiveItem} = useSelectionStore(
    useShallow(state => ({
      setActiveItem: state.setActiveItem,
    })),
  );

  const {setSelectedItems, setSelectionMode, selectionMode} = useSelectionStore(
    useShallow(state => ({
      setSelectedItems: state.setSelectedItems,
      setSelectionMode: state.setSelectionMode,
      selectionMode: state.selectionMode,
    })),
  );

  const {setActiveNoteId, setSelectedNote} = useNotesStore(
    useShallow(state => ({
      setActiveNoteId: state.setActiveNoteId,
      setSelectedNote: state.setSelectedNote,
    })),
  );

  const sourceId = item?.rowid || item?.source_id || item?.id?.toString();

  // Pinned ISKCON rows are rebuilt from the pins store and can omit the
  // current file_path. Merge the live media-store row before handing an item
  // to the shared menu so Download/Remove Download reflects the real file.
  const currentIskconItem = useMediaStore(
    useCallback(
      state => {
        if (type !== ItemTypes.ISKCON || !sourceId) return null;
        return (
          state.iskconFiles.find(file => file.source_id === sourceId) ||
          state.iskconFolderEntries.find(file => file.source_id === sourceId) ||
          null
        );
      },
      [sourceId, type],
    ),
  );
  const iskconFolderEntries = useMediaStore(
    useCallback(
      state =>
        type === ItemTypes.ISKCON
          ? state.iskconFolderEntries
          : EMPTY_ISKCON_FOLDER_ENTRIES,
      [type],
    ),
  );
  const menuItem =
    type === ItemTypes.ISKCON && currentIskconItem
      ? {...item, ...currentIskconItem}
      : item;

  // A row out of the Iskcon browser's scraped listing rather than our DB:
  // folders exist only on audio.iskcondesiretree.com, so there is nothing to
  // select, assign, categorise or put in a menu — a tap just walks into them.
  // DB-backed iskcon rows (Downloads, search, a category listing) never carry
  // `kind`, so they keep behaving exactly as before.
  const isIskconFolder = type === ItemTypes.ISKCON && item?.kind === 'folder';

  const renderCount = useRef(0);
  renderCount.current++;
  logRender('BASE ITEM', renderCount.current, item?.type, sourceId);

  const selected = useSelectionStore(
    useCallback(
      state =>
        state.selectedItems.some(i => i.id === sourceId && i.type === type),
      [sourceId, type],
    ),
  );

  // dbId/file_path/title ride along for bulk actions (delete needs the
  // internal PK + local path to unlink downloads; Assign never needed them,
  // only id/type/subtype). source_type/source_id are the note's own origin —
  // bulk Move needs them to tell notebook notes (movable) from notes attached
  // to a drive/youtube/device item (not movable), and to know which notebook
  // the selection is currently in.
  const selectionEntry = useMemo(
    () => ({
      id: sourceId,
      type,
      subtype,
      dbId: item?.id,
      file_path: item?.file_path,
      title: item?.title,
      source_type: item?.source_type,
      source_id: item?.source_id,
    }),
    [
      sourceId,
      type,
      subtype,
      item?.id,
      item?.file_path,
      item?.title,
      item?.source_type,
      item?.source_id,
    ],
  );

  const toggleSelection = useCallback(() => {
    setSelectedItems(prev =>
      prev.some(i => i.id === sourceId && i.type === type)
        ? prev.filter(i => !(i.id === sourceId && i.type === type))
        : [...prev, selectionEntry],
    );
  }, [setSelectedItems, sourceId, type, selectionEntry]);

  // Selection is an explicit control now. Tapping the row itself must remain
  // free to open a folder, playlist, player or note even while the global
  // selection header is visible. The radio starts selection mode when needed
  // and keeps the existing cross-screen selection semantics.
  const handleRadioPress = useCallback(
    event => {
      event?.stopPropagation?.();
      const {selectionMode} = useSelectionStore.getState();

      if (!selectionMode) setSelectionMode(true);
      toggleSelection();
    },
    [setSelectionMode, sourceId, type, toggleSelection],
  );

  const handleItemLongPress = useCallback(() => {
    if (isIskconFolder) return;
    const {selectionMode} = useSelectionStore.getState();
    if (!selectionMode) {
      setSelectedItems([selectionEntry]);
      setSelectionMode(true);
    }
  }, [setSelectedItems, setSelectionMode, selectionEntry, isIskconFolder]);

  const handleYoutubePress = useCallback(() => {
    const {videos, items} = useMediaStore.getState();
    if (item.type === 'youtube_playlist') {
      navigationRef.navigate('PlaylistView', {
        playListId: item.source_id,
        playListInfo: item,
      });
    } else {
      const dataSource = screen === ScreenTypes.IN ? videos : items;
      if (screen === 'search' || !dataSource || dataSource.length === 0) {
        navigationRef.navigate('BacePlayer', {item});
        return;
      }
      const videoItems = dataSource.filter(i => i.type !== 'youtube_playlist');
      const startingIndex = videoItems.findIndex(
        i => i.source_id === item.source_id,
      );
      navigationRef.navigate('BacePlayer', {
        items: videoItems,
        currentIndex: startingIndex,
      });
    }
  }, [item, screen]);

  const handleDevicePress = useCallback(async () => {
    const {validDeviceIds, playableDeviceFiles} = useMediaStore.getState();

    // Files whose bytes are gone are listed now instead of hidden, so a tap
    // on one has to say why nothing plays — and offer the way back when
    // there is a copy on Drive to fetch.
    const present = !!validDeviceIds[item.source_id];
    const playable = isAudioOrVideo(item.mimeType);

    if (!playable) {
      // Nothing this app plays. A missing one still gets the recovery alert,
      // which decides for itself whether there is a Drive copy to offer and
      // can clear the row either way; a present one does nothing on tap, as
      // it always has.
      if (!present) offerSharedCopyDownload(item);
      return;
    }

    // A Drive copy is an address like any other, so a file whose bytes are
    // gone plays straight from it rather than insisting on a download first —
    // the same streaming path a drive_file takes. Downloading is still offered
    // from the row's menu for anyone who wants it offline.
    if (!present && !item.drive_file_id) {
      // "Not present" is what the last sweep concluded, and the sweep runs
      // one file at a time in the background — so a file that was moved and
      // can be found again by its fingerprint may simply not have been
      // reached yet. A tap is someone waiting for this particular recording,
      // which makes it the right moment to look for that one now rather than
      // in its turn. retry is what gets past the memo of files already
      // searched for and not found this run.
      //
      // Only then the Drive offer, which is the honest answer once the file
      // really cannot be found.
      const repaired = await repairDeviceFile(item, {retry: true});
      if (!repaired) {
        offerSharedCopyDownload(item);
        return;
      }

      // The row in memory still holds the address that failed; the repaired
      // one is in the database. Handing the player the fresh path is what
      // makes this tap play rather than the next one.
      navigationRef.navigate('BacePlayer', {
        item: {...item, file_path: repaired},
      });

      // One file moved is rarely one file moved — a folder renamed takes
      // every recording in it. Handing the list back to setDeviceFiles
      // re-runs the presence check and puts the rows that are still missing
      // through the repair sweep, so the rest of that folder is found in the
      // background instead of one tap at a time.
      //
      // The same array back, so this costs the checks and not a re-render.
      useMediaStore.getState().setDeviceFiles(prev => prev);
      return;
    }

    // The playable list, not just the present ones: a streamable file belongs in
    // the queue with everything else, both so it can be reached by playing
    // through the list and so tapping it does not strand the player on a
    // playlist of one.
    const startingIndex = playableDeviceFiles.findIndex(
      f => f.source_id === item.source_id,
    );
    // A row can be playable and still be absent from that list — it is rebuilt
    // asynchronously — so start the player on the item itself rather than at
    // index -1, which plays nothing.
    if (startingIndex < 0) {
      navigationRef.navigate('BacePlayer', {item});
      return;
    }
    navigationRef.navigate('BacePlayer', {
      items: playableDeviceFiles,
      currentIndex: startingIndex,
    });
  }, [item, screen]);

  const handleDrivePress = useCallback(() => {
    console.log(item);
    if (item.mimeType === 'application/vnd.google-apps.folder') {
      //   onFolderPress is passed down: GoogleDriveViewer → BaseMediaListComponent → BaseItem
      if (onFolderPress) {
        onFolderPress(item);
      } else {
        // Fallback: old behaviour for any context that doesn't pass onFolderPress.
        // (e.g. search results screen rendering drive items)
        // useLoadingStore.setState({loading:true});
        requestAnimationFrame(() => {
          setTimeout(() => {
            setFolderStack(prevStack => {
              const last = prevStack[prevStack.length - 1];
              if (last && last.source_id === item.source_id) return prevStack;
              return [
                ...prevStack,
                {source_id: item.source_id, title: item.title},
              ];
            });
            navigationRef.dispatch(
              StackActions.push('GoogleDriveViewer', {
                driveInfo: item,
              }),
            );
          }, 0);
        });
      }
    } else {
      handleDriveFilePress();
    }
  }, [item, onFolderPress]);

  const handleDriveFilePress = useCallback(async () => {
    const {nonFolderFiles, nonFolderFilesInside, driveLinksList, data} =
      useMediaStore.getState();
    // Use store's file_path — item prop may be stale (e.g. GoogleDriveViewer local state)
    const storeFile =
      driveLinksList.find(f => f.source_id === item.source_id) ||
      data.find(f => f.source_id === item.source_id);
    const filePath = storeFile?.file_path ?? item.file_path ?? null;

    if (isAudioOrVideo(item.mimeType)) {
      // No file_path check on the way in any more: audio and video stream from
      // Drive, so a row with nothing on disk is playable too. The player works
      // out where the bytes come from — local copy, stream, or neither when
      // there's no connection — because every other route into it (queue,
      // history, a note's timestamp) needs the same answer.
      const dataSource =
        screen === ScreenTypes.IN ? nonFolderFilesInside : nonFolderFiles;
      if (screen === 'search' || !dataSource || dataSource.length === 0) {
        navigationRef.navigate('BacePlayer', {item});
        return;
      }
      const startingIndex = dataSource.findIndex(
        f => f.source_id === item.source_id,
      );
      // A row the queue doesn't contain (a search result, a stale list) would
      // otherwise start the player at index -1 and play nothing at all.
      if (startingIndex < 0) {
        navigationRef.navigate('BacePlayer', {item});
        return;
      }
      navigationRef.navigate('BacePlayer', {
        items: dataSource,
        currentIndex: startingIndex,
      });
    } else if (filePath) {
      // Everything else still opens in another app, which needs real bytes on
      // disk — there is nothing to hand a viewer but a path.
      if (!(await RNFS.exists(filePath))) {
        ToastAndroid.show('Download is no longer on this device', ToastAndroid.SHORT);
        return;
      }
      FileViewer.open(filePath, {showOpenWithDialog: true}).catch(() => {
        Alert.alert(
          'Could not open file.',
          'You do not have a proper app to view this file',
        );
      });
    } else {
      // Anything not played in the app is handed to another one as a path, so
      // streaming doesn't help — it needs real bytes on disk.
      Alert.alert('Not downloaded', 'Download this file to open it.', [
        {text: 'Cancel', style: 'cancel'},
        {text: 'Download', onPress: () => enqueueDriveDownload(item)},
      ]);
    }
  }, [item, screen]);

  const handleIskconPress = useCallback(() => {
    // Browsing the site's tree: a folder row goes deeper instead of playing.
    if (item?.kind === 'folder') {
      onFolderPress?.(item);
      return;
    }
    // DB rows only exist for files that were played or downloaded, so
    // file_path is always set (remote URL until a local copy exists).
    const folderFiles =
      currentRoute === 'IskconFolderViewer'
        ? iskconFolderEntries.filter(entry => entry?.kind !== 'folder')
        : null;
    playIskconFile(item, item.file_path, folderFiles);
  }, [currentRoute, iskconFolderEntries, item, onFolderPress]);

  const handleNotebookPress = useCallback(() => {
    navigationRef.navigate('NotebookNotesScreen', {notebook: item});
  }, [item]);

  const handleNotePress = useCallback(() => {
    item.source_type === 'notebook'
      ? handleNBNotePress(item)
      : handleMediaNotePress();
  }, [item]);

  const handleCategoryPress = useCallback(() => {
    navigationRef.navigate('CategoryDetailScreen', {item});
  }, [item]);

  const handleMediaNotePress = useCallback(() => {
    setSelectedNote(item);
    const targetScreen = 'BacePlayer';
    if (currentRoute === targetScreen || currentRoute === 'ItemNotesScreen') {
      navigationRef.goBack();
      setActiveNoteId(item.rowid);
    } else if (
      currentRoute === 'Notes' ||
      currentRoute === 'All Notes' ||
      currentRoute === 'NotesListScreen' ||
      // Navigate, not replace: a mentor taps a note in the day report to read
      // it against the lecture, and replacing threw the day away with no way
      // back to it.
      currentRoute === 'DayReport'
    ) {
      navigationRef.navigate(targetScreen, {
        item: item.relatedItem,
        currentNoteId: item.rowid,
        pauseOnStart: true,
      });
    } else {
      navigationRef.dispatch(
        StackActions.replace(targetScreen, {
          item: item.relatedItem,
          currentNoteId: item.rowid,
          pauseOnStart: true,
        }),
      );
    }
  }, [item]);

  const handleNBNotePress = useCallback(
    item => {
      try {
        if (item) {
          setSelectedNote(item);
          setActiveNoteId(item.rowid);
          navigationRef.navigate('NotesSectionWithBack');
        }
      } catch (error) {
        console.error('Error loading note:', error);
        Alert.alert('Error', 'Failed to load note');
      }
    },
    [item],
  );

  const handlePress = useCallback(() => {
    const {selectionMode: activeSelectionMode} = useSelectionStore.getState();
    const isPlayableSelectionRow =
      (type === ItemTypes.YOUTUBE && item?.type !== 'youtube_playlist') ||
      (type === ItemTypes.DRIVE &&
        item?.mimeType !== 'application/vnd.google-apps.folder' &&
        isAudioOrVideo(item?.mimeType)) ||
      (type === ItemTypes.DEVICE && isAudioOrVideo(item?.mimeType)) ||
      (type === ItemTypes.ISKCON && !isIskconFolder);

    if (
      activeSelectionMode &&
      (type === ItemTypes.NOTE || isPlayableSelectionRow)
    ) {
      ToastAndroid.show(
        'Press the radio button to select files',
        ToastAndroid.SHORT,
      );
      return;
    }

    const action = typeConfigMap[type]?.onPress;
    if (action) action();

    if (isIskconFolder) return;

    setActiveItem({
      sourceId: sourceId,
      sourceType: item?.type || type,
      item: item,
    });
  }, [item, type, isIskconFolder, setActiveItem, sourceId]);

  // Only ever populated while a mentor has a mentee selected, and keyed on the
  // same id the assignment was created with — so for every other list, and for
  // any row that was never assigned, this is undefined and the row below is
  // exactly what it always was.
  const assignment = useAssignmentStatusStore(
    state => state.byVideoId[String(sourceId)],
  );

  // A playlist or a folder is a container, not something with a runtime, so
  // there is no progress to plot along its foot.
  const isContainer =
    item?.type === 'youtube_playlist' ||
    item?.mimeType === 'application/vnd.google-apps.folder';

  const renderItem = () => {
    // itemComponent wins when a list supplies its own row visual — the rest
    // of this component (press dispatch, selection, menu) is unchanged, so
    // such a row behaves exactly like every other item in the app.
    const Component = itemComponent ?? typeConfigMap[type]?.Component;
    return Component ? (
      <Component item={item} screen={screen} selectionMode={selectionMode} />
    ) : null;
  };

  const renderBaseMenu = () => {
    // Nothing in the menu applies to a remote folder — and unlike the per-type
    // answer below, this has to hold even when an itemComponent override is in
    // play.
    if (isIskconFolder) return false;
    // Otherwise a caller-supplied visual can't be carrying its own menu, so
    // the per-type answer must not suppress one here — drive says false only
    // because DriveItem renders BaseMenu itself, and DriveItem is exactly
    // what an override replaces. Without this, swapping the visual silently
    // takes the menu away from every drive row in that list.
    if (itemComponent) return true;
    const showMenuFn = typeConfigMap[type]?.showMenu;
    return showMenuFn ? showMenuFn(item, screen) : true;
  };

  const typeConfigMap = {
    [ItemTypes.YOUTUBE]: {
      Component: YouTubeItem,
      onPress: handleYoutubePress,
      showMenu: () => true,
    },
    [ItemTypes.DEVICE]: {
      Component: DeviceItem,
      onPress: handleDevicePress,
      // A copy in Drive counts as much as bytes on disk. Gating on file_path
      // alone made sense when a pathless device file was simply broken, but an
      // assigned one arrives that way by design — the row exists so the mentee
      // can fetch it — and the menu is where Download and Delete live. Hiding
      // it left the row with a tap and nothing else.
      showMenu: item => !!item.file_path || !!item.drive_file_id,
    },
    // Same arrangement as DRIVE below: the type's own row visual renders its
    // own BaseMenu — IskconItem has to, because it swaps that menu for a
    // download progress indicator, and only the row stays mounted for the
    // whole download. A list that supplies its own visual instead (Downloads,
    // via DownloadCard) gets the menu back through the itemComponent override
    // in renderBaseMenu, exactly as Drive rows do there.
    [ItemTypes.ISKCON]: {
      Component: IskconItem,
      onPress: handleIskconPress,
      showMenu: () => true,
    },
    [ItemTypes.DRIVE]: {
      Component: DriveItem,
      onPress: handleDrivePress,
      showMenu: () => true,
    },
    [ItemTypes.NOTEBOOK]: {
      Component: NotebookItem,
      onPress: handleNotebookPress,
      showMenu: () => true,
    },
    [ItemTypes.NOTE]: {
      Component: NoteItem,
      onPress: handleNotePress,
      // Never for someone else's note. Every entry in that menu but the two
      // share ones writes to this device's own notes table, and a mentee's
      // rowid matches nothing there - Delete asked for a destructive confirm
      // and then silently did nothing, which is a worse answer than not
      // offering it. Reading one is still a tap on the row, and sharing it
      // moved to the long-press header.
      showMenu: () => screen && !isMenteeNoteRef(sourceId),
    },
    [ItemTypes.CATEGORY]: {
      Component: CategoryItem,
      onPress: handleCategoryPress,
      showMenu: () => false,
    },
  };

  return (
    <Pressable
      onPress={handlePress}
      onLongPress={handleItemLongPress}
      delayLongPress={400}
      activeOpacity={0.5}
      android_ripple={{color: '#eee'}}
      style={[
        styles.wrapper,
        selected && styles.selected,
        // Only when the bar is actually there, so no other list gains height.
        assignment && !isContainer && styles.rowWithStatusBar,
      ]}>
      {selectionMode && !isIskconFolder && (
        <Pressable
          onPressIn={event => event.stopPropagation?.()}
          onPress={handleRadioPress}
          hitSlop={8}
          accessibilityRole="radio"
          accessibilityState={{selected}}
          accessibilityLabel={selected ? 'Deselect item' : 'Select item'}
          style={styles.selectionControl}>
          <Ionicons
            name={selected ? 'radio-button-on' : 'radio-button-off'}
            size={22}
            color={selected ? '#2563eb' : '#9ca3af'}
          />
        </Pressable>
      )}
      {/* Wrapped in a column only when there is something to add underneath.
          The wrapper is a row, and every row visual is built for being its
          direct child — leaving that untouched in the ordinary case keeps this
          out of the layout of every list in the app. */}
      {renderItem()}
      <View style={styles.menuWrapper}>
        {!selectionMode && renderBaseMenu() && (
          <BaseMenu item={menuItem} type={type} screen={screen} />
        )}
      </View>
      {/* Absolutely positioned along the row's foot, so it adds no height and
          the row keeps the layout every list already expects. */}
      {!isContainer && <AssignmentStatusStrip assignment={assignment} />}
    </Pressable>
  );
};

export default React.memo(BaseItem);
const styles = StyleSheet.create({
  wrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    paddingVertical: 8,
    paddingLeft: 10,
    borderBottomWidth: 0.5,
    borderBottomColor: '#ccc',
    backgroundColor: '#fff',
  },
  selectionControl: {
    width: 34,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 4,
  },
  menuWrapper: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  selected: {
    backgroundColor: '#d6e8ff',
  },
  // The bar is absolute at the row's foot, so it would otherwise sit hard
  // against the content above it. Extra bottom padding is what opens the gap:
  // a margin on the bar itself does nothing when it is anchored to bottom: 0.
  rowWithStatusBar: {
    paddingBottom: 12,
  },
});
