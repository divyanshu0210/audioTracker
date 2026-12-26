import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  FlatList,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import {Gesture, GestureDetector} from 'react-native-gesture-handler';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import {fetchPurport, mayHavePurport} from './verses/purport';
import {lookup} from './verses/corpusText';
import {
  getBook,
  getBookChapters,
  getBookRecords,
  getChapterRecords,
  getChapterTextCount,
  getSongbookIndex,
  getTextNumber,
  LIBRARY_BOOKS,
} from './scriptureLibraryData';
import {getChapterTitle} from './scriptureChapterTitles';

const Stack = createNativeStackNavigator();
const BOOK_MARKS = {bg: 'BG', sb: 'भागवत', cc: 'चैतन्य'};

function ScreenFrame({children}) {
  return <SafeAreaView style={styles.screen}>{children}</SafeAreaView>;
}

function formatTranslationStanzas(value) {
  return String(value || '').replace(/\s+(?=\d+\s*\))/g, '\n');
}

function PageHeading({title, subtitle, meta, onBack}) {
  return (
    <View style={[styles.pageHeading, meta && styles.pageHeadingDetailed]}>
      {onBack ? (
        <TouchableOpacity onPress={onBack} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Back">
          <MaterialCommunityIcons name="arrow-left" size={23} color="#27231e" />
        </TouchableOpacity>
      ) : null}
      <View style={styles.headingCopy}>
        <Text style={styles.pageTitle}>{title}</Text>
        {!!subtitle && <Text numberOfLines={meta ? 2 : undefined} style={styles.pageSubtitle}>{subtitle}</Text>}
        {!!meta && <Text numberOfLines={1} style={styles.pageMeta}>{meta}</Text>}
      </View>
    </View>
  );
}

function BookTile({book, onPress, compact = false}) {
  const isBhagavatamCanto = book.group === 'sb';
  const isCaitanyaCaritamrita = book.group === 'cc';
  const isNamedTextTile = isBhagavatamCanto || isCaitanyaCaritamrita;
  return (
    <TouchableOpacity
      activeOpacity={0.82}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${book.title}, ${book.short}`}>
      <View style={[styles.bookTile, compact && styles.bookTileCompact, isNamedTextTile && styles.namedTextTile, {borderColor: `${book.color}38`}]}>
        {isNamedTextTile ? (
          <View style={[styles.namedTextZone, {backgroundColor: `${book.color}18`}]}>
            {isBhagavatamCanto ? (
              <>
                <Text style={[styles.ccTileName, {color: book.color}]}>Canto {book.number}</Text>
                <Text style={styles.cantoName}>{book.cantoName}</Text>
              </>
            ) : (
              <Text style={[styles.ccTileName, {color: book.color}]}>{book.short}</Text>
            )}
          </View>
        ) : (
          <View style={[styles.bookMark, {backgroundColor: `${book.color}18`}]}>
            <Text numberOfLines={1} style={[styles.bookMarkText, {color: book.color}]}>{BOOK_MARKS[book.group]}</Text>
          </View>
        )}
        {!isNamedTextTile && (
          <>
            <Text numberOfLines={compact ? 1 : 2} style={styles.bookName}>{book.title}</Text>
            <Text style={[styles.bookShort, {color: book.color}]}>{book.short}</Text>
          </>
        )}
      </View>
    </TouchableOpacity>
  );
}

function BookShelf({title, books, navigation}) {
  return (
    <View style={styles.shelf}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelfContent}>
        {books.map(book => (
          <BookTile key={book.key} book={book} compact onPress={() => navigation.navigate('LibraryChapters', {bookKey: book.key})} />
        ))}
      </ScrollView>
    </View>
  );
}

function LibraryHome({navigation}) {
  const bg = LIBRARY_BOOKS[0];
  return (
    <ScreenFrame>
      <ScrollView contentContainerStyle={styles.homeContent}>
        <TouchableOpacity
          activeOpacity={0.84}
          onPress={() => navigation.navigate('LibraryChapters', {bookKey: bg.key})}
          style={[styles.featureBook, {backgroundColor: '#f8f2e8'}]}>
          <View style={styles.featureCopy}>
            <Text style={styles.featureTitle}>Bhagavad-gītā · As It Is</Text>
          </View>
          <MaterialCommunityIcons name="chevron-right" size={25} color="#8b6d3c" />
        </TouchableOpacity>
        <BookShelf title="Śrīmad-Bhāgavatam" books={LIBRARY_BOOKS.filter(book => book.group === 'sb')} navigation={navigation} />
        <BookShelf title="Caitanya-caritāmṛta" books={LIBRARY_BOOKS.filter(book => book.group === 'cc')} navigation={navigation} />
        <TouchableOpacity
          activeOpacity={0.84}
          style={styles.songbookCard}
          onPress={() => navigation.navigate('LibrarySongbook')}
          accessibilityRole="button"
          accessibilityLabel="Vaishnava Songbook, songs in alphabetical order">
          <View style={styles.songbookIcon}>
            <MaterialCommunityIcons name="music-note" size={23} color="#477887" />
          </View>
          <View style={styles.songbookCopy}>
            <Text style={styles.songbookTitle}>Vaishnava Songbook</Text>
          </View>
          <MaterialCommunityIcons name="chevron-right" size={25} color="#477887" />
        </TouchableOpacity>
      </ScrollView>
    </ScreenFrame>
  );
}

function LibrarySongbook({navigation}) {
  const records = useMemo(() => getSongbookIndex(), []);
  const {fontScale} = useWindowDimensions();
  const sections = useMemo(() => {
    const grouped = new Map();
    for (const record of records) {
      const title = String(record.title || record.ref || '').trim();
      const first = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').charAt(0).toUpperCase();
      const letter = /^[A-Z]$/.test(first) ? first : '#';
      if (!grouped.has(letter)) grouped.set(letter, []);
      grouped.get(letter).push(record);
    }
    return [...grouped.entries()]
      .sort(([a], [b]) => a.localeCompare(b, 'en'))
      .map(([title, data]) => ({title, data}));
  }, [records]);
  const listRef = useRef(null);
  const rowHeight = 60 * Math.max(1, fontScale);
  const headerHeight = 28 * Math.max(1, fontScale);
  const {rows, sectionOffsets, stickyIndices} = useMemo(() => {
    const items = [];
    const offsets = [];
    const sticky = [];
    let offset = 0;
    for (const section of sections) {
      offsets.push(offset);
      sticky.push(items.length);
      items.push({type: 'header', key: `header-${section.title}`, title: section.title, offset, height: headerHeight});
      offset += headerHeight;
      for (const record of section.data) {
        items.push({type: 'song', key: record.id, record, offset, height: rowHeight});
        offset += rowHeight;
      }
    }
    return {rows: items, sectionOffsets: offsets, stickyIndices: sticky};
  }, [sections, headerHeight, rowHeight]);
  const jumpToSection = sectionIndex => {
    if (sectionOffsets[sectionIndex] == null) return;
    listRef.current?.scrollToOffset({offset: sectionOffsets[sectionIndex], animated: false});
  };
  return (
    <ScreenFrame>
      <PageHeading title="Vaishnava Songbook" subtitle={``} onBack={navigation.goBack} />
      <View style={styles.songbookListBody}>
        <FlatList
          ref={listRef}
          style={styles.songList}
          data={rows}
          keyExtractor={item => item.key}
          getItemLayout={(_data, index) => ({length: rows[index].height, offset: rows[index].offset, index})}
          contentContainerStyle={styles.songListContent}
          stickyHeaderIndices={stickyIndices}
          renderItem={({item}) => item.type === 'header' ? (
            <View style={[styles.songSectionHeader, {height: headerHeight}]}><Text style={styles.songSectionLetter}>{item.title}</Text></View>
          ) : (
            <TouchableOpacity
              style={[styles.songRow, {height: rowHeight}]}
              onPress={() => navigation.navigate('LibraryVerse', {bookKey: 'songbook', verseId: item.record.id})}
              accessibilityRole="button"
              accessibilityLabel={`${item.record.title || item.record.ref}${item.record.author ? `, ${item.record.author}` : ''}`}>
              <View style={styles.songRowCopy}>
                <Text numberOfLines={1} style={styles.songTitle}>{item.record.title || item.record.ref}</Text>
                {!!item.record.author && <Text numberOfLines={1} style={styles.songAuthor}>{item.record.author}</Text>}
              </View>
              <MaterialCommunityIcons name="chevron-right" size={23} color="#aaa39a" />
            </TouchableOpacity>
          )}
        />
        <View style={styles.alphabetRail}>
          {sections.map((section, index) => (
            <TouchableOpacity
              key={section.title}
              style={styles.alphabetLetterTouch}
              accessibilityRole="button"
              accessibilityLabel={`Jump to ${section.title}`}
              onPress={() => jumpToSection(index)}>
              <Text style={styles.alphabetLetter}>{section.title}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </ScreenFrame>
  );
}

function LibraryChapters({navigation, route}) {
  const book = getBook(route.params?.bookKey);
  const chapters = useMemo(() => (book ? getBookChapters(book.key) : []), [book?.key]);
  if (!book) return <ScreenFrame><PageHeading title="Book unavailable" onBack={navigation.goBack} /></ScreenFrame>;
  const headingTitle = book.group === 'sb'
    ? `${book.short}: ${book.cantoName}`
    : book.title;
  const headingSubtitle = book.group === 'sb'
    ? book.title
    : book.group === 'cc'
      ? book.short
      : 'As It Is';
  return (
    <ScreenFrame>
      <PageHeading title={headingTitle} subtitle={headingSubtitle} onBack={navigation.goBack} />
      <FlatList
        data={chapters}
        keyExtractor={item => String(item.number)}
        contentContainerStyle={styles.listContent}
        renderItem={({item}) => (
          <TouchableOpacity
            style={styles.chapterRow}
            onPress={() => navigation.navigate('LibraryTexts', {bookKey: book.key, chapter: item.number})}
            accessibilityRole="button">
            <View style={styles.chapterNumber}><Text style={styles.chapterNumberText}>{item.number}</Text></View>
            <View style={styles.rowCopy}><Text numberOfLines={2} style={styles.rowTitle}>Chapter {item.number}{getChapterTitle(book.key, item.number) ? `: ${getChapterTitle(book.key, item.number)}` : ''}</Text><Text style={styles.rowSubtitle}>{getChapterTextCount(item.records)} texts</Text></View>
            <MaterialCommunityIcons name="chevron-right" size={23} color="#aaa39a" />
          </TouchableOpacity>
        )}
      />
    </ScreenFrame>
  );
}

function LibraryTexts({navigation, route}) {
  const {bookKey, chapter} = route.params || {};
  const book = getBook(bookKey);
  const records = useMemo(() => book ? getChapterRecords(book.key, chapter) : [], [book?.key, chapter]);
  const chapterTitle = book ? getChapterTitle(book.key, chapter) : null;
  return (
    <ScreenFrame>
      <PageHeading
        title={`Chapter ${chapter}${chapterTitle ? ` · ${chapterTitle}` : ''}`}
        meta={book ? `${book.title} · ${records.length} texts` : ''}
        onBack={navigation.goBack}
      />
      <FlatList
        data={records}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.listContent}
        renderItem={({item}) => (
          <TouchableOpacity
            style={styles.textRow}
            onPress={() => navigation.navigate('LibraryVerse', {bookKey, verseId: item.id})}
            accessibilityRole="button">
            <View style={styles.textRowHeading}><Text style={styles.textNumber}>Text {getTextNumber(item)}</Text><MaterialCommunityIcons name="chevron-right" size={20} color="#aaa39a" /></View>
            {!!item.translation && <Text numberOfLines={3} style={styles.translationPreview}>{item.translation}</Text>}
          </TouchableOpacity>
        )}
      />
    </ScreenFrame>
  );
}

function LibraryVerse({navigation, route}) {
  const {bookKey, verseId} = route.params || {};
  const book = getBook(bookKey);
  const records = useMemo(() => book ? getBookRecords(book.key) : [], [book?.key]);
  const index = records.findIndex(record => record.id === verseId);
  const current = index >= 0 ? records[index] : lookup(verseId);
  const [purport, setPurport] = useState('');
  const [purportState, setPurportState] = useState('idle');
  const [songHindi, setSongHindi] = useState(false);
  const navigationRef = useRef(navigation);
  navigationRef.current = navigation;

  useEffect(() => {
    let active = true;
    setPurport('');
    if (!mayHavePurport(verseId)) { setPurportState('none'); return () => { active = false; }; }
    setPurportState('loading');
    fetchPurport(verseId).then(value => {
      if (!active) return;
      setPurport(value);
      setPurportState(value ? 'ready' : 'none');
    }).catch(() => { if (active) setPurportState('failed'); });
    return () => { active = false; };
  }, [verseId]);

  const move = direction => {
    const next = records[index + direction];
    if (next) navigationRef.current.replace('LibraryVerse', {
      bookKey,
      verseId: next.id,
      navigationDirection: direction > 0 ? 'next' : 'previous',
    });
  };
  const swipeGesture = useMemo(() => Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-5, 5])
    .failOffsetY([-10, 10])
    .onEnd(event => {
      // Use the completed drag's direction. Velocity only decides very short
      // flicks, so an end-of-gesture recoil cannot reverse a clear swipe.
      const direction = Math.abs(event.translationX) >= 16
        ? event.translationX < 0 ? 1 : -1
        : Math.abs(event.velocityX) >= 160
          ? event.velocityX < 0 ? 1 : -1
          : 0;
      const next = direction ? records[index + direction] : null;
      if (next) navigationRef.current.replace('LibraryVerse', {
        bookKey,
        verseId: next.id,
        navigationDirection: direction > 0 ? 'next' : 'previous',
      });
    }), [records, index, bookKey]);

  if (!current) return <ScreenFrame><PageHeading title="Text unavailable" onBack={navigation.goBack} /></ScreenFrame>;
  const stanzaStarts = bookKey === 'songbook' ? new Set(current.stanzaStarts || []) : null;
  const stanzaNumbers = bookKey === 'songbook' ? current.stanzaNumbers || {} : {};
  const devanagari = Array.isArray(current.devanagari)
    ? current.devanagari
    : current.devanagari
      ? current.devanagari.replace(/(।)\s*/g, '$1\n').split('\n').map(line => line.trim()).filter(Boolean)
      : [];
  const transliteration = Array.isArray(current.lines)
    ? current.lines.map((line, i) => `${stanzaStarts?.has(i) ? '\n' : ''}${stanzaNumbers[i] != null ? `(${stanzaNumbers[i]})\n` : ''}${line}`).join('\n')
    : current.lines || '';
  const isSongbook = bookKey === 'songbook';
  const showHindi = isSongbook && !!devanagari.length && (songHindi || !transliteration);
  return (
    <ScreenFrame>
      <GestureDetector gesture={swipeGesture}>
      <View style={styles.detailScreen}>
      <View style={styles.detailHeader}>
        <TouchableOpacity onPress={navigation.goBack} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Back"><MaterialCommunityIcons name="arrow-left" size={23} color="#27231e" /></TouchableOpacity>
        <View style={styles.headingCopy}><Text style={styles.detailRef}>{current.ref}</Text></View>
        {isSongbook && !!devanagari.length && !!transliteration && (
          <TouchableOpacity
            style={styles.songScriptButton}
            onPress={() => setSongHindi(value => !value)}
            accessibilityRole="button"
            accessibilityLabel={showHindi ? 'Show song in Roman script' : 'Show song in Devanagari'}>
            <Text style={styles.songScriptButtonText}>{showHindi ? 'En' : 'Hi'}</Text>
          </TouchableOpacity>
        )}
        <View style={styles.detailArrows}>
          <TouchableOpacity disabled={index <= 0} onPress={() => move(-1)} style={styles.arrowButton}><MaterialCommunityIcons name="chevron-left" size={25} color={index <= 0 ? '#d6d0c8' : '#51493f'} /></TouchableOpacity>
          <TouchableOpacity disabled={index < 0 || index >= records.length - 1} onPress={() => move(1)} style={styles.arrowButton}><MaterialCommunityIcons name="chevron-right" size={25} color={index < 0 || index >= records.length - 1 ? '#d6d0c8' : '#51493f'} /></TouchableOpacity>
        </View>
      </View>
      <ScrollView style={styles.detailScroll} contentContainerStyle={styles.detailContent}>
        {(!isSongbook || showHindi) && !!devanagari.length && <View style={styles.verseBlock}>{devanagari.map((line, i) => {
          const aligned = devanagari.length === current.lines?.length;
          const number = aligned ? stanzaNumbers[i] : null;
          return <React.Fragment key={i}>
            {number != null && <Text style={[styles.stanzaNumber, stanzaStarts?.has(i) && styles.stanzaStart]}>({number})</Text>}
            <Text style={[styles.devanagari, aligned && number == null && stanzaStarts?.has(i) && styles.stanzaStart]}>{line}</Text>
          </React.Fragment>;
        })}</View>}
        {(!isSongbook || !showHindi) && !!transliteration && <View style={styles.verseBlock}><Text style={styles.detailSection}>Transliteration</Text><Text style={styles.transliteration}>{transliteration}</Text></View>}
        {!!current.translation && <View style={styles.verseBlock}><Text style={styles.detailSection}>Translation</Text><Text style={styles.translation}>{formatTranslationStanzas(current.translation)}</Text></View>}
        {purportState !== 'none' && <View style={styles.verseBlock}><Text style={styles.detailSection}>Purport</Text>
          {purportState === 'loading' ? <View style={styles.purportLoading}><ActivityIndicator size="small" color="#806331" /><Text style={styles.purportHint}>Loading purport…</Text></View> : null}
          {purportState === 'ready' ? <Text style={styles.translation}>{purport}</Text> : null}
          {purportState === 'failed' ? <Text style={styles.purportHint}>Purport could not be loaded. Check your connection and reopen this text.</Text> : null}
        </View>}
      </ScrollView>
      </View>
      </GestureDetector>
    </ScreenFrame>
  );
}

export default function ScriptureLibrary() {
  return (
    <Stack.Navigator screenOptions={{headerShown: false, animation: 'slide_from_right'}}>
      <Stack.Screen name="LibraryHome" component={LibraryHome} />
      <Stack.Screen name="LibrarySongbook" component={LibrarySongbook} />
      <Stack.Screen name="LibraryChapters" component={LibraryChapters} />
      <Stack.Screen name="LibraryTexts" component={LibraryTexts} />
      <Stack.Screen
        name="LibraryVerse"
        component={LibraryVerse}
        options={({route}) => ({
          animation: route.params?.navigationDirection === 'previous'
            ? 'slide_from_left'
            : 'slide_from_right',
        })}
      />
    </Stack.Navigator>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: '#fff'},
  homeContent: {paddingHorizontal: 17, paddingTop: 13, paddingBottom: 30},
  pageHeading: {minHeight: 62, flexDirection: 'row', alignItems: 'center', marginBottom: 16},
  pageHeadingDetailed: {minHeight: 96, paddingVertical: 10, marginBottom: 12},
  backButton: {width: 42, height: 42, alignItems: 'center', justifyContent: 'center', marginRight: 6},
  headingCopy: {flex: 1},
  pageTitle: {fontSize: 19, lineHeight: 24, fontWeight: '700', color: '#28231d'},
  pageSubtitle: {fontSize: 13, color: '#82796e', marginTop: 3},
  pageMeta: {fontSize: 12, color: '#9a9187', marginTop: 3},
  sectionTitle: {fontSize: 17, fontWeight: '700', color: '#302a23', marginBottom: 10, marginTop: 3},
  featureBook: {borderRadius: 16, minHeight: 72, paddingHorizontal: 15, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', marginBottom: 24},
  featureCopy: {flex: 1},
  featureTitle: {fontSize: 19, fontWeight: '700', color: '#322a20'},
  songbookCard: {minHeight: 76, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: '#eaf3f4', borderRadius: 14, flexDirection: 'row', alignItems: 'center', marginTop: 1, marginBottom: 8},
  songbookIcon: {width: 42, height: 42, borderRadius: 12, backgroundColor: '#d6e8ea', alignItems: 'center', justifyContent: 'center'},
  songbookCopy: {flex: 1, marginHorizontal: 12},
  songbookTitle: {fontSize: 16, fontWeight: '700', color: '#29434a'},
  songbookListBody: {flex: 1, flexDirection: 'row'},
  songList: {flex: 1},
  songListContent: {paddingLeft: 16, paddingBottom: 24},
  songSectionHeader: {height: 28, justifyContent: 'center', paddingHorizontal: 2, backgroundColor: '#f7f5f2'},
  songSectionLetter: {fontSize: 13, fontWeight: '700', color: '#8a5a3c'},
  alphabetRail: {width: 32, alignItems: 'stretch', borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: '#ece8e2'},
  alphabetLetterTouch: {flex: 1, alignItems: 'center', justifyContent: 'center'},
  alphabetLetter: {fontSize: 10, fontWeight: '600', color: '#5b5146'},
  shelf: {marginBottom: 24},
  shelfContent: {paddingRight: 16, gap: 10},
  bookTile: {width: 158, minHeight: 158, borderRadius: 14, borderWidth: 1, padding: 12, backgroundColor: '#fff', justifyContent: 'space-between'},
  bookTileCompact: {width: 142, minHeight: 145},
  namedTextTile: {justifyContent: 'center'},
  bookMark: {height: 76, borderRadius: 10, alignItems: 'center', justifyContent: 'center', overflow: 'hidden'},
  namedTextZone: {height: 119, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8},
  ccTileName: {fontSize: 16, lineHeight: 22, fontWeight: '700', textAlign: 'center'},
  bookMarkText: {fontSize: 20, fontWeight: '700', paddingHorizontal: 5},
  cantoName: {fontSize: 13, fontWeight: '600', color: '#403a33', textAlign: 'center', marginTop: 10},
  bookName: {fontSize: 13, fontWeight: '600', color: '#403a33', marginTop: 10},
  bookShort: {fontSize: 12, fontWeight: '700', marginTop: 4},
  listContent: {paddingHorizontal: 16, paddingBottom: 24},
  chapterRow: {minHeight: 76, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#e9e5e0'},
  chapterNumber: {width: 42, height: 42, borderRadius: 12, backgroundColor: '#f4f1ed', alignItems: 'center', justifyContent: 'center'},
  chapterNumberText: {fontSize: 16, fontWeight: '700', color: '#51493f'},
  songRow: {minHeight: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingRight: 8, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#e9e5e0'},
  songRowCopy: {flex: 1, marginRight: 8},
  songTitle: {fontSize: 15, fontWeight: '600', color: '#302a23'},
  songAuthor: {fontSize: 11, color: '#8b8379', marginTop: 2},
  rowCopy: {flex: 1, marginHorizontal: 13},
  rowTitle: {fontSize: 15, fontWeight: '600', color: '#302a23'},
  rowSubtitle: {fontSize: 12, color: '#8b8379', marginTop: 4},
  textRow: {paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#e9e5e0'},
  textRowHeading: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
  textNumber: {fontSize: 15, fontWeight: '700', color: '#64502e'},
  translationPreview: {fontSize: 14, lineHeight: 20, color: '#514b43', marginTop: 7},
  detailHeader: {minHeight: 64, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#ebe7e1'},
  detailRef: {fontSize: 18, fontWeight: '700', color: '#302a23'},
  songScriptButton: {minWidth: 38, height: 38, borderRadius: 9, backgroundColor: '#f4f1ed', alignItems: 'center', justifyContent: 'center', marginHorizontal: 4},
  songScriptButtonText: {fontSize: 14, fontWeight: '700', color: '#51493f'},
  detailScreen: {flex: 1},
  detailArrows: {flexDirection: 'row'},
  arrowButton: {width: 39, height: 42, alignItems: 'center', justifyContent: 'center'},
  detailScroll: {flex: 1},
  detailContent: {paddingHorizontal: 20, paddingTop: 10, paddingBottom: 40},
  verseBlock: {paddingVertical: 15, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#ece8e2'},
  detailSection: {fontSize: 12, fontWeight: '700', color: '#8a7654', letterSpacing: 0.6, textTransform: 'uppercase', marginBottom: 11},
  devanagari: {fontSize: 22, lineHeight: 38, color: '#28231d', textAlign: 'center'},
  stanzaNumber: {fontSize: 16, lineHeight: 27, color: '#423b33', textAlign: 'center'},
  stanzaStart: {marginTop: 16},
  transliteration: {fontSize: 16, lineHeight: 27, color: '#423b33', textAlign: 'center'},
  translation: {fontSize: 16, lineHeight: 25, color: '#38332d'},
  purportLoading: {flexDirection: 'row', alignItems: 'center', gap: 9},
  purportHint: {fontSize: 13, lineHeight: 19, color: '#8a8379'},
});
