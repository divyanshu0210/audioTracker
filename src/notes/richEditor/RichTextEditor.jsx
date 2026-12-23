import React, {
  forwardRef,
  useEffect,
  useRef,
  useState,
  useImperativeHandle,
  useCallback,
} from 'react';
import {isMenteeNoteRef} from '../noteRef';
import {
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
  Keyboard,
  ToastAndroid,
  SafeAreaView,
  unstable_batchedUpdates,
} from 'react-native';
import {RichEditor} from 'react-native-pell-rich-editor';
import RichTextToolbar from './RichTextToolbar.jsx';
import ImageZoomModal from './ImageZoomModal.jsx';
import QuadCropperModal from '../imageCrop/QuadCropperModal.jsx';
import {
  deleteUnusedImages,
  getImageById,
  getImagesForNote,
  getNoteById,
} from '../richDB.js';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import {seekVideoTo} from '../../music/progressTrackingUtils.js';
import {generateId, useNoteController} from '../useNoteController.jsx';
import {useImagePersistence} from '../useImagePersistence.jsx';
import {cacheImageFile} from '../utils/imageFileCache.js';
import {LoadingBar} from '../../components/LoadingBar.jsx';
import {useNotesStore} from '../../stores/useNotesStore.js';
import {decodeHtmlEntities} from '../htmlText.js';

// Grey SVG placeholder that carries the REAL image dimensions as its intrinsic
// size. With `height:auto` the browser scales it exactly like the real image
// will scale → identical box → zero layout shift when the real src swaps in.
const makePlaceholder = (w, h) => {
  const W = Number(w) || 4;
  const H = Number(h) || 3;
  // viewBox is essential: without it an <img> SVG won't scale its height
  // proportionally when CSS caps the width (max-width:100% + height:auto), so
  // the placeholder collapses shorter than the real image and the scroll height
  // comes out short. With viewBox it carries an intrinsic ratio like a raster.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="100%" height="100%" fill="#e0e0e0"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};

const CUSTOM_CSS = `
  .highlight { background-color: yellow; }
  img { max-width: 100% !important; height: auto !important; display: block; }
  div[contenteditable="false"] { max-width: 100% !important; }
`;

// DEBUG: set > 0 (ms) to load the grey placeholders first and swap in the real
// images after this delay — lets you watch that placeholders reserve the correct
// box and the note stays scrollable. Set to 0 for production (single-step load).
const TEST_PLACEHOLDER_DELAY = 0;

// Insurance for async file:// image decode: pell only measures content height on
// init + input, so if an image's box settles a tick later the container can be
// left too short. A ResizeObserver re-reports height on any content size change,
// using the same OFFSET_HEIGHT message pell already listens for.
const HEIGHT_OBSERVER_JS = `
(function(){
  if (window.__heightObserverAttached) return true;
  var content = document.getElementById('content');
  if (!content || !window.ResizeObserver || !window.ReactNativeWebView) return true;
  window.__heightObserverAttached = true;
  var report = function(){
    try {
      window.ReactNativeWebView.postMessage(
        JSON.stringify({type: 'OFFSET_HEIGHT', data: content.scrollHeight})
      );
    } catch (e) {}
  };
  new ResizeObserver(report).observe(content);
})();
true;
`;

// Delegated (not per-image) click listener on the editor content container,
// so newly pasted images are covered without re-injecting per image. Capture
// phase + preventDefault/stopPropagation so tapping an image opens the zoom
// viewer instead of just placing the text cursor there.
const IMAGE_TAP_JS = `
(function(){
  if (window.__imageTapAttached) return true;
  var content = document.getElementById('content');
  if (!content || !window.ReactNativeWebView) return true;
  window.__imageTapAttached = true;
  content.addEventListener('click', function(e){
    var target = e.target;
    if (target && target.tagName === 'IMG') {
      e.preventDefault();
      e.stopPropagation();
      window.ReactNativeWebView.postMessage(
        JSON.stringify({
          type: 'IMAGE_TAP',
          data: target.src,
          imageId: target.getAttribute('data-image-id') || null
        })
      );
    }
  }, true);
})();
true;
`;

// pell reports the caret's position from node.offsetTop (see UPDATE_OFFSET_Y in
// editor.js), and that measurement gives up in exactly the cases that matter
// here: a text or empty node has no offsetTop, and a legitimate 0 is thrown away
// by its own falsy check, so no OFFSET_Y is posted and the ScrollView never
// follows. Measuring the caret's own box instead always yields something. The
// WebView never scrolls internally — its height tracks its content — so a
// viewport rect is already an offset into the note.
const SCROLL_TO_CARET_JS = `
(function(){
  var measure = function(){
    var sel = window.getSelection();
    if (!sel || !sel.rangeCount || !window.ReactNativeWebView) return;
    var node = sel.anchorNode;
    var el = node && (node.nodeType === 1 ? node : node.parentNode);
    if (!el || !el.getBoundingClientRect) return;
    window.ReactNativeWebView.postMessage(
      JSON.stringify({type: 'CARET_Y', data: el.getBoundingClientRect().top})
    );
  };
  // Two frames: one for the insert to lay out, one for the image's reserved box.
  requestAnimationFrame(function(){ requestAnimationFrame(measure); });
})();
true;
`;

// Turning on edit mode should leave you where you would carry on writing — the
// end of the note. pell's focusCurrent() instead restores the last selection it
// saw, which is wherever you were last reading, so the caret has to be placed
// deliberately.
const FOCUS_END_JS = `
(function(){
  var content = document.getElementById('content');
  if (!content) return true;
  content.focus();
  try {
    var range = document.createRange();
    range.selectNodeContents(content);
    range.collapse(false);
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  } catch (e) {}
})();
true;
`;

const SAVE_CURSOR_JS = `
(function(){
  var root = document.getElementById('content');
  var sel = window.getSelection();
  window.__versePanelCursor = null;
  if (!root || !sel || !sel.rangeCount || !root.contains(sel.anchorNode)) return true;
  function pathTo(node) {
    var path = [];
    while (node && node !== root) {
      var parent = node.parentNode;
      if (!parent) return null;
      path.unshift([].indexOf.call(parent.childNodes, node));
      node = parent;
    }
    return node === root ? path : null;
  }
  var range = sel.getRangeAt(0);
  var startPath = pathTo(range.startContainer);
  var endPath = pathTo(range.endContainer);
  if (startPath && endPath) {
    window.__versePanelCursor = {
      startPath: startPath,
      startOffset: range.startOffset,
      endPath: endPath,
      endOffset: range.endOffset
    };
  }
})();
true;
`;

const RESTORE_CURSOR_JS = `
(function(){
  var root = document.getElementById('content');
  var saved = window.__versePanelCursor;
  if (!root || !saved) return true;
  function nodeAt(path) {
    var node = root;
    for (var i = 0; i < path.length; i++) {
      node = node && node.childNodes[path[i]];
    }
    return node || null;
  }
  try {
    var start = nodeAt(saved.startPath);
    var end = nodeAt(saved.endPath);
    if (!start || !end) return true;
    var range = document.createRange();
    range.setStart(start, Math.min(saved.startOffset, start.length || start.childNodes.length));
    range.setEnd(end, Math.min(saved.endOffset, end.length || end.childNodes.length));
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  } catch (e) {}
})();
true;
`;

// ─── Pure helpers ─────────────────────────────────────────────────────────────

function stripHtml(html, latestTitle = '') {
  if (!html) return '';
  let cleaned = html;
  cleaned = cleaned.replace(
    /<div[^>]*contenteditable=["']false["'][\s\S]*?<\/div>/gi,
    ' ',
  );
  cleaned = cleaned.replace(/<button[\s\S]*?<\/button>/gi, ' ');
  cleaned = cleaned.replace(/<[^>]+>/g, ' ');
  cleaned = decodeHtmlEntities(cleaned);
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  return latestTitle ? `${latestTitle}\n\n${cleaned}` : cleaned;
}

function isNoteEmpty(title, content) {
  if (title?.trim()) return false;
  if (!content) return true;
  if (content === '<p><br></p>' || content === '<div><br></div>') return true;
  if (stripHtml(content).trim()) return false;
  return !/<img[^>]+>/i.test(content);
}

function processHtmlContent(html) {
  const imageIdsInContent = new Set();
  const processedHtml = html.replace(
    /<img\b(?=(?:[^>]*\s)?data-image-id\s*=\s*(?:"([^"]*)"|'([^']*)'))[^>]*?(?:\s+src\s*=\s*["'][^"']*["'])?[^>]*>/gi,
    (fullMatch, doubleQuotedId, singleQuotedId) => {
      const imageId = doubleQuotedId || singleQuotedId;
      if (imageId) {
        imageIdsInContent.add(imageId);
        const w = fullMatch.match(/data-image-width="(\d+)"/)?.[1];
        const h = fullMatch.match(/data-image-height="(\d+)"/)?.[1];
        // Explicit width/height attrs make the browser reserve the correct box
        // BEFORE the real image decodes → scrollHeight is right immediately, so
        // the editor measures the right height and the note stays scrollable.
        const dimAttrs = w && h ? ` width="${w}" height="${h}"` : '';
        // NOTE: no loading="lazy" — this WebView has no internal scroll, so a
        // below-the-fold lazy image never enters the viewport, never loads, and
        // its box stays collapsed → pell measures a too-short height and the
        // note won't scroll. width/height already reserve the box with no shift.
        return `<img src="${makePlaceholder(w, h)}" data-image-id="${imageId}" data-image-width="${w || ''}" data-image-height="${h || ''}"${dimAttrs} alt="image" style="max-width:100%;height:auto;display:block;background:#e0e0e0;"/>`;
      }
      return fullMatch;
    },
  );
  return {processedHtml, imageIdsInContent: Array.from(imageIdsInContent)};
}

// One <img> tag, built identically whether the image is being inserted or
// swapped in by a re-crop. Undo restores whatever string was in the DOM before,
// so both paths have to agree on the markup exactly.
function buildImageTag({imageId, src, width, height}) {
  return `<img
            src="${src}"
            style="max-width: 100%; height: auto; display: block;"
            alt="image"
            data-image-id="${imageId}"
            data-image-width="${width || ''}"
            data-image-height="${height || ''}"
            ${width && height ? `width="${width}" height="${height}"` : ''}
          />`;
}

// Swapping the image through execCommand rather than assigning .src is the
// whole reason the toolbar's undo can revert a crop: the browser only records
// edits it performed itself. What gets replaced is the wrapper, not the <img>.
//
// The catch is that execCommand's delete step skips anything that isn't
// editable — so the contenteditable="false" wrapper (and the timestamp button
// inside it) survives the insert and the note ends up showing both images. The
// attribute is therefore stripped for the duration, which makes the old block
// ordinary editable content that delete will take.
//
// Nothing puts the attribute back afterwards, and that is deliberate: undo
// restores the stripped form, and re-marking it non-editable would make redo's
// delete skip the block again — the same duplicate, one step later. An undone
// image therefore sits in a plain div until the note is reopened; it still
// renders, still opens the viewer on tap, and its timestamp still seeks.
const replaceImageJs = (oldImageId, newImageId, newTagHtml) => `
(function(){
  var content = document.getElementById('content');
  var img = content && content.querySelector('img[data-image-id="${oldImageId}"]');
  if (!img) return true;
  var wrap = img.closest('div[contenteditable="false"]') || img;
  var btn = wrap === img ? null : wrap.querySelector('button');
  var inner = ${JSON.stringify(newTagHtml)} + (btn ? btn.outerHTML : '');
  var html = wrap === img
    ? inner
    : '<div contenteditable="false" style="' + (wrap.getAttribute('style') || '') + '">'
      + inner + '</div>';

  var stripped = [wrap].concat([].slice.call(wrap.querySelectorAll('[contenteditable]')));
  stripped.forEach(function(el){ el.removeAttribute('contenteditable'); });

  content.focus();
  var range = document.createRange();
  range.selectNode(wrap);
  var sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  document.execCommand('insertHTML', false, html);

  // If the editor still refused the delete, drop the old block by hand: showing
  // the image twice is worse than losing undo for this one edit.
  var forced = false;
  var stale = content.querySelector('img[data-image-id="${oldImageId}"]');
  if (stale && !wrap.querySelector('img[data-image-id="${newImageId}"]')) {
    forced = true;
    wrap.parentNode && wrap.parentNode.removeChild(wrap);
  }
  window.ReactNativeWebView && window.ReactNativeWebView.postMessage(
    JSON.stringify({type: 'RECROP_SWAP', data: forced ? 'forced' : 'clean'})
  );
})();
true;
`;

// How long after a programmatic insert (timestamp, screenshot, image) to keep
// treating editor onChange events as echoes of that insert rather than typing.
// A window rather than a one-shot flag because a single insert can produce
// several onChange events — handleImagePickerResult alone calls insertHTML
// twice — and because a window self-heals if an expected echo never arrives.
const PROGRAMMATIC_EDIT_WINDOW_MS = 500;

// ─────────────────────────────────────────────────────────────────────────────

const RichTextEditor = forwardRef(
  (
    {
      noteId,
      onContentChange,
      captureScreenshot,
      webViewRef,
      source_type,
      isHidden,
      showPlayerMinimized,
      playerRef,
      onTypingActivity,
      onImageOverlayChange,
    },
    ref,
  ) => {
    console.log('🔄 RichTextEditor RENDERING', new Date().toISOString());

       const renderCount = useRef(0);
    renderCount.current++;
    console.log(`🎯 Render #${renderCount.current}`, {
      noteId,
      currentNoteId: noteId,
    });
    const richText = useRef(null);
    const scrollRef = useRef(null);
    const titleSelectionRef = useRef({start: 0, end: 0});
    const [titleSelection, setTitleSelection] = useState({start: 0, end: 0});
    // Distance from the top of the scrollable content down to the editor — the
    // title box, and the loading bar while it is up. The editor measures the
    // caret from its own top, so this is what turns that into a scroll target.
    const editorTopRef = useRef(0);
    // Set when the pencil is tapped, so the focus lands only on that path and a
    // note that opens editable on its own still leaves the title free to type.
    const focusOnEditRef = useRef(false);
    // While set, every content-size change re-pins the view to the end.
    const stickToEndRef = useRef(false);
    const titleInputRef = useRef(null);
    const editorReadyRef = useRef(false);
    const pendingContentRef = useRef(null);
    const saveTimeout = useRef(null);
    const titleTimeout = useRef(null);
    // Timestamp until which editor changes are attributed to a programmatic
    // insert rather than the keyboard — see PROGRAMMATIC_EDIT_WINDOW_MS.
    const suppressTypingUntilRef = useRef(0);
    // True between handing content to the editor and the editor actually
    // rendering it (its first onChange) — keeps the loader up across that gap.
    const awaitingContentRef = useRef(false);
    const loaderSafetyTimeout = useRef(null);

    // Shadow refs — let callbacks read current values without stale closures
    const noteIdRef = useRef(noteId);
    const isEditableRef = useRef(false);
    const isLoadingRef = useRef(false);
    const latestHtmlContentRef = useRef('');
    const latestTitleRef = useRef('');
    // Tracks the editor HTML we last persisted, so we can skip the base64 scan +
    // DB write when nothing actually changed (e.g. the onChange right after load).
    const lastSavedContentRef = useRef(null);

    const [isLoading, setIsLoading] = useState(false);
    const [title, setTitle] = useState('');
    const [initialContent] = useState('');
    const [isTitleFocused, setIsTitleFocused] = useState(false);
    const [isEditable, setIsEditable] = useState(false);
    // Set when an image inside the note is tapped (see IMAGE_TAP_JS) — the
    // tapped <img>'s current src, or null when the zoom viewer is closed.
    const [zoomImageUri, setZoomImageUri] = useState(null);
    const [zoomImageId, setZoomImageId] = useState(null);
    // The image being re-cropped from the viewer: {dataUri, imageId}.
    const [recropTarget, setRecropTarget] = useState(null);

    // Keep shadow refs in sync with state/props
    useEffect(() => { noteIdRef.current = noteId; }, [noteId]);
    useEffect(() => { isEditableRef.current = isEditable; }, [isEditable]);
    useEffect(() => { isLoadingRef.current = isLoading; }, [isLoading]);

    const {saveContent, saveTitle, deleteNote, updateNoteInState} = useNoteController();
    const {saveImageInBackground} = useImagePersistence();
    const setActiveNoteId = useNotesStore(state => state.setActiveNoteId);

    // ── Editor ready ──────────────────────────────────────────────────────────

    const handleEditorInitialized = useCallback(() => {
      editorReadyRef.current = true;
      // Keep the WebView container height in sync with async image decode.
      richText.current?.injectJavascript(HEIGHT_OBSERVER_JS);
      richText.current?.injectJavascript(IMAGE_TAP_JS);
      if (pendingContentRef.current !== null) {
        richText.current?.setContentHTML(pendingContentRef.current);
        pendingContentRef.current = null;
      }
    }, []);

    // ── Note loading ──────────────────────────────────────────────────────────

    const hydrateImagesInHtml = useCallback(async (noteId, htmlContent) => {
      try {
        const images = await getImagesForNote(noteId);
        if (!images?.length) return htmlContent;

        let hydrated = htmlContent;
        for (const img of images) {
          if (!img?.id || !img?.image_data) continue;

          // Materialize the base64 to a cache file and point the DOM at its
          // tiny file:// URI — keeps base64 out of the editable HTML so the
          // editor's per-keystroke onChange stays small.
          const fileUri = await cacheImageFile(img.id, img.image_data);
          if (!fileUri) continue;

          const marker = `data-image-id="${img.id}"`;
          const markerPos = hydrated.indexOf(marker);
          if (markerPos === -1) continue;

          const tagStart = hydrated.lastIndexOf('<img', markerPos);
          if (tagStart === -1) continue;

          // Walk forward respecting quoted values so > inside SVG src is not confused with tag end
          let pos = tagStart + 4;
          while (pos < hydrated.length) {
            const ch = hydrated[pos];
            if (ch === '"' || ch === "'") {
              const q = ch;
              pos++;
              while (pos < hydrated.length && hydrated[pos] !== q) pos++;
            } else if (ch === '>') {
              break;
            }
            pos++;
          }

          const fullTag = hydrated.slice(tagStart, pos + 1);
          const updatedTag = fullTag.replace(/src="[^"]*"/s, `src="${fileUri}"`);
          hydrated = hydrated.slice(0, tagStart) + updatedTag + hydrated.slice(pos + 1);
        }
        return hydrated;
      } catch (err) {
        console.log('🟠 hydrateImagesInHtml failed:', err);
        return htmlContent;
      }
    }, []);

    const loadNote = useCallback(async id => {
      if (!id) {
        Alert.alert('Error', 'Invalid note ID');
        return;
      }
      try {
        setIsLoading(true);
        const note = await getNoteById(id);

        if (!note || typeof note !== 'object') {
          throw new Error('Note not found or invalid format');
        }

        const content = note.content || '';
        const noteTitle = note.title || '';
        const isEmpty = isNoteEmpty(noteTitle, content);

        // Hydrate real image data into the HTML BEFORE handing it to the editor.
        // width/height attrs reserve each image's box, so there's no flash and no
        // scroll bug — and no racy second setContentHTML on a not-yet-ready editor.
        const hydratedContent = await hydrateImagesInHtml(id, content);

        // `content` from the DB already holds the grey placeholders; when the
        // debug delay is on, show those first so the box reservation is visible.
        const firstContent =
          TEST_PLACEHOLDER_DELAY > 0 ? content : hydratedContent;

        const applyContent = html => {
          if (editorReadyRef.current) {
            richText.current?.setContentHTML(html);
          } else {
            pendingContentRef.current = html;
          }
        };

        unstable_batchedUpdates(() => {
          setTitle(noteTitle);
          latestTitleRef.current = noteTitle;

          applyContent(firstContent);
          latestHtmlContentRef.current = content;
          // The editor emits onChange right after setContentHTML; seed the guard
          // with the rendered HTML so that initial event doesn't re-save on open.
          lastSavedContentRef.current = firstContent;

          if (isEditableRef.current !== isEmpty) setIsEditable(isEmpty);
          // Keep the loader up until the editor actually renders the content
          // (its first onChange), so there's no blank "stuck" gap. setIsLoading
          // stays true here; handleEditorChange flips it off.
          awaitingContentRef.current = true;
        });

        // DEBUG phase 2: swap the grey placeholders for the real file:// images
        // after the delay. Same width/height attrs → no layout shift on swap.
        if (TEST_PLACEHOLDER_DELAY > 0) {
          setTimeout(() => {
            applyContent(hydratedContent);
            lastSavedContentRef.current = hydratedContent;
            latestHtmlContentRef.current = content;
          }, TEST_PLACEHOLDER_DELAY);
        }

        // Fallback: pell doesn't reliably emit onChange for programmatic
        // setContentHTML, so clear the loader shortly after the content is
        // handed over (covers the WebView paint gap). The onChange fast-path
        // clears it sooner when it does fire.
        if (loaderSafetyTimeout.current) clearTimeout(loaderSafetyTimeout.current);
        loaderSafetyTimeout.current = setTimeout(() => {
          if (awaitingContentRef.current) {
            awaitingContentRef.current = false;
            setIsLoading(false);
          }
        }, 500);

        setTimeout(() => {
          const usedImageIds = Array.from(
            content.matchAll(/data-image-id="(\d+)"/g),
          ).map(match => parseInt(match[1], 10));
          deleteUnusedImages(id, usedImageIds);
        }, 0);
      } catch (error) {
        console.error('🔴 loadNote error:', error);
        Alert.alert('Error', error.message || 'Failed to load note');
        setIsLoading(false);
      }
    }, [hydrateImagesInHtml]);

    useEffect(() => {
      if (!noteId) return;
      if (typeof noteId === 'string' && noteId.startsWith('temp_')) {
        setIsEditable(true);
        return;
      }
      loadNote(noteId);
    }, [noteId, loadNote]);

    // ── Save ──────────────────────────────────────────────────────────────────

    // Only ever call this while the editor is editable: pell answers postHtml
    // through postAction, which drops the message unless content.contentEditable
    // is 'true' (see editor.js), so in view mode it can only reject with
    // 'timeout' 5s later. The catch keeps that from becoming an unhandled
    // rejection that also skips toggleEditMode's mode switch.
    const getEditorHtml = useCallback(async () => {
      try {
        return await richText.current?.getContentHtml();
      } catch (error) {
        console.log('🟠 getContentHtml failed:', error);
        return latestHtmlContentRef.current;
      }
    }, []);

    const handleSaveNote = useCallback(async (content, forceSave = false) => {
      const id = noteIdRef.current;
      if (!id) return;
      if (!isEditableRef.current && !forceSave) return;
      // Nothing changed since the last save → skip the base64 scan + DB write.
      if (content === lastSavedContentRef.current && !forceSave) return;

      const {processedHtml} = processHtmlContent(content);
      const textContent = stripHtml(processedHtml, latestTitleRef.current);
      try {
        saveContent(id, processedHtml, textContent);
        lastSavedContentRef.current = content;
      } catch (error) {
        console.error('🔵 handleSaveNote failed:', error);
      }
    }, [saveContent]);

    const debouncedSaveNote = useCallback(newHtmlContent => {
      latestHtmlContentRef.current = newHtmlContent;
      if (saveTimeout.current) clearTimeout(saveTimeout.current);
      saveTimeout.current = setTimeout(() => {
        requestAnimationFrame(() => handleSaveNote(newHtmlContent));
      }, 500);
    }, [handleSaveNote]);

    const handleTitleChange = useCallback(text => {
      setTitle(text);
      latestTitleRef.current = text;
      // Always a real keystroke — the title is a plain TextInput, so unlike the
      // editor's onChange there is no programmatic path into here.
      onTypingActivity?.();
      if (titleTimeout.current) clearTimeout(titleTimeout.current);
      titleTimeout.current = setTimeout(() => {
        saveTitle(noteIdRef.current, text);
      }, 500);
    }, [saveTitle, onTypingActivity]);

    // ── Close ─────────────────────────────────────────────────────────────────

    const handleCloseNote = useCallback(async noteIdToClose => {
      const id = noteIdToClose || noteIdRef.current;
      if (!id) return;
      try {
        const currentContent = latestHtmlContentRef.current;
        const isEmpty = isNoteEmpty(latestTitleRef.current, currentContent);

        if (isEmpty) {
          if (currentContent === '' && id !== noteIdRef.current) return;
          await deleteNote(id);
          ToastAndroid.show('Empty note deleted', ToastAndroid.SHORT);
        } else {
          // Process the base64 → placeholders ONCE and reuse it for both the DB
          // save and the in-memory list (avoids a second full base64 scan).
          const {processedHtml, imageIdsInContent} =
            processHtmlContent(currentContent);
          const textContent = stripHtml(processedHtml, latestTitleRef.current);

          // Persist only if editable and actually changed (same guards as save).
          if (isEditableRef.current && currentContent !== lastSavedContentRef.current) {
            try {
              saveContent(id, processedHtml, textContent);
              lastSavedContentRef.current = currentContent;
            } catch (error) {
              console.error('🔵 save on close failed:', error);
            }
          }

          // Reclaim images the note no longer references — replaced by a crop,
          // or undone away — here rather than on the next open. This screen is
          // going away, and with it the undo stack that was the only reason to
          // keep those bytes. NOT on save: autosave runs 500ms after a crop,
          // while undo is still live, and nulling the row there would leave an
          // undone image as a permanent grey placeholder.
          deleteUnusedImages(id, imageIdsInContent.map(Number));

          // Store placeholders in the list, never base64 → keeps list state small.
          updateNoteInState(id, {
            content: processedHtml,
            noteTitle: latestTitleRef.current,
            text_content: textContent,
          });
        }

        const {activeNoteId: currentActiveId} = useNotesStore.getState();
        if (currentActiveId === id) setActiveNoteId(null);
      } catch (error) {
        console.error('🔴 handleCloseNote error:', error);
        ToastAndroid.show('Error closing note', ToastAndroid.SHORT);
      }
    }, [saveContent, deleteNote, setActiveNoteId, updateNoteInState]);

    useEffect(() => {
      const mountedNoteId = noteId;
      return () => {
        if (mountedNoteId) handleCloseNote(mountedNoteId);
        if (loaderSafetyTimeout.current) clearTimeout(loaderSafetyTimeout.current);
      };
    }, []);

    // ── Images ────────────────────────────────────────────────────────────────

    // Call immediately before any insertHTML so the resulting onChange isn't
    // read as typing. Inserting a timestamp or a screenshot is a capture of the
    // current moment — pausing the media there is the opposite of what's wanted,
    // and for a screenshot it would change the very frame being captured.
    const suppressTypingSignal = useCallback(() => {
      suppressTypingUntilRef.current = Date.now() + PROGRAMMATIC_EDIT_WINDOW_MS;
    }, []);

    const handleImagePickerResult = useCallback(async result => {
      if (!result || !result.data) {
        Alert.alert('Info', 'Base64 data not available. Please enable base64 option.');
        return;
      }
      try {
        const timestamp =
          webViewRef && result.timestamp
            ? result.timestamp
            : !webViewRef
              ? playerRef?.current?.getCurrentTime() / 1000
              : null;
        const formattedTime = timestamp
          ? new Date(timestamp * 1000).toISOString().substr(11, 8)
          : null;

        const base64Image = `data:${result.mime || 'image/jpeg'};base64,${result.data}`;
        const imageId = generateId();

        // Screenshots arrive without dimensions; derive them so the placeholder
        // matches the real image size on reload (gallery/cam already provide these).
        let {width, height} = result;
        if (!width || !height) {
          try {
            ({width, height} = await new Promise((resolve, reject) =>
              Image.getSize(base64Image, (w, h) => resolve({width: w, height: h}), reject),
            ));
          } catch (e) {
            console.log('🟠 Could not resolve image size:', e);
          }
        }

        // Write the bytes to the on-disk cache and reference the tiny file://
        // URI in the editable DOM; base64 still goes to the DB below for backup.
        const fileUri = await cacheImageFile(imageId, base64Image);
        const domSrc = fileUri || base64Image;

        let html = `
        <div><br></div>
        <div contenteditable="false" style="position: relative; display: block; max-width: 100%;">
          ${buildImageTag({imageId, src: domSrc, width, height})}`;
        if (timestamp) {
          html += `
          <button
            contenteditable="false"
            onclick="_.sendEvent('TIMESTAMP_${timestamp}'); return false;"
            style="
              position: absolute; top: 8px; left: 8px;
              background-color: rgba(225, 245, 254, 0.9); color: #0288d1;
              padding: 2px 8px; border-radius: 20px;
              font-weight: bold; font-size: 12px; border: none; cursor: pointer;">
            ${formattedTime}
          </button>`;
        }
        html += `\n      </div>\n      <div><br></div>\n    `;

        suppressTypingSignal();
        await richText.current?.insertHTML(html);
        // Was: an invisible 1px "." button inserted here purely so pell had a
        // node with a usable offsetTop to scroll to. It shipped in every note's
        // HTML and into every export; SCROLL_TO_CARET_JS measures instead.
        richText.current?.injectJavascript(SCROLL_TO_CARET_JS);
        saveImageInBackground(noteIdRef.current, base64Image, imageId);
      } catch (error) {
        console.error('🔴 handleImagePickerResult error:', error);
        Alert.alert('Error', 'Something went wrong while handling the image.');
      }
    }, [saveImageInBackground, webViewRef, playerRef, suppressTypingSignal]);

    // ── Re-cropping an image already in the note ──────────────────────────────

    // The viewer shows a cache file, and canvas can't read a file:// image back
    // out (it taints), so the cropper is handed the base64 the DB holds.
    const handleEditZoomedImage = useCallback(async () => {
      if (!zoomImageId || !isEditableRef.current) return;
      try {
        const dataUri = await getImageById(zoomImageId);
        if (!dataUri) {
          Alert.alert('Error', 'Could not load this image for editing.');
          return;
        }
        setZoomImageUri(null);
        setRecropTarget({dataUri, imageId: zoomImageId});
      } catch (error) {
        console.error('🔴 handleEditZoomedImage failed:', error);
        Alert.alert('Error', 'Could not load this image for editing.');
      }
    }, [zoomImageId]);

    // A crop writes a NEW image id and leaves the original row and cache file
    // untouched: undo puts the old <img> tag back, and that tag's bytes have to
    // still be there for it to show anything. The orphan is reclaimed when the
    // note is closed (see handleCloseNote), by which point the undo stack that
    // needed it is gone too.
    const handleRecropDone = useCallback(async result => {
      const target = recropTarget;
      setRecropTarget(null);
      if (!target || !result?.data) return;
      try {
        const dataUri = `data:${result.mime || 'image/jpeg'};base64,${result.data}`;
        const newId = generateId();
        const fileUri = await cacheImageFile(newId, dataUri);
        const tag = buildImageTag({
          imageId: newId,
          src: fileUri || dataUri,
          width: result.width,
          height: result.height,
        });

        suppressTypingSignal();
        richText.current?.injectJavascript(
          replaceImageJs(target.imageId, newId, tag),
        );
        saveImageInBackground(noteIdRef.current, dataUri, newId);
        // No explicit save here: an execCommand edit fires input → pell's
        // onChange → debouncedSaveNote, the same path typing takes.
      } catch (error) {
        console.error('🔴 handleRecropDone failed:', error);
        Alert.alert('Error', 'Could not save the cropped image.');
      }
    }, [recropTarget, saveImageInBackground, suppressTypingSignal]);

    // ── Timestamps ────────────────────────────────────────────────────────────

    const addTimestamp = useCallback(async time => {
      const formattedTime = new Date(time * 1000).toISOString().substr(11, 8);
      const timestampHtml = `
      <div><br></div>
        <button
         contenteditable="false"
          onclick="_.sendEvent('TIMESTAMP_${time}'); return false;"
          style="
            background-color: #e1f5fe; color: #0288d1;
            padding: 2px 8px; border-radius: 20px;
            font-weight: bold; font-size: 12px; border: none; cursor: pointer;">
          ${formattedTime}
        </button>
        <div><br></div>
      `;
      suppressTypingSignal();
      richText.current?.insertHTML(timestampHtml);
      richText.current?.focusContentEditor();
    }, [suppressTypingSignal]);

    const addTimestampCb = useCallback(() => {
      const time = playerRef?.current?.getCurrentTime();
      if (!time) return;
      addTimestamp(source_type !== 'youtube_video' ? time / 1000 : time);
    }, [source_type, addTimestamp]);

    const seekToTimestamp = useCallback(time => {
      if (source_type !== 'youtube_video') {
        playerRef?.current?.handleSeek(time * 1000);
      } else {
        seekVideoTo(webViewRef, time);
      }
      showPlayerMinimized();
    }, [source_type, webViewRef, showPlayerMinimized]);

    useEffect(() => {
      if (!isEditable || !focusOnEditRef.current) return;
      focusOnEditRef.current = false;
      richText.current?.focusContentEditor();
      richText.current?.injectJavascript(FOCUS_END_JS);

      // Turning on edit mode relays out three times over: the toolbar mounts,
      // the gutter appears, the keyboard resizes the window. Scrolling once per
      // change is what you see as jumping. Staying pinned to the end through all
      // of them means the note is simply already at the bottom when the editor
      // appears — there is no movement left to watch.
      stickToEndRef.current = true;
      scrollRef.current?.scrollToEnd({animated: false});
      const sub = Keyboard.addListener('keyboardDidShow', () => {
        scrollRef.current?.scrollToEnd({animated: false});
        stickToEndRef.current = false;
        sub.remove();
      });
      return () => {
        stickToEndRef.current = false;
        sub.remove();
      };
    }, [isEditable]);

    // The zoom viewer and the cropper both cover the player completely; tell
    // the host so the media can pause for as long as one of them is up.
    const imageOverlayOpen = !!zoomImageUri || !!recropTarget;
    useEffect(() => {
      onImageOverlayChange?.(imageOverlayOpen);
    }, [imageOverlayOpen, onImageOverlayChange]);

    const handleCursorPosition = useCallback(scrollY => {
      scrollRef.current?.scrollTo({
        y: editorTopRef.current + scrollY - 30,
        animated: true,
      });
    }, []);

    const handleMessage = useCallback(message => {
      const type = message.type;
      if (typeof type === 'string' && type.startsWith('TIMESTAMP_')) {
        seekToTimestamp(parseFloat(type.replace('TIMESTAMP_', '')));
      } else if (type === 'CARET_Y') {
        handleCursorPosition(message.data);
      } else if (type === 'RECROP_SWAP') {
        // 'forced' means execCommand left the old block behind and it had to be
        // removed by hand — undo won't revert that crop.
        console.log('🟠 re-crop swap:', message.data);
      } else if (type === 'IMAGE_TAP') {
        setZoomImageUri(message.data);
        setZoomImageId(message.imageId || null);
      }
    }, [seekToTimestamp, handleCursorPosition]);

    // ── Edit mode ─────────────────────────────────────────────────────────────

    const toggleEditMode = useCallback(async () => {
      // A mentee's note is read-only. There is no row in this user's notes
      // table to save into, and editing someone else's words would be wrong
      // even if there were. The id says which it is.
      if (isMenteeNoteRef(noteIdRef.current)) return;
      if (!isEditableRef.current) {
        // Focusing here would be undone a moment later: flipping `disabled`
        // makes pell run setDisable, which calls blur() before it turns
        // contentEditable back on (editor.js). So ask for the focus and let the
        // effect below apply it once the editor is actually editable.
        focusOnEditRef.current = true;
      } else {
        const currentContent = await getEditorHtml();
        latestHtmlContentRef.current = currentContent;
        handleSaveNote(currentContent);
        Keyboard.dismiss();
      }
      setIsEditable(prev => !prev);
    }, [handleSaveNote, getEditorHtml]);

    // ── RichEditor onChange ───────────────────────────────────────────────────

    const handleEditorChange = useCallback(descriptionText => {
      // Whether this is the post-load onChange, before the block below consumes
      // the flag — that one is the editor rendering stored content, not typing.
      const isLoadEcho = awaitingContentRef.current;
      // VERIFY bridge cost: payload size per keystroke. Should stay small
      // (file:// URIs) and NOT scale with image count (no base64 leaking in).
      // console.log(
      //   `⌨️ onChange payload: ${descriptionText?.length ?? 0} chars`,
      //   descriptionText?.includes('base64') ? '⚠️ BASE64 IN DOM' : '✅ no base64',
      // );
      // First onChange after a load = content has rendered → drop the loader.
      if (awaitingContentRef.current) {
        awaitingContentRef.current = false;
        if (loaderSafetyTimeout.current) {
          clearTimeout(loaderSafetyTimeout.current);
          loaderSafetyTimeout.current = null;
        }
        setIsLoading(false);
      }
      latestHtmlContentRef.current = descriptionText;
      if (noteIdRef.current && !isLoadingRef.current) {
        debouncedSaveNote(descriptionText);
        // Real editing, so hold the media (auto-pause-while-typing). Excludes
        // the load echo, read-only mode, and the echo of a programmatic insert
        // — all cases where onChange fires without anyone touching the keyboard.
        if (
          !isLoadEcho &&
          isEditableRef.current &&
          Date.now() >= suppressTypingUntilRef.current
        ) {
          onTypingActivity?.();
        }
      }
      onContentChange?.(descriptionText);
    }, [debouncedSaveNote, onContentChange, onTypingActivity]);

    // ── Title input callbacks ─────────────────────────────────────────────────

    const onTitleFocus = useCallback(() => setIsTitleFocused(true), []);
    const onTitleBlur = useCallback(() => setIsTitleFocused(false), []);
    const onSubmitTitle = useCallback(
      () => richText.current?.focusContentEditor(),
      [],
    );

    // ── Imperative handle ─────────────────────────────────────────────────────

    useImperativeHandle(ref, () => ({
      handleImagePickerResult,
      addTimestamp,
      getCurrentContent: () => latestHtmlContentRef.current,
      getCurrentTitle: () => latestTitleRef.current,
      focusEditor: () => richText.current?.focusContentEditor(),
      blurEditor: () => richText.current?.blurContentEditor(),
      blurActiveInput: () => {
        if (titleInputRef.current?.isFocused?.()) {
          titleInputRef.current.blur();
        } else {
          richText.current?.blurContentEditor();
        }
      },
      saveCursorPosition: () => {
        if (titleInputRef.current?.isFocused?.()) {
          return {target: 'title', selection: titleSelectionRef.current};
        }
        richText.current?.injectJavascript(SAVE_CURSOR_JS);
        return {target: 'content'};
      },
      restoreCursorPosition: (snapshot, shouldFocus) => {
        if (snapshot?.target === 'title') {
          const selection = snapshot.selection || {start: 0, end: 0};
          titleSelectionRef.current = selection;
          setTitleSelection(selection);
          if (shouldFocus) requestAnimationFrame(() => titleInputRef.current?.focus());
          return;
        }

        const restoreContentSelection = () => {
          richText.current?.injectJavascript(RESTORE_CURSOR_JS);
        };
        if (!shouldFocus) {
          restoreContentSelection();
          return;
        }

        // Pell opens Android's IME through its hidden native input. Wait for
        // that focus path to complete before applying the saved WebView range.
        let finished = false;
        let timeout;
        const finish = () => {
          if (finished) return;
          finished = true;
          clearTimeout(timeout);
          subscription.remove();
          restoreContentSelection();
        };
        const subscription = Keyboard.addListener('keyboardDidShow', finish);
        timeout = setTimeout(finish, 700);
        richText.current?.focusContentEditor();
      },
      toggleEditMode,
      // flushSave, // optional — see commented method above
    }), [handleImagePickerResult, addTimestamp, toggleEditMode]);

    // ── Render ────────────────────────────────────────────────────────────────

    return (
      <SafeAreaView style={styles.container}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          removeClippedSubviews={true}
          keyboardDismissMode="none"
          nestedScrollEnabled={true}
          onContentSizeChange={() => {
            if (stickToEndRef.current) {
              scrollRef.current?.scrollToEnd({animated: false});
            }
          }}
          onScrollBeginDrag={() => {
            stickToEndRef.current = false;
          }}
          scrollEventThrottle={20}
          maximumZoomScale={3}
          minimumZoomScale={1}
          pinchGestureEnabled={true}>
          <TextInput
            ref={titleInputRef}
            style={[
              styles.titleInput,
              isTitleFocused && styles.titleInputFocused,
              !isLoading && styles.titleMargin,
            ]}
            placeholder="Title"
            placeholderTextColor="#888"
            // The editor reports the caret from its own top; scrollTo counts
            // from the top of the ScrollView. The title is what sits between
            // them, so its bottom edge is the offset between the two.
            onLayout={e => {
              const {y, height} = e.nativeEvent.layout;
              editorTopRef.current = y + height;
            }}
            value={title}
            editable={isEditable}
            onChangeText={handleTitleChange}
            onFocus={onTitleFocus}
            onBlur={onTitleBlur}
            selection={titleSelection}
            onSelectionChange={event => {
              const nextSelection = event.nativeEvent.selection;
              titleSelectionRef.current = nextSelection;
              setTitleSelection(nextSelection);
            }}
            multiline={false}
            returnKeyType="next"
            onSubmitEditing={onSubmitTitle}
          />
          {isLoading && <LoadingBar active={isLoading} speed={800} />}
          <RichEditor
            ref={richText}
            placeholder="Start typing..."
            style={styles.richEditor}
            initialContentHTML={initialContent}
            editorInitializedCallback={handleEditorInitialized}
            useContainer={true}
            disabled={!isEditable}
            editorStyle={styles.editorStyle}
            onCursorPosition={handleCursorPosition}
            onChange={handleEditorChange}
            customCSS={CUSTOM_CSS}
            onMessage={handleMessage}
            // Allow the WebView to load the file:// image cache. pell spreads
            // these through to its internal WebView via {...rest}.
            allowFileAccess={true}
            allowFileAccessFromFileURLs={true}
            allowUniversalAccessFromFileURLs={true}
          />
        </ScrollView>

        {!isEditable && (
          <TouchableOpacity style={styles.editButton} onPress={toggleEditMode}>
            <MaterialIcons name="edit" size={24} color="white" />
          </TouchableOpacity>
        )}

        {isEditable && (
          <RichTextToolbar
            editorRef={richText}
            handleImagePickerResult={handleImagePickerResult}
            captureScreenshot={captureScreenshot}
            isHidden={isHidden}
            webViewRef={webViewRef}
            addTimestampCb={addTimestampCb}
          />
        )}

        <ImageZoomModal
          visible={!!zoomImageUri}
          uri={zoomImageUri}
          onCrop={isEditable && zoomImageId ? handleEditZoomedImage : undefined}
          onClose={() => {
            setZoomImageUri(null);
            setZoomImageId(null);
          }}
        />

        <QuadCropperModal
          visible={!!recropTarget}
          image={recropTarget}
          index={0}
          total={1}
          onDone={handleRecropDone}
          onCancel={() => setRecropTarget(null)}
        />
      </SafeAreaView>
    );
  },
);

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    backgroundColor: '#fff',
  },
  richEditor: {
    flex: 1,
    minHeight: 200,
  },
  editorStyle: {
    backgroundColor: '#fefefe',
  },
  editButton: {
    backgroundColor: '#2196F3',
    width: 50,
    height: 50,
    borderRadius: 25,
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'flex-end',
    elevation: 3,
    margin: 16,
  },
});

export default React.memo(RichTextEditor, (prevProps, nextProps) => {
  return prevProps.noteId === nextProps.noteId;
});
